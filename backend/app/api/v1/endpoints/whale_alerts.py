import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import models
from app.api import deps
from app.models.whale_alert import WhaleAlert

logger = logging.getLogger(__name__)
router = APIRouter()

_LIVE_WHALE_CACHE: Dict[str, Any] = {"ts": 0.0, "items": []}
_LIVE_WHALE_TTL_SEC = 15.0
_LIVE_WHALE_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT"]


class WhaleAlertSchema(BaseModel):
    symbol: str
    volume: float
    price: float
    usd_value: float = 0.0
    side: str = "buy"
    timestamp: datetime
    exchange: str

    class Config:
        from_attributes = True


_LIVE_WHALE_BASE_MIN_USD = 10000.0


async def _fetch_live_binance_whale_trades(min_usd: float = 25000.0, limit: int = 10) -> List[Dict[str, Any]]:
    """
    Fetch real institutional-size prints from Binance Futures/Spot public aggTrades.
    Always caches trades >= $10,000 for 15s and applies caller's `min_usd` filter on read.
    """
    now_mono = time.monotonic()
    if _LIVE_WHALE_CACHE["items"] and (now_mono - _LIVE_WHALE_CACHE["ts"]) < _LIVE_WHALE_TTL_SEC:
        return [x for x in _LIVE_WHALE_CACHE["items"] if x["usd_value"] >= min_usd][:limit]

    async def _fetch_symbol(client: httpx.AsyncClient, sym: str) -> List[Dict[str, Any]]:
        results: List[Dict[str, Any]] = []
        try:
            resp = await client.get(
                "https://fapi.binance.com/fapi/v1/aggTrades",
                params={"symbol": sym, "limit": 120},
            )
            if resp.status_code != 200:
                resp = await client.get(
                    "https://api.binance.com/api/v3/aggTrades",
                    params={"symbol": sym, "limit": 120},
                )
            if resp.status_code != 200:
                return []

            rows = resp.json()
            if not isinstance(rows, list):
                return []

            base = sym[:-4] if sym.endswith("USDT") else sym
            formatted_sym = f"{base}/USDT"
            for row in rows:
                price = float(row.get("p") or 0.0)
                qty = float(row.get("q") or 0.0)
                usd_val = price * qty
                if usd_val < _LIVE_WHALE_BASE_MIN_USD:
                    continue
                ts_ms = int(row.get("T") or 0)
                dt = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc) if ts_ms > 0 else datetime.now(timezone.utc)
                # m == True means buyer is market maker -> aggressive market SELL
                side = "sell" if bool(row.get("m", False)) else "buy"
                results.append(
                    {
                        "symbol": formatted_sym,
                        "volume": round(qty, 4),
                        "price": price,
                        "usd_value": round(usd_val, 2),
                        "side": side,
                        "timestamp": dt,
                        "exchange": "binance",
                    }
                )
        except Exception as exc:
            logger.debug(f"[WhaleAlerts] Live fetch skipped for {sym}: {exc}")
        return results

    collected: List[Dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(4.5, connect=2.0),
            headers={"User-Agent": "CosmoQuantAI/1.0"},
        ) as client:
            batches = await asyncio.gather(*[_fetch_symbol(client, s) for s in _LIVE_WHALE_SYMBOLS])
            for batch in batches:
                collected.extend(batch)
    except Exception as exc:
        logger.debug(f"[WhaleAlerts] Live tape batch error: {exc}")

    # Sort newest + largest first
    collected.sort(key=lambda x: (x["timestamp"], x["usd_value"]), reverse=True)
    if collected:
        _LIVE_WHALE_CACHE["items"] = collected[:60]
        _LIVE_WHALE_CACHE["ts"] = now_mono
        return [x for x in collected if x["usd_value"] >= min_usd][:limit]

    return [x for x in _LIVE_WHALE_CACHE["items"] if x["usd_value"] >= min_usd][:limit]


@router.get("/recent", response_model=List[WhaleAlertSchema])
async def get_recent_alerts(
    db: Session = Depends(deps.get_db),
    limit: int = Query(10, ge=1, le=30),
    min_usd: float = Query(25000.0, ge=5000.0),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Get recent institutional whale prints.
    Checks fresh persisted DB alerts first; seamlessly streams live Binance institutional prints
    when DB has no recent records so the Whale Tape is always 100% live.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=30)
    db_alerts = (
        db.query(WhaleAlert)
        .filter(WhaleAlert.timestamp >= cutoff)
        .order_by(WhaleAlert.timestamp.desc())
        .limit(limit)
        .all()
    )

    if db_alerts:
        return [
            WhaleAlertSchema(
                symbol=a.symbol,
                volume=float(a.volume or 0.0),
                price=float(a.price or 0.0),
                usd_value=round(float(a.volume or 0.0) * float(a.price or 0.0), 2),
                side="buy",
                timestamp=a.timestamp,
                exchange=a.exchange or "binance",
            )
            for a in db_alerts
        ]

    live_trades = await _fetch_live_binance_whale_trades(min_usd=min_usd, limit=limit)
    return [WhaleAlertSchema(**item) for item in live_trades]


class ThresholdUpdate(BaseModel):
    amount_usd: float


@router.post("/threshold")
def set_whale_threshold(
    data: ThresholdUpdate,
    current_user: models.User = Depends(deps.get_current_active_superuser),
):
    """
    Set the minimum USD threshold for whale alerts (Owner/Superuser only).
    """
    from app.services.chain_service import ChainService

    success = ChainService.set_whale_threshold(data.amount_usd)
    return {"success": success, "threshold": data.amount_usd}


@router.get("/threshold")
def get_whale_threshold(current_user: models.User = Depends(deps.get_current_user)):
    """
    Get the current whale alert threshold in USD.
    """
    from app.services.chain_service import ChainService

    val = ChainService.get_whale_threshold()
    return {"threshold": val}
