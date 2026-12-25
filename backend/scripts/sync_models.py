import json
import logging
import os
import re
from typing import Optional

from app import models
from app.db.session import SessionLocal

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

UPLOAD_DIR = "uploads/models"
DATASETS_DIR = os.path.join("uploads", "datasets")
_SUPPORTED_MODEL_EXTS = (".zip", ".pkl", ".pt", ".pth", ".joblib", ".onnx", ".h5")


def _find_matching_dataset_path(model_id: str, model_file: str) -> Optional[str]:
    """Find matching DVC dataset CSV in uploads/datasets for a job/model folder."""
    if not os.path.isdir(DATASETS_DIR):
        return None

    candidates = []
    # Match e.g. job_train_1795626124589 -> dataset_train_1795626124589.csv
    if model_id.startswith("job_"):
        candidates.append(f"dataset_{model_id[4:]}.csv")
    candidates.append(f"dataset_{model_id}.csv")

    for src in (model_id, os.path.basename(model_file)):
        m = re.search(r"(train_[A-Za-z0-9_]+)", src)
        if m:
            candidates.append(f"dataset_{m.group(1)}.csv")
        m_ts = re.search(r"(\d{10,})", src)
        if m_ts:
            candidates.append(f"dataset_train_{m_ts.group(1)}.csv")

    seen = set()
    for name in candidates:
        if name in seen:
            continue
        seen.add(name)
        rel_path = os.path.join(DATASETS_DIR, name).replace("\\", "/")
        if os.path.isfile(rel_path):
            return rel_path
    return None


def _infer_market_type(meta: dict, dir_path: str) -> str:
    """Infer market_type ('crypto' or 'forex') from metadata or folder path."""
    raw_mt = str(meta.get("market_type") or "").strip().lower()
    if raw_mt in ("crypto", "forex", "stocks"):
        return raw_mt
    ds_type = str(meta.get("dataset_type") or "").strip().lower()
    sym = str(meta.get("symbol") or "").strip()
    if ds_type == "forex" or "forex" in dir_path.lower() or ("_" in sym and "/" not in sym):
        return "forex"
    return "crypto"


def _format_display_name(raw_name: str, algorithm: str) -> str:
    """Append ({algorithm}) only if the name does not already end with it."""
    clean_name = (raw_name or "").strip()
    clean_algo = (algorithm or "").strip()
    if not clean_algo or clean_algo.lower() == "unknown":
        return clean_name or "Unnamed Model"
    suffix = f"({clean_algo})"
    if clean_name.lower().endswith(suffix.lower()):
        return clean_name
    return f"{clean_name} {suffix}".strip()


def sync_directory(dir_path, db, user):
    if not os.path.isdir(dir_path):
        return None

    model_id = os.path.basename(os.path.normpath(dir_path))

    # Skip per-user container folders like user_1 (recurse into their model subdirectories instead)
    if re.fullmatch(r"user_\d+", model_id):
        return None

    # Look for model files and metadata first so we can also backfill missing metadata/dataset links
    json_file = None
    model_file = None

    for file in sorted(os.listdir(dir_path)):
        fl = file.lower()
        full_file = os.path.join(dir_path, file).replace("\\", "/")
        if not os.path.isfile(full_file):
            continue
        if file.endswith(".json") and not fl.startswith(("replay", "training_state")) and file != "metadata.json":
            json_file = full_file
        elif file == "metadata.json" and json_file is None:
            json_file = full_file
        elif (
            fl.endswith(_SUPPORTED_MODEL_EXTS)
            and "checkpoint" not in fl
            and not fl.startswith(("scaler", "pca"))
            and "scaler" not in fl
            and "pca" not in fl
        ):
            if model_file is None or fl.startswith("model"):
                model_file = full_file

    if not json_file:
        meta_fallback = os.path.join(dir_path, "metadata.json").replace("\\", "/")
        if os.path.isfile(meta_fallback):
            json_file = meta_fallback

    if not model_file:
        zip_fallback = os.path.join(dir_path, f"{model_id}.zip").replace("\\", "/")
        if os.path.isfile(zip_fallback):
            model_file = zip_fallback

    matched_dataset_path = _find_matching_dataset_path(model_id, model_file) if model_file else None

    # Check if model already exists in DB by ID; backfill missing metadata_path / dataset_path idempotently
    existing_model = db.query(models.CustomMLModel).filter(models.CustomMLModel.id == model_id).first()
    if existing_model:
        updated = False
        for ver in existing_model.versions:
            if not ver.metadata_path and json_file and os.path.isfile(json_file):
                ver.metadata_path = json_file
                updated = True
            if not ver.dataset_path and matched_dataset_path and os.path.isfile(matched_dataset_path):
                ver.dataset_path = matched_dataset_path
                updated = True
        if updated:
            db.commit()
            logger.info(f"Backfilled metadata/dataset paths for existing model {model_id}.")
        else:
            logger.info(f"Model {model_id} already exists in database. Skipping.")
        return existing_model

    # Prevent duplicate registration when training engine saves files in job_train_... under model_...
    existing_version = db.query(models.ModelVersion).filter(
        models.ModelVersion.file_path.like(f"%{model_id}%")
    ).first()
    if existing_version:
        updated = False
        if not existing_version.metadata_path and json_file and os.path.isfile(json_file):
            existing_version.metadata_path = json_file
            updated = True
        if not existing_version.dataset_path and matched_dataset_path and os.path.isfile(matched_dataset_path):
            existing_version.dataset_path = matched_dataset_path
            updated = True
        if updated:
            db.commit()
            logger.info(f"Backfilled metadata/dataset paths for mapped model {existing_version.model_id}.")
        else:
            logger.info(f"Directory {model_id} is already mapped to model {existing_version.model_id}. Skipping.")
        return None

    if not model_file:
        logger.warning(f"No model file found in {dir_path}. Skipping.")
        return None

    # Parse metadata
    name = model_id
    algorithm = "Unknown"
    accuracy, f1_score, latency = None, None, None
    explainability = {}
    meta = {}

    if json_file and os.path.isfile(json_file):
        try:
            with open(json_file, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, dict):
                meta = loaded

            name = meta.get("model_name") or meta.get("name") or meta.get("symbol") or model_id
            algorithm = meta.get("algorithm") or meta.get("model_type") or meta.get("arch") or "Unknown"

            for key in ("accuracy", "val_accuracy", "r2_score"):
                if meta.get(key) is not None:
                    accuracy = meta.get(key)
                    break
            for key in ("f1_score", "f1", "mse"):
                if meta.get(key) is not None:
                    f1_score = meta.get(key)
                    break
            latency = meta.get("latency") if meta.get("latency") is not None else meta.get("inference_latency_ms", 10.0)

            if "explainability" in meta and isinstance(meta["explainability"], dict):
                explainability = meta["explainability"]
            elif meta:
                explainability = {"_raw_metadata": meta}
        except Exception as e:
            logger.error(f"Error parsing {json_file}: {e}")

    market_type = _infer_market_type(meta, dir_path)
    display_name = _format_display_name(str(name), str(algorithm))

    logger.info(
        f"Syncing model {model_id} (Name: {display_name}, Alg: {algorithm}, Market: {market_type}, Dataset: {matched_dataset_path})"
    )

    # Create CustomMLModel
    db_model = models.CustomMLModel(
        id=model_id,
        name=display_name,
        model_type=str(algorithm),
        market_type=market_type,
        user_id=user.id,
        active_version_id=None,
    )
    db.add(db_model)
    db.commit()

    # Create ModelVersion
    version_id = f"v1.0-{model_id}"
    db_version = models.ModelVersion(
        id=version_id,
        model_id=model_id,
        version=1.0,
        description="Auto-synced from filesystem",
        file_path=model_file,
        dataset_path=matched_dataset_path,
        metadata_path=json_file,
        status=models.ModelStatus.READY,
        accuracy=accuracy,
        f1_score=f1_score,
        latency=latency,
        explainability=explainability,
    )
    db.add(db_version)
    db.commit()

    # Update active version
    db_model.active_version_id = version_id
    db.commit()
    db.refresh(db_model)
    return db_model


def sync_models():
    if not os.path.exists(UPLOAD_DIR):
        logger.info(f"Directory {UPLOAD_DIR} does not exist. Nothing to sync.")
        return

    db = SessionLocal()
    try:
        # Deterministic owner resolution: primary superuser first, then lowest user ID
        user = (
            db.query(models.User)
            .order_by(models.User.is_superuser.desc(), models.User.id.asc())
            .first()
        )
        if not user:
            logger.warning("No users found in database. Cannot assign models to a user. Skipping sync.")
            return

        for entry in sorted(os.listdir(UPLOAD_DIR)):
            dir_path = os.path.join(UPLOAD_DIR, entry)
            if not os.path.isdir(dir_path):
                continue
            sync_directory(dir_path, db, user)

        logger.info("Sync complete.")
    except Exception as e:
        logger.error(f"Sync failed: {e}")
        db.rollback()
    finally:
        db.close()


if __name__ == "__main__":
    sync_models()
