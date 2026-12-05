"""
Modular Multi-Exchange 24h Ticker Service
=========================================
Fetches and caches live 24h price, percentage change, and quote volume snapshots
for all exchanges supported by MarketDepth / Wallhunter_Bot:
  binance, bybit, okx, kucoin, kraken, bitget, gate, htx, mexc, bitfinex, coinbase, oanda

Design goals:
- Zero impact on existing orderbook / OHLCV / heatmap flows.
- Rate-limit safe: per-exchange asyncio.Lock + in-memory & Redis short TTL caching
  so concurrent users coalesce into a single bulk upstream call.
- Reuses live SentinelMarketFeed WebSocket cache for Binance (0 REST weight when warm).
- Graceful stale-snapshot fallback if an exchange temporarily throttles or times out.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.redis import redis_manager
from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)

CRYPTO_CACHE_TTL_SEC = 20
OANDA_CACHE_TTL_SEC = 60
CRYPTO_SWR_WINDOW_SEC = 180
OANDA_SWR_WINDOW_SEC = 300
STALE_FALLBACK_MAX_AGE_SEC = 600

# Exchanges where CCXT exposes Spot and Swap/Perp under separate category/type queries
DUAL_MARKET_PARAMS: Dict[str, List[Optional[Dict[str, Any]]]] = {
    "bybit": [{"category": "spot"}, {"category": "linear"}, {"category": "inverse"}],
    "okx": [{"type": "spot"}, {"type": "swap"}],
    "bitget": [{"type": "spot"}, {"type": "swap"}],
    "gate": [{"type": "spot"}, {"type": "swap", "settle": "usdt"}],
    "mexc": [None, {"type": "swap"}],
    "htx": [None, {"type": "swap"}],
}

# Exchanges that have separate CCXT classes for Futures in MarketDepthService
SEPARATE_FUTURES_EXCHANGES = {"kucoin", "kraken"}

BINANCE_SPOT_24HR_URLS = (
    "https://data-api.binance.vision/api/v3/ticker/24hr",
    "https://api.binance.com/api/v3/ticker/24hr",
)
BINANCE_FUTURES_24HR_URLS = (
    "https://fapi.binance.com/fapi/v1/ticker/24hr",
)
COINBASE_PUBLIC_PRODUCTS_URL = (
    "https://api.coinbase.com/api/v3/brokerage/market/products?product_type=SPOT&limit=1000"
)


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        num = float(val)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def _derive_open24h(
    price: float,
    change_pct: float,
    explicit_open: Optional[float] = None,
) -> Optional[float]:
    """
    Returns an anchor `open24h` price aligned with `price` and `change_pct` so the frontend
    can compute sub-second real-time 24h % on every live WebSocket tick with zero discontinuity.
    """
    denom = 1.0 + (change_pct / 100.0)
    if denom > 1e-6 and math.isfinite(denom):
        derived = price / denom
        if math.isfinite(derived) and derived > 0:
            # Prefer explicit exchange open if it agrees closely with reported change_pct
            if explicit_open is not None and explicit_open > 0:
                if abs(explicit_open - derived) / derived < 0.0025:
                    return explicit_open
            return derived
    if explicit_open is not None and explicit_open > 0 and math.isfinite(explicit_open):
        return explicit_open
    return None


def _build_ticker_entry(
    price: float,
    change_pct: float,
    volume24h: float,
    explicit_open: Optional[float] = None,
    include_open24h: bool = True,
) -> Dict[str, float]:
    entry: Dict[str, float] = {
        "price": float(price),
        "change24h": round(float(change_pct), 4),
        "volume24h": round(max(0.0, float(volume24h or 0.0)), 2),
    }
    if include_open24h:
        o24 = _derive_open24h(price, change_pct, explicit_open)
        if o24 is not None and o24 > 0:
            entry["open24h"] = round(o24, 8) if o24 < 10 else round(o24, 4)
    return entry


def _extract_ticker_entry(
    ticker: Dict[str, Any],
    base_ex: str,
    symbol: str = "",
) -> Optional[Dict[str, float]]:
    """Normalizes a CCXT unified ticker dict into {price, change24h, volume24h}."""
    if not isinstance(ticker, dict):
        return None

    info = ticker.get("info") if isinstance(ticker.get("info"), dict) else {}

    price = _safe_float(ticker.get("last"))
    if price is None or price <= 0:
        price = _safe_float(ticker.get("close"))
    if price is None or price <= 0:
        bid = _safe_float(ticker.get("bid"))
        ask = _safe_float(ticker.get("ask"))
        if bid and ask and bid > 0 and ask > 0:
            price = (bid + ask) / 2.0
    if price is None or price <= 0:
        return None

    open_px = _safe_float(ticker.get("open"))
    calc_from_open: Optional[float] = (
        ((price - open_px) / open_px) * 100.0
        if (open_px is not None and open_px > 0)
        else None
    )

    # 1. Unified CCXT percentage field
    change_pct = _safe_float(ticker.get("percentage"))

    # Fix known CCXT kucoinfutures bug where `percentage` is returned as a decimal ratio
    # (e.g. -0.2043 instead of -20.43%). Also guard any venue where pct*100 matches open-derived %.
    is_kucoin_futures = base_ex == "kucoin" and ":" in str(symbol or ticker.get("symbol") or "")
    if change_pct is not None:
        if is_kucoin_futures:
            if calc_from_open is not None and abs(calc_from_open) >= 0.2:
                if abs((change_pct * 100.0) - calc_from_open) < abs(change_pct - calc_from_open):
                    change_pct = change_pct * 100.0
            elif abs(change_pct) < 5.0:
                change_pct = change_pct * 100.0
        elif calc_from_open is not None and abs(calc_from_open) >= 1.0 and abs(change_pct) > 0:
            # Generic 100x ratio guard when CCXT returns ratio while open price proves true %
            if abs((change_pct * 100.0) - calc_from_open) < min(1.0, abs(calc_from_open) * 0.15) and abs(change_pct - calc_from_open) > abs(calc_from_open) * 0.5:
                change_pct = change_pct * 100.0

    # 2. Fallback: compute from open vs price
    if change_pct is None and calc_from_open is not None:
        change_pct = calc_from_open

    # 3. Fallback: exchange-specific raw info fields
    if change_pct is None and info:
        if base_ex == "bybit":
            ratio = _safe_float(info.get("price24hPcnt"))
            if ratio is not None:
                change_pct = ratio * 100.0
        elif base_ex == "kucoin":
            ratio = _safe_float(info.get("changeRate") or info.get("priceChgPct"))
            if ratio is not None:
                change_pct = ratio * 100.0
        elif base_ex == "gate":
            change_pct = _safe_float(info.get("change_percentage"))
        elif base_ex == "bitget":
            ratio = _safe_float(info.get("change24h") or info.get("priceChangePercent"))
            if ratio is not None:
                change_pct = ratio * 100.0 if abs(ratio) < 10 else ratio
        elif base_ex == "okx":
            open24 = _safe_float(info.get("open24h"))
            if open24 is not None and open24 > 0:
                change_pct = ((price - open24) / open24) * 100.0
        elif base_ex == "mexc":
            ratio = _safe_float(info.get("priceChangePercent") or info.get("riseFallRate"))
            if ratio is not None:
                change_pct = ratio * 100.0 if "riseFallRate" in info and "priceChangePercent" not in info else ratio
        elif base_ex == "htx":
            open24 = _safe_float(info.get("open"))
            if open24 is not None and open24 > 0:
                change_pct = ((price - open24) / open24) * 100.0
        elif base_ex == "coinbase":
            change_pct = _safe_float(info.get("price_percentage_change_24h"))
        elif base_ex == "bitfinex":
            ratio = _safe_float(info.get("DAILY_CHANGE_RELATIVE"))
            if ratio is not None:
                change_pct = ratio * 100.0
        elif base_ex == "kraken":
            open24 = _safe_float(info.get("o"))
            if open24 is not None and open24 > 0:
                change_pct = ((price - open24) / open24) * 100.0

    if change_pct is None:
        return None

    # Clamp absurd garbage outliers from illiquid/corrupted exchange tickers
    if abs(change_pct) > 100000:
        return None

    quote_vol = _safe_float(ticker.get("quoteVolume"))
    if quote_vol is None or quote_vol < 0:
        base_vol = _safe_float(ticker.get("baseVolume"))
        quote_vol = (base_vol * price) if (base_vol is not None and base_vol >= 0) else 0.0

    return _build_ticker_entry(
        price=price,
        change_pct=change_pct,
        volume24h=quote_vol,
        explicit_open=open_px,
        include_open24h=False,
    )


class ExchangeTickerService:
    """
    Shared singleton service providing fast, cached 24h ticker snapshots
    keyed by unified CCXT/OANDA symbols for all supported venues.
    """

    def __init__(self) -> None:
        self._mem_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._single_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._locks: Dict[str, asyncio.Lock] = {}
        self._single_locks: Dict[str, asyncio.Lock] = {}
        self._bg_refresh_tasks: Dict[str, asyncio.Task] = {}
        self._http: Optional[httpx.AsyncClient] = None

    def _get_lock(self, base_ex: str) -> asyncio.Lock:
        lock = self._locks.get(base_ex)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[base_ex] = lock
        return lock

    def _get_single_lock(self, cache_key: str) -> asyncio.Lock:
        lock = self._single_locks.get(cache_key)
        if lock is None:
            lock = asyncio.Lock()
            self._single_locks[cache_key] = lock
        return lock

    def _get_http(self) -> httpx.AsyncClient:
        if self._http is None or self._http.is_closed:
            self._http = httpx.AsyncClient(
                timeout=httpx.Timeout(10.0, connect=5.0),
                headers={"User-Agent": "CosmoQuantAI-TickerService/1.0"},
            )
        return self._http

    def _schedule_bg_refresh(self, task_key: str, coro_factory: Any) -> None:
        """Fire-and-forget deduplicated Stale-While-Revalidate (SWR) background refresh."""
        existing = self._bg_refresh_tasks.get(task_key)
        if existing is not None and not existing.done():
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return

        async def _runner() -> None:
            try:
                await coro_factory()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug(f"[ExchangeTickers] SWR background refresh skipped for {task_key}: {exc}")
            finally:
                if self._bg_refresh_tasks.get(task_key) is task:
                    self._bg_refresh_tasks.pop(task_key, None)

        task = loop.create_task(_runner(), name=f"ticker_swr_{task_key}")
        self._bg_refresh_tasks[task_key] = task

    async def close(self) -> None:
        tasks = list(self._bg_refresh_tasks.values())
        self._bg_refresh_tasks.clear()
        for t in tasks:
            if not t.done():
                t.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None

    async def _refresh_exchange_tickers(self, base_ex: str, ttl: int) -> Dict[str, Any]:
        lock = self._get_lock(base_ex)
        async with lock:
            now = time.time()
            cached_mem = self._mem_cache.get(base_ex)
            if cached_mem and (now - cached_mem[0]) < ttl:
                return cached_mem[1]

            # Redis shared cache hit (protects multi-worker SaaS deployments)
            redis = redis_manager.get_redis()
            redis_key = f"exchange_tickers_v1:{base_ex}"
            if redis:
                try:
                    raw = await redis.get(redis_key)
                    if raw:
                        payload = await asyncio.to_thread(json.loads, raw)
                        if isinstance(payload, dict) and isinstance(payload.get("tickers"), dict):
                            self._mem_cache[base_ex] = (now, payload)
                            return payload
                except Exception as exc:
                    logger.debug(f"[ExchangeTickers] Redis read skipped for {base_ex}: {exc}")

            # Fetch live snapshot for the requested exchange
            tickers: Dict[str, Dict[str, float]] = {}
            source = "none"
            try:
                if base_ex == "binance":
                    tickers, source = await self._fetch_binance_tickers()
                elif base_ex == "coinbase":
                    tickers, source = await self._fetch_coinbase_tickers()
                elif base_ex == "oanda":
                    tickers, source = await self._fetch_oanda_tickers()
                else:
                    tickers, source = await self._fetch_ccxt_bulk_tickers(base_ex)
            except Exception as exc:
                logger.warning(f"[ExchangeTickers] Live fetch failed for {base_ex}: {exc}")

            # Graceful stale fallback if upstream returned empty / failed
            if not tickers and cached_mem and (now - cached_mem[0]) < STALE_FALLBACK_MAX_AGE_SEC:
                logger.info(f"[ExchangeTickers] Serving stale snapshot for {base_ex} ({len(cached_mem[1].get('tickers', {}))} pairs)")
                return cached_mem[1]

            payload = {
                "exchange": base_ex,
                "updated_at": int(time.time()),
                "source": source,
                "tickers": tickers,
            }

            if tickers:
                self._mem_cache[base_ex] = (time.time(), payload)
                if redis:
                    try:
                        serialized = await asyncio.to_thread(json.dumps, payload)
                        await redis.setex(redis_key, ttl, serialized)
                    except Exception as exc:
                        logger.debug(f"[ExchangeTickers] Redis write skipped for {base_ex}: {exc}")

            return payload

    async def get_exchange_tickers(self, exchange_id: str) -> Dict[str, Any]:
        """
        Returns cached 24h tickers with Stale-While-Revalidate (SWR):
        - Fresh (< ttl): 0ms immediate return
        - Slightly stale (ttl .. swr_window): 0ms immediate return + silent background refresh
        - Cold / expired (> swr_window): synchronized fetch protected by per-exchange lock
        """
        base_ex, _ = market_depth_service.normalize_exchange_id(exchange_id)
        if not base_ex:
            return {"exchange": "", "updated_at": int(time.time()), "source": "empty", "tickers": {}}

        ttl = OANDA_CACHE_TTL_SEC if base_ex == "oanda" else CRYPTO_CACHE_TTL_SEC
        swr_window = OANDA_SWR_WINDOW_SEC if base_ex == "oanda" else CRYPTO_SWR_WINDOW_SEC
        now = time.time()

        # 1. Fast in-memory cache hit or Stale-While-Revalidate instant response
        cached_mem = self._mem_cache.get(base_ex)
        if cached_mem:
            age = now - cached_mem[0]
            if age < ttl:
                return cached_mem[1]
            if age < swr_window and cached_mem[1].get("tickers"):
                self._schedule_bg_refresh(
                    f"bulk:{base_ex}",
                    lambda: self._refresh_exchange_tickers(base_ex, ttl),
                )
                return cached_mem[1]

        return await self._refresh_exchange_tickers(base_ex, ttl)

    @staticmethod
    def _with_open24h(entry: Optional[Dict[str, float]]) -> Optional[Dict[str, float]]:
        """Enriches a single-symbol ticker entry with `open24h` for live tick-driven 24h %."""
        if not entry or not isinstance(entry, dict):
            return entry
        if entry.get("open24h"):
            return entry
        px = _safe_float(entry.get("price"))
        chg = _safe_float(entry.get("change24h"))
        vol = _safe_float(entry.get("volume24h")) or 0.0
        if px and px > 0 and chg is not None:
            return _build_ticker_entry(px, chg, vol, include_open24h=True)
        return entry

    async def _refresh_single_ticker(self, base_ex: str, norm_sym: str, ttl: int) -> Dict[str, Any]:
        single_key = f"{base_ex}:{norm_sym}"
        lock = self._get_single_lock(single_key)
        async with lock:
            now = time.time()
            cached_single = self._single_cache.get(single_key)
            if cached_single and (now - cached_single[0]) < ttl:
                return cached_single[1]

            redis = redis_manager.get_redis()
            redis_key = f"single_ticker_v2:{base_ex}:{norm_sym}"
            if redis:
                try:
                    raw = await redis.get(redis_key)
                    if raw:
                        payload = json.loads(raw)
                        if isinstance(payload, dict) and payload.get("ticker"):
                            self._single_cache[single_key] = (now, payload)
                            return payload
                except Exception:
                    pass

            entry: Optional[Dict[str, float]] = None
            source = "none"
            try:
                if base_ex == "binance":
                    entry, source = await self._fetch_binance_single_ticker(norm_sym)
                elif base_ex == "coinbase" and ":" not in norm_sym:
                    entry, source = await self._fetch_coinbase_single_ticker(norm_sym)
                elif base_ex == "oanda":
                    entry, source = await self._fetch_oanda_single_ticker(norm_sym)
                elif base_ex == "bitfinex" or (base_ex == "kucoin" and ":" in norm_sym):
                    # Bitfinex CCXT single fetch_ticker has a known parsing bug and KuCoin Futures
                    # single /ticker omits 24h %, whereas both bulk snapshots are small and accurate.
                    bulk = await self.get_exchange_tickers(base_ex)
                    entry = (bulk.get("tickers") or {}).get(norm_sym)
                    source = f"{base_ex}_bulk_cached"
                else:
                    ex = await market_depth_service.get_exchange_instance(base_ex, symbol=norm_sym)
                    raw_t = await asyncio.wait_for(ex.fetch_ticker(norm_sym), timeout=10.0)
                    entry = _extract_ticker_entry(raw_t, base_ex, symbol=norm_sym)
                    source = "ccxt_single"
            except Exception as exc:
                logger.debug(f"[ExchangeTickers] Single ticker fetch skipped for {base_ex}:{norm_sym}: {exc}")

            entry = self._with_open24h(entry)

            if not entry and cached_single and (now - cached_single[0]) < STALE_FALLBACK_MAX_AGE_SEC:
                return cached_single[1]

            payload = {
                "exchange": base_ex,
                "symbol": norm_sym,
                "ticker": entry,
                "source": source,
                "updated_at": int(time.time()),
            }
            if entry:
                # Bound in-memory single-symbol cache size on long-running 24/7 servers
                if len(self._single_cache) > 500:
                    cutoff = time.time() - STALE_FALLBACK_MAX_AGE_SEC
                    stale_keys = [k for k, (ts, _) in self._single_cache.items() if ts < cutoff]
                    for k in stale_keys:
                        self._single_cache.pop(k, None)
                        self._single_locks.pop(k, None)
                self._single_cache[single_key] = (time.time(), payload)
                if redis:
                    try:
                        await redis.setex(redis_key, ttl, json.dumps(payload))
                    except Exception:
                        pass
            return payload

    async def get_single_ticker(self, exchange_id: str, symbol: str) -> Dict[str, Any]:
        """
        Ultra-lightweight (~100 byte) single-symbol 24h ticker lookup with `open24h` + SWR.
        Never triggers bulk 4,500-pair fetch_tickers() when the selector dropdown is closed.
        """
        norm_sym = str(symbol or "").strip().upper()
        base_ex, _ = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        if not base_ex or not norm_sym:
            return {"exchange": base_ex, "symbol": norm_sym, "ticker": None, "source": "empty"}

        ttl = OANDA_CACHE_TTL_SEC if base_ex == "oanda" else 30
        swr_window = OANDA_SWR_WINDOW_SEC if base_ex == "oanda" else CRYPTO_SWR_WINDOW_SEC
        now = time.time()

        # 1. Instant 0ms lookup from warm bulk cache if already populated
        bulk_mem = self._mem_cache.get(base_ex)
        if bulk_mem and (now - bulk_mem[0]) < ttl:
            entry = (bulk_mem[1].get("tickers") or {}).get(norm_sym)
            if entry:
                return {
                    "exchange": base_ex,
                    "symbol": norm_sym,
                    "ticker": self._with_open24h(entry),
                    "source": "bulk_mem_cache",
                    "updated_at": bulk_mem[1].get("updated_at", int(now)),
                }

        # 2. Instant 0ms lookup for Binance from live SentinelMarketFeed WebSocket RAM
        if base_ex == "binance":
            try:
                from app.services.sentinel.market_feed import sentinel_market_feed

                is_fut = ":" in norm_sym
                raw_id = norm_sym.split(":")[0].replace("/", "")
                bucket = (getattr(sentinel_market_feed, "_tickers", {}) or {}).get("futures" if is_fut else "spot") or {}
                snap = bucket.get(raw_id)
                if snap and snap.price and snap.price > 0 and math.isfinite(snap.change_percent_24h):
                    return {
                        "exchange": base_ex,
                        "symbol": norm_sym,
                        "ticker": _build_ticker_entry(
                            price=float(snap.price),
                            change_pct=float(snap.change_percent_24h),
                            volume24h=float(snap.quote_volume_24h or 0.0),
                            include_open24h=True,
                        ),
                        "source": "sentinel_ws_single",
                        "updated_at": int(snap.updated_at or now),
                    }
            except Exception:
                pass

        # 3. Single-symbol in-memory cache hit or SWR instant response
        single_key = f"{base_ex}:{norm_sym}"
        cached_single = self._single_cache.get(single_key)
        if cached_single:
            age = now - cached_single[0]
            if age < ttl:
                return cached_single[1]
            if age < swr_window and cached_single[1].get("ticker"):
                self._schedule_bg_refresh(
                    f"single:{single_key}",
                    lambda: self._refresh_single_ticker(base_ex, norm_sym, ttl),
                )
                return cached_single[1]

        return await self._refresh_single_ticker(base_ex, norm_sym, ttl)

    async def _fetch_binance_single_ticker(self, norm_sym: str) -> Tuple[Optional[Dict[str, float]], str]:
        is_fut = ":" in norm_sym
        raw_id = norm_sym.split(":")[0].replace("/", "")
        urls = BINANCE_FUTURES_24HR_URLS if is_fut else BINANCE_SPOT_24HR_URLS
        client = self._get_http()
        for base_url in urls:
            try:
                resp = await client.get(base_url, params={"symbol": raw_id})
                if resp.status_code == 200:
                    item = resp.json()
                    if isinstance(item, dict):
                        px = _safe_float(item.get("lastPrice"))
                        chg = _safe_float(item.get("priceChangePercent"))
                        vol = _safe_float(item.get("quoteVolume")) or 0.0
                        if px and px > 0 and chg is not None:
                            return {
                                "price": px,
                                "change24h": round(chg, 4),
                                "volume24h": round(vol, 2),
                            }, "binance_rest_single"
            except Exception:
                continue
        return None, "binance_single_failed"

    async def _fetch_coinbase_single_ticker(self, norm_sym: str) -> Tuple[Optional[Dict[str, float]], str]:
        pid = norm_sym.replace("/", "-")
        client = self._get_http()

        # Primary: Public Coinbase Brokerage query by product_ids (fast, returns exact 24h %)
        try:
            resp = await client.get(
                "https://api.coinbase.com/api/v3/brokerage/market/products",
                params={"product_ids": pid},
            )
            if resp.status_code == 200:
                products = (resp.json() or {}).get("products") or []
                if isinstance(products, list) and products:
                    prod = products[0]
                    px = _safe_float(prod.get("price"))
                    chg = _safe_float(prod.get("price_percentage_change_24h"))
                    base_vol = _safe_float(prod.get("volume_24h")) or 0.0
                    if px and px > 0 and chg is not None:
                        return {
                            "price": px,
                            "change24h": round(chg, 4),
                            "volume24h": round(base_vol * px, 2),
                        }, "coinbase_public_single"
        except Exception:
            pass

        # Secondary: Public Coinbase Exchange /stats endpoint (open + last + volume)
        try:
            resp = await client.get(f"https://api.exchange.coinbase.com/products/{pid}/stats")
            if resp.status_code == 200:
                st = resp.json()
                if isinstance(st, dict):
                    px = _safe_float(st.get("last"))
                    open_px = _safe_float(st.get("open"))
                    base_vol = _safe_float(st.get("volume")) or 0.0
                    if px and px > 0 and open_px and open_px > 0:
                        return {
                            "price": px,
                            "change24h": round(((px - open_px) / open_px) * 100.0, 4),
                            "volume24h": round(base_vol * px, 2),
                        }, "coinbase_stats_single"
        except Exception:
            pass

        return None, "coinbase_single_failed"

    async def _fetch_oanda_single_ticker(self, norm_sym: str) -> Tuple[Optional[Dict[str, float]], str]:
        account_id = os.getenv("OANDA_ACCOUNT_ID")
        api_key = os.getenv("OANDA_API_KEY")
        if account_id and api_key:
            oanda_sym = norm_sym.replace("/", "_")
            url = f"https://api-fxpractice.oanda.com/v3/instruments/{oanda_sym}/candles?count=2&granularity=D&price=M"
            try:
                client = self._get_http()
                resp = await client.get(url, headers={"Authorization": f"Bearer {api_key}"})
                if resp.status_code == 200:
                    candles = (resp.json() or {}).get("candles") or []
                    if candles:
                        latest = candles[-1]
                        mid = latest.get("mid") or {}
                        close_px = _safe_float(mid.get("c"))
                        open_px = _safe_float(mid.get("o"))
                        if len(candles) >= 2:
                            prev_close = _safe_float((candles[-2].get("mid") or {}).get("c"))
                            if prev_close and prev_close > 0:
                                open_px = prev_close
                        if close_px and close_px > 0 and open_px and open_px > 0:
                            return {
                                "price": close_px,
                                "change24h": round(((close_px - open_px) / open_px) * 100.0, 4),
                                "volume24h": round(_safe_float(latest.get("volume")) or 0.0, 2),
                            }, "oanda_daily_single"
            except Exception:
                pass

        # Fallback: single symbol yfinance daily history
        def _yf_one(sym: str) -> Optional[Dict[str, float]]:
            try:
                import yfinance as yf
                yf_sym = f"{sym.replace('/', '').replace('_', '')}=X"
                df = yf.Ticker(yf_sym).history(period="5d", interval="1d")
                if df is None or df.empty or "Close" not in df:
                    return None
                closes = df["Close"].dropna()
                if len(closes) < 1:
                    return None
                last_px = _safe_float(closes.iloc[-1])
                ref_px = _safe_float(closes.iloc[-2]) if len(closes) >= 2 else _safe_float(df["Open"].dropna().iloc[-1])
                if last_px and last_px > 0 and ref_px and ref_px > 0:
                    return {
                        "price": round(last_px, 6),
                        "change24h": round(((last_px - ref_px) / ref_px) * 100.0, 4),
                        "volume24h": 0.0,
                    }
            except Exception:
                return None
            return None

        res = await asyncio.to_thread(_yf_one, norm_sym)
        return res, ("oanda_yfinance_single" if res else "oanda_single_failed")

    # ------------------------------------------------------------------
    # Binance (Zero-weight Sentinel WS reuse + lightweight REST fallback)
    # ------------------------------------------------------------------
    async def _fetch_binance_tickers(self) -> Tuple[Dict[str, Dict[str, float]], str]:
        result: Dict[str, Dict[str, float]] = {}

        # Primary: reuse live SentinelMarketFeed WebSocket snapshots (0 REST calls!)
        try:
            from app.services.sentinel.market_feed import sentinel_market_feed

            spot_map = getattr(sentinel_market_feed, "_tickers", {}).get("spot") or {}
            fut_map = getattr(sentinel_market_feed, "_tickers", {}).get("futures") or {}

            for snap in spot_map.values():
                if snap.price and snap.price > 0 and math.isfinite(snap.change_percent_24h):
                    sym = f"{snap.base_asset}/{snap.quote_asset}"
                    result[sym] = {
                        "price": float(snap.price),
                        "change24h": round(float(snap.change_percent_24h), 4),
                        "volume24h": round(float(snap.quote_volume_24h or 0.0), 2),
                    }

            for snap in fut_map.values():
                if snap.price and snap.price > 0 and math.isfinite(snap.change_percent_24h):
                    sym = f"{snap.base_asset}/{snap.quote_asset}:{snap.quote_asset}"
                    result[sym] = {
                        "price": float(snap.price),
                        "change24h": round(float(snap.change_percent_24h), 4),
                        "volume24h": round(float(snap.quote_volume_24h or 0.0), 2),
                    }

            if len(spot_map) > 50 and len(fut_map) > 20:
                return result, "sentinel_ws"
        except Exception as exc:
            logger.debug(f"[ExchangeTickers] Sentinel WS lookup skipped: {exc}")

        # Fallback: direct bulk 24hr REST endpoints (Spot + USD-M Futures)
        from app.services.sentinel.market_feed import split_symbol_fallback

        # Build exact raw-id -> unified-symbol maps from cached CCXT markets when available
        spot_id_map: Dict[str, str] = {}
        fut_id_map: Dict[str, str] = {}
        try:
            from app.services.ccxt_service import ccxt_service
            spot_m = ccxt_service._market_cache.get("binance_spot") or {}
            swap_m = ccxt_service._market_cache.get("binance_swap") or {}
            for sym, meta in spot_m.items():
                if isinstance(meta, dict) and meta.get("id"):
                    spot_id_map[str(meta["id"]).upper()] = sym
            for sym, meta in swap_m.items():
                if isinstance(meta, dict) and meta.get("id"):
                    fut_id_map[str(meta["id"]).upper()] = sym
        except Exception:
            pass

        client = self._get_http()

        async def _get_first_ok(urls: Tuple[str, ...]) -> Optional[List[Dict[str, Any]]]:
            for u in urls:
                try:
                    resp = await client.get(u)
                    if resp.status_code == 200:
                        data = resp.json()
                        if isinstance(data, list):
                            return data
                except Exception:
                    continue
            return None

        spot_rows, fut_rows = await asyncio.gather(
            _get_first_ok(BINANCE_SPOT_24HR_URLS),
            _get_first_ok(BINANCE_FUTURES_24HR_URLS),
            return_exceptions=True,
        )

        if isinstance(spot_rows, list):
            for item in spot_rows:
                raw_id = str(item.get("symbol") or "").upper()
                if not raw_id:
                    continue
                px = _safe_float(item.get("lastPrice"))
                chg = _safe_float(item.get("priceChangePercent"))
                vol = _safe_float(item.get("quoteVolume")) or 0.0
                if px is None or px <= 0 or chg is None:
                    continue
                unified = spot_id_map.get(raw_id)
                if not unified:
                    base, quote = split_symbol_fallback(raw_id)
                    unified = f"{base}/{quote}"
                result[unified] = {
                    "price": px,
                    "change24h": round(chg, 4),
                    "volume24h": round(vol, 2),
                }

        if isinstance(fut_rows, list):
            for item in fut_rows:
                raw_id = str(item.get("symbol") or "").upper()
                if not raw_id:
                    continue
                px = _safe_float(item.get("lastPrice"))
                chg = _safe_float(item.get("priceChangePercent"))
                vol = _safe_float(item.get("quoteVolume")) or 0.0
                if px is None or px <= 0 or chg is None:
                    continue
                unified = fut_id_map.get(raw_id)
                if not unified:
                    base, quote = split_symbol_fallback(raw_id)
                    unified = f"{base}/{quote}:{quote}"
                result[unified] = {
                    "price": px,
                    "change24h": round(chg, 4),
                    "volume24h": round(vol, 2),
                }

        return result, "binance_rest_bulk"

    # ------------------------------------------------------------------
    # Coinbase (Single public brokerage market/products bulk request)
    # ------------------------------------------------------------------
    async def _fetch_coinbase_tickers(self) -> Tuple[Dict[str, Dict[str, float]], str]:
        result: Dict[str, Dict[str, float]] = {}

        # Primary: Public Coinbase Advanced Trade products list (returns price + 24h % for all pairs in 1 call)
        try:
            client = self._get_http()
            resp = await client.get(COINBASE_PUBLIC_PRODUCTS_URL)
            if resp.status_code == 200:
                data = resp.json()
                products = data.get("products") if isinstance(data, dict) else []
                if isinstance(products, list):
                    for prod in products:
                        if not isinstance(prod, dict):
                            continue
                        base = str(prod.get("base_currency_id") or "").upper()
                        quote = str(prod.get("quote_currency_id") or "").upper()
                        if not base or not quote:
                            pid = str(prod.get("product_id") or "")
                            if "-" in pid:
                                parts = pid.split("-", 1)
                                base, quote = parts[0].upper(), parts[1].upper()
                        if not base or not quote:
                            continue
                        px = _safe_float(prod.get("price"))
                        chg = _safe_float(prod.get("price_percentage_change_24h"))
                        base_vol = _safe_float(prod.get("volume_24h")) or 0.0
                        if px is None or px <= 0 or chg is None:
                            continue
                        result[f"{base}/{quote}"] = {
                            "price": px,
                            "change24h": round(chg, 4),
                            "volume24h": round(base_vol * px, 2),
                        }
                if result:
                    # Also opportunistically merge Coinbase perpetual/swap tickers via CCXT if available
                    try:
                        cb_ex = await market_depth_service.get_exchange_instance("coinbase")
                        swap_raw = await asyncio.wait_for(cb_ex.fetch_tickers(None, {"type": "swap"}), timeout=10.0) or {}
                        for sym, raw_t in swap_raw.items():
                            if sym and isinstance(raw_t, dict) and sym not in result:
                                entry = _extract_ticker_entry(raw_t, "coinbase", symbol=str(sym))
                                if entry is not None:
                                    result[str(sym)] = entry
                    except Exception:
                        pass
                    return result, "coinbase_public_bulk"
        except Exception as exc:
            logger.debug(f"[ExchangeTickers] Coinbase public REST fallback failed: {exc}")

        # Secondary: CCXT fetch_tickers
        return await self._fetch_ccxt_bulk_tickers("coinbase")

    # ------------------------------------------------------------------
    # OANDA Forex (Daily candle / yfinance batch daily % change)
    # ------------------------------------------------------------------
    async def _fetch_oanda_tickers(self) -> Tuple[Dict[str, Dict[str, float]], str]:
        result: Dict[str, Dict[str, float]] = {}
        try:
            pairs = await market_depth_service.get_exchange_markets("oanda")
        except Exception:
            pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD", "EUR/GBP", "EUR/JPY", "GBP/JPY"]

        if not pairs:
            return result, "oanda_empty"

        account_id = os.getenv("OANDA_ACCOUNT_ID")
        api_key = os.getenv("OANDA_API_KEY")

        # 1. OANDA v3 daily candles when credentials exist (bounded concurrency, capped to 40 pairs)
        if account_id and api_key:
            client = self._get_http()
            headers = {"Authorization": f"Bearer {api_key}"}
            sem = asyncio.Semaphore(8)

            async def _fetch_oanda_one(sym: str) -> None:
                oanda_sym = sym.replace("/", "_")
                url = f"https://api-fxpractice.oanda.com/v3/instruments/{oanda_sym}/candles?count=2&granularity=D&price=M"
                async with sem:
                    try:
                        resp = await client.get(url, headers=headers)
                        if resp.status_code != 200:
                            return
                        candles = (resp.json() or {}).get("candles") or []
                        if not candles:
                            return
                        latest = candles[-1]
                        mid = latest.get("mid") or {}
                        close_px = _safe_float(mid.get("c"))
                        open_px = _safe_float(mid.get("o"))
                        if len(candles) >= 2:
                            prev_close = _safe_float((candles[-2].get("mid") or {}).get("c"))
                            if prev_close and prev_close > 0:
                                open_px = prev_close
                        if close_px and close_px > 0 and open_px and open_px > 0:
                            chg = ((close_px - open_px) / open_px) * 100.0
                            vol = _safe_float(latest.get("volume")) or 0.0
                            result[sym] = {
                                "price": close_px,
                                "change24h": round(chg, 4),
                                "volume24h": round(vol, 2),
                            }
                    except Exception:
                        return

            await asyncio.gather(*[_fetch_oanda_one(p) for p in pairs[:40]], return_exceptions=True)
            if result:
                return result, "oanda_daily_candles"

        # 2. Fallback: batch yfinance daily download in 1 thread call
        def _yf_batch(symbols_list: List[str]) -> Dict[str, Dict[str, float]]:
            out: Dict[str, Dict[str, float]] = {}
            try:
                import yfinance as yf
            except Exception:
                return out

            yf_map = {f"{s.replace('/', '').replace('_', '')}=X": s for s in symbols_list[:40]}
            if not yf_map:
                return out

            try:
                df = yf.download(
                    tickers=list(yf_map.keys()),
                    period="5d",
                    interval="1d",
                    group_by="ticker",
                    progress=False,
                    threads=True,
                    auto_adjust=False,
                )
            except Exception as exc:
                logger.debug(f"[ExchangeTickers] yfinance batch download failed: {exc}")
                return out

            if df is None or getattr(df, "empty", True):
                return out

            is_multi = hasattr(df.columns, "levels") and len(getattr(df.columns, "levels", [])) > 1
            for yf_sym, orig_sym in yf_map.items():
                try:
                    sub = df[yf_sym] if is_multi else df
                    if sub is None or sub.empty or "Close" not in sub:
                        continue
                    closes = sub["Close"].dropna()
                    if len(closes) < 1:
                        continue
                    last_px = _safe_float(closes.iloc[-1])
                    if len(closes) >= 2:
                        ref_px = _safe_float(closes.iloc[-2])
                    else:
                        opens = sub["Open"].dropna() if "Open" in sub else []
                        ref_px = _safe_float(opens.iloc[-1]) if len(opens) >= 1 else None
                    if last_px and last_px > 0 and ref_px and ref_px > 0:
                        chg = ((last_px - ref_px) / ref_px) * 100.0
                        out[orig_sym] = {
                            "price": round(last_px, 6),
                            "change24h": round(chg, 4),
                            "volume24h": 0.0,
                        }
                except Exception:
                    continue
            return out

        yf_res = await asyncio.to_thread(_yf_batch, pairs)
        return yf_res, "oanda_yfinance_daily"

    # ------------------------------------------------------------------
    # Generic CCXT Bulk Fetcher (Bybit, OKX, KuCoin, Kraken, Bitget, Gate, HTX, MEXC, Bitfinex)
    # ------------------------------------------------------------------
    async def _fetch_ccxt_bulk_tickers(self, base_ex: str) -> Tuple[Dict[str, Dict[str, float]], str]:
        merged: Dict[str, Dict[str, float]] = {}

        async def _safe_fetch(exchange: Any, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
            try:
                if params:
                    return await asyncio.wait_for(exchange.fetch_tickers(None, params), timeout=20.0) or {}
                return await asyncio.wait_for(exchange.fetch_tickers(), timeout=20.0) or {}
            except Exception as exc:
                logger.debug(f"[ExchangeTickers] fetch_tickers({base_ex}, params={params}) skipped: {exc}")
                return {}

        tasks: List[Any] = []

        if base_ex in SEPARATE_FUTURES_EXCHANGES:
            spot_ex = await market_depth_service.get_exchange_instance(base_ex)
            tasks.append(_safe_fetch(spot_ex))
            try:
                fut_ex = await market_depth_service.get_exchange_instance(base_ex, symbol="BTC/USDT:USDT")
                tasks.append(_safe_fetch(fut_ex))
            except Exception as exc:
                logger.debug(f"[ExchangeTickers] Futures instance unavailable for {base_ex}: {exc}")
        elif base_ex in DUAL_MARKET_PARAMS:
            ex = await market_depth_service.get_exchange_instance(base_ex)
            for p in DUAL_MARKET_PARAMS[base_ex]:
                tasks.append(_safe_fetch(ex, p))
        else:
            ex = await market_depth_service.get_exchange_instance(base_ex)
            tasks.append(_safe_fetch(ex))

        batches = await asyncio.gather(*tasks, return_exceptions=True)

        for batch in batches:
            if not isinstance(batch, dict):
                continue
            for sym, raw_ticker in batch.items():
                if not sym or not isinstance(raw_ticker, dict):
                    continue
                entry = _extract_ticker_entry(raw_ticker, base_ex, symbol=str(sym))
                if entry is not None:
                    merged[str(sym)] = entry

        return merged, "ccxt_bulk"


exchange_ticker_service = ExchangeTickerService()
