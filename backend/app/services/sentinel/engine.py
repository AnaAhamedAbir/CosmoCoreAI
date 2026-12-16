"""
24/7 Server-Side Sentinel Alert Evaluation Engine & Live User WebSocket Broadcaster
===================================================================================
- Evaluates active user SentinelAlert rules continuously in the background even when all browsers are closed.
- Evaluates ticker rules (price_above, price_below, change_24h_above, change_24h_below) in ~1.5s cadence
  directly from Binance live !ticker@arr WebSocket snapshots.
- Evaluates indicator rules (rsi_above, rsi_below, sma_cross_up, sma_cross_down, volume_spike) on CLOSED
  Binance klines with deduplicated per-(market, symbol, timeframe) fetches.
- Dispatches multi-channel notifications: In-App (SystemNotificationService), Telegram (NotificationService),
  and optional Email (email_utils).
- Streams live ticker updates + instant trigger events to authenticated `/ws/sentinels` clients.
"""

from __future__ import annotations

import asyncio
import html
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.sentinel import SentinelAlert, SentinelAlertEvent, SentinelWatchlist, SentinelWatchlistItem
from app.models import User
from app.services.sentinel.indicators import (
    INDICATOR_TRIGGERS,
    TICKER_TRIGGERS,
    TIMEFRAME_MS,
    describe_rule,
    evaluate_indicator,
    required_candles,
    ticker_condition,
)
from app.services.sentinel.market_feed import sentinel_market_feed

logger = logging.getLogger(__name__)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def serialize_alert(alert: SentinelAlert) -> Dict[str, Any]:
    snap = sentinel_market_feed.get_ticker(alert.market, alert.symbol)
    return {
        "id": alert.id,
        "exchange": alert.exchange,
        "market": alert.market,
        "symbol": alert.symbol,
        "display_symbol": f"{alert.base_asset}/{alert.quote_asset}",
        "base_asset": alert.base_asset,
        "quote_asset": alert.quote_asset,
        "trigger_type": alert.trigger_type,
        "params": alert.params or {},
        "condition_label": describe_rule(alert.trigger_type, alert.params or {}),
        "status": alert.status,
        "frequency": alert.frequency,
        "cooldown_minutes": alert.cooldown_minutes,
        "channels": list(alert.channels or []),
        "note": alert.note,
        "armed": bool(alert.armed),
        "trigger_count": int(alert.trigger_count or 0),
        "last_triggered_at": alert.last_triggered_at.isoformat() if alert.last_triggered_at else None,
        "last_triggered_price": alert.last_triggered_price,
        "last_triggered_value": alert.last_triggered_value,
        "last_error": alert.last_error,
        "expires_at": alert.expires_at.isoformat() if alert.expires_at else None,
        "created_at": alert.created_at.isoformat() if alert.created_at else _utc_now().isoformat(),
        "updated_at": alert.updated_at.isoformat() if alert.updated_at else None,
        "live_price": snap.price if snap else None,
        "live_change_percent_24h": snap.change_percent_24h if snap else None,
    }


def serialize_event(event: SentinelAlertEvent, base_asset: Optional[str] = None, quote_asset: Optional[str] = None) -> Dict[str, Any]:
    if base_asset and quote_asset:
        display_symbol = f"{base_asset}/{quote_asset}"
    else:
        snap = sentinel_market_feed.get_ticker(event.market, event.symbol)
        display_symbol = f"{snap.base_asset}/{snap.quote_asset}" if snap else event.symbol
    return {
        "id": event.id,
        "alert_id": event.alert_id,
        "market": event.market,
        "symbol": event.symbol,
        "display_symbol": display_symbol,
        "trigger_type": event.trigger_type,
        "title": event.title,
        "message": event.message,
        "price": event.price,
        "value": event.value,
        "channels_delivered": list(event.channels_delivered or []),
        "created_at": event.created_at.isoformat() if event.created_at else _utc_now().isoformat(),
    }


class SentinelEngine:
    """24/7 background alert evaluator and live WS hub for Sentinels."""

    def __init__(self) -> None:
        self._running = False
        self._tasks: List[asyncio.Task] = []
        self._rules_dirty = True
        self._active_alerts_count = 0
        # user_id -> set of connected WebSockets
        self._ws_clients: Dict[int, Set[WebSocket]] = {}
        # user_id -> set of (market, symbol) pairs they care about
        self._ws_subscriptions: Dict[int, Set[Tuple[str, str]]] = {}

    @property
    def running(self) -> bool:
        return self._running

    def notify_rules_changed(self, user_id: Optional[int] = None) -> None:
        self._rules_dirty = True
        if user_id is not None and user_id in self._ws_clients:
            # Refresh subscriptions on next broadcast tick
            self._ws_subscriptions.pop(user_id, None)

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        await sentinel_market_feed.start()
        self._tasks = [
            asyncio.create_task(self._ticker_eval_loop(), name="sentinel_ticker_eval"),
            asyncio.create_task(self._indicator_eval_loop(), name="sentinel_indicator_eval"),
            asyncio.create_task(self._ws_broadcast_loop(), name="sentinel_ws_broadcast"),
        ]
        logger.info("🛡️ 24/7 Sentinel Alert Engine started.")

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        await sentinel_market_feed.stop()
        logger.info("🛑 24/7 Sentinel Alert Engine stopped.")

    def health_snapshot(self) -> Dict[str, Any]:
        feed = sentinel_market_feed.health_snapshot()
        return {
            "running": self._running,
            **feed,
            "active_alerts_evaluated": self._active_alerts_count,
        }

    # ── WebSocket Client Management ───────────────────────────────────────────

    async def register_ws(self, user_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self._ws_clients.setdefault(user_id, set()).add(ws)
        self._ws_subscriptions.pop(user_id, None)
        # Immediately push current health + subscribed live tickers
        try:
            subs = await asyncio.to_thread(self._load_user_watched_pairs, user_id)
            self._ws_subscriptions[user_id] = subs
            tickers = self._collect_tickers_for_pairs(subs)
            await ws.send_json(
                {
                    "type": "sentinel_snapshot",
                    "tickers": tickers,
                    "engine": self.health_snapshot(),
                }
            )
        except Exception:
            pass

    def unregister_ws(self, user_id: int, ws: WebSocket) -> None:
        conns = self._ws_clients.get(user_id)
        if conns:
            conns.discard(ws)
            if not conns:
                self._ws_clients.pop(user_id, None)
                self._ws_subscriptions.pop(user_id, None)

    async def push_user_event(self, user_id: int, payload: Dict[str, Any]) -> None:
        conns = list(self._ws_clients.get(user_id, ()))
        if not conns:
            return
        dead: List[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.unregister_ws(user_id, ws)

    def _load_user_watched_pairs(self, user_id: int) -> Set[Tuple[str, str]]:
        db = SessionLocal()
        try:
            pairs: Set[Tuple[str, str]] = set()
            wl_rows = (
                db.query(SentinelWatchlistItem.market, SentinelWatchlistItem.symbol)
                .join(SentinelWatchlist, SentinelWatchlistItem.watchlist_id == SentinelWatchlist.id)
                .filter(SentinelWatchlist.user_id == user_id)
                .all()
            )
            for m, s in wl_rows:
                pairs.add((m, s.upper()))

            alert_rows = (
                db.query(SentinelAlert.market, SentinelAlert.symbol)
                .filter(SentinelAlert.user_id == user_id)
                .all()
            )
            for m, s in alert_rows:
                pairs.add((m, s.upper()))
            return pairs
        finally:
            db.close()

    def _collect_tickers_for_pairs(self, pairs: Set[Tuple[str, str]]) -> Dict[str, Dict[str, Any]]:
        out: Dict[str, Dict[str, Any]] = {}
        for market, sym in pairs:
            snap = sentinel_market_feed.get_ticker(market, sym)
            if snap is not None:
                out[f"{market}:{sym}"] = snap.to_dict()
        return out

    async def _ws_broadcast_loop(self) -> None:
        from app.services.full_backup_service import is_restore_in_progress
        while self._running:
            if is_restore_in_progress():
                await asyncio.sleep(2.0)
                continue
            try:
                if self._ws_clients:
                    health = self.health_snapshot()
                    for user_id in list(self._ws_clients.keys()):
                        subs = self._ws_subscriptions.get(user_id)
                        if subs is None:
                            subs = await asyncio.to_thread(self._load_user_watched_pairs, user_id)
                            self._ws_subscriptions[user_id] = subs
                        tickers = self._collect_tickers_for_pairs(subs)
                        await self.push_user_event(
                            user_id,
                            {
                                "type": "sentinel_tickers",
                                "tickers": tickers,
                                "engine": health,
                            },
                        )
                await asyncio.sleep(1.5)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.debug(f"[SentinelWS] Broadcast loop error: {exc}")
                await asyncio.sleep(3.0)

    # ── 1. Ticker Alert Evaluation Loop ───────────────────────────────────────

    async def _ticker_eval_loop(self) -> None:
        from app.services.full_backup_service import is_restore_in_progress
        # Brief initial delay so market feed seeds REST tickers first
        await asyncio.sleep(2.0)
        while self._running:
            if is_restore_in_progress():
                await asyncio.sleep(2.0)
                continue
            try:
                fired_jobs = await asyncio.to_thread(self._evaluate_ticker_alerts_sync)
                for job in fired_jobs:
                    await self._dispatch_notifications(job)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(f"[SentinelEngine] Ticker evaluation loop error: {exc}")
                await asyncio.sleep(3.0)
            await asyncio.sleep(1.5)

    def _evaluate_ticker_alerts_sync(self) -> List[Dict[str, Any]]:
        db = SessionLocal()
        fired_jobs: List[Dict[str, Any]] = []
        try:
            now = _utc_now()
            alerts: List[SentinelAlert] = (
                db.query(SentinelAlert)
                .filter(SentinelAlert.status == "active")
                .all()
            )
            self._active_alerts_count = len(alerts)
            dirty = False

            for alert in alerts:
                # 1. Expiry check
                exp = _ensure_utc(alert.expires_at)
                if exp is not None and now >= exp:
                    alert.status = "expired"
                    alert.armed = False
                    dirty = True
                    continue

                if alert.trigger_type not in TICKER_TRIGGERS:
                    continue

                snap = sentinel_market_feed.get_ticker(alert.market, alert.symbol)
                if snap is None or snap.price <= 0:
                    continue

                try:
                    cond_true, observed = ticker_condition(
                        alert.trigger_type,
                        alert.params or {},
                        snap.price,
                        snap.change_percent_24h,
                    )
                except Exception as exc:
                    if alert.last_error != str(exc)[:250]:
                        alert.last_error = str(exc)[:250]
                        dirty = True
                    continue

                if not cond_true:
                    # Re-arm edge-triggered recurring alert once price moves back out of zone
                    if alert.frequency == "rearm" and not alert.armed:
                        alert.armed = True
                        dirty = True
                    continue

                if not alert.armed:
                    continue

                # Cooldown check for recurring alerts
                last_trig = _ensure_utc(alert.last_triggered_at)
                if alert.frequency == "rearm" and last_trig is not None:
                    cooldown = timedelta(minutes=max(1, int(alert.cooldown_minutes or 15)))
                    if now - last_trig < cooldown:
                        continue

                # Triggered!
                job = self._record_trigger(
                    db=db,
                    alert=alert,
                    now=now,
                    live_price=snap.price,
                    observed_value=observed,
                    reading_detail=(
                        f"Live price ${snap.price:,.6g} (24h {snap.change_percent_24h:+.2f}%)."
                    ),
                )
                fired_jobs.append(job)
                dirty = True

            if dirty:
                db.commit()
                for job in fired_jobs:
                    alert_obj = job.pop("alert_obj")
                    event_obj = job.pop("event_obj")
                    db.refresh(alert_obj)
                    db.refresh(event_obj)
                    job["alert_payload"] = serialize_alert(alert_obj)
                    job["event_payload"] = serialize_event(
                        event_obj,
                        alert_obj.base_asset,
                        alert_obj.quote_asset,
                    )
            return fired_jobs
        finally:
            db.close()

    # ── 2. Indicator Alert Evaluation Loop (Closed Candles) ───────────────────

    async def _indicator_eval_loop(self) -> None:
        from app.services.full_backup_service import is_restore_in_progress
        await asyncio.sleep(5.0)
        while self._running:
            if is_restore_in_progress():
                await asyncio.sleep(2.0)
                continue
            try:
                active_specs = await asyncio.to_thread(self._load_active_indicator_specs)
                if active_specs:
                    # Group by (market, symbol, timeframe) and fetch max required candles once
                    groups: Dict[Tuple[str, str, str], int] = {}
                    for spec in active_specs:
                        key = (spec["market"], spec["symbol"], spec["timeframe"])
                        groups[key] = max(groups.get(key, 0), spec["needed"])

                    candles_map: Dict[Tuple[str, str, str], List[Any]] = {}
                    sem = asyncio.Semaphore(5)

                    async def _fetch_group(key: Tuple[str, str, str], needed: int) -> None:
                        m, sym, tf = key
                        async with sem:
                            try:
                                candles = await sentinel_market_feed.fetch_klines(
                                    market=m,
                                    symbol=sym,
                                    interval=tf,
                                    limit=needed,
                                    closed_only=True,
                                )
                                if candles:
                                    candles_map[key] = candles
                            except Exception as exc:
                                logger.debug(f"[SentinelIndicator] Kline fetch failed for {key}: {exc}")

                    await asyncio.gather(
                        *[_fetch_group(k, n) for k, n in groups.items()],
                        return_exceptions=True,
                    )

                    if candles_map:
                        fired_jobs = await asyncio.to_thread(
                            self._evaluate_indicator_alerts_sync, candles_map
                        )
                        for job in fired_jobs:
                            await self._dispatch_notifications(job)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(f"[SentinelEngine] Indicator evaluation loop error: {exc}")
            await asyncio.sleep(15.0)

    def _load_active_indicator_specs(self) -> List[Dict[str, Any]]:
        db = SessionLocal()
        try:
            rows = (
                db.query(SentinelAlert)
                .filter(
                    SentinelAlert.status == "active",
                    SentinelAlert.trigger_type.in_(INDICATOR_TRIGGERS),
                )
                .all()
            )
            specs: List[Dict[str, Any]] = []
            for a in rows:
                params = a.params or {}
                tf = str(params.get("timeframe") or "15m")
                if tf not in TIMEFRAME_MS:
                    continue
                specs.append(
                    {
                        "id": a.id,
                        "market": a.market,
                        "symbol": a.symbol,
                        "timeframe": tf,
                        "needed": required_candles(a.trigger_type, params),
                    }
                )
            return specs
        finally:
            db.close()

    def _evaluate_indicator_alerts_sync(
        self, candles_map: Dict[Tuple[str, str, str], List[Any]]
    ) -> List[Dict[str, Any]]:
        db = SessionLocal()
        fired_jobs: List[Dict[str, Any]] = []
        try:
            now = _utc_now()
            alerts: List[SentinelAlert] = (
                db.query(SentinelAlert)
                .filter(
                    SentinelAlert.status == "active",
                    SentinelAlert.trigger_type.in_(INDICATOR_TRIGGERS),
                )
                .all()
            )
            dirty = False

            for alert in alerts:
                exp = _ensure_utc(alert.expires_at)
                if exp is not None and now >= exp:
                    alert.status = "expired"
                    alert.armed = False
                    dirty = True
                    continue

                params = alert.params or {}
                tf = str(params.get("timeframe") or "15m")
                candles = candles_map.get((alert.market, alert.symbol, tf))
                if not candles:
                    continue

                last_bar_ts = float(candles[-1][0])
                if alert.last_evaluated_bar is not None and last_bar_ts <= float(alert.last_evaluated_bar):
                    continue

                result = evaluate_indicator(alert.trigger_type, params, candles)
                alert.last_evaluated_bar = last_bar_ts
                dirty = True

                if result.insufficient_data:
                    alert.last_error = result.detail
                    continue
                if alert.last_error:
                    alert.last_error = None

                if not result.fired:
                    continue

                # Cooldown check for recurring indicator rules
                last_trig = _ensure_utc(alert.last_triggered_at)
                if alert.frequency == "rearm" and last_trig is not None:
                    cooldown = timedelta(minutes=max(1, int(alert.cooldown_minutes or 15)))
                    if now - last_trig < cooldown:
                        continue

                snap = sentinel_market_feed.get_ticker(alert.market, alert.symbol)
                live_price = snap.price if snap else float(candles[-1][4])

                job = self._record_trigger(
                    db=db,
                    alert=alert,
                    now=now,
                    live_price=live_price,
                    observed_value=result.value,
                    reading_detail=f"{result.detail} (Close ${float(candles[-1][4]):,.6g}).",
                )
                fired_jobs.append(job)

            if dirty:
                db.commit()
                for job in fired_jobs:
                    alert_obj = job.pop("alert_obj")
                    event_obj = job.pop("event_obj")
                    db.refresh(alert_obj)
                    db.refresh(event_obj)
                    job["alert_payload"] = serialize_alert(alert_obj)
                    job["event_payload"] = serialize_event(
                        event_obj,
                        alert_obj.base_asset,
                        alert_obj.quote_asset,
                    )
            return fired_jobs
        finally:
            db.close()

    # ── Shared Trigger Recording & Multi-Channel Dispatch ─────────────────────

    def _record_trigger(
        self,
        db: Session,
        alert: SentinelAlert,
        now: datetime,
        live_price: float,
        observed_value: Optional[float],
        reading_detail: str,
    ) -> Dict[str, Any]:
        condition_label = describe_rule(alert.trigger_type, alert.params or {})
        display_symbol = f"{alert.base_asset}/{alert.quote_asset}"
        market_tag = "PERP" if alert.market == "futures" else "SPOT"
        title = f"Sentinel Triggered: {display_symbol} ({market_tag})"
        note_suffix = f" Note: {alert.note}" if alert.note else ""
        message = f"{condition_label} — {reading_detail}{note_suffix}"

        alert.trigger_count = int(alert.trigger_count or 0) + 1
        alert.last_triggered_at = now
        alert.last_triggered_price = live_price
        alert.last_triggered_value = observed_value
        alert.last_error = None
        if alert.frequency == "once":
            alert.status = "triggered"
            alert.armed = False
        else:
            # Keep active, disarm until condition resets (for ticker rules)
            alert.armed = False

        event = SentinelAlertEvent(
            alert_id=alert.id,
            user_id=alert.user_id,
            market=alert.market,
            symbol=alert.symbol,
            trigger_type=alert.trigger_type,
            title=title,
            message=message,
            price=live_price,
            value=observed_value,
            channels_delivered=[],
        )
        db.add(event)
        db.flush()

        user = db.query(User).filter(User.id == alert.user_id).first()
        user_email = user.email if user else None

        return {
            "alert_obj": alert,
            "event_obj": event,
            "event_id": event.id,
            "alert_id": alert.id,
            "user_id": alert.user_id,
            "user_email": user_email,
            "symbol": alert.symbol,
            "display_symbol": display_symbol,
            "market": alert.market,
            "trigger_type": alert.trigger_type,
            "condition_label": condition_label,
            "title": title,
            "message": message,
            "price": live_price,
            "value": observed_value,
            "channels": list(alert.channels or ["in_app"]),
            "trigger_count": alert.trigger_count,
            "alert_payload": None,
            "event_payload": None,
        }

    async def _dispatch_notifications(self, job: Dict[str, Any]) -> None:
        delivered: List[str] = []
        channels = job.get("channels") or ["in_app"]
        user_id = job["user_id"]

        # 1. In-App Notification (DB + Redis -> /ws/notifications)
        if "in_app" in channels:
            try:
                from app.services.system_notification_service import SystemNotificationService

                await SystemNotificationService.emit(
                    user_id=user_id,
                    category="market_alerts",
                    event_type="price_alert" if job["trigger_type"] in TICKER_TRIGGERS else "indicator_alert",
                    severity="warning",
                    title=job["title"],
                    message=job["message"],
                    meta={
                        "symbol": job["display_symbol"],
                        "raw_symbol": job["symbol"],
                        "market": job["market"],
                        "price": job["price"],
                        "value": job["value"],
                        "condition": job["condition_label"],
                        "alert_id": job["alert_id"],
                    },
                    dedup_key=f"sentinel_{job['alert_id']}_{job['trigger_count']}",
                )
                delivered.append("in_app")
            except Exception as exc:
                logger.warning(f"[SentinelDispatch] In-app emit failed: {exc}")

        # 2. Telegram Dispatch (uses existing NotificationService)
        if "telegram" in channels:
            try:
                from app.services.notification import NotificationService

                def _has_telegram() -> bool:
                    db = SessionLocal()
                    try:
                        snap = NotificationService._get_cached_user_settings(db, user_id)
                        if not snap or not snap.get("is_enabled"):
                            return False
                        return bool(snap.get("telegram_chat_id"))
                    finally:
                        db.close()

                if await asyncio.to_thread(_has_telegram):
                    db = SessionLocal()
                    try:
                        tg_msg = (
                            f"🛡️ <b>{html.escape(str(job['title']))}</b>\n"
                            f"<b>Rule:</b> {html.escape(str(job['condition_label']))}\n"
                            f"<b>Price:</b> ${job['price']:,.6g}\n"
                            f"{html.escape(str(job['message']))}"
                        )
                        await NotificationService.send_message(
                            db=db,
                            user_id=user_id,
                            message=tg_msg,
                            parse_mode="HTML",
                            skip_in_app=True,
                        )
                        delivered.append("telegram")
                    finally:
                        db.close()
            except Exception as exc:
                logger.warning(f"[SentinelDispatch] Telegram send failed: {exc}")

        # 3. Email Dispatch (if configured)
        if "email" in channels and job.get("user_email"):
            try:
                from app.email_utils import send_sentinel_alert_email

                sent = await send_sentinel_alert_email(
                    email=job["user_email"],
                    title=job["title"],
                    symbol=job["display_symbol"],
                    market=job["market"],
                    condition_label=job["condition_label"],
                    details=job["message"],
                    price=job["price"],
                )
                if sent:
                    delivered.append("email")
            except Exception as exc:
                logger.warning(f"[SentinelDispatch] Email send failed: {exc}")

        # Persist delivered channel tags back onto SentinelAlertEvent
        if delivered:
            def _update_delivered() -> None:
                db = SessionLocal()
                try:
                    ev = db.query(SentinelAlertEvent).filter(SentinelAlertEvent.id == job["event_id"]).first()
                    if ev:
                        ev.channels_delivered = delivered
                        db.commit()
                finally:
                    db.close()

            await asyncio.to_thread(_update_delivered)
            if job.get("event_payload"):
                job["event_payload"]["channels_delivered"] = delivered

        # 4. Push live update to user's open Sentinels tab via /ws/sentinels
        await self.push_user_event(
            user_id,
            {
                "type": "sentinel_triggered",
                "alert": job.get("alert_payload"),
                "event": job.get("event_payload"),
            },
        )


sentinel_engine = SentinelEngine()
