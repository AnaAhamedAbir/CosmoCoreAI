import pandas as pd
import numpy as np
import logging
import math
import time
from collections import deque
from typing import List, Dict, Any, Optional
from app.services.market_depth_service import market_depth_service

import asyncio

logger = logging.getLogger(__name__)

class AdvancedMetricsService:
    def __init__(self):
        self._trade_locks = {}
        self._spoof_trackers: Dict[str, Dict[str, Any]] = {}
        self._spoof_locks: Dict[str, asyncio.Lock] = {}
        self._oib_history: Dict[str, deque] = {}

    def _get_trade_lock(self, symbol: str, exchange_id: str):
        key = f"{exchange_id}_{symbol}"
        if key not in self._trade_locks:
            self._trade_locks[key] = asyncio.Lock()
        return self._trade_locks[key]

    def _get_spoof_lock(self, tracker_key: str) -> asyncio.Lock:
        if tracker_key not in self._spoof_locks:
            self._spoof_locks[tracker_key] = asyncio.Lock()
        return self._spoof_locks[tracker_key]

    def _get_trade_lock(self, symbol: str, exchange_id: str):
        key = f"{exchange_id}_{symbol}"
        if key not in self._trade_locks:
            self._trade_locks[key] = asyncio.Lock()
        return self._trade_locks[key]
        
    async def fetch_recent_trades(self, symbol: str, exchange_id: str, limit: int = 1000) -> List[Dict[str, Any]]:
        """Fetches real trades using CCXT, with Redis List caching to prevent rate limits."""
        import json
        from app.core.redis import redis_manager

        symbol = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, symbol)
        if base_ex in ('oanda', 'cme'):
            return []

        lock = self._get_trade_lock(symbol, internal_ex)
        async with lock:
            try:
                # 1. Try to fetch from Redis stream cache (normalized for KuCoin/Kraken Futures)
                redis = redis_manager.get_redis()
                if redis:
                    trade_key = f"recent_trades:{internal_ex}:{symbol}"
                    cached_trades = await redis.lrange(trade_key, -limit, -1)
                    
                    # If we have at least 10 trades, use cache to avoid 429. 
                    # Streamer will build it up to 1000 over time.
                    if cached_trades and len(cached_trades) >= 10: 
                        parsed = []
                        for raw_item in cached_trades:
                            try:
                                raw_str = raw_item.decode("utf-8", errors="ignore") if isinstance(raw_item, (bytes, bytearray)) else str(raw_item)
                                parsed.append(json.loads(raw_str))
                            except Exception:
                                continue
                        if len(parsed) >= 10:
                            return parsed

                # 2. Fallback to REST API if cache is empty
                if base_ex == 'binance':
                    from app.services.delta_profile_service import delta_profile_service
                    trades, _ = await delta_profile_service._fetch_fallback_trades(base_ex, internal_ex, symbol, limit)
                    return trades
                    
                exchange = await market_depth_service.get_exchange_instance(base_ex, symbol)
                trades = await exchange.fetch_trades(symbol, limit=limit)
                
                # Populate cache so subsequent calls don't hit REST again
                if redis and trades:
                    trade_key = f"recent_trades:{internal_ex}:{symbol}"
                    trade_strs = [json.dumps(t) for t in trades]
                    
                    # Delete and recreate to ensure it has the historical trades
                    await redis.delete(trade_key)
                    await redis.rpush(trade_key, *trade_strs)
                    await redis.ltrim(trade_key, -1000, -1)
                    await redis.expire(trade_key, 60) # Short expire for REST fallback

                return trades
            except Exception as e:
                logger.error(f"Error fetching trades for {symbol} on {base_ex}: {e}")
                return []

    async def calculate_delta_profile_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        candles: int = 120,
        tick_step: float = 0.0,
        tick_mult: float = 0.0,
        scope: str = "rolling",
        from_ts: Optional[int] = None,
        until_ts: Optional[int] = None,
        include_developing_dpoc: bool = True,
    ) -> Dict[str, Any]:
        """
        Computes Bid-Ask Delta Profile with metadata using FootprintRecorder clusters + live/fallback trades.
        """
        from app.services.delta_profile_service import delta_profile_service
        return await delta_profile_service.calculate_delta_profile_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            candles=candles,
            tick_step=tick_step,
            tick_mult=tick_mult,
            scope=scope,
            from_ts=from_ts,
            until_ts=until_ts,
            include_developing_dpoc=include_developing_dpoc,
        )

    async def calculate_delta_profile(
        self,
        symbol: str,
        exchange_id: str = "binance",
        limit: int = 1000,
        interval: str = "5m",
        candles: int = 120,
        tick_step: float = 0.0,
        tick_mult: float = 0.0,
        scope: str = "rolling",
        from_ts: Optional[int] = None,
        until_ts: Optional[int] = None,
        include_developing_dpoc: bool = True,
    ) -> List[Dict[str, Any]]:
        """
        Computes Bid-Ask volume profile for each price level based on real clusters/trades.
        """
        result = await self.calculate_delta_profile_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            candles=candles,
            tick_step=tick_step,
            tick_mult=tick_mult,
            scope=scope,
            from_ts=from_ts,
            until_ts=until_ts,
            include_developing_dpoc=include_developing_dpoc,
        )
        return result.get("rows", [])

    async def calculate_tpo_profile(self, symbol: str, exchange_id: str, interval: str = "5m", limit: int = 200) -> Dict[str, Any]:
        """
        Computes Time Price Opportunity (TPO) Market Profile using real Klines.
        """
        try:
            klines = await market_depth_service.fetch_ohlcv(symbol, exchange_id, interval, limit)
            if not klines:
                return {}
                
            df = pd.DataFrame(klines)
            if df.empty:
                return {}

            # Calculate a dynamic tick size based on ATR or standard deviation
            highs = df['high'].values
            lows = df['low'].values
            avg_range = np.mean(highs - lows)
            tick_size = avg_range / 10 if avg_range > 0 else 0.5
            tick_size = max(tick_size, 0.01)

            tpo_counts = {}
            for _, row in df.iterrows():
                high = row['high']
                low = row['low']
                
                start_level = np.floor(low / tick_size) * tick_size
                end_level = np.ceil(high / tick_size) * tick_size
                
                current = start_level
                while current <= end_level:
                    price_key = round(current, 4)
                    tpo_counts[price_key] = tpo_counts.get(price_key, 0) + 1
                    current += tick_size
                    
            return {'tick_size': tick_size, 'tpo': [{'price': k, 'count': v} for k, v in tpo_counts.items()]}
        except Exception as e:
            logger.error(f"Error calculating TPO: {e}")
            return {}

    async def calculate_trade_bubbles_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        percentile: float = 95.0,
        min_notional_usd: float = 0.0,
        cluster_sweeps: bool = True,
        max_bubbles: int = 60,
    ) -> Dict[str, Any]:
        """
        Detects institutional block trades & whale sweeps aligned to chart candles.
        """
        from app.services.trade_bubbles_service import trade_bubbles_service

        return await trade_bubbles_service.detect_trade_bubbles_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            percentile=percentile,
            min_notional_usd=min_notional_usd,
            cluster_sweeps=cluster_sweeps,
            max_bubbles=max_bubbles,
        )

    async def calculate_trade_bubbles(
        self,
        symbol: str,
        exchange_id: str,
        limit: int = 1000,
        interval: str = "5m",
        percentile: float = 95.0,
        min_notional_usd: float = 0.0,
        cluster_sweeps: bool = True,
    ) -> List[Dict[str, Any]]:
        """
        Detects block trades from recent trades to show as bubbles.
        """
        result = await self.calculate_trade_bubbles_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            percentile=percentile,
            min_notional_usd=min_notional_usd,
            cluster_sweeps=cluster_sweeps,
        )
        return result.get("rows", [])

    async def calculate_oib_oscillator_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        depth_band: str = "top10",
        weighted: bool = True,
    ) -> Dict[str, Any]:
        """
        Calculates institutional Order Book Imbalance (OIB) across multi-band depth
        (Top-10, Top-25, Full-100) with optional exponential bps-distance weighting,
        USD notional dominance, EMA signal, and rolling history.
        """
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        eff_band = str(depth_band or "top10").strip().lower()
        if eff_band not in ("top10", "top25", "full"):
            eff_band = "top10"
        now_ms = int(time.time() * 1000)

        base_meta: Dict[str, Any] = {
            "symbol": norm_sym,
            "exchange": internal_ex,
            "depth_band": eff_band,
            "weighted": bool(weighted),
            "source": "live_orderbook",
            "supported": True,
            "reason": None,
            "levels_scanned": 0,
            "mid_price": 0.0,
            "regime": "neutral",
            "timestamp": now_ms,
        }
        empty_data: Dict[str, Any] = {
            "oib": 0.0,
            "oib_top10": 0.0,
            "oib_weighted": 0.0,
            "oib_full": 0.0,
            "oib_ema": 0.0,
            "oib_delta": 0.0,
            "bid_dominance": 0.5,
            "total_bid_vol": 0.0,
            "total_ask_vol": 0.0,
            "total_bid_usd": 0.0,
            "total_ask_usd": 0.0,
            "mid_price": 0.0,
            "timestamp": now_ms,
            "history": [],
        }

        if base_ex in ("oanda", "cme"):
            base_meta["supported"] = False
            base_meta["source"] = "unsupported"
            base_meta["reason"] = f"L2 Order Book Imbalance requires crypto orderbook depth (unsupported on {base_ex.upper()})."
            return {"data": empty_data, "meta": base_meta}

        try:
            ob = await market_depth_service.fetch_raw_order_book(norm_sym, exchange_id, limit=100)
            bids = ob.get("bids", []) or []
            asks = ob.get("asks", []) or []

            if not bids or not asks:
                base_meta["source"] = "cold_cache" if base_ex == "binance" else "empty_book"
                base_meta["reason"] = (
                    "Waiting for live Binance L2 WebSocket depth stream..."
                    if base_ex == "binance"
                    else f"No live orderbook depth returned from {base_ex}."
                )
                return {"data": empty_data, "meta": base_meta}

            sorted_bids = sorted(
                [(float(b["price"]), float(b["size"])) for b in bids if float(b.get("price", 0) or 0) > 0 and float(b.get("size", 0) or 0) > 0],
                key=lambda x: x[0],
                reverse=True,
            )
            sorted_asks = sorted(
                [(float(a["price"]), float(a["size"])) for a in asks if float(a.get("price", 0) or 0) > 0 and float(a.get("size", 0) or 0) > 0],
                key=lambda x: x[0],
            )
            if not sorted_bids or not sorted_asks:
                base_meta["source"] = "empty_book"
                base_meta["reason"] = "Orderbook contained no positive bid/ask levels."
                return {"data": empty_data, "meta": base_meta}

            best_bid = sorted_bids[0][0]
            best_ask = sorted_asks[0][0]
            mid_price = (best_bid + best_ask) / 2.0
            ob_ts_ms = int(ob.get("timestamp") or now_ms)

            def _calc_band(b_list: List[tuple], a_list: List[tuple], exp_weight: bool) -> tuple[float, float, float, float, float]:
                b_vol = 0.0
                a_vol = 0.0
                b_usd = 0.0
                a_usd = 0.0
                for px, sz in b_list:
                    w = math.exp(-max(0.0, ((mid_price - px) / mid_price) * 10_000.0) / 25.0) if (exp_weight and mid_price > 0) else 1.0
                    b_vol += sz * w
                    b_usd += px * sz * w
                for px, sz in a_list:
                    w = math.exp(-max(0.0, ((px - mid_price) / mid_price) * 10_000.0) / 25.0) if (exp_weight and mid_price > 0) else 1.0
                    a_vol += sz * w
                    a_usd += px * sz * w
                denom = b_usd + a_usd
                ratio = (b_usd - a_usd) / denom if denom > 0 else 0.0
                return ratio, b_vol, a_vol, b_usd, a_usd

            oib_top10, _, _, _, _ = _calc_band(sorted_bids[:10], sorted_asks[:10], False)
            oib_weighted, _, _, _, _ = _calc_band(sorted_bids[:50], sorted_asks[:50], True)
            oib_full, full_bid_vol, full_ask_vol, full_bid_usd, full_ask_usd = _calc_band(sorted_bids, sorted_asks, False)

            if eff_band == "top10":
                sel_b, sel_a = sorted_bids[:10], sorted_asks[:10]
            elif eff_band == "top25":
                sel_b, sel_a = sorted_bids[:25], sorted_asks[:25]
            else:
                sel_b, sel_a = sorted_bids, sorted_asks

            active_oib, sel_bid_vol, sel_ask_vol, sel_bid_usd, sel_ask_usd = _calc_band(sel_b, sel_a, bool(weighted))
            bid_dominance = sel_bid_usd / (sel_bid_usd + sel_ask_usd) if (sel_bid_usd + sel_ask_usd) > 0 else 0.5

            hist_key = f"{internal_ex}:{norm_sym}:{eff_band}:{int(bool(weighted))}"
            if hist_key not in self._oib_history and len(self._oib_history) >= 300:
                oldest = next(iter(self._oib_history))
                self._oib_history.pop(oldest, None)
            hist_q = self._oib_history.setdefault(hist_key, deque(maxlen=120))

            prev_ema = float(hist_q[-1]["ema"]) if hist_q else active_oib
            alpha = 2.0 / (9.0 + 1.0)
            oib_ema = alpha * active_oib + (1.0 - alpha) * prev_ema
            oib_delta = active_oib - float(hist_q[-1]["oib"]) if hist_q else 0.0

            hist_q.append(
                {
                    "timestamp": ob_ts_ms,
                    "oib": round(active_oib, 4),
                    "oib_top10": round(oib_top10, 4),
                    "oib_weighted": round(oib_weighted, 4),
                    "ema": round(oib_ema, 4),
                    "mid_price": mid_price,
                }
            )

            if active_oib >= 0.40:
                regime = "strong_buy"
            elif active_oib >= 0.15:
                regime = "buy_bias"
            elif active_oib <= -0.40:
                regime = "strong_sell"
            elif active_oib <= -0.15:
                regime = "sell_bias"
            else:
                regime = "neutral"

            base_meta["levels_scanned"] = len(sorted_bids) + len(sorted_asks)
            base_meta["mid_price"] = mid_price
            base_meta["regime"] = regime
            base_meta["timestamp"] = ob_ts_ms

            return {
                "data": {
                    "oib": round(active_oib, 4),
                    "oib_top10": round(oib_top10, 4),
                    "oib_weighted": round(oib_weighted, 4),
                    "oib_full": round(oib_full, 4),
                    "oib_ema": round(oib_ema, 4),
                    "oib_delta": round(oib_delta, 4),
                    "bid_dominance": round(bid_dominance, 4),
                    "total_bid_vol": round(sel_bid_vol if not weighted else full_bid_vol, 4),
                    "total_ask_vol": round(sel_ask_vol if not weighted else full_ask_vol, 4),
                    "total_bid_usd": round(sel_bid_usd, 2),
                    "total_ask_usd": round(sel_ask_usd, 2),
                    "mid_price": mid_price,
                    "timestamp": ob_ts_ms,
                    "history": list(hist_q),
                },
                "meta": base_meta,
            }
        except Exception as e:
            logger.error(f"Error calculating OIB for {norm_sym}: {e}")
            base_meta["reason"] = f"OIB calculation error: {e}"
            return {"data": empty_data, "meta": base_meta}

    async def calculate_oib_oscillator(self, symbol: str, exchange_id: str) -> Dict[str, Any]:
        """Backward-compatible OIB oscillator helper."""
        result = await self.calculate_oib_oscillator_with_meta(symbol, exchange_id)
        return result.get("data", {})

    async def detect_spoofing_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        depth_limit: int = 200,
        min_notional_usd: float = 0.0,
        max_lifetime_sec: float = 8.0,
        detect_layering: bool = True,
        view_mode: str = "all",
        max_rows: int = 35,
    ) -> Dict[str, Any]:
        """
        Detect L2 orderbook spoofing & staircase layering using robust median-notional
        thresholds, temporal wall lifecycle tracking, and trade-execution disambiguation.
        """
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        now_sec = time.time()
        now_ms = int(now_sec * 1000)

        base_meta: Dict[str, Any] = {
            "symbol": norm_sym,
            "exchange": internal_ex,
            "source": "live_orderbook",
            "supported": True,
            "reason": None,
            "levels_scanned": 0,
            "active_suspect_count": 0,
            "pulled_count": 0,
            "layering_count": 0,
            "bid_pulled_usd": 0.0,
            "ask_pulled_usd": 0.0,
            "net_spoof_bias": "neutral",
            "min_notional_usd": 0.0,
            "max_lifetime_sec": max_lifetime_sec,
            "mid_price": 0.0,
            "timestamp": now_ms,
        }

        if base_ex in ("oanda", "cme"):
            base_meta["supported"] = False
            base_meta["source"] = "unsupported"
            base_meta["reason"] = f"L2 orderbook spoofing requires crypto spot/futures depth stream (unsupported on {base_ex.upper()})."
            return {"rows": [], "meta": base_meta}

        try:
            ob = await market_depth_service.fetch_raw_order_book(norm_sym, exchange_id, limit=depth_limit)
            bids = ob.get("bids", []) or []
            asks = ob.get("asks", []) or []

            if not bids or not asks:
                base_meta["source"] = "cold_cache" if base_ex == "binance" else "empty_book"
                base_meta["reason"] = (
                    "Waiting for live Binance L2 WebSocket depth stream..."
                    if base_ex == "binance"
                    else f"No live orderbook depth returned from {base_ex}."
                )
                return {"rows": [], "meta": base_meta}

            valid_bids = [
                (float(b["price"]), float(b["size"]))
                for b in bids
                if float(b.get("price", 0) or 0) > 0 and float(b.get("size", 0) or 0) > 0
            ]
            valid_asks = [
                (float(a["price"]), float(a["size"]))
                for a in asks
                if float(a.get("price", 0) or 0) > 0 and float(a.get("size", 0) or 0) > 0
            ]
            if not valid_bids or not valid_asks:
                base_meta["source"] = "empty_book"
                base_meta["reason"] = "Orderbook snapshot contained no positive bid/ask levels."
                return {"rows": [], "meta": base_meta}

            best_bid = max(px for px, _ in valid_bids)
            best_ask = min(px for px, _ in valid_asks)
            mid_price = (best_bid + best_ask) / 2.0
            if mid_price <= 0:
                return {"rows": [], "meta": base_meta}

            ob_ts_ms = int(ob.get("timestamp") or now_ms)
            base_meta["mid_price"] = mid_price
            base_meta["levels_scanned"] = len(valid_bids) + len(valid_asks)
            base_meta["timestamp"] = ob_ts_ms

            bid_notionals = [px * sz for px, sz in valid_bids]
            ask_notionals = [px * sz for px, sz in valid_asks]
            med_bid_usd = float(np.median(bid_notionals)) if bid_notionals else 0.0
            med_ask_usd = float(np.median(ask_notionals)) if ask_notionals else 0.0
            if med_bid_usd <= 0:
                med_bid_usd = float(np.mean(bid_notionals)) if bid_notionals else 0.0
            if med_ask_usd <= 0:
                med_ask_usd = float(np.mean(ask_notionals)) if ask_notionals else 0.0

            global_med_usd = max(1.0, float(np.median(bid_notionals + ask_notionals)))
            eff_min_usd = (
                float(min_notional_usd)
                if min_notional_usd > 0
                else max(15_000.0, global_med_usd * 8.0)
            )
            base_meta["min_notional_usd"] = round(eff_min_usd, 2)

            tracker_key = f"{internal_ex}:{norm_sym}"
            async with self._get_spoof_lock(tracker_key):
                if tracker_key not in self._spoof_trackers and len(self._spoof_trackers) >= 200:
                    oldest_key = next(iter(self._spoof_trackers))
                    self._spoof_trackers.pop(oldest_key, None)
                    self._spoof_locks.pop(oldest_key, None)

                tracker = self._spoof_trackers.setdefault(
                    tracker_key,
                    {
                        "active": {},
                        "pulled": deque(maxlen=40),
                        "prev_best_bid": best_bid,
                        "prev_best_ask": best_ask,
                        "prev_min_bid": min(px for px, _ in valid_bids),
                        "prev_max_ask": max(px for px, _ in valid_asks),
                    },
                )
                active_map: Dict[str, Dict[str, Any]] = tracker["active"]
                pulled_deque: deque = tracker["pulled"]
                prev_best_bid = float(tracker.get("prev_best_bid") or best_bid)
                prev_best_ask = float(tracker.get("prev_best_ask") or best_ask)
                prev_min_bid = float(tracker.get("prev_min_bid") or 0.0)
                prev_max_ask = float(tracker.get("prev_max_ask") or float("inf"))

                current_levels: Dict[str, Dict[str, Any]] = {}
                for px, sz in valid_bids:
                    usd = px * sz
                    current_levels[f"buy:{px:.10g}"] = {
                        "side": "buy",
                        "price": px,
                        "size": sz,
                        "usd": usd,
                        "ratio": usd / max(med_bid_usd, 1.0),
                    }
                for px, sz in valid_asks:
                    usd = px * sz
                    current_levels[f"sell:{px:.10g}"] = {
                        "side": "sell",
                        "price": px,
                        "size": sz,
                        "usd": usd,
                        "ratio": usd / max(med_ask_usd, 1.0),
                    }

                # Register/update oversized walls within ±5% of mid-price
                for key, lvl in current_levels.items():
                    dist_pct = abs(lvl["price"] - mid_price) / mid_price
                    if dist_pct <= 0.05 and lvl["usd"] >= eff_min_usd and lvl["ratio"] >= 6.0:
                        existing = active_map.get(key)
                        if existing:
                            existing["last_seen_ts"] = now_sec
                            existing["current_size"] = lvl["size"]
                            existing["current_usd"] = lvl["usd"]
                            existing["ratio"] = max(existing["ratio"], lvl["ratio"])
                            if lvl["usd"] > existing["peak_usd"]:
                                existing["peak_usd"] = lvl["usd"]
                                existing["peak_size"] = lvl["size"]
                        else:
                            active_map[key] = {
                                "side": lvl["side"],
                                "price": lvl["price"],
                                "first_seen_ts": now_sec,
                                "last_seen_ts": now_sec,
                                "peak_size": lvl["size"],
                                "peak_usd": lvl["usd"],
                                "current_size": lvl["size"],
                                "current_usd": lvl["usd"],
                                "ratio": lvl["ratio"],
                                "mid_at_peak": mid_price,
                                "pattern": "single_wall",
                                "layer_count": 1,
                            }

                # Optional staircase layering cluster detection (3+ elevated levels within 0.35% band)
                layering_count = 0
                if detect_layering:
                    for side_name, side_levels in (
                        ("buy", sorted([v for v in current_levels.values() if v["side"] == "buy"], key=lambda x: x["price"], reverse=True)),
                        ("sell", sorted([v for v in current_levels.values() if v["side"] == "sell"], key=lambda x: x["price"])),
                    ):
                        band_lvls = [
                            lv for lv in side_levels
                            if abs(lv["price"] - mid_price) / mid_price <= 0.04 and lv["ratio"] >= 3.2
                        ]
                        if len(band_lvls) >= 3:
                            cluster: List[Dict[str, Any]] = []
                            for lv in band_lvls:
                                if not cluster or abs(lv["price"] - cluster[0]["price"]) / mid_price <= 0.0035:
                                    cluster.append(lv)
                                else:
                                    if len(cluster) >= 3:
                                        total_usd = sum(c["usd"] for c in cluster)
                                        if total_usd >= eff_min_usd * 1.4:
                                            layering_count += 1
                                            anchor = max(cluster, key=lambda c: c["usd"])
                                            l_key = f"{side_name}:{anchor['price']:.10g}"
                                            if l_key not in active_map:
                                                active_map[l_key] = {
                                                    "side": side_name,
                                                    "price": anchor["price"],
                                                    "first_seen_ts": now_sec,
                                                    "last_seen_ts": now_sec,
                                                    "peak_size": sum(c["size"] for c in cluster),
                                                    "peak_usd": total_usd,
                                                    "current_size": sum(c["size"] for c in cluster),
                                                    "current_usd": total_usd,
                                                    "ratio": max(c["ratio"] for c in cluster),
                                                    "mid_at_peak": mid_price,
                                                    "pattern": "layering",
                                                    "layer_count": len(cluster),
                                                }
                                    cluster = [lv]
                            if len(cluster) >= 3:
                                total_usd = sum(c["usd"] for c in cluster)
                                if total_usd >= eff_min_usd * 1.4:
                                    layering_count += 1
                                    anchor = max(cluster, key=lambda c: c["usd"])
                                    l_key = f"{side_name}:{anchor['price']:.10g}"
                                    if l_key not in active_map:
                                        active_map[l_key] = {
                                            "side": side_name,
                                            "price": anchor["price"],
                                            "first_seen_ts": now_sec,
                                            "last_seen_ts": now_sec,
                                            "peak_size": sum(c["size"] for c in cluster),
                                            "peak_usd": total_usd,
                                            "current_size": sum(c["size"] for c in cluster),
                                            "current_usd": total_usd,
                                            "ratio": max(c["ratio"] for c in cluster),
                                            "mid_at_peak": mid_price,
                                            "pattern": "layering",
                                            "layer_count": len(cluster),
                                        }

                # Detect walls that disappeared or collapsed by >=75% within book scope
                min_bid_px = min(px for px, _ in valid_bids)
                max_ask_px = max(px for px, _ in valid_asks)
                disappeared_candidates: List[tuple[str, Dict[str, Any]]] = []

                for key in list(active_map.keys()):
                    tracked = active_map[key]
                    px = tracked["price"]
                    side = tracked["side"]
                    dist_pct = abs(px - mid_price) / mid_price
                    if dist_pct > 0.06:
                        del active_map[key]
                        continue
                    # Only treat as depth-truncation scroll-off if it was near the prior outer edge and BBO moved away
                    bid_scrolled_off = (
                        side == "buy"
                        and len(valid_bids) >= 20
                        and px < min_bid_px
                        and prev_min_bid > 0
                        and px <= prev_min_bid * 1.0005
                        and best_bid > prev_best_bid
                    )
                    ask_scrolled_off = (
                        side == "sell"
                        and len(valid_asks) >= 20
                        and px > max_ask_px
                        and math.isfinite(prev_max_ask)
                        and px >= prev_max_ask * 0.9995
                        and best_ask < prev_best_ask
                    )
                    if bid_scrolled_off or ask_scrolled_off:
                        del active_map[key]
                        continue

                    cur = current_levels.get(key)
                    cur_usd = cur["usd"] if cur else 0.0
                    if cur_usd < tracked["peak_usd"] * 0.25:
                        disappeared_candidates.append((key, tracked))

                tracker["prev_best_bid"] = best_bid
                tracker["prev_best_ask"] = best_ask
                tracker["prev_min_bid"] = min_bid_px
                tracker["prev_max_ask"] = max_ask_px

                recent_trades: List[Dict[str, Any]] = []
                if disappeared_candidates:
                    try:
                        recent_trades = await self.fetch_recent_trades(norm_sym, exchange_id, limit=250)
                    except Exception:
                        recent_trades = []

                for key, tracked in disappeared_candidates:
                    del active_map[key]
                    px = tracked["price"]
                    peak_sz = max(tracked["peak_size"], 1e-9)
                    first_seen = tracked["first_seen_ts"]
                    elapsed = max(0.1, now_sec - first_seen)

                    # Measure trades executed near this wall price during its lifetime
                    executed_vol = 0.0
                    tol_px = px * 0.0008
                    for tr in recent_trades:
                        try:
                            tr_px = float(tr.get("price", 0) or 0)
                            tr_amt = float(tr.get("amount", 0) or 0)
                            raw_t = float(tr.get("timestamp", 0) or 0)
                            tr_sec = raw_t / 1000.0 if raw_t > 1e11 else raw_t
                            if tr_sec <= 0:
                                continue
                            if abs(tr_px - px) <= tol_px and (first_seen - 1.5) <= tr_sec <= (now_sec + 0.5):
                                executed_vol += tr_amt
                        except (TypeError, ValueError):
                            continue

                    exec_ratio = min(1.0, executed_vol / peak_sz)
                    # Only classify as spoof if <35% was actually filled/absorbed
                    if exec_ratio < 0.35 and elapsed <= max(max_lifetime_sec * 3.0, 30.0):
                        speed_score = max(0.0, 40.0 * (1.0 - min(elapsed, 15.0) / 15.0))
                        size_score = min(35.0, (tracked["ratio"] / 15.0) * 35.0)
                        cancel_score = (1.0 - exec_ratio) * 25.0
                        confidence = int(round(min(99.0, max(35.0, speed_score + size_score + cancel_score))))
                        mid_at_peak = float(tracked.get("mid_at_peak") or mid_price)
                        reaction_bps = ((mid_price - mid_at_peak) / mid_at_peak) * 10_000.0 if mid_at_peak > 0 else 0.0
                        pattern_base = tracked.get("pattern", "single_wall")
                        pulled_deque.append({
                            "price": px,
                            "size": tracked["peak_size"],
                            "notional_usd": round(tracked["peak_usd"], 2),
                            "side": tracked["side"],
                            "status": "pulled",
                            "pattern": "layering_pulled" if pattern_base == "layering" else "pulled_wall",
                            "layer_count": int(tracked.get("layer_count", 1)),
                            "confidence": confidence,
                            "lifetime_sec": round(elapsed, 2),
                            "executed_ratio": round(exec_ratio, 3),
                            "ratio_to_median": round(tracked["ratio"], 2),
                            "price_reaction_bps": round(reaction_bps, 1),
                            "timestamp": now_ms,
                        })

                # Prune pulled events older than 180s
                valid_pulled = [ev for ev in pulled_deque if (now_ms - int(ev["timestamp"])) <= 180_000]
                tracker["pulled"] = deque(valid_pulled, maxlen=40)

                bid_pulled_usd = sum(float(ev["notional_usd"]) for ev in valid_pulled if ev["side"] == "buy")
                ask_pulled_usd = sum(float(ev["notional_usd"]) for ev in valid_pulled if ev["side"] == "sell")
                net_spoof_bias = "neutral"
                if ask_pulled_usd > bid_pulled_usd * 1.4 and ask_pulled_usd >= eff_min_usd:
                    net_spoof_bias = "bearish_trap"
                elif bid_pulled_usd > ask_pulled_usd * 1.4 and bid_pulled_usd >= eff_min_usd:
                    net_spoof_bias = "bullish_trap"

                rows: List[Dict[str, Any]] = []
                if view_mode in ("all", "pulled"):
                    for ev in reversed(valid_pulled):
                        rows.append(ev)

                # Active oversized suspect walls within ±3% of mid-price
                active_suspects: List[Dict[str, Any]] = []
                for tracked in active_map.values():
                    dist_pct = abs(tracked["price"] - mid_price) / mid_price
                    if dist_pct <= 0.03:
                        lifetime = max(0.0, now_sec - tracked["first_seen_ts"])
                        conf = int(round(min(85.0, 30.0 + min(35.0, (tracked["ratio"] / 15.0) * 35.0) + (15.0 if lifetime < max_lifetime_sec else 5.0))))
                        active_suspects.append({
                            "price": tracked["price"],
                            "size": tracked["current_size"],
                            "notional_usd": round(tracked["current_usd"], 2),
                            "side": tracked["side"],
                            "status": "active_suspect",
                            "pattern": tracked.get("pattern", "single_wall"),
                            "layer_count": int(tracked.get("layer_count", 1)),
                            "confidence": conf,
                            "lifetime_sec": round(lifetime, 2),
                            "executed_ratio": 0.0,
                            "ratio_to_median": round(tracked["ratio"], 2),
                            "price_reaction_bps": 0.0,
                            "timestamp": ob_ts_ms,
                        })

                active_suspects.sort(key=lambda r: r["notional_usd"], reverse=True)
                if view_mode in ("all", "active"):
                    rows.extend(active_suspects[:15])
                rows = rows[:max(1, min(60, int(max_rows)))]

                base_meta["pulled_count"] = len(valid_pulled)
                base_meta["active_suspect_count"] = len(active_suspects)
                base_meta["layering_count"] = layering_count
                base_meta["bid_pulled_usd"] = round(bid_pulled_usd, 2)
                base_meta["ask_pulled_usd"] = round(ask_pulled_usd, 2)
                base_meta["net_spoof_bias"] = net_spoof_bias
                return {"rows": rows, "meta": base_meta}
        except Exception as e:
            logger.error(f"Error detecting spoofing for {norm_sym} on {exchange_id}: {e}")
            base_meta["reason"] = f"Orderbook spoofing scan error: {e}"
            return {"rows": [], "meta": base_meta}

    async def detect_spoofing(self, symbol: str, exchange_id: str) -> List[Dict[str, Any]]:
        """
        Backward-compatible spoofing detector returning list of spoof rows.
        """
        result = await self.detect_spoofing_with_meta(symbol, exchange_id)
        return result.get("rows", [])

    async def detect_delta_divergence(self, symbol: str, exchange_id: str, interval: str = "5m") -> List[Dict[str, Any]]:
        """
        Detect Delta Divergence by comparing Price trend with CVD trend.
        """
        try:
            # Request 200 limit to share cache with TPO and VWAP, then slice to 20
            klines = await market_depth_service.fetch_ohlcv(symbol, exchange_id, interval, limit=200)
            if klines:
                klines = klines[-20:]
            trades = await self.fetch_recent_trades(symbol, exchange_id, limit=1000)
            
            if not klines or not trades:
                return []
                
            df_klines = pd.DataFrame(klines)
            df_trades = pd.DataFrame(trades)
            
            df_trades['delta'] = np.where(df_trades['side'] == 'buy', df_trades['amount'], -df_trades['amount'])
            cvd = df_trades['delta'].sum()
            
            price_change = df_klines['close'].iloc[-1] - df_klines['close'].iloc[0]
            
            divergences = []
            
            if price_change > 0 and cvd < 0:
                divergences.append({
                    'time': int(df_klines['time'].iloc[-1]),
                    'type': 'bearish',
                    'message': 'Bearish Delta Divergence'
                })
            elif price_change < 0 and cvd > 0:
                divergences.append({
                    'time': int(df_klines['time'].iloc[-1]),
                    'type': 'bullish',
                    'message': 'Bullish Delta Divergence'
                })
                
            return divergences
        except Exception as e:
            logger.error(f"Error detecting delta divergence: {e}")
            return []
            
    async def calculate_anchored_vwap_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        anchor_timeframe: str = "5m",
        limit: int = 300,
        anchor_mode: str = "daily",
        anchor_time: Optional[int] = None,
        sd_mult1: float = 1.0,
        sd_mult2: float = 2.0,
        include_bands: bool = True,
    ) -> Dict[str, Any]:
        """
        Computes institutional Anchored VWAP with Standard Deviation Bands (±1σ, ±2σ),
        Z-Score, slope, and dynamic anchors (daily UTC, weekly, swing_high, swing_low,
        volume_spike, or custom timestamp). Handles zero-volume bars and timestamp normalization safely.
        """
        from datetime import datetime, timezone

        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        eff_mode = str(anchor_mode or "daily").strip().lower()
        if eff_mode not in ("daily", "weekly", "swing_high", "swing_low", "volume_spike", "custom"):
            eff_mode = "daily"

        base_meta: Dict[str, Any] = {
            "symbol": norm_sym,
            "exchange": internal_ex,
            "interval": anchor_timeframe,
            "anchor_mode": eff_mode,
            "anchor_time": 0,
            "anchor_price": 0.0,
            "current_vwap": 0.0,
            "current_price": 0.0,
            "upper1": 0.0,
            "lower1": 0.0,
            "upper2": 0.0,
            "lower2": 0.0,
            "z_score": 0.0,
            "distance_pct": 0.0,
            "slope_bps": 0.0,
            "regime": "neutral",
            "bar_count": 0,
            "cum_volume": 0.0,
            "cum_pv": 0.0,
            "cum_p2v": 0.0,
            "source": "ohlcv",
            "supported": True,
            "reason": None,
        }

        try:
            tf_sec = market_depth_service._timeframe_to_seconds(anchor_timeframe)
            eff_limit = int(limit or 300)
            if eff_mode == "daily" and tf_sec > 0:
                eff_limit = max(eff_limit, min(1500, int(86400 // tf_sec) + 20))
            elif eff_mode in ("weekly", "custom") and tf_sec > 0:
                eff_limit = max(eff_limit, min(1500, int((86400 * 7) // tf_sec) + 20))
            eff_limit = max(30, min(1500, eff_limit))

            klines = await market_depth_service.fetch_ohlcv(norm_sym, exchange_id, anchor_timeframe, eff_limit)
            if not klines:
                base_meta["reason"] = f"No OHLCV candles available for {norm_sym} ({anchor_timeframe})."
                return {"rows": [], "meta": base_meta}

            cleaned: Dict[int, Dict[str, float]] = {}
            for row in klines:
                try:
                    raw_t = float(row.get("time", 0) or 0)
                    t_sec = int(raw_t // 1000) if raw_t > 1e11 else int(raw_t)
                    hi = float(row.get("high", 0) or 0)
                    lo = float(row.get("low", 0) or 0)
                    cl = float(row.get("close", 0) or 0)
                    vol = float(row.get("volume", 0) or 0)
                    if t_sec <= 0 or not (math.isfinite(hi) and math.isfinite(lo) and math.isfinite(cl)):
                        continue
                    if hi <= 0 or lo <= 0 or cl <= 0:
                        continue
                    cleaned[t_sec] = {
                        "time": t_sec,
                        "high": max(hi, lo),
                        "low": min(hi, lo),
                        "close": cl,
                        "volume": max(0.0, vol) if math.isfinite(vol) else 0.0,
                    }
                except (TypeError, ValueError, AttributeError):
                    continue

            if not cleaned:
                base_meta["reason"] = "Candles contained no valid OHLCV bars."
                return {"rows": [], "meta": base_meta}

            sorted_times = sorted(cleaned.keys())
            bars = [cleaned[t] for t in sorted_times]

            # Determine Anchor Index based on anchor_mode
            anchor_idx = 0
            last_dt = datetime.fromtimestamp(bars[-1]["time"], tz=timezone.utc)

            if eff_mode == "custom" and anchor_time and anchor_time > 0:
                target_t = int(anchor_time // 1000) if anchor_time > 1e11 else int(anchor_time)
                anchor_idx = next((i for i, b in enumerate(bars) if b["time"] >= target_t), len(bars) - 1)
                if bars[0]["time"] > target_t:
                    base_meta["anchor_clamped"] = True
                    base_meta["reason"] = "Requested anchor candle is older than fetched history; anchored to earliest available bar."
            elif eff_mode == "daily":
                day_start = int(last_dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
                idx = next((i for i, b in enumerate(bars) if b["time"] >= day_start), 0)
                # If only 1 bar exists in brand new UTC day, still start from day open cleanly
                anchor_idx = idx
            elif eff_mode == "weekly":
                iso_year, iso_week, iso_weekday = last_dt.isocalendar()
                week_start_dt = last_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                week_start = int(week_start_dt.timestamp()) - (iso_weekday - 1) * 86400
                anchor_idx = next((i for i, b in enumerate(bars) if b["time"] >= week_start), 0)
            elif eff_mode == "swing_high":
                anchor_idx = max(range(len(bars)), key=lambda i: bars[i]["high"])
            elif eff_mode == "swing_low":
                anchor_idx = min(range(len(bars)), key=lambda i: bars[i]["low"])
            elif eff_mode == "volume_spike":
                anchor_idx = max(range(len(bars)), key=lambda i: bars[i]["volume"])

            anchored_bars = bars[anchor_idx:]
            if not anchored_bars:
                return {"rows": [], "meta": base_meta}

            cum_vol = 0.0
            cum_pv = 0.0
            cum_p2v = 0.0
            rows: List[Dict[str, Any]] = []

            for b in anchored_bars:
                tp = (b["high"] + b["low"] + b["close"]) / 3.0
                # Use epsilon fallback only if volume is literally 0 so zero-vol forex/off-hours bars never NaN
                eff_vol = b["volume"] if b["volume"] > 0 else 1e-6
                cum_vol += eff_vol
                cum_pv += tp * eff_vol
                cum_p2v += (tp * tp) * eff_vol

                vwap = cum_pv / cum_vol
                variance = max(0.0, (cum_p2v / cum_vol) - (vwap * vwap))
                sd = math.sqrt(variance)
                z_score = (b["close"] - vwap) / sd if sd > 1e-12 else 0.0

                row_item: Dict[str, Any] = {
                    "time": int(b["time"]),
                    "value": round(vwap, 8),
                    "z_score": round(z_score, 3),
                }
                if include_bands:
                    row_item["upper1"] = round(vwap + sd * sd_mult1, 8)
                    row_item["lower1"] = round(vwap - sd * sd_mult1, 8)
                    row_item["upper2"] = round(vwap + sd * sd_mult2, 8)
                    row_item["lower2"] = round(vwap - sd * sd_mult2, 8)
                rows.append(row_item)

            last_row = rows[-1]
            last_bar = anchored_bars[-1]
            first_bar = anchored_bars[0]
            curr_vwap = float(last_row["value"])
            curr_px = float(last_bar["close"])
            curr_z = float(last_row.get("z_score", 0.0))
            dist_pct = ((curr_px - curr_vwap) / curr_vwap) * 100.0 if curr_vwap > 0 else 0.0

            slope_bps = 0.0
            if len(rows) >= 5:
                prev_vwap = float(rows[-5]["value"])
                if prev_vwap > 0:
                    slope_bps = ((curr_vwap - prev_vwap) / prev_vwap) * 10_000.0

            if curr_z >= sd_mult2:
                regime = "overbought_2sd"
            elif curr_z <= -sd_mult2:
                regime = "oversold_2sd"
            elif dist_pct > 0.05:
                regime = "bullish_above"
            elif dist_pct < -0.05:
                regime = "bearish_below"
            else:
                regime = "at_vwap"

            anchor_px = (
                first_bar["high"]
                if eff_mode == "swing_high"
                else first_bar["low"]
                if eff_mode == "swing_low"
                else (first_bar["high"] + first_bar["low"] + first_bar["close"]) / 3.0
            )

            base_meta.update(
                {
                    "anchor_time": int(first_bar["time"]),
                    "anchor_price": round(anchor_px, 8),
                    "current_vwap": round(curr_vwap, 8),
                    "current_price": round(curr_px, 8),
                    "upper1": float(last_row.get("upper1", curr_vwap)),
                    "lower1": float(last_row.get("lower1", curr_vwap)),
                    "upper2": float(last_row.get("upper2", curr_vwap)),
                    "lower2": float(last_row.get("lower2", curr_vwap)),
                    "z_score": round(curr_z, 3),
                    "distance_pct": round(dist_pct, 3),
                    "slope_bps": round(slope_bps, 2),
                    "regime": regime,
                    "bar_count": len(rows),
                    "cum_volume": cum_vol,
                    "cum_pv": cum_pv,
                    "cum_p2v": cum_p2v,
                }
            )
            return {"rows": rows, "meta": base_meta}
        except Exception as e:
            logger.error(f"Error calculating Anchored VWAP for {norm_sym}: {e}")
            base_meta["reason"] = f"Anchored VWAP error: {e}"
            return {"rows": [], "meta": base_meta}

    async def calculate_anchored_vwap(self, symbol: str, exchange_id: str, anchor_timeframe: str = "5m", limit: int = 200) -> List[Dict[str, Any]]:
        """Backward-compatible Anchored VWAP list helper."""
        result = await self.calculate_anchored_vwap_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            anchor_timeframe=anchor_timeframe,
            limit=limit,
        )
        return result.get("rows", [])
            
    async def detect_footprint_imbalances_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        candles: int = 120,
        imbalance_ratio: float = 3.0,
        stacked_count: int = 3,
        include_stacked_zones: bool = True,
        max_rows: int = 30,
    ) -> Dict[str, Any]:
        from app.services.footprint_imbalance_service import footprint_imbalance_service
        return await footprint_imbalance_service.detect_imbalances_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            candles=candles,
            imbalance_ratio=imbalance_ratio,
            stacked_count=stacked_count,
            include_stacked_zones=include_stacked_zones,
            max_rows=max_rows,
        )

    async def detect_footprint_imbalances(self, symbol: str, exchange_id: str, limit: int = 1000) -> List[Dict[str, Any]]:
        result = await self.detect_footprint_imbalances_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            limit=limit,
        )
        return result.get("rows", [])

advanced_metrics_service = AdvancedMetricsService()
