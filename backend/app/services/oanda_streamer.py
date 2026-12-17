import json
import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Set, Dict, Any, Optional

from app.services.websocket_manager import manager
from app.core.redis import redis_manager
from app.services.subminute_candle_recorder import subminute_candle_recorder
from app.forex.services.base_broker import ForexTick, get_price_decimals
from app.forex.services.broker_factory import ForexBrokerFactory
from app.forex.services.public_market_feed import public_forex_feed

logger = logging.getLogger(__name__)


class OandaStreamer:
    """
    Legacy-named Forex real-time price streamer powered by the Exness Trader API
    WebSocket (`/v1/server-events/accounts/{id}/ws/ticks`), with graceful fallback
    to `public_forex_feed` if no Exness account is connected in the Forex Vault yet.

    Maintains full backwards-compatibility with existing `oanda_streamer` callers,
    Redis channels (`market_depth_stream:oanda:*`, `latest_orderbook:oanda:*`),
    and `SubminuteCandleRecorder`.
    """

    def __init__(self):
        self.active_symbols: Set[str] = set()
        self._bg_symbols: Set[str] = set()
        self._task: Optional[asyncio.Task] = None
        self._stop_event: Optional[asyncio.Event] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._running = False
        self._last_prices: Dict[str, float] = {}
        self._subscriber_counts: Dict[str, int] = {}
        self._logged_fallback_notice = False

    @staticmethod
    def _to_oanda_instrument(symbol: str) -> str:
        """Convert UI symbol (EUR/USD or EUR_USD) to canonical channel key (EUR_USD)."""
        return str(symbol or "").strip().upper().replace("/", "_")

    @staticmethod
    def _to_ui_symbol(instrument: str) -> str:
        """Convert channel key (EUR_USD) to UI symbol (EUR/USD)."""
        return str(instrument or "").strip().upper().replace("_", "/")

    def _reconcile_active_symbols(self) -> None:
        desired = self._bg_symbols | set(self._subscriber_counts.keys())
        if desired != self.active_symbols:
            self.active_symbols = desired
            self._restart_stream()

    def sync_background_symbols(self, symbols: Set[str]) -> None:
        """Idempotently sync symbols driven by main.py's /ws/market-data background loop without disturbing WS depth streams."""
        normalized = {self._to_oanda_instrument(s) for s in symbols if self._to_oanda_instrument(s)}
        if normalized != self._bg_symbols:
            self._bg_symbols = normalized
            self._reconcile_active_symbols()

    def add_symbol(self, symbol: str):
        """Acquire a refcounted symbol subscription (e.g. from /api/v1/market-depth/ws/oanda/{symbol})."""
        oanda_sym = self._to_oanda_instrument(symbol)
        if not oanda_sym:
            return
        self._subscriber_counts[oanda_sym] = self._subscriber_counts.get(oanda_sym, 0) + 1
        if oanda_sym not in self.active_symbols:
            logger.info(f"ForexStreamer(Exness WS): Adding symbol {oanda_sym} (from {symbol})")
            self._reconcile_active_symbols()

    def remove_symbol(self, symbol: str, force: bool = False):
        """Release a refcounted symbol subscription and stop streaming only when both WS & background loops release it."""
        oanda_sym = self._to_oanda_instrument(symbol)
        if not oanda_sym:
            return
        if force:
            self._subscriber_counts.pop(oanda_sym, None)
            self._bg_symbols.discard(oanda_sym)
        else:
            remaining = max(0, self._subscriber_counts.get(oanda_sym, 0) - 1)
            if remaining > 0:
                self._subscriber_counts[oanda_sym] = remaining
                return
            self._subscriber_counts.pop(oanda_sym, None)
        if oanda_sym in self.active_symbols and oanda_sym not in self._bg_symbols:
            logger.info(f"ForexStreamer(Exness WS): Removing symbol {oanda_sym}")
        self._reconcile_active_symbols()

    def _restart_stream(self):
        """Restart the WebSocket connection when the subscribed symbol list or credentials change."""
        if self._running:
            if self._stop_event:
                self._stop_event.set()
            if self._task:
                self._task.cancel()
            self._task = asyncio.create_task(self._stream_data())

    def refresh_credentials(self) -> None:
        """
        Thread-safe hook invoked when a user connects, updates, or deletes an Exness
        account in the Forex Broker Vault so the live WebSocket switches immediately.
        """
        if not self._running or not self.active_symbols:
            return
        try:
            loop = asyncio.get_running_loop()
            loop.call_soon(self._restart_stream)
        except RuntimeError:
            if self._loop and self._loop.is_running():
                self._loop.call_soon_threadsafe(self._restart_stream)

    async def start(self):
        """Start the background Forex streaming service (Exness WebSocket)."""
        self._running = True
        self._loop = asyncio.get_running_loop()
        self._task = asyncio.create_task(self._stream_data())
        logger.info("🟢 Forex Streamer Started (Exness WebSocket Engine)")

    async def stop(self):
        """Stop the background Forex streaming service."""
        self._running = False
        if self._stop_event:
            self._stop_event.set()
        if self._task:
            self._task.cancel()
        logger.info("🔴 Forex Streamer Stopped")

    async def _stream_data(self):
        local_stop = asyncio.Event()
        self._stop_event = local_stop
        try:
            while self._running and not local_stop.is_set():
                if not self.active_symbols:
                    await asyncio.sleep(5)
                    continue

                canonical_symbols = sorted(self._to_ui_symbol(s) for s in self.active_symbols)
                adapter = await asyncio.to_thread(ForexBrokerFactory.resolve_system_exness_adapter)

                if adapter is not None:
                    self._logged_fallback_notice = False
                    logger.info(
                        f"🔗 ForexStreamer: Connecting Exness WebSocket for {', '.join(canonical_symbols)}..."
                    )
                    await adapter.stream_ticks_ws(canonical_symbols, self._emit_tick, local_stop)
                    if not self._running or local_stop.is_set():
                        break
                    await asyncio.sleep(3)
                else:
                    # Graceful live public-feed fallback until an Exness account is connected in Forex Vault
                    if not self._logged_fallback_notice:
                        logger.info(
                            "ForexStreamer: No active Exness account found in Forex Vault yet; "
                            "using live public Forex feed fallback (auto-upgrades to Exness WS once connected)."
                        )
                        self._logged_fallback_notice = True

                    # Poll public feed for up to 60s before re-checking DB for a newly connected Exness account
                    recheck_deadline = time.monotonic() + 60.0
                    while (
                        self._running
                        and not local_stop.is_set()
                        and self.active_symbols
                        and time.monotonic() < recheck_deadline
                    ):
                        for sym in list(self.active_symbols):
                            if not self._running or local_stop.is_set():
                                break
                            canon = self._to_ui_symbol(sym)
                            try:
                                tick = await public_forex_feed.get_live_tick(canon, broker_name="exness")
                                if tick:
                                    await self._emit_tick(tick)
                            except Exception as poll_err:
                                logger.debug(f"ForexStreamer public fallback poll err ({canon}): {poll_err}")
                        await asyncio.sleep(3.0)
        except asyncio.CancelledError:
            logger.info("ForexStreamer(Exness WS): Connection Cancelled (Restarting/Stopping).")
        except Exception as e:
            logger.error(f"ForexStreamer(Exness WS) Exception: {e}")
            await asyncio.sleep(5)
            if self._running and not local_stop.is_set():
                self._task = asyncio.create_task(self._stream_data())

    async def _emit_tick(self, tick: ForexTick) -> None:
        try:
            symbol = self._to_oanda_instrument(tick.symbol)
            if symbol not in self.active_symbols:
                return

            bid_price = float(tick.bid)
            ask_price = float(tick.ask)
            mid_price = float(tick.mid) if tick.mid else (bid_price + ask_price) / 2.0
            if bid_price <= 0 or ask_price <= 0 or mid_price <= 0:
                return

            decimals = get_price_decimals(tick.symbol)
            last_price = self._last_prices.get(symbol, mid_price)
            side = "buy" if mid_price >= last_price else "sell"
            self._last_prices[symbol] = mid_price

            ts_sec = float(tick.timestamp or time.time())
            dt = datetime.fromtimestamp(ts_sec, tz=timezone.utc)
            ts_ms = int(ts_sec * 1000)

            # --- 1. Broadcast Trade Event ---
            trade_event = [{
                "id": f"{ts_ms}",
                "time": dt.strftime('%H:%M:%S'),
                "price": round(mid_price, decimals),
                "amount": 1.0,
                "type": side,
            }]
            await manager.broadcast_market_data(symbol, "trade", trade_event)

            # --- 2. Broadcast Ticker Event ---
            ticker_data = {
                "symbol": symbol,
                "price": round(mid_price, decimals),
                "change": 0.0,
                "changePercent": 0.0,
                "high": round(ask_price, decimals),
                "low": round(bid_price, decimals),
                "volume": 0.0,
                "broker": "Exness",
                "timestamp": dt.isoformat(),
            }
            await manager.broadcast_market_data(symbol, "ticker", ticker_data)

            # --- 3. Update Redis Cache & Stream ---
            redis = redis_manager.get_redis()
            if redis:
                cache_ob = {
                    "bids": [{"price": bid_price, "size": 1000000.0}],
                    "asks": [{"price": ask_price, "size": 1000000.0}],
                }
                ob_json = json.dumps(cache_ob)
                await redis.set(f"latest_orderbook:oanda:{symbol.upper()}", ob_json)
                await redis.set(f"latest_orderbook:exness:{symbol.upper()}", ob_json)

                channel = f"market_depth_stream:oanda:{symbol}"
                ob_payload = {
                    "type": "orderbook",
                    "bids": [{"price": bid_price, "size": 1000000.0, "total": 1000000.0}],
                    "asks": [{"price": ask_price, "size": 1000000.0, "total": 1000000.0}],
                    "walls": [],
                    "currentPrice": round(mid_price, decimals),
                    "midPrice": round(mid_price, decimals),
                    "ts": ts_sec,
                }

                trade_payload = {
                    "type": "trade",
                    "currentPrice": round(mid_price, decimals),
                    "highPrice": round(ask_price, decimals),
                    "lowPrice": round(bid_price, decimals),
                    "recentVolume": 1.0,
                    "timestamp": ts_ms,
                    "side": side,
                }
                await redis.publish(channel, json.dumps(ob_payload))
                await redis.publish(channel, json.dumps(trade_payload))

            try:
                await subminute_candle_recorder.record_trades(
                    exchange_id="oanda",
                    symbol=self._to_ui_symbol(symbol),
                    trades=[{
                        "timestamp": ts_ms,
                        "price": round(mid_price, decimals),
                        "amount": 1.0,
                    }],
                )
            except Exception as rec_err:
                logger.debug(f"Forex SubminuteRecorder err: {rec_err}")

        except Exception as e:
            logger.error(f"Error processing Exness Forex tick: {e}")


oanda_streamer = OandaStreamer()
