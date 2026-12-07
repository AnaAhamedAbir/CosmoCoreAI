"""
Real-Time User Order Stream
===========================
Maintains lightweight on-demand ccxt.pro `watch_orders()` WebSocket streams per
active (api_key_id, market_mode) so cancellations, fills, and OCO/OTOCO sibling
updates on Binance/exchanges invalidate `_OPEN_ORDERS_CACHE` and push an
`order_sync` event to the user's already-open `/ws/notifications` socket in <50ms.
"""

import asyncio
import json
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

import redis.asyncio as aioredis
from app.core.config import settings
from app.services.websocket_manager import manager

logger = logging.getLogger(__name__)

IDLE_TIMEOUT_SECONDS = 1500  # 25 minutes of inactivity stops background stream
TERMINAL_STATUSES = {"canceled", "cancelled", "expired", "rejected", "closed", "filled"}
OPEN_STATUSES = {"open", "new"}

# Key: (api_key_id, market_mode) -> {"task": asyncio.Task, "last_active": float, "user_id": int, "symbol": str | None}
_active_streams: Dict[Tuple[int, str], Dict[str, Any]] = {}
_redis_pub: Optional[aioredis.Redis] = None
# Order IDs recently replaced by edit_order (cancelReplace) or TP consolidation — suppress false WS removal flicker
# `_replaced_order_ttl` preserves plain `oid` keys for legacy callers/tests; `_scoped_replaced_ttl` & `_unscoped_replaced_ttl`
# enforce strict multi-tenant (api_key_id, symbol) isolation so User A's edit never masks User B's cancel!
_replaced_order_ttl: Dict[Any, float] = {}
_scoped_replaced_ttl: Dict[Tuple[Optional[int], Optional[str], str], float] = {}
_unscoped_replaced_ttl: Dict[str, float] = {}
# Replacement mapping: (api_key_id, symbol_norm, old_order_id) -> (new_order_id, expire_ts)
_replaced_order_map: Dict[Any, Tuple[str, float]] = {}


def _norm_rep_sym(symbol: Optional[str]) -> Optional[str]:
    return str(symbol).strip().upper() if symbol else None


def _rep_lookup_keys(order_id: str, api_key_id: Optional[int] = None, symbol: Optional[str] = None) -> List[Any]:
    oid_s = str(order_id)
    ak = int(api_key_id) if api_key_id is not None else None
    sym = _norm_rep_sym(symbol)
    keys: List[Any] = []
    if ak is not None and sym is not None:
        keys.append((ak, sym, oid_s))
    if ak is not None:
        keys.append((ak, None, oid_s))
    if sym is not None:
        keys.append((None, sym, oid_s))
    keys.append(oid_s)
    return keys


def mark_order_replaced(
    old_order_id: Optional[str],
    ttl_seconds: float = 10.0,
    api_key_id: Optional[int] = None,
    symbol: Optional[str] = None,
) -> None:
    if old_order_id:
        now = time.time()
        oid_s = str(old_order_id)
        exp_ts = now + float(ttl_seconds)
        ak = int(api_key_id) if api_key_id is not None else None
        sym = _norm_rep_sym(symbol)
        _replaced_order_ttl[oid_s] = max(_replaced_order_ttl.get(oid_s, 0.0), exp_ts)
        if ak is not None or sym is not None:
            key = (ak, sym, oid_s)
            _scoped_replaced_ttl[key] = max(_scoped_replaced_ttl.get(key, 0.0), exp_ts)
            if ak is not None and sym is not None:
                key_ak = (ak, None, oid_s)
                _scoped_replaced_ttl[key_ak] = max(_scoped_replaced_ttl.get(key_ak, 0.0), exp_ts)
        else:
            _unscoped_replaced_ttl[oid_s] = max(_unscoped_replaced_ttl.get(oid_s, 0.0), exp_ts)
        if len(_replaced_order_ttl) > 2000:
            for k, exp in list(_replaced_order_ttl.items()):
                if exp <= now:
                    _replaced_order_ttl.pop(k, None)
        if len(_scoped_replaced_ttl) > 2000:
            for k, exp in list(_scoped_replaced_ttl.items()):
                if exp <= now:
                    _scoped_replaced_ttl.pop(k, None)
        if len(_unscoped_replaced_ttl) > 2000:
            for k, exp in list(_unscoped_replaced_ttl.items()):
                if exp <= now:
                    _unscoped_replaced_ttl.pop(k, None)


def is_order_replaced(
    order_id: Optional[str],
    api_key_id: Optional[int] = None,
    symbol: Optional[str] = None,
) -> bool:
    """Non-destructive multi-tenant check whether `order_id` was recently canceled as part of an edit/consolidation replace."""
    if not order_id:
        return False
    oid_s = str(order_id)
    now = time.time()
    ak = int(api_key_id) if api_key_id is not None else None
    sym = _norm_rep_sym(symbol)

    scoped_keys = []
    if ak is not None and sym is not None:
        scoped_keys.append((ak, sym, oid_s))
    if ak is not None:
        scoped_keys.append((ak, None, oid_s))
    if sym is not None:
        scoped_keys.append((None, sym, oid_s))

    for skey in scoped_keys:
        exp = _scoped_replaced_ttl.get(skey, 0.0)
        if exp > now:
            return True
        if exp:
            _scoped_replaced_ttl.pop(skey, None)
        mapped = _replaced_order_map.get(skey)
        if mapped and mapped[1] > now:
            return True
        if mapped:
            _replaced_order_map.pop(skey, None)

    # Check explicitly unscoped marks (callers that didn't pass api_key_id/symbol)
    u_exp = _unscoped_replaced_ttl.get(oid_s, 0.0)
    if u_exp > now:
        return True
    if u_exp:
        _unscoped_replaced_ttl.pop(oid_s, None)
    u_map = _replaced_order_map.get(oid_s)
    if u_map and u_map[1] > now:
        return True
    if u_map:
        _replaced_order_map.pop(oid_s, None)

    # Only check unscoped legacy dict when caller itself passed no tenant scope
    if ak is None and sym is None:
        leg_exp = _replaced_order_ttl.get(oid_s, 0.0)
        if leg_exp > now:
            return True
        if leg_exp:
            _replaced_order_ttl.pop(oid_s, None)
    return False


def record_order_replacement(
    old_order_id: Optional[str],
    new_order_id: Optional[str],
    ttl_seconds: float = 180.0,
    api_key_id: Optional[int] = None,
    symbol: Optional[str] = None,
) -> None:
    """Record `old_order_id -> new_order_id` replacement scoped to (api_key_id, symbol) for multi-tenant safety."""
    if not old_order_id or not new_order_id:
        return
    old_s, new_s = str(old_order_id), str(new_order_id)
    if old_s == new_s:
        return
    now = time.time()
    ak = int(api_key_id) if api_key_id is not None else None
    sym = _norm_rep_sym(symbol)
    key: Any = (ak, sym, old_s) if (ak is not None or sym is not None) else old_s
    _replaced_order_map[key] = (new_s, now + float(ttl_seconds))
    ttl_short = min(float(ttl_seconds), 15.0)
    if ak is not None or sym is not None:
        _scoped_replaced_ttl[(ak, sym, old_s)] = max(_scoped_replaced_ttl.get((ak, sym, old_s), 0.0), now + ttl_short)
    else:
        _unscoped_replaced_ttl[old_s] = max(_unscoped_replaced_ttl.get(old_s, 0.0), now + ttl_short)
    _replaced_order_ttl[old_s] = max(_replaced_order_ttl.get(old_s, 0.0), now + ttl_short)
    if len(_replaced_order_map) > 2000:
        for k, (_, exp) in list(_replaced_order_map.items()):
            if exp <= now:
                _replaced_order_map.pop(k, None)


def resolve_replaced_order_id(
    order_id: Optional[str],
    api_key_id: Optional[int] = None,
    symbol: Optional[str] = None,
) -> Optional[str]:
    """Follow any recorded replacement chain (`A -> B -> C`) for this (api_key_id, symbol) and return the latest order ID."""
    if not order_id:
        return None
    curr = str(order_id)
    now = time.time()
    visited = {curr}
    while True:
        found_next = None
        for key in _rep_lookup_keys(curr, api_key_id=api_key_id, symbol=symbol):
            mapped = _replaced_order_map.get(key)
            if not mapped:
                continue
            nxt, exp = mapped
            if exp <= now:
                _replaced_order_map.pop(key, None)
                continue
            found_next = nxt
            break
        if not found_next or found_next in visited:
            break
        visited.add(found_next)
        curr = found_next
    return curr


async def _get_redis_pub() -> Optional[aioredis.Redis]:
    global _redis_pub
    try:
        if _redis_pub is None:
            _redis_pub = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
        return _redis_pub
    except Exception as exc:
        logger.debug(f"[UserOrderStream] Redis init notice: {exc}")
        return None


async def publish_order_sync_event(
    user_id: Optional[int],
    event: str,
    api_key_id: int,
    symbol: Optional[str] = None,
    order_id: Optional[str] = None,
    order_ids: Optional[List[str]] = None,
    status: Optional[str] = None,
    order: Optional[Dict[str, Any]] = None,
    orders: Optional[List[Dict[str, Any]]] = None,
    replace_id: Optional[str] = None,
) -> None:
    """Publish a lightweight order_sync event to the user's notification WebSocket channel."""
    if not user_id:
        return
    payload: Dict[str, Any] = {
        "target_user_id": int(user_id),
        "type": "order_sync",
        "event": event,
        "api_key_id": int(api_key_id),
        "symbol": symbol,
        "order_id": str(order_id) if order_id else None,
        "order_ids": [str(x) for x in order_ids if x] if order_ids else None,
        "status": status,
        "order": order,
        "orders": orders,
        "replace_id": str(replace_id) if replace_id else None,
        "ts": time.time(),
    }
    try:
        redis = await _get_redis_pub()
        if redis is not None:
            await redis.publish("app_notifications", json.dumps(payload))
            return
    except Exception as exc:
        logger.debug(f"[UserOrderStream] Redis publish notice: {exc}")

    try:
        await manager.broadcast(payload, f"user_notif_{int(user_id)}")
    except Exception:
        pass


def _resolve_market_mode(symbol: Optional[str], is_futures: bool) -> str:
    if not is_futures:
        return "spot"
    sym_u = str(symbol or "").upper()
    if ":" in sym_u:
        settle = sym_u.split(":", 1)[1]
        if settle not in ("USDT", "USDC", "BUSD", "FDUSD"):
            return "inverse"
    return "swap"


def _is_internal_disaster_sl_id(
    api_key_id: int,
    oid: str,
    symbol: Optional[str] = None,
    side: Optional[str] = None,
    raw_type: Optional[str] = None,
) -> bool:
    """True when `oid` is an internal backup Disaster SL order (hidden from chart overlay)."""
    if not oid:
        return False
    oid_s = str(oid)
    try:
        from app.services.bracket_order_service import BracketOrderService
        from app.services.manual_smart_chase_executor import ACTIVE_SMART_CHASES

        if BracketOrderService.is_internal_disaster_sl_event(
            api_key_id=api_key_id,
            symbol=symbol,
            side=side,
            order_id=oid_s,
            raw_type=raw_type,
        ):
            return True

        for cdata in list(ACTIVE_SMART_CHASES.values()):
            if str(cdata.get("disaster_sl_order_id") or "") == oid_s:
                return True
    except Exception:
        pass
    return False


def _has_live_sl_or_entry_for_tp(api_key_id: int, oid: str) -> bool:
    """
    True if `oid` is a TP order that still has an active Software SL monitor or an
    in-flight entry monitor/SmartPeg. In that case, the SL monitor owns position
    reconciliation and will emit SL chart removal once the exchange position is 0.
    """
    if not oid:
        return False
    oid_s = str(oid)
    try:
        from app.services.bracket_order_service import BracketOrderService

        matched_entry_ids = set()
        for eb_data in list(BracketOrderService.ACTIVE_ENTRY_BRACKETS.values()):
            if not isinstance(eb_data, dict) or eb_data.get("cancelled"):
                continue
            km = eb_data.get("api_key_id") is None or int(eb_data.get("api_key_id")) == int(api_key_id)
            if km and str(eb_data.get("tp_order_id") or "") == oid_s:
                eb_entry = str(eb_data.get("entry_order_id") or "")
                if eb_entry:
                    matched_entry_ids.add(eb_entry)
                if eb_entry and BracketOrderService._has_active_entry_fill_pending(api_key_id, eb_data.get("symbol", ""), eb_entry):
                    return True

        for sdata in list(BracketOrderService.ACTIVE_SOFTWARE_SL.values()):
            if not isinstance(sdata, dict) or sdata.get("cancelled") or sdata.get("status") != "monitoring":
                continue
            km = sdata.get("api_key_id") is None or int(sdata.get("api_key_id")) == int(api_key_id)
            if not km:
                continue
            s_tp = str(sdata.get("tp_order_id") or "")
            s_tp_resolved = resolve_replaced_order_id(s_tp, api_key_id=api_key_id, symbol=sdata.get("symbol")) if s_tp else None
            s_entry = str(sdata.get("entry_order_id") or "")
            if s_tp == oid_s or s_tp_resolved == oid_s or (s_entry and s_entry in matched_entry_ids):
                return True
    except Exception:
        pass
    return False


def _collect_related_bracket_ids(api_key_id: int, oid: str) -> List[str]:
    """Return any software SL / entry bracket / smart chase IDs linked to `oid`."""
    related = [oid] if oid else []
    if not oid:
        return related
    try:
        from app.services.bracket_order_service import BracketOrderService
        from app.services.manual_smart_chase_executor import ACTIVE_SMART_CHASES

        oid_s = str(oid)
        for bid, sdata in list(BracketOrderService.ACTIVE_SOFTWARE_SL.items()):
            km = sdata.get("api_key_id") is None or int(sdata.get("api_key_id")) == int(api_key_id)
            if not km:
                continue
            vals = {
                str(bid),
                str(sdata.get("tp_order_id") or ""),
                str(sdata.get("disaster_sl_order_id") or ""),
                str(sdata.get("entry_order_id") or ""),
            }
            if oid_s in vals:
                for v in vals:
                    if v and v not in related:
                        related.append(v)

        for eb_id, eb_data in list(BracketOrderService.ACTIVE_ENTRY_BRACKETS.items()):
            km = eb_data.get("api_key_id") is None or int(eb_data.get("api_key_id")) == int(api_key_id)
            if not km:
                continue
            vals = {
                str(eb_id),
                str(eb_data.get("tp_order_id") or ""),
                str(eb_data.get("entry_order_id") or ""),
            }
            if oid_s in vals:
                for v in vals:
                    if v and v not in related:
                        related.append(v)

        for cid, cdata in list(ACTIVE_SMART_CHASES.items()):
            vals = {
                str(cid),
                str(cdata.get("tp_order_id") or ""),
                str(cdata.get("disaster_sl_order_id") or ""),
            }
            if oid_s in vals:
                for v in vals:
                    if v and v not in related:
                        related.append(v)
    except Exception:
        pass
    return related


async def _stream_worker(
    stream_key: Tuple[int, str],
    user_id: int,
    exchange_name: str,
    encrypted_api_key: str,
    encrypted_secret: str,
    encrypted_passphrase: Optional[str],
    is_futures: bool,
) -> None:
    from app.core.security import decrypt_key
    from app.services.exchange_pool import get_or_create_exchange
    from app.services.manual_trade_service import ManualTradeService

    api_key_id, market_mode = stream_key
    seen_statuses: Dict[str, str] = {}
    backoff = 1.0

    try:
        dec_key = decrypt_key(encrypted_api_key)
        dec_sec = decrypt_key(encrypted_secret)
        dec_pass = None
        if encrypted_passphrase:
            try:
                dec_pass = decrypt_key(encrypted_passphrase)
            except Exception:
                dec_pass = encrypted_passphrase
    except Exception as exc:
        logger.debug(f"[UserOrderStream] Credential decode error for key={api_key_id}: {exc}")
        _active_streams.pop(stream_key, None)
        return

    logger.info(f"[UserOrderStream] Starting stream for key={api_key_id} mode={market_mode} ({exchange_name})")

    try:
        while True:
            entry = _active_streams.get(stream_key)
            if not entry or (time.time() - entry.get("last_active", 0.0)) > IDLE_TIMEOUT_SECONDS:
                logger.info(f"[UserOrderStream] Stopping idle stream for key={api_key_id} mode={market_mode}")
                break

            try:
                exchange = await get_or_create_exchange(
                    api_key_id=api_key_id,
                    exchange_name=exchange_name,
                    decrypted_api_key=dec_key,
                    decrypted_secret=dec_sec,
                    is_futures=is_futures,
                    passphrase=dec_pass,
                    purpose="ws_orders",
                )

                if not getattr(exchange, "has", {}).get("watchOrders"):
                    logger.debug(f"[UserOrderStream] {exchange_name} does not support watchOrders; exiting")
                    break

                watch_symbol = entry.get("symbol") if market_mode == "inverse" else None
                watch_params = {"type": "delivery"} if market_mode == "inverse" else {}

                while True:
                    entry = _active_streams.get(stream_key)
                    if not entry or (time.time() - entry.get("last_active", 0.0)) > IDLE_TIMEOUT_SECONDS:
                        return

                    try:
                        orders = await asyncio.wait_for(
                            exchange.watch_orders(watch_symbol, None, None, watch_params),
                            timeout=60.0,
                        )
                    except asyncio.TimeoutError:
                        continue

                    backoff = 1.0
                    if not orders:
                        continue

                    for o in orders:
                        oid = str(o.get("id") or "")
                        status = str(o.get("status") or "").lower()
                        sym = str(o.get("symbol") or entry.get("symbol") or "")
                        if not oid or not status:
                            continue

                        # Wake any BracketOrderService entry monitor IMMEDIATELY (<1ms) on fill/partial-fill
                        try:
                            filled_val = float(o.get("filled") or 0.0)
                        except (ValueError, TypeError):
                            filled_val = 0.0
                        if status in ("closed", "filled") or filled_val > 0:
                            try:
                                from app.services.bracket_order_service import BracketOrderService
                                mon = BracketOrderService.ACTIVE_ENTRY_MONITORS.get(oid)
                                if isinstance(mon, dict):
                                    mon["ws_order_snapshot"] = o
                                    fill_ev = mon.get("fill_event")
                                    if fill_ev and not fill_ev.is_set():
                                        fill_ev.set()
                            except Exception:
                                pass

                        # Wake any active SmartPeg entry monitor IMMEDIATELY (<1ms) on fill, partial-fill, or cancel/expire
                        if status in TERMINAL_STATUSES or filled_val > 0:
                            try:
                                from app.services.smart_peg_entry_executor import ACTIVE_SMART_PEGS
                                for pdata in list(ACTIVE_SMART_PEGS.values()):
                                    if str(pdata.get("current_order_id") or "") == oid:
                                        pdata["ws_order_snapshot"] = o
                                        ev = pdata.get("order_event")
                                        if ev and not ev.is_set():
                                            ev.set()
                            except Exception:
                                pass
                            try:
                                from app.services.manual_smart_chase_executor import ACTIVE_SMART_CHASES
                                for cdata in list(ACTIVE_SMART_CHASES.values()):
                                    if str(cdata.get("current_order_id") or "") == oid:
                                        cdata["ws_order_snapshot"] = o
                                        ev = cdata.get("order_event")
                                        if ev and not ev.is_set():
                                            ev.set()
                            except Exception:
                                pass

                        prev_status = seen_statuses.get(oid)
                        if prev_status == status:
                            continue
                        seen_statuses[oid] = status
                        if len(seen_statuses) > 600:
                            # Keep bounded memory by dropping oldest half
                            for old_k in list(seen_statuses.keys())[:300]:
                                seen_statuses.pop(old_k, None)

                        ManualTradeService.invalidate_open_orders_cache(api_key_id)
                        ManualTradeService.invalidate_wallet_balance_cache(api_key_id)
                        if status in TERMINAL_STATUSES or filled_val > 0:
                            ManualTradeService.invalidate_position_cache(api_key_id, sym or None)

                        if status in TERMINAL_STATUSES:
                            if is_order_replaced(oid, api_key_id=api_key_id, symbol=sym) and status in ("canceled", "cancelled", "expired"):
                                continue
                            # Cancelling/replacing a hidden backup Disaster SL must NEVER remove active TP or Smart Chase SL chart lines
                            if status in ("canceled", "cancelled", "expired", "rejected") and _is_internal_disaster_sl_id(
                                api_key_id, oid, symbol=sym, side=o.get("side"), raw_type=o.get("type")
                            ):
                                continue
                            # Instant (<50ms) WS TP-Fill signal to any linked Software SL monitor (including self-heal via entry_order_id)
                            if status in ("closed", "filled"):
                                try:
                                    from app.services.bracket_order_service import BracketOrderService
                                    matched_eb_entries = set()
                                    for eb_data in list(BracketOrderService.ACTIVE_ENTRY_BRACKETS.values()):
                                        if not isinstance(eb_data, dict) or eb_data.get("cancelled"):
                                            continue
                                        eb_km = eb_data.get("api_key_id") is None or int(eb_data.get("api_key_id")) == int(api_key_id)
                                        if eb_km and str(eb_data.get("tp_order_id") or "") == oid:
                                            eb_ent = str(eb_data.get("entry_order_id") or "")
                                            if eb_ent:
                                                matched_eb_entries.add(eb_ent)
                                    for sdata in list(BracketOrderService.ACTIVE_SOFTWARE_SL.values()):
                                        if not isinstance(sdata, dict) or sdata.get("cancelled") or sdata.get("status") != "monitoring":
                                            continue
                                        s_km = sdata.get("api_key_id") is None or int(sdata.get("api_key_id")) == int(api_key_id)
                                        if not s_km:
                                            continue
                                        s_tp = str(sdata.get("tp_order_id") or "")
                                        s_tp_res = resolve_replaced_order_id(s_tp, api_key_id=api_key_id, symbol=sdata.get("symbol") or sym) if s_tp else None
                                        s_ent = str(sdata.get("entry_order_id") or "")
                                        if s_tp == oid or s_tp_res == oid or (s_ent and s_ent in matched_eb_entries):
                                            sdata["tp_order_id"] = oid
                                            sdata.pop("tp_explicitly_cleared", None)
                                            sdata["ws_tp_filled_order"] = o
                                except Exception:
                                    pass
                            if _has_live_sl_or_entry_for_tp(api_key_id, oid):
                                related_ids = [oid]
                            else:
                                related_ids = _collect_related_bracket_ids(api_key_id, oid)
                                try:
                                    from app.services.bracket_order_service import BracketOrderService
                                    BracketOrderService._mark_entry_bracket_closed(
                                        entry_order_id=(oid if status in ("canceled", "cancelled", "expired", "rejected") else None),
                                        tp_order_id=oid,
                                    )
                                except Exception:
                                    pass
                            await publish_order_sync_event(
                                user_id=user_id,
                                event="order_removed",
                                api_key_id=api_key_id,
                                symbol=sym,
                                order_id=oid,
                                order_ids=related_ids,
                                status=status,
                            )
                        elif status in OPEN_STATUSES:
                            raw_t_open = str(o.get("type") or "").lower()
                            if _is_internal_disaster_sl_id(
                                api_key_id, oid, symbol=sym, side=o.get("side"), raw_type=raw_t_open
                            ):
                                continue
                            order_line = None
                            try:
                                from app.services.bracket_order_service import BracketOrderService
                                px = float(o.get("price") or o.get("stopPrice") or o.get("triggerPrice") or 0.0)
                                amt = float(o.get("amount") or 0.0)
                                rem = float(o.get("remaining") if o.get("remaining") is not None else max(0.0, amt - filled_val))
                                if px > 0 and amt > 0:
                                    is_tp = ("take_profit" in raw_t_open) or (oid in BracketOrderService.KNOWN_TP_ORDER_IDS)
                                    is_sl = (not is_tp) and ("stop" in raw_t_open or "trailing" in raw_t_open)
                                    entry_px = 0.0
                                    if is_tp:
                                        for sdata in list(BracketOrderService.ACTIVE_SOFTWARE_SL.values()):
                                            if str(sdata.get("tp_order_id") or "") == oid:
                                                entry_px = float(sdata.get("entry_price") or 0.0)
                                                if entry_px > 0:
                                                    break
                                        if entry_px <= 0:
                                            for eb_data in list(BracketOrderService.ACTIVE_ENTRY_BRACKETS.values()):
                                                if not eb_data.get("cancelled") and str(eb_data.get("tp_order_id") or "") == oid:
                                                    entry_px = float(eb_data.get("entry_price") or 0.0)
                                                    if entry_px > 0:
                                                        break
                                        if entry_px <= 0:
                                            cached_entry = ManualTradeService._ORDER_META_CACHE.get((int(api_key_id), oid))
                                            if cached_entry and isinstance(cached_entry[0], dict):
                                                entry_px = float(cached_entry[0].get("entryPrice") or 0.0)
                                    order_line = {
                                        "id": oid,
                                        "side": str(o.get("side") or "").lower(),
                                        "price": px,
                                        "amount": amt,
                                        "filled": filled_val,
                                        "remaining": rem,
                                        "isSoftwareSL": is_sl,
                                        "mode": "TP" if is_tp else ("STOP" if is_sl else "LIMIT"),
                                        **({"rawType": str(o.get("type"))} if o.get("type") else {}),
                                        **({"entryPrice": entry_px} if entry_px > 0 else {}),
                                    }
                            except Exception:
                                order_line = None
                            await publish_order_sync_event(
                                user_id=user_id,
                                event="order_added",
                                api_key_id=api_key_id,
                                symbol=sym,
                                order_id=oid,
                                status=status,
                                order=order_line,
                            )

            except asyncio.CancelledError:
                raise
            except Exception as exc:
                err_msg = str(exc)
                if "Authentication" in type(exc).__name__ or "-2015" in err_msg or "-2014" in err_msg:
                    logger.warning(f"[UserOrderStream] Stopping stream on auth error for key={api_key_id}: {exc}")
                    break
                logger.debug(f"[UserOrderStream] Stream reconnect for key={api_key_id} ({market_mode}) in {backoff:.1f}s: {exc}")
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2.0, 20.0)
    finally:
        _active_streams.pop(stream_key, None)


def ensure_user_order_stream(
    user_id: Optional[int],
    api_key_record: Any,
    is_futures: bool,
    symbol: Optional[str] = None,
) -> None:
    """
    Idempotently start or refresh the idle timer on a live exchange order stream
    for this user's API key & market mode.
    """
    if not user_id or not api_key_record:
        return
    try:
        api_key_id = int(api_key_record.id)
    except Exception:
        return

    ex_name = str(getattr(api_key_record, "exchange", "") or "").lower()
    if not ex_name:
        return

    market_mode = _resolve_market_mode(symbol, is_futures)
    stream_key = (api_key_id, market_mode)
    existing = _active_streams.get(stream_key)
    if existing and existing.get("task") and not existing["task"].done():
        existing["last_active"] = time.time()
        if symbol:
            existing["symbol"] = symbol
        return

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    task = loop.create_task(
        _stream_worker(
            stream_key=stream_key,
            user_id=int(user_id),
            exchange_name=ex_name,
            encrypted_api_key=api_key_record.api_key,
            encrypted_secret=api_key_record.secret_key,
            encrypted_passphrase=getattr(api_key_record, "passphrase", None),
            is_futures=is_futures,
        )
    )
    _active_streams[stream_key] = {
        "task": task,
        "last_active": time.time(),
        "user_id": int(user_id),
        "symbol": symbol,
    }
