"""
Sentinel Live Market Feed (100% Real Binance Spot & USD-M Futures Data — Zero Mock Fallback)
===========================================================================================
Maintains:
1. Live exchange symbol catalog (exchangeInfo) for Spot & USD-M Perpetual Futures.
2. Live real-time 24h ticker snapshots via Binance !miniTicker@arr WebSocket streams
   (seeded immediately via REST /ticker/24hr on boot so first-second requests are live).
3. Cached real OHLCV klines for sparklines and closed-candle technical indicator evaluation.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

import httpx
import websockets

from app.services.sentinel.indicators import Candle, TIMEFRAME_MS

logger = logging.getLogger(__name__)

SPOT_REST_BASES = (
    "https://data-api.binance.vision",
    "https://api.binance.com",
)
FUTURES_REST_BASES = (
    "https://fapi.binance.com",
)

SPOT_WS_URLS = (
    "wss://stream.binance.com:9443/ws/!miniTicker@arr",
    "wss://data-stream.binance.vision/ws/!miniTicker@arr",
)
FUTURES_WS_URLS = (
    "wss://fstream.binance.com/market/ws/!miniTicker@arr",
    "wss://fstream.binance.com/ws/!miniTicker@arr",
)

COMMON_QUOTES = ("USDT", "USDC", "FDUSD", "BUSD", "BTC", "ETH", "BNB", "EUR", "TRY", "TUSD")


@dataclass
class SymbolInfo:
    symbol: str           # e.g. BTCUSDT
    base_asset: str       # e.g. BTC
    quote_asset: str      # e.g. USDT
    market: str           # 'spot' | 'futures'

    @property
    def display_symbol(self) -> str:
        return f"{self.base_asset}/{self.quote_asset}"


@dataclass
class TickerSnapshot:
    symbol: str
    base_asset: str
    quote_asset: str
    market: str
    price: float
    change_percent_24h: float
    high_24h: float
    low_24h: float
    volume_24h: float
    quote_volume_24h: float
    updated_at: float

    def to_dict(self) -> Dict[str, Any]:
        return {
            "symbol": self.symbol,
            "display_symbol": f"{self.base_asset}/{self.quote_asset}",
            "base_asset": self.base_asset,
            "quote_asset": self.quote_asset,
            "market": self.market,
            "price": self.price,
            "change_percent_24h": self.change_percent_24h,
            "high_24h": self.high_24h,
            "low_24h": self.low_24h,
            "volume_24h": self.volume_24h,
            "quote_volume_24h": self.quote_volume_24h,
            "updated_at": self.updated_at,
        }


def split_symbol_fallback(symbol: str) -> Tuple[str, str]:
    """Best-effort base/quote split when exchangeInfo hasn't populated yet."""
    sym = symbol.upper().replace("/", "").replace("-", "")
    for q in COMMON_QUOTES:
        if sym.endswith(q) and len(sym) > len(q):
            return sym[: -len(q)], q
    return sym, "USDT"


class SentinelMarketFeed:
    """Shared singleton live feed for Binance Spot & USD-M Perpetual Futures."""

    def __init__(self) -> None:
        self._catalog: Dict[str, Dict[str, SymbolInfo]] = {"spot": {}, "futures": {}}
        self._tickers: Dict[str, Dict[str, TickerSnapshot]] = {"spot": {}, "futures": {}}
        self._catalog_loaded_at: Dict[str, float] = {"spot": 0.0, "futures": 0.0}
        self._kline_cache: Dict[Tuple[str, str, str, int], Tuple[float, List[Candle]]] = {}

        self._http: Optional[httpx.AsyncClient] = None
        self._running = False
        self._tasks: List[asyncio.Task] = []

        self.spot_connected: bool = False
        self.futures_connected: bool = False
        self.last_spot_tick_at: Optional[float] = None
        self.last_futures_tick_at: Optional[float] = None

    def _get_http(self) -> httpx.AsyncClient:
        if self._http is None or self._http.is_closed:
            self._http = httpx.AsyncClient(
                timeout=httpx.Timeout(30.0, connect=10.0),
                headers={"User-Agent": "CosmoQuantAI-Sentinel/1.0"},
            )
        return self._http

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._tasks = [
            asyncio.create_task(self._bootstrap_and_refresh_catalog(), name="sentinel_catalog"),
            asyncio.create_task(self._ws_loop("spot", SPOT_WS_URLS), name="sentinel_ws_spot"),
            asyncio.create_task(self._ws_loop("futures", FUTURES_WS_URLS), name="sentinel_ws_futures"),
        ]
        logger.info("🛰️ Sentinel live market feed started (Binance Spot + USD-M Futures).")

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        self.spot_connected = False
        self.futures_connected = False
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None
        logger.info("🛑 Sentinel live market feed stopped.")

    async def _rest_get_json(
        self,
        bases: Tuple[str, ...],
        path: str,
        params: Optional[dict] = None,
        retries: int = 2,
    ) -> Any:
        client = self._get_http()
        last_err: Optional[Exception] = None
        for attempt in range(retries + 1):
            for base in bases:
                try:
                    resp = await client.get(f"{base}{path}", params=params)
                    if resp.status_code == 200:
                        return resp.json()
                    last_err = RuntimeError(f"HTTP {resp.status_code} from {base}{path}")
                except Exception as exc:
                    last_err = exc
            if attempt < retries and self._running:
                await asyncio.sleep(1.5 * (attempt + 1))
        if last_err:
            raise last_err
        return None

    async def ensure_catalog(self, market: str) -> None:
        now = time.time()
        if self._catalog.get(market) and (now - self._catalog_loaded_at.get(market, 0.0) < 21600):
            return
        await self._load_catalog(market)

    async def _load_catalog(self, market: str) -> None:
        try:
            if market == "spot":
                data = await self._rest_get_json(SPOT_REST_BASES, "/api/v3/exchangeInfo")
            else:
                data = await self._rest_get_json(FUTURES_REST_BASES, "/fapi/v1/exchangeInfo")
            if not isinstance(data, dict):
                return
            symbols_raw = data.get("symbols") or []
            parsed: Dict[str, SymbolInfo] = {}
            for s in symbols_raw:
                if s.get("status") != "TRADING":
                    continue
                if market == "futures" and s.get("contractType") != "PERPETUAL":
                    continue
                sym = str(s.get("symbol") or "").upper()
                base = str(s.get("baseAsset") or "").upper()
                quote = str(s.get("quoteAsset") or "").upper()
                if not sym or not base or not quote:
                    continue
                parsed[sym] = SymbolInfo(symbol=sym, base_asset=base, quote_asset=quote, market=market)
            if parsed:
                self._catalog[market] = parsed
                self._catalog_loaded_at[market] = time.time()
                logger.info(f"✅ Sentinel catalog loaded: {len(parsed)} {market} symbols.")
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
            logger.warning(f"⚠️ Sentinel {market} exchangeInfo load failed: {err_msg}")

    async def _seed_tickers_rest(self, market: str) -> None:
        try:
            if market == "spot":
                rows = await self._rest_get_json(SPOT_REST_BASES, "/api/v3/ticker/24hr")
            else:
                rows = await self._rest_get_json(FUTURES_REST_BASES, "/fapi/v1/ticker/24hr")
            if not isinstance(rows, list):
                return
            now = time.time()
            cat = self._catalog.get(market, {})
            store = self._tickers[market]
            count = 0
            for item in rows:
                sym = str(item.get("symbol") or "").upper()
                if not sym:
                    continue
                if cat and sym not in cat:
                    continue
                try:
                    price = float(item.get("lastPrice") or 0.0)
                    if price <= 0:
                        continue
                    info = cat.get(sym)
                    base, quote = (info.base_asset, info.quote_asset) if info else split_symbol_fallback(sym)
                    store[sym] = TickerSnapshot(
                        symbol=sym,
                        base_asset=base,
                        quote_asset=quote,
                        market=market,
                        price=price,
                        change_percent_24h=float(item.get("priceChangePercent") or 0.0),
                        high_24h=float(item.get("highPrice") or price),
                        low_24h=float(item.get("lowPrice") or price),
                        volume_24h=float(item.get("volume") or 0.0),
                        quote_volume_24h=float(item.get("quoteVolume") or 0.0),
                        updated_at=now,
                    )
                    count += 1
                except (ValueError, TypeError):
                    continue
            if count > 0:
                if market == "spot":
                    self.last_spot_tick_at = now
                else:
                    self.last_futures_tick_at = now
                logger.info(f"✅ Sentinel seeded {count} live {market} 24h tickers.")
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
            logger.warning(f"⚠️ Sentinel {market} REST ticker seed failed: {err_msg}")

    async def _bootstrap_and_refresh_catalog(self) -> None:
        # Short stagger so startup CCXT pre-warming and WS handshakes don't saturate local sockets
        await asyncio.sleep(3.0)
        if not self._running:
            return
        # Initial load + seed both Spot and Futures
        await asyncio.gather(
            self._load_catalog("spot"),
            self._load_catalog("futures"),
            return_exceptions=True,
        )
        await asyncio.gather(
            self._seed_tickers_rest("spot"),
            self._seed_tickers_rest("futures"),
            return_exceptions=True,
        )
        while self._running:
            catalog_incomplete = not self._catalog["spot"] or not self._catalog["futures"]
            sleep_seconds = 30.0 if catalog_incomplete else 6 * 3600
            await asyncio.sleep(sleep_seconds)
            if not self._running:
                break
            await asyncio.gather(
                self._load_catalog("spot"),
                self._load_catalog("futures"),
                return_exceptions=True,
            )
            if catalog_incomplete:
                await asyncio.gather(
                    self._seed_tickers_rest("spot"),
                    self._seed_tickers_rest("futures"),
                    return_exceptions=True,
                )

    async def _ws_loop(self, market: str, urls: Tuple[str, ...]) -> None:
        reconnect_delay = 1.5
        url_idx = 0
        while self._running:
            url = urls[url_idx % len(urls)]
            try:
                # Binance !miniTicker@arr streams push ticks every ~1s and send server-side PING frames
                # (auto-ponged by `websockets`). Disabling client-initiated pings avoids false-positive
                # 1011 keepalive timeouts when Binance Futures edges delay client pongs, while the 45s
                # ws.recv() watchdog below still detects truly stalled sockets reliably.
                async with websockets.connect(
                    url,
                    ping_interval=None,
                    ping_timeout=None,
                    open_timeout=15,
                    close_timeout=5,
                    max_size=8 * 1024 * 1024,
                ) as ws:
                    if market == "spot":
                        self.spot_connected = True
                    else:
                        self.futures_connected = True
                    logger.info(f"🔗 Sentinel {market} live ticker WS connected ({url}).")

                    while self._running:
                        raw = await asyncio.wait_for(ws.recv(), timeout=45.0)
                        reconnect_delay = 1.5
                        self._ingest_ticker_array(market, raw)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                if market == "spot":
                    self.spot_connected = False
                else:
                    self.futures_connected = False
                url_idx += 1
                if self._running:
                    logger.warning(
                        f"⚠️ Sentinel {market} ticker WS disconnected ({type(exc).__name__}: {exc}). "
                        f"Reconnecting in {reconnect_delay:.1f}s..."
                    )
                    await asyncio.sleep(reconnect_delay)
                    reconnect_delay = min(reconnect_delay * 2.0, 30.0)
        if market == "spot":
            self.spot_connected = False
        else:
            self.futures_connected = False

    def _ingest_ticker_array(self, market: str, raw: str) -> None:
        try:
            payload = json.loads(raw)
        except Exception:
            return
        if not isinstance(payload, list):
            return
        now = time.time()
        cat = self._catalog.get(market, {})
        store = self._tickers[market]
        updated = False
        for item in payload:
            sym = item.get("s")
            if not sym:
                continue
            if cat and sym not in cat:
                continue
            try:
                price = float(item.get("c") or 0.0)
                if price <= 0:
                    continue
                if item.get("P") is not None:
                    chg_pct = float(item.get("P") or 0.0)
                else:
                    open_px = float(item.get("o") or 0.0)
                    chg_pct = ((price - open_px) / open_px) * 100.0 if open_px > 0 else 0.0
                info = cat.get(sym)
                base, quote = (info.base_asset, info.quote_asset) if info else split_symbol_fallback(sym)
                store[sym] = TickerSnapshot(
                    symbol=sym,
                    base_asset=base,
                    quote_asset=quote,
                    market=market,
                    price=price,
                    change_percent_24h=chg_pct,
                    high_24h=float(item.get("h") or price),
                    low_24h=float(item.get("l") or price),
                    volume_24h=float(item.get("v") or 0.0),
                    quote_volume_24h=float(item.get("q") or 0.0),
                    updated_at=now,
                )
                updated = True
            except (ValueError, TypeError):
                continue
        if updated:
            if market == "spot":
                self.last_spot_tick_at = now
            else:
                self.last_futures_tick_at = now

    # ── Public Read APIs ──────────────────────────────────────────────────────

    def get_ticker(self, market: str, symbol: str) -> Optional[TickerSnapshot]:
        return self._tickers.get(market, {}).get(symbol.upper())

    def get_tickers(self, market: str, symbols: List[str]) -> Dict[str, TickerSnapshot]:
        store = self._tickers.get(market, {})
        result: Dict[str, TickerSnapshot] = {}
        for s in symbols:
            key = s.upper().replace("/", "").replace("-", "")
            snap = store.get(key)
            if snap is not None:
                result[key] = snap
        return result

    async def resolve_symbol(self, market: str, raw_symbol: str) -> Optional[SymbolInfo]:
        sym = raw_symbol.strip().upper().replace("/", "").replace("-", "")
        if market not in ("spot", "futures"):
            return None
        cat = self._catalog.get(market, {})
        if sym in cat:
            return cat[sym]
        if not cat:
            await self.ensure_catalog(market)
            cat = self._catalog.get(market, {})
            if sym in cat:
                return cat[sym]
        # Fallback to live ticker map if exchangeInfo temporarily failed
        snap = self._tickers.get(market, {}).get(sym)
        if snap is not None:
            return SymbolInfo(
                symbol=snap.symbol,
                base_asset=snap.base_asset,
                quote_asset=snap.quote_asset,
                market=market,
            )
        return None

    async def search_symbols(
        self,
        market: str = "spot",
        query: str = "",
        limit: int = 30,
    ) -> List[Dict[str, Any]]:
        if market not in ("spot", "futures"):
            market = "spot"
        if not self._catalog.get(market):
            await self.ensure_catalog(market)
        if not self._tickers.get(market):
            await self._seed_tickers_rest(market)

        cat = self._catalog.get(market, {})
        tickers = self._tickers.get(market, {})
        q = query.strip().upper().replace("/", "").replace("-", "")

        candidates: List[Tuple[int, float, SymbolInfo, Optional[TickerSnapshot]]] = []
        source_infos = list(cat.values()) if cat else [
            SymbolInfo(t.symbol, t.base_asset, t.quote_asset, market) for t in tickers.values()
        ]

        for info in source_infos:
            # Default browse view prioritizes USDT/USDC liquid markets when query is empty
            if not q and info.quote_asset not in ("USDT", "USDC"):
                continue
            rank = 0
            if q:
                if info.symbol == q or info.base_asset == q:
                    rank = 3
                elif info.base_asset.startswith(q) or info.symbol.startswith(q):
                    rank = 2
                elif q in info.symbol or q in f"{info.base_asset}{info.quote_asset}":
                    rank = 1
                else:
                    continue
            snap = tickers.get(info.symbol)
            vol = snap.quote_volume_24h if snap else 0.0
            candidates.append((rank, vol, info, snap))

        candidates.sort(key=lambda row: (row[0], row[1]), reverse=True)
        out: List[Dict[str, Any]] = []
        for _, _, info, snap in candidates[:limit]:
            out.append(
                {
                    "symbol": info.symbol,
                    "display_symbol": info.display_symbol,
                    "base_asset": info.base_asset,
                    "quote_asset": info.quote_asset,
                    "market": market,
                    "price": snap.price if snap else None,
                    "change_percent_24h": snap.change_percent_24h if snap else None,
                    "quote_volume_24h": snap.quote_volume_24h if snap else None,
                }
            )
        return out

    async def fetch_klines(
        self,
        market: str,
        symbol: str,
        interval: str = "1h",
        limit: int = 24,
        closed_only: bool = False,
    ) -> List[Candle]:
        """Fetch real Binance OHLCV candles with TTL caching."""
        sym = symbol.upper().replace("/", "").replace("-", "")
        fetch_limit = min(max(limit + (1 if closed_only else 0), 2), 500)
        cache_key = (market, sym, interval, fetch_limit)
        now = time.time()

        # Cache TTL scales with timeframe (min 15s, max 90s)
        tf_sec = TIMEFRAME_MS.get(interval, 60_000) / 1000.0
        ttl = max(15.0, min(90.0, tf_sec * 0.25))

        cached = self._kline_cache.get(cache_key)
        if cached and (now - cached[0] < ttl):
            raw_candles = cached[1]
        else:
            params = {"symbol": sym, "interval": interval, "limit": fetch_limit}
            if market == "futures":
                rows = await self._rest_get_json(FUTURES_REST_BASES, "/fapi/v1/klines", params=params)
            else:
                rows = await self._rest_get_json(SPOT_REST_BASES, "/api/v3/klines", params=params)
            raw_candles = []
            if isinstance(rows, list):
                for row in rows:
                    try:
                        raw_candles.append(
                            (
                                float(row[0]),  # open_time_ms
                                float(row[1]),  # open
                                float(row[2]),  # high
                                float(row[3]),  # low
                                float(row[4]),  # close
                                float(row[5]),  # volume
                            )
                        )
                    except (IndexError, ValueError, TypeError):
                        continue
            if len(self._kline_cache) > 1000:
                self._kline_cache.clear()
            if raw_candles:
                self._kline_cache[cache_key] = (now, raw_candles)

        if not raw_candles:
            return []

        if closed_only:
            # Drop the currently forming candle if its close time is in the future
            tf_ms = TIMEFRAME_MS.get(interval, 60_000)
            now_ms = now * 1000.0
            closed = [c for c in raw_candles if (c[0] + tf_ms) <= now_ms]
            return closed[-limit:] if len(closed) > limit else closed

        return raw_candles[-limit:]

    async def fetch_sparklines(
        self,
        market: str,
        symbols: List[str],
        interval: str = "1h",
        limit: int = 24,
    ) -> Dict[str, List[float]]:
        """Fetch real close-price series for multiple symbols concurrently (capped concurrency)."""
        sem = asyncio.Semaphore(6)
        results: Dict[str, List[float]] = {}

        async def _one(sym: str) -> None:
            clean = sym.upper().replace("/", "").replace("-", "")
            async with sem:
                try:
                    candles = await self.fetch_klines(market, clean, interval=interval, limit=limit, closed_only=False)
                    if candles:
                        results[clean] = [c[4] for c in candles]
                except Exception as exc:
                    logger.debug(f"[SentinelFeed] Sparkline fetch skipped for {market}:{clean}: {exc}")

        await asyncio.gather(*[_one(s) for s in symbols[:40]], return_exceptions=True)
        return results

    def health_snapshot(self) -> Dict[str, Any]:
        return {
            "spot_connected": self.spot_connected,
            "futures_connected": self.futures_connected,
            "spot_symbols_cached": len(self._tickers.get("spot", {})),
            "futures_symbols_cached": len(self._tickers.get("futures", {})),
            "last_spot_tick_at": self.last_spot_tick_at,
            "last_futures_tick_at": self.last_futures_tick_at,
        }


sentinel_market_feed = SentinelMarketFeed()
