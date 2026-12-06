"""
Modular Forex Strategy Signal Evaluators for ForexBotLab & Automated Tasks.
Evaluates candles for SMC OrderBlock, ICT Killzone Sweep, London Breakout,
Forex WallHunter FX, EMA Mean Reversion, and ML Ensemble FX.
"""

from datetime import datetime, timezone
from typing import List, Optional

from app.forex.services.base_broker import ForexCandle


def _ema(values: List[float], period: int) -> List[float]:
    if not values:
        return []
    k = 2.0 / (period + 1)
    out = [values[0]]
    for v in values[1:]:
        out.append(v * k + out[-1] * (1.0 - k))
    return out


def _rsi(closes: List[float], period: int = 14) -> float:
    if len(closes) <= period:
        return 50.0
    gains = 0.0
    losses = 0.0
    for i in range(-period, 0):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses += abs(diff)
    if losses == 0:
        return 100.0
    rs = (gains / period) / (losses / period)
    return 100.0 - (100.0 / (1.0 + rs))


def evaluate_forex_strategy(strategy: str, candles: List[ForexCandle]) -> Optional[str]:
    """Return 'BUY', 'SELL', or None for the configured Forex strategy."""
    if len(candles) < 30:
        return None

    name = (strategy or "").strip().lower()
    closes = [c.close for c in candles]
    highs = [c.high for c in candles]
    lows = [c.low for c in candles]
    cur = candles[-1]
    prev = candles[-2]

    if "london" in name or "breakout" in name:
        # Range breakout over previous 12 bars
        box_high = max(highs[-13:-1])
        box_low = min(lows[-13:-1])
        if cur.close > box_high and prev.close <= box_high:
            return "BUY"
        if cur.close < box_low and prev.close >= box_low:
            return "SELL"
        return None

    if "ict" in name or "sweep" in name:
        # Liquidity sweep + immediate reclaim
        swing_low = min(lows[-20:-2])
        swing_high = max(highs[-20:-2])
        if prev.low < swing_low and cur.close > swing_low and cur.close > cur.open:
            return "BUY"
        if prev.high > swing_high and cur.close < swing_high and cur.close < cur.open:
            return "SELL"
        return None

    if "smc" in name or "orderblock" in name or "wallhunter" in name:
        # Imbalance impulse + EMA trend alignment
        ema21 = _ema(closes, 21)
        body = abs(cur.close - cur.open)
        avg_body = sum(abs(c.close - c.open) for c in candles[-15:-1]) / 14.0
        if avg_body <= 0:
            return None
        if cur.close > ema21[-1] and cur.close > prev.high and body > avg_body * 1.4:
            return "BUY"
        if cur.close < ema21[-1] and cur.close < prev.low and body > avg_body * 1.4:
            return "SELL"
        return None

    if "reversion" in name or "grid" in name:
        rsi_val = _rsi(closes, 14)
        sma20 = sum(closes[-20:]) / 20.0
        if rsi_val < 30 and cur.close < sma20:
            return "BUY"
        if rsi_val > 70 and cur.close > sma20:
            return "SELL"
        return None

    if "ml" in name:
        # Multi-factor momentum + RSI + EMA confluence
        ema9 = _ema(closes, 9)[-1]
        ema21 = _ema(closes, 21)[-1]
        rsi_val = _rsi(closes, 14)
        if ema9 > ema21 and 52 <= rsi_val <= 68 and cur.close > prev.close:
            return "BUY"
        if ema9 < ema21 and 32 <= rsi_val <= 48 and cur.close < prev.close:
            return "SELL"
        return None

    # Default: EMA 9 / 21 crossover
    fast = _ema(closes, 9)
    slow = _ema(closes, 21)
    if fast[-2] <= slow[-2] and fast[-1] > slow[-1]:
        return "BUY"
    if fast[-2] >= slow[-2] and fast[-1] < slow[-1]:
        return "SELL"
    return None
