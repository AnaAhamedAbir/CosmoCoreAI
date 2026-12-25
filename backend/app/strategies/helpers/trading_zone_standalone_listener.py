import asyncio
import logging
from typing import Any, Dict, Optional
from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)

_POLL_INTERVAL_MAP = {
    "1m": 5.0,
    "3m": 8.0,
    "5m": 10.0,
    "15m": 15.0,
    "30m": 25.0,
    "1h": 30.0,
    "2h": 45.0,
    "4h": 60.0,
    "6h": 90.0,
    "12h": 120.0,
    "1d": 120.0,
}


def _snapshot_orderbook(raw_ob: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    Create a thread-safe shallow snapshot of bids/asks/walls on the event loop thread
    so CCXT Pro's in-place WebSocket list mutations cannot race with `asyncio.to_thread`.
    """
    if not raw_ob or not isinstance(raw_ob, dict):
        return None
    bids = raw_ob.get("bids")
    asks = raw_ob.get("asks")
    walls = raw_ob.get("walls")
    snap: Dict[str, Any] = {
        "bids": [list(lvl) if isinstance(lvl, (list, tuple)) else dict(lvl) for lvl in bids] if bids else [],
        "asks": [list(lvl) if isinstance(lvl, (list, tuple)) else dict(lvl) for lvl in asks] if asks else [],
    }
    if walls:
        snap["walls"] = [dict(w) if isinstance(w, dict) else list(w) for w in walls]
    return snap


class TradingZoneStandaloneListener:
    """Background OHLCV + L2 Orderbook poller feeding TradingZoneTracker for 24/7 WallHunter bots."""

    def __init__(self, bot_instance):
        self.bot = bot_instance
        self.tracker = bot_instance.trading_zone_tracker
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
        if not self.tracker:
            self.running = False
            return
        active_sym = getattr(self.bot, "symbol", self.symbol) or self.symbol
        logger.info(
            f"[TradingZone] Standalone Listener started for {active_sym} on {self.tracker.timeframe}."
        )

        while self.running and getattr(self.bot, "running", True):
            try:
                if not self.tracker:
                    await asyncio.sleep(5)
                    continue

                active_symbol = getattr(self.bot, "symbol", self.symbol) or self.symbol
                lookback = int(getattr(self.tracker, "lookback", 80) or 80)
                fetch_limit = min(500, max(lookback + 40, 160))

                klines = await market_depth_service.fetch_ohlcv(
                    symbol=active_symbol,
                    exchange_id=self.exchange_id,
                    timeframe=self.tracker.timeframe,
                    limit=fetch_limit,
                    include_patterns=False,
                )

                if klines and len(klines) >= 20:
                    latest_time = klines[-1].get("time", klines[-1].get("timestamp", 0))
                    ob_snapshot = _snapshot_orderbook(getattr(self.bot, "latest_orderbook", None))
                    live_force = None
                    if getattr(self.tracker, "use_live_force", True):
                        try:
                            from app.services.live_orderflow_force_service import live_orderflow_force_service
                            live_bar = klines[-1] if isinstance(klines[-1], dict) else {}
                            last_close = float(live_bar.get("close", 0.0) or 0.0)
                            prev_res = getattr(self.tracker, "latest_result", None)
                            prev_atr = float(prev_res.get("atr", 0.0) or 0.0) if isinstance(prev_res, dict) else None
                            zone_context = {
                                "candle_open": float(live_bar.get("open", last_close) or last_close),
                                "candle_high": float(live_bar.get("high", last_close) or last_close),
                                "candle_low": float(live_bar.get("low", last_close) or last_close),
                            }
                            if isinstance(prev_res, dict):
                                prev_az = prev_res.get("active_zone") or {}
                                zone_context.update(
                                    {
                                        "top": float(prev_az.get("top", 0.0) or 0.0),
                                        "bottom": float(prev_az.get("bottom", 0.0) or 0.0),
                                        "equilibrium": float(prev_az.get("equilibrium", 0.0) or 0.0),
                                        "state": prev_res.get("state"),
                                        "is_squeezing": bool(prev_res.get("is_squeezing", False)),
                                        "squeeze_score": int(prev_res.get("squeeze_score", 0) or 0),
                                    }
                                )
                            live_force = await live_orderflow_force_service.compute_for_symbol(
                                exchange_id=self.exchange_id,
                                symbol=active_symbol,
                                current_price=last_close,
                                fallback_orderbook=ob_snapshot,
                                atr=prev_atr if (prev_atr and prev_atr > 0.0) else None,
                                zone_context=zone_context,
                            )
                        except Exception as lf_err:
                            logger.debug(f"[TradingZone] Live force fetch skipped for {active_symbol}: {lf_err}")

                    sl_cluster_map = None
                    if getattr(self.tracker, "use_sl_clusters", True) or getattr(self.tracker, "anti_stop_hunt_sl", True):
                        try:
                            from app.services.stop_loss_cluster_service import stop_loss_cluster_service
                            live_bar = klines[-1] if isinstance(klines[-1], dict) else {}
                            last_close = float(live_bar.get("close", 0.0) or 0.0)
                            prev_res = getattr(self.tracker, "latest_result", None)
                            prev_atr = float(prev_res.get("atr", 0.0) or 0.0) if isinstance(prev_res, dict) else 0.0
                            prev_az = prev_res.get("active_zone") if isinstance(prev_res, dict) else None
                            sl_cluster_map = await stop_loss_cluster_service.compute_for_symbol(
                                exchange_id=self.exchange_id,
                                symbol=active_symbol,
                                candles=klines,
                                current_price=last_close,
                                atr=prev_atr,
                                active_zone=prev_az,
                                live_force=live_force,
                            )
                        except Exception as sl_err:
                            logger.debug(f"[TradingZone] SL clusters fetch skipped for {active_symbol}: {sl_err}")

                    fp_candles = None
                    if getattr(self.tracker, "use_footprint_confirm", True):
                        try:
                            from app.services.footprint_breakout_service import footprint_breakout_service
                            fp_candles = await footprint_breakout_service.fetch_real_candles(
                                exchange_id=self.exchange_id,
                                symbol=active_symbol,
                                timeframe=self.tracker.timeframe,
                            )
                        except Exception as fp_err:
                            logger.debug(f"[TradingZone] Footprint X-Ray fetch skipped for {active_symbol}: {fp_err}")

                    macro_events = None
                    if getattr(self.tracker, "enable_spike_veto", True):
                        try:
                            from app.services.spike_hazard_service import spike_hazard_service
                            ctx = await spike_hazard_service.fetch_news_macro_context(active_symbol)
                            macro_events = ctx.get("macro_events")
                        except Exception as sh_err:
                            logger.debug(f"[TradingZone] Spike hazard macro context skipped for {active_symbol}: {sh_err}")

                    await asyncio.to_thread(
                        self.tracker.update,
                        klines,
                        ob_snapshot,
                        live_force,
                        sl_cluster_map,
                        None,
                        fp_candles,
                        macro_events,
                    )
                    self.last_candle_time = latest_time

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
                active_sym = getattr(self.bot, "symbol", self.symbol) or self.symbol
                logger.warning(f"[TradingZone] Listener error for {active_sym}: {e}. Retrying in 5s...")
                await asyncio.sleep(5)

    async def stop(self):
        self.running = False
        self.trigger_refresh()
        active_sym = getattr(self.bot, "symbol", self.symbol) or self.symbol
        logger.info(f"[TradingZone] Standalone Listener stopped for {active_sym}.")
