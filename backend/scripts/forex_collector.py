import asyncio
import time
import argparse
import sys
import os
import pandas as pd
from datetime import datetime, timezone

# Ensure we can import app modules if running as a standalone script
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.db.session import SessionLocal
from app.models.model_training import ModelTrainingJob, TrainingStatus
from app.forex.services.broker_factory import ForexBrokerFactory
from app.forex.services.public_market_feed import public_forex_feed


def run_forex_collector(symbol: str, target_rows: int, job_id: str, mode: str = "ticks", start_date: str = None, end_date: str = None, timeframe: str = "15m"):
    db = SessionLocal()
    job = db.query(ModelTrainingJob).filter_by(id=job_id).first()

    if not job:
        print(f"Job {job_id} not found.")
        return

    def _log(msg: str):
        timestamp = time.strftime("%H:%M:%S")
        logs = list(job.logs) if job.logs else []
        logs.append(f"[{timestamp}] [ForexCollector] {msg}")
        job.logs = logs
        db.commit()

    adapter = ForexBrokerFactory.resolve_system_exness_adapter(db=db, user_id=job.user_id)
    source_label = "Exness Trader API" if adapter is not None else "Public Forex Feed"

    # Create data directory if it doesn't exist
    data_dir = os.path.join(os.getcwd(), "data", "raw", "forex_snapshots")
    os.makedirs(data_dir, exist_ok=True)

    ui_symbol = symbol.replace("_", "/")
    clean_symbol = symbol.replace("/", "_")
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    output_file = os.path.join(data_dir, f"{clean_symbol}_{timestamp_str}.parquet")

    async def _collect() -> list:
        all_records = []
        batch_cap = 1000 if adapter is not None else 500

        async def _fetch_batch(limit_n: int, before_sec: int = None):
            if adapter is not None:
                return await adapter.get_candles(
                    symbol=ui_symbol,
                    timeframe=timeframe.lower(),
                    limit=limit_n,
                    before_sec=before_sec,
                )
            return await public_forex_feed.get_candles(
                symbol=ui_symbol,
                timeframe=timeframe.lower(),
                limit=limit_n,
                before_sec=before_sec,
            )

        if mode == "date" and start_date and end_date:
            _log(f"Fetching {timeframe} data from {source_label} for range {start_date} to {end_date}...")
            start_ts = int(pd.to_datetime(f"{start_date}T00:00:00Z").timestamp())
            end_ts = int(pd.to_datetime(f"{end_date}T23:59:59Z").timestamp())
            cursor_before = end_ts + 1

            while cursor_before > start_ts:
                candles = await _fetch_batch(batch_cap, before_sec=cursor_before)
                if not candles:
                    break

                candles.sort(key=lambda c: int(c.time))
                earliest_ts = int(candles[0].time)
                batch_records = []
                for c in candles:
                    c_ts = int(c.time)
                    if c_ts < start_ts or c_ts > end_ts:
                        continue
                    batch_records.append({
                        "time": datetime.fromtimestamp(c_ts, tz=timezone.utc).isoformat(),
                        "open": float(c.open),
                        "high": float(c.high),
                        "low": float(c.low),
                        "close": float(c.close),
                        "volume": int(c.volume or 0),
                    })

                all_records = batch_records + all_records
                _log(f"Fetched {len(candles)} candles from {source_label} (collected {len(all_records)} in range)...")

                if end_ts > start_ts:
                    job.progress = min(99.0, max(0.0, ((end_ts - earliest_ts) / (end_ts - start_ts)) * 100.0))
                    db.commit()

                if earliest_ts <= start_ts or earliest_ts >= cursor_before:
                    break
                cursor_before = earliest_ts
                await asyncio.sleep(0.55)
        else:
            _log(f"Fetching recent {target_rows} candles ({timeframe}) from {source_label}...")
            remaining = target_rows
            cursor_before = None

            while remaining > 0:
                fetch_count = min(remaining, batch_cap)
                candles = await _fetch_batch(fetch_count, before_sec=cursor_before)
                if not candles:
                    break

                candles.sort(key=lambda c: int(c.time))
                earliest_ts = int(candles[0].time)
                batch_records = [
                    {
                        "time": datetime.fromtimestamp(int(c.time), tz=timezone.utc).isoformat(),
                        "open": float(c.open),
                        "high": float(c.high),
                        "low": float(c.low),
                        "close": float(c.close),
                        "volume": int(c.volume or 0),
                    }
                    for c in candles
                ]

                all_records = batch_records + all_records
                remaining -= len(candles)
                _log(f"Fetched {len(candles)} candles from {source_label} ({max(0, remaining)} remaining)...")

                if target_rows > 0:
                    job.progress = min(99.0, max(0.0, ((target_rows - remaining) / target_rows) * 100.0))
                    db.commit()

                if len(candles) < fetch_count or (cursor_before is not None and earliest_ts >= cursor_before):
                    _log(f"No more historical data available from {source_label}.")
                    break

                cursor_before = earliest_ts
                await asyncio.sleep(0.55)

        return all_records

    try:
        _log(f"Starting {source_label} Collector for {ui_symbol} (Target: {target_rows} rows)...")
        all_records = asyncio.run(_collect())

        if not all_records:
            _log(f"No candles returned from {source_label}.")
            job.status = TrainingStatus.FAILED
            db.commit()
            return

        _log(f"Finished downloading. Total records collected: {len(all_records)}. Parsing data...")

        df = pd.DataFrame(all_records)
        df.drop_duplicates(subset=["time"], inplace=True)
        df["time"] = pd.to_datetime(df["time"]).dt.tz_localize(None)
        df.sort_values("time", inplace=True)

        df.to_parquet(output_file, index=False)
        _log(f"Successfully saved {len(df)} rows to {output_file}")

        if job.status == TrainingStatus.RUNNING:
            job.status = TrainingStatus.COMPLETED
            job.progress = 100.0
            db.commit()

    except Exception as e:
        job.status = TrainingStatus.FAILED
        job.error_message = str(e)
        _log(f"ERROR: {str(e)}")
        db.commit()
    finally:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--symbol", type=str, required=True)
    parser.add_argument("--target", type=int, required=True)
    parser.add_argument("--job_id", type=str, required=True)
    parser.add_argument("--mode", type=str, default="ticks")
    parser.add_argument("--start_date", type=str, default=None)
    parser.add_argument("--end_date", type=str, default=None)
    parser.add_argument("--timeframe", type=str, default="15m")
    args = parser.parse_args()
    
    run_forex_collector(args.symbol, args.target, args.job_id, args.mode, args.start_date, args.end_date, args.timeframe)
