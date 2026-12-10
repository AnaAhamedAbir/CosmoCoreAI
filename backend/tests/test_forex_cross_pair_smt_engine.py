"""
Unit tests for Module #6: Auto SMT Divergence, Triangular Synthetic Fair-Value,
Lead-Lag Radar, 8-Currency Strength Matrix, and Automated SMT/Strength Bot Gate.
"""

import math
from datetime import datetime, timedelta, timezone

from app.forex.schemas import ForexCrossPairSmtResponse
from app.forex.services.base_broker import ForexCandle, ForexTick
from app.forex.services.quant.cross_pair_smt_engine import (
    build_cross_pair_smt_snapshot,
    compute_currency_strength_matrix,
    evaluate_smt_bot_confirmation,
)


def _make_wave_candles(
    base: float,
    amp: float,
    swing1_mult: float,
    swing2_mult: float,
    n: int = 45,
) -> list[ForexCandle]:
    """
    Create a deterministic two-peak/two-trough candle series with peaks around bars 14 and 32
    and troughs around bars 8 and 24.
    """
    start = datetime(2026, 5, 6, 8, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    for i in range(n):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        # Two clear highs at i=14 and i=32, two lows at i=6 and i=23
        if i <= 14:
            val = base + amp * swing1_mult * math.sin((i / 14.0) * math.pi * 0.85)
        elif i <= 23:
            val = base + amp * swing1_mult * math.sin(((23 - i) / 9.0) * math.pi * 0.5) - amp * 0.4
        elif i <= 32:
            val = base + amp * swing2_mult * math.sin(((i - 23) / 9.0) * math.pi * 0.5)
        else:
            val = base + amp * swing2_mult * max(0.0, 1.0 - (i - 32) / 14.0)
        o = round(val - amp * 0.05, 5)
        c = round(val + amp * 0.05, 5)
        h = round(max(o, c) + amp * 0.08, 5)
        l = round(min(o, c) - amp * 0.08, 5)
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=140.0))
    return candles


def test_bearish_smt_eurusd_vs_gbpusd_and_schema_parity():
    # EUR/USD makes Higher High at bar 32 (swing2_mult=1.35 > 1.0),
    # while GBP/USD makes Lower High at bar 32 (swing2_mult=0.75 < 1.0) -> Classic BEARISH SMT!
    eur = _make_wave_candles(base=1.0800, amp=0.0040, swing1_mult=1.0, swing2_mult=1.35, n=42)
    gbp = _make_wave_candles(base=1.2600, amp=0.0050, swing1_mult=1.0, swing2_mult=0.72, n=42)

    snap = build_cross_pair_smt_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        primary_candles=eur,
        peer_candles=gbp,
        pivot_len=3,
    )
    assert snap["peer_symbol"] == "GBP/USD"
    assert snap["correlation_sign"] == 1
    assert any(l["kind"] == "BEARISH_SMT" for l in snap["smt_lines"])
    assert snap["summary"]["active_smt"] == "BEARISH_SMT"

    # Strict Pydantic schema validation
    validated = (
        ForexCrossPairSmtResponse.model_validate(snap)
        if hasattr(ForexCrossPairSmtResponse, "model_validate")
        else ForexCrossPairSmtResponse.parse_obj(snap)
    )
    assert validated.symbol == "EUR/USD"
    assert len(validated.currency_strength) == 8


def test_inverse_smt_usdchf_vs_eurusd():
    # USD/CHF makes Higher High at bar 32, while inverse peer EUR/USD ALSO rises (fails to make LL) -> Bearish SMT on USD/CHF!
    chf = _make_wave_candles(base=0.9000, amp=0.0040, swing1_mult=1.0, swing2_mult=1.35, n=42)
    eur = _make_wave_candles(base=1.0800, amp=0.0040, swing1_mult=0.8, swing2_mult=1.40, n=42)

    snap = build_cross_pair_smt_snapshot(
        broker="exness",
        symbol="USD/CHF",
        timeframe="15m",
        primary_candles=chf,
        peer_candles=eur,
        pivot_len=3,
    )
    assert snap["peer_symbol"] == "EUR/USD"
    assert snap["correlation_sign"] == -1
    assert any(l["kind"] == "BEARISH_SMT" for l in snap["smt_lines"])


def test_triangular_synthetic_fair_value_and_8_currency_matrix():
    # EUR/USD = 1.1000, GBP/USD = 1.2500 -> Synthetic EUR/GBP = 1.1000 / 1.2500 = 0.8800
    # Actual EUR/GBP spot = 0.8780 -> +20 pips undervalued -> UNDERVALUED_BUY!
    now = 1778060000.0
    ticks = {
        "EUR/USD": ForexTick("EUR/USD", "exness", 1.0999, 1.1001, 1.1000, 2.0, now),
        "GBP/USD": ForexTick("GBP/USD", "exness", 1.2499, 1.2501, 1.2500, 2.0, now),
        "EUR/GBP": ForexTick("EUR/GBP", "exness", 0.8779, 0.8781, 0.8780, 2.0, now),
    }
    eur_gbp_bars = _make_wave_candles(base=0.8780, amp=0.0015, swing1_mult=1.0, swing2_mult=1.0, n=40)
    eur_usd_bars = _make_wave_candles(base=1.1000, amp=0.0020, swing1_mult=1.0, swing2_mult=1.0, n=40)

    snap = build_cross_pair_smt_snapshot(
        broker="exness",
        symbol="EUR/GBP",
        timeframe="15m",
        primary_candles=eur_gbp_bars,
        peer_candles=eur_usd_bars,
        live_ticks=ticks,
    )
    fv = snap["synthetic_fv"]
    assert fv["available"] is True
    assert abs(fv["synthetic_price"] - 0.8800) < 0.0002
    assert fv["dislocation_pips"] > 15.0
    assert fv["signal"] == "UNDERVALUED_BUY"

    # 8-Currency Strength Matrix: Strong GBP, Weak JPY
    matrix = compute_currency_strength_matrix(
        {
            "GBP/USD": 85.0,
            "GBP/JPY": 140.0,
            "EUR/GBP": -55.0,
            "USD/JPY": 60.0,
            "EUR/JPY": 80.0,
            "AUD/JPY": 70.0,
            "USD/CHF": 10.0,
            "USD/CAD": 5.0,
            "NZD/USD": -10.0,
        }
    )
    assert len(matrix) == 8
    assert matrix[0]["currency"] == "GBP"
    assert matrix[-1]["currency"] == "JPY"
    assert matrix[0]["score"] > 75.0
    assert matrix[-1]["score"] < 25.0


def test_smt_bot_confirmation_gate_modes():
    # Bearish SMT on EUR/USD vs GBP/USD -> balanced blocks BUY, allows SELL; smt_strict allows SELL & blocks BUY
    eur = _make_wave_candles(base=1.0800, amp=0.0040, swing1_mult=1.0, swing2_mult=1.35, n=42)
    gbp = _make_wave_candles(base=1.2600, amp=0.0050, swing1_mult=1.0, swing2_mult=0.72, n=42)

    ok_buy, reason_buy, _ = evaluate_smt_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        primary_candles=eur,
        peer_candles=gbp,
        mode="balanced",
    )
    assert ok_buy is False
    assert "BEARISH SMT" in reason_buy

    ok_sell_strict, _, _ = evaluate_smt_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        primary_candles=eur,
        peer_candles=gbp,
        mode="smt_strict",
    )
    assert ok_sell_strict is True

    # Strength Align mode: strong EUR vs weak USD -> allows EUR/USD BUY, blocks SELL
    start = datetime(2026, 5, 6, 8, 0, tzinfo=timezone.utc)
    strong_eur_bars = [
        ForexCandle(
            time=int((start + timedelta(minutes=15 * i)).timestamp()),
            open=round(1.0800 + i * 0.0005, 5),
            high=round(1.0806 + i * 0.0005, 5),
            low=round(1.0798 + i * 0.0005, 5),
            close=round(1.0805 + i * 0.0005, 5),
            volume=120.0,
        )
        for i in range(30)
    ]
    strong_gbp_bars = [
        ForexCandle(
            time=int((start + timedelta(minutes=15 * i)).timestamp()),
            open=round(1.2600 + i * 0.0004, 5),
            high=round(1.2605 + i * 0.0004, 5),
            low=round(1.2598 + i * 0.0004, 5),
            close=round(1.2604 + i * 0.0004, 5),
            volume=120.0,
        )
        for i in range(30)
    ]
    ok_sa_buy, _, _ = evaluate_smt_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        primary_candles=strong_eur_bars,
        peer_candles=strong_gbp_bars,
        candles_by_symbol={"EUR/USD": strong_eur_bars, "GBP/USD": strong_gbp_bars},
        mode="strength_align",
    )
    assert ok_sa_buy is True

    ok_sa_sell, reason_sa_sell, _ = evaluate_smt_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        primary_candles=strong_eur_bars,
        peer_candles=strong_gbp_bars,
        candles_by_symbol={"EUR/USD": strong_eur_bars, "GBP/USD": strong_gbp_bars},
        mode="strength_align",
    )
    assert ok_sa_sell is False
    assert "Currency Strength Gate" in reason_sa_sell


def test_bullish_smt_xauusd_vs_xagusd_and_ratio_fv():
    """Deep-audit test: Bullish Low SMT on XAU/USD (LL) vs XAG/USD (HL) + Metals ratio Fair-Value."""
    start = datetime(2026, 5, 6, 8, 0, tzinfo=timezone.utc)
    xau: list[ForexCandle] = []
    xag: list[ForexCandle] = []
    for i in range(42):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        # Two clear swing lows at i=12 and i=30: XAU makes LL (2320 -> 2305), XAG holds HL (27.4 -> 27.7)
        if i <= 12:
            p_au = 2350.0 - 30.0 * math.sin((i / 12.0) * math.pi * 0.5)
            p_ag = 28.0 - 0.60 * math.sin((i / 12.0) * math.pi * 0.5)
        elif i <= 21:
            p_au = 2320.0 + 25.0 * math.sin(((i - 12) / 9.0) * math.pi * 0.5)
            p_ag = 27.4 + 0.50 * math.sin(((i - 12) / 9.0) * math.pi * 0.5)
        elif i <= 30:
            p_au = 2345.0 - 40.0 * math.sin(((i - 21) / 9.0) * math.pi * 0.5)
            p_ag = 27.9 - 0.20 * math.sin(((i - 21) / 9.0) * math.pi * 0.5)
        else:
            p_au = 2305.0 + (i - 30) * 1.5
            p_ag = 27.7 + (i - 30) * 0.03
        xau.append(ForexCandle(time=ts, open=round(p_au + 0.4, 2), high=round(p_au + 1.2, 2), low=round(p_au - 1.2, 2), close=round(p_au, 2), volume=200.0))
        xag.append(ForexCandle(time=ts, open=round(p_ag + 0.01, 3), high=round(p_ag + 0.04, 3), low=round(p_ag - 0.04, 3), close=round(p_ag, 3), volume=200.0))

    snap = build_cross_pair_smt_snapshot(
        broker="exness",
        symbol="XAU/USD",
        timeframe="15m",
        primary_candles=xau,
        peer_candles=xag,
        pivot_len=3,
    )
    assert snap["peer_symbol"] == "XAG/USD"
    assert any(l["kind"] == "BULLISH_SMT" for l in snap["smt_lines"])
    assert snap["summary"]["active_smt"] == "BULLISH_SMT"
    assert snap["synthetic_fv"]["available"] is True
    assert "XAG/USD" in snap["synthetic_fv"]["formula"]

