"""
Institutional-grade Technical Analysis Intelligence Engine for CosmoCoreAI.

Provides:
- 53 real technical indicators across 6 timeframes (zero placeholder values)
- Real mathematical implementations for Pivot Points, Auto Fibonacci Retracement,
  TD Sequential, McGinley Dynamic, Volatility/HV Proxy, and Candle Volume Delta
- Market Regime & Strategy Advisor (TRENDING / SQUEEZE / RANGING / VOLATILE)
- Actionable Tactical Trade Setup with adaptive price precision
- Multi-Timeframe (MTF) weighted consensus & alignment telemetry
- Vectorized 200-bar forward-return backtesting (win-rate & profit factor) +
  Top Performers Leaderboard across 12 core indicators
- Instant deterministic Quant AI Tactical Briefing with optional async Gemini enrichment
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import pandas_ta as ta  # noqa: F401 - registers df.ta accessor

logger = logging.getLogger(__name__)

# Higher timeframes receive greater consensus weight
TIMEFRAME_WEIGHTS: Dict[str, float] = {
    "1m": 1.0,
    "5m": 1.5,
    "15m": 2.0,
    "1h": 2.5,
    "4h": 3.0,
    "1d": 3.0,
}

# Bars per year for annualized historical volatility
TIMEFRAME_ANNUALIZATION: Dict[str, float] = {
    "1m": 525600.0,
    "5m": 105120.0,
    "15m": 35040.0,
    "1h": 8760.0,
    "4h": 2190.0,
    "1d": 365.0,
}

# Indicator weights matching frontend indicatorConfig.ts
INDICATOR_WEIGHTS: Dict[str, int] = {
    "rsi": 4, "stoch": 3, "macd": 5, "cci": 3, "ao": 3, "mom": 2,
    "stochrsi": 3, "uo": 2, "wpr": 3, "mfi": 3, "roc": 2, "trix": 2,
    "sma5": 2, "sma10": 3, "sma20": 3, "sma50": 4, "sma100": 4, "sma200": 5,
    "ema5": 2, "ema10": 3, "ema20": 4, "ema50": 4, "ema100": 4, "ema200": 5,
    "wma20": 3, "vwma20": 4, "hma": 2,
    "adx": 4, "psar": 3, "ichimoku": 4, "supertrend": 4, "aroon": 3,
    "dmi": 3, "kst": 2, "cmo": 2,
    "bb": 4, "atr": 3, "keltner": 2, "donchian": 2, "cvd": 5,
    "obv": 4, "cmf": 3, "vwap": 5, "pvt": 2, "fi": 2, "eom": 2,
    "pivot": 3, "fib": 3, "td": 3, "sqz": 3, "vix": 3, "mcg": 2, "ict_po3": 4,
}

SIGNAL_SCORE_MAP: Dict[str, float] = {
    "STRONG_BUY": 100.0,
    "BUY": 75.0,
    "NEUTRAL": 50.0,
    "SELL": 25.0,
    "STRONG_SELL": 0.0,
}

BACKTEST_INDICATORS: Dict[str, str] = {
    "rsi": "RSI (14)",
    "macd": "MACD (12,26,9)",
    "supertrend": "SuperTrend",
    "ema20": "EMA 20",
    "ema50": "EMA 50",
    "ichimoku": "Ichimoku Cloud",
    "bb": "Bollinger Bands",
    "stochrsi": "StochRSI",
    "adx": "ADX (14)",
    "psar": "Parabolic SAR",
    "cci": "CCI (20)",
    "mfi": "MFI (14)",
}


# ---------------------------------------------------------------------------
# Numeric Safety & Adaptive Price Formatting
# ---------------------------------------------------------------------------

def safe_num(val: Any, default: float = 0.0) -> float:
    """Convert any scalar to a guaranteed finite Python float."""
    try:
        if val is None:
            return float(default)
        if isinstance(val, (pd.Series, np.ndarray)):
            if len(val) == 0:
                return float(default)
            val = val.iloc[-1] if isinstance(val, pd.Series) else val[-1]
        if pd.isna(val):
            return float(default)
        fval = float(val)
        return fval if math.isfinite(fval) else float(default)
    except Exception:
        return float(default)


def price_decimals(ref_price: float) -> int:
    """Adaptive decimal precision supporting BTC ($100k+) down to micro meme coins ($0.000001)."""
    p = abs(safe_num(ref_price, 1.0))
    if p <= 0:
        return 2
    if p >= 100.0:
        return 2
    if p >= 1.0:
        return 4
    if p >= 0.01:
        return 5
    if p >= 0.0001:
        return 6
    return 8


def round_price(val: float, ref_price: float) -> float:
    """Round a price value with adaptive precision and finite guarantee."""
    v = safe_num(val, 0.0)
    dec = price_decimals(ref_price if ref_price > 0 else v)
    return round(v, dec)


def format_price(val: float, ref_price: Optional[float] = None) -> str:
    """Format a price string with adaptive precision."""
    v = safe_num(val, 0.0)
    ref = ref_price if (ref_price is not None and ref_price > 0) else v
    dec = price_decimals(ref)
    return f"{v:.{dec}f}"


def format_compact_signed(val: float) -> str:
    """Format signed volume/delta compactly, e.g. '+14.2k', '-8.5k', '+1.25M'."""
    v = safe_num(val, 0.0)
    sign = "+" if v > 0 else ("-" if v < 0 else "")
    av = abs(v)
    if av >= 1_000_000_000:
        return f"{sign}{av / 1_000_000_000:.2f}B"
    if av >= 1_000_000:
        return f"{sign}{av / 1_000_000:.2f}M"
    if av >= 1_000:
        return f"{sign}{av / 1_000:.1f}k"
    if av >= 10:
        return f"{sign}{av:.1f}"
    return f"{sign}{av:.2f}"


def score_to_signal(score: float) -> str:
    """Map 0..100 sentiment score to SignalType (matches frontend OverallGauge)."""
    s = safe_num(score, 50.0)
    if s >= 80.0:
        return "STRONG_BUY"
    if s >= 60.0:
        return "BUY"
    if s <= 20.0:
        return "STRONG_SELL"
    if s <= 40.0:
        return "SELL"
    return "NEUTRAL"


def sanitize_json_value(obj: Any) -> Any:
    """Recursively convert numpy types and replace any NaN/Inf with finite Python primitives."""
    if obj is None or isinstance(obj, (str, bool)):
        return obj
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        fval = float(obj)
        return fval if math.isfinite(fval) else 0.0
    if isinstance(obj, dict):
        return {str(k): sanitize_json_value(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_json_value(v) for v in obj]
    return str(obj)


# ---------------------------------------------------------------------------
# Signal Helpers
# ---------------------------------------------------------------------------

def _safe_ta(fn) -> None:
    try:
        fn()
    except Exception:
        pass


def _osc_sig(val: float, buy_thresh: float, sell_thresh: float, invert: bool = False) -> str:
    v = safe_num(val, float("nan"))
    if not math.isfinite(v):
        return "NEUTRAL"
    low_t = min(buy_thresh, sell_thresh)
    high_t = max(buy_thresh, sell_thresh)
    span = abs(high_t - low_t)
    strong_pad = 10.0 if span >= 40.0 else max(span * 0.25, 1e-9)
    if not invert:
        if v < low_t:
            return "STRONG_BUY" if v < low_t - strong_pad else "BUY"
        if v > high_t:
            return "STRONG_SELL" if v > high_t + strong_pad else "SELL"
    else:
        if v > high_t:
            return "STRONG_BUY" if v > high_t + strong_pad else "BUY"
        if v < low_t:
            return "STRONG_SELL" if v < low_t - strong_pad else "SELL"
    return "NEUTRAL"


def _ma_sig(val: float, close: float) -> str:
    v = safe_num(val, 0.0)
    c = safe_num(close, 0.0)
    if v <= 0 or c <= 0:
        return "NEUTRAL"
    diff = (c - v) / v * 100.0
    if diff > 2.0:
        return "STRONG_BUY"
    if diff > 0.0:
        return "BUY"
    if diff < -2.0:
        return "STRONG_SELL"
    if diff < 0.0:
        return "SELL"
    return "NEUTRAL"


# ---------------------------------------------------------------------------
# Real Math Implementations for the 6 Upgraded Indicators
# ---------------------------------------------------------------------------

def compute_pivot_points(df: pd.DataFrame, close: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
    """
    Classic Pivot Points from prior rolling 24-bar session window:
      P  = (H + L + C) / 3
      R1 = 2*P - L,  S1 = 2*P - H
      R2 = P + (H - L), S2 = P - (H - L)
    """
    n = len(df)
    if n > 24:
        win = df.iloc[-25:-1]
    elif n >= 2:
        win = df.iloc[:-1]
    else:
        win = df

    high_s = safe_num(win["high"].max(), close)
    low_s = safe_num(win["low"].min(), close)
    close_s = safe_num(win["close"].iloc[-1], close)

    p = (high_s + low_s + close_s) / 3.0
    r1 = 2.0 * p - low_s
    s1 = 2.0 * p - high_s
    r2 = p + (high_s - low_s)
    s2 = p - (high_s - low_s)

    if close > r1:
        signal = "STRONG_BUY"
    elif close > p:
        signal = "BUY"
    elif close < s1:
        signal = "STRONG_SELL"
    elif close < p:
        signal = "SELL"
    else:
        signal = "NEUTRAL"

    row = {"id": "pivot", "value": format_price(p, close), "signal": signal}
    meta = {"p": p, "r1": r1, "s1": s1, "r2": r2, "s2": s2}
    return row, meta


def compute_auto_fibonacci(df: pd.DataFrame, close: float) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Auto Fibonacci Retracement over the last 50 bars -> 0.618 Golden Pocket level.
    """
    win = df.iloc[-50:] if len(df) >= 50 else df
    highs = win["high"].to_numpy(dtype=float)
    lows = win["low"].to_numpy(dtype=float)

    swing_high = safe_num(np.nanmax(highs), close)
    swing_low = safe_num(np.nanmin(lows), close)
    rng = max(0.0, swing_high - swing_low)

    high_idx = int(np.nanargmax(highs)) if len(highs) else 0
    low_idx = int(np.nanargmin(lows)) if len(lows) else 0
    is_uptrend = high_idx >= low_idx

    if rng <= 1e-12:
        fib_382 = close
        fib_500 = close
        fib_618 = close
        signal = "NEUTRAL"
    elif is_uptrend:
        # Retracing down from swing high
        fib_382 = swing_high - 0.382 * rng
        fib_500 = swing_high - 0.500 * rng
        fib_618 = swing_high - 0.618 * rng
        if abs(close - fib_618) <= 0.05 * rng:
            signal = "STRONG_BUY"
        elif close >= fib_618:
            signal = "BUY"
        elif close < swing_low + 0.15 * rng:
            signal = "STRONG_SELL"
        else:
            signal = "SELL"
    else:
        # Downtrend: retracing up from swing low
        fib_382 = swing_low + 0.382 * rng
        fib_500 = swing_low + 0.500 * rng
        fib_618 = swing_low + 0.618 * rng
        if abs(close - fib_618) <= 0.05 * rng:
            signal = "STRONG_SELL"
        elif close <= fib_382:
            signal = "SELL"
        elif close > fib_618:
            signal = "BUY"
        else:
            signal = "NEUTRAL"

    row = {"id": "fib", "value": format_price(fib_618, close), "signal": signal}
    meta = {
        "swing_high": swing_high,
        "swing_low": swing_low,
        "fib_382": fib_382,
        "fib_500": fib_500,
        "fib_618": fib_618,
        "is_uptrend": is_uptrend,
    }
    return row, meta


def compute_td_sequential(df: pd.DataFrame) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Real TD Sequential setup count:
    - Consecutive closes > close[i-4] => bearish exhaustion count (Sell 1..9+)
    - Consecutive closes < close[i-4] => bullish exhaustion count (Buy 1..9+)
    """
    closes = df["close"].to_numpy(dtype=float)
    n = len(closes)
    buy_count = 0
    sell_count = 0

    if n >= 5:
        for i in range(4, n):
            c_now = closes[i]
            c_prev4 = closes[i - 4]
            if not (math.isfinite(c_now) and math.isfinite(c_prev4)):
                buy_count = 0
                sell_count = 0
                continue
            if c_now > c_prev4:
                sell_count += 1
                buy_count = 0
            elif c_now < c_prev4:
                buy_count += 1
                sell_count = 0
            else:
                buy_count = 0
                sell_count = 0

    if buy_count > 0:
        val_str = f"Buy {buy_count}!" if buy_count >= 9 else f"Buy {buy_count}"
        if buy_count >= 9:
            signal = "STRONG_BUY"
        elif buy_count == 8:
            signal = "BUY"
        else:
            signal = "NEUTRAL"
        meta = {"side": "BUY", "count": buy_count}
    elif sell_count > 0:
        val_str = f"Sell {sell_count}!" if sell_count >= 9 else f"Sell {sell_count}"
        if sell_count >= 9:
            signal = "STRONG_SELL"
        elif sell_count == 8:
            signal = "SELL"
        else:
            signal = "NEUTRAL"
        meta = {"side": "SELL", "count": sell_count}
    else:
        val_str = "Flat 0"
        signal = "NEUTRAL"
        meta = {"side": "FLAT", "count": 0}

    return {"id": "td", "value": val_str, "signal": signal}, meta


def compute_mcginley_dynamic(
    df: pd.DataFrame, close: float, length: int = 14
) -> Tuple[Dict[str, Any], Dict[str, float]]:
    """
    Real McGinley Dynamic:
      MD[i] = MD[i-1] + (C[i] - MD[i-1]) / (N * (C[i] / MD[i-1])^4)
    """
    n_period = max(2, int(length))
    closes = df["close"].to_numpy(dtype=float)
    md = safe_num(close, 0.0)

    # Seed with first valid positive close
    start_idx = -1
    for i, c in enumerate(closes):
        if math.isfinite(c) and c > 0:
            md = float(c)
            start_idx = i
            break

    if start_idx >= 0:
        for i in range(start_idx + 1, len(closes)):
            c = closes[i]
            if not (math.isfinite(c) and c > 0) or md <= 0:
                continue
            ratio = min(5.0, max(0.2, c / md))
            denom = n_period * (ratio ** 4)
            if denom > 1e-12:
                md = md + (c - md) / denom

    md = safe_num(md, close)
    signal = _ma_sig(md, close)
    return {"id": "mcg", "value": format_price(md, close), "signal": signal}, {"value": md}


def compute_volatility_proxy(
    df: pd.DataFrame, close: float, tf_name: str, atr_val: float
) -> Tuple[Dict[str, Any], Dict[str, float]]:
    """
    Real ATR / Historical Volatility Proxy:
    - atr_pct = (ATR_14 / close) * 100
    - Annualized HV ratio = HV_20 / HV_60
    """
    c = safe_num(close, 0.0)
    atr = safe_num(atr_val, 0.0)
    if atr <= 0 and len(df) >= 2:
        tr = (df["high"] - df["low"]).abs()
        atr = safe_num(tr.tail(14).mean(), 0.0)

    atr_pct = (atr / c * 100.0) if c > 0 else 0.0

    closes = df["close"].to_numpy(dtype=float)
    valid_closes = closes[np.isfinite(closes) & (closes > 0)]
    hv_ratio = 1.0
    hv_ann = 0.0
    if len(valid_closes) >= 6:
        log_ret = np.diff(np.log(valid_closes))
        short_w = log_ret[-20:] if len(log_ret) >= 20 else log_ret
        long_w = log_ret[-60:] if len(log_ret) >= 60 else log_ret
        hv_short = safe_num(np.std(short_w, ddof=0), 0.0)
        hv_long = safe_num(np.std(long_w, ddof=0), 0.0)
        ann_factor = TIMEFRAME_ANNUALIZATION.get(tf_name, 35040.0)
        hv_ann = hv_short * math.sqrt(ann_factor) * 100.0
        if hv_long > 1e-12:
            hv_ratio = hv_short / hv_long

    if hv_ratio > 1.75 or atr_pct > 3.5:
        signal = "SELL"  # Extreme volatility expansion / elevated risk
    elif 0.0 < hv_ratio < 0.65 and atr_pct > 0.0:
        signal = "BUY"   # Extreme volatility contraction / coiled breakout setup
    else:
        signal = "NEUTRAL"

    val_str = f"{atr_pct:.3f}%" if (0 < atr_pct < 0.05) else f"{atr_pct:.2f}%"
    meta = {
        "atr": atr,
        "atr_pct": round(safe_num(atr_pct, 0.0), 4),
        "hv_ann": round(safe_num(hv_ann, 0.0), 2),
        "hv_ratio": round(safe_num(hv_ratio, 1.0), 3),
    }
    return {"id": "vix", "value": val_str, "signal": signal}, meta


def compute_cvd_momentum(df: pd.DataFrame) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Real Candle Volume Delta Momentum Proxy:
      bar_delta = ((close - open) / max(high - low, 1e-9)) * volume
      Compare rolling 20-bar sum vs prior 20-bar sum.
    """
    o = df["open"].to_numpy(dtype=float)
    h = df["high"].to_numpy(dtype=float)
    l = df["low"].to_numpy(dtype=float)
    c = df["close"].to_numpy(dtype=float)
    v = df["volume"].to_numpy(dtype=float) if "volume" in df.columns else np.zeros(len(df))

    rng = np.maximum(h - l, 1e-9)
    pressure = np.where((h - l) > 1e-12, np.clip((c - o) / rng, -1.0, 1.0), 0.0)
    bar_delta = np.nan_to_num(pressure * np.nan_to_num(v, nan=0.0), nan=0.0, posinf=0.0, neginf=0.0)

    n = len(bar_delta)
    if n >= 40:
        cvd_recent = float(np.sum(bar_delta[-20:]))
        cvd_prev = float(np.sum(bar_delta[-40:-20]))
        vol_recent = float(np.sum(np.nan_to_num(v[-20:], nan=0.0)))
    elif n >= 4:
        mid = n // 2
        cvd_recent = float(np.sum(bar_delta[mid:]))
        cvd_prev = float(np.sum(bar_delta[:mid]))
        vol_recent = float(np.sum(np.nan_to_num(v[mid:], nan=0.0)))
    else:
        cvd_recent = float(np.sum(bar_delta))
        cvd_prev = 0.0
        vol_recent = float(np.sum(np.nan_to_num(v, nan=0.0)))

    vol_base = max(vol_recent, 1e-9)
    ratio = cvd_recent / vol_base
    accel = (cvd_recent - cvd_prev) / vol_base

    if ratio > 0.15 and accel > 0.05:
        signal = "STRONG_BUY"
    elif ratio > 0.03 or (cvd_recent > 0 and cvd_recent > cvd_prev):
        signal = "BUY"
    elif ratio < -0.15 and accel < -0.05:
        signal = "STRONG_SELL"
    elif ratio < -0.03 or (cvd_recent < 0 and cvd_recent < cvd_prev):
        signal = "SELL"
    else:
        signal = "NEUTRAL"

    formatted = format_compact_signed(cvd_recent)
    meta = {
        "cvd_recent": cvd_recent,
        "cvd_prev": cvd_prev,
        "ratio": ratio,
        "formatted": formatted,
    }
    return {"id": "cvd", "value": formatted, "signal": signal}, meta


# ---------------------------------------------------------------------------
# Vectorized 200-Bar Forward-Return Backtester (12 Core Indicators)
# ---------------------------------------------------------------------------

def _find_col(df: pd.DataFrame, prefix: str) -> Optional[str]:
    for col in df.columns:
        if str(col).startswith(prefix):
            return col
    return None


def _evaluate_signal_series(sig_arr: np.ndarray, fwd_ret: np.ndarray) -> Dict[str, Any]:
    """
    Evaluate non-overlapping 3-bar forward-return trades triggered by sig_arr (+1 long, -1 short).
    """
    n = len(sig_arr)
    wins = 0
    total = 0
    gross_profit = 0.0
    gross_loss = 0.0

    i = 0
    limit = n - 3
    while i < limit:
        s = sig_arr[i]
        if s != 0:
            r = fwd_ret[i]
            if math.isfinite(r):
                trade_ret = float(s * r)
                total += 1
                if trade_ret > 0:
                    wins += 1
                    gross_profit += trade_ret
                elif trade_ret < 0:
                    gross_loss += abs(trade_ret)
                i += 3  # Non-overlapping 3-bar holding horizon
                continue
        i += 1

    if total == 0:
        return {"win_rate": 0, "profit_factor": 1.0, "signals": 0}

    win_rate = int(round((wins / total) * 100.0))
    if gross_loss > 1e-12:
        pf = min(9.99, gross_profit / gross_loss)
    elif gross_profit > 0:
        pf = 9.99
    else:
        pf = 1.0

    return {
        "win_rate": max(0, min(100, win_rate)),
        "profit_factor": round(safe_num(pf, 1.0), 2),
        "signals": int(total),
    }


def run_vectorized_backtest(
    df: pd.DataFrame,
    isa_series: Optional[pd.Series] = None,
    isb_series: Optional[pd.Series] = None,
) -> Dict[str, Dict[str, Any]]:
    """
    Compute real 3-bar forward-return win_rate & profit_factor for all 12 core indicators
    over the last <= 200 candles.
    """
    results: Dict[str, Dict[str, Any]] = {}
    if len(df) < 10:
        return {ind_id: {"win_rate": 0, "profit_factor": 1.0, "signals": 0} for ind_id in BACKTEST_INDICATORS}

    close = df["close"].to_numpy(dtype=float)
    fwd_ret = np.full(len(close), np.nan, dtype=float)
    denom = np.where(close[:-3] > 0, close[:-3], np.nan)
    fwd_ret[:-3] = (close[3:] - close[:-3]) / denom

    def _series_np(col_name: Optional[str]) -> Optional[np.ndarray]:
        if col_name and col_name in df.columns:
            return pd.to_numeric(df[col_name], errors="coerce").to_numpy(dtype=float)
        return None

    # 1. RSI
    rsi = _series_np(_find_col(df, "RSI_"))
    if rsi is not None:
        sig = np.where(rsi < 35.0, 1, np.where(rsi > 65.0, -1, 0))
        results["rsi"] = _evaluate_signal_series(sig, fwd_ret)

    # 2. MACD (MACD line vs Signal line)
    macd = _series_np("MACD_12_26_9")
    if macd is None:
        macd = _series_np(_find_col(df, "MACD_"))
    macds = _series_np("MACDs_12_26_9")
    if macds is None:
        macds = _series_np(_find_col(df, "MACDs_"))
    if macd is not None and macds is not None:
        valid = np.isfinite(macd) & np.isfinite(macds)
        sig = np.where(valid & (macd > macds), 1, np.where(valid & (macd < macds), -1, 0))
        results["macd"] = _evaluate_signal_series(sig, fwd_ret)
    elif macd is not None:
        sig = np.where(macd > 0, 1, np.where(macd < 0, -1, 0))
        results["macd"] = _evaluate_signal_series(sig, fwd_ret)

    # 3. SuperTrend
    st_dir = _series_np(_find_col(df, "SUPERTd_"))
    if st_dir is not None:
        sig = np.where(st_dir > 0, 1, np.where(st_dir < 0, -1, 0))
        results["supertrend"] = _evaluate_signal_series(sig, fwd_ret)

    # 4. EMA 20
    ema20 = _series_np("EMA_20")
    if ema20 is not None:
        valid = np.isfinite(ema20) & (ema20 > 0)
        sig = np.where(valid & (close > ema20), 1, np.where(valid & (close < ema20), -1, 0))
        results["ema20"] = _evaluate_signal_series(sig, fwd_ret)

    # 5. EMA 50
    ema50 = _series_np("EMA_50")
    if ema50 is not None:
        valid = np.isfinite(ema50) & (ema50 > 0)
        sig = np.where(valid & (close > ema50), 1, np.where(valid & (close < ema50), -1, 0))
        results["ema50"] = _evaluate_signal_series(sig, fwd_ret)

    # 6. Ichimoku Cloud
    isa = isa_series.to_numpy(dtype=float) if isa_series is not None else _series_np(_find_col(df, "ISA_"))
    isb = isb_series.to_numpy(dtype=float) if isb_series is not None else _series_np(_find_col(df, "ISB_"))
    if isa is not None and isb is not None:
        valid = np.isfinite(isa) & np.isfinite(isb) & (isa > 0) & (isb > 0)
        top = np.maximum(isa, isb)
        bot = np.minimum(isa, isb)
        sig = np.where(valid & (close > top), 1, np.where(valid & (close < bot), -1, 0))
        results["ichimoku"] = _evaluate_signal_series(sig, fwd_ret)

    # 7. Bollinger Bands (mean reversion at outer bands)
    bbl = _series_np(_find_col(df, "BBL_"))
    bbu = _series_np(_find_col(df, "BBU_"))
    if bbl is not None and bbu is not None:
        valid = np.isfinite(bbl) & np.isfinite(bbu)
        sig = np.where(valid & (close <= bbl), 1, np.where(valid & (close >= bbu), -1, 0))
        results["bb"] = _evaluate_signal_series(sig, fwd_ret)

    # 8. StochRSI
    srsi = _series_np(_find_col(df, "STOCHRSIk_"))
    if srsi is not None:
        sig = np.where(srsi < 20.0, 1, np.where(srsi > 80.0, -1, 0))
        results["stochrsi"] = _evaluate_signal_series(sig, fwd_ret)

    # 9. ADX + DI directional trend
    adx = _series_np("ADX_14")
    dmp = _series_np("DMP_14")
    dmn = _series_np("DMN_14")
    if adx is not None and dmp is not None and dmn is not None:
        valid = np.isfinite(adx) & np.isfinite(dmp) & np.isfinite(dmn)
        sig = np.where(
            valid & (adx > 25.0) & (dmp > dmn),
            1,
            np.where(valid & (adx > 25.0) & (dmn > dmp), -1, 0),
        )
        results["adx"] = _evaluate_signal_series(sig, fwd_ret)

    # 10. Parabolic SAR
    psar_l = _series_np(_find_col(df, "PSARl_"))
    psar_s = _series_np(_find_col(df, "PSARs_"))
    if psar_l is not None or psar_s is not None:
        is_long = np.isfinite(psar_l) if psar_l is not None else np.zeros(len(close), dtype=bool)
        is_short = np.isfinite(psar_s) if psar_s is not None else np.zeros(len(close), dtype=bool)
        sig = np.where(is_long, 1, np.where(is_short, -1, 0))
        results["psar"] = _evaluate_signal_series(sig, fwd_ret)

    # 11. CCI
    cci = _series_np(_find_col(df, "CCI_"))
    if cci is not None:
        sig = np.where(cci < -100.0, 1, np.where(cci > 100.0, -1, 0))
        results["cci"] = _evaluate_signal_series(sig, fwd_ret)

    # 12. MFI
    mfi = _series_np(_find_col(df, "MFI_"))
    if mfi is not None:
        sig = np.where(mfi < 25.0, 1, np.where(mfi > 75.0, -1, 0))
        results["mfi"] = _evaluate_signal_series(sig, fwd_ret)

    for ind_id in BACKTEST_INDICATORS:
        results.setdefault(ind_id, {"win_rate": 0, "profit_factor": 1.0, "signals": 0})

    return results


# ---------------------------------------------------------------------------
# Per-Timeframe Indicator Calculation
# ---------------------------------------------------------------------------

def analyze_timeframe(
    df_in: pd.DataFrame,
    tf_name: str,
    user_configs: Optional[Dict[str, Any]] = None,
    symbol: str = "",
) -> Dict[str, Any]:
    """
    Compute all 53 indicators, confluence alerts, vectorized 12-indicator backtest,
    and structural telemetry for a single timeframe DataFrame.
    """
    from app.strategies.helpers.ict_po3_tracker import ICTPowerOfThree

    user_configs = user_configs or {}
    df = df_in.copy()

    # Oscillators
    rsi_cfg = user_configs.get("rsi") if isinstance(user_configs.get("rsi"), dict) else {}
    rsi_len = max(2, min(200, int(round(safe_num(rsi_cfg.get("length"), 14.0)))))
    _safe_ta(lambda: df.ta.rsi(length=rsi_len, append=True))
    _safe_ta(lambda: df.ta.macd(fast=12, slow=26, signal=9, append=True))
    _safe_ta(lambda: df.ta.stoch(append=True))
    _safe_ta(lambda: df.ta.cci(length=20, append=True))
    _safe_ta(lambda: df.ta.ao(append=True))
    _safe_ta(lambda: df.ta.mom(length=10, append=True))
    _safe_ta(lambda: df.ta.stochrsi(append=True))
    _safe_ta(lambda: df.ta.willr(length=14, append=True))
    _safe_ta(lambda: df.ta.mfi(length=14, append=True))
    _safe_ta(lambda: df.ta.roc(length=9, append=True))
    _safe_ta(lambda: df.ta.trix(length=15, append=True))
    _safe_ta(lambda: df.ta.uo(append=True))

    # Moving Averages
    for length in (5, 10, 20, 50, 100, 200):
        _safe_ta(lambda l=length: df.ta.sma(length=l, append=True))
        _safe_ta(lambda l=length: df.ta.ema(length=l, append=True))
    _safe_ta(lambda: df.ta.wma(length=20, append=True))
    _safe_ta(lambda: df.ta.vwma(length=20, append=True))
    _safe_ta(lambda: df.ta.hma(length=9, append=True))

    # Trend / Volatility / Momentum
    _safe_ta(lambda: df.ta.adx(length=14, append=True))
    _safe_ta(lambda: df.ta.bbands(length=20, std=2, append=True))
    _safe_ta(lambda: df.ta.atr(length=14, append=True))
    _safe_ta(lambda: df.ta.kc(length=20, scalar=1.5, append=True))
    _safe_ta(lambda: df.ta.donchian(length=20, append=True))
    _safe_ta(lambda: df.ta.psar(append=True))

    try:
        ichi_df, _ = df.ta.ichimoku(append=False)
        if ichi_df is not None and not ichi_df.empty:
            new_cols = [c for c in ichi_df.columns if c not in df.columns]
            if new_cols:
                df = pd.concat([df, ichi_df[new_cols]], axis=1)
    except Exception:
        pass

    _safe_ta(lambda: df.ta.supertrend(append=True))
    _safe_ta(lambda: df.ta.aroon(append=True))
    _safe_ta(lambda: df.ta.kst(append=True))
    _safe_ta(lambda: df.ta.cmo(append=True))

    # Volume & Squeeze
    _safe_ta(lambda: df.ta.obv(append=True))
    _safe_ta(lambda: df.ta.cmf(append=True))
    _safe_ta(lambda: df.ta.vwap(append=True))
    _safe_ta(lambda: df.ta.pvt(append=True))
    _safe_ta(lambda: df.ta.efi(append=True))
    _safe_ta(lambda: df.ta.eom(append=True))
    _safe_ta(lambda: df.ta.squeeze(append=True))

    # Deduplicate columns defensively
    if df.columns.duplicated().any():
        df = df.loc[:, ~df.columns.duplicated()]

    last_row = df.iloc[-1]
    close = safe_num(last_row["close"], 0.0)

    def get_col_val(prefix: str, default: float = 0.0) -> float:
        for col in last_row.index:
            if str(col).startswith(prefix):
                v = last_row[col]
                if v is not None and not pd.isna(v):
                    return safe_num(v, default)
        return float(default)

    def row_num(col_name: str, default: float = 0.0) -> float:
        return safe_num(last_row.get(col_name, default), default)

    # Ichimoku fallback spans for short histories so we never output "N/A"
    tenkan = (df["high"].rolling(9, min_periods=1).max() + df["low"].rolling(9, min_periods=1).min()) / 2.0
    kijun = (df["high"].rolling(26, min_periods=1).max() + df["low"].rolling(26, min_periods=1).min()) / 2.0
    fallback_isa = (tenkan + kijun) / 2.0
    fallback_isb = (df["high"].rolling(52, min_periods=1).max() + df["low"].rolling(52, min_periods=1).min()) / 2.0

    isa_col = _find_col(df, "ISA_")
    isb_col = _find_col(df, "ISB_")
    isa_series = df[isa_col].combine_first(fallback_isa) if isa_col else fallback_isa
    isb_series = df[isb_col].combine_first(fallback_isb) if isb_col else fallback_isb
    isa_val = safe_num(isa_series.iloc[-1], close)
    isb_val = safe_num(isb_series.iloc[-1], close)

    psar_val = get_col_val("PSARl_", get_col_val("PSARs_", close))
    psar_is_long = any(
        str(col).startswith("PSARl_") and not pd.isna(last_row[col])
        for col in last_row.index
    )

    atr_val = get_col_val("ATRr_", 0.0)
    if atr_val <= 0 and len(df) >= 2:
        atr_val = safe_num((df["high"] - df["low"]).abs().tail(14).mean(), close * 0.005)

    bbl_val = get_col_val("BBL_", close)
    bbu_val = get_col_val("BBU_", close)
    kcl_val = get_col_val("KCL", close)
    kcu_val = get_col_val("KCU", close)
    dcl_val = get_col_val("DCL_", close)
    dcu_val = get_col_val("DCU_", close)

    # Squeeze ON check (handles both pandas_ta 'SQZ_ON' column and BB-inside-KC geometry)
    sqz_on_flag = get_col_val("SQZ_ON", 0.0) == 1.0
    bb_in_kc = (bbl_val > 0 and kcl_val > 0 and bbu_val > 0 and kcu_val > 0 and bbl_val > kcl_val and bbu_val < kcu_val)
    squeeze_on = bool(sqz_on_flag or bb_in_kc)

    # Real computations for the 6 previously-placeholder indicators
    pivot_row, pivot_meta = compute_pivot_points(df, close)
    fib_row, fib_meta = compute_auto_fibonacci(df, close)
    td_row, td_meta = compute_td_sequential(df)
    mcg_cfg = user_configs.get("mcg") if isinstance(user_configs.get("mcg"), dict) else {}
    mcg_len = max(2, min(200, int(round(safe_num(mcg_cfg.get("length"), 14.0)))))
    mcg_row, mcg_meta = compute_mcginley_dynamic(df, close, length=mcg_len)
    vix_row, vix_meta = compute_volatility_proxy(df, close, tf_name, atr_val)
    cvd_row, cvd_meta = compute_cvd_momentum(df)

    # Adaptive MACD/AO thresholds scaled to price so signals work on both BTC & meme coins
    macd_val = row_num("MACD_12_26_9", 0.0)
    macds_val = row_num("MACDs_12_26_9", 0.0)
    macd_hist = macd_val - macds_val
    price_scale = max(close * 0.001, 1e-8)
    if macd_hist > price_scale * 0.5 and macd_val > 0:
        macd_sig = "STRONG_BUY"
    elif macd_hist > 0:
        macd_sig = "BUY"
    elif macd_hist < -price_scale * 0.5 and macd_val < 0:
        macd_sig = "STRONG_SELL"
    elif macd_hist < 0:
        macd_sig = "SELL"
    else:
        macd_sig = "NEUTRAL"

    adx_val = row_num("ADX_14", 20.0)
    dmp_val = row_num("DMP_14", 0.0)
    dmn_val = row_num("DMN_14", 0.0)
    if adx_val > 25.0 and dmp_val > dmn_val:
        adx_sig = "STRONG_BUY"
    elif adx_val > 25.0 and dmn_val > dmp_val:
        adx_sig = "STRONG_SELL"
    else:
        adx_sig = "NEUTRAL"

    supertrend_sig = "BUY" if get_col_val("SUPERTd_", 0.0) >= 0 else "SELL"
    if get_col_val("SUPERTd_", 0.0) == 0.0:
        supertrend_sig = _ma_sig(get_col_val("SUPERT_", close), close)

    results: List[Dict[str, Any]] = [
        {"id": "rsi", "value": f"{get_col_val('RSI_', 50.0):.2f}", "signal": _osc_sig(get_col_val("RSI_", 50.0), 30, 70)},
        {"id": "macd", "value": format_price(macd_val, max(abs(macd_val), price_scale)), "signal": macd_sig},
        {"id": "stoch", "value": f"{row_num('STOCHk_14_3_3', 50.0):.2f}", "signal": _osc_sig(row_num("STOCHk_14_3_3", 50.0), 20, 80)},
        {"id": "cci", "value": f"{row_num('CCI_20_0.015', 0.0):.2f}", "signal": _osc_sig(row_num("CCI_20_0.015", 0.0), -100, 100)},
        {"id": "ao", "value": format_price(row_num("AO_5_34", 0.0), max(abs(row_num("AO_5_34", 0.0)), price_scale)), "signal": _osc_sig(row_num("AO_5_34", 0.0), -price_scale * 0.1, price_scale * 0.1, invert=True)},
        {"id": "mom", "value": format_price(row_num("MOM_10", 0.0), max(abs(row_num("MOM_10", 0.0)), price_scale)), "signal": _osc_sig(row_num("MOM_10", 0.0), -price_scale, price_scale, invert=True)},
        {"id": "stochrsi", "value": f"{row_num('STOCHRSIk_14_14_3_3', 50.0):.2f}", "signal": _osc_sig(row_num("STOCHRSIk_14_14_3_3", 50.0), 20, 80)},
        {"id": "uo", "value": f"{get_col_val('UO_', 50.0):.2f}", "signal": _osc_sig(get_col_val("UO_", 50.0), 30, 70)},
        {"id": "wpr", "value": f"{row_num('WILLR_14', -50.0):.2f}", "signal": _osc_sig(row_num("WILLR_14", -50.0), -80, -20)},
        {"id": "mfi", "value": f"{row_num('MFI_14', 50.0):.2f}", "signal": _osc_sig(row_num("MFI_14", 50.0), 20, 80)},
        {"id": "roc", "value": f"{row_num('ROC_9', 0.0):.2f}", "signal": _osc_sig(row_num("ROC_9", 0.0), -5, 5, invert=True)},
        {"id": "trix", "value": f"{get_col_val('TRIX_', 0.0):.4f}", "signal": _osc_sig(get_col_val("TRIX_", 0.0), -0.1, 0.1, invert=True)},
        {"id": "sma5", "value": format_price(row_num("SMA_5", close), close), "signal": _ma_sig(row_num("SMA_5", close), close)},
        {"id": "sma10", "value": format_price(row_num("SMA_10", close), close), "signal": _ma_sig(row_num("SMA_10", close), close)},
        {"id": "sma20", "value": format_price(row_num("SMA_20", close), close), "signal": _ma_sig(row_num("SMA_20", close), close)},
        {"id": "sma50", "value": format_price(row_num("SMA_50", close), close), "signal": _ma_sig(row_num("SMA_50", close), close)},
        {"id": "sma100", "value": format_price(row_num("SMA_100", close), close), "signal": _ma_sig(row_num("SMA_100", close), close)},
        {"id": "sma200", "value": format_price(row_num("SMA_200", close), close), "signal": _ma_sig(row_num("SMA_200", close), close)},
        {"id": "ema5", "value": format_price(row_num("EMA_5", close), close), "signal": _ma_sig(row_num("EMA_5", close), close)},
        {"id": "ema10", "value": format_price(row_num("EMA_10", close), close), "signal": _ma_sig(row_num("EMA_10", close), close)},
        {"id": "ema20", "value": format_price(row_num("EMA_20", close), close), "signal": _ma_sig(row_num("EMA_20", close), close)},
        {"id": "ema50", "value": format_price(row_num("EMA_50", close), close), "signal": _ma_sig(row_num("EMA_50", close), close)},
        {"id": "ema100", "value": format_price(row_num("EMA_100", close), close), "signal": _ma_sig(row_num("EMA_100", close), close)},
        {"id": "ema200", "value": format_price(row_num("EMA_200", close), close), "signal": _ma_sig(row_num("EMA_200", close), close)},
        {"id": "wma20", "value": format_price(row_num("WMA_20", close), close), "signal": _ma_sig(row_num("WMA_20", close), close)},
        {"id": "vwma20", "value": format_price(row_num("VWMA_20", close), close), "signal": _ma_sig(row_num("VWMA_20", close), close)},
        {"id": "hma", "value": format_price(row_num("HMA_9", close), close), "signal": _ma_sig(row_num("HMA_9", close), close)},
        {"id": "adx", "value": f"{adx_val:.2f}", "signal": adx_sig},
        {"id": "psar", "value": format_price(psar_val, close), "signal": "BUY" if psar_is_long else "SELL"},
        {
            "id": "ichimoku",
            "value": f"{format_price(isa_val, close)} / {format_price(isb_val, close)}",
            "signal": (
                "BUY" if close > max(isa_val, isb_val)
                else "SELL" if close < min(isa_val, isb_val)
                else "NEUTRAL"
            ),
        },
        {"id": "supertrend", "value": format_price(get_col_val("SUPERT_", close), close), "signal": supertrend_sig},
        {"id": "aroon", "value": f"{get_col_val('AROONOSC_', 0.0):.2f}", "signal": _osc_sig(get_col_val("AROONOSC_", 0.0), -50, 50, invert=True)},
        {"id": "dmi", "value": f"+{dmp_val:.0f} / -{dmn_val:.0f}", "signal": "BUY" if dmp_val > dmn_val else ("SELL" if dmn_val > dmp_val else "NEUTRAL")},
        {"id": "kst", "value": f"{get_col_val('KST_', 0.0):.2f}", "signal": _osc_sig(get_col_val("KST_", 0.0), -1, 1, invert=True)},
        {"id": "cmo", "value": f"{get_col_val('CMO_', 0.0):.2f}", "signal": _osc_sig(get_col_val("CMO_", 0.0), -50, 50, invert=True)},
        {"id": "bb", "value": format_price(bbl_val, close), "signal": "BUY" if close < bbl_val else ("SELL" if close > bbu_val else "NEUTRAL")},
        {"id": "atr", "value": format_price(atr_val, close), "signal": "NEUTRAL"},
        {"id": "keltner", "value": format_price(kcl_val, close), "signal": "BUY" if close < kcl_val else ("SELL" if close > kcu_val else "NEUTRAL")},
        {"id": "donchian", "value": format_price(dcl_val, close), "signal": "BUY" if close <= dcl_val else ("SELL" if close >= dcu_val else "NEUTRAL")},
        cvd_row,
        {"id": "obv", "value": format_compact_signed(get_col_val("OBV", 0.0)), "signal": "NEUTRAL"},
        {"id": "cmf", "value": f"{get_col_val('CMF_', 0.0):.2f}", "signal": _osc_sig(get_col_val("CMF_", 0.0), -0.1, 0.1, invert=True)},
        {"id": "vwap", "value": format_price(get_col_val("VWAP_D", close), close), "signal": _ma_sig(get_col_val("VWAP_D", close), close)},
        {"id": "pvt", "value": format_compact_signed(get_col_val("PVT", 0.0)), "signal": "NEUTRAL"},
        {"id": "fi", "value": format_compact_signed(get_col_val("EFI_", 0.0)), "signal": _osc_sig(get_col_val("EFI_", 0.0), -100, 100, invert=True)},
        {"id": "eom", "value": f"{get_col_val('EOM_', 0.0):.2f}", "signal": "NEUTRAL"},
        pivot_row,
        fib_row,
        td_row,
        {"id": "sqz", "value": f"{get_col_val('SQZ_', 0.0):.2f}", "signal": "BUY" if squeeze_on else "NEUTRAL"},
        vix_row,
        mcg_row,
    ]

    # Calculate ICT Power of Three (PO3)
    try:
        po3_tracker = ICTPowerOfThree(
            algorithm_mode="Small Manipulation",
            breakout_method="Wick",
            tpsl_method="Dynamic",
            risk_amount="Normal",
        )
        po3_result = po3_tracker.calculate(df)
        po3_val = po3_result.get("state", "Neutral")
        if po3_val == "Entry Taken":
            po3_val = f"Entry ({po3_result.get('signal')})"
        results.append({
            "id": "ict_po3",
            "value": po3_val,
            "signal": po3_result.get("signal", "NEUTRAL"),
            "zones": po3_result.get("zones", []),
        })
    except Exception as e:
        logger.debug(f"PO3 calculation skipped for {symbol} {tf_name}: {e}")
        results.append({"id": "ict_po3", "value": "Neutral", "signal": "NEUTRAL"})

    # Confluence alerts
    sig_lookup = {item["id"]: item["signal"] for item in results}
    confluence_alerts: List[Dict[str, str]] = []

    rsi_sig = sig_lookup.get("rsi", "NEUTRAL")
    bb_sig = sig_lookup.get("bb", "NEUTRAL")
    cvd_sig = sig_lookup.get("cvd", "NEUTRAL")
    td_sig = sig_lookup.get("td", "NEUTRAL")

    if rsi_sig in ("BUY", "STRONG_BUY") and bb_sig in ("BUY", "STRONG_BUY") and macd_sig in ("BUY", "STRONG_BUY"):
        confluence_alerts.append({
            "type": "BULLISH",
            "message": f"{tf_name}: RSI Oversold + BB Lower Touch + MACD Bullish = High-Probability Buy Setup",
        })
    if rsi_sig in ("SELL", "STRONG_SELL") and bb_sig in ("SELL", "STRONG_SELL") and macd_sig in ("SELL", "STRONG_SELL"):
        confluence_alerts.append({
            "type": "BEARISH",
            "message": f"{tf_name}: RSI Overbought + BB Upper Touch + MACD Bearish = High-Probability Sell Setup",
        })
    if supertrend_sig in ("BUY", "STRONG_BUY") and macd_sig in ("BUY", "STRONG_BUY") and cvd_sig in ("BUY", "STRONG_BUY"):
        confluence_alerts.append({
            "type": "BULLISH",
            "message": f"{tf_name}: SuperTrend + MACD + CVD ({cvd_meta['formatted']}) Aligned Bullish Flow",
        })
    elif supertrend_sig in ("SELL", "STRONG_SELL") and macd_sig in ("SELL", "STRONG_SELL") and cvd_sig in ("SELL", "STRONG_SELL"):
        confluence_alerts.append({
            "type": "BEARISH",
            "message": f"{tf_name}: SuperTrend + MACD + CVD ({cvd_meta['formatted']}) Aligned Bearish Flow",
        })
    if td_sig == "STRONG_BUY":
        confluence_alerts.append({
            "type": "BULLISH",
            "message": f"{tf_name}: TD Sequential {td_row['value']} Exhaustion — Potential Bullish Reversal Zone",
        })
    elif td_sig == "STRONG_SELL":
        confluence_alerts.append({
            "type": "BEARISH",
            "message": f"{tf_name}: TD Sequential {td_row['value']} Exhaustion — Potential Bearish Reversal Zone",
        })

    # Vectorized 12-indicator backtest on this TF's 200-bar history
    backtest_stats = run_vectorized_backtest(df, isa_series=isa_series, isb_series=isb_series)

    telemetry = {
        "timeframe": tf_name,
        "close": close,
        "atr": atr_val,
        "atr_pct": vix_meta["atr_pct"],
        "hv_ann": vix_meta["hv_ann"],
        "hv_ratio": vix_meta["hv_ratio"],
        "adx": adx_val,
        "dmp": dmp_val,
        "dmn": dmn_val,
        "squeeze_on": squeeze_on,
        "bbl": bbl_val,
        "bbu": bbu_val,
        "ema50": row_num("EMA_50", close),
        "supertrend_sig": supertrend_sig,
        "macd_sig": macd_sig,
        "pivot": pivot_meta,
        "fib": fib_meta,
        "td": td_meta,
        "cvd": cvd_meta,
        "mcg": mcg_meta,
    }

    return {
        "timeframe": tf_name,
        "indicators": results,
        "confluence": confluence_alerts,
        "backtest_stats": backtest_stats,
        "telemetry": telemetry,
    }


# ---------------------------------------------------------------------------
# Institutional Intelligence Aggregators
# ---------------------------------------------------------------------------

def compute_mtf_summary(data_by_tf: Dict[str, List[Dict[str, Any]]]) -> Dict[str, Any]:
    """
    Compute per-TF weighted scores (0..100 scale matching OverallGauge),
    buy/neutral/sell counts, HTF-weighted overall consensus, and alignment label.
    """
    scores_by_tf: Dict[str, Dict[str, Any]] = {}
    weighted_sum = 0.0
    total_tf_weight = 0.0
    aligned_bullish = 0
    aligned_bearish = 0

    for tf, indicators in data_by_tf.items():
        if not indicators:
            continue
        score_acc = 0.0
        weight_acc = 0.0
        buy_cnt = 0
        neutral_cnt = 0
        sell_cnt = 0

        for ind in indicators:
            sig = str(ind.get("signal", "NEUTRAL"))
            ind_w = float(INDICATOR_WEIGHTS.get(str(ind.get("id", "")), 2))
            score_acc += SIGNAL_SCORE_MAP.get(sig, 50.0) * ind_w
            weight_acc += ind_w
            if sig in ("BUY", "STRONG_BUY"):
                buy_cnt += 1
            elif sig in ("SELL", "STRONG_SELL"):
                sell_cnt += 1
            else:
                neutral_cnt += 1

        tf_score = round(score_acc / weight_acc, 1) if weight_acc > 0 else 50.0
        tf_signal = score_to_signal(tf_score)
        scores_by_tf[tf] = {
            "score": tf_score,
            "signal": tf_signal,
            "buy": buy_cnt,
            "neutral": neutral_cnt,
            "sell": sell_cnt,
        }

        if tf_signal in ("BUY", "STRONG_BUY"):
            aligned_bullish += 1
        elif tf_signal in ("SELL", "STRONG_SELL"):
            aligned_bearish += 1

        tf_w = TIMEFRAME_WEIGHTS.get(tf, 1.5)
        weighted_sum += tf_score * tf_w
        total_tf_weight += tf_w

    total_tfs = len(scores_by_tf)
    overall_score = round(weighted_sum / total_tf_weight, 1) if total_tf_weight > 0 else 50.0
    overall_signal = score_to_signal(overall_score)

    if total_tfs == 0:
        alignment_label = "Waiting for Live Feed"
    elif aligned_bullish == total_tfs:
        alignment_label = f"Full Bullish Alignment ({aligned_bullish}/{total_tfs} TFs)"
    elif aligned_bearish == total_tfs:
        alignment_label = f"Full Bearish Alignment ({aligned_bearish}/{total_tfs} TFs)"
    elif aligned_bullish > aligned_bearish and aligned_bullish >= max(2, (total_tfs + 1) // 2):
        alignment_label = f"{aligned_bullish}/{total_tfs} TFs Aligned Bullish"
    elif aligned_bearish > aligned_bullish and aligned_bearish >= max(2, (total_tfs + 1) // 2):
        alignment_label = f"{aligned_bearish}/{total_tfs} TFs Aligned Bearish"
    elif aligned_bullish > 0 and aligned_bearish > 0:
        alignment_label = f"Mixed MTF ({aligned_bullish} Bull / {aligned_bearish} Bear)"
    else:
        alignment_label = f"Neutral / Consolidating ({total_tfs} TFs)"

    return {
        "scores_by_tf": scores_by_tf,
        "overall_weighted_score": overall_score,
        "overall_signal": overall_signal,
        "aligned_bullish_tfs": aligned_bullish,
        "aligned_bearish_tfs": aligned_bearish,
        "total_tfs": total_tfs,
        "alignment_label": alignment_label,
    }


def compute_market_regime(telemetry: Dict[str, Any]) -> Dict[str, Any]:
    """
    Classify Market Regime on primary TF (15m or first available):
    TRENDING | SQUEEZE | RANGING | VOLATILE
    """
    adx = round(safe_num(telemetry.get("adx"), 20.0), 2)
    atr_pct = round(safe_num(telemetry.get("atr_pct"), 0.0), 2)
    hv_ratio = safe_num(telemetry.get("hv_ratio"), 1.0)
    squeeze_on = bool(telemetry.get("squeeze_on", False))
    dmp = safe_num(telemetry.get("dmp"), 0.0)
    dmn = safe_num(telemetry.get("dmn"), 0.0)

    if atr_pct >= 2.2 or (hv_ratio >= 1.65 and atr_pct >= 1.2):
        code = "VOLATILE"
        label = "High Volatility Expansion"
        recommendation = (
            "Elevated volatility regime — widen stops to 1.5x–2x ATR, scale down size, "
            "and avoid tight counter-trend oscillator fades."
        )
        trusted = ["ATR", "SuperTrend", "VWAP", "CVD"]
        avoid = ["Stoch", "W%R", "CCI"]
    elif squeeze_on:
        code = "SQUEEZE"
        label = "Volatility Squeeze (Breakout Pending)"
        recommendation = (
            "Bollinger Bands coiled inside Keltner Channels — wait for directional release "
            "confirmed by CVD flow and volume expansion."
        )
        trusted = ["Squeeze", "BB", "Keltner", "CVD"]
        avoid = ["SMA 20", "EMA 20", "PSAR"]
    elif adx >= 25.0:
        code = "TRENDING"
        direction = "Bullish" if dmp >= dmn else "Bearish"
        label = f"Strong {direction} Trend"
        recommendation = (
            f"Active directional trend (ADX {adx:.1f}) — trade pullbacks with trend-following "
            "MAs/SuperTrend and avoid fading overextended oscillators."
        )
        trusted = ["SuperTrend", "EMA 20", "EMA 50", "MACD", "ADX"]
        avoid = ["RSI", "Stoch", "StochRSI"]
    else:
        code = "RANGING"
        label = "Mean-Reverting Range"
        recommendation = (
            "Low trend strength (ADX < 25) — fade range boundaries at Pivot/BB extremes "
            "using oscillators and lock profits near VWAP/midline."
        )
        trusted = ["RSI", "BB", "Pivot", "StochRSI", "MFI"]
        avoid = ["SuperTrend", "PSAR", "ADX"]

    return {
        "code": code,
        "label": label,
        "adx": adx,
        "atr_pct": atr_pct,
        "squeeze_on": squeeze_on,
        "recommendation": recommendation,
        "trusted_indicators": trusted,
        "avoid_indicators": avoid,
    }


def compute_trade_setup(
    telemetry: Dict[str, Any],
    mtf_summary: Dict[str, Any],
    regime: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Build an actionable tactical trade setup using live close, ATR_14,
    Pivot/Swing/Fib S/R levels, and weighted MTF consensus with adaptive precision.
    """
    close = safe_num(telemetry.get("close"), 0.0)
    atr = safe_num(telemetry.get("atr"), 0.0)
    if close <= 0:
        return {
            "bias": "WAIT",
            "current_price": 0.0,
            "entry_low": 0.0,
            "entry_high": 0.0,
            "stop_loss": 0.0,
            "tp1": 0.0,
            "tp2": 0.0,
            "rr1": 0.0,
            "rr2": 0.0,
            "atr": 0.0,
            "confidence": 20,
            "key_support": 0.0,
            "key_resistance": 0.0,
            "invalidation": 0.0,
        }

    if atr <= 0:
        atr = max(close * 0.005, 1e-8)

    pivot = telemetry.get("pivot", {})
    fib = telemetry.get("fib", {})
    bbl = safe_num(telemetry.get("bbl"), 0.0)
    bbu = safe_num(telemetry.get("bbu"), 0.0)
    ema50 = safe_num(telemetry.get("ema50"), 0.0)

    structural_levels = [
        safe_num(pivot.get("p"), 0.0),
        safe_num(pivot.get("s1"), 0.0),
        safe_num(pivot.get("s2"), 0.0),
        safe_num(pivot.get("r1"), 0.0),
        safe_num(pivot.get("r2"), 0.0),
        safe_num(fib.get("swing_low"), 0.0),
        safe_num(fib.get("swing_high"), 0.0),
        safe_num(fib.get("fib_618"), 0.0),
        bbl,
        bbu,
        ema50,
    ]
    valid_levels = [lv for lv in structural_levels if lv > 0]

    # Nearest structural support within [close - 4*atr, close - 0.35*atr]
    supports = [lv for lv in valid_levels if (close - 4.0 * atr) <= lv <= (close - 0.35 * atr)]
    key_support = max(supports) if supports else max(close * 0.01, close - 1.5 * atr)

    # Nearest structural resistance within [close + 0.35*atr, close + 4*atr]
    resistances = [lv for lv in valid_levels if (close + 0.35 * atr) <= lv <= (close + 4.0 * atr)]
    key_resistance = min(resistances) if resistances else (close + 1.5 * atr)

    overall_score = safe_num(mtf_summary.get("overall_weighted_score"), 50.0)
    total_tfs = max(1, int(mtf_summary.get("total_tfs", 1)))
    aligned_bull = int(mtf_summary.get("aligned_bullish_tfs", 0))
    aligned_bear = int(mtf_summary.get("aligned_bearish_tfs", 0))

    if overall_score >= 58.0:
        bias = "LONG"
    elif overall_score <= 42.0:
        bias = "SHORT"
    else:
        bias = "WAIT"

    if bias == "LONG":
        entry_low = max(close * 0.01, close - 0.35 * atr)
        entry_high = close + 0.15 * atr
        entry_mid = (entry_low + entry_high) / 2.0
        sl_candidate = min(entry_low - 1.25 * atr, max(key_support - 0.30 * atr, entry_low - 2.4 * atr))
        stop_loss = max(close * 0.005, min(sl_candidate, entry_low - 0.5 * atr))
        risk = max(entry_mid - stop_loss, 0.5 * atr)
        invalidation = max(close * 0.002, stop_loss - 0.25 * atr)
        tp1_struct = key_resistance if key_resistance >= entry_mid + 1.25 * risk else (entry_mid + 1.5 * risk)
        tp1 = min(entry_mid + 2.5 * risk, max(entry_mid + 1.35 * risk, tp1_struct))
        tp2 = max(tp1 + 1.25 * risk, entry_mid + 3.0 * risk)
        rr1 = round((tp1 - entry_mid) / risk, 2)
        rr2 = round((tp2 - entry_mid) / risk, 2)
        align_ratio = aligned_bull / total_tfs
    elif bias == "SHORT":
        entry_low = max(close * 0.01, close - 0.15 * atr)
        entry_high = close + 0.35 * atr
        entry_mid = (entry_low + entry_high) / 2.0
        sl_candidate = max(entry_high + 1.25 * atr, min(key_resistance + 0.30 * atr, entry_high + 2.4 * atr))
        stop_loss = max(sl_candidate, entry_high + 0.5 * atr)
        risk = max(stop_loss - entry_mid, 0.5 * atr)
        invalidation = stop_loss + 0.25 * atr
        tp1_struct = key_support if key_support <= entry_mid - 1.25 * risk else (entry_mid - 1.5 * risk)
        tp1 = max(close * 0.01, min(entry_mid - 1.35 * risk, max(entry_mid - 2.5 * risk, tp1_struct)))
        tp2 = max(close * 0.005, min(tp1 - 1.25 * risk, entry_mid - 3.0 * risk))
        rr1 = round(max(0.1, (entry_mid - tp1) / risk), 2)
        rr2 = round(max(rr1 + 0.2, (entry_mid - tp2) / risk), 2)
        align_ratio = aligned_bear / total_tfs
    else:
        entry_low = max(close * 0.01, close - 0.25 * atr)
        entry_high = close + 0.25 * atr
        stop_loss = max(close * 0.005, close - 1.5 * atr)
        invalidation = max(close * 0.002, key_support - 0.25 * atr)
        tp1 = close + 1.5 * atr
        tp2 = close + 3.0 * atr
        rr1 = 1.0
        rr2 = 2.0
        align_ratio = max(aligned_bull, aligned_bear) / total_tfs

    # Confidence 0..100 combining MTF score conviction, timeframe alignment, and regime clarity
    conviction = abs(overall_score - 50.0) * 1.15  # up to ~57.5
    align_pts = align_ratio * 32.0
    regime_adj = 8.0 if regime.get("code") == "TRENDING" else (-8.0 if regime.get("code") == "VOLATILE" else 0.0)
    raw_conf = 22.0 + conviction + align_pts + regime_adj
    if bias == "WAIT":
        raw_conf = min(54.0, raw_conf * 0.7)
    confidence = int(round(max(20.0, min(96.0, raw_conf))))

    return {
        "bias": bias,
        "current_price": round_price(close, close),
        "entry_low": round_price(entry_low, close),
        "entry_high": round_price(entry_high, close),
        "stop_loss": round_price(stop_loss, close),
        "tp1": round_price(tp1, close),
        "tp2": round_price(tp2, close),
        "rr1": safe_num(rr1, 1.0),
        "rr2": safe_num(rr2, 2.0),
        "atr": round_price(atr, close),
        "confidence": confidence,
        "key_support": round_price(key_support, close),
        "key_resistance": round_price(key_resistance, close),
        "invalidation": round_price(invalidation, close),
    }


def aggregate_backtest_leaderboard(
    tf_results: Dict[str, Dict[str, Any]],
    primary_tf: str,
) -> Tuple[Dict[str, int], List[Dict[str, Any]]]:
    """
    Aggregate vectorized 12-indicator backtest win-rates and extract top 3 performers
    (deduplicated by indicator ID, requiring >= 3 signals, ranked by win_rate, profit_factor, signals).
    """
    win_rates: Dict[str, int] = {}
    best_per_indicator: Dict[str, Dict[str, Any]] = {}

    # Primary TF win-rates first
    primary_bt = tf_results.get(primary_tf, {}).get("backtest_stats", {})
    for ind_id in BACKTEST_INDICATORS:
        stat = primary_bt.get(ind_id)
        if stat and stat.get("signals", 0) >= 3:
            win_rates[ind_id] = int(stat["win_rate"])

    # Evaluate across all active TFs to find best-performing (indicator, timeframe) pairs
    for tf, res in tf_results.items():
        bt = res.get("backtest_stats", {})
        for ind_id, name in BACKTEST_INDICATORS.items():
            stat = bt.get(ind_id)
            if not stat:
                continue
            sigs = int(stat.get("signals", 0))
            wr = int(stat.get("win_rate", 0))
            pf = safe_num(stat.get("profit_factor", 1.0), 1.0)

            # Fallback win_rate for any indicator that had < 3 signals on primary TF
            if ind_id not in win_rates and sigs >= 3:
                win_rates[ind_id] = wr

            if sigs >= 3:
                candidate = {
                    "id": ind_id,
                    "name": name,
                    "win_rate": wr,
                    "profit_factor": round(pf, 2),
                    "signals": sigs,
                    "timeframe": tf,
                }
                prev = best_per_indicator.get(ind_id)
                if prev is None or (
                    (candidate["win_rate"], candidate["profit_factor"], candidate["signals"])
                    > (prev["win_rate"], prev["profit_factor"], prev["signals"])
                ):
                    best_per_indicator[ind_id] = candidate

    # Fill any remaining indicators with primary TF raw stat (even if < 3 signals) so all 12 exist
    for ind_id in BACKTEST_INDICATORS:
        if ind_id not in win_rates:
            raw_wr = int(primary_bt.get(ind_id, {}).get("win_rate", 50))
            win_rates[ind_id] = raw_wr if raw_wr > 0 else 50

    ranked = sorted(
        best_per_indicator.values(),
        key=lambda x: (x["win_rate"], x["profit_factor"], x["signals"]),
        reverse=True,
    )
    return win_rates, ranked[:3]


def build_quant_briefing(
    symbol: str,
    mtf_summary: Dict[str, Any],
    regime: Dict[str, Any],
    trade_setup: Dict[str, Any],
    top_performers: List[Dict[str, Any]],
    telemetry: Dict[str, Any],
) -> Tuple[Dict[str, str], str]:
    """
    Build an instant, deterministic 3-point institutional quant tactical briefing
    plus a concise backward-compatible ai_summary string.
    """
    close = safe_num(telemetry.get("close"), 0.0)
    score = safe_num(mtf_summary.get("overall_weighted_score"), 50.0)
    overall_sig = str(mtf_summary.get("overall_signal", "NEUTRAL")).replace("_", " ").title()
    align_label = str(mtf_summary.get("alignment_label", "Neutral"))
    cvd_fmt = telemetry.get("cvd", {}).get("formatted", "0")
    st_sig = telemetry.get("supertrend_sig", "NEUTRAL")
    fib_618 = safe_num(telemetry.get("fib", {}).get("fib_618"), close)
    td_meta = telemetry.get("td", {})

    top_str = ""
    if top_performers:
        tp = top_performers[0]
        top_str = f" Top edge: {tp['name']} ({tp['win_rate']}% WR, PF {tp['profit_factor']:.2f} on {tp['timeframe']})."

    bias_driver = (
        f"{overall_sig} ({score:.1f}/100) with {align_label} in a {regime['label']} "
        f"(ADX {regime['adx']:.1f}). SuperTrend={st_sig}, CVD={cvd_fmt}.{top_str}"
    )

    p_spot = format_price(trade_setup["current_price"], close)
    p_sup = format_price(trade_setup["key_support"], close)
    p_res = format_price(trade_setup["key_resistance"], close)
    p_fib = format_price(fib_618, close)
    p_ent_l = format_price(trade_setup["entry_low"], close)
    p_ent_h = format_price(trade_setup["entry_high"], close)
    p_tp1 = format_price(trade_setup["tp1"], close)
    bias = trade_setup["bias"]

    key_levels = (
        f"Spot {p_spot} | Support {p_sup} (Fib 0.618: {p_fib}) | Resistance {p_res} | "
        f"{bias} Zone {p_ent_l}–{p_ent_h} -> TP1 {p_tp1} ({trade_setup['rr1']:.2f}R)."
    )

    p_sl = format_price(trade_setup["stop_loss"], close)
    p_inv = format_price(trade_setup["invalidation"], close)
    avoid_list = ", ".join(regime.get("avoid_indicators", [])[:3]) or "lagging oscillators"
    td_note = ""
    if td_meta.get("count", 0) >= 7:
        td_note = f" TD Sequential {td_meta['side'].title()} {td_meta['count']} signals potential short-term exhaustion."
    sqz_note = " Active volatility squeeze warns of sharp expansion." if regime.get("squeeze_on") else ""

    risk_note = (
        f"ATR volatility {regime['atr_pct']:.2f}% — protective SL {p_sl} (invalidation {p_inv}). "
        f"Avoid over-relying on {avoid_list} in {regime['code']} regime.{td_note}{sqz_note}"
    )

    briefing = {
        "bias_driver": bias_driver,
        "key_levels": key_levels,
        "risk_note": risk_note,
        "source": "quant",
    }
    ai_summary = (
        f"{symbol} {overall_sig} ({score:.1f}/100, {align_label}) — {regime['label']}. "
        f"Tactical {bias} ({trade_setup['confidence']}% conf): Entry {p_ent_l}–{p_ent_h}, "
        f"SL {p_sl}, TP1 {p_tp1} ({trade_setup['rr1']:.2f}R)."
    )
    return briefing, ai_summary


# ---------------------------------------------------------------------------
# Optional Async Gemini Enrichment (Non-blocking, 10s Timeout)
# ---------------------------------------------------------------------------

async def generate_gemini_briefing(
    client: Any,
    payload: Dict[str, Any],
    timeout_seconds: float = 10.0,
) -> Optional[Dict[str, Any]]:
    """
    Optionally enrich ai_briefing & ai_summary via Gemini 2.5 Flash without ever
    blocking the initial WebSocket frame. Returns None on any error or timeout.
    """
    if not client:
        return None

    symbol = payload.get("symbol", "")
    mtf = payload.get("mtf_summary", {})
    regime = payload.get("regime", {})
    setup = payload.get("trade_setup", {})
    top = payload.get("top_performers", [])
    alerts = payload.get("confluence_alerts", [])[:3]

    prompt = (
        "You are an institutional quantitative crypto technical analyst. "
        "Given the live telemetry below, return ONLY valid compact JSON with exact keys: "
        '"bias_driver", "key_levels", "risk_note", "summary". '
        "Each value must be a concise, crisp 1-sentence tactical insight using the exact numbers provided.\n"
        f"Symbol: {symbol}\n"
        f"MTF Consensus: {mtf.get('overall_signal')} ({mtf.get('overall_weighted_score')}/100), {mtf.get('alignment_label')}\n"
        f"Regime: {regime.get('code')} ({regime.get('label')}), ADX={regime.get('adx')}, ATR%={regime.get('atr_pct')}, Squeeze={regime.get('squeeze_on')}\n"
        f"Setup: {setup.get('bias')} (Conf {setup.get('confidence')}%), Price={setup.get('current_price')}, "
        f"Entry={setup.get('entry_low')}-{setup.get('entry_high')}, SL={setup.get('stop_loss')}, "
        f"TP1={setup.get('tp1')} ({setup.get('rr1')}R), TP2={setup.get('tp2')} ({setup.get('rr2')}R), "
        f"Support={setup.get('key_support')}, Resistance={setup.get('key_resistance')}\n"
        f"Top Performers: {json.dumps(top)}\n"
        f"Confluence Alerts: {json.dumps(alerts)}"
    )

    try:
        response = await asyncio.wait_for(
            asyncio.to_thread(
                client.models.generate_content,
                model="gemini-2.5-flash",
                contents=prompt,
            ),
            timeout=timeout_seconds,
        )
        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            return None

        # Strip optional markdown code fences
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.IGNORECASE | re.DOTALL).strip()
        parsed = json.loads(cleaned)
        bias_driver = str(parsed.get("bias_driver", "")).strip()
        key_levels = str(parsed.get("key_levels", "")).strip()
        risk_note = str(parsed.get("risk_note", "")).strip()
        summary = str(parsed.get("summary", "")).strip()

        if bias_driver and key_levels and risk_note:
            return {
                "briefing": {
                    "bias_driver": bias_driver,
                    "key_levels": key_levels,
                    "risk_note": risk_note,
                    "source": "gemini",
                },
                "summary": summary or f"{symbol}: {bias_driver}",
            }
    except Exception as e:
        logger.debug(f"Gemini tactical briefing enrichment skipped for {symbol}: {e}")
    return None


# ---------------------------------------------------------------------------
# Full MTF Payload Assembly
# ---------------------------------------------------------------------------

def build_mtf_intelligence_payload(
    symbol: str,
    exchange: str,
    tf_results: Dict[str, Dict[str, Any]],
    ai_override: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Assemble the complete WebSocket `mtf_data` payload combining all legacy fields
    and all institutional SaaS intelligence objects. Guaranteed finite JSON output.
    """
    data_by_tf: Dict[str, List[Dict[str, Any]]] = {}
    all_confluence: List[Dict[str, str]] = []

    for tf, res in tf_results.items():
        if not res or not res.get("indicators"):
            continue
        data_by_tf[tf] = res["indicators"]
        if res.get("confluence"):
            all_confluence.extend(res["confluence"])

    mtf_summary = compute_mtf_summary(data_by_tf)

    if not data_by_tf:
        empty_payload = {
            "type": "mtf_data",
            "symbol": symbol,
            "exchange": exchange,
            "current_price": 0.0,
            "data": {},
            "confluence_alerts": [],
            "win_rates": {},
            "top_performers": [],
            "mtf_summary": mtf_summary,
            "regime": {
                "code": "RANGING",
                "label": "Awaiting Market Data",
                "adx": 0.0,
                "atr_pct": 0.0,
                "squeeze_on": False,
                "recommendation": "Waiting for live OHLCV candles to classify market regime.",
                "trusted_indicators": ["RSI", "BB", "Pivot"],
                "avoid_indicators": [],
            },
            "trade_setup": {
                "bias": "WAIT",
                "current_price": 0.0,
                "entry_low": 0.0,
                "entry_high": 0.0,
                "stop_loss": 0.0,
                "tp1": 0.0,
                "tp2": 0.0,
                "rr1": 0.0,
                "rr2": 0.0,
                "atr": 0.0,
                "confidence": 20,
                "key_support": 0.0,
                "key_resistance": 0.0,
                "invalidation": 0.0,
            },
            "ai_summary": f"Waiting for live OHLCV feed for {symbol} ({exchange})...",
            "ai_briefing": {
                "bias_driver": f"Awaiting live OHLCV candles for {symbol} on {exchange}.",
                "key_levels": "Key support, resistance, and entry zones will populate on first candle batch.",
                "risk_note": "No active setup until market telemetry streams.",
                "source": "quant",
            },
        }
        return sanitize_json_value(empty_payload)

    # Primary timeframe: 15m if available, else first available TF
    primary_tf = "15m" if "15m" in tf_results else next(iter(data_by_tf.keys()))
    primary_telemetry = tf_results[primary_tf]["telemetry"]
    current_price = round_price(primary_telemetry["close"], primary_telemetry["close"])

    regime = compute_market_regime(primary_telemetry)
    trade_setup = compute_trade_setup(primary_telemetry, mtf_summary, regime)
    win_rates, top_performers = aggregate_backtest_leaderboard(tf_results, primary_tf)
    quant_briefing, quant_summary = build_quant_briefing(
        symbol=symbol,
        mtf_summary=mtf_summary,
        regime=regime,
        trade_setup=trade_setup,
        top_performers=top_performers,
        telemetry=primary_telemetry,
    )

    if ai_override and ai_override.get("briefing"):
        ai_briefing = ai_override["briefing"]
        ai_summary = ai_override.get("summary") or quant_summary
    else:
        ai_briefing = quant_briefing
        ai_summary = quant_summary

    payload = {
        "type": "mtf_data",
        "symbol": symbol,
        "exchange": exchange,
        "current_price": current_price,
        "data": data_by_tf,
        "confluence_alerts": all_confluence,
        "win_rates": win_rates,
        "top_performers": top_performers,
        "mtf_summary": mtf_summary,
        "regime": regime,
        "trade_setup": trade_setup,
        "ai_summary": ai_summary,
        "ai_briefing": ai_briefing,
    }
    return sanitize_json_value(payload)


def analyze_mtf_frames(
    symbol: str,
    exchange: str,
    tf_dataframes: Dict[str, pd.DataFrame],
    user_configs: Optional[Dict[str, Any]] = None,
    ai_override: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Synchronous entry point to analyze a dict of `{timeframe: DataFrame}` and return
    the complete sanitized `mtf_data` payload.
    """
    tf_results: Dict[str, Dict[str, Any]] = {}
    for tf, df in tf_dataframes.items():
        if df is None or len(df) < 5:
            continue
        tf_results[tf] = analyze_timeframe(df, tf, user_configs=user_configs, symbol=symbol)
    return build_mtf_intelligence_payload(
        symbol=symbol,
        exchange=exchange,
        tf_results=tf_results,
        ai_override=ai_override,
    )
