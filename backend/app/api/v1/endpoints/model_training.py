import os
import re
import glob
import time
import uuid
import asyncio
import datetime
import subprocess
import threading
from typing import List, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from app.services.websocket_manager import manager

from app import models, schemas
from app.api import deps
from app.core.storage_isolation import sanitize_filename, ensure_within_directory
from app.core.task_ownership import register_task_owner
from app.db.session import get_db, SessionLocal
from app.services.notification import NotificationService
from pydantic import BaseModel

_STUBBED_EXPERIMENTAL_ALGOS = {"MuZero", "Meta-RL", "HRL", "MAPPO", "GAIL"}
_COLLECTOR_ALGORITHMS = {"L2 Data Collector", "Hybrid Data Collector"}


def _is_collector_job(job: models.ModelTrainingJob) -> bool:
    if job.algorithm in _COLLECTOR_ALGORITHMS:
        return True
    if str(job.id or "").startswith(("l2_job_", "hybrid_job_")):
        return True
    if isinstance(job.config, dict) and job.config.get("dataset_type") in ("l2_collector", "hybrid_collector"):
        return True
    return False


def _send_telegram_in_background(user_id: int, telegram_msg: str) -> None:
    """Best-effort Telegram dispatch using a dedicated short-lived DB session."""
    bg_db = SessionLocal()
    try:
        asyncio.run(
            NotificationService.send_message(
                bg_db,
                user_id,
                telegram_msg,
                parse_mode="Markdown",
                in_app_category="ml_training",
                skip_in_app=True,
            )
        )
    except Exception as exc:
        print(f"Failed to send telegram notification: {exc}")
    finally:
        bg_db.close()


def _reap_subprocess(proc: subprocess.Popen) -> None:
    """Wait on detached collector subprocesses in a daemon thread so they never linger as zombies."""
    def _wait():
        try:
            proc.wait()
        except Exception:
            pass
    threading.Thread(target=_wait, daemon=True).start()


def _set_job_ctrl_marker(job_id: str, state: str, run_gen: int, ttl_seconds: int = 86400) -> None:
    """Write Redis generation-fenced control marker job_ctrl:{job_id} = '<STATE>:<run_gen>'."""
    try:
        from app import utils
        r = utils.get_redis_client()
        if r is not None:
            r.set(f"job_ctrl:{job_id}", f"{state}:{int(run_gen)}", ex=ttl_seconds)
    except Exception as exc:
        print(f"Failed to set job_ctrl marker for {job_id}: {exc}")


def _set_abort_marker(job_id: str, reason: str, ttl_seconds: int = 86400) -> None:
    """Write Redis abort marker abort_task:{job_id} so in-flight workers bail immediately."""
    try:
        from app import utils
        r = utils.get_redis_client()
        if r is not None:
            r.set(f"abort_task:{job_id}", reason, ex=ttl_seconds)
    except Exception:
        pass


def _clear_abort_marker(job_id: str) -> None:
    """Clear Redis abort_task:{job_id} marker on resume."""
    try:
        from app import utils
        r = utils.get_redis_client()
        if r is not None:
            r.delete(f"abort_task:{job_id}")
    except Exception:
        pass


def _sanitize_training_config(
    raw_config: Optional[dict],
    db: Session,
    current_user: models.User,
) -> dict:
    """Validate ownership of retrain targets and sanitize file/path config entries."""
    cfg = dict(raw_config or {})

    # Never trust client-supplied filesystem paths for model checkpoints
    cfg.pop("previous_model_path", None)

    target_model_id = cfg.get("target_model_id") or cfg.get("incremental_retrain_model_id")
    if target_model_id:
        target_model_id = str(target_model_id).strip()
        owned = (
            db.query(models.CustomMLModel)
            .filter(
                models.CustomMLModel.id == target_model_id,
                models.CustomMLModel.user_id == current_user.id,
            )
            .first()
        )
        if not owned:
            raise HTTPException(status_code=404, detail="Target model not found")
        if (owned.market_type or "crypto").strip().lower() == "forex":
            raise HTTPException(
                status_code=400,
                detail="Forex models are isolated from Crypto training workflows",
            )
        if "target_model_id" in cfg:
            cfg["target_model_id"] = target_model_id
        if "incremental_retrain_model_id" in cfg:
            cfg["incremental_retrain_model_id"] = target_model_id

    file_specs = [
        ("merged_file", (".csv",)),
        ("l2_snapshot_file", (".parquet", ".csv")),
        ("hybrid_snapshot_file", (".parquet", ".csv")),
        ("trade_file", (".csv", ".parquet")),
    ]
    for key, allowed_exts in file_specs:
        val = cfg.get(key)
        if val:
            try:
                cfg[key] = sanitize_filename(str(val), allowed_extensions=allowed_exts)
            except ValueError:
                raise HTTPException(status_code=400, detail=f"Invalid {key}: path traversal or unsupported extension")

    return cfg


class SuggestFeaturesRequest(BaseModel):
    symbol: str

class PredictRequest(BaseModel):
    model_id: str
    symbol: Optional[str] = None   # Override symbol (optional)
    sequence_length: Optional[int] = None # Sequence length for dynamic analysis

class CorrelationMatrixRequest(BaseModel):
    features: List[str]
    symbol: Optional[str] = "BTC/USDT"
    timeframe: Optional[str] = "1h"
    exchange: Optional[str] = "binance"
    data_source: Optional[str] = "ohlcv"

# Backward-compatible alias
CorrelationRequest = CorrelationMatrixRequest

class FormulaValidationRequest(BaseModel):
    formula: str

class AutoMLRequest(BaseModel):
    symbol: Optional[str] = None
    timeframe: Optional[str] = None
    dataset_type: Optional[str] = None
    exchange: Optional[str] = "binance"

router = APIRouter()


@router.post("/train", response_model=schemas.TrainingJobResponse)
def start_training_job(
    *,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
    job_in: schemas.TrainingJobCreate,
    background_tasks: BackgroundTasks,
) -> Any:
    """
    Start a new Auto-ML Crypto training job.
    """
    from app.core.quotas import check_ml_training_access
    check_ml_training_access(current_user)

    algo = (job_in.algorithm or "").strip()
    if algo in _STUBBED_EXPERIMENTAL_ALGOS:
        raise HTTPException(
            status_code=400,
            detail=f"{algo} is marked Experimental / Coming Soon and disabled to prevent dummy model deployment.",
        )

    market_type = (job_in.market_type or "crypto").strip().lower()
    if market_type == "forex":
        raise HTTPException(
            status_code=400,
            detail="Use /forex-model-training endpoints for Forex training jobs.",
        )

    safe_config = _sanitize_training_config(job_in.config, db=db, current_user=current_user)
    job_id = f"train_{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}"
    celery_task_id = f"{job_id}_{uuid.uuid4().hex[:6]}"
    safe_config["celery_task_id"] = celery_task_id
    safe_config["run_gen"] = 0

    job = models.ModelTrainingJob(
        id=job_id,
        user_id=current_user.id,
        symbol=job_in.symbol,
        timeframe=job_in.timeframe,
        algorithm=algo,
        market_type=market_type,
        config=safe_config,
        status=models.TrainingStatus.PENDING,
        progress=0.0,
        logs=["Job queued for execution..."],
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    # Register task ownership and initial generation marker before dispatch
    register_task_owner(celery_task_id, current_user.id)
    register_task_owner(job_id, current_user.id)
    _clear_abort_marker(job_id)
    _set_job_ctrl_marker(job_id, "RUN", 0)

    try:
        from app.tasks import celery_train_model_task
        celery_train_model_task.apply_async(args=[job_id], task_id=celery_task_id, queue="heavy")
    except Exception as exc:
        job.status = models.TrainingStatus.FAILED
        job.error_message = f"Failed to enqueue training job: {exc}"
        logs = list(job.logs) if job.logs else []
        logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] ❌ Failed to enqueue Celery task: {exc}")
        job.logs = logs
        flag_modified(job, "logs")
        db.commit()
        raise HTTPException(status_code=503, detail=f"Training queue unavailable: {exc}")

    return job


@router.get("/jobs", response_model=List[schemas.TrainingJobResponse])
def list_training_jobs(
    limit: Optional[int] = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    List Crypto training jobs for the current user (optional limit/offset pagination).
    """
    query = (
        db.query(models.ModelTrainingJob)
        .filter(
            models.ModelTrainingJob.user_id == current_user.id,
            models.ModelTrainingJob.market_type != "forex",
        )
        .order_by(models.ModelTrainingJob.created_at.desc())
    )
    if offset:
        query = query.offset(offset)
    if limit is not None:
        query = query.limit(limit)
    return query.all()


@router.get("/jobs/{job_id}", response_model=schemas.TrainingJobResponse)
def get_training_job_status(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Get the status and logs of a specific Crypto training job.
    """
    job = db.query(models.ModelTrainingJob).filter(
        models.ModelTrainingJob.id == job_id,
        models.ModelTrainingJob.user_id == current_user.id,
        models.ModelTrainingJob.market_type != "forex",
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")
    return job


@router.post("/jobs/{job_id}/cancel", response_model=schemas.TrainingJobResponse)
def cancel_training_job(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Cancel an ongoing Crypto training job.
    """
    job = db.query(models.ModelTrainingJob).filter(
        models.ModelTrainingJob.id == job_id,
        models.ModelTrainingJob.user_id == current_user.id,
        models.ModelTrainingJob.market_type != "forex",
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")

    if job.status in [models.TrainingStatus.COMPLETED, models.TrainingStatus.FAILED]:
        raise HTTPException(status_code=400, detail="Job is already finished")

    cfg = dict(job.config) if isinstance(job.config, dict) else {}
    new_run_gen = int(cfg.get("run_gen", 0) or 0) + 1
    cfg["run_gen"] = new_run_gen
    job.config = cfg
    flag_modified(job, "config")

    job.status = models.TrainingStatus.FAILED
    job.error_message = "Training cancelled by user."

    logs = list(job.logs) if job.logs else []
    logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] 🛑 Training cancelled by user.")
    job.logs = logs
    flag_modified(job, "logs")

    db.commit()
    db.refresh(job)

    # Fence any in-flight worker immediately via Redis before revoking Celery task
    _set_abort_marker(job_id, f"CANCELLED:{new_run_gen}")
    _set_job_ctrl_marker(job_id, "CANCELLED", new_run_gen)

    # Terminate the underlying Celery task using stored celery_task_id (falling back to job_id)
    if not _is_collector_job(job):
        from app.celery_app import celery_app
        revoke_target = cfg.get("celery_task_id") or job_id
        try:
            celery_app.control.revoke(revoke_target, terminate=True, signal='SIGTERM')
        except Exception as e:
            print(f"Failed to revoke celery task {revoke_target}: {e}")
    _emit_training_job_event(
        job=job,
        title=f"Training Cancelled: {job.symbol}",
        message=f"Algorithm: {job.algorithm} | Job ID: {job.id}",
        event_type="job_cancelled",
        severity="warning",
    )
    return job


def _emit_training_job_event(job, title: str, message: str, event_type: str, severity: str = "info"):
    """Best-effort in-app ml_training emit for training job lifecycle endpoints."""
    try:
        from app.services.system_notification_service import SystemNotificationService

        SystemNotificationService.emit_sync(
            user_id=job.user_id,
            category="ml_training",
            title=title,
            message=message,
            event_type=event_type,
            severity=severity,
            meta={
                "job_id": job.id,
                "model_id": job.output_model_id,
                "symbol": job.symbol,
                "algorithm": job.algorithm,
            },
        )
    except Exception:
        pass


@router.post("/jobs/{job_id}/pause", response_model=schemas.TrainingJobResponse)
def pause_training_job(
    job_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Pause an ongoing Crypto training job gracefully.
    """
    job = db.query(models.ModelTrainingJob).filter(
        models.ModelTrainingJob.id == job_id,
        models.ModelTrainingJob.user_id == current_user.id,
        models.ModelTrainingJob.market_type != "forex",
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")

    if job.status not in [models.TrainingStatus.RUNNING, models.TrainingStatus.PENDING]:
        raise HTTPException(status_code=400, detail="Only running or pending jobs can be paused")

    cfg = dict(job.config) if isinstance(job.config, dict) else {}
    new_run_gen = int(cfg.get("run_gen", 0) or 0) + 1
    cfg["run_gen"] = new_run_gen
    job.config = cfg
    flag_modified(job, "config")

    job.status = models.TrainingStatus.PAUSED

    logs = list(job.logs) if job.logs else []
    logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] ⏸️ Pause requested. Waiting for engine to save checkpoint and exit gracefully...")
    job.logs = logs
    flag_modified(job, "logs")

    db.commit()
    db.refresh(job)

    # Atomically fence any in-flight worker even if Resume happens seconds later
    _set_abort_marker(job_id, f"PAUSED:{new_run_gen}")
    _set_job_ctrl_marker(job_id, "PAUSED", new_run_gen)

    _emit_training_job_event(
        job=job,
        title=f"Training Paused: {job.symbol}",
        message=f"Algorithm: {job.algorithm} | Job ID: {job.id}",
        event_type="job_paused",
        severity="info",
    )

    telegram_msg = (
        f"⏸️ *Training Paused*\n"
        f"━━━━━━━━━━━━━━━━━━\n"
        f"🤖 *Job ID:* `{job.id}`\n"
        f"📈 *Symbol:* {job.symbol}\n"
        f"⚙️ *Algorithm:* {job.algorithm}\n"
        f"━━━━━━━━━━━━━━━━━━\n"
        f"Your model training has been gracefully paused."
    )
    background_tasks.add_task(_send_telegram_in_background, current_user.id, telegram_msg)

    return job


@router.post("/jobs/{job_id}/resume", response_model=schemas.TrainingJobResponse)
def resume_training_job(
    job_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Resume a paused or failed Crypto training job using a fresh Celery task_id.
    """
    from app.core.quotas import check_ml_training_access
    check_ml_training_access(current_user)

    job = db.query(models.ModelTrainingJob).filter(
        models.ModelTrainingJob.id == job_id,
        models.ModelTrainingJob.user_id == current_user.id,
        models.ModelTrainingJob.market_type != "forex",
    ).first()
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")

    if _is_collector_job(job):
        raise HTTPException(status_code=400, detail="Data collector jobs cannot be resumed; start a new collection.")

    if job.algorithm in _STUBBED_EXPERIMENTAL_ALGOS:
        raise HTTPException(
            status_code=400,
            detail=f"{job.algorithm} is marked Experimental / Coming Soon and cannot be resumed.",
        )

    if job.status == models.TrainingStatus.COMPLETED or job.output_model_id:
        raise HTTPException(
            status_code=409,
            detail="Job has already completed and registered an output model.",
        )

    if job.status in [models.TrainingStatus.RUNNING, models.TrainingStatus.PENDING]:
        raise HTTPException(status_code=400, detail="Job is already pending or running")

    new_celery_task_id = f"{job_id}_{uuid.uuid4().hex[:6]}"
    cfg = dict(job.config) if isinstance(job.config, dict) else {}
    new_run_gen = int(cfg.get("run_gen", 0) or 0) + 1
    cfg["run_gen"] = new_run_gen
    cfg["celery_task_id"] = new_celery_task_id
    job.config = cfg
    flag_modified(job, "config")

    job.status = models.TrainingStatus.PENDING
    job.error_message = None

    logs = list(job.logs) if job.logs else []
    logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] ▶️ Resume requested. Queuing job...")
    job.logs = logs
    flag_modified(job, "logs")

    db.commit()
    db.refresh(job)

    register_task_owner(new_celery_task_id, current_user.id)
    register_task_owner(job_id, current_user.id)
    _clear_abort_marker(job_id)
    _set_job_ctrl_marker(job_id, "RUN", new_run_gen)

    try:
        from app.tasks import celery_train_model_task
        celery_train_model_task.apply_async(args=[job_id], task_id=new_celery_task_id, queue="heavy")
    except Exception as exc:
        job.status = models.TrainingStatus.FAILED
        job.error_message = f"Failed to enqueue resumed job: {exc}"
        logs = list(job.logs) if job.logs else []
        logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] ❌ Failed to enqueue resumed Celery task: {exc}")
        job.logs = logs
        flag_modified(job, "logs")
        db.commit()
        raise HTTPException(status_code=503, detail=f"Training queue unavailable: {exc}")

    _emit_training_job_event(
        job=job,
        title=f"Training Resumed: {job.symbol}",
        message=f"Algorithm: {job.algorithm} | Job ID: {job.id}",
        event_type="job_resumed",
        severity="info",
    )

    telegram_msg = (
        f"▶️ *Training Resumed*\n"
        f"━━━━━━━━━━━━━━━━━━\n"
        f"🤖 *Job ID:* `{job.id}`\n"
        f"📈 *Symbol:* {job.symbol}\n"
        f"⚙️ *Algorithm:* {job.algorithm}\n"
        f"━━━━━━━━━━━━━━━━━━\n"
        f"Your model training has been successfully resumed."
    )
    background_tasks.add_task(_send_telegram_in_background, current_user.id, telegram_msg)

    return job


@router.post("/suggest-features")
def suggest_l2_features(
    request: SuggestFeaturesRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Analyzes live L2 orderbook data and suggests optimal features to avoid overfitting.
    """
    from app.services.auto_feature_selector import suggest_optimal_features
    result = suggest_optimal_features(request.symbol, db)
    if "error" in result:
        raise HTTPException(status_code=400, detail=result["error"])
    return result


@router.websocket("/ws/training-visualizer")
async def websocket_training_visualizer(websocket: WebSocket, token: Optional[str] = None):
    """
    WebSocket endpoint for the Dataset Visualizer (strictly scoped per user).
    Streams live ticks from the scraper and final merged dataset via Redis task_updates bridge.
    """
    from app.core.ws_auth import authenticate_websocket
    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db, query_token=token)
        if not user:
            return
        user_id = int(user.id)
    finally:
        db.close()

    channel_id = f"training_visualizer_user_{user_id}"
    await manager.connect(websocket, channel_id=channel_id)
    try:
        while True:
            # Keep connection alive
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id=channel_id)
    except Exception:
        manager.disconnect(websocket, channel_id=channel_id)


@router.post("/predict")
def predict_signal(
    request: PredictRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Generate a live prediction signal for a registered ML model.
    Supports all model types: Random Forest, XGBoost, LightGBM, CatBoost,
    LSTM, GRU, 1D-CNN, DeepLOB, Transformer.
    
    Returns: { signal, confidence, price, symbol, algorithm, timestamp }
    """
    if not current_user.is_superuser:
        owned_model = db.query(models.CustomMLModel).filter(
            models.CustomMLModel.id == request.model_id,
            models.CustomMLModel.user_id == current_user.id,
        ).first()
        if not owned_model:
            raise HTTPException(status_code=404, detail="Model not found")

    from app.services.ml_predictor import predict

    try:
        result = predict(
            model_id=request.model_id,
            symbol_override=request.symbol,
            db=db,
            sequence_length=request.sequence_length
        )
        return result
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {str(e)}")


@router.post("/start-l2-collector", response_model=schemas.TrainingJobResponse)
def start_l2_collector(
    request: schemas.StartL2CollectorRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Start the L2 Orderbook Data Collector script in the background.
    """
    from app.core.quotas import check_ml_training_access

    check_ml_training_access(current_user)
    clean_symbol = (request.symbol or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9/_:-]{3,25}", clean_symbol):
        raise HTTPException(status_code=400, detail="Invalid symbol format")
    target_rows = max(100, min(int(request.target_rows), 5_000_000))

    # Create a job to track progress
    job_id = f"l2_job_{uuid.uuid4().hex[:8]}"
    new_job = models.ModelTrainingJob(
        id=job_id,
        user_id=current_user.id,
        symbol=clean_symbol,
        timeframe="Tick",
        algorithm="L2 Data Collector",
        market_type="crypto",
        status=models.TrainingStatus.RUNNING,
        progress=0.0,
        config={"target_rows": target_rows, "dataset_type": "l2_collector"},
        logs=[f"[{datetime.datetime.utcnow().strftime('%H:%M:%S')}] Started L2 Collector for {clean_symbol} with target {target_rows}"],
    )
    db.add(new_job)
    db.commit()
    db.refresh(new_job)

    script_path = os.path.join(os.getcwd(), "scripts", "l2_collector.py")

    # Run the collector in a non-blocking subprocess and reap on exit to avoid zombies
    try:
        proc = subprocess.Popen(
            ["python", script_path, "--symbol", clean_symbol.lower(), "--target", str(target_rows), "--job_id", job_id],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        _reap_subprocess(proc)
        return new_job
    except Exception as e:
        new_job.status = models.TrainingStatus.FAILED
        new_job.error_message = f"Failed to start collector subprocess: {str(e)}"
        db.commit()
        raise HTTPException(status_code=500, detail=f"Failed to start collector: {str(e)}")


@router.get("/l2-snapshots", response_model=List[str])
def list_l2_snapshots(
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    List all completed L2 snapshot .parquet files (excluding in-progress temp chunks).
    """
    data_dir = os.path.join(os.getcwd(), "data", "raw", "l2_snapshots")
    if not os.path.exists(data_dir):
        return []

    pattern = os.path.join(data_dir, "*.parquet")
    files = [f for f in glob.glob(pattern) if "_temp_chunk_" not in os.path.basename(f)]
    files.sort(key=os.path.getmtime, reverse=True)
    return [os.path.basename(f) for f in files]


@router.delete("/l2-snapshots/{filename}")
def delete_l2_snapshot(
    filename: str,
    current_user: models.User = Depends(deps.get_current_active_superuser),
):
    """
    Delete a downloaded L2 snapshot .parquet file (Owner/Superuser only).
    """
    base_dir = os.path.join(os.getcwd(), "data", "raw", "l2_snapshots")
    try:
        safe_name = sanitize_filename(filename, allowed_extensions=(".parquet",))
        file_path = ensure_within_directory(base_dir, os.path.join(base_dir, safe_name))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")

    try:
        os.remove(file_path)
        return {"status": "success", "message": f"Deleted {safe_name}"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete file: {str(e)}")


@router.post("/start-hybrid-collector", response_model=schemas.TrainingJobResponse)
def start_hybrid_collector(
    request: schemas.StartHybridCollectorRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Start the Hybrid L2+Trades Data Collector script in the background.
    """
    from app.core.quotas import check_ml_training_access

    check_ml_training_access(current_user)
    clean_symbol = (request.symbol or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9/_:-]{3,25}", clean_symbol):
        raise HTTPException(status_code=400, detail="Invalid symbol format")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,20}", str(request.resolution or "")):
        raise HTTPException(status_code=400, detail="Invalid resolution")
    target_rows = max(100, min(int(request.target_rows), 5_000_000))
    if request.trigger_type and not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", str(request.trigger_type)):
        raise HTTPException(status_code=400, detail="Invalid trigger_type")
    if request.schedule_time and not re.fullmatch(r"[0-9T:Z .-]{1,32}", str(request.schedule_time)):
        raise HTTPException(status_code=400, detail="Invalid schedule_time")

    # Create a job to track progress
    job_id = f"hybrid_job_{uuid.uuid4().hex[:8]}"
    new_job = models.ModelTrainingJob(
        id=job_id,
        user_id=current_user.id,
        symbol=clean_symbol,
        timeframe="Tick",
        algorithm="Hybrid Data Collector",
        market_type="crypto",
        status=models.TrainingStatus.RUNNING,
        progress=0.0,
        config={"target_rows": target_rows, "dataset_type": "hybrid_collector"},
        logs=[f"[{datetime.datetime.utcnow().strftime('%H:%M:%S')}] Started Hybrid Collector for {clean_symbol} with target {target_rows}"],
    )
    db.add(new_job)
    db.commit()
    db.refresh(new_job)

    script_path = os.path.join(os.getcwd(), "scripts", "hybrid_collector.py")

    # Run the collector in a non-blocking subprocess and reap on exit to avoid zombies
    try:
        cmd = ["python", script_path, "--symbol", clean_symbol.lower(), "--target", str(target_rows), "--job_id", job_id, "--resolution", request.resolution]

        if request.trigger_type:
            cmd.extend(["--trigger_type", request.trigger_type])
        if request.trigger_value:
            cmd.extend(["--trigger_value", str(float(request.trigger_value))])
        if request.schedule_time:
            cmd.extend(["--schedule_time", request.schedule_time])

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        _reap_subprocess(proc)
        return new_job
    except Exception as e:
        new_job.status = models.TrainingStatus.FAILED
        new_job.error_message = f"Failed to start hybrid collector subprocess: {str(e)}"
        db.commit()
        raise HTTPException(status_code=500, detail=f"Failed to start hybrid collector: {str(e)}")


@router.get("/hybrid-snapshots", response_model=List[str])
def list_hybrid_snapshots(
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    List all completed hybrid snapshot .parquet files (excluding in-progress temp chunks).
    """
    data_dir = os.path.join(os.getcwd(), "data", "raw", "hybrid_snapshots")
    if not os.path.exists(data_dir):
        return []

    pattern = os.path.join(data_dir, "*.parquet")
    files = [f for f in glob.glob(pattern) if "_temp_chunk_" not in os.path.basename(f)]
    files.sort(key=os.path.getmtime, reverse=True)
    return [os.path.basename(f) for f in files]


@router.delete("/hybrid-snapshots/{filename}")
def delete_hybrid_snapshot(
    filename: str,
    current_user: models.User = Depends(deps.get_current_active_superuser),
):
    """
    Delete a downloaded hybrid snapshot .parquet file (Owner/Superuser only).
    """
    base_dir = os.path.join(os.getcwd(), "data", "raw", "hybrid_snapshots")
    try:
        safe_name = sanitize_filename(filename, allowed_extensions=(".parquet",))
        file_path = ensure_within_directory(base_dir, os.path.join(base_dir, safe_name))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")

    try:
        os.remove(file_path)
        return {"status": "success", "message": f"Deleted {safe_name}"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete file: {str(e)}")


@router.post("/correlation-matrix")
def get_correlation_matrix(
    request: CorrelationMatrixRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    from app.services.advanced_features_service import calculate_correlation_matrix
    if len(request.features or []) > 60:
        raise HTTPException(status_code=400, detail="Maximum 60 features allowed per correlation matrix request")
    try:
        return calculate_correlation_matrix(
            request.features,
            symbol=request.symbol or "BTC/USDT",
            timeframe=request.timeframe or "1h",
            exchange=request.exchange or "binance",
            data_source=request.data_source or "ohlcv",
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/validate-custom-formula")
def validate_formula(request: FormulaValidationRequest, current_user: models.User = Depends(deps.get_current_user)):
    from app.services.advanced_features_service import validate_custom_formula
    result = validate_custom_formula(request.formula)
    if not result.get("valid"):
        raise HTTPException(status_code=400, detail=result.get("error", "Invalid formula"))
    return result


@router.post("/automl-feature-selection")
def automl_select(request: AutoMLRequest, current_user: models.User = Depends(deps.get_current_user)):
    from app.services.advanced_features_service import run_automl_feature_selection
    try:
        return run_automl_feature_selection(
            request.symbol,
            request.timeframe,
            request.dataset_type,
            exchange=request.exchange or "binance",
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/optimal-volume-threshold")
async def get_optimal_volume_threshold(
    symbol: str,
    current_user: models.User = Depends(deps.get_current_user)
):
    """
    Calculate optimal volume threshold based on recent 24h market data.
    """
    exchange = None
    try:
        import ccxt.async_support as ccxt
        exchange = ccxt.binance()
        # Fetch last 24h of 5m candles
        since = int((time.time() - 24 * 60 * 60) * 1000)
        ohlcv = await exchange.fetch_ohlcv(symbol, '5m', since=since, limit=288)

        if not ohlcv:
            return {"optimal_threshold": 10.0}

        import pandas as pd
        df = pd.DataFrame(ohlcv, columns=['timestamp', 'open', 'high', 'low', 'close', 'volume'])

        # Average volume per 5m
        avg_vol = float(df['volume'].mean())

        # For RL, we might want roughly 1 bar per minute on average
        optimal = round(avg_vol / 5.0, 2)
        if optimal < 1:
            optimal = 1.0

        return {"optimal_threshold": optimal, "avg_5m_volume": avg_vol}

    except Exception as e:
        print(f"Error calculating optimal threshold: {e}")
        return {"optimal_threshold": 10.0}
    finally:
        if exchange is not None:
            try:
                await exchange.close()
            except Exception:
                pass
