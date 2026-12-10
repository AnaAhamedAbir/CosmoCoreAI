"""
Unit tests for the Modular Institutional Multi-Session VWAP, ±1σ/±2σ Bands,
Initial Balance (IB), Session Liquidity Sweep, and Bot Confirmation Gate engine.
"""

from datetime import datetime, timedelta, timezone

from app.forex.services.base_broker import ForexCandle
from app.forex.services.quant.session_vwap_engine import (
    build_session_vwap_snapshot,
    evaluate_session_vwap_bot_confirmation,
)


def _make_two_day_m15_candles() -> list[ForexCandle]:
    """
    Generate deterministic 2-day 15m EUR/USD candles covering Asia, London, and NY sessions
    with a clear London sweep & reclaim above Asia High on Day 2.
    """
    start = datetime(2026, 5, 4, 0, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    px = 1.0800

    for i in range(192):  # 48 hours of 15m bars
        dt = start + timedelta(minutes=15 * i)
        ts = int(dt.timestamp())
        day_idx = i // 96
        hour = dt.hour

        if day_idx == 0:
            # Day 1 gentle oscillation between 1.0780 and 1.0840
            drift = 0.00015 if 7 <= hour < 14 else (-0.0001 if 14 <= hour < 20 else 0.00003)
            o = px
            c = round(o + drift, 5)
            h = round(max(o, c) + 0.0004, 5)
            l = round(min(o, c) - 0.0004, 5)
            px = c
        else:
            # Day 2 Asia (00-07): tight range around 1.0820..1.0845
            if hour < 7:
                o = 1.0830
                c = 1.0834 if (i % 2 == 0) else 1.0826
                h = 1.0845
                l = 1.0820
                px = c
            elif hour == 7 and dt.minute == 0:
                # London Open: sweep above Asia High (1.0845) up to 1.0858, then reclaim close at 1.0840
                o = 1.0832
                h = 1.0858
                l = 1.0830
                c = 1.0840
                px = c
            elif 7 <= hour < 12:
                # London Initial Balance & trend upward
                o = px
                c = round(o + 0.00025, 5)
                h = round(max(o, c) + 0.0003, 5)
                l = round(min(o, c) - 0.0002, 5)
                px = c
            else:
                # NY continuation
                o = px
                c = round(o + 0.0001, 5)
                h = round(max(o, c) + 0.0003, 5)
                l = round(min(o, c) - 0.00025, 5)
                px = c

        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=120.0 + (i % 7) * 15.0))

    return candles


def test_session_vwap_resets_and_bands_ordering():
    candles = _make_two_day_m15_candles()
    snap = build_session_vwap_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        anchor_mode="session",
    )

    assert snap["symbol"] == "EUR/USD"
    assert snap["anchor_mode"] == "session"
    assert len(snap["points"]) == len(candles)

    # Verify session anchor resets occur multiple times across 48h
    resets = [p for p in snap["points"] if p["is_reset"]]
    assert len(resets) >= 6

    # Verify strict band ordering: lower_2 <= lower_1 <= vwap <= upper_1 <= upper_2
    for pt in snap["points"]:
        assert pt["lower_2"] <= pt["lower_1"] <= pt["vwap"] <= pt["upper_1"] <= pt["upper_2"]
        assert -6.0 <= pt["z_score"] <= 6.0


def test_session_boxes_initial_balance_and_sweep_reclaim():
    candles = _make_two_day_m15_candles()
    snap = build_session_vwap_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        anchor_mode="session",
    )

    assert len(snap["session_boxes"]) >= 4
    assert len(snap["ib_boxes"]) >= 2
    assert len(snap["liquidity_rails"]) >= 2

    # Empirical stats should detect Day 2 Asia High sweep & reclaim at London Open
    summary = snap["summary"]
    assert summary["sessions_analyzed"] >= 2
    assert summary["asia_high_sweep_pct"] > 0.0
    assert summary["sweep_reversal_pct"] > 0.0

    # Verify at least one Asia High rail marked RECLAIMED
    asia_high_rails = [
        r for r in snap["liquidity_rails"] if r["session"] == "asia" and r["side"] == "high"
    ]
    assert any(r["status"] == "RECLAIMED" and r["reclaimed"] for r in asia_high_rails)


def test_daily_and_weekly_anchor_modes():
    candles = _make_two_day_m15_candles()
    daily = build_session_vwap_snapshot(
        broker="exness", symbol="EUR/USD", timeframe="15m", candles=candles, anchor_mode="daily"
    )
    weekly = build_session_vwap_snapshot(
        broker="exness", symbol="EUR/USD", timeframe="15m", candles=candles, anchor_mode="weekly"
    )

    assert len([p for p in daily["points"] if p["is_reset"]]) == 2
    assert len([p for p in weekly["points"] if p["is_reset"]]) == 1


def test_higher_timeframe_auto_promotes_anchor():
    start = datetime(2026, 5, 4, 0, 0, tzinfo=timezone.utc)
    daily_candles = [
        ForexCandle(
            time=int((start + timedelta(days=i)).timestamp()),
            open=1.0800 + i * 0.001,
            high=1.0830 + i * 0.001,
            low=1.0780 + i * 0.001,
            close=1.0810 + i * 0.001,
            volume=5000.0,
        )
        for i in range(10)
    ]
    snap = build_session_vwap_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="1d",
        candles=daily_candles,
        anchor_mode="session",
    )
    # 1d candles auto-promote session -> weekly so VWAP curves span multi-bar segments
    assert snap["anchor_mode"] == "weekly"
    assert len([p for p in snap["points"] if p["is_reset"]]) == 2


def test_session_vwap_bot_confirmation_gate_blocks_overextension():
    start = int(datetime(2026, 5, 5, 7, 0, tzinfo=timezone.utc).timestamp())
    candles: list[ForexCandle] = []
    # 12 bars (07:00-10:00 UTC, within same London session) followed by extreme spike far above +2σ
    for i in range(12):
        candles.append(
            ForexCandle(time=start + i * 900, open=1.0800, high=1.0804, low=1.0796, close=1.0800, volume=200.0)
        )
    candles.append(
        ForexCandle(time=start + 12 * 900, open=1.0800, high=1.0865, low=1.0800, close=1.0860, volume=25.0)
    )

    ok_buy, reason_buy, metrics = evaluate_session_vwap_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        max_chase_sigma=2.0,
    )
    assert ok_buy is False
    assert "blocked overextended BUY" in reason_buy
    assert metrics["z_score"] >= 2.0

    # Counter-trend sell at +2σ extreme is allowed
    ok_sell, reason_sell, _ = evaluate_session_vwap_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        candles=candles,
        max_chase_sigma=2.0,
    )
    assert ok_sell is True
    assert "confirmed SELL" in reason_sell
