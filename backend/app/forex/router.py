"""
Dedicated Multi-Tenant Forex SaaS API Router (/api/v1/forex/*).
Supports Exness Trader API v1.0.2 (Ed25519 + WebSocket) & OANDA v20 + Paper Mode.
"""

import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app import models as app_models
from app.api import deps
from app.api.deps import get_db
from app.core.quotas import check_bot_quota
from app.core.security import encrypt_key
from app.core.ws_auth import authenticate_websocket
from app.forex import models, schemas
from app.forex.services.base_broker import price_diff_to_pips, to_canonical_pair
from app.forex.services.broker_factory import ForexBrokerFactory, PaperForexBroker
from app.forex.services.engine import forex_engine
from app.forex.services.exness_adapter import (
    ExnessTraderAdapter,
    normalize_exness_base_url,
    validate_custom_base_url,
)
from app.forex.services.footprint_engine import (
    build_footprint_snapshot,
    forex_candle_cache,
    forex_footprint_store,
    get_sub_timeframe,
)
from app.forex.services.news import forex_news_service
from app.forex.services.oanda_adapter import OandaV20Adapter
from app.forex.services.quant import (
    STRENGTH_BASKET_PAIRS,
    assemble_broker_deals_to_trades,
    build_cross_pair_smt_snapshot,
    build_execution_analytics_snapshot,
    build_execution_overlay_snapshot,
    build_hawkes_iceberg_snapshot,
    build_liquidity_heatmap_snapshot,
    build_regime_cone_snapshot,
    build_session_vwap_snapshot,
    build_toxicity_vpin_snapshot,
    forex_hawkes_store,
    forex_toxicity_store,
    resolve_smt_peer,
)
from app.forex.services.ws_manager import forex_ws_manager

router = APIRouter()
logger = logging.getLogger(__name__)

# Lightweight 30s per-account (deals, open_positions) cache so switching chart timeframes/pairs
# causes zero redundant Exness `/v1/history/accounts/{id}/deals` or snapshot REST calls.
_BROKER_DEALS_CACHE: Dict[
    Tuple[int, str, int, int], Tuple[float, List[Dict[str, Any]], List[Dict[str, Any]]]
] = {}
_BROKER_DEALS_TTL_SEC = 30.0


def _mask_secret(raw: str) -> str:
    s = str(raw or "").strip()
    if len(s) <= 8:
        return "****"
    return f"{s[:4]}...{s[-4:]}"


def _serialize_broker(acct: models.ForexBrokerAccount) -> Dict[str, Any]:
    from app.core.security import decrypt_key
    try:
        plain_key = decrypt_key(acct.api_key_encrypted)
    except Exception:
        plain_key = ""
    return {
        "id": acct.id,
        "name": acct.name,
        "broker": acct.broker,
        "environment": acct.environment,
        "account_id": acct.account_id,
        "masked_api_key": _mask_secret(plain_key),
        "base_url": (
            normalize_exness_base_url(acct.base_url)
            if str(acct.broker or "").lower() == "exness" and acct.base_url
            else acct.base_url
        ),
        "is_default": acct.is_default,
        "is_active": acct.is_active,
        "last_status": acct.last_status,
        "last_error": acct.last_error,
        "created_at": acct.created_at,
    }


def _get_owned_forex_bot(db: Session, bot_id: int, current_user: app_models.User) -> models.ForexBot:
    q = db.query(models.ForexBot).filter(models.ForexBot.id == bot_id)
    if not current_user.is_superuser:
        q = q.filter(models.ForexBot.owner_id == current_user.id)
    bot = q.first()
    if not bot:
        raise HTTPException(status_code=404, detail="Forex bot not found")
    return bot


def _get_owned_broker_account(
    db: Session,
    account_row_id: int,
    current_user: app_models.User,
) -> models.ForexBrokerAccount:
    q = db.query(models.ForexBrokerAccount).filter(models.ForexBrokerAccount.id == account_row_id)
    if not current_user.is_superuser:
        q = q.filter(models.ForexBrokerAccount.owner_id == current_user.id)
    row = q.first()
    if not row:
        raise HTTPException(status_code=404, detail="Forex broker account not found")
    return row


# ------------------------------------------------------------------
# WebSocket Live Ticks & Broker Events
# ------------------------------------------------------------------
@router.websocket("/ws/market-data")
async def websocket_endpoint(
    websocket: WebSocket,
    broker: str = "exness",
    broker_account_id: Optional[int] = Query(None),
    symbol: Optional[str] = Query("EUR/USD"),
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    user = await authenticate_websocket(websocket, db, query_token=token)
    if not user:
        return
    channel_key = await forex_ws_manager.connect(
        websocket=websocket,
        broker=broker,
        user_id=user.id,
        broker_account_id=broker_account_id,
        symbol=symbol,
    )
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        forex_ws_manager.disconnect(websocket, channel_key)


# ------------------------------------------------------------------
# Broker Vault Endpoints (Exness Trader API + OANDA v20)
# ------------------------------------------------------------------
@router.get("/brokers", response_model=List[schemas.ForexBrokerResponse])
def list_broker_accounts(
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    rows = (
        db.query(models.ForexBrokerAccount)
        .filter(models.ForexBrokerAccount.owner_id == current_user.id)
        .order_by(models.ForexBrokerAccount.is_default.desc(), models.ForexBrokerAccount.id.desc())
        .all()
    )
    return [_serialize_broker(r) for r in rows]


@router.post("/brokers/test")
async def test_broker_connection(
    payload: schemas.ForexBrokerTestRequest,
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    broker = payload.broker.strip().lower()
    try:
        try:
            validated_base_url = validate_custom_base_url(payload.base_url, broker=broker)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

        if broker == "exness":
            if not payload.private_key or not payload.private_key.strip():
                raise HTTPException(
                    status_code=400,
                    detail="Exness requires your Ed25519 Private Key alongside API Key & Account ID.",
                )
            adapter = ExnessTraderAdapter(
                account_id=payload.account_id,
                api_key=payload.api_key,
                private_key=payload.private_key,
                environment=payload.environment,
                base_url=validated_base_url,
            )
        elif broker == "oanda":
            adapter = OandaV20Adapter(
                account_id=payload.account_id,
                api_key=payload.api_key,
                environment=payload.environment,
                base_url=validated_base_url,
            )
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported broker: {payload.broker}")

        info = await adapter.test_connection()
        return {
            "ok": True,
            "broker": info.broker,
            "account_id": info.account_id,
            "environment": info.environment,
            "currency": info.currency,
            "balance": info.balance,
            "equity": info.equity,
            "leverage": info.leverage,
            "trade_mode": info.trade_mode,
            "account_status": info.account_status,
        }
    except HTTPException:
        raise
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}


@router.post("/brokers", response_model=schemas.ForexBrokerResponse)
def save_broker_account(
    payload: schemas.ForexBrokerCreateRequest,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    broker = payload.broker.strip().lower()
    if broker not in ("exness", "oanda"):
        raise HTTPException(status_code=400, detail="Broker must be 'exness' or 'oanda'.")
    if broker == "exness" and not (payload.private_key and payload.private_key.strip()):
        raise HTTPException(status_code=400, detail="Exness Ed25519 private key is required.")
    try:
        validated_base_url = validate_custom_base_url(payload.base_url, broker=broker)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))

    if payload.is_default:
        db.query(models.ForexBrokerAccount).filter(
            models.ForexBrokerAccount.owner_id == current_user.id,
            models.ForexBrokerAccount.broker == broker,
        ).update({"is_default": False})

    row = models.ForexBrokerAccount(
        owner_id=current_user.id,
        name=payload.name.strip(),
        broker=broker,
        environment=payload.environment.strip().lower(),
        account_id=payload.account_id.strip(),
        api_key_encrypted=encrypt_key(payload.api_key.strip()),
        secret_or_private_key_encrypted=(
            encrypt_key(payload.private_key.strip()) if payload.private_key else None
        ),
        base_url=validated_base_url,
        is_default=payload.is_default,
        is_active=True,
        last_status="connected",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    if broker == "exness":
        try:
            from app.services.oanda_streamer import oanda_streamer
            oanda_streamer.refresh_credentials()
        except Exception:
            pass
    return _serialize_broker(row)


@router.patch("/brokers/{account_row_id}/default", response_model=schemas.ForexBrokerResponse)
def set_default_broker_account(
    account_row_id: int,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    row = _get_owned_broker_account(db, account_row_id, current_user)
    db.query(models.ForexBrokerAccount).filter(
        models.ForexBrokerAccount.owner_id == row.owner_id,
        models.ForexBrokerAccount.broker == row.broker,
    ).update({"is_default": False})
    row.is_default = True
    db.commit()
    db.refresh(row)
    if str(row.broker or "").lower() == "exness":
        try:
            from app.services.oanda_streamer import oanda_streamer
            oanda_streamer.refresh_credentials()
        except Exception:
            pass
    return _serialize_broker(row)


@router.delete("/brokers/{account_row_id}")
def delete_broker_account(
    account_row_id: int,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    row = _get_owned_broker_account(db, account_row_id, current_user)
    was_exness = str(row.broker or "").lower() == "exness"
    db.delete(row)
    db.commit()
    if was_exness:
        try:
            from app.services.oanda_streamer import oanda_streamer
            oanda_streamer.refresh_credentials()
        except Exception:
            pass
    return {"message": "Broker account removed."}


# ------------------------------------------------------------------
# Forex Dashboard Metrics
# ------------------------------------------------------------------
@router.get("/dashboard", response_model=schemas.DashboardMetricsResponse)
async def get_dashboard_metrics(
    broker: Optional[str] = Query(None),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    q = db.query(models.ForexBot)
    if not current_user.is_superuser:
        q = q.filter(models.ForexBot.owner_id == current_user.id)
    active_bots = q.filter(models.ForexBot.status == "active").count()
    total_bots = q.count()

    connected_brokers = (
        db.query(models.ForexBrokerAccount)
        .filter(
            models.ForexBrokerAccount.owner_id == current_user.id,
            models.ForexBrokerAccount.is_active.is_(True),
        )
        .order_by(models.ForexBrokerAccount.is_default.desc(), models.ForexBrokerAccount.id.desc())
        .all()
    )

    resolved_broker = broker
    resolved_acct_id = broker_account_id
    if not resolved_broker and connected_brokers:
        resolved_broker = connected_brokers[0].broker
        if not resolved_acct_id:
            resolved_acct_id = connected_brokers[0].id
    resolved_broker = (resolved_broker or "exness").lower()

    open_trades = (
        db.query(models.ForexTrade)
        .filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.status == "OPEN",
        )
        .all()
    )
    floating_pnl = sum(t.pnl or 0.0 for t in open_trades)
    floating_pips = sum(t.pips_gained or 0.0 for t in open_trades)
    swap_fees = sum(t.swap_fee or 0.0 for t in open_trades)

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=resolved_broker,
        broker_account_id=resolved_acct_id,
        allow_paper_fallback=True,
    )
    try:
        acct_info = await adapter.get_account_info()
    except Exception:
        acct_info = await PaperForexBroker(resolved_broker).get_account_info()

    if acct_info.is_simulated:
        closed_paper = (
            db.query(models.ForexTrade)
            .filter(
                models.ForexTrade.owner_id == current_user.id,
                models.ForexTrade.is_paper.is_(True),
                models.ForexTrade.status == "CLOSED",
            )
            .all()
        )
        realized = sum(t.pnl or 0.0 for t in closed_paper)
        floating_pnl = 0.0
        floating_pips = 0.0
        used_margin = 0.0
        for t in open_trades:
            if not t.is_paper:
                continue
            tick = forex_ws_manager.get_cached_tick(resolved_broker, t.pair)
            cur_px = (tick.bid if t.side == "BUY" else tick.ask) if tick else t.entry_price
            diff = (cur_px - t.entry_price) if t.side == "BUY" else (t.entry_price - cur_px)
            pips = price_diff_to_pips(t.pair, diff)
            floating_pips += pips
            floating_pnl += round(pips * (t.lot_size * 10.0), 2)
            used_margin += round((t.lot_size * 100000.0) / max(1, acct_info.leverage), 2)
        acct_info.balance = round(10000.0 + realized, 2)
        acct_info.equity = round(acct_info.balance + floating_pnl, 2)
        acct_info.used_margin = round(used_margin, 2)
        acct_info.free_margin = round(max(0.0, acct_info.equity - used_margin), 2)
        acct_info.margin_level_percent = (
            round(acct_info.equity / used_margin * 100.0, 2) if used_margin > 0 else 0.0
        )

    return {
        "floating_pnl": round(floating_pnl + float(acct_info.extra.get("unrealized_pl", 0.0) or 0.0), 2),
        "floating_pips": round(floating_pips, 1),
        "margin_level_percent": acct_info.margin_level_percent,
        "free_margin": acct_info.free_margin,
        "balance": acct_info.balance,
        "equity": acct_info.equity,
        "daily_swap_fees": round(swap_fees, 2),
        "active_bots_count": active_bots,
        "total_bots_count": total_bots,
        "connected_brokers_count": len(connected_brokers),
        "active_broker": acct_info.broker,
        "is_simulated": acct_info.is_simulated,
    }


# ------------------------------------------------------------------
# Forex Terminal Market Data & Snapshot Endpoints
# ------------------------------------------------------------------
@router.get("/terminal/instruments")
async def get_terminal_instruments(
    broker: str = Query("exness"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    try:
        instruments = await adapter.get_instruments()
        if not instruments:
            instruments = await PaperForexBroker(broker).get_instruments()
    except Exception:
        instruments = await PaperForexBroker(broker).get_instruments()
    return {"broker": adapter.broker_name, "instruments": instruments}


@router.get("/terminal/conditions")
async def get_terminal_instrument_conditions(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    try:
        spec = await adapter.get_instrument_spec(symbol)
    except Exception:
        spec = await PaperForexBroker(broker).get_instrument_spec(symbol)
    return spec.__dict__


@router.get("/terminal/candles")
async def get_terminal_candles(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(250, ge=10, le=1000),
    before: Optional[int] = Query(None),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    feed_source = "paper_live_feed" if is_sim else f"{broker.lower()}_live"
    live_scope = f"u:{current_user.id}:a:{broker_account_id or 0}"
    live_cache_k = forex_candle_cache.make_key(broker, live_scope, symbol, timeframe)

    # Reuse fresh (<=4s) live broker candles to protect Exness 2 req/s rate limits on rapid switches/resyncs
    if not before and not is_sim:
        fresh_live = forex_candle_cache.get(live_cache_k, ttl_sec=4.0, min_count=limit)
        if fresh_live is not None and not fresh_live[0]:
            cached_bars = fresh_live[1][-limit:]
            return {
                "broker": broker.lower(),
                "symbol": to_canonical_pair(symbol),
                "timeframe": timeframe,
                "is_simulated": False,
                "feed_source": feed_source,
                "candles": [c.__dict__ for c in cached_bars],
            }

    try:
        candles = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit, before_sec=before)
        # During historical scroll pagination (`before` is set), an empty list simply means
        # the earliest available bar has been reached — never stitch synthetic fallback bars onto real history.
        if not candles and not before:
            raise ValueError("Empty candle response")
    except Exception as e:
        if before:
            logger.debug(f"Historical candle pagination ended for {broker}:{symbol} before={before} ({e})")
            candles = []
        else:
            # Prefer recent cached live broker candles over switching to Yahoo GC=F futures on a transient 429/glitch
            stale_live = (
                forex_candle_cache.get(live_cache_k, ttl_sec=120.0, min_count=min(limit, 25))
                if not is_sim
                else None
            )
            if stale_live is not None and not stale_live[0]:
                logger.warning(
                    f"Live broker candles transient error for {broker}:{symbol} ({timeframe}); serving cached live bars: {e}"
                )
                candles = stale_live[1][-limit:]
            else:
                if not is_sim:
                    logger.warning(f"Live broker candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}")
                else:
                    logger.debug(f"Falling back to public/simulated candles for {broker}:{symbol} ({e})")
                candles = await PaperForexBroker(broker).get_candles(
                    symbol=symbol, timeframe=timeframe, limit=limit, before_sec=before
                )
                is_sim = True
                feed_source = "paper_live_feed"

    from app.forex.services.public_market_feed import PublicForexFeed

    candles = PublicForexFeed.sanitize_candles(candles)
    if candles and not before:
        tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
        cache_k = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
        forex_candle_cache.put(cache_k, candles, is_simulated=is_sim, requested_limit=limit)

    return {
        "broker": broker.lower(),
        "symbol": to_canonical_pair(symbol),
        "timeframe": timeframe,
        "is_simulated": is_sim,
        "feed_source": feed_source,
        "candles": [c.__dict__ for c in candles],
    }


@router.get("/terminal/footprint", response_model=schemas.ForexFootprintResponse)
async def get_terminal_footprint(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(160, ge=15, le=300),
    step_multiplier: float = Query(1.0, ge=0.25, le=10.0),
    imbalance_ratio: float = Query(3.0, ge=1.5, le=10.0),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Quantitative FX Tick-Footprint endpoint (ATAS / Quantower L1 Tick-Flow Standard).
    Combines live broker L1 ticks from ForexLiveFootprintStore with finer sub-candle
    deterministic intra-bar profiles, using bounded multi-tenant caching & parallel upstream fetches.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    active_adapter = adapter
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"

    main_cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached_main = forex_candle_cache.get(main_cache_key, ttl_sec=8.0, min_count=limit)

    sub_info = get_sub_timeframe(timeframe)
    # Public Yahoo feed does not support sub-minute (15s) intervals; skip redundant 1m fallback fetch
    effective_sub_info = None if (is_sim and sub_info and sub_info[0].endswith("s")) else sub_info
    cached_sub = None
    sub_cache_key = ""
    sub_tf = ""
    sub_limit = 0
    if effective_sub_info:
        sub_tf, factor = effective_sub_info
        sub_limit = min(400, max(60, min(limit, 36) * factor))
        sub_cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, sub_tf)
        cached_sub = forex_candle_cache.get(sub_cache_key, ttl_sec=18.0, min_count=min(sub_limit, 40))

    async def _fetch_main():
        nonlocal is_sim, active_adapter
        try:
            res = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not res:
                raise ValueError("Empty candle response")
            return PublicForexFeed.sanitize_candles(res)
        except Exception as e:
            if not is_sim:
                logger.warning(f"Live broker footprint candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}")
            else:
                logger.debug(f"Footprint candle fallback for {broker}:{symbol} ({e})")
            active_adapter = PaperForexBroker(broker)
            is_sim = True
            res = await active_adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            return PublicForexFeed.sanitize_candles(res)

    async def _fetch_sub():
        if not effective_sub_info:
            return None
        sub_adapter = PaperForexBroker(broker) if is_sim else active_adapter
        if is_sim and sub_tf.endswith("s"):
            return None
        try:
            res = await asyncio.wait_for(
                sub_adapter.get_candles(symbol=symbol, timeframe=sub_tf, limit=sub_limit),
                timeout=2.5,
            )
            return PublicForexFeed.sanitize_candles(res) if res else None
        except Exception as e:
            logger.debug(f"Sub-candle footprint fetch skipped for {broker}:{symbol} ({sub_tf}): {e}")
            return None

    if cached_main is not None and (cached_sub is not None or not effective_sub_info):
        is_sim, candles = cached_main
        sub_candles = cached_sub[1] if cached_sub is not None else None
    elif cached_main is not None:
        is_sim, candles = cached_main
        sub_candles = await _fetch_sub()
        if sub_candles and sub_cache_key:
            forex_candle_cache.put(sub_cache_key, sub_candles, is_simulated=is_sim, requested_limit=sub_limit)
    elif cached_sub is not None or not effective_sub_info:
        candles = await _fetch_main()
        sub_candles = cached_sub[1] if cached_sub is not None else None
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )
    else:
        # Parallel fetch cuts initial footprint latency by ~50%
        candles, sub_candles = await asyncio.gather(_fetch_main(), _fetch_sub())
        final_scope = "public" if is_sim else tenant_scope
        if candles:
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )
        if sub_candles and sub_tf:
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, sub_tf),
                sub_candles,
                is_simulated=is_sim,
                requested_limit=sub_limit,
            )

    return build_footprint_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        sub_candles=sub_candles,
        step_multiplier=step_multiplier,
        imbalance_ratio=imbalance_ratio,
        is_simulated=is_sim,
        live_store=forex_footprint_store,
    )


@router.get("/terminal/session-vwap", response_model=schemas.ForexSessionVwapResponse)
async def get_terminal_session_vwap(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(450, ge=30, le=1000),
    anchor_mode: str = Query("session"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Institutional Multi-Session VWAP, ±1σ/±2σ Bands, Initial Balance (IB),
    and Session Liquidity Sweep endpoint. Reuses `forex_candle_cache` so toggling or
    changing anchor modes incurs zero extra Exness REST requests.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=12.0, min_count=min(limit, 250))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker session-vwap candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    return build_session_vwap_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        anchor_mode=anchor_mode,
        is_simulated=is_sim,
    )


@router.get("/terminal/execution-overlay", response_model=schemas.ForexExecutionOverlayResponse)
async def get_terminal_execution_overlay(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(300, ge=30, le=1000),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Exness Execution Intelligence Overlay (Module #2):
    HMR Leverage Cap Windows + Macro News Shock Envelopes + 21:00-22:00 UTC Rollover & 3x Swap Carry.
    Reuses cached candles, cached WS HMR periods, cached news feed, and cached instrument conditions.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=20.0, min_count=min(limit, 120))

    async def _get_spec():
        try:
            return await asyncio.wait_for(adapter.get_instrument_spec(symbol), timeout=3.0)
        except Exception:
            try:
                return await PaperForexBroker(broker).get_instrument_spec(symbol)
            except Exception:
                return None

    async def _get_candles():
        if cached is not None:
            return cached[1][-limit:]
        try:
            raw = await asyncio.wait_for(
                adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit),
                timeout=4.0,
            )
            return PublicForexFeed.sanitize_candles(raw) if raw else []
        except Exception:
            raw = await PaperForexBroker(broker).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            return PublicForexFeed.sanitize_candles(raw)

    candles, news_events, spec = await asyncio.gather(
        _get_candles(),
        forex_news_service.fetch_news_feed(),
        _get_spec(),
    )

    effective_acct_id = broker_account_id
    if effective_acct_id is None and not is_sim:
        default_acct = (
            db.query(models.ForexBrokerAccount)
            .filter(
                models.ForexBrokerAccount.owner_id == current_user.id,
                models.ForexBrokerAccount.broker == broker.lower(),
                models.ForexBrokerAccount.is_active.is_(True),
            )
            .order_by(models.ForexBrokerAccount.is_default.desc(), models.ForexBrokerAccount.id.desc())
            .first()
        )
        if default_acct:
            effective_acct_id = default_acct.id

    hmr_periods = forex_ws_manager.get_hmr_periods(effective_acct_id)
    cached_tick = forex_ws_manager.get_cached_tick(broker, symbol)
    live_spread = cached_tick.spread_pips if cached_tick else None

    # Resolve live quote-currency -> USD conversion rate from cached WS ticks for cross-pair swap accuracy
    quote_usd_rate: Optional[float] = None
    canon = to_canonical_pair(symbol)
    if "/" in canon:
        _, q_ccy = canon.split("/", 1)
        if q_ccy != "USD":
            direct = forex_ws_manager.get_cached_tick(broker, f"{q_ccy}/USD")
            inverse = forex_ws_manager.get_cached_tick(broker, f"USD/{q_ccy}")
            if direct and direct.mid > 0:
                quote_usd_rate = direct.mid
            elif inverse and inverse.mid > 0:
                quote_usd_rate = 1.0 / inverse.mid

    return build_execution_overlay_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        hmr_periods=hmr_periods,
        news_events=news_events,
        instrument_spec=spec,
        live_spread_pips=live_spread,
        quote_usd_rate=quote_usd_rate,
        is_simulated=is_sim,
    )


@router.get("/terminal/regime-cone", response_model=schemas.ForexRegimeConeResponse)
async def get_terminal_regime_cone(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(450, ge=40, le=1000),
    horizon_bars: int = Query(16, ge=4, le=48),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Volatility Regime Classifier (Hurst Exponent + Yang-Zhang Expected Move Cone + ADR Exhaustion).
    Reuses `forex_candle_cache` so toggling or switching horizon incurs zero extra Exness REST calls.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=12.0, min_count=min(limit, 200))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker regime-cone candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    return build_regime_cone_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        horizon_bars=horizon_bars,
        is_simulated=is_sim,
    )


@router.get("/terminal/toxicity-vpin", response_model=schemas.ForexToxicityVpinResponse)
async def get_terminal_toxicity_vpin(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(250, ge=40, le=600),
    bucket_size: int = Query(50, ge=10, le=200),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Spread-Toxicity, VPIN & LP Quote-Skew Radar ("Liquidity Vacuum") — Module #4.
    Powered by live L1 ticks from `forex_toxicity_store` + cached OHLC bars in `forex_candle_cache`
    so live refreshes and bucket switches incur zero extra Exness REST load.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=15.0, min_count=min(limit, 150))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker toxicity-vpin candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    live_tick = forex_ws_manager.get_cached_tick(broker.lower(), symbol)
    return build_toxicity_vpin_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        bucket_size=bucket_size,
        live_store=forex_toxicity_store,
        live_tick=live_tick,
        is_simulated=is_sim,
    )


@router.get("/terminal/hawkes-iceberg", response_model=schemas.ForexHawkesIcebergResponse)
async def get_terminal_hawkes_iceberg(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(250, ge=40, le=600),
    sensitivity: str = Query("balanced"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Hawkes Tick-Intensity & Hidden Iceberg Detector (Kyle's Lambda Proxy) — Module #5.
    Powered by live L1 tick inter-arrivals in `forex_hawkes_store` + cached OHLC bars in
    `forex_candle_cache` with zero extra Exness REST load.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=15.0, min_count=min(limit, 150))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker hawkes-iceberg candles failed for {broker}:{symbol} ({timeframe}), falling back to public feed: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    # Zero-REST sub-candle enrichment: reuse already-cached finer bars (15s/1m/5m) if present in cache
    sub_candles = None
    sub_info = get_sub_timeframe(timeframe)
    if sub_info:
        sub_tf, _ = sub_info
        final_scope = "public" if is_sim else tenant_scope
        sub_cached = forex_candle_cache.get(
            forex_candle_cache.make_key(broker, final_scope, symbol, sub_tf),
            ttl_sec=60.0,
            min_count=20,
        )
        if sub_cached is not None:
            _, sub_candles = sub_cached

    return build_hawkes_iceberg_snapshot(
        broker=broker.lower(),
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        sub_candles=sub_candles,
        sensitivity=sensitivity,
        live_store=forex_hawkes_store,
        is_simulated=is_sim,
    )


@router.get("/terminal/cross-pair-smt", response_model=schemas.ForexCrossPairSmtResponse)
async def get_terminal_cross_pair_smt(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(180, ge=40, le=450),
    pivot_len: int = Query(3, ge=2, le=5),
    peer_symbol: Optional[str] = Query(None),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Auto SMT Divergence, Triangular Synthetic Fair-Value & 8-Currency Strength Matrix (Module #6).
    Reuses `forex_candle_cache`, `forex_ws_manager` multi-pair tick cache, and cached public basket
    candles to avoid multiplying Exness REST API load.
    """
    from app.forex.services.public_market_feed import PublicForexFeed, public_forex_feed

    broker_l = broker.lower()
    canon_sym = to_canonical_pair(symbol)
    resolved_peer, _ = resolve_smt_peer(canon_sym, peer_override=peer_symbol)

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker_l,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"

    async def _get_pair_candles(target_sym: str, use_live_broker: bool, target_limit: int) -> List[Any]:
        ck = forex_candle_cache.make_key(broker_l, tenant_scope if use_live_broker else "public", target_sym, timeframe)
        cached_pair = forex_candle_cache.get(ck, ttl_sec=25.0, min_count=min(target_limit, 40))
        if cached_pair is not None:
            return cached_pair[1][-target_limit:]
        # Also check public scope cache before hitting network
        pub_ck = forex_candle_cache.make_key(broker_l, "public", target_sym, timeframe)
        pub_cached = forex_candle_cache.get(pub_ck, ttl_sec=45.0, min_count=min(target_limit, 40))
        if pub_cached is not None and not use_live_broker:
            return pub_cached[1][-target_limit:]
        try:
            if use_live_broker and not is_sim:
                raw_bars = await asyncio.wait_for(
                    adapter.get_candles(symbol=target_sym, timeframe=timeframe, limit=target_limit),
                    timeout=5.0,
                )
            else:
                raw_bars = await asyncio.wait_for(
                    public_forex_feed.get_candles(symbol=target_sym, timeframe=timeframe, limit=target_limit),
                    timeout=5.0,
                )
            bars = PublicForexFeed.sanitize_candles(raw_bars or [])
            if bars:
                scope_store = tenant_scope if (use_live_broker and not is_sim) else "public"
                forex_candle_cache.put(
                    forex_candle_cache.make_key(broker_l, scope_store, target_sym, timeframe),
                    bars,
                    is_simulated=(not use_live_broker or is_sim),
                    requested_limit=target_limit,
                )
                return bars[-target_limit:]
        except Exception:
            pass
        try:
            fallback_raw = await asyncio.wait_for(
                PaperForexBroker(broker_l).get_candles(symbol=target_sym, timeframe=timeframe, limit=target_limit),
                timeout=4.0,
            )
            return PublicForexFeed.sanitize_candles(fallback_raw or [])[-target_limit:]
        except Exception:
            return []

    # Primary & SMT Peer use broker cache/feed; G8 strength basket uses cached public feed in parallel (zero Exness REST spam!)
    basket_needed = [p for p in STRENGTH_BASKET_PAIRS if p not in (canon_sym, resolved_peer)]
    primary_task = _get_pair_candles(canon_sym, use_live_broker=True, target_limit=limit)
    peer_task = _get_pair_candles(resolved_peer, use_live_broker=True, target_limit=limit)
    basket_tasks = [_get_pair_candles(p, use_live_broker=False, target_limit=60) for p in basket_needed]

    all_results = await asyncio.gather(primary_task, peer_task, *basket_tasks, return_exceptions=True)
    primary_candles = all_results[0] if not isinstance(all_results[0], Exception) else []
    peer_candles = all_results[1] if not isinstance(all_results[1], Exception) else []

    candles_by_symbol: Dict[str, List[Any]] = {}
    if primary_candles:
        candles_by_symbol[canon_sym] = primary_candles
    if peer_candles:
        candles_by_symbol[resolved_peer] = peer_candles
    for sym_p, res_p in zip(basket_needed, all_results[2:]):
        if not isinstance(res_p, Exception) and res_p:
            candles_by_symbol[sym_p] = res_p

    live_ticks = forex_ws_manager.get_all_cached_ticks(broker_l)

    return build_cross_pair_smt_snapshot(
        broker=broker_l,
        symbol=canon_sym,
        timeframe=timeframe,
        primary_candles=primary_candles,
        peer_candles=peer_candles,
        peer_symbol_override=peer_symbol,
        live_ticks=live_ticks,
        candles_by_symbol=candles_by_symbol,
        pivot_len=pivot_len,
        is_simulated=is_sim,
    )


@router.get("/terminal/liquidity-heatmap", response_model=schemas.ForexLiquidityHeatmapResponse)
async def get_terminal_liquidity_heatmap(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(300, ge=40, le=600),
    num_bands: int = Query(56, ge=24, le=96),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Bookmap-Style FX) — Module #7.
    Zero extra Exness REST load: reuses `forex_candle_cache` (plus any cached HTF bars for
    multi-timeframe EQH/EQL confluence) and live cached WS spot price.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    broker_l = broker.lower()
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker_l,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker_l, tenant_scope, symbol, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=15.0, min_count=min(limit, 180))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker liquidity-heatmap candles failed for {broker_l}:{symbol} ({timeframe}), falling back: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker_l).get_candles(symbol=symbol, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker_l, final_scope, symbol, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    # Optional zero-REST HTF confluence if 1h/4h bars are already cached
    htf_map = {"1m": "15m", "5m": "1h", "15m": "1h", "30m": "4h", "1h": "4h"}
    htf_tf = htf_map.get(timeframe)
    htf_candles = None
    if htf_tf:
        final_scope = "public" if is_sim else tenant_scope
        htf_cached = forex_candle_cache.get(
            forex_candle_cache.make_key(broker_l, final_scope, symbol, htf_tf),
            ttl_sec=120.0,
            min_count=20,
        )
        if htf_cached is not None:
            _, htf_candles = htf_cached

    live_tick = forex_ws_manager.get_cached_tick(broker_l, symbol)
    spot_ov = live_tick.mid if (live_tick and live_tick.mid > 0) else None

    return build_liquidity_heatmap_snapshot(
        broker=broker_l,
        symbol=symbol,
        timeframe=timeframe,
        candles=candles,
        htf_candles=htf_candles,
        spot_override=spot_ov,
        num_bands=num_bands,
        is_simulated=is_sim,
    )


@router.get("/terminal/execution-analytics", response_model=schemas.ForexExecutionAnalyticsResponse)
async def get_terminal_execution_analytics(
    broker: str = Query("exness"),
    symbol: str = Query("EUR/USD"),
    timeframe: str = Query("15m"),
    limit: int = Query(300, ge=60, le=600),
    lookback_days: int = Query(14, ge=1, le=90),
    include_paper: bool = Query(True),
    force_refresh: bool = Query(False),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Modular Live Account Execution Overlay (MFE / MAE & Slippage Quant Analyzer) — Module #8.
    Assembles Exness `/v1/history/accounts/{id}/deals` (30s TTL cached) + open positions +
    DB `ForexTrade` records onto cached OHLC candles to compute exact MFE/MAE excursion
    brackets, fill slippage, cost drag, and quantitative SL/TP optimization insights.
    """
    from app.forex.services.public_market_feed import PublicForexFeed

    broker_l = (broker or "exness").strip().lower()
    canon_sym = to_canonical_pair(symbol)
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker_l,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    is_sim = isinstance(adapter, PaperForexBroker)
    tenant_scope = "public" if is_sim else f"u:{current_user.id}:a:{broker_account_id or 0}"
    cache_key = forex_candle_cache.make_key(broker_l, tenant_scope, canon_sym, timeframe)
    cached = forex_candle_cache.get(cache_key, ttl_sec=15.0, min_count=min(limit, 180))

    if cached is not None:
        is_sim, candles = cached
        candles = candles[-limit:]
    else:
        try:
            raw = await adapter.get_candles(symbol=canon_sym, timeframe=timeframe, limit=limit)
            if not raw:
                raise ValueError("Empty candle response")
            candles = PublicForexFeed.sanitize_candles(raw)
        except Exception as e:
            if not is_sim:
                logger.warning(
                    f"Live broker execution-analytics candles failed for {broker_l}:{canon_sym} ({timeframe}), falling back: {e}"
                )
            is_sim = True
            raw = await PaperForexBroker(broker_l).get_candles(symbol=canon_sym, timeframe=timeframe, limit=limit)
            candles = PublicForexFeed.sanitize_candles(raw)
        if candles:
            final_scope = "public" if is_sim else tenant_scope
            forex_candle_cache.put(
                forex_candle_cache.make_key(broker_l, final_scope, canon_sym, timeframe),
                candles,
                is_simulated=is_sim,
                requested_limit=limit,
            )

    # 1. Fetch broker deal history + open positions (30s per-account TTL cache; zero extra Exness calls on TF/pair switches)
    broker_deals: List[Dict[str, Any]] = []
    open_positions: List[Dict[str, Any]] = []
    if not isinstance(adapter, PaperForexBroker):
        deals_cache_key = (current_user.id, broker_l, int(broker_account_id or 0), int(lookback_days))
        now_mono = time.monotonic()
        cached_deals = None if force_refresh else _BROKER_DEALS_CACHE.get(deals_cache_key)
        if cached_deals and (now_mono - cached_deals[0]) <= _BROKER_DEALS_TTL_SEC:
            broker_deals = cached_deals[1]
            open_positions = cached_deals[2]
        else:
            try:
                if isinstance(adapter, ExnessTraderAdapter):
                    broker_deals = await adapter.get_trade_history(limit=200, lookback_days=lookback_days)
                else:
                    broker_deals = await adapter.get_trade_history(limit=200)
            except Exception as e:
                logger.warning(f"Execution analytics broker deal history skipped ({broker_l}): {e}")

            try:
                snap = await adapter.get_trading_snapshot()
                open_positions = [p.__dict__ for p in (snap.get("positions") or [])]
            except Exception:
                open_positions = []

            _BROKER_DEALS_CACHE[deals_cache_key] = (now_mono, broker_deals, open_positions)

    # 2. Query user's own DB ForexTrade records for this canonical symbol (strict multi-tenant isolation)
    raw_sym = canon_sym.replace("/", "")
    pair_variants = list({
        canon_sym,
        raw_sym,
        canon_sym.replace("/", "_"),
        f"{raw_sym}m",
        f"{raw_sym}M",
        f"{raw_sym}c",
        f"{raw_sym}r",
    })
    q = db.query(models.ForexTrade).filter(
        models.ForexTrade.owner_id == current_user.id,
        models.ForexTrade.pair.in_(pair_variants),
    )
    if not include_paper:
        q = q.filter(models.ForexTrade.is_paper.is_(False))
    if broker_account_id:
        # Include trades tied to this broker account plus paper trades if enabled
        if include_paper:
            q = q.filter(
                (models.ForexTrade.broker_account_id == broker_account_id)
                | (models.ForexTrade.is_paper.is_(True))
            )
        else:
            q = q.filter(models.ForexTrade.broker_account_id == broker_account_id)

    db_rows = q.order_by(models.ForexTrade.id.desc()).limit(250).all()
    db_trade_dicts = [
        {
            "id": r.id,
            "bot_id": r.bot_id,
            "external_position_id": r.external_position_id,
            "pair": r.pair,
            "side": r.side,
            "lot_size": r.lot_size,
            "entry_price": r.entry_price,
            "exit_price": r.exit_price,
            "stop_loss": r.stop_loss,
            "take_profit": r.take_profit,
            "pnl": r.pnl,
            "commission": r.commission,
            "swap_fee": r.swap_fee,
            "is_paper": r.is_paper,
            "status": r.status,
            "comment": r.comment,
            "opened_at": r.opened_at,
            "closed_at": r.closed_at,
        }
        for r in db_rows
    ]

    assembled_trades = assemble_broker_deals_to_trades(
        symbol=canon_sym,
        broker_deals=broker_deals,
        db_trades=db_trade_dicts,
        open_positions=open_positions,
        include_paper=include_paper,
    )

    live_tick = forex_ws_manager.get_cached_tick(broker_l, canon_sym)
    spot_ov = live_tick.mid if (live_tick and live_tick.mid > 0) else None
    spread_ov = live_tick.spread_pips if (live_tick and live_tick.spread_pips >= 0) else None

    return build_execution_analytics_snapshot(
        broker=broker_l,
        symbol=canon_sym,
        timeframe=timeframe,
        candles=candles,
        trades=assembled_trades,
        spot_override=spot_ov,
        live_spread_pips=spread_ov,
        is_simulated=is_sim,
    )


@router.get("/terminal/snapshot")
async def get_terminal_snapshot(
    broker: str = Query("exness"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    broker_key = (broker or "exness").strip().lower()
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker_key,
        broker_account_id=broker_account_id,
        allow_paper_fallback=True,
    )
    try:
        snap = await adapter.get_trading_snapshot()
    except Exception as e:
        logger.warning(f"Forex snapshot fallback ({broker_key}): {e}")
        snap = await PaperForexBroker(broker_key).get_trading_snapshot()

    # Merge local Paper trades stored in DB when running in paper mode + dynamic paper equity
    paper_closed_trades = (
        db.query(models.ForexTrade)
        .filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.is_paper.is_(True),
            models.ForexTrade.status == "CLOSED",
        )
        .all()
    )
    paper_open_trades = (
        db.query(models.ForexTrade)
        .filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.is_paper.is_(True),
            models.ForexTrade.status == "OPEN",
        )
        .order_by(models.ForexTrade.id.desc())
        .all()
    )
    positions_out = [p.__dict__ for p in snap.get("positions", [])]
    if snap["account"].is_simulated:
        realized_paper_pnl = sum(t.pnl or 0.0 for t in paper_closed_trades)
        floating_paper_pnl = 0.0
        used_paper_margin = 0.0
        for t in paper_open_trades:
            tick = forex_ws_manager.get_cached_tick(broker_key, t.pair)
            cur_px = (tick.bid if t.side == "BUY" else tick.ask) if tick else t.entry_price
            diff = (cur_px - t.entry_price) if t.side == "BUY" else (t.entry_price - cur_px)
            pips = price_diff_to_pips(t.pair, diff)
            est_pnl = round(pips * (t.lot_size * 10.0), 2)
            floating_paper_pnl += est_pnl
            used_paper_margin += round((t.lot_size * 100000.0) / max(1, snap["account"].leverage), 2)
            positions_out.append({
                "position_id": t.external_position_id or f"PAPER-{t.id}",
                "trade_id": t.id,
                "symbol": t.pair,
                "side": t.side.lower(),
                "volume": t.lot_size,
                "open_price": t.entry_price,
                "current_price": cur_px,
                "stop_loss": t.stop_loss,
                "take_profit": t.take_profit,
                "unrealized_pnl": est_pnl,
                "pips": pips,
                "swap": t.swap_fee,
                "commission": t.commission,
                "open_time": t.opened_at.isoformat() if t.opened_at else None,
                "is_paper": True,
            })
        paper_balance = round(10000.0 + realized_paper_pnl, 2)
        paper_equity = round(paper_balance + floating_paper_pnl, 2)
        snap["account"].balance = paper_balance
        snap["account"].equity = paper_equity
        snap["account"].used_margin = round(used_paper_margin, 2)
        snap["account"].free_margin = round(max(0.0, paper_equity - used_paper_margin), 2)
        snap["account"].margin_level_percent = (
            round(paper_equity / used_paper_margin * 100.0, 2) if used_paper_margin > 0 else 0.0
        )

    hmr_list = forex_ws_manager.get_hmr_periods(broker_account_id) or snap.get("hmr_periods", [])
    return {
        "account": snap["account"].__dict__,
        "positions": positions_out,
        "orders": [o.__dict__ for o in snap.get("orders", [])],
        "hmr_periods": [h.__dict__ for h in hmr_list],
    }


# ------------------------------------------------------------------
# Manual Terminal Trading Endpoints
# ------------------------------------------------------------------
@router.post("/trade/order")
async def place_terminal_order(
    payload: schemas.ForexOrderRequest,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    try:
        res = await forex_engine.execute_order(
            db=db,
            user_id=current_user.id,
            broker_name=payload.broker,
            broker_account_id=payload.broker_account_id,
            symbol=payload.symbol,
            side=payload.side,
            lot_size=payload.lot_size,
            order_type=payload.order_type,
            price=payload.price,
            sl_pips=payload.stop_loss_pips,
            tp_pips=payload.take_profit_pips,
            sl_price=payload.stop_loss_price,
            tp_price=payload.take_profit_price,
            max_spread_pips=payload.max_spread_pips,
            use_news_filter=payload.use_news_filter,
            use_hmr_guard=payload.use_hmr_guard,
            is_paper_trading=payload.is_paper_trading,
            comment=payload.comment or "CosmoForexTerminal",
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("error", "Order rejected"))
    return res


@router.post("/trade/close")
async def close_terminal_position(
    payload: schemas.ForexClosePositionRequest,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    if payload.is_paper_trading:
        q = db.query(models.ForexTrade).filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.status == "OPEN",
        )
        trade = (
            q.filter(models.ForexTrade.id == payload.trade_id).first()
            if payload.trade_id
            else q.filter(models.ForexTrade.external_position_id == payload.position_id).first()
        )
        if not trade:
            raise HTTPException(status_code=404, detail="Open paper position not found")

        tick = forex_ws_manager.get_cached_tick(payload.broker, trade.pair)
        exit_px = (tick.bid if trade.side == "BUY" else tick.ask) if tick else trade.entry_price
        diff = (exit_px - trade.entry_price) if trade.side == "BUY" else (trade.entry_price - exit_px)
        pips = price_diff_to_pips(trade.pair, diff)
        pnl = round(pips * (trade.lot_size * 10.0), 2)

        trade.exit_price = exit_px
        trade.pips_gained = pips
        trade.pnl = pnl
        trade.status = "CLOSED"
        trade.closed_at = datetime.now(timezone.utc)
        db.commit()
        return {"ok": True, "status": "paper_closed", "exit_price": exit_px, "pips": pips, "pnl": pnl}

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=payload.broker,
        broker_account_id=payload.broker_account_id,
        allow_paper_fallback=False,
    )
    res = await adapter.close_position(position_id=payload.position_id, lots=payload.lot_size)
    if not res.ok:
        raise HTTPException(status_code=400, detail=res.error_message or "Failed to close position")

    # Sync matching DB trade row if tracked
    db_trade = (
        db.query(models.ForexTrade)
        .filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.status == "OPEN",
            (models.ForexTrade.id == payload.trade_id)
            if payload.trade_id
            else (models.ForexTrade.external_position_id == payload.position_id),
        )
        .first()
    )
    if db_trade and not payload.lot_size:
        db_trade.status = "CLOSED"
        if res.fill_price:
            db_trade.exit_price = res.fill_price
        db_trade.closed_at = datetime.now(timezone.utc)
        db.commit()
    return res.__dict__


@router.patch("/trade/modify")
async def modify_terminal_position_sltp(
    payload: schemas.ForexModifySltpRequest,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    if payload.is_paper_trading:
        q = db.query(models.ForexTrade).filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.status == "OPEN",
        )
        trade = (
            q.filter(models.ForexTrade.id == payload.trade_id).first()
            if payload.trade_id
            else q.filter(models.ForexTrade.external_position_id == payload.position_id).first()
        )
        if not trade:
            raise HTTPException(status_code=404, detail="Open paper position not found")
        if payload.stop_loss_price is not None:
            trade.stop_loss = payload.stop_loss_price if payload.stop_loss_price > 0 else None
        if payload.take_profit_price is not None:
            trade.take_profit = payload.take_profit_price if payload.take_profit_price > 0 else None
        db.commit()
        return {"ok": True, "status": "paper_modified"}

    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=payload.broker,
        broker_account_id=payload.broker_account_id,
        allow_paper_fallback=False,
    )
    res = await adapter.modify_position_sltp(
        position_id=payload.position_id,
        stop_loss_price=payload.stop_loss_price,
        take_profit_price=payload.take_profit_price,
        order_id=payload.order_id,
        symbol=payload.symbol,
    )
    if not res.ok:
        raise HTTPException(status_code=400, detail=res.error_message or "Failed to modify SL/TP")

    db_trade = (
        db.query(models.ForexTrade)
        .filter(
            models.ForexTrade.owner_id == current_user.id,
            models.ForexTrade.status == "OPEN",
            (models.ForexTrade.id == payload.trade_id)
            if payload.trade_id
            else (models.ForexTrade.external_position_id == payload.position_id),
        )
        .first()
    )
    if db_trade:
        if payload.stop_loss_price is not None:
            db_trade.stop_loss = payload.stop_loss_price if payload.stop_loss_price > 0 else None
        if payload.take_profit_price is not None:
            db_trade.take_profit = payload.take_profit_price if payload.take_profit_price > 0 else None
        db.commit()
    return res.__dict__


@router.delete("/trade/pending/{order_id}")
async def cancel_terminal_pending_order(
    order_id: str,
    broker: str = Query("exness"),
    broker_account_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    adapter = ForexBrokerFactory.resolve_for_user(
        db=db,
        user_id=current_user.id,
        broker=broker,
        broker_account_id=broker_account_id,
        allow_paper_fallback=False,
    )
    res = await adapter.cancel_order(order_id)
    if not res.ok:
        raise HTTPException(status_code=400, detail=res.error_message or "Failed to cancel order")
    return res.__dict__


@router.get("/trades", response_model=List[schemas.ForexTradeResponse])
def list_forex_trades(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    q = db.query(models.ForexTrade)
    if not current_user.is_superuser:
        q = q.filter(models.ForexTrade.owner_id == current_user.id)
    return q.order_by(models.ForexTrade.id.desc()).limit(limit).all()


@router.get("/calendar")
async def get_economic_calendar(
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    events = await forex_news_service.fetch_news_feed()
    return {"events": events}


# ------------------------------------------------------------------
# Forex Bots CRUD + Emergency Stop
# ------------------------------------------------------------------
@router.post("/bots", response_model=schemas.ForexBotResponse)
def create_bot(
    bot_in: schemas.ForexBotCreate,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    check_bot_quota(db, current_user)
    bot_data = bot_in.dict()
    bot_data["status"] = "active"
    bot_data["owner_id"] = current_user.id
    bot_data["pair"] = to_canonical_pair(bot_data["pair"])
    db_bot = models.ForexBot(**bot_data)
    db.add(db_bot)
    db.commit()
    db.refresh(db_bot)
    return db_bot


@router.get("/bots", response_model=List[schemas.ForexBotResponse])
def list_bots(
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    q = db.query(models.ForexBot)
    if not current_user.is_superuser:
        q = q.filter(models.ForexBot.owner_id == current_user.id)
    return q.order_by(models.ForexBot.id.desc()).all()


@router.patch("/bots/{bot_id}/status", response_model=schemas.ForexBotResponse)
def update_bot_status(
    bot_id: int,
    status_update: schemas.ForexBotStatusUpdate,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    bot = _get_owned_forex_bot(db, bot_id, current_user)
    if status_update.status not in ["active", "stopped", "paused"]:
        raise HTTPException(status_code=400, detail="Invalid status")
    if status_update.status == "active" and bot.status != "active":
        check_bot_quota(db, current_user)
    bot.status = status_update.status
    db.commit()
    db.refresh(bot)
    return bot


@router.patch("/bots/{bot_id}", response_model=schemas.ForexBotResponse)
def update_bot_settings(
    bot_id: int,
    settings_update: schemas.ForexBotSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    bot = _get_owned_forex_bot(db, bot_id, current_user)
    update_data = settings_update.dict(exclude_unset=True)
    for key, value in update_data.items():
        if key == "config" and isinstance(value, dict):
            bot.config = {**(bot.config or {}), **value}
        else:
            setattr(bot, key, value)
    db.commit()
    db.refresh(bot)
    return bot


@router.delete("/bots/{bot_id}")
def delete_bot(
    bot_id: int,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    bot = _get_owned_forex_bot(db, bot_id, current_user)
    db.delete(bot)
    db.commit()
    return {"message": "Bot deleted successfully"}


@router.post("/bots/emergency-stop")
def emergency_stop_all(
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    q = db.query(models.ForexBot).filter(models.ForexBot.status == "active")
    if not current_user.is_superuser:
        q = q.filter(models.ForexBot.owner_id == current_user.id)
    active_bots = q.all()
    count = 0
    for bot in active_bots:
        bot.status = "stopped"
        count += 1
    db.commit()
    return {"message": f"Emergency stop executed successfully. {count} bots halted."}


@router.post("/execute_test_signal")
async def execute_test_signal(
    bot_id: int,
    signal: str,
    db: Session = Depends(get_db),
    current_user: app_models.User = Depends(deps.get_current_user),
) -> Any:
    bot = _get_owned_forex_bot(db, bot_id, current_user)
    bot_config = {
        "id": bot.id,
        "owner_id": current_user.id,
        "name": bot.name,
        "pair": bot.pair,
        "broker": bot.broker or "exness",
        "broker_account_id": bot.broker_account_id,
        "lot_size": bot.lot_size,
        "default_stop_loss": bot.default_stop_loss,
        "default_take_profit": bot.default_take_profit,
        "use_news_filter": bot.use_news_filter,
        "max_spread_pips": bot.max_spread_pips,
        "is_paper_trading": bot.is_paper_trading,
        "config": bot.config or {},
    }
    result = await forex_engine.execute_strategy_signal(bot_config, signal.upper(), db=db)
    if not result:
        raise HTTPException(status_code=400, detail="Trade blocked by Risk Manager (Spread/News/HMR)")
    return {"message": "Signal executed", "result": result}
