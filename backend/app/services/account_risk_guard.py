"""
Account-Level Daily Max Loss Kill-Switch Service (SaaS Portfolio Risk Guard).

Protects multi-bot users across their entire account:
  - Tracks real-time UTC daily realized PnL per `user_id`.
  - When cumulative daily realized loss breaches `-daily_max_loss_usd`:
      1. Atomically trips today's kill-switch (idempotent per UTC day).
      2. Immediately stops ALL active bots owned by that user (either keeping
         positions intact or market-closing positions based on user config).
      3. Blocks starting new live bots until the user explicitly resets the
         kill-switch or the UTC trading day rolls over.
      4. Emits critical in-app + Telegram notifications.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

VALID_BREACH_ACTIONS = ("stop_all_keep_positions", "stop_all_close_positions")

DEFAULT_RISK_GUARD_CONFIG: Dict[str, Any] = {
    "enabled": False,
    "daily_max_loss_usd": 100.0,
    "action_on_breach": "stop_all_keep_positions",
    "block_new_starts": True,
    "include_paper_trades": False,
}


class AccountRiskGuardService:
    def __init__(self) -> None:
        self._table_ensured: bool = False
        self._config_cache: Dict[int, Dict[str, Any]] = {}
        # In-memory fallback stores keyed by (user_id, utc_date)
        self._daily_pnl_mem: Dict[Tuple[int, str], float] = {}
        self._tripped_mem: Dict[Tuple[int, str], Dict[str, Any]] = {}
        self._breach_locks: Dict[int, asyncio.Lock] = {}

    @staticmethod
    def _utc_day() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")

    @staticmethod
    def _get_sync_redis():
        try:
            from app import utils
            return utils.get_redis_client()
        except Exception:
            return None

    def _ensure_table(self, db=None) -> None:
        if self._table_ensured:
            return
        try:
            from app.models.risk_guard import UserRiskGuard
            bind = getattr(db, "bind", None)
            if bind is None:
                from app.db.session import engine
                bind = engine
            if bind is not None:
                UserRiskGuard.__table__.create(bind=bind, checkfirst=True)
                self._table_ensured = True
        except Exception as exc:
            logger.debug(f"UserRiskGuard table auto-create skipped: {exc}")

    def _get_lock(self, user_id: int) -> asyncio.Lock:
        lock = self._breach_locks.get(user_id)
        if lock is None:
            lock = asyncio.Lock()
            self._breach_locks[user_id] = lock
        return lock

    @staticmethod
    def _normalize_config(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        cfg = dict(DEFAULT_RISK_GUARD_CONFIG)
        if isinstance(raw, dict):
            if "enabled" in raw and raw["enabled"] is not None:
                cfg["enabled"] = bool(raw["enabled"])
            if "daily_max_loss_usd" in raw and raw["daily_max_loss_usd"] is not None:
                try:
                    val = float(raw["daily_max_loss_usd"])
                    cfg["daily_max_loss_usd"] = round(max(1.0, min(1_000_000.0, abs(val))), 2)
                except (TypeError, ValueError):
                    pass
            if raw.get("action_on_breach") in VALID_BREACH_ACTIONS:
                cfg["action_on_breach"] = str(raw["action_on_breach"])
            if "block_new_starts" in raw and raw["block_new_starts"] is not None:
                cfg["block_new_starts"] = bool(raw["block_new_starts"])
            if "include_paper_trades" in raw and raw["include_paper_trades"] is not None:
                cfg["include_paper_trades"] = bool(raw["include_paper_trades"])
        return cfg

    def get_config(self, user_id: int, db=None) -> Dict[str, Any]:
        uid = int(user_id)
        cached = self._config_cache.get(uid)
        if cached is not None:
            return dict(cached)

        # 1. Try Redis cache first (fast across workers)
        r = self._get_sync_redis()
        if r is not None:
            try:
                raw = r.get(f"account_risk:cfg:{uid}")
                if raw:
                    if isinstance(raw, bytes):
                        raw = raw.decode("utf-8")
                    parsed = self._normalize_config(json.loads(raw))
                    self._config_cache[uid] = parsed
                    return dict(parsed)
            except Exception:
                pass

        # 2. Try DB durable store (even when db=None after server restart / Redis flush!)
        owned_session = False
        session = db if (db is not None and hasattr(db, "query")) else None
        if session is None:
            try:
                from app.db.session import SessionLocal
                session = SessionLocal()
                owned_session = True
            except Exception:
                session = None

        if session is not None and hasattr(session, "query"):
            try:
                self._ensure_table(session)
                from app.models.risk_guard import UserRiskGuard
                row = session.query(UserRiskGuard).filter(UserRiskGuard.user_id == uid).first()
                if row is not None and isinstance(getattr(row, "enabled", None), bool):
                    parsed = self._normalize_config({
                        "enabled": row.enabled,
                        "daily_max_loss_usd": row.daily_max_loss_usd,
                        "action_on_breach": row.action_on_breach,
                        "block_new_starts": row.block_new_starts,
                        "include_paper_trades": row.include_paper_trades,
                    })
                    self._config_cache[uid] = parsed
                    if r is not None:
                        try:
                            r.set(f"account_risk:cfg:{uid}", json.dumps(parsed))
                        except Exception:
                            pass
                    return dict(parsed)
            except Exception as exc:
                logger.debug(f"Could not load UserRiskGuard from DB for user {uid}: {exc}")
            finally:
                if owned_session:
                    try:
                        session.close()
                    except Exception:
                        pass

        cfg = dict(DEFAULT_RISK_GUARD_CONFIG)
        self._config_cache[uid] = cfg
        return dict(cfg)

    def update_config(self, user_id: int, updates: Dict[str, Any], db=None) -> Dict[str, Any]:
        uid = int(user_id)
        current = self.get_config(uid, db=db)
        merged = self._normalize_config({**current, **(updates or {})})
        self._config_cache[uid] = merged

        # Persist to DB if session provided
        if db is not None and hasattr(db, "query"):
            try:
                self._ensure_table(db)
                from app.models.risk_guard import UserRiskGuard
                row = db.query(UserRiskGuard).filter(UserRiskGuard.user_id == uid).first()
                if row is None:
                    row = UserRiskGuard(user_id=uid)
                    db.add(row)
                row.enabled = merged["enabled"]
                row.daily_max_loss_usd = merged["daily_max_loss_usd"]
                row.action_on_breach = merged["action_on_breach"]
                row.block_new_starts = merged["block_new_starts"]
                row.include_paper_trades = merged["include_paper_trades"]
                db.commit()
            except Exception as exc:
                logger.warning(f"Failed to persist UserRiskGuard to DB for user {uid}: {exc}")
                try:
                    db.rollback()
                except Exception:
                    pass

        # Persist to Redis fast cache
        r = self._get_sync_redis()
        if r is not None:
            try:
                r.set(f"account_risk:cfg:{uid}", json.dumps(merged))
            except Exception:
                pass

        return dict(merged)

    def _get_daily_pnl(self, user_id: int, day: str) -> float:
        uid = int(user_id)
        r = self._get_sync_redis()
        if r is not None:
            try:
                val = r.get(f"account_risk:daily_pnl:{uid}:{day}")
                if val is not None:
                    if isinstance(val, bytes):
                        val = val.decode("utf-8")
                    fval = float(val)
                    self._daily_pnl_mem[(uid, day)] = fval
                    return fval
            except Exception:
                pass
        return float(self._daily_pnl_mem.get((uid, day), 0.0))

    def _add_daily_pnl(self, user_id: int, day: str, delta_usd: float) -> float:
        uid = int(user_id)
        delta = float(delta_usd)
        r = self._get_sync_redis()
        if r is not None:
            try:
                key = f"account_risk:daily_pnl:{uid}:{day}"
                if hasattr(r, "incrbyfloat"):
                    new_val = float(r.incrbyfloat(key, delta))
                    if hasattr(r, "expire"):
                        r.expire(key, 172800)  # 48h TTL
                    self._daily_pnl_mem[(uid, day)] = new_val
                    return new_val
            except Exception:
                pass
        new_val = float(self._daily_pnl_mem.get((uid, day), 0.0)) + delta
        self._daily_pnl_mem[(uid, day)] = new_val
        return new_val

    def _get_tripped_info(self, user_id: int, day: str) -> Optional[Dict[str, Any]]:
        uid = int(user_id)
        r = self._get_sync_redis()
        if r is not None:
            try:
                raw = r.get(f"account_risk:tripped:{uid}:{day}")
                if raw:
                    if isinstance(raw, bytes):
                        raw = raw.decode("utf-8")
                    parsed = json.loads(raw)
                    self._tripped_mem[(uid, day)] = parsed
                    return parsed
            except Exception:
                pass
        return self._tripped_mem.get((uid, day))

    def _set_tripped_info(self, user_id: int, day: str, info: Dict[str, Any]) -> None:
        uid = int(user_id)
        self._tripped_mem[(uid, day)] = info
        r = self._get_sync_redis()
        if r is not None:
            try:
                key = f"account_risk:tripped:{uid}:{day}"
                r.set(key, json.dumps(info))
                if hasattr(r, "expire"):
                    r.expire(key, 172800)
            except Exception:
                pass

    def get_status(self, user_id: int, db=None) -> Dict[str, Any]:
        uid = int(user_id)
        day = self._utc_day()
        cfg = self.get_config(uid, db=db)
        daily_pnl = round(self._get_daily_pnl(uid, day), 2)
        limit_usd = float(cfg["daily_max_loss_usd"])
        loss_used = round(max(0.0, -daily_pnl), 2)
        remaining = round(max(0.0, limit_usd - loss_used), 2)
        loss_used_pct = round(min(100.0, (loss_used / limit_usd) * 100.0), 1) if limit_usd > 0 else 0.0
        tripped = self._get_tripped_info(uid, day)

        return {
            **cfg,
            "utc_date": day,
            "daily_realized_pnl_usd": daily_pnl,
            "daily_loss_used_usd": loss_used,
            "remaining_loss_budget_usd": remaining,
            "loss_used_pct": loss_used_pct,
            "is_tripped": bool(tripped),
            "tripped_at": tripped.get("tripped_at") if tripped else None,
            "tripped_reason": tripped.get("reason") if tripped else None,
            "bots_stopped_on_breach": int(tripped.get("bots_stopped", 0)) if tripped else 0,
        }

    def check_can_start_bot(
        self,
        user_id: int,
        is_paper_trading: bool = False,
        db=None,
    ) -> Tuple[bool, Optional[str]]:
        uid = int(user_id)
        cfg = self.get_config(uid, db=db)
        if not cfg["enabled"] or not cfg["block_new_starts"]:
            return True, None
        if is_paper_trading and not cfg["include_paper_trades"]:
            return True, None

        day = self._utc_day()
        tripped = self._get_tripped_info(uid, day)
        if tripped:
            reason = tripped.get("reason") or f"Daily max loss limit (${cfg['daily_max_loss_usd']:.2f}) reached."
            return (
                False,
                f"Account Kill-Switch ACTIVE: {reason} Reset the Risk Guard in Settings or BotLab to resume live trading.",
            )
        return True, None

    def reset_kill_switch(
        self,
        user_id: int,
        reset_daily_pnl: bool = True,
        db=None,
    ) -> Dict[str, Any]:
        uid = int(user_id)
        day = self._utc_day()
        self._tripped_mem.pop((uid, day), None)
        if reset_daily_pnl:
            self._daily_pnl_mem[(uid, day)] = 0.0

        r = self._get_sync_redis()
        if r is not None:
            try:
                r.delete(f"account_risk:tripped:{uid}:{day}")
                if reset_daily_pnl:
                    r.delete(f"account_risk:daily_pnl:{uid}:{day}")
            except Exception:
                pass

        return self.get_status(uid, db=db)

    async def record_realized_pnl(
        self,
        user_id: int,
        delta_usd: float,
        bot_id: Optional[int] = None,
        symbol: Optional[str] = None,
        is_paper: bool = False,
        manager=None,
        db=None,
    ) -> Dict[str, Any]:
        uid = int(user_id)
        cfg = self.get_config(uid, db=db)
        if is_paper and not cfg["include_paper_trades"]:
            return {"tripped": False, "ignored_paper": True}

        day = self._utc_day()
        new_pnl = round(self._add_daily_pnl(uid, day, delta_usd), 4)
        limit_usd = float(cfg["daily_max_loss_usd"])

        if not cfg["enabled"] or new_pnl > -abs(limit_usd):
            return {"tripped": False, "daily_realized_pnl_usd": new_pnl}

        # Potential breach — serialize per user so concurrent closes never trigger twice
        async with self._get_lock(uid):
            existing = self._get_tripped_info(uid, day)
            if existing:
                return {"tripped": True, "already_tripped": True, "daily_realized_pnl_usd": new_pnl}

            should_close = cfg["action_on_breach"] == "stop_all_close_positions"
            reason = (
                f"Daily realized PnL (${new_pnl:,.2f}) breached max daily loss limit (-${limit_usd:,.2f})"
                + (f" on {symbol}" if symbol else "")
            )
            tripped_payload = {
                "tripped_at": datetime.now(timezone.utc).isoformat(),
                "reason": reason,
                "daily_realized_pnl_usd": new_pnl,
                "limit_usd": limit_usd,
                "action_on_breach": cfg["action_on_breach"],
                "trigger_bot_id": bot_id,
                "bots_stopped": 0,
            }
            self._set_tripped_info(uid, day, tripped_payload)
            logger.critical(f"🛑 [ACCOUNT KILL-SWITCH] User {uid} BREACHED: {reason}")

            # Stop ALL active bots owned by this user
            stopped_ids = await self._stop_all_user_bots(
                uid,
                liquidate_positions=should_close,
                cancel_exchange_orders=should_close,
                manager=manager,
            )
            tripped_payload["bots_stopped"] = len(stopped_ids)
            self._set_tripped_info(uid, day, tripped_payload)

            # Fire critical in-app + Telegram notifications (best-effort)
            await self._emit_breach_notifications(uid, reason, len(stopped_ids), should_close)

            return {
                "tripped": True,
                "newly_tripped": True,
                "daily_realized_pnl_usd": new_pnl,
                "bots_stopped": len(stopped_ids),
                "stopped_bot_ids": stopped_ids,
                "reason": reason,
            }

    async def _stop_all_user_bots(
        self,
        user_id: int,
        liquidate_positions: bool,
        cancel_exchange_orders: bool,
        manager=None,
    ) -> List[int]:
        if manager is None:
            try:
                from app.services.bot_manager import bot_manager
                manager = bot_manager
            except Exception:
                return []

        target_bot_ids = set()
        # 1. Inspect in-memory active_bots
        for bid, inst in list(getattr(manager, "active_bots", {}).items()):
            if inst == "STARTING":
                continue
            inst_owner = getattr(inst, "owner_id", None)
            if inst_owner is None and getattr(inst, "bot", None) is not None:
                inst_owner = getattr(inst.bot, "owner_id", None)
            if inst_owner is not None and int(inst_owner) == int(user_id):
                target_bot_ids.add(int(bid))

        # 2. Also include any DB-active bots for this user (catches STARTING or zombie rows)
        try:
            from app.db.session import SessionLocal
            from app import models
            db = SessionLocal()
            try:
                rows = (
                    db.query(models.Bot.id)
                    .filter(models.Bot.owner_id == int(user_id), models.Bot.status == "active")
                    .all()
                )
                for r_row in rows:
                    target_bot_ids.add(int(r_row[0]))
            finally:
                db.close()
        except Exception as exc:
            logger.debug(f"DB scan during account kill-switch skipped: {exc}")

        if not target_bot_ids:
            return []

        async def _stop_one(bid: int):
            try:
                res = await manager.stop_bot(
                    bid,
                    liquidate_positions=liquidate_positions,
                    cancel_exchange_orders=cancel_exchange_orders,
                )
                # If liquidation failed on one bot, fall back to stopping without liquidation so kill-switch still halts automation
                if liquidate_positions and isinstance(res, dict) and res.get("status") == "error":
                    logger.error(f"⚠️ Kill-switch market-close failed for bot {bid}; forcing stop to halt new entries.")
                    await manager.stop_bot(bid, liquidate_positions=False, cancel_exchange_orders=False)
                return bid
            except Exception as err:
                logger.error(f"Kill-switch stop_bot error for bot {bid}: {err}")
                return None

        results = await asyncio.gather(*(_stop_one(bid) for bid in sorted(target_bot_ids)), return_exceptions=True)
        return [r for r in results if isinstance(r, int)]

    async def _emit_breach_notifications(
        self,
        user_id: int,
        reason: str,
        stopped_count: int,
        closed_positions: bool,
    ) -> None:
        action_label = "Stopped all bots & closed open positions at market" if closed_positions else "Stopped all bots (open positions kept intact)"
        msg = f"{reason}\nAction: {action_label} ({stopped_count} bot(s) stopped)."
        try:
            from app.services.system_notification_service import SystemNotificationService
            await SystemNotificationService.emit(
                user_id=user_id,
                category="wallhunter",
                title="🛑 Account Daily Max Loss Kill-Switch Triggered",
                message=msg,
                event_type="account_kill_switch",
                severity="critical",
                meta={"stopped_count": stopped_count, "closed_positions": closed_positions},
            )
        except Exception:
            pass

        try:
            from app.db.session import SessionLocal
            from app.services.notification import NotificationService
            db = SessionLocal()
            try:
                await NotificationService.send_message(
                    db,
                    user_id,
                    f"🛑 **ACCOUNT KILL-SWITCH TRIGGERED**\n{msg}",
                    in_app_category="wallhunter",
                )
            finally:
                db.close()
        except Exception:
            pass

    def schedule_realized_pnl_record(
        self,
        user_id: Optional[int],
        delta_usd: float,
        bot_id: Optional[int] = None,
        symbol: Optional[str] = None,
        is_paper: bool = False,
    ) -> None:
        """Fire-and-forget async hook safe to invoke from synchronous PnL setters."""
        if not user_id or not delta_usd:
            return
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(
                self.record_realized_pnl(
                    user_id=int(user_id),
                    delta_usd=float(delta_usd),
                    bot_id=bot_id,
                    symbol=symbol,
                    is_paper=bool(is_paper),
                )
            )
        except RuntimeError:
            # No running event loop (e.g. synchronous unit test) — update daily PnL synchronously
            cfg = self.get_config(int(user_id))
            if not (is_paper and not cfg["include_paper_trades"]):
                self._add_daily_pnl(int(user_id), self._utc_day(), float(delta_usd))


account_risk_guard = AccountRiskGuardService()
