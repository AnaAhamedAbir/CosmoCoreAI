import asyncio
import websockets
import json
import pandas as pd
import os
import re
from datetime import datetime
import argparse
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(SCRIPT_DIR)
if BACKEND_DIR not in sys.path:
    sys.path.append(BACKEND_DIR)

from app.db.session import SessionLocal
from app.models.model_training import ModelTrainingJob, TrainingStatus
from app.services.l2_data_collector import L2DataCollector

SYMBOL = "btcusdt"
DEPTH_LEVELS = 20
UPDATE_SPEED = "100ms"
CHUNK_SIZE = 20000
MAX_CONSECUTIVE_TIMEOUTS = 6
DATA_DIR = os.path.join(BACKEND_DIR, "data", "raw", "hybrid_snapshots")

# Shared state for trades
latest_trade = {
    "trade_price": None,
    "trade_volume": 0.0,
    "trade_count": 0,
    "buy_volume": 0.0,
    "sell_volume": 0.0
}
trade_lock = asyncio.Lock()


def resolve_stream_config(symbol: str, resolution: str = "100ms") -> dict:
    """Resolve Binance Spot vs Futures WebSocket URLs and safe filename prefix."""
    symbol_ws, is_futures = L2DataCollector.parse_symbol(symbol)
    ws_base = "wss://fstream.binance.com/ws" if is_futures else "wss://stream.binance.com:9443/ws"
    binance_speed = (
        "100ms"
        if resolution in ["10ms", "50ms", "100ms"]
        else ("500ms" if is_futures else "1000ms")
    )
    symbol_safe = re.sub(r"[^A-Za-z0-9_-]+", "_", symbol.upper()).strip("_")
    return {
        "symbol_ws": symbol_ws,
        "is_futures": is_futures,
        "symbol_safe": symbol_safe,
        "trade_url": f"{ws_base}/{symbol_ws}@trade",
        "l2_url": f"{ws_base}/{symbol_ws}@depth{DEPTH_LEVELS}@{binance_speed}",
    }


def _check_job_cancelled(db, job_id: str):
    """Return (is_cancelled, user_id) for the given job_id."""
    if not job_id:
        return False, None
    db.expire_all()
    job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
    if job and (
        job.status == TrainingStatus.FAILED
        or job.status == TrainingStatus.PAUSED
        or (job.error_message and "cancel" in job.error_message.lower())
    ):
        return True, job.user_id
    return False, None

def add_job_log(db, job_id, msg):
    print(f"[{datetime.now()}] {msg}")
    if not job_id: return
    try:
        job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
        if job:
            logs = list(job.logs) if job.logs else []
            logs.append(f"[{datetime.utcnow().strftime('%H:%M:%S')}] {msg}")
            job.logs = logs
            db.commit()
    except Exception as e:
        print(f"Failed to update log: {e}")

async def trade_listener(trade_url: str, stop_event: asyncio.Event):
    while not stop_event.is_set():
        try:
            async with websockets.connect(trade_url, open_timeout=10, close_timeout=1) as websocket:
                while not stop_event.is_set():
                    try:
                        msg = await asyncio.wait_for(websocket.recv(), timeout=1.0)
                        data = json.loads(msg)
                        price = float(data['p'])
                        qty = float(data['q'])
                        is_buyer_maker = data['m']  # If true, it means it's a SELL trade. If false, it's a BUY trade.
                        
                        async with trade_lock:
                            latest_trade["trade_price"] = price
                            latest_trade["trade_volume"] += qty
                            latest_trade["trade_count"] += 1
                            if is_buyer_maker:
                                latest_trade["sell_volume"] += qty
                            else:
                                latest_trade["buy_volume"] += qty
                                
                    except asyncio.TimeoutError:
                        continue
        except Exception:
            await asyncio.sleep(2)  # Reconnect delay

async def l2_listener(target_rows: int, stream_cfg: dict, symbol_orig: str, session_id: str, job_id: str, stop_event: asyncio.Event, resolution: str, trigger_type: str, trigger_value: float):
    url = stream_cfg["l2_url"]
    symbol_safe = stream_cfg["symbol_safe"]
    buffer = []
    total_collected = 0
    total_trades_collected = 0
    chunk_index = 0
    chunk_files = []
    last_logged_percent = -1
    initial_price = None
    consecutive_timeouts = 0
    
    db = SessionLocal()
    add_job_log(db, job_id, f"Starting Hybrid Collector for {symbol_orig.upper()}")
    add_job_log(db, job_id, f"Target: {target_rows:,} rows at {resolution}. Syncing L2 + Trades...")
    if trigger_type == "price_volatility" and trigger_value:
        add_job_log(db, job_id, f"🛡️ Smart Trigger Enabled: Stop if price moves by {trigger_value}%")

    async def handle_cancellation():
        cancelled, user_id = _check_job_cancelled(db, job_id)
        if not cancelled:
            return False
        add_job_log(db, job_id, "🛑 Hybrid Collector was cancelled by user.")
        if user_id:
            from app.services.notification import NotificationService
            await NotificationService.send_message(db, user_id, f"🛑 *Hybrid Collector Cancelled*\nSymbol: {symbol_orig.upper()}\nTarget: {target_rows:,}", parse_mode="Markdown")
        stop_event.set()
        return True

    try:
        async with websockets.connect(url, open_timeout=10, close_timeout=1) as websocket:
            while total_collected < target_rows and not stop_event.is_set():
                if total_collected % 100 == 0 and await handle_cancellation():
                    break

                try:
                    msg = await asyncio.wait_for(websocket.recv(), timeout=5)
                    consecutive_timeouts = 0
                except asyncio.TimeoutError:
                    consecutive_timeouts += 1
                    if await handle_cancellation():
                        break
                    if consecutive_timeouts >= MAX_CONSECUTIVE_TIMEOUTS:
                        raise TimeoutError(
                            f"No L2 WebSocket data received for {symbol_orig.upper()} from {url} within {MAX_CONSECUTIVE_TIMEOUTS * 5}s"
                        )
                    continue

                data = json.loads(msg)
                row = {"timestamp": pd.Timestamp.now()}
                
                # Attach Trades
                async with trade_lock:
                    row["trade_price"] = latest_trade["trade_price"]
                    row["trade_volume"] = latest_trade["trade_volume"]
                    row["trade_count"] = latest_trade["trade_count"]
                    row["buy_volume"] = latest_trade["buy_volume"]
                    row["sell_volume"] = latest_trade["sell_volume"]
                    
                    total_trades_collected += latest_trade["trade_count"]

                    # Reset accumulators for next 100ms L2 frame
                    latest_trade["trade_volume"] = 0.0
                    latest_trade["trade_count"] = 0
                    latest_trade["buy_volume"] = 0.0
                    latest_trade["sell_volume"] = 0.0

                # Spot depth uses 'bids'/'asks'; Futures depth uses 'b'/'a'
                bids = data.get("bids") if "bids" in data else data.get("b", [])
                asks = data.get("asks") if "asks" in data else data.get("a", [])
                
                for i in range(DEPTH_LEVELS):
                    if i < len(bids):
                        row[f"bid_price_{i+1}"] = float(bids[i][0])
                        row[f"bid_volume_{i+1}"] = float(bids[i][1])
                    else:
                        row[f"bid_price_{i+1}"] = None
                        row[f"bid_volume_{i+1}"] = None
                        
                    if i < len(asks):
                        row[f"ask_price_{i+1}"] = float(asks[i][0])
                        row[f"ask_volume_{i+1}"] = float(asks[i][1])
                    else:
                        row[f"ask_price_{i+1}"] = None
                        row[f"ask_volume_{i+1}"] = None

                buffer.append(row)
                total_collected += 1

                # Smart Trigger Logic
                if trigger_type == "price_volatility" and trigger_value and row.get("trade_price"):
                    if initial_price is None:
                        initial_price = row["trade_price"]
                    else:
                        price_diff_percent = abs(row["trade_price"] - initial_price) / initial_price * 100
                        if price_diff_percent >= trigger_value:
                            add_job_log(db, job_id, f"🚨 Smart Trigger Activated! Price moved by {price_diff_percent:.2f}% (Limit: {trigger_value}%). Stopping early.")
                            stop_event.set()
                            break

                # Sleep to enforce user-requested resolution if it's slower than binance stream
                if resolution == "500ms":
                    await asyncio.sleep(0.4)
                elif resolution == "1s":
                    await asyncio.sleep(0.9)
                elif resolution == "50ms":
                    await asyncio.sleep(0.05)
                elif resolution == "10ms":
                    await asyncio.sleep(0.01)

                current_percent = int((total_collected / target_rows) * 100)
                if current_percent > last_logged_percent and job_id:
                    last_logged_percent = current_percent
                    job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
                    if job:
                        job.progress = float(current_percent)
                        db.commit()
                    add_job_log(db, job_id, f"⬇️ Hybrid Download: {current_percent}% ({total_collected:,} / {target_rows:,} L2 Frames | {total_trades_collected:,} Trades)")

                if len(buffer) >= CHUNK_SIZE or total_collected >= target_rows:
                    chunk_index += 1
                    df = pd.DataFrame(buffer)
                    chunk_filename = os.path.join(DATA_DIR, f"{symbol_safe}_temp_chunk_{session_id}_{chunk_index}.parquet")
                    df.to_parquet(chunk_filename, index=False)
                    chunk_files.append(chunk_filename)
                    buffer.clear()
                    
    except asyncio.CancelledError:
        add_job_log(db, job_id, "Collection task was cancelled.")
    except Exception as e:
        add_job_log(db, job_id, f"Error during WebSocket collection: {e}")
        if job_id:
            job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
            if job and job.status == TrainingStatus.RUNNING:
                job.status = TrainingStatus.FAILED
                job.error_message = str(e)
                db.commit()
                if job.user_id:
                    from app.services.notification import NotificationService
                    await NotificationService.send_message(db, job.user_id, f"❌ *Hybrid Collector Failed*\nSymbol: {symbol_orig.upper()}\nError: {e}", parse_mode="Markdown", in_app_category="ml_training")

    # Finish and merge
    stop_event.set()
    return chunk_files, db

async def collect_hybrid_data(target_rows: int, symbol: str = SYMBOL, job_id: str = None, resolution: str = "100ms", trigger_type: str = None, trigger_value: float = None, schedule_time: str = None):
    stream_cfg = resolve_stream_config(symbol, resolution)
    symbol_safe = stream_cfg["symbol_safe"]
    os.makedirs(DATA_DIR, exist_ok=True)
    session_id = datetime.now().strftime("%Y%m%d_%H%M%S")
    stop_event = asyncio.Event()
    async with trade_lock:
        latest_trade["trade_price"] = None
        latest_trade["trade_volume"] = 0.0
        latest_trade["trade_count"] = 0
        latest_trade["buy_volume"] = 0.0
        latest_trade["sell_volume"] = 0.0
    db = SessionLocal()

    if schedule_time:
        try:
            target_time = datetime.fromisoformat(schedule_time.replace("Z", "+00:00"))
            now_utc = datetime.utcnow()
            target_time_utc = target_time.replace(tzinfo=None)
            wait_seconds = (target_time_utc - now_utc).total_seconds()
            if wait_seconds > 0:
                add_job_log(db, job_id, f"🕒 Scheduled run. Waiting {int(wait_seconds)} seconds until {schedule_time}...")
                remaining = wait_seconds
                while remaining > 0:
                    cancelled, _ = _check_job_cancelled(db, job_id)
                    if cancelled:
                        add_job_log(db, job_id, "🛑 Scheduled Hybrid Collector cancelled before start.")
                        db.close()
                        return
                    step = min(2.0, remaining)
                    await asyncio.sleep(step)
                    remaining -= step
        except Exception as e:
            add_job_log(db, job_id, f"⚠️ Failed to parse schedule_time: {e}. Starting immediately.")
    db.close()

    task1 = asyncio.create_task(trade_listener(stream_cfg["trade_url"], stop_event))
    task2 = asyncio.create_task(l2_listener(target_rows, stream_cfg, symbol, session_id, job_id, stop_event, resolution, trigger_type, trigger_value))

    chunk_files, db = await task2
    try:
        await asyncio.wait_for(task1, timeout=3.0)
    except asyncio.TimeoutError:
        task1.cancel()
        try:
            await task1
        except asyncio.CancelledError:
            pass

    # Merge Process
    if chunk_files:
        add_job_log(db, job_id, f"Target reached or stopped. Merging {len(chunk_files)} hybrid chunks...")
        try:
            dfs = [pd.read_parquet(f) for f in chunk_files]
            final_df = pd.concat(dfs, ignore_index=True)
            
            final_filename = os.path.join(DATA_DIR, f"{symbol_safe}_HYBRID_{target_rows}_{session_id}.parquet")
            final_df.to_parquet(final_filename, index=False)
            add_job_log(db, job_id, f"✅ Final Hybrid Snapshot saved successfully: {final_filename}")
            
            # Cleanup
            for f in chunk_files:
                try:
                    os.remove(f)
                except Exception:
                    pass
            
            if job_id:
                job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
                if job and job.status == TrainingStatus.RUNNING:
                    job.progress = 100.0
                    job.status = TrainingStatus.COMPLETED
                    job.completed_at = datetime.utcnow()
                    db.commit()
                    if job.user_id:
                        from app.services.notification import NotificationService
                        await NotificationService.send_message(db, job.user_id, f"✅ *Hybrid Collection Complete*\nSymbol: {symbol.upper()}\nRows: {target_rows:,}", parse_mode="Markdown", in_app_category="ml_training")
                    
        except Exception as e:
            add_job_log(db, job_id, f"Error during merge process: {e}")
            if job_id:
                job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
                if job:
                    job.status = TrainingStatus.FAILED
                    job.error_message = str(e)
                    db.commit()
                    if job.user_id:
                        from app.services.notification import NotificationService
                        await NotificationService.send_message(db, job.user_id, f"❌ *Hybrid Merge Failed*\nSymbol: {symbol.upper()}\nError: {e}", parse_mode="Markdown", in_app_category="ml_training")
    else:
        msg = "No hybrid data collected to merge."
        add_job_log(db, job_id, msg)
        if job_id:
            job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
            if job and job.status == TrainingStatus.RUNNING:
                job.status = TrainingStatus.FAILED
                job.error_message = msg
                db.commit()
        
    if db:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Hybrid L2+Trades Data Collector")
    parser.add_argument("--target", type=int, default=200000, help="Total number of rows to collect")
    parser.add_argument("--symbol", type=str, default="btcusdt", help="Trading pair symbol")
    parser.add_argument("--job_id", type=str, default=None, help="Database Job ID to track progress")
    parser.add_argument("--resolution", type=str, default="100ms", help="Data resolution (10ms, 100ms, 1s, etc)")
    parser.add_argument("--trigger_type", type=str, default=None, help="Smart stopping trigger")
    parser.add_argument("--trigger_value", type=float, default=None, help="Smart stopping trigger value")
    parser.add_argument("--schedule_time", type=str, default=None, help="ISO string to wait until before starting")
    
    args = parser.parse_args()
    
    try:
        asyncio.run(collect_hybrid_data(args.target, args.symbol, args.job_id, args.resolution, args.trigger_type, args.trigger_value, args.schedule_time))
    except KeyboardInterrupt:
        print("\nHybrid Collector stopped manually.")
