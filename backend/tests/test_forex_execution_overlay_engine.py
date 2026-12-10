"""
Unit tests for Module #2: Exness HMR, Macro News Shock & Rollover/Swap Overlay Engine.
"""

from datetime import datetime, timedelta, timezone

from app.forex.services.base_broker import ForexCandle, ForexInstrumentSpec, HmrPeriodInfo
from app.forex.services.quant.execution_guard_overlay_engine import build_execution_overlay_snapshot


def _make_sample_candles(now: datetime) -> list[ForexCandle]:
    start = now - timedelta(hours=36)
    out: list[ForexCandle] = []
    px = 2650.0
    for i in range(145):  # 36h of 15m XAU/USD candles
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        o = px
        # Put a volatility shock 4 hours before `now`
        is_shock = i == 128
        h = o + (14.5 if is_shock else 2.2)
        l = o - (9.5 if is_shock else 2.0)
        c = o + (3.0 if is_shock else (0.4 if i % 2 == 0 else -0.3))
        px = c
        out.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=300.0))
    return out


def test_execution_overlay_hmr_news_rollover_and_swap():
    # Wednesday 14:00 UTC -> Triple swap day!
    now = datetime(2026, 5, 6, 14, 0, tzinfo=timezone.utc)
    candles = _make_sample_candles(now)

    hmr_periods = [
        HmrPeriodInfo(
            period_id="hmr-cpi",
            event_type="regular",
            instruments=["XAUUSD", "EURUSD"],
            leverage="200",
            start_time=(now - timedelta(minutes=5)).strftime("%Y-%m-%d %H:%M:%S"),
            end_time=(now + timedelta(minutes=25)).strftime("%Y-%m-%d %H:%M:%S"),
        ),
        HmrPeriodInfo(
            period_id="hmr-wknd",
            event_type="periodic",
            instruments=["XAUUSD"],
            leverage="200",
            start_time="Fri, 18:00:00",
            end_time="Mon, 00:00:00",
        ),
    ]

    news_events = [
        {
            "id": 10,
            "title": "US Core CPI (m/m)",
            "currency": "USD",
            "impact": "High",
            "timestamp": (now + timedelta(minutes=20)).isoformat(),
            "forecast": "0.3%",
            "previous": "0.3%",
        },
        {
            "id": 11,
            "title": "US ADP Employment",
            "currency": "USD",
            "impact": "High",
            "timestamp": (now - timedelta(hours=4)).isoformat(),
            "forecast": "150K",
            "previous": "140K",
        },
        {
            "id": 12,
            "title": "JPY Consumer Confidence",
            "currency": "JPY",
            "impact": "High",
            "timestamp": (now + timedelta(minutes=10)).isoformat(),
            "forecast": "36",
            "previous": "35",
        },
    ]

    spec = ForexInstrumentSpec(
        symbol="XAU/USD",
        broker_symbol="XAUUSD",
        base_currency="XAU",
        quote_currency="USD",
        point_digits=2,
        pip_size=0.1,
        contract_size=100.0,
        swap_long=-28.5,
        swap_short=12.0,
    )

    snap = build_execution_overlay_snapshot(
        broker="exness",
        symbol="XAU/USD",
        timeframe="15m",
        candles=candles,
        hmr_periods=hmr_periods,
        news_events=news_events,
        instrument_spec=spec,
        live_spread_pips=1.8,
        now_utc=now,
    )

    # Regular active HMR must be detected and raise risk_level to DANGER
    assert snap["summary"]["risk_level"] == "DANGER"
    assert snap["summary"]["active_hmr_leverage"] == "200"
    assert snap["summary"]["is_triple_swap_today"] is True

    # Exact swap USD/lot: -28.5 * 0.01 * 100 = -28.50 USD, +12.0 * 0.01 * 100 = +12.00 USD
    assert snap["summary"]["swap_long_usd_per_lot"] == -28.5
    assert snap["summary"]["swap_short_usd_per_lot"] == 12.0

    # JPY news filtered out for XAU/USD; 2 USD news events kept
    assert len(snap["news_markers"]) == 2
    past_adp = next(m for m in snap["news_markers"] if m["id"] == "news:11")
    assert past_adp["realized_shock_pips"] is not None
    assert past_adp["realized_shock_pips"] > 100.0  # 24 USD range = 240 pips on XAU/USD

    # Wednesday rollover should carry is_triple_swap=True
    assert any(r["is_triple_swap"] for r in snap["rollover_markers"])


def test_execution_overlay_safe_state_when_clear():
    # Tuesday 10:00 UTC, no HMR, no high news
    now = datetime(2026, 5, 5, 10, 0, tzinfo=timezone.utc)
    candles = _make_sample_candles(now)

    snap = build_execution_overlay_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        hmr_periods=[],
        news_events=[],
        instrument_spec=None,
        now_utc=now,
    )
    assert snap["summary"]["risk_level"] == "SAFE"
    assert snap["summary"]["is_triple_swap_today"] is False
    assert snap["summary"]["is_rollover_active"] is False


def test_cross_jpy_swap_conversion_accuracy():
    now = datetime(2026, 5, 5, 10, 0, tzinfo=timezone.utc)
    candles = _make_sample_candles(now)
    spec = ForexInstrumentSpec(
        symbol="EUR/JPY",
        broker_symbol="EURJPY",
        base_currency="EUR",
        quote_currency="JPY",
        point_digits=3,
        pip_size=0.01,
        contract_size=100000.0,
        swap_long=-10.0,
        swap_short=4.0,
    )
    # -10 pts * 0.001 * 100000 = -1000 JPY; at USD/JPY = 155 -> quote_usd_rate = 1/155 -> -$6.45 USD
    snap = build_execution_overlay_snapshot(
        broker="exness",
        symbol="EUR/JPY",
        timeframe="15m",
        candles=candles,
        instrument_spec=spec,
        quote_usd_rate=1.0 / 155.0,
        now_utc=now,
    )
    assert abs(snap["summary"]["swap_long_usd_per_lot"] - (-6.45)) < 0.05
    assert abs(snap["summary"]["swap_short_usd_per_lot"] - 2.58) < 0.05
