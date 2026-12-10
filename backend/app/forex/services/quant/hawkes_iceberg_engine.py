"""
Modular Institutional Hawkes Tick-Intensity & Hidden Iceberg Detector (Kyle's Lambda Proxy) — Module #5.

Zero extra Exness REST calls: powered by live L1 WebSocket tick inter-arrival times (`dt`),
Lee-Ready flow direction, and recursive exponential Hawkes intensity λ(t), seamlessly blended
with deterministic volume-velocity, Price Efficiency Ratio (ER), and Kyle's Lambda proxy over
cached OHLC candles for historical markers & cold starts.

Provides:
  1. ForexHawkesTickStore — bounded in-memory L1 tick arrival store computing O(1) recursive
     exponential self-exciting Hawkes intensity λ(t) = μ + Σ α·exp(-β·(t - t_i)), rolling
     Price Efficiency Ratio (ER), and Kyle's Lambda price-impact proxy.
  2. build_hawkes_iceberg_snapshot — merges live L1 tick bursts with candle-level intensity/ER
     analysis to classify genuine breakouts ("ALGO_BURST_BUY" / "ALGO_BURST_SELL") vs hidden
     liquidity walls ("ICEBERG_BID" / "ICEBERG_ASK").
  3. Cross-process Redis telemetry bridge (FastAPI WS -> Celery Bot Worker) — fail-open.
  4. evaluate_hawkes_bot_confirmation — Modular Bot Confirmation Gate for ForexBotLab.
"""

from __future__ import annotations

import json
import logging
import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.forex.services.base_broker import (
    ForexCandle,
    ForexTick,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)
from app.forex.services.footprint_engine import get_timeframe_seconds
from app.forex.services.quant.toxicity_vpin_engine import (
    _clamp,
    _robust_location_scale,
    classify_fx_session,
)

logger = logging.getLogger(__name__)

# Sensitivity presets -> (decay_beta_sec_inv, branching_ratio, burst_threshold)
HAWKES_SENSITIVITY_PRESETS: Dict[str, Tuple[float, float, float]] = {
    "fast": (0.55, 0.62, 1.95),
    "balanced": (0.35, 0.65, 2.20),
    "smooth": (0.20, 0.68, 2.50),
}


@dataclass(slots=True)
class _ArrivalTick:
    ts: float
    mid: float
    d_mid: float
    dt: float
    side: str          # "buy" | "sell"
    r_kernel: float    # recursive Hawkes excitation sum R_i
    lambda_val: float  # instantaneous intensity λ(t_i) (ticks/sec)
    burst_ratio: float # λ(t_i) / stationary_expected_lambda


@dataclass
class _SymbolHawkesState:
    last_ts: Optional[float] = None
    last_mid: Optional[float] = None
    last_bid: Optional[float] = None
    last_ask: Optional[float] = None
    last_side: str = "buy"
    r_kernel: float = 0.0
    dts: Deque[float] = field(default_factory=lambda: deque(maxlen=600))
    ticks: Deque[_ArrivalTick] = field(default_factory=lambda: deque(maxlen=4000))


class ForexHawkesTickStore:
    """
    Bounded in-memory L1 tick-arrival store computing exact O(1) recursive exponential
    Hawkes burst intensity λ(t), Price Efficiency Ratio, and Kyle's Lambda proxy.
    """

    def __init__(self, max_symbols: int = 40):
        self._max_symbols = max_symbols
        self._store: Dict[str, _SymbolHawkesState] = {}

    @staticmethod
    def _key(broker: str, symbol: str) -> str:
        return f"{str(broker or 'exness').strip().lower()}:{to_canonical_pair(symbol)}"

    def ingest_tick(self, broker: str, tick: ForexTick) -> None:
        canon = to_canonical_pair(tick.symbol)
        if not canon:
            return
        bid = float(tick.bid)
        ask = float(tick.ask)
        mid = float(tick.mid) if tick.mid else (bid + ask) / 2.0
        if not (math.isfinite(bid) and math.isfinite(ask) and math.isfinite(mid) and bid > 0 and ask > 0 and mid > 0):
            return

        key = self._key(broker, canon)
        state = self._store.get(key)
        if state is None:
            if len(self._store) >= self._max_symbols:
                oldest = next(iter(self._store))
                self._store.pop(oldest, None)
            state = _SymbolHawkesState()
            self._store[key] = state

        # Deduplicate unchanged polled quotes so stationary prices never trigger fake bursts
        if (
            state.last_mid is not None
            and bid == state.last_bid
            and ask == state.last_ask
            and mid == state.last_mid
        ):
            return

        ts = float(tick.timestamp or time.time())
        if state.last_ts is not None:
            raw_dt = ts - state.last_ts
            # Clamp inter-arrival Δt to [5ms, 60s] so clock jitter or weekend gaps stay bounded
            dt = _clamp(raw_dt if raw_dt > 0 else 0.01, 0.005, 60.0)
            state.dts.append(dt)
        else:
            dt = 1.0

        d_mid = (mid - state.last_mid) if state.last_mid is not None else 0.0
        side = state.last_side
        if state.last_mid is not None:
            if mid > state.last_mid or (mid == state.last_mid and state.last_ask is not None and ask > state.last_ask):
                side = "buy"
            elif mid < state.last_mid or (mid == state.last_mid and state.last_bid is not None and bid < state.last_bid):
                side = "sell"

        # Default balanced Hawkes parameters for stored online kernel
        beta, branch_n, _ = HAWKES_SENSITIVITY_PRESETS["balanced"]
        alpha = beta * branch_n

        # O(1) recursive exponential excitation update: R_i = exp(-β·Δt) * (R_{i-1} + 1)
        decay = math.exp(-beta * dt)
        r_next = decay * (state.r_kernel + 1.0) if state.last_ts is not None else 0.0

        # Robust baseline arrival rate μ from median inter-arrival Δt (immune to bursts!)
        if len(state.dts) >= 8:
            med_dt, _ = _robust_location_scale(list(state.dts))
            base_rate = _clamp(1.0 / max(med_dt, 0.15), 0.05, 6.0)
        else:
            base_rate = 0.50

        # Stationary mean of Hawkes process is μ / (1 - n); choose μ = base_rate * (1 - n)
        mu = base_rate * (1.0 - branch_n)
        lambda_val = mu + alpha * r_next
        burst_ratio = _clamp(lambda_val / max(base_rate, 0.05), 0.1, 15.0)

        state.last_ts = ts
        state.last_mid = mid
        state.last_bid = bid
        state.last_ask = ask
        state.last_side = side
        state.r_kernel = r_next

        state.ticks.append(
            _ArrivalTick(
                ts=ts,
                mid=mid,
                d_mid=d_mid,
                dt=dt,
                side=side,
                r_kernel=round(r_next, 4),
                lambda_val=round(lambda_val, 3),
                burst_ratio=round(burst_ratio, 3),
            )
        )

    def get_ticks(self, broker: str, symbol: str) -> List[_ArrivalTick]:
        state = self._store.get(self._key(broker, symbol))
        if not state or not state.ticks:
            return []
        return list(state.ticks)

    def clear_symbol(self, broker: str, symbol: str) -> None:
        self._store.pop(self._key(broker, symbol), None)

    def export_live_telemetry(
        self,
        broker: str,
        symbol: str,
        sensitivity: str = "balanced",
    ) -> Optional[Dict[str, Any]]:
        canon = to_canonical_pair(symbol)
        ticks = self.get_ticks(broker, canon)
        if len(ticks) < 5:
            return None
        pip_size = get_pip_size(canon)
        metrics = _evaluate_live_tick_window(ticks, pip_size=pip_size, sensitivity=sensitivity)
        return {
            "broker": str(broker or "exness").strip().lower(),
            "symbol": canon,
            "updated_at": round(time.time(), 2),
            "live_ticks_sampled": len(ticks),
            **metrics,
        }


def _recompute_hawkes_series(
    ticks: List[_ArrivalTick],
    sensitivity: str = "balanced",
) -> Tuple[List[float], List[float], float]:
    """
    Re-evaluate exact exponential Hawkes λ(t) and burst_ratio across `ticks` for any
    requested sensitivity preset ('fast' | 'balanced' | 'smooth') in O(N).
    Returns (lambda_series, burst_ratio_series, baseline_rate).
    """
    beta, branch_n, _ = HAWKES_SENSITIVITY_PRESETS.get(sensitivity, HAWKES_SENSITIVITY_PRESETS["balanced"])
    alpha = beta * branch_n
    if not ticks:
        return [], [], 0.5

    dts = [t.dt for t in ticks[1:] if t.dt > 0]
    if len(dts) >= 6:
        med_dt, _ = _robust_location_scale(dts)
        base_rate = _clamp(1.0 / max(med_dt, 0.12), 0.05, 8.0)
    else:
        base_rate = 0.50

    mu = base_rate * (1.0 - branch_n)
    lambdas: List[float] = []
    ratios: List[float] = []
    r_val = 0.0
    for idx, t in enumerate(ticks):
        if idx > 0:
            r_val = math.exp(-beta * _clamp(t.dt, 0.005, 60.0)) * (r_val + 1.0)
        lam = mu + alpha * r_val
        lambdas.append(lam)
        ratios.append(_clamp(lam / max(base_rate, 0.05), 0.1, 15.0))
    return lambdas, ratios, base_rate


def _evaluate_live_tick_window(
    ticks: List[_ArrivalTick],
    pip_size: float,
    sensitivity: str = "balanced",
) -> Dict[str, Any]:
    """
    Compute live Hawkes λ(t), Burst Ratio, Price Efficiency Ratio (ER), Kyle's Lambda proxy,
    and active microstructure event classification over recent L1 ticks.
    """
    _, _, burst_thresh = HAWKES_SENSITIVITY_PRESETS.get(sensitivity, HAWKES_SENSITIVITY_PRESETS["balanced"])
    if not ticks or pip_size <= 0:
        return {
            "state": "CALM",
            "hawkes_lambda": 0.0,
            "baseline_rate": 0.0,
            "burst_ratio": 1.0,
            "efficiency_ratio": 0.50,
            "kyle_lambda_pips_per_tick": 0.0,
            "kyle_lambda_ratio": 1.0,
            "directional_bias": "NEUTRAL",
            "active_event": "NONE",
            "recommended_action": "WAIT FOR FEED",
        }

    lambdas, ratios, base_rate = _recompute_hawkes_series(ticks[-240:], sensitivity=sensitivity)
    cur_lambda = lambdas[-1] if lambdas else 0.0
    # Use peak of last 8 ticks so an active HFT burst doesn't vanish between 2 quiet ticks
    recent_peak_ratio = max(ratios[-8:]) if ratios else 1.0
    cur_ratio = 0.65 * (ratios[-1] if ratios else 1.0) + 0.35 * recent_peak_ratio

    # Evaluate Price Efficiency Ratio (ER) & Kyle's Lambda over the most recent 24-tick burst window
    win = ticks[-24:] if len(ticks) >= 24 else ticks
    net_move = win[-1].mid - win[0].mid
    abs_net = abs(net_move)
    path_len = sum(abs(t.d_mid) for t in win[1:])
    if path_len > 1e-12:
        er = _clamp(abs_net / path_len, 0.0, 1.0)
    else:
        er = 0.0

    buy_cnt = sum(1 for t in win if t.side == "buy")
    sell_cnt = len(win) - buy_cnt
    net_flow = buy_cnt - sell_cnt
    # Kyle's Lambda proxy: pips displaced per unit of tick order flow (scaled by sqrt(N) for stability)
    kyle_lambda = (abs_net / pip_size) / max(1.0, abs(net_flow) + 0.25 * len(win))

    # Baseline Kyle's Lambda across earlier chunks of the same tick stream
    ref_lambdas: List[float] = []
    full_slice = ticks[-240:]
    chunk_sz = 20
    for start_i in range(0, max(0, len(full_slice) - chunk_sz), chunk_sz):
        ch = full_slice[start_i : start_i + chunk_sz]
        ch_net = abs(ch[-1].mid - ch[0].mid) / pip_size
        ch_buy = sum(1 for t in ch if t.side == "buy")
        ch_flow = abs(2 * ch_buy - len(ch)) + 0.25 * len(ch)
        ref_lambdas.append(ch_net / max(1.0, ch_flow))

    if len(ref_lambdas) >= 3:
        med_kl, _ = _robust_location_scale(ref_lambdas)
        kyle_ratio = _clamp(kyle_lambda / max(med_kl, 0.015), 0.05, 8.0)
    else:
        # Prior expectation: ~0.06 pips/flow-unit on FX majors
        kyle_ratio = _clamp(kyle_lambda / 0.06, 0.05, 8.0)

    if net_move > pip_size * 0.15 or net_flow >= 4:
        dir_bias = "BULLISH"
    elif net_move < -pip_size * 0.15 or net_flow <= -4:
        dir_bias = "BEARISH"
    else:
        dir_bias = "NEUTRAL"

    # Classify ALGO BURST vs ICEBERG ABSORPTION
    active_event = "NONE"
    state_label = "CALM"
    if cur_ratio >= burst_thresh:
        if er >= 0.56 and kyle_ratio >= 0.85:
            state_label = "ALGO_BURST"
            active_event = "ALGO_BURST_BUY" if (net_move >= 0) else "ALGO_BURST_SELL"
        elif er <= 0.34 or (er <= 0.44 and kyle_ratio <= 0.65):
            state_label = "ICEBERG_WALL"
            # Aggressive sellers hitting hidden passive bid wall -> ICEBERG_BID (support)
            # Aggressive buyers hitting hidden passive ask wall -> ICEBERG_ASK (resistance)
            if net_flow <= -2 or net_move < 0:
                active_event = "ICEBERG_BID"
            elif net_flow >= 2 or net_move > 0:
                active_event = "ICEBERG_ASK"
            else:
                active_event = "ICEBERG_BID" if win[-1].mid <= sum(t.mid for t in win) / len(win) else "ICEBERG_ASK"
        else:
            state_label = "BURST_ACTIVE"
            active_event = "NONE"
    elif cur_ratio >= 1.45:
        state_label = "ELEVATED"

    if active_event == "ALGO_BURST_BUY":
        rec = "ALGO BUY SWEEP · RIDE MOMENTUM"
    elif active_event == "ALGO_BURST_SELL":
        rec = "ALGO SELL SWEEP · RIDE MOMENTUM"
    elif active_event == "ICEBERG_BID":
        rec = "HIDDEN BID WALL · AVOID SHORTING"
    elif active_event == "ICEBERG_ASK":
        rec = "HIDDEN ASK WALL · AVOID BUYING"
    elif state_label == "BURST_ACTIVE":
        rec = "HIGH TICK INTENSITY · WATCH BREAK"
    else:
        rec = "NORMAL ARRIVAL FLOW"

    return {
        "state": state_label,
        "hawkes_lambda": round(cur_lambda, 3),
        "baseline_rate": round(base_rate, 3),
        "burst_ratio": round(cur_ratio, 2),
        "efficiency_ratio": round(er, 3),
        "kyle_lambda_pips_per_tick": round(kyle_lambda, 4),
        "kyle_lambda_ratio": round(kyle_ratio, 2),
        "directional_bias": dir_bias,
        "active_event": active_event,
        "recommended_action": rec,
    }


def build_hawkes_iceberg_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    sub_candles: Optional[List[ForexCandle]] = None,
    sensitivity: str = "balanced",
    live_store: Optional[ForexHawkesTickStore] = None,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build Hawkes Tick-Intensity & Hidden Iceberg Detector (Kyle's Lambda Proxy) snapshot.
    Combines live exponential Hawkes λ(t) from `forex_hawkes_store` with deterministic
    session-normalized bar tick-intensity, Efficiency Ratio, and Kyle's Lambda proxy over
    cached candles so historical ALGO BURST & ICEBERG ABSORPTION markers appear immediately.
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)
    norm_sens = sensitivity if sensitivity in HAWKES_SENSITIVITY_PRESETS else "balanced"
    _, _, burst_thresh = HAWKES_SENSITIVITY_PRESETS[norm_sens]
    store = live_store if live_store is not None else forex_hawkes_store

    live_ticks = store.get_ticks(broker, canon_sym)
    live_tick_count = len(live_ticks)

    if not candles and not live_ticks:
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "decimals": decimals,
            "pip_size": pip_size,
            "sensitivity": norm_sens,
            "is_simulated": is_simulated,
            "data_source": "empty",
            "bars": [],
            "markers": [],
            "summary": {
                "state": "CALM",
                "hawkes_lambda": 0.0,
                "baseline_rate": 0.0,
                "burst_ratio": 1.0,
                "efficiency_ratio": 0.50,
                "kyle_lambda_pips_per_tick": 0.0,
                "kyle_lambda_ratio": 1.0,
                "directional_bias": "NEUTRAL",
                "active_event": "NONE",
                "algo_bursts_count": 0,
                "iceberg_walls_count": 0,
                "live_ticks_sampled": 0,
                "recommended_action": "WAIT FOR FEED",
            },
        }

    sorted_candles = sorted(candles, key=lambda c: c.time) if candles else []
    work_candles = sorted_candles[-220:]

    # Map live ticks to exact candle intervals [c.time, next_c.time)
    live_by_bar: Dict[int, List[_ArrivalTick]] = {}
    if work_candles and live_ticks:
        bar_times = [c.time for c in work_candles]
        last_idx = len(bar_times) - 1
        bar_ptr = 0
        for t in sorted(live_ticks, key=lambda x: x.ts):
            if t.ts < bar_times[0]:
                continue
            while bar_ptr < last_idx and t.ts >= bar_times[bar_ptr + 1]:
                bar_ptr += 1
            if bar_ptr == last_idx and t.ts >= bar_times[last_idx] + max(tf_sec * 2, 3600):
                continue
            live_by_bar.setdefault(bar_times[bar_ptr], []).append(t)

    # Map cached finer sub-candles (e.g. 15s/1m) to parent bar intervals for exact intra-bar ER & burstiness
    sub_by_bar: Dict[int, List[ForexCandle]] = {}
    if work_candles and sub_candles:
        bar_times = [c.time for c in work_candles]
        last_idx = len(bar_times) - 1
        bar_ptr = 0
        for sc in sorted(sub_candles, key=lambda x: x.time):
            if sc.time < bar_times[0]:
                continue
            while bar_ptr < last_idx and sc.time >= bar_times[bar_ptr + 1]:
                bar_ptr += 1
            if bar_ptr == last_idx and sc.time >= bar_times[last_idx] + max(tf_sec * 2, 3600):
                continue
            sub_by_bar.setdefault(bar_times[bar_ptr], []).append(sc)

    # Session-normalized candle arrival rate & Kyle's Lambda baselines (robust Median + MAD)
    sess_vol_history: Dict[str, List[float]] = {"asia": [], "london": [], "ny": [], "rollover": []}
    all_vol_history: List[float] = []
    kyle_history: List[float] = []
    out_bars: List[Dict[str, Any]] = []
    markers: List[Dict[str, Any]] = []

    for i, c in enumerate(work_candles):
        sess = classify_fx_session(float(c.time))
        rng = max(0.0, c.high - c.low)
        body = abs(c.close - c.open)
        bar_subs = sub_by_bar.get(c.time)
        if bar_subs and len(bar_subs) >= 3:
            sub_path = sum(abs(sc.close - sc.open) for sc in bar_subs)
            er_bar = _clamp(body / sub_path, 0.0, 1.0) if sub_path > 1e-12 else 0.0
            # Sub-candle peak volume concentration boosts burst ratio when micro-bursts cluster inside one bar
            sub_vols = [max(float(sc.volume or 0.0), 1.0) for sc in bar_subs]
            sub_mean_v = sum(sub_vols) / len(sub_vols)
            sub_peak_mult = _clamp(max(sub_vols) / max(sub_mean_v, 1.0), 1.0, 2.2)
        else:
            er_bar = _clamp(body / rng, 0.0, 1.0) if rng > 1e-12 else 0.0
            sub_peak_mult = 1.0
        vol = max(float(c.volume or 0.0), 1.0)

        # Effective proxy tick intensity: volume rate when real tick volume exists,
        # blended gently with range/pip velocity for zero-volume public feed candles
        rng_pips = (rng / pip_size) if pip_size > 0 else 0.0
        has_real_vol = float(c.volume or 0.0) > 1.0
        intensity_raw = vol if has_real_vol else max(1.0, rng_pips * 4.0)

        s_hist = sess_vol_history[sess]
        # Fall back to global rolling history during the first 5 bars of a newly opened session
        # so London Open / NY Open / Rollover opening bursts are never missed!
        ref_hist = s_hist[-40:] if len(s_hist) >= 6 else all_vol_history[-40:]
        if len(ref_hist) >= 6:
            med_v, mad_v = _robust_location_scale(ref_hist)
            base_v = max(med_v, 1.0)
            # Combine ratio-to-median and robust Z-Score into Hawkes-equivalent burst ratio
            raw_ratio = intensity_raw / base_v
            z_v = (intensity_raw - base_v) / max(mad_v, base_v * 0.25)
            proxy_burst = _clamp((0.55 * raw_ratio + 0.45 * max(0.2, 1.0 + z_v * 0.45)) * (0.75 + 0.25 * sub_peak_mult), 0.2, 12.0)
        else:
            proxy_burst = 1.0
        s_hist.append(intensity_raw)
        all_vol_history.append(intensity_raw)

        # Kyle's Lambda proxy on bar: pips moved per unit volume
        bar_kyle = (body / pip_size) / max(1.0, intensity_raw) if pip_size > 0 else 0.0
        if len(kyle_history) >= 6:
            med_k, _ = _robust_location_scale(kyle_history[-40:])
            proxy_kyle_ratio = _clamp(bar_kyle / max(med_k, 0.005), 0.05, 8.0)
        else:
            proxy_kyle_ratio = 1.0
        kyle_history.append(bar_kyle)

        bar_live = live_by_bar.get(c.time)
        is_live_bar = bool(bar_live and len(bar_live) >= 5)
        if is_live_bar and bar_live:
            live_m = _evaluate_live_tick_window(bar_live, pip_size=pip_size, sensitivity=norm_sens)
            bar_burst = live_m["burst_ratio"]
            bar_lambda = live_m["hawkes_lambda"]
            bar_er = live_m["efficiency_ratio"]
            bar_kyle_ratio = live_m["kyle_lambda_ratio"]
            bar_event = live_m["active_event"]
        else:
            bar_burst = round(proxy_burst, 2)
            bar_lambda = round(intensity_raw / max(1.0, float(tf_sec)), 3)
            bar_er = round(er_bar, 3)
            bar_kyle_ratio = round(proxy_kyle_ratio, 2)
            bar_event = "NONE"

            if bar_burst >= burst_thresh:
                # Genuine breakout candle: high intensity + strong directional Efficiency Ratio + impact
                if bar_er >= 0.62 and bar_kyle_ratio >= 0.85:
                    bar_event = "ALGO_BURST_BUY" if c.close >= c.open else "ALGO_BURST_SELL"
                # Hidden Iceberg absorption: high intensity + low Efficiency Ratio (long rejection wick / tiny body)
                elif bar_er <= 0.28 and bar_kyle_ratio <= 0.72 and rng_pips >= 1.5:
                    upper_wick = c.high - max(c.open, c.close)
                    lower_wick = min(c.open, c.close) - c.low
                    bar_event = "ICEBERG_BID" if lower_wick >= upper_wick else "ICEBERG_ASK"

        out_bars.append(
            {
                "time": c.time,
                "hawkes_lambda": bar_lambda,
                "burst_ratio": bar_burst,
                "efficiency_ratio": bar_er,
                "kyle_lambda_ratio": bar_kyle_ratio,
                "event_type": bar_event,
                "is_live": is_live_bar,
            }
        )

    # Live Summary KPIs (prefer genuine L1 tick arrival stream; fall back cleanly on cold start)
    if live_tick_count >= 12:
        data_source = "live_ticks"
        live_summary = _evaluate_live_tick_window(live_ticks, pip_size=pip_size, sensitivity=norm_sens)
    elif live_tick_count >= 5:
        data_source = "hybrid"
        live_summary = _evaluate_live_tick_window(live_ticks, pip_size=pip_size, sensitivity=norm_sens)
    elif out_bars:
        data_source = "candle_proxy"
        lb = out_bars[-1]
        last_c = work_candles[-1]
        ev = lb["event_type"]
        if ev.startswith("ALGO_BURST"):
            st = "ALGO_BURST"
            rec = "ALGO BUY SWEEP · RIDE MOMENTUM" if ev.endswith("BUY") else "ALGO SELL SWEEP · RIDE MOMENTUM"
        elif ev.startswith("ICEBERG"):
            st = "ICEBERG_WALL"
            rec = "HIDDEN BID WALL · AVOID SHORTING" if ev == "ICEBERG_BID" else "HIDDEN ASK WALL · AVOID BUYING"
        elif lb["burst_ratio"] >= burst_thresh:
            st = "BURST_ACTIVE"
            rec = "HIGH TICK INTENSITY · WATCH BREAK"
        elif lb["burst_ratio"] >= 1.45:
            st = "ELEVATED"
            rec = "ELEVATED ACTIVITY · MONITOR"
        else:
            st = "CALM"
            rec = "NORMAL ARRIVAL FLOW"
        live_summary = {
            "state": st,
            "hawkes_lambda": lb["hawkes_lambda"],
            "baseline_rate": round(lb["hawkes_lambda"] / max(lb["burst_ratio"], 0.1), 3),
            "burst_ratio": lb["burst_ratio"],
            "efficiency_ratio": lb["efficiency_ratio"],
            "kyle_lambda_pips_per_tick": round(
                (abs(last_c.close - last_c.open) / pip_size) / max(1.0, float(last_c.volume or 10.0)), 4
            )
            if pip_size > 0
            else 0.0,
            "kyle_lambda_ratio": lb["kyle_lambda_ratio"],
            "directional_bias": "BULLISH" if last_c.close > last_c.open else ("BEARISH" if last_c.close < last_c.open else "NEUTRAL"),
            "active_event": ev,
            "recommended_action": rec,
        }
    else:
        data_source = "empty"
        live_summary = _evaluate_live_tick_window([], pip_size=pip_size, sensitivity=norm_sens)

    # Sync active latest bar with live Hawkes telemetry so HUD, λ strip, and markers never disagree
    if out_bars and work_candles and live_ticks:
        last_bar_time = work_candles[-1].time
        if last_bar_time <= live_ticks[-1].ts < last_bar_time + max(tf_sec * 2, 3600):
            lb = out_bars[-1]
            lb["hawkes_lambda"] = live_summary["hawkes_lambda"]
            lb["burst_ratio"] = live_summary["burst_ratio"]
            lb["efficiency_ratio"] = live_summary["efficiency_ratio"]
            lb["kyle_lambda_ratio"] = live_summary["kyle_lambda_ratio"]
            lb["event_type"] = live_summary["active_event"]
            lb["is_live"] = True

    # Build chart event markers (with spacing guard so adjacent identical signals don't clutter)
    algo_bursts_cnt = 0
    iceberg_walls_cnt = 0
    last_marker_idx = -10
    last_marker_type = ""

    for idx, (c, b) in enumerate(zip(work_candles, out_bars)):
        ev = b["event_type"]
        if ev == "NONE":
            continue
        if ev == last_marker_type and (idx - last_marker_idx) < 3:
            continue
        last_marker_idx = idx
        last_marker_type = ev

        if ev == "ALGO_BURST_BUY":
            algo_bursts_cnt += 1
            price = round(c.low, decimals)
            label = f"BURST ↑ {b['burst_ratio']:.1f}×"
            side = "buy"
        elif ev == "ALGO_BURST_SELL":
            algo_bursts_cnt += 1
            price = round(c.high, decimals)
            label = f"BURST ↓ {b['burst_ratio']:.1f}×"
            side = "sell"
        elif ev == "ICEBERG_BID":
            iceberg_walls_cnt += 1
            price = round(c.low, decimals)
            label = f"ICEBERG BID · ER {int(round(b['efficiency_ratio'] * 100))}%"
            side = "buy"
        else:
            iceberg_walls_cnt += 1
            price = round(c.high, decimals)
            label = f"ICEBERG ASK · ER {int(round(b['efficiency_ratio'] * 100))}%"
            side = "sell"

        markers.append(
            {
                "time": c.time,
                "price": price,
                "event_type": ev,
                "side": side,
                "burst_ratio": b["burst_ratio"],
                "efficiency_ratio": b["efficiency_ratio"],
                "kyle_lambda_ratio": b["kyle_lambda_ratio"],
                "label": label,
            }
        )

    markers = markers[-28:]

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "decimals": decimals,
        "pip_size": pip_size,
        "sensitivity": norm_sens,
        "is_simulated": is_simulated,
        "data_source": data_source,
        "bars": out_bars,
        "markers": markers,
        "summary": {
            "state": live_summary["state"],
            "hawkes_lambda": live_summary["hawkes_lambda"],
            "baseline_rate": live_summary["baseline_rate"],
            "burst_ratio": live_summary["burst_ratio"],
            "efficiency_ratio": live_summary["efficiency_ratio"],
            "kyle_lambda_pips_per_tick": live_summary["kyle_lambda_pips_per_tick"],
            "kyle_lambda_ratio": live_summary["kyle_lambda_ratio"],
            "directional_bias": live_summary["directional_bias"],
            "active_event": live_summary["active_event"],
            "algo_bursts_count": algo_bursts_cnt,
            "iceberg_walls_count": iceberg_walls_cnt,
            "live_ticks_sampled": live_tick_count,
            "recommended_action": live_summary["recommended_action"],
        },
    }


def evaluate_hawkes_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    candles: List[ForexCandle],
    mode: str = "balanced",
    sensitivity: str = "balanced",
    live_store: Optional[ForexHawkesTickStore] = None,
    redis_telemetry: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate (Module #5 — Hawkes Intensity & Iceberg Absorption Gate):
    Prevents automated bots from firing into hidden institutional Iceberg walls or fighting
    opposing HFT Algo Bursts.

    Modes:
      - 'iceberg_guard': blocks BUY into ICEBERG_ASK resistance & SELL into ICEBERG_BID support
      - 'balanced': blocks opposing ICEBERG walls AND blocks entering against an opposing ALGO_BURST
      - 'burst_confirm': requires supportive ALGO_BURST (or burst_ratio >= 1.5 aligned with signal)
                         and no opposing ICEBERG wall
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    norm_mode = str(mode or "balanced").strip().lower()
    store = live_store if live_store is not None else forex_hawkes_store
    local_ticks = store.get_ticks(broker, symbol)

    use_redis = (
        not local_ticks
        and isinstance(redis_telemetry, dict)
        and (time.time() - float(redis_telemetry.get("updated_at") or 0.0)) <= 45.0
    )

    if use_redis and redis_telemetry is not None:
        s = redis_telemetry
        data_source = "redis_live_l1"
    else:
        snap = build_hawkes_iceberg_snapshot(
            broker=broker,
            symbol=symbol,
            timeframe=timeframe,
            candles=candles[-120:] if len(candles) > 120 else candles,
            sensitivity=sensitivity,
            live_store=store,
        )
        s = snap["summary"]
        data_source = snap["data_source"]

    active_event = str(s.get("active_event") or "NONE")
    burst_ratio = float(s.get("burst_ratio") or 1.0)
    er = float(s.get("efficiency_ratio") or 0.5)
    dir_bias = str(s.get("directional_bias") or "NEUTRAL")
    state_label = str(s.get("state") or "CALM")

    metrics = {
        "state": state_label,
        "active_event": active_event,
        "burst_ratio": burst_ratio,
        "efficiency_ratio": er,
        "directional_bias": dir_bias,
        "mode": norm_mode,
        "data_source": data_source,
    }

    # 1. Hidden Iceberg Absorption Wall Guard (active in ALL modes)
    if norm_sig == "buy" and active_event == "ICEBERG_ASK":
        return (
            False,
            f"Hawkes Iceberg Gate blocked BUY — Hidden ASK Wall absorbing flow (λ={burst_ratio:.1f}×, ER={er:.2f})",
            metrics,
        )
    if norm_sig == "sell" and active_event == "ICEBERG_BID":
        return (
            False,
            f"Hawkes Iceberg Gate blocked SELL — Hidden BID Wall absorbing flow (λ={burst_ratio:.1f}×, ER={er:.2f})",
            metrics,
        )

    if norm_mode == "iceberg_guard":
        return (
            True,
            f"Hawkes Iceberg Gate confirmed {norm_sig.upper()} ({state_label}, λ={burst_ratio:.1f}×, ER={er:.2f})",
            metrics,
        )

    # 2. Counter-Burst Protection (balanced & burst_confirm)
    if norm_sig == "buy" and active_event == "ALGO_BURST_SELL":
        return (
            False,
            f"Hawkes Gate blocked BUY into bearish ALGO BURST SELL (λ={burst_ratio:.1f}×, ER={er:.2f})",
            metrics,
        )
    if norm_sig == "sell" and active_event == "ALGO_BURST_BUY":
        return (
            False,
            f"Hawkes Gate blocked SELL into bullish ALGO BURST BUY (λ={burst_ratio:.1f}×, ER={er:.2f})",
            metrics,
        )

    # 3. Strict Breakout Burst Confirmation
    if norm_mode == "burst_confirm":
        aligned_burst = (norm_sig == "buy" and active_event == "ALGO_BURST_BUY") or (
            norm_sig == "sell" and active_event == "ALGO_BURST_SELL"
        )
        aligned_elevated = burst_ratio >= 1.50 and er >= 0.50 and (
            (norm_sig == "buy" and dir_bias == "BULLISH") or (norm_sig == "sell" and dir_bias == "BEARISH")
        )
        if not (aligned_burst or aligned_elevated):
            return (
                False,
                f"Hawkes Burst-Confirm blocked {norm_sig.upper()} — No aligned algo burst (λ={burst_ratio:.1f}×, ER={er:.2f}, {dir_bias})",
                metrics,
            )

    return (
        True,
        f"Hawkes Gate confirmed {norm_sig.upper()} ({state_label}, λ={burst_ratio:.1f}×, ER={er:.2f})",
        metrics,
    )


_HAWKES_REDIS_LAST_TS: Dict[str, float] = {}


def _hawkes_redis_key(broker: str, symbol: str) -> str:
    return f"forex:hawkes:l1:{str(broker or 'exness').strip().lower()}:{to_canonical_pair(symbol)}"


async def publish_hawkes_telemetry_redis(broker: str, symbol: str, min_interval_sec: float = 2.0) -> None:
    key = _hawkes_redis_key(broker, symbol)
    now_mono = time.monotonic()
    if now_mono - _HAWKES_REDIS_LAST_TS.get(key, 0.0) < min_interval_sec:
        return
    _HAWKES_REDIS_LAST_TS[key] = now_mono

    payload = forex_hawkes_store.export_live_telemetry(broker, symbol)
    if not payload:
        return
    try:
        from app.core.redis import redis_manager

        client = redis_manager.get_redis()
        if client is not None:
            await client.set(key, json.dumps(payload), ex=45)
    except Exception as e:
        logger.debug(f"Hawkes Redis publish skipped for {key}: {e}")


def read_hawkes_telemetry_redis_sync(broker: str, symbol: str) -> Optional[Dict[str, Any]]:
    key = _hawkes_redis_key(broker, symbol)
    try:
        import redis
        from app.core.config import settings

        r = redis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=0.5, socket_timeout=0.5)
        try:
            raw = r.get(key)
        finally:
            r.close()
        if not raw:
            return None
        data = json.loads(raw)
        if isinstance(data, dict) and (time.time() - float(data.get("updated_at") or 0.0)) <= 45.0:
            return data
    except Exception as e:
        logger.debug(f"Hawkes Redis read skipped for {key}: {e}")
    return None


forex_hawkes_store = ForexHawkesTickStore()
