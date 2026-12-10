"""
Modular Institutional Auto SMT Divergence, Triangular Synthetic Fair-Value, Lead-Lag Radar,
and 8-Currency Strength Matrix Engine (Module #6).

Leverages multi-symbol `/ws/ticks` cache and cached candles (12+ pairs) with minimal/zero
extra Exness REST calls:
  1. Automatic ICT / Institutional SMT Divergence Detection (e.g., EUR/USD <-> GBP/USD,
     XAU/USD <-> XAG/USD, USD/CHF <-> inverse EUR/USD, BTC/USD <-> ETH/USD)
  2. Triangular Synthetic Fair-Value & Cross-Pair Dislocation / Lead-Lag Radar
  3. G8 8-Currency Strength Matrix (USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF)
  4. Automated Bot Confirmation Gate (`evaluate_smt_bot_confirmation`) for ForexBotLab
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from app.forex.services.base_broker import (
    ForexCandle,
    ForexTick,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)
from app.forex.services.quant.toxicity_vpin_engine import _clamp, _median

G8_CURRENCIES: Tuple[str, ...] = ("USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF")

# Standard institutional SMT correlated sister pairs: symbol -> (peer_symbol, correlation_sign)
SMT_PEER_MAP: Dict[str, Tuple[str, int]] = {
    "EUR/USD": ("GBP/USD", 1),
    "GBP/USD": ("EUR/USD", 1),
    "AUD/USD": ("NZD/USD", 1),
    "NZD/USD": ("AUD/USD", 1),
    "USD/CHF": ("EUR/USD", -1),
    "USD/JPY": ("EUR/JPY", 1),
    "USD/CAD": ("USD/CHF", 1),
    "EUR/JPY": ("GBP/JPY", 1),
    "GBP/JPY": ("EUR/JPY", 1),
    "AUD/JPY": ("EUR/JPY", 1),
    "EUR/GBP": ("EUR/USD", 1),
    "EUR/CHF": ("EUR/USD", 1),
    "XAU/USD": ("XAG/USD", 1),
    "XAG/USD": ("XAU/USD", 1),
    "BTC/USD": ("ETH/USD", 1),
    "ETH/USD": ("BTC/USD", 1),
    "US30/USD": ("NAS100/USD", 1),
    "NAS100/USD": ("US30/USD", 1),
}

# Triangular Synthetic Fair-Value recipes: symbol -> list of (leg_a, leg_b, op)
# op == "mul": synthetic = leg_a * leg_b
# op == "div": synthetic = leg_a / leg_b
TRIANGULAR_RECIPES: Dict[str, List[Tuple[str, str, str]]] = {
    "EUR/GBP": [("EUR/USD", "GBP/USD", "div"), ("EUR/JPY", "GBP/JPY", "div")],
    "EUR/JPY": [("EUR/USD", "USD/JPY", "mul"), ("EUR/GBP", "GBP/JPY", "mul")],
    "GBP/JPY": [("GBP/USD", "USD/JPY", "mul"), ("EUR/JPY", "EUR/GBP", "div")],
    "AUD/JPY": [("AUD/USD", "USD/JPY", "mul")],
    "EUR/USD": [("EUR/GBP", "GBP/USD", "mul"), ("EUR/JPY", "USD/JPY", "div")],
    "GBP/USD": [("EUR/USD", "EUR/GBP", "div"), ("GBP/JPY", "USD/JPY", "div")],
    "USD/JPY": [("EUR/JPY", "EUR/USD", "div"), ("GBP/JPY", "GBP/USD", "div")],
    "AUD/USD": [("AUD/JPY", "USD/JPY", "div")],
    "EUR/CHF": [("EUR/USD", "USD/CHF", "mul")],
    "USD/CHF": [("EUR/CHF", "EUR/USD", "div")],
}

# Core 12-pair basket for 8-currency G8 strength matrix
STRENGTH_BASKET_PAIRS: Tuple[str, ...] = (
    "EUR/USD",
    "GBP/USD",
    "USD/JPY",
    "USD/CHF",
    "AUD/USD",
    "USD/CAD",
    "NZD/USD",
    "EUR/GBP",
    "EUR/JPY",
    "GBP/JPY",
    "AUD/JPY",
    "EUR/CHF",
)


def resolve_smt_peer(symbol: str, peer_override: Optional[str] = None) -> Tuple[str, int]:
    """Return (canonical_peer_symbol, expected_correlation_sign [+1 or -1])."""
    canon = to_canonical_pair(symbol)
    if peer_override:
        ov = to_canonical_pair(peer_override)
        if ov and ov != canon:
            # Determine sign if known inverse pair
            if (canon == "USD/CHF" and ov in ("EUR/USD", "GBP/USD")) or (
                ov == "USD/CHF" and canon in ("EUR/USD", "GBP/USD")
            ):
                return ov, -1
            return ov, 1
    if canon in SMT_PEER_MAP:
        return SMT_PEER_MAP[canon]
    if canon.endswith("/USD"):
        return ("GBP/USD" if canon == "EUR/USD" else "EUR/USD"), 1
    if canon.startswith("USD/"):
        return ("USD/JPY" if canon == "USD/CHF" else "USD/CHF"), 1
    if canon.endswith("/JPY"):
        return "EUR/JPY", 1
    return "EUR/USD", 1


def _pearson_corr(xs: List[float], ys: List[float]) -> float:
    n = min(len(xs), len(ys))
    if n < 5:
        return 0.0
    mx = sum(xs[:n]) / n
    my = sum(ys[:n]) / n
    num = sum((xs[i] - mx) * (ys[i] - my) for i in range(n))
    dx = math.sqrt(sum((xs[i] - mx) ** 2 for i in range(n)))
    dy = math.sqrt(sum((ys[i] - my) ** 2 for i in range(n)))
    if dx <= 1e-12 or dy <= 1e-12:
        return 0.0
    return _clamp(num / (dx * dy), -1.0, 1.0)


def _compute_lead_lag(
    p_rets: List[float],
    q_rets: List[float],
    corr_sign: int,
) -> Tuple[float, str, int]:
    """
    Estimate rolling correlation and lead-lag between primary returns `p_rets` and peer returns `q_rets`.
    Returns (corr_0, lead_lag_status, best_lag_bars) where:
      - lag > 0 means primary leads peer by `lag` bars
      - lag < 0 means peer leads primary by `abs(lag)` bars
    """
    n = min(len(p_rets), len(q_rets))
    if n < 12:
        return 0.0, "SYNCED", 0

    adj_q = [r * corr_sign for r in q_rets[-n:]]
    p_sl = p_rets[-n:]
    c0 = _pearson_corr(p_sl, adj_q)
    c_p_leads = _pearson_corr(p_sl[:-1], adj_q[1:])
    c_q_leads = _pearson_corr(p_sl[1:], adj_q[:-1])

    if c_p_leads > c0 + 0.08 and c_p_leads > c_q_leads + 0.05:
        return round(c0 * corr_sign, 3), "PRIMARY_LEADING", 1
    if c_q_leads > c0 + 0.08 and c_q_leads > c_p_leads + 0.05:
        return round(c0 * corr_sign, 3), "PEER_LEADING", -1
    return round(c0 * corr_sign, 3), "SYNCED", 0


def _detect_smt_divergences(
    primary: List[ForexCandle],
    peer: List[ForexCandle],
    peer_symbol: str,
    corr_sign: int,
    decimals: int,
    pivot_len: int = 3,
) -> Tuple[List[Dict[str, Any]], float, str]:
    """
    Align `primary` and `peer` by timestamp and detect institutional SMT Divergences
    (both Bearish High SMT and Bullish Low SMT, supporting positive & inverse correlation peers).
    """
    if len(primary) < 15 or len(peer) < 15:
        return [], 0.0, "SYNCED"

    peer_by_t = {c.time: c for c in peer}
    aligned: List[Tuple[ForexCandle, ForexCandle]] = []
    for c in primary:
        pc = peer_by_t.get(c.time)
        if pc is not None:
            aligned.append((c, pc))

    if len(aligned) < 15:
        return [], 0.0, "SYNCED"

    p_bars = [a[0] for a in aligned]
    q_bars = [a[1] for a in aligned]
    n = len(p_bars)

    p_rets = [math.log(p_bars[i].close / p_bars[i - 1].close) for i in range(1, n) if p_bars[i].close > 0 and p_bars[i - 1].close > 0]
    q_rets = [math.log(q_bars[i].close / q_bars[i - 1].close) for i in range(1, n) if q_bars[i].close > 0 and q_bars[i - 1].close > 0]
    corr_val, lead_lag_status, _ = _compute_lead_lag(p_rets[-60:], q_rets[-60:], corr_sign)

    L = max(2, min(int(pivot_len or 3), 5))
    swing_highs: List[int] = []
    swing_lows: List[int] = []

    for i in range(L, n - L):
        win_hi = max(p_bars[j].high for j in range(i - L, i + L + 1))
        win_lo = min(p_bars[j].low for j in range(i - L, i + L + 1))
        if p_bars[i].high >= win_hi and (p_bars[i].high > p_bars[i - 1].high or p_bars[i].high > p_bars[i + 1].high):
            if not swing_highs or (i - swing_highs[-1]) >= L:
                swing_highs.append(i)
        if p_bars[i].low <= win_lo and (p_bars[i].low < p_bars[i - 1].low or p_bars[i].low < p_bars[i + 1].low):
            if not swing_lows or (i - swing_lows[-1]) >= L:
                swing_lows.append(i)

    def _peer_extreme(idx: int, want_high: bool) -> float:
        lo_i = max(0, idx - 2)
        hi_i = min(n, idx + 3)
        if want_high:
            return max(q_bars[k].high for k in range(lo_i, hi_i))
        return min(q_bars[k].low for k in range(lo_i, hi_i))

    smt_lines: List[Dict[str, Any]] = []

    # 1. Bearish SMT (Swing Highs)
    for k in range(1, len(swing_highs)):
        i1 = swing_highs[k - 1]
        i2 = swing_highs[k]
        span = i2 - i1
        if span < 3 or span > 55:
            continue
        ph1, ph2 = p_bars[i1].high, p_bars[i2].high
        if ph1 <= 0:
            continue
        p_diff_pct = (ph2 - ph1) / ph1

        if corr_sign >= 0:
            qh1 = _peer_extreme(i1, want_high=True)
            qh2 = _peer_extreme(i2, want_high=True)
            if qh1 <= 0:
                continue
            q_diff_pct = (qh2 - qh1) / qh1
            # Classic Bearish SMT: Primary makes HH while Peer makes LH (or Peer sweeps HH while Primary fails)
            is_smt = (p_diff_pct > 0.00015 and q_diff_pct < -0.00015) or (
                p_diff_pct < -0.00015 and q_diff_pct > 0.00015
            )
            peer_action = f"{peer_symbol} LH" if q_diff_pct < 0 else f"{peer_symbol} HH"
        else:
            # Inverse correlation (e.g. USD/CHF vs EUR/USD): Primary HH should align with Peer LL
            ql1 = _peer_extreme(i1, want_high=False)
            ql2 = _peer_extreme(i2, want_high=False)
            if ql1 <= 0:
                continue
            q_diff_pct = (ql2 - ql1) / ql1
            is_smt = (p_diff_pct > 0.00015 and q_diff_pct > 0.00015) or (
                p_diff_pct < -0.00015 and q_diff_pct < -0.00015
            )
            peer_action = f"{peer_symbol} HL" if q_diff_pct > 0 else f"{peer_symbol} LL"

        if is_smt:
            spread_bps = abs(p_diff_pct - corr_sign * q_diff_pct) * 10000.0
            strength = round(_clamp(spread_bps * 2.2, 20.0, 100.0), 1)
            is_recent = (n - 1 - i2) <= 18
            smt_lines.append(
                {
                    "start_time": p_bars[i1].time,
                    "start_price": round(ph1, decimals),
                    "end_time": p_bars[i2].time,
                    "end_price": round(ph2, decimals),
                    "kind": "BEARISH_SMT",
                    "peer_symbol": peer_symbol,
                    "peer_action": peer_action,
                    "strength_score": strength,
                    "is_recent": is_recent,
                    "label": f"BEAR SMT ({peer_action})",
                }
            )

    # 2. Bullish SMT (Swing Lows)
    for k in range(1, len(swing_lows)):
        i1 = swing_lows[k - 1]
        i2 = swing_lows[k]
        span = i2 - i1
        if span < 3 or span > 55:
            continue
        pl1, pl2 = p_bars[i1].low, p_bars[i2].low
        if pl1 <= 0:
            continue
        p_diff_pct = (pl2 - pl1) / pl1

        if corr_sign >= 0:
            ql1 = _peer_extreme(i1, want_high=False)
            ql2 = _peer_extreme(i2, want_high=False)
            if ql1 <= 0:
                continue
            q_diff_pct = (ql2 - ql1) / ql1
            is_smt = (p_diff_pct < -0.00015 and q_diff_pct > 0.00015) or (
                p_diff_pct > 0.00015 and q_diff_pct < -0.00015
            )
            peer_action = f"{peer_symbol} HL" if q_diff_pct > 0 else f"{peer_symbol} LL"
        else:
            qh1 = _peer_extreme(i1, want_high=True)
            qh2 = _peer_extreme(i2, want_high=True)
            if qh1 <= 0:
                continue
            q_diff_pct = (qh2 - qh1) / qh1
            is_smt = (p_diff_pct < -0.00015 and q_diff_pct < -0.00015) or (
                p_diff_pct > 0.00015 and q_diff_pct > 0.00015
            )
            peer_action = f"{peer_symbol} LH" if q_diff_pct < 0 else f"{peer_symbol} HH"

        if is_smt:
            spread_bps = abs(p_diff_pct - corr_sign * q_diff_pct) * 10000.0
            strength = round(_clamp(spread_bps * 2.2, 20.0, 100.0), 1)
            is_recent = (n - 1 - i2) <= 18
            smt_lines.append(
                {
                    "start_time": p_bars[i1].time,
                    "start_price": round(pl1, decimals),
                    "end_time": p_bars[i2].time,
                    "end_price": round(pl2, decimals),
                    "kind": "BULLISH_SMT",
                    "peer_symbol": peer_symbol,
                    "peer_action": peer_action,
                    "strength_score": strength,
                    "is_recent": is_recent,
                    "label": f"BULL SMT ({peer_action})",
                }
            )

    smt_lines.sort(key=lambda x: x["end_time"])
    return smt_lines[-12:], corr_val, lead_lag_status


def _compute_triangular_synthetic_fv(
    symbol: str,
    spot_price: float,
    pip_size: float,
    decimals: int,
    live_prices: Dict[str, float],
    primary_candles: List[ForexCandle],
    peer_candles: Optional[List[ForexCandle]] = None,
    peer_symbol: Optional[str] = None,
    candles_by_symbol: Optional[Dict[str, List[ForexCandle]]] = None,
    live_tick_symbols: Optional[set] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Compute Triangular Synthetic Fair-Value from live cross-pair quotes (preferring recipes
    whose both legs are present in the same live L1 WebSocket stream to eliminate cross-feed
    broker-vs-public quote offsets!) plus historical synthetic curve points when leg candles exist.
    """
    canon = to_canonical_pair(symbol)
    default_out = {
        "available": False,
        "formula": "N/A",
        "spot_price": round(spot_price, decimals) if spot_price > 0 else 0.0,
        "synthetic_price": round(spot_price, decimals) if spot_price > 0 else 0.0,
        "dislocation_pips": 0.0,
        "dislocation_bps": 0.0,
        "signal": "FAIR",
    }
    if spot_price <= 0 or pip_size <= 0:
        return default_out, []

    live_set = live_tick_symbols or set()
    recipes = list(TRIANGULAR_RECIPES.get(canon, []))
    # Prioritize recipes where BOTH legs are live L1 ticks from the same broker stream
    recipes.sort(
        key=lambda r: (
            0 if (r[0] in live_set and r[1] in live_set) else (1 if (r[0] in live_set or r[1] in live_set) else 2)
        )
    )
    for leg_a, leg_b, op in recipes:
        pa = live_prices.get(leg_a)
        pb = live_prices.get(leg_b)
        if pa and pb and pa > 0 and pb > 0:
            synth = (pa * pb) if op == "mul" else (pa / pb)
            formula = f"{leg_a} × {leg_b}" if op == "mul" else f"{leg_a} ÷ {leg_b}"
            # Guard against extreme stale cross-feed glitches (>1.5% impossible FX arb)
            if abs(synth - spot_price) / spot_price > 0.015:
                continue
            diff_pips = round((synth - spot_price) / pip_size, 2)
            diff_bps = round(((synth - spot_price) / spot_price) * 10000.0, 2)
            if diff_pips >= 0.8 or diff_bps >= 1.8:
                sig = "UNDERVALUED_BUY"
            elif diff_pips <= -0.8 or diff_bps <= -1.8:
                sig = "OVERVALUED_SELL"
            else:
                sig = "FAIR"

            # Build historical synthetic curve when both leg candle series are cached
            series_pts: List[Dict[str, Any]] = []
            if candles_by_symbol and leg_a in candles_by_symbol and leg_b in candles_by_symbol:
                map_a = {c.time: c.close for c in candles_by_symbol[leg_a]}
                map_b = {c.time: c.close for c in candles_by_symbol[leg_b]}
                for c in primary_candles[-120:]:
                    ca = map_a.get(c.time)
                    cb = map_b.get(c.time)
                    if ca and cb and ca > 0 and cb > 0:
                        sv = (ca * cb) if op == "mul" else (ca / cb)
                        series_pts.append({"time": c.time, "value": round(sv, decimals)})

            return (
                {
                    "available": True,
                    "formula": formula,
                    "spot_price": round(spot_price, decimals),
                    "synthetic_price": round(synth, decimals),
                    "dislocation_pips": diff_pips,
                    "dislocation_bps": diff_bps,
                    "signal": sig,
                },
                series_pts,
            )

    # Ratio Fair-Value fallback for Metals (XAU/XAG) or Crypto (BTC/ETH) using rolling median ratio
    if peer_candles and peer_symbol and len(primary_candles) >= 20 and len(peer_candles) >= 20:
        peer_map = {c.time: c.close for c in peer_candles}
        ratios: List[float] = []
        aligned_pairs: List[Tuple[int, float, float]] = []
        for c in primary_candles[-80:]:
            pc = peer_map.get(c.time)
            if pc and pc > 0 and c.close > 0:
                ratios.append(c.close / pc)
                aligned_pairs.append((c.time, c.close, pc))
        if len(ratios) >= 12:
            med_ratio = _median(ratios)
            cur_peer_px = live_prices.get(peer_symbol) or aligned_pairs[-1][2]
            synth = cur_peer_px * med_ratio
            diff_pips = round((synth - spot_price) / pip_size, 2)
            diff_bps = round(((synth - spot_price) / spot_price) * 10000.0, 2)
            if diff_bps >= 12.0:
                sig = "UNDERVALUED_BUY"
            elif diff_bps <= -12.0:
                sig = "OVERVALUED_SELL"
            else:
                sig = "FAIR"
            series_pts = [
                {"time": ts, "value": round(pc * med_ratio, decimals)}
                for ts, _, pc in aligned_pairs
            ]
            return (
                {
                    "available": True,
                    "formula": f"{peer_symbol} × MedRatio({med_ratio:.2f})",
                    "spot_price": round(spot_price, decimals),
                    "synthetic_price": round(synth, decimals),
                    "dislocation_pips": diff_pips,
                    "dislocation_bps": diff_bps,
                    "signal": sig,
                },
                series_pts,
            )

    return default_out, []


def compute_currency_strength_matrix(
    pair_returns_bps: Dict[str, float],
) -> List[Dict[str, Any]]:
    """
    Decompose multi-pair log-returns (in basis points) into an 8-Currency Strength Matrix
    (USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF) normalized cleanly to 0..100 (50 = neutral).
    """
    accum: Dict[str, List[float]] = {ccy: [] for ccy in G8_CURRENCIES}
    for raw_pair, ret_bps in pair_returns_bps.items():
        if not math.isfinite(ret_bps):
            continue
        canon = to_canonical_pair(raw_pair)
        if "/" not in canon:
            continue
        base, quote = canon.split("/", 1)
        if base in accum and quote in accum:
            clipped = _clamp(ret_bps, -250.0, 250.0)
            accum[base].append(clipped)
            accum[quote].append(-clipped)

    raw_scores: Dict[str, float] = {}
    for ccy in G8_CURRENCIES:
        vals = accum[ccy]
        raw_scores[ccy] = (sum(vals) / len(vals)) if vals else 0.0

    # Zero-center across G8 so relative strength is strictly balanced around 50.0
    mean_all = sum(raw_scores.values()) / len(G8_CURRENCIES)
    centered = {ccy: raw_scores[ccy] - mean_all for ccy in G8_CURRENCIES}
    max_abs = max((abs(v) for v in centered.values()), default=1.0)
    scale = max(25.0, max_abs)

    items: List[Dict[str, Any]] = []
    for ccy in G8_CURRENCIES:
        bps = centered[ccy]
        score = round(_clamp(50.0 + (bps / scale) * 45.0, 2.0, 98.0), 1)
        status = "STRONG" if score >= 62.0 else ("WEAK" if score <= 38.0 else "NEUTRAL")
        items.append(
            {
                "currency": ccy,
                "score": score,
                "delta_bps": round(bps, 1),
                "pairs_used": len(accum[ccy]),
                "status": status,
                "rank": 0,
            }
        )

    items.sort(key=lambda x: x["score"], reverse=True)
    for idx, item in enumerate(items):
        item["rank"] = idx + 1
    return items


def _extract_pair_returns_bps(
    live_ticks: Dict[str, ForexTick],
    candles_by_symbol: Dict[str, List[ForexCandle]],
    lookback_bars: int = 16,
) -> Tuple[Dict[str, float], Dict[str, float]]:
    """
    Build (live_prices, pair_returns_bps) across all available pairs from cached candles
    and live WS ticks. Returns bps over the last `lookback_bars` (default 16 bars).
    """
    live_prices: Dict[str, float] = {}
    pair_returns_bps: Dict[str, float] = {}

    for sym, bars in candles_by_symbol.items():
        canon = to_canonical_pair(sym)
        if not bars:
            continue
        sorted_b = sorted(bars, key=lambda c: c.time)
        ref_bar = sorted_b[max(0, len(sorted_b) - 1 - lookback_bars)]
        cur_px = sorted_b[-1].close
        tick = live_ticks.get(canon)
        if tick and math.isfinite(tick.mid) and tick.mid > 0:
            cur_px = tick.mid
        live_prices[canon] = cur_px
        if ref_bar.open > 0 and cur_px > 0:
            pair_returns_bps[canon] = math.log(cur_px / ref_bar.open) * 10000.0

    # Ensure any live tick without candles still feeds Triangular Synthetic Fair-Value
    for sym, tick in live_ticks.items():
        canon = to_canonical_pair(sym)
        if canon not in live_prices and tick and math.isfinite(tick.mid) and tick.mid > 0:
            live_prices[canon] = tick.mid

    return live_prices, pair_returns_bps


def build_cross_pair_smt_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    primary_candles: List[ForexCandle],
    peer_candles: Optional[List[ForexCandle]] = None,
    peer_symbol_override: Optional[str] = None,
    live_ticks: Optional[Dict[str, ForexTick]] = None,
    candles_by_symbol: Optional[Dict[str, List[ForexCandle]]] = None,
    pivot_len: int = 3,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build complete Module #6 snapshot:
      - Auto SMT Divergence trendlines & active bias
      - Triangular Synthetic Fair-Value & Lead-Lag Radar
      - 8-Currency Institutional Strength Matrix (G8)
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    peer_sym, corr_sign = resolve_smt_peer(canon_sym, peer_override=peer_symbol_override)

    ticks_map: Dict[str, ForexTick] = {}
    for k, v in (live_ticks or {}).items():
        ticks_map[to_canonical_pair(k)] = v

    candles_map: Dict[str, List[ForexCandle]] = {}
    for k, v in (candles_by_symbol or {}).items():
        if v:
            candles_map[to_canonical_pair(k)] = v
    if primary_candles:
        candles_map[canon_sym] = primary_candles
    if peer_candles:
        candles_map[peer_sym] = peer_candles

    p_sorted = sorted(primary_candles, key=lambda c: c.time) if primary_candles else []
    q_sorted = sorted(peer_candles or candles_map.get(peer_sym) or [], key=lambda c: c.time)

    # 1. Auto SMT Divergence + Correlation + Lead-Lag
    smt_lines, corr_val, lead_lag_status = _detect_smt_divergences(
        primary=p_sorted[-180:],
        peer=q_sorted[-180:],
        peer_symbol=peer_sym,
        corr_sign=corr_sign,
        decimals=decimals,
        pivot_len=pivot_len,
    )

    recent_smts = [s for s in smt_lines if s["is_recent"]]
    active_smt = recent_smts[-1]["kind"] if recent_smts else "NONE"
    active_smt_strength = recent_smts[-1]["strength_score"] if recent_smts else 0.0

    # 2. Live prices & 8-Currency Strength Matrix
    live_prices, pair_returns_bps = _extract_pair_returns_bps(ticks_map, candles_map, lookback_bars=16)
    strength_matrix = compute_currency_strength_matrix(pair_returns_bps)
    strength_by_ccy = {item["currency"]: item["score"] for item in strength_matrix}

    base_ccy, quote_ccy = canon_sym.split("/", 1) if "/" in canon_sym else (canon_sym[:3], "USD")
    base_strength = strength_by_ccy.get(base_ccy, 50.0)
    quote_strength = strength_by_ccy.get(quote_ccy, 50.0)
    pair_strength_spread = round(base_strength - quote_strength, 1)

    strongest = strength_matrix[0]["currency"] if strength_matrix else "USD"
    weakest = strength_matrix[-1]["currency"] if strength_matrix else "JPY"
    top_pair_idea = f"{strongest}/{weakest}"

    # 3. Triangular Synthetic Fair-Value (prefer same-broker live L1 legs)
    spot_px = live_prices.get(canon_sym) or (p_sorted[-1].close if p_sorted else 0.0)
    synthetic_fv, synthetic_series = _compute_triangular_synthetic_fv(
        symbol=canon_sym,
        spot_price=spot_px,
        pip_size=pip_size,
        decimals=decimals,
        live_prices=live_prices,
        primary_candles=p_sorted,
        peer_candles=q_sorted,
        peer_symbol=peer_sym,
        candles_by_symbol=candles_map,
        live_tick_symbols=set(ticks_map.keys()),
    )

    # Composite Institutional Action
    if active_smt == "BULLISH_SMT":
        rec = f"BULLISH SMT vs {peer_sym} · ACCUMULATION BIAS"
    elif active_smt == "BEARISH_SMT":
        rec = f"BEARISH SMT vs {peer_sym} · DISTRIBUTION BIAS"
    elif synthetic_fv["signal"] == "UNDERVALUED_BUY":
        rec = f"SPOT LAGS SYNTHETIC FV ({synthetic_fv['dislocation_pips']:+.1f}p) · CATCH-UP LONG"
    elif synthetic_fv["signal"] == "OVERVALUED_SELL":
        rec = f"SPOT ABOVE SYNTHETIC FV ({synthetic_fv['dislocation_pips']:+.1f}p) · REVERT SHORT"
    elif pair_strength_spread >= 16.0:
        rec = f"{base_ccy} DOMINATES {quote_ccy} (+{pair_strength_spread:.0f}) · TREND LONG"
    elif pair_strength_spread <= -16.0:
        rec = f"{quote_ccy} DOMINATES {base_ccy} ({pair_strength_spread:.0f}) · TREND SHORT"
    else:
        rec = f"ALIGNED WITH {peer_sym} · TOP FLOW {top_pair_idea}"

    return {
        "broker": broker,
        "symbol": canon_sym,
        "peer_symbol": peer_sym,
        "correlation_sign": corr_sign,
        "timeframe": timeframe,
        "decimals": decimals,
        "pip_size": pip_size,
        "is_simulated": is_simulated,
        "smt_lines": smt_lines,
        "synthetic_series": synthetic_series,
        "currency_strength": strength_matrix,
        "synthetic_fv": synthetic_fv,
        "summary": {
            "active_smt": active_smt,
            "active_smt_strength": active_smt_strength,
            "smt_count": len(smt_lines),
            "peer_correlation": corr_val,
            "lead_lag_status": lead_lag_status,
            "base_currency": base_ccy,
            "quote_currency": quote_ccy,
            "base_strength": base_strength,
            "quote_strength": quote_strength,
            "pair_strength_spread": pair_strength_spread,
            "strongest_currency": strongest,
            "weakest_currency": weakest,
            "top_divergence_pair": top_pair_idea,
            "pairs_sampled": len(pair_returns_bps),
            "recommended_action": rec,
        },
    }


def evaluate_smt_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    primary_candles: List[ForexCandle],
    peer_candles: Optional[List[ForexCandle]] = None,
    live_ticks: Optional[Dict[str, ForexTick]] = None,
    candles_by_symbol: Optional[Dict[str, List[ForexCandle]]] = None,
    mode: str = "balanced",
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate (Module #6 — Auto SMT Divergence & 8-Currency Strength Gate):
    Modes:
      - 'balanced': blocks counter-SMT entries (e.g. BUY during recent BEARISH_SMT) and extreme
                    counter-currency-strength entries (|spread| >= 18 against signal)
      - 'smt_strict': requires recent aligned SMT Divergence for entry confirmation
      - 'strength_align': requires Base-vs-Quote 8-currency strength spread aligned (>= +6 BUY / <= -6 SELL)
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    norm_mode = str(mode or "balanced").strip().lower()
    snap = build_cross_pair_smt_snapshot(
        broker=broker,
        symbol=symbol,
        timeframe=timeframe,
        primary_candles=primary_candles[-160:] if len(primary_candles) > 160 else primary_candles,
        peer_candles=peer_candles[-160:] if (peer_candles and len(peer_candles) > 160) else peer_candles,
        live_ticks=live_ticks,
        candles_by_symbol=candles_by_symbol,
    )
    s = snap["summary"]
    active_smt = str(s["active_smt"])
    spread = float(s["pair_strength_spread"])
    pairs_sampled = int(s["pairs_sampled"])
    peer_sym = str(snap["peer_symbol"])
    fv = snap["synthetic_fv"]

    metrics = {
        "active_smt": active_smt,
        "peer_symbol": peer_sym,
        "pair_strength_spread": spread,
        "pairs_sampled": pairs_sampled,
        "synthetic_signal": fv["signal"],
        "mode": norm_mode,
    }

    # 1. Universal counter-SMT protection
    if norm_sig == "buy" and active_smt == "BEARISH_SMT":
        return (
            False,
            f"SMT Gate blocked BUY — Active BEARISH SMT Divergence vs {peer_sym} (Strength {s['active_smt_strength']:.0f})",
            metrics,
        )
    if norm_sig == "sell" and active_smt == "BULLISH_SMT":
        return (
            False,
            f"SMT Gate blocked SELL — Active BULLISH SMT Divergence vs {peer_sym} (Strength {s['active_smt_strength']:.0f})",
            metrics,
        )

    # 2. Strict SMT confirmation mode
    if norm_mode == "smt_strict":
        expected = "BULLISH_SMT" if norm_sig == "buy" else "BEARISH_SMT"
        if active_smt != expected:
            return (
                False,
                f"SMT Strict Gate blocked {norm_sig.upper()} — No active {expected} vs {peer_sym}",
                metrics,
            )

    # 3. 8-Currency Strength alignment mode
    if norm_mode == "strength_align" and pairs_sampled >= 2:
        if norm_sig == "buy" and spread < 6.0:
            return (
                False,
                f"Currency Strength Gate blocked BUY — {s['base_currency']}/{s['quote_currency']} spread {spread:+.1f} < +6.0",
                metrics,
            )
        if norm_sig == "sell" and spread > -6.0:
            return (
                False,
                f"Currency Strength Gate blocked SELL — {s['base_currency']}/{s['quote_currency']} spread {spread:+.1f} > -6.0",
                metrics,
            )

    # 4. Balanced mode: block extreme counter-strength moves
    if norm_mode == "balanced" and pairs_sampled >= 2:
        if norm_sig == "buy" and spread <= -18.0:
            return (
                False,
                f"SMT/Strength Gate blocked BUY — Severe counter-currency weakness ({s['base_currency']} vs {s['quote_currency']} {spread:+.1f})",
                metrics,
            )
        if norm_sig == "sell" and spread >= 18.0:
            return (
                False,
                f"SMT/Strength Gate blocked SELL — Severe counter-currency strength ({s['base_currency']} vs {s['quote_currency']} {spread:+.1f})",
                metrics,
            )

    return (
        True,
        f"SMT/Strength Gate confirmed {norm_sig.upper()} (SMT={active_smt} vs {peer_sym}, Spread={spread:+.1f}, FV={fv['signal']})",
        metrics,
    )
