"""
Sentinel indicator math & rule evaluation (pure Python, dependency-free, unit-testable).

All indicator rules are evaluated on CLOSED candles only, so a rule fires at most once per bar
and never repaints. Candle tuple layout: (open_time_ms, open, high, low, close, volume).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional, Sequence, Tuple

Candle = Tuple[float, float, float, float, float, float]

TIMEFRAME_MS = {
    "1m": 60_000,
    "5m": 300_000,
    "15m": 900_000,
    "30m": 1_800_000,
    "1h": 3_600_000,
    "4h": 14_400_000,
    "1d": 86_400_000,
}

PRICE_TRIGGERS = ("price_above", "price_below")
CHANGE_TRIGGERS = ("change_24h_above", "change_24h_below")
TICKER_TRIGGERS = PRICE_TRIGGERS + CHANGE_TRIGGERS
INDICATOR_TRIGGERS = ("rsi_above", "rsi_below", "sma_cross_up", "sma_cross_down", "volume_spike")
ALL_TRIGGERS = TICKER_TRIGGERS + INDICATOR_TRIGGERS


def rsi_series(closes: Sequence[float], period: int = 14) -> List[Optional[float]]:
    """Wilder's RSI. Returns a list aligned with `closes` (None until enough data)."""
    n = len(closes)
    out: List[Optional[float]] = [None] * n
    if period < 1 or n <= period:
        return out

    gains = 0.0
    losses = 0.0
    for i in range(1, period + 1):
        delta = closes[i] - closes[i - 1]
        if delta >= 0:
            gains += delta
        else:
            losses -= delta
    avg_gain = gains / period
    avg_loss = losses / period
    out[period] = _rsi_from_avgs(avg_gain, avg_loss)

    for i in range(period + 1, n):
        delta = closes[i] - closes[i - 1]
        gain = delta if delta > 0 else 0.0
        loss = -delta if delta < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        out[i] = _rsi_from_avgs(avg_gain, avg_loss)
    return out


def _rsi_from_avgs(avg_gain: float, avg_loss: float) -> float:
    if avg_loss == 0:
        return 100.0 if avg_gain > 0 else 50.0
    rs = avg_gain / avg_loss
    return 100.0 - (100.0 / (1.0 + rs))


def sma_at(values: Sequence[float], period: int, end_index: int) -> Optional[float]:
    """Simple moving average of `period` values ending at `end_index` (inclusive)."""
    if period < 1 or end_index < period - 1 or end_index >= len(values):
        return None
    window = values[end_index - period + 1 : end_index + 1]
    return sum(window) / period


@dataclass
class IndicatorResult:
    fired: bool
    value: Optional[float]          # primary indicator value on the last closed bar
    detail: str                     # human-readable description of the reading
    insufficient_data: bool = False


def required_candles(trigger_type: str, params: dict) -> int:
    if trigger_type in ("rsi_above", "rsi_below"):
        period = int(params.get("period", 14))
        return max(period * 8, 120)
    if trigger_type in ("sma_cross_up", "sma_cross_down"):
        return int(params.get("slow", 200)) + 3
    if trigger_type == "volume_spike":
        return int(params.get("lookback", 20)) + 2
    return 0


def evaluate_indicator(trigger_type: str, params: dict, candles: Sequence[Candle]) -> IndicatorResult:
    """
    Evaluate an indicator rule against CLOSED candles. Crossing semantics:
    - rsi_above:      RSI crossed up through threshold on the last closed bar
    - rsi_below:      RSI crossed down through threshold on the last closed bar
    - sma_cross_up:   fast SMA crossed above slow SMA (golden cross) on the last closed bar
    - sma_cross_down: fast SMA crossed below slow SMA (death cross) on the last closed bar
    - volume_spike:   last closed bar volume >= multiplier x average of the previous `lookback` bars
    """
    closes = [float(c[4]) for c in candles]
    n = len(closes)

    if trigger_type in ("rsi_above", "rsi_below"):
        period = int(params.get("period", 14))
        threshold = float(params["threshold"])
        series = rsi_series(closes, period)
        if n < 2 or series[-1] is None or series[-2] is None:
            return IndicatorResult(False, None, "Not enough candles for RSI", insufficient_data=True)
        prev_v, last_v = series[-2], series[-1]
        if trigger_type == "rsi_above":
            fired = prev_v < threshold <= last_v
        else:
            fired = prev_v > threshold >= last_v
        return IndicatorResult(fired, last_v, f"RSI({period}) {prev_v:.2f} → {last_v:.2f}")

    if trigger_type in ("sma_cross_up", "sma_cross_down"):
        fast = int(params.get("fast", 50))
        slow = int(params.get("slow", 200))
        last_i = n - 1
        f_now, s_now = sma_at(closes, fast, last_i), sma_at(closes, slow, last_i)
        f_prev, s_prev = sma_at(closes, fast, last_i - 1), sma_at(closes, slow, last_i - 1)
        if None in (f_now, s_now, f_prev, s_prev):
            return IndicatorResult(False, None, "Not enough candles for SMA", insufficient_data=True)
        if trigger_type == "sma_cross_up":
            fired = f_prev <= s_prev and f_now > s_now
        else:
            fired = f_prev >= s_prev and f_now < s_now
        return IndicatorResult(fired, f_now, f"SMA({fast}) {f_now:.6g} vs SMA({slow}) {s_now:.6g}")

    if trigger_type == "volume_spike":
        lookback = int(params.get("lookback", 20))
        multiplier = float(params.get("multiplier", 2.0))
        if n < lookback + 1:
            return IndicatorResult(False, None, "Not enough candles for volume baseline", insufficient_data=True)
        volumes = [float(c[5]) for c in candles]
        baseline = sum(volumes[-(lookback + 1) : -1]) / lookback
        last_vol = volumes[-1]
        ratio = (last_vol / baseline) if baseline > 0 else 0.0
        fired = baseline > 0 and last_vol >= multiplier * baseline
        return IndicatorResult(fired, ratio, f"Volume {ratio:.2f}x of {lookback}-bar average")

    raise ValueError(f"Unsupported indicator trigger: {trigger_type}")


def ticker_condition(trigger_type: str, params: dict, price: float, change_pct: float) -> Tuple[bool, float]:
    """Level condition for ticker-based rules. Returns (condition_true, observed_value)."""
    threshold = float(params["threshold"])
    if trigger_type == "price_above":
        return price >= threshold, price
    if trigger_type == "price_below":
        return price <= threshold, price
    if trigger_type == "change_24h_above":
        return change_pct >= threshold, change_pct
    if trigger_type == "change_24h_below":
        return change_pct <= threshold, change_pct
    raise ValueError(f"Unsupported ticker trigger: {trigger_type}")


def describe_rule(trigger_type: str, params: dict) -> str:
    """Short human-readable rule label used in notifications and the UI."""
    tf = params.get("timeframe", "")
    if trigger_type == "price_above":
        return f"Price ≥ {_fmt_num(params.get('threshold'))}"
    if trigger_type == "price_below":
        return f"Price ≤ {_fmt_num(params.get('threshold'))}"
    if trigger_type == "change_24h_above":
        val = float(params.get("threshold", 0))
        return f"24h change ≥ {val:+g}%" if val != 0 else "24h change ≥ 0%"
    if trigger_type == "change_24h_below":
        val = float(params.get("threshold", 0))
        return f"24h change ≤ {val:+g}%" if val != 0 else "24h change ≤ 0%"
    if trigger_type == "rsi_above":
        return f"RSI({params.get('period', 14)}) crosses above {params.get('threshold')} · {tf}"
    if trigger_type == "rsi_below":
        return f"RSI({params.get('period', 14)}) crosses below {params.get('threshold')} · {tf}"
    if trigger_type == "sma_cross_up":
        return f"SMA({params.get('fast', 50)}) crosses above SMA({params.get('slow', 200)}) · {tf}"
    if trigger_type == "sma_cross_down":
        return f"SMA({params.get('fast', 50)}) crosses below SMA({params.get('slow', 200)}) · {tf}"
    if trigger_type == "volume_spike":
        return f"Volume ≥ {params.get('multiplier', 2)}x {params.get('lookback', 20)}-bar avg · {tf}"
    return trigger_type


def _fmt_num(val) -> str:
    try:
        v = float(val)
    except (TypeError, ValueError):
        return str(val)
    if v >= 1000:
        return f"{v:,.2f}"
    if v >= 1:
        return f"{v:,.4f}".rstrip("0").rstrip(".")
    return f"{v:.8f}".rstrip("0").rstrip(".")
