"""
Modular Institutional Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Bookmap-Style FX) — Module #7.

Zero extra Exness REST calls: computes deterministically in O(N) over cached OHLC candles
(and optional cached higher-timeframe candles when already present in `forex_candle_cache`).

Synthesizes 5 institutional FX liquidity confluence pillars into a Bookmap-style thermal field:
  1. Equal Highs (EQH / Buy-Side Liquidity) & Equal Lows (EQL / Sell-Side Liquidity) stop clusters
  2. Unswept Session Highs/Lows (Asia / London / NY) & Previous Day High/Low (PDH / PDL)
  3. Institutional Psychological Round Numbers (.00 Big Figures, .50 Half Figures, Gold $10/$25/$50)
  4. Unmitigated Fair Value Gaps (Bullish & Bearish FVG / Institutional Imbalance Magnets)
  5. Horizontal Thermal Heatmap Density Bands (0-100%) + Stop-Hunt Gravity Magnet % (Up vs Down)
  6. Automated Bot Confirmation Gate (`evaluate_liquidity_heatmap_bot_confirmation`)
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
    to_exness_symbol,
)
from app.forex.services.footprint_engine import get_timeframe_seconds
from app.forex.services.quant.toxicity_vpin_engine import _clamp


def _compute_atr(candles: List[ForexCandle], period: int = 14) -> float:
    if not candles:
        return 0.0
    if len(candles) == 1:
        return max(0.0, candles[0].high - candles[0].low)
    trs: List[float] = []
    start = max(1, len(candles) - period)
    for i in range(start, len(candles)):
        c = candles[i]
        p = candles[i - 1]
        tr = max(c.high - c.low, abs(c.high - p.close), abs(c.low - p.close))
        trs.append(max(0.0, tr))
    return sum(trs) / len(trs) if trs else 0.0


def _get_round_number_steps(symbol: str, ref_price: float) -> Tuple[float, float]:
    """Return (major_round_step, half_round_step) tailored to FX, Metals, Indices, and Crypto CFDs."""
    s = to_exness_symbol(symbol)
    if s.startswith("BTC"):
        return 1000.0, 500.0
    if s.startswith("ETH"):
        return 100.0, 50.0
    if s.startswith("XAU"):
        return 50.0, 25.0
    if s.startswith("XAG"):
        return 1.0, 0.5
    if s.startswith("US30") or s.startswith("NAS100") or s.startswith("USTEC"):
        return 500.0, 250.0
    if "JPY" in s:
        return 1.00, 0.50
    if ref_price > 100.0:
        return 1.00, 0.50
    return 0.0100, 0.0050


def _detect_eqh_eql_pools(
    candles: List[ForexCandle],
    atr: float,
    pip_size: float,
    decimals: int,
    pivot_len: int = 3,
) -> List[Dict[str, Any]]:
    """
    Detect Equal Highs (EQH -> Buy-Side Stop Clusters) and Equal Lows (EQL -> Sell-Side Stop Clusters).
    Only retains clusters that have NOT been convincingly swept afterward.
    """
    n = len(candles)
    L = max(2, min(int(pivot_len or 3), 5))
    if n < L * 2 + 5:
        return []

    tol = max(atr * 0.32, pip_size * 2.5)
    sweep_pad = max(pip_size * 0.8, atr * 0.08)

    highs: List[Tuple[int, int, float]] = []
    lows: List[Tuple[int, int, float]] = []

    for i in range(L, n - L):
        hi_w = max(candles[j].high for j in range(i - L, i + L + 1))
        lo_w = min(candles[j].low for j in range(i - L, i + L + 1))
        if candles[i].high >= hi_w and (candles[i].high > candles[i - 1].high or candles[i].high > candles[i + 1].high):
            if not highs or (i - highs[-1][0]) >= L:
                highs.append((i, candles[i].time, candles[i].high))
        if candles[i].low <= lo_w and (candles[i].low < candles[i - 1].low or candles[i].low < candles[i + 1].low):
            if not lows or (i - lows[-1][0]) >= L:
                lows.append((i, candles[i].time, candles[i].low))

    pools: List[Dict[str, Any]] = []

    def _cluster_swings(swings: List[Tuple[int, int, float]], is_high: bool) -> None:
        used = [False] * len(swings)
        for i in range(len(swings)):
            if used[i]:
                continue
            idx_a, t_a, px_a = swings[i]
            group = [(idx_a, t_a, px_a)]
            used[i] = True
            for j in range(i + 1, len(swings)):
                if used[j]:
                    continue
                idx_b, t_b, px_b = swings[j]
                if abs(px_b - px_a) <= tol:
                    group.append((idx_b, t_b, px_b))
                    used[j] = True
            if len(group) < 2:
                continue

            level_px = max(g[2] for g in group) if is_high else min(g[2] for g in group)
            first_t = group[0][1]
            last_idx = group[-1][0]

            # Check whether subsequent price action already swept this EQH/EQL cluster
            swept = False
            for k in range(last_idx + 1, n):
                if is_high and candles[k].high > level_px + sweep_pad:
                    swept = True
                    break
                if not is_high and candles[k].low < level_px - sweep_pad:
                    swept = True
                    break
            if swept:
                continue

            touches = len(group)
            base_strength = min(98.0, 66.0 + (touches - 2) * 14.0)
            pools.append(
                {
                    "price": round(level_px, decimals),
                    "side": "BSL" if is_high else "SSL",
                    "source": "EQH" if is_high else "EQL",
                    "strength": round(base_strength, 1),
                    "touches": touches,
                    "start_time": first_t,
                    "status": "UNTAPPED",
                    "label": f"{'EQH' if is_high else 'EQL'} ({touches}×)",
                }
            )

    _cluster_swings(highs, is_high=True)
    _cluster_swings(lows, is_high=False)
    return pools


def _detect_session_and_pd_pools(
    candles: List[ForexCandle],
    pip_size: float,
    decimals: int,
    tf_sec: int,
) -> List[Dict[str, Any]]:
    """Extract Untapped Previous Day High/Low (PDH/PDL), Session High/Low (intraday),
    or auto-promoted Previous Week High/Low (PWH/PWL on 1d) & Previous Month High/Low (on 1w)."""
    if not candles:
        return []

    n = len(candles)
    sweep_pad = pip_size * 0.6
    pools: List[Dict[str, Any]] = []

    def _is_untapped(level: float, start_idx: int, is_high: bool) -> bool:
        for k in range(start_idx, n):
            if is_high and candles[k].high > level + sweep_pad:
                return False
            if not is_high and candles[k].low < level - sweep_pad:
                return False
        return True

    # Auto-promotion for Daily (1d -> PWH/PWL) and Weekly (1w -> PMH/PML) charts
    if tf_sec >= 86400:
        grouped: Dict[str, List[Tuple[int, ForexCandle]]] = {}
        for idx, c in enumerate(candles):
            dt = datetime.fromtimestamp(c.time, tz=timezone.utc)
            if tf_sec >= 604800:
                g_key = dt.strftime("%Y-%m")
                hi_tag, lo_tag, src_hi, src_lo = "PMH · BSL", "PML · SSL", "PMH", "PML"
            else:
                iso_y, iso_w, _ = dt.isocalendar()
                g_key = f"{iso_y}-W{iso_w:02d}"
                hi_tag, lo_tag, src_hi, src_lo = "PWH · BSL", "PWL · SSL", "PWH", "PWL"
            grouped.setdefault(g_key, []).append((idx, c))

        ordered_keys = sorted(grouped.keys())
        if len(ordered_keys) >= 2:
            prev_bars = grouped[ordered_keys[-2]]
            hi_e = max(prev_bars, key=lambda x: x[1].high)
            lo_e = min(prev_bars, key=lambda x: x[1].low)
            after_idx = prev_bars[-1][0] + 1
            if _is_untapped(hi_e[1].high, after_idx, is_high=True):
                pools.append(
                    {
                        "price": round(hi_e[1].high, decimals),
                        "side": "BSL",
                        "source": src_hi,
                        "strength": 94.0,
                        "touches": 1,
                        "start_time": hi_e[1].time,
                        "status": "UNTAPPED",
                        "label": hi_tag,
                    }
                )
            if _is_untapped(lo_e[1].low, after_idx, is_high=False):
                pools.append(
                    {
                        "price": round(lo_e[1].low, decimals),
                        "side": "SSL",
                        "source": src_lo,
                        "strength": 94.0,
                        "touches": 1,
                        "start_time": lo_e[1].time,
                        "status": "UNTAPPED",
                        "label": lo_tag,
                    }
                )
        return pools

    by_day: Dict[str, List[Tuple[int, datetime, ForexCandle]]] = {}
    for idx, c in enumerate(candles):
        dt = datetime.fromtimestamp(c.time, tz=timezone.utc)
        by_day.setdefault(dt.strftime("%Y-%m-%d"), []).append((idx, dt, c))

    days = sorted(by_day.keys())

    # 1. Previous Day High / Low (PDH / PDL)
    if len(days) >= 2:
        prev_day_bars = by_day[days[-2]]
        hi_entry = max(prev_day_bars, key=lambda x: x[2].high)
        lo_entry = min(prev_day_bars, key=lambda x: x[2].low)
        after_prev_idx = prev_day_bars[-1][0] + 1

        if _is_untapped(hi_entry[2].high, after_prev_idx, is_high=True):
            pools.append(
                {
                    "price": round(hi_entry[2].high, decimals),
                    "side": "BSL",
                    "source": "PDH",
                    "strength": 92.0,
                    "touches": 1,
                    "start_time": hi_entry[2].time,
                    "status": "UNTAPPED",
                    "label": "PDH · BSL",
                }
            )
        if _is_untapped(lo_entry[2].low, after_prev_idx, is_high=False):
            pools.append(
                {
                    "price": round(lo_entry[2].low, decimals),
                    "side": "SSL",
                    "source": "PDL",
                    "strength": 92.0,
                    "touches": 1,
                    "start_time": lo_entry[2].time,
                    "status": "UNTAPPED",
                    "label": "PDL · SSL",
                }
            )

    # 2. Recent Session Highs / Lows (Asia 00-07, London 07-12, NY 12-21 UTC) over last 2 trading days
    sess_defs = [("ASIA", 0, 7, 82.0), ("LONDON", 7, 12, 86.0), ("NY", 12, 21, 86.0)]
    for dk in days[-2:]:
        day_bars = by_day[dk]
        for s_name, h_start, h_end, base_w in sess_defs:
            s_bars = [b for b in day_bars if h_start <= b[1].hour < h_end]
            if len(s_bars) < 2:
                continue
            # Only consider completed sessions (current bar must be past the session end)
            last_s_idx = s_bars[-1][0]
            if last_s_idx >= n - 2:
                continue
            hi_b = max(s_bars, key=lambda x: x[2].high)
            lo_b = min(s_bars, key=lambda x: x[2].low)
            if _is_untapped(hi_b[2].high, last_s_idx + 1, is_high=True):
                pools.append(
                    {
                        "price": round(hi_b[2].high, decimals),
                        "side": "BSL",
                        "source": f"{s_name}_H",
                        "strength": base_w,
                        "touches": 1,
                        "start_time": hi_b[2].time,
                        "status": "UNTAPPED",
                        "label": f"{s_name} HIGH",
                    }
                )
            if _is_untapped(lo_b[2].low, last_s_idx + 1, is_high=False):
                pools.append(
                    {
                        "price": round(lo_b[2].low, decimals),
                        "side": "SSL",
                        "source": f"{s_name}_L",
                        "strength": base_w,
                        "touches": 1,
                        "start_time": lo_b[2].time,
                        "status": "UNTAPPED",
                        "label": f"{s_name} LOW",
                    }
                )

    return pools


def _detect_round_number_pools(
    symbol: str,
    spot_price: float,
    atr: float,
    decimals: int,
    anchor_time: int,
) -> List[Dict[str, Any]]:
    """Generate Institutional Psychological Round Number pools (.00 Big Figures & .50 Half Figures)."""
    if spot_price <= 0:
        return []
    major_step, half_step = _get_round_number_steps(symbol, spot_price)
    if half_step <= 0:
        return []

    span = max(atr * 5.0, major_step * 1.6)
    lo_bound = spot_price - span
    hi_bound = spot_price + span

    first_idx = math.floor(lo_bound / half_step)
    last_idx = math.ceil(hi_bound / half_step)
    # Guard against degenerate step sizes
    if last_idx - first_idx > 24:
        first_idx = math.floor((spot_price - major_step * 3) / half_step)
        last_idx = math.ceil((spot_price + major_step * 3) / half_step)

    pools: List[Dict[str, Any]] = []
    for k in range(first_idx, last_idx + 1):
        lvl = round(k * half_step, decimals)
        if lvl <= 0:
            continue
        is_major = (k % 2 == 0)
        pools.append(
            {
                "price": lvl,
                "side": "BSL" if lvl >= spot_price else "SSL",
                "source": "ROUND_00" if is_major else "ROUND_50",
                "strength": 76.0 if is_major else 56.0,
                "touches": 1,
                "start_time": anchor_time,
                "status": "UNTAPPED",
                "label": f"RN {lvl:.{decimals}f}" + (" (.00)" if is_major else " (.50)"),
            }
        )
    return pools


def _detect_unmitigated_fvgs(
    candles: List[ForexCandle],
    atr: float,
    pip_size: float,
    decimals: int,
) -> List[Dict[str, Any]]:
    """
    Detect unmitigated 3-candle Institutional Fair Value Gaps (Bullish & Bearish FVG).
    Marks FVGs mitigated once subsequent candles fill past 65% of the gap.
    """
    n = len(candles)
    if n < 5:
        return []
    min_gap = max(atr * 0.24, pip_size * 1.8)
    fvgs: List[Dict[str, Any]] = []

    for i in range(max(2, n - 120), n):
        c0 = candles[i - 2]
        c2 = candles[i]

        # Bullish FVG: c2.low > c0.high
        if c2.low > c0.high + min_gap:
            gap_lo = c0.high
            gap_hi = c2.low
            mit_level = gap_hi - (gap_hi - gap_lo) * 0.65
            mitigated = any(candles[k].low <= mit_level for k in range(i + 1, n))
            if not mitigated:
                fvgs.append(
                    {
                        "start_time": candles[i - 1].time,
                        "top_price": round(gap_hi, decimals),
                        "bottom_price": round(gap_lo, decimals),
                        "mid_price": round((gap_hi + gap_lo) * 0.5, decimals),
                        "direction": "BULL_FVG",
                        "size_pips": round((gap_hi - gap_lo) / pip_size, 1) if pip_size > 0 else 0.0,
                        "strength": round(_clamp(55.0 + ((gap_hi - gap_lo) / max(atr, pip_size)) * 22.0, 55.0, 92.0), 1),
                    }
                )

        # Bearish FVG: c2.high < c0.low
        elif c2.high < c0.low - min_gap:
            gap_lo = c2.high
            gap_hi = c0.low
            mit_level = gap_lo + (gap_hi - gap_lo) * 0.65
            mitigated = any(candles[k].high >= mit_level for k in range(i + 1, n))
            if not mitigated:
                fvgs.append(
                    {
                        "start_time": candles[i - 1].time,
                        "top_price": round(gap_hi, decimals),
                        "bottom_price": round(gap_lo, decimals),
                        "mid_price": round((gap_hi + gap_lo) * 0.5, decimals),
                        "direction": "BEAR_FVG",
                        "size_pips": round((gap_hi - gap_lo) / pip_size, 1) if pip_size > 0 else 0.0,
                        "strength": round(_clamp(55.0 + ((gap_hi - gap_lo) / max(atr, pip_size)) * 22.0, 55.0, 92.0), 1),
                    }
                )

    return fvgs[-12:]


def _merge_confluent_pools(
    raw_pools: List[Dict[str, Any]],
    merge_tol: float,
    spot_price: float,
    pip_size: float,
    decimals: int,
) -> List[Dict[str, Any]]:
    """
    Merge nearby liquidity pools within `merge_tol` into super-confluent institutional magnets
    (e.g. EQH + PDH + Round .00 at the exact same price boosts strength up to 100%!).
    """
    if not raw_pools:
        return []
    ordered = sorted(raw_pools, key=lambda p: p["price"])
    merged: List[Dict[str, Any]] = []

    for p in ordered:
        if merged and abs(p["price"] - merged[-1]["price"]) <= merge_tol:
            cur = merged[-1]
            # Weighted average price favoring stronger pool
            w1, w2 = cur["strength"], p["strength"]
            cur["price"] = round((cur["price"] * w1 + p["price"] * w2) / max(1.0, w1 + w2), decimals)
            cur["strength"] = round(min(100.0, max(w1, w2) + min(w1, w2) * 0.28), 1)
            cur["touches"] = cur["touches"] + p["touches"]
            cur["start_time"] = min(cur["start_time"], p["start_time"])
            if p["source"] not in cur["source"]:
                cur["source"] = f"{cur['source']}+{p['source']}"
            pretty_src = (
                ".00"
                if p["source"] == "ROUND_00"
                else (".50" if p["source"] == "ROUND_50" else p["source"].replace("_", " "))
            )
            if pretty_src not in cur["label"] and len(cur["label"]) < 24:
                cur["label"] = f"{cur['label']} + {pretty_src}"
            cur["side"] = "BSL" if cur["price"] >= spot_price else "SSL"
        else:
            copy_p = dict(p)
            copy_p["side"] = "BSL" if copy_p["price"] >= spot_price else "SSL"
            merged.append(copy_p)

    # Enrich with signed distance in pips from current spot
    for m in merged:
        dist_pips = round((m["price"] - spot_price) / pip_size, 1) if pip_size > 0 else 0.0
        m["distance_pips"] = dist_pips

    merged.sort(key=lambda x: x["strength"], reverse=True)
    return merged[:22]


def build_liquidity_heatmap_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    htf_candles: Optional[List[ForexCandle]] = None,
    spot_override: Optional[float] = None,
    num_bands: int = 56,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build Bookmap-Style Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap snapshot.
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)
    bands_n = max(24, min(int(num_bands or 56), 96))

    if not candles or len(candles) < 8:
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "decimals": decimals,
            "pip_size": pip_size,
            "is_simulated": is_simulated,
            "thermal_bands": [],
            "pools": [],
            "fvgs": [],
            "summary": {
                "spot_price": 0.0,
                "atr_pips": 0.0,
                "upward_gravity_pct": 50.0,
                "downward_gravity_pct": 50.0,
                "magnet_bias": "BALANCED",
                "nearest_bsl_price": 0.0,
                "nearest_bsl_pips": 0.0,
                "nearest_bsl_heat": 0.0,
                "nearest_bsl_label": "NONE",
                "nearest_ssl_price": 0.0,
                "nearest_ssl_pips": 0.0,
                "nearest_ssl_heat": 0.0,
                "nearest_ssl_label": "NONE",
                "total_pools_count": 0,
                "eqh_eql_count": 0,
                "unmitigated_fvg_count": 0,
                "recommended_action": "WAIT FOR CANDLES",
            },
        }

    sorted_c = sorted(candles, key=lambda c: c.time)
    work_c = sorted_c[-260:]
    spot = float(spot_override) if (spot_override and math.isfinite(spot_override) and spot_override > 0) else work_c[-1].close
    atr = max(_compute_atr(work_c, period=14), pip_size * 3.0)
    atr_pips = round(atr / pip_size, 1) if pip_size > 0 else 0.0

    # 1. Collect all 4 liquidity confluence sources
    eq_pools = _detect_eqh_eql_pools(work_c, atr=atr, pip_size=pip_size, decimals=decimals, pivot_len=3)
    sess_pools = _detect_session_and_pd_pools(work_c, pip_size=pip_size, decimals=decimals, tf_sec=tf_sec)
    # Optional HTF confluence (e.g. 1h/4h EQH/EQL if cached)
    if htf_candles and len(htf_candles) >= 12:
        htf_sorted = sorted(htf_candles, key=lambda c: c.time)[-120:]
        htf_atr = max(_compute_atr(htf_sorted, period=14), atr)
        for hp in _detect_eqh_eql_pools(htf_sorted, atr=htf_atr, pip_size=pip_size, decimals=decimals, pivot_len=2):
            hp["source"] = f"HTF_{hp['source']}"
            hp["strength"] = min(98.0, hp["strength"] + 8.0)
            hp["label"] = f"HTF {hp['label']}"
            eq_pools.append(hp)

    anchor_t = work_c[max(0, len(work_c) - 60)].time
    rn_pools = _detect_round_number_pools(canon_sym, spot_price=spot, atr=atr, decimals=decimals, anchor_time=anchor_t)
    fvgs = _detect_unmitigated_fvgs(work_c, atr=atr, pip_size=pip_size, decimals=decimals)

    raw_pools = eq_pools + sess_pools + rn_pools
    merge_tol = max(atr * 0.22, pip_size * 2.0)
    pools = _merge_confluent_pools(raw_pools, merge_tol=merge_tol, spot_price=spot, pip_size=pip_size, decimals=decimals)

    # 2. Construct Bookmap-Style Horizontal Thermal Heatmap Density Field
    recent_hi = max(c.high for c in work_c[-120:])
    recent_lo = min(c.low for c in work_c[-120:])
    grid_lo = min(recent_lo, spot) - atr * 1.4
    grid_hi = max(recent_hi, spot) + atr * 1.4
    if grid_hi <= grid_lo:
        grid_hi = grid_lo + max(atr * 4.0, pip_size * 20.0)

    band_step = (grid_hi - grid_lo) / float(bands_n)
    kernel_sigma = max(band_step * 1.15, atr * 0.16)
    inv_2sig2 = 1.0 / max(1e-12, 2.0 * kernel_sigma * kernel_sigma)

    band_raw_heat = [0.0] * bands_n
    band_sources: List[List[str]] = [[] for _ in range(bands_n)]

    # Deposit Gaussian thermal liquidity from pools
    for p in pools:
        px = p["price"]
        w = p["strength"]
        for bi in range(bands_n):
            center = grid_lo + (bi + 0.5) * band_step
            d = center - px
            if abs(d) <= kernel_sigma * 3.0:
                contrib = w * math.exp(-(d * d) * inv_2sig2)
                band_raw_heat[bi] += contrib
                if contrib >= 20.0 and p["source"] not in band_sources[bi]:
                    band_sources[bi].append(p["source"])

    # Deposit thermal gravity from Unmitigated FVGs
    for f in fvgs:
        f_lo = f["bottom_price"]
        f_hi = f["top_price"]
        w = f["strength"] * 0.65
        for bi in range(bands_n):
            center = grid_lo + (bi + 0.5) * band_step
            if f_lo - band_step * 0.5 <= center <= f_hi + band_step * 0.5:
                band_raw_heat[bi] += w
                if f["direction"] not in band_sources[bi]:
                    band_sources[bi].append(f["direction"])

    # Mild wick-rejection liquidity residue from recent candles (institutional stop-sweep footprints)
    for c in work_c[-90:]:
        body_hi = max(c.open, c.close)
        body_lo = min(c.open, c.close)
        if c.high - body_hi >= atr * 0.35:
            bi = int(_clamp((c.high - grid_lo) / band_step, 0, bands_n - 1))
            band_raw_heat[bi] += 14.0
        if body_lo - c.low >= atr * 0.35:
            bi = int(_clamp((c.low - grid_lo) / band_step, 0, bands_n - 1))
            band_raw_heat[bi] += 14.0

    max_heat = max(band_raw_heat) if band_raw_heat else 1.0
    norm_denom = max(max_heat, 65.0)
    thermal_bands: List[Dict[str, Any]] = []
    for bi in range(bands_n):
        heat_pct = round(_clamp((band_raw_heat[bi] / norm_denom) * 100.0, 0.0, 100.0), 1)
        if heat_pct < 12.0:
            continue
        p_lo = round(grid_lo + bi * band_step, decimals)
        p_hi = round(grid_lo + (bi + 1) * band_step, decimals)
        p_mid = round((p_lo + p_hi) * 0.5, decimals)
        thermal_bands.append(
            {
                "price_low": p_lo,
                "price_high": p_hi,
                "price_mid": p_mid,
                "heat_pct": heat_pct,
                "side": "BSL" if p_mid >= spot else "SSL",
                "tag": "+".join(band_sources[bi][:2]) if band_sources[bi] else "LIQ",
            }
        )

    # 3. Compute Stop-Hunt Gravity Magnet % (Upward BSL Pull vs Downward SSL Pull)
    pull_up = 0.0
    pull_down = 0.0
    bsl_candidates: List[Dict[str, Any]] = []
    ssl_candidates: List[Dict[str, Any]] = []
    scale_pips = max(atr_pips, 6.0)

    for p in pools:
        d_pips = p["distance_pips"]
        abs_d = abs(d_pips)
        if abs_d > scale_pips * 6.0:
            continue
        gravity = p["strength"] / (1.0 + math.pow(abs_d / scale_pips, 1.35))
        if d_pips > 0:
            pull_up += gravity
            bsl_candidates.append(p)
        elif d_pips < 0:
            pull_down += gravity
            ssl_candidates.append(p)

    for f in fvgs:
        d_pips = (f["mid_price"] - spot) / pip_size if pip_size > 0 else 0.0
        abs_d = abs(d_pips)
        if abs_d > scale_pips * 5.0:
            continue
        gravity = (f["strength"] * 0.6) / (1.0 + math.pow(abs_d / scale_pips, 1.35))
        if d_pips > 0:
            pull_up += gravity
        elif d_pips < 0:
            pull_down += gravity

    total_pull = pull_up + pull_down
    if total_pull > 1e-6:
        up_pct = round((pull_up / total_pull) * 100.0, 1)
        dn_pct = round(100.0 - up_pct, 1)
    else:
        up_pct = 50.0
        dn_pct = 50.0

    if up_pct >= 60.0:
        magnet_bias = "BULL_MAGNET_UP"
    elif dn_pct >= 60.0:
        magnet_bias = "BEAR_MAGNET_DOWN"
    else:
        magnet_bias = "BALANCED"

    # Identify nearest high-gravity BSL above spot & SSL below spot (rank by gravity = strength / distance)
    def _best_magnet(cands: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not cands:
            return None
        return max(cands, key=lambda x: x["strength"] / (1.0 + abs(x["distance_pips"]) / scale_pips))

    near_bsl = _best_magnet(bsl_candidates)
    near_ssl = _best_magnet(ssl_candidates)

    if magnet_bias == "BULL_MAGNET_UP" and near_bsl:
        rec = f"LIQUIDITY MAGNET UP ({up_pct:.0f}%) -> TARGET {near_bsl['label']} (+{near_bsl['distance_pips']:.1f}p)"
    elif magnet_bias == "BEAR_MAGNET_DOWN" and near_ssl:
        rec = f"LIQUIDITY MAGNET DOWN ({dn_pct:.0f}%) -> TARGET {near_ssl['label']} ({near_ssl['distance_pips']:.1f}p)"
    else:
        rec = "BALANCED LIQUIDITY BOOK · WATCH SWEEP"

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "decimals": decimals,
        "pip_size": pip_size,
        "is_simulated": is_simulated,
        "thermal_bands": thermal_bands,
        "pools": pools,
        "fvgs": fvgs,
        "summary": {
            "spot_price": round(spot, decimals),
            "atr_pips": atr_pips,
            "upward_gravity_pct": up_pct,
            "downward_gravity_pct": dn_pct,
            "magnet_bias": magnet_bias,
            "nearest_bsl_price": near_bsl["price"] if near_bsl else 0.0,
            "nearest_bsl_pips": near_bsl["distance_pips"] if near_bsl else 0.0,
            "nearest_bsl_heat": near_bsl["strength"] if near_bsl else 0.0,
            "nearest_bsl_label": near_bsl["label"] if near_bsl else "NONE",
            "nearest_ssl_price": near_ssl["price"] if near_ssl else 0.0,
            "nearest_ssl_pips": near_ssl["distance_pips"] if near_ssl else 0.0,
            "nearest_ssl_heat": near_ssl["strength"] if near_ssl else 0.0,
            "nearest_ssl_label": near_ssl["label"] if near_ssl else "NONE",
            "total_pools_count": len(pools),
            "eqh_eql_count": len(eq_pools),
            "unmitigated_fvg_count": len(fvgs),
            "recommended_action": rec,
        },
    }


def evaluate_liquidity_heatmap_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    candles: List[ForexCandle],
    mode: str = "balanced",
    spot_override: Optional[float] = None,
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate (Module #7 — Liquidity Magnet & Stop-Hunt Wall Gate):
    Modes:
      - 'magnet_align': requires Liquidity Gravity to pull in the bot's direction (>= 56%)
      - 'avoid_wall': blocks firing straight into a major BSL/SSL wall within 0.45 * ATR
      - 'balanced': blocks extreme counter-gravity (<= 32%) AND blocks firing into an extreme
                    (>= 85% heat) opposing wall within 0.35 * ATR
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    norm_mode = str(mode or "balanced").strip().lower()
    snap = build_liquidity_heatmap_snapshot(
        broker=broker,
        symbol=symbol,
        timeframe=timeframe,
        candles=candles[-220:] if len(candles) > 220 else candles,
        spot_override=spot_override,
    )
    s = snap["summary"]
    up_g = float(s["upward_gravity_pct"])
    dn_g = float(s["downward_gravity_pct"])
    atr_p = max(float(s["atr_pips"]), 4.0)
    bsl_dist = abs(float(s["nearest_bsl_pips"]))
    bsl_heat = float(s["nearest_bsl_heat"])
    ssl_dist = abs(float(s["nearest_ssl_pips"]))
    ssl_heat = float(s["nearest_ssl_heat"])

    metrics = {
        "upward_gravity_pct": up_g,
        "downward_gravity_pct": dn_g,
        "magnet_bias": s["magnet_bias"],
        "nearest_bsl_pips": s["nearest_bsl_pips"],
        "nearest_ssl_pips": s["nearest_ssl_pips"],
        "mode": norm_mode,
    }

    if norm_mode == "magnet_align":
        if norm_sig == "buy" and up_g < 56.0:
            return (
                False,
                f"Liquidity Magnet Gate blocked BUY — Upward gravity {up_g:.0f}% < 56% ({s['magnet_bias']})",
                metrics,
            )
        if norm_sig == "sell" and dn_g < 56.0:
            return (
                False,
                f"Liquidity Magnet Gate blocked SELL — Downward gravity {dn_g:.0f}% < 56% ({s['magnet_bias']})",
                metrics,
            )

    if norm_mode == "avoid_wall":
        if norm_sig == "buy" and bsl_heat >= 75.0 and 0 < bsl_dist <= atr_p * 0.45:
            return (
                False,
                f"Liquidity Wall Gate blocked BUY — Major BSL wall {s['nearest_bsl_label']} only +{bsl_dist:.1f}p overhead",
                metrics,
            )
        if norm_sig == "sell" and ssl_heat >= 75.0 and 0 < ssl_dist <= atr_p * 0.45:
            return (
                False,
                f"Liquidity Wall Gate blocked SELL — Major SSL wall {s['nearest_ssl_label']} only -{ssl_dist:.1f}p below",
                metrics,
            )

    if norm_mode == "balanced":
        if norm_sig == "buy" and up_g <= 32.0:
            return (
                False,
                f"Liquidity Heatmap Gate blocked BUY — Heavy downward Stop-Hunt gravity ({dn_g:.0f}%)",
                metrics,
            )
        if norm_sig == "sell" and dn_g <= 32.0:
            return (
                False,
                f"Liquidity Heatmap Gate blocked SELL — Heavy upward Stop-Hunt gravity ({up_g:.0f}%)",
                metrics,
            )
        if norm_sig == "buy" and bsl_heat >= 85.0 and 0 < bsl_dist <= atr_p * 0.35:
            return (
                False,
                f"Liquidity Heatmap Gate blocked BUY directly into {s['nearest_bsl_label']} wall (+{bsl_dist:.1f}p)",
                metrics,
            )
        if norm_sig == "sell" and ssl_heat >= 85.0 and 0 < ssl_dist <= atr_p * 0.35:
            return (
                False,
                f"Liquidity Heatmap Gate blocked SELL directly into {s['nearest_ssl_label']} wall (-{ssl_dist:.1f}p)",
                metrics,
            )

    return (
        True,
        f"Liquidity Heatmap Gate confirmed {norm_sig.upper()} (Gravity ▲{up_g:.0f}% / ▼{dn_g:.0f}%, Pools={s['total_pools_count']})",
        metrics,
    )
