import asyncio
import logging
from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)

_POLL_INTERVAL_MAP = {
    "1m": 5.0,
    "3m": 8.0,
    "5m": 10.0,
    "15m": 15.0,
    "30m": 25.0,
    "1h": 30.0,
    "4h": 60.0,
    "1d": 120.0,
}


class WickSRStandaloneListener:
    def __init__(self, bot_instance):
        self.bot = bot_instance
        self.tracker = bot_instance.wick_sr_tracker
        self.exchange_id = bot_instance.exchange_id
        self.symbol = bot_instance.symbol
        self.running = False
        self.last_candle_time = 0
        self._wakeup_event = asyncio.Event()

    def trigger_refresh(self):
        """Wake up sleeping listener immediately after live config hot-reload."""
        try:
            self._wakeup_event.set()
        except Exception:
            pass

    async def start(self):
        self.running = True
        logger.info(f"[WickSR] Standalone Listener started for {self.symbol} on {self.tracker.timeframe}.")

        while self.running:
            try:
                active_symbol = getattr(self.bot, "symbol", self.symbol) or self.symbol
                lookback = int(getattr(self.bot, "wick_sr_lookback", 300) or 300)
                atr_period = int(getattr(self.tracker, "atr_period", 14) or 14)
                fetch_limit = min(1000, max(lookback + atr_period + 10, 200))

                klines = await market_depth_service.fetch_ohlcv(
                    symbol=active_symbol,
                    exchange_id=self.exchange_id,
                    timeframe=self.tracker.timeframe,
                    limit=fetch_limit,
                )

                if klines and len(klines) > 0:
                    latest_time = klines[-1].get("time", klines[-1].get("timestamp", 0))
                    orderbook = getattr(self.bot, "latest_orderbook", None)
                    await asyncio.to_thread(self.tracker.update_levels, klines, orderbook)
                    self.last_candle_time = latest_time

                    level_count = len(self.tracker.levels)
                    if level_count > 0:
                        logger.debug(
                            f"[WickSR] {self.symbol} | {self.tracker.timeframe} | "
                            f"Tracking {level_count} levels."
                        )

                poll_sec = _POLL_INTERVAL_MAP.get(str(self.tracker.timeframe or "15m").lower(), 15.0)
                self._wakeup_event.clear()
                try:
                    await asyncio.wait_for(self._wakeup_event.wait(), timeout=poll_sec)
                except asyncio.TimeoutError:
                    pass

            except asyncio.CancelledError:
                self.running = False
                break
            except Exception as e:
                logger.warning(f"[WickSR] Listener error for {self.symbol}: {e}. Retrying in 5s...")
                await asyncio.sleep(5)

    async def stop(self):
        self.running = False
        self.trigger_refresh()
        logger.info(f"[WickSR] Standalone Listener stopped for {self.symbol}.")
