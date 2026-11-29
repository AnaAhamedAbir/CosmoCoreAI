"""
Sentinels REST API — Multi-Tenant Watchlists, Live Tickers, Sparklines & 24/7 Alert Rules
=========================================================================================
Zero mock/seed data: every watchlist, symbol, ticker, sparkline, alert, and trigger event
is persisted per authenticated user and backed by real Binance Spot & USD-M Futures streams.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api import deps
from app.core.plans import get_plan_limits, resolve_user_plan_tier
from app.core.quotas import (
    _count_user_active_sentinels,
    _count_user_watchlists,
    check_indicator_sentinel_access,
    check_sentinel_quota,
    check_watchlist_quota,
    check_watchlist_symbol_quota,
)
from app.email_utils import is_smtp_configured
from app.models import NotificationSettings, User
from app.models.sentinel import (
    SentinelAlert,
    SentinelAlertEvent,
    SentinelWatchlist,
    SentinelWatchlistItem,
)
from app.schemas.sentinel import (
    ChannelCapabilitiesOut,
    LiveTickerOut,
    SentinelAlertCreate,
    SentinelAlertEventOut,
    SentinelAlertOut,
    SentinelAlertUpdate,
    SentinelEngineHealthOut,
    SentinelOverviewOut,
    SentinelQuotaOut,
    SymbolCatalogItemOut,
    WatchlistCreate,
    WatchlistItemCreate,
    WatchlistItemOut,
    WatchlistOut,
    WatchlistUpdate,
    validate_trigger_params,
)
from app.services.sentinel import sentinel_engine, sentinel_market_feed, serialize_alert, serialize_event
from app.services.sentinel.indicators import INDICATOR_TRIGGERS, describe_rule

router = APIRouter()


# ── Helpers ───────────────────────────────────────────────────────────────────

def _serialize_watchlist_item(item: SentinelWatchlistItem) -> Dict[str, Any]:
    snap = sentinel_market_feed.get_ticker(item.market, item.symbol)
    return {
        "id": item.id,
        "watchlist_id": item.watchlist_id,
        "exchange": item.exchange,
        "market": item.market,
        "symbol": item.symbol,
        "display_symbol": f"{item.base_asset}/{item.quote_asset}",
        "base_asset": item.base_asset,
        "quote_asset": item.quote_asset,
        "sort_order": item.sort_order,
        "added_at": item.added_at,
        "ticker": snap.to_dict() if snap else None,
    }


def _serialize_watchlist(wl: SentinelWatchlist) -> Dict[str, Any]:
    return {
        "id": wl.id,
        "name": wl.name,
        "sort_order": wl.sort_order,
        "created_at": wl.created_at,
        "items": [_serialize_watchlist_item(i) for i in (wl.items or [])],
    }


def _get_channel_capabilities(db: Session, user_id: int) -> ChannelCapabilitiesOut:
    notif = db.query(NotificationSettings).filter(NotificationSettings.user_id == user_id).first()
    tg_connected = bool(notif and notif.telegram_chat_id)
    tg_enabled = bool(tg_connected and notif.is_enabled)
    return ChannelCapabilitiesOut(
        in_app_enabled=True,
        telegram_connected=tg_connected,
        telegram_enabled=tg_enabled,
        email_configured=is_smtp_configured(),
    )


def _get_sentinel_quota(db: Session, user: User) -> SentinelQuotaOut:
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    return SentinelQuotaOut(
        plan_tier=tier,
        display_name=limits.display_name,
        active_sentinels=_count_user_active_sentinels(db, user.id),
        max_active_sentinels=limits.max_active_sentinels,
        watchlists=_count_user_watchlists(db, user.id),
        max_watchlists=limits.max_watchlists,
        max_watchlist_symbols=limits.max_watchlist_symbols,
        indicator_sentinels_enabled=limits.indicator_sentinels_enabled,
    )


# ── Overview & Engine Health ──────────────────────────────────────────────────

@router.get("/overview", response_model=SentinelOverviewOut)
def get_sentinel_overview(
    events_limit: int = Query(default=40, ge=1, le=200),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Single-call initial hydration for the Sentinels page (zero mock/seed data)."""
    watchlists = (
        db.query(SentinelWatchlist)
        .options(selectinload(SentinelWatchlist.items))
        .filter(SentinelWatchlist.user_id == current_user.id)
        .order_by(SentinelWatchlist.sort_order.asc(), SentinelWatchlist.id.asc())
        .all()
    )
    alerts = (
        db.query(SentinelAlert)
        .filter(SentinelAlert.user_id == current_user.id)
        .order_by(SentinelAlert.created_at.desc(), SentinelAlert.id.desc())
        .all()
    )
    events = (
        db.query(SentinelAlertEvent)
        .filter(SentinelAlertEvent.user_id == current_user.id)
        .order_by(SentinelAlertEvent.created_at.desc(), SentinelAlertEvent.id.desc())
        .limit(events_limit)
        .all()
    )

    return {
        "watchlists": [_serialize_watchlist(w) for w in watchlists],
        "alerts": [serialize_alert(a) for a in alerts],
        "events": [serialize_event(e) for e in events],
        "channels": _get_channel_capabilities(db, current_user.id),
        "quota": _get_sentinel_quota(db, current_user),
        "engine": sentinel_engine.health_snapshot(),
    }


@router.get("/status", response_model=SentinelEngineHealthOut)
def get_engine_status(
    current_user: User = Depends(deps.get_current_user),
):
    return sentinel_engine.health_snapshot()


# ── Live Symbol Search, Tickers & Real Sparklines ─────────────────────────────

@router.get("/symbols", response_model=List[SymbolCatalogItemOut])
async def search_live_symbols(
    q: str = Query(default="", max_length=32),
    market: str = Query(default="spot", pattern="^(spot|futures)$"),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(deps.get_current_user),
):
    """Search real Binance Spot or USD-M Perpetual symbols sorted by 24h quote volume."""
    return await sentinel_market_feed.search_symbols(market=market, query=q, limit=limit)


@router.get("/tickers", response_model=Dict[str, LiveTickerOut])
def get_live_tickers(
    market: str = Query(default="spot", pattern="^(spot|futures)$"),
    symbols: str = Query(default="", description="Comma-separated symbols, e.g. BTCUSDT,ETHUSDT"),
    current_user: User = Depends(deps.get_current_user),
):
    sym_list = [s.strip() for s in symbols.split(",") if s.strip()]
    if not sym_list:
        return {}
    snaps = sentinel_market_feed.get_tickers(market, sym_list[:100])
    return {k: v.to_dict() for k, v in snaps.items()}


@router.get("/sparklines", response_model=Dict[str, List[float]])
async def get_live_sparklines(
    market: str = Query(default="spot", pattern="^(spot|futures)$"),
    symbols: str = Query(default="", description="Comma-separated symbols"),
    interval: str = Query(default="1h", pattern="^(5m|15m|1h|4h|1d)$"),
    limit: int = Query(default=24, ge=6, le=60),
    current_user: User = Depends(deps.get_current_user),
):
    """Return real Binance OHLCV close series for sparkline charts (no synthetic points)."""
    sym_list = [s.strip() for s in symbols.split(",") if s.strip()]
    if not sym_list:
        return {}
    return await sentinel_market_feed.fetch_sparklines(
        market=market, symbols=sym_list, interval=interval, limit=limit
    )


# ── Watchlist CRUD ────────────────────────────────────────────────────────────

@router.post("/watchlists", response_model=WatchlistOut, status_code=status.HTTP_201_CREATED)
def create_watchlist(
    payload: WatchlistCreate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    check_watchlist_quota(db, current_user)
    max_order = (
        db.query(SentinelWatchlist)
        .filter(SentinelWatchlist.user_id == current_user.id)
        .count()
    )
    wl = SentinelWatchlist(
        user_id=current_user.id,
        name=payload.name,
        sort_order=max_order,
    )
    db.add(wl)
    db.commit()
    db.refresh(wl)
    return _serialize_watchlist(wl)


@router.patch("/watchlists/{watchlist_id}", response_model=WatchlistOut)
def rename_watchlist(
    watchlist_id: int,
    payload: WatchlistUpdate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    wl = (
        db.query(SentinelWatchlist)
        .options(selectinload(SentinelWatchlist.items))
        .filter(
            SentinelWatchlist.id == watchlist_id,
            SentinelWatchlist.user_id == current_user.id,
        )
        .first()
    )
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    wl.name = payload.name
    db.commit()
    db.refresh(wl)
    return _serialize_watchlist(wl)


@router.delete("/watchlists/{watchlist_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_watchlist(
    watchlist_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    wl = (
        db.query(SentinelWatchlist)
        .filter(
            SentinelWatchlist.id == watchlist_id,
            SentinelWatchlist.user_id == current_user.id,
        )
        .first()
    )
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")
    db.delete(wl)
    db.commit()
    sentinel_engine.notify_rules_changed(current_user.id)
    return None


@router.post(
    "/watchlists/{watchlist_id}/items",
    response_model=WatchlistItemOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_watchlist_item(
    watchlist_id: int,
    payload: WatchlistItemCreate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    wl = (
        db.query(SentinelWatchlist)
        .filter(
            SentinelWatchlist.id == watchlist_id,
            SentinelWatchlist.user_id == current_user.id,
        )
        .first()
    )
    if not wl:
        raise HTTPException(status_code=404, detail="Watchlist not found.")

    check_watchlist_symbol_quota(db, current_user, watchlist_id)

    info = await sentinel_market_feed.resolve_symbol(payload.market, payload.symbol)
    if info is None:
        raise HTTPException(
            status_code=400,
            detail=f"Symbol '{payload.symbol}' is not an active Binance {payload.market.upper()} pair.",
        )

    existing = (
        db.query(SentinelWatchlistItem)
        .filter(
            SentinelWatchlistItem.watchlist_id == watchlist_id,
            SentinelWatchlistItem.market == payload.market,
            SentinelWatchlistItem.symbol == info.symbol,
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"{info.display_symbol} is already in this watchlist.")

    count = (
        db.query(SentinelWatchlistItem)
        .filter(SentinelWatchlistItem.watchlist_id == watchlist_id)
        .count()
    )
    item = SentinelWatchlistItem(
        watchlist_id=watchlist_id,
        exchange="binance",
        market=payload.market,
        symbol=info.symbol,
        base_asset=info.base_asset,
        quote_asset=info.quote_asset,
        sort_order=count,
    )
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"{info.display_symbol} is already in this watchlist.")
    db.refresh(item)
    sentinel_engine.notify_rules_changed(current_user.id)
    return _serialize_watchlist_item(item)


@router.delete("/watchlists/{watchlist_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_watchlist_item(
    watchlist_id: int,
    item_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    item = (
        db.query(SentinelWatchlistItem)
        .join(SentinelWatchlist, SentinelWatchlistItem.watchlist_id == SentinelWatchlist.id)
        .filter(
            SentinelWatchlistItem.id == item_id,
            SentinelWatchlistItem.watchlist_id == watchlist_id,
            SentinelWatchlist.user_id == current_user.id,
        )
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Watchlist symbol not found.")
    db.delete(item)
    db.commit()
    sentinel_engine.notify_rules_changed(current_user.id)
    return None


# ── Alert Rule CRUD ───────────────────────────────────────────────────────────

@router.get("/alerts", response_model=List[SentinelAlertOut])
def list_alerts(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    q = db.query(SentinelAlert).filter(SentinelAlert.user_id == current_user.id)
    if status_filter in ("active", "paused", "triggered", "expired"):
        q = q.filter(SentinelAlert.status == status_filter)
    rows = q.order_by(SentinelAlert.created_at.desc(), SentinelAlert.id.desc()).all()
    return [serialize_alert(a) for a in rows]


@router.post("/alerts", response_model=SentinelAlertOut, status_code=status.HTTP_201_CREATED)
async def create_alert(
    payload: SentinelAlertCreate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    check_sentinel_quota(db, current_user)
    if payload.trigger_type in INDICATOR_TRIGGERS:
        check_indicator_sentinel_access(current_user)

    info = await sentinel_market_feed.resolve_symbol(payload.market, payload.symbol)
    if info is None:
        raise HTTPException(
            status_code=400,
            detail=f"Symbol '{payload.symbol}' is not an active Binance {payload.market.upper()} pair.",
        )

    caps = _get_channel_capabilities(db, current_user.id)
    if "telegram" in payload.channels and not caps.telegram_enabled:
        raise HTTPException(
            status_code=400,
            detail="Telegram delivery is not enabled. Connect & enable Telegram in Settings -> Notifications first.",
        )
    if "email" in payload.channels and not caps.email_configured:
        raise HTTPException(
            status_code=400,
            detail="Email delivery is not configured on this server.",
        )

    alert = SentinelAlert(
        user_id=current_user.id,
        exchange="binance",
        market=payload.market,
        symbol=info.symbol,
        base_asset=info.base_asset,
        quote_asset=info.quote_asset,
        trigger_type=payload.trigger_type,
        params=payload.params,
        status="active",
        frequency=payload.frequency,
        cooldown_minutes=payload.cooldown_minutes,
        channels=list(payload.channels),
        note=payload.note,
        armed=True,
        expires_at=payload.expires_at,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    sentinel_engine.notify_rules_changed(current_user.id)

    # Emit a quiet in-app audit notification when a sentinel is armed
    try:
        from app.services.system_notification_service import SystemNotificationService

        cond = describe_rule(alert.trigger_type, alert.params or {})
        await SystemNotificationService.emit(
            user_id=current_user.id,
            category="market_alerts",
            event_type="alert_created",
            severity="info",
            title=f"Sentinel Armed: {info.display_symbol} ({payload.market.upper()})",
            message=f"{cond} via {', '.join(payload.channels)}.",
            meta={
                "symbol": info.display_symbol,
                "raw_symbol": info.symbol,
                "market": payload.market,
                "condition": cond,
                "alert_id": alert.id,
            },
            dedup_key=f"sentinel_armed_{alert.id}",
        )
    except Exception:
        pass

    return serialize_alert(alert)


@router.patch("/alerts/{alert_id}", response_model=SentinelAlertOut)
def update_alert(
    alert_id: int,
    payload: SentinelAlertUpdate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    alert = (
        db.query(SentinelAlert)
        .filter(
            SentinelAlert.id == alert_id,
            SentinelAlert.user_id == current_user.id,
        )
        .first()
    )
    if not alert:
        raise HTTPException(status_code=404, detail="Sentinel alert not found.")

    was_active = alert.status == "active"

    next_trigger_type = payload.trigger_type or alert.trigger_type
    if next_trigger_type in INDICATOR_TRIGGERS and next_trigger_type != alert.trigger_type:
        check_indicator_sentinel_access(current_user)

    if payload.trigger_type is not None or payload.params is not None:
        raw_params = payload.params if payload.params is not None else (alert.params or {})
        try:
            normalized = validate_trigger_params(next_trigger_type, raw_params)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        alert.trigger_type = next_trigger_type
        alert.params = normalized
        alert.last_evaluated_bar = None
        alert.last_error = None
        if alert.status == "active":
            alert.armed = True

    if payload.channels is not None:
        caps = _get_channel_capabilities(db, current_user.id)
        if "telegram" in payload.channels and not caps.telegram_enabled:
            raise HTTPException(
                status_code=400,
                detail="Telegram delivery is not enabled. Connect & enable Telegram in Settings -> Notifications first.",
            )
        if "email" in payload.channels and not caps.email_configured:
            raise HTTPException(status_code=400, detail="Email delivery is not configured on this server.")
        alert.channels = list(payload.channels)

    if payload.frequency is not None:
        alert.frequency = payload.frequency
    if payload.cooldown_minutes is not None:
        alert.cooldown_minutes = payload.cooldown_minutes
    if "note" in payload.model_fields_set:
        alert.note = payload.note.strip() if isinstance(payload.note, str) and payload.note.strip() else None
    if "expires_at" in payload.model_fields_set:
        alert.expires_at = payload.expires_at

    want_activate = payload.rearm is True or payload.status == "active"
    if want_activate and not was_active:
        check_sentinel_quota(db, current_user)
        alert.status = "active"
        alert.armed = True
        alert.last_evaluated_bar = None
        alert.last_error = None
    elif payload.status == "paused":
        alert.status = "paused"
    elif payload.rearm is True:
        alert.armed = True
        alert.last_evaluated_bar = None

    db.commit()
    db.refresh(alert)
    sentinel_engine.notify_rules_changed(current_user.id)
    return serialize_alert(alert)


@router.delete("/alerts/{alert_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_alert(
    alert_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    alert = (
        db.query(SentinelAlert)
        .filter(
            SentinelAlert.id == alert_id,
            SentinelAlert.user_id == current_user.id,
        )
        .first()
    )
    if not alert:
        raise HTTPException(status_code=404, detail="Sentinel alert not found.")
    db.delete(alert)
    db.commit()
    sentinel_engine.notify_rules_changed(current_user.id)
    return None


# ── Trigger History ───────────────────────────────────────────────────────────

@router.get("/events", response_model=List[SentinelAlertEventOut])
def list_trigger_events(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    rows = (
        db.query(SentinelAlertEvent)
        .filter(SentinelAlertEvent.user_id == current_user.id)
        .order_by(SentinelAlertEvent.created_at.desc(), SentinelAlertEvent.id.desc())
        .limit(limit)
        .all()
    )
    return [serialize_event(e) for e in rows]


@router.delete("/events", status_code=status.HTTP_204_NO_CONTENT)
def clear_trigger_events(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    db.query(SentinelAlertEvent).filter(SentinelAlertEvent.user_id == current_user.id).delete()
    db.commit()
    return None
