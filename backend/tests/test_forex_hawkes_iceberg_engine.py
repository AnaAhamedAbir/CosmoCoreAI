"""
Unit tests for Module #5: Hawkes Tick-Intensity & Hidden Iceberg Detector (Kyle's Lambda Proxy)
and Automated Hawkes/Iceberg Bot Confirmation Gate.
"""

import time
from datetime import datetime, timedelta, timezone

from app.forex.schemas import ForexHawkesIcebergResponse
from app.forex.services.base_broker import ForexCandle, ForexTick
from app.forex.services.quant.hawkes_iceberg_engine import (
    ForexHawkesTickStore,
    build_hawkes_iceberg_snapshot,
    evaluate_hawkes_bot_confirmation,
)


def _make_base_candles(n: int = 70) -> list[ForexCandle]:
    start = datetime(2026, 5, 6, 8, 0, tzinfo=timezone.utc)
    candles: list[ForexCandle] = []
    px = 1.0850
    for i in range(n):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        drift = 0.00018 if (i % 2 == 0) else -0.00015
        o = px
        c = round(o + drift, 5)
        h = round(max(o, c) + 0.00022, 5)
        l = round(min(o, c) - 0.00022, 5)
        px = c
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=150.0))
    return candles


def test_hawkes_algo_burst_detection_on_live_ticks():
    store = ForexHawkesTickStore()
    candles = _make_base_candles(60)
    base_ts = float(candles[-1].time)

    # 1. Seed 50 calm ticks arriving every 2.0 seconds (baseline rate ~0.5 ticks/s)
    px = 1.08500
    t = base_ts
    for i in range(50):
        t += 2.0
        px += 0.00002 if (i % 2 == 0) else -0.00002
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00008, 5),
                mid=round(px + 0.00004, 5),
                spread_pips=0.8,
                timestamp=t,
            ),
        )

    calm_snap = build_hawkes_iceberg_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        sensitivity="balanced",
        live_store=store,
    )
    assert calm_snap["data_source"] == "live_ticks"
    assert calm_snap["summary"]["state"] == "CALM"
    assert calm_snap["summary"]["burst_ratio"] < 1.8

    # 2. Fire an HFT Algo Buy Sweep: 25 rapid ticks every 0.12 seconds stepping cleanly upward
    for i in range(25):
        t += 0.12
        px += 0.00008
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00008, 5),
                mid=round(px + 0.00004, 5),
                spread_pips=0.8,
                timestamp=t,
            ),
        )

    burst_snap = build_hawkes_iceberg_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        sensitivity="balanced",
        live_store=store,
    )
    s = burst_snap["summary"]
    assert s["burst_ratio"] >= 2.2
    assert s["efficiency_ratio"] >= 0.85
    assert s["state"] == "ALGO_BURST"
    assert s["active_event"] == "ALGO_BURST_BUY"
    assert burst_snap["bars"][-1]["event_type"] == "ALGO_BURST_BUY"


def test_hidden_iceberg_absorption_wall_detection():
    store = ForexHawkesTickStore()
    candles = _make_base_candles(60)
    base_ts = float(candles[-1].time)

    # Calm baseline (2s inter-arrival)
    px = 1.27000
    t = base_ts
    for i in range(50):
        t += 2.0
        px += 0.00004 if (i % 2 == 0) else -0.00004
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="GBP/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00009, 5),
                mid=round(px + 0.000045, 5),
                spread_pips=0.9,
                timestamp=t,
            ),
        )

    # Intense rapid arrival burst (0.10s dt) hammering a hidden ASK wall at 1.27020 with near-zero net progress
    wall = 1.27020
    for i in range(26):
        t += 0.10
        # Aggressive buyers keep lifting toward wall, passive iceberg absorbs & knocks back 0.2 pip
        px = wall if (i % 2 == 0) else (wall - 0.00003)
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="GBP/USD",
                broker="exness",
                bid=round(px - 0.00004, 5),
                ask=round(px + 0.00005, 5),
                mid=round(px, 5),
                spread_pips=0.9,
                timestamp=t,
            ),
        )

    snap = build_hawkes_iceberg_snapshot(
        broker="exness",
        symbol="GBP/USD",
        timeframe="15m",
        candles=candles,
        sensitivity="balanced",
        live_store=store,
    )
    s = snap["summary"]
    assert s["burst_ratio"] >= 2.2
    assert s["efficiency_ratio"] <= 0.30
    assert s["state"] == "ICEBERG_WALL"
    assert s["active_event"] in ("ICEBERG_ASK", "ICEBERG_BID")


def test_cold_start_candle_proxy_markers_and_schema_parity():
    empty_store = ForexHawkesTickStore()
    candles = _make_base_candles(65)

    # Inject a genuine breakout ALGO BURST bar at index 45 (4x volume + full directional body)
    b1 = candles[45]
    b1.open = 1.08600
    b1.low = 1.08595
    b1.close = 1.08920
    b1.high = 1.08930
    b1.volume = 680.0

    # Inject a hidden ICEBERG BID wall bar at index 55 (5x volume + huge lower wick + tiny body)
    b2 = candles[55]
    b2.open = 1.08700
    b2.close = 1.08710
    b2.high = 1.08725
    b2.low = 1.08420
    b2.volume = 780.0

    snap = build_hawkes_iceberg_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        sensitivity="balanced",
        live_store=empty_store,
    )
    assert snap["data_source"] == "candle_proxy"
    ev_types = {m["event_type"] for m in snap["markers"]}
    assert "ALGO_BURST_BUY" in ev_types
    assert "ICEBERG_BID" in ev_types

    # Strict 1-to-1 Pydantic schema validation
    validated = (
        ForexHawkesIcebergResponse.model_validate(snap)
        if hasattr(ForexHawkesIcebergResponse, "model_validate")
        else ForexHawkesIcebergResponse.parse_obj(snap)
    )
    assert validated.symbol == "EUR/USD"
    assert len(validated.bars) == len(candles)


def test_hawkes_bot_gate_modes_and_redis_bridge():
    empty_store = ForexHawkesTickStore()
    candles = _make_base_candles(60)

    # 1. Hidden ASK Iceberg wall via Redis bridge -> blocks BUY in all modes, allows SELL in balanced
    redis_iceberg_ask = {
        "broker": "exness",
        "symbol": "EUR/USD",
        "updated_at": time.time(),
        "live_ticks_sampled": 100,
        "state": "ICEBERG_WALL",
        "hawkes_lambda": 4.2,
        "baseline_rate": 0.9,
        "burst_ratio": 3.4,
        "efficiency_ratio": 0.18,
        "kyle_lambda_pips_per_tick": 0.01,
        "kyle_lambda_ratio": 0.30,
        "directional_bias": "NEUTRAL",
        "active_event": "ICEBERG_ASK",
        "recommended_action": "HIDDEN ASK WALL · AVOID BUYING",
    }
    ok_buy, reason_buy, meta_buy = evaluate_hawkes_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="iceberg_guard",
        live_store=empty_store,
        redis_telemetry=redis_iceberg_ask,
    )
    assert ok_buy is False
    assert meta_buy["data_source"] == "redis_live_l1"
    assert "Hidden ASK Wall" in reason_buy

    ok_sell, _, _ = evaluate_hawkes_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        candles=candles,
        mode="balanced",
        live_store=empty_store,
        redis_telemetry=redis_iceberg_ask,
    )
    assert ok_sell is True

    # 2. Bullish ALGO BURST -> burst_confirm allows BUY and blocks SELL
    redis_burst_buy = {
        **redis_iceberg_ask,
        "state": "ALGO_BURST",
        "efficiency_ratio": 0.82,
        "kyle_lambda_ratio": 1.75,
        "directional_bias": "BULLISH",
        "active_event": "ALGO_BURST_BUY",
    }
    ok_bc_buy, _, _ = evaluate_hawkes_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="burst_confirm",
        live_store=empty_store,
        redis_telemetry=redis_burst_buy,
    )
    assert ok_bc_buy is True

    ok_bc_sell, reason_bc_sell, _ = evaluate_hawkes_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        candles=candles,
        mode="balanced",
        live_store=empty_store,
        redis_telemetry=redis_burst_buy,
    )
    assert ok_bc_sell is False
    assert "ALGO BURST BUY" in reason_bc_sell


def test_sub_candle_intra_bar_efficiency_enrichment():
    """Deep-audit test: cached 1m sub-candles refine intra-bar Efficiency Ratio & burstiness."""
    empty_store = ForexHawkesTickStore()
    candles = _make_base_candles(40)
    target = candles[-1]
    target.open = 1.08700
    target.close = 1.08710
    target.high = 1.08850
    target.low = 1.08550
    target.volume = 600.0

    # 15 oscillating 1m sub-candles inside the 15m bar (high total path, tiny net close -> low ER)
    sub_candles: list[ForexCandle] = []
    for k in range(15):
        s_ts = target.time + k * 60
        o = 1.08700 if (k % 2 == 0) else 1.08780
        c = 1.08780 if (k % 2 == 0) else 1.08700
        sub_candles.append(
            ForexCandle(time=s_ts, open=o, high=max(o, c) + 0.0001, low=min(o, c) - 0.0001, close=c, volume=40.0 + (120.0 if k == 7 else 0.0))
        )

    snap = build_hawkes_iceberg_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        sub_candles=sub_candles,
        sensitivity="balanced",
        live_store=empty_store,
    )
    assert snap["bars"][-1]["efficiency_ratio"] <= 0.15
    assert snap["bars"][-1]["burst_ratio"] >= 2.2

