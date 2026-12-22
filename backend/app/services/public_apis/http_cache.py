"""
Shared HTTP + Two-Tier Cache (Redis + In-Memory TTL + Stale-While-Revalidate)
utility for all modular public-api providers in CosmoCoreAI.

Design principles for SaaS production reliability:
1. Never hammer external free/public APIs per user request — cache aggressively in Redis
   with an automatic in-memory fallback when Redis is unavailable (e.g., local dev / tests).
2. Track per-provider 429 rate-limit cooldown windows so a single upstream limit never
   cascades into slow timeouts.
3. Keep a longer-lived stale cache copy (e.g., 6x TTL) so transient upstream errors serve
   the last verified REAL snapshot rather than synthetic/mock numbers.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Callable, Coroutine, Dict, Optional

import httpx

from app.core.redis import redis_manager

logger = logging.getLogger(__name__)

# Prevent httpx/httpcore from logging full request URLs containing API keys (FRED/Marketstack/Etherscan)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

DEFAULT_USER_AGENT = "CosmoCoreAI-SentimentEngine/2.0 (+https://cosmocore.ai)"


class CachedPublicHTTPClient:
    """Thread/async-safe two-tier cache + rate-limit-aware HTTP helper."""

    def __init__(self) -> None:
        # key -> (expires_at_mono, stale_until_mono, value)
        self._mem_cache: Dict[str, tuple[float, float, Any]] = {}
        # provider_name -> cooldown_until_mono
        self._cooldowns: Dict[str, float] = {}

    def is_in_cooldown(self, provider: str) -> bool:
        until = self._cooldowns.get(provider, 0.0)
        return time.monotonic() < until

    async def is_in_cooldown_async(self, provider: str) -> bool:
        if self.is_in_cooldown(provider):
            return True
        redis = redis_manager.get_redis()
        if redis:
            try:
                ttl = await redis.ttl(f"public:cooldown:{provider}")
                if ttl and ttl > 0:
                    self._cooldowns[provider] = time.monotonic() + float(ttl)
                    return True
            except Exception:
                pass
        return False

    def set_cooldown(self, provider: str, seconds: int = 300, *, quiet: bool = False, reason: str = "") -> None:
        duration = max(30, int(seconds))
        self._cooldowns[provider] = time.monotonic() + duration
        suffix = f" ({reason})" if reason else ""
        if quiet:
            logger.info(f"[PublicAPI:{provider}] Cooldown enabled for {duration}s{suffix}.")
        else:
            logger.warning(f"[PublicAPI:{provider}] Rate-limit cooldown enabled for {duration}s{suffix}.")

    async def set_cooldown_async(
        self,
        provider: str,
        seconds: int = 300,
        *,
        quiet: bool = False,
        reason: str = "",
    ) -> None:
        duration = max(30, int(seconds))
        self.set_cooldown(provider, duration, quiet=quiet, reason=reason)
        redis = redis_manager.get_redis()
        if redis:
            try:
                await redis.setex(f"public:cooldown:{provider}", duration, reason or "1")
            except Exception:
                pass

    async def get_cached(self, cache_key: str, allow_stale: bool = False) -> Optional[Any]:
        now = time.monotonic()
        entry = self._mem_cache.get(cache_key)
        if entry is not None:
            exp, stale_exp, val = entry
            if now < exp:
                return val
            if allow_stale and now < stale_exp:
                return val

        redis = redis_manager.get_redis()
        if redis:
            try:
                raw = await redis.get(cache_key)
                if raw:
                    val = json.loads(raw)
                    # Warm memory cache briefly (30s) to avoid repeated Redis round-trips
                    self._mem_cache[cache_key] = (now + 30.0, now + 3600.0, val)
                    return val
                if allow_stale:
                    stale_raw = await redis.get(f"{cache_key}:stale")
                    if stale_raw:
                        return json.loads(stale_raw)
            except Exception as exc:
                logger.debug(f"[PublicAPICache] Redis read skipped for {cache_key}: {exc}")

        return None

    async def set_cached(self, cache_key: str, value: Any, ttl_seconds: int = 300) -> None:
        now = time.monotonic()
        stale_ttl = max(ttl_seconds * 6, 3600)
        self._mem_cache[cache_key] = (now + ttl_seconds, now + stale_ttl, value)

        redis = redis_manager.get_redis()
        if redis:
            try:
                payload = json.dumps(value, default=str)
                await redis.setex(cache_key, ttl_seconds, payload)
                await redis.setex(f"{cache_key}:stale", stale_ttl, payload)
            except Exception as exc:
                logger.debug(f"[PublicAPICache] Redis write skipped for {cache_key}: {exc}")

    async def fetch_json(
        self,
        url: str,
        *,
        provider: str,
        cache_key: str,
        ttl_seconds: int = 300,
        params: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
        timeout: float = 10.0,
        cooldown_on_429: int = 300,
    ) -> Optional[Any]:
        cached = await self.get_cached(cache_key, allow_stale=False)
        if cached is not None:
            return cached

        if await self.is_in_cooldown_async(provider):
            return await self.get_cached(cache_key, allow_stale=True)

        req_headers = {
            "User-Agent": DEFAULT_USER_AGENT,
            "Accept": "application/json, text/plain, */*",
        }
        if headers:
            req_headers.update(headers)

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(timeout, connect=min(5.0, timeout)),
                follow_redirects=True,
                headers=req_headers,
            ) as client:
                resp = await client.get(url, params=params)

                if resp.status_code == 429:
                    body_lower = (resp.text or "")[:400].lower()
                    if "usage_limit_reached" in body_lower or "monthly usage limit" in body_lower:
                        await self.set_cooldown_async(
                            provider,
                            max(cooldown_on_429, 21600),
                            quiet=True,
                            reason="monthly quota reached; using fallback/cache",
                        )
                        return await self.get_cached(cache_key, allow_stale=True)

                    retry_after = resp.headers.get("Retry-After")
                    cooldown = (
                        max(int(retry_after), cooldown_on_429)
                        if retry_after and retry_after.isdigit()
                        else cooldown_on_429
                    )
                    await self.set_cooldown_async(provider, cooldown)
                    return await self.get_cached(cache_key, allow_stale=True)

                if resp.status_code in (401, 403, 404):
                    cooldown = 1800 if provider in ("reddit", "reddit_rss") else min(cooldown_on_429, 600)
                    logger.debug(f"[PublicAPI:{provider}] HTTP {resp.status_code} -> cooldown {cooldown}s")
                    await self.set_cooldown_async(provider, cooldown, quiet=True, reason=f"HTTP {resp.status_code}")
                    return await self.get_cached(cache_key, allow_stale=True)

                resp.raise_for_status()
                data = resp.json()
                await self.set_cached(cache_key, data, ttl_seconds=ttl_seconds)
                return data
        except Exception as exc:
            # Back off transiently unreachable providers (e.g., mempool.space behind ISP block)
            if provider in ("mempool_space", "reddit", "reddit_rss"):
                self.set_cooldown(provider, 600)
            logger.debug(f"[PublicAPI:{provider}] Fetch error for {url}: {exc}")
            return await self.get_cached(cache_key, allow_stale=True)

    async def fetch_text(
        self,
        url: str,
        *,
        provider: str,
        cache_key: str,
        ttl_seconds: int = 900,
        params: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
        timeout: float = 12.0,
    ) -> Optional[str]:
        cached = await self.get_cached(cache_key, allow_stale=False)
        if isinstance(cached, str):
            return cached

        if await self.is_in_cooldown_async(provider):
            stale = await self.get_cached(cache_key, allow_stale=True)
            return stale if isinstance(stale, str) else None

        req_headers = {"User-Agent": DEFAULT_USER_AGENT}
        if headers:
            req_headers.update(headers)

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(timeout, connect=min(5.0, timeout)),
                follow_redirects=True,
                headers=req_headers,
            ) as client:
                resp = await client.get(url, params=params)
                if resp.status_code in (401, 403, 404, 429):
                    cooldown = 1800 if provider in ("reddit", "reddit_rss") else 300
                    await self.set_cooldown_async(provider, cooldown, quiet=(resp.status_code != 429))
                    stale = await self.get_cached(cache_key, allow_stale=True)
                    return stale if isinstance(stale, str) else None
                resp.raise_for_status()
                text = resp.text
                await self.set_cached(cache_key, text, ttl_seconds=ttl_seconds)
                return text
        except Exception as exc:
            if provider in ("reddit", "reddit_rss", "fred_csv"):
                self.set_cooldown(provider, 600)
            logger.debug(f"[PublicAPI:{provider}] Text fetch error for {url}: {exc}")
            stale = await self.get_cached(cache_key, allow_stale=True)
            return stale if isinstance(stale, str) else None

    async def get_or_compute(
        self,
        cache_key: str,
        ttl_seconds: int,
        compute_fn: Callable[[], Coroutine[Any, Any, Any]],
    ) -> Any:
        cached = await self.get_cached(cache_key, allow_stale=False)
        if cached is not None:
            return cached
        try:
            result = await compute_fn()
            if result is not None:
                await self.set_cached(cache_key, result, ttl_seconds=ttl_seconds)
            return result
        except Exception as exc:
            logger.warning(f"[PublicAPICache] Compute failed for {cache_key}: {exc}")
            return await self.get_cached(cache_key, allow_stale=True)


public_http = CachedPublicHTTPClient()
