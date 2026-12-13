"""
Unified Institutional Auto Trading Zone & Breakout/Breakdown Engine
===================================================================
Single Python source of truth shared by:
  1. `/api/v1/advanced-metrics/trading-zone` (Server-side API with Redis cache, Pro gating, MTF & L2 Boost)
  2. `TradingZoneTracker` (WallHunter Spot & Futures 24/7 Live Trading Bots & Background Alerts)

Mathematical parity with `frontend/src/utils/tradingZonePro.ts`:
  - Adaptive consolidation window search (preserving parent zone during fresh breakouts/fakeouts)
  - Body-anchored quantile + swing pivot clustering + OHLCV Volume Profile (VAH / POC / VAL)
  - Volatility Squeeze / Coiling detection (BB vs KC + ATR contraction)
  - ATR-buffered Breakout & Breakdown Trigger Zones + Measured Move TP1 / TP2 projections
  - Real Breakout/Breakdown vs. Fakeout Liquidity Sweep Trap classifier (0-100% score)
  - Optional L2 Orderbook Wall Pressure Confluence & Multi-Timeframe (MTF) Zone Alignment
"""

from __future__ import annotations

import asyncio
import logging
import math
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

_DEFAULT_HTF_MAP: Dict[str, str] = {
    "1m": "15m",
    "3m": "15m",
    "5m": "1h",
    "15m": "4h",
    "30m": "4h",
    "1h": "4h",
    "2h": "1d",
    "4h": "1d",
    "6h": "1d",
    "12h": "1d",
    "1d": "1w",
}

_STATE_LABELS: Dict[str, str] = {
    "CONSOLIDATING": "ACTIVE RANGE",
    "COILING": "COILING · SQUEEZE",
    "TESTING_UPPER": "TESTING BREAKOUT",
    "TESTING_LOWER": "TESTING BREAKDOWN",
    "BREAKOUT_CONFIRMED": "BREAKOUT CONFIRMED",
    "BREAKDOWN_CONFIRMED": "BREAKDOWN CONFIRMED",
    "FAKEOUT_BULL_TRAP": "BULL TRAP (FAKEOUT)",
    "FAKEOUT_BEAR_TRAP": "BEAR TRAP (FAKEOUT)",
    "TRENDING_EXPANSION": "TREND EXPANSION",
}


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _percentile(sorted_vals: List[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    idx = _clamp(p, 0.0, 1.0) * (len(sorted_vals) - 1)
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    if lo == hi:
        return sorted_vals[lo]
    w = idx - lo
    return sorted_vals[lo] * (1.0 - w) + sorted_vals[hi] * w


def _normalize_klines(klines: List[Dict[str, Any]]) -> List[Dict[str, float]]:
    if not klines:
        return []
    out: List[Dict[str, float]] = []
    for k in klines:
        if not isinstance(k, dict):
            continue
        try:
            t_raw = float(k.get("time", k.get("timestamp", 0)) or 0)
            t = t_raw / 1000.0 if t_raw > 1e11 else t_raw
            c = float(k["close"])
            o = float(k.get("open", c))
            h = float(k.get("high", max(o, c)))
            l = float(k.get("low", min(o, c)))
            v = float(k.get("volume", 0) or 0)
            if (
                math.isfinite(t)
                and math.isfinite(o)
                and math.isfinite(h)
                and math.isfinite(l)
                and math.isfinite(c)
                and h >= l
                and c > 0
            ):
                out.append(
                    {
                        "time": t,
                        "open": o,
                        "high": h,
                        "low": l,
                        "close": c,
                        "volume": v if math.isfinite(v) and v > 0 else 0.0,
                    }
                )
        except (TypeError, ValueError, KeyError):
            continue
    return out


def _compute_rma_atr(candles: List[Dict[str, float]], period: int = 14) -> List[float]:
    n = len(candles)
    atr = [0.0] * n
    if n == 0:
        return atr
    tr = [0.0] * n
    tr[0] = candles[0]["high"] - candles[0]["low"]
    for i in range(1, n):
        h = candles[i]["high"]
        l = candles[i]["low"]
        pc = candles[i - 1]["close"]
        tr[i] = max(h - l, abs(h - pc), abs(l - pc))

    p = min(period, n)
    acc = 0.0
    for i in range(p):
        acc += tr[i]
        atr[i] = acc / (i + 1)
    alpha = 1.0 / period
    for i in range(p, n):
        atr[i] = alpha * tr[i] + (1.0 - alpha) * atr[i - 1]
    return atr


def _compute_volume_profile(
    bars: List[Dict[str, float]], low_bound: float, high_bound: float, bins: int = 24
) -> Tuple[float, float, float]:
    span = high_bound - low_bound
    if not math.isfinite(span) or span <= 0 or not bars:
        mid = (high_bound + low_bound) / 2.0
        return mid, high_bound, low_bound

    step = span / bins
    profile = [0.0] * bins
    total_vol = 0.0

    for c in bars:
        # Skip candles completely outside the zone bounds so outlier bars don't skew edge bins
        if c["high"] < low_bound or c["low"] > high_bound:
            continue
        vol = c["volume"] if c["volume"] > 0 else 1.0
        lo = _clamp(c["low"], low_bound, high_bound)
        hi = _clamp(c["high"], low_bound, high_bound)
        sb = int(_clamp(math.floor((lo - low_bound) / step), 0, bins - 1))
        eb = int(_clamp(math.floor((hi - low_bound) / step), 0, bins - 1))
        per_bin = vol / max(1, eb - sb + 1)
        for b in range(sb, eb + 1):
            profile[b] += per_bin
        total_vol += vol

    if total_vol <= 0:
        mid = (high_bound + low_bound) / 2.0
        return mid, high_bound, low_bound

    poc_bin = max(range(bins), key=lambda b: profile[b])
    target_vol = total_vol * 0.70
    acc_vol = profile[poc_bin]
    lo_bin = poc_bin
    hi_bin = poc_bin

    while acc_vol < target_vol and (lo_bin > 0 or hi_bin < bins - 1):
        left_v = profile[lo_bin - 1] if lo_bin > 0 else -1.0
        right_v = profile[hi_bin + 1] if hi_bin < bins - 1 else -1.0
        if right_v >= left_v:
            hi_bin += 1
            acc_vol += profile[hi_bin]
        else:
            lo_bin -= 1
            acc_vol += profile[lo_bin]

    poc = low_bound + (poc_bin + 0.5) * step
    vah = low_bound + (hi_bin + 1) * step
    val = low_bound + lo_bin * step
    return poc, vah, val


def _compute_squeeze_metrics(candles: List[Dict[str, float]], atr_arr: List[float]) -> Tuple[int, bool]:
    n = len(candles)
    length = min(20, n)
    if length < 10:
        return 0, False

    closes = [c["close"] for c in candles[n - length :]]
    mean = sum(closes) / length
    var_sum = sum((x - mean) ** 2 for x in closes)
    std_dev = math.sqrt(var_sum / length)
    cur_atr = atr_arr[-1]
    if cur_atr <= 0:
        return 0, False

    bb_half = 2.0 * std_dev
    kc_half = 1.5 * cur_atr
    bb_kc_ratio = bb_half / max(kc_half, 1e-12)

    base_start = max(0, n - 55)
    base_atrs = [a for a in atr_arr[base_start:] if a > 0]
    base_atr = sum(base_atrs) / len(base_atrs) if base_atrs else cur_atr
    atr_ratio = cur_atr / max(base_atr, 1e-12)

    bb_score = _clamp(((1.25 - bb_kc_ratio) / 0.75) * 100.0, 0.0, 100.0)
    atr_score = _clamp(((1.12 - atr_ratio) / 0.58) * 100.0, 0.0, 100.0)
    squeeze_score = int(round(_clamp(bb_score * 0.55 + atr_score * 0.45, 0.0, 100.0)))
    is_squeezing = (bb_kc_ratio <= 0.95 and atr_ratio <= 0.90) or squeeze_score >= 72
    return squeeze_score, is_squeezing


def _compute_efficiency_ratio(bars: List[Dict[str, float]]) -> float:
    if len(bars) < 3:
        return 0.0
    net = abs(bars[-1]["close"] - bars[0]["close"])
    path = sum(abs(bars[i]["close"] - bars[i - 1]["close"]) for i in range(1, len(bars)))
    if path <= 1e-12:
        return 0.0
    return _clamp(net / path, 0.0, 1.0)


def _evaluate_candidate_box(
    candles: List[Dict[str, float]],
    start_idx: int,
    end_idx: int,
    atr: float,
    atr_mult: float,
) -> Optional[Dict[str, Any]]:
    if end_idx <= start_idx + 6 or atr <= 0:
        return None
    bars = candles[start_idx : end_idx + 1]
    length = len(bars)

    highs = sorted(c["high"] for c in bars)
    lows = sorted(c["low"] for c in bars)
    body_tops = sorted(max(c["open"], c["close"]) for c in bars)
    body_bots = sorted(min(c["open"], c["close"]) for c in bars)

    top = max(_percentile(highs, 0.94), _percentile(body_tops, 0.97))
    bottom = min(_percentile(lows, 0.06), _percentile(body_bots, 0.03))

    swing_highs = [
        bars[i]["high"]
        for i in range(1, length - 1)
        if bars[i]["high"] >= bars[i - 1]["high"] and bars[i]["high"] >= bars[i + 1]["high"]
    ]
    swing_lows = [
        bars[i]["low"]
        for i in range(1, length - 1)
        if bars[i]["low"] <= bars[i - 1]["low"] and bars[i]["low"] <= bars[i + 1]["low"]
    ]

    snap_tol = atr * 0.55
    near_top = [px for px in swing_highs if abs(px - top) <= snap_tol]
    if len(near_top) >= 2:
        top = sum(near_top) / len(near_top)
    near_bot = [px for px in swing_lows if abs(px - bottom) <= snap_tol]
    if len(near_bot) >= 2:
        bottom = sum(near_bot) / len(near_bot)

    range_height = top - bottom
    if not math.isfinite(range_height) or range_height <= atr * 0.55:
        return None

    band_thickness = _clamp(atr * atr_mult * 0.65, range_height * 0.04, range_height * 0.22)
    upper_band_bottom = top - band_thickness
    lower_band_top = bottom + band_thickness

    upper_touches = 0
    lower_touches = 0
    last_up_idx = -10
    last_low_idx = -10
    inside_count = 0
    contain_tol = atr * 0.20

    for i, c in enumerate(bars):
        if bottom - contain_tol <= c["close"] <= top + contain_tol:
            inside_count += 1
        if c["high"] >= upper_band_bottom and c["close"] <= top + band_thickness * 0.6:
            if i - last_up_idx >= 2:
                upper_touches += 1
                last_up_idx = i
        if c["low"] <= lower_band_top and c["close"] >= bottom - band_thickness * 0.6:
            if i - last_low_idx >= 2:
                lower_touches += 1
                last_low_idx = i

    containment_pct = int(round((inside_count / length) * 100.0))
    er = _compute_efficiency_ratio(bars)

    seg = max(3, length // 3)
    early_mean = sum(c["close"] for c in bars[:seg]) / seg
    late_mean = sum(c["close"] for c in bars[length - seg :]) / seg
    drift_ratio = abs(late_mean - early_mean) / max(range_height, 1e-12)

    atr_span = range_height / atr
    if 1.4 <= atr_span <= 8.5:
        span_fitness = 1.0
    elif atr_span < 1.4:
        span_fitness = _clamp(atr_span / 1.4, 0.2, 1.0)
    else:
        span_fitness = _clamp(1.0 - (atr_span - 8.5) / 10.0, 0.25, 1.0)

    touch_score = _clamp(((min(upper_touches, 5) + min(lower_touches, 5)) / 7.0) * 100.0, 0.0, 100.0)
    balance_bonus = 14.0 if (upper_touches >= 2 and lower_touches >= 2) else (6.0 if (upper_touches >= 1 and lower_touches >= 1) else -10.0)
    flatness_score = _clamp((1.0 - drift_ratio * 1.15) * 100.0, 0.0, 100.0)
    er_score = _clamp((1.0 - er * 1.35) * 100.0, 0.0, 100.0)
    duration_bonus = _clamp((length / 48.0) * 10.0, 2.0, 12.0)

    quality_score = int(
        round(
            _clamp(
                containment_pct * 0.30
                + touch_score * 0.28
                + flatness_score * 0.20
                + er_score * 0.14
                + span_fitness * 8.0
                + balance_bonus
                + duration_bonus
                - 12.0,
                0.0,
                100.0,
            )
        )
    )

    poc, vah, val = _compute_volume_profile(bars, bottom, top, 24)
    equilibrium = (top + bottom) / 2.0
    width_pct = (range_height / bottom) * 100.0 if bottom > 0 else 0.0

    return {
        "start_index": start_idx,
        "end_index": end_idx,
        "start_time": bars[0]["time"],
        "end_time": bars[-1]["time"],
        "duration_bars": length,
        "top": round(top, 8),
        "bottom": round(bottom, 8),
        "upper_band_bottom": round(upper_band_bottom, 8),
        "lower_band_top": round(lower_band_top, 8),
        "equilibrium": round(equilibrium, 8),
        "poc": round(poc, 8),
        "vah": round(vah, 8),
        "val": round(val, 8),
        "width_pct": round(width_pct, 3),
        "upper_touches": upper_touches,
        "lower_touches": lower_touches,
        "containment_pct": containment_pct,
        "quality_score": quality_score,
        "resolution": "ACTIVE",
    }


def _evaluate_l2_confluence(
    orderbook: Optional[Dict[str, Any]],
    zone: Dict[str, Any],
    breakout_zone: Dict[str, float],
    breakdown_zone: Dict[str, float],
) -> Dict[str, Any]:
    if not orderbook or not isinstance(orderbook, dict):
        return {
            "active": False,
            "bid_wall_usd": 0.0,
            "ask_wall_usd": 0.0,
            "imbalance_pct": 0,
            "bias_label": "OFFLINE",
        }

    lower_min = breakdown_zone["bottom"]
    lower_max = zone["lower_band_top"]
    upper_min = zone["upper_band_bottom"]
    upper_max = breakout_zone["top"]

    bid_wall_usd = 0.0
    ask_wall_usd = 0.0

    def _parse(row: Any) -> Optional[Tuple[float, float]]:
        try:
            if isinstance(row, dict):
                px = float(row.get("price", 0.0))
                notional = float(row.get("notional_usd", 0.0) or 0.0)
                if notional <= 0:
                    sz = float(row.get("size", 0.0))
                    notional = px * sz
            else:
                px = float(row[0])
                sz = float(row[1])
                notional = px * sz
            if math.isfinite(px) and math.isfinite(notional) and px > 0 and notional > 0:
                return px, notional
        except (TypeError, ValueError, IndexError):
            return None
        return None

    for row in orderbook.get("bids") or []:
        parsed = _parse(row)
        if parsed and lower_min <= parsed[0] <= lower_max:
            bid_wall_usd += parsed[1]

    for row in orderbook.get("asks") or []:
        parsed = _parse(row)
        if parsed and upper_min <= parsed[0] <= upper_max:
            ask_wall_usd += parsed[1]

    total = bid_wall_usd + ask_wall_usd
    if total <= 0:
        return {
            "active": False,
            "bid_wall_usd": 0.0,
            "ask_wall_usd": 0.0,
            "imbalance_pct": 0,
            "bias_label": "OFFLINE",
        }

    imbalance_pct = int(round(_clamp(((bid_wall_usd - ask_wall_usd) / total) * 100.0, -100.0, 100.0)))
    bias_label = (
        "BULLISH_WALLS"
        if imbalance_pct >= 18
        else ("BEARISH_WALLS" if imbalance_pct <= -18 else "BALANCED")
    )
    return {
        "active": True,
        "bid_wall_usd": round(bid_wall_usd, 2),
        "ask_wall_usd": round(ask_wall_usd, 2),
        "imbalance_pct": imbalance_pct,
        "bias_label": bias_label,
    }


def compute_trading_zone(
    klines: List[Dict[str, Any]],
    lookback: int = 80,
    sensitivity: str = "balanced",
    atr_multiplier: float = 0.45,
    include_historical: bool = False,
    orderbook: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Deterministic institutional Auto Trading Zone & Breakout/Breakdown engine.
    Returns structured dict matching TradingZoneResult.
    """
    candles = _normalize_klines(klines)
    n = len(candles)
    if n < 20:
        return None

    sens = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
    lb = int(_clamp(int(lookback or 80), 20, min(500, n)))
    atr_mult = _clamp(float(atr_multiplier or 0.45), 0.15, 2.0)

    atr_arr = _compute_rma_atr(candles, 14)
    cur_atr = atr_arr[-1]
    if not math.isfinite(cur_atr) or cur_atr <= 0:
        return None

    base_windows = (
        [14, 20, 28, 38, 50]
        if sens == "tight"
        else ([32, 48, 72, 100, 140, 180] if sens == "wide" else [20, 30, 44, 64, 88, 120])
    )
    windows = [w for w in base_windows if w <= lb and w < n - 2]
    if not windows:
        windows = [max(12, min(lb, n - 1))]

    best_box: Optional[Dict[str, Any]] = None
    best_score = -1e9

    for offset in (0, 1, 2, 3, 4):
        end_idx = n - 1 - offset
        if end_idx < 14:
            continue
        local_atr = atr_arr[end_idx] or cur_atr

        for win in windows:
            start_idx = end_idx - win + 1
            if start_idx < 0:
                continue
            cand = _evaluate_candidate_box(candles, start_idx, end_idx, local_atr, atr_mult)
            if not cand:
                continue

            offset_adj = 0.0
            if offset > 0:
                post_slice = candles[end_idx + 1 :]
                broke_up = any(b["high"] > cand["top"] for b in post_slice)
                broke_down = any(b["low"] < cand["bottom"] for b in post_slice)
                last_close = candles[-1]["close"]
                dist = (
                    last_close - cand["top"]
                    if last_close > cand["top"]
                    else (cand["bottom"] - last_close if last_close < cand["bottom"] else 0.0)
                )
                box_h = cand["top"] - cand["bottom"]
                if (broke_up or broke_down) and dist <= box_h * 1.85:
                    offset_adj = 4.0 - offset * 0.5
                else:
                    offset_adj = -12.0 - offset * 2.0

            total_score = cand["quality_score"] + offset_adj
            if total_score > best_score:
                best_score = total_score
                best_box = cand

    if best_box is None:
        fallback_win = min(lb, max(16, n - 1))
        start_idx = max(0, n - fallback_win)
        bars = candles[start_idx:]
        top = max(c["high"] for c in bars)
        bottom = min(c["low"] for c in bars)
        if top <= bottom:
            return None
        poc, vah, val = _compute_volume_profile(bars, bottom, top, 24)
        h = top - bottom
        bt = _clamp(cur_atr * atr_mult * 0.65, h * 0.04, h * 0.22)
        best_box = {
            "start_index": start_idx,
            "end_index": n - 1,
            "start_time": bars[0]["time"],
            "end_time": bars[-1]["time"],
            "duration_bars": len(bars),
            "top": round(top, 8),
            "bottom": round(bottom, 8),
            "upper_band_bottom": round(top - bt, 8),
            "lower_band_top": round(bottom + bt, 8),
            "equilibrium": round((top + bottom) / 2.0, 8),
            "poc": round(poc, 8),
            "vah": round(vah, 8),
            "val": round(val, 8),
            "width_pct": round((h / bottom) * 100.0, 3) if bottom > 0 else 0.0,
            "upper_touches": 1,
            "lower_touches": 1,
            "containment_pct": 80,
            "quality_score": 45,
            "resolution": "ACTIVE",
        }

    active_zone = dict(best_box)
    active_zone["end_index"] = n - 1
    active_zone["end_time"] = candles[-1]["time"]
    active_zone["duration_bars"] = n - active_zone["start_index"]

    range_height = max(active_zone["top"] - active_zone["bottom"], cur_atr * 0.5)
    corridor_depth = max(cur_atr * atr_mult * 1.35, range_height * 0.16)
    trigger_offset = cur_atr * max(0.16, atr_mult * 0.42)

    breakout_zone = {
        "bottom": round(active_zone["top"], 8),
        "top": round(active_zone["top"] + corridor_depth, 8),
        "trigger_price": round(active_zone["top"] + trigger_offset, 8),
    }
    breakdown_zone = {
        "top": round(active_zone["bottom"], 8),
        "bottom": round(max(0.0, active_zone["bottom"] - corridor_depth), 8),
        "trigger_price": round(max(0.0, active_zone["bottom"] - trigger_offset), 8),
    }

    brk_entry = breakout_zone["trigger_price"]
    brk_invalid = min(active_zone["poc"], active_zone["equilibrium"])
    brk_risk = max(brk_entry - brk_invalid, cur_atr * 0.5)
    brk_tp1 = active_zone["top"] + range_height * 0.618
    brk_tp2 = active_zone["top"] + range_height * 1.0
    breakout_targets = {
        "tp1": round(brk_tp1, 8),
        "tp2": round(brk_tp2, 8),
        "invalidation": round(brk_invalid, 8),
        "rr_tp1": round(max(0.1, (brk_tp1 - brk_entry) / brk_risk), 2),
        "rr_tp2": round(max(0.2, (brk_tp2 - brk_entry) / brk_risk), 2),
    }

    bkd_entry = breakdown_zone["trigger_price"]
    bkd_invalid = max(active_zone["poc"], active_zone["equilibrium"])
    bkd_risk = max(bkd_invalid - bkd_entry, cur_atr * 0.5)
    bkd_tp1 = max(0.0, active_zone["bottom"] - range_height * 0.618)
    bkd_tp2 = max(0.0, active_zone["bottom"] - range_height * 1.0)
    breakdown_targets = {
        "tp1": round(bkd_tp1, 8),
        "tp2": round(bkd_tp2, 8),
        "invalidation": round(bkd_invalid, 8),
        "rr_tp1": round(max(0.1, (bkd_entry - bkd_tp1) / bkd_risk), 2),
        "rr_tp2": round(max(0.2, (bkd_entry - bkd_tp2) / bkd_risk), 2),
    }

    squeeze_score, is_squeezing = _compute_squeeze_metrics(candles, atr_arr)
    efficiency_ratio = _compute_efficiency_ratio(candles[active_zone["start_index"] :])

    vol_slice = [c["volume"] for c in candles[max(0, n - 21) : n - 1] if c["volume"] > 0]
    avg_vol = sum(vol_slice) / len(vol_slice) if vol_slice else 0.0
    last_bar = candles[-1]
    prev_bar = candles[-2]
    volume_ratio = (last_bar["volume"] / avg_vol) if (avg_vol > 0 and last_bar["volume"] > 0) else 1.0

    l2_conf = _evaluate_l2_confluence(orderbook, active_zone, breakout_zone, breakdown_zone)

    events: List[Dict[str, Any]] = []
    scan_start = max(active_zone["start_index"] + 4, n - min(active_zone["duration_bars"], 40))

    for i in range(scan_start, n):
        bar = candles[i]
        prev = candles[i - 1] if i > 0 else None
        bar_range = max(bar["high"] - bar["low"], 1e-12)
        body_size = abs(bar["close"] - bar["open"])
        upper_wick = bar["high"] - max(bar["open"], bar["close"])
        lower_wick = min(bar["open"], bar["close"]) - bar["low"]
        # Use local preceding 20-bar volume average so historical events aren't distorted by later volume spikes
        loc_vols = [c["volume"] for c in candles[max(0, i - 20) : i] if c["volume"] > 0]
        loc_avg_vol = (sum(loc_vols) / len(loc_vols)) if loc_vols else avg_vol
        bar_vr = (bar["volume"] / loc_avg_vol) if (loc_avg_vol > 0 and bar["volume"] > 0) else 1.0

        is_bull_fakeout = (
            bar["high"] >= breakout_zone["trigger_price"]
            and bar["close"] <= active_zone["top"]
            and upper_wick / bar_range >= 0.38
        )
        is_bear_fakeout = (
            bar["low"] <= breakdown_zone["trigger_price"]
            and bar["close"] >= active_zone["bottom"]
            and lower_wick / bar_range >= 0.38
        )
        is_two_bar_bull_trap = bool(
            prev
            and prev["close"] > active_zone["top"]
            and prev["high"] >= breakout_zone["trigger_price"]
            and bar["close"] < active_zone["upper_band_bottom"]
            and bar["close"] < bar["open"]
        )
        is_two_bar_bear_trap = bool(
            prev
            and prev["close"] < active_zone["bottom"]
            and prev["low"] <= breakdown_zone["trigger_price"]
            and bar["close"] > active_zone["lower_band_top"]
            and bar["close"] > bar["open"]
        )
        is_breakout = bool(
            bar["close"] > breakout_zone["trigger_price"]
            and (not prev or prev["close"] <= breakout_zone["trigger_price"])
            and bar["close"] > bar["open"]
        )
        is_breakdown = bool(
            bar["close"] < breakdown_zone["trigger_price"]
            and (not prev or prev["close"] >= breakdown_zone["trigger_price"])
            and bar["close"] < bar["open"]
        )

        if is_bull_fakeout or is_two_bar_bull_trap:
            if is_two_bar_bull_trap and not is_bull_fakeout and prev:
                trap_price = max(bar["high"], prev["high"])
                rej_strength = max(upper_wick / bar_range, body_size / bar_range)
            else:
                trap_price = bar["high"]
                rej_strength = upper_wick / bar_range
            conf = int(round(_clamp(58 + rej_strength * 28 + min(bar_vr, 2.5) * 6, 45, 96)))
            events.append(
                {
                    "time": bar["time"],
                    "bar_index": i,
                    "kind": "FAKEOUT_BULL_TRAP",
                    "side": "bear",
                    "price": round(trap_price, 8),
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BULL TRAP",
                    "reason": "Liquidity sweep above breakout zone rejected back inside range",
                }
            )
        elif is_bear_fakeout or is_two_bar_bear_trap:
            if is_two_bar_bear_trap and not is_bear_fakeout and prev:
                trap_price = min(bar["low"], prev["low"])
                rej_strength = max(lower_wick / bar_range, body_size / bar_range)
            else:
                trap_price = bar["low"]
                rej_strength = lower_wick / bar_range
            conf = int(round(_clamp(58 + rej_strength * 28 + min(bar_vr, 2.5) * 6, 45, 96)))
            events.append(
                {
                    "time": bar["time"],
                    "bar_index": i,
                    "kind": "FAKEOUT_BEAR_TRAP",
                    "side": "bull",
                    "price": round(trap_price, 8),
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BEAR TRAP",
                    "reason": "Liquidity sweep below breakdown zone reclaimed back inside range",
                }
            )
        elif is_breakout:
            body_dom = body_size / bar_range
            ext_atr = _clamp((bar["close"] - active_zone["top"]) / max(cur_atr, 1e-12), 0.0, 2.0)
            vol_score = _clamp((bar_vr / 1.8) * 100.0, 15.0, 100.0)
            l2_boost = _clamp(50.0 + l2_conf["imbalance_pct"] * 0.5, 0.0, 100.0) if l2_conf["active"] else vol_score
            conf = int(
                round(
                    _clamp(
                        (ext_atr / 1.2) * 28.0
                        + body_dom * 26.0
                        + vol_score * 0.28
                        + l2_boost * 0.18
                        + (8.0 if is_squeezing else 0.0),
                        30.0,
                        99.0,
                    )
                )
            )
            events.append(
                {
                    "time": bar["time"],
                    "bar_index": i,
                    "kind": "BREAKOUT",
                    "side": "bull",
                    "price": round(bar["close"], 8),
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BRK ▲",
                    "reason": f"Confirmed close above breakout trigger ({bar_vr:.1f}x vol)",
                }
            )
        elif is_breakdown:
            body_dom = body_size / bar_range
            ext_atr = _clamp((active_zone["bottom"] - bar["close"]) / max(cur_atr, 1e-12), 0.0, 2.0)
            vol_score = _clamp((bar_vr / 1.8) * 100.0, 15.0, 100.0)
            l2_boost = _clamp(50.0 - l2_conf["imbalance_pct"] * 0.5, 0.0, 100.0) if l2_conf["active"] else vol_score
            conf = int(
                round(
                    _clamp(
                        (ext_atr / 1.2) * 28.0
                        + body_dom * 26.0
                        + vol_score * 0.28
                        + l2_boost * 0.18
                        + (8.0 if is_squeezing else 0.0),
                        30.0,
                        99.0,
                    )
                )
            )
            events.append(
                {
                    "time": bar["time"],
                    "bar_index": i,
                    "kind": "BREAKDOWN",
                    "side": "bear",
                    "price": round(bar["close"], 8),
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BKD ▼",
                    "reason": f"Confirmed close below breakdown trigger ({bar_vr:.1f}x vol)",
                }
            )

    current_price = last_bar["close"]
    price_pos_pct = ((current_price - active_zone["bottom"]) / range_height) * 100.0
    latest_event = events[-1] if events else None
    is_fresh_event = bool(latest_event and (n - 1 - latest_event["bar_index"]) <= 2)

    state = "CONSOLIDATING"
    confirmation_score = int(round(active_zone["quality_score"] * 0.7 + squeeze_score * 0.3))

    if current_price > active_zone["top"] + range_height * 0.72 or current_price < active_zone["bottom"] - range_height * 0.72:
        state = "TRENDING_EXPANSION"
        confirmation_score = int(round(_clamp(65.0 + min(volume_ratio, 2.5) * 12.0, 50.0, 98.0)))
    elif current_price > breakout_zone["trigger_price"] or (
        current_price > active_zone["top"] and prev_bar["close"] > active_zone["top"]
    ):
        state = "BREAKOUT_CONFIRMED"
        body_ratio = abs(last_bar["close"] - last_bar["open"]) / max(last_bar["high"] - last_bar["low"], 1e-12)
        l2_adj = l2_conf["imbalance_pct"] * 0.15 if l2_conf["active"] else 0.0
        confirmation_score = int(
            round(
                _clamp(
                    42.0
                    + _clamp((current_price - active_zone["top"]) / cur_atr, 0.0, 1.5) * 18.0
                    + _clamp(volume_ratio, 0.5, 2.5) * 12.0
                    + body_ratio * 15.0
                    + l2_adj,
                    35.0,
                    99.0,
                )
            )
        )
    elif current_price < breakdown_zone["trigger_price"] or (
        current_price < active_zone["bottom"] and prev_bar["close"] < active_zone["bottom"]
    ):
        state = "BREAKDOWN_CONFIRMED"
        body_ratio = abs(last_bar["close"] - last_bar["open"]) / max(last_bar["high"] - last_bar["low"], 1e-12)
        l2_adj = -l2_conf["imbalance_pct"] * 0.15 if l2_conf["active"] else 0.0
        confirmation_score = int(
            round(
                _clamp(
                    42.0
                    + _clamp((active_zone["bottom"] - current_price) / cur_atr, 0.0, 1.5) * 18.0
                    + _clamp(volume_ratio, 0.5, 2.5) * 12.0
                    + body_ratio * 15.0
                    + l2_adj,
                    35.0,
                    99.0,
                )
            )
        )
    elif is_fresh_event and latest_event and latest_event["kind"] == "FAKEOUT_BULL_TRAP":
        state = "FAKEOUT_BULL_TRAP"
        confirmation_score = latest_event["confidence"]
    elif is_fresh_event and latest_event and latest_event["kind"] == "FAKEOUT_BEAR_TRAP":
        state = "FAKEOUT_BEAR_TRAP"
        confirmation_score = latest_event["confidence"]
    elif current_price >= active_zone["upper_band_bottom"]:
        state = "TESTING_UPPER"
        confirmation_score = int(round(_clamp(50.0 + squeeze_score * 0.25 + (12.0 if volume_ratio > 1.2 else 0.0), 35.0, 92.0)))
    elif current_price <= active_zone["lower_band_top"]:
        state = "TESTING_LOWER"
        confirmation_score = int(round(_clamp(50.0 + squeeze_score * 0.25 + (12.0 if volume_ratio > 1.2 else 0.0), 35.0, 92.0)))
    elif is_squeezing:
        state = "COILING"
        confirmation_score = squeeze_score
    elif efficiency_ratio > 0.72 and active_zone["quality_score"] < 42:
        state = "TRENDING_EXPANSION"
        confirmation_score = int(round(efficiency_ratio * 100.0))

    up_vol = 0.0
    down_vol = 0.0
    for bar in candles[max(active_zone["start_index"], n - 14) :]:
        w = (bar["volume"] or 1.0) * (abs(bar["close"] - bar["open"]) / max(bar["high"] - bar["low"], 1e-12) + 0.25)
        if bar["close"] >= bar["open"]:
            up_vol += w
        else:
            down_vol += w
    vol_pressure = (up_vol / (up_vol + down_vol)) * 100.0 if (up_vol + down_vol) > 0 else 50.0
    pos_score = _clamp(price_pos_pct, 0.0, 100.0)
    poc_score = 62.0 if current_price >= active_zone["poc"] else 38.0
    l2_score = _clamp(50.0 + l2_conf["imbalance_pct"] * 0.5, 0.0, 100.0) if l2_conf["active"] else vol_pressure

    raw_bias = pos_score * 0.35 + vol_pressure * 0.30 + poc_score * 0.15 + l2_score * 0.20
    if state == "FAKEOUT_BULL_TRAP":
        raw_bias = min(raw_bias, 36.0)
    elif state == "FAKEOUT_BEAR_TRAP":
        raw_bias = max(raw_bias, 64.0)

    bias_pct = int(round(_clamp(raw_bias, 5.0, 95.0)))
    bias_dir = "bullish" if bias_pct >= 56 else ("bearish" if bias_pct <= 44 else "neutral")

    historical_zones: List[Dict[str, Any]] = []
    if include_historical and active_zone["start_index"] >= 28:
        hist_win = max(16, min(40, int(lb * 0.45)))
        cursor_end = active_zone["start_index"] - 3
        while cursor_end >= hist_win + 4 and len(historical_zones) < 3:
            local_atr = atr_arr[cursor_end] or cur_atr
            cand = _evaluate_candidate_box(candles, cursor_end - hist_win + 1, cursor_end, local_atr, atr_mult)
            if cand and cand["quality_score"] >= 46:
                next_bar = candles[min(n - 1, cursor_end + 3)]
                cand["resolution"] = "BREAKOUT" if next_bar["close"] >= cand["equilibrium"] else "BREAKDOWN"
                historical_zones.append(cand)
                cursor_end = cand["start_index"] - 5
            else:
                cursor_end -= max(8, hist_win // 2)
        historical_zones.reverse()

    return {
        "state": state,
        "state_label": _STATE_LABELS.get(state, state),
        "current_price": round(current_price, 8),
        "atr": round(cur_atr, 8),
        "efficiency_ratio": round(efficiency_ratio, 2),
        "squeeze_score": squeeze_score,
        "is_squeezing": is_squeezing,
        "bias_pct": bias_pct,
        "bias_direction": bias_dir,
        "confirmation_score": confirmation_score,
        "volume_ratio": round(volume_ratio, 2),
        "price_position_pct": round(price_pos_pct, 1),
        "active_zone": active_zone,
        "breakout_zone": breakout_zone,
        "breakdown_zone": breakdown_zone,
        "breakout_targets": breakout_targets,
        "breakdown_targets": breakdown_targets,
        "l2_confluence": l2_conf,
        "events": events[-8:],
        "latest_event": latest_event,
        "historical_zones": historical_zones,
        "calculated_at_bar": n - 1,
    }


def evaluate_mtf_trading_zone(
    ltf_result: Dict[str, Any],
    htf_klines: List[Dict[str, Any]],
    htf_timeframe: str,
    lookback: int = 80,
    sensitivity: str = "balanced",
    atr_multiplier: float = 0.45,
) -> Optional[Dict[str, Any]]:
    htf = compute_trading_zone(
        klines=htf_klines,
        lookback=min(lookback, 120),
        sensitivity=sensitivity,
        atr_multiplier=atr_multiplier,
        include_historical=False,
    )
    if not htf:
        return None

    ltf_state = ltf_result["state"]
    if ltf_state in ("BREAKOUT_CONFIRMED", "TESTING_UPPER", "FAKEOUT_BEAR_TRAP"):
        ltf_bull, ltf_bear = True, False
    elif ltf_state in ("BREAKDOWN_CONFIRMED", "TESTING_LOWER", "FAKEOUT_BULL_TRAP"):
        ltf_bull, ltf_bear = False, True
    else:
        ltf_bull = ltf_result["bias_direction"] == "bullish"
        ltf_bear = ltf_result["bias_direction"] == "bearish"

    cur = float(ltf_result["current_price"])
    htf_az = htf["active_zone"]
    near_htf_ceiling = htf_az["upper_band_bottom"] <= cur <= htf["breakout_zone"]["trigger_price"]
    near_htf_floor = htf["breakdown_zone"]["trigger_price"] <= cur <= htf_az["lower_band_top"]

    alignment = "NEUTRAL"
    summary = f"{htf_timeframe.upper()} {htf['state_label']}"
    if ltf_bull and near_htf_ceiling and htf["state"] != "BREAKOUT_CONFIRMED":
        alignment = "HTF_BLOCKED"
        summary = f"{htf_timeframe.upper()} ceiling overhead"
    elif ltf_bear and near_htf_floor and htf["state"] != "BREAKDOWN_CONFIRMED":
        alignment = "HTF_BLOCKED"
        summary = f"{htf_timeframe.upper()} floor below"
    elif ltf_bull and (htf["bias_direction"] == "bullish" or htf["state"] == "BREAKOUT_CONFIRMED"):
        alignment = "ALIGNED_BULL"
        summary = f"{htf_timeframe.upper()} bullish alignment"
    elif ltf_bear and (htf["bias_direction"] == "bearish" or htf["state"] == "BREAKDOWN_CONFIRMED"):
        alignment = "ALIGNED_BEAR"
        summary = f"{htf_timeframe.upper()} bearish alignment"

    return {
        "timeframe": htf_timeframe,
        "state": htf["state"],
        "zone_top": htf_az["top"],
        "zone_bottom": htf_az["bottom"],
        "poc": htf_az["poc"],
        "bias_pct": htf["bias_pct"],
        "alignment": alignment,
        "summary": summary,
    }


async def detect_trading_zone_with_meta(
    symbol: str,
    exchange_id: str,
    timeframe: str = "15m",
    lookback: int = 80,
    sensitivity: str = "balanced",
    atr_multiplier: float = 0.45,
    mtf_timeframe: Optional[str] = "auto",
    include_orderbook: bool = True,
    include_historical: bool = False,
) -> Dict[str, Any]:
    """
    Async orchestrator fetching OHLCV (+ optional HTF OHLCV & L2 Orderbook) and
    computing the Auto Trading Zone & Breakout/Breakdown intelligence payload.
    """
    from app.services.market_depth_service import market_depth_service

    norm_sym = str(symbol or "").strip().upper()
    tf = str(timeframe or "15m").strip().lower()
    fetch_limit = min(500, max(lookback + 40, 160))

    resolved_htf: Optional[str] = None
    if mtf_timeframe:
        clean_mtf = str(mtf_timeframe).strip().lower()
        if clean_mtf == "auto":
            cand_htf = _DEFAULT_HTF_MAP.get(tf)
            if cand_htf and cand_htf != tf:
                resolved_htf = cand_htf
        elif clean_mtf != tf and clean_mtf != "none":
            resolved_htf = clean_mtf

    primary_task = market_depth_service.fetch_ohlcv(
        symbol=norm_sym, exchange_id=exchange_id, timeframe=tf, limit=fetch_limit
    )
    htf_task = (
        market_depth_service.fetch_ohlcv(
            symbol=norm_sym, exchange_id=exchange_id, timeframe=resolved_htf, limit=200
        )
        if resolved_htf
        else asyncio.sleep(0, result=None)
    )
    ob_task = (
        market_depth_service.fetch_raw_order_book(norm_sym, exchange_id, limit=120)
        if include_orderbook
        else asyncio.sleep(0, result=None)
    )

    primary_res, htf_res, ob_res = await asyncio.gather(
        primary_task, htf_task, ob_task, return_exceptions=True
    )

    primary_klines = primary_res if isinstance(primary_res, list) else []
    htf_klines = htf_res if isinstance(htf_res, list) else []
    orderbook = ob_res if isinstance(ob_res, dict) else None

    zone_data = compute_trading_zone(
        klines=primary_klines,
        lookback=lookback,
        sensitivity=sensitivity,
        atr_multiplier=atr_multiplier,
        include_historical=include_historical,
        orderbook=orderbook,
    )

    mtf_data = None
    if zone_data and resolved_htf and htf_klines:
        mtf_data = evaluate_mtf_trading_zone(
            ltf_result=zone_data,
            htf_klines=htf_klines,
            htf_timeframe=resolved_htf,
            lookback=lookback,
            sensitivity=sensitivity,
            atr_multiplier=atr_multiplier,
        )

    return {
        "data": zone_data,
        "mtf": mtf_data,
        "meta": {
            "symbol": norm_sym,
            "exchange": exchange_id,
            "timeframe": tf,
            "mtf_timeframe": resolved_htf,
            "lookback": lookback,
            "sensitivity": sensitivity,
            "atr_multiplier": atr_multiplier,
            "orderbook_used": bool(orderbook and (orderbook.get("bids") or orderbook.get("asks"))),
        },
    }
