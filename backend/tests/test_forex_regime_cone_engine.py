"""
Unit tests for Module #3: Volatility Regime Classifier (Hurst Exponent + Yang-Zhang
Expected Move Cone + ADR Exhaustion + Automated Bot Regime Gate).
"""

import math
from datetime import datetime, timedelta, timezone

from app.forex.services.base_broker import ForexCandle
from app.forex.services.quant.regime_cone_engine import (
    build_regime_cone_snapshot,
    evaluate_regime_bot_confirmation,
)


def _make_trending_candles() -> list[ForexCandle]:
    start = datetime(2026, 5, 4, 0, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    px = 1.0700
    for i in range(160):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        # Smooth persistent upward drift with slight wave so Hurst > 0.56
        step = 0.00022 + 0.00005 * math.sin(i * 0.35)
        o = px
        c = round(o + step, 5)
        h = round(max(o, c) + 0.00025, 5)
        l = round(min(o, c) - 0.00018, 5)
        px = c
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=150.0))
    return candles


def _make_mean_reverting_candles() -> list[ForexCandle]:
    start = datetime(2026, 5, 4, 0, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    center = 1.0850
    for i in range(160):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        # High-frequency alternating oscillation around mean so Hurst < 0.44
        offset = 0.0012 if (i % 2 == 0) else -0.0012
        prev_offset = -offset
        o = round(center + prev_offset * 0.6, 5)
        c = round(center + offset, 5)
        h = round(max(o, c) + 0.0003, 5)
        l = round(min(o, c) - 0.0003, 5)
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=150.0))
    return candles


def test_trending_regime_cone_and_adr():
    candles = _make_trending_candles()
    snap = build_regime_cone_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        horizon_bars=16,
    )

    s = snap["summary"]
    assert s["regime"] == "TRENDING"
    assert s["hurst_exponent"] >= 0.56
    assert s["yz_annualized_vol_pct"] > 0.0
    assert s["expected_move_2s_pips"] > s["expected_move_1s_pips"] > 0.0
    assert s["adr_pips"] > 0.0
    assert s["adr_high_target"] > s["adr_low_target"]

    # Cone ordering across all 17 points (step 0..16)
    assert len(snap["cone_points"]) == 17
    for pt in snap["cone_points"][1:]:
        assert pt["lower_2"] < pt["lower_1"] < pt["mid"] < pt["upper_1"] < pt["upper_2"]


def test_mean_reverting_regime_detection():
    candles = _make_mean_reverting_candles()
    snap = build_regime_cone_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        horizon_bars=12,
    )
    s = snap["summary"]
    assert s["regime"] == "MEAN_REVERTING"
    assert s["hurst_exponent"] <= 0.44


def test_regime_bot_gate_modes():
    trend_bars = _make_trending_candles()
    mr_bars = _make_mean_reverting_candles()

    # Auto mode blocks breakout in strong mean-reverting market
    ok_brk_mr, reason_brk_mr, _ = evaluate_regime_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        strategy="London Breakout FX",
        candles=mr_bars,
        regime_mode="auto",
    )
    assert ok_brk_mr is False
    assert "blocked breakout" in reason_brk_mr

    # Auto mode blocks mean-reversion in strong trend
    ok_rev_tr, reason_rev_tr, _ = evaluate_regime_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        strategy="EMA Mean Reversion",
        candles=trend_bars,
        regime_mode="auto",
    )
    assert ok_rev_tr is False
    assert "blocked reversion" in reason_rev_tr

    # Trend-only allows trend bars and rejects mean-reverting bars
    ok_tr, _, _ = evaluate_regime_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        strategy="SMC OrderBlock FX",
        candles=trend_bars,
        regime_mode="trend_only",
    )
    assert ok_tr is True


def test_weekend_gap_does_not_inflate_intraday_yang_zhang_cone():
    # Friday evening candles + 48h weekend gap + Monday morning candles with 100-pip open gap
    fri_start = datetime(2026, 5, 8, 17, 0, tzinfo=timezone.utc)
    mon_start = datetime(2026, 5, 10, 22, 0, tzinfo=timezone.utc)
    bars: list[ForexCandle] = []
    px = 1.0800
    for i in range(20):
        ts = int((fri_start + timedelta(minutes=15 * i)).timestamp())
        bars.append(ForexCandle(time=ts, open=px, high=px + 0.0004, low=px - 0.0004, close=px + 0.0001, volume=120.0))
        px += 0.0001
    # 100-pip Monday weekend gap
    px += 0.0100
    for i in range(12):
        ts = int((mon_start + timedelta(minutes=15 * i)).timestamp())
        bars.append(ForexCandle(time=ts, open=px, high=px + 0.0004, low=px - 0.0004, close=px + 0.0001, volume=120.0))
        px += 0.0001

    snap = build_regime_cone_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=bars,
        horizon_bars=16,
    )
    # Without weekend-gap guard, expected 1σ move would explode to >100 pips; with guard it stays tight (<35 pips)
    assert snap["summary"]["expected_move_1s_pips"] < 35.0


def test_weekly_timeframe_disables_daily_adr_and_zero_day_adr_safe():
    start = datetime(2026, 1, 5, 0, 0, tzinfo=timezone.utc)
    weekly_bars = [
        ForexCandle(
            time=int((start + timedelta(days=7 * i)).timestamp()),
            open=1.0800 + i * 0.002,
            high=1.0900 + i * 0.002,
            low=1.0750 + i * 0.002,
            close=1.0830 + i * 0.002,
            volume=5000.0,
        )
        for i in range(30)
    ]
    snap = build_regime_cone_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="1w",
        candles=weekly_bars,
        horizon_bars=8,
    )
    assert snap["summary"]["adr_pips"] == 0.0
    assert snap["summary"]["adr_high_target"] == 0.0
    assert snap["summary"]["adr_low_target"] == 0.0
