"""
SaaS Production User Online/Offline Presence Tracker
====================================================
Redis-backed, multi-worker safe presence tracking for 10,000+ concurrent users.

Design:
- Uses a Redis Sorted Set (`presence:online_users`) where member=str(user_id) and
  score=last_seen_unix_timestamp, plus a Redis Hash (`presence:last_seen`) to
  retain last-seen timestamps after explicit logout or ZSET pruning.
- An in-process throttle (default 20s per user) prevents redundant Redis writes
  when a single client fires bursts of concurrent API requests.
- Explicit login/heartbeat (`force=True`) and explicit logout (`mark_user_offline`)
  update Redis immediately so status transitions appear in real time.
- Users whose session is closed without clicking Logout expire cleanly after
  `ONLINE_TTL_SECONDS` (default 120s).
"""

import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Set

from app import utils
from app.core.redis import redis_manager

logger = logging.getLogger(__name__)

ONLINE_ZSET_KEY = "presence:online_users"
LAST_SEEN_HASH_KEY = "presence:last_seen"
ONLINE_TTL_SECONDS = 150
STALE_PRUNE_AGE_SECONDS = 300
TOUCH_THROTTLE_SECONDS = 20.0
_LOCAL_CACHE_MAX = 10000

_throttle_lock = threading.Lock()
_last_touch_monotonic: Dict[int, float] = {}


def _should_skip_touch(user_id: int, force: bool) -> bool:
    if force:
        with _throttle_lock:
            if len(_last_touch_monotonic) >= _LOCAL_CACHE_MAX:
                _last_touch_monotonic.clear()
            _last_touch_monotonic[user_id] = time.monotonic()
        return False

    now_mono = time.monotonic()
    with _throttle_lock:
        prev = _last_touch_monotonic.get(user_id)
        if prev is not None and (now_mono - prev) < TOUCH_THROTTLE_SECONDS:
            return True
        if len(_last_touch_monotonic) >= _LOCAL_CACHE_MAX:
            _last_touch_monotonic.clear()
        _last_touch_monotonic[user_id] = now_mono
    return False


def _clear_throttle(user_id: int) -> None:
    with _throttle_lock:
        _last_touch_monotonic.pop(user_id, None)


def _format_iso_utc(ts_value: Any) -> Optional[str]:
    if ts_value is None:
        return None
    try:
        ts_float = float(ts_value)
        if ts_float <= 0:
            return None
        return datetime.fromtimestamp(ts_float, tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError):
        return None


def touch_user_presence_sync(user_id: Optional[int], force: bool = False) -> None:
    """Record or refresh a user's online presence in Redis (synchronous)."""
    if not user_id:
        return
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return

    if _should_skip_touch(uid, force=force):
        return

    now_ts = time.time()
    member = str(uid)
    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zadd(ONLINE_ZSET_KEY, {member: now_ts})
        pipe.hset(LAST_SEEN_HASH_KEY, member, f"{now_ts:.3f}")
        pipe.execute()
    except Exception as exc:
        logger.debug(f"[Presence] Sync touch failed for user {uid}: {exc}")


async def touch_user_presence_async(user_id: Optional[int], force: bool = False) -> None:
    """Record or refresh a user's online presence in Redis (non-blocking async)."""
    if not user_id:
        return
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return

    if _should_skip_touch(uid, force=force):
        return

    now_ts = time.time()
    member = str(uid)
    try:
        async_r = redis_manager.get_redis()
        if async_r is not None:
            pipe = async_r.pipeline()
            pipe.zadd(ONLINE_ZSET_KEY, {member: now_ts})
            pipe.hset(LAST_SEEN_HASH_KEY, member, f"{now_ts:.3f}")
            await pipe.execute()
            return
    except Exception as exc:
        logger.debug(f"[Presence] Async touch failed for user {uid}: {exc}")

    # Fallback if async pool is not initialized (e.g. unit tests)
    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zadd(ONLINE_ZSET_KEY, {member: now_ts})
        pipe.hset(LAST_SEEN_HASH_KEY, member, f"{now_ts:.3f}")
        pipe.execute()
    except Exception as exc:
        logger.debug(f"[Presence] Fallback touch failed for user {uid}: {exc}")


def mark_user_offline_sync(user_id: Optional[int]) -> None:
    """Immediately mark a user offline (e.g. explicit logout or account suspension)."""
    if not user_id:
        return
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        return

    _clear_throttle(uid)
    now_ts = time.time()
    member = str(uid)
    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zrem(ONLINE_ZSET_KEY, member)
        pipe.hset(LAST_SEEN_HASH_KEY, member, f"{now_ts:.3f}")
        pipe.execute()
    except Exception as exc:
        logger.debug(f"[Presence] Mark offline failed for user {uid}: {exc}")

    # Free per-user log ring buffer immediately on explicit logout
    try:
        from app.core.user_logs import clear_user_logs_sync
        clear_user_logs_sync(uid)
    except Exception:
        pass


def get_online_user_count_sync(ttl_seconds: int = ONLINE_TTL_SECONDS) -> int:
    """Return the exact count of currently online users in O(log N) via Redis ZCOUNT."""
    now_ts = time.time()
    cutoff = now_ts - ttl_seconds
    prune_cutoff = now_ts - max(ttl_seconds, STALE_PRUNE_AGE_SECONDS)
    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zremrangebyscore(ONLINE_ZSET_KEY, "-inf", prune_cutoff)
        pipe.zcount(ONLINE_ZSET_KEY, cutoff, "+inf")
        results = pipe.execute()
        return int(results[1] or 0)
    except Exception as exc:
        logger.debug(f"[Presence] Online count query failed: {exc}")
        return 0


def get_online_user_ids_sync(ttl_seconds: int = ONLINE_TTL_SECONDS) -> Set[int]:
    """Return the set of currently online user IDs."""
    now_ts = time.time()
    cutoff = now_ts - ttl_seconds
    prune_cutoff = now_ts - max(ttl_seconds, STALE_PRUNE_AGE_SECONDS)
    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zremrangebyscore(ONLINE_ZSET_KEY, "-inf", prune_cutoff)
        pipe.zrangebyscore(ONLINE_ZSET_KEY, cutoff, "+inf")
        results = pipe.execute()
        raw_ids = results[1] or []
        out: Set[int] = set()
        for raw in raw_ids:
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8", errors="ignore")
            try:
                out.add(int(raw))
            except (TypeError, ValueError):
                continue
        return out
    except Exception as exc:
        logger.debug(f"[Presence] Online IDs query failed: {exc}")
        return set()


def get_users_presence_sync(
    user_ids: Iterable[int],
    ttl_seconds: int = ONLINE_TTL_SECONDS,
) -> Dict[int, Dict[str, Any]]:
    """
    Batch-fetch online/offline status and last_seen_at for a page of user IDs
    using a single pipelined Redis round-trip.
    """
    uid_list: List[int] = []
    for uid in user_ids:
        try:
            uid_list.append(int(uid))
        except (TypeError, ValueError):
            continue

    default_map: Dict[int, Dict[str, Any]] = {
        uid: {"is_online": False, "last_seen_at": None} for uid in uid_list
    }
    if not uid_list:
        return default_map

    now_ts = time.time()
    cutoff = now_ts - ttl_seconds
    prune_cutoff = now_ts - max(ttl_seconds, STALE_PRUNE_AGE_SECONDS)

    try:
        r = utils.get_redis_client()
        pipe = r.pipeline()
        pipe.zremrangebyscore(ONLINE_ZSET_KEY, "-inf", prune_cutoff)
        for uid in uid_list:
            pipe.zscore(ONLINE_ZSET_KEY, str(uid))
            pipe.hget(LAST_SEEN_HASH_KEY, str(uid))
        results = pipe.execute()

        # Index 0 is zremrangebyscore; pairs follow for each uid
        for idx, uid in enumerate(uid_list):
            score_val = results[1 + idx * 2]
            last_seen_raw = results[1 + idx * 2 + 1]
            if isinstance(last_seen_raw, bytes):
                last_seen_raw = last_seen_raw.decode("utf-8", errors="ignore")

            is_online = False
            score_float: Optional[float] = None
            if score_val is not None:
                try:
                    score_float = float(score_val)
                    is_online = score_float >= cutoff
                except (TypeError, ValueError):
                    score_float = None

            last_seen_iso = _format_iso_utc(last_seen_raw) or _format_iso_utc(score_float)
            default_map[uid] = {
                "is_online": is_online,
                "last_seen_at": last_seen_iso,
            }
    except Exception as exc:
        logger.debug(f"[Presence] Batch presence query failed: {exc}")

    return default_map
