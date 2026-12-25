"""
Unified Institutional Auto Trading Zone & Breakout/Breakdown Engine
===================================================================
Single Python source of truth shared by:
  1. `/api/v1/advanced-metrics/trading-zone` (Server-side API with Redis cache, Pro gating, MTF & L2 Boost)
  2. `TradingZoneTracker` (WallHunter Spot & Futures 24/7 Live Trading Bots & Background Alerts)

Mathematical parity with `frontend/src/utils/tradingZonePro.ts`:
  - Anchored adaptive consolidation window search (preserving parent zone across breakouts)
  - Body-anchored quantile + swing pivot clustering + OHLCV Volume Profile (VAH / POC / VAL + bins)
  - Volatility Squeeze / Coiling detection (BB vs KC + ATR contraction)
  - ATR-buffered Breakout & Breakdown Trigger Zones + Measured Move TP1 / TP2 projections
  - Confirm-on-close mode (prevents premature unclosed-bar breakouts and intra-bar whipsaws)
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
    "45m": "4h",
    "1h": "4h",
    "2h": "1d",
    "4h": "1d",
    "6h": "1d",
    "12h": "1d",
    "1d": "1w",
}

_TF_SECONDS: Dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "15s": 15,
    "30s": 30,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "45m": 2700,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "6h": 21600,
    "12h": 43200,
    "1d": 86400,
    "1w": 604800,
    "1M": 2592000,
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


def _rel_eps(ref: float) -> float:
    return max(1e-12, abs(ref) * 1e-9)


def _tf_to_seconds(tf: str) -> int:
    clean = str(tf or "").strip()
    if clean in _TF_SECONDS:
        return _TF_SECONDS[clean]
    return _TF_SECONDS.get(clean.lower(), 0)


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
    by_time: Dict[int, Dict[str, float]] = {}
    for k in klines:
        if not isinstance(k, dict):
            continue
        try:
            t_raw = float(k.get("time", k.get("timestamp", 0)) or 0)
            if not math.isfinite(t_raw) or t_raw <= 0:
                continue
            t_sec = int(math.floor(t_raw / 1000.0)) if t_raw > 1e10 else int(math.floor(t_raw))
            c = float(k["close"])
            o = float(k.get("open", c))
            h = float(k.get("high", max(o, c)))
            l = float(k.get("low", min(o, c)))
            v = float(k.get("volume", 0) or 0)
            if (
                math.isfinite(o)
                and math.isfinite(h)
                and math.isfinite(l)
                and math.isfinite(c)
                and o > 0
                and l > 0
                and c > 0
                and h >= l
            ):
                # Clamp inverted OHLC so wicks are never negative and body <= bar range
                safe_h = max(h, o, c)
                safe_l = min(l, o, c)
                by_time[t_sec] = {
                    "time": t_sec,
                    "open": o,
                    "high": safe_h,
                    "low": safe_l,
                    "close": c,
                    "volume": v if math.isfinite(v) and v > 0 else 0.0,
                }
        except (TypeError, ValueError, KeyError):
            continue
    return [by_time[t] for t in sorted(by_time.keys())]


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
) -> Tuple[float, float, float, List[float]]:
    span = high_bound - low_bound
    if not math.isfinite(span) or span <= 0 or not bars:
        mid = (high_bound + low_bound) / 2.0
        return mid, high_bound, low_bound, []

    step = span / bins
    profile = [0.0] * bins
    total_vol = 0.0
    has_any_volume = any(c["volume"] > 0 for c in bars)

    for c in bars:
        if c["high"] < low_bound or c["low"] > high_bound:
            continue
        raw_vol = c["volume"] if has_any_volume else 1.0
        if raw_vol <= 0:
            continue
        lo = _clamp(c["low"], low_bound, high_bound)
        hi = _clamp(c["high"], low_bound, high_bound)
        c_span = c["high"] - c["low"]
        overlap_frac = _clamp((hi - lo) / c_span, 0.0, 1.0) if c_span > _rel_eps(c["close"]) else 1.0
        eff_vol = raw_vol * overlap_frac
        if eff_vol <= 0:
            continue
        sb = int(_clamp(math.floor((lo - low_bound) / step), 0, bins - 1))
        eb = int(_clamp(math.floor((hi - low_bound) / step), 0, bins - 1))
        per_bin = eff_vol / max(1, eb - sb + 1)
        for b in range(sb, eb + 1):
            profile[b] += per_bin
        total_vol += eff_vol

    if total_vol <= 0:
        mid = (high_bound + low_bound) / 2.0
        return mid, high_bound, low_bound, []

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

    max_bin_vol = profile[poc_bin] if profile[poc_bin] > 0 else 1.0
    bins_normalized = [round(_clamp(v / max_bin_vol, 0.0, 1.0), 3) for v in profile]

    poc = low_bound + (poc_bin + 0.5) * step
    vah = low_bound + (hi_bin + 1) * step
    val = low_bound + lo_bin * step
    return poc, vah, val, bins_normalized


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

    eps = _rel_eps(mean)
    bb_half = 2.0 * std_dev
    kc_half = 1.5 * cur_atr
    bb_kc_ratio = bb_half / max(kc_half, eps)

    base_start = max(0, n - 55)
    base_atrs = [a for a in atr_arr[base_start:] if a > 0]
    base_atr = sum(base_atrs) / len(base_atrs) if base_atrs else cur_atr
    atr_ratio = cur_atr / max(base_atr, eps)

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
    if path <= _rel_eps(bars[-1]["close"]):
        return 0.0
    return _clamp(net / path, 0.0, 1.0)


def _evaluate_candidate_box(
    candles: List[Dict[str, float]],
    start_idx: int,
    end_idx: int,
    atr: float,
    atr_mult: float,
    compute_vp: bool = False,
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
    drift_ratio = abs(late_mean - early_mean) / max(range_height, _rel_eps(top))

    atr_span = range_height / atr
    if 1.4 <= atr_span <= 8.5:
        span_fitness = 1.0
    elif atr_span < 1.4:
        span_fitness = _clamp(atr_span / 1.4, 0.2, 1.0)
    else:
        span_fitness = _clamp(1.0 - (atr_span - 8.5) / 10.0, 0.25, 1.0)

    touch_score = _clamp(((min(upper_touches, 5) + min(lower_touches, 5)) / 7.0) * 100.0, 0.0, 100.0)
    balance_bonus = (
        14.0
        if (upper_touches >= 2 and lower_touches >= 2)
        else (6.0 if (upper_touches >= 1 and lower_touches >= 1) else -10.0)
    )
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

    equilibrium = (top + bottom) / 2.0
    width_pct = (range_height / bottom) * 100.0 if bottom > 0 else 0.0
    if compute_vp:
        poc, vah, val, vp_bins = _compute_volume_profile(bars, bottom, top, 24)
    else:
        poc, vah, val, vp_bins = equilibrium, top, bottom, []

    return {
        "start_index": start_idx,
        "end_index": end_idx,
        "start_time": bars[0]["time"],
        "end_time": bars[-1]["time"],
        "duration_bars": length,
        "top": top,
        "bottom": bottom,
        "upper_band_bottom": upper_band_bottom,
        "lower_band_top": lower_band_top,
        "equilibrium": equilibrium,
        "poc": poc,
        "vah": vah,
        "val": val,
        "volume_profile_bins": vp_bins,
        "width_pct": round(width_pct, 3),
        "upper_touches": upper_touches,
        "lower_touches": lower_touches,
        "containment_pct": containment_pct,
        "quality_score": quality_score,
        "resolution": "ACTIVE",
    }


def _attach_volume_profile(box: Dict[str, Any], candles: List[Dict[str, float]]) -> None:
    bars = candles[box["start_index"] : box["end_index"] + 1]
    poc, vah, val, vp_bins = _compute_volume_profile(bars, box["bottom"], box["top"], 24)
    box["poc"] = poc
    box["vah"] = vah
    box["val"] = val
    box["volume_profile_bins"] = vp_bins


def _evaluate_l2_confluence(
    orderbook: Optional[Dict[str, Any]],
    zone: Dict[str, Any],
    breakout_zone: Dict[str, float],
    breakdown_zone: Dict[str, float],
) -> Dict[str, Any]:
    offline = {
        "active": False,
        "bid_wall_usd": 0.0,
        "ask_wall_usd": 0.0,
        "imbalance_pct": 0,
        "bias_label": "OFFLINE",
    }
    if not orderbook or not isinstance(orderbook, dict):
        return offline

    lower_min = breakdown_zone["bottom"]
    lower_max = zone["lower_band_top"]
    upper_min = zone["upper_band_bottom"]
    upper_max = breakout_zone["top"]

    bid_wall_usd = 0.0
    ask_wall_usd = 0.0
    min_bid_px = float("inf")
    max_ask_px = 0.0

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
        if not parsed:
            continue
        px, notional = parsed
        if px < min_bid_px:
            min_bid_px = px
        if lower_min <= px <= lower_max:
            bid_wall_usd += notional

    for row in orderbook.get("asks") or []:
        parsed = _parse(row)
        if not parsed:
            continue
        px, notional = parsed
        if px > max_ask_px:
            max_ask_px = px
        if upper_min <= px <= upper_max:
            ask_wall_usd += notional

    # Track whether raw orderbook depth actually reached each boundary (prevents asymmetric ±100% bias on shallow books)
    bids_cover_lower = min_bid_px <= lower_max
    asks_cover_upper = max_ask_px >= upper_min

    # Fallback to detected walls array whenever either side lacked raw book depth
    walls = orderbook.get("walls") or []
    if walls and (bid_wall_usd <= 0 or ask_wall_usd <= 0):
        wall_bid = 0.0
        wall_ask = 0.0
        for w in walls:
            parsed = _parse(w)
            if not parsed:
                continue
            w_type = str(w.get("type", "") if isinstance(w, dict) else "").lower()
            if w_type in ("buy", "bid") and lower_min <= parsed[0] <= lower_max:
                wall_bid += parsed[1]
            elif w_type in ("sell", "ask") and upper_min <= parsed[0] <= upper_max:
                wall_ask += parsed[1]
        if bid_wall_usd <= 0 and wall_bid > 0:
            bid_wall_usd = wall_bid
            bids_cover_lower = True
        if ask_wall_usd <= 0 and wall_ask > 0:
            ask_wall_usd = wall_ask
            asks_cover_upper = True

    total = bid_wall_usd + ask_wall_usd
    # Guard against dust (<$1) and one-sided shallow orderbook snapshots that don't span both boundaries
    if total < 1.0 or (not bids_cover_lower and not asks_cover_upper):
        return offline
    if (bid_wall_usd <= 0 and not bids_cover_lower) or (ask_wall_usd <= 0 and not asks_cover_upper):
        return offline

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


def _build_candidate_windows(sens: str, lb: int, max_n: int) -> List[int]:
    base_windows = (
        [14, 20, 28, 38, 50]
        if sens == "tight"
        else ([32, 48, 72, 100, 140, 180] if sens == "wide" else [20, 30, 44, 64, 88, 120])
    )
    windows = [w for w in base_windows if w <= lb and w < max_n - 2]
    # Scale dynamically above sensitivity cap when user explicitly sets a larger lookback
    max_cap = min(lb, max_n - 3)
    if windows and max_cap > windows[-1]:
        cur_w = windows[-1]
        while cur_w < max_cap:
            next_w = int(round(cur_w * 1.4))
            if next_w >= max_cap:
                if max_cap - windows[-1] >= 8:
                    windows.append(max_cap)
                break
            windows.append(next_w)
            cur_w = next_w
    if not windows:
        windows = [max(12, min(lb, max_n - 1))]
    return windows


def compute_trading_zone(
    klines: List[Dict[str, Any]],
    lookback: int = 80,
    sensitivity: str = "balanced",
    atr_multiplier: float = 0.45,
    include_historical: bool = False,
    orderbook: Optional[Dict[str, Any]] = None,
    confirm_on_close: bool = True,
    live_force: Optional[Dict[str, Any]] = None,
    sl_cluster_map: Optional[Dict[str, Any]] = None,
    fp_verdict: Optional[Dict[str, Any]] = None,
    enable_spike_hazard: bool = False,
    macro_events: Optional[List[Dict[str, Any]]] = None,
    news_items: Optional[List[Dict[str, Any]]] = None,
    liquidation_pools: Optional[List[Dict[str, Any]]] = None,
    spike_hazard: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Deterministic institutional Auto Trading Zone & Breakout/Breakdown engine.
    Returns structured dict matching TradingZoneResult.
    When `confirm_on_close=True`, zone detection, events, and confirmed state are evaluated on
    completed bars (`candles[:-1]`) while preserving live `current_price` and `live_preview_state`.
    """
    candles = _normalize_klines(klines)
    full_n = len(candles)
    if full_n < 20:
        return None

    use_closed = bool(confirm_on_close) and full_n >= 21
    eval_candles = candles[:-1] if use_closed else candles
    n = len(eval_candles)
    live_bar = candles[-1]
    current_price = live_bar["close"]

    sens = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
    lb = int(_clamp(int(lookback or 80), 20, min(500, n)))
    atr_mult = _clamp(float(atr_multiplier or 0.45), 0.15, 2.0)

    atr_arr = _compute_rma_atr(eval_candles, 14)
    cur_atr = atr_arr[-1]
    if not math.isfinite(cur_atr) or cur_atr <= 0:
        return None

    windows = _build_candidate_windows(sens, lb, n)
    max_offset = min(16, max(4, n - 18))

    best_box: Optional[Dict[str, Any]] = None
    best_score = -1e9
    best_box_end_idx = n - 1
    eval_last_close = eval_candles[-1]["close"]

    for offset in range(0, max_offset + 1):
        end_idx = n - 1 - offset
        if end_idx < 14:
            continue
        local_atr = atr_arr[end_idx] or cur_atr

        for win in windows:
            start_idx = end_idx - win + 1
            if start_idx < 0:
                continue
            cand = _evaluate_candidate_box(eval_candles, start_idx, end_idx, local_atr, atr_mult, compute_vp=False)
            if not cand:
                continue

            offset_adj = 0.0
            if offset > 0:
                post_slice = eval_candles[end_idx + 1 :]
                box_h = cand["top"] - cand["bottom"]
                eq = cand["equilibrium"]
                break_tol = local_atr * max(0.16, atr_mult * 0.42)
                first_post = post_slice[0]
                # True parent box: the very first bar after end_idx initiated the break/sweep
                first_broke_up = first_post["close"] > cand["top"] or first_post["high"] >= cand["top"] + break_tol
                first_broke_down = first_post["close"] < cand["bottom"] or first_post["low"] <= cand["bottom"] - break_tol
                closed_above = any(b["close"] > cand["top"] + break_tol for b in post_slice)
                closed_below = any(b["close"] < cand["bottom"] - break_tol for b in post_slice)
                last_outside_up = eval_last_close > cand["top"] + break_tol * 0.5
                last_outside_down = eval_last_close < cand["bottom"] - break_tol * 0.5
                # Verify breakout hasn't fully invalidated back through equilibrium
                still_valid_up = first_broke_up and closed_above and last_outside_up and not any(b["close"] < eq for b in post_slice)
                still_valid_down = first_broke_down and closed_below and last_outside_down and not any(b["close"] > eq for b in post_slice)
                # Allow 1-2 bar fresh liquidity sweep fakeouts to preserve parent box
                fresh_sweep = offset <= 2 and (
                    (first_broke_up and any(b["high"] >= cand["top"] + break_tol for b in post_slice))
                    or (first_broke_down and any(b["low"] <= cand["bottom"] - break_tol for b in post_slice))
                )
                dist = (
                    eval_last_close - cand["top"]
                    if eval_last_close > cand["top"]
                    else (cand["bottom"] - eval_last_close if eval_last_close < cand["bottom"] else 0.0)
                )

                if offset > 4:
                    # Beyond 4 bars, ONLY preserve a pre-breakout box if a clean closed breakout is actively holding
                    if (still_valid_up or still_valid_down) and dist <= box_h * 2.2:
                        offset_adj = 4.0 - offset * 0.15
                    else:
                        continue
                elif (still_valid_up or still_valid_down) and dist <= box_h * 2.2:
                    offset_adj = 4.5 - offset * 0.25
                elif fresh_sweep and dist <= box_h * 1.5:
                    offset_adj = 2.0 - offset * 0.5
                else:
                    offset_adj = -12.0 - offset * 2.0

            total_score = cand["quality_score"] + offset_adj
            if total_score > best_score:
                best_score = total_score
                best_box = cand
                best_box_end_idx = end_idx

    if best_box is None:
        fallback_win = min(lb, max(16, n - 1))
        start_idx = max(0, n - fallback_win)
        bars = eval_candles[start_idx:]
        top = max(c["high"] for c in bars)
        bottom = min(c["low"] for c in bars)
        if top <= bottom:
            return None
        h = top - bottom
        bt = _clamp(cur_atr * atr_mult * 0.65, h * 0.04, h * 0.22)
        best_box = {
            "start_index": start_idx,
            "end_index": n - 1,
            "start_time": bars[0]["time"],
            "end_time": bars[-1]["time"],
            "duration_bars": len(bars),
            "top": top,
            "bottom": bottom,
            "upper_band_bottom": top - bt,
            "lower_band_top": bottom + bt,
            "equilibrium": (top + bottom) / 2.0,
            "poc": (top + bottom) / 2.0,
            "vah": top,
            "val": bottom,
            "volume_profile_bins": [],
            "width_pct": round((h / bottom) * 100.0, 3) if bottom > 0 else 0.0,
            "upper_touches": 1,
            "lower_touches": 1,
            "containment_pct": 80,
            "quality_score": 45,
            "resolution": "ACTIVE",
        }
        best_box_end_idx = n - 1

    # Compute Volume Profile ONCE on the winning parent consolidation box
    _attach_volume_profile(best_box, eval_candles)

    active_zone = dict(best_box)
    active_zone["end_index"] = full_n - 1
    active_zone["end_time"] = live_bar["time"]
    active_zone["duration_bars"] = full_n - active_zone["start_index"]

    range_height = max(active_zone["top"] - active_zone["bottom"], cur_atr * 0.5)
    corridor_depth = max(cur_atr * atr_mult * 1.35, range_height * 0.16)
    trigger_offset = cur_atr * max(0.16, atr_mult * 0.42)

    breakout_zone = {
        "bottom": active_zone["top"],
        "top": active_zone["top"] + corridor_depth,
        "trigger_price": active_zone["top"] + trigger_offset,
    }
    breakdown_zone = {
        "top": active_zone["bottom"],
        "bottom": max(0.0, active_zone["bottom"] - corridor_depth),
        "trigger_price": max(0.0, active_zone["bottom"] - trigger_offset),
    }

    # Measured move targets (guaranteed ahead of trigger entry with honest R:R)
    brk_entry = breakout_zone["trigger_price"]
    brk_invalid = min(active_zone["poc"], active_zone["equilibrium"])
    brk_risk = max(brk_entry - brk_invalid, cur_atr * 0.5)
    brk_tp1 = max(active_zone["top"] + range_height * 0.618, brk_entry + brk_risk * 0.75)
    brk_tp2 = max(active_zone["top"] + range_height * 1.0, brk_tp1 + brk_risk * 0.5)
    breakout_targets = {
        "tp1": brk_tp1,
        "tp2": brk_tp2,
        "invalidation": brk_invalid,
        "rr_tp1": round(max(0.0, (brk_tp1 - brk_entry) / brk_risk), 2),
        "rr_tp2": round(max(0.0, (brk_tp2 - brk_entry) / brk_risk), 2),
    }

    bkd_entry = breakdown_zone["trigger_price"]
    bkd_invalid = max(active_zone["poc"], active_zone["equilibrium"])
    bkd_risk = max(bkd_invalid - bkd_entry, cur_atr * 0.5)
    bkd_tp1 = max(0.0, min(active_zone["bottom"] - range_height * 0.618, bkd_entry - bkd_risk * 0.75))
    bkd_tp2 = max(0.0, min(active_zone["bottom"] - range_height * 1.0, bkd_tp1 - bkd_risk * 0.5))
    breakdown_targets = {
        "tp1": bkd_tp1,
        "tp2": bkd_tp2,
        "invalidation": bkd_invalid,
        "rr_tp1": round(max(0.0, (bkd_entry - bkd_tp1) / bkd_risk), 2),
        "rr_tp2": round(max(0.0, (bkd_entry - bkd_tp2) / bkd_risk), 2),
    }

    squeeze_score, is_squeezing = _compute_squeeze_metrics(eval_candles, atr_arr)
    efficiency_ratio = _compute_efficiency_ratio(eval_candles[active_zone["start_index"] :])

    vol_slice = [c["volume"] for c in eval_candles[max(0, n - 21) : n - 1] if c["volume"] > 0]
    avg_vol = sum(vol_slice) / len(vol_slice) if vol_slice else 0.0
    last_bar = eval_candles[-1]
    prev_bar = eval_candles[-2]
    volume_ratio = (last_bar["volume"] / avg_vol) if (avg_vol > 0 and last_bar["volume"] > 0) else 1.0

    l2_conf = _evaluate_l2_confluence(orderbook, active_zone, breakout_zone, breakdown_zone)

    events: List[Dict[str, Any]] = []
    scan_start = max(active_zone["start_index"] + 4, n - min(n - active_zone["start_index"], 40))

    for i in range(scan_start, n):
        bar = eval_candles[i]
        prev = eval_candles[i - 1] if i > 0 else None
        bar_eps = _rel_eps(bar["close"])
        bar_range = max(bar["high"] - bar["low"], bar_eps)
        body_size = abs(bar["close"] - bar["open"])
        upper_wick = max(0.0, bar["high"] - max(bar["open"], bar["close"]))
        lower_wick = max(0.0, min(bar["open"], bar["close"]) - bar["low"])
        bar_atr = max(atr_arr[i] if atr_arr[i] > 0 else cur_atr, bar_eps)
        is_current_eval_bar = i == n - 1

        # Bar-local preceding 20-bar volume average (zero lookahead)
        loc_vols = [c["volume"] for c in eval_candles[max(0, i - 20) : i] if c["volume"] > 0]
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
                    "price": trap_price,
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
                    "price": trap_price,
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BEAR TRAP",
                    "reason": "Liquidity sweep below breakdown zone reclaimed back inside range",
                }
            )
        elif is_breakout:
            body_dom = body_size / bar_range
            ext_atr = _clamp((bar["close"] - active_zone["top"]) / bar_atr, 0.0, 2.0)
            vol_score = _clamp((bar_vr / 1.8) * 100.0, 15.0, 100.0)
            # Only apply live L2 and live squeeze to the latest bar (avoid historical lookahead)
            l2_boost = (
                _clamp(50.0 + l2_conf["imbalance_pct"] * 0.5, 0.0, 100.0)
                if (is_current_eval_bar and l2_conf["active"])
                else vol_score
            )
            sqz_bonus = 8.0 if (is_current_eval_bar and is_squeezing) else 0.0
            conf = int(
                round(
                    _clamp(
                        (ext_atr / 1.2) * 28.0
                        + body_dom * 26.0
                        + vol_score * 0.28
                        + l2_boost * 0.18
                        + sqz_bonus,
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
                    "price": bar["close"],
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BRK ▲",
                    "reason": f"Confirmed close above breakout trigger ({bar_vr:.1f}x vol)",
                }
            )
        elif is_breakdown:
            body_dom = body_size / bar_range
            ext_atr = _clamp((active_zone["bottom"] - bar["close"]) / bar_atr, 0.0, 2.0)
            vol_score = _clamp((bar_vr / 1.8) * 100.0, 15.0, 100.0)
            l2_boost = (
                _clamp(50.0 - l2_conf["imbalance_pct"] * 0.5, 0.0, 100.0)
                if (is_current_eval_bar and l2_conf["active"])
                else vol_score
            )
            sqz_bonus = 8.0 if (is_current_eval_bar and is_squeezing) else 0.0
            conf = int(
                round(
                    _clamp(
                        (ext_atr / 1.2) * 28.0
                        + body_dom * 26.0
                        + vol_score * 0.28
                        + l2_boost * 0.18
                        + sqz_bonus,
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
                    "price": bar["close"],
                    "confidence": conf,
                    "volume_ratio": round(bar_vr, 2),
                    "label": "BKD ▼",
                    "reason": f"Confirmed close below breakdown trigger ({bar_vr:.1f}x vol)",
                }
            )

    eval_price = last_bar["close"]
    price_pos_pct = ((current_price - active_zone["bottom"]) / range_height) * 100.0
    latest_event = events[-1] if events else None
    event_age = (n - 1 - latest_event["bar_index"]) if latest_event else 999
    is_fresh_event = bool(latest_event and event_age <= 2)
    is_fresh_break_event = bool(
        latest_event and latest_event["kind"] in ("BREAKOUT", "BREAKDOWN") and event_age <= 1
    )
    bars_since_box_end = (n - 1) - best_box_end_idx

    state = "CONSOLIDATING"
    confirmation_score = int(round(active_zone["quality_score"] * 0.7 + squeeze_score * 0.3))
    eval_eps = _rel_eps(eval_price)

    is_far_expanded = (
        eval_price > active_zone["top"] + range_height * 0.72
        or eval_price < active_zone["bottom"] - range_height * 0.72
    )
    # Do not skip BREAKOUT_CONFIRMED / BREAKDOWN_CONFIRMED on a violent fresh breakout candle
    if is_far_expanded and not is_fresh_break_event and bars_since_box_end >= 2:
        state = "TRENDING_EXPANSION"
        confirmation_score = int(round(_clamp(65.0 + min(volume_ratio, 2.5) * 12.0, 50.0, 98.0)))
    elif eval_price > breakout_zone["trigger_price"] or (
        eval_price > active_zone["top"] and prev_bar["close"] > active_zone["top"]
    ):
        state = "BREAKOUT_CONFIRMED"
        body_ratio = abs(last_bar["close"] - last_bar["open"]) / max(last_bar["high"] - last_bar["low"], eval_eps)
        l2_adj = l2_conf["imbalance_pct"] * 0.15 if l2_conf["active"] else 0.0
        confirmation_score = int(
            round(
                _clamp(
                    42.0
                    + _clamp((eval_price - active_zone["top"]) / cur_atr, 0.0, 1.5) * 18.0
                    + _clamp(volume_ratio, 0.5, 2.5) * 12.0
                    + body_ratio * 15.0
                    + l2_adj,
                    35.0,
                    99.0,
                )
            )
        )
    elif eval_price < breakdown_zone["trigger_price"] or (
        eval_price < active_zone["bottom"] and prev_bar["close"] < active_zone["bottom"]
    ):
        state = "BREAKDOWN_CONFIRMED"
        body_ratio = abs(last_bar["close"] - last_bar["open"]) / max(last_bar["high"] - last_bar["low"], eval_eps)
        l2_adj = -l2_conf["imbalance_pct"] * 0.15 if l2_conf["active"] else 0.0
        confirmation_score = int(
            round(
                _clamp(
                    42.0
                    + _clamp((active_zone["bottom"] - eval_price) / cur_atr, 0.0, 1.5) * 18.0
                    + _clamp(volume_ratio, 0.5, 2.5) * 12.0
                    + body_ratio * 15.0
                    + l2_adj,
                    35.0,
                    99.0,
                )
            )
        )
    elif (
        is_fresh_event
        and latest_event
        and latest_event["kind"] == "FAKEOUT_BULL_TRAP"
        and eval_price > active_zone["lower_band_top"]
    ):
        state = "FAKEOUT_BULL_TRAP"
        confirmation_score = latest_event["confidence"]
    elif (
        is_fresh_event
        and latest_event
        and latest_event["kind"] == "FAKEOUT_BEAR_TRAP"
        and eval_price < active_zone["upper_band_bottom"]
    ):
        state = "FAKEOUT_BEAR_TRAP"
        confirmation_score = latest_event["confidence"]
    elif eval_price >= active_zone["upper_band_bottom"]:
        state = "TESTING_UPPER"
        confirmation_score = int(
            round(_clamp(50.0 + squeeze_score * 0.25 + (12.0 if volume_ratio > 1.2 else 0.0), 35.0, 92.0))
        )
    elif eval_price <= active_zone["lower_band_top"]:
        state = "TESTING_LOWER"
        confirmation_score = int(
            round(_clamp(50.0 + squeeze_score * 0.25 + (12.0 if volume_ratio > 1.2 else 0.0), 35.0, 92.0))
        )
    elif is_squeezing:
        state = "COILING"
        confirmation_score = squeeze_score
    elif efficiency_ratio > 0.72 and active_zone["quality_score"] < 42:
        state = "TRENDING_EXPANSION"
        confirmation_score = int(round(efficiency_ratio * 100.0))

    # Optional non-executing live preview when confirm_on_close=True and live bar is testing/breaching trigger
    live_preview_state: Optional[str] = None
    if use_closed:
        if current_price > breakout_zone["trigger_price"]:
            live_preview_state = "BREAKOUT_CONFIRMED"
        elif current_price < breakdown_zone["trigger_price"]:
            live_preview_state = "BREAKDOWN_CONFIRMED"
        elif current_price >= active_zone["upper_band_bottom"]:
            live_preview_state = "TESTING_UPPER"
        elif current_price <= active_zone["lower_band_top"]:
            live_preview_state = "TESTING_LOWER"

    # Directional volume pressure (50/50 split on flat doji; no artificial 1.0 weight when real volume exists)
    pressure_slice = eval_candles[max(active_zone["start_index"], n - 14) :]
    has_pressure_vol = any(bar["volume"] > 0 for bar in pressure_slice)
    up_vol = 0.0
    down_vol = 0.0
    for bar in pressure_slice:
        base_v = bar["volume"] if has_pressure_vol else 1.0
        if base_v <= 0:
            continue
        b_eps = _rel_eps(bar["close"])
        w = base_v * (abs(bar["close"] - bar["open"]) / max(bar["high"] - bar["low"], b_eps) + 0.25)
        if bar["close"] > bar["open"]:
            up_vol += w
        elif bar["close"] < bar["open"]:
            down_vol += w
        else:
            up_vol += w * 0.5
            down_vol += w * 0.5
    vol_pressure = (up_vol / (up_vol + down_vol)) * 100.0 if (up_vol + down_vol) > 0 else 50.0
    pos_score = _clamp(((eval_price - active_zone["bottom"]) / range_height) * 100.0, 0.0, 100.0)
    poc_score = 62.0 if eval_price >= active_zone["poc"] else 38.0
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
        hist_win = max(16, min(48, int(lb * 0.45)))
        cursor_end = active_zone["start_index"] - 3
        while cursor_end >= hist_win + 4 and len(historical_zones) < 3:
            local_atr = atr_arr[cursor_end] or cur_atr
            cand = _evaluate_candidate_box(
                eval_candles, cursor_end - hist_win + 1, cursor_end, local_atr, atr_mult, compute_vp=False
            )
            if cand and cand["quality_score"] >= 46:
                post_hist = eval_candles[cursor_end + 1 : min(n, cursor_end + 8)]
                resolved_up = any(b["close"] > cand["top"] for b in post_hist)
                resolved_down = any(b["close"] < cand["bottom"] for b in post_hist)
                if resolved_up or resolved_down:
                    # Pick whichever boundary broke first
                    res_dir = "BREAKOUT"
                    for b in post_hist:
                        if b["close"] > cand["top"]:
                            res_dir = "BREAKOUT"
                            break
                        if b["close"] < cand["bottom"]:
                            res_dir = "BREAKDOWN"
                            break
                    _attach_volume_profile(cand, eval_candles)
                    cand["resolution"] = res_dir
                    historical_zones.append(cand)
                    cursor_end = cand["start_index"] - 5
                    continue
            cursor_end -= max(8, hist_win // 2)
        historical_zones.reverse()

    result = {
        "state": state,
        "state_label": _STATE_LABELS.get(state, state),
        "current_price": current_price,
        "evaluated_price": eval_price,
        "evaluated_bar_time": last_bar["time"],
        "is_confirmed_on_close": use_closed,
        "live_preview_state": live_preview_state,
        "atr": cur_atr,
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
    if live_force and isinstance(live_force, dict) and live_force.get("source_status") != "OFFLINE":
        from app.services.live_orderflow_force_service import apply_live_force_to_trading_zone
        result = apply_live_force_to_trading_zone(result, live_force)
    if sl_cluster_map and isinstance(sl_cluster_map, dict):
        from app.services.stop_loss_cluster_service import apply_sl_clusters_to_trading_zone
        result = apply_sl_clusters_to_trading_zone(result, sl_cluster_map)
    if fp_verdict and isinstance(fp_verdict, dict) and fp_verdict.get("is_real_cluster"):
        from app.services.footprint_breakout_service import apply_footprint_verdict_to_trading_zone
        result = apply_footprint_verdict_to_trading_zone(result, fp_verdict)
    if spike_hazard and isinstance(spike_hazard, dict):
        from app.services.spike_hazard_service import apply_spike_hazard_to_trading_zone
        result = apply_spike_hazard_to_trading_zone(result, spike_hazard)
    elif enable_spike_hazard:
        from app.services.spike_hazard_service import (
            compute_spike_hazard,
            apply_spike_hazard_to_trading_zone,
        )
        computed_sh = compute_spike_hazard(
            candles=candles,
            current_price=current_price,
            atr=cur_atr,
            squeeze_score=squeeze_score,
            is_squeezing=is_squeezing,
            orderbook=orderbook,
            live_force=result.get("live_orderflow_force"),
            sl_cluster_map=result.get("sl_clusters"),
            liquidation_pools=liquidation_pools,
            macro_events=macro_events,
            news_items=news_items,
        )
        result = apply_spike_hazard_to_trading_zone(result, computed_sh)
    return result


def evaluate_mtf_trading_zone(
    ltf_result: Dict[str, Any],
    htf_klines: List[Dict[str, Any]],
    htf_timeframe: str,
    lookback: int = 80,
    sensitivity: str = "balanced",
    atr_multiplier: float = 0.45,
    confirm_on_close: bool = True,
) -> Optional[Dict[str, Any]]:
    if not htf_klines:
        return None
    cur = float(ltf_result["current_price"])
    # Reconcile HTF last bar high/low/close with live LTF price without mutating caller list
    reconciled_htf = list(htf_klines)
    if reconciled_htf and isinstance(reconciled_htf[-1], dict) and cur > 0:
        last_htf = dict(reconciled_htf[-1])
        try:
            last_htf["high"] = max(float(last_htf.get("high", cur)), cur)
            last_htf["low"] = min(float(last_htf.get("low", cur)), cur)
            last_htf["close"] = cur
            reconciled_htf[-1] = last_htf
        except (TypeError, ValueError):
            pass

    htf = compute_trading_zone(
        klines=reconciled_htf,
        lookback=min(lookback, 120),
        sensitivity=sensitivity,
        atr_multiplier=atr_multiplier,
        include_historical=False,
        confirm_on_close=confirm_on_close,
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
    elif ltf_bull and (htf["state"] in ("BREAKDOWN_CONFIRMED", "FAKEOUT_BULL_TRAP") or htf["bias_direction"] == "bearish"):
        alignment = "HTF_BLOCKED"
        summary = f"{htf_timeframe.upper()} bearish opposition"
    elif ltf_bear and (htf["state"] in ("BREAKOUT_CONFIRMED", "FAKEOUT_BEAR_TRAP") or htf["bias_direction"] == "bullish"):
        alignment = "HTF_BLOCKED"
        summary = f"{htf_timeframe.upper()} bullish opposition"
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
    confirm_on_close: bool = True,
    enable_live_force: bool = True,
    enable_sl_clusters: bool = True,
    enable_footprint_confirm: bool = True,
    enable_spike_hazard: bool = True,
) -> Dict[str, Any]:
    """
    Async orchestrator fetching OHLCV (+ optional HTF OHLCV & L2 Orderbook) and
    computing the Auto Trading Zone & Breakout/Breakdown intelligence payload off the event loop.
    """
    from app.services.market_depth_service import market_depth_service

    norm_sym = str(symbol or "").strip().upper()
    tf = str(timeframe or "15m").strip()
    tf_key = tf if tf == "1M" else tf.lower()
    tf_secs = _tf_to_seconds(tf_key)
    fetch_limit = min(500, max(lookback + 40, 160))

    resolved_htf: Optional[str] = None
    if mtf_timeframe:
        raw_mtf = str(mtf_timeframe).strip()
        clean_mtf = raw_mtf if raw_mtf == "1M" else raw_mtf.lower()
        if clean_mtf == "auto":
            cand_htf = _DEFAULT_HTF_MAP.get(tf_key)
            if cand_htf and cand_htf != tf_key:
                resolved_htf = cand_htf
        elif clean_mtf != tf_key and clean_mtf != "none":
            htf_secs = _tf_to_seconds(clean_mtf)
            if htf_secs == 0 or tf_secs == 0 or htf_secs > tf_secs:
                resolved_htf = clean_mtf

    primary_task = market_depth_service.fetch_ohlcv(
        symbol=norm_sym, exchange_id=exchange_id, timeframe=tf_key, limit=fetch_limit, include_patterns=False
    )
    htf_task = (
        market_depth_service.fetch_ohlcv(
            symbol=norm_sym, exchange_id=exchange_id, timeframe=resolved_htf, limit=240, include_patterns=False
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

    if isinstance(primary_res, Exception):
        logger.warning(f"[TradingZone] Primary OHLCV fetch failed for {exchange_id}:{norm_sym} ({tf_key}): {primary_res}")
    if isinstance(htf_res, Exception):
        logger.warning(f"[TradingZone] HTF OHLCV fetch failed for {exchange_id}:{norm_sym} ({resolved_htf}): {htf_res}")
    if isinstance(ob_res, Exception):
        logger.warning(f"[TradingZone] Orderbook fetch failed for {exchange_id}:{norm_sym}: {ob_res}")

    primary_klines = primary_res if isinstance(primary_res, list) else []
    htf_klines = htf_res if isinstance(htf_res, list) else []
    orderbook = ob_res if isinstance(ob_res, dict) else None

    zone_data = await asyncio.to_thread(
        compute_trading_zone,
        klines=primary_klines,
        lookback=lookback,
        sensitivity=sensitivity,
        atr_multiplier=atr_multiplier,
        include_historical=include_historical,
        orderbook=orderbook,
        confirm_on_close=confirm_on_close,
    )

    mtf_data = None
    if zone_data and resolved_htf and htf_klines:
        mtf_data = await asyncio.to_thread(
            evaluate_mtf_trading_zone,
            ltf_result=zone_data,
            htf_klines=htf_klines,
            htf_timeframe=resolved_htf,
            lookback=lookback,
            sensitivity=sensitivity,
            atr_multiplier=atr_multiplier,
            confirm_on_close=confirm_on_close,
        )

    live_force = None
    if enable_live_force and zone_data and primary_klines:
        try:
            from app.services.live_orderflow_force_service import (
                live_orderflow_force_service,
                apply_live_force_to_trading_zone,
            )

            az = zone_data.get("active_zone") or {}
            live_bar = primary_klines[-1] if isinstance(primary_klines[-1], dict) else {}
            last_close = float(zone_data.get("current_price") or live_bar.get("close") or 0.0)
            htf_bias_val = None
            if isinstance(mtf_data, dict):
                htf_bp = int(mtf_data.get("bias_pct", 50) or 50)
                htf_bias_val = "bullish" if htf_bp >= 56 else ("bearish" if htf_bp <= 44 else "neutral")

            zone_context = {
                "top": float(az.get("top", 0.0) or 0.0),
                "bottom": float(az.get("bottom", 0.0) or 0.0),
                "equilibrium": float(az.get("equilibrium", 0.0) or 0.0),
                "state": zone_data.get("state"),
                "is_squeezing": bool(zone_data.get("is_squeezing", False)),
                "squeeze_score": int(zone_data.get("squeeze_score", 0) or 0),
                "htf_bias": htf_bias_val,
                "candle_open": float(live_bar.get("open", last_close) or last_close),
                "candle_high": float(live_bar.get("high", last_close) or last_close),
                "candle_low": float(live_bar.get("low", last_close) or last_close),
            }
            live_force = await live_orderflow_force_service.compute_for_symbol(
                exchange_id=exchange_id,
                symbol=norm_sym,
                current_price=last_close,
                fallback_orderbook=orderbook,
                atr=float(zone_data.get("atr") or 0.0) or None,
                zone_context=zone_context,
            )
            if live_force and live_force.get("source_status") != "OFFLINE":
                zone_data = apply_live_force_to_trading_zone(zone_data, live_force)
        except Exception as lf_err:
            logger.warning(f"[TradingZone] Live flow force fetch failed for {exchange_id}:{norm_sym}: {lf_err}")

    sl_cluster_map = None
    if enable_sl_clusters and zone_data and primary_klines:
        try:
            from app.services.stop_loss_cluster_service import (
                stop_loss_cluster_service,
                apply_sl_clusters_to_trading_zone,
            )

            sl_cluster_map = await stop_loss_cluster_service.compute_for_symbol(
                exchange_id=exchange_id,
                symbol=norm_sym,
                candles=primary_klines,
                current_price=float(zone_data.get("current_price") or 0.0),
                atr=float(zone_data.get("atr") or 0.0),
                active_zone=zone_data.get("active_zone"),
                live_force=live_force,
            )
            if sl_cluster_map:
                zone_data = apply_sl_clusters_to_trading_zone(zone_data, sl_cluster_map)
        except Exception as sl_err:
            logger.warning(f"[TradingZone] SL cluster fetch failed for {exchange_id}:{norm_sym}: {sl_err}")

    fp_verdict = None
    if enable_footprint_confirm and zone_data:
        try:
            from app.services.footprint_breakout_service import (
                footprint_breakout_service,
                apply_footprint_verdict_to_trading_zone,
            )

            fp_verdict = await footprint_breakout_service.compute_for_symbol(
                exchange_id=exchange_id,
                symbol=norm_sym,
                timeframe=tf_key,
                zone_state=str(zone_data.get("state") or "CONSOLIDATING"),
                active_zone=zone_data.get("active_zone"),
                evaluated_bar_time=zone_data.get("evaluated_bar_time"),
            )
            if fp_verdict and fp_verdict.get("is_real_cluster"):
                zone_data = apply_footprint_verdict_to_trading_zone(zone_data, fp_verdict)
        except Exception as fp_err:
            logger.warning(f"[TradingZone] Footprint X-Ray confirm failed for {exchange_id}:{norm_sym}: {fp_err}")

    spike_hazard_res = None
    if enable_spike_hazard and zone_data and primary_klines:
        try:
            from app.services.spike_hazard_service import (
                spike_hazard_service,
                compute_spike_hazard,
                apply_spike_hazard_to_trading_zone,
            )

            ctx = await spike_hazard_service.fetch_news_macro_context(norm_sym)
            norm_candles = await asyncio.to_thread(_normalize_klines, primary_klines)
            spike_hazard_res = compute_spike_hazard(
                candles=norm_candles,
                current_price=float(zone_data.get("current_price") or 0.0),
                atr=float(zone_data.get("atr") or 0.0),
                squeeze_score=int(zone_data.get("squeeze_score") or 0),
                is_squeezing=bool(zone_data.get("is_squeezing", False)),
                orderbook=orderbook,
                live_force=zone_data.get("live_orderflow_force"),
                sl_cluster_map=zone_data.get("sl_clusters"),
                macro_events=ctx.get("macro_events"),
                news_items=ctx.get("news_items"),
            )
            zone_data = apply_spike_hazard_to_trading_zone(zone_data, spike_hazard_res)
        except Exception as sh_err:
            logger.warning(f"[TradingZone] Spike Hazard Shield failed for {exchange_id}:{norm_sym}: {sh_err}")

    return {
        "data": zone_data,
        "mtf": mtf_data,
        "meta": {
            "symbol": norm_sym,
            "exchange": exchange_id,
            "timeframe": tf_key,
            "mtf_timeframe": resolved_htf,
            "lookback": lookback,
            "sensitivity": sensitivity,
            "atr_multiplier": atr_multiplier,
            "confirm_on_close": confirm_on_close,
            "orderbook_used": bool(orderbook and (orderbook.get("bids") or orderbook.get("asks"))),
            "live_force_used": bool(live_force and live_force.get("source_status") != "OFFLINE"),
            "sl_clusters_used": bool(sl_cluster_map and (sl_cluster_map.get("above_clusters") or sl_cluster_map.get("below_clusters"))),
            "footprint_confirm_used": bool(fp_verdict and fp_verdict.get("is_real_cluster")),
            "spike_hazard_used": bool(spike_hazard_res and spike_hazard_res.get("active")),
        },
    }
