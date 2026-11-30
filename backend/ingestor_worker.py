"""
Standalone Multi-Coin SaaS OrderFlow Ingestor Worker
=====================================================
Runs independently from the FastAPI web process (`docker compose --profile scale up -d`)
so high-volume multi-pair ingestion (20-100+ Binance pairs) never blocks HTTP/WebSocket API latency.

Usage:
  python ingestor_worker.py
Env:
  ORDERFLOW_INGESTOR_SYMBOLS="BTC/USDC:USDC,BTC/USDT:USDT,ETH/USDT:USDT,SOL/USDT:USDT,..."
  CLICKHOUSE_URL="http://clickhouse:8123" (optional; falls back to PostgreSQL if unset)
"""
import asyncio
import logging
import os
import signal
import sys

from app.core.redis import redis_manager
from app.services.binance_raw_orderflow_engine import binance_raw_orderflow_engine
from app.services.cme_futures_feed_adapter import cme_futures_feed_adapter
from app.services.orderflow_persistence_service import orderflow_persistence_service

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("orderflow_ingestor")

DEFAULT_SCALE_SYMBOLS = [
    "BTC/USDC:USDC",
    "BTC/USDT:USDT",
    "ETH/USDT:USDT",
    "SOL/USDT:USDT",
    "XRP/USDT:USDT",
    "DOGE/USDT:USDT",
    "BNB/USDT:USDT",
    "ADA/USDT:USDT",
    "AVAX/USDT:USDT",
    "SUI/USDT:USDT",
    "LINK/USDT:USDT",
    "PEPE/USDT:USDT",
    "BTC/USDT",
    "ETH/USDT",
    "SOL/USDT",
]


async def run_ingestor() -> None:
    await redis_manager.init_redis()
    await orderflow_persistence_service.start()

    raw_env = os.getenv("ORDERFLOW_INGESTOR_SYMBOLS", "").strip()
    symbols = (
        [s.strip().upper() for s in raw_env.split(",") if s.strip()]
        if raw_env
        else list(DEFAULT_SCALE_SYMBOLS)
    )

    logger.info(f"🚀 Starting standalone OrderFlow Ingestor for {len(symbols)} symbols...")
    for sym in symbols:
        await binance_raw_orderflow_engine.start_symbol(sym, prewarm=True)
        await asyncio.sleep(0.2)

    if cme_futures_feed_adapter.is_configured:
        raw_cme = os.getenv("ORDERFLOW_CME_SYMBOLS", "").strip()
        cme_syms = (
            [s.strip().upper() for s in raw_cme.split(",") if s.strip()]
            if raw_cme
            else cme_futures_feed_adapter.list_symbols()
        )
        for csym in cme_syms:
            await cme_futures_feed_adapter.start_symbol(csym)

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    logger.info("✅ OrderFlow Ingestor running. Press Ctrl+C to stop cleanly.")
    try:
        await stop_event.wait()
    finally:
        logger.info("🛑 Shutting down OrderFlow Ingestor...")
        await cme_futures_feed_adapter.stop_all()
        await binance_raw_orderflow_engine.stop_all()
        await orderflow_persistence_service.stop()
        await redis_manager.close_redis()


if __name__ == "__main__":
    try:
        asyncio.run(run_ingestor())
    except KeyboardInterrupt:
        sys.exit(0)
