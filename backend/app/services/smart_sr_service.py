"""
Unified Institutional Smart Support & Resistance Engine
=====================================================
Single source of truth shared by:
  1. `/api/v1/advanced-metrics/smart-sr` (Chart Canvas Zones, HUD, MTF & Orderbook Confluence)
  2. `WickSRTracker` (WallHunter Spot & Futures Live Trading Bots)

Fixes:
  - Deterministic price-sorted pivot clustering (no chronological cluster drift)
  - Real wick rejection + distinct visit separation (MIN_VISIT_GAP) so sideways chop doesn't fake ULTRA levels
  - Cross-type deduplication & consistent top-N selection
  - S/R Polarity Flip (R->S / S->R) & Liquidity Sweep rejection counting
  - Volume Spike & L2 Orderbook Resting Wall Confluence scoring (0-100)
  - Multi-Timeframe (MTF) confluence alignment
"""

from __future__ import annotations

import asyncio
import logging
import math
import statistics
from typing import Any, Dict, List, Optional, Tuple

from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)

_TIMEFRAME_SECONDS: Dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "10s": 10,
    "15s": 15,
    "30s": 30,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "6h": 21600,
    "12h": 43200,
    "1d": 86400,
    "1w": 604800,
}


def timeframe_to_seconds(tf: str) -> int:
    return _TIMEFRAME_SECONDS.get(str(tf or "15m").strip().lower(), 900)


def _calculate_rma_atr(klines: List[Dict[str, Any]], period: int) -> float:
    if len(klines) < period + 1:
        return 0.0
    trs: List[float] = []
    for i in range(1, len(klines)):
        h = float(klines[i]["high"])
        l = float(klines[i]["low"])
        pc = float(klines[i - 1]["close"])
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    if len(trs) < period:
        return 0.0
    rma = sum(trs[:period]) / period
    alpha = 1.0 / period
    for tr in trs[period:]:
        rma = alpha * tr + (1.0 - alpha) * rma
    return rma if math.isfinite(rma) and rma > 0 else 0.0


def _score_orderbook_wall_in_zone(
    orderbook: Optional[Dict[str, Any]],
    bottom_zone: float,
    top_zone: float,
) -> Tuple[int, float]:
    """Compute (orderbook_confluence_score 0..100, resting_wall_usd) inside [bottom_zone, top_zone]."""
    if not orderbook:
        return 0, 0.0

    bids = orderbook.get("bids") or []
    asks = orderbook.get("asks") or []
    all_notionals: List[float] = []
    zone_usd = 0.0

    for side_rows in (bids, asks):
        for row in side_rows:
            try:
                if isinstance(row, dict):
                    px = float(row.get("price", 0.0))
                    sz = float(row.get("size", 0.0))
                else:
                    px = float(row[0])
                    sz = float(row[1])
                if not (math.isfinite(px) and math.isfinite(sz) and px > 0 and sz > 0):
                    continue
                notional = px * sz
                all_notionals.append(notional)
                if bottom_zone <= px <= top_zone:
                    zone_usd += notional
            except (TypeError, ValueError, IndexError):
                continue

    if not all_notionals or zone_usd <= 0:
        return 0, 0.0

    median_level_usd = max(statistics.median(all_notionals), 1.0)
    ratio = zone_usd / median_level_usd
    score = int(min(100, max(0, (ratio / 12.0) * 100)))
    return score, round(zone_usd, 2)


def compute_smart_sr_levels(
    klines: List[Dict[str, Any]],
    lookback: int = 300,
    min_touches: int = 3,
    atr_period: int = 14,
    atr_multiplier: float = 0.5,
    max_levels: int = 12,
    timeframe: str = "15m",
    orderbook: Optional[Dict[str, Any]] = None,
    include_flipped: bool = True,
    min_visit_gap: int = 3,
) -> Dict[str, Any]:
    """
    Deterministic institutional Smart Support & Resistance detector.
    Returns { "levels": [...], "atr": float, "tolerance": float, "last_close": float }.
    """
    ap = max(2, int(atr_period or 14))
    lb = max(ap + 4, min(1500, int(lookback or 300)))
    mt = max(1, int(min_touches or 3))
    mult = max(0.05, min(5.0, float(atr_multiplier or 0.5)))
    gap = max(1, int(min_visit_gap or 3))

    if not klines or len(klines) < ap + 3:
        return {"levels": [], "atr": 0.0, "tolerance": 0.0, "last_close": 0.0}

    # Normalize & slice to lookback
    clean_bars: List[Dict[str, float]] = []
    for k in klines[-lb:]:
        try:
            o = float(k.get("open", k.get("close", 0)))
            h = float(k["high"])
            l = float(k["low"])
            c = float(k["close"])
            v = float(k.get("volume", 0) or 0)
            t = float(k.get("time", k.get("timestamp", 0)) or 0)
            if t > 1e11:
                t = t / 1000.0
            if math.isfinite(h) and math.isfinite(l) and math.isfinite(c) and h >= l > 0:
                clean_bars.append({"time": t, "open": o, "high": h, "low": l, "close": c, "volume": max(0.0, v)})
        except (TypeError, ValueError, KeyError):
            continue

    if len(clean_bars) < ap + 3:
        return {"levels": [], "atr": 0.0, "tolerance": 0.0, "last_close": 0.0}

    atr = _calculate_rma_atr(clean_bars, ap)
    if atr <= 0:
        return {"levels": [], "atr": 0.0, "tolerance": 0.0, "last_close": clean_bars[-1]["close"]}

    tolerance = atr * mult
    last_bar = clean_bars[-1]
    last_close = last_bar["close"]

    vols = [b["volume"] for b in clean_bars if b["volume"] > 0]
    median_vol = statistics.median(vols) if vols else 0.0

    # 1. Extract Swing Highs & Swing Lows (deterministic pivot points)
    res_pivots: List[Tuple[float, float]] = []
    sup_pivots: List[Tuple[float, float]] = []
    for i in range(1, len(clean_bars) - 1):
        h = clean_bars[i]["high"]
        if h > clean_bars[i - 1]["high"] and h > clean_bars[i + 1]["high"]:
            res_pivots.append((h, clean_bars[i]["time"]))
        l = clean_bars[i]["low"]
        if l < clean_bars[i - 1]["low"] and l < clean_bars[i + 1]["low"]:
            sup_pivots.append((l, clean_bars[i]["time"]))

    def _cluster_pivots(pivots: List[Tuple[float, float]], orig_type: str) -> List[Dict[str, Any]]:
        if not pivots:
            return []
        sorted_pivots = sorted(pivots, key=lambda x: x[0])
        clusters: List[Dict[str, Any]] = []
        for px, ts in sorted_pivots:
            placed = False
            for cl in clusters:
                mid = cl["sum_px"] / len(cl["prices"])
                if abs(px - mid) <= tolerance:
                    cl["prices"].append(px)
                    cl["times"].append(ts)
                    cl["sum_px"] += px
                    placed = True
                    break
            if not placed:
                clusters.append({"prices": [px], "times": [ts], "sum_px": px})

        out: List[Dict[str, Any]] = []
        for cl in clusters:
            avg_price = cl["sum_px"] / len(cl["prices"])
            top_zone = avg_price + tolerance
            bottom_zone = avg_price - tolerance

            distinct_visits = 0
            raw_touches = 0
            sweep_count = 0
            last_visit_idx = -999
            last_touch_idx = 0
            visit_vol_ratios: List[float] = []

            for idx, bar in enumerate(clean_bars):
                body = abs(bar["close"] - bar["open"])
                if orig_type == "resistance":
                    upper_wick = bar["high"] - max(bar["open"], bar["close"])
                    in_zone = bar["high"] >= bottom_zone and bar["close"] <= top_zone + (tolerance * 0.35)
                    is_rejection = (
                        upper_wick >= max(body * 0.25, atr * 0.12)
                        or (idx > 0 and bar["high"] >= clean_bars[idx - 1]["high"] and bar["close"] < bar["high"] - atr * 0.1)
                    )
                    swept_above = bar["high"] > top_zone and bar["close"] <= top_zone
                else:
                    lower_wick = min(bar["open"], bar["close"]) - bar["low"]
                    in_zone = bar["low"] <= top_zone and bar["close"] >= bottom_zone - (tolerance * 0.35)
                    is_rejection = (
                        lower_wick >= max(body * 0.25, atr * 0.12)
                        or (idx > 0 and bar["low"] <= clean_bars[idx - 1]["low"] and bar["close"] > bar["low"] + atr * 0.1)
                    )
                    swept_above = bar["low"] < bottom_zone and bar["close"] >= bottom_zone

                if in_zone and is_rejection:
                    raw_touches += 1
                    last_touch_idx = idx
                    if idx - last_visit_idx >= gap:
                        distinct_visits += 1
                        last_visit_idx = idx
                        if swept_above:
                            sweep_count += 1
                        if median_vol > 0 and bar["volume"] > 0:
                            visit_vol_ratios.append(bar["volume"] / median_vol)

            if distinct_visits < mt:
                continue

            # Check break / polarity flip status only strictly AFTER the last rejection bar
            is_broken = False
            polarity_flipped = False
            active_type = orig_type

            if last_touch_idx < len(clean_bars) - 1:
                if orig_type == "resistance" and last_close > top_zone:
                    is_broken = True
                    if include_flipped:
                        active_type = "support"
                        polarity_flipped = True
                elif orig_type == "support" and last_close < bottom_zone:
                    is_broken = True
                    if include_flipped:
                        active_type = "resistance"
                        polarity_flipped = True

            # Volume & Orderbook confluence scores
            avg_vol_ratio = sum(visit_vol_ratios) / len(visit_vol_ratios) if visit_vol_ratios else 1.0
            volume_score = int(min(100, max(0, (avg_vol_ratio / 2.2) * 100)))
            ob_score, resting_wall_usd = _score_orderbook_wall_in_zone(orderbook, bottom_zone, top_zone)

            touch_score = min(100.0, (distinct_visits / max(mt * 2.5, mt + 3)) * 100.0)
            sweep_bonus = min(15.0, sweep_count * 5.0)
            confluence_score = int(
                min(
                    100,
                    round(
                        touch_score * 0.55
                        + volume_score * 0.25
                        + (ob_score * 0.20 if orderbook else touch_score * 0.15)
                        + sweep_bonus
                    ),
                )
            )

            if distinct_visits >= max(int(mt * 2.5), mt + 4) or confluence_score >= 85:
                strength = "ultra"
            elif distinct_visits >= max(int(mt * 1.7), mt + 2) or confluence_score >= 68:
                strength = "strong"
            elif distinct_visits >= mt + 1 or confluence_score >= 50:
                strength = "moderate"
            else:
                strength = "weak"

            sorted_times = sorted(cl["times"])
            out.append(
                {
                    "price": round(avg_price, 8),
                    "type": active_type,
                    "original_type": orig_type,
                    "polarity_flipped": polarity_flipped,
                    "is_broken": is_broken,
                    "touch_count": distinct_visits,
                    "raw_touches": raw_touches,
                    "sweep_count": sweep_count,
                    "strength": strength,
                    "confluence_score": confluence_score,
                    "volume_score": volume_score,
                    "orderbook_score": ob_score,
                    "resting_wall_usd": resting_wall_usd,
                    "timeframe": timeframe,
                    "mtf_aligned": False,
                    "mtf_timeframes": [timeframe],
                    "start_time": sorted_times[0],
                    "end_time": clean_bars[last_touch_idx]["time"] if last_touch_idx < len(clean_bars) else sorted_times[-1],
                    "zone": {
                        "top": round(top_zone, 8),
                        "bottom": round(bottom_zone, 8),
                    },
                }
            )
        return out

    res_levels = _cluster_pivots(res_pivots, "resistance")
    sup_levels = _cluster_pivots(sup_pivots, "support")

    # Cross-type deduplication keeping higher confluence / touch count
    combined = sorted(
        res_levels + sup_levels,
        key=lambda lv: (lv["confluence_score"], lv["touch_count"]),
        reverse=True,
    )
    deduped: List[Dict[str, Any]] = []
    for lv in combined:
        if not any(abs(existing["price"] - lv["price"]) <= tolerance * 1.5 for existing in deduped):
            deduped.append(lv)
        if len(deduped) >= max_levels:
            break

    return {
        "levels": deduped,
        "atr": round(atr, 8),
        "tolerance": round(tolerance, 8),
        "last_close": round(last_close, 8),
    }


async def detect_smart_sr_with_meta(
    symbol: str,
    exchange_id: str,
    timeframe: str = "15m",
    lookback: int = 300,
    min_touches: int = 3,
    atr_period: int = 14,
    atr_multiplier: float = 0.5,
    mtf_timeframes: Optional[List[str]] = None,
    include_orderbook: bool = True,
    include_flipped: bool = True,
    max_levels: int = 12,
) -> Dict[str, Any]:
    """
    Async multi-timeframe + L2 Orderbook Confluence Smart S&R orchestrator.
    """
    norm_sym = str(symbol or "").strip().upper()
    fetch_limit = min(1000, max(lookback + atr_period + 10, 220))

    tfs_to_fetch = [timeframe]
    if mtf_timeframes:
        for extra_tf in mtf_timeframes:
            clean_tf = str(extra_tf or "").strip()
            if clean_tf and clean_tf not in tfs_to_fetch:
                tfs_to_fetch.append(clean_tf)
    tfs_to_fetch = tfs_to_fetch[:4]  # Bound concurrent fetches safely

    ohlcv_tasks = [
        market_depth_service.fetch_ohlcv(
            symbol=norm_sym,
            exchange_id=exchange_id,
            timeframe=tf,
            limit=fetch_limit,
        )
        for tf in tfs_to_fetch
    ]
    ob_task = (
        market_depth_service.fetch_raw_order_book(norm_sym, exchange_id, limit=120)
        if include_orderbook
        else asyncio.sleep(0, result=None)
    )

    gathered = await asyncio.gather(*ohlcv_tasks, ob_task, return_exceptions=True)
    ob_res = gathered[-1]
    orderbook = ob_res if isinstance(ob_res, dict) else None

    primary_klines = gathered[0] if not isinstance(gathered[0], Exception) and isinstance(gathered[0], list) else []
    primary_res = compute_smart_sr_levels(
        klines=primary_klines,
        lookback=lookback,
        min_touches=min_touches,
        atr_period=atr_period,
        atr_multiplier=atr_multiplier,
        max_levels=max_levels,
        timeframe=timeframe,
        orderbook=orderbook,
        include_flipped=include_flipped,
    )

    all_levels: List[Dict[str, Any]] = list(primary_res["levels"])
    tolerance = primary_res["tolerance"]

    # Merge higher/secondary MTF zones and mark confluence alignments
    for tf_idx in range(1, len(tfs_to_fetch)):
        tf_name = tfs_to_fetch[tf_idx]
        tf_klines = gathered[tf_idx]
        if isinstance(tf_klines, Exception) or not isinstance(tf_klines, list):
            continue
        tf_res = compute_smart_sr_levels(
            klines=tf_klines,
            lookback=min(lookback, 400),
            min_touches=max(2, min_touches),
            atr_period=atr_period,
            atr_multiplier=atr_multiplier,
            max_levels=6,
            timeframe=tf_name,
            orderbook=orderbook,
            include_flipped=include_flipped,
        )
        for htf_lv in tf_res["levels"]:
            matched = False
            for base_lv in all_levels:
                match_tol = max(tolerance, abs(htf_lv["zone"]["top"] - htf_lv["zone"]["bottom"])) * 1.25
                if match_tol > 0 and abs(base_lv["price"] - htf_lv["price"]) <= match_tol:
                    if tf_name not in base_lv["mtf_timeframes"]:
                        base_lv["mtf_timeframes"].append(tf_name)
                    base_lv["mtf_aligned"] = len(base_lv["mtf_timeframes"]) >= 2
                    base_lv["confluence_score"] = min(100, base_lv["confluence_score"] + 12)
                    matched = True
                    break
            if not matched and len(all_levels) < max_levels + 4:
                all_levels.append(htf_lv)

    all_levels.sort(key=lambda lv: (lv["mtf_aligned"], lv["confluence_score"], lv["touch_count"]), reverse=True)
    all_levels = all_levels[:max_levels]

    current_price = primary_res["last_close"]
    nearest_res = None
    nearest_sup = None
    if current_price > 0:
        above = [lv for lv in all_levels if lv["price"] > current_price]
        below = [lv for lv in all_levels if lv["price"] < current_price]
        if above:
            nearest_res = min(above, key=lambda lv: lv["price"])
        if below:
            nearest_sup = max(below, key=lambda lv: lv["price"])

    rr_ratio: Optional[float] = None
    if current_price > 0 and nearest_res and nearest_sup:
        reward = nearest_res["price"] - current_price
        risk = current_price - nearest_sup["price"]
        if risk > 0 and reward > 0:
            rr_ratio = round(reward / risk, 2)

    active_count = sum(1 for lv in all_levels if not lv["is_broken"])
    flipped_count = sum(1 for lv in all_levels if lv["polarity_flipped"])

    return {
        "rows": all_levels,
        "meta": {
            "symbol": norm_sym,
            "exchange": exchange_id,
            "timeframe": timeframe,
            "mtf_timeframes": tfs_to_fetch,
            "lookback": lookback,
            "min_touches": min_touches,
            "atr": primary_res["atr"],
            "tolerance": primary_res["tolerance"],
            "current_price": current_price,
            "total_levels": len(all_levels),
            "active_count": active_count,
            "flipped_count": flipped_count,
            "nearest_resistance": nearest_res,
            "nearest_support": nearest_sup,
            "rr_ratio": rr_ratio,
            "orderbook_used": bool(orderbook and (orderbook.get("bids") or orderbook.get("asks"))),
        },
    }
