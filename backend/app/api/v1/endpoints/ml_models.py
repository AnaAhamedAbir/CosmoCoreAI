import asyncio
import json
import os
import re
import shutil
import tempfile
import time
import zipfile
from typing import Any, List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, WebSocket
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.core.redis import redis_manager
from app.services.live_inference_engine import LiveInferenceEngine, invalidate_live_inference_cache

from app import models, schemas
from app.api import deps
from app.core.storage_isolation import sanitize_filename, get_user_scoped_dir, ensure_within_directory
from app.core.ws_auth import authenticate_websocket
from app.db.session import get_db, SessionLocal
from scripts.sync_models import sync_directory

router = APIRouter()

UPLOAD_DIR = "uploads/models"
os.makedirs(UPLOAD_DIR, exist_ok=True)
_PINNED_MANUAL_TRADE_PREF_KEY = "pinned_manual_trade_ml"


def _first_not_none(mapping: dict, *keys, default=None):
    """Return the first non-None value for keys in mapping (preserves 0.0 / False)."""
    for k in keys:
        if k in mapping and mapping[k] is not None:
            return mapping[k]
    return default


def _resolve_version_metadata_path(version: Optional[models.ModelVersion], model_path: Optional[str] = None) -> Optional[str]:
    """Resolve metadata JSON path with sibling .json and metadata.json fallbacks."""
    if not version:
        return None
    candidates = [getattr(version, "metadata_path", None)]
    for path in (model_path, getattr(version, "file_path", None)):
        if not path:
            continue
        stem, _ = os.path.splitext(path)
        candidates.append(f"{stem}.json")
        parent = os.path.dirname(path)
        if parent:
            candidates.append(os.path.join(parent, "metadata.json"))
    for cand in candidates:
        if cand and os.path.isfile(cand):
            return cand
    return None


def _is_dedicated_model_subdir(dir_path: str) -> bool:
    """Return True only when dir_path is a dedicated leaf model/version folder strictly below UPLOAD_DIR and user_<id>."""
    if not dir_path or not os.path.isdir(dir_path):
        return False
    abs_upload = os.path.realpath(UPLOAD_DIR)
    abs_dir = os.path.realpath(dir_path)
    if abs_dir == abs_upload or not abs_dir.startswith(abs_upload + os.sep):
        return False
    rel_parts = os.path.relpath(abs_dir, abs_upload).split(os.sep)
    if not rel_parts:
        return False
    # Never treat uploads/models/user_<id> itself as a single model folder
    if len(rel_parts) == 1 and re.fullmatch(r"user_\d+", rel_parts[0]):
        return False
    return True


def _invalidate_predictor_caches(model_id: str, model_paths: Optional[List[str]] = None) -> None:
    """Safely invalidate LiveInferenceEngine and ml_predictor caches (if helper is available)."""
    try:
        invalidate_live_inference_cache(model_id)
    except Exception:
        pass
    try:
        from app.services import ml_predictor

        inv_fn = getattr(ml_predictor, "invalidate_model_cache", None)
        if callable(inv_fn):
            if model_paths:
                for p in model_paths:
                    inv_fn(model_id=model_id, model_path=p)
            else:
                inv_fn(model_id=model_id)
    except Exception:
        pass

async def simulate_processing(version_id: str):
    """Background task to finalize model processing after upload.

    Priority order for metrics/explainability:
    1. Reads real values from metadata.json (custom upload)
    2. Falls back to mock data only if no metadata provided
    """
    import random
    from app.db.session import SessionLocal
    await asyncio.sleep(5)

    db = SessionLocal()
    try:
        version = db.query(models.ModelVersion).filter(models.ModelVersion.id == version_id).first()
        if not version or version.status != models.ModelStatus.PROCESSING:
            return

        # --- Try reading from metadata.json ---
        meta = {}
        if version.metadata_path and os.path.exists(version.metadata_path):
            try:
                with open(version.metadata_path, "r") as f:
                    meta = json.load(f)
            except Exception as e:
                print(f"[ML Registry] Could not parse metadata.json for version {version_id}: {e}")
    
        version.status = models.ModelStatus.READY
    
        # --- Metrics: prefer real values from metadata (preserve explicit 0.0) ---
        acc_val = _first_not_none(meta, "accuracy", "val_accuracy", "test_accuracy", "r2_score", "win_rate")
        version.accuracy = float(acc_val) if acc_val is not None else (0.85 + random.uniform(-0.05, 0.05))

        f1_val = _first_not_none(meta, "f1_score", "f1", "sharpe_ratio", "mse", "rmse")
        version.f1_score = float(f1_val) if f1_val is not None else (0.82 + random.uniform(-0.05, 0.05))

        lat_val = _first_not_none(meta, "inference_latency_ms", "latency_ms", "latency")
        version.latency = float(lat_val) if lat_val is not None else (12.5 + random.uniform(-2, 5))
    
        # --- Explainability: build from metadata fields, fall back to mock ---
        if meta:
            explainability = {}
    
            # Feature importance
            if meta.get("feature_importance"):
                fi = meta["feature_importance"]
                if isinstance(fi, dict):
                    explainability["featureImportance"] = [
                        {"name": k, "value": v} for k, v in sorted(fi.items(), key=lambda x: -x[1])
                    ]
                elif isinstance(fi, list):
                    explainability["featureImportance"] = fi
    
            # RL-style metrics
            if meta.get("total_return_pct") is not None:
                explainability["total_return_pct"] = meta["total_return_pct"]
                explainability["win_rate"] = meta.get("win_rate", 0)
                explainability["sharpe_ratio"] = meta.get("sharpe_ratio", 0)
                explainability["trades_count"] = meta.get("trades_count") or meta.get("total_trades", 0)
    
            # Backtest results
            if meta.get("backtest_result"):
                explainability["backtest_result"] = meta["backtest_result"]
    
            # CV scores
            if meta.get("cv_scores"):
                explainability["cv_scores"] = meta["cv_scores"]
    
            # Confusion matrix
            if meta.get("confusion_matrix"):
                cm = meta["confusion_matrix"]
                if isinstance(cm, dict) and "classes" in cm and "matrix" in cm:
                    explainability["confusionMatrix"] = cm
    
            # Pass-through any custom top-level explainability block
            if meta.get("explainability") and isinstance(meta["explainability"], dict):
                explainability.update(meta["explainability"])
    
            # If no structured explainability at all, store raw meta for reference
            if not explainability:
                explainability = {"_raw_metadata": meta}
    
            version.explainability = explainability
        else:
            # Fallback mock explainability (no metadata uploaded)
            version.explainability = {
                "featureImportance": [
                    {"name": "Level2_Imbalance", "value": 0.45},
                    {"name": "Volume_Profile", "value": 0.25},
                    {"name": "RSI_14", "value": 0.15},
                    {"name": "MACD_Hist", "value": 0.10},
                    {"name": "Funding_Rate", "value": 0.05}
                ],
                "shapSummary": [
                    {"feature": "Level2_Imbalance", "impact": 0.08, "value": "High"},
                    {"feature": "Level2_Imbalance", "impact": -0.05, "value": "Low"},
                    {"feature": "Volume_Profile", "impact": 0.04, "value": "High"},
                    {"feature": "RSI_14", "impact": -0.03, "value": "High"}
                ],
                "pdpData": [
                    {"x": 1000, "y": 0.1}, {"x": 5000, "y": 0.4},
                    {"x": 10000, "y": 0.8}, {"x": 20000, "y": 0.95}
                ],
                "timeSeriesData": [
                    {"time": "2026-05-01", "actual": 60000, "predicted": 60100},
                    {"time": "2026-05-02", "actual": 61500, "predicted": 61200},
                    {"time": "2026-05-03", "actual": 59000, "predicted": 59500},
                    {"time": "2026-05-04", "actual": 62000, "predicted": 61800},
                    {"time": "2026-05-05", "actual": 64000, "predicted": 63500}
                ],
                "confusionMatrix": {
                    "classes": ["Buy", "Sell", "Hold"],
                    "matrix": [[85, 5, 10], [2, 90, 8], [12, 15, 73]]
                },
                "decisionTree": {
                    "nodes": [
                        {"id": "1", "label": "Level2 Imbalance > 0.5", "type": "condition"},
                        {"id": "2", "label": "RSI > 70", "type": "condition"},
                        {"id": "3", "label": "Volume Profile > 1M", "type": "condition"},
                        {"id": "4", "label": "SELL", "type": "leaf", "color": "red"},
                        {"id": "5", "label": "HOLD", "type": "leaf", "color": "gray"},
                        {"id": "6", "label": "BUY", "type": "leaf", "color": "green"}
                    ],
                    "edges": [
                        {"source": "1", "target": "2", "label": "Yes"},
                        {"source": "1", "target": "3", "label": "No"},
                        {"source": "2", "target": "4", "label": "Yes"},
                        {"source": "2", "target": "5", "label": "No"},
                        {"source": "3", "target": "6", "label": "Yes"},
                        {"source": "3", "target": "5", "label": "No"}
                    ]
                }
        }

        db.commit()
    finally:
        db.close()

@router.get("", response_model=List[schemas.CustomMLModelResponse])
def get_custom_models(
    mode: Optional[str] = None,
    symbol: Optional[str] = None,
    market_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Retrieve all custom models for the current user (optionally filtered by market_type or mode).
    """
    query = db.query(models.CustomMLModel).filter(models.CustomMLModel.user_id == current_user.id)
    if market_type:
        clean_mt = market_type.strip().lower()
        if clean_mt in ("crypto", "forex", "stocks"):
            query = query.filter(models.CustomMLModel.market_type == clean_mt)
    models_list = query.order_by(models.CustomMLModel.created_at.desc()).all()
    
    if mode == 'advanced_sl_tp':
        filtered_models = []
        for model in models_list:
            if model.active_version_id:
                version = next((v for v in model.versions if v.id == model.active_version_id), None)
                meta_path = _resolve_version_metadata_path(version)
                if version and meta_path and os.path.exists(meta_path):
                    try:
                        with open(meta_path, 'r', encoding='utf-8') as f:
                            meta = json.load(f)
                            target_col = meta.get('target_column', '')
                            # Check if the target columns relate to SL/TP directly
                            is_sl_tp = False
                            if isinstance(target_col, list):
                                is_sl_tp = any('SL' in t or 'TP' in t for t in target_col)
                            elif isinstance(target_col, str):
                                is_sl_tp = 'SL' in target_col or 'TP' in target_col
                            
                            # Additional symbol matching if requested
                            if symbol:
                                meta_symbol = meta.get('symbol') or meta.get('config', {}).get('symbol')
                                # We remove formatting to match safely (e.g. BTC-USDT vs BTC/USDT)
                                if meta_symbol:
                                    clean_meta = meta_symbol.replace("/", "").replace("-", "").lower()
                                    clean_sym = symbol.replace("/", "").replace("-", "").lower()
                                    if clean_meta != clean_sym:
                                        continue
                            
                            if is_sl_tp or meta.get('training_mode') == 'advanced_setup_sl_tp' or meta.get('setup_type') == 'advanced_sl_tp' or meta.get('prediction_target') == 'advanced_setup':
                                filtered_models.append(model)
                    except Exception as e:
                        print(f"Error reading metadata for model {model.id}: {e}")
        return filtered_models

    return models_list

@router.post("", response_model=schemas.CustomMLModelResponse)
async def create_custom_model(
    background_tasks: BackgroundTasks,
    name: str = Form(...),
    model_type: str = Form(...),
    version: float = Form(...),
    description: str = Form(...),
    file: UploadFile = File(...),
    metadata_file: UploadFile = File(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_active_superuser),
) -> Any:
    """
    Create a new custom ML model and upload its first version.
    """
    timestamp = int(time.time() * 1000)
    model_id = f"model_{timestamp}"
    version_id = f"v{version}-{timestamp}"
    
    # Save file strictly inside user-scoped directory with sanitized filename
    try:
        safe_model_filename = sanitize_filename(file.filename or "model.bin")
        user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
        version_dir = ensure_within_directory(user_dir, os.path.join(user_dir, f"v_{version_id}"))
        os.makedirs(version_dir, exist_ok=True)
        file_path = ensure_within_directory(version_dir, os.path.join(version_dir, f"{version_id}_{safe_model_filename}"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    # Save metadata file if provided
    saved_metadata_path = None
    if metadata_file and metadata_file.filename:
        metadata_path = ensure_within_directory(version_dir, os.path.join(version_dir, "metadata.json"))
        with open(metadata_path, "wb") as buffer:
            shutil.copyfileobj(metadata_file.file, buffer)
        saved_metadata_path = metadata_path

    # Create model entry without active_version_id initially
    db_model = models.CustomMLModel(
        id=model_id,
        name=name,
        model_type=model_type,
        user_id=current_user.id,
        active_version_id=None
    )
    db.add(db_model)
    db.commit()

    # Create version entry
    db_version = models.ModelVersion(
        id=version_id,
        model_id=model_id,
        version=version,
        description=description,
        file_path=file_path,
        metadata_path=saved_metadata_path,
        status=models.ModelStatus.PROCESSING
    )
    db.add(db_version)
    db.commit()
    
    # Set active version now that both exist
    db_model.active_version_id = version_id
    db.commit()
    db.refresh(db_model)
    
    # Trigger background processing
    background_tasks.add_task(simulate_processing, version_id)

    return db_model

@router.post("/upload-folder", response_model=schemas.CustomMLModelResponse)
async def upload_model_folder(
    files: List[UploadFile] = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_active_superuser),
) -> Any:
    """
    Upload an entire model folder directly.
    """
    if not files:
        raise HTTPException(status_code=400, detail="No files provided")

    timestamp = int(time.time() * 1000)
    job_id = f"job_custom_{timestamp}"
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
    dir_path = ensure_within_directory(user_dir, os.path.join(user_dir, job_id))
    os.makedirs(dir_path, exist_ok=True)

    # Save all files to the new directory
    for file in files:
        if not file.filename:
            continue
        try:
            filename = sanitize_filename(os.path.basename(file.filename))
            file_path = ensure_within_directory(dir_path, os.path.join(dir_path, filename))
        except ValueError:
            continue
        
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

    # Call sync_directory to process the saved folder and create database entries
    db_model = sync_directory(dir_path, db, current_user)
    
    if not db_model:
        # If sync failed or no valid model files were found, clean up
        shutil.rmtree(dir_path)
        raise HTTPException(status_code=400, detail="Could not parse model files or metadata from the uploaded folder. Make sure valid .zip/.pkl/.pt files exist.")

    return db_model

@router.post("/{model_id}/versions", response_model=schemas.CustomMLModelResponse)
async def upload_new_version(
    model_id: str,
    background_tasks: BackgroundTasks,
    version: float = Form(...),
    description: str = Form(...),
    file: UploadFile = File(...),
    metadata_file: UploadFile = File(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_active_superuser),
) -> Any:
    """
    Upload a new version for an existing model.
    """
    db_model = db.query(models.CustomMLModel).filter(models.CustomMLModel.id == model_id, models.CustomMLModel.user_id == current_user.id).first()
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    timestamp = int(time.time() * 1000)
    version_id = f"v{version}-{timestamp}"
    
    # Save file strictly inside user-scoped directory with sanitized filename
    try:
        safe_model_filename = sanitize_filename(file.filename or "model.bin")
        user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
        version_dir = ensure_within_directory(user_dir, os.path.join(user_dir, f"v_{version_id}"))
        os.makedirs(version_dir, exist_ok=True)
        file_path = ensure_within_directory(version_dir, os.path.join(version_dir, f"{version_id}_{safe_model_filename}"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    # Save metadata file if provided
    saved_metadata_path = None
    if metadata_file and metadata_file.filename:
        metadata_path = ensure_within_directory(version_dir, os.path.join(version_dir, "metadata.json"))
        with open(metadata_path, "wb") as buffer:
            shutil.copyfileobj(metadata_file.file, buffer)
        saved_metadata_path = metadata_path

    # Create version entry
    db_version = models.ModelVersion(
        id=version_id,
        model_id=model_id,
        version=version,
        description=description,
        file_path=file_path,
        metadata_path=saved_metadata_path,
        status=models.ModelStatus.PROCESSING
    )
    db.add(db_version)
    db.commit()
    db.refresh(db_model)

    # Trigger background processing
    background_tasks.add_task(simulate_processing, version_id)

    return db_model

@router.put("/{model_id}/active-version", response_model=schemas.CustomMLModelResponse)
def set_active_version(
    model_id: str,
    update_data: schemas.CustomMLModelUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Set the active version for a model.
    """
    db_model = db.query(models.CustomMLModel).filter(models.CustomMLModel.id == model_id, models.CustomMLModel.user_id == current_user.id).first()
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    # Verify version exists and belongs to this model
    db_version = db.query(models.ModelVersion).filter(models.ModelVersion.id == update_data.active_version_id, models.ModelVersion.model_id == model_id).first()
    if not db_version:
        raise HTTPException(status_code=404, detail="Version not found")
        
    if db_version.status != models.ModelStatus.READY:
        raise HTTPException(status_code=400, detail="Cannot activate a version that is not Ready")

    db_model.active_version_id = update_data.active_version_id
    db.commit()
    db.refresh(db_model)
    _invalidate_predictor_caches(model_id)

    return db_model


@router.patch("/{model_id}/auto-retrain", response_model=schemas.CustomMLModelResponse)
def update_auto_retrain_settings(
    model_id: str,
    payload: schemas.AutoRetrainConfigUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Toggle or update auto-retrain schedule settings for an owned custom ML model.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id,
        models.CustomMLModel.user_id == current_user.id,
    ).first()
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    db_model.is_auto_retrain = 1 if payload.is_auto_retrain else 0
    if payload.retrain_interval_hours is not None:
        db_model.retrain_interval_hours = int(payload.retrain_interval_hours)
    if payload.data_lookback_hours is not None:
        db_model.data_lookback_hours = float(payload.data_lookback_hours)

    db.commit()
    db.refresh(db_model)
    return db_model


@router.delete("/{model_id}")
def delete_model(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Delete a custom ML model, its version artifacts, unreferenced dataset snapshots,
    any matching Manual Trade ML pin, and cached predictor state.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id,
        models.CustomMLModel.user_id == current_user.id,
    ).first()
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    version_ids = [v.id for v in db_model.versions]
    model_paths = [v.file_path for v in db_model.versions if v.file_path]
    dataset_paths = {v.dataset_path for v in db_model.versions if v.dataset_path}

    # Delete physical model files and dedicated per-model folders
    for version in db_model.versions:
        if version.file_path and os.path.exists(version.file_path):
            try:
                parent_dir = os.path.dirname(version.file_path)
                if _is_dedicated_model_subdir(parent_dir):
                    shutil.rmtree(parent_dir, ignore_errors=True)
                else:
                    os.remove(version.file_path)
                    stem, _ = os.path.splitext(version.file_path)
                    for ext in (".json", ".scaler", ".scaler_y", ".pca"):
                        companion = f"{stem}{ext}"
                        if os.path.isfile(companion):
                            os.remove(companion)
            except Exception as e:
                print(f"Error removing files for version {version.id}: {e}")

    # Remove unreferenced DVC dataset CSV snapshots on disk (strictly under uploads/datasets)
    datasets_root = os.path.realpath(os.path.join("uploads", "datasets"))
    for ds_path in dataset_paths:
        try:
            abs_ds = os.path.realpath(ds_path)
            if not abs_ds.startswith(datasets_root + os.sep) or not os.path.isfile(abs_ds):
                continue
            still_referenced = (
                db.query(models.ModelVersion)
                .filter(
                    models.ModelVersion.dataset_path == ds_path,
                    models.ModelVersion.id.notin_(version_ids) if version_ids else True,
                )
                .first()
            )
            if not still_referenced:
                os.remove(abs_ds)
        except Exception as e:
            print(f"Error removing dataset snapshot {ds_path}: {e}")

    # Clear matching Manual Trade ML Filter pin for this user/model
    try:
        notif_settings = (
            db.query(models.NotificationSettings)
            .filter(models.NotificationSettings.user_id == current_user.id)
            .first()
        )
        if notif_settings and isinstance(notif_settings.in_app_prefs, dict):
            pinned = notif_settings.in_app_prefs.get(_PINNED_MANUAL_TRADE_PREF_KEY)
            if isinstance(pinned, dict) and pinned.get("model_id") == model_id:
                prefs = dict(notif_settings.in_app_prefs)
                prefs.pop(_PINNED_MANUAL_TRADE_PREF_KEY, None)
                notif_settings.in_app_prefs = prefs
                flag_modified(notif_settings, "in_app_prefs")
    except Exception as e:
        print(f"Error clearing manual trade ML pin for deleted model {model_id}: {e}")

    # Break circular foreign key dependency before deletion
    db_model.active_version_id = None
    db.flush()

    db.delete(db_model)
    db.commit()

    _invalidate_predictor_caches(model_id, model_paths=model_paths)

    return {"status": "success"}

@router.get("/{model_id}/config")
def get_model_config(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Get the training configuration for a specific model.
    Priority: (1) Most recent COMPLETED training job, (2) metadata.json / sibling .json on active or latest version.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id, 
        models.CustomMLModel.user_id == current_user.id
    ).first()
    
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    market_type = (db_model.market_type or "crypto").strip().lower()

    # Priority 1: Find the most recent COMPLETED training job for this model
    job = db.query(models.ModelTrainingJob).filter(
        models.ModelTrainingJob.output_model_id == model_id,
        models.ModelTrainingJob.status == models.TrainingStatus.COMPLETED
    ).order_by(models.ModelTrainingJob.completed_at.desc()).first()

    if job:
        job_config = dict(job.config) if isinstance(job.config, dict) else {}
        if job_config.get("dataset_type") == "hybrid_deep" and "hybrid_deep_trade_features" in job_config:
            job_config["trade_features"] = job_config["hybrid_deep_trade_features"]
            
        return {
            "model_name": db_model.name,
            "market_type": market_type,
            "symbol": job.symbol,
            "timeframe": job.timeframe,
            "algorithm": db_model.model_type,
            "config": job_config
        }

    # Priority 2: Read from metadata.json (or sibling <model>.json) on active or latest version
    version = None
    if db_model.active_version_id:
        version = db.query(models.ModelVersion).filter(
            models.ModelVersion.id == db_model.active_version_id
        ).first()
    if version is None:
        version = (
            db.query(models.ModelVersion)
            .filter(models.ModelVersion.model_id == model_id)
            .order_by(models.ModelVersion.version.desc(), models.ModelVersion.upload_date.desc())
            .first()
        )

    meta_path = _resolve_version_metadata_path(version)
    if version and meta_path and os.path.isfile(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
            if isinstance(meta, dict):
                resolved_symbol = meta.get("symbol") or meta.get("target_asset") or meta.get("pair")
                resolved_timeframe = meta.get("timeframe") or meta.get("interval")
                return {
                    "model_name": meta.get("model_name") or meta.get("name") or db_model.name,
                    "market_type": market_type,
                    "symbol": resolved_symbol,
                    "timeframe": resolved_timeframe,
                    "algorithm": db_model.model_type or meta.get("algorithm") or meta.get("model_type") or meta.get("arch"),
                    "config": {
                        "epochs": next((meta.get(k) for k in (
                            "epochs",
                            "total_timesteps", "total_steps", "training_steps", "n_steps", "max_steps",
                            "n_episodes", "max_episodes",
                            "n_estimators", "num_trees", "num_boost_round", "num_leaves",
                        ) if meta.get(k) is not None), None),
                        "indicators": meta.get("indicators") if "indicators" in meta else meta.get("features", meta.get("feature_list", [])),
                        "l2_features": meta.get("l2_features") if "l2_features" in meta else meta.get("orderbook_features", []),
                        "trade_features": meta.get("trade_features") if "trade_features" in meta else meta.get("tick_features", []),
                        "plp_features": meta.get("plp_features", []),
                        "lookback": meta.get("lookback") or meta.get("sequence_length") or meta.get("window"),
                        "train_size": meta.get("train_size") or meta.get("train_split"),
                        "dataset_type": meta.get("dataset_type"),
                        "prediction_target": meta.get("prediction_target"),
                        **{k: v for k, v in meta.items() if k not in (
                            "symbol", "timeframe", "algorithm", "model_type", "arch",
                            "epochs", "n_estimators", "indicators", "features", "feature_list",
                            "l2_features", "trade_features", "plp_features", "lookback",
                            "sequence_length", "window", "train_size", "train_split",
                            "dataset_type", "prediction_target"
                        )}
                    },
                    "_source": "metadata_json"
                }
        except Exception as e:
            print(f"[ML Registry] Warning: Could not parse metadata.json for {model_id}: {e}")

    # Fallback: basic info only (never emit bogus "N/A" strings that overwrite Studio symbol/timeframe)
    return {
        "model_name": db_model.name,
        "market_type": market_type,
        "symbol": None,
        "timeframe": None,
        "algorithm": db_model.model_type,
        "config": {}
    }

@router.get("/{model_id}/explainability")
def get_model_explainability(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Get the explainability data for the currently active version of a model.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id, 
        models.CustomMLModel.user_id == current_user.id
    ).first()
    
    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    if not db_model.active_version_id:
        raise HTTPException(status_code=400, detail="Model has no active version")

    version = db.query(models.ModelVersion).filter(models.ModelVersion.id == db_model.active_version_id).first()
    if not version:
        raise HTTPException(status_code=404, detail="Active version not found")

    if not version.explainability:
        return {} # No explainability data available yet

    return version.explainability


@router.get("/{model_id}/download")
def download_model(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Download the active version file of a model.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id,
        models.CustomMLModel.user_id == current_user.id
    ).first()

    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    if not db_model.active_version_id:
        raise HTTPException(status_code=400, detail="Model has no active version set")

    version = db.query(models.ModelVersion).filter(
        models.ModelVersion.id == db_model.active_version_id
    ).first()

    if not version:
        raise HTTPException(status_code=404, detail="Active version record not found")

    if version.status != models.ModelStatus.READY:
        raise HTTPException(status_code=400, detail="Model is not ready for download yet")

    file_path = version.file_path
    if not file_path or not os.path.exists(file_path):
        from app.services.training_deploy_service import TrainingDeployService
        resolved_path = TrainingDeployService._resolve_model_artifact_path(file_path)
        if resolved_path and os.path.exists(resolved_path):
            file_path = resolved_path
            version.file_path = resolved_path
            db.commit()
        else:
            raise HTTPException(status_code=404, detail="Model file not found on server")

    dir_path = os.path.dirname(file_path)
    safe_model_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in db_model.name)

    # Stream ZIP via SpooledTemporaryFile (spills to disk >16MB instead of holding huge models in RAM)
    # Guard strictly so we never zip shared UPLOAD_DIR or user_<id> folders containing sibling models
    spooled = tempfile.SpooledTemporaryFile(max_size=16 * 1024 * 1024)
    try:
        with zipfile.ZipFile(spooled, "w", zipfile.ZIP_DEFLATED) as zip_file:
            if _is_dedicated_model_subdir(dir_path):
                for root, _, files in os.walk(dir_path):
                    for fname in sorted(files):
                        full_path = os.path.join(root, fname)
                        if os.path.isfile(full_path):
                            arcname = os.path.relpath(full_path, dir_path)
                            zip_file.write(full_path, arcname=arcname)
            else:
                # Flat file directly inside UPLOAD_DIR or user_<id>: include ONLY this file + its specific companions
                added = set()
                stem, _ = os.path.splitext(file_path)
                specific_candidates = [
                    file_path,
                    getattr(version, "metadata_path", None),
                    f"{stem}.json",
                    f"{stem}.scaler",
                    f"{stem}.scaler_y",
                    f"{stem}.pca",
                ]
                for cand in specific_candidates:
                    if not cand or not os.path.isfile(cand):
                        continue
                    real_cand = os.path.realpath(cand)
                    if real_cand in added:
                        continue
                    added.add(real_cand)
                    zip_file.write(cand, arcname=os.path.basename(cand))
        spooled.seek(0)
    except Exception:
        spooled.close()
        raise

    def _iter_zip_chunks():
        try:
            while True:
                chunk = spooled.read(64 * 1024)
                if not chunk:
                    break
                yield chunk
        finally:
            spooled.close()

    download_filename = f"{safe_model_name}_v{version.version:.1f}_complete_bundle.zip"

    return StreamingResponse(
        _iter_zip_chunks(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename={download_filename}"},
    )


@router.get("/{model_id}/dataset/download")
def download_model_dataset(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Download the dataset snapshot used to train the active version of a model.
    """
    db_model = db.query(models.CustomMLModel).filter(
        models.CustomMLModel.id == model_id,
        models.CustomMLModel.user_id == current_user.id
    ).first()

    if not db_model:
        raise HTTPException(status_code=404, detail="Model not found")

    if not db_model.active_version_id:
        raise HTTPException(status_code=400, detail="Model has no active version set")

    version = db.query(models.ModelVersion).filter(
        models.ModelVersion.id == db_model.active_version_id
    ).first()

    if not version:
        raise HTTPException(status_code=404, detail="Active version record not found")
        
    dataset_path = version.dataset_path
    if not dataset_path or not os.path.exists(dataset_path):
        raise HTTPException(status_code=404, detail="Dataset snapshot not found for this version. It may have been trained before DVC was enabled.")

    safe_model_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in db_model.name)
    download_filename = f"{safe_model_name}_v{version.version:.1f}_dataset.csv"

    return FileResponse(
        path=dataset_path,
        filename=download_filename,
        media_type="text/csv",
    )

@router.websocket("/ws/inference/{model_id}/{exchange_id}/{symbol:path}")
async def ml_inference_stream(websocket: WebSocket, model_id: str, exchange_id: str, symbol: str):
    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
        if not user.is_superuser:
            owned_model = db.query(models.CustomMLModel).filter(
                models.CustomMLModel.id == model_id,
                models.CustomMLModel.user_id == user.id,
            ).first()
            if not owned_model:
                await websocket.close(code=4003, reason="Model access denied")
                return
    finally:
        db.close()

    await websocket.accept()

    # Dedicated per-connection inference session (isolated state/throttle, read-only shared model bundle cache)
    session_engine = LiveInferenceEngine()
    if not session_engine.load_model(model_id):
        await websocket.send_json({"error": f"Failed to load model {model_id}"})
        await websocket.close(code=1011, reason="Model load failed")
        return

    redis = redis_manager.get_redis()
    if not redis:
        await websocket.close(code=1011, reason="Redis connection failed")
        return
        
    internal_exchange_id = exchange_id.lower()
    if internal_exchange_id == 'kucoin' and ':' in symbol:
        internal_exchange_id = 'kucoinfutures'
    elif internal_exchange_id == 'kraken' and ':' in symbol:
        internal_exchange_id = 'krakenfutures'
        
    channel_name = f"market_depth_stream:{internal_exchange_id}:{symbol}"
    pubsub = redis.pubsub()
    await pubsub.subscribe(channel_name)
    
    async def redis_listener():
        try:
            async for message in pubsub.listen():
                if message["type"] == "message":
                    data = message["data"]
                    try:
                        payload = json.loads(data)
                        
                        # Process market data through isolated session inference engine
                        prediction = session_engine.process_market_data(payload)
                        if prediction:
                            await websocket.send_json({
                                "event": "AI_PREDICTION",
                                "model_id": model_id,
                                "symbol": symbol,
                                "prediction": prediction,
                                "timestamp": int(time.time() * 1000)
                            })
                    except Exception as e:
                        print(f"Inference websocket error processing message: {e}")
        except Exception:
            pass

    async def client_listener():
        try:
            while True:
                await websocket.receive_text()
        except Exception:
            pass

    redis_task = asyncio.create_task(redis_listener())
    client_task = asyncio.create_task(client_listener())
    
    done, pending = await asyncio.wait(
        [redis_task, client_task],
        return_when=asyncio.FIRST_COMPLETED
    )
    
    for task in pending:
        task.cancel()
    
    await pubsub.unsubscribe(channel_name)
