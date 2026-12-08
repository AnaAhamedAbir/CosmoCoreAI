"""
Modular Forex Quantitative Tick-Footprint Engine (ATAS / Quantower L1 Tick-Flow Standard).

Provides:
1. ForexLiveFootprintStore — bounded in-memory Lee-Ready tick-rule aggregator fed by live
   Exness / OANDA / fallback WebSocket ticks.
2. build_footprint_snapshot — merges live L1 tick buckets with deterministic sub-candle
   intra-bar profiles to produce per-candle Bid/Ask clusters, POC, Value Area (70% VAH/VAL),
   Diagonal Imbalances (>= 300%), Stacked Imbalance S/R Zones, Unfinished Auctions,
   Absorption Markers, Cumulative Tick Delta (CVD), and Session Tick Volume Profile.
"""

from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.forex.services.base_broker import ForexCandle, ForexTick, get_price_decimals, to_canonical_pair

TIMEFRAME_SECONDS_MAP: Dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "15s": 15,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "10m": 600,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "1d": 86400,
    "1w": 604800,
}

# One-tier finer sub-candle mapping for deterministic historical intra-bar reconstruction
SUB_TIMEFRAME_MAP: Dict[str, Tuple[str, int]] = {
    "1m": ("15s", 4),
    "5m": ("1m", 5),
    "15m": ("1m", 15),
    "30m": ("5m", 6),
    "1h": ("5m", 12),
    "4h": ("15m", 16),
    "1d": ("1h", 24),
}


def get_timeframe_seconds(timeframe: str) -> int:
    return TIMEFRAME_SECONDS_MAP.get(timeframe, 900)


def get_sub_timeframe(timeframe: str) -> Optional[Tuple[str, int]]:
    return SUB_TIMEFRAME_MAP.get(timeframe)


def get_footprint_row_size(
    symbol: str,
    timeframe: str,
    ref_price: Optional[float] = None,
    step_multiplier: float = 1.0,
) -> float:
    """
    Choose an institutional pip/point row step tailored to the Forex/Metals/CFD instrument
    and timeframe, scaled by optional user multiplier (0.5x, 1x, 2x, 5x).
    """
    upper = to_canonical_pair(symbol).upper()
    tf_sec = get_timeframe_seconds(timeframe)
    mult = max(0.25, min(float(step_multiplier or 1.0), 10.0))

    if upper.startswith("BTC"):
        base = 10.0 if tf_sec <= 300 else (25.0 if tf_sec <= 1800 else (50.0 if tf_sec <= 14400 else 150.0))
    elif upper.startswith("ETH"):
        base = 1.0 if tf_sec <= 300 else (2.0 if tf_sec <= 1800 else (5.0 if tf_sec <= 14400 else 15.0))
    elif upper.startswith("XAU"):
        base = 0.25 if tf_sec <= 300 else (0.50 if tf_sec <= 1800 else (1.00 if tf_sec <= 14400 else 2.50))
    elif upper.startswith("XAG"):
        base = 0.01 if tf_sec <= 300 else (0.02 if tf_sec <= 1800 else (0.05 if tf_sec <= 14400 else 0.10))
    elif "JPY" in upper:
        # 1 pip = 0.01
        base = 0.005 if tf_sec <= 60 else (0.01 if tf_sec <= 900 else (0.02 if tf_sec <= 3600 else (0.05 if tf_sec <= 14400 else 0.10)))
    else:
        # Standard FX pairs: 1 pip = 0.0001
        base = 0.00005 if tf_sec <= 60 else (0.0001 if tf_sec <= 900 else (0.0002 if tf_sec <= 3600 else (0.0005 if tf_sec <= 14400 else 0.0010)))

    # Guard against very small/large unlisted prices if ref_price is given
    if ref_price and ref_price > 0 and base / ref_price > 0.05:
        base = round(ref_price * 0.001, get_price_decimals(symbol)) or base

    step = base * mult
    decimals = max(get_price_decimals(symbol), 5 if step < 0.001 else (3 if step < 0.1 else 2))
    return round(step, decimals)


def quantize_price(price: float, row_size: float, decimals: int) -> float:
    if row_size <= 0:
        return round(price, decimals)
    return round(round(price / row_size) * row_size, decimals)


@dataclass
class _RawTickEvent:
    ts: float
    price: float
    side: str  # "buy" | "sell"
    spread_pips: float


@dataclass
class _SymbolTickState:
    last_mid: Optional[float] = None
    last_bid: Optional[float] = None
    last_ask: Optional[float] = None
    last_side: str = "buy"
    events: Deque[_RawTickEvent] = field(default_factory=lambda: deque(maxlen=6000))


class ForexLiveFootprintStore:
    """
    Bounded in-memory Lee-Ready tick store for live L1 Forex quote streams.
    Memory cost: max 6000 lightweight tuples per active symbol (~350KB worst case).
    """

    def __init__(self, max_symbols: int = 32):
        self._max_symbols = max_symbols
        self._store: Dict[str, _SymbolTickState] = {}

    @staticmethod
    def _key(broker: str, symbol: str) -> str:
        return f"{str(broker or 'exness').strip().lower()}:{to_canonical_pair(symbol)}"

    def ingest_tick(self, broker: str, tick: ForexTick) -> None:
        key = self._key(broker, tick.symbol)
        state = self._store.get(key)
        if state is None:
            if len(self._store) >= self._max_symbols:
                oldest_key = next(iter(self._store))
                self._store.pop(oldest_key, None)
            state = _SymbolTickState()
            self._store[key] = state

        bid = float(tick.bid)
        ask = float(tick.ask)
        mid = float(tick.mid) if tick.mid else (bid + ask) / 2.0
        if not (math.isfinite(bid) and math.isfinite(ask) and mid > 0):
            return

        # Deduplicate unchanged cached/polled quotes so stationary prices never inflate a single price bin
        if (
            state.last_mid is not None
            and bid == state.last_bid
            and ask == state.last_ask
            and mid == state.last_mid
        ):
            return

        # Lee-Ready / L1 Tick Rule classification
        side = state.last_side
        if state.last_mid is not None:
            if mid > state.last_mid or (mid == state.last_mid and state.last_ask is not None and ask > state.last_ask):
                side = "buy"
            elif mid < state.last_mid or (mid == state.last_mid and state.last_bid is not None and bid < state.last_bid):
                side = "sell"

        state.last_mid = mid
        state.last_bid = bid
        state.last_ask = ask
        state.last_side = side

        exec_price = ask if side == "buy" else bid
        ts = float(tick.timestamp or time.time())
        state.events.append(_RawTickEvent(ts=ts, price=exec_price, side=side, spread_pips=float(tick.spread_pips or 0.0)))

    def get_ticks_by_bucket(
        self,
        broker: str,
        symbol: str,
        tf_sec: int,
        min_time: int,
    ) -> Tuple[Dict[int, List[_RawTickEvent]], float]:
        """
        Returns (bucket_ts -> list[_RawTickEvent], recent_tick_velocity_per_min).
        """
        key = self._key(broker, symbol)
        state = self._store.get(key)
        if not state or not state.events:
            return {}, 0.0

        buckets: Dict[int, List[_RawTickEvent]] = {}
        now = time.time()
        recent_60s = 0

        for ev in list(state.events):
            if now - ev.ts <= 60.0:
                recent_60s += 1
            b_ts = int(ev.ts // tf_sec) * tf_sec
            if b_ts < min_time:
                continue
            buckets.setdefault(b_ts, []).append(ev)

        return buckets, float(recent_60s)


def _compute_value_area(
    sorted_levels: List[Dict[str, Any]],
    poc_idx: int,
    total_ticks: int,
    value_area_pct: float = 0.70,
) -> Tuple[float, float]:
    """Standard 70% Market Profile Value Area expansion outward from POC."""
    if not sorted_levels:
        return 0.0, 0.0
    if len(sorted_levels) == 1 or total_ticks <= 0:
        px = sorted_levels[0]["price"]
        return px, px

    target = total_ticks * value_area_pct
    acc = sorted_levels[poc_idx]["total"]
    lo = poc_idx
    hi = poc_idx

    while acc < target and (lo > 0 or hi < len(sorted_levels) - 1):
        below_vol = sorted_levels[lo - 1]["total"] if lo > 0 else -1
        above_vol = sorted_levels[hi + 1]["total"] if hi < len(sorted_levels) - 1 else -1
        if above_vol >= below_vol and hi < len(sorted_levels) - 1:
            hi += 1
            acc += sorted_levels[hi]["total"]
        elif lo > 0:
            lo -= 1
            acc += sorted_levels[lo]["total"]
        else:
            break

    return sorted_levels[hi]["price"], sorted_levels[lo]["price"]


def _distribute_candle_to_bins(
    candle: ForexCandle,
    row_size: float,
    decimals: int,
    bins: Dict[float, List[int]],
    volume_scale: float = 1.0,
) -> Tuple[int, int]:
    """
    Deterministic intra-bar distribution of a candle (or sub-candle) across its [low, high] price bins.
    Uses OHLC path weighting (no random noise): body favors direction, wicks distribute two-way auction.
    Returns (added_bid_ticks, added_ask_ticks) in O(P) without re-scanning existing bins.
    """
    low_q = quantize_price(candle.low, row_size, decimals)
    high_q = quantize_price(candle.high, row_size, decimals)
    if high_q < low_q:
        low_q, high_q = high_q, low_q

    n_steps = int(round((high_q - low_q) / row_size)) + 1 if row_size > 0 else 1
    # Cap per-bar bins to avoid pathological spikes on huge flash candles
    if n_steps > 60:
        stride = max(1, math.ceil(n_steps / 60))
        prices = [round(low_q + i * row_size, decimals) for i in range(0, n_steps, stride)]
        if prices[-1] != high_q:
            prices.append(high_q)
    else:
        prices = [round(low_q + i * row_size, decimals) for i in range(max(1, n_steps))]

    base_vol = max(int(round(candle.volume or 0)), len(prices) * 2)
    raw_vol = max(len(prices), int(round(base_vol * max(0.1, min(volume_scale, 1.0)))))
    is_bull = candle.close >= candle.open
    body_lo = min(candle.open, candle.close)
    body_hi = max(candle.open, candle.close)
    close_q = quantize_price(candle.close, row_size, decimals)

    weights: List[float] = []
    for px in prices:
        w = 1.0
        if body_lo - row_size * 0.5 <= px <= body_hi + row_size * 0.5:
            w += 1.35
        if abs(px - close_q) <= row_size * 0.51:
            w += 0.65
        weights.append(w)

    w_sum = sum(weights) or 1.0
    added_bid = 0
    added_ask = 0
    for px, w in zip(prices, weights):
        level_total = max(1, int(round(raw_vol * (w / w_sum))))
        in_body = body_lo - row_size * 0.5 <= px <= body_hi + row_size * 0.5

        if in_body:
            buy_ratio = 0.68 if is_bull else 0.32
        elif px > body_hi:
            # Upper wick: aggressive buyers met passive sellers
            buy_ratio = 0.56 if is_bull else 0.38
        else:
            # Lower wick: aggressive sellers met passive buyers
            buy_ratio = 0.62 if is_bull else 0.44

        ask_ticks = max(0, int(round(level_total * buy_ratio)))
        bid_ticks = max(0, level_total - ask_ticks)
        added_bid += bid_ticks
        added_ask += ask_ticks

        slot = bins.get(px)
        if slot is None:
            bins[px] = [bid_ticks, ask_ticks]
        else:
            slot[0] += bid_ticks
            slot[1] += ask_ticks

    return added_bid, added_ask


def build_footprint_snapshot(
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    sub_candles: Optional[List[ForexCandle]] = None,
    step_multiplier: float = 1.0,
    imbalance_ratio: float = 3.0,
    min_imbalance_ticks: int = 3,
    is_simulated: bool = False,
    live_store: Optional[ForexLiveFootprintStore] = None,
) -> Dict[str, Any]:
    """
    Build a full institutional FX Tick-Footprint payload ready for Canvas 2D rendering.
    """
    canon_sym = to_canonical_pair(symbol)
    tf_sec = get_timeframe_seconds(timeframe)
    decimals = get_price_decimals(canon_sym)
    ref_price = candles[-1].close if candles else None
    row_size = get_footprint_row_size(canon_sym, timeframe, ref_price=ref_price, step_multiplier=step_multiplier)
    ratio = max(1.5, min(float(imbalance_ratio or 3.0), 10.0))

    if not candles:
        return {
            "broker": broker,
            "symbol": canon_sym,
            "timeframe": timeframe,
            "row_size": row_size,
            "decimals": decimals,
            "is_simulated": is_simulated,
            "data_source": "empty",
            "bars": [],
            "stacked_zones": [],
            "naked_pocs": [],
            "session_profile": [],
            "summary": {
                "net_cvd": 0,
                "last_bar_delta": 0,
                "total_ticks": 0,
                "buy_pressure_pct": 50.0,
                "session_poc": 0.0,
                "session_vah": 0.0,
                "session_val": 0.0,
                "stacked_imbalance_count": 0,
                "absorption_count": 0,
                "divergence_count": 0,
                "naked_poc_count": 0,
                "tick_velocity_per_min": 0.0,
                "bias": "NEUTRAL",
            },
        }

    is_intraday = tf_sec < 86400
    min_time = int(candles[0].time // tf_sec) * tf_sec if is_intraday else candles[0].time
    live_buckets: Dict[int, List[_RawTickEvent]] = {}
    tick_velocity = 0.0
    if live_store is not None:
        live_buckets, tick_velocity = live_store.get_ticks_by_bucket(broker, canon_sym, tf_sec, min_time)

    # Index finer sub-candles by parent timeframe bucket
    sub_by_bucket: Dict[int, List[ForexCandle]] = {}
    if sub_candles:
        for sc in sub_candles:
            b_ts = int(sc.time // tf_sec) * tf_sec
            if b_ts >= min_time:
                sub_by_bucket.setdefault(b_ts, []).append(sc)

    session_bins: Dict[float, List[int]] = {}
    bars_out: List[Dict[str, Any]] = []
    stacked_zones_out: List[Dict[str, Any]] = []
    running_cvd = 0
    total_buy_all = 0
    total_sell_all = 0
    absorption_count = 0
    live_bar_count = 0
    sub_bar_count = 0

    for c_idx, c in enumerate(candles):
        b_ts = int(c.time // tf_sec) * tf_sec
        bar_time = b_ts if is_intraday else c.time
        bar_open = c.open
        bar_high = c.high
        bar_low = c.low
        bar_close = c.close
        is_latest_bar = c_idx == len(candles) - 1

        # price -> [bid_ticks, ask_ticks]
        bins: Dict[float, List[int]] = {}
        max_delta = 0
        min_delta = 0
        spread_peak = 0.0
        source = "ohlc_profile"

        raw_live_evs = live_buckets.get(b_ts)
        # Filter out any cross-feed outlier ticks (e.g. >1.5% away from candle close) so a stale/mismatched
        # feed can never draw floating clusters far above or below the real candlestick
        live_evs: List[_RawTickEvent] = []
        if raw_live_evs and c.close > 0:
            max_dev = max(c.close * 0.015, (c.high - c.low) * 2.0 + row_size * 4.0)
            live_evs = [ev for ev in raw_live_evs if abs(ev.price - c.close) <= max_dev]

        subs = sub_by_bucket.get(b_ts)
        if live_evs and len(live_evs) >= 2:
            source = "live_ticks"
            live_bar_count += 1
            first_live_ts = live_evs[0].ts
            cur_d = 0
            live_min_px = min(ev.price for ev in live_evs)
            live_max_px = max(ev.price for ev in live_evs)
            candle_span = max(0.0, c.high - c.low)
            live_span = max(0.0, live_max_px - live_min_px)

            # If WS joined mid-candle or live ticks haven't yet covered the bar's prior range,
            # seed the earlier/uncovered portion cleanly so the active bar is never hollow or floating
            joined_mid_bar = first_live_ts > b_ts + min(15.0, tf_sec * 0.2)
            under_covered = candle_span > row_size * 2.0 and live_span < candle_span * 0.65
            if joined_mid_bar or under_covered:
                seeded_from_subs = False
                if subs:
                    for sc in subs:
                        if sc.time < first_live_ts:
                            ab, aa = _distribute_candle_to_bins(sc, row_size, decimals, bins)
                            cur_d += aa - ab
                            if cur_d > max_delta:
                                max_delta = cur_d
                            if cur_d < min_delta:
                                min_delta = cur_d
                            seeded_from_subs = True
                if not seeded_from_subs:
                    elapsed_frac = max(0.15, min(0.85, (first_live_ts - b_ts) / max(1.0, float(tf_sec))))
                    ab, aa = _distribute_candle_to_bins(c, row_size, decimals, bins, volume_scale=elapsed_frac)
                    cur_d += aa - ab
                    if cur_d > max_delta:
                        max_delta = cur_d
                    if cur_d < min_delta:
                        min_delta = cur_d

            for ev in live_evs:
                px = quantize_price(ev.price, row_size, decimals)
                slot = bins.get(px)
                if slot is None:
                    slot = [0, 0]
                    bins[px] = slot
                if ev.side == "buy":
                    slot[1] += 1
                    cur_d += 1
                else:
                    slot[0] += 1
                    cur_d -= 1
                if cur_d > max_delta:
                    max_delta = cur_d
                if cur_d < min_delta:
                    min_delta = cur_d
                if ev.spread_pips > spread_peak:
                    spread_peak = ev.spread_pips

            if is_latest_bar:
                bar_high = max(bar_high, live_max_px)
                bar_low = min(bar_low, live_min_px)
                bar_close = live_evs[-1].price
        elif subs:
            source = "sub_candles"
            sub_bar_count += 1
            cur_d = 0
            for sc in subs:
                ab, aa = _distribute_candle_to_bins(sc, row_size, decimals, bins)
                cur_d += aa - ab
                if cur_d > max_delta:
                    max_delta = cur_d
                if cur_d < min_delta:
                    min_delta = cur_d
        else:
            _distribute_candle_to_bins(c, row_size, decimals, bins)

        if not bins:
            px = quantize_price(c.close, row_size, decimals)
            bins[px] = [1, 1]

        sorted_prices = sorted(bins.keys())
        levels: List[Dict[str, Any]] = []
        bar_buy = 0
        bar_sell = 0
        poc_idx = 0
        poc_vol = -1

        for idx, px in enumerate(sorted_prices):
            bid_t, ask_t = bins[px]
            tot = bid_t + ask_t
            bar_sell += bid_t
            bar_buy += ask_t
            if tot > poc_vol:
                poc_vol = tot
                poc_idx = idx

            levels.append({
                "price": px,
                "bid": bid_t,
                "ask": ask_t,
                "total": tot,
                "delta": ask_t - bid_t,
                "imbalance": None,
                "is_poc": False,
            })

            s_slot = session_bins.get(px)
            if s_slot is None:
                session_bins[px] = [bid_t, ask_t]
            else:
                s_slot[0] += bid_t
                s_slot[1] += ask_t

        levels[poc_idx]["is_poc"] = True
        poc_price = levels[poc_idx]["price"]

        # Diagonal Bid/Ask Imbalance (ATAS / Quantower rule):
        # Buy imbalance at level i: ask[i] >= ratio * bid[i - 1]
        # Sell imbalance at level i: bid[i] >= ratio * ask[i + 1]
        for i in range(len(levels)):
            ask_i = levels[i]["ask"]
            bid_i = levels[i]["bid"]
            if i > 0:
                bid_below = levels[i - 1]["bid"]
                if ask_i >= min_imbalance_ticks and (bid_below == 0 or ask_i >= ratio * bid_below):
                    levels[i]["imbalance"] = "buy"
            if i < len(levels) - 1 and levels[i]["imbalance"] is None:
                ask_above = levels[i + 1]["ask"]
                if bid_i >= min_imbalance_ticks and (ask_above == 0 or bid_i >= ratio * ask_above):
                    levels[i]["imbalance"] = "sell"

        # Detect Stacked Imbalances (>= 3 consecutive same-side imbalances)
        run_side: Optional[str] = None
        run_start = 0
        run_len = 0
        bar_stacked = 0

        def _flush_run(end_idx: int) -> None:
            nonlocal bar_stacked
            if run_side and run_len >= 3:
                bar_stacked += 1
                stacked_zones_out.append({
                    "bar_time": bar_time,
                    "side": run_side,
                    "low_price": levels[run_start]["price"],
                    "high_price": levels[end_idx]["price"],
                    "count": run_len,
                })

        for i, lv in enumerate(levels):
            imb = lv["imbalance"]
            if imb and imb == run_side:
                run_len += 1
            else:
                _flush_run(i - 1)
                if imb:
                    run_side = imb
                    run_start = i
                    run_len = 1
                else:
                    run_side = None
                    run_len = 0
        _flush_run(len(levels) - 1)

        total_bar_ticks = bar_buy + bar_sell
        bar_delta = bar_buy - bar_sell
        running_cvd += bar_delta
        total_buy_all += bar_buy
        total_sell_all += bar_sell

        if source == "ohlc_profile":
            max_delta = max(0, bar_delta, int(abs(bar_delta) * 0.25))
            min_delta = min(0, bar_delta, -int(abs(bar_delta) * 0.25))

        vah, val = _compute_value_area(levels, poc_idx, total_bar_ticks)

        # Unfinished auction check (both sides active at bar extremes)
        unfinished_low = bool(levels[0]["bid"] > 0 and levels[0]["ask"] > 0 and len(levels) >= 3)
        unfinished_high = bool(levels[-1]["bid"] > 0 and levels[-1]["ask"] > 0 and len(levels) >= 3)

        # Absorption detector: strong positive delta on a bearish close (sell absorption) or
        # strong negative delta on a bullish close (buy absorption) with elevated bar ticks
        delta_pct = round((bar_delta / total_bar_ticks) * 100.0, 1) if total_bar_ticks > 0 else 0.0
        absorption: Optional[str] = None
        if total_bar_ticks >= 12:
            if bar_close < bar_open and delta_pct >= 18.0:
                absorption = "sell"
                absorption_count += 1
            elif bar_close > bar_open and delta_pct <= -18.0:
                absorption = "buy"
                absorption_count += 1

        bars_out.append({
            "time": bar_time,
            "open": bar_open,
            "high": bar_high,
            "low": bar_low,
            "close": bar_close,
            "poc": poc_price,
            "vah": vah,
            "val": val,
            "buy_ticks": bar_buy,
            "sell_ticks": bar_sell,
            "total_ticks": total_bar_ticks,
            "delta": bar_delta,
            "delta_pct": delta_pct,
            "cvd": running_cvd,
            "max_delta": max_delta,
            "min_delta": min_delta,
            "spread_peak": round(spread_peak, 2),
            "unfinished_high": unfinished_high,
            "unfinished_low": unfinished_low,
            "absorption": absorption,
            "divergence": None,
            "stacked_count": bar_stacked,
            "source": source,
            "levels": levels,
        })

    # Phase 2 Quant: Delta Divergence Detection (Price Swing vs Bar Delta / CVD Exhaustion)
    divergence_count = 0
    for i in range(3, len(bars_out)):
        cur = bars_out[i]
        rng = cur["high"] - cur["low"]
        if rng <= 0 or cur["total_ticks"] < 8:
            continue
        window = bars_out[max(0, i - 6) : i]
        prev_hi_bar = max(window, key=lambda b: b["high"])
        prev_lo_bar = min(window, key=lambda b: b["low"])

        if (
            cur["high"] > prev_hi_bar["high"]
            and (cur["delta_pct"] <= -10.0 or cur["cvd"] < prev_hi_bar["cvd"])
            and cur["close"] <= cur["high"] - rng * 0.25
        ):
            cur["divergence"] = "bearish"
            divergence_count += 1
        elif (
            cur["low"] < prev_lo_bar["low"]
            and (cur["delta_pct"] >= 10.0 or cur["cvd"] > prev_lo_bar["cvd"])
            and cur["close"] >= cur["low"] + rng * 0.25
        ):
            cur["divergence"] = "bullish"
            divergence_count += 1

    # Phase 2 Quant: Naked POC (nPOC) — Unmitigated historical candle POCs never revisited by later candles
    raw_npocs: List[Dict[str, Any]] = []
    n_bars = len(bars_out)
    if n_bars >= 3:
        # Suffix min-low and max-high arrays for O(N) unmitigated check
        suffix_min_low = [0.0] * n_bars
        suffix_max_high = [0.0] * n_bars
        suffix_min_low[-1] = bars_out[-1]["low"]
        suffix_max_high[-1] = bars_out[-1]["high"]
        for i in range(n_bars - 2, -1, -1):
            suffix_min_low[i] = min(bars_out[i]["low"], suffix_min_low[i + 1])
            suffix_max_high[i] = max(bars_out[i]["high"], suffix_max_high[i + 1])

        avg_ticks = max(1.0, sum(b["total_ticks"] for b in bars_out) / n_bars)
        for i in range(n_bars - 2):
            b = bars_out[i]
            poc = b["poc"]
            # Unmitigated if POC lies strictly outside the [min_low, max_high] envelope of all subsequent bars
            if poc > suffix_max_high[i + 1] or poc < suffix_min_low[i + 1]:
                if b["total_ticks"] >= avg_ticks * 0.65:
                    raw_npocs.append({
                        "bar_time": b["time"],
                        "price": poc,
                        "total_ticks": b["total_ticks"],
                        "side": "buy" if b["delta"] >= 0 else "sell",
                    })

    # Deduplicate nearby nPOCs within 1.5 * row_size and retain strongest 10
    naked_pocs_out: List[Dict[str, Any]] = []
    for cand in sorted(raw_npocs, key=lambda x: (x["total_ticks"], x["bar_time"]), reverse=True):
        if any(abs(cand["price"] - kept["price"]) <= row_size * 1.5 for kept in naked_pocs_out):
            continue
        naked_pocs_out.append(cand)
        if len(naked_pocs_out) >= 10:
            break
    naked_pocs_out.sort(key=lambda x: x["bar_time"])

    # Build Session Tick Volume Profile across loaded window (capped to 48 clean histogram bins)
    session_prices = sorted(session_bins.keys())
    raw_session_levels = [
        {
            "price": px,
            "bid": session_bins[px][0],
            "ask": session_bins[px][1],
            "total": session_bins[px][0] + session_bins[px][1],
            "delta": session_bins[px][1] - session_bins[px][0],
        }
        for px in session_prices
    ]
    total_session_ticks = total_buy_all + total_sell_all
    if raw_session_levels:
        s_poc_idx = max(range(len(raw_session_levels)), key=lambda i: raw_session_levels[i]["total"])
        session_poc = raw_session_levels[s_poc_idx]["price"]
        session_vah, session_val = _compute_value_area(raw_session_levels, s_poc_idx, total_session_ticks)
    else:
        session_poc = session_vah = session_val = 0.0

    # Downsample session profile histogram if > 60 rows for ultra-fast mobile Canvas rendering
    if len(raw_session_levels) > 60:
        group_sz = math.ceil(len(raw_session_levels) / 60)
        compact_profile: List[Dict[str, Any]] = []
        for i in range(0, len(raw_session_levels), group_sz):
            chunk = raw_session_levels[i : i + group_sz]
            mid_px = chunk[len(chunk) // 2]["price"]
            b_sum = sum(x["bid"] for x in chunk)
            a_sum = sum(x["ask"] for x in chunk)
            compact_profile.append({
                "price": mid_px,
                "bid": b_sum,
                "ask": a_sum,
                "total": b_sum + a_sum,
                "delta": a_sum - b_sum,
            })
        session_profile_out = compact_profile
    else:
        session_profile_out = raw_session_levels

    buy_pressure_pct = round((total_buy_all / total_session_ticks) * 100.0, 1) if total_session_ticks > 0 else 50.0
    last_bar_delta = bars_out[-1]["delta"] if bars_out else 0
    if buy_pressure_pct >= 54.0 and last_bar_delta >= 0:
        bias = "BULLISH"
    elif buy_pressure_pct <= 46.0 and last_bar_delta <= 0:
        bias = "BEARISH"
    else:
        bias = "NEUTRAL"

    if live_bar_count > 0:
        data_source = "live_l1_ticks"
    elif sub_bar_count > 0:
        data_source = "sub_candle_tick_flow"
    else:
        data_source = "ohlc_tick_profile"

    # Keep most recent 18 stacked imbalance zones so chart rays stay crisp & legible
    recent_stacked = stacked_zones_out[-18:]

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "row_size": row_size,
        "decimals": decimals,
        "is_simulated": is_simulated,
        "data_source": data_source,
        "bars": bars_out,
        "stacked_zones": recent_stacked,
        "naked_pocs": naked_pocs_out,
        "session_profile": session_profile_out,
        "summary": {
            "net_cvd": running_cvd,
            "last_bar_delta": last_bar_delta,
            "total_ticks": total_session_ticks,
            "buy_pressure_pct": buy_pressure_pct,
            "session_poc": session_poc,
            "session_vah": session_vah,
            "session_val": session_val,
            "stacked_imbalance_count": len(recent_stacked),
            "absorption_count": absorption_count,
            "divergence_count": divergence_count,
            "naked_poc_count": len(naked_pocs_out),
            "tick_velocity_per_min": round(tick_velocity, 1),
            "bias": bias,
        },
    }


def evaluate_footprint_bot_confirmation(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    signal: str,
    candles: List[ForexCandle],
    sub_candles: Optional[List[ForexCandle]] = None,
    mode: str = "balanced",
    live_store: Optional[ForexLiveFootprintStore] = None,
) -> Tuple[bool, str, Dict[str, Any]]:
    """
    Phase 2 Quant Bot Gate:
    Validates an automated ForexBot BUY/SELL signal against current FX Tick-Footprint
    order-flow (Bias, Bar Delta, Buy Pressure %, Absorption, Delta Divergence & Stacked Imbalances).
    """
    norm_sig = str(signal or "").strip().lower()
    if norm_sig not in ("buy", "sell"):
        return False, f"Invalid signal: {signal}", {}

    snap = build_footprint_snapshot(
        broker=broker,
        symbol=symbol,
        timeframe=timeframe,
        candles=candles[-40:] if len(candles) > 40 else candles,
        sub_candles=sub_candles,
        is_simulated=False,
        live_store=live_store or forex_footprint_store,
    )
    summary = snap["summary"]
    recent_bars = snap["bars"][-3:] if snap["bars"] else []
    recent_stacks = [z for z in snap["stacked_zones"] if recent_bars and z["bar_time"] >= recent_bars[0]["time"]]

    bias = summary["bias"]
    last_delta = summary["last_bar_delta"]
    buy_pct = summary["buy_pressure_pct"]
    has_buy_abs = any(b.get("absorption") == "buy" for b in recent_bars)
    has_sell_abs = any(b.get("absorption") == "sell" for b in recent_bars)
    has_bull_div = any(b.get("divergence") == "bullish" for b in recent_bars)
    has_bear_div = any(b.get("divergence") == "bearish" for b in recent_bars)
    has_buy_stack = any(z["side"] == "buy" for z in recent_stacks)
    has_sell_stack = any(z["side"] == "sell" for z in recent_stacks)

    metrics = {
        "bias": bias,
        "last_bar_delta": last_delta,
        "buy_pressure_pct": buy_pct,
        "net_cvd": summary["net_cvd"],
        "mode": mode,
    }

    strict = str(mode or "balanced").strip().lower() == "strict"
    if norm_sig == "buy":
        if strict:
            confirmed = (
                (last_delta > 0 and buy_pct >= 52.0)
                or has_buy_abs
                or has_bull_div
                or has_buy_stack
            ) and bias != "BEARISH"
            if not confirmed:
                return (
                    False,
                    f"Strict Footprint BUY rejected (Bias={bias}, BarΔ={last_delta}, Buy%={buy_pct}%)",
                    metrics,
                )
        else:
            if bias == "BEARISH" and not (has_buy_abs or has_bull_div or has_buy_stack):
                return (
                    False,
                    f"Footprint BUY blocked by BEARISH flow (BarΔ={last_delta}, Buy%={buy_pct}%)",
                    metrics,
                )
        return True, f"Footprint BUY confirmed (Bias={bias}, BarΔ={last_delta:+d}, Buy%={buy_pct}%)", metrics

    # SELL signal
    if strict:
        confirmed = (
            (last_delta < 0 and buy_pct <= 48.0)
            or has_sell_abs
            or has_bear_div
            or has_sell_stack
        ) and bias != "BULLISH"
        if not confirmed:
            return (
                False,
                f"Strict Footprint SELL rejected (Bias={bias}, BarΔ={last_delta}, Buy%={buy_pct}%)",
                metrics,
            )
    else:
        if bias == "BULLISH" and not (has_sell_abs or has_bear_div or has_sell_stack):
            return (
                False,
                f"Footprint SELL blocked by BULLISH flow (BarΔ={last_delta}, Buy%={buy_pct}%)",
                metrics,
            )
    return True, f"Footprint SELL confirmed (Bias={bias}, BarΔ={last_delta:+d}, Buy%={buy_pct}%)", metrics


class ForexCandleSliceCache:
    """
    Bounded multi-tenant-safe TTL cache for recent Forex OHLC & sub-candle slices.
    Shared between /terminal/candles and /terminal/footprint so toggling Footprint,
    Row Multiplier, or Imbalance Ratio recalculates in <10ms without re-hitting broker APIs.
    Tracks requested_limit so pairs with fewer available historical bars still achieve 100% cache hits.
    """

    def __init__(self, max_entries: int = 160):
        self._max_entries = max_entries
        # key -> (monotonic_ts, is_simulated, requested_limit, candles_list)
        self._cache: Dict[str, Tuple[float, bool, int, List[ForexCandle]]] = {}

    @staticmethod
    def make_key(broker: str, tenant_scope: str, symbol: str, timeframe: str) -> str:
        return f"{str(broker or 'exness').lower()}|{tenant_scope}|{to_canonical_pair(symbol)}|{timeframe}"

    def get(self, key: str, ttl_sec: float, min_count: int = 1) -> Optional[Tuple[bool, List[ForexCandle]]]:
        entry = self._cache.get(key)
        if not entry:
            return None
        ts, is_sim, req_limit, candles = entry
        if (time.monotonic() - ts) > ttl_sec:
            self._cache.pop(key, None)
            return None
        # Hit if we actually hold >= min_count bars OR the upstream fetch already requested >= min_count
        if len(candles) < min_count and req_limit < min_count:
            return None
        return is_sim, candles[-min_count:] if min_count > 0 else list(candles)

    def put(self, key: str, candles: List[ForexCandle], is_simulated: bool, requested_limit: Optional[int] = None) -> None:
        if not candles:
            return
        eff_req = max(int(requested_limit or 0), len(candles))
        if key not in self._cache and len(self._cache) >= self._max_entries:
            oldest_key = next(iter(self._cache))
            self._cache.pop(oldest_key, None)
        existing = self._cache.get(key)
        # Keep the larger slice if a recent cached slice already holds more historical bars
        if existing and (time.monotonic() - existing[0]) < 15.0 and len(existing[3]) > len(candles):
            merged: Dict[int, ForexCandle] = {c.time: c for c in existing[3]}
            for c in candles:
                merged[c.time] = c
            combined = [merged[t] for t in sorted(merged.keys())]
            self._cache[key] = (time.monotonic(), is_simulated, max(existing[2], eff_req), combined)
        else:
            self._cache[key] = (time.monotonic(), is_simulated, eff_req, list(candles))


forex_footprint_store = ForexLiveFootprintStore()
forex_candle_cache = ForexCandleSliceCache()
