"""
Modular Institutional Volatility Regime Classifier, Yang-Zhang Expected Move Cone,
Hurst Exponent, and ADR Exhaustion Engine (Module #3).

Zero extra Exness REST calls: computes deterministically in O(N) over cached OHLC candles.
Provides:
  1. Yang-Zhang Realized Volatility (captures overnight gaps + open-to-close + Rogers-Satchell intrabar range)
  2. Volatility Regime Percentile (LOW_COMPRESSION / NORMAL / EXPANDING / EXTREME_SHOCK)
  3. Rolling Hurst Exponent (H) & Variance Ratio (TRENDING / MEAN_REVERTING / RANDOM_CHOP)
  4. Forward-Projected ±1σ & ±2σ Expected Move Probability Cone (`horizon_bars` steps ahead of live candle)
  5. ADR (Average Daily Range) Exhaustion Gauge + Today's Dynamic ADR High/Low Target Rails
  6. Automated Bot Confirmation Gate (`evaluate_regime_bot_confirmation`) for ForexBotLab
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.forex.services.base_broker import (
    ForexCandle,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)
from app.forex.services.footprint_engine import get_timeframe_seconds


def _safe_log_ratio(num: float, den: float) -> float:
    if num <= 0 or den <= 0:
        return 0.0
    return math.log(num / den)


def _yang_zhang_bar_sigma(window: List[ForexCandle], tf_sec: int = 900) -> float:
    """
    Compute Yang-Zhang (2000) per-bar log-volatility estimator over `window` (len >= 3).
    Skips weekend/holiday closure jumps (`dt > 3 * tf_sec`) on intraday bars so Monday
    open gaps never distort intraday volatility cones by 5x.
    """
    n = len(window) - 1
    if n < 2:
        return 0.0

    o_rets: List[float] = []
    c_rets: List[float] = []
    rs_terms: List[float] = []
    gap_threshold = max(tf_sec * 3, 14400) if tf_sec < 86400 else 0

    for i in range(1, len(window)):
        prev = window[i - 1]
        cur = window[i]
        is_market_closure_gap = gap_threshold > 0 and (cur.time - prev.time) > gap_threshold
        o_r = 0.0 if is_market_closure_gap else _safe_log_ratio(cur.open, prev.close)
        c_r = _safe_log_ratio(cur.close, cur.open)
        u = _safe_log_ratio(cur.high, cur.open)
        d = _safe_log_ratio(cur.low, cur.open)
        rs = u * (u - c_r) + d * (d - c_r)

        o_rets.append(o_r)
        c_rets.append(c_r)
        rs_terms.append(max(0.0, rs))

    mean_o = sum(o_rets) / n
    mean_c = sum(c_rets) / n
    denom = max(1, n - 1)
    var_o = sum((x - mean_o) ** 2 for x in o_rets) / denom
    var_c = sum((x - mean_c) ** 2 for x in c_rets) / denom
    var_rs = sum(rs_terms) / n

    k = 0.34 / (1.34 + (n + 1.0) / max(1.0, n - 1.0))
    yz_var = max(0.0, var_o + k * var_c + (1.0 - k) * var_rs)
    return math.sqrt(yz_var)


def _estimate_hurst_and_vr(closes: List[float]) -> Tuple[float, float]:
    """
    Estimate Rolling Hurst Exponent (H) via multi-lag log-return variance scaling
    and Lo-MacKinlay Variance Ratio VR(4).
    - H > 0.56: Persistent Trending
    - H < 0.44: Anti-persistent Mean-Reverting
    - H ~ 0.50: Random Walk / Chop
    """
    if len(closes) < 24:
        return 0.50, 1.0

    log_px = [math.log(c) for c in closes if c > 0]
    if len(log_px) < 24:
        return 0.50, 1.0

    # Fibonacci multi-scale lags prevent period-2 aliasing on oscillating markets
    lags = [1, 2, 3, 5, 8, 13]
    xs: List[float] = []
    ys: List[float] = []
    var_by_lag: Dict[int, float] = {}

    for lag in lags:
        if len(log_px) <= lag + 4:
            continue
        diffs = [log_px[i] - log_px[i - lag] for i in range(lag, len(log_px))]
        # Mean-Squared Displacement E[(X_{t+tau} - X_t)^2] ~ tau^(2H) captures both drift persistence and autocorrelation
        msd = sum(x * x for x in diffs) / len(diffs)
        if msd > 1e-18:
            var_by_lag[lag] = msd
            xs.append(math.log(float(lag)))
            ys.append(math.log(msd))

    vr_4 = 1.0
    if 1 in var_by_lag and 5 in var_by_lag and var_by_lag[1] > 0:
        vr_4 = var_by_lag[5] / (5.0 * var_by_lag[1])

    if len(xs) < 3:
        return 0.50, round(vr_4, 2)

    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = sum((x - mx) ** 2 for x in xs)
    slope = (num / den) if den > 1e-12 else 1.0
    hurst = max(0.15, min(0.85, slope / 2.0))
    return round(hurst, 3), round(vr_4, 2)


def _compute_adr_metrics(
    candles: List[ForexCandle],
    pip_size: float,
    decimals: int,
    tf_sec: int = 900,
) -> Dict[str, Any]:
    """
    Aggregate loaded bars by UTC day to compute Average Daily Range (ADR),
    today's current range, ADR exhaustion %, and dynamic ADR High/Low targets.
    """
    if not candles or pip_size <= 0 or tf_sec >= 604800:
        return {
            "adr_pips": 0.0,
            "today_range_pips": 0.0,
            "adr_used_pct": 0.0,
            "adr_days_sampled": 0,
            "adr_high_target": 0.0,
            "adr_low_target": 0.0,
            "today_open": 0.0,
            "today_high": 0.0,
            "today_low": 0.0,
            "today_start_time": 0,
        }

    by_day: Dict[str, List[ForexCandle]] = {}
    for c in candles:
        day_key = datetime.fromtimestamp(c.time, tz=timezone.utc).strftime("%Y-%m-%d")
        by_day.setdefault(day_key, []).append(c)

    ordered_days = sorted(by_day.keys())
    today_bars = by_day[ordered_days[-1]]
    today_hi = max(c.high for c in today_bars)
    today_lo = min(c.low for c in today_bars)
    today_open = today_bars[0].open
    today_rng = max(0.0, today_hi - today_lo)
    today_rng_pips = round(today_rng / pip_size, 1)

    # Prior completed days (up to 20 trading days) for ADR baseline
    prior_days = ordered_days[:-1][-20:]
    daily_ranges: List[float] = []
    for dk in prior_days:
        bars = by_day[dk]
        if bars:
            r = max(c.high for c in bars) - min(c.low for c in bars)
            if r > 0:
                daily_ranges.append(r)

    if daily_ranges:
        adr_price = sum(daily_ranges) / len(daily_ranges)
    else:
        adr_price = max(today_rng, pip_size * 25.0)

    adr_pips = round(adr_price / pip_size, 1)
    adr_used_pct = round((today_rng / adr_price) * 100.0, 1) if adr_price > 0 else 0.0
    adr_hi_target = round(today_lo + adr_price, decimals)
    adr_lo_target = round(today_hi - adr_price, decimals)

    return {
        "adr_pips": adr_pips,
        "today_range_pips": today_rng_pips,
        "adr_used_pct": min(250.0, adr_used_pct),
        "adr_days_sampled": len(daily_ranges),
        "adr_high_target": adr_hi_target,
        "adr_low_target": adr_lo_target,
        "today_open": round(today_open, decimals),
        "today_high": round(today_hi, decimals),
        "today_low": round(today_lo, decimals),
        "today_start_time": today_bars[0].time,
    }


def build_regime_cone_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    horizon_bars: int = 16,
    lookback_bars: int = 80,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build Volatility Regime Classifier + Yang-Zhang Forward Expected Move Cone + ADR Exhaustion payload.
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)
    horizon = max(4, min(int(horizon_bars or 16), 48))
    lookback = max(24, min(int(lookback_bars or 80), 200))

    if not candles or len(candles) < 8:
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "decimals": decimals,
            "pip_size": pip_size,
            "horizon_bars": horizon,
            "is_simulated": is_simulated,
            "cone_points": [],
            "summary": {
                "regime": "RANDOM_CHOP",
                "hurst_exponent": 0.50,
                "variance_ratio": 1.0,
                "yz_bar_vol_pct": 0.0,
                "yz_annualized_vol_pct": 0.0,
                "vol_percentile": 50.0,
                "vol_regime": "NORMAL",
                "expected_move_1s_pips": 0.0,
                "expected_move_2s_pips": 0.0,
                "anchor_price": 0.0,
                "anchor_time": 0,
                "adr_pips": 0.0,
                "today_range_pips": 0.0,
                "adr_used_pct": 0.0,
                "adr_days_sampled": 0,
                "adr_high_target": 0.0,
                "adr_low_target": 0.0,
                "today_start_time": 0,
                "recommended_playbook": "WAIT / OBSERVE",
            },
        }

    sorted_candles = sorted(candles, key=lambda c: c.time)
    last_bar = sorted_candles[-1]
    anchor_px = last_bar.close
    anchor_time = last_bar.time

    # 1. Current Yang-Zhang per-bar volatility (24-bar recent window)
    yz_win = min(24, max(6, len(sorted_candles) - 1))
    cur_sigma = _yang_zhang_bar_sigma(sorted_candles[-(yz_win + 1) :], tf_sec=tf_sec)
    if cur_sigma <= 0 and anchor_px > 0:
        avg_rng = sum(c.high - c.low for c in sorted_candles[-yz_win:]) / yz_win
        cur_sigma = max(1e-6, (avg_rng / anchor_px) * 0.6)

    # Historical rolling Yang-Zhang distribution to compute Vol Percentile
    hist_sigmas: List[float] = []
    step_stride = max(1, (len(sorted_candles) - yz_win - 1) // 40)
    for end_i in range(yz_win + 1, len(sorted_candles) + 1, step_stride):
        s_val = _yang_zhang_bar_sigma(sorted_candles[end_i - yz_win - 1 : end_i], tf_sec=tf_sec)
        if s_val > 0:
            hist_sigmas.append(s_val)
    if hist_sigmas:
        below_cnt = sum(1 for v in hist_sigmas if v <= cur_sigma)
        vol_pct = round((below_cnt / len(hist_sigmas)) * 100.0, 1)
    else:
        vol_pct = 50.0

    if vol_pct <= 20.0:
        vol_regime = "COMPRESSION"
    elif vol_pct >= 88.0:
        vol_regime = "EXTREME_SHOCK"
    elif vol_pct >= 70.0:
        vol_regime = "EXPANDING"
    else:
        vol_regime = "NORMAL"

    # Annualize assuming ~252 FX trading days/year (~252 * 86400 seconds of active FX market)
    bars_per_year = max(1.0, (252.0 * 86400.0) / max(60, tf_sec))
    annualized_vol_pct = round(cur_sigma * math.sqrt(bars_per_year) * 100.0, 1)

    # 2. Rolling Hurst Exponent (H) & Variance Ratio
    closes = [c.close for c in sorted_candles[-lookback:]]
    hurst, vr_4 = _estimate_hurst_and_vr(closes)
    if hurst >= 0.56:
        regime = "TRENDING"
        playbook = "BREAKOUT / MOMENTUM"
    elif hurst <= 0.44:
        regime = "MEAN_REVERTING"
        playbook = "VWAP FADE / REVERSAL"
    else:
        regime = "RANDOM_CHOP"
        playbook = "SELECTIVE / REDUCE SIZE"

    if vol_regime == "COMPRESSION":
        playbook = f"SQUEEZE WATCH · {playbook}"
    elif vol_regime == "EXTREME_SHOCK":
        playbook = "HIGH VOL SHOCK · WIDEN SL"

    # 3. Forward Expected Move Cone (±1σ and ±2σ across `horizon` steps ahead)
    cone_points: List[Dict[str, Any]] = []
    for step in range(0, horizon + 1):
        root_t = math.sqrt(float(step))
        u1 = anchor_px * math.exp(cur_sigma * root_t)
        l1 = anchor_px * math.exp(-cur_sigma * root_t)
        u2 = anchor_px * math.exp(2.0 * cur_sigma * root_t)
        l2 = anchor_px * math.exp(-2.0 * cur_sigma * root_t)
        cone_points.append({
            "step": step,
            "time": anchor_time + step * tf_sec,
            "mid": round(anchor_px, decimals),
            "upper_1": round(u1, decimals),
            "lower_1": round(l1, decimals),
            "upper_2": round(u2, decimals),
            "lower_2": round(l2, decimals),
        })

    tip = cone_points[-1]
    exp_1s_pips = round((tip["upper_1"] - anchor_px) / pip_size, 1) if pip_size > 0 else 0.0
    exp_2s_pips = round((tip["upper_2"] - anchor_px) / pip_size, 1) if pip_size > 0 else 0.0

    # 4. ADR Exhaustion Metrics
    adr = _compute_adr_metrics(sorted_candles, pip_size, decimals, tf_sec=tf_sec)

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "decimals": decimals,
        "pip_size": pip_size,
        "horizon_bars": horizon,
        "is_simulated": is_simulated,
        "cone_points": cone_points,
        "summary": {
            "regime": regime,
            "hurst_exponent": hurst,
            "variance_ratio": vr_4,
            "yz_bar_vol_pct": round(cur_sigma * 100.0, 4),
            "yz_annualized_vol_pct": annualized_vol_pct,
            "vol_percentile": vol_pct,
            "vol_regime": vol_regime,
            "expected_move_1s_pips": exp_1s_pips,
            "expected_move_2s_pips": exp_2s_pips,
            "anchor_price": round(anchor_px, decimals),
            "anchor_time": anchor_time,
            "adr_pips": adr["adr_pips"],
            "today_range_pips": adr["today_range_pips"],
            "adr_used_pct": adr["adr_used_pct"],
            "adr_days_sampled": adr["adr_days_sampled"],
            "adr_high_target": adr["adr_high_target"],
            "adr_low_target": adr["adr_low_target"],
            "today_start_time": adr["today_start_time"],
            "recommended_playbook": playbook,
        },
    }


def evaluate_regime_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    strategy: str,
    candles: List[ForexCandle],
    regime_mode: str = "auto",
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate (Module #3) for ForexBotLab:
    Matches automated strategy execution against Hurst Market Regime, Yang-Zhang Vol Shock,
    and ADR Exhaustion.
    Modes:
      - 'auto': breakout/trend strategies require H >= 0.50 & ADR < 105%; reversion/grid require H <= 0.50
      - 'trend_only': requires TRENDING (H >= 0.55)
      - 'mean_revert_only': requires MEAN_REVERTING (H <= 0.45)
      - 'avoid_chop': blocks RANDOM_CHOP (0.46 <= H <= 0.54) and EXTREME_SHOCK vol
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    snap = build_regime_cone_snapshot(
        broker=broker,
        symbol=symbol,
        timeframe=timeframe,
        candles=candles[-160:] if len(candles) > 160 else candles,
        horizon_bars=12,
    )
    s = snap["summary"]
    h = float(s["hurst_exponent"])
    regime = str(s["regime"])
    vol_regime = str(s["vol_regime"])
    adr_used = float(s["adr_used_pct"])
    adr_days = int(s["adr_days_sampled"])
    mode = str(regime_mode or "auto").strip().lower()
    strat_l = str(strategy or "").lower()

    metrics = {
        "regime": regime,
        "hurst": h,
        "vol_regime": vol_regime,
        "adr_used_pct": adr_used,
        "mode": mode,
    }

    if mode == "trend_only" and h < 0.55:
        return False, f"Regime Gate (Trend-Only) blocked {norm_sig.upper()} (H={h:.2f} < 0.55, {regime})", metrics

    if mode == "mean_revert_only" and h > 0.45:
        return False, f"Regime Gate (Mean-Revert) blocked {norm_sig.upper()} (H={h:.2f} > 0.45, {regime})", metrics

    if mode == "avoid_chop":
        if 0.46 <= h <= 0.54:
            return False, f"Regime Gate (Avoid Chop) blocked {norm_sig.upper()} (H={h:.2f}, RANDOM_CHOP)", metrics
        if vol_regime == "EXTREME_SHOCK":
            return False, f"Regime Gate blocked {norm_sig.upper()} during EXTREME_SHOCK volatility", metrics

    if mode == "auto":
        is_reversion_strat = any(k in strat_l for k in ("reversion", "grid", "fade", "mean"))
        is_breakout_strat = any(k in strat_l for k in ("breakout", "london", "smc", "momentum", "trend"))
        if is_reversion_strat and h >= 0.58:
            return False, f"Regime Gate blocked reversion {norm_sig.upper()} in strong TREND (H={h:.2f})", metrics
        if is_breakout_strat and h <= 0.42:
            return False, f"Regime Gate blocked breakout {norm_sig.upper()} in MEAN_REVERTING chop (H={h:.2f})", metrics
        if is_breakout_strat and adr_days >= 1 and adr_used >= 105.0:
            return False, f"Regime Gate blocked breakout {norm_sig.upper()} — ADR exhausted ({adr_used:.0f}%)", metrics

    return (
        True,
        f"Regime Gate confirmed {norm_sig.upper()} ({regime}, H={h:.2f}, Vol={vol_regime}, ADR={adr_used:.0f}%)",
        metrics,
    )
