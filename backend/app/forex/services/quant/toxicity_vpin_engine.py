"""
Modular Institutional Spread-Toxicity, VPIN & LP Quote-Skew Radar ("Liquidity Vacuum") Engine (Module #4).

Zero extra Exness REST calls: powered by live L1 WebSocket ticks (`bid`, `ask`, `spread_pips`, `timestamp`)
ingested via `ForexToxicityTickStore`, seamlessly blended with deterministic BVC (Bulk Volume Classification)
and session-normalized illiquidity proxies over cached OHLC candles for historical heat-bands & cold starts.

Provides:
  1. ForexToxicityTickStore — bounded in-memory L1 microstructure store (per broker:symbol):
       - Session-normalized Spread Z-Score (Asia / London / NY / Rollover baselines + instrument priors)
       - 50-Tick (configurable 25/50/100) Volume-Synchronized Probability of Informed Trading (VPIN %)
       - Signed Order-Flow Imbalance (OFI %) to distinguish toxic buying vs toxic selling
       - Bid-led vs Ask-led LP Quote-Skew detection (detects LP fading/pulling quotes asymmetrically)
  2. build_toxicity_vpin_snapshot — merges live L1 tick buckets with candle-level BVC VPIN &
     illiquidity shock detection to produce per-bar thermal telemetry, "Liquidity Vacuum" chart
     heat-bands, recent VPIN buckets, and composite Toxicity Score (0-100).
  3. evaluate_toxicity_bot_confirmation — Toxic Flow Auto-Pause Gate for ForexBotLab.
"""

from __future__ import annotations

import json
import logging
import math
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

from app.forex.services.base_broker import (
    ForexCandle,
    ForexTick,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
    to_exness_symbol,
)
from app.forex.services.footprint_engine import get_timeframe_seconds


# Session classification matching institutional FX liquidity desks (UTC hours)
SESSION_DISPLAY: Dict[str, str] = {
    "asia": "ASIA",
    "london": "LONDON",
    "ny": "NEW YORK",
    "rollover": "ROLLOVER",
}

# Session spread multipliers relative to London/NY liquid baseline
_SESSION_SPREAD_MULT: Dict[str, float] = {
    "asia": 1.35,
    "london": 1.00,
    "ny": 1.00,
    "rollover": 2.40,
}


def classify_fx_session(ts_sec: float) -> str:
    """Map UTC Unix timestamp to primary FX liquidity session."""
    hour = datetime.fromtimestamp(ts_sec, tz=timezone.utc).hour
    if 0 <= hour < 7:
        return "asia"
    if 7 <= hour < 12:
        return "london"
    if 12 <= hour < 21:
        return "ny"
    return "rollover"


def get_prior_spread_baseline(symbol: str, session: str) -> Tuple[float, float]:
    """
    Instrument-class session spread prior (mean_pips, std_pips) used for smooth empirical
    shrinkage on cold start so Spread Z-Score is well-calibrated from the very first tick.
    """
    s = to_exness_symbol(symbol)
    if s.startswith("BTC"):
        base_mean, base_std = 16.0, 5.5
    elif s.startswith("ETH"):
        base_mean, base_std = 4.0, 1.5
    elif s.startswith("XAU"):
        base_mean, base_std = 1.8, 0.65
    elif s.startswith("XAG"):
        base_mean, base_std = 2.2, 0.75
    elif s.startswith("US30") or s.startswith("NAS100") or s.startswith("USTEC"):
        base_mean, base_std = 2.5, 0.9
    elif s in ("EURUSD", "USDJPY", "GBPUSD", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD"):
        base_mean, base_std = 0.8, 0.30
    elif "JPY" in s:
        base_mean, base_std = 1.4, 0.48
    else:
        base_mean, base_std = 1.5, 0.50

    mult = _SESSION_SPREAD_MULT.get(session, 1.0)
    return round(base_mean * mult, 3), round(base_std * mult, 3)


def _normal_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _median(values: List[float]) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    mid = len(s) // 2
    if len(s) % 2 == 1:
        return s[mid]
    return 0.5 * (s[mid - 1] + s[mid])


def _robust_location_scale(values: List[float]) -> Tuple[float, float]:
    """
    Outlier-resistant Median + MAD (1.4826 * MAD) with IQR (Q75 - Q25) / 1.349 fallback
    for heavily quantized broker spreads (e.g. Exness Raw/Zero where >50% of ticks share
    the exact same spread). Guarantees a >=25% upper breakdown point so sustained
    multi-minute Liquidity Vacuum blowouts NEVER pull the baseline up and mask themselves.
    """
    if not values:
        return 0.0, 0.0
    s = sorted(values)
    n = len(s)
    mid = n // 2
    med = s[mid] if (n % 2 == 1) else 0.5 * (s[mid - 1] + s[mid])
    abs_devs = [abs(x - med) for x in s]
    mad_sigma = 1.4826 * _median(abs_devs)
    if mad_sigma <= 1e-9 and n >= 4:
        q25 = s[int((n - 1) * 0.25)]
        q75 = s[int((n - 1) * 0.75)]
        mad_sigma = max(0.0, (q75 - q25) / 1.349)
    return med, mad_sigma


@dataclass(slots=True)
class _MicroTick:
    ts: float
    bid: float
    ask: float
    mid: float
    spread_pips: float
    side: str          # "buy" | "sell"
    d_bid: float       # signed bid delta in price units
    d_ask: float       # signed ask delta in price units
    quote_lead: str    # "bid_led" | "ask_led" | "two_sided"
    session: str       # "asia" | "london" | "ny" | "rollover"


@dataclass
class _SymbolMicroState:
    last_bid: Optional[float] = None
    last_ask: Optional[float] = None
    last_mid: Optional[float] = None
    last_side: str = "buy"
    ticks: Deque[_MicroTick] = field(default_factory=lambda: deque(maxlen=4000))
    session_spreads: Dict[str, Deque[float]] = field(
        default_factory=lambda: {
            "asia": deque(maxlen=800),
            "london": deque(maxlen=800),
            "ny": deque(maxlen=800),
            "rollover": deque(maxlen=400),
        }
    )


class ForexToxicityTickStore:
    """
    Bounded in-memory L1 microstructure store for live Exness / OANDA WebSocket ticks.
    Tracks raw Bid/Ask deltas, session-conditioned spread distributions, Lee-Ready tick
    direction, and Bid-led vs Ask-led LP Quote-Skew.
    Memory cost: <= 4000 slotted objects per active symbol (~400KB worst case).
    """

    def __init__(self, max_symbols: int = 40):
        self._max_symbols = max_symbols
        self._store: Dict[str, _SymbolMicroState] = {}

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
            state = _SymbolMicroState()
            self._store[key] = state

        # Deduplicate stationary polled quotes so stale prices never fabricate zero-skew ticks
        if (
            state.last_bid is not None
            and bid == state.last_bid
            and ask == state.last_ask
            and mid == state.last_mid
        ):
            return

        pip_size = get_pip_size(canon)
        raw_spread_pips = float(tick.spread_pips) if tick.spread_pips is not None and math.isfinite(tick.spread_pips) else 0.0
        if raw_spread_pips <= 0 and ask >= bid and pip_size > 0:
            raw_spread_pips = (ask - bid) / pip_size
        spread_pips = max(0.0, raw_spread_pips)

        d_bid = (bid - state.last_bid) if state.last_bid is not None else 0.0
        d_ask = (ask - state.last_ask) if state.last_ask is not None else 0.0

        # Lee-Ready L1 tick rule
        side = state.last_side
        if state.last_mid is not None:
            if mid > state.last_mid or (mid == state.last_mid and d_ask > 0):
                side = "buy"
            elif mid < state.last_mid or (mid == state.last_mid and d_bid < 0):
                side = "sell"

        abs_db = abs(d_bid)
        abs_da = abs(d_ask)
        if abs_db > abs_da * 1.05 + 1e-12:
            quote_lead = "bid_led"
        elif abs_da > abs_db * 1.05 + 1e-12:
            quote_lead = "ask_led"
        else:
            quote_lead = "two_sided"

        ts = float(tick.timestamp or time.time())
        session = classify_fx_session(ts)

        state.last_bid = bid
        state.last_ask = ask
        state.last_mid = mid
        state.last_side = side

        state.ticks.append(
            _MicroTick(
                ts=ts,
                bid=bid,
                ask=ask,
                mid=mid,
                spread_pips=spread_pips,
                side=side,
                d_bid=d_bid,
                d_ask=d_ask,
                quote_lead=quote_lead,
                session=session,
            )
        )
        state.session_spreads[session].append(spread_pips)

    def get_ticks(self, broker: str, symbol: str) -> List[_MicroTick]:
        state = self._store.get(self._key(broker, symbol))
        if not state or not state.ticks:
            return []
        return list(state.ticks)

    def get_session_spread_stats(
        self,
        broker: str,
        symbol: str,
        session: str,
    ) -> Tuple[float, float, int]:
        """
        Return empirical-Bayes blended (mean_spread_pips, std_spread_pips, empirical_count)
        for `(broker, symbol, session)`.
        """
        prior_mean, prior_std = get_prior_spread_baseline(symbol, session)
        state = self._store.get(self._key(broker, symbol))
        if not state:
            return prior_mean, prior_std, 0

        samples = list(state.session_spreads.get(session, ()))
        n = len(samples)
        if n < 5:
            return prior_mean, prior_std, n

        emp_med, emp_mad = _robust_location_scale(samples)

        # Smooth shrinkage from prior -> robust empirical baseline over first 40 ticks
        w = min(1.0, n / 40.0)
        blended_mean = w * emp_med + (1.0 - w) * prior_mean
        # Enforce a sensible std floor so ultra-flat demo spreads never cause +50σ false alarms
        std_floor = max(0.15, blended_mean * 0.16, prior_std * 0.35)
        blended_std = max(std_floor, w * emp_mad + (1.0 - w) * prior_std)
        return round(blended_mean, 3), round(blended_std, 3), n

    def export_live_telemetry(self, broker: str, symbol: str, bucket_size: int = 50) -> Optional[Dict[str, Any]]:
        """
        Build a compact JSON-serializable live L1 microstructure summary suitable for
        cross-process Redis publishing (FastAPI WS container -> Celery Bot Worker container).
        """
        canon = to_canonical_pair(symbol)
        ticks = self.get_ticks(broker, canon)
        if len(ticks) < 3:
            return None
        pip_size = get_pip_size(canon)
        latest = ticks[-1]
        sess_mean, sess_std, _ = self.get_session_spread_stats(broker, canon, latest.session)
        sp_z = round(_clamp((latest.spread_pips - sess_mean) / max(sess_std, 0.15), -5.0, 12.0), 2)
        buckets, vpin_pct, ofi_pct = _compute_live_vpin_buckets(ticks, bucket_size=bucket_size, max_buckets=10)
        skew = _compute_quote_skew_metrics(ticks, pip_size)
        tox = _compute_composite_toxicity(sp_z, vpin_pct, skew["quote_skew_score"])
        regime = _classify_toxicity_regime(tox, sp_z, vpin_pct)
        return {
            "broker": str(broker or "exness").strip().lower(),
            "symbol": canon,
            "updated_at": round(time.time(), 2),
            "live_ticks_sampled": len(ticks),
            "vpin_buckets_completed": len(buckets),
            "toxicity_score": tox,
            "toxicity_regime": regime,
            "vpin_pct": round(vpin_pct, 1),
            "signed_ofi_pct": round(ofi_pct, 1),
            "spread_pips": round(latest.spread_pips, 2),
            "session_baseline_spread_pips": round(sess_mean, 2),
            "spread_zscore": sp_z,
            "session": SESSION_DISPLAY.get(latest.session, "LONDON"),
            "quote_skew_score": skew["quote_skew_score"],
            "skew_label": skew["skew_label"],
            "bid_lead_pct": skew["bid_lead_pct"],
            "ask_lead_pct": skew["ask_lead_pct"],
            "widening_bias": skew["widening_bias"],
        }

    def clear_symbol(self, broker: str, symbol: str) -> None:
        self._store.pop(self._key(broker, symbol), None)


def _classify_toxicity_regime(
    toxicity_score: float,
    spread_zscore: float,
    vpin_pct: float,
) -> str:
    if spread_zscore >= 3.0 or toxicity_score >= 75.0:
        return "LIQUIDITY_VACUUM"
    if spread_zscore >= 2.0 or vpin_pct >= 65.0 or toxicity_score >= 55.0:
        return "TOXIC_FLOW"
    if toxicity_score >= 35.0 or spread_zscore >= 1.25 or vpin_pct >= 52.0:
        return "ELEVATED"
    return "CLEAN"


def _compute_composite_toxicity(
    spread_zscore: float,
    vpin_pct: float,
    quote_skew_score: float,
) -> float:
    spread_comp = _clamp((max(0.0, spread_zscore) / 3.5) * 100.0, 0.0, 100.0)
    vpin_comp = _clamp(((vpin_pct - 18.0) / 62.0) * 100.0, 0.0, 100.0)
    skew_comp = _clamp(abs(quote_skew_score) * 100.0, 0.0, 100.0)
    score = 0.45 * spread_comp + 0.40 * vpin_comp + 0.15 * skew_comp
    if spread_zscore >= 3.0:
        score = max(score, 78.0)
    if vpin_pct >= 75.0:
        score = max(score, 74.0)
    return round(_clamp(score, 0.0, 100.0), 1)


def _compute_quote_skew_metrics(
    ticks: List[_MicroTick],
    pip_size: float,
) -> Dict[str, Any]:
    """
    Quantify LP Quote-Skew (Bid-led vs Ask-led pressure and asymmetric spread widening)
    over a recent slice of live L1 ticks.
    """
    if not ticks or pip_size <= 0:
        return {
            "quote_skew_score": 0.0,
            "skew_label": "BALANCED",
            "bid_lead_pct": 50.0,
            "ask_lead_pct": 50.0,
            "widening_bias": "NEUTRAL",
        }

    window = ticks[-80:]
    bid_led_cnt = 0
    ask_led_cnt = 0
    two_sided_cnt = 0
    signed_pressure_sum = 0.0
    ask_widen_events = 0
    bid_widen_events = 0
    active_moves = 0

    for t in window:
        abs_db = abs(t.d_bid)
        abs_da = abs(t.d_ask)
        if abs_db < 1e-12 and abs_da < 1e-12:
            continue
        active_moves += 1

        if t.quote_lead == "bid_led":
            bid_led_cnt += 1
            lead_pips = _clamp(t.d_bid / pip_size, -3.0, 3.0)
            signed_pressure_sum += lead_pips
            if t.d_bid < 0 and t.d_ask >= 0:
                bid_widen_events += 1
        elif t.quote_lead == "ask_led":
            ask_led_cnt += 1
            lead_pips = _clamp(t.d_ask / pip_size, -3.0, 3.0)
            signed_pressure_sum += lead_pips
            if t.d_ask > 0 and t.d_bid <= 0:
                ask_widen_events += 1
        else:
            two_sided_cnt += 1
            mid_pips = _clamp(((t.d_bid + t.d_ask) * 0.5) / pip_size, -3.0, 3.0)
            signed_pressure_sum += mid_pips * 0.5

    asym_total = bid_led_cnt + ask_led_cnt
    if asym_total > 0:
        bid_lead_pct = round((bid_led_cnt / asym_total) * 100.0, 1)
        ask_lead_pct = round((ask_led_cnt / asym_total) * 100.0, 1)
    else:
        bid_lead_pct = 50.0
        ask_lead_pct = 50.0

    avg_pressure = (signed_pressure_sum / active_moves) if active_moves > 0 else 0.0
    skew_score = round(math.tanh(avg_pressure * 1.15), 3)

    if ask_widen_events > bid_widen_events + 2:
        widening_bias = "ASK_FADE"
    elif bid_widen_events > ask_widen_events + 2:
        widening_bias = "BID_FADE"
    elif ask_widen_events + bid_widen_events >= 4:
        widening_bias = "TWO_SIDED_PULL"
    else:
        widening_bias = "NEUTRAL"

    if abs(skew_score) < 0.18:
        skew_label = "BALANCED"
    elif bid_lead_pct >= ask_lead_pct:
        skew_label = "BID_LED_BULL" if skew_score > 0 else "BID_LED_BEAR"
    else:
        skew_label = "ASK_LED_BULL" if skew_score > 0 else "ASK_LED_BEAR"

    return {
        "quote_skew_score": skew_score,
        "skew_label": skew_label,
        "bid_lead_pct": bid_lead_pct,
        "ask_lead_pct": ask_lead_pct,
        "widening_bias": widening_bias,
    }


def _compute_live_vpin_buckets(
    ticks: List[_MicroTick],
    bucket_size: int = 50,
    max_buckets: int = 20,
) -> Tuple[List[Dict[str, Any]], float, float]:
    """
    Group live L1 ticks into fixed `bucket_size` tick-clock buckets (Easley-López de Prado-O'Hara VPIN).
    Returns (recent_buckets, rolling_vpin_pct, signed_ofi_pct).
    """
    v_size = max(10, min(int(bucket_size or 50), 200))
    if not ticks:
        return [], 0.0, 0.0

    buckets: List[Dict[str, Any]] = []
    n_complete = len(ticks) // v_size

    for b_idx in range(n_complete):
        chunk = ticks[b_idx * v_size : (b_idx + 1) * v_size]
        buy_c = sum(1 for t in chunk if t.side == "buy")
        sell_c = v_size - buy_c
        imb = abs(buy_c - sell_c) / float(v_size)
        signed = (buy_c - sell_c) / float(v_size)
        avg_sp = sum(t.spread_pips for t in chunk) / float(v_size)
        buckets.append(
            {
                "bucket_index": b_idx + 1,
                "end_time": int(chunk[-1].ts),
                "buy_ticks": buy_c,
                "sell_ticks": sell_c,
                "imbalance_pct": round(imb * 100.0, 1),
                "signed_ofi_pct": round(signed * 100.0, 1),
                "avg_spread_pips": round(avg_sp, 2),
            }
        )

    # Partial active bucket if fewer than 3 completed buckets exist (warm-up responsiveness)
    rem = ticks[n_complete * v_size :]
    partial_imb: Optional[float] = None
    partial_ofi: Optional[float] = None
    if len(rem) >= 5:
        buy_r = sum(1 for t in rem if t.side == "buy")
        sell_r = len(rem) - buy_r
        partial_imb = (abs(buy_r - sell_r) / float(len(rem))) * 100.0
        partial_ofi = ((buy_r - sell_r) / float(len(rem))) * 100.0

    recent = buckets[-max_buckets:]
    eval_window = buckets[-10:]
    if eval_window:
        vpin_vals = [b["imbalance_pct"] for b in eval_window]
        ofi_vals = [b["signed_ofi_pct"] for b in eval_window]
        if len(eval_window) < 3 and partial_imb is not None and partial_ofi is not None:
            vpin_vals.append(partial_imb)
            ofi_vals.append(partial_ofi)
        vpin_pct = round(sum(vpin_vals) / len(vpin_vals), 1)
        signed_ofi_pct = round(sum(ofi_vals) / len(ofi_vals), 1)
    elif partial_imb is not None and partial_ofi is not None:
        vpin_pct = round(partial_imb, 1)
        signed_ofi_pct = round(partial_ofi, 1)
    else:
        vpin_pct = 0.0
        signed_ofi_pct = 0.0

    return recent, vpin_pct, signed_ofi_pct


def build_toxicity_vpin_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    bucket_size: int = 50,
    live_store: Optional[ForexToxicityTickStore] = None,
    live_tick: Optional[ForexTick] = None,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Build Spread-Toxicity, VPIN & LP Quote-Skew Radar ("Liquidity Vacuum") snapshot.
    Combines genuine live L1 tick microstructure with deterministic historical BVC VPIN
    and session-normalized illiquidity shock bands across loaded candles.
    """
    canon_sym = to_canonical_pair(symbol)
    decimals = get_price_decimals(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)
    b_size = max(10, min(int(bucket_size or 50), 200))
    store = live_store if live_store is not None else forex_toxicity_store

    now_ts = time.time()
    cur_session = classify_fx_session(now_ts)
    sess_mean_sp, sess_std_sp, sess_samples = store.get_session_spread_stats(broker, canon_sym, cur_session)

    live_ticks = store.get_ticks(broker, canon_sym)
    live_tick_count = len(live_ticks)

    if not candles and not live_ticks:
        cur_sp = float(live_tick.spread_pips) if (live_tick and math.isfinite(live_tick.spread_pips)) else sess_mean_sp
        sp_z = round(_clamp((cur_sp - sess_mean_sp) / max(sess_std_sp, 0.15), -5.0, 12.0), 2)
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "decimals": decimals,
            "pip_size": pip_size,
            "bucket_size": b_size,
            "is_simulated": is_simulated,
            "data_source": "empty",
            "bars": [],
            "vacuum_zones": [],
            "vpin_buckets": [],
            "summary": {
                "toxicity_score": 0.0,
                "toxicity_regime": "CLEAN",
                "vpin_pct": 0.0,
                "signed_ofi_pct": 0.0,
                "spread_pips": round(cur_sp, 2),
                "session_baseline_spread_pips": round(sess_mean_sp, 2),
                "spread_zscore": sp_z,
                "session": SESSION_DISPLAY.get(cur_session, "LONDON"),
                "quote_skew_score": 0.0,
                "skew_label": "BALANCED",
                "bid_lead_pct": 50.0,
                "ask_lead_pct": 50.0,
                "widening_bias": "NEUTRAL",
                "live_ticks_sampled": 0,
                "vpin_buckets_completed": 0,
                "vacuum_zones_count": 0,
                "recommended_action": "WAIT FOR FEED",
            },
        }

    sorted_candles = sorted(candles, key=lambda c: c.time) if candles else []
    # Cap bar output to recent 220 bars for snappy canvas rendering
    work_candles = sorted_candles[-220:]

    # Group live ticks by exact candle interval [c.time, next_c.time) (handles both intraday & 1d/1w broker offsets)
    live_by_bar: Dict[int, List[_MicroTick]] = {}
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

    # Precompute rolling return volatility & range-per-volume baselines for BVC VPIN & proxy spread shocks
    n_bars = len(work_candles)
    bar_returns = [c.close - c.open for c in work_candles]
    bar_ranges = [max(0.0, c.high - c.low) for c in work_candles]
    bar_sessions = [classify_fx_session(float(c.time)) for c in work_candles]

    # Track per-session historical range/volume illiquidity values for session-normalized Z-Score proxy
    session_illiq_history: Dict[str, List[float]] = {
        "asia": [],
        "london": [],
        "ny": [],
        "rollover": [],
    }
    all_illiq_history: List[float] = []
    bvc_imb_history: List[float] = []
    bvc_ofi_history: List[float] = []

    out_bars: List[Dict[str, Any]] = []

    for i, c in enumerate(work_candles):
        sess = bar_sessions[i]
        # 1. BVC (Bulk Volume Classification) directional buy probability from standardized bar return
        win_start = max(0, i - 20)
        win_rets = bar_returns[win_start : i + 1]
        if len(win_rets) >= 4:
            ret_sq = sum(r * r for r in win_rets) / len(win_rets)
            sigma_r = max(math.sqrt(ret_sq), pip_size * 0.8)
        else:
            sigma_r = max(bar_ranges[i] * 0.5, pip_size * 1.5)

        z_ret = _clamp(bar_returns[i] / sigma_r, -4.0, 4.0)
        p_buy = _normal_cdf(z_ret)
        bar_bvc_imb = abs(2.0 * p_buy - 1.0) * 100.0
        bar_bvc_ofi = (2.0 * p_buy - 1.0) * 100.0
        bvc_imb_history.append(bar_bvc_imb)
        bvc_ofi_history.append(bar_bvc_ofi)

        rolling_bvc_vpin = sum(bvc_imb_history[max(0, i - 7) : i + 1]) / min(i + 1, 8)
        rolling_bvc_ofi = sum(bvc_ofi_history[max(0, i - 7) : i + 1]) / min(i + 1, 8)

        # 2. Session-normalized range-shock / Amihud illiquidity proxy (used only when live ticks absent)
        range_pips = (bar_ranges[i] / pip_size) if pip_size > 0 else 0.0
        vol_eff = max(float(c.volume or 0.0), 1.0)
        # Mild inverse-sqrt volume penalty catches thin-liquidity spike bars (rollover / news vacuum)
        illiq_metric = range_pips / math.pow(vol_eff, 0.25)
        hist_list = session_illiq_history[sess]
        ref_illiq = hist_list[-36:] if len(hist_list) >= 6 else all_illiq_history[-36:]
        if len(ref_illiq) >= 6:
            h_med, h_mad = _robust_location_scale(ref_illiq)
            h_std = max(h_mad, h_med * 0.22, 0.25)
            proxy_z = _clamp((illiq_metric - h_med) / h_std, -2.5, 6.0)
        else:
            proxy_z = 0.0
        hist_list.append(illiq_metric)
        all_illiq_history.append(illiq_metric)

        bar_prior_mean, bar_prior_std = get_prior_spread_baseline(canon_sym, sess)
        proxy_spread_pips = max(0.1, bar_prior_mean + max(-0.4, proxy_z) * bar_prior_std)

        # Candle close-location proxy for skew when no live ticks exist for that bar
        if bar_ranges[i] > 1e-12:
            clv = ((c.close - c.low) - (c.high - c.close)) / bar_ranges[i]  # [-1, +1]
        else:
            clv = 0.0
        proxy_skew = round(_clamp(clv * 0.65, -1.0, 1.0), 3)

        # 3. Override with exact live L1 ticks whenever available for this bar
        bar_live = live_by_bar.get(c.time)
        is_live_bar = bool(bar_live and len(bar_live) >= 2)
        if is_live_bar and bar_live:
            b_mean_sp, b_std_sp, _ = store.get_session_spread_stats(broker, canon_sym, sess)
            avg_sp = sum(t.spread_pips for t in bar_live) / len(bar_live)
            max_sp = max(t.spread_pips for t in bar_live)
            # Use max spread for spike sensitivity, damped slightly by avg spread
            eff_sp = 0.65 * max_sp + 0.35 * avg_sp
            bar_sp_z = round(_clamp((eff_sp - b_mean_sp) / max(b_std_sp, 0.15), -4.0, 12.0), 2)

            buy_t = sum(1 for t in bar_live if t.side == "buy")
            sell_t = len(bar_live) - buy_t
            live_bar_imb = (abs(buy_t - sell_t) / len(bar_live)) * 100.0
            live_bar_ofi = ((buy_t - sell_t) / len(bar_live)) * 100.0
            # Blend live tick imbalance with rolling BVC when bar has < 12 ticks to reduce small-sample noise
            w_live = min(1.0, len(bar_live) / 12.0)
            bar_vpin = round(w_live * live_bar_imb + (1.0 - w_live) * rolling_bvc_vpin, 1)
            bar_ofi = round(w_live * live_bar_ofi + (1.0 - w_live) * rolling_bvc_ofi, 1)

            skew_info = _compute_quote_skew_metrics(bar_live, pip_size)
            bar_skew = skew_info["quote_skew_score"]
            bar_avg_sp = round(avg_sp, 2)
            bar_max_sp = round(max_sp, 2)
        else:
            bar_sp_z = round(proxy_z, 2)
            bar_vpin = round(rolling_bvc_vpin, 1)
            bar_ofi = round(rolling_bvc_ofi, 1)
            bar_skew = proxy_skew
            bar_avg_sp = round(proxy_spread_pips, 2)
            bar_max_sp = round(proxy_spread_pips * (1.25 if proxy_z > 1.5 else 1.05), 2)

        bar_tox = _compute_composite_toxicity(bar_sp_z, bar_vpin, bar_skew)
        bar_regime = _classify_toxicity_regime(bar_tox, bar_sp_z, bar_vpin)

        out_bars.append(
            {
                "time": c.time,
                "toxicity_score": bar_tox,
                "vpin_pct": bar_vpin,
                "spread_zscore": bar_sp_z,
                "avg_spread_pips": bar_avg_sp,
                "max_spread_pips": bar_max_sp,
                "quote_skew": bar_skew,
                "ofi_pct": bar_ofi,
                "regime": bar_regime,
                "is_live": is_live_bar,
            }
        )

    # 4. Live Summary KPIs (prefer genuine L1 ticks; smoothly blend or fall back on cold start)
    vpin_buckets, live_vpin_pct, live_ofi_pct = _compute_live_vpin_buckets(live_ticks, bucket_size=b_size, max_buckets=20)
    skew_metrics = _compute_quote_skew_metrics(live_ticks, pip_size)

    if live_tick_count >= b_size:
        data_source = "live_ticks"
    elif live_tick_count >= 5:
        data_source = "hybrid"
    else:
        data_source = "candle_proxy"

    # Current Spread & Session-Normalized Spread Z-Score
    if live_ticks:
        latest_t = live_ticks[-1]
        cur_spread_pips = latest_t.spread_pips
        cur_session = latest_t.session
        sess_mean_sp, sess_std_sp, sess_samples = store.get_session_spread_stats(broker, canon_sym, cur_session)
        cur_spread_z = round(_clamp((cur_spread_pips - sess_mean_sp) / max(sess_std_sp, 0.15), -5.0, 12.0), 2)
    elif live_tick is not None and math.isfinite(live_tick.spread_pips) and live_tick.spread_pips > 0:
        cur_spread_pips = float(live_tick.spread_pips)
        cur_session = classify_fx_session(float(live_tick.timestamp or now_ts))
        sess_mean_sp, sess_std_sp, sess_samples = store.get_session_spread_stats(broker, canon_sym, cur_session)
        cur_spread_z = round(_clamp((cur_spread_pips - sess_mean_sp) / max(sess_std_sp, 0.15), -5.0, 12.0), 2)
    elif out_bars:
        last_b = out_bars[-1]
        cur_spread_pips = last_b["avg_spread_pips"]
        cur_spread_z = last_b["spread_zscore"]
        cur_session = bar_sessions[-1]
        sess_mean_sp, _, _ = store.get_session_spread_stats(broker, canon_sym, cur_session)
    else:
        cur_spread_pips = sess_mean_sp
        cur_spread_z = 0.0

    # VPIN & Quote-Skew summary selection
    if live_tick_count >= 5:
        summary_vpin = live_vpin_pct
        summary_ofi = live_ofi_pct
        summary_skew_score = skew_metrics["quote_skew_score"]
        summary_skew_label = skew_metrics["skew_label"]
        summary_bid_lead = skew_metrics["bid_lead_pct"]
        summary_ask_lead = skew_metrics["ask_lead_pct"]
        summary_widening = skew_metrics["widening_bias"]
    elif out_bars:
        last_b = out_bars[-1]
        summary_vpin = last_b["vpin_pct"]
        summary_ofi = last_b["ofi_pct"]
        summary_skew_score = last_b["quote_skew"]
        summary_skew_label = (
            "BID_LED_BULL" if summary_skew_score >= 0.25 else ("ASK_LED_BEAR" if summary_skew_score <= -0.25 else "BALANCED")
        )
        summary_bid_lead = round(50.0 + summary_skew_score * 25.0, 1)
        summary_ask_lead = round(100.0 - summary_bid_lead, 1)
        summary_widening = "NEUTRAL"
    else:
        summary_vpin = 0.0
        summary_ofi = 0.0
        summary_skew_score = 0.0
        summary_skew_label = "BALANCED"
        summary_bid_lead = 50.0
        summary_ask_lead = 50.0
        summary_widening = "NEUTRAL"

    summary_tox = _compute_composite_toxicity(cur_spread_z, summary_vpin, summary_skew_score)
    summary_regime = _classify_toxicity_regime(summary_tox, cur_spread_z, summary_vpin)

    # Synchronize the active latest candle bar with live L1 summary telemetry so HUD, bottom strip,
    # and Liquidity Vacuum heat-bands NEVER disagree when a new bar opens or a live_tick spikes!
    if out_bars and work_candles:
        last_bar_time = work_candles[-1].time
        latest_tick_ts = (
            live_ticks[-1].ts
            if live_ticks
            else (float(live_tick.timestamp) if (live_tick and live_tick.timestamp) else None)
        )
        has_active_live_feed = (
            latest_tick_ts is not None
            and last_bar_time <= latest_tick_ts < last_bar_time + max(tf_sec * 2, 3600)
        )
        if has_active_live_feed:
            lb = out_bars[-1]
            lb["spread_zscore"] = round(cur_spread_z, 2)
            lb["avg_spread_pips"] = round(cur_spread_pips, 2)
            lb["max_spread_pips"] = round(max(lb["max_spread_pips"], cur_spread_pips), 2)
            if live_tick_count >= 5:
                lb["vpin_pct"] = round(summary_vpin, 1)
                lb["ofi_pct"] = round(summary_ofi, 1)
                lb["quote_skew"] = round(summary_skew_score, 3)
            lb["toxicity_score"] = summary_tox
            lb["regime"] = summary_regime
            lb["is_live"] = True

    # 5. Extract contiguous "Liquidity Vacuum" & "Toxic Flow" chart heat-bands (AFTER live-bar sync!)
    vacuum_zones: List[Dict[str, Any]] = []
    cur_cluster: List[Tuple[ForexCandle, Dict[str, Any]]] = []

    def _flush_cluster(cluster: List[Tuple[ForexCandle, Dict[str, Any]]]) -> None:
        if not cluster:
            return
        start_t = cluster[0][0].time
        end_t = cluster[-1][0].time
        hi_px = max(c.high for c, _ in cluster)
        lo_px = min(c.low for c, _ in cluster)
        peak_tox = max(b["toxicity_score"] for _, b in cluster)
        peak_z = max(b["spread_zscore"] for _, b in cluster)
        peak_vpin = max(b["vpin_pct"] for _, b in cluster)
        avg_ofi = sum(b["ofi_pct"] for _, b in cluster) / len(cluster)
        has_vacuum = any(b["regime"] == "LIQUIDITY_VACUUM" for _, b in cluster)
        severity = "VACUUM" if has_vacuum else "TOXIC"

        if avg_ofi >= 18.0:
            dom_flow = "BUY_TOXIC"
        elif avg_ofi <= -18.0:
            dom_flow = "SELL_TOXIC"
        else:
            dom_flow = "TWO_SIDED"

        if severity == "VACUUM":
            label = f"VACUUM {peak_z:.1f}σ" if peak_z >= 2.0 else f"VACUUM {peak_tox:.0f}"
        else:
            label = f"TOXIC VPIN {peak_vpin:.0f}%"

        vacuum_zones.append(
            {
                "start_time": start_t,
                "end_time": end_t,
                "high_price": round(hi_px, decimals),
                "low_price": round(lo_px, decimals),
                "peak_toxicity": round(peak_tox, 1),
                "peak_spread_zscore": round(peak_z, 2),
                "peak_vpin_pct": round(peak_vpin, 1),
                "severity": severity,
                "dominant_flow": dom_flow,
                "label": label,
            }
        )

    for c, b in zip(work_candles, out_bars):
        if b["regime"] in ("TOXIC_FLOW", "LIQUIDITY_VACUUM"):
            cur_cluster.append((c, b))
        else:
            if cur_cluster:
                _flush_cluster(cur_cluster)
                cur_cluster = []
    if cur_cluster:
        _flush_cluster(cur_cluster)

    # Keep the most recent 18 zones to avoid visual clutter
    vacuum_zones = vacuum_zones[-18:]

    if summary_regime == "LIQUIDITY_VACUUM":
        rec_action = "PAUSE EXECUTION · LP VACUUM"
    elif summary_regime == "TOXIC_FLOW":
        rec_action = "LIMIT ORDERS ONLY · HIGH VPIN"
    elif summary_regime == "ELEVATED":
        rec_action = "TIGHTEN SLIPPAGE · ELEVATED FLOW"
    else:
        rec_action = "CLEAN LIQUIDITY · NORMAL EXEC"

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "decimals": decimals,
        "pip_size": pip_size,
        "bucket_size": b_size,
        "is_simulated": is_simulated,
        "data_source": data_source,
        "bars": out_bars,
        "vacuum_zones": vacuum_zones,
        "vpin_buckets": vpin_buckets,
        "summary": {
            "toxicity_score": summary_tox,
            "toxicity_regime": summary_regime,
            "vpin_pct": round(summary_vpin, 1),
            "signed_ofi_pct": round(summary_ofi, 1),
            "spread_pips": round(cur_spread_pips, 2),
            "session_baseline_spread_pips": round(sess_mean_sp, 2),
            "spread_zscore": round(cur_spread_z, 2),
            "session": SESSION_DISPLAY.get(cur_session, "LONDON"),
            "quote_skew_score": round(summary_skew_score, 3),
            "skew_label": summary_skew_label,
            "bid_lead_pct": round(summary_bid_lead, 1),
            "ask_lead_pct": round(summary_ask_lead, 1),
            "widening_bias": summary_widening,
            "live_ticks_sampled": live_tick_count,
            "vpin_buckets_completed": len(vpin_buckets),
            "vacuum_zones_count": len(vacuum_zones),
            "recommended_action": rec_action,
        },
    }


def evaluate_toxicity_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    candles: List[ForexCandle],
    mode: str = "balanced",
    max_vpin_pct: float = 70.0,
    max_spread_zscore: float = 2.5,
    bucket_size: int = 50,
    live_store: Optional[ForexToxicityTickStore] = None,
    live_tick: Optional[ForexTick] = None,
    redis_telemetry: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Modular Quant Bot Gate (Module #4 — Toxic Flow Auto-Pause Gate) for ForexBotLab:
    Protects automated bots from adverse selection, LP spread blowouts ("Liquidity Vacuum"),
    and toxic informed flow spikes.

    Modes:
      - 'vacuum_only': blocks only during extreme LIQUIDITY_VACUUM (Z >= 3.0 or Toxicity >= 78)
      - 'balanced': blocks LIQUIDITY_VACUUM, Spread Z >= max_spread_zscore, or VPIN >= max_vpin_pct
                    when flow is adverse to signal (or extreme VPIN >= max_vpin_pct + 10)
      - 'strict': blocks any TOXIC_FLOW / LIQUIDITY_VACUUM, Spread Z >= min(2.0, max_spread_zscore),
                  VPIN >= max_vpin_pct regardless of direction, or strong adverse LP Quote-Skew
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    norm_mode = str(mode or "balanced").strip().lower()
    vpin_cap = _clamp(float(max_vpin_pct or 70.0), 40.0, 95.0)
    z_cap = _clamp(float(max_spread_zscore or 2.5), 1.2, 6.0)

    store = live_store if live_store is not None else forex_toxicity_store
    local_ticks = store.get_ticks(broker, symbol)

    # Cross-process Redis L1 telemetry bridge: when running inside a separate Celery worker
    # container where local WS memory is empty, prefer fresh (<45s) live L1 metrics published
    # by FastAPI's `ws_manager.py`!
    use_redis = (
        not local_ticks
        and isinstance(redis_telemetry, dict)
        and (time.time() - float(redis_telemetry.get("updated_at") or 0.0)) <= 45.0
    )

    if use_redis and redis_telemetry is not None:
        s = redis_telemetry
        data_source = "redis_live_l1"
    else:
        snap = build_toxicity_vpin_snapshot(
            broker=broker,
            symbol=symbol,
            timeframe=timeframe,
            candles=candles[-120:] if len(candles) > 120 else candles,
            bucket_size=bucket_size,
            live_store=store,
            live_tick=live_tick,
        )
        s = snap["summary"]
        data_source = snap["data_source"]

    tox = float(s["toxicity_score"])
    regime = str(s["toxicity_regime"])
    vpin = float(s["vpin_pct"])
    ofi = float(s["signed_ofi_pct"])
    sp_z = float(s["spread_zscore"])
    sp_pips = float(s["spread_pips"])
    skew = float(s["quote_skew_score"])

    metrics = {
        "toxicity_score": tox,
        "toxicity_regime": regime,
        "vpin_pct": vpin,
        "signed_ofi_pct": ofi,
        "spread_zscore": sp_z,
        "spread_pips": sp_pips,
        "quote_skew_score": skew,
        "mode": norm_mode,
        "data_source": data_source,
    }

    # 1. Universal Liquidity Vacuum Auto-Pause (applies to all modes)
    if regime == "LIQUIDITY_VACUUM" or sp_z >= 3.0:
        return (
            False,
            f"Toxicity Gate paused {norm_sig.upper()} — LIQUIDITY VACUUM (Spread {sp_pips:.1f}p, Z={sp_z:+.2f}σ, Tox={tox:.0f})",
            metrics,
        )

    if norm_mode == "vacuum_only":
        return (
            True,
            f"Toxicity Gate (Vacuum-Only) confirmed {norm_sig.upper()} (Z={sp_z:+.2f}σ, VPIN={vpin:.1f}%)",
            metrics,
        )

    # 2. Spread Z-Score blowout guard
    eff_z_cap = min(2.0, z_cap) if norm_mode == "strict" else z_cap
    if sp_z >= eff_z_cap:
        return (
            False,
            f"Toxicity Gate paused {norm_sig.upper()} — Spread Z-Score {sp_z:+.2f}σ >= {eff_z_cap:.1f}σ ({sp_pips:.1f}p)",
            metrics,
        )

    # 3. VPIN Informed-Flow Toxicity check
    is_adverse_flow = (norm_sig == "buy" and ofi <= -15.0) or (norm_sig == "sell" and ofi >= 15.0)
    if norm_mode == "strict":
        if regime == "TOXIC_FLOW" or vpin >= vpin_cap:
            return (
                False,
                f"Toxicity Gate (Strict) paused {norm_sig.upper()} — VPIN {vpin:.1f}% / {regime} (Tox={tox:.0f})",
                metrics,
            )
        is_adverse_skew = (norm_sig == "buy" and skew <= -0.45) or (norm_sig == "sell" and skew >= 0.45)
        if is_adverse_skew:
            return (
                False,
                f"Toxicity Gate (Strict) paused {norm_sig.upper()} — Adverse LP Quote-Skew ({skew:+.2f}, {s['skew_label']})",
                metrics,
            )
    else:
        # Balanced: block extreme VPIN unconditionally, or elevated VPIN when order flow opposes our side
        if vpin >= min(92.0, vpin_cap + 10.0):
            return (
                False,
                f"Toxicity Gate paused {norm_sig.upper()} — Extreme VPIN {vpin:.1f}% (cap {vpin_cap:.0f}%)",
                metrics,
            )
        if vpin >= vpin_cap and is_adverse_flow:
            return (
                False,
                f"Toxicity Gate paused {norm_sig.upper()} — Adverse Toxic Flow (VPIN {vpin:.1f}%, OFI {ofi:+.1f}%)",
                metrics,
            )

    return (
        True,
        f"Toxicity Gate confirmed {norm_sig.upper()} ({regime}, VPIN={vpin:.1f}%, Z={sp_z:+.2f}σ, Skew={skew:+.2f})",
        metrics,
    )


_REDIS_PUBLISH_LAST_TS: Dict[str, float] = {}


def _toxicity_redis_key(broker: str, symbol: str) -> str:
    return f"forex:toxicity:l1:{str(broker or 'exness').strip().lower()}:{to_canonical_pair(symbol)}"


async def publish_toxicity_telemetry_redis(broker: str, symbol: str, min_interval_sec: float = 2.0) -> None:
    """
    Throttled fail-open publisher from FastAPI WS process -> Redis (TTL 45s) so separate
    Celery bot worker processes receive real live 50-tick VPIN, Spread Z-Score & LP Quote-Skew.
    """
    key = _toxicity_redis_key(broker, symbol)
    now_mono = time.monotonic()
    if now_mono - _REDIS_PUBLISH_LAST_TS.get(key, 0.0) < min_interval_sec:
        return
    _REDIS_PUBLISH_LAST_TS[key] = now_mono

    payload = forex_toxicity_store.export_live_telemetry(broker, symbol)
    if not payload:
        return
    try:
        from app.core.redis import redis_manager

        client = redis_manager.get_redis()
        if client is not None:
            await client.set(key, json.dumps(payload), ex=45)
    except Exception as e:
        logger.debug(f"Toxicity Redis publish skipped for {key}: {e}")


def read_toxicity_telemetry_redis_sync(broker: str, symbol: str) -> Optional[Dict[str, Any]]:
    """
    Fail-open synchronous Redis reader for Celery worker (`run_forex_bots_task`).
    Returns None cleanly if Redis is unavailable or telemetry is stale.
    """
    key = _toxicity_redis_key(broker, symbol)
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
        logger.debug(f"Toxicity Redis read skipped for {key}: {e}")
    return None


forex_toxicity_store = ForexToxicityTickStore()
