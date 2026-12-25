"""
Spike Hazard, No-Trade Danger Zone & Exness-Style News/Macro Spike Attribution Engine
===================================================================================
100% mathematical parity with `frontend/src/utils/spikeHazardEngine.ts`.

Combines two complementary layers to protect traders & 24/7 WallHunter Bots against
sudden 1-3 second flash pumps/dumps (e.g. $1500-$2000 BTC/USDT Futures spikes):

1. Pre-Spike Danger Zone & Microstructure Hazard (0-100 Score):
   - Air-Pocket / Thin L2 Orderbook Vacuum detector: scans bid/ask depth bands around
     current price and flags thin-liquidity price corridors prone to violent slippage.
   - Cascade Fuel Magnet detector: overlaps Est. SL Clusters + Liquidation Pools near
     active breakout/breakdown corridors where sweeps trigger cascade liquidations.
   - Coiled Spring + Flow Anomaly: extreme Volatility Squeeze combined with Live Flow v2
     Wall Pulling, Tape Velocity surge, Whale surge, or heavy absorption conflict.
   - Scheduled High-Impact Macro Window: flags +-15m around High-impact releases
     (CPI, FOMC, NFP, etc.) as an uncertainty blackout window.

2. Live Flash-Shock Shield & News-Candle Attribution:
   - Immediate Flash-Shock Freeze when the active/latest candle or live tape velocity
     prints an abnormal >= 2.2x ATR shock move.
   - Exness-style News/Macro Candle Attribution: correlates recent abnormal spike/dump
     candles against timestamped Macroeconomic Calendar releases & Live Crypto News so
     traders see *which* news/macro event triggered *which* spike candle.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import html as html_lib
import json
import logging
import math
import re
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple

logger = logging.getLogger(__name__)

_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _clean_summary(raw: Any, max_len: int = 420) -> Optional[str]:
    if not raw:
        return None
    txt = _HTML_TAG_RE.sub(" ", str(raw))
    txt = html_lib.unescape(txt)
    txt = " ".join(txt.split()).strip()
    if not txt:
        return None
    if len(txt) > max_len:
        return txt[: max_len - 1].rstrip() + "…"
    return txt


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _parse_utc_timestamp_sec(raw: Any) -> Optional[int]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        v = float(raw)
        if not math.isfinite(v) or v <= 0:
            return None
        return int(v // 1000) if v > 1e11 else int(v)
    s = str(raw).strip()
    if not s:
        return None
    try:
        num = float(s)
        if math.isfinite(num) and num > 0:
            return int(num // 1000) if num > 1e11 else int(num)
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M UTC", "%Y-%m-%d %H:%M:%S UTC", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            dt = datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
            return int(dt.timestamp())
        except ValueError:
            continue
    try:
        iso_s = s[:-1] + "+00:00" if s.endswith("Z") else s
        dt = datetime.fromisoformat(iso_s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp())
    except ValueError:
        pass
    # RFC-2822 RSS pubDate format (e.g. "Fri, 25 Dec 2026 14:30:00 +0000")
    try:
        dt_rfc = parsedate_to_datetime(s)
        if dt_rfc is not None:
            if dt_rfc.tzinfo is None:
                dt_rfc = dt_rfc.replace(tzinfo=timezone.utc)
            return int(dt_rfc.timestamp())
    except (TypeError, ValueError):
        pass
    return None


def _parse_ob_levels(raw_levels: Any) -> List[Tuple[float, float]]:
    out: List[Tuple[float, float]] = []
    if not isinstance(raw_levels, list):
        return out
    for row in raw_levels:
        try:
            if isinstance(row, dict):
                px = float(row.get("price", 0.0) or 0.0)
                sz = float(row.get("size", row.get("qty", row.get("amount", 0.0))) or 0.0)
            elif isinstance(row, (list, tuple)) and len(row) >= 2:
                px = float(row[0] or 0.0)
                sz = float(row[1] or 0.0)
            else:
                continue
            if math.isfinite(px) and math.isfinite(sz) and px > 0.0 and sz > 0.0:
                out.append((px, sz))
        except (TypeError, ValueError):
            continue
    return out


def _detect_air_pocket_bands(
    orderbook: Optional[Dict[str, Any]],
    current_price: float,
    atr: float,
) -> Tuple[List[Dict[str, Any]], int, List[str]]:
    """
    Scan L2 bids & asks around current_price in ATR-scaled price buckets to locate
    thin-liquidity 'air pockets' where an aggressive market order can cause a fast spike.
    """
    if not orderbook or current_price <= 0.0 or atr <= 0.0:
        return [], 0, []

    bids = _parse_ob_levels(orderbook.get("bids"))
    asks = _parse_ob_levels(orderbook.get("asks"))
    if len(bids) < 8 and len(asks) < 8:
        return [], 0, []

    bucket_size = max(atr * 0.45, current_price * 0.0012)
    scan_span = max(atr * 4.5, current_price * 0.018)
    num_buckets = max(4, min(10, int(round(scan_span / bucket_size))))

    def _scan_side(levels: List[Tuple[float, float]], side: str) -> Optional[Dict[str, Any]]:
        if len(levels) < 6:
            return None
        bucket_usd = [0.0] * num_buckets
        for px, sz in levels:
            dist = (px - current_price) if side == "ABOVE" else (current_price - px)
            if dist <= 0.0 or dist > num_buckets * bucket_size:
                continue
            idx = min(num_buckets - 1, int(dist // bucket_size))
            bucket_usd[idx] += px * sz

        non_zero = sorted(v for v in bucket_usd if v > 0.0)
        if len(non_zero) < 3:
            return None
        median_usd = non_zero[len(non_zero) // 2]
        if median_usd <= 0.0:
            return None

        # Find contiguous thin buckets (< 28% of median depth)
        thin_indices = [i for i, val in enumerate(bucket_usd) if val < median_usd * 0.28]
        if not thin_indices:
            return None

        # Pick longest contiguous run (preferring closer to current_price)
        best_run: List[int] = []
        cur_run: List[int] = []
        for idx in thin_indices:
            if not cur_run or idx == cur_run[-1] + 1:
                cur_run.append(idx)
            else:
                if len(cur_run) > len(best_run):
                    best_run = cur_run
                cur_run = [idx]
        if len(cur_run) > len(best_run):
            best_run = cur_run

        if len(best_run) < 2:
            return None

        start_idx, end_idx = best_run[0], best_run[-1]
        if side == "ABOVE":
            p_low = current_price + start_idx * bucket_size
            p_high = current_price + (end_idx + 1) * bucket_size
        else:
            p_high = current_price - start_idx * bucket_size
            p_low = max(0.0, current_price - (end_idx + 1) * bucket_size)

        avg_run_usd = sum(bucket_usd[i] for i in best_run) / max(1, len(best_run))
        thinness_ratio = 1.0 - _clamp(avg_run_usd / max(1.0, median_usd), 0.0, 1.0)
        score = int(round(_clamp(45.0 + len(best_run) * 8.0 + thinness_ratio * 22.0, 45.0, 92.0)))
        return {
            "price_low": round(p_low, 8),
            "price_high": round(p_high, 8),
            "center_price": round((p_low + p_high) * 0.5, 8),
            "side": side,
            "kind": "AIR_POCKET",
            "severity": "NO_TRADE" if score >= 72 else "CAUTION",
            "score": score,
            "label": f"AIR POCKET {'▲' if side == 'ABOVE' else '▼'}",
            "reason": f"Thin {'Ask' if side == 'ABOVE' else 'Bid'} depth ({int(round((1.0 - thinness_ratio) * 100))}% of median) across {len(best_run)} bands",
        }

    bands: List[Dict[str, Any]] = []
    reasons: List[str] = []
    max_score = 0

    for side, lvls in (("ABOVE", asks), ("BELOW", bids)):
        band = _scan_side(lvls, side)
        if band:
            bands.append(band)
            reasons.append(band["reason"])
            max_score = max(max_score, int(band["score"]))

    return bands, max_score, reasons


def _detect_cascade_bands(
    current_price: float,
    atr: float,
    sl_cluster_map: Optional[Dict[str, Any]],
    liquidation_pools: Optional[List[Dict[str, Any]]],
) -> Tuple[List[Dict[str, Any]], int, List[str]]:
    """
    Detect concentrated Stop-Loss + Liquidation Pool cascade zones near current_price.
    """
    if current_price <= 0.0 or atr <= 0.0:
        return [], 0, []

    max_dist = max(atr * 4.0, current_price * 0.025)
    bands: List[Dict[str, Any]] = []
    reasons: List[str] = []
    max_score = 0

    above_clusters = list((sl_cluster_map or {}).get("above_clusters") or [])
    below_clusters = list((sl_cluster_map or {}).get("below_clusters") or [])

    def _eval_side(clusters: List[Dict[str, Any]], liq_side: str, side: str) -> None:
        nonlocal max_score
        best_cluster = None
        best_usd = 0.0
        for c in clusters:
            px = float(c.get("price", 0.0) or 0.0)
            usd = float(c.get("estimated_usd", 0.0) or 0.0)
            if px <= 0.0 or usd <= 0.0:
                continue
            if abs(px - current_price) > max_dist:
                continue
            if usd > best_usd:
                best_usd = usd
                best_cluster = c

        liq_near_usd = 0.0
        for p in (liquidation_pools or []):
            if not isinstance(p, dict) or p.get("is_sweeping"):
                continue
            px = float(p.get("price", 0.0) or 0.0)
            usd = float(p.get("estimated_usd", 0.0) or 0.0) - float(p.get("depleted_usd", 0.0) or 0.0)
            if px <= 0.0 or usd <= 0.0:
                continue
            if str(p.get("side", "")) == liq_side and abs(px - current_price) <= max_dist:
                liq_near_usd += usd

        combined_usd = best_usd + liq_near_usd
        if combined_usd < 150_000.0 and not best_cluster:
            return

        if best_cluster:
            c_px = float(best_cluster["price"])
        else:
            c_px = current_price + (atr * 1.4 if side == "ABOVE" else -atr * 1.4)

        prox_atr = abs(c_px - current_price) / max(1e-12, atr)
        if prox_atr > 3.5:
            return

        half_w = max(atr * 0.35, current_price * 0.0012)
        score = int(
            round(
                _clamp(
                    42.0
                    + (18.0 if prox_atr <= 1.5 else 8.0)
                    + min(25.0, math.log10(max(10_000.0, combined_usd)) * 3.2),
                    40.0,
                    90.0,
                )
            )
        )
        if score < 58:
            return

        fmt_m = (
            f"${combined_usd / 1_000_000:.1f}M"
            if combined_usd >= 1_000_000
            else f"${combined_usd / 1_000:.0f}K"
        )
        reason = f"Cascade Magnet {'above' if side == 'ABOVE' else 'below'} ({fmt_m} SL/Liq @ {prox_atr:.1f}×ATR)"
        bands.append(
            {
                "price_low": round(max(0.0, c_px - half_w), 8),
                "price_high": round(c_px + half_w, 8),
                "center_price": round(c_px, 8),
                "side": side,
                "kind": "CASCADE_MAGNET",
                "severity": "NO_TRADE" if score >= 72 else "CAUTION",
                "score": score,
                "label": f"CASCADE {'▲' if side == 'ABOVE' else '▼'} {fmt_m}",
                "reason": reason,
            }
        )
        reasons.append(reason)
        max_score = max(max_score, score)

    _eval_side(above_clusters, "SHORT_LIQ", "ABOVE")
    _eval_side(below_clusters, "LONG_LIQ", "BELOW")
    return bands, max_score, reasons


def _classify_news_reaction(
    sentiment: str,
    o: float,
    h: float,
    l: float,
    cl: float,
    direction: str,
) -> Tuple[str, str, str]:
    """
    Classify the market's reaction to Positive / Negative news into an actionable
    'Buy the News / Sell the Hype' trading signal.
    Returns `(reaction_signal, reaction_label, reaction_bias)`.
    """
    sent_l = str(sentiment or "Neutral").strip().lower()
    is_pos = "pos" in sent_l or "bull" in sent_l
    is_neg = "neg" in sent_l or "bear" in sent_l

    bar_range = max(1e-12, h - l)
    upper_wick_pct = (h - max(o, cl)) / bar_range
    lower_wick_pct = (min(o, cl) - l) / bar_range

    if is_pos:
        if direction == "DUMP" or upper_wick_pct >= 0.42:
            return ("SELL_THE_HYPE", "⚠ SELL THE HYPE", "SHORT")
        return ("BUY_THE_NEWS", "🚀 BUY NEWS", "LONG")

    if is_neg:
        if direction == "PUMP" or lower_wick_pct >= 0.42:
            return ("BUY_THE_FEAR", "💎 BUY THE FEAR", "LONG")
        return ("SELL_THE_NEWS", "🔻 SELL NEWS", "SHORT")

    return (
        "MOMENTUM_PUMP" if direction == "PUMP" else "MOMENTUM_DUMP",
        "⚡ BULL SHOCK" if direction == "PUMP" else "⚡ BEAR SHOCK",
        "NEUTRAL",
    )


def _correlate_spike_news_candles(
    candles: List[Dict[str, Any]],
    atr: float,
    macro_events: Optional[List[Dict[str, Any]]],
    news_items: Optional[List[Dict[str, Any]]],
) -> List[Dict[str, Any]]:
    """
    Exness-style Historical & Live Candle Spike/Dump Attribution:
    Scans ALL loaded candles for abnormal shock candles (>= 1.85x ATR range or
    >= 1.45x ATR body) plus exact Macro Event candles, links them to real
    Macroeconomic Calendar releases or Historical/Live Crypto News headlines,
    and classifies Positive/Negative sentiment into 'Buy the News / Sell the Hype' signals.
    """
    n = len(candles)
    if n < 10 or atr <= 0.0:
        return []

    parsed_macros: List[Tuple[int, Dict[str, Any]]] = []
    for ev in (macro_events or []):
        if not isinstance(ev, dict):
            continue
        ts = _parse_utc_timestamp_sec(ev.get("timestamp") or ev.get("date"))
        if ts:
            parsed_macros.append((ts, ev))

    parsed_news: List[Tuple[int, Dict[str, Any]]] = []
    for item in (news_items or []):
        if not isinstance(item, dict):
            continue
        ts = _parse_utc_timestamp_sec(
            item.get("timestamp") or item.get("published_on") or item.get("published_at") or item.get("created_at")
        )
        title = str(item.get("title") or item.get("content") or "").strip()
        if ts and title:
            parsed_news.append((ts, item))

    bar_step = 900
    if n >= 2:
        t1 = int(candles[-1].get("time", 0) or 0)
        t0 = int(candles[-2].get("time", 0) or 0)
        if t1 > t0:
            bar_step = max(60, min(86400, t1 - t0))

    trs: List[float] = []
    for i in range(n):
        c = candles[i]
        h = float(c["high"])
        l = float(c["low"])
        pc = float(candles[i - 1]["close"]) if i > 0 else float(c["open"])
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))

    vols = [float(c.get("volume", 0.0) or 0.0) for c in candles]
    scan_start = 14 if n > 14 else 1
    markers: List[Dict[str, Any]] = []
    used_news_keys: set[str] = set()

    for i in range(scan_start, n):
        c = candles[i]
        o = float(c["open"])
        h = float(c["high"])
        l = float(c["low"])
        cl = float(c["close"])
        t_sec = int(c["time"])
        if o <= 0.0 or cl <= 0.0:
            continue

        local_atr = sum(trs[max(0, i - 14) : i]) / max(1, min(14, i))
        ref_atr = max(local_atr, atr * 0.45, o * 0.0007)
        bar_range = h - l
        body_move = abs(cl - o)
        range_ratio = bar_range / ref_atr
        body_ratio = body_move / ref_atr

        avg_vol = sum(vols[max(0, i - 20) : i]) / max(1, min(20, i))
        vol_ratio = (vols[i] / avg_vol) if avg_vol > 0 else 1.0

        direction = "PUMP" if cl >= o else "DUMP"
        move_pct = ((cl - o) / o) * 100.0
        marker_price = h if direction == "PUMP" else l
        move_atr_ratio = round(max(range_ratio, body_ratio), 2)

        # 1) Exact Macro Calendar match (marks candle even on moderate >= 1.0x ATR reaction)
        matched_macro: Optional[Tuple[int, Dict[str, Any]]] = None
        best_macro_dist = 10**9
        macro_window = max(bar_step, 900)
        for ev_ts, ev in parsed_macros:
            diff = ev_ts - t_sec
            if -300 <= diff <= macro_window + 300:
                d = abs(diff)
                if d < best_macro_dist:
                    best_macro_dist = d
                    matched_macro = (ev_ts, ev)

        if matched_macro is not None and (range_ratio >= 1.0 or body_ratio >= 0.8):
            ev_ts, ev = matched_macro
            macro_sent = "Positive" if direction == "PUMP" else "Negative"
            r_sig, r_lbl, r_bias = _classify_news_reaction(macro_sent, o, h, l, cl, direction)
            markers.append(
                {
                    "candle_time": t_sec,
                    "price": marker_price,
                    "direction": direction,
                    "move_atr_ratio": move_atr_ratio,
                    "move_pct": round(move_pct, 2),
                    "category": "MACRO",
                    "impact": str(ev.get("impact") or "High"),
                    "title": str(ev.get("event") or "Macro Release"),
                    "source": str(ev.get("source") or "Economic Calendar"),
                    "sentiment": macro_sent,
                    "sentiment_score": 0.65 if macro_sent == "Positive" else -0.65,
                    "reaction_signal": r_sig,
                    "reaction_label": r_lbl,
                    "reaction_bias": r_bias,
                    "actual": ev.get("actual"),
                    "forecast": ev.get("forecast"),
                    "summary": _clean_summary(
                        f"Scheduled {ev.get('impact') or 'High'}-impact macroeconomic release ({ev.get('event') or 'Macro Event'}). "
                        f"Actual: {ev.get('actual') or 'Pending'} | Forecast: {ev.get('forecast') or '--'} | Previous: {ev.get('previous') or '--'}."
                    ),
                    "url": None,
                    "event_time": ev_ts,
                }
            )
            continue

        is_spike = (range_ratio >= 1.85) or (body_ratio >= 1.45) or (range_ratio >= 1.50 and vol_ratio >= 2.0)
        if not is_spike:
            continue

        # 2) Historical / Live Crypto News match (asymmetric window: news often prints shortly after spike)
        pre_win = max(900, bar_step)
        post_win = max(3600, bar_step * 2)
        matched_news: Optional[Tuple[int, Dict[str, Any], str]] = None
        best_news_score = -1.0
        for n_ts, item in parsed_news:
            diff = n_ts - t_sec
            if -pre_win <= diff <= post_win:
                n_key = str(item.get("id") or item.get("url") or item.get("title") or item.get("content") or "")
                if n_key in used_news_keys:
                    continue
                span = float(post_win if diff >= 0 else pre_win)
                closeness = 1.0 - (abs(diff) / max(1.0, span))
                sent = str(item.get("sentiment") or "Neutral").lower()
                sent_bonus = 0.20 if ("pos" in sent or "neg" in sent) else 0.0
                dir_bonus = 0.15 if ((direction == "PUMP" and "pos" in sent) or (direction == "DUMP" and "neg" in sent)) else 0.0
                sc = closeness + sent_bonus + dir_bonus
                if sc > best_news_score:
                    best_news_score = sc
                    matched_news = (n_ts, item, n_key)

        if matched_news is not None:
            n_ts, item, n_key = matched_news
            used_news_keys.add(n_key)
            title_txt = str(item.get("title") or item.get("content") or "Market News").strip()[:120]
            raw_sent = str(item.get("sentiment") or "Neutral")
            sent_score = float(item.get("sentiment_score", item.get("compound", 0.0)) or 0.0)
            r_sig, r_lbl, r_bias = _classify_news_reaction(raw_sent, o, h, l, cl, direction)
            markers.append(
                {
                    "candle_time": t_sec,
                    "price": marker_price,
                    "direction": direction,
                    "move_atr_ratio": move_atr_ratio,
                    "move_pct": round(move_pct, 2),
                    "category": "NEWS",
                    "impact": "High" if move_atr_ratio >= 2.4 else "Medium",
                    "title": title_txt,
                    "source": str(item.get("source") or "Live Wire"),
                    "sentiment": raw_sent,
                    "sentiment_score": round(sent_score, 3),
                    "reaction_signal": r_sig,
                    "reaction_label": r_lbl,
                    "reaction_bias": r_bias,
                    "actual": None,
                    "forecast": None,
                    "summary": _clean_summary(item.get("summary") or item.get("body") or item.get("description")),
                    "url": item.get("url"),
                    "event_time": n_ts,
                }
            )
        elif move_atr_ratio >= 2.4:
            markers.append(
                {
                    "candle_time": t_sec,
                    "price": marker_price,
                    "direction": direction,
                    "move_atr_ratio": move_atr_ratio,
                    "move_pct": round(move_pct, 2),
                    "category": "SHOCK",
                    "impact": "High",
                    "title": f"Sudden {'Pump' if direction == 'PUMP' else 'Dump'} Shock ({move_atr_ratio:.1f}×ATR)",
                    "source": "Orderflow Shock",
                    "sentiment": "Positive" if direction == "PUMP" else "Negative",
                    "sentiment_score": 0.5 if direction == "PUMP" else -0.5,
                    "reaction_signal": "MOMENTUM_PUMP" if direction == "PUMP" else "MOMENTUM_DUMP",
                    "reaction_label": "⚡ BULL SHOCK" if direction == "PUMP" else "⚡ BEAR SHOCK",
                    "reaction_bias": "NEUTRAL",
                    "actual": None,
                    "forecast": None,
                    "summary": f"Unscheduled rapid {'upward' if direction == 'PUMP' else 'downward'} orderflow shock ({move_atr_ratio:.1f}× ATR, {move_pct:+.2f}%) with no matching RSS/Macro headline in window — typically driven by liquidity sweep, cascade liquidation, or whale market order.",
                    "url": None,
                    "event_time": t_sec,
                }
            )

    return markers[-35:]


def compute_spike_hazard(
    *,
    candles: List[Dict[str, Any]],
    current_price: float,
    atr: float,
    squeeze_score: int = 0,
    is_squeezing: bool = False,
    orderbook: Optional[Dict[str, Any]] = None,
    live_force: Optional[Dict[str, Any]] = None,
    sl_cluster_map: Optional[Dict[str, Any]] = None,
    liquidation_pools: Optional[List[Dict[str, Any]]] = None,
    macro_events: Optional[List[Dict[str, Any]]] = None,
    news_items: Optional[List[Dict[str, Any]]] = None,
    now_ms: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Unified Spike Hazard & News Attribution engine (Python parity with `spikeHazardEngine.ts`).
    """
    now_sec = int((now_ms if now_ms is not None else time.time() * 1000.0) // 1000)
    safe_atr = max(float(atr or 0.0), float(current_price or 0.0) * 0.0008, 1e-12)

    reasons: List[str] = []
    danger_zones: List[Dict[str, Any]] = []

    # 1. Pre-Spike L2 Air-Pocket Bands
    ap_bands, ap_score, ap_reasons = _detect_air_pocket_bands(orderbook, current_price, safe_atr)
    danger_zones.extend(ap_bands)
    reasons.extend(ap_reasons)

    # 2. Pre-Spike Cascade Magnet (SL + Liq Clusters)
    cas_bands, cas_score, cas_reasons = _detect_cascade_bands(
        current_price, safe_atr, sl_cluster_map, liquidation_pools
    )
    danger_zones.extend(cas_bands)
    reasons.extend(cas_reasons)

    # 3. Coiled Squeeze + Live Flow Psychology Anomaly
    psych_score = 0
    lf_online = isinstance(live_force, dict) and live_force.get("source_status") != "OFFLINE"
    psych = live_force.get("psychology") if (lf_online and isinstance(live_force.get("psychology"), dict)) else None

    if is_squeezing and squeeze_score >= 60:
        psych_score += 22
        reasons.append(f"Coiled Volatility Squeeze ({squeeze_score}%)")

    if psych:
        wall_action = str(psych.get("wall_action") or "BALANCED")
        tape_vel = float(psych.get("tape_speed_ratio", 1.0) or 1.0)
        whale_tot = float(psych.get("whale_buy_usd", 0.0) or 0.0) + float(psych.get("whale_sell_usd", 0.0) or 0.0)
        whale_bias = abs(float(psych.get("whale_bias", 0.0) or 0.0))
        p_state = str(psych.get("psychology_state") or "BALANCED")

        if wall_action in ("ASK_PULLING", "BID_PULLING"):
            psych_score += 24
            reasons.append(f"L2 {'Ask' if wall_action == 'ASK_PULLING' else 'Bid'} Wall Pulling (thinning defense)")
        if tape_vel >= 2.2:
            psych_score += 20
            reasons.append(f"5s Tape Velocity Surge ({tape_vel:.1f}×)")
        if whale_tot >= 150_000.0 and whale_bias >= 0.35:
            psych_score += 18
            reasons.append("Whale Market Sweep Surge active")
        if p_state in ("ABSORBING_BULL", "ABSORBING_BEAR", "TRAPPED_BUYERS", "TRAPPED_SELLERS") and is_squeezing:
            psych_score += 12

    if lf_online and bool(live_force.get("is_conflict")):
        psych_score += 12
        reasons.append("Heavy Bid/Ask Orderflow Conflict")

    # 4. Live Flash-Shock Shield (Sudden spike ALREADY firing right now)
    flash_shock_active = False
    flash_shock_direction: Optional[str] = None
    flash_shock_atr_ratio = 0.0

    if candles and safe_atr > 0.0:
        last_bar = candles[-1]
        bar_open = float(last_bar.get("open", current_price) or current_price)
        bar_high = float(last_bar.get("high", current_price) or current_price)
        bar_low = float(last_bar.get("low", current_price) or current_price)
        bar_close = float(last_bar.get("close", current_price) or current_price)
        live_range_atr = (bar_high - bar_low) / safe_atr
        live_body_atr = abs(bar_close - bar_open) / safe_atr
        flash_shock_atr_ratio = round(max(live_range_atr, live_body_atr), 2)

        if live_range_atr >= 2.25 or live_body_atr >= 1.75:
            flash_shock_active = True
            flash_shock_direction = "UP" if bar_close >= bar_open else "DOWN"
            reasons.insert(
                0,
                f"FLASH SPIKE {flash_shock_direction} ({flash_shock_atr_ratio:.1f}×ATR live candle)",
            )

    # 5. Scheduled High-Impact Macro Blackout Window (+-15 min)
    macro_blackout_active = False
    upcoming_macro: Optional[Dict[str, Any]] = None
    best_upcoming_diff = 10**9

    for ev in (macro_events or []):
        if not isinstance(ev, dict):
            continue
        impact = str(ev.get("impact") or "").lower()
        if impact != "high":
            continue
        ev_ts = _parse_utc_timestamp_sec(ev.get("timestamp") or ev.get("date"))
        if not ev_ts:
            continue
        diff_sec = ev_ts - now_sec
        if -900 <= diff_sec <= 900:
            macro_blackout_active = True
            upcoming_macro = {
                "title": str(ev.get("event") or "High-Impact Macro Event"),
                "impact": "High",
                "minutes_away": round(diff_sec / 60.0, 1),
                "event_time": ev_ts,
                "forecast": ev.get("forecast"),
                "previous": ev.get("previous"),
                "actual": ev.get("actual"),
            }
            reasons.insert(0, f"Macro Blackout: {upcoming_macro['title']} ({int(round(diff_sec / 60.0)):+d}m)")
            break
        elif 900 < diff_sec <= 2700 and diff_sec < best_upcoming_diff:
            best_upcoming_diff = diff_sec
            upcoming_macro = {
                "title": str(ev.get("event") or "High-Impact Macro Event"),
                "impact": "High",
                "minutes_away": round(diff_sec / 60.0, 1),
                "event_time": ev_ts,
                "forecast": ev.get("forecast"),
                "previous": ev.get("previous"),
                "actual": ev.get("actual"),
            }

    # Combine deterministic Hazard Score (0-100)
    structural_score = max(ap_score, cas_score)
    if ap_score >= 55 and cas_score >= 55:
        structural_score = min(96, int(round(max(ap_score, cas_score) + min(ap_score, cas_score) * 0.25)))

    combined_raw = max(structural_score, int(round(structural_score * 0.62 + psych_score * 0.55)))
    if flash_shock_active:
        combined_raw = max(combined_raw, 90)
    if macro_blackout_active:
        combined_raw = max(combined_raw, 85)
    elif upcoming_macro is not None:
        combined_raw = max(combined_raw, 55)

    hazard_score = int(round(_clamp(float(combined_raw), 0.0, 100.0)))
    if flash_shock_active or macro_blackout_active or hazard_score >= 70:
        hazard_level = "NO_TRADE"
    elif hazard_score >= 45:
        hazard_level = "CAUTION"
    else:
        hazard_level = "LOW"

    should_veto = hazard_level == "NO_TRADE"

    if flash_shock_active:
        headline = f"⚡ FLASH SPIKE {flash_shock_direction} · FREEZE ENTRY"
    elif macro_blackout_active and upcoming_macro:
        headline = f"📅 MACRO WINDOW · {upcoming_macro['title'][:28]}"
    elif hazard_level == "NO_TRADE":
        headline = f"⛔ NO-TRADE ZONE · SPIKE RISK ({hazard_score}%)"
    elif hazard_level == "CAUTION":
        headline = f"⚠️ ELEVATED SPIKE RISK ({hazard_score}%)"
    else:
        headline = f"🛡️ SPIKE SHIELD CLEAR ({hazard_score}%)"

    # 6. Exness-style News/Macro Candle Attribution
    news_spike_markers = _correlate_spike_news_candles(
        candles=candles,
        atr=safe_atr,
        macro_events=macro_events,
        news_items=news_items,
    )

    # Sort danger bands by highest score first, keep top 3 to avoid chart clutter
    danger_zones.sort(key=lambda b: int(b.get("score", 0)), reverse=True)

    return {
        "active": True,
        "hazard_score": hazard_score,
        "hazard_level": hazard_level,
        "should_veto": should_veto,
        "flash_shock_active": flash_shock_active,
        "flash_shock_direction": flash_shock_direction,
        "flash_shock_atr_ratio": flash_shock_atr_ratio,
        "macro_blackout_active": macro_blackout_active,
        "upcoming_macro": upcoming_macro,
        "headline": headline,
        "reasons": reasons[:4],
        "danger_zones": danger_zones[:3],
        "news_spike_markers": news_spike_markers,
    }


def apply_spike_hazard_to_trading_zone(
    zone_result: Dict[str, Any],
    spike_hazard: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    if not zone_result or not isinstance(spike_hazard, dict):
        return zone_result
    out = dict(zone_result)
    out["spike_hazard"] = spike_hazard
    return out


class SpikeHazardService:
    """Async Redis-cached helper for Macro Calendar & Crypto News context (never blocks hot paths)."""

    _MEM_TTL_SEC = 120.0

    def __init__(self) -> None:
        self._mem_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    @staticmethod
    def _normalize_base_symbol(symbol: str = "BTC/USDT") -> str:
        base = str(symbol or "BTC").split("/")[0].split(":")[0].strip().upper()
        for quote in ("USDT", "USDC", "BUSD", "USD", "PERP"):
            if len(base) > len(quote) and base.endswith(quote):
                base = base[: -len(quote)]
                break
        return base or "BTC"

    async def fetch_news_macro_context(self, symbol: str = "BTC/USDT") -> Dict[str, Any]:
        base = self._normalize_base_symbol(symbol)

        now_mono = time.monotonic()
        cached_mem = self._mem_cache.get(base)
        if cached_mem and (now_mono - cached_mem[0]) < self._MEM_TTL_SEC:
            return cached_mem[1]

        from app.core.redis import redis_manager

        cache_key = f"adv_spike_news_ctx:v2:{base}"
        redis = redis_manager.get_redis()
        if redis:
            try:
                raw = await redis.get(cache_key)
                if raw:
                    s = raw.decode("utf-8", errors="ignore") if isinstance(raw, (bytes, bytearray)) else str(raw)
                    parsed = json.loads(s)
                    if isinstance(parsed, dict):
                        self._mem_cache[base] = (now_mono, parsed)
                        return parsed
            except Exception:
                pass

        from app.services.economic_service import economic_service
        from app.services.public_apis.http_cache import public_http
        from app.services.public_apis.news_social_provider import news_social_provider, _quick_vader

        async def _fetch_keyless_historical_wire() -> List[Dict[str, Any]]:
            """Keyless CryptoCompare public feed (~50 timestamped crypto articles spanning multi-day history)."""
            try:
                data = await public_http.fetch_json(
                    "https://min-api.cryptocompare.com/data/v2/news/",
                    provider="cryptocompare_public",
                    cache_key=f"public:cc_pub:news:{base}",
                    ttl_seconds=180,
                    params={"lang": "EN", "categories": base},
                    timeout=6.0,
                )
                raw_data = data.get("Data") if isinstance(data, dict) else None
                if not isinstance(raw_data, list):
                    return []
                out: List[Dict[str, Any]] = []
                for entry in raw_data[:60]:
                    if not isinstance(entry, dict):
                        continue
                    title = str(entry.get("title") or "").strip()
                    pub_ts = int(entry.get("published_on") or 0)
                    if not title or pub_ts <= 0:
                        continue
                    v = _quick_vader(title)
                    src_info = entry.get("source_info") or {}
                    out.append(
                        {
                            "id": f"ccpub_{entry.get('id') or pub_ts}",
                            "title": title,
                            "summary": _clean_summary(entry.get("body")),
                            "source": str(src_info.get("name") or entry.get("source") or "CryptoCompare"),
                            "url": entry.get("url") or entry.get("guid"),
                            "sentiment": v["label"],
                            "sentiment_score": v["compound"],
                            "timestamp": pub_ts,
                        }
                    )
                return out
            except Exception:
                return []

        def _fetch_db_historical_news() -> List[Dict[str, Any]]:
            try:
                from app.db.session import SessionLocal
                from app.models.education import EducationResource

                db = SessionLocal()
                try:
                    rows = (
                        db.query(EducationResource)
                        .filter(EducationResource.type == "News")
                        .order_by(EducationResource.published_at.desc())
                        .limit(180)
                        .all()
                    )
                    out: List[Dict[str, Any]] = []
                    for r in rows:
                        if not r.title or not r.published_at:
                            continue
                        dt = r.published_at
                        if dt.tzinfo is None:
                            dt = dt.replace(tzinfo=timezone.utc)
                        v = _quick_vader(r.title)
                        out.append(
                            {
                                "id": f"db_{r.id}",
                                "title": r.title.strip(),
                                "summary": _clean_summary(r.description),
                                "source": r.source or "News Archive",
                                "url": r.link,
                                "sentiment": v["label"],
                                "sentiment_score": v["compound"],
                                "timestamp": int(dt.timestamp()),
                            }
                        )
                    return out
                finally:
                    db.close()
            except Exception:
                return []

        macro_res, news_res, cc_pub_res, db_news_res = await asyncio.gather(
            economic_service.get_latest_indicators_async(),
            news_social_provider.get_cryptocompare_news(symbol=base, limit=80),
            _fetch_keyless_historical_wire(),
            asyncio.to_thread(_fetch_db_historical_news),
            return_exceptions=True,
        )

        macro_events: List[Dict[str, Any]] = []
        if isinstance(macro_res, list):
            for ev in macro_res:
                if not isinstance(ev, dict):
                    continue
                date_str = str(ev.get("date") or "")
                ts = _parse_utc_timestamp_sec(date_str)
                if ts is None:
                    continue
                macro_events.append(
                    {
                        "event": ev.get("event"),
                        "impact": ev.get("impact"),
                        "date": date_str,
                        "timestamp": ts,
                        "actual": ev.get("actual"),
                        "forecast": ev.get("forecast"),
                        "previous": ev.get("previous"),
                        "status": ev.get("status"),
                        "source": ev.get("source"),
                    }
                )

        news_items: List[Dict[str, Any]] = []
        seen_keys: set[str] = set()

        def _append_news(raw_list: Any) -> None:
            if not isinstance(raw_list, list):
                return
            for item in raw_list:
                if not isinstance(item, dict):
                    continue
                title = str(item.get("title") or item.get("content") or "").strip()
                if not title:
                    continue
                ts = _parse_utc_timestamp_sec(
                    item.get("timestamp") or item.get("published_at") or item.get("published_on")
                )
                if ts is None:
                    continue
                dedup_k = (str(item.get("url") or "").strip().lower() or title.lower()[:80])
                if dedup_k in seen_keys:
                    continue
                seen_keys.add(dedup_k)
                raw_sent = item.get("sentiment")
                raw_comp = item.get("sentiment_score", item.get("compound"))
                if not raw_sent or raw_comp is None:
                    v = _quick_vader(title)
                    raw_sent = raw_sent or v["label"]
                    raw_comp = v["compound"] if raw_comp is None else float(raw_comp)
                news_items.append(
                    {
                        "id": item.get("id"),
                        "title": title,
                        "summary": _clean_summary(item.get("summary") or item.get("body") or item.get("description")),
                        "source": item.get("source") or "Live Wire",
                        "url": item.get("url"),
                        "sentiment": str(raw_sent),
                        "sentiment_score": round(float(raw_comp or 0.0), 3),
                        "timestamp": ts,
                    }
                )

        _append_news(cc_pub_res)
        _append_news(news_res)
        _append_news(db_news_res)
        news_items.sort(key=lambda x: int(x.get("timestamp", 0)), reverse=True)

        payload = {
            "symbol": base,
            "macro_events": macro_events[:40],
            "news_items": news_items[:150],
            "fetched_at": int(time.time()),
        }
        self._mem_cache[base] = (now_mono, payload)
        if redis:
            try:
                await redis.setex(cache_key, 120, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload

    def get_cached_macro_only(self, symbol: str = "BTC/USDT") -> List[Dict[str, Any]]:
        """Non-blocking synchronous read of in-memory cached macro events for bot loops."""
        base = self._normalize_base_symbol(symbol)
        cached = self._mem_cache.get(base)
        if cached and isinstance(cached[1], dict):
            return list(cached[1].get("macro_events") or [])
        return []


spike_hazard_service = SpikeHazardService()
