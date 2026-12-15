"""
Footprint X-Ray Breakout Confirmation & Trap Veto Service
=========================================================
100% mathematical parity with `frontend/src/utils/footprintBreakoutEngine.ts`:
  - Strictly evaluates ONLY real trade-level tick clusters (`is_real_cluster == True`
    with `len(ticks) >= 2` and `total_volume > 0`). NEVER guesses from estimated OHLCV!
  - Detects 300%+ diagonal Bid/Ask imbalances & contiguous Stacked Imbalances (`>= 3`)
  - Classifies candle Point of Control (POC) positioning:
      `healthy_base` | `healthy_top` | `mid` | `trapped_top` | `trapped_bottom`
  - Computes Delta Finish % (`total_delta / max_delta` or `abs(total_delta) / abs(min_delta)`)
    to detect aggressive exhaustion / delta bleed at breakout highs or breakdown lows
  - Detects Unfinished Auctions at candle high/low extremes
  - Produces exact Verdict (`FP_VERIFIED_BULL`, `FP_VERIFIED_BEAR`, `FP_TRAP_BULL`,
    `FP_TRAP_BEAR`, `FP_WEAK`, `FP_NEUTRAL`), score/bias adjustments, Retest Anchor,
    and hard `veto_breakout` / `veto_breakdown` flags for WallHunter bots
  - Async singleton `footprint_breakout_service`: reads real recorded clusters from
    `footprint_recorder` first, falling back to a lightweight 3-bar real tick cluster
    built directly from Redis `recent_trades:{internal_ex}:{norm_sym}` (requiring `>= 6`
    real trades before marking `is_real_cluster = True`).
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple

logger = logging.getLogger(__name__)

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
}

_BULL_STATES = ("BREAKOUT_CONFIRMED", "TESTING_UPPER", "FAKEOUT_BEAR_TRAP")
_BEAR_STATES = ("BREAKDOWN_CONFIRMED", "TESTING_LOWER", "FAKEOUT_BULL_TRAP")


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _tf_to_seconds(tf: str) -> int:
    clean = str(tf or "15m").strip().lower()
    return _TF_SECONDS.get(clean, 900)


def _adaptive_step_pure(price: float) -> float:
    """Pure-Python equivalent of `compute_adaptive_footprint_step` (~0.04% of price)."""
    if not price or not math.isfinite(price) or price <= 0.0:
        return 0.5
    target = price * 0.0004
    exp = math.floor(math.log10(target))
    base = 10.0 ** exp
    ratio = target / base
    if ratio < 1.5:
        step = 1.0 * base
    elif ratio < 3.5:
        step = 2.0 * base
    elif ratio < 7.5:
        step = 5.0 * base
    else:
        step = 10.0 * base
    return round(step, max(0, -exp + 2))


def _is_real_cluster_candle(candle: Any) -> bool:
    if not isinstance(candle, dict):
        return False
    flag = candle.get("is_real_cluster")
    if flag is None:
        flag = candle.get("isRealCluster")
    return bool(flag is True)


def _extract_candle_time(candle: Dict[str, Any]) -> int:
    raw = candle.get("time", candle.get("bar_time", candle.get("timestamp", 0)))
    try:
        t = int(float(raw or 0))
        if t > 10_000_000_000:
            t //= 1000
        return t
    except (TypeError, ValueError):
        return 0


def _parse_redis_trade(row: Any) -> Optional[Tuple[float, float, str, float]]:
    if not isinstance(row, dict):
        return None
    try:
        px = float(row.get("price", 0.0) or 0.0)
        qty = float(row.get("qty", row.get("amount", row.get("size", 0.0))) or 0.0)
        raw_ts = row.get("timestampMs", row.get("timestamp", row.get("ts", row.get("time", 0))))
        ts_ms = float(raw_ts or 0.0)
        if 0.0 < ts_ms < 1e11:
            ts_ms *= 1000.0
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
        if math.isfinite(px) and math.isfinite(qty) and math.isfinite(ts_ms) and px > 0.0 and qty > 0.0 and ts_ms > 0.0:
            return px, qty, side, ts_ms
    except (TypeError, ValueError):
        return None
    return None


def build_realtime_footprint_candles_from_trades(
    trades: Iterable[Any],
    timeframe: str = "15m",
    max_bars: int = 3,
    min_trades_for_real: int = 6,
) -> List[Dict[str, Any]]:
    """
    Build lightweight real tick-cluster candles directly from recent Redis `@aggTrade`
    records (capped to the latest `max_bars` buckets). Strictly marks `is_real_cluster = True`
    ONLY when a bar has `trade_count >= min_trades_for_real`.
    """
    bar_dur = max(1, _tf_to_seconds(timeframe))
    parsed: List[Tuple[float, float, str, float]] = []
    for row in trades or []:
        item = _parse_redis_trade(row)
        if item is not None:
            parsed.append(item)
    if not parsed:
        return []

    parsed.sort(key=lambda x: x[3])

    try:
        from app.services.footprint_recorder import compute_adaptive_footprint_step, enrich_footprint_candle
        step_fn = compute_adaptive_footprint_step
        enrich_fn = enrich_footprint_candle
    except Exception:
        step_fn = _adaptive_step_pure
        enrich_fn = None

    buckets: Dict[int, Dict[str, Any]] = {}
    for px, qty, side, ts_ms in parsed:
        bar_sec = int(math.floor((ts_ms / 1000.0) / bar_dur) * bar_dur)
        b = buckets.get(bar_sec)
        if b is None:
            step = float(step_fn(px))
            exp_val = math.floor(math.log10(step)) if step > 0 else 0
            decimals = max(2, min(10, -exp_val + 2)) if step < 1.0 else 4
            b = {
                "time": bar_sec,
                "open": px,
                "high": px,
                "low": px,
                "close": px,
                "step": step,
                "decimals": decimals,
                "cum_delta": 0.0,
                "max_delta": 0.0,
                "min_delta": 0.0,
                "trade_count": 0,
                "levels": {},
            }
            buckets[bar_sec] = b
        else:
            if px > b["high"]:
                b["high"] = px
            if px < b["low"]:
                b["low"] = px
            b["close"] = px

        signed = qty if side == "buy" else -qty
        b["cum_delta"] += signed
        if b["cum_delta"] > b["max_delta"]:
            b["max_delta"] = b["cum_delta"]
        if b["cum_delta"] < b["min_delta"]:
            b["min_delta"] = b["cum_delta"]
        b["trade_count"] += 1

        step = b["step"]
        snapped = round(math.floor((px / step) + 1e-9) * step, b["decimals"])
        lv = b["levels"].get(snapped)
        if lv is None:
            lv = [0.0, 0.0]
            b["levels"][snapped] = lv
        if side == "buy":
            lv[1] += qty
        else:
            lv[0] += qty

    out: List[Dict[str, Any]] = []
    for bar_sec in sorted(buckets.keys())[-max(1, int(max_bars)):]:
        b = buckets[bar_sec]
        is_real = b["trade_count"] >= max(1, int(min_trades_for_real))
        ticks = [
            {
                "price": float(p),
                "bidVolume": round(float(v[0]), 6),
                "askVolume": round(float(v[1]), 6),
            }
            for p, v in b["levels"].items()
            if (v[0] + v[1]) > 0.0
        ]
        candle: Dict[str, Any] = {
            "time": b["time"],
            "open": b["open"],
            "high": b["high"],
            "low": b["low"],
            "close": b["close"],
            "totalDelta": round(b["cum_delta"], 6),
            "maxDelta": round(b["max_delta"], 6),
            "minDelta": round(b["min_delta"], 6),
            "totalVolume": round(sum(t["bidVolume"] + t["askVolume"] for t in ticks), 6),
            "tradeCount": b["trade_count"],
            "isRealCluster": is_real,
            "is_real_cluster": is_real,
            "ticks": ticks,
        }
        if enrich_fn is not None and ticks:
            try:
                candle = enrich_fn(candle, tick_step=b["step"], imbalance_ratio=3.0, stacked_count=3)
                candle["tradeCount"] = b["trade_count"]
                candle["isRealCluster"] = is_real
                candle["is_real_cluster"] = is_real
            except Exception:
                pass
        out.append(candle)
    return out


def evaluate_footprint_breakout(
    footprint_candles: Optional[List[Dict[str, Any]]],
    zone_state: str,
    active_zone: Optional[Dict[str, Any]] = None,
    evaluated_bar_time: Optional[int] = None,
    now_ms: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """
    Pure Footprint X-Ray Breakout Confirmation & Trap Veto evaluator.
    Exact mathematical parity with `frontend/src/utils/footprintBreakoutEngine.ts`.

    CRITICAL GUARD: Returns `None` if no candle has `is_real_cluster == True`
    (or `isRealCluster == True`) with `len(ticks) >= 2` and `total_volume > 0`.
    """
    if not footprint_candles:
        return None

    real_candles = [c for c in footprint_candles if _is_real_cluster_candle(c)]
    if not real_candles:
        return None

    target_candle: Optional[Dict[str, Any]] = None
    if evaluated_bar_time is not None:
        try:
            eval_t = int(float(evaluated_bar_time))
            if eval_t > 10_000_000_000:
                eval_t //= 1000
        except (TypeError, ValueError):
            eval_t = 0
        if eval_t > 0:
            for c in reversed(real_candles):
                if _extract_candle_time(c) == eval_t:
                    target_candle = c
                    break

    if target_candle is None:
        real_candles_sorted = sorted(real_candles, key=_extract_candle_time)
        target_candle = real_candles_sorted[-1]

    raw_ticks = target_candle.get("ticks") or []
    norm_ticks: List[Dict[str, float]] = []
    for t in raw_ticks:
        if not isinstance(t, dict):
            continue
        try:
            p = float(t.get("price", 0.0) or 0.0)
            bv = max(0.0, float(t.get("bidVolume", t.get("bid_volume", 0.0)) or 0.0))
            av = max(0.0, float(t.get("askVolume", t.get("ask_volume", 0.0)) or 0.0))
            if math.isfinite(p) and p > 0.0 and (bv + av) > 0.0:
                norm_ticks.append({"price": p, "bid": bv, "ask": av, "vol": bv + av})
        except (TypeError, ValueError):
            continue

    if len(norm_ticks) < 2:
        return None

    # Sort ascending by price so index i-1 is lower, index i+1 is higher
    norm_ticks.sort(key=lambda t: t["price"])
    n_ticks = len(norm_ticks)

    computed_total_vol = sum(t["vol"] for t in norm_ticks)
    raw_total_vol = float(target_candle.get("totalVolume", target_candle.get("total_volume", 0.0)) or 0.0)
    total_vol = raw_total_vol if raw_total_vol > 0.0 else computed_total_vol
    if total_vol <= 0.0 or not math.isfinite(total_vol):
        return None

    # POC price & volume
    poc_tick = max(norm_ticks, key=lambda t: t["vol"])
    poc_price = float(poc_tick["price"])
    poc_vol = float(poc_tick["vol"])
    if target_candle.get("pocPrice") is not None or target_candle.get("poc_price") is not None:
        try:
            cand_poc = float(target_candle.get("pocPrice", target_candle.get("poc_price")))
            if math.isfinite(cand_poc) and cand_poc > 0.0:
                # Match poc_vol if cand_poc aligns with a tick
                for t in norm_ticks:
                    if abs(t["price"] - cand_poc) <= max(1e-9, abs(cand_poc) * 1e-6):
                        poc_price = cand_poc
                        poc_vol = t["vol"]
                        break
        except (TypeError, ValueError):
            pass

    c_low = float(target_candle.get("low") or norm_ticks[0]["price"])
    c_high = float(target_candle.get("high") or norm_ticks[-1]["price"])
    c_close = float(target_candle.get("close") or poc_price)
    if c_high < c_low:
        c_high, c_low = max(norm_ticks[-1]["price"], c_high), min(norm_ticks[0]["price"], c_low)

    # Diagonal 300% (3.0x) imbalances (exact parity with footprintBreakoutEngine.ts)
    min_row_vol = total_vol * 0.015
    ask_imbs = [False] * n_ticks
    bid_imbs = [False] * n_ticks
    for i in range(n_ticks):
        if i > 0:
            av = norm_ticks[i]["ask"]
            prev_bv = norm_ticks[i - 1]["bid"]
            if av >= min_row_vol and av >= prev_bv * 3.0:
                ask_imbs[i] = True
        if i + 1 < n_ticks:
            bv = norm_ticks[i]["bid"]
            next_av = norm_ticks[i + 1]["ask"]
            if bv >= min_row_vol and bv >= next_av * 3.0:
                bid_imbs[i] = True

    def _find_max_run(flags: List[bool]) -> Tuple[int, Optional[Tuple[int, int]]]:
        best_len = 0
        best_span: Optional[Tuple[int, int]] = None
        best_vol = -1.0
        start = -1
        for idx, flag in enumerate(flags):
            if flag:
                if start < 0:
                    start = idx
            else:
                if start >= 0:
                    run_len = idx - start
                    run_vol = sum(norm_ticks[j]["vol"] for j in range(start, idx))
                    if run_len > best_len or (run_len == best_len and run_vol > best_vol):
                        best_len = run_len
                        best_span = (start, idx - 1)
                        best_vol = run_vol
                    start = -1
        if start >= 0:
            run_len = len(flags) - start
            run_vol = sum(norm_ticks[j]["vol"] for j in range(start, len(flags)))
            if run_len > best_len or (run_len == best_len and run_vol > best_vol):
                best_len = run_len
                best_span = (start, len(flags) - 1)
        return best_len, best_span

    stacked_buy_count, buy_span = _find_max_run(ask_imbs)
    stacked_sell_count, sell_span = _find_max_run(bid_imbs)

    # Delta & directional context (needed for context-aware POC psychology)
    computed_delta = sum(t["ask"] - t["bid"] for t in norm_ticks)
    raw_td = target_candle.get("totalDelta", target_candle.get("total_delta"))
    total_delta = float(raw_td) if raw_td is not None else computed_delta
    raw_max_d = target_candle.get("maxDelta", target_candle.get("max_delta"))
    raw_min_d = target_candle.get("minDelta", target_candle.get("min_delta"))
    max_delta = float(raw_max_d) if raw_max_d is not None else max(0.0, total_delta)
    min_delta = float(raw_min_d) if raw_min_d is not None else min(0.0, total_delta)
    if total_delta > max_delta:
        max_delta = total_delta
    if total_delta < min_delta:
        min_delta = total_delta

    state_u = str(zone_state or "CONSOLIDATING").strip().upper()
    is_bull_ctx = state_u in _BULL_STATES
    is_bear_ctx = state_u in _BEAR_STATES
    use_bull_delta = is_bull_ctx or (not is_bear_ctx and total_delta >= 0.0)

    # POC position relative to candle range (context-aware: Healthy Base/Top vs Trapped Top/Bottom)
    c_range = max(c_high - c_low, 1e-12)
    rel_poc = (poc_price - c_low) / c_range
    if rel_poc >= 0.72 and c_close < poc_price and (is_bull_ctx or (not is_bear_ctx and total_delta >= 0.0)):
        poc_position = "trapped_top"
    elif rel_poc <= 0.28 and c_close > poc_price and (is_bear_ctx or (not is_bull_ctx and total_delta <= 0.0)):
        poc_position = "trapped_bottom"
    elif rel_poc <= 0.45 and c_close >= poc_price:
        poc_position = "healthy_base"
    elif rel_poc >= 0.55 and c_close <= poc_price:
        poc_position = "healthy_top"
    else:
        poc_position = "mid"

    if use_bull_delta:
        delta_finish_pct = (
            int(round(_clamp((total_delta / max_delta) * 100.0, 0.0, 100.0)))
            if (max_delta > 0.0 and total_delta > 0.0)
            else 0
        )
    else:
        delta_finish_pct = (
            int(round(_clamp((-total_delta / abs(min_delta)) * 100.0, 0.0, 100.0)))
            if (min_delta < 0.0 and total_delta < 0.0)
            else 0
        )

    # Unfinished Auctions at extreme high/low ticks
    unfin_thresh = poc_vol * 0.02
    top_t = norm_ticks[-1]
    bot_t = norm_ticks[0]
    has_unfinished_high = bool(top_t["bid"] > 0.0 and top_t["ask"] > 0.0 and min(top_t["bid"], top_t["ask"]) >= unfin_thresh)
    has_unfinished_low = bool(bot_t["bid"] > 0.0 and bot_t["ask"] > 0.0 and min(bot_t["bid"], bot_t["ask"]) >= unfin_thresh)

    # Retest anchor price: midpoint of strongest stacked imbalance zone (>= 2), else POC price
    retest_anchor_price: Optional[float] = poc_price
    chosen_span: Optional[Tuple[int, int]] = None
    if is_bull_ctx and stacked_buy_count >= 2 and buy_span is not None:
        chosen_span = buy_span
    elif is_bear_ctx and stacked_sell_count >= 2 and sell_span is not None:
        chosen_span = sell_span
    elif stacked_buy_count >= 2 and stacked_buy_count >= stacked_sell_count and buy_span is not None:
        chosen_span = buy_span
    elif stacked_sell_count >= 2 and sell_span is not None:
        chosen_span = sell_span

    if chosen_span is not None:
        retest_anchor_price = round((norm_ticks[chosen_span[0]]["price"] + norm_ticks[chosen_span[1]]["price"]) * 0.5, 8)

    # Verdict classification (exact parity with footprintBreakoutEngine.ts)
    verdict = "FP_NEUTRAL"
    score_adj = 0
    bias_adj = 0
    veto_breakout = False
    veto_breakdown = False
    short_canvas_label = "◆ FP ACTIVE"
    badge_label = "◆ FP ACTIVE"
    tone = "neutral"

    if is_bull_ctx:
        if (poc_position == "trapped_top" and delta_finish_pct < 55) or (
            delta_finish_pct < 35 and max_delta > 0.0 and stacked_sell_count >= 2
        ):
            verdict = "FP_TRAP_BULL"
            score_adj = -15
            bias_adj = -8
            veto_breakout = True
            short_canvas_label = "⚠ TRAPPED POC"
            badge_label = "⚠ FP TRAP VETO"
            tone = "trap"
        elif (stacked_buy_count >= 3 and delta_finish_pct >= 70 and poc_position != "trapped_top") or (
            stacked_buy_count >= 2 and poc_position == "healthy_base" and delta_finish_pct >= 78
        ):
            verdict = "FP_VERIFIED_BULL"
            score_adj = 15 if (stacked_buy_count >= 3 and delta_finish_pct >= 82) else 12
            bias_adj = 6
            short_canvas_label = "◆ FP VERIFIED"
            badge_label = "◆ FP VERIFIED"
            tone = "bull"
        elif stacked_buy_count == 0 and delta_finish_pct < 55 and not has_unfinished_high:
            verdict = "FP_WEAK"
            score_adj = -5
            bias_adj = -2
            short_canvas_label = "◇ FP WEAK"
            badge_label = "◇ FP WEAK"
            tone = "warn"
    elif is_bear_ctx:
        if (poc_position == "trapped_bottom" and delta_finish_pct < 55) or (
            delta_finish_pct < 35 and min_delta < 0.0 and stacked_buy_count >= 2
        ):
            verdict = "FP_TRAP_BEAR"
            score_adj = -15
            bias_adj = 8
            veto_breakdown = True
            short_canvas_label = "⚠ TRAPPED POC"
            badge_label = "⚠ FP TRAP VETO"
            tone = "trap"
        elif (stacked_sell_count >= 3 and delta_finish_pct >= 70 and poc_position != "trapped_bottom") or (
            stacked_sell_count >= 2 and poc_position == "healthy_top" and delta_finish_pct >= 78
        ):
            verdict = "FP_VERIFIED_BEAR"
            score_adj = 15 if (stacked_sell_count >= 3 and delta_finish_pct >= 82) else 12
            bias_adj = -6
            short_canvas_label = "◆ FP VERIFIED"
            badge_label = "◆ FP VERIFIED"
            tone = "bear"
        elif stacked_sell_count == 0 and delta_finish_pct < 55 and not has_unfinished_low:
            verdict = "FP_WEAK"
            score_adj = -5
            bias_adj = 2
            short_canvas_label = "◇ FP WEAK"
            badge_label = "◇ FP WEAK"
            tone = "warn"
    else:
        if stacked_buy_count >= 3 and delta_finish_pct >= 75 and total_delta > 0.0:
            verdict = "FP_VERIFIED_BULL"
            score_adj = 6
            bias_adj = 4
            short_canvas_label = "◆ FP VERIFIED"
            badge_label = "◆ FP VERIFIED"
            tone = "bull"
        elif stacked_sell_count >= 3 and delta_finish_pct >= 75 and total_delta < 0.0:
            verdict = "FP_VERIFIED_BEAR"
            score_adj = 6
            bias_adj = -4
            short_canvas_label = "◆ FP VERIFIED"
            badge_label = "◆ FP VERIFIED"
            tone = "bear"

    # Top 3 concise reasons
    reasons: List[str] = []
    if verdict == "FP_TRAP_BULL":
        if poc_position == "trapped_top":
            reasons.append("Trapped Top POC")
        if delta_finish_pct < 55:
            reasons.append(f"Delta Bleed {delta_finish_pct}%")
        if stacked_sell_count >= 2:
            reasons.append(f"{stacked_sell_count}x Stacked Sell")
    elif verdict == "FP_TRAP_BEAR":
        if poc_position == "trapped_bottom":
            reasons.append("Trapped Bottom POC")
        if delta_finish_pct < 55:
            reasons.append(f"Delta Bleed {delta_finish_pct}%")
        if stacked_buy_count >= 2:
            reasons.append(f"{stacked_buy_count}x Stacked Buy")
    else:
        if stacked_buy_count >= 2 and (use_bull_delta or stacked_buy_count >= stacked_sell_count):
            reasons.append(f"{stacked_buy_count}x Stacked Buy")
        elif stacked_sell_count >= 2:
            reasons.append(f"{stacked_sell_count}x Stacked Sell")

        if poc_position == "healthy_base":
            reasons.append("Healthy Base POC")
        elif poc_position == "healthy_top":
            reasons.append("Healthy Top POC")
        elif poc_position == "trapped_top":
            reasons.append("Trapped Top POC")
        elif poc_position == "trapped_bottom":
            reasons.append("Trapped Bottom POC")

        if delta_finish_pct >= 70:
            reasons.append(f"Delta Finish {delta_finish_pct}%")
        elif delta_finish_pct < 55 and (max_delta > 0.0 or min_delta < 0.0):
            reasons.append(f"Delta Bleed {delta_finish_pct}%")

        if has_unfinished_high and len(reasons) < 3:
            reasons.append("Unfinished High")
        elif has_unfinished_low and len(reasons) < 3:
            reasons.append("Unfinished Low")

    if not reasons:
        reasons.append(f"Delta Finish {delta_finish_pct}%")

    trade_count = int(target_candle.get("tradeCount", target_candle.get("trade_count", 0)) or 0)
    updated_at = int(now_ms if now_ms is not None else time.time() * 1000.0)

    return {
        "is_real_cluster": True,
        "bar_time": _extract_candle_time(target_candle),
        "verdict": verdict,
        "badge_label": badge_label,
        "short_canvas_label": short_canvas_label,
        "tone": tone,
        "score_adj": score_adj,
        "bias_adj": bias_adj,
        "veto_breakout": veto_breakout,
        "veto_breakdown": veto_breakdown,
        "stacked_buy_count": stacked_buy_count,
        "stacked_sell_count": stacked_sell_count,
        "poc_price": round(poc_price, 8),
        "poc_position": poc_position,
        "total_delta": round(total_delta, 6),
        "max_delta": round(max_delta, 6),
        "min_delta": round(min_delta, 6),
        "delta_finish_pct": delta_finish_pct,
        "has_unfinished_high": has_unfinished_high,
        "has_unfinished_low": has_unfinished_low,
        "retest_anchor_price": retest_anchor_price,
        "trade_count": trade_count,
        "reasons": reasons[:3],
        "updated_at": updated_at,
    }


def apply_footprint_verdict_to_trading_zone(
    result: Dict[str, Any],
    fp_verdict: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Fuse a real-cluster Footprint X-Ray Verdict into a TradingZone result dict.
    Exact parity with `frontend/src/utils/tradingZoneOrderFlowFusion.ts`.
    """
    if not result or not isinstance(result, dict):
        return result
    if not fp_verdict or not isinstance(fp_verdict, dict) or not fp_verdict.get("is_real_cluster"):
        return result

    score_adj = int(fp_verdict.get("score_adj", 0) or 0)
    bias_adj = int(fp_verdict.get("bias_adj", 0) or 0)

    base_conf = int(result.get("confirmation_score", 0) or 0)
    next_conf = int(round(_clamp(base_conf + score_adj, 25, 99))) if score_adj != 0 else base_conf

    base_bias = int(result.get("bias_pct", 50) or 50)
    next_bias = int(round(_clamp(base_bias + bias_adj, 5, 95)))
    next_bias_dir = "bullish" if next_bias >= 56 else ("bearish" if next_bias <= 44 else "neutral")

    updated = dict(result)
    updated["confirmation_score"] = next_conf
    updated["bias_pct"] = next_bias
    updated["bias_direction"] = next_bias_dir
    updated["footprint_confirm"] = dict(fp_verdict)

    latest_ev = updated.get("latest_event")
    calc_bar = int(updated.get("calculated_at_bar", -1) or -1)
    if isinstance(latest_ev, dict) and score_adj != 0 and int(latest_ev.get("bar_index", -999)) == calc_bar:
        ev_copy = dict(latest_ev)
        ev_base_conf = int(ev_copy.get("confidence", base_conf) or base_conf)
        ev_copy["confidence"] = int(round(_clamp(ev_base_conf + score_adj, 25, 99)))
        updated["latest_event"] = ev_copy
        events = list(updated.get("events") or [])
        if events and isinstance(events[-1], dict) and events[-1].get("bar_index") == calc_bar:
            events[-1] = ev_copy
            updated["events"] = events

    return updated


class FootprintBreakoutService:
    """
    Async singleton combining recorded real footprint clusters (`footprint_recorder`)
    with a lightweight Redis `recent_trades` 3-bar tick-cluster fallback.
    """

    async def fetch_real_candles(
        self,
        exchange_id: str,
        symbol: str,
        timeframe: str,
    ) -> List[Dict[str, Any]]:
        try:
            norm_sym = str(symbol or "").strip().upper()
            if not norm_sym:
                return []

            internal_ex = str(exchange_id or "binance").strip().lower()
            try:
                from app.services.market_depth_service import market_depth_service
                _, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
            except Exception:
                pass

            candles: List[Dict[str, Any]] = []

            # Step 1: Read real recorded footprint candles from `footprint_recorder`
            try:
                from app.services.footprint_recorder import footprint_recorder
                fp_res = await asyncio.wait_for(
                    footprint_recorder.get_footprint_candles(
                        exchange_id=exchange_id,
                        symbol=norm_sym,
                        interval=timeframe,
                        limit=4,
                    ),
                    timeout=1.5,
                )
                if isinstance(fp_res, dict):
                    raw_candles = fp_res.get("candles") or []
                    candles = [c for c in raw_candles if _is_real_cluster_candle(c)]
            except Exception as rec_err:
                logger.debug(f"[FootprintBreakout] footprint_recorder read skipped for {internal_ex}:{norm_sym}: {rec_err}")

            # Step 2: Lightweight 3-bar real tick cluster fallback from Redis `recent_trades`
            if not candles:
                try:
                    from app.core.redis import redis_manager
                    redis = redis_manager.get_redis()
                    if redis is not None:
                        rkey = f"recent_trades:{internal_ex}:{norm_sym}"
                        raw_rows = await asyncio.wait_for(redis.lrange(rkey, 0, 599), timeout=1.0)
                        parsed_rows: List[Dict[str, Any]] = []
                        for item in raw_rows or []:
                            try:
                                text = item.decode("utf-8", errors="ignore") if isinstance(item, (bytes, bytearray)) else str(item)
                                obj = json.loads(text)
                                if isinstance(obj, dict):
                                    parsed_rows.append(obj)
                            except Exception:
                                continue
                        if parsed_rows:
                            built = build_realtime_footprint_candles_from_trades(
                                trades=parsed_rows,
                                timeframe=timeframe,
                                max_bars=3,
                                min_trades_for_real=6,
                            )
                            candles = [c for c in built if _is_real_cluster_candle(c)]
                except Exception as redis_err:
                    logger.debug(f"[FootprintBreakout] Redis recent_trades fallback skipped for {internal_ex}:{norm_sym}: {redis_err}")

            return candles
        except Exception as err:
            logger.debug(f"[FootprintBreakout] fetch_real_candles failed for {exchange_id}:{symbol}: {err}")
            return []

    async def compute_for_symbol(
        self,
        exchange_id: str,
        symbol: str,
        timeframe: str,
        zone_state: str,
        active_zone: Optional[Dict[str, Any]] = None,
        evaluated_bar_time: Optional[int] = None,
    ) -> Optional[Dict[str, Any]]:
        try:
            candles = await self.fetch_real_candles(exchange_id=exchange_id, symbol=symbol, timeframe=timeframe)
            if not candles:
                return None

            return evaluate_footprint_breakout(
                footprint_candles=candles,
                zone_state=zone_state,
                active_zone=active_zone,
                evaluated_bar_time=evaluated_bar_time,
            )
        except Exception as err:
            logger.debug(f"[FootprintBreakout] compute_for_symbol failed for {exchange_id}:{symbol}: {err}")
            return None


footprint_breakout_service = FootprintBreakoutService()
