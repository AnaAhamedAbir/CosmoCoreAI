import pandas as pd
import numpy as np
import yfinance as yf
import pandas_ta as ta
import ccxt
import os
import time
import asyncio
import websockets
import json
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from app import models
import traceback
from datetime import datetime, timedelta
import joblib
from app.services.ml_utils import extract_feature_importance, calculate_classification_metrics, calculate_regression_metrics, generate_real_explainability
from app.services.auto_feature_selector import calculate_l2_advanced_features
from app.services.advanced_ml.engine import AdvancedMLEngine
from app.services.helpers.ml_advanced_setup_target import generate_advanced_setup_targets # ✅ Import New Engine
from app.services.helpers.vwap_calculator import calculate_vwap_sd_features
from app.services.helpers.institutional_features import add_smc_fvg, add_ict_killzones, add_wick_rejection, add_swing_structure, add_order_blocks
from app.services.aether_ml_features import add_aether_smc_features
from app.services.feature_engines.trend_momentum import add_trend_momentum_features
from app.services.feature_engines.volume_flow import add_volume_flow_features
from app.services.feature_engines.volatility_risk import add_volatility_risk_features
from app.services.feature_engines.geometric_cycles import add_geometric_cycle_features
from app.services.feature_engines.confluence_matrix import add_confluence_features
# ✅ NEW: Modular ML Pipeline Services
from app.services.ml_walk_forward_cv import run_walk_forward_cv
from app.services.ml_backtest_runner import run_post_training_backtest
from app.services.ml_data_prep import apply_data_split, apply_imbalance_strategy

def fetch_l2_data(symbol: str, db: Session, lookback_hours: int = 6, timeframe: str = None) -> pd.DataFrame:
    from app.models.orderbook_snapshot import OrderBookSnapshot
    # Fetch last `lookback_hours` of L2 data
    since = datetime.utcnow() - timedelta(hours=lookback_hours)
    clean_symbol = symbol.upper().split(":")[0].replace("/", "")
    snapshots = db.query(OrderBookSnapshot).filter(
        OrderBookSnapshot.symbol == clean_symbol,
        OrderBookSnapshot.timestamp >= since
    ).order_by(OrderBookSnapshot.timestamp.asc()).all()
    
    if not snapshots:
        raise Exception(f"No L2 OrderBook data found for {symbol}")
        
    data = []
    for s in snapshots:
        # We need a proxy for "Close" to calculate Target
        data.append({
            "timestamp": s.timestamp,
            "Close": s.microprice, 
            "obi": s.obi,
            "spread": s.spread,
            "microprice": s.microprice,
            "bids": s.bids,
            "asks": s.asks
        })
        
    df = pd.DataFrame(data)
    df.set_index("timestamp", inplace=True)
    
    # Calculate advanced features on tick data
    try:
        df_feats, _ = calculate_l2_advanced_features(df.reset_index())
        df_feats['timestamp'] = df.index
        df_feats.set_index('timestamp', inplace=True)
        # Merge back
        for col in df_feats.columns:
            if col not in df.columns:
                df[col] = df_feats[col]
    except Exception as e:
        print(f"Failed to calc advanced features: {e}")
        
    # Drop raw bids/asks
    df = df.drop(columns=['bids', 'asks'], errors='ignore')
    
    if timeframe:
        tf_map = {"5m": "5min", "15m": "15min", "1h": "1H", "4h": "4H", "1d": "1D"}
        pd_tf = tf_map.get(timeframe)
        if pd_tf:
            # Resample tick data into candles
            agg_dict = {col: "mean" for col in df.columns if col not in ["Close"]}
            agg_dict["Close"] = "last"
            df = df.resample(pd_tf).agg(agg_dict).dropna()
            
    return df

def fetch_data(symbol: str, timeframe: str, start_date: str = None, end_date: str = None, exchange_name: str = 'binance', progress_callback=None, log_callback=None) -> pd.DataFrame:
    # Most common CCXT timeframes
    tf_map = {
        "1s": "1s", "1m": "1m", "3m": "3m", "5m": "5m", 
        "15m": "15m", "30m": "30m", "1h": "1h", "2h": "2h", 
        "4h": "4h", "6h": "6h", "8h": "8h", "12h": "12h", 
        "1d": "1d", "3d": "3d", "1w": "1w", "1M": "1M"
    }
    # If timeframe is not in map, just pass it to CCXT directly (e.g. 5s if supported)
    # But if CCXT fails, we catch it below.
    tf = tf_map.get(timeframe, timeframe)
    
    try:
        ex_class = getattr(ccxt, exchange_name)
        exchange = ex_class({'enableRateLimit': True})
    except Exception:
        exchange = ccxt.binance({'enableRateLimit': True})
        
    try:
        since = None
        until = None
        if start_date:
            since = int(pd.to_datetime(start_date).timestamp() * 1000)
        if end_date:
            until = int(pd.to_datetime(end_date).timestamp() * 1000)
            if len(end_date) <= 10:
                until += 86399999 # end of day

        all_ohlcv = []
        
        def fetch_paginated(sym):
            data = []
            current_since = since
            total_time = (until - since) if (until and since and until > since) else None
            last_log_time = 0
            
            while True:
                ohlcv = exchange.fetch_ohlcv(sym, tf, since=current_since, limit=1000)
                if not ohlcv:
                    break
                
                if data and ohlcv[0][0] <= data[-1][0]:
                    new_data = [x for x in ohlcv if x[0] > data[-1][0]]
                    if not new_data:
                        break
                    data.extend(new_data)
                else:
                    data.extend(ohlcv)
                
                last_ts = data[-1][0]
                
                # Update progress
                if progress_callback and total_time:
                    fetched_fraction = max(0.0, min((last_ts - since) / total_time, 1.0))
                    # Allocate progress between 5.0% and 20.0% for data fetching
                    progress_callback(5.0 + (fetched_fraction * 15.0))
                
                # Update logs periodically (throttle to not spam the UI)
                import time
                current_time = time.time()
                if log_callback and (current_time - last_log_time > 2.0):
                    last_date_str = pd.to_datetime(last_ts, unit='ms').strftime('%Y-%m-%d %H:%M')
                    log_callback(f"Fetched historical data up to {last_date_str}...")
                    last_log_time = current_time
                
                if until and last_ts >= until:
                    break
                
                current_since = last_ts + 1
                time.sleep(exchange.rateLimit / 1000.0 if exchange.rateLimit else 0.1)
                
            if until:
                data = [x for x in data if x[0] <= until]
            return data

        if since:
            all_ohlcv = fetch_paginated(symbol)
        else:
            all_ohlcv = exchange.fetch_ohlcv(symbol, tf, limit=1500)
            
    except Exception as e:
        # Fallback to spot if futures fails, or try parsing symbol
        try:
            spot_symbol = symbol.split(':')[0]
            if since:
                all_ohlcv = fetch_paginated(spot_symbol)
            else:
                all_ohlcv = exchange.fetch_ohlcv(spot_symbol, tf, limit=1500)
        except Exception as fallback_e:
            raise Exception(f"Failed to fetch data for {symbol} via CCXT: {e}")
            
    if not all_ohlcv:
        raise Exception(f"No data found for symbol {symbol} on {exchange_name}.")
        
    df = pd.DataFrame(all_ohlcv, columns=['timestamp', 'Open', 'High', 'Low', 'Close', 'Volume'])
    df['timestamp'] = pd.to_datetime(df['timestamp'], unit='ms')
    df.set_index('timestamp', inplace=True)
    
    return df

class TrainingCancelledException(BaseException):
    """Raised when user cancels training. Inherits BaseException to bypass except Exception handlers."""
    pass


class TrainingPausedException(BaseException):
    """Raised when user pauses training. Inherits BaseException to bypass except Exception handlers."""
    pass


class TrainingSupersededException(BaseException):
    """Raised when a newer run generation or worker supersedes this task.
    Inherits BaseException to bypass except Exception handlers and exit cleanly without modifying DB state."""
    pass


def _parse_ctrl_marker(raw_val):
    """Parse Redis control markers like 'PAUSED:3', 'RUN:4', 'CANCELLED:2', or bare 'PAUSED'."""
    if not raw_val:
        return None, None
    s = str(raw_val).strip()
    if ":" in s:
        state, gen_part = s.split(":", 1)
        try:
            return state.upper(), int(gen_part)
        except (TypeError, ValueError):
            return state.upper(), None
    return s.upper(), None


def _safe_redis_delete_if_equals(r_client, key: str, expected_val: str) -> bool:
    """Atomically delete a Redis key only when its value matches expected_val."""
    if r_client is None or expected_val is None:
        return False
    try:
        res = r_client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
            1,
            key,
            expected_val,
        )
        return bool(res)
    except Exception:
        try:
            if r_client.get(key) == expected_val:
                r_client.delete(key)
                return True
        except Exception:
            pass
    return False


def _has_nonempty_custom_indicators(custom_indicators) -> bool:
    """Return True only when custom_indicators actually contains non-empty user entries."""
    if not custom_indicators:
        return False
    if isinstance(custom_indicators, str):
        return bool(custom_indicators.strip())
    if isinstance(custom_indicators, list):
        for item in custom_indicators:
            if isinstance(item, str) and item.strip():
                return True
            if isinstance(item, dict) and any(str(v).strip() for v in item.values() if v is not None):
                return True
        return False
    if isinstance(custom_indicators, dict):
        return any(str(v).strip() for v in custom_indicators.values() if v is not None)
    return bool(custom_indicators)


def publish_visualizer_event(user_id, job_id, payload: dict) -> None:
    """Publish a DatasetVisualizerModal dict payload via Redis Pub/Sub -> FastAPI WS.

    Contract aligned with main.py:subscribe_to_task_updates:
      {"task_type": "TRAINING_VISUALIZER", "task_id": job_id, "user_id": user_id, "data": <dict>}
    """
    try:
        from app.utils import get_redis_client
        r = get_redis_client()
        envelope = {
            "task_type": "TRAINING_VISUALIZER",
            "task_id": job_id,
            "user_id": user_id,
            "data": payload,
        }
        r.publish("task_updates", json.dumps(envelope, default=str))
    except Exception:
        pass

def _run_live_scraper(symbol: str, target_rows: int, db: Session, job: models.ModelTrainingJob, add_log_func) -> pd.DataFrame:
    """Run the async scraper synchronously inside the celery task."""
    try:
        return asyncio.run(_async_live_scraper(symbol, target_rows, db, job, add_log_func))
    except TrainingCancelledException:
        raise  # Let it propagate to train_model_task
    except Exception as e:
        add_log_func(f"Scraper crashed: {e}")
        return pd.DataFrame()

async def _async_live_scraper(symbol: str, target_rows: int, db: Session, job: models.ModelTrainingJob, add_log_func) -> pd.DataFrame:
    clean_symbol = symbol.upper().split(":")[0].replace("/", "")
    ws_url = f"wss://stream.binance.com:9443/ws/{clean_symbol.lower()}@depth20@100ms"
    data = []
    scraped_count = 0
    buffer = []
    
    # 100ms stream is fast. We will log every 5% progress or 1000 rows.
    log_interval = max(100, target_rows // 20)
    
    from app.models.orderbook_snapshot import OrderBookSnapshot
    
    retry_count = 0
    max_retries = 5
    
    while scraped_count < target_rows and retry_count < max_retries:
        try:
            async with websockets.connect(ws_url, ping_interval=30, ping_timeout=10) as ws:
                add_log_func(f"WebSocket connected. Scraping started...")
                retry_count = 0 # reset on successful connect
                
                while scraped_count < target_rows:
                    try:
                        msg = await asyncio.wait_for(ws.recv(), timeout=15)
                    except asyncio.TimeoutError:
                        db.refresh(job)
                        if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
                            add_log_func("🛑 Scraper stopped by user cancellation.")
                            raise TrainingCancelledException("Training cancelled by user during live scraping.")
                        continue
                    
                    msg_data = json.loads(msg)
                    
                    bids = msg_data.get('bids', [])
                    asks = msg_data.get('asks', [])
                    if not bids or not asks:
                        continue
                        
                    best_bid = float(bids[0][0])
                    best_ask = float(asks[0][0])
                    bid_vol = sum([float(level[1]) for level in bids])
                    ask_vol = sum([float(level[1]) for level in asks])
                    total_vol = bid_vol + ask_vol
                    
                    obi = bid_vol / total_vol if total_vol > 0 else 0.5
                    spread = (best_ask - best_bid) / best_bid
                    if total_vol > 0:
                        microprice = ((bid_vol * best_ask) + (ask_vol * best_bid)) / total_vol
                    else:
                        microprice = (best_bid + best_ask) / 2
                        
                    ts = datetime.utcnow()
                    
                    row = {
                        "timestamp": ts,
                        "Close": microprice,
                        "obi": obi,
                        "spread": spread,
                        "microprice": microprice,
                        "bids": bids,
                        "asks": asks
                    }
                    data.append(row)
                    
                    snapshot = OrderBookSnapshot(
                        exchange="binance",
                        symbol=clean_symbol,
                        timestamp=ts,
                        bids=json.dumps(bids),
                        asks=json.dumps(asks),
                        obi=obi,
                        spread=spread,
                        microprice=microprice
                    )
                    buffer.append(snapshot)
                    scraped_count += 1
                    
                    # Publish live tick via Redis Pub/Sub -> FastAPI WS
                    try:
                        payload = {
                            "type": "live_tick",
                            "symbol": symbol,
                            "timestamp": ts.isoformat(),
                            "Close": microprice,
                            "obi": obi,
                            "spread": spread
                        }
                        publish_visualizer_event(
                            user_id=getattr(job, "user_id", None),
                            job_id=getattr(job, "id", None),
                            payload=payload,
                        )
                    except Exception:
                        pass
                    
                    if len(buffer) >= 500:
                        db.bulk_save_objects(buffer)
                        db.commit()
                        buffer.clear()
                        
                    # 🛑 Cancel check — runs every 50 rows (lightweight, avoids DB spam)
                    if scraped_count % 50 == 0:
                        db.refresh(job)
                        if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
                            add_log_func("🛑 Scraper stopped by user cancellation.")
                            raise TrainingCancelledException("Training cancelled by user during live scraping.")
                        
                    if scraped_count % log_interval == 0:
                        pct = min(100.0, (scraped_count / target_rows) * 100.0)
                        job.progress = pct
                        db.commit()
                        add_log_func(f"[Scraper] Collected {scraped_count} / {target_rows} rows ({pct:.1f}%)...")
                        
        except asyncio.TimeoutError:
            add_log_func("WebSocket timeout. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
        except websockets.exceptions.ConnectionClosed:
            add_log_func("WebSocket connection closed. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
        except Exception as e:
            add_log_func(f"WebSocket error: {e}. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
            
    if buffer:
        db.bulk_save_objects(buffer)
        db.commit()
        
    add_log_func(f"Scraping completed. Total rows: {len(data)}")
    if data and job and getattr(job, "user_id", None):
        try:
            from app.services.system_notification_service import SystemNotificationService

            await SystemNotificationService.emit(
                user_id=job.user_id,
                category="ml_training",
                title=f"L2 Data Collected: {symbol}",
                message=f"Collected {len(data):,} orderbook rows for {symbol}.",
                event_type="collector_done",
                severity="success",
                meta={"job_id": job.id, "symbol": symbol, "rows": len(data)},
                dedup_key=f"l2_col:{job.id}",
            )
        except Exception:
            pass
    
    df = pd.DataFrame(data)
    if not df.empty:
        df.set_index("timestamp", inplace=True)
        
        # Calculate advanced features
        try:
            df_feats, _ = calculate_l2_advanced_features(df.reset_index())
            df_feats['timestamp'] = df.index
            df_feats.set_index('timestamp', inplace=True)
            for col in df_feats.columns:
                if col not in df.columns:
                    df[col] = df_feats[col]
        except Exception as e:
            add_log_func(f"Failed to calc advanced features: {e}")
            
        df = df.drop(columns=['bids', 'asks'], errors='ignore')
        
        timeframe = job.timeframe
        resample_l2 = job.config.get("resample_l2", True)
        if resample_l2:
            tf_map = {"1s": "1s", "5s": "5s", "1m": "1min", "5m": "5min"}
            pd_tf = tf_map.get(timeframe, "1min")
            add_log_func(f"Resampling {len(df)} ticks into {timeframe} candles...")
            
            agg_dict = {col: "mean" for col in df.columns if col not in ["Close"]}
            agg_dict["Close"] = "last"
            
            df = df.resample(pd_tf).agg(agg_dict).dropna()
            
    return df

def _run_live_trade_scraper(symbol: str, target_rows: int, db: Session, job: models.ModelTrainingJob, add_log_func) -> pd.DataFrame:
    try:
        return asyncio.run(_async_live_trade_scraper(symbol, target_rows, db, job, add_log_func))
    except TrainingCancelledException:
        raise
    except Exception as e:
        add_log_func(f"Trade Scraper crashed: {e}")
        return pd.DataFrame()

async def _async_live_trade_scraper(symbol: str, target_rows: int, db: Session, job: models.ModelTrainingJob, add_log_func) -> pd.DataFrame:
    clean_symbol = symbol.upper().split(":")[0].replace("/", "")
    ws_url = f"wss://stream.binance.com:9443/ws/{clean_symbol.lower()}@trade"
    data = []
    scraped_count = 0
    
    log_interval = max(50, target_rows // 50)  # Log at least 50 times total, minimum every 50 trades
    retry_count = 0
    max_retries = 5
    
    while scraped_count < target_rows and retry_count < max_retries:
        try:
            async with websockets.connect(ws_url, ping_interval=30, ping_timeout=10) as ws:
                add_log_func(f"Trade WebSocket connected. Scraping started...")
                retry_count = 0
                
                while scraped_count < target_rows:
                    try:
                        msg = await asyncio.wait_for(ws.recv(), timeout=15)
                    except asyncio.TimeoutError:
                        db.refresh(job)
                        if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
                            add_log_func("🛑 Scraper stopped by user cancellation.")
                            raise TrainingCancelledException("Training cancelled by user during live scraping.")
                        continue
                    
                    msg_data = json.loads(msg)
                    
                    if msg_data.get('e') != 'trade':
                        continue
                        
                    ts = msg_data.get('T')
                    price = float(msg_data.get('p', 0))
                    amount = float(msg_data.get('q', 0))
                    is_buyer_maker = msg_data.get('m', False)
                    side = 'sell' if is_buyer_maker else 'buy'
                    
                    data.append({
                        'timestamp': ts,
                        'price': price,
                        'amount': amount,
                        'side': side
                    })
                    scraped_count += 1
                    
                    if scraped_count % 50 == 0:
                        db.refresh(job)
                        if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
                            add_log_func("🛑 Scraper stopped by user cancellation.")
                            raise TrainingCancelledException("Training cancelled by user during live scraping.")
                            
                    if scraped_count % log_interval == 0:
                        pct_scraped = min(100.0, (scraped_count / target_rows) * 100.0)
                        job.progress = pct_scraped
                        db.commit()
                        add_log_func(f"[Trade Scraper] ⬇️  {scraped_count:,} / {target_rows:,} trades collected ({pct_scraped:.1f}%)...")
                        
        except asyncio.TimeoutError:
            add_log_func("WebSocket timeout. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
        except websockets.exceptions.ConnectionClosed:
            add_log_func("WebSocket connection closed. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
        except TrainingCancelledException:
            raise
        except Exception as e:
            add_log_func(f"WebSocket error: {e}. Reconnecting...")
            retry_count += 1
            await asyncio.sleep(2)
            
    add_log_func(f"Trade Scraping completed. Total rows: {len(data)}")
    if data and job and getattr(job, "user_id", None):
        try:
            from app.services.system_notification_service import SystemNotificationService

            await SystemNotificationService.emit(
                user_id=job.user_id,
                category="ml_training",
                title=f"Trade Data Collected: {symbol}",
                message=f"Collected {len(data):,} trade rows for {symbol}.",
                event_type="collector_done",
                severity="success",
                meta={"job_id": job.id, "symbol": symbol, "rows": len(data)},
                dedup_key=f"trade_col:{job.id}",
            )
        except Exception:
            pass
    df = pd.DataFrame(data)
    return df

def train_model_task(job_id: str, db: Session, expected_task_id: str = None):
    job = db.query(models.ModelTrainingJob).filter(models.ModelTrainingJob.id == job_id).first()
    if not job:
        return False

    # ── Terminal-State & Stale-Dispatch Guard on Entry ──
    if job.status == models.TrainingStatus.COMPLETED or bool(job.output_model_id):
        print(
            f"[train_model_task] Job {job_id} already completed "
            f"(status={job.status}, output_model_id={job.output_model_id}); skipping duplicate execution."
        )
        return "skipped_completed"
    if job.status == models.TrainingStatus.PAUSED:
        print(f"[train_model_task] Job {job_id} is currently PAUSED; exiting cleanly.")
        return False
    if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
        print(f"[train_model_task] Job {job_id} was already cancelled; exiting cleanly.")
        return "superseded"

    init_cfg = dict(job.config) if isinstance(job.config, dict) else {}
    try:
        my_run_gen = int(init_cfg.get("run_gen", 0) or 0)
    except (TypeError, ValueError):
        my_run_gen = 0
    my_task_id = init_cfg.get("celery_task_id")

    if expected_task_id and my_task_id and expected_task_id != my_task_id:
        print(
            f"[train_model_task] Stale Celery dispatch for job {job_id} "
            f"(expected_task_id={expected_task_id}, db celery_task_id={my_task_id}); exiting cleanly."
        )
        return "superseded"

    def add_log(msg: str):
        print(msg)
        logs = list(job.logs) if job.logs else []
        logs.append(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}")
        job.logs = logs
        db.commit()

    def set_progress(pct: float):
        job.progress = pct
        db.commit()

    import uuid
    import redis
    from app.core.config import settings

    worker_id = str(uuid.uuid4())
    lock_acquired = False
    registered_model_id = None
    was_superseded = False
    terminal_cleanup_ctrl = False

    try:
        redis_client = redis.from_url(settings.REDIS_URL, decode_responses=True)
        # Pre-lock Redis control marker fence (PAUSED / CANCELLED / newer RUN generation)
        ctrl_state, ctrl_gen = _parse_ctrl_marker(redis_client.get(f"job_ctrl:{job_id}"))
        if ctrl_state == "CANCELLED":
            print(f"[train_model_task] Job {job_id} has Redis CANCELLED marker; exiting cleanly.")
            return "superseded"
        if ctrl_state == "PAUSED" and (ctrl_gen is None or ctrl_gen >= my_run_gen):
            print(f"[train_model_task] Job {job_id} has Redis PAUSED marker (gen={ctrl_gen}); exiting cleanly.")
            return False
        if ctrl_state == "RUN" and ctrl_gen is not None and ctrl_gen > my_run_gen:
            print(
                f"[train_model_task] Job {job_id} superseded before start "
                f"(Redis run_gen={ctrl_gen} > worker run_gen={my_run_gen}); exiting cleanly."
            )
            return "superseded"

        abort_state, abort_gen = _parse_ctrl_marker(redis_client.get(f"abort_task:{job_id}"))
        if abort_state == "CANCELLED":
            print(f"[train_model_task] Job {job_id} has abort_task CANCELLED marker; exiting cleanly.")
            return "superseded"
        if abort_state == "PAUSED" and (abort_gen is None or abort_gen >= my_run_gen):
            print(f"[train_model_task] Job {job_id} has abort_task PAUSED marker; exiting cleanly.")
            return False

        # Acquire per-job worker lock with nx=True; only take over if lock is stale (no heartbeat)
        # or if this worker represents a strictly newer run_gen than the existing holder.
        if redis_client.set(f"job_worker_{job_id}", worker_id, nx=True, ex=86400):
            lock_acquired = True
        else:
            existing_hb = redis_client.get(f"job_hb:{job_id}")
            existing_gen_raw = redis_client.get(f"job_worker_gen:{job_id}")
            try:
                existing_gen = int(existing_gen_raw) if existing_gen_raw is not None else None
            except (TypeError, ValueError):
                existing_gen = None

            if not existing_hb:
                # Stale lock left behind by a crashed worker — safe to take over
                redis_client.set(f"job_worker_{job_id}", worker_id, ex=86400)
                lock_acquired = True
            elif existing_gen is not None and my_run_gen > existing_gen:
                # Newer resumed run supersedes older in-flight worker; claim lock so old worker aborts
                redis_client.set(f"job_worker_{job_id}", worker_id, ex=86400)
                lock_acquired = True
            else:
                print(
                    f"[train_model_task] Active worker already holds job {job_id} "
                    f"(existing_gen={existing_gen}, my_run_gen={my_run_gen}); skipping duplicate run."
                )
                return "superseded"

        redis_client.set(f"job_worker_gen:{job_id}", str(my_run_gen), ex=86400)
        redis_client.set(f"job_hb:{job_id}", worker_id, ex=45)
    except Exception as e:
        print(f"Redis not available for worker lock: {e}")
        redis_client = None

    def check_cancelled():
        if redis_client:
            try:
                current_worker = redis_client.get(f"job_worker_{job_id}")
                if current_worker and current_worker != worker_id:
                    print(f"[train_model_task] Another worker ({current_worker}) took over job {job_id}. Exiting cleanly.")
                    raise TrainingSupersededException("Another worker took over this job. Exiting.")

                ctrl_state, ctrl_gen = _parse_ctrl_marker(redis_client.get(f"job_ctrl:{job_id}"))
                if ctrl_state == "CANCELLED":
                    raise TrainingCancelledException("Training cancelled by user.")
                if ctrl_state == "PAUSED" and (ctrl_gen is None or ctrl_gen >= my_run_gen):
                    raise TrainingPausedException("Training paused by user.")
                if ctrl_state == "RUN" and ctrl_gen is not None and ctrl_gen > my_run_gen:
                    raise TrainingSupersededException(
                        f"Job {job_id} superseded by newer run_gen={ctrl_gen} (worker run_gen={my_run_gen})."
                    )

                abort_state, abort_gen = _parse_ctrl_marker(redis_client.get(f"abort_task:{job_id}"))
                if abort_state == "CANCELLED":
                    raise TrainingCancelledException("Training cancelled by user.")
                if abort_state == "PAUSED" and (abort_gen is None or abort_gen >= my_run_gen):
                    raise TrainingPausedException("Training paused by user.")
            except (TrainingCancelledException, TrainingPausedException, TrainingSupersededException):
                raise
            except Exception:
                pass

        db.refresh(job)
        latest_cfg = job.config if isinstance(job.config, dict) else {}
        try:
            db_run_gen = int(latest_cfg.get("run_gen", 0) or 0)
        except (TypeError, ValueError):
            db_run_gen = my_run_gen
        db_task_id = latest_cfg.get("celery_task_id")

        if job.status == models.TrainingStatus.COMPLETED:
            raise TrainingSupersededException(f"Job {job_id} already completed.")
        if job.output_model_id and job.output_model_id != registered_model_id:
            raise TrainingSupersededException(
                f"Job {job_id} already has output_model_id={job.output_model_id}."
            )
        if job.status == models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower():
            raise TrainingCancelledException("Training cancelled by user.")
        if job.status == models.TrainingStatus.PAUSED:
            raise TrainingPausedException("Training paused by user.")
        if db_run_gen != my_run_gen:
            raise TrainingSupersededException(
                f"Job {job_id} run_gen changed in DB ({my_run_gen} -> {db_run_gen})."
            )
        if my_task_id and db_task_id and db_task_id != my_task_id:
            raise TrainingSupersededException(
                f"Job {job_id} celery_task_id changed in DB ({my_task_id} -> {db_task_id})."
            )

    def _verify_ownership_before_commit(stage: str = "pre-registration", allow_output_model_id: str = None):
        """Strict final DB + Redis ownership fence before registering a model or completing a job."""
        check_cancelled()
        latest_cfg = job.config if isinstance(job.config, dict) else {}
        try:
            db_run_gen = int(latest_cfg.get("run_gen", 0) or 0)
        except (TypeError, ValueError):
            db_run_gen = my_run_gen

        if allow_output_model_id is None:
            if job.output_model_id is not None:
                raise TrainingSupersededException(
                    f"[{stage}] Job {job_id} already has output_model_id={job.output_model_id}; aborting duplicate."
                )
        else:
            if job.output_model_id not in (None, allow_output_model_id):
                raise TrainingSupersededException(
                    f"[{stage}] Job {job_id} output_model_id changed to {job.output_model_id}; aborting."
                )

        if job.status != models.TrainingStatus.RUNNING:
            if job.status == models.TrainingStatus.PAUSED:
                raise TrainingPausedException(f"[{stage}] Job {job_id} is PAUSED; aborting.")
            raise TrainingSupersededException(
                f"[{stage}] Job {job_id} status is {job.status} (expected RUNNING); aborting."
            )
        if db_run_gen != my_run_gen:
            raise TrainingSupersededException(
                f"[{stage}] Job {job_id} run_gen mismatch ({my_run_gen} vs {db_run_gen}); aborting."
            )

    def _update_job_config_keys(updates: dict):
        """Merge specific keys into job.config after refreshing from DB so run_gen/celery_task_id are never clobbered."""
        check_cancelled()
        fresh_cfg = dict(job.config) if isinstance(job.config, dict) else {}
        changed = False
        for k, v in updates.items():
            if fresh_cfg.get(k) != v:
                fresh_cfg[k] = v
                changed = True
        if changed:
            job.config = fresh_cfg
            from sqlalchemy.orm.attributes import flag_modified
            flag_modified(job, "config")
            db.commit()

    import threading

    stop_heartbeat = threading.Event()
    def heartbeat_worker():
        start_time = time.time()
        hb_redis = None
        try:
            hb_redis = redis.from_url(settings.REDIS_URL, decode_responses=True)
        except Exception:
            hb_redis = None
        while not stop_heartbeat.is_set():
            elapsed = int(time.time() - start_time)
            if hb_redis is not None:
                try:
                    owner = hb_redis.get(f"job_worker_{job_id}")
                    if owner in (None, worker_id):
                        hb_redis.set(f"job_hb:{job_id}", worker_id, ex=45)
                except Exception:
                    pass
            # Avoid accessing ORM 'job' object here to prevent SQLAlchemy concurrent session errors
            print(f"[CELERY-HEARTBEAT] ⏳ Job {job_id} is running... Elapsed: {elapsed}s")
            stop_heartbeat.wait(10)
        if hb_redis is not None:
            try:
                _safe_redis_delete_if_equals(hb_redis, f"job_hb:{job_id}", worker_id)
                hb_redis.close()
            except Exception:
                pass

    heartbeat_thread = threading.Thread(target=heartbeat_worker, daemon=True)
    heartbeat_thread.start()

    try:
        check_cancelled()
        job.status = models.TrainingStatus.RUNNING
        if job.progress is None or job.progress < 5.0 or job.progress >= 100.0:
            job.progress = 5.0
        add_log(f"Starting training job for {job.symbol} using {job.algorithm} (run_gen={my_run_gen})")

        config = dict(job.config) if isinstance(job.config, dict) else {}
        dataset_type = config.get("dataset_type", "ohlcv")
        
        # ── Update Prometheus Metrics ──
        try:
            from app.metrics import TRAINING_JOB_COUNT
            TRAINING_JOB_COUNT.labels(algorithm=job.algorithm, dataset_type=dataset_type).inc()
        except Exception as e:
            add_log(f"⚠️ Failed to update metrics: {e}")

        lookback_hours = config.get("data_lookback_hours", 6)

        # ── Fine-Tune Detection (strictly server-resolved & ownership-enforced) ──
        # Security: NEVER trust client-supplied `previous_model_path`; always resolve
        # from an owned `CustomMLModel` record (`target_model_id` / `incremental_retrain_model_id`).
        _prev_path = None
        _target_model_id = config.get("target_model_id") or config.get("incremental_retrain_model_id")
        
        source_algo = None
        
        if _target_model_id:
            target_model = db.query(models.CustomMLModel).filter(
                models.CustomMLModel.id == _target_model_id,
                models.CustomMLModel.user_id == job.user_id,
            ).first()
            if not target_model:
                raise PermissionError(f"Target model '{_target_model_id}' not found or not owned by user.")
            source_algo = target_model.model_type
            if target_model.active_version_id:
                version = db.query(models.ModelVersion).filter(
                    models.ModelVersion.id == target_model.active_version_id,
                    models.ModelVersion.model_id == target_model.id,
                ).first()
                if version and version.file_path:
                    _prev_path = version.file_path

        # Attempt to find source algorithm from path if not found yet
        if _prev_path and not source_algo:
            import re
            match = re.search(r'(train_\d+)', str(_prev_path))
            if match:
                prev_job_id = match.group(1)
                prev_job = db.query(models.ModelTrainingJob).filter(
                    models.ModelTrainingJob.id == prev_job_id,
                    models.ModelTrainingJob.user_id == job.user_id,
                ).first()
                if prev_job:
                    source_algo = prev_job.algorithm

        # ── Checkpoint Auto-Resume Detection (supports both .zip RL and .pt DL) ─
        model_dir = os.path.join("uploads", "models", f"job_{job.id}")
        state_path = os.path.join(model_dir, "training_state.json")
        checkpoint_zip = os.path.join(model_dir, "checkpoint_latest.zip")
        checkpoint_pt = os.path.join(model_dir, "checkpoint_latest.pt")
        checkpoint_path = checkpoint_zip if os.path.exists(checkpoint_zip) else (checkpoint_pt if os.path.exists(checkpoint_pt) else checkpoint_zip)
        dataset_dir = os.path.join("uploads", "datasets")
        dvc_filename = f"dataset_{job.id}.csv"
        dataset_path = os.path.join(dataset_dir, dvc_filename)
        
        is_auto_resume = False
        if os.path.exists(state_path) and os.path.exists(checkpoint_path) and os.path.exists(dataset_path):
            is_auto_resume = True
            add_log(f"🔄 Auto-Resume detected! Found checkpoint ({os.path.basename(checkpoint_path)}) and dataset. Skipping data collection...")
            _prev_path = checkpoint_path
            is_fine_tune = True

        if not is_auto_resume:
            is_fine_tune = (
                bool(config.get("fine_tune", False)) and
                _prev_path is not None and
                os.path.exists(str(_prev_path))
            )
            
        ft_label = f"🔄 Resuming from Checkpoint: {_prev_path}" if is_auto_resume else (f"🔄 Fine-Tune from: {_prev_path}" if is_fine_tune else "🆕 Fresh Training (no prior checkpoint)")
        add_log(ft_label)
        
        if (is_fine_tune or is_auto_resume) and _prev_path:
            import re
            match = re.search(r'job_(train_\d+)', str(_prev_path))
            if match:
                prev_job_id = match.group(1)
                add_log(f"🔍 Extracting feature configuration from previous job {prev_job_id} to prevent observation space mismatch...")
                try:
                    prev_job = db.query(models.ModelTrainingJob).filter(models.ModelTrainingJob.id == prev_job_id).first()
                    if prev_job and prev_job.config:
                        prev_config = prev_job.config
                        if isinstance(prev_config, str):
                            prev_config = json.loads(prev_config)
                        feature_keys = ["features", "l2_features", "plp_features", "indicators", "resample_l2", "is_deep_training", "dataset_type", "fractional_diff"]
                        inherited_updates = {}
                        for k in feature_keys:
                            if k in prev_config:
                                config[k] = prev_config[k]
                                inherited_updates[k] = prev_config[k]
                                add_log(f"   ↳ Inherited config: {k}")
                        if inherited_updates:
                            _update_job_config_keys(inherited_updates)
                except Exception as e_cfg:
                    add_log(f"⚠️ Failed to inherit previous config: {e_cfg}")
        
        is_cross_algorithm_transfer = config.get("is_cross_algorithm_transfer", False)
        if is_cross_algorithm_transfer and _prev_path and os.path.exists(_prev_path):
            if source_algo:
                config["source_algorithm"] = source_algo
                add_log(f"🔍 Detected source algorithm: {source_algo} for cross-algorithm transfer.")
                
            from app.services.ml_transfer_learning import CrossAlgorithmTransfer
            add_log(f"🔄 Cross-Algorithm Transfer Activated: Extracting knowledge to target: {job.algorithm}")
            success, config, temp_mapped_path = CrossAlgorithmTransfer.initialize(_prev_path, job.algorithm, config)
            if success:
                add_log("✅ Institutional Grade Knowledge Transfer setup successful!")
                _prev_path = temp_mapped_path
                # Keep is_fine_tune = False for non-RL, so it doesn't crash loading incompatible weights directly.
                # For RL, we pass it down, and the engine handles it.
                if job.algorithm not in ["PPO-RL", "SAC-RL"]:
                    is_fine_tune = False
            else:
                add_log("⚠️ Transfer failed or unsupported pair. Falling back to fresh training.")
                is_fine_tune = False
        
        has_saved_dataset = os.path.exists(dataset_path)
        _loaded_has_pca_cols = False
        if has_saved_dataset and not is_auto_resume:
            add_log(f"📂 Found existing dataset but no checkpoints. Skipping data collection and starting fresh training.")

        if is_auto_resume or has_saved_dataset:
            # Skip data collection and load the DVC dataset
            add_log(f"Loading existing dataset from {dataset_path}...")
            df = pd.read_csv(dataset_path)
            if 'timestamp' in df.columns:
                df['timestamp'] = pd.to_datetime(df['timestamp'])
                df.set_index('timestamp', inplace=True)
            _loaded_has_pca_cols = any(str(col).startswith("PCA_Comp_") for col in df.columns)
            # Reconstruct features list cleanly: if dataset is a pre-PCA snapshot while config['features']
            # holds post-PCA names (e.g., PCA_Comp_*) from an interrupted run, prefer the CSV's pre-PCA columns
            # so PCA orthogonalization re-runs cleanly and produces a consistent .pca artifact.
            excluded = {
                'Target', 'Target_Direction', 'Target_SL', 'Target_TP', 'Target_Class', 'Target_Reg',
                'timestamp', 'datetime', 'index', 'Close', 'Open', 'High', 'Low', 'Volume',
                'price', 'qty', 'amount', 'is_buyer_maker', 'side', 'symbol',
            }
            csv_features = [col for col in df.columns if col not in excluded and pd.api.types.is_numeric_dtype(df[col])]
            cfg_features = config.get("features", [])
            if not cfg_features or (not is_auto_resume and any(f not in df.columns for f in cfg_features)):
                features = csv_features
            else:
                features = [f for f in cfg_features if f in df.columns] or csv_features
            df_scaled = df.copy() # Simplification for now, RL engines handle their own scaling or we bypass it
            job.progress = 100.0

        elif dataset_type == "hybrid_deep":
            # ── NEW: Dual WebSocket L2 + aggTrade pipeline ──────────────────
            from app.services.hybrid_deep_pipeline import build_hybrid_deep_dataset
            df, features = build_hybrid_deep_dataset(job, db, config, add_log, check_cancelled=check_cancelled)
            job.progress = 100.0

        elif dataset_type == "hybrid":
            from app.services.hybrid_pipeline import build_hybrid_dataset
            df, features = build_hybrid_dataset(job, db, config, add_log)
            job.progress = 100.0
            
        elif dataset_type == "l2_orderbook":
            resample_l2 = config.get("resample_l2", True)
            timeframe_to_pass = job.timeframe if resample_l2 else None
            
            is_deep_training = config.get("is_deep_training", False)
            target_rows = config.get("target_rows", 0)
            use_merged_file = config.get("use_merged_file", False)
            merged_file = config.get("merged_file")

            if use_merged_file and merged_file:
                from app.core.storage_isolation import sanitize_filename, ensure_within_directory
                merged_base = os.path.join(os.getcwd(), "uploads", "datasets")
                safe_merged = sanitize_filename(merged_file, allowed_extensions=(".csv", ".parquet"))
                merged_filepath = ensure_within_directory(merged_base, os.path.join(merged_base, safe_merged))
                add_log(f"📂 Loading pre-merged massive dataset from {safe_merged}...")
                if not os.path.exists(merged_filepath):
                    raise Exception(f"Merged dataset file not found: {safe_merged}")
                df = pd.read_parquet(merged_filepath) if safe_merged.lower().endswith(".parquet") else pd.read_csv(merged_filepath)
                if 'timestamp' in df.columns:
                    df['timestamp'] = pd.to_datetime(df['timestamp'])
                    df.set_index('timestamp', inplace=True)
                add_log(f"Loaded {len(df)} rows from merged dataset.")

            elif is_deep_training and target_rows > 0:
                min_required_rows = 1000
                if target_rows < min_required_rows:
                    add_log(f"⚠️ Target rows ({target_rows}) is too low for PLP/Rolling features. Auto-increasing to {min_required_rows}.")
                    target_rows = min_required_rows
                add_log(f"Starting Deep Training Data Collector. Target: {target_rows} rows from Live Binance WebSocket...")
                df = _run_live_scraper(job.symbol, target_rows, db, job, add_log)
                if df.empty:
                    raise Exception("Deep Training failed. Scraper returned empty dataset.")
            else:
                l2_snapshot_file = config.get("l2_snapshot_file")
                l2_processing_mode = config.get("l2_processing_mode", "raw")
                
                if l2_snapshot_file:
                    from app.core.storage_isolation import sanitize_filename, ensure_within_directory
                    l2_base = os.path.join(os.getcwd(), "data", "raw", "l2_snapshots")
                    safe_l2 = sanitize_filename(l2_snapshot_file, allowed_extensions=(".parquet", ".csv"))
                    file_path = ensure_within_directory(l2_base, os.path.join(l2_base, safe_l2))
                    if not os.path.exists(file_path):
                        raise Exception(f"L2 snapshot file not found: {safe_l2}")
                        
                    add_log(f"Loading L2 Snapshot from {safe_l2}")
                    df = pd.read_parquet(file_path) if safe_l2.lower().endswith(".parquet") else pd.read_csv(file_path)
                    
                    if 'timestamp' in df.columns:
                        df['timestamp'] = pd.to_datetime(df['timestamp'])
                        df.set_index('timestamp', inplace=True)
                        
                    add_log(f"Loaded {len(df)} ticks from L2 snapshot.")
                        
                    if l2_processing_mode == 'bars':
                        tf_map = {"1s": "1s", "5s": "5s", "1m": "1min", "5m": "5min"}
                        pd_tf = tf_map.get(job.timeframe, "1min")
                        add_log(f"Aggregating L2 ticks into {job.timeframe} Time Bars...")
                        
                        # Forward fill any missing microprice before resampling
                        if 'microprice' in df.columns:
                            df['microprice'] = df['microprice'].ffill()
                            
                        agg_dict = {col: "mean" for col in df.columns if col not in ["Close"]}
                        agg_dict["Close"] = "last"
                        
                        df = df.resample(pd_tf).agg(agg_dict).dropna()
                        resample_l2 = False
                        config["resample_l2"] = False
                        add_log(f"Aggregation complete. Generated {len(df)} L2 Bars.")
                else:
                    add_log(f"Fetching High-Frequency L2 OrderBook data for {job.symbol} (Last {lookback_hours} hours)...")
                    df = fetch_l2_data(job.symbol, db, lookback_hours, timeframe_to_pass)
                    if resample_l2:
                        add_log(f"Fetched L2 data and resampled to {job.timeframe} timeframe.")
                    else:
                        add_log(f"Fetched {len(df)} ticks of raw High-Frequency L2 data.")
            
            job.progress = 100.0
            
            # Use L2 specific features chosen by user, default to basics
            features = config.get("l2_features", ["obi", "spread", "microprice"])
            available_feats = [f for f in features if f in df.columns]
            
            # Remove non-stationary absolute price features to prevent overfitting
            forbidden_feats = ["Close", "Open", "High", "Low", "microprice", "timestamp", "datetime", "CVD_Proxy", "vwap", "VWAP"]
            features = [f for f in available_feats if f not in forbidden_feats]
            
            if not features:
                features = [col for col in df.columns if col not in forbidden_feats and col != 'Target']
                
            add_log(f"Using {len(features)} L2 features for training.")
            
            horizon = int(config.get("forecast_horizon", config.get("prediction_horizon", 5)))
            if not config.get("resample_l2", True):
                horizon = max(horizon, 100) # Minimum 100 ticks for raw L2
                
            prediction_target = config.get("prediction_target", "classification")
            fee_threshold = float(config.get("fee_threshold", 0.001))
            if prediction_target == "advanced_setup":
                df = generate_advanced_setup_targets(df, horizon, fee_threshold=fee_threshold)
                df['Target'] = df['Target_Direction'] # Dummy for dropna
            elif prediction_target == "multi_task":
                future_return = df['Close'].shift(-horizon) - df['Close']
                pct_return = future_return / df['Close']
                df['Target_Class'] = (pct_return > fee_threshold).astype(float)
                df['Target_Reg'] = pct_return
                df['Target'] = df['Target_Class'] # Dummy for dropna
                df.loc[future_return.isna(), 'Target'] = np.nan
                df.loc[future_return.isna(), 'Target_Reg'] = np.nan
            elif prediction_target == "classification":
                # Calculate future return 'horizon' steps ahead
                future_return = df['Close'].shift(-horizon) - df['Close']
                pct_return = future_return / df['Close']
                # Target is 1 if return > fee_threshold, 0 otherwise
                df['Target'] = (pct_return > fee_threshold).astype(float)
                # Mask NaNs so they get dropped during cleaning
                df.loc[future_return.isna(), 'Target'] = np.nan
            else:
                df['Target'] = df['Close'].shift(-horizon)
                
            # ── Predatory Liquidity Pipeline (PLP) Features ──────────────────────
            sel_plp = config.get("plp_features", [])
            if sel_plp:
                add_log(f"[L2] Calculating {len(sel_plp)} Predatory Liquidity Pipeline (PLP) features...")
                try:
                    from app.services.predatory_liquidity_pipeline import calculate_plp_features
                    plp_df = calculate_plp_features(df, sel_plp)
                    for col in plp_df.columns:
                        if col not in df.columns:
                            df[col] = plp_df[col]
                    # Append only the PLP cols that were actually generated
                    plp_added = [c for c in sel_plp if c in df.columns and c not in features]
                    features.extend(plp_added)
                    add_log(f"[L2] PLP features engineered: {len(plp_added)} added → total features now {len(features)}.")
                except Exception as e:
                    add_log(f"[L2] ⚠️ PLP feature generation failed (non-fatal): {e}")

            from app.services.ml_utils import apply_data_cleaning
            df = apply_data_cleaning(df, config, add_log, pre_split=True)
            if len(df) < 10:
                raise Exception(f"Not enough L2 data to train a model. Found {len(df)} rows after processing. Please lower timeframe or collect more data.")

                
        elif dataset_type == "historical_trades":
            from app.services.trade_data_processor import process_historical_trades
            trade_file = config.get("trade_file")
            bar_type = config.get("bar_type", "time")
            bar_size = config.get("bar_size", "1m")
            volume_threshold = float(config.get("volume_threshold", 10.0))
            is_deep_training = config.get("is_deep_training", False)
            target_rows = config.get("target_rows", 0)
            
            # ── Timeframe fallback ladder for Time Bars ──────────────────────
            # Ordered from smallest to largest (retry goes down this list)
            TIME_BAR_FALLBACK = ['1s', '5s', '1m', '5m', '15m', '1h', '4h', '1d']
            MIN_BARS_REQUIRED = 50  # Minimum bars needed for meaningful ML training

            if is_deep_training and target_rows > 0:
                min_required_rows = 1000
                if target_rows < min_required_rows:
                    add_log(f"⚠️ Target rows ({target_rows}) is too low to form enough bars. Auto-increasing to {min_required_rows}.")
                    target_rows = min_required_rows
                add_log(f"Starting Deep Training for Trades. Target: {target_rows} rows from Live Binance WebSocket...")
                df_raw = _run_live_trade_scraper(job.symbol, target_rows, db, job, add_log)
                if df_raw.empty:
                    raise Exception("Deep Training failed. Trade Scraper returned empty dataset.")
                
                df = process_historical_trades(
                    df_raw=df_raw, 
                    bar_type=bar_type, 
                    bar_size=bar_size, 
                    volume_threshold=volume_threshold, 
                    add_log_func=add_log
                )

                # ── Smart Bar Validation: Auto-retry with smaller timeframe ──
                if bar_type == "time" and len(df) < MIN_BARS_REQUIRED:
                    add_log(f"⚠️  Only {len(df)} bar(s) generated with '{bar_size}' timeframe from {target_rows} ticks.")
                    add_log(f"   High-frequency pairs (e.g. BTC/USDT) trade ~300–500 ticks/sec.")
                    add_log(f"   Trying smaller timeframes automatically...")

                    current_idx = TIME_BAR_FALLBACK.index(bar_size) if bar_size in TIME_BAR_FALLBACK else 2
                    # Try every timeframe smaller than the chosen one
                    for fallback_tf in TIME_BAR_FALLBACK[:current_idx]:
                        add_log(f"   🔄 Retrying with bar_size='{fallback_tf}'...")
                        df_retry = process_historical_trades(
                            df_raw=df_raw,
                            bar_type="time",
                            bar_size=fallback_tf,
                            volume_threshold=volume_threshold,
                            add_log_func=lambda msg: None  # silent retry
                        )
                        if len(df_retry) >= MIN_BARS_REQUIRED:
                            add_log(f"   ✅ Auto-fixed! Generated {len(df_retry)} bars using '{fallback_tf}' timeframe.")
                            df = df_retry
                            bar_size = fallback_tf  # update for logging
                            break
                    else:
                        # Still not enough — try volume bars as last resort
                        add_log(f"   🔄 Time bars insufficient. Trying Volume Bars (threshold: auto)...")
                        auto_vol_threshold = max(0.1, (df_raw['amount'].sum() / MIN_BARS_REQUIRED))
                        df_vol = process_historical_trades(
                            df_raw=df_raw,
                            bar_type="volume",
                            volume_threshold=auto_vol_threshold,
                            add_log_func=lambda msg: None
                        )
                        if len(df_vol) >= MIN_BARS_REQUIRED:
                            add_log(f"   ✅ Auto-fixed! Generated {len(df_vol)} Volume Bars (threshold={auto_vol_threshold:.4f}).")
                            df = df_vol
                        else:
                            # Give up with a helpful message
                            needed_for_1m = MIN_BARS_REQUIRED * 60 * 400  # ~50 bars × 60s × 400 trades/s
                            raise Exception(
                                f"Too few bars generated ({len(df)}) from {target_rows} ticks with '{bar_size}' timeframe. "
                                f"For '{bar_size}' Time Bars on BTC/USDT, you need at least ~{needed_for_1m:,} ticks. "
                                f"💡 Fix options: (1) Increase Target Rows significantly, "
                                f"(2) Switch to '1s' Bar Timeframe, or (3) Use Volume Bars."
                            )

            else:
                if not trade_file:
                    raise Exception("No Trade CSV file selected for Historical Trades training.")
                from app.core.storage_isolation import sanitize_filename, ensure_within_directory
                feeds_base = os.path.join(os.getcwd(), "app", "data_feeds")
                safe_trade = sanitize_filename(trade_file, allowed_extensions=(".csv", ".parquet"))
                file_path = ensure_within_directory(feeds_base, os.path.join(feeds_base, safe_trade))
                add_log(f"Loading Historical Trades from {safe_trade}")
                
                df = process_historical_trades(
                    file_path=file_path, 
                    bar_type=bar_type, 
                    bar_size=bar_size, 
                    volume_threshold=volume_threshold, 
                    add_log_func=add_log
                )

                # ── Smart Bar Validation for CSV mode too ──────────────────
                if bar_type == "time" and len(df) < MIN_BARS_REQUIRED:
                    add_log(f"⚠️  Only {len(df)} bar(s) from CSV with '{bar_size}' timeframe. Trying smaller timeframes...")
                    current_idx = TIME_BAR_FALLBACK.index(bar_size) if bar_size in TIME_BAR_FALLBACK else 2
                    for fallback_tf in TIME_BAR_FALLBACK[:current_idx]:
                        df_retry = process_historical_trades(
                            file_path=file_path,
                            bar_type="time",
                            bar_size=fallback_tf,
                            volume_threshold=volume_threshold,
                            add_log_func=lambda msg: None
                        )
                        if len(df_retry) >= MIN_BARS_REQUIRED:
                            add_log(f"   ✅ Auto-fixed! Generated {len(df_retry)} bars using '{fallback_tf}' timeframe.")
                            df = df_retry
                            break
                
            job.progress = 100.0
            
            # Modular Feature Engineering for Trades
            indicators = config.get("indicators", ["RSI", "MACD"])
            add_log(f"Calculating technical indicators for trade bars: {', '.join(indicators)}")
            
            INDICATOR_REGISTRY = {
                # Momentum
                "RSI": lambda d: d.ta.rsi(append=True),
                "Stoch": lambda d: d.ta.stoch(append=True),
                "ROC": lambda d: d.ta.roc(append=True),
                "CCI": lambda d: d.ta.cci(append=True),
                "WillR": lambda d: d.ta.willr(append=True),
                "MFI": lambda d: d.ta.mfi(append=True),
                
                # Trend
                "MACD": lambda d: d.ta.macd(append=True),
                "EMA": lambda d: d.ta.ema(append=True),
                "SMA": lambda d: d.ta.sma(append=True),
                "ADX": lambda d: d.ta.adx(append=True),
                "Supertrend": lambda d: d.ta.supertrend(append=True),
                "Parabolic SAR": lambda d: d.ta.psar(append=True),
                
                # Volatility
                "BBANDS": lambda d: d.ta.bbands(append=True),
                "ATR": lambda d: d.ta.atr(append=True),
                "Keltner Channel": lambda d: d.ta.kc(append=True),
                "Donchian Channel": lambda d: d.ta.donchian(append=True),
                
                # Volume
                "OBV": lambda d: d.ta.obv(append=True),
                "VWAP": lambda d: d.ta.vwap(append=True),
                "CMF": lambda d: d.ta.cmf(append=True),
                "ADOSC": lambda d: d.ta.adosc(append=True),
                
                # Institutional & Price Action
                "SMC FVG": lambda d: add_smc_fvg(d),
                "ICT Killzones": lambda d: add_ict_killzones(d),
                "Wick Rejection": lambda d: add_wick_rejection(d),
                "Market Structure": lambda d: add_swing_structure(d),
                "Order Blocks": lambda d: add_order_blocks(d),
                "Aether SMC Flow": lambda d: add_aether_smc_features(d),
                
                # Advanced Phase 2 Modules (Bulk Additions)
                "Advanced Trend & Momentum": lambda d: add_trend_momentum_features(d),
                "Advanced Volume & Flow": lambda d: add_volume_flow_features(d),
                "Advanced Volatility & Risk": lambda d: add_volatility_risk_features(d),
                "Advanced Geometric Cycles": lambda d: add_geometric_cycle_features(d),
                "Advanced Hedge Fund Confluence": lambda d: add_confluence_features(d),
                
                # --- Multi-Parameter (Dynamic) Variants ---
                # Momentum Multi
                "RSI Multi": lambda d: [d.ta.rsi(length=l, append=True) for l in [7, 14, 21]],
                "Stoch Multi": lambda d: [d.ta.stoch(k=k, d=3, append=True) for k in [9, 14, 21]],
                "ROC Multi": lambda d: [d.ta.roc(length=l, append=True) for l in [10, 20, 50]],
                "CCI Multi": lambda d: [d.ta.cci(length=l, append=True) for l in [14, 20, 40]],
                "WillR Multi": lambda d: [d.ta.willr(length=l, append=True) for l in [14, 28, 50]],
                "MFI Multi": lambda d: [d.ta.mfi(length=l, append=True) for l in [14, 21, 50]],
                
                # Trend Multi
                "MACD Multi": lambda d: [d.ta.macd(fast=f, slow=s, signal=sig, append=True) for f, s, sig in [(12,26,9), (8,21,5), (5,13,3)]],
                "EMA Multi": lambda d: [d.ta.ema(length=l, append=True) for l in [9, 21, 50, 200]],
                "SMA Multi": lambda d: [d.ta.sma(length=l, append=True) for l in [10, 20, 50, 200]],
                "ADX Multi": lambda d: [d.ta.adx(length=l, append=True) for l in [14, 28]],
                "Supertrend Multi": lambda d: [d.ta.supertrend(length=l, multiplier=m, append=True) for l, m in [(7,3), (10,3), (14,2)]],
                "Parabolic SAR Multi": lambda d: [d.ta.psar(af0=af, af=af, max_af=0.2, append=True) for af in [0.02, 0.04]],
                
                # Volatility Multi
                "BBANDS Multi": lambda d: [d.ta.bbands(length=l, append=True) for l in [20, 50]],
                "ATR Multi": lambda d: [d.ta.atr(length=l, append=True) for l in [7, 14, 21]],
                "Keltner Channel Multi": lambda d: [d.ta.kc(length=l, append=True) for l in [20, 50]],
                "Donchian Channel Multi": lambda d: [d.ta.donchian(length=l, append=True) for l in [20, 50]],
                
                # Volume Multi
                "CMF Multi": lambda d: [d.ta.cmf(length=l, append=True) for l in [20, 50]],
            }
            
            successful_indicators = []
            for ind in indicators:
                if ind == "VWAP_SD":
                    try:
                        vwap_feats = calculate_vwap_sd_features(df, anchor='Daily')
                        df['VWAP_Z_Score'] = vwap_feats['VWAP_Z_Score']
                        successful_indicators.append(ind)
                    except Exception as e:
                        add_log(f"⚠️ Skipped indicator '{ind}': {str(e)}")
                elif ind in INDICATOR_REGISTRY:
                    try:
                        INDICATOR_REGISTRY[ind](df)
                        successful_indicators.append(ind)
                    except Exception as e:
                        add_log(f"⚠️ Skipped indicator '{ind}': {str(e)}")
                else:
                    add_log(f"⚠️ Unknown indicator requested: '{ind}'")
                    
            add_log(f"Successfully calculated {len(successful_indicators)} features.")
            
            # --- CUSTOM INDICATORS (Arbitrary Python exec disabled for security) ---
            custom_indicators = config.get("custom_indicators", [])
            if _has_nonempty_custom_indicators(custom_indicators):
                add_log("⚠️ Custom Python indicator execution is disabled for server security. Use safe Custom Features formulas instead.")
                        
            # --- CUSTOM FEATURES (Feature Builder — Safe AST Evaluator) ---
            from app.core.safe_formula import safe_eval_formula
            custom_features = config.get("custom_features", [])
            for cf in custom_features:
                cf_name = cf.get("name")
                cf_formula = cf.get("formula")
                if cf_name and cf_formula:
                    try:
                        # Safely evaluate and assign to the dataframe
                        df[cf_name] = safe_eval_formula(df, cf_formula)
                        add_log(f"Successfully evaluated custom formula: {cf_name}")
                    except Exception as e:
                        add_log(f"⚠️ Failed to evaluate custom formula '{cf_name}': {e}")
                
            prediction_target = config.get("prediction_target", "classification")
            fee_threshold = float(config.get("fee_threshold", 0.001))
            if prediction_target == "smc_dynamic_mtf":
                from app.services.asmc_strategy.target_labeler import label_asmc_targets
                df = label_asmc_targets(df, config.get("asmc_htf", "4h"), config.get("asmc_ltf", "15m"))
            elif prediction_target == "advanced_setup":
                df = generate_advanced_setup_targets(df, 5, fee_threshold=fee_threshold)
                df['Target'] = df['Target_Direction']
            elif prediction_target == "multi_task":
                future_return = df['Close'].shift(-5) - df['Close']
                pct_return = future_return / df['Close']
                df['Target_Class'] = (pct_return > fee_threshold).astype(float)
                df['Target_Reg'] = pct_return
                df['Target'] = df['Target_Class']
                df.loc[future_return.isna(), 'Target'] = np.nan
                df.loc[future_return.isna(), 'Target_Reg'] = np.nan
            elif prediction_target == "classification":
                # Calculate future return 5 steps ahead
                future_return = df['Close'].shift(-5) - df['Close']
                pct_return = future_return / df['Close']
                # Target is 1 if positive return > fee, 0 otherwise
                df['Target'] = (pct_return > fee_threshold).astype(float)
                # Mask NaNs so they get dropped during cleaning
                df.loc[future_return.isna(), 'Target'] = np.nan
            else:
                df['Target'] = df['Close'].shift(-5)
                
            from app.services.ml_utils import apply_data_cleaning
            df = apply_data_cleaning(df, config, add_log, pre_split=True)
            if len(df) < 10:
                raise Exception(
                    f"Not enough data to train after processing Trades. Found {len(df)} rows after dropna. "
                    f"Auto-retry also failed to produce enough bars. "
                    f"💡 Suggestions: (1) Use '1s' Bar Timeframe with Live Scraping, "
                    f"(2) Increase Target Rows to 50,000+, or (3) Switch to Volume Bars."
                )
                
            trade_features_config = config.get("trade_features", ["cvd", "buy_volume", "sell_volume", "trade_count"])
            available_trade_feats = [f for f in trade_features_config if f in df.columns]
            
            indicator_cols = [col for col in df.columns if col not in ['Target', 'Open', 'High', 'Low', 'Close', 'Volume', 'cvd', 'buy_volume', 'sell_volume', 'trade_count', 'datetime', 'timestamp']]
            features = list(dict.fromkeys(available_trade_feats + indicator_cols))

            
            if not features:
                features = ['Close']
            

        else:
            ohlcv_start_date = config.get("ohlcv_start_date")
            ohlcv_end_date = config.get("ohlcv_end_date")
            exchange_name = config.get("exchange", "binance")
            add_log(f"Fetching historical OHLCV data for {job.symbol} from {exchange_name.upper()}...")
            if ohlcv_start_date or ohlcv_end_date:
                add_log(f"Date range: {ohlcv_start_date} to {ohlcv_end_date}")
            
            def update_progress(pct):
                job.progress = pct
                db.commit()
                
            def log_progress(msg):
                add_log(msg)
                
            df = fetch_data(
                job.symbol, 
                job.timeframe, 
                start_date=ohlcv_start_date, 
                end_date=ohlcv_end_date, 
                exchange_name=exchange_name,
                progress_callback=update_progress,
                log_callback=log_progress
            )
            add_log(f"Fetched {len(df)} rows of market data.")
            job.progress = 20.0
            db.commit()
            
            # 2. Modular Feature Engineering
            indicators = config.get("indicators", ["RSI", "MACD"])
            add_log(f"Calculating technical indicators: {', '.join(indicators)}")
            
            INDICATOR_REGISTRY = {
                # Momentum
                "RSI": lambda d: d.ta.rsi(append=True),
                "Stoch": lambda d: d.ta.stoch(append=True),
                "ROC": lambda d: d.ta.roc(append=True),
                "CCI": lambda d: d.ta.cci(append=True),
                "WillR": lambda d: d.ta.willr(append=True),
                "MFI": lambda d: d.ta.mfi(append=True),
                
                # Trend
                "MACD": lambda d: d.ta.macd(append=True),
                "EMA": lambda d: d.ta.ema(append=True),
                "SMA": lambda d: d.ta.sma(append=True),
                "ADX": lambda d: d.ta.adx(append=True),
                "Supertrend": lambda d: d.ta.supertrend(append=True),
                "Parabolic SAR": lambda d: d.ta.psar(append=True),
                
                # Volatility
                "BBANDS": lambda d: d.ta.bbands(append=True),
                "ATR": lambda d: d.ta.atr(append=True),
                "Keltner Channel": lambda d: d.ta.kc(append=True),
                "Donchian Channel": lambda d: d.ta.donchian(append=True),
                
                # Volume
                "OBV": lambda d: d.ta.obv(append=True),
                "VWAP": lambda d: d.ta.vwap(append=True),
                "CMF": lambda d: d.ta.cmf(append=True),
                "ADOSC": lambda d: d.ta.adosc(append=True),
                
                # Institutional & Price Action
                "SMC FVG": lambda d: add_smc_fvg(d),
                "ICT Killzones": lambda d: add_ict_killzones(d),
                "Wick Rejection": lambda d: add_wick_rejection(d),
                "Market Structure": lambda d: add_swing_structure(d),
                "Order Blocks": lambda d: add_order_blocks(d),
                "Aether SMC Flow": lambda d: add_aether_smc_features(d),
                
                # Advanced Phase 2 Modules (Bulk Additions)
                "Advanced Trend & Momentum": lambda d: add_trend_momentum_features(d),
                "Advanced Volume & Flow": lambda d: add_volume_flow_features(d),
                "Advanced Volatility & Risk": lambda d: add_volatility_risk_features(d),
                "Advanced Geometric Cycles": lambda d: add_geometric_cycle_features(d),
                "Advanced Hedge Fund Confluence": lambda d: add_confluence_features(d),
                
                # --- Multi-Parameter (Dynamic) Variants ---
                # Momentum Multi
                "RSI Multi": lambda d: [d.ta.rsi(length=l, append=True) for l in [7, 14, 21]],
                "Stoch Multi": lambda d: [d.ta.stoch(k=k, d=3, append=True) for k in [9, 14, 21]],
                "ROC Multi": lambda d: [d.ta.roc(length=l, append=True) for l in [10, 20, 50]],
                "CCI Multi": lambda d: [d.ta.cci(length=l, append=True) for l in [14, 20, 40]],
                "WillR Multi": lambda d: [d.ta.willr(length=l, append=True) for l in [14, 28, 50]],
                "MFI Multi": lambda d: [d.ta.mfi(length=l, append=True) for l in [14, 21, 50]],
                
                # Trend Multi
                "MACD Multi": lambda d: [d.ta.macd(fast=f, slow=s, signal=sig, append=True) for f, s, sig in [(12,26,9), (8,21,5), (5,13,3)]],
                "EMA Multi": lambda d: [d.ta.ema(length=l, append=True) for l in [9, 21, 50, 200]],
                "SMA Multi": lambda d: [d.ta.sma(length=l, append=True) for l in [10, 20, 50, 200]],
                "ADX Multi": lambda d: [d.ta.adx(length=l, append=True) for l in [14, 28]],
                "Supertrend Multi": lambda d: [d.ta.supertrend(length=l, multiplier=m, append=True) for l, m in [(7,3), (10,3), (14,2)]],
                "Parabolic SAR Multi": lambda d: [d.ta.psar(af0=af, af=af, max_af=0.2, append=True) for af in [0.02, 0.04]],
                
                # Volatility Multi
                "BBANDS Multi": lambda d: [d.ta.bbands(length=l, append=True) for l in [20, 50]],
                "ATR Multi": lambda d: [d.ta.atr(length=l, append=True) for l in [7, 14, 21]],
                "Keltner Channel Multi": lambda d: [d.ta.kc(length=l, append=True) for l in [20, 50]],
                "Donchian Channel Multi": lambda d: [d.ta.donchian(length=l, append=True) for l in [20, 50]],
                
                # Volume Multi
                "CMF Multi": lambda d: [d.ta.cmf(length=l, append=True) for l in [20, 50]],
            }
            
            successful_indicators = []
            for ind in indicators:
                if ind == "VWAP_SD":
                    try:
                        vwap_feats = calculate_vwap_sd_features(df, anchor='Daily')
                        df['VWAP_Z_Score'] = vwap_feats['VWAP_Z_Score']
                        successful_indicators.append(ind)
                    except Exception as e:
                        add_log(f"⚠️ Skipped indicator '{ind}': {str(e)}")
                elif ind in INDICATOR_REGISTRY:
                    try:
                        INDICATOR_REGISTRY[ind](df)
                        successful_indicators.append(ind)
                    except Exception as e:
                        add_log(f"⚠️ Skipped indicator '{ind}': {str(e)}")
                else:
                    add_log(f"⚠️ Unknown indicator requested: '{ind}'")
                    
            add_log(f"Successfully calculated {len(successful_indicators)} features.")
            
            # --- CUSTOM INDICATORS (Arbitrary Python exec disabled for security) ---
            custom_indicators = config.get("custom_indicators", [])
            if _has_nonempty_custom_indicators(custom_indicators):
                add_log("⚠️ Custom Python indicator execution is disabled for server security. Use safe Custom Features formulas instead.")
                        
            # --- CUSTOM FEATURES (Feature Builder — Safe AST Evaluator) ---
            from app.core.safe_formula import safe_eval_formula
            custom_features = config.get("custom_features", [])
            for cf in custom_features:
                cf_name = cf.get("name")
                cf_formula = cf.get("formula")
                if cf_name and cf_formula:
                    try:
                        # Safely evaluate and assign to the dataframe
                        df[cf_name] = safe_eval_formula(df, cf_formula)
                        add_log(f"Successfully evaluated custom formula: {cf_name}")
                    except Exception as e:
                        add_log(f"⚠️ Failed to evaluate custom formula '{cf_name}': {e}")
                
            horizon = int(config.get("forecast_horizon", config.get("prediction_horizon", 5)))
            prediction_target = config.get("prediction_target", "classification")
            fee_threshold = float(config.get("fee_threshold", 0.001))
            if prediction_target == "smc_dynamic_mtf":
                from app.services.asmc_strategy.target_labeler import label_asmc_targets
                df = label_asmc_targets(df, config.get("asmc_htf", "4h"), config.get("asmc_ltf", "15m"))
            elif prediction_target == "advanced_setup":
                df = generate_advanced_setup_targets(df, horizon, fee_threshold=fee_threshold)
                df['Target'] = df['Target_Direction'] # Dummy for dropna
            elif prediction_target == "multi_task":
                future_return = df['Close'].shift(-horizon) - df['Close']
                pct_return = future_return / df['Close']
                df['Target_Class'] = (pct_return > fee_threshold).astype(float)
                df['Target_Reg'] = pct_return
                df['Target'] = df['Target_Class'] # Dummy for dropna
                df.loc[future_return.isna(), 'Target'] = np.nan
                df.loc[future_return.isna(), 'Target_Reg'] = np.nan
            elif prediction_target == "classification":
                # Calculate future return 'horizon' steps ahead
                future_return = df['Close'].shift(-horizon) - df['Close']
                pct_return = future_return / df['Close']
                # Target is 1 if positive return > fee, 0 otherwise
                df['Target'] = (pct_return > fee_threshold).astype(float)
                # Mask NaNs so they get dropped during cleaning
                df.loc[future_return.isna(), 'Target'] = np.nan
            else:
                df['Target'] = df['Close'].shift(-horizon)
                
            from app.services.ml_utils import apply_data_cleaning
            df = apply_data_cleaning(df, config, add_log, pre_split=True)
            
            if len(df) < 10:
                raise Exception(f"Not enough market data to train a model. Found {len(df)} rows. Please increase the dataset period or lookback time.")
                
            # Save raw prices before global processing to prevent distorted profit calculation
            raw_prices_backup = df.copy()
            
            features = [col for col in df.columns if col not in ['Target', 'Open', 'High', 'Low', 'Close', 'Volume', 'Adj Close']]
            if not features:
                features = ['Close']
        
        # ── Append Alternative Data ──
        alt_features = [f for f in (config.get("alt_features") or []) if isinstance(f, str) and f.strip()]
        if alt_features:
            add_log(f"Fetching Alternative Data Features: {', '.join(alt_features)}")
            from app.services.alternative_data_fetcher import AlternativeDataFetcher
            fetcher = AlternativeDataFetcher()
            try:
                # Need to use new event loop if inside a celery worker thread
                try:
                    loop = asyncio.get_event_loop()
                    if loop.is_closed():
                        raise RuntimeError
                except RuntimeError:
                    loop = asyncio.new_event_loop()
                    asyncio.set_event_loop(loop)
                    
                alt_df = loop.run_until_complete(fetcher.build_alternative_features(df.index, job.symbol, alt_features))
                for f in alt_features:
                    if f in alt_df.columns:
                        df[f] = alt_df[f].values
                        if f not in features:
                            features.append(f)
                add_log("Successfully merged alternative data.")
            except Exception as e:
                add_log(f"⚠️ Failed to fetch alternative data: {str(e)}")
            finally:
                try:
                    loop.run_until_complete(fetcher.close())
                except: pass
                
        check_cancelled()
        
        # 3. Prepare Data
        if not is_auto_resume:
            job.progress = 0.0
            db.commit()
            add_log("Data download complete. Main training starting from 0%...")
            set_progress(10.0)
        else:
            add_log("Resuming from checkpoint, bypassing progress reset...")
            
        add_log("Preparing and scaling data...")
        set_progress(30.0)
        from sklearn.preprocessing import MinMaxScaler, StandardScaler, RobustScaler
        
        # FIX: Ensure no Infs exist
        df.replace([np.inf, -np.inf], np.nan, inplace=True)
        
        # ── MISSING DATA THRESHOLD FILTER ──
        missing_threshold = config.get("missing_data_threshold")
        if missing_threshold is not None and not (is_fine_tune or is_auto_resume):
            from app.services.ml_utils import apply_missing_data_threshold
            naturally_zero = ['liquidation_volume', 'spread', 'volume', 'buy_volume', 'sell_volume', 'trade_count', 'obi']
            df, features = apply_missing_data_threshold(
                df=df, 
                threshold=float(missing_threshold), 
                naturally_zero_features=naturally_zero, 
                add_log=add_log
            )

        # Drop any remaining rows with NaNs after dropping bad columns
        df.dropna(inplace=True)

        # Preserve raw un-differenced prices across ALL dataset types for backtest & DVC replay
        if 'raw_prices_backup' not in locals():
            raw_prices_backup = df.copy()

        # ── GLOBAL FRACTIONAL DIFFERENCING ──
        if config.get("fractional_diff", False):
            d_val = config.get("fractional_d_value", 0.5)
            add_log(f"Applying Fractional Differentiation (d={d_val}) globally...")
            from app.services.ml_fractional_diff import apply_fractional_differentiation
            exclude = ['Target', 'Target_Direction', 'Target_SL', 'Target_TP', 'Target_Class', 'Target_Reg', 'timestamp', 'datetime', 'Open', 'High', 'Low', 'Close', 'Volume', 'Adj Close']
            df = apply_fractional_differentiation(df, d_value=d_val, exclude_cols=exclude)
            add_log(f"Fractional Differentiation complete. Shape: {df.shape}")
            
            if len(df) < 10:
                raise Exception(f"After Fractional Differentiation, only {len(df)} rows remain. Please fetch more data or disable Fractional Differentiation.")
        
        # ── GLOBAL FEATURE CLEANER ──
        # Ensure no non-stationary or raw price columns leak into ANY dataset type (Hybrid, L2, OHLCV, etc.)
        global_forbidden = [
            "Close", "Open", "High", "Low", "Volume", "Adj Close", "microprice",
            "price", "trade_price", "last_price", "mid_price",
            "timestamp", "datetime", "CVD_Proxy", "vwap", "VWAP",
            "Target", "Target_Direction", "Target_SL", "Target_TP", "Target_Class", "Target_Reg",
            *[f"bid_price_{i}" for i in range(1, 21)],
            *[f"ask_price_{i}" for i in range(1, 21)],
        ]

        fine_tune_locked_features = None
        fine_tune_pca_model = None
        if is_fine_tune and _prev_path:
            import re
            match = re.search(r'job_(train_\d+)', str(_prev_path))
            prev_base_no_ext = os.path.splitext(str(_prev_path))[0]
            prev_dir = os.path.dirname(str(_prev_path))
            candidate_jsons = [
                prev_base_no_ext + ".json",
                os.path.join(prev_dir, "metadata.json"),
            ]
            json_path = next((p for p in candidate_jsons if p and os.path.exists(p)), None)
            if json_path:
                try:
                    with open(json_path, 'r') as f:
                        meta = json.load(f)

                    # Load and apply saved PCA model BEFORE hard-syncing features so PCA_Comp_* columns are real transforms, not 0.0 pads
                    candidate_pcas = [
                        meta.get("pca_path"),
                        prev_base_no_ext + ".pca",
                        os.path.join(prev_dir, f"pca_{match.group(1)}.pkl") if match else None,
                        os.path.join(prev_dir, "model.pca"),
                    ]
                    pca_file = next((p for p in candidate_pcas if p and os.path.exists(p)), None)
                    if pca_file:
                        try:
                            loaded_pca = joblib.load(pca_file)
                            if isinstance(loaded_pca, dict) and "pca" in loaded_pca and "to_compress" in loaded_pca:
                                to_compress = loaded_pca["to_compress"]
                                pca_cols = loaded_pca.get("pca_cols") or [f"PCA_Comp_{i+1}" for i in range(loaded_pca["pca"].n_components_)]
                                for mc in to_compress:
                                    if mc not in df.columns:
                                        df[mc] = 0.0
                                x_comp_scaled = loaded_pca["scaler"].transform(df[to_compress].fillna(0.0))
                                x_pca_vals = loaded_pca["pca"].transform(x_comp_scaled)
                                for idx_c, col_c in enumerate(pca_cols):
                                    df[col_c] = x_pca_vals[:, idx_c]
                                fine_tune_pca_model = loaded_pca
                                add_log(f"🔄 Applied saved PCA model ({len(pca_cols)} components) for fine-tune consistency.")
                        except Exception as e_pca:
                            add_log(f"⚠️ Failed to apply saved PCA model during fine-tune: {e_pca}")

                    if "features" in meta and len(meta["features"]) > 0:
                        old_features = list(meta["features"])
                        add_log(f"🔄 Hard-syncing {len(old_features)} exact features from JSON metadata ({os.path.basename(json_path)}) to prevent observation space mismatch.")
                        features = old_features
                        fine_tune_locked_features = list(old_features)
                        # Pad missing columns with 0.0 in current df
                        missing = [f for f in features if f not in df.columns]
                        if missing:
                            add_log(f"⚠️ Padding {len(missing)} missing features with 0.0 to match old model shape.")
                            for col in missing:
                                df[col] = 0.0
                except Exception as e:
                    add_log(f"⚠️ Failed to hard-sync features from JSON metadata: {e}")
            elif match:
                prev_job_id = match.group(1)
                old_dataset = os.path.join(dataset_dir, f"dataset_{prev_job_id}.csv")
                if os.path.exists(old_dataset):
                    try:
                        old_df = pd.read_csv(old_dataset, nrows=0)
                        old_features = [c for c in old_df.columns if c not in global_forbidden]
                        add_log(f"🔄 Hard-syncing {len(old_features)} exact features from previous dataset {prev_job_id} to prevent observation space mismatch.")
                        features = old_features
                        fine_tune_locked_features = list(old_features)
                        missing = [f for f in features if f not in df.columns]
                        if missing:
                            add_log(f"⚠️ Padding {len(missing)} missing features with 0.0 to match old model shape.")
                            for col in missing:
                                df[col] = 0.0
                    except Exception as e:
                        add_log(f"⚠️ Failed to hard-sync features from old dataset: {e}")

        if fine_tune_locked_features is not None:
            # Preserve exact saved feature list & ordering for fine-tune so model input_size always matches checkpoint
            features = [f for f in fine_tune_locked_features if f in df.columns]
        else:
            original_feature_count = len(features)
            features = [f for f in features if f not in global_forbidden and f in df.columns]
            if len(features) < original_feature_count:
                add_log(f"🛡️ Global Feature Cleaner: Removed {original_feature_count - len(features)} non-stationary/leaky features.")
            
        if not features:
            add_log("⚠️ All features were removed! Falling back to 'obi' or first available numerical column.")
            features = ["obi"] if "obi" in df.columns else [df.select_dtypes(include=[np.number]).columns[0]]
        # Ensure features are saved to config so auto-resume uses the exact same shape
        _update_job_config_keys({"features": features})
            
        prediction_target = config.get("prediction_target", "classification")
        if prediction_target == "classification" and df['Target'].nunique() == 1:
            add_log("⚠️ Target variable has only one class (no variance). Artificially adding an opposite label to prevent model crash.")
            opposite_label = 1 if df['Target'].iloc[0] == 0 else 0
            df.iloc[0, df.columns.get_loc('Target')] = opposite_label
            df.iloc[-1, df.columns.get_loc('Target')] = opposite_label

        # Extract base arrays for initial split
        X_base = df[features].values
        prediction_target = config.get("prediction_target", "classification")
        if prediction_target == "advanced_setup":
            y_base = df[['Target_Direction', 'Target_SL', 'Target_TP']].values
        elif prediction_target == "multi_task":
            y_base = df[['Target_Class', 'Target_Reg']].values
        else:
            y_base = df['Target'].values

        # ── INITIAL DATA SPLIT (To prevent data leakage) ──
        X_train_raw, X_test_raw, y_train_raw, y_test_raw = apply_data_split(X_base, y_base, config, add_log)
        
        # Convert back to DataFrame for advanced processing
        df_train = pd.DataFrame(X_train_raw, columns=features, index=df.index[:len(X_train_raw)])
        df_test = pd.DataFrame(X_test_raw, columns=features, index=df.index[-len(X_test_raw):])

        # Apply leakage-free post-split cleaning (train-only mean imputation & zscore/IQR bounds)
        from app.services.ml_utils import apply_post_split_cleaning
        df_train, df_test, y_train_raw, y_test_raw = apply_post_split_cleaning(
            df_train, df_test, y_train_raw, y_test_raw, config, add_log
        )

        # --- PRE-PCA DVC Dataset Snapshot (save unscaled, pre-PCA features so resume always re-runs PCA cleanly) ---
        dvc_saved_pre_pca = False
        if not (is_auto_resume or has_saved_dataset):
            try:
                check_cancelled()
                dataset_dir = os.path.join("uploads", "datasets")
                os.makedirs(dataset_dir, exist_ok=True)
                dvc_filename = f"dataset_{job.id}.csv"
                dataset_path = os.path.join(dataset_dir, dvc_filename)
                _tr_pre = df_train.copy()
                _te_pre = df_test.copy()
                if prediction_target == "advanced_setup":
                    _tr_pre['Target_Direction'] = y_train_raw[:, 0]
                    _tr_pre['Target_SL'] = y_train_raw[:, 1]
                    _tr_pre['Target_TP'] = y_train_raw[:, 2]
                    _te_pre['Target_Direction'] = y_test_raw[:, 0]
                    _te_pre['Target_SL'] = y_test_raw[:, 1]
                    _te_pre['Target_TP'] = y_test_raw[:, 2]
                elif prediction_target == "multi_task":
                    _tr_pre['Target_Class'] = y_train_raw[:, 0]
                    _tr_pre['Target_Reg'] = y_train_raw[:, 1]
                    _te_pre['Target_Class'] = y_test_raw[:, 0]
                    _te_pre['Target_Reg'] = y_test_raw[:, 1]
                    _tr_pre['Target'] = _tr_pre['Target_Class']
                    _te_pre['Target'] = _te_pre['Target_Class']
                else:
                    _tr_pre['Target'] = y_train_raw.ravel()
                    _te_pre['Target'] = y_test_raw.ravel()
                df_dvc_pre = pd.concat([_tr_pre, _te_pre])
                if 'raw_prices_backup' in locals() and 'Close' not in df_dvc_pre.columns:
                    for _pcol in ('Close', 'close', 'microprice', 'trade_price', 'price'):
                        if _pcol in raw_prices_backup.columns:
                            try:
                                df_dvc_pre['Close'] = raw_prices_backup.loc[df_dvc_pre.index, _pcol].values
                                break
                            except Exception:
                                pass
                df_dvc_pre.reset_index().to_csv(dataset_path, index=False)
                dvc_saved_pre_pca = True
                add_log(f"💾 DVC Snapshot (unscaled, pre-PCA) saved to {dataset_path}")
            except (TrainingCancelledException, TrainingPausedException, TrainingSupersededException):
                raise
            except Exception as _pre_dvc_ex:
                add_log(f"⚠️ Failed to save pre-PCA DVC Snapshot: {_pre_dvc_ex}")

        # Preserve saved .pca artifact when resuming from a checkpoint or legacy post-PCA dataset
        if fine_tune_pca_model is None and (is_auto_resume or _loaded_has_pca_cols):
            _job_pca_candidate = os.path.join(model_dir, f"model_{job.id}.pca")
            if os.path.exists(_job_pca_candidate):
                try:
                    _loaded_job_pca = joblib.load(_job_pca_candidate)
                    if isinstance(_loaded_job_pca, dict) and "pca" in _loaded_job_pca and "to_compress" in _loaded_job_pca:
                        fine_tune_pca_model = _loaded_job_pca
                        _to_comp = _loaded_job_pca["to_compress"]
                        _pca_cols = _loaded_job_pca.get("pca_cols") or [
                            f"PCA_Comp_{i+1}" for i in range(_loaded_job_pca["pca"].n_components_)
                        ]
                        if not all(c in df_train.columns for c in _pca_cols) and all(c in df_train.columns for c in _to_comp):
                            _tr_pca = _loaded_job_pca["pca"].transform(_loaded_job_pca["scaler"].transform(df_train[_to_comp].fillna(0.0)))
                            _te_pca = _loaded_job_pca["pca"].transform(_loaded_job_pca["scaler"].transform(df_test[_to_comp].fillna(0.0)))
                            df_train = pd.concat(
                                [df_train.drop(columns=_to_comp), pd.DataFrame(_tr_pca, columns=_pca_cols, index=df_train.index)],
                                axis=1,
                            )
                            df_test = pd.concat(
                                [df_test.drop(columns=_to_comp), pd.DataFrame(_te_pca, columns=_pca_cols, index=df_test.index)],
                                axis=1,
                            )
                            if all(c in df.columns for c in _to_comp):
                                _full_pca = _loaded_job_pca["pca"].transform(_loaded_job_pca["scaler"].transform(df[_to_comp].fillna(0.0)))
                                df = pd.concat(
                                    [df.drop(columns=_to_comp), pd.DataFrame(_full_pca, columns=_pca_cols, index=df.index)],
                                    axis=1,
                                )
                            features = [c for c in df_train.columns if c not in ['Target', 'Target_Direction', 'Target_SL', 'Target_TP', 'Target_Class', 'Target_Reg']]
                        add_log(f"🔄 Restored saved PCA artifact ({os.path.basename(_job_pca_candidate)}) for resume consistency.")
                except Exception as _res_pca_ex:
                    add_log(f"⚠️ Failed to restore saved PCA artifact on resume: {_res_pca_ex}")

        pca_model_data = fine_tune_pca_model

        # ── ADVANCED FEATURE ENGINEERING (PCA & SHAP) ──
        # Apply PCA Orthogonalization to handle collinearity without data loss
        if config.get("apply_pca_collinearity", True) and not (is_fine_tune or is_auto_resume) and not _loaded_has_pca_cols:
            from app.services.ml_utils import apply_pca_orthogonalization
            df_train, df_test, pca_model_data = apply_pca_orthogonalization(
                df_train, df_test, target_col='Target', add_log=add_log
            )
            # Reconstruct the feature list
            features = [c for c in df_train.columns if c not in ['Target', 'Target_Direction', 'Target_SL', 'Target_TP', 'Target_Class', 'Target_Reg']]
            
            # Apply PCA to the main dataframe so RL engine and backtesters receive the correct features
            if pca_model_data is not None:
                try:
                    to_compress = pca_model_data['to_compress']
                    pca_cols = pca_model_data['pca_cols']
                    X_comp = df[to_compress].fillna(0)
                    X_scaled_full = pca_model_data['scaler'].transform(X_comp)
                    X_pca_full = pca_model_data['pca'].transform(X_scaled_full)
                    df_pca = pd.DataFrame(X_pca_full, columns=pca_cols, index=df.index)
                    df = pd.concat([df.drop(columns=to_compress), df_pca], axis=1)
                except Exception as e:
                    add_log(f"⚠️ Failed to apply PCA to main df: {e}")
                # Eagerly persist .pca so checkpoint auto-resume can reconstruct exact PCA features
                try:
                    check_cancelled()
                    os.makedirs(model_dir, exist_ok=True)
                    joblib.dump(pca_model_data, os.path.join(model_dir, f"model_{job.id}.pca"))
                except (TrainingCancelledException, TrainingPausedException, TrainingSupersededException):
                    raise
                except Exception as _early_pca_ex:
                    add_log(f"⚠️ Failed to pre-save PCA artifact: {_early_pca_ex}")

        # Add targets back to df_train and df_test AFTER PCA to prevent target leakage
        if prediction_target == "advanced_setup":
            df_train['Target_Direction'] = y_train_raw[:, 0]
            df_train['Target_SL'] = y_train_raw[:, 1]
            df_train['Target_TP'] = y_train_raw[:, 2]
            df_test['Target_Direction'] = y_test_raw[:, 0]
            df_test['Target_SL'] = y_test_raw[:, 1]
            df_test['Target_TP'] = y_test_raw[:, 2]
        elif prediction_target == "multi_task":
            df_train['Target_Class'] = y_train_raw[:, 0]
            df_train['Target_Reg'] = y_train_raw[:, 1]
            df_test['Target_Class'] = y_test_raw[:, 0]
            df_test['Target_Reg'] = y_test_raw[:, 1]
            df_train['Target'] = df_train['Target_Class']
            df_test['Target'] = df_test['Target_Class']
        else:
            df_train['Target'] = y_train_raw.ravel()
            df_test['Target'] = y_test_raw.ravel()

        # Apply SHAP-based smart feature selection to filter out noise
        if config.get("apply_shap_selection", True) and not (is_fine_tune or is_auto_resume):
            from app.services.ml_utils import apply_shap_feature_selection
            is_clf = (prediction_target == "classification" or prediction_target == "advanced_setup")
            shap_variance = float(config.get("shap_variance_threshold", 0.95))
            
            target_col_shap = 'Target' if prediction_target != "advanced_setup" else 'Target_Direction'
            cols_to_keep = features + [target_col_shap]
            df_train_shap = df_train[cols_to_keep].copy()
            
            df_train_shap, selected_features = apply_shap_feature_selection(
                df_train_shap, 
                target_col=target_col_shap, 
                cumulative_importance=shap_variance,
                is_classification=is_clf, 
                add_log=add_log
            )
            features = selected_features
            import gc
            del df_train_shap
            gc.collect()

        # Apply Auto Feature Selection (Phase 4 Hybrid RF+MI Ranking)
        if config.get("auto_feature_selection", True) and not (is_fine_tune or is_auto_resume):
            from app.services.ml_utils import apply_auto_feature_selection
            is_clf = (prediction_target == "classification" or prediction_target == "advanced_setup")
            top_n_features = int(config.get("auto_feature_count", 50))
            target_col_auto = 'Target' if prediction_target != "advanced_setup" else 'Target_Direction'
            
            cols_to_keep = features + [target_col_auto]
            df_train_auto = df_train[cols_to_keep].copy()
            
            df_train_auto, selected_features = apply_auto_feature_selection(
                df_train_auto,
                target_col=target_col_auto,
                top_n=top_n_features,
                is_classification=is_clf,
                add_log=add_log
            )
            features = selected_features
            import gc
            del df_train_auto
            gc.collect()

        # Ensure features are saved to config again after advanced filtering
        _update_job_config_keys({"features": features})
            
        X_train_final = df_train[features].values
        X_test_final = df_test[features].values
        
        if prediction_target == "advanced_setup":
            y_train_final = df_train[['Target_Direction', 'Target_SL', 'Target_TP']].values
            y_test_final = df_test[['Target_Direction', 'Target_SL', 'Target_TP']].values
        elif prediction_target == "multi_task":
            y_train_final = df_train[['Target_Class', 'Target_Reg']].values
            y_test_final = df_test[['Target_Class', 'Target_Reg']].values
        else:
            y_train_final = df_train['Target'].values
            y_test_final = df_test['Target'].values
        
        is_multi_output = (prediction_target == "advanced_setup" or prediction_target == "multi_task")
        scaling_method = config.get("scaling_method", "none")
        if scaling_method == "standard":
            add_log("Using StandardScaler for feature scaling.")
            scaler_x = StandardScaler()
        elif scaling_method == "robust":
            add_log("Using RobustScaler for feature scaling.")
            scaler_x = RobustScaler()
        elif scaling_method == "minmax":
            add_log("Using MinMaxScaler for feature scaling.")
            scaler_x = MinMaxScaler()
        else:
            add_log("No feature scaling applied (None).")
            scaler_x = None

        scaler_y = MinMaxScaler() if scaling_method != "none" else None
        
        if scaler_x is not None:
            X_train = scaler_x.fit_transform(X_train_final)
            X_test = scaler_x.transform(X_test_final)
        else:
            X_train = X_train_final
            X_test = X_test_final
        
        prediction_target_early = config.get("prediction_target", "classification")
        if prediction_target_early == "classification":
            y_train = y_train_final.reshape(-1, 1).astype(int)
            y_test = y_test_final.reshape(-1, 1).astype(int)
            scaler_y = None
        elif is_multi_output:
            y_train = np.copy(y_train_final)
            y_test = np.copy(y_test_final)
            
            # Ensure classification targets are strictly integers (0 or 1)
            # This prevents ValueError in sklearn accuracy_score if NaNs were imputed with mean
            y_train[:, 0] = np.round(y_train[:, 0]).astype(int)
            y_test[:, 0] = np.round(y_test[:, 0]).astype(int)
            
            if prediction_target_early == "multi_task" and scaler_y is not None:
                y_train[:, 1] = scaler_y.fit_transform(y_train[:, 1].reshape(-1, 1)).ravel()
                y_test[:, 1] = scaler_y.transform(y_test[:, 1].reshape(-1, 1)).ravel()
            elif prediction_target_early == "advanced_setup" and scaler_y is not None:
                y_train[:, 1:] = scaler_y.fit_transform(y_train[:, 1:])
                y_test[:, 1:] = scaler_y.transform(y_test[:, 1:])
        else:
            if scaler_y is not None:
                y_train = scaler_y.fit_transform(y_train_final.reshape(-1, 1))
                y_test = scaler_y.transform(y_test_final.reshape(-1, 1))
            else:
                y_train = y_train_final.reshape(-1, 1)
                y_test = y_test_final.reshape(-1, 1)
        
        # We need df_scaled for saving the DVC snapshot
        df_scaled = pd.concat([df_train, df_test])
        df_scaled[features] = np.vstack((X_train, X_test))
        if prediction_target == "advanced_setup":
            df_scaled[['Target_Direction', 'Target_SL', 'Target_TP']] = np.vstack((y_train, y_test))
        elif prediction_target == "multi_task":
            df_scaled[['Target_Class', 'Target_Reg']] = np.vstack((y_train, y_test))
            df_scaled['Target'] = df_scaled['Target_Class']

        else:
            df_scaled['Target'] = np.vstack((y_train, y_test)).ravel()

        if 'raw_prices_backup' in locals() and 'Close' not in df_scaled.columns:
            for _pcol in ('Close', 'close', 'microprice', 'trade_price', 'price'):
                if _pcol in raw_prices_backup.columns:
                    try:
                        df_scaled['Close'] = raw_prices_backup.loc[df_scaled.index, _pcol].values
                        break
                    except Exception:
                        pass
        
        # ── Walk-Forward Cross-Validation (ALL model types) ──────────────────
        # Runs BEFORE SMOTE to prevent data leakage. Results stored in cv_result for later save.
        check_cancelled()
        cv_result = {}
        try:
            from app.services.ml_walk_forward_cv import run_walk_forward_cv
            actual_algorithm = f"Ensemble ({config.get('ensemble_method', 'voting')})" if config.get("is_ensemble", False) else job.algorithm
            cv_result = run_walk_forward_cv(
                algorithm=actual_algorithm,
                X_train=X_train,
                y_train=y_train,
                features=features,
                prediction_target=prediction_target_early,
                epochs=int(config.get("epochs", 10)),
                learning_rate=float(config.get("learning_rate", 0.1)),
                max_depth=int(config.get("max_depth", 6)),
                add_log=add_log
            )
        except Exception as _cv_ex:
            add_log(f"⚠️ Walk-Forward CV failed (non-critical): {_cv_ex}")
        check_cancelled()

        # FIX: Ensure y_train has at least 3 samples of each class for Stacking CV (cv=3)
        if prediction_target_early == "classification":
            y_train_flat = y_train if is_multi_output else y_train.ravel()
            unique_classes, class_counts = np.unique(y_train_flat, return_counts=True)
            min_count = class_counts.min() if len(class_counts) > 1 else 0
            if len(unique_classes) < 2 or min_count < 3:
                add_log(f"⚠️ y_train has extreme class imbalance. Forcing min 3 samples per class for cross-validation.")
                for cls_val in [0, 1]:
                    cls_idx = np.where(y_train_flat == cls_val)[0]
                    if len(cls_idx) < 3:
                        needed = 3 - len(cls_idx)
                        opp_cls = 1 if cls_val == 0 else 0
                        opp_idx = np.where(y_train_flat == opp_cls)[0]
                        # Change the first 'needed' samples of the opposite class
                        for i in range(min(needed, len(opp_idx))):
                            y_train_flat[opp_idx[i]] = cls_val
                y_train = y_train_flat.reshape(-1, 1)
                
            # Apply modular imbalance strategy (SMOTE/Undersampling/Class Weights)
            X_train, y_train = apply_imbalance_strategy(X_train, y_train, config, add_log, is_classification=True)
            
            # RAM Management: Clean up after data prep is finished
            import gc
            gc.collect()
            
        # Apply Time-Series Data Augmentation to Training Set Only
        aug_strategy = config.get("augmentation_strategy", "none")
        aug_factor = int(config.get("augmentation_factor", 2))
        aug_samples = int(config.get("augmentation_samples", 0))
        if aug_strategy != "none" and (aug_factor > 1 or (aug_strategy == "timegan" and aug_samples > 0)):
            add_log(f"Applying Data Augmentation ({aug_strategy}) factor {aug_factor}x to training set...")
            from app.services.ml_augmentation import apply_data_augmentation
            _train_df = pd.DataFrame(X_train, columns=features)
            if prediction_target == "advanced_setup":
                _train_df['Target_Direction'] = y_train[:, 0]
                _train_df['Target_SL'] = y_train[:, 1]
                _train_df['Target_TP'] = y_train[:, 2]
            elif prediction_target == "multi_task":
                _train_df['Target_Class'] = y_train[:, 0]
                _train_df['Target_Reg'] = y_train[:, 1]
            else:
                _train_df['Target'] = y_train.ravel()
            
            _aug_df = apply_data_augmentation(
                _train_df,
                strategy=aug_strategy,
                factor=aug_factor,
                samples=aug_samples,
                prediction_target=prediction_target,
            )
            X_train = _aug_df[features].values
            
            if prediction_target == "advanced_setup":
                y_train = _aug_df[['Target_Direction', 'Target_SL', 'Target_TP']].values
            elif prediction_target == "multi_task":
                y_train = _aug_df[['Target_Class', 'Target_Reg']].values
            else:
                y_train = _aug_df['Target'].values.reshape(-1, 1)
            add_log(f"Data Augmentation complete. New train size: {len(X_train)} rows.")
            set_progress(40.0)
        
        # FIX: Wrap X in DataFrame to preserve feature names.
        # This eliminates the SHAP / sklearn "X does not have valid feature names" warning spam.
        X_train_df = pd.DataFrame(X_train, columns=features)
        X_test_df  = pd.DataFrame(X_test,  columns=features)
        
        # --- PHASE 5: DVC Dataset Freezing (already saved pre-PCA above; fallback only if pre-PCA save failed) ---
        if dvc_saved_pre_pca or is_auto_resume or has_saved_dataset:
            dataset_path = os.path.join("uploads", "datasets", f"dataset_{job.id}.csv")
        else:
            dataset_path = None
            try:
                dataset_dir = os.path.join("uploads", "datasets")
                os.makedirs(dataset_dir, exist_ok=True)
                dvc_filename = f"dataset_{job.id}.csv"
                dataset_path = os.path.join(dataset_dir, dvc_filename)
                df_dvc = pd.concat([df_train, df_test])
                if 'raw_prices_backup' in locals() and 'Close' not in df_dvc.columns:
                    for _pcol in ('Close', 'close', 'microprice', 'trade_price', 'price'):
                        if _pcol in raw_prices_backup.columns:
                            try:
                                df_dvc['Close'] = raw_prices_backup.loc[df_dvc.index, _pcol].values
                                break
                            except Exception:
                                pass
                df_dvc.reset_index().to_csv(dataset_path, index=False)
                add_log(f"💾 DVC Snapshot (unscaled) saved to {dataset_path}")
            except Exception as e:
                add_log(f"⚠️ Failed to save DVC Snapshot: {e}")
                dataset_path = None
        # -------------------------------------
        
        job.progress = 10.0
        
        model_filename = f"model_{job.id}.pkl"
        model_dir = os.path.join("uploads", "models", f"job_{job.id}")
        os.makedirs(model_dir, exist_ok=True)
        model_path = os.path.join(model_dir, model_filename)
        
        epochs = int(config.get("epochs", 10))
        learning_rate = float(config.get("learning_rate", 0.1))
        max_depth = int(config.get("max_depth", 6))
        min_samples_split = int(config.get("min_samples_split", 2))
        num_leaves = int(config.get("num_leaves", 31))
        prediction_target = config.get("prediction_target", "classification")
        is_classification_target = (prediction_target == "classification")
        eval_metric = config.get("eval_metric", "rmse")

        optuna_trials_history: list = []
        use_automl = config.get("use_automl", False)
        if use_automl and job.algorithm in ["Random Forest", "XGBoost", "LightGBM", "CatBoost"]:
            check_cancelled()
            from app.services.ml_automl import run_optuna_study
            n_trials = config.get("automl_trials", 20)
            # Carve a chronological validation split strictly from X_train so X_test remains an untouched holdout
            val_split = max(10, int(len(X_train_df) * 0.8))
            if val_split < len(X_train_df) - 2:
                X_opt_tr, X_opt_val = X_train_df.iloc[:val_split], X_train_df.iloc[val_split:]
                y_opt_tr = (y_train[:val_split] if is_multi_output else y_train[:val_split].ravel())
                y_opt_val = (y_train[val_split:] if is_multi_output else y_train[val_split:].ravel())
            else:
                X_opt_tr, X_opt_val = X_train_df, X_train_df
                y_opt_tr = y_train if is_multi_output else y_train.ravel()
                y_opt_val = y_opt_tr
            best_params = run_optuna_study(
                algorithm=job.algorithm,
                X_train=X_opt_tr,
                y_train=y_opt_tr,
                X_val=X_opt_val,
                y_val=y_opt_val,
                is_classification=is_classification_target,
                n_trials=n_trials,
                add_log=add_log,
                trials_out=optuna_trials_history,
                check_cancelled=check_cancelled,
            )
            # Forward all tuned hyperparameters into the final model constructor
            if best_params:
                epochs = int(best_params.get('n_estimators', best_params.get('iterations', epochs)))
                max_depth = int(best_params.get('max_depth', best_params.get('depth', max_depth)))
                learning_rate = float(best_params.get('learning_rate', learning_rate))
                if 'min_samples_split' in best_params:
                    min_samples_split = int(best_params['min_samples_split'])
                if 'num_leaves' in best_params:
                    num_leaves = int(best_params['num_leaves'])
        
        final_accuracy = None
        final_f1 = None
        final_latency = None
        final_explainability = {}

        def process_metrics(metrics_str, is_classification):
            nonlocal final_accuracy, final_f1
            add_log(metrics_str)
            try:
                metrics_dict = json.loads(metrics_str.replace("[METRICS] ", ""))
                if is_classification:
                    final_accuracy = metrics_dict.get("Accuracy", 0.0)
                    final_f1 = metrics_dict.get("F1_Score", 0.0)
                else:
                    if prediction_target not in ("multi_task", "advanced_setup"):
                        final_accuracy = metrics_dict.get("R2_Score", 0.0) # Use R2 for accuracy display
                        final_f1 = metrics_dict.get("MSE", metrics_dict.get("RMSE", 0.0))
            except Exception:
                pass

        # 4. Train Model
        check_cancelled()
        is_ensemble = config.get("is_ensemble", False)
        ensemble_fi_list = None
        
        if is_ensemble:
            ensemble_method = config.get('ensemble_method', 'voting')
            add_log(f"Building Custom Ensemble ({ensemble_method})...")
            if ensemble_method == "rl_moe":
                moe_preset = config.get("moeRewardTarget", "None")
                rl_algo = config.get("rlAlgorithm", "PPO")
                
                base_models = config.get("base_models", [])
                preset_name = "Custom Selection"
                base_set = set(base_models)
                if base_set == {"ARIMA", "Random Forest", "GARCH"}:
                    preset_name = "The Quant Macro Master"
                elif base_set == {"1D-CNN", "Transformer", "LightGBM"}:
                    preset_name = "The HFT Scalper"
                elif base_set == {"PPO-RL", "LSTM", "QR-DQN"}:
                    preset_name = "The RL Alpha Seeker"
                elif base_set == {"HMM", "GRU", "CatBoost"}:
                    preset_name = "The Regime & Trend Follower"
                elif base_set == {"Auto-Encoder", "QR-DQN", "XGBoost"}:
                    preset_name = "The Anomaly & Risk Protector"
                elif base_set == {"Liquid-NN", "Decision-Transformer", "DeepLOB"}:
                    preset_name = "The Ultimate Deep Quant"
                
                add_log(f"🎯 Genuine MoE Preset Selected: {preset_name}")
                add_log(f"   ↳ Reward Target: {moe_preset} | RL Agent: {rl_algo}")
            set_progress(50.0)
            
            import logging
            class DBLogHandler(logging.Handler):
                def emit(self, record):
                    msg = self.format(record)
                    if "[PROGRESS]" in msg:
                        # Dynamically adjust model names based on market type to avoid confusing the user
                        if job.market_type == 'crypto' and "Forex" in msg:
                            msg = msg.replace("Forex", "Crypto")
                        add_log(msg)
            
            db_handler = DBLogHandler()
            mapper_logger = logging.getLogger('app.services.advanced_ml.moe_model_mapper')
            mapper_logger.addHandler(db_handler)
            mapper_logger.setLevel(logging.INFO)
            ensemble_method = config.get("ensemble_method", "voting")
            base_model_names = config.get("base_models", ["Random Forest", "XGBoost"])
            meta_model_name = config.get("meta_model", "Logistic Regression")
            voting_strategy = config.get("voting_strategy", "soft")
            auto_optimize_weights = config.get("auto_optimize_weights", False)
            feature_subspacing = config.get("feature_subspacing", False)
            
            estimators = []
            
            # Use the genuine model mapper for 40+ native algorithms
            from app.services.advanced_ml.moe_model_mapper import get_genuine_base_estimator
            
            def get_estimator(name, is_clf):
                return get_genuine_base_estimator(name, config, is_clf)
                
            is_classification_target = (prediction_target == "classification")
            
            import random
            from sklearn.pipeline import make_pipeline
            from sklearn.compose import ColumnTransformer
            
            for idx, m_name in enumerate(base_model_names):
                est = get_estimator(m_name, is_classification_target)
                
                if feature_subspacing:
                    # Randomly select ~75% of features for each base model to reduce correlation
                    num_features = max(1, int(len(features) * 0.75))
                    subset_features = random.sample(features, num_features)
                    # ColumnTransformer passes only the selected features to the estimator
                    col_trans = ColumnTransformer(
                        [('pass', 'passthrough', subset_features)],
                        remainder='drop'
                    )
                    est = make_pipeline(col_trans, est)
                
                estimators.append((f"{m_name.replace(' ', '_').lower()}_{idx}", est))
                
            if not estimators:
                raise Exception("No valid base models selected for ensemble.")
                
            if ensemble_method == "voting":
                if is_classification_target:
                    from sklearn.ensemble import VotingClassifier
                    model = VotingClassifier(estimators=estimators, voting=voting_strategy)
                else:
                    from sklearn.ensemble import VotingRegressor
                    model = VotingRegressor(estimators=estimators)
            elif ensemble_method == "rl_moe":
                add_log("🚀 Initiating RL-Based Mixture of Experts (MoE) Engine...")
                from app.services.advanced_ml.moe_engine import RLMoEEngine
                rl_algo = config.get("rlAlgorithm", "PPO")
                reward_tgt = config.get("moeRewardTarget", "Sharpe")
                commission = config.get("commission", 0.001)
                slippage = config.get("slippage", 0.001)
                
                moe_engine = RLMoEEngine(
                    rl_algorithm=rl_algo, 
                    reward_target=reward_tgt,
                    commission=commission,
                    slippage=slippage
                )
                
                add_log(f"Training {len(estimators)} Base Experts for MoE (using TimeSeriesSplit OOF predictions to prevent in-sample overfitting)...")
                from sklearn.base import clone
                from sklearn.model_selection import TimeSeriesSplit

                y_moe_1d = y_train[:, 0] if (is_multi_output and len(y_train.shape) > 1) else y_train.ravel()
                tscv_moe = TimeSeriesSplit(n_splits=3)
                oof_mask = np.zeros(len(X_train_df), dtype=bool)
                oof_preds_matrix = np.zeros((len(X_train_df), len(estimators)), dtype=np.float32)

                fitted_estimators = []
                for est_idx, (name, est) in enumerate(estimators):
                    for tr_i, va_i in tscv_moe.split(X_train_df):
                        try:
                            fold_est = clone(est)
                            fold_est.fit(X_train_df.iloc[tr_i], y_moe_1d[tr_i])
                            p_va = fold_est.predict(X_train_df.iloc[va_i])
                            if np.ndim(p_va) > 1 and p_va.shape[1] > 1:
                                p_va = p_va[:, 0]
                            oof_preds_matrix[va_i, est_idx] = np.ravel(p_va)
                            oof_mask[va_i] = True
                        except Exception:
                            pass
                    # Fit final base estimator on full training fold for inference
                    est.fit(X_train_df, y_moe_1d)
                    fitted_estimators.append(est)
                
                moe_engine.base_estimators = fitted_estimators
                if oof_mask.sum() >= 20:
                    base_predictions_train = oof_preds_matrix[oof_mask]
                    moe_states = X_train_df.values[oof_mask]
                    moe_returns = (y_train[oof_mask] if is_multi_output else y_train.ravel()[oof_mask])
                else:
                    preds_list = [np.ravel(e.predict(X_train_df)[:, 0] if np.ndim(e.predict(X_train_df)) > 1 else e.predict(X_train_df)) for e in fitted_estimators]
                    base_predictions_train = np.column_stack(preds_list)
                    moe_states = X_train_df.values
                    moe_returns = y_train.ravel() if not is_multi_output else y_train
                
                add_log(f"Training {rl_algo} Master Agent to optimize weights...")
                moe_engine.train_master_agent(
                    base_predictions=base_predictions_train,
                    market_states=moe_states,
                    actual_returns=moe_returns,
                    total_timesteps=5000,
                    model_save_path=model_path + "_rl_agent.zip"
                )
                
                model = moe_engine
            else: # stacking
                # Setup meta model
                if is_classification_target:
                    from sklearn.ensemble import StackingClassifier
                    from sklearn.linear_model import LogisticRegression
                    meta_clf = get_estimator(meta_model_name, True) if meta_model_name != "Logistic Regression" else LogisticRegression(random_state=42, max_iter=1000)
                    model = StackingClassifier(estimators=estimators, final_estimator=meta_clf, cv=3)
                else:
                    from sklearn.ensemble import StackingRegressor
                    from sklearn.linear_model import LinearRegression
                    meta_reg = get_estimator(meta_model_name, False) if meta_model_name != "Logistic Regression" else LinearRegression()
                    model = StackingRegressor(estimators=estimators, final_estimator=meta_reg, cv=3)

            if is_multi_output and ensemble_method != "rl_moe":
                if is_classification_target:
                    from sklearn.multioutput import MultiOutputClassifier
                    model = MultiOutputClassifier(model)
                else:
                    from sklearn.multioutput import MultiOutputRegressor
                    model = MultiOutputRegressor(model)

            add_log(f"Training {ensemble_method.capitalize()} Ensemble with {len(estimators)} base models...")
            set_progress(60.0)
            start_time = time.time()

            # --- Auto Optimize Weights on an internal validation split (leakage-free; never touches X_test) ---
            if ensemble_method == "voting" and auto_optimize_weights and voting_strategy == "soft":
                add_log("Auto-optimizing ensemble weights on internal validation split (leakage-free)...")
                from sklearn.base import clone
                val_split = max(10, int(len(X_train_df) * 0.8))
                if val_split < len(X_train_df) - 2:
                    X_w_tr, X_w_val = X_train_df.iloc[:val_split], X_train_df.iloc[val_split:]
                    y_w_tr = y_train[:val_split] if is_multi_output else y_train[:val_split].ravel()
                    y_w_val = y_train[val_split:] if is_multi_output else y_train[val_split:].ravel()
                else:
                    X_w_tr, X_w_val = X_train_df, X_train_df
                    y_w_tr = y_train if is_multi_output else y_train.ravel()
                    y_w_val = y_w_tr

                acc_scores = []
                for _ename, base_est in estimators:
                    try:
                        tmp_est = clone(base_est)
                        tmp_est.fit(X_w_tr, y_w_tr[:, 0] if (is_multi_output and np.ndim(y_w_tr) > 1) else y_w_tr)
                        preds_w = tmp_est.predict(X_w_val)
                        y_cmp = y_w_val[:, 0] if (is_multi_output and np.ndim(y_w_val) > 1) else y_w_val
                        if is_classification_target:
                            acc = float(np.mean(np.ravel(preds_w) == np.ravel(y_cmp)))
                        else:
                            from sklearn.metrics import r2_score
                            acc = float(r2_score(y_cmp, preds_w))
                        acc_scores.append(max(0.01, acc))
                    except Exception:
                        acc_scores.append(1.0)
                total_acc = sum(acc_scores)
                weights = [acc / total_acc for acc in acc_scores]
                if hasattr(model, "weights"):
                    model.weights = weights
                elif hasattr(model, "estimator") and hasattr(model.estimator, "weights"):
                    model.estimator.weights = weights
                add_log(f"Optimized Weights: {[round(w, 3) for w in weights]}")

            model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())

            # --- Correlation Matrix ---
            add_log("Generating Model Prediction Correlation Matrix...")
            try:
                preds_dict = {}
                fitted_estimators = model.estimators_ if hasattr(model, 'estimators_') else []
                for name, est in zip([e[0] for e in estimators], fitted_estimators):
                    try:
                        p = est.predict(X_test_df)
                        preds_dict[name] = p[:, 0] if (np.ndim(p) > 1 and p.shape[1] > 1) else np.ravel(p)
                    except Exception:
                        pass
                
                if preds_dict and len(preds_dict) > 1:
                    preds_df = pd.DataFrame(preds_dict)
                    corr_matrix = preds_df.corr().fillna(0.0).to_dict()
                    add_log("[CORRELATION] " + json.dumps(corr_matrix))
            except Exception as e:
                add_log(f"Failed to generate correlation matrix: {e}")

            end_time = time.time()
            final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
            
            y_pred = model.predict(X_test_df)
            
            # Pad y_pred if it's 1D but y_test is multi-output (e.g. rl_moe bypasses MultiOutputClassifier)
            if is_multi_output and len(y_pred.shape) == 1:
                y_pred_padded = np.zeros_like(y_test)
                y_pred_padded[:, 0] = y_pred
                y_pred = y_pred_padded
                
            if is_classification_target:
                # Ensure y_pred is discrete for classification metrics (Fixes mix of binary and continuous targets error)
                if np.issubdtype(y_pred.dtype, np.floating) or y_pred.dtype == float:
                    y_pred = (y_pred >= 0.5).astype(int)
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), True)
            elif prediction_target in ("advanced_setup", "multi_task"):
                y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                y_dir_p = ((y_pred[:, 0] if (y_pred.ndim > 1 and y_pred.shape[1] > 1) else y_pred.ravel()) >= 0.5).astype(int)
                process_metrics(calculate_classification_metrics(y_dir_t, y_dir_p), True)
            else:
                process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            joblib.dump(model, model_path)
            
            # Simple feature importance fallback for voting ensemble
            if ensemble_method == "voting":
                try:
                    # Approximate feature importances if estimators have it. 
                    # If Pipeline is used (feature subspacing), we need to extract from step.
                    importances_list = []
                    for est in model.estimators_:
                        actual_est = est
                        if hasattr(est, 'steps'):
                            actual_est = est.steps[-1][1] 
                        if hasattr(actual_est, "feature_importances_"):
                            importances_list.append(actual_est.feature_importances_)
                    
                    if importances_list:
                        importances = np.mean(importances_list, axis=0)
                        # mock extract_feature_importance output
                        # Note: with subspacing, feature length might mismatch, so this is a rough fallback
                        fi_dict = {f: float(imp) for f, imp in zip(features[:len(importances)], importances)}
                        sorted_fi = sorted(fi_dict.items(), key=lambda x: x[1], reverse=True)[:10]
                        fi_log = "[FEATURE_IMPORTANCE] " + json.dumps({k: v for k, v in sorted_fi})
                        add_log(fi_log)
                        ensemble_fi_list = [{"name": str(k), "value": float(v)} for k, v in sorted_fi]
                except Exception as e:
                    pass
            
            add_log(f"Ensemble training complete.")
            set_progress(70.0)
            
            if 'db_handler' in locals() and 'mapper_logger' in locals():
                mapper_logger.removeHandler(db_handler)
            
        elif job.algorithm in ['MuZero', 'Meta-RL', 'HRL', 'MAPPO', 'GAIL']:
            raise ValueError(
                f"{job.algorithm} is Experimental / Coming Soon — disabled to prevent dummy model deployment."
            )
            
        elif job.algorithm in ['ARIMA', 'VAR', 'GARCH', 'EGARCH', 'NeuralProphet', 'HMM', 'Markov-Switching', 'Bayesian NN']:
            add_log(f"Training Econometric/Macro Model: {job.algorithm}...")
            
            # Use the existing Forex Model Factory for these advanced statistical engines
            from app.services.ml.forex_model_factory import get_forex_model
            model = get_forex_model(job.algorithm, config)
            
            # Since these return Scikit-Learn compatible wrappers, we can fit and predict directly
            try:
                model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())
            except Exception as e:
                add_log(f"⚠️ Warning: {job.algorithm} fit raised error '{e}'. Model may have fallen back to dummy.")
                
            start_time = time.time()
            y_pred = model.predict(X_test_df)
            end_time = time.time()
            final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
            
            # If the model wrapper returned a 1D array but the target is multi-output (e.g. ARIMA),
            # pad the predictions so metric calculations and backtesting don't crash.
            if is_multi_output and (y_pred.ndim == 1 or y_pred.shape[1] == 1):
                padded = np.zeros((len(y_pred), y_test.shape[1]))
                padded[:, 0] = y_pred.ravel()
                y_pred = padded
            
            # Process Metrics (threshold continuous predictions for classification targets)
            if prediction_target == "classification":
                y_pred_arr = np.asarray(y_pred)
                if np.issubdtype(y_pred_arr.dtype, np.floating):
                    y_pred_cls = (y_pred_arr >= 0.5).astype(int)
                else:
                    y_pred_cls = y_pred_arr.astype(int)
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred_cls), True)
            else:
                process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            
            # The model objects from forex factory might not be natively picklable if they contain
            # deep neural nets or complex C-extensions, so we use a try-except to ensure pipeline completes.
            try:
                joblib.dump(model, model_path)
            except Exception as e:
                add_log(f"⚠️ Note: Custom wrapper for {job.algorithm} could not be persisted via joblib ({e}).")
            
        elif job.algorithm == "Random Forest":
            add_log(f"Training Random Forest ({prediction_target.capitalize()})...")
            if prediction_target == "classification":
                from sklearn.ensemble import RandomForestClassifier
                model = None
                if is_fine_tune and _prev_path and os.path.exists(_prev_path):
                    try:
                        model = joblib.load(_prev_path)
                        if hasattr(model, 'n_features_in_') and model.n_features_in_ != X_train.shape[1]:
                            raise ValueError(f"Feature mismatch: old model expected {model.n_features_in_}, new data has {X_train.shape[1]}")
                        model.warm_start = True
                        model.n_estimators += epochs
                        add_log(f"✅ Fine-Tuning RF Classifier: adding {epochs} trees → total {model.n_estimators}")
                    except Exception as _ft_e:
                        add_log(f"⚠️ Fine-tune load failed ({_ft_e}), falling back to fresh.")
                        model = None
                if model is None:
                    model = RandomForestClassifier(n_estimators=epochs, max_depth=max_depth, min_samples_split=min_samples_split, random_state=42, class_weight='balanced')
                try:
                    model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())
                except ValueError as e:
                    if is_fine_tune and "feature" in str(e).lower():
                        add_log(f"⚠️ Fine-tune fit failed: {e}. Falling back to fresh training.")
                        model = RandomForestClassifier(n_estimators=epochs, max_depth=max_depth, min_samples_split=min_samples_split, random_state=42, class_weight='balanced')
                        model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())
                    else:
                        raise e
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), True)
            else:
                from sklearn.ensemble import RandomForestRegressor
                from sklearn.multioutput import MultiOutputRegressor
                model = None
                if is_fine_tune and _prev_path and os.path.exists(_prev_path):
                    try:
                        loaded_rf = joblib.load(_prev_path)
                        if isinstance(loaded_rf, MultiOutputRegressor) and is_multi_output:
                            model = loaded_rf
                            add_log(f"✅ Fine-Tuning RF MultiOutputRegressor from checkpoint")
                        else:
                            if hasattr(loaded_rf, 'n_features_in_') and loaded_rf.n_features_in_ != X_train.shape[1]:
                                raise ValueError(f"Feature mismatch: old model expected {loaded_rf.n_features_in_}, new data has {X_train.shape[1]}")
                            loaded_rf.warm_start = True
                            loaded_rf.n_estimators += epochs
                            model = MultiOutputRegressor(loaded_rf) if is_multi_output else loaded_rf
                            add_log(f"✅ Fine-Tuning RF Regressor: adding {epochs} trees → total {loaded_rf.n_estimators}")
                    except Exception as _ft_e:
                        add_log(f"⚠️ Fine-tune load failed ({_ft_e}), falling back to fresh.")
                        model = None
                if model is None:
                    base_rf = RandomForestRegressor(n_estimators=epochs, max_depth=max_depth, min_samples_split=min_samples_split, random_state=42)
                    model = MultiOutputRegressor(base_rf) if is_multi_output else base_rf
                try:
                    model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())
                except ValueError as e:
                    if is_fine_tune and "feature" in str(e).lower():
                        add_log(f"⚠️ Fine-tune fit failed: {e}. Falling back to fresh training.")
                        base_rf = RandomForestRegressor(n_estimators=epochs, max_depth=max_depth, min_samples_split=min_samples_split, random_state=42)
                        model = MultiOutputRegressor(base_rf) if is_multi_output else base_rf
                        model.fit(X_train_df, y_train if is_multi_output else y_train.ravel())
                    else:
                        raise e
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if prediction_target in ("advanced_setup", "multi_task"):
                    y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                    y_dir_p = ((y_pred[:, 0] if (y_pred.ndim > 1 and y_pred.shape[1] > 1) else y_pred.ravel()) >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(y_dir_t, y_dir_p), True)
                    if y_pred.ndim > 1 and y_pred.shape[1] > 1 and y_test.ndim > 1 and y_test.shape[1] > 1:
                        process_metrics(calculate_regression_metrics(y_test[:, 1:], y_pred[:, 1:]), False)
                else:
                    process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            joblib.dump(model, model_path)
            
            if config.get("use_clustered_importance"):
                try:
                    from app.services.ml_feature_clustering import get_feature_clusters, clustered_mda
                    add_log("Computing Clustered Feature Importance (MDA)...")
                    _clusters = get_feature_clusters(X_train_df, features, threshold=0.5)
                    _, fi_log = clustered_mda(model, X_test_df, y_test if is_multi_output else y_test.ravel(), _clusters, is_classification=(prediction_target=="classification"), n_repeats=3)
                    if fi_log: add_log(fi_log)
                except Exception as e_clust:
                    add_log(f"⚠️ Clustered MDA failed: {e_clust}. Falling back to default FI.")
                    fi_log = extract_feature_importance(model, features)
                    if fi_log: add_log(fi_log)
            else:
                fi_log = extract_feature_importance(model, features)
                if fi_log: add_log(fi_log)
            add_log(f"Random Forest training complete.")
            
        elif job.algorithm == "XGBoost":
            add_log(f"Training XGBoost ({prediction_target.capitalize()})...")
            _xgb_init = None
            if is_fine_tune:
                try:
                    _prev_xgb = joblib.load(_prev_path)
                    if hasattr(_prev_xgb, 'n_features_in_') and _prev_xgb.n_features_in_ != X_train.shape[1]:
                        raise ValueError(f"Feature mismatch: old expected {_prev_xgb.n_features_in_}, new has {X_train.shape[1]}")
                    _xgb_init = _prev_xgb.get_booster()
                    add_log(f"✅ Fine-Tuning XGBoost: continuing from previous booster")
                except Exception as _ft_e:
                    add_log(f"⚠️ XGBoost fine-tune load failed ({_ft_e}), training fresh.")
            y_tr_fit = y_train[:, 0] if is_multi_output else y_train.ravel()
            y_te_fit = y_test[:, 0] if is_multi_output else y_test.ravel()
            if prediction_target == "classification":
                from xgboost import XGBClassifier
                num_pos = max(y_train.sum(), 1.0)
                num_neg = max(len(y_train) - num_pos, 0.0)
                spw = num_neg / num_pos
                model = XGBClassifier(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, random_state=42, scale_pos_weight=spw)
                try:
                    model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], verbose=False, xgb_model=_xgb_init)
                except ValueError as e:
                    if is_fine_tune and "feature" in str(e).lower():
                        add_log(f"⚠️ XGBoost fine-tune fit failed: {e}. Falling back to fresh training.")
                        model = XGBClassifier(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, random_state=42, scale_pos_weight=spw)
                        model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], verbose=False)
                    else:
                        raise e
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if is_multi_output and (y_pred.ndim == 1 or y_pred.shape[1] == 1):
                    padded = np.zeros((len(y_pred), y_test.shape[1])); padded[:, 0] = y_pred.ravel(); y_pred = padded
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), True)
            else:
                from xgboost import XGBRegressor
                if is_multi_output:
                    from sklearn.multioutput import MultiOutputRegressor
                    base_xgb = XGBRegressor(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, random_state=42)
                    model = MultiOutputRegressor(base_xgb)
                    model.fit(X_train_df, y_train)
                else:
                    model = XGBRegressor(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, random_state=42)
                    try:
                        model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], verbose=False, xgb_model=_xgb_init)
                    except ValueError as e:
                        if is_fine_tune and "feature" in str(e).lower():
                            add_log(f"⚠️ XGBoost fine-tune fit failed: {e}. Falling back to fresh training.")
                            model = XGBRegressor(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, random_state=42)
                            model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], verbose=False)
                        else:
                            raise e
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if prediction_target in ("advanced_setup", "multi_task"):
                    y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                    y_dir_p = ((y_pred[:, 0] if (y_pred.ndim > 1 and y_pred.shape[1] > 1) else y_pred.ravel()) >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(y_dir_t, y_dir_p), True)
                    if y_pred.ndim > 1 and y_pred.shape[1] > 1 and y_test.ndim > 1 and y_test.shape[1] > 1:
                        process_metrics(calculate_regression_metrics(y_test[:, 1:], y_pred[:, 1:]), False)
                else:
                    process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            joblib.dump(model, model_path)
            
            if config.get("use_clustered_importance"):
                try:
                    from app.services.ml_feature_clustering import get_feature_clusters, clustered_mda
                    add_log("Computing Clustered Feature Importance (MDA)...")
                    _clusters = get_feature_clusters(X_train_df, features, threshold=0.5)
                    _, fi_log = clustered_mda(model, X_test_df, y_test if is_multi_output else y_test.ravel(), _clusters, is_classification=(prediction_target=="classification"), n_repeats=3)
                    if fi_log: add_log(fi_log)
                except Exception as e_clust:
                    add_log(f"⚠️ Clustered MDA failed: {e_clust}. Falling back to default FI.")
                    fi_log = extract_feature_importance(model, features)
                    if fi_log: add_log(fi_log)
            else:
                fi_log = extract_feature_importance(model, features)
                if fi_log: add_log(fi_log)
            add_log(f"XGBoost training complete.")
            
        elif job.algorithm == "LSTM":
            add_log("Initializing PyTorch LSTM network...")
            from app.models.classic_dl_models import SimpleLSTM
            from app.services.mtl.trainer import PyTorchTrainer
            
            if prediction_target == "multi_task":
                from app.services.mtl.wrapper import DualHeadModel
                base_model = SimpleLSTM(input_size=X_train.shape[1], hidden_size=64, num_layers=2, output_size=64)
                model = DualHeadModel(base_model=base_model, hidden_dim=64)
            else:
                out_size = 3 if prediction_target == "advanced_setup" else 1
                model = SimpleLSTM(input_size=X_train.shape[1], hidden_size=64, num_layers=2, output_size=out_size)
                
            model_path = model_path.replace(".pkl", ".pt")
            final_latency, preds_class = PyTorchTrainer.train_model(
                model=model, X_train=X_train, y_train=y_train, X_test=X_test, y_test=y_test,
                config=config, job=job, add_log=add_log, process_metrics=process_metrics,
                calculate_classification_metrics=calculate_classification_metrics, calculate_regression_metrics=calculate_regression_metrics,
                model_path=model_path, previous_model_path=_prev_path if is_fine_tune else None,
                check_cancelled=check_cancelled, db=db
            )
        elif job.algorithm == "LightGBM":
            add_log(f"Training LightGBM ({prediction_target.capitalize()})...")
            import lightgbm as lgb
            _lgb_init = None
            if is_fine_tune and not is_multi_output:
                try:
                    _lgb_init = joblib.load(_prev_path)
                    add_log(f"✅ Fine-Tuning LightGBM: continuing from previous model")
                except Exception as _ft_e:
                    add_log(f"⚠️ LightGBM fine-tune load failed ({_ft_e}), training fresh.")
            y_tr_fit = y_train[:, 0] if is_multi_output else y_train.ravel()
            y_te_fit = y_test[:, 0] if is_multi_output else y_test.ravel()
            if prediction_target == "classification":
                model = lgb.LGBMClassifier(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, num_leaves=num_leaves, random_state=42, verbose=-1, class_weight='balanced')
                # FIX: Use DataFrame (X_train_df) so feature names are preserved -> eliminates warning spam
                model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], init_model=_lgb_init)
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if is_multi_output and (y_pred.ndim == 1 or y_pred.shape[1] == 1):
                    padded = np.zeros((len(y_pred), y_test.shape[1])); padded[:, 0] = y_pred.ravel(); y_pred = padded
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), True)
            else:
                if is_multi_output:
                    from sklearn.multioutput import MultiOutputRegressor
                    base_lgb = lgb.LGBMRegressor(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, num_leaves=num_leaves, random_state=42, verbose=-1)
                    model = MultiOutputRegressor(base_lgb)
                    model.fit(X_train_df, y_train)
                else:
                    model = lgb.LGBMRegressor(n_estimators=epochs, learning_rate=learning_rate, max_depth=max_depth, num_leaves=num_leaves, random_state=42, verbose=-1)
                    model.fit(X_train_df, y_tr_fit, eval_set=[(X_test_df, y_te_fit)], init_model=_lgb_init)
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if prediction_target in ("advanced_setup", "multi_task"):
                    y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                    y_dir_p = ((y_pred[:, 0] if (y_pred.ndim > 1 and y_pred.shape[1] > 1) else y_pred.ravel()) >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(y_dir_t, y_dir_p), True)
                    if y_pred.ndim > 1 and y_pred.shape[1] > 1 and y_test.ndim > 1 and y_test.shape[1] > 1:
                        process_metrics(calculate_regression_metrics(y_test[:, 1:], y_pred[:, 1:]), False)
                else:
                    process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            joblib.dump(model, model_path)
            
            if config.get("use_clustered_importance"):
                try:
                    from app.services.ml_feature_clustering import get_feature_clusters, clustered_mda
                    add_log("Computing Clustered Feature Importance (MDA)...")
                    _clusters = get_feature_clusters(X_train_df, features, threshold=0.5)
                    _, fi_log = clustered_mda(model, X_test_df, y_test if is_multi_output else y_test.ravel(), _clusters, is_classification=(prediction_target=="classification"), n_repeats=3)
                    if fi_log: add_log(fi_log)
                except Exception as e_clust:
                    add_log(f"⚠️ Clustered MDA failed: {e_clust}. Falling back to default FI.")
                    fi_log = extract_feature_importance(model, features)
                    if fi_log: add_log(fi_log)
            else:
                fi_log = extract_feature_importance(model, features)
                if fi_log: add_log(fi_log)
            add_log("LightGBM training complete.")

        elif job.algorithm == "CatBoost":
            add_log(f"Training CatBoost ({prediction_target.capitalize()})...")
            import catboost as cb
            _cb_init = None
            if is_fine_tune:
                try:
                    _cb_init = joblib.load(_prev_path)
                    add_log(f"✅ Fine-Tuning CatBoost: initialising from previous model")
                except Exception as _ft_e:
                    add_log(f"⚠️ CatBoost fine-tune load failed ({_ft_e}), training fresh.")
            cb_depth = min(max_depth, 16)
            y_tr_fit = y_train[:, 0] if is_multi_output else y_train.ravel()
            y_te_fit = y_test[:, 0] if is_multi_output else y_test.ravel()
            if prediction_target == "classification":
                model = cb.CatBoostClassifier(iterations=epochs, learning_rate=learning_rate, depth=cb_depth, random_seed=42, verbose=False, auto_class_weights='Balanced')
                model.fit(X_train_df, y_tr_fit, eval_set=(X_test_df, y_te_fit), init_model=_cb_init)
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if is_multi_output and (y_pred.ndim == 1 or y_pred.shape[1] == 1):
                    padded = np.zeros((len(y_pred), y_test.shape[1])); padded[:, 0] = y_pred.ravel(); y_pred = padded
                process_metrics(calculate_classification_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), True)
            else:
                if is_multi_output:
                    from sklearn.multioutput import MultiOutputRegressor
                    base_cb = cb.CatBoostRegressor(iterations=epochs, learning_rate=learning_rate, depth=cb_depth, random_seed=42, verbose=False)
                    model = MultiOutputRegressor(base_cb)
                    model.fit(X_train_df, y_train)
                else:
                    model = cb.CatBoostRegressor(iterations=epochs, learning_rate=learning_rate, depth=cb_depth, random_seed=42, verbose=False)
                    model.fit(X_train_df, y_tr_fit, eval_set=(X_test_df, y_te_fit), init_model=_cb_init)
                start_time = time.time()
                y_pred = model.predict(X_test_df)
                end_time = time.time()
                final_latency = max(1.0, (end_time - start_time) / max(1, len(X_test)) * 1000)
                if prediction_target in ("advanced_setup", "multi_task"):
                    y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                    y_dir_p = ((y_pred[:, 0] if (y_pred.ndim > 1 and y_pred.shape[1] > 1) else y_pred.ravel()) >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(y_dir_t, y_dir_p), True)
                    if y_pred.ndim > 1 and y_pred.shape[1] > 1 and y_test.ndim > 1 and y_test.shape[1] > 1:
                        process_metrics(calculate_regression_metrics(y_test[:, 1:], y_pred[:, 1:]), False)
                else:
                    process_metrics(calculate_regression_metrics(y_test if is_multi_output else y_test.ravel(), y_pred), False)
                
            job.progress = 80.0
            joblib.dump(model, model_path)
            
            if config.get("use_clustered_importance"):
                try:
                    from app.services.ml_feature_clustering import get_feature_clusters, clustered_mda
                    add_log("Computing Clustered Feature Importance (MDA)...")
                    _clusters = get_feature_clusters(X_train_df, features, threshold=0.5)
                    _, fi_log = clustered_mda(model, X_test_df, y_test if is_multi_output else y_test.ravel(), _clusters, is_classification=(prediction_target=="classification"), n_repeats=3)
                    if fi_log: add_log(fi_log)
                except Exception as e_clust:
                    add_log(f"⚠️ Clustered MDA failed: {e_clust}. Falling back to default FI.")
                    fi_log = extract_feature_importance(model, features)
                    if fi_log: add_log(fi_log)
            else:
                fi_log = extract_feature_importance(model, features)
                if fi_log: add_log(fi_log)
            add_log("CatBoost training complete.")

        elif job.algorithm == "GRU":
            add_log("Initializing PyTorch GRU network...")
            from app.models.classic_dl_models import SimpleGRU
            from app.services.mtl.trainer import PyTorchTrainer
            
            if prediction_target == "multi_task":
                from app.services.mtl.wrapper import DualHeadModel
                base_model = SimpleGRU(input_size=X_train.shape[1], hidden_size=64, num_layers=2, output_size=64)
                model = DualHeadModel(base_model=base_model, hidden_dim=64)
            else:
                out_size = 3 if prediction_target == "advanced_setup" else 1
                model = SimpleGRU(input_size=X_train.shape[1], hidden_size=64, num_layers=2, output_size=out_size)
                
            model_path = model_path.replace(".pkl", ".pt")
            final_latency, preds_class = PyTorchTrainer.train_model(
                model=model, X_train=X_train, y_train=y_train, X_test=X_test, y_test=y_test,
                config=config, job=job, add_log=add_log, process_metrics=process_metrics,
                calculate_classification_metrics=calculate_classification_metrics, calculate_regression_metrics=calculate_regression_metrics,
                model_path=model_path, previous_model_path=_prev_path if is_fine_tune else None,
                check_cancelled=check_cancelled, db=db
            )
        elif job.algorithm == "1D-CNN":
            add_log("Initializing PyTorch 1D-CNN network...")
            from app.models.classic_dl_models import CNN1D
            from app.services.mtl.trainer import PyTorchTrainer
            
            if prediction_target == "multi_task":
                from app.services.mtl.wrapper import DualHeadModel
                base_model = CNN1D(input_size=X_train.shape[1], output_size=64)
                model = DualHeadModel(base_model=base_model, hidden_dim=64)
            else:
                out_size = 3 if prediction_target == "advanced_setup" else 1
                model = CNN1D(input_size=X_train.shape[1], output_size=out_size)
                
            model_path = model_path.replace(".pkl", ".pt")
            final_latency, preds_class = PyTorchTrainer.train_model(
                model=model, X_train=X_train, y_train=y_train, X_test=X_test, y_test=y_test,
                config=config, job=job, add_log=add_log, process_metrics=process_metrics,
                calculate_classification_metrics=calculate_classification_metrics, calculate_regression_metrics=calculate_regression_metrics,
                model_path=model_path, previous_model_path=_prev_path if is_fine_tune else None,
                check_cancelled=check_cancelled, db=db
            )
        elif job.algorithm == "DeepLOB":
            add_log("Initializing PyTorch DeepLOB network...")
            from app.models.classic_dl_models import DeepLOB
            from app.services.mtl.trainer import PyTorchTrainer
            
            if prediction_target == "multi_task":
                from app.services.mtl.wrapper import DualHeadModel
                base_model = DeepLOB(input_size=X_train.shape[1], output_size=64)
                model = DualHeadModel(base_model=base_model, hidden_dim=64)
            else:
                out_size = 3 if prediction_target == "advanced_setup" else 1
                model = DeepLOB(input_size=X_train.shape[1], output_size=out_size)
                
            model_path = model_path.replace(".pkl", ".pt")
            final_latency, preds_class = PyTorchTrainer.train_model(
                model=model, X_train=X_train, y_train=y_train, X_test=X_test, y_test=y_test,
                config=config, job=job, add_log=add_log, process_metrics=process_metrics,
                calculate_classification_metrics=calculate_classification_metrics, calculate_regression_metrics=calculate_regression_metrics,
                model_path=model_path, previous_model_path=_prev_path if is_fine_tune else None,
                check_cancelled=check_cancelled, db=db
            )
        elif job.algorithm == "Transformer":
            add_log("🚀 Routing to Advanced ML Engine: Transformer...")
            try:
                model, model_path, metrics = AdvancedMLEngine.train_transformer(
                    job, df_scaled, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None,
                    check_cancelled=check_cancelled
                )
                final_latency = metrics.get("latency", 5.0)
                final_accuracy = metrics.get("accuracy", metrics.get("r2_score", metrics.get("mse")))
                final_f1 = metrics.get("f1_score", metrics.get("rmse", metrics.get("mse")))
                add_log("✅ Advanced Transformer Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Advanced Transformer safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Advanced Transformer safely cancelled.")
                else:
                    add_log(f"❌ Advanced Transformer Error: {e}")
                raise e

        elif job.algorithm == "TCN":
            add_log("🚀 Routing to Advanced ML Engine: TCN...")
            try:
                model, model_path, metrics = AdvancedMLEngine.train_tcn(
                    job, df_scaled, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None,
                    check_cancelled=check_cancelled
                )
                final_latency = metrics.get("latency", 3.0)
                final_accuracy = metrics.get("accuracy", metrics.get("r2_score", metrics.get("mse", 0)))
                final_f1 = metrics.get("f1_score", metrics.get("rmse", metrics.get("mse", 0)))
                add_log("✅ Advanced TCN Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Advanced TCN safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Advanced TCN safely cancelled.")
                else:
                    add_log(f"❌ Advanced TCN Error: {e}")
                raise e

        elif job.algorithm == "TabNet":
            add_log("🚀 Routing to Advanced ML Engine: TabNet...")
            try:
                model, model_path, metrics = AdvancedMLEngine.train_tabnet(
                    job, df_scaled, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None,
                    X_train=X_train, y_train=y_train, X_test=X_test, y_test=y_test,
                    check_cancelled=check_cancelled
                )
                final_latency = 4.0
                final_accuracy = metrics.get("accuracy", metrics.get("mse", 0))
                final_f1 = metrics.get("f1_score", metrics.get("rmse", 0))
                add_log("✅ Advanced TabNet Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Advanced TabNet safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Advanced TabNet safely cancelled.")
                else:
                    add_log(f"❌ Advanced TabNet Error: {e}")
                raise e

        elif job.algorithm == "Auto-Encoder":
            add_log("🚀 Routing to Advanced ML Engine: Auto-Encoder (Anomaly Detection)...")
            try:
                model, model_path, metrics = AdvancedMLEngine.train_autoencoder(
                    job, df_scaled, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None,
                    X_train=X_train, X_test=X_test,
                    check_cancelled=check_cancelled
                )
                final_latency = 2.0
                final_accuracy = metrics.get("accuracy", 1.0)
                final_f1 = metrics.get("anomaly_threshold", 0)  # Store threshold here temporarily
                final_explainability = {"anomaly_threshold": final_f1, "mse": metrics.get("mse")}
                add_log("✅ Advanced Auto-Encoder Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Advanced Auto-Encoder safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Advanced Auto-Encoder safely cancelled.")
                else:
                    add_log(f"❌ Advanced Auto-Encoder Error: {e}")
                raise e

        elif job.algorithm in ["PPO-RL", "SAC-RL"]:
            add_log(f"🚀 Routing to Advanced ML Engine: {job.algorithm}...")
            try:
                model, model_path, metrics = AdvancedMLEngine.train_rl(
                    job, df, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None,
                    check_cancelled=check_cancelled
                )
                final_latency = 10.0
                final_accuracy = metrics.get("win_rate", 0) / 100.0  # Normalize to 0-1
                final_f1 = metrics.get("sharpe_ratio", 0)  # Using Sharpe for F1/Score field
                final_explainability = metrics
                add_log(f"✅ Advanced {job.algorithm} Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Advanced {job.algorithm} safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Advanced {job.algorithm} safely cancelled.")
                else:
                    add_log(f"❌ Advanced {job.algorithm} Error: {e}")
                raise e

        elif job.algorithm in ["A2C-RL", "DDPG-RL", "DQN-RL", "TD3-RL", "QR-DQN", "CQL", "Decision-Transformer", "Liquid-NN"]:
            add_log(f"🚀 Routing to Extended RL Engine: {job.algorithm}...")
            try:
                from app.services.advanced_ml.extended_rl_engine import ExtendedRLEngine
                model, model_path, metrics = ExtendedRLEngine.train_extended_rl(
                    job, df, features, db, add_log,
                    previous_model_path=_prev_path if is_fine_tune else None
                )
                final_latency = 10.0
                final_accuracy = metrics.get("win_rate", 0) / 100.0
                final_f1 = metrics.get("sharpe_ratio", 0)
                final_explainability = metrics
                add_log(f"[METRICS] {json.dumps(metrics)}")
                add_log(f"✅ Extended {job.algorithm} Training complete.")
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Extended {job.algorithm} safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Extended {job.algorithm} safely cancelled.")
                else:
                    add_log(f"❌ Extended {job.algorithm} Error: {e}")
                raise e

        elif job.algorithm in ["Mamba SSM", "KAN Network", "JEPA World Model", "Time-LLM", "TTFT", "GNN-RL", "SNN Liquid", "Sparse MoE Router"]:
            add_log(f"⚡ ROUTING TO NEXT-GEN ENGINE: {job.algorithm}...")
            try:
                from app.services.nextgen_ml_engine import nextgen_ml_engine
                
                algo_key = job.algorithm.lower().replace(" ", "_").replace("-", "_")
                
                # Pass all real data to Next-Gen Engine
                nextgen_data = {
                    "X_train": X_train_df,
                    "y_train": y_train,
                    "X_test": X_test_df,
                    "y_test": y_test,
                    "features": features,
                    "raw_df": df,
                    "job": job
                }
                
                result = nextgen_ml_engine.train_model(algo_key, nextgen_data, config)
                add_log(f"✨ Next-Gen Model Training Complete! Train Loss: {result.get('loss', 0.0):.6f}")
                
                # Use the real returned Next-Gen model
                model = result.get("model")
                if model is None:
                    raise RuntimeError(f"Next-Gen Engine failed to return a model for {job.algorithm}")

                # Compute REAL held-out test metrics (never hardcode fake accuracy/F1)
                start_eval = time.time()
                raw_ng_preds = np.asarray(model.predict(X_test))
                end_eval = time.time()
                final_latency = max(1.0, (end_eval - start_eval) / max(1, len(X_test)) * 1000)

                if prediction_target == "classification":
                    raw_1d = raw_ng_preds[:, 0] if (raw_ng_preds.ndim > 1 and raw_ng_preds.shape[1] > 1) else raw_ng_preds.ravel()
                    probs_ng = 1.0 / (1.0 + np.exp(-np.clip(raw_1d, -50.0, 50.0)))
                    ng_cls = (probs_ng >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(np.round(y_test.ravel()).astype(int), ng_cls), True)
                elif prediction_target in ("advanced_setup", "multi_task"):
                    y_dir_t = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                    dir_raw = raw_ng_preds[:, 0] if (raw_ng_preds.ndim > 1 and raw_ng_preds.shape[1] > 1) else raw_ng_preds.ravel()
                    ng_cls = (dir_raw >= 0.5).astype(int)
                    process_metrics(calculate_classification_metrics(y_dir_t, ng_cls), True)
                    if raw_ng_preds.ndim > 1 and raw_ng_preds.shape[1] > 1 and y_test.ndim > 1 and y_test.shape[1] > 1:
                        process_metrics(calculate_regression_metrics(y_test[:, 1:], raw_ng_preds[:, 1:]), False)
                else:
                    process_metrics(calculate_regression_metrics(y_test.ravel(), raw_ng_preds.ravel()), False)
                
                # Update model path and save to disk
                model_path = model_path.replace(".pkl", ".pt")
                nextgen_ml_engine.save_model(model, model_path)
                
            except Exception as e:
                err_msg = str(e).lower()
                if "paused by user" in err_msg:
                    add_log(f"⏸️ Next-Gen {job.algorithm} safely paused.")
                elif "cancelled by user" in err_msg:
                    add_log(f"🛑 Next-Gen {job.algorithm} safely cancelled.")
                else:
                    add_log(f"❌ Next-Gen {job.algorithm} Error: {e}")
                raise e

        else:
            raise ValueError(f"Unsupported algorithm: {job.algorithm}")
            
        # Generate Explainability Data (preserve metrics already populated by Auto-Encoder / RL engines!)
        if final_explainability is None:
            final_explainability = {}
        try:
            if not is_ensemble and job.algorithm in ["Random Forest", "XGBoost", "LightGBM", "CatBoost"]:
                add_log("Generating Real Explainability Metrics (SHAP, Feature Importance, etc.)...")
                set_progress(80.0)
                is_cls = prediction_target in ("classification", "advanced_setup", "multi_task")
                final_explainability = generate_real_explainability(model, X_test, y_test if is_multi_output else y_test.ravel(), y_pred, features, is_classification=is_cls)
            elif is_ensemble and ensemble_fi_list is not None:
                final_explainability["featureImportance"] = ensemble_fi_list
            
            elif job.algorithm in ["LSTM", "GRU", "1D-CNN", "DeepLOB"]:
                add_log("Generating Basic Explainability Metrics for Deep Learning model...")
                dl_explain = {}
                
                # 1. Confusion Matrix
                try:
                    if prediction_target in ["classification", "multi_task", "advanced_setup"]:
                        from sklearn.metrics import confusion_matrix
                        if prediction_target in ["multi_task", "advanced_setup"] or is_multi_output:
                            y_t = np.round(y_test[:, 0]).astype(int)
                        else:
                            y_t = np.round(y_test.ravel()).astype(int)
                            
                        y_p_raw = preds_class[:, 0] if (hasattr(preds_class, "ndim") and preds_class.ndim > 1) else preds_class.ravel()
                        y_p = np.round(y_p_raw).astype(int)
                        if len(y_t) != len(y_p):
                            m_len = min(len(y_t), len(y_p))
                            y_t = y_t[-m_len:]
                            y_p = y_p[-m_len:]
                        cm = confusion_matrix(y_t, y_p, labels=[0, 1])
                        dl_explain["confusionMatrix"] = {
                            "classes": ["Hold/Down", "Up"] if cm.shape[0] == 2 else ["Class 0", "Class 1"],
                            "matrix": cm.tolist()
                        }
                except Exception as _e:
                    add_log(f"Error generating CM for DL: {_e}")

                # 2. Actual vs Predicted time series
                try:
                    if prediction_target == "multi_task":
                        y_ts = y_test[:, 1]  # Plot the regression target for time series
                        y_p = preds_class.ravel()
                    else:
                        y_ts = y_test[:, 0] if is_multi_output else y_test.ravel()
                        y_p = preds_class[:, 0] if (hasattr(preds_class, "ndim") and preds_class.ndim > 1) else preds_class.ravel()

                    subset_len = min(50, len(y_ts), len(y_p))
                    ts_data = []
                    for i in range(subset_len):
                        ts_data.append({
                            "time": f"T-{subset_len-i}",
                            "actual": float(y_ts[len(y_ts)-subset_len+i]),
                            "predicted": float(y_p[len(y_p)-subset_len+i])
                        })
                    dl_explain["timeSeriesData"] = ts_data
                except Exception as _e:
                    add_log(f"[DL Explain] Time series data failed: {_e}")
                
                # 3. Permutation Feature Importance (works for any black-box model)
                try:
                    import torch
                    model.eval()
                    baseline_preds = preds_class[:, 0] if (hasattr(preds_class, "ndim") and preds_class.ndim > 1) else preds_class.ravel()
                    from sklearn.metrics import accuracy_score, mean_squared_error
                    
                    if prediction_target in ["multi_task", "classification", "advanced_setup"]:
                        y_t_perm = np.round(y_test[:, 0] if is_multi_output else y_test.ravel()).astype(int)
                        b_preds = (baseline_preds >= 0.5).astype(int)
                        if len(y_t_perm) != len(b_preds):
                            m_len = min(len(y_t_perm), len(b_preds))
                            baseline_score = accuracy_score(y_t_perm[-m_len:], b_preds[-m_len:])
                        else:
                            baseline_score = accuracy_score(y_t_perm, b_preds)
                    else:
                        y_t_perm = y_test[:, 0] if is_multi_output else y_test.ravel()
                        if len(y_t_perm) != len(baseline_preds):
                            m_len = min(len(y_t_perm), len(baseline_preds))
                            baseline_score = -mean_squared_error(y_t_perm[-m_len:], baseline_preds[-m_len:])
                        else:
                            baseline_score = -mean_squared_error(y_t_perm, baseline_preds)
                    
                    perm_importances = []
                    for feat_idx, feat_name in enumerate(features):
                        X_permuted = X_test.copy()
                        np.random.shuffle(X_permuted[:, feat_idx])
                        with torch.no_grad():
                            if job.algorithm in ["LSTM", "GRU", "TCN"]:
                                X_perm_t = torch.FloatTensor(X_permuted).unsqueeze(1)
                            else:
                                X_perm_t = torch.FloatTensor(X_permuted)
                            
                            perm_out = model(X_perm_t)
                            if prediction_target == "multi_task":
                                perm_out = perm_out[0].numpy() # take classification head
                            else:
                                perm_out = perm_out.numpy()
                        
                        if prediction_target in ["classification", "multi_task"]:
                            perm_preds = (1 / (1 + np.exp(-perm_out)) > 0.5).astype(int).ravel()
                            if len(y_t_perm) != len(perm_preds):
                                min_len = min(len(y_t_perm), len(perm_preds))
                                perm_score = accuracy_score(y_t_perm[-min_len:], perm_preds[-min_len:])
                            else:
                                perm_score = accuracy_score(y_t_perm, perm_preds)
                        elif prediction_target == "advanced_setup":
                            perm_dir = perm_out[:, 0] if (perm_out.ndim > 1 and perm_out.shape[1] > 1) else perm_out.ravel()
                            perm_preds = (perm_dir >= 0.5).astype(int)
                            if len(y_t_perm) != len(perm_preds):
                                min_len = min(len(y_t_perm), len(perm_preds))
                                perm_score = accuracy_score(y_t_perm[-min_len:], perm_preds[-min_len:])
                            else:
                                perm_score = accuracy_score(y_t_perm, perm_preds)
                        else:
                            perm_preds = perm_out.ravel()
                            if len(y_t_perm) != len(perm_preds):
                                min_len = min(len(y_t_perm), len(perm_preds))
                                perm_score = -mean_squared_error(y_t_perm[-min_len:], perm_preds[-min_len:])
                            else:
                                perm_score = -mean_squared_error(y_t_perm, perm_preds)
                        
                        importance = max(0.0, baseline_score - perm_score)
                        perm_importances.append({"name": feat_name, "value": float(importance)})
                    
                    # Normalize
                    total_imp = sum(p["value"] for p in perm_importances)
                    if total_imp > 0:
                        for p in perm_importances:
                            p["value"] = p["value"] / total_imp
                    perm_importances.sort(key=lambda x: x["value"], reverse=True)
                    dl_explain["featureImportance"] = perm_importances[:20]
                except Exception as _e:
                    add_log(f"[DL Explain] Permutation importance failed: {_e}")
                
                final_explainability = dl_explain
                add_log("Deep Learning explainability generated successfully.")

        except Exception as e:
            add_log(f"⚠️ Failed to generate explainability data: {e}")
            
        # 5. Register in ML Registry (strict ownership & generation fence right before model creation)
        _verify_ownership_before_commit("pre-registration")
        add_log("Registering newly trained model in ML Registry...")
        timestamp = int(time.time() * 1000)
        version_id = f"v1.0-{timestamp}"
        
        target_model_id = config.get("target_model_id") or config.get("incremental_retrain_model_id")
        is_auto_retrain = config.get("is_auto_retrain", False)
        retrain_interval_hours = config.get("retrain_interval_hours", 6)
        
        is_cross_algo = config.get("is_cross_algorithm_transfer", False)
        source_algo = config.get("source_algorithm")
        
        # Smart algorithm naming
        smart_algorithm = job.algorithm
        if is_ensemble:
            if ensemble_method == "rl_moe":
                rl_algo = config.get("rlAlgorithm", "PPO")
                smart_algorithm = f"RL-Based MoE ({rl_algo})"
            elif ensemble_method == "voting":
                smart_algorithm = "Voting Ensemble"
            elif ensemble_method == "stacking":
                meta = config.get("meta_model") or config.get("metaModel") or "Logistic Regression"
                smart_algorithm = f"Stacking Ensemble ({meta})"
            else:
                smart_algorithm = "Ensemble"
        
        if is_cross_algo and source_algo:
            final_model_type = f"{source_algo} --> {smart_algorithm}"
        else:
            final_model_type = smart_algorithm
            
        final_auto_name = f"{job.symbol} {smart_algorithm} Auto"

        # ── Save Canonical Auxiliary Artifacts (single deduplicated set: .scaler / .scaler_y / .pca) ──
        rl_algos_set = {"PPO-RL", "SAC-RL", "A2C-RL", "DDPG-RL", "DQN-RL", "TD3-RL", "QR-DQN", "CQL", "GAIL", "Decision-Transformer", "Liquid-NN"}
        base_artifact_path = os.path.splitext(model_path)[0]
        scaler_save_path = None
        scaler_y_save_path = None
        pca_save_path = None
        try:
            rl_scaler_candidate = base_artifact_path + ".scaler"
            if job.algorithm in rl_algos_set and os.path.exists(rl_scaler_candidate):
                # RL engines already saved their fitted StandardScaler at the canonical .scaler path — do NOT overwrite!
                scaler_save_path = rl_scaler_candidate
                add_log(f"✅ Preserving RL Scaler at: {scaler_save_path}")
            elif scaler_x is not None:
                scaler_save_path = base_artifact_path + ".scaler"
                joblib.dump(scaler_x, scaler_save_path)
                add_log(f"✅ Scaler saved to: {scaler_save_path}")
            else:
                add_log("ℹ️ No feature scaler used (scaling_method='none'); omitting scaler_path from metadata.")

            if scaler_y is not None:
                scaler_y_save_path = base_artifact_path + ".scaler_y"
                joblib.dump(scaler_y, scaler_y_save_path)
                add_log(f"✅ Target Scaler saved to: {scaler_y_save_path}")

            if pca_model_data is not None:
                pca_save_path = base_artifact_path + ".pca"
                joblib.dump(pca_model_data, pca_save_path)
                add_log(f"✅ PCA model saved to: {pca_save_path}")
        except Exception as _sc_ex:
            add_log(f"⚠️ Scaler/PCA save failed (non-critical): {_sc_ex}")

        # ── Build Metadata Path & Payload BEFORE ModelVersion creation so metadata_path is set atomically ──
        metadata_path = base_artifact_path + ".json"
        trade_feats = config.get("trade_features", [])
        if config.get("dataset_type") == "hybrid_deep":
            trade_feats = config.get("hybrid_deep_trade_features", trade_feats)

        is_clf_meta = prediction_target in ("classification", "multi_task", "advanced_setup")
        metadata_payload = {
            "features":          features,
            "dataset_type":      config.get("dataset_type", "ohlcv"),
            "market_type":       getattr(job, "market_type", "crypto") or "crypto",
            "indicators":        config.get("indicators", []),
            "l2_features":       config.get("l2_features", []),
            "trade_features":    trade_feats,
            "timeframe":         job.timeframe,
            "symbol":            job.symbol,
            "prediction_target": prediction_target,
            "target_column":     config.get("target_column", ""),
            "setup_type":        config.get("setup_type", ""),
            "training_mode":     config.get("training_mode", ""),
            "algorithm":         smart_algorithm,
            "epochs":            config.get("epochs", 100),
            "cv_result":         cv_result,
            "plp_features":      config.get("plp_features", []),
            "accuracy":          final_accuracy if is_clf_meta else None,
            "f1_score":          final_f1 if is_clf_meta else None,
            "r2_score":          final_accuracy if not is_clf_meta else None,
            "mse":               final_f1 if not is_clf_meta else None,
            "rmse":              final_f1 if not is_clf_meta else None,
            "latency":           final_latency,
        }
        if scaler_save_path is not None:
            metadata_payload["scaler_path"] = scaler_save_path
        if scaler_y_save_path is not None:
            metadata_payload["scaler_y_path"] = scaler_y_save_path
        if pca_save_path is not None:
            metadata_payload["pca_path"] = pca_save_path

        with open(metadata_path, "w") as f:
            json.dump(metadata_payload, f)

        if target_model_id:
            # Retraining an existing model (strictly enforce user ownership!)
            db_model = db.query(models.CustomMLModel).filter(
                models.CustomMLModel.id == target_model_id,
                models.CustomMLModel.user_id == job.user_id,
            ).first()
            if not db_model:
                raise PermissionError(f"Target model {target_model_id} not found or not owned by user.")
            
            # Find the latest version to increment cleanly without float drift
            last_v = db.query(models.ModelVersion).filter(models.ModelVersion.model_id == target_model_id).order_by(models.ModelVersion.version.desc()).first()
            new_v_num = round(float(last_v.version) + 0.1, 1) if last_v else 1.0
            version_id = f"v{new_v_num:.1f}-{timestamp}"
            
            db_version = models.ModelVersion(
                id=version_id,
                model_id=target_model_id,
                version=new_v_num,
                description=f"Auto-retrained using {smart_algorithm} on {job.symbol}",
                file_path=model_path,
                metadata_path=metadata_path,
                status=models.ModelStatus.READY,
                accuracy=final_accuracy,
                f1_score=final_f1,
                latency=final_latency,
                explainability=final_explainability,
                dataset_path=dataset_path
            )
            db.add(db_version)
            db.flush()
            
            db_model.active_version_id = version_id
            db_model.model_type = final_model_type
            # Sync updated auto-retrain settings on retrain
            if "is_auto_retrain" in config:
                db_model.is_auto_retrain = 1 if is_auto_retrain else 0
            if "retrain_interval_hours" in config and config.get("retrain_interval_hours") is not None:
                db_model.retrain_interval_hours = int(retrain_interval_hours)
            if "data_lookback_hours" in config and config.get("data_lookback_hours") is not None:
                db_model.data_lookback_hours = float(lookback_hours)
            registry_id = target_model_id
        else:
            # Creating a new model from scratch
            custom_model_name = config.get("model_name", "").strip()
            registry_id = f"model_{timestamp}"

            db_model = models.CustomMLModel(
                id=registry_id,
                name=custom_model_name if custom_model_name else final_auto_name,
                model_type=final_model_type,
                market_type=getattr(job, "market_type", "crypto") or "crypto",
                user_id=job.user_id,
                active_version_id=None,
                is_auto_retrain=1 if is_auto_retrain else 0,
                retrain_interval_hours=retrain_interval_hours,
                data_lookback_hours=lookback_hours
            )
            db.add(db_model)
            db.flush()
            
            db_version = models.ModelVersion(
                id=version_id,
                model_id=registry_id,
                version=1.0,
                description=f"Auto-trained using {smart_algorithm} on {job.symbol} {job.timeframe}",
                file_path=model_path,
                metadata_path=metadata_path,
                status=models.ModelStatus.READY,
                accuracy=final_accuracy,
                f1_score=final_f1,
                latency=final_latency,
                explainability=final_explainability,
                dataset_path=dataset_path
            )
            db.add(db_version)
            db.flush()
            
            # Update model with active_version_id
            db_model.active_version_id = version_id
            
        job.output_model_id = registry_id
        registered_model_id = registry_id

        # Invalidate any stale in-process inference caches for retrained model
        try:
            from app.services.ml_predictor import invalidate_model_cache
            invalidate_model_cache(model_id=registry_id, model_path=model_path)
        except Exception:
            pass

        # ── Fix 2: Attach CV scores & Optuna trial history to explainability ─
        if cv_result and final_explainability is not None:
            if isinstance(final_explainability, dict):
                final_explainability["cv_scores"] = cv_result
        elif cv_result and final_explainability is None:
            final_explainability = {"cv_scores": cv_result}

        if optuna_trials_history:
            if isinstance(final_explainability, dict):
                final_explainability["optuna_trials"] = optuna_trials_history
            elif final_explainability is None:
                final_explainability = {"optuna_trials": optuna_trials_history}

        # Update explainability in the version record now that cv_result / optuna_trials are ready
        if cv_result or optuna_trials_history:
            if isinstance(final_explainability, dict):
                db_version.explainability = dict(final_explainability)
                db_version.explainability["prediction_target"] = prediction_target
            elif final_explainability is not None:
                db_version.explainability = final_explainability
            else:
                existing_exp = dict(db_version.explainability) if isinstance(db_version.explainability, dict) else {}
                if cv_result:
                    existing_exp["cv_scores"] = cv_result
                if optuna_trials_history:
                    existing_exp["optuna_trials"] = optuna_trials_history
                existing_exp["prediction_target"] = prediction_target
                db_version.explainability = existing_exp

            from sqlalchemy.orm.attributes import flag_modified
            flag_modified(db_version, "explainability")
            db.flush()

        # ── Fix 3: Post-Training Backtest ─────────────────────────────────────
        try:
            rl_algos = ["PPO-RL", "SAC-RL", "A2C-RL", "DDPG-RL", "DQN-RL", "TD3-RL", "QR-DQN", "CQL", "GAIL", "Decision-Transformer", "Liquid-NN"]
            if job.algorithm not in rl_algos:
                bt_initial_balance = float(config.get("backtest_initial_balance", 10000.0))
                bt_commission      = float(config.get("backtest_commission", 0.001))
                bt_stop_loss       = float(config.get("backtest_stop_loss", 2.0))
                bt_take_profit     = float(config.get("backtest_take_profit", 4.0))

                set_progress(90.0)
                
                # Restore original un-differenced prices for accurate backtest profit calculation
                backtest_df = raw_prices_backup.loc[df.index].copy() if 'raw_prices_backup' in locals() else df.copy()
                
                backtest_result = run_post_training_backtest(
                    model=model,
                    algorithm=job.algorithm,
                    X_test=X_test,
                    df=backtest_df,
                    features=features,
                    prediction_target=prediction_target,
                    initial_balance=bt_initial_balance,
                    commission=bt_commission,
                    stop_loss=bt_stop_loss,
                    take_profit=bt_take_profit,
                    add_log=add_log,
                    sequence_length=int(config.get("lookback_window", config.get("sequence_length", 30))),
                )

                if backtest_result:
                    # Merge backtest result into explainability
                    current_explain = db_version.explainability or {}
                    current_explain["backtest_result"] = backtest_result
                    db_version.explainability = dict(current_explain)
                    from sqlalchemy.orm.attributes import flag_modified
                    flag_modified(db_version, "explainability")
                    db.flush()
            else:
                add_log("[Post-Backtest] RL agent metrics were already calculated during training. Skipping static backtest.")

        except Exception as _bt_ex:
            add_log(f"⚠️ Post-training backtest failed (non-critical): {_bt_ex}")

        # ── Fix 4: Re-save metadata with explainability data included ─────────
        try:
            metadata_payload["explainability"] = db_version.explainability
            with open(metadata_path, "w") as f:
                json.dump(metadata_payload, f)
        except Exception as e:
            add_log(f"⚠️ Failed to update metadata.json with explainability: {e}")

        _verify_ownership_before_commit("pre-completion", allow_output_model_id=registered_model_id)
        job.progress = 100.0
        job.status = models.TrainingStatus.COMPLETED
        job.completed_at = func.now()
        add_log("Training job completed successfully! Model is now in Registry.")
        set_progress(100.0)
        
        db.commit()
        terminal_cleanup_ctrl = True

        # 6. Send Telegram Success Notification
        try:
            from app.services.notification import NotificationService
            
            # Prepare config string (exclude large/internal items)
            ignored_keys = ["file_path", "previous_model_path", "features", "l2_features", "indicators", "target_model_id"]
            if job.algorithm != "PPO-RL":
                ignored_keys.extend(["initial_balance", "trading_fees", "commission", "slippage", "sequence_length"])
            
            if config.get("dataset_type") == "l2_orderbook":
                ignored_keys.append("exchange")  # Exchange is default binance for L2 WS
                
            if config.get("is_deep_training") and config.get("target_rows", 0) > 0:
                ignored_keys.append("data_lookback_hours")
            
            config_lines = []
            for k, v in config.items():
                if k in ignored_keys: continue
                if k == "model_name" and not v: continue  # Skip empty model name
                config_lines.append(f"• {k}: {v}")
                
            config_str = "\n".join(config_lines[:10]) + ("\n• ..." if len(config_lines) > 10 else "")
            
            # Prepare metrics string
            if job.algorithm == "PPO-RL":
                metrics_str = f"• রিটার্ন (Return): {final_explainability.get('total_return_pct', 0):.2f}%\n• উইন রেট (Win Rate): {final_explainability.get('win_rate', 0):.2f}%\n• মোট ট্রেড (Trades): {final_explainability.get('trades_count', 0)}"
            else:
                _acc = final_accuracy if final_accuracy is not None else 0.0
                _f1 = final_f1 if final_f1 is not None else 0.0
                _lat = final_latency if final_latency is not None else 0.0
                metrics_str = f"• Accuracy/R2: {_acc*100:.2f}%\n• Score (F1/MSE): {_f1:.4f}\n• Latency: {_lat:.1f}ms"
                
            # Prepare logs summary
            logs_array = job.logs or []
            log_summary = "\n".join(logs_array[-5:]) if logs_array else "No logs available."
            
            import html
            msg = (
                f"🤖 <b>মডেল ট্রেনিং সম্পন্ন হয়েছে!</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📦 <b>পেয়ার/সিম্বল:</b> {job.symbol} ({job.timeframe})\n"
                f"🧠 <b>অ্যালগরিদম:</b> {job.algorithm}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"⚙️ <b>কনফিগারেশন:</b>\n{html.escape(config_str)}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📊 <b>মডেলের পারফরম্যান্স:</b>\n{html.escape(metrics_str)}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📝 <b>লাইভ কনসোল আউটপুট:</b>\n<pre>\n{html.escape(log_summary)}\n</pre>"
            )
            
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(
                NotificationService.send_message(db, job.user_id, msg, parse_mode="HTML")
            )
            loop.close()
        except Exception as notif_ex:
            print(f"Telegram success notification failed: {notif_ex}")
        return True

    except TrainingSupersededException as sup_ex:
        print(f"[train_model_task] Job {job_id} superseded ({sup_ex}). Rolling back and exiting cleanly without altering DB.")
        was_superseded = True
        try:
            db.rollback()
        except Exception:
            pass
        return "superseded"

    except TrainingPausedException:
        # Guard against fast Pause -> Resume race: if a newer run_gen already resumed this job,
        # do NOT overwrite PENDING/RUNNING back to PAUSED!
        try:
            db.rollback()
            db.refresh(job)
            latest_cfg = job.config if isinstance(job.config, dict) else {}
            db_run_gen = int(latest_cfg.get("run_gen", 0) or 0)
            ctrl_state, ctrl_gen = (None, None)
            if redis_client:
                try:
                    ctrl_state, ctrl_gen = _parse_ctrl_marker(redis_client.get(f"job_ctrl:{job_id}"))
                except Exception:
                    pass
            if (
                job.status == models.TrainingStatus.COMPLETED
                or (job.output_model_id and job.output_model_id != registered_model_id)
                or (ctrl_state == "RUN" and ctrl_gen is not None and ctrl_gen > my_run_gen)
                or (job.status in (models.TrainingStatus.PENDING, models.TrainingStatus.RUNNING) and db_run_gen > my_run_gen)
            ):
                print(
                    f"[train_model_task] Job {job_id} pause already superseded by newer run "
                    f"(status={job.status}, db_run_gen={db_run_gen}, ctrl={ctrl_state}:{ctrl_gen}); exiting cleanly."
                )
                was_superseded = True
                return "superseded"
        except Exception:
            pass
        print(f"[train_model_task] Job {job_id} was paused by user. Stopping cleanly.")
        add_log("⏸️ Training process has been paused by user.")
        job.status = models.TrainingStatus.PAUSED
        db.commit()
        return False

    except TrainingCancelledException:
        # Job is already marked FAILED by the cancel API — stop cleanly and notify user.
        print(f"[train_model_task] Job {job_id} was cancelled by user. Stopping cleanly.")
        add_log("🛑 Training process has been stopped by user.")
        if not job.error_message:
            job.error_message = "Training cancelled by user."
        job.status = models.TrainingStatus.FAILED
        db.commit()
        
        # Send Telegram Cancellation Notification
        try:
            from app.services.notification import NotificationService
            
            rows_scraped = 0
            for log_entry in (job.logs or []):
                if "[Scraper] Collected" in log_entry:
                    try:
                        rows_scraped = int(log_entry.split("Collected ")[1].split(" /")[0])
                    except Exception:
                        pass
            
            msg = (
                f"🛑 <b>ট্রেনিং বন্ধ করা হয়েছে!</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📦 <b>পেয়ার/সিম্বল:</b> {job.symbol} ({job.timeframe})\n"
                f"🧠 <b>অ্যালগরিদম:</b> {job.algorithm}\n"
                f"📊 <b>সংগ্রহিত ডেটা:</b> {rows_scraped} rows\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"ℹ️ ব্যবহারকারী ম্যানুয়ালি ট্রেনিং বাতিল করেছেন।"
            )
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(
                NotificationService.send_message(db, job.user_id, msg, parse_mode="HTML")
            )
            loop.close()
        except Exception as notif_ex:
            print(f"Telegram cancel notification failed: {notif_ex}")
        return False

    except Exception as e:
        if "cancelled" in str(e).lower() and "user" in str(e).lower():
            print(f"[train_model_task] Job {job_id} was cancelled by user. Stopping cleanly.")
            add_log("🛑 Training process has been stopped by user.")
            if not job.error_message:
                job.error_message = "Training cancelled by user."
            try:
                from app.services.notification import NotificationService
                rows_scraped = 0
                for log_entry in (job.logs or []):
                    if "[Scraper] Collected" in log_entry:
                        try:
                            rows_scraped = int(log_entry.split("Collected ")[1].split(" /")[0])
                        except Exception:
                            pass
                msg = (
                    f"🛑 <b>ট্রেনিং বন্ধ করা হয়েছে!</b>\n"
                    f"━━━━━━━━━━━━━━━━━━\n"
                    f"📦 <b>পেয়ার/সিম্বল:</b> {job.symbol} ({job.timeframe})\n"
                    f"🧠 <b>অ্যালগরিদম:</b> {job.algorithm}\n"
                    f"📊 <b>সংগ্রহিত ডেটা:</b> {rows_scraped} rows\n"
                    f"━━━━━━━━━━━━━━━━━━\n"
                    f"ℹ️ ব্যবহারকারী ম্যানুয়ালি ট্রেনিং বাতিল করেছেন।"
                )
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                loop.run_until_complete(
                    NotificationService.send_message(db, job.user_id, msg, parse_mode="HTML")
                )
                loop.close()
            except Exception as notif_ex:
                print(f"Telegram cancel notification failed: {notif_ex}")
            job.status = models.TrainingStatus.FAILED
            db.commit()
            return False

        if "paused" in str(e).lower() and "user" in str(e).lower():
            try:
                db.rollback()
                db.refresh(job)
                latest_cfg = job.config if isinstance(job.config, dict) else {}
                db_run_gen = int(latest_cfg.get("run_gen", 0) or 0)
                if (
                    job.status == models.TrainingStatus.COMPLETED
                    or (job.output_model_id and job.output_model_id != registered_model_id)
                    or (job.status in (models.TrainingStatus.PENDING, models.TrainingStatus.RUNNING) and db_run_gen > my_run_gen)
                ):
                    was_superseded = True
                    return "superseded"
            except Exception:
                pass
            print(f"[train_model_task] Job {job_id} was paused by user. Stopping cleanly.")
            add_log("⏸️ Training process has been paused by user.")
            job.status = models.TrainingStatus.PAUSED
            db.commit()
            return False

        # Before marking FAILED, verify we were not already superseded by a newer resumed/completed run
        try:
            db.rollback()
            db.refresh(job)
            latest_cfg = job.config if isinstance(job.config, dict) else {}
            db_run_gen = int(latest_cfg.get("run_gen", 0) or 0)
            if (
                job.status == models.TrainingStatus.COMPLETED
                or (job.output_model_id and job.output_model_id != registered_model_id)
                or db_run_gen != my_run_gen
            ):
                print(
                    f"[train_model_task] Job {job_id} raised error after being superseded "
                    f"(status={job.status}, db_run_gen={db_run_gen} != my_run_gen={my_run_gen}): {e}"
                )
                was_superseded = True
                return "superseded"
        except Exception:
            pass

        job.status = models.TrainingStatus.FAILED
        job.error_message = str(e)[:1000]
        add_log(f"ERROR: {e}")
        import traceback
        add_log(traceback.format_exc())
        db.commit()
        terminal_cleanup_ctrl = True
        
        # 7. Send Telegram Failure Notification
        try:
            from app.services.notification import NotificationService
            import html
            
            logs_array = job.logs or []
            log_summary = "\n".join(logs_array[-5:]) if logs_array else "No logs available."
            
            msg = (
                f"❌ <b>মডেল ট্রেনিং ব্যর্থ হয়েছে!</b>\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📦 <b>পেয়ার/সিম্বল:</b> {job.symbol} ({job.timeframe})\n"
                f"🧠 <b>অ্যালগরিদম:</b> {job.algorithm}\n"
                f"⚠️ <b>এরর (Error):</b> {html.escape(str(e))[:200]}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📝 <b>লাইভ কনসোল আউটপুট:</b>\n<pre>\n{html.escape(log_summary)}\n</pre>"
            )
            
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(
                NotificationService.send_message(db, job.user_id, msg, parse_mode="HTML")
            )
            loop.close()
        except Exception as notif_ex:
            print(f"Telegram failure notification failed: {notif_ex}")
        return False
            
    finally:
        stop_heartbeat.set()
        if redis_client:
            try:
                owned_lock = _safe_redis_delete_if_equals(redis_client, f"job_worker_{job_id}", worker_id)
                if owned_lock:
                    _safe_redis_delete_if_equals(redis_client, f"job_worker_gen:{job_id}", str(my_run_gen))
                _safe_redis_delete_if_equals(redis_client, f"job_hb:{job_id}", worker_id)
                if terminal_cleanup_ctrl:
                    _safe_redis_delete_if_equals(redis_client, f"job_ctrl:{job_id}", f"RUN:{my_run_gen}")
            except Exception:
                pass
        if not was_superseded:
            try:
                db.commit()
            except Exception:
                db.rollback()
