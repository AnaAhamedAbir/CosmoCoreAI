"""
Shared Public Exchange Pool (Multi-Tenant SaaS Fast-Path)
=========================================================
Maintains a single persistent, pre-warmed `ccxt.pro` public exchange instance per
`(exchange_id, market_type)` shared across ALL active bots and proxy watchers.

Benefits for multi-tenant SaaS:
  1. Sub-second (<300ms) bot startups — zero repeated TCP/TLS/WS handshakes or
     redundant `load_markets()` calls per bot.
  2. 80-90% lower server RAM & exchange connection count — 200 users watching
     BTC/USDT share ONE public WebSocket connection instead of 200.
  3. Protects the server IP against exchange WebSocket/REST rate-limit bans.
  4. Caches exchange server time-offset (`timeDifference`) so private execution
     instances skip redundant `/time` HTTP round-trips on startup.

IMPORTANT:
  Pooled exchanges are tagged with `_is_shared_pooled_exchange = True`.
  Individual bot `stop()` MUST NEVER call `await ex.close()` on a shared exchange;
  only server shutdown (`close_all()`) closes pooled instances.
"""

import asyncio
import logging
import time
from typing import Any, Dict, Iterable, Optional, Tuple

try:
    import ccxt.pro as ccxt_pro
except ImportError:
    ccxt_pro = None

try:
    import ccxt.async_support as ccxt_async
except ImportError:
    ccxt_async = None

logger = logging.getLogger(__name__)

# (normalized_exchange_id, market_type) -> ccxt.pro / ccxt.async_support instance
_public_pool: Dict[Tuple[str, str], Any] = {}
_pool_locks: Dict[Tuple[str, str], asyncio.Lock] = {}

# exchange_id -> (time_diff_ms, fetched_at_monotonic)
_time_diff_cache: Dict[str, Tuple[int, float]] = {}
TIME_DIFF_TTL_SECONDS = 600.0  # 10 minutes


def normalize_public_exchange_id(exchange_id: str, market_type: str = "spot") -> Tuple[str, str]:
    """Canonicalizes exchange_id and market_type ('spot' or 'swap')."""
    from app.services.ccxt_service import ccxt_service

    ex = ccxt_service.normalize_exchange_id(exchange_id or "binance")
    mtype = "swap" if str(market_type or "spot").lower() in ("swap", "future", "futures") else "spot"
    if mtype == "swap" and ex == "kucoin":
        ex = "kucoinfutures"
    return ex, mtype


def is_shared_exchange(exchange: Any) -> bool:
    """Returns True if `exchange` belongs to the shared public pool (must NOT be closed by individual bots)."""
    return exchange is not None and getattr(exchange, "_is_shared_pooled_exchange", False) is True


def get_cached_time_difference(exchange_id: str) -> Optional[int]:
    """Returns cached server timeDifference (ms) for `exchange_id` if fresh, else None."""
    key = str(exchange_id or "").strip().lower()
    entry = _time_diff_cache.get(key)
    if entry is None:
        return None
    diff_ms, ts = entry
    if (time.monotonic() - ts) <= TIME_DIFF_TTL_SECONDS:
        return diff_ms
    return None


def set_cached_time_difference(exchange_id: str, diff_ms: int) -> None:
    """Stores a freshly measured CCXT timeDifference (ms) for reuse across new bot instances."""
    key = str(exchange_id or "").strip().lower()
    if key:
        _time_diff_cache[key] = (int(diff_ms), time.monotonic())


def apply_cached_time_difference(exchange: Any, exchange_id: str) -> bool:
    """
    Applies cached server time-offset to a private CCXT instance so it avoids an extra
    `/time` HTTP round-trip on its first signed request.
    Returns True if a fresh cached offset was applied.
    """
    if exchange is None:
        return False
    diff_ms = get_cached_time_difference(exchange_id)
    if diff_ms is None:
        return False
    try:
        opts = getattr(exchange, "options", None)
        if isinstance(opts, dict):
            opts["timeDifference"] = diff_ms
            opts["adjustForTimeDifference"] = False
            return True
    except Exception:
        pass
    return False


async def refresh_time_difference(exchange: Any, exchange_id: str) -> Optional[int]:
    """Measures server time difference once in the background and caches it."""
    if exchange is None or not hasattr(exchange, "fetch_time"):
        return None
    try:
        t0 = int(time.time() * 1000)
        server_ms = await asyncio.wait_for(exchange.fetch_time(), timeout=3.0)
        t1 = int(time.time() * 1000)
        if server_ms:
            local_mid = (t0 + t1) // 2
            diff_ms = int(server_ms) - local_mid
            set_cached_time_difference(exchange_id, diff_ms)
            return diff_ms
    except Exception:
        pass
    return None


def _get_lock(key: Tuple[str, str]) -> asyncio.Lock:
    lock = _pool_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _pool_locks[key] = lock
    return lock


async def get_public_exchange(
    exchange_id: str,
    market_type: str = "spot",
    ensure_markets: bool = True,
) -> Any:
    """
    Returns a shared, warm `ccxt.pro` public exchange instance for `(exchange_id, market_type)`.
    Populates markets off the event loop from `ccxt_service`'s pre-warmed cache so bot startup
    never stalls running bots.
    """
    ex_id, mtype = normalize_public_exchange_id(exchange_id, market_type)
    key = (ex_id, mtype)

    # Fast lock-free read path when already warm & ready
    existing = _public_pool.get(key)
    if existing is not None and not getattr(existing, "closed", False):
        if not ensure_markets or getattr(existing, "markets", None):
            return existing

    lock = _get_lock(key)
    async with lock:
        existing = _public_pool.get(key)
        if existing is not None and not getattr(existing, "closed", False):
            if not ensure_markets or getattr(existing, "markets", None):
                return existing
            # Reuse existing instance and just populate markets below
            exchange = existing
        else:
            exchange_class = getattr(ccxt_pro, ex_id, None) if ccxt_pro else None
            if exchange_class is None and ccxt_async is not None:
                exchange_class = getattr(ccxt_async, ex_id, None)
            if exchange_class is None:
                raise ValueError(f"Unsupported public exchange: {ex_id}")

            params: Dict[str, Any] = {
                "enableRateLimit": True,
                "newUpdates": True,
            }
            if mtype == "swap":
                params["options"] = {"defaultType": "swap"}
            elif ex_id == "binance":
                params["options"] = {"defaultType": "spot"}

            # Share the warm multi-tenant TCP/TLS aiohttp session when available
            shared_sess = None
            try:
                from app.services.exchange_pool import _get_shared_http_session
                shared_sess = _get_shared_http_session()
                if shared_sess is not None:
                    params["session"] = shared_sess
            except Exception:
                pass

            exchange = exchange_class(params)
            if shared_sess is not None:
                # CRITICAL: prevent CCXT close() from ever closing the shared multi-tenant aiohttp session!
                exchange.own_session = False
            setattr(exchange, "_is_shared_pooled_exchange", True)
            setattr(exchange, "_shared_pool_key", key)
            _public_pool[key] = exchange

        if ensure_markets and not getattr(exchange, "markets", None):
            try:
                from app.services.ccxt_service import ccxt_service
                from app.services.exchange_pool import apply_prewarmed_markets_off_loop

                cached_markets = await ccxt_service.get_full_markets(ex_id, mtype)
                if cached_markets:
                    await apply_prewarmed_markets_off_loop(
                        exchange,
                        cached_markets,
                        is_futures=(mtype == "swap"),
                    )
                else:
                    await exchange.load_markets()
            except Exception as e:
                logger.warning(f"[SharedPublicPool] Market load warning for {ex_id}/{mtype}: {e}")

        # Seed server time-offset cache in background if stale
        if get_cached_time_difference(ex_id) is None:
            try:
                asyncio.get_running_loop().create_task(refresh_time_difference(exchange, ex_id))
            except RuntimeError:
                pass

        return exchange


async def prewarm_public_exchanges(
    targets: Optional[Iterable[Tuple[str, str]]] = None,
) -> int:
    """
    Pre-warms shared public `ccxt.pro` instances + market metadata + server time offset
    at server startup so the very first user bot starts in <300ms.
    """
    if targets is None:
        targets = (("binance", "spot"), ("binance", "swap"))

    async def _warm_one(ex_id: str, mtype: str) -> bool:
        try:
            ex = await get_public_exchange(ex_id, mtype, ensure_markets=True)
            await refresh_time_difference(ex, ex_id)
            logger.info(
                f"⚡ [SharedPublicPool] Pre-warmed {ex_id}/{mtype} "
                f"({len(getattr(ex, 'markets', None) or {})} markets)"
            )
            return True
        except Exception as e:
            logger.warning(f"[SharedPublicPool] Pre-warm skipped for {ex_id}/{mtype}: {e}")
            return False

    results = await asyncio.gather(*(_warm_one(e, m) for e, m in targets), return_exceptions=True)
    return sum(1 for r in results if r is True)


async def close_all() -> None:
    """Closes all pooled public exchanges during server shutdown."""
    instances = list(_public_pool.values())
    _public_pool.clear()
    _time_diff_cache.clear()
    if not instances:
        return

    async def _safe_close(ex: Any):
        try:
            if hasattr(ex, "close"):
                await asyncio.wait_for(ex.close(), timeout=3.0)
        except Exception:
            pass

    await asyncio.gather(*(_safe_close(ex) for ex in instances), return_exceptions=True)
    logger.info(f"[SharedPublicPool] 🛑 Closed {len(instances)} shared public exchange(s).")
