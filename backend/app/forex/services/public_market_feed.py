"""
Real-time Public Forex / Metals / Crypto CFD Market Data Feed (Yahoo Finance v8 Async).
Provides genuine live market OHLC candles and latest quotes for Paper Trading &
unconnected terminal previews so charts never rely on synthetic sine-wave mock data
unless the host is completely offline.
"""

import logging
import math
import time
from typing import Dict, List, Optional, Tuple

import aiohttp

from app.forex.services.base_broker import (
    ForexCandle,
    ForexTick,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)

logger = logging.getLogger(__name__)

# UI timeframe -> (Yahoo interval, Yahoo range)
_YF_INTERVAL_MAP: Dict[str, Tuple[str, str]] = {
    "1s": ("1m", "1d"),
    "5s": ("1m", "1d"),
    "15s": ("1m", "1d"),
    "1m": ("1m", "5d"),
    "3m": ("2m", "5d"),
    "5m": ("5m", "1mo"),
    "10m": ("5m", "1mo"),
    "15m": ("15m", "1mo"),
    "30m": ("30m", "1mo"),
    "1h": ("1h", "3mo"),
    "2h": ("1h", "6mo"),
    "4h": ("1h", "6mo"),
    "1d": ("1d", "2y"),
    "1w": ("1wk", "5y"),
    "1M": ("1mo", "10y"),
}

_SYMBOL_OVERRIDE: Dict[str, str] = {
    "XAU/USD": "GC=F",
    "XAG/USD": "SI=F",
    "BTC/USD": "BTC-USD",
    "ETH/USD": "ETH-USD",
    "US30/USD": "^DJI",
    "NAS100/USD": "^NDX",
}

_TIMEFRAME_SECONDS: Dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "15s": 15,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "10m": 600,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "1d": 86400,
    "1w": 604800,
}

# Yahoo Finance v8 strict maximum lookback per interval (with safety buffer to avoid HTTP 422)
_YF_MAX_LOOKBACK_SEC: Dict[str, int] = {
    "1m": int(6.5 * 86400),     # Yahoo hard limit: 7 days
    "2m": 58 * 86400,           # Yahoo hard limit: 60 days
    "5m": 58 * 86400,           # Yahoo hard limit: 60 days
    "15m": 58 * 86400,          # Yahoo hard limit: 60 days
    "30m": 58 * 86400,          # Yahoo hard limit: 60 days
    "1h": 720 * 86400,          # Yahoo hard limit: 730 days
}

_YF_PAGE_SPAN_SEC: Dict[str, int] = {
    "1m": 3 * 86400,
    "2m": 7 * 86400,
    "5m": 10 * 86400,
    "15m": 14 * 86400,
    "30m": 21 * 86400,
    "1h": 45 * 86400,
    "1d": 365 * 86400,
    "1wk": 3 * 365 * 86400,
    "1mo": 10 * 365 * 86400,
}


def to_yahoo_fx_symbol(symbol: str) -> str:
    canon = to_canonical_pair(symbol)
    if canon in _SYMBOL_OVERRIDE:
        return _SYMBOL_OVERRIDE[canon]
    clean = canon.replace("/", "").replace("_", "")
    return f"{clean}=X"


class PublicForexFeed:
    def __init__(self):
        self._candle_cache: Dict[str, Tuple[float, List[ForexCandle]]] = {}
        self._quote_cache: Dict[str, Tuple[float, ForexTick]] = {}
        self._last_known_price: Dict[str, float] = {}
        self._session: Optional[aiohttp.ClientSession] = None

    async def _get_session(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            connector = aiohttp.TCPConnector(limit=32, ttl_dns_cache=300)
            self._session = aiohttp.ClientSession(
                connector=connector,
                headers={"User-Agent": "Mozilla/5.0 (CosmoCoreAI Forex Terminal)"},
            )
        return self._session

    def get_last_known_price(self, symbol: str) -> Optional[float]:
        canon = to_canonical_pair(symbol)
        px = self._last_known_price.get(canon)
        return px if px and math.isfinite(px) and px > 0 else None

    @staticmethod
    def sanitize_candles(candles: List[ForexCandle]) -> List[ForexCandle]:
        valid: List[ForexCandle] = []
        for c in candles:
            if (
                c.time > 0
                and math.isfinite(c.open)
                and math.isfinite(c.high)
                and math.isfinite(c.low)
                and math.isfinite(c.close)
                and c.open > 0
                and c.high > 0
                and c.low > 0
                and c.close > 0
            ):
                hi = max(c.open, c.high, c.low, c.close)
                lo = min(c.open, c.high, c.low, c.close)
                valid.append(
                    ForexCandle(
                        time=c.time,
                        open=c.open,
                        high=hi,
                        low=lo,
                        close=c.close,
                        volume=c.volume if math.isfinite(c.volume) and c.volume >= 0 else 0.0,
                    )
                )
        if len(valid) < 5:
            return valid
        closes = sorted(c.close for c in valid)
        median_close = closes[len(closes) // 2]
        if median_close <= 0:
            return valid
        min_ok = median_close * 0.55
        max_ok = median_close * 1.45
        return [
            c
            for c in valid
            if min_ok <= c.low and c.high <= max_ok and min_ok <= c.open <= max_ok and min_ok <= c.close <= max_ok
        ]

    async def get_candles(
        self,
        symbol: str,
        timeframe: str = "15m",
        limit: int = 250,
        before_sec: Optional[int] = None,
    ) -> List[ForexCandle]:
        canon = to_canonical_pair(symbol)
        yf_sym = to_yahoo_fx_symbol(canon)
        yf_interval, yf_range = _YF_INTERVAL_MAP.get(timeframe, ("15m", "1mo"))

        cache_key = f"{yf_sym}:{timeframe}:{before_sec or 0}"
        now = time.monotonic()
        cached = self._candle_cache.get(cache_key)
        ttl = 12.0 if not before_sec else 120.0
        if cached and (now - cached[0]) < ttl:
            return cached[1][-limit:]

        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yf_sym}"
        params: Dict[str, str] = {"interval": yf_interval}
        if before_sec and before_sec > 0:
            now_wall = int(time.time())
            page_span = _YF_PAGE_SPAN_SEC.get(yf_interval, 30 * 86400)
            p2 = min(int(before_sec), now_wall)
            p1 = max(0, p2 - page_span)

            max_lookback = _YF_MAX_LOOKBACK_SEC.get(yf_interval)
            if max_lookback is not None:
                earliest_allowed = max(0, now_wall - max_lookback)
                # Once pagination reaches Yahoo's intraday history ceiling, return empty cleanly
                # rather than sending an out-of-range request (HTTP 422).
                if p2 <= earliest_allowed + _TIMEFRAME_SECONDS.get(timeframe, 900):
                    return []
                p1 = max(p1, earliest_allowed)

            if p1 >= p2:
                return []
            params["period1"] = str(p1)
            params["period2"] = str(p2)
        else:
            params["range"] = yf_range

        timeout = aiohttp.ClientTimeout(total=8.0)

        try:
            session = await self._get_session()
            async with session.get(url, params=params, timeout=timeout) as resp:
                if resp.status != 200:
                    return []
                payload = await resp.json()

            result = (payload.get("chart") or {}).get("result") or []
            if not result:
                return []
            node = result[0]
            timestamps = node.get("timestamp") or []
            quote = ((node.get("indicators") or {}).get("quote") or [{}])[0]
            opens = quote.get("open") or []
            highs = quote.get("high") or []
            lows = quote.get("low") or []
            closes = quote.get("close") or []
            volumes = quote.get("volume") or []

            dec = get_price_decimals(canon)
            tf_sec = _TIMEFRAME_SECONDS.get(timeframe, 900)
            is_intraday = tf_sec < 86400
            by_ts: Dict[int, ForexCandle] = {}
            last_bucket_key: Optional[int] = None
            for i, ts in enumerate(timestamps):
                ts_int = int(ts)
                if before_sec and ts_int >= before_sec:
                    continue
                o = opens[i] if i < len(opens) else None
                h = highs[i] if i < len(highs) else None
                l = lows[i] if i < len(lows) else None
                c = closes[i] if i < len(closes) else None
                v = volumes[i] if i < len(volumes) else 0
                if o is None or h is None or l is None or c is None:
                    continue
                fo, fh, fl, fc = float(o), float(h), float(l), float(c)
                if not (math.isfinite(fo) and math.isfinite(fh) and math.isfinite(fl) and math.isfinite(fc)):
                    continue
                if fo <= 0 or fh <= 0 or fl <= 0 or fc <= 0:
                    continue

                hi = round(max(fo, fh, fl, fc), dec)
                lo = round(min(fo, fh, fl, fc), dec)
                op = round(fo, dec)
                cl = round(fc, dec)
                vol = float(v or 0)

                # Yahoo v8 appends an unaligned trailing regularMarketTime snapshot bar
                # (O=H=L=C, V=0) inside the current timeframe bucket. Merge it into the
                # aligned bucket so it updates the active bar instead of creating a dead flat candle.
                if is_intraday:
                    bucket_key = (ts_int // tf_sec) * tf_sec
                elif last_bucket_key is not None and 0 <= (ts_int - last_bucket_key) < tf_sec:
                    bucket_key = last_bucket_key
                else:
                    bucket_key = ts_int

                existing = by_ts.get(bucket_key)
                if existing is None:
                    by_ts[bucket_key] = ForexCandle(
                        time=bucket_key,
                        open=op,
                        high=hi,
                        low=lo,
                        close=cl,
                        volume=vol,
                    )
                    last_bucket_key = bucket_key
                else:
                    existing.high = max(existing.high, hi)
                    existing.low = min(existing.low, lo)
                    existing.close = cl
                    existing.volume += vol

            candles: List[ForexCandle] = self.sanitize_candles([by_ts[k] for k in sorted(by_ts.keys())])

            if timeframe in ("4h", "2h", "10m", "3m") and candles:
                bucket_sec = {"3m": 180, "10m": 600, "2h": 7200, "4h": 14400}[timeframe]
                candles = self._resample(candles, bucket_sec)

            if candles:
                self._candle_cache[cache_key] = (now, candles)
                self._last_known_price[canon] = candles[-1].close
            return candles[-limit:]
        except Exception as e:
            logger.debug(f"PublicForexFeed candles err ({canon}): {e}")
            return []

    @staticmethod
    def _resample(candles: List[ForexCandle], bucket_sec: int) -> List[ForexCandle]:
        grouped: Dict[int, ForexCandle] = {}
        for c in candles:
            b = (c.time // bucket_sec) * bucket_sec
            if b not in grouped:
                grouped[b] = ForexCandle(time=b, open=c.open, high=c.high, low=c.low, close=c.close, volume=c.volume)
            else:
                g = grouped[b]
                g.high = max(g.high, c.high)
                g.low = min(g.low, c.low)
                g.close = c.close
                g.volume += c.volume
        return [grouped[k] for k in sorted(grouped.keys())]

    async def get_live_tick(self, symbol: str, broker_name: str = "exness") -> Optional[ForexTick]:
        canon = to_canonical_pair(symbol)
        cache_key = f"{broker_name}:{canon}"
        now = time.monotonic()
        cached = self._quote_cache.get(cache_key)
        if cached and (now - cached[0]) < 2.5:
            return cached[1]

        yf_sym = to_yahoo_fx_symbol(canon)
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yf_sym}"
        timeout = aiohttp.ClientTimeout(total=5.0)
        try:
            session = await self._get_session()
            async with session.get(url, params={"interval": "1m", "range": "1d"}, timeout=timeout) as resp:
                if resp.status != 200:
                    return None
                payload = await resp.json()

            result = (payload.get("chart") or {}).get("result") or []
            if not result:
                return None
            meta = result[0].get("meta") or {}
            mid = float(meta.get("regularMarketPrice") or 0)
            if mid <= 0:
                return None

            pip = get_pip_size(canon)
            spread_pips = 0.2 if broker_name == "exness" else 0.8
            half = (spread_pips * pip) / 2.0
            dec = get_price_decimals(canon)
            tick = ForexTick(
                symbol=canon,
                broker=broker_name,
                bid=round(mid - half, dec),
                ask=round(mid + half, dec),
                mid=round(mid, dec),
                spread_pips=spread_pips,
                timestamp=time.time(),
                is_simulated=False,
            )
            self._quote_cache[cache_key] = (now, tick)
            self._last_known_price[canon] = tick.mid
            return tick
        except Exception as e:
            logger.debug(f"PublicForexFeed tick err ({canon}): {e}")
            return None


public_forex_feed = PublicForexFeed()
