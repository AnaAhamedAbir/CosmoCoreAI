"""
Forex WebSocket Stream Manager:
Streams live Bid/Ask ticks, spreads, and account/HMR updates per broker & symbol
to the Forex Pro Terminal frontend, and caches live ticks & Exness HMR periods for RiskGuard.
"""

import asyncio
import json
import logging
import math
import time
from typing import Any, Dict, List, Optional, Set

from fastapi import WebSocket

from app.forex.services.base_broker import ForexTick, HmrPeriodInfo, get_price_decimals, to_canonical_pair
from app.forex.services.broker_factory import DEFAULT_FOREX_INSTRUMENTS, ForexBrokerFactory, PaperForexBroker
from app.forex.services.footprint_engine import forex_footprint_store
from app.forex.services.public_market_feed import public_forex_feed
from app.forex.services.quant.hawkes_iceberg_engine import (
    forex_hawkes_store,
    publish_hawkes_telemetry_redis,
)
from app.forex.services.quant.toxicity_vpin_engine import (
    forex_toxicity_store,
    publish_toxicity_telemetry_redis,
)

logger = logging.getLogger(__name__)


class ForexWebSocketManager:
    def __init__(self):
        # channel_key = f"{broker.lower()}:{user_id or 0}:{account_id or 0}"
        self.active_connections: Dict[str, Set[WebSocket]] = {}
        self.running_tasks: Dict[str, asyncio.Task] = {}
        self._channel_meta: Dict[str, Dict[str, Any]] = {}
        self._live_ticks_cache: Dict[str, ForexTick] = {}
        # broker_account_id -> {period_id: HmrPeriodInfo}
        self._hmr_cache: Dict[int, Dict[str, HmrPeriodInfo]] = {}

    @staticmethod
    def make_channel_key(broker: str, user_id: Optional[int] = None, broker_account_id: Optional[int] = None) -> str:
        return f"{str(broker or 'exness').strip().lower()}:{user_id or 0}:{broker_account_id or 0}"

    def get_cached_tick(self, broker: str, symbol: str) -> Optional[ForexTick]:
        key = f"{str(broker or 'exness').lower()}:{to_canonical_pair(symbol)}"
        return self._live_ticks_cache.get(key)

    def get_all_cached_ticks(self, broker: str) -> Dict[str, ForexTick]:
        prefix = f"{str(broker or 'exness').lower()}:"
        out: Dict[str, ForexTick] = {}
        for k, v in list(self._live_ticks_cache.items()):
            if k.startswith(prefix):
                out[k[len(prefix) :]] = v
        return out

    def _is_valid_tick(self, broker_name: str, tick: Optional[ForexTick]) -> bool:
        if not tick:
            return False
        if not (
            math.isfinite(tick.bid)
            and math.isfinite(tick.ask)
            and math.isfinite(tick.mid)
            and tick.bid > 0
            and tick.ask > 0
            and tick.mid > 0
        ):
            return False
        prev = self._live_ticks_cache.get(f"{broker_name}:{tick.symbol}")
        if prev and prev.mid > 0:
            # Reject anomalous >20% single-tick feed spikes (e.g. rollover/reconnect glitch)
            if abs(tick.mid - prev.mid) / prev.mid > 0.20:
                logger.warning(
                    f"Rejected anomalous forex tick for {broker_name}:{tick.symbol} "
                    f"(prev={prev.mid}, new={tick.mid})"
                )
                return False
        return True

    def get_hmr_periods(self, broker_account_id: Optional[int]) -> List[HmrPeriodInfo]:
        if not broker_account_id:
            return []
        return list(self._hmr_cache.get(int(broker_account_id), {}).values())

    def _update_hmr_cache(self, broker_account_id: Optional[int], event: Dict[str, Any]) -> None:
        if not broker_account_id:
            return
        acct_key = int(broker_account_id)
        ev_type = event.get("event_type")
        if ev_type == "hmr_snapshot":
            next_map: Dict[str, HmrPeriodInfo] = {}
            for p in event.get("periods") or []:
                pid = str(p.get("period_id") or "")
                if pid:
                    next_map[pid] = HmrPeriodInfo(
                        period_id=pid,
                        event_type=str(p.get("event_type") or "regular"),
                        instruments=list(p.get("instruments") or []),
                        leverage=str(p.get("leverage") or ""),
                        start_time=str(p.get("start_time") or ""),
                        end_time=str(p.get("end_time") or ""),
                    )
            self._hmr_cache[acct_key] = next_map
        elif ev_type == "hmr_update":
            cur_map = self._hmr_cache.setdefault(acct_key, {})
            for p in event.get("upserted_periods") or []:
                pid = str(p.get("period_id") or "")
                if pid:
                    cur_map[pid] = HmrPeriodInfo(
                        period_id=pid,
                        event_type=str(p.get("event_type") or "regular"),
                        instruments=list(p.get("instruments") or []),
                        leverage=str(p.get("leverage") or ""),
                        start_time=str(p.get("start_time") or ""),
                        end_time=str(p.get("end_time") or ""),
                    )
            for rid in event.get("removed_period_ids") or []:
                cur_map.pop(str(rid), None)

    async def connect(
        self,
        websocket: WebSocket,
        broker: str = "exness",
        user_id: Optional[int] = None,
        broker_account_id: Optional[int] = None,
        symbol: Optional[str] = None,
    ) -> str:
        await websocket.accept()
        channel_key = self.make_channel_key(broker, user_id, broker_account_id)
        if channel_key not in self.active_connections:
            self.active_connections[channel_key] = set()
        self.active_connections[channel_key].add(websocket)
        self._channel_meta[channel_key] = {
            "broker": str(broker or "exness").lower(),
            "user_id": user_id,
            "broker_account_id": broker_account_id,
            "focus_symbol": to_canonical_pair(symbol) if symbol else "EUR/USD",
        }

        if channel_key not in self.running_tasks or self.running_tasks[channel_key].done():
            self.running_tasks[channel_key] = asyncio.create_task(self._broadcast_loop(channel_key))
        return channel_key

    def disconnect(self, websocket: WebSocket, channel_key: str) -> None:
        conns = self.active_connections.get(channel_key)
        if conns and websocket in conns:
            conns.remove(websocket)
            if not conns:
                task = self.running_tasks.pop(channel_key, None)
                if task:
                    task.cancel()
                self.active_connections.pop(channel_key, None)
                self._channel_meta.pop(channel_key, None)

    async def _broadcast_payload(self, channel_key: str, payload: Dict[str, Any]) -> None:
        conns = self.active_connections.get(channel_key)
        if not conns:
            return
        msg_text = json.dumps(payload)
        dead: Set[WebSocket] = set()
        for ws in list(conns):
            try:
                await ws.send_text(msg_text)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.disconnect(ws, channel_key)

    async def _broadcast_loop(self, channel_key: str) -> None:
        from app.db.session import SessionLocal
        from app.forex.services.exness_adapter import ExnessTraderAdapter

        meta = self._channel_meta.get(channel_key, {})
        broker_name = meta.get("broker", "exness")
        user_id = meta.get("user_id")
        broker_account_id = meta.get("broker_account_id")
        focus_symbol = meta.get("focus_symbol") or "EUR/USD"

        db = SessionLocal()
        try:
            adapter = ForexBrokerFactory.resolve_for_user(
                db=db,
                user_id=user_id or 0,
                broker=broker_name,
                broker_account_id=broker_account_id,
                allow_paper_fallback=True,
            )
        finally:
            db.close()

        watchlist = list(DEFAULT_FOREX_INSTRUMENTS[:12])
        if focus_symbol not in watchlist:
            watchlist.insert(0, focus_symbol)

        if isinstance(adapter, ExnessTraderAdapter):
            stop_event = asyncio.Event()
            last_exness_tick_ts: Dict[str, float] = {}
            paper_fallback = PaperForexBroker("exness")

            async def on_exness_tick(tick: ForexTick):
                if not self._is_valid_tick(broker_name, tick):
                    return
                last_exness_tick_ts[tick.symbol] = time.monotonic()
                self._live_ticks_cache[f"{broker_name}:{tick.symbol}"] = tick
                forex_footprint_store.ingest_tick(broker_name, tick)
                forex_toxicity_store.ingest_tick(broker_name, tick)
                forex_hawkes_store.ingest_tick(broker_name, tick)
                await publish_toxicity_telemetry_redis(broker_name, tick.symbol)
                await publish_hawkes_telemetry_redis(broker_name, tick.symbol)
                dec = get_price_decimals(tick.symbol)
                await self._broadcast_payload(
                    channel_key,
                    {
                        "type": "tick_update",
                        "broker": broker_name,
                        "is_simulated": False,
                        "data": [
                            {
                                "symbol": tick.symbol,
                                "bid": f"{tick.bid:.{dec}f}",
                                "ask": f"{tick.ask:.{dec}f}",
                                "mid": tick.mid,
                                "spread": f"{tick.spread_pips:.1f}",
                                "timestamp": tick.timestamp,
                                "broker": "Exness",
                            }
                        ],
                    },
                )

            async def on_exness_event(event: Dict[str, Any]):
                self._update_hmr_cache(broker_account_id, event)
                await self._broadcast_payload(
                    channel_key,
                    {
                        "type": "broker_event",
                        "broker": "exness",
                        "event": event,
                    },
                )

            ticks_task = asyncio.create_task(adapter.stream_ticks_ws(watchlist, on_exness_tick, stop_event))
            events_task = asyncio.create_task(adapter.stream_events_ws(watchlist, on_exness_event, stop_event))
            try:
                # Give live Exness WS a 3.0s head-start (access-point + symbol map + WS handshake)
                # so genuine broker ticks arrive first before seeding quiet/closed pairs via public feed
                # (and NEVER poison live Exness footprint buckets with Yahoo futures/public quotes).
                await asyncio.sleep(3.0)
                first_pass = True
                while channel_key in self.active_connections:
                    now_mono = time.monotonic()
                    stale_syms = [
                        sym for sym in watchlist
                        if (first_pass and sym not in last_exness_tick_ts)
                        or (sym not in last_exness_tick_ts and (now_mono - last_exness_tick_ts.get(sym, 0.0)) > 15.0)
                        or (sym in last_exness_tick_ts and (now_mono - last_exness_tick_ts[sym]) > 45.0)
                    ]
                    first_pass = False
                    if stale_syms:
                        async def _fetch_stale(sym: str):
                            tick = await public_forex_feed.get_live_tick(sym, broker_name="exness")
                            if not tick:
                                tick = await paper_fallback.get_live_tick(sym)
                            return tick

                        results = await asyncio.gather(
                            *(_fetch_stale(sym) for sym in stale_syms),
                            return_exceptions=True,
                        )
                        ticks_out = []
                        for tick in results:
                            if isinstance(tick, Exception) or not tick or not self._is_valid_tick(broker_name, tick):
                                continue
                            # Skip if genuine Exness WS delivered a live tick while fallback was in flight
                            if (time.monotonic() - last_exness_tick_ts.get(tick.symbol, 0.0)) < 15.0:
                                continue
                            self._live_ticks_cache[f"{broker_name}:{tick.symbol}"] = tick
                            # Strict SaaS Source Isolation: never feed fallback/Yahoo/Paper ticks into
                            # live Exness footprint_store (prevents GC=F futures vs spot offset drift).
                            dec = get_price_decimals(tick.symbol)
                            ticks_out.append({
                                "symbol": tick.symbol,
                                "bid": f"{tick.bid:.{dec}f}",
                                "ask": f"{tick.ask:.{dec}f}",
                                "mid": tick.mid,
                                "spread": f"{tick.spread_pips:.1f}",
                                "timestamp": tick.timestamp,
                                "broker": "Exness",
                                "is_fallback": True,
                            })
                        if ticks_out and channel_key in self.active_connections:
                            await self._broadcast_payload(
                                channel_key,
                                {
                                    "type": "tick_update",
                                    "broker": broker_name,
                                    "is_simulated": True,
                                    "data": ticks_out,
                                },
                            )
                    await asyncio.sleep(2.5)
            except asyncio.CancelledError:
                pass
            finally:
                stop_event.set()
                ticks_task.cancel()
                events_task.cancel()
            return

        try:
            while channel_key in self.active_connections:
                results = await asyncio.gather(
                    *(adapter.get_live_tick(sym) for sym in watchlist),
                    return_exceptions=True,
                )
                ticks_out = []
                is_sim = True
                for tick in results:
                    if isinstance(tick, Exception) or not tick or not self._is_valid_tick(broker_name, tick):
                        continue
                    is_sim = tick.is_simulated
                    cache_k = f"{broker_name}:{tick.symbol}"
                    prev_tick = self._live_ticks_cache.get(cache_k)
                    self._live_ticks_cache[cache_k] = tick
                    # Only ingest into footprint store when price actually moved (prevents cached poll inflation)
                    if (
                        prev_tick is None
                        or tick.bid != prev_tick.bid
                        or tick.ask != prev_tick.ask
                        or tick.mid != prev_tick.mid
                    ):
                        forex_footprint_store.ingest_tick(broker_name, tick)
                        forex_toxicity_store.ingest_tick(broker_name, tick)
                        forex_hawkes_store.ingest_tick(broker_name, tick)
                        await publish_toxicity_telemetry_redis(broker_name, tick.symbol)
                        await publish_hawkes_telemetry_redis(broker_name, tick.symbol)
                    dec = get_price_decimals(tick.symbol)
                    ticks_out.append({
                        "symbol": tick.symbol,
                        "bid": f"{tick.bid:.{dec}f}",
                        "ask": f"{tick.ask:.{dec}f}",
                        "mid": tick.mid,
                        "spread": f"{tick.spread_pips:.1f}",
                        "timestamp": tick.timestamp,
                        "broker": broker_name.upper() if broker_name == "oanda" else "Exness",
                    })

                if ticks_out:
                    await self._broadcast_payload(
                        channel_key,
                        {
                            "type": "tick_update",
                            "broker": broker_name,
                            "is_simulated": is_sim,
                            "data": ticks_out,
                        },
                    )
                await asyncio.sleep(1.5)
        except asyncio.CancelledError:
            logger.debug(f"Forex WS loop cancelled for {channel_key}")


forex_ws_manager = ForexWebSocketManager()
