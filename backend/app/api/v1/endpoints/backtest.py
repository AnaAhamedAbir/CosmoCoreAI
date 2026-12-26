from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from celery.result import AsyncResult
from sqlalchemy.orm import Session
from typing import Optional
import os
import uuid
import pandas as pd

from app import models, schemas, utils
from app.api import deps
from app.celery_app import celery_app
from app.core.quotas import check_and_increment_backtest_quota, get_backtest_quota_status
from app.core.rate_limiter import rate_limit_by_ip
from app.core.storage_isolation import (
    ensure_within_directory,
    get_user_scoped_dir,
    resolve_user_file_path,
    sanitize_filename,
)
from app.core.task_ownership import get_task_owner, register_task_owner, verify_task_access
from app.services.backtest_engine import (
    MAX_GRID_COMBINATIONS,
    count_grid_combinations,
    decompress_backtest_snapshot,
)
from app.services.report_generator import (
    REPORT_DIR,
    build_report_filename,
    generate_report,
    get_report_target_dir,
)
from app.tasks import (
    download_candles_task,
    download_trades_task,
    publish_task_status,
    run_backtest_task,
    run_batch_backtest_task,
    run_optimization_task,
    run_walk_forward_task,
)

router = APIRouter()

REPORTS_DIR = REPORT_DIR
DATA_FEED_DIR = "app/data_feeds"


def _store_task_meta(task_id: str, user_id: int, task_type: str) -> None:
    """Register task ownership & task_type in Redis BEFORE dispatching to Celery (prevents race)."""
    register_task_owner(task_id, user_id)
    try:
        r = utils.get_redis_client()
        r.set(f"task_type:{task_id}", task_type, ex=86400)
    except Exception:
        pass


def _get_stored_task_type(task_id: str) -> Optional[str]:
    try:
        r = utils.get_redis_client()
        val = r.get(f"task_type:{task_id}")
        if isinstance(val, bytes):
            return val.decode("utf-8", errors="ignore")
        return str(val) if val else None
    except Exception:
        return None


def _has_task_access(task_id: str, current_user: models.User, db: Optional[Session] = None) -> bool:
    if verify_task_access(task_id, current_user.id, bool(current_user.is_superuser)):
        return True
    if db is not None:
        row = (
            db.query(models.Backtest.id)
            .filter(
                models.Backtest.task_id == task_id,
                models.Backtest.owner_id == current_user.id,
            )
            .first()
        )
        if row is not None:
            return True
    return False


def _assert_task_owner(task_id: str, current_user: models.User, db: Optional[Session] = None) -> None:
    if not _has_task_access(task_id, current_user, db=db):
        raise HTTPException(status_code=403, detail="Not authorized to access this task")


def _safe_custom_data_file(custom_data_file: Optional[str]) -> Optional[str]:
    if not custom_data_file:
        return None
    try:
        return sanitize_filename(custom_data_file, allowed_extensions=(".csv", ".parquet"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/quota")
def get_backtest_quota(
    current_user: models.User = Depends(deps.get_current_user),
):
    """Non-destructively read the authenticated user's daily backtest quota status."""
    return get_backtest_quota_status(current_user, max_grid_combinations=MAX_GRID_COMBINATIONS)


@router.post(
    "/run",
    dependencies=[Depends(rate_limit_by_ip("backtest_run", max_requests=20, window_seconds=60))],
)
def run_backtest(
    request: schemas.BacktestRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    safe_data_file = _safe_custom_data_file(request.custom_data_file)
    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "BACKTEST")

    run_backtest_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            strategy_name=request.strategy,
            initial_cash=request.initial_cash,
            params=request.params,
            start_date=request.start_date,
            end_date=request.end_date,
            custom_data_file=safe_data_file,
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            secondary_timeframe=request.secondary_timeframe,
            stop_loss=request.stop_loss,
            take_profit=request.take_profit,
            trailing_stop=request.trailing_stop,
            indicator_id=request.indicator_id,
            position_sizing=request.position_sizing,
            position_size_value=request.position_size_value,
            direction=request.direction,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    publish_task_status("BACKTEST", task_id, "processing", 0, user_id=current_user.id, stage="queued")
    return {"task_id": task_id, "status": "Processing"}


@router.post(
    "/walk-forward",
    dependencies=[Depends(rate_limit_by_ip("backtest_wfa", max_requests=8, window_seconds=60))],
)
def run_walk_forward(
    request: schemas.WalkForwardRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    params_dict = {
        k: (v.model_dump() if hasattr(v, 'model_dump') else v)
        for k, v in (request.params or {}).items()
    }
    if request.method == "grid":
        _, range_err = count_grid_combinations(params_dict)
        if range_err:
            raise HTTPException(status_code=400, detail=range_err)

    safe_data_file = _safe_custom_data_file(getattr(request, 'custom_data_file', None))
    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "WFA")

    run_walk_forward_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            strategy_name=request.strategy,
            initial_cash=request.initial_cash,
            params=params_dict,
            start_date=request.start_date,
            end_date=request.end_date,
            train_window_days=request.train_window_days,
            test_window_days=request.test_window_days,
            method=request.method,
            population_size=getattr(request, 'population_size', 20),
            generations=getattr(request, 'generations', 5),
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            opt_target=getattr(request, 'opt_target', 'profit'),
            min_trades=getattr(request, 'min_trades', 2),
            custom_data_file=safe_data_file,
            stop_loss=getattr(request, 'stop_loss', 0.0),
            take_profit=getattr(request, 'take_profit', 0.0),
            trailing_stop=getattr(request, 'trailing_stop', 0.0),
            position_sizing=getattr(request, 'position_sizing', 'percent'),
            position_size_value=getattr(request, 'position_size_value', 90.0),
            direction=getattr(request, 'direction', 'both'),
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    return {"task_id": task_id, "status": "Processing WFA"}


@router.post(
    "/batch",
    dependencies=[Depends(rate_limit_by_ip("backtest_batch", max_requests=8, window_seconds=60))],
)
def run_batch_backtest(
    request: schemas.BatchBacktestRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    safe_data_file = _safe_custom_data_file(getattr(request, 'custom_data_file', None))
    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "BATCH")

    run_batch_backtest_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            initial_cash=request.initial_cash,
            strategies=request.strategies,
            start_date=request.start_date,
            end_date=request.end_date,
            custom_data_file=safe_data_file,
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            secondary_timeframe=request.secondary_timeframe,
            stop_loss=request.stop_loss,
            take_profit=request.take_profit,
            trailing_stop=request.trailing_stop,
            position_sizing=request.position_sizing,
            position_size_value=request.position_size_value,
            direction=request.direction,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    publish_task_status("BACKTEST", task_id, "processing", 0, user_id=current_user.id, stage="queued")
    return {"task_id": task_id, "status": "Processing"}


@router.post(
    "/batch-run",
    dependencies=[Depends(rate_limit_by_ip("backtest_batch", max_requests=8, window_seconds=60))],
)
def run_batch_backtest_alias(
    request: schemas.BatchBacktestRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    return run_batch_backtest(request, current_user=current_user)


@router.get("/status/{task_id}")
def get_backtest_status(
    task_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    _assert_task_owner(task_id, current_user, db=db)
    task_result = AsyncResult(task_id)

    if task_result.state == 'PENDING':
        # Fall back to persistent DB snapshot when Redis 1h result TTL has expired
        q = db.query(models.Backtest).filter(models.Backtest.task_id == task_id)
        if not current_user.is_superuser:
            q = q.filter(models.Backtest.owner_id == current_user.id)
        row = q.first()
        if row is not None and row.result_snapshot_gz is not None:
            snap = decompress_backtest_snapshot(row.result_snapshot_gz)
            if snap is not None:
                return {
                    "task_id": task_id,
                    "status": "Completed",
                    "percent": 100,
                    "stage": "completed",
                    "result": snap,
                }
        if row is not None and row.status == "FAILED":
            return {
                "task_id": task_id,
                "status": "Failed",
                "percent": 0,
                "stage": "failed",
                "error": "Backtest failed",
                "result": None,
            }
        return {"task_id": task_id, "status": "Pending", "percent": 0, "stage": "queued", "result": None}

    elif task_result.state == 'PROGRESS':
        info = task_result.info if isinstance(task_result.info, dict) else {}
        return {
            "task_id": task_id,
            "status": "Processing",
            "percent": info.get('percent', 0),
            "current": info.get('current', 0),
            "total": info.get('total', 0),
            "message": info.get('status', ''),
            "stage": info.get('stage'),
            "result": None,
        }

    elif task_result.state == 'SUCCESS':
        res = task_result.result
        if isinstance(res, dict):
            if res.get("status") == "Revoked":
                return {"task_id": task_id, "status": "Revoked", "percent": 0, "message": res.get("message", "Stopped by user"), "result": res}
            if res.get("status") == "error" or ("error" in res and res.get("status") != "success"):
                err_msg = res.get("error") or res.get("message") or "Backtest failed"
                return {"task_id": task_id, "status": "Failed", "percent": 0, "stage": "failed", "error": str(err_msg), "result": res}
        return {"task_id": task_id, "status": "Completed", "percent": 100, "stage": "completed", "result": res}

    elif task_result.state == 'FAILURE':
        return {"task_id": task_id, "status": "Failed", "percent": 0, "stage": "failed", "error": str(task_result.result)}

    elif task_result.state == 'REVOKED':
        return {"task_id": task_id, "status": "Revoked", "percent": 0, "message": "Task revoked"}

    return {"task_id": task_id, "status": task_result.state}


@router.post(
    "/optimize",
    dependencies=[Depends(rate_limit_by_ip("backtest_optimize", max_requests=10, window_seconds=60))],
)
def run_optimization(
    request: schemas.OptimizationRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    params_dict = {
        k: (v.model_dump() if hasattr(v, 'model_dump') else v)
        for k, v in (request.params or {}).items()
    }
    if request.method == "grid":
        combo_count, range_err = count_grid_combinations(params_dict)
        if range_err:
            raise HTTPException(status_code=400, detail=range_err)
        if combo_count == 0:
            raise HTTPException(status_code=400, detail="At least one tunable parameter range is required.")

    safe_data_file = _safe_custom_data_file(getattr(request, 'custom_data_file', None))
    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "OPTIMIZE")

    run_optimization_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            strategy_name=request.strategy,
            initial_cash=request.initial_cash,
            params=params_dict,
            start_date=request.start_date,
            end_date=request.end_date,
            method=request.method,
            population_size=request.population_size,
            generations=request.generations,
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            opt_target=getattr(request, 'opt_target', 'profit'),
            min_trades=getattr(request, 'min_trades', 5),
            custom_data_file=safe_data_file,
            stop_loss=getattr(request, 'stop_loss', 0.0),
            take_profit=getattr(request, 'take_profit', 0.0),
            trailing_stop=getattr(request, 'trailing_stop', 0.0),
            position_sizing=getattr(request, 'position_sizing', 'percent'),
            position_size_value=getattr(request, 'position_size_value', 90.0),
            direction=getattr(request, 'direction', 'both'),
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    publish_task_status("BACKTEST", task_id, "processing", 0, user_id=current_user.id, stage="queued")
    return {"task_id": task_id, "status": "Processing"}


@router.post("/revoke/{task_id}")
def revoke_task(
    task_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    _assert_task_owner(task_id, current_user, db=db)

    try:
        r = utils.get_redis_client()
        r.set(f"abort_task:{task_id}", "true", ex=3600)
    except Exception as e:
        print(f"⚠️ Redis abort flag error in revoke: {e}")

    celery_app.control.revoke(task_id, terminate=True)

    try:
        stored_type = _get_stored_task_type(task_id) or "TASK"
        publish_task_status(stored_type, task_id, 'REVOKED', 0, {"status": "Stopped by User"}, user_id=current_user.id)
    except Exception as e:
        print(f"⚠️ Publish error in revoke: {e}")

    return {"status": "Revoked", "message": f"Stop signal sent for Task {task_id}."}


@router.post(
    "/download/candles",
    dependencies=[Depends(rate_limit_by_ip("backtest_download", max_requests=10, window_seconds=60))],
)
def start_candle_download(
    request: schemas.DownloadRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "DOWNLOAD")

    download_candles_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            exchange_id=request.exchange,
            symbol=request.symbol,
            timeframe=request.timeframe or "1h",
            start_date=request.start_date,
            end_date=request.end_date,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    return {"task_id": task_id, "status": "Started"}


@router.post(
    "/download/trades",
    dependencies=[Depends(rate_limit_by_ip("backtest_download", max_requests=10, window_seconds=60))],
)
def start_trade_download(
    request: schemas.DownloadRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    task_id = str(uuid.uuid4())
    _store_task_meta(task_id, current_user.id, "DOWNLOAD")

    download_trades_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            exchange_id=request.exchange,
            symbol=request.symbol,
            start_date=request.start_date,
            end_date=request.end_date,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    return {"task_id": task_id, "status": "Started"}


@router.get("/download/status/{task_id}")
def get_download_status(
    task_id: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    _assert_task_owner(task_id, current_user)
    task_result = AsyncResult(task_id)

    if task_result.state == 'PENDING':
        return {"status": "Pending", "percent": 0}

    elif task_result.state == 'PROGRESS':
        info = task_result.info if isinstance(task_result.info, dict) else {}
        return {
            "status": "Processing",
            "percent": info.get('percent', 0),
            "message": info.get('status', ''),
        }

    elif task_result.state == 'SUCCESS':
        result = task_result.result
        if isinstance(result, dict):
            if result.get("status") == "Revoked":
                return {"status": "Revoked", "message": result.get("message", "Stopped by user")}
            if result.get("status") == "failed" or result.get("status") == "error":
                return {"status": "Failed", "error": result.get("error") or result.get("message") or "Download failed"}
        return {"status": "Completed", "percent": 100, "result": result}

    elif task_result.state == 'FAILURE':
        return {"status": "Failed", "error": str(task_result.result)}

    elif task_result.state == 'REVOKED':
        return {"status": "Revoked", "message": "Task revoked"}

    return {"status": task_result.state}


@router.get("/trade-files")
def list_trade_files(current_user: models.User = Depends(deps.get_current_user)):
    """List trade CSV files strictly scoped to the current user (superusers also see legacy shared files)."""
    user_dir = get_user_scoped_dir(DATA_FEED_DIR, current_user.id, create=False)
    found = set()
    if os.path.isdir(user_dir):
        for f in os.listdir(user_dir):
            if f.startswith("trades_") and f.endswith(".csv"):
                found.add(f)
    if current_user.is_superuser and os.path.isdir(DATA_FEED_DIR):
        for f in os.listdir(DATA_FEED_DIR):
            full = os.path.join(DATA_FEED_DIR, f)
            if os.path.isfile(full) and f.startswith("trades_") and f.endswith(".csv"):
                found.add(f)
    return sorted(found)


@router.delete("/trade-files/{filename}")
def delete_trade_file(
    filename: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Allow users to delete their own trade CSV files; superusers may also remove legacy shared files."""
    try:
        safe_name = sanitize_filename(filename, allowed_extensions=(".csv",))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")

    user_dir = get_user_scoped_dir(DATA_FEED_DIR, current_user.id, create=False)
    user_path = ensure_within_directory(user_dir, os.path.join(user_dir, safe_name))
    target_path = None
    if os.path.isfile(user_path):
        target_path = user_path
    elif current_user.is_superuser:
        shared_path = ensure_within_directory(DATA_FEED_DIR, os.path.join(DATA_FEED_DIR, safe_name))
        if os.path.isfile(shared_path):
            target_path = shared_path

    if not target_path:
        raise HTTPException(status_code=404, detail="File not found")

    try:
        os.remove(target_path)
        return {"success": True, "message": f"File {safe_name} deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


def _convert_trade_files_sync(user_id: int, is_superuser: bool, file_to_convert: str, timeframe: str) -> dict:
    user_dir = get_user_scoped_dir(DATA_FEED_DIR, user_id, create=True)
    tf_map = {'1m': '1min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1D'}
    pandas_tf = tf_map.get(timeframe, '1min')

    file_pairs = []  # (display_name, source_path)
    if file_to_convert == "all":
        if os.path.isdir(user_dir):
            for f in os.listdir(user_dir):
                if f.startswith("trades_") and f.endswith(".csv"):
                    file_pairs.append((f, ensure_within_directory(user_dir, os.path.join(user_dir, f))))
        if is_superuser and os.path.isdir(DATA_FEED_DIR):
            seen = {p[0] for p in file_pairs}
            for f in os.listdir(DATA_FEED_DIR):
                full = os.path.join(DATA_FEED_DIR, f)
                if f not in seen and os.path.isfile(full) and f.startswith("trades_") and f.endswith(".csv"):
                    file_pairs.append((f, ensure_within_directory(DATA_FEED_DIR, full)))
    else:
        safe_name = sanitize_filename(file_to_convert, allowed_extensions=(".csv",))
        src_path = resolve_user_file_path(
            DATA_FEED_DIR,
            user_id,
            safe_name,
            fallback_shared=bool(is_superuser),
            allowed_extensions=(".csv",),
        )
        if not os.path.isfile(src_path):
            raise FileNotFoundError(f"File '{safe_name}' not found.")
        file_pairs.append((safe_name, src_path))

    converted_count = 0
    for trade_file, src_path in file_pairs:
        try:
            df = pd.read_csv(src_path, usecols=['datetime', 'price', 'amount'])
            df['datetime'] = pd.to_datetime(df['datetime'])
            df.set_index('datetime', inplace=True)
            ohlc = df['price'].resample(pandas_tf).ohlc()
            volume = df['amount'].resample(pandas_tf).sum()
            volume.name = 'volume'
            candles = pd.concat([ohlc, volume], axis=1).dropna(subset=['open', 'high', 'low', 'close'])
            out_name = sanitize_filename(f"candles_{timeframe}_{trade_file}", allowed_extensions=(".csv",))
            out_path = ensure_within_directory(user_dir, os.path.join(user_dir, out_name))
            candles.to_csv(out_path)
            converted_count += 1
        except Exception as e:
            print(f"Skipping {trade_file}: {e}")
            continue

    return {"success": True, "converted": converted_count, "message": "Conversion completed"}


@router.post(
    "/convert-data",
    dependencies=[Depends(rate_limit_by_ip("backtest_convert", max_requests=10, window_seconds=60))],
)
async def run_data_conversion(
    request: schemas.ConversionRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        return await run_in_threadpool(
            _convert_trade_files_sync,
            current_user.id,
            bool(current_user.is_superuser),
            request.filename,
            request.timeframe,
        )
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


def _find_existing_report_file(task_id: str, fmt: str, current_user: models.User) -> Optional[str]:
    ext = f".{fmt}"
    search_dirs = [get_report_target_dir(user_id=current_user.id, create=False)]
    if current_user.is_superuser or True:
        # Also check legacy shared dir ONLY after task ownership has already been verified
        search_dirs.append(REPORTS_DIR)
    for d in search_dirs:
        if not os.path.isdir(d):
            continue
        for fname in os.listdir(d):
            if fname.endswith(f"_{task_id}{ext}"):
                try:
                    cand = ensure_within_directory(d, os.path.join(d, fname))
                    if os.path.isfile(cand):
                        return cand
                except ValueError:
                    continue
    return None


@router.get("/report/download/{filename}")
def download_report(
    filename: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        safe_name = sanitize_filename(filename, allowed_extensions=(".pdf", ".html"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid report filename")

    if not current_user.is_superuser:
        stem = os.path.splitext(safe_name)[0]
        parts = stem.split("_")
        maybe_task_id = parts[-1] if parts else ""
        if not maybe_task_id or not _has_task_access(maybe_task_id, current_user, db=db):
            raise HTTPException(status_code=403, detail="Not authorized to download this report")

    user_dir = get_report_target_dir(user_id=current_user.id, create=False)
    user_path = ensure_within_directory(user_dir, os.path.join(user_dir, safe_name))
    file_path = user_path if os.path.isfile(user_path) else ensure_within_directory(REPORTS_DIR, os.path.join(REPORTS_DIR, safe_name))

    if os.path.isfile(file_path):
        media_type = "application/pdf" if safe_name.endswith(".pdf") else "text/html"
        return FileResponse(file_path, media_type=media_type, filename=safe_name)
    raise HTTPException(status_code=404, detail="Report file not found")


@router.get("/download-report/{task_id}")
def download_backtest_report(
    task_id: str,
    format: str = "pdf",
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    _assert_task_owner(task_id, current_user, db=db)
    if format not in ("pdf", "html"):
        raise HTTPException(status_code=400, detail="Unsupported report format")

    media_type = 'application/pdf' if format == 'pdf' else 'text/html'

    # 1. Serve pre-generated on-disk report first (works even after Celery 1h result TTL expires!)
    existing_path = _find_existing_report_file(task_id, format, current_user)
    if existing_path:
        return FileResponse(existing_path, media_type=media_type, filename=os.path.basename(existing_path))

    # 2. Otherwise generate on-demand from Celery result or persisted DB snapshot
    result_data = None
    task_result = AsyncResult(task_id)
    if task_result.state == 'SUCCESS' and isinstance(task_result.result, dict):
        result_data = task_result.result
    else:
        q = db.query(models.Backtest).filter(models.Backtest.task_id == task_id)
        if not current_user.is_superuser:
            q = q.filter(models.Backtest.owner_id == current_user.id)
        row = q.first()
        if row is not None and row.result_snapshot_gz is not None:
            result_data = decompress_backtest_snapshot(row.result_snapshot_gz)

    if not isinstance(result_data, dict):
        raise HTTPException(status_code=400, detail="Backtest not completed yet or result cache expired.")
    if not result_data.get("daily_returns"):
        raise HTTPException(status_code=404, detail="Return data not found for report generation.")

    symbol = result_data.get("symbol", "Unknown")
    timeframe = result_data.get("timeframe", "1h")
    file_path = generate_report(
        task_id,
        result_data["daily_returns"],
        symbol,
        timeframe,
        format=format,
        user_id=current_user.id,
    )

    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=500, detail="Failed to generate report file.")

    filename = build_report_filename(symbol, timeframe, task_id, fmt=format)
    return FileResponse(file_path, media_type=media_type, filename=filename)


@router.get("/history")
def get_backtest_history(
    limit: int = 30,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    rows = (
        db.query(
            models.Backtest.id,
            models.Backtest.task_id,
            models.Backtest.strategy,
            models.Backtest.symbol,
            models.Backtest.timeframe,
            models.Backtest.start_date,
            models.Backtest.end_date,
            models.Backtest.initial_cash,
            models.Backtest.final_equity,
            models.Backtest.profit_percent,
            models.Backtest.max_drawdown,
            models.Backtest.win_rate,
            models.Backtest.sharpe_ratio,
            models.Backtest.status,
            models.Backtest.created_at,
            models.Backtest.result_snapshot_gz.isnot(None).label("has_snapshot"),
        )
        .filter(models.Backtest.owner_id == current_user.id)
        .order_by(models.Backtest.created_at.desc())
        .limit(max(1, min(limit, 100)))
        .all()
    )
    return [
        {
            "id": r.id,
            "task_id": r.task_id,
            "strategy": r.strategy,
            "symbol": r.symbol,
            "timeframe": r.timeframe,
            "start_date": r.start_date.isoformat() if r.start_date else None,
            "end_date": r.end_date.isoformat() if r.end_date else None,
            "initial_cash": r.initial_cash,
            "final_equity": r.final_equity,
            "profit_percent": r.profit_percent,
            "max_drawdown": r.max_drawdown,
            "win_rate": r.win_rate,
            "sharpe_ratio": r.sharpe_ratio,
            "status": r.status,
            "has_snapshot": bool(r.has_snapshot),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.get("/history/{task_id}/result")
def get_backtest_history_result(
    task_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Return the full persisted backtest result JSON for `task_id`, even after the
    1-hour Celery Redis TTL expires. Strictly enforces per-tenant ownership.
    """
    row = (
        db.query(models.Backtest)
        .filter(models.Backtest.task_id == task_id)
        .first()
    )

    if row is not None:
        if row.owner_id != current_user.id and not current_user.is_superuser:
            raise HTTPException(status_code=403, detail="Not authorized to access this backtest result")
        if row.result_snapshot_gz is not None:
            snap = decompress_backtest_snapshot(row.result_snapshot_gz)
            if snap is not None:
                return snap
        task_result = AsyncResult(task_id)
        if task_result.state == "SUCCESS" and isinstance(task_result.result, dict):
            return task_result.result
        raise HTTPException(status_code=404, detail="Backtest snapshot not found")

    # No DB row yet: verify Redis task ownership before falling back to Celery result
    redis_owner = get_task_owner(task_id)
    if redis_owner is not None and int(redis_owner) != int(current_user.id) and not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not authorized to access this backtest result")

    if redis_owner is not None or current_user.is_superuser:
        task_result = AsyncResult(task_id)
        if task_result.state == "SUCCESS" and isinstance(task_result.result, dict):
            return task_result.result

    raise HTTPException(status_code=404, detail="Backtest result not found")
