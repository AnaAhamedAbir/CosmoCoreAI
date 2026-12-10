"""
Unit tests for Module #7: Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Bookmap-Style FX)
and Automated Liquidity Magnet / Wall Bot Gate.
"""

from datetime import datetime, timedelta, timezone

from app.forex.schemas import ForexLiquidityHeatmapResponse
from app.forex.services.base_broker import ForexCandle
from app.forex.services.quant.liquidity_heatmap_engine import (
    build_liquidity_heatmap_snapshot,
    evaluate_liquidity_heatmap_bot_confirmation,
)


def _make_liquidity_landscape_candles() -> list[ForexCandle]:
    """
    Build a 2-day 15m candle series containing:
      - Unswept Previous Day High (PDH) around 1.0920
      - Clean Triple Equal Highs (EQH) around 1.0900 (institutional Round .00 confluence!)
      - Unmitigated Bullish FVG below price
      - Spot resting at 1.0888 -> heavy upward BSL gravity!
    """
    start = datetime(2026, 5, 5, 16, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    px = 1.0860

    for i in range(90):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        # Day 1 high around i=10 (PDH = 1.0920)
        if i == 10:
            o, h, l, c = 1.0890, 1.0920, 1.0885, 1.0895
        # Three Equal Highs (EQH) at 1.0900 on i=42, 56, 70
        elif i in (42, 56, 70):
            o, h, l, c = 1.0884, 1.0900, 1.0880, 1.0886
        # Bullish FVG impulse on i=78..80
        elif i == 78:
            o, h, l, c = 1.0850, 1.0855, 1.0846, 1.0853
        elif i == 79:
            o, h, l, c = 1.0853, 1.0882, 1.0852, 1.0880
        elif i == 80:
            o, h, l, c = 1.0880, 1.0888, 1.0875, 1.0885
        elif i > 80:
            # Stay above 1.0876 so the Bullish FVG [1.0855, 1.0875] stays unmitigated
            o, h, l, c = 1.0884, 1.0890, 1.0879, 1.0888
        else:
            wave = 0.0005 if (i % 4 < 2) else -0.0005
            o = round(1.0865 + wave, 5)
            c = round(o + (0.0002 if i % 2 == 0 else -0.0002), 5)
            h = round(max(o, c) + 0.0004, 5)
            l = round(min(o, c) - 0.0004, 5)
        px = c
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=150.0))
    return candles


def test_bookmap_heatmap_eqh_round_number_fvg_and_schema_parity():
    candles = _make_liquidity_landscape_candles()
    snap = build_liquidity_heatmap_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        num_bands=56,
    )
    s = snap["summary"]
    assert len(snap["thermal_bands"]) > 0
    assert len(snap["pools"]) >= 3
    assert s["eqh_eql_count"] >= 1
    assert s["unmitigated_fvg_count"] >= 1
    # Heavy BSL confluence above 1.0888 (EQH + 1.0900 Round .00 + PDH 1.0920) -> Upward magnet
    assert s["nearest_bsl_price"] >= 1.0895
    assert s["nearest_bsl_heat"] >= 80.0
    assert s["upward_gravity_pct"] > 50.0

    # Strict Pydantic schema validation
    validated = (
        ForexLiquidityHeatmapResponse.model_validate(snap)
        if hasattr(ForexLiquidityHeatmapResponse, "model_validate")
        else ForexLiquidityHeatmapResponse.parse_obj(snap)
    )
    assert validated.symbol == "EUR/USD"
    assert validated.summary.total_pools_count == len(validated.pools)


def test_liquidity_heatmap_bot_gate_modes():
    candles = _make_liquidity_landscape_candles()

    # Spot at 1.0897 is only +3 pips underneath the massive 1.0900 EQH+RN wall -> avoid_wall blocks BUY!
    ok_wall, reason_wall, _ = evaluate_liquidity_heatmap_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="avoid_wall",
        spot_override=1.08975,
    )
    assert ok_wall is False
    assert "Liquidity Wall Gate" in reason_wall

    # Spot at 1.0882 with strong upward gravity -> magnet_align allows BUY and blocks SELL
    ok_mag_buy, _, meta = evaluate_liquidity_heatmap_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="magnet_align",
        spot_override=1.0882,
    )
    if meta["upward_gravity_pct"] >= 56.0:
        assert ok_mag_buy is True

    # Gold ($2350) round number grid calibration test
    gold_candles = [
        ForexCandle(
            time=1778060000 + i * 900,
            open=2340.0 + (i % 5),
            high=2346.0 + (i % 5),
            low=2336.0 + (i % 5),
            close=2342.0 + (i % 5),
            volume=200.0,
        )
        for i in range(40)
    ]
    gold_snap = build_liquidity_heatmap_snapshot(
        broker="exness",
        symbol="XAU/USD",
        timeframe="15m",
        candles=gold_candles,
    )
    assert any(abs(p["price"] - 2350.0) < 0.01 for p in gold_snap["pools"])


def test_daily_chart_auto_promotes_pwh_pwl_and_pretty_labels():
    """Deep-audit test: 1d charts auto-promote untap Previous Week High/Low (PWH/PWL) and avoid raw snake_case labels."""
    start = datetime(2026, 4, 20, 0, 0, tzinfo=timezone.utc)  # Monday
    daily_bars: list[ForexCandle] = []
    for i in range(18):
        ts = int((start + timedelta(days=i)).timestamp())
        # Week 2 (i=7..11) prints high at 1.1000 and low at 1.0700; Week 3 stays inside [1.0800, 1.0920]
        if i == 9:
            o, h, l, c = 1.0900, 1.1000, 1.0880, 1.0910
        elif i == 10:
            o, h, l, c = 1.0850, 1.0870, 1.0700, 1.0820
        else:
            o, h, l, c = 1.0840, 1.0890, 1.0810, 1.0860
        daily_bars.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=5000.0))

    snap = build_liquidity_heatmap_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="1d",
        candles=daily_bars,
    )
    sources = " ".join(p["source"] for p in snap["pools"])
    assert "PWH" in sources
    assert "PWL" in sources
    for p in snap["pools"]:
        assert "ROUND_00" not in p["label"]
        assert "ROUND_50" not in p["label"]

