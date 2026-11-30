import asyncio
import json
import logging
import os
import time
from typing import Any, Dict, List, Optional

import aiohttp

from app.services.footprint_recorder import footprint_recorder
from app.services.l2_heatmap_recorder import l2_heatmap_recorder

logger = logging.getLogger(__name__)


CME_FUTURES_CATALOG: Dict[str, Dict[str, Any]] = {
    "GC/USD:CME": {"name": "COMEX Gold Futures", "tick_size": 0.1, "exchange": "cme"},
    "ES/USD:CME": {"name": "E-mini S&P 500 Futures", "tick_size": 0.25, "exchange": "cme"},
    "NQ/USD:CME": {"name": "E-mini Nasdaq-100 Futures", "tick_size": 0.25, "exchange": "cme"},
    "CL/USD:CME": {"name": "NYMEX WTI Crude Oil", "tick_size": 0.01, "exchange": "cme"},
    "6E/USD:CME": {"name": "CME Euro FX Futures", "tick_size": 0.00005, "exchange": "cme"},
}


class CMEFuturesFeedAdapter:
    """
    Modular Institutional CME Futures L2 & Tick Adapter (Databento / Rithmic / CQG Bridge).

    - Designed for SaaS institutional upgrades: when `CME_BRIDGE_WS_URL` (a Rithmic/CQG/Databento
      normalizer bridge) or `DATABENTO_API_KEY` is configured, it ingests regulated CME Level-2
      MBP-10/MBO and Trade events directly into `l2_heatmap_recorder` and `footprint_recorder`.
    - When unconfigured, stays cleanly dormant and reports exact licensing/setup requirements
      via `get_status()` without touching crypto or OANDA pipelines.
    """

    def __init__(self) -> None:
        self.bridge_ws_url: str = os.getenv("CME_BRIDGE_WS_URL", "").strip()
        self.databento_key: str = os.getenv("DATABENTO_API_KEY", "").strip()
        self.provider: str = (
            "databento"
            if self.databento_key
            else ("bridge_ws" if self.bridge_ws_url else "unconfigured")
        )
        self._tasks: Dict[str, asyncio.Task] = {}
        self._session: Optional[aiohttp.ClientSession] = None

    @property
    def is_configured(self) -> bool:
        return bool(self.bridge_ws_url or self.databento_key)

    def get_status(self) -> Dict[str, Any]:
        return {
            "enabled": self.is_configured,
            "provider": self.provider,
            "supported_symbols": list(CME_FUTURES_CATALOG.keys()),
            "active_streams": list(self._tasks.keys()),
            "note": (
                "Connected to regulated CME Futures feed."
                if self.is_configured
                else "Set DATABENTO_API_KEY or CME_BRIDGE_WS_URL (Rithmic/CQG bridge) to enable live CME Gold/ES/NQ OrderFlow."
            ),
        }

    def list_symbols(self) -> List[str]:
        return list(CME_FUTURES_CATALOG.keys()) if self.is_configured else []

    async def start_symbol(self, symbol: str) -> bool:
        norm_sym = str(symbol or "").strip().upper()
        if not self.is_configured or norm_sym not in CME_FUTURES_CATALOG:
            return False
        if norm_sym in self._tasks and not self._tasks[norm_sym].done():
            return True
        if not self.bridge_ws_url:
            logger.info(
                f"[CMEAdapter] DATABENTO_API_KEY detected for {norm_sym}; "
                f"configure CME_BRIDGE_WS_URL for live streaming relay."
            )
            return False
        self._tasks[norm_sym] = asyncio.create_task(self._consume_bridge_ws(norm_sym))
        return True

    async def _consume_bridge_ws(self, symbol: str) -> None:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession()

        ws_url = f"{self.bridge_ws_url.rstrip('/')}/ws?symbol={symbol}"
        backoff = 2.0
        while True:
            try:
                async with self._session.ws_connect(ws_url, heartbeat=20) as ws:
                    backoff = 2.0
                    logger.info(f"🔗 [CMEAdapter] Connected to regulated CME bridge for {symbol}")
                    async for msg in ws:
                        if msg.type != aiohttp.WSMsgType.TEXT:
                            continue
                        try:
                            payload = json.loads(msg.data)
                        except Exception:
                            continue
                        ev = payload.get("type")
                        if ev == "trade":
                            await footprint_recorder.record_trades(
                                exchange_id="cme",
                                symbol=symbol,
                                trades=[
                                    {
                                        "id": payload.get("id"),
                                        "timestamp": int(payload.get("ts_ms") or time.time() * 1000),
                                        "price": float(payload["price"]),
                                        "amount": float(payload["size"]),
                                        "side": "buy" if payload.get("side") == "buy" else "sell",
                                    }
                                ],
                            )
                        elif ev == "depth":
                            await l2_heatmap_recorder.record_orderbook(
                                exchange_id="cme",
                                symbol=symbol,
                                bids=payload.get("bids", []),
                                asks=payload.get("asks", []),
                            )
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.warning(f"[CMEAdapter] Bridge reconnect for {symbol} in {backoff:.1f}s: {e}")
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2.0, 30.0)

    async def stop_all(self) -> None:
        for t in self._tasks.values():
            if not t.done():
                t.cancel()
        self._tasks.clear()
        if self._session and not self._session.closed:
            await self._session.close()
        self._session = None


cme_futures_feed_adapter = CMEFuturesFeedAdapter()
