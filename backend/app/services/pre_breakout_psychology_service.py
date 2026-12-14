"""
Live Flow v2: Candle Psychology, Wall Pulling/Reloading & Pre-Breakout Probability Engine
=========================================================================================
100% mathematical parity with `frontend/src/utils/preBreakoutPsychology.ts`:
  - Wall Pulling vs Reloading detection from rolling 4s..10s L2 depth history
  - Adaptive Whale Surge & 5s Tape Velocity / Force Acceleration
  - Effort-vs-Result Candle Psychology classifier (IGNITION, TRAPPED, ABSORBING, FADING)
  - 5-factor Pre-Breakout Probability Gauge (15..85%) + Early Ignition Readiness flag
"""

from __future__ import annotations

import math
from typing import Any, Dict, Iterable, List, Optional, Tuple


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _parse_trade(row: Any) -> Optional[Tuple[float, float, str, float]]:
    if not isinstance(row, dict):
        return None
    try:
        px = float(row.get("price", 0.0) or 0.0)
        qty = float(row.get("qty", row.get("amount", row.get("size", 0.0))) or 0.0)
        raw_ts = row.get("timestampMs", row.get("timestamp", row.get("ts", row.get("time", 0))))
        ts_val = float(raw_ts or 0.0)
        if 0.0 < ts_val < 1e11:
            ts_val *= 1000.0

        raw_side = str(row.get("side", "") or "").strip().lower()
        if raw_side in ("buy", "bid", "long"):
            side = "buy"
        elif raw_side in ("sell", "ask", "short"):
            side = "sell"
        elif "isBuyerMaker" in row or "m" in row:
            is_maker_buyer = bool(row.get("isBuyerMaker", row.get("m", False)))
            side = "sell" if is_maker_buyer else "buy"
        else:
            return None

        if (
            math.isfinite(px)
            and math.isfinite(qty)
            and math.isfinite(ts_val)
            and px > 0.0
            and qty > 0.0
            and ts_val > 0.0
        ):
            return px, qty, side, ts_val
    except (TypeError, ValueError):
        return None
    return None


def compute_live_flow_psychology(
    trades: Optional[Iterable[Any]],
    now_ms: float,
    current_price: float,
    aggressive_score: float,
    limit_score: float,
    net_score: float,
    regime: str,
    source_status: str,
    limit_bid_usd: float,
    limit_ask_usd: float,
    depth_history: Optional[Iterable[Dict[str, Any]]] = None,
    zone_context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Pure v2 Candle Psychology + Wall Pulling/Reloading + Pre-Breakout Probability engine.
    """
    now = float(now_ms or 0.0)
    px_cur = float(current_price or 0.0)
    agg = float(aggressive_score or 0.0)
    lmt = float(limit_score or 0.0)
    net = float(net_score or 0.0)
    bid_usd = max(0.0, float(limit_bid_usd or 0.0))
    ask_usd = max(0.0, float(limit_ask_usd or 0.0))

    # 1. Wall Pulling vs Reloading from 4s..10s depth history (fallback oldest >= 2s)
    hist_4_10: List[Tuple[float, float]] = []
    oldest_2s: Optional[Tuple[float, float, float]] = None  # (age_ms, bid_usd, ask_usd)
    for sample in depth_history or []:
        if not isinstance(sample, dict):
            continue
        try:
            s_ts = float(sample.get("timestamp_ms", sample.get("timestampMs", 0.0)) or 0.0)
            if 0.0 < s_ts < 1e11:
                s_ts *= 1000.0
            age_ms = now - s_ts
            s_bid = max(0.0, float(sample.get("limit_bid_usd", sample.get("limitBidUsd", 0.0)) or 0.0))
            s_ask = max(0.0, float(sample.get("limit_ask_usd", sample.get("limitAskUsd", 0.0)) or 0.0))
            if 4000.0 <= age_ms <= 10000.0:
                hist_4_10.append((s_bid, s_ask))
            elif age_ms >= 2000.0:
                if oldest_2s is None or age_ms > oldest_2s[0]:
                    oldest_2s = (age_ms, s_bid, s_ask)
        except (TypeError, ValueError):
            continue

    base_bid = 0.0
    base_ask = 0.0
    if hist_4_10:
        base_bid = sum(b for b, _ in hist_4_10) / len(hist_4_10)
        base_ask = sum(a for _, a in hist_4_10) / len(hist_4_10)
    elif oldest_2s is not None:
        base_bid = oldest_2s[1]
        base_ask = oldest_2s[2]

    ask_wall_delta_pct = (
        _clamp(((ask_usd - base_ask) / max(base_ask, 1.0)) * 100.0, -95.0, 200.0)
        if base_ask > 0.0
        else 0.0
    )
    bid_wall_delta_pct = (
        _clamp(((bid_usd - base_bid) / max(base_bid, 1.0)) * 100.0, -95.0, 200.0)
        if base_bid > 0.0
        else 0.0
    )

    if ask_wall_delta_pct <= -22.0 and ask_wall_delta_pct < bid_wall_delta_pct - 10.0:
        wall_action = "ASK_PULLING"
        wall_action_label = f"Ask Pulling {int(round(ask_wall_delta_pct))}%"
    elif bid_wall_delta_pct <= -22.0 and bid_wall_delta_pct < ask_wall_delta_pct - 10.0:
        wall_action = "BID_PULLING"
        wall_action_label = f"Bid Pulling {int(round(bid_wall_delta_pct))}%"
    elif ask_wall_delta_pct >= 22.0 and agg >= 12.0:
        wall_action = "ASK_RELOADING"
        wall_action_label = f"Ask Reload +{int(round(ask_wall_delta_pct))}%"
    elif bid_wall_delta_pct >= 22.0 and agg <= -12.0:
        wall_action = "BID_RELOADING"
        wall_action_label = f"Bid Reload +{int(round(bid_wall_delta_pct))}%"
    else:
        wall_action = "BALANCED"
        wall_action_label = "Walls Steady"

    # 2. Whale Surge & 5s Velocity Acceleration from 20s trades
    cutoff_20s = now - 20_000.0
    cutoff_5s = now - 5_000.0
    recent_20s: List[Tuple[float, str, float]] = []  # (notional, side, ts_ms)
    total_20s_usd = 0.0
    fast_buy_usd = 0.0
    fast_sell_usd = 0.0
    fast_count = 0

    for row in trades or []:
        parsed = _parse_trade(row)
        if not parsed:
            continue
        t_px, t_qty, t_side, t_ts = parsed
        if t_ts < cutoff_20s:
            continue
        notional = t_px * t_qty
        recent_20s.append((notional, t_side, t_ts))
        total_20s_usd += notional
        if t_ts >= cutoff_5s:
            fast_count += 1
            if t_side == "buy":
                fast_buy_usd += notional
            else:
                fast_sell_usd += notional

    count_20s = len(recent_20s)
    avg_trade_usd = total_20s_usd / max(1, count_20s)
    whale_thresh = _clamp(avg_trade_usd * 4.0, 2500.0, 35000.0)

    whale_buy_usd = 0.0
    whale_sell_usd = 0.0
    whale_count = 0
    for notional, t_side, _ in recent_20s:
        if notional >= whale_thresh:
            whale_count += 1
            if t_side == "buy":
                whale_buy_usd += notional
            else:
                whale_sell_usd += notional

    whale_total = whale_buy_usd + whale_sell_usd
    whale_bias = (
        _clamp(
            ((whale_buy_usd - whale_sell_usd) / whale_total) * 100.0 * (whale_count / (whale_count + 1.0)),
            -100.0,
            100.0,
        )
        if whale_total > 0.0
        else 0.0
    )

    fast_5s_usd = fast_buy_usd + fast_sell_usd
    fast_agg_score = (
        _clamp(
            ((fast_buy_usd - fast_sell_usd) / fast_5s_usd) * 100.0 * (fast_count / (fast_count + 2.0)),
            -100.0,
            100.0,
        )
        if fast_5s_usd > 0.0
        else 0.0
    )
    force_accel = _clamp(fast_agg_score - agg, -100.0, 100.0) if count_20s >= 4 else 0.0
    tape_speed_ratio = (
        _clamp((fast_5s_usd / 5.0) / max(total_20s_usd / 20.0, 1.0), 0.0, 10.0)
        if total_20s_usd > 0.0
        else 0.0
    )

    # 3. Candle Psychology (Effort vs Result)
    zc = zone_context if isinstance(zone_context, dict) else {}
    candle_open = float(zc.get("candle_open", zc.get("candleOpen", 0.0)) or 0.0)
    candle_high = float(zc.get("candle_high", zc.get("candleHigh", 0.0)) or 0.0)
    candle_low = float(zc.get("candle_low", zc.get("candleLow", 0.0)) or 0.0)
    c_range = (candle_high - candle_low) if (candle_high > 0.0 and candle_low > 0.0 and candle_high > candle_low) else 0.0

    if (
        net >= 26.0
        and agg >= 22.0
        and (wall_action == "ASK_PULLING" or force_accel >= 10.0 or tape_speed_ratio >= 1.45 or whale_bias >= 30.0)
        and (candle_open <= 0.0 or px_cur >= candle_open - c_range * 0.15)
    ):
        psychology_state = "IGNITION_BULL"
        psychology_glyph = "🔥"
        psychology_label = "IGNITION UP"
        psychology_tone = "bull"
    elif (
        net <= -26.0
        and agg <= -22.0
        and (wall_action == "BID_PULLING" or force_accel <= -10.0 or tape_speed_ratio >= 1.45 or whale_bias <= -30.0)
        and (candle_open <= 0.0 or px_cur <= candle_open + c_range * 0.15)
    ):
        psychology_state = "IGNITION_BEAR"
        psychology_glyph = "🔥"
        psychology_label = "IGNITION DN"
        psychology_tone = "bear"
    elif (
        agg <= -22.0
        and lmt >= 20.0
        and (wall_action == "BID_RELOADING" or (px_cur >= candle_open - c_range * 0.25 if candle_open > 0.0 else True))
    ):
        psychology_state = "TRAPPED_SELLERS"
        psychology_glyph = "🪤"
        psychology_label = "TRAPPED SELL"
        psychology_tone = "bull"
    elif (
        agg >= 22.0
        and lmt <= -20.0
        and (wall_action == "ASK_RELOADING" or (px_cur <= candle_open + c_range * 0.25 if candle_open > 0.0 else True))
    ):
        psychology_state = "TRAPPED_BUYERS"
        psychology_glyph = "🪤"
        psychology_label = "TRAPPED BUY"
        psychology_tone = "bear"
    elif regime == "ABSORPTION_BULL" or wall_action == "BID_RELOADING":
        psychology_state = "ABSORBING_BULL"
        psychology_glyph = "🧲"
        psychology_label = "BUY ABSORB"
        psychology_tone = "bull"
    elif regime == "ABSORPTION_BEAR" or wall_action == "ASK_RELOADING":
        psychology_state = "ABSORBING_BEAR"
        psychology_glyph = "🧲"
        psychology_label = "SELL ABSORB"
        psychology_tone = "bear"
    elif agg >= 18.0 and force_accel <= -22.0 and tape_speed_ratio < 0.8:
        psychology_state = "FADING_BULL"
        psychology_glyph = "💨"
        psychology_label = "FADING UP"
        psychology_tone = "warn"
    elif agg <= -18.0 and force_accel >= 22.0 and tape_speed_ratio < 0.8:
        psychology_state = "FADING_BEAR"
        psychology_glyph = "💨"
        psychology_label = "FADING DN"
        psychology_tone = "warn"
    else:
        psychology_state = "BALANCED"
        psychology_glyph = "◆"
        psychology_label = "BALANCED"
        psychology_tone = "neutral"

    # 4. Pre-Breakout Probability Gauge (15..85%) — exact 5-factor formula
    force_pts = _clamp(net * 0.12 + force_accel * 0.06, -16.0, 16.0)
    wall_pts = _clamp((bid_wall_delta_pct - ask_wall_delta_pct) * 0.14, -9.0, 9.0)

    z_top = float(zc.get("top", 0.0) or 0.0)
    z_bot = float(zc.get("bottom", 0.0) or 0.0)
    hug_pts = 0.0
    if z_top > z_bot > 0.0 and px_cur > 0.0:
        pos = _clamp((px_cur - z_bot) / (z_top - z_bot), -0.2, 1.2)
        hug_pts = _clamp((pos - 0.5) * 16.0, -8.0, 8.0)
        if psychology_state == "ABSORBING_BEAR" and hug_pts > 0.0:
            hug_pts *= 0.25
        elif psychology_state == "ABSORBING_BULL" and hug_pts < 0.0:
            hug_pts *= 0.25

    whale_pts = _clamp(whale_bias * 0.07 * (1.2 if tape_speed_ratio >= 1.5 else 1.0), -7.0, 7.0)

    is_squeezing = bool(zc.get("is_squeezing", zc.get("isSqueezing", False)))
    htf_bias = str(zc.get("htf_bias", zc.get("htfBias", "")) or "").strip().lower()
    if htf_bias == "bullish":
        htf_pts = 5.0 if is_squeezing else 3.0
    elif htf_bias == "bearish":
        htf_pts = -5.0 if is_squeezing else -3.0
    else:
        htf_pts = 0.0

    breakout_up_prob = int(round(_clamp(50.0 + force_pts + wall_pts + hug_pts + whale_pts + htf_pts, 15.0, 85.0)))
    breakdown_down_prob = 100 - breakout_up_prob

    if breakout_up_prob >= 60:
        pre_breakout_direction = "up"
        pre_breakout_label = f"⚡ PRE-BRK UP {breakout_up_prob}%"
    elif breakdown_down_prob >= 60:
        pre_breakout_direction = "down"
        pre_breakout_label = f"⚡ PRE-BKD DN {breakdown_down_prob}%"
    else:
        pre_breakout_direction = "neutral"
        pre_breakout_label = f"COILING {breakout_up_prob}/{breakdown_down_prob}%"

    pre_breakout_confidence = int(round(_clamp(abs(breakout_up_prob - 50) * 2.85, 0.0, 100.0)))
    early_ignition_ready = bool(
        (breakout_up_prob >= 72 and psychology_state in ("IGNITION_BULL", "TRAPPED_SELLERS"))
        or (breakdown_down_prob >= 72 and psychology_state in ("IGNITION_BEAR", "TRAPPED_BUYERS"))
    )

    # Top 3 concise reasons ordered by factor magnitude
    reason_candidates: List[Tuple[float, str]] = []
    if abs(wall_pts) >= 2.0 and wall_action != "BALANCED":
        reason_candidates.append((abs(wall_pts) + 1.0, wall_action_label))
    if psychology_state in ("TRAPPED_SELLERS", "TRAPPED_BUYERS", "IGNITION_BULL", "IGNITION_BEAR", "FADING_BULL", "FADING_BEAR"):
        reason_candidates.append((abs(force_pts) + 2.0, psychology_label.title()))
    elif abs(force_pts) >= 3.0:
        sign_lbl = "Buyer Force" if force_pts > 0 else "Seller Force"
        reason_candidates.append((abs(force_pts), f"{sign_lbl} {net:+.0f}%"))
    if abs(whale_pts) >= 2.0:
        w_dir = "Whale Buy" if whale_pts > 0 else "Whale Sell"
        spd_suffix = f" {tape_speed_ratio:.1f}x" if tape_speed_ratio >= 1.2 else ""
        reason_candidates.append((abs(whale_pts), f"{w_dir}{spd_suffix}"))
    if abs(hug_pts) >= 3.0:
        reason_candidates.append((abs(hug_pts), "Upper Hug" if hug_pts > 0 else "Lower Hug"))
    if abs(htf_pts) >= 3.0:
        htf_lbl = "Squeeze + HTF Bull" if (is_squeezing and htf_pts > 0) else (
            "Squeeze + HTF Bear" if (is_squeezing and htf_pts < 0) else (
                "HTF Bull" if htf_pts > 0 else "HTF Bear"
            )
        )
        reason_candidates.append((abs(htf_pts), htf_lbl))

    reason_candidates.sort(key=lambda item: item[0], reverse=True)
    reasons = [lbl for _, lbl in reason_candidates[:3]]

    return {
        "ask_wall_delta_pct": round(ask_wall_delta_pct, 1),
        "bid_wall_delta_pct": round(bid_wall_delta_pct, 1),
        "wall_action": wall_action,
        "wall_action_label": wall_action_label,
        "force_accel": round(force_accel, 2),
        "tape_speed_ratio": round(tape_speed_ratio, 2),
        "whale_buy_usd": round(whale_buy_usd, 2),
        "whale_sell_usd": round(whale_sell_usd, 2),
        "whale_bias": round(whale_bias, 2),
        "psychology_state": psychology_state,
        "psychology_glyph": psychology_glyph,
        "psychology_label": psychology_label,
        "psychology_tone": psychology_tone,
        "breakout_up_prob": breakout_up_prob,
        "breakdown_down_prob": breakdown_down_prob,
        "pre_breakout_direction": pre_breakout_direction,
        "pre_breakout_label": pre_breakout_label,
        "pre_breakout_confidence": pre_breakout_confidence,
        "reasons": reasons,
        "early_ignition_ready": early_ignition_ready,
    }
