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

    async def calculate_oib_oscillator(self, symbol: str, exchange_id: str) -> Dict[str, Any]:
        """
        Calculates Order Book Imbalance (OIB) ratio from the live order book.
        """
        try:
            ob = await market_depth_service.fetch_raw_order_book(symbol, exchange_id, limit=100)
            bids = ob.get('bids', [])
            asks = ob.get('asks', [])
                
            total_bid_vol = sum([b['size'] for b in bids])
            total_ask_vol = sum([a['size'] for a in asks])
            
            if total_bid_vol + total_ask_vol == 0:
                oib = 0.0
            else:
                oib = (total_bid_vol - total_ask_vol) / (total_bid_vol + total_ask_vol)
                
            return {
                "oib": oib,
                "total_bid_vol": total_bid_vol,
                "total_ask_vol": total_ask_vol,
                "timestamp": ob.get('timestamp')
            }
        except Exception as e:
            logger.error(f"Error calculating OIB: {e}")
            return {"oib": 0.0, "total_bid_vol": 0, "total_ask_vol": 0}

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
            
    async def calculate_anchored_vwap(self, symbol: str, exchange_id: str, anchor_timeframe: str = "5m", limit: int = 200) -> List[Dict[str, Any]]:
        try:
            klines = await market_depth_service.fetch_ohlcv(symbol, exchange_id, anchor_timeframe, limit)
            if not klines:
                return []
            
            df = pd.DataFrame(klines)
            if df.empty:
                return []
                
            df = df.sort_values('time')
            df['typical_price'] = (df['high'] + df['low'] + df['close']) / 3
            df['pv'] = df['typical_price'] * df['volume']
            df['cum_pv'] = df['pv'].cumsum()
            df['cum_vol'] = df['volume'].cumsum()
            df['vwap'] = df['cum_pv'] / df['cum_vol']
            
            result = []
            for _, row in df.iterrows():
                result.append({
                    'time': int(row['time']),
                    'value': row['vwap']
                })
            return result
        except Exception as e:
            logger.error(f"Error calculating Anchored VWAP: {e}")
            return []
            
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
