"""
SaaS Production Hybrid Per-User Live Log Streamer & Ring Buffer
===============================================================
Designed for 128 MB Redis budget (save="", appendonly=no, allkeys-lru):
- Online users get a strictly bounded 40-line ring buffer (max 280 chars/line,
  5-minute TTL, deleted immediately on explicit logout).
- When the Owner opens Live Logs for a user, Watch Mode activates so ALL verbose
  service logs stream in real time over Redis Pub/Sub (0 bytes stored RAM).
- Seamlessly merges API, WebSocket, Celery worker, and active Bot logs into a
  single normalized timeline filtered strictly to services the user actually uses.
"""

import json
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app import utils
from app.core.redis import redis_manager
from app.core.user_log_context import redact_sensitive_text

logger = logging.getLogger(__name__)

USER_LOG_RING_PREFIX = "user_logs:ring:"
USER_LOG_STREAM_PREFIX = "user_logs:stream:"
USER_LOG_WATCH_PREFIX = "user_logs:watch:"

USER_LOG_MAX_RING_LINES = 40
USER_LOG_RING_TTL_SEC = 300       # 5 minutes auto-expiry
USER_LOG_WATCH_TTL_SEC = 90       # Renewed every ~30s while Owner drawer is open
USER_LOG_MAX_MSG_CHARS = 280
_WATCH_CACHE_TTL_SEC = 2.0
_WATCH_CACHE_MAX = 2048

_watch_cache_lock = threading.Lock()
# user_id -> (monotonic_ts, is_watched)
_watch_cache: Dict[int, Tuple[float, bool]] = {}


def ring_key(user_id: int) -> str:
    return f"{USER_LOG_RING_PREFIX}{int(user_id)}"


def stream_channel(user_id: int) -> str:
    return f"{USER_LOG_STREAM_PREFIX}{int(user_id)}"


def watch_key(user_id: int) -> str:
    return f"{USER_LOG_WATCH_PREFIX}{int(user_id)}"


def _set_local_watch_cache(user_id: int, watched: bool) -> None:
    with _watch_cache_lock:
        if len(_watch_cache) >= _WATCH_CACHE_MAX:
            _watch_cache.clear()
        _watch_cache[int(user_id)] = (time.monotonic(), bool(watched))


def is_user_logs_watched(user_id: int, redis_client: Any = None) -> bool:
    """Fast 2s-cached check for whether an Owner is actively streaming this user's logs."""
    uid = int(user_id)
    now_mono = time.monotonic()
    with _watch_cache_lock:
        cached = _watch_cache.get(uid)
        if cached is not None and (now_mono - cached[0]) < _WATCH_CACHE_TTL_SEC:
            return cached[1]

    watched = False
    try:
        r = redis_client or utils.get_redis_client()
        raw = r.get(watch_key(uid))
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8", errors="ignore")
        watched = bool(raw and int(raw) > 0)
    except Exception:
        watched = False

    _set_local_watch_cache(uid, watched)
    return watched


def start_watching_user_logs_sync(user_id: int) -> None:
    """Increment active watcher reference count for a user and set safety TTL."""
    uid = int(user_id)
    try:
        r = utils.get_redis_client()
        key = watch_key(uid)
        pipe = r.pipeline(transaction=False)
        pipe.incr(key)
        pipe.expire(key, USER_LOG_WATCH_TTL_SEC)
        pipe.execute()
        _set_local_watch_cache(uid, True)
    except Exception as exc:
        logger.debug(f"[UserLogs] start_watching failed for user {uid}: {exc}")


def renew_watching_user_logs_sync(user_id: int) -> None:
    """Refresh watch TTL while an Owner WebSocket stream remains connected."""
    uid = int(user_id)
    try:
        r = utils.get_redis_client()
        key = watch_key(uid)
        if r.exists(key):
            r.expire(key, USER_LOG_WATCH_TTL_SEC)
        else:
            r.set(key, "1", ex=USER_LOG_WATCH_TTL_SEC)
        _set_local_watch_cache(uid, True)
    except Exception as exc:
        logger.debug(f"[UserLogs] renew_watching failed for user {uid}: {exc}")


def stop_watching_user_logs_sync(user_id: int) -> None:
    """Decrement watcher refcount; remove key cleanly when last watcher disconnects."""
    uid = int(user_id)
    try:
        r = utils.get_redis_client()
        key = watch_key(uid)
        remaining = int(r.decr(key))
        if remaining <= 0:
            r.delete(key)
            _set_local_watch_cache(uid, False)
        else:
            r.expire(key, USER_LOG_WATCH_TTL_SEC)
            _set_local_watch_cache(uid, True)
    except Exception as exc:
        logger.debug(f"[UserLogs] stop_watching failed for user {uid}: {exc}")


def clear_user_logs_sync(user_id: Optional[int]) -> None:
    """Free the user's Redis ring buffer immediately on explicit logout."""
    if not user_id:
        return
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return
    try:
        r = utils.get_redis_client()
        r.delete(ring_key(uid))
    except Exception as exc:
        logger.debug(f"[UserLogs] clear_user_logs failed for user {uid}: {exc}")


def build_user_log_entry(
    user_id: int,
    service: str,
    level: str,
    message: str,
    source: str = "api",
    ts: Optional[str] = None,
) -> Dict[str, Any]:
    """Create a compact, redacted, strictly bounded log entry dict."""
    norm_level = (level or "INFO").upper()
    if norm_level not in ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"):
        norm_level = "INFO"

    clean_msg = redact_sensitive_text((message or "").strip())
    # Keep single-line concise view while preserving root cause
    clean_msg = " ".join(clean_msg.splitlines())
    if len(clean_msg) > USER_LOG_MAX_MSG_CHARS:
        clean_msg = clean_msg[: USER_LOG_MAX_MSG_CHARS - 1] + "…"

    return {
        "ts": ts or datetime.now(timezone.utc).isoformat(),
        "user_id": int(user_id),
        "service": (service or "Backend")[:32],
        "level": norm_level,
        "source": (source or "api")[:16],
        "message": clean_msg,
    }


def emit_user_log_sync(
    user_id: Optional[int],
    service: Optional[str],
    level: str,
    message: str,
    source: str = "api",
    store_in_ring: bool = True,
    verbose_only_when_watched: bool = False,
    redis_client: Any = None,
) -> Optional[Dict[str, Any]]:
    """
    Emit a per-user backend log event using Hybrid Mode:
    - Always stores concise events (API summary, WS, Celery milestones, WARNING/ERROR)
      into the bounded 40-line 5-minute Redis ring buffer.
    - When `verbose_only_when_watched=True` (for detailed INFO backend logger lines),
      skips Redis completely unless an Owner is actively watching this user.
    - Publishes to `user_logs:stream:{user_id}` ONLY while watched (0 stored RAM).
    """
    if not user_id or not service or not message or not message.strip():
        return None
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return None

    norm_level = (level or "INFO").upper()
    try:
        r = redis_client or utils.get_redis_client()
        watched = is_user_logs_watched(uid, redis_client=r)

        if verbose_only_when_watched and norm_level not in ("WARNING", "ERROR", "CRITICAL") and not watched:
            return None

        entry = build_user_log_entry(
            user_id=uid,
            service=service,
            level=norm_level,
            message=message,
            source=source,
        )
        if not entry["message"]:
            return None

        payload_str = json.dumps(entry, separators=(",", ":"))
        pipe = r.pipeline(transaction=False)
        did_write = False

        if store_in_ring and (not verbose_only_when_watched or norm_level in ("WARNING", "ERROR", "CRITICAL")):
            rkey = ring_key(uid)
            pipe.rpush(rkey, payload_str)
            pipe.ltrim(rkey, -USER_LOG_MAX_RING_LINES, -1)
            pipe.expire(rkey, USER_LOG_RING_TTL_SEC)
            did_write = True

        if watched:
            pipe.publish(stream_channel(uid), payload_str)
            did_write = True

        if did_write:
            pipe.execute()

        return entry
    except Exception as exc:
        logger.debug(f"[UserLogs] emit failed for user {uid}: {exc}")
        return None


async def is_user_logs_watched_async(user_id: int) -> bool:
    """Non-blocking async check for whether an Owner is watching this user's logs."""
    uid = int(user_id)
    now_mono = time.monotonic()
    with _watch_cache_lock:
        cached = _watch_cache.get(uid)
        if cached is not None and (now_mono - cached[0]) < _WATCH_CACHE_TTL_SEC:
            return cached[1]

    watched = False
    try:
        async_r = redis_manager.get_redis()
        if async_r is not None:
            raw = await async_r.get(watch_key(uid))
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8", errors="ignore")
            watched = bool(raw and int(raw) > 0)
        else:
            return is_user_logs_watched(uid)
    except Exception:
        watched = False

    _set_local_watch_cache(uid, watched)
    return watched


async def emit_user_log_async(
    user_id: Optional[int],
    service: Optional[str],
    level: str,
    message: str,
    source: str = "api",
    store_in_ring: bool = True,
    verbose_only_when_watched: bool = False,
) -> Optional[Dict[str, Any]]:
    """Non-blocking async variant for FastAPI middleware & async routes."""
    if not user_id or not service or not message or not message.strip():
        return None
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return None

    norm_level = (level or "INFO").upper()
    try:
        async_r = redis_manager.get_redis()
        if async_r is None:
            return emit_user_log_sync(
                user_id=uid,
                service=service,
                level=norm_level,
                message=message,
                source=source,
                store_in_ring=store_in_ring,
                verbose_only_when_watched=verbose_only_when_watched,
            )

        watched = await is_user_logs_watched_async(uid)
        if verbose_only_when_watched and norm_level not in ("WARNING", "ERROR", "CRITICAL") and not watched:
            return None

        entry = build_user_log_entry(
            user_id=uid,
            service=service,
            level=norm_level,
            message=message,
            source=source,
        )
        if not entry["message"]:
            return None

        payload_str = json.dumps(entry, separators=(",", ":"))
        pipe = async_r.pipeline(transaction=False)
        did_write = False

        if store_in_ring and (not verbose_only_when_watched or norm_level in ("WARNING", "ERROR", "CRITICAL")):
            rkey = ring_key(uid)
            pipe.rpush(rkey, payload_str)
            pipe.ltrim(rkey, -USER_LOG_MAX_RING_LINES, -1)
            pipe.expire(rkey, USER_LOG_RING_TTL_SEC)
            did_write = True

        if watched:
            pipe.publish(stream_channel(uid), payload_str)
            did_write = True

        if did_write:
            await pipe.execute()

        return entry
    except Exception as exc:
        logger.debug(f"[UserLogs] async emit failed for user {uid}: {exc}")
        return None


def normalize_bot_log_payload(
    raw_payload: Any,
    bot_id: int,
    user_id: int,
    service_name: str = "Bots",
) -> Optional[Dict[str, Any]]:
    """Convert an existing `bot_logs:{bot_id}` or `bot_logs_list:{bot_id}` JSON entry into UserLogEntry."""
    if raw_payload is None:
        return None
    if isinstance(raw_payload, bytes):
        raw_payload = raw_payload.decode("utf-8", errors="ignore")

    parsed: Optional[Dict[str, Any]] = None
    if isinstance(raw_payload, str):
        try:
            obj = json.loads(raw_payload)
            if isinstance(obj, dict):
                parsed = obj
        except Exception:
            return build_user_log_entry(
                user_id=user_id,
                service=service_name,
                level="INFO",
                message=f"[Bot #{bot_id}] {raw_payload}",
                source="bot",
            )
    elif isinstance(raw_payload, dict):
        parsed = raw_payload

    if not parsed:
        return None

    # Handle both direct {time, type, message} and wrapped {channel, data: {...}}
    data = parsed.get("data") if isinstance(parsed.get("data"), dict) else parsed
    msg = str(data.get("message") or data.get("msg") or "").strip()
    if not msg:
        return None

    raw_type = str(data.get("type") or data.get("level") or "INFO").upper()
    if "ERR" in raw_type or "CRIT" in raw_type or "FAIL" in raw_type:
        level = "ERROR"
    elif "WARN" in raw_type:
        level = "WARNING"
    else:
        level = "INFO"

    raw_ts = data.get("ts") or data.get("timestamp")
    iso_ts: Optional[str] = None
    if isinstance(raw_ts, str) and "T" in raw_ts:
        iso_ts = raw_ts
    else:
        raw_time = data.get("time")
        if isinstance(raw_time, str) and len(raw_time.split(":")) == 3:
            try:
                hh, mm, ss = (int(p) for p in raw_time.strip().split(":"))
                now_utc = datetime.now(timezone.utc)
                iso_ts = now_utc.replace(hour=hh, minute=mm, second=ss, microsecond=0).isoformat()
            except (TypeError, ValueError):
                iso_ts = None

    return build_user_log_entry(
        user_id=user_id,
        service=service_name,
        level=level,
        message=f"[Bot #{bot_id}] {msg}",
        source="bot",
        ts=iso_ts,
    )


def collect_user_bots_sync(db: Any, user_id: int) -> List[Tuple[int, str]]:
    """
    Fetch `(bot_id, service_name)` pairs for all bots owned by `user_id`
    so live bot logs merge cleanly into the user's dedicated log stream.
    """
    from app import models

    uid = int(user_id)
    results: List[Tuple[int, str]] = []
    seen: set[Tuple[int, str]] = set()

    def _add(rows: Any, svc: str) -> None:
        for row in rows or []:
            bid = getattr(row, "id", None)
            if bid is not None and (int(bid), svc) not in seen:
                seen.add((int(bid), svc))
                results.append((int(bid), svc))

    try:
        _add(db.query(models.Bot.id).filter(models.Bot.owner_id == uid).all(), "Bots")
    except Exception:
        pass
    try:
        _add(db.query(models.GridBot.id).filter(models.GridBot.owner_id == uid).all(), "Grid Bot")
    except Exception:
        pass
    try:
        _add(db.query(models.LeadLagBot.id).filter(models.LeadLagBot.owner_id == uid).all(), "Lead-Lag Bot")
    except Exception:
        pass
    try:
        _add(db.query(models.ArbitrageBot.id).filter(models.ArbitrageBot.owner_id == uid).all(), "Arbitrage")
    except Exception:
        pass
    try:
        from app.forex.models import ForexBot
        _add(db.query(ForexBot.id).filter(ForexBot.owner_id == uid).all(), "Forex")
    except Exception:
        pass

    return results


def get_user_log_history_sync(
    user_id: int,
    bot_entries: Optional[List[Tuple[int, str]]] = None,
    limit: int = 80,
    redis_client: Any = None,
) -> Dict[str, Any]:
    """
    Read the user's bounded Redis ring buffer + recent history from their active bots
    in a single Redis pipeline, merge chronologically, and return active services.
    """
    uid = int(user_id)
    bots = bot_entries or []
    logs: List[Dict[str, Any]] = []

    try:
        r = redis_client or utils.get_redis_client()
        pipe = r.pipeline(transaction=False)
        pipe.lrange(ring_key(uid), -USER_LOG_MAX_RING_LINES, -1)
        for bid, _svc in bots[:15]:
            pipe.lrange(f"bot_logs_list:{bid}", -15, -1)
        results = pipe.execute()

        raw_ring = results[0] if results else []
        for item in raw_ring or []:
            if isinstance(item, bytes):
                item = item.decode("utf-8", errors="ignore")
            try:
                parsed = json.loads(item)
                if isinstance(parsed, dict) and parsed.get("message"):
                    logs.append(parsed)
            except Exception:
                continue

        for idx, (bid, svc) in enumerate(bots[:15]):
            raw_bot_list = results[1 + idx] if len(results) > (1 + idx) else []
            for b_item in raw_bot_list or []:
                norm = normalize_bot_log_payload(b_item, bot_id=bid, user_id=uid, service_name=svc)
                if norm:
                    logs.append(norm)
    except Exception as exc:
        logger.debug(f"[UserLogs] history query failed for user {uid}: {exc}")

    logs.sort(key=lambda x: str(x.get("ts") or ""))
    if limit > 0 and len(logs) > limit:
        logs = logs[-limit:]

    # Derive strictly the services actually present in this user's activity
    services = sorted({str(entry.get("service")) for entry in logs if entry.get("service")})
    return {
        "logs": logs,
        "services": services,
    }
