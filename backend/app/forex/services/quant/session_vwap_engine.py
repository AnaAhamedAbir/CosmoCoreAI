"""
Modular Institutional Multi-Session VWAP, Standard Deviation Bands (±1σ / ±2σ),
Initial Balance (IB), and Session Liquidity Sweep Engine for Exness Forex Candles.

Zero extra Exness REST calls: computes deterministically in O(N) over cached OHLCV candles.
Provides:
  - Session-anchored (Asia / London / New York), Daily, or Weekly Tick-VWAP + ±1σ / ±2σ bands
  - Session Killzone windows (Asia 00-07 UTC, London 07-16 UTC, NY 12-21 UTC)
  - Initial Balance (IBH / IBL) first-60m brackets + 1.5x / 2.0x extension targets
  - Previous Day High/Low (PDH / PDL) & Session High/Low Liquidity Rails (UNTAPPED / SWEPT / RECLAIMED)
  - Empirical historical sweep & post-sweep reversal statistics from loaded Exness bars
  - Automated Bot Confirmation Gate (`evaluate_session_vwap_bot_confirmation`)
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

# Primary non-overlapping anchor session buckets (UTC hours)
# Asia: 00:00-07:00, London: 07:00-12:00, NY (incl. London/NY overlap): 12:00-21:00, Rollover: 21:00-24:00
SESSION_LABELS: Dict[str, str] = {
    "asia": "ASIA",
    "london": "LONDON",
    "ny": "NEW YORK",
    "rollover": "SYDNEY / ROLL",
}


def _classify_anchor_session(utc_hour: int) -> str:
    if 0 <= utc_hour < 7:
        return "asia"
    if 7 <= utc_hour < 12:
        return "london"
    if 12 <= utc_hour < 21:
        return "ny"
    return "rollover"


def _anchor_key(dt: datetime, anchor_mode: str) -> Tuple[str, str]:
    """
    Return (unique_anchor_id, display_session_code) for VWAP reset boundaries.
    """
    mode = str(anchor_mode or "session").strip().lower()
    day_str = dt.strftime("%Y-%m-%d")
    sess = _classify_anchor_session(dt.hour)
    if mode == "monthly":
        return f"M:{dt.strftime('%Y-%m')}", sess
    if mode == "weekly":
        iso_year, iso_week, _ = dt.isocalendar()
        return f"W:{iso_year}-{iso_week:02d}", sess
    if mode == "daily":
        return f"D:{day_str}", sess
    # Default: "session" — anchor resets at Asia (00:00), London (07:00), NY (12:00), Rollover (21:00)
    return f"S:{day_str}:{sess}", sess


def _round_px(val: float, decimals: int) -> float:
    return round(float(val), decimals)


def _compute_session_boxes_and_rails(
    candles: List[ForexCandle],
    decimals: int,
    pip_size: float,
    tf_sec: int,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], Dict[str, Any]]:
    """
    Extract:
      1. Session Killzone boxes (Asia 00-07, London 07-16, NY 12-21 UTC)
      2. Initial Balance brackets (first 60m of London & NY sessions)
      3. Liquidity Sweep Rails (Asia H/L, London H/L, NY H/L, PDH/PDL) with UNTAPPED / SWEPT / RECLAIMED state
      4. Empirical historical sweep statistics
    """
    if not candles or tf_sec >= 86400:
        return [], [], [], {
            "sessions_analyzed": 0,
            "asia_high_sweep_pct": 0.0,
            "asia_low_sweep_pct": 0.0,
            "sweep_reversal_pct": 0.0,
        }

    # Group bars by UTC trading day
    bars_by_day: Dict[str, List[Tuple[int, datetime, ForexCandle]]] = {}
    for idx, c in enumerate(candles):
        dt = datetime.fromtimestamp(c.time, tz=timezone.utc)
        day_key = dt.strftime("%Y-%m-%d")
        bars_by_day.setdefault(day_key, []).append((idx, dt, c))

    ordered_days = sorted(bars_by_day.keys())

    session_boxes: List[Dict[str, Any]] = []
    ib_boxes: List[Dict[str, Any]] = []
    candidate_rails: List[Dict[str, Any]] = []

    # Empirical stats counters across completed Asia sessions
    asia_sessions_total = 0
    asia_high_swept_cnt = 0
    asia_low_swept_cnt = 0
    total_sweeps_checked = 0
    sweep_reversals_cnt = 0

    def _scan_sweep(
        level_price: float,
        side: str,  # "high" | "low"
        start_idx: int,
    ) -> Tuple[str, Optional[int], bool]:
        """
        Scan candles[start_idx:] to determine whether a liquidity level was swept,
        and whether price reclaimed/reversed within the next 3 bars (institutional sweep-reclaim).
        """
        n = len(candles)
        if start_idx >= n:
            return "UNTAPPED", None, False

        tol = pip_size * 0.2 if pip_size > 0 else 0.0
        for j in range(start_idx, n):
            bar = candles[j]
            if side == "high" and bar.high > level_price + tol:
                # Check immediate or 3-bar reclaim back below swept high
                end_chk = min(n, j + 4)
                reclaimed = any(candles[k].close < level_price for k in range(j, end_chk))
                return ("RECLAIMED" if reclaimed else "SWEPT"), bar.time, reclaimed
            if side == "low" and bar.low < level_price - tol:
                end_chk = min(n, j + 4)
                reclaimed = any(candles[k].close > level_price for k in range(j, end_chk))
                return ("RECLAIMED" if reclaimed else "SWEPT"), bar.time, reclaimed
        return "UNTAPPED", None, False

    # Session window definitions (UTC hour start inclusive, end exclusive)
    window_defs = [
        ("asia", "ASIA", 0, 7),
        ("london", "LONDON", 7, 16),
        ("ny", "NY", 12, 21),
    ]

    for day_pos, day_key in enumerate(ordered_days):
        day_entries = bars_by_day[day_key]
        if not day_entries:
            continue

        # 1) Previous Day High / Low (only for completed days prior to the latest day)
        if day_pos < len(ordered_days) - 1:
            day_hi = max(c.high for _, _, c in day_entries)
            day_lo = min(c.low for _, _, c in day_entries)
            day_end_idx = day_entries[-1][0]
            day_start_t = day_entries[0][2].time
            day_end_t = day_entries[-1][2].time

            # Keep recent 2 previous days as candidate PDH/PDL rails
            if day_pos >= len(ordered_days) - 3:
                is_prev_day = day_pos == len(ordered_days) - 2
                prefix = "PDH" if is_prev_day else f"{day_key[5:]} H"
                prefix_l = "PDL" if is_prev_day else f"{day_key[5:]} L"

                st_h, sw_h, rec_h = _scan_sweep(day_hi, "high", day_end_idx + 1)
                st_l, sw_l, rec_l = _scan_sweep(day_lo, "low", day_end_idx + 1)
                candidate_rails.append({
                    "id": f"pdh:{day_key}",
                    "label": prefix,
                    "session": "daily",
                    "side": "high",
                    "price": _round_px(day_hi, decimals),
                    "start_time": day_start_t,
                    "end_time": day_end_t,
                    "status": st_h,
                    "swept_time": sw_h,
                    "reclaimed": rec_h,
                    "priority": 100 if is_prev_day else 60,
                })
                candidate_rails.append({
                    "id": f"pdl:{day_key}",
                    "label": prefix_l,
                    "session": "daily",
                    "side": "low",
                    "price": _round_px(day_lo, decimals),
                    "start_time": day_start_t,
                    "end_time": day_end_t,
                    "status": st_l,
                    "swept_time": sw_l,
                    "reclaimed": rec_l,
                    "priority": 100 if is_prev_day else 60,
                })

        # 2) Session Killzone Boxes, Initial Balance & Session H/L Liquidity Rails
        for sess_id, sess_tag, h_start, h_end in window_defs:
            sess_bars = [(idx, dt, c) for idx, dt, c in day_entries if h_start <= dt.hour < h_end]
            if not sess_bars:
                continue

            s_start_t = sess_bars[0][2].time
            s_end_t = sess_bars[-1][2].time
            s_end_idx = sess_bars[-1][0]
            s_hi = max(c.high for _, _, c in sess_bars)
            s_lo = min(c.low for _, _, c in sess_bars)
            s_open = sess_bars[0][2].open
            s_close = sess_bars[-1][2].close
            s_vol = sum(max(float(c.volume or 0.0), 1.0) for _, _, c in sess_bars)
            range_pips = round((s_hi - s_lo) / pip_size, 1) if pip_size > 0 else 0.0

            session_boxes.append({
                "id": f"{sess_id}:{day_key}",
                "day": day_key,
                "session": sess_id,
                "label": sess_tag,
                "start_time": s_start_t,
                "end_time": s_end_t,
                "high": _round_px(s_hi, decimals),
                "low": _round_px(s_lo, decimals),
                "open": _round_px(s_open, decimals),
                "close": _round_px(s_close, decimals),
                "range_pips": range_pips,
                "tick_volume": int(round(s_vol)),
            })

            # Initial Balance (first 60 minutes) for London & NY on <= 30m timeframes
            if sess_id in ("london", "ny") and tf_sec <= 1800:
                ib_cutoff = s_start_t + 3600
                ib_bars = [(idx, dt, c) for idx, dt, c in sess_bars if c.time < ib_cutoff]
                if ib_bars:
                    ib_hi = max(c.high for _, _, c in ib_bars)
                    ib_lo = min(c.low for _, _, c in ib_bars)
                    ib_rng = max(ib_hi - ib_lo, pip_size)
                    ib_mid = (ib_hi + ib_lo) / 2.0
                    # Evaluate latest bar within this session against IB range
                    if s_close > ib_hi:
                        ib_status = "IB_BREAK_UP"
                    elif s_close < ib_lo:
                        ib_status = "IB_BREAK_DOWN"
                    else:
                        ib_status = "INSIDE_IB"

                    ib_boxes.append({
                        "id": f"ib:{sess_id}:{day_key}",
                        "day": day_key,
                        "session": sess_id,
                        "label": f"{sess_tag} IB",
                        "start_time": ib_bars[0][2].time,
                        "ib_end_time": ib_bars[-1][2].time,
                        "session_end_time": s_end_t,
                        "ib_high": _round_px(ib_hi, decimals),
                        "ib_low": _round_px(ib_lo, decimals),
                        "ib_mid": _round_px(ib_mid, decimals),
                        "ext_up_15": _round_px(ib_hi + ib_rng * 0.5, decimals),
                        "ext_dn_15": _round_px(ib_lo - ib_rng * 0.5, decimals),
                        "ext_up_20": _round_px(ib_hi + ib_rng * 1.0, decimals),
                        "ext_dn_20": _round_px(ib_lo - ib_rng * 1.0, decimals),
                        "range_pips": round((ib_hi - ib_lo) / pip_size, 1) if pip_size > 0 else 0.0,
                        "status": ib_status,
                    })

            # Empirical sweep check for completed Asia sessions (swept during later London/NY same day)
            has_later_bars = s_end_idx < len(candles) - 1
            if sess_id == "asia" and has_later_bars:
                asia_sessions_total += 1
                st_ah, sw_ah, rec_ah = _scan_sweep(s_hi, "high", s_end_idx + 1)
                st_al, sw_al, rec_al = _scan_sweep(s_lo, "low", s_end_idx + 1)
                if st_ah != "UNTAPPED":
                    asia_high_swept_cnt += 1
                    total_sweeps_checked += 1
                    if rec_ah:
                        sweep_reversals_cnt += 1
                if st_al != "UNTAPPED":
                    asia_low_swept_cnt += 1
                    total_sweeps_checked += 1
                    if rec_al:
                        sweep_reversals_cnt += 1

            # Add session H/L rails for recent 2 trading days (keep chart crisp & institutional)
            if day_pos >= len(ordered_days) - 2 and sess_id in ("asia", "london", "ny"):
                st_h, sw_h, rec_h = _scan_sweep(s_hi, "high", s_end_idx + 1) if has_later_bars else ("ACTIVE", None, False)
                st_l, sw_l, rec_l = _scan_sweep(s_lo, "low", s_end_idx + 1) if has_later_bars else ("ACTIVE", None, False)
                is_today = day_pos == len(ordered_days) - 1
                base_prio = 90 if is_today else 70
                if sess_id == "asia":
                    base_prio += 8
                elif sess_id == "london":
                    base_prio += 5

                if st_h != "ACTIVE":
                    candidate_rails.append({
                        "id": f"{sess_id}_h:{day_key}",
                        "label": f"{sess_tag} H" if is_today else f"P-{sess_tag} H",
                        "session": sess_id,
                        "side": "high",
                        "price": _round_px(s_hi, decimals),
                        "start_time": s_start_t,
                        "end_time": s_end_t,
                        "status": st_h,
                        "swept_time": sw_h,
                        "reclaimed": rec_h,
                        "priority": base_prio + (15 if st_h == "UNTAPPED" else 0),
                    })
                if st_l != "ACTIVE":
                    candidate_rails.append({
                        "id": f"{sess_id}_l:{day_key}",
                        "label": f"{sess_tag} L" if is_today else f"P-{sess_tag} L",
                        "session": sess_id,
                        "side": "low",
                        "price": _round_px(s_lo, decimals),
                        "start_time": s_start_t,
                        "end_time": s_end_t,
                        "status": st_l,
                        "swept_time": sw_l,
                        "reclaimed": rec_l,
                        "priority": base_prio + (15 if st_l == "UNTAPPED" else 0),
                    })

    # Keep most relevant liquidity rails (prioritize UNTAPPED & recent PDH/PDL/Asia/London, cap at 10)
    candidate_rails.sort(key=lambda r: (r["status"] == "UNTAPPED", r["priority"], r["end_time"]), reverse=True)
    selected_rails: List[Dict[str, Any]] = []
    min_sep = pip_size * 1.5 if pip_size > 0 else 0.0
    for rail in candidate_rails:
        if any(abs(rail["price"] - kept["price"]) <= min_sep and rail["status"] == kept["status"] for kept in selected_rails):
            continue
        rail_clean = {k: v for k, v in rail.items() if k != "priority"}
        selected_rails.append(rail_clean)
        if len(selected_rails) >= 10:
            break
    selected_rails.sort(key=lambda r: r["start_time"])

    stats = {
        "sessions_analyzed": asia_sessions_total,
        "asia_high_sweep_pct": round((asia_high_swept_cnt / asia_sessions_total) * 100.0, 1) if asia_sessions_total > 0 else 0.0,
        "asia_low_sweep_pct": round((asia_low_swept_cnt / asia_sessions_total) * 100.0, 1) if asia_sessions_total > 0 else 0.0,
        "sweep_reversal_pct": round((sweep_reversals_cnt / total_sweeps_checked) * 100.0, 1) if total_sweeps_checked > 0 else 0.0,
    }

    # Cap session boxes to recent 18 and IB boxes to recent 6 for fast Canvas rendering
    return session_boxes[-18:], ib_boxes[-6:], selected_rails, stats


def build_session_vwap_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    anchor_mode: str = "session",
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build institutional Multi-Session VWAP, ±1σ/±2σ Bands, Initial Balance & Liquidity Sweep payload.
    Runs in O(N) over cached Exness OHLCV bars with zero additional broker API calls.
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)
    norm_anchor = str(anchor_mode or "session").strip().lower()
    if norm_anchor not in ("session", "daily", "weekly", "monthly"):
        norm_anchor = "session"

    # Auto-promote anchor on daily/weekly timeframes so bars never degenerate into 1-bar resets
    effective_anchor = norm_anchor
    if tf_sec >= 604800:
        effective_anchor = "monthly"
    elif tf_sec >= 86400 and effective_anchor in ("session", "daily"):
        effective_anchor = "weekly"

    if not candles:
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "anchor_mode": norm_anchor,
            "decimals": decimals,
            "pip_size": pip_size,
            "is_simulated": is_simulated,
            "points": [],
            "session_boxes": [],
            "ib_boxes": [],
            "liquidity_rails": [],
            "summary": {
                "current_session": "UNKNOWN",
                "current_vwap": 0.0,
                "upper_1": 0.0,
                "lower_1": 0.0,
                "upper_2": 0.0,
                "lower_2": 0.0,
                "price_vs_vwap_pips": 0.0,
                "z_score": 0.0,
                "zone_label": "FAIR_VALUE",
                "active_ib_status": "NONE",
                "active_ib_high": 0.0,
                "active_ib_low": 0.0,
                "untapped_rails_count": 0,
                "swept_rails_count": 0,
                "nearest_above_label": None,
                "nearest_above_price": None,
                "nearest_below_label": None,
                "nearest_below_price": None,
                "sessions_analyzed": 0,
                "asia_high_sweep_pct": 0.0,
                "asia_low_sweep_pct": 0.0,
                "sweep_reversal_pct": 0.0,
            },
        }

    # Ensure strictly ascending timestamps
    sorted_candles = sorted(candles, key=lambda c: c.time)

    points: List[Dict[str, Any]] = []
    cur_anchor_id: Optional[str] = None
    cum_w = 0.0
    cum_wp = 0.0
    cum_wp2 = 0.0

    for c in sorted_candles:
        dt = datetime.fromtimestamp(c.time, tz=timezone.utc)
        anchor_id, sess_code = _anchor_key(dt, effective_anchor)
        is_reset = anchor_id != cur_anchor_id
        if is_reset:
            cur_anchor_id = anchor_id
            cum_w = 0.0
            cum_wp = 0.0
            cum_wp2 = 0.0

        tp = (c.high + c.low + c.close) / 3.0
        # Weight by tick volume (fallback to range-scaled proxy if feed omits volume)
        raw_vol = float(c.volume or 0.0)
        if raw_vol > 0:
            w = raw_vol
        else:
            rng_pips = max(1.0, (c.high - c.low) / pip_size) if pip_size > 0 else 1.0
            w = rng_pips

        cum_w += w
        cum_wp += w * tp
        cum_wp2 += w * (tp * tp)

        vwap = cum_wp / cum_w if cum_w > 0 else tp
        variance = max(0.0, (cum_wp2 / cum_w) - (vwap * vwap)) if cum_w > 0 else 0.0
        std = math.sqrt(variance)

        # Prevent zero-width bands on the very first bar of a new session using half bar range
        eff_std = std if std > 0 else max((c.high - c.low) * 0.35, pip_size * 0.5)
        z_score = (c.close - vwap) / eff_std if eff_std > 0 else 0.0
        z_score = max(-6.0, min(6.0, z_score))

        points.append({
            "time": c.time,
            "session": sess_code,
            "anchor_id": anchor_id,
            "is_reset": is_reset,
            "vwap": _round_px(vwap, decimals),
            "upper_1": _round_px(vwap + eff_std, decimals),
            "lower_1": _round_px(vwap - eff_std, decimals),
            "upper_2": _round_px(vwap + 2.0 * eff_std, decimals),
            "lower_2": _round_px(vwap - 2.0 * eff_std, decimals),
            "std": _round_px(eff_std, max(decimals, 5)),
            "z_score": round(z_score, 2),
        })

    session_boxes, ib_boxes, liquidity_rails, sweep_stats = _compute_session_boxes_and_rails(
        sorted_candles, decimals, pip_size, tf_sec
    )

    last_bar = sorted_candles[-1]
    last_pt = points[-1]
    cur_px = last_bar.close
    cur_vwap = last_pt["vwap"]
    cur_z = last_pt["z_score"]
    pips_diff = round((cur_px - cur_vwap) / pip_size, 1) if pip_size > 0 else 0.0

    if cur_z >= 2.0:
        zone_label = "EXTREME_PREMIUM"
    elif cur_z >= 1.0:
        zone_label = "PREMIUM"
    elif cur_z <= -2.0:
        zone_label = "EXTREME_DISCOUNT"
    elif cur_z <= -1.0:
        zone_label = "DISCOUNT"
    else:
        zone_label = "FAIR_VALUE"

    active_ib = ib_boxes[-1] if ib_boxes else None
    untapped_rails = [r for r in liquidity_rails if r["status"] == "UNTAPPED"]
    swept_rails = [r for r in liquidity_rails if r["status"] != "UNTAPPED"]

    above_candidates = [r for r in untapped_rails if r["price"] > cur_px]
    below_candidates = [r for r in untapped_rails if r["price"] < cur_px]
    nearest_above = min(above_candidates, key=lambda r: r["price"] - cur_px) if above_candidates else None
    nearest_below = max(below_candidates, key=lambda r: r["price"]) if below_candidates else None

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "anchor_mode": effective_anchor,
        "decimals": decimals,
        "pip_size": pip_size,
        "is_simulated": is_simulated,
        "points": points,
        "session_boxes": session_boxes,
        "ib_boxes": ib_boxes,
        "liquidity_rails": liquidity_rails,
        "summary": {
            "current_session": SESSION_LABELS.get(last_pt["session"], last_pt["session"].upper()),
            "current_vwap": cur_vwap,
            "upper_1": last_pt["upper_1"],
            "lower_1": last_pt["lower_1"],
            "upper_2": last_pt["upper_2"],
            "lower_2": last_pt["lower_2"],
            "price_vs_vwap_pips": pips_diff,
            "z_score": cur_z,
            "zone_label": zone_label,
            "active_ib_status": active_ib["status"] if active_ib else "NONE",
            "active_ib_high": active_ib["ib_high"] if active_ib else 0.0,
            "active_ib_low": active_ib["ib_low"] if active_ib else 0.0,
            "untapped_rails_count": len(untapped_rails),
            "swept_rails_count": len(swept_rails),
            "nearest_above_label": nearest_above["label"] if nearest_above else None,
            "nearest_above_price": nearest_above["price"] if nearest_above else None,
            "nearest_below_label": nearest_below["label"] if nearest_below else None,
            "nearest_below_price": nearest_below["price"] if nearest_below else None,
            "sessions_analyzed": sweep_stats["sessions_analyzed"],
            "asia_high_sweep_pct": sweep_stats["asia_high_sweep_pct"],
            "asia_low_sweep_pct": sweep_stats["asia_low_sweep_pct"],
            "sweep_reversal_pct": sweep_stats["sweep_reversal_pct"],
        },
    }


def evaluate_session_vwap_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    candles: List[ForexCandle],
    anchor_mode: str = "session",
    max_chase_sigma: float = 2.0,
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate for ForexBotLab:
    Prevents bots from chasing overextended ±2σ VWAP extremes and rewards
    fair-value pullbacks / institutional Initial Balance & Liquidity Sweep alignment.
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    snap = build_session_vwap_snapshot(
        broker=broker,
        symbol=symbol,
        timeframe=timeframe,
        candles=candles[-240:] if len(candles) > 240 else candles,
        anchor_mode=anchor_mode,
        is_simulated=False,
    )
    summary = snap["summary"]
    z = float(summary["z_score"])
    zone = summary["zone_label"]
    ib_status = summary["active_ib_status"]

    metrics = {
        "vwap": summary["current_vwap"],
        "z_score": z,
        "zone_label": zone,
        "ib_status": ib_status,
        "session": summary["current_session"],
    }

    cap = max(1.0, min(float(max_chase_sigma or 2.0), 3.5))
    if norm_sig == "buy" and z >= cap:
        return (
            False,
            f"Session VWAP Gate blocked overextended BUY (Z={z:+.2f}σ >= +{cap:.1f}σ, {zone})",
            metrics,
        )
    if norm_sig == "sell" and z <= -cap:
        return (
            False,
            f"Session VWAP Gate blocked overextended SELL (Z={z:+.2f}σ <= -{cap:.1f}σ, {zone})",
            metrics,
        )

    return (
        True,
        f"Session VWAP Gate confirmed {norm_sig.upper()} (Z={z:+.2f}σ, {zone}, IB={ib_status})",
        metrics,
    )
