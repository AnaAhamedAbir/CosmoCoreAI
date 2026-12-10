"""
Unit tests for Module #4: Spread-Toxicity, VPIN & LP Quote-Skew Radar ("Liquidity Vacuum")
and Toxic Flow Auto-Pause Bot Gate.
"""

from datetime import datetime, timedelta, timezone

from app.forex.schemas import ForexToxicityVpinResponse
from app.forex.services.base_broker import ForexCandle, ForexTick
from app.forex.services.quant.toxicity_vpin_engine import (
    ForexToxicityTickStore,
    build_toxicity_vpin_snapshot,
    evaluate_toxicity_bot_confirmation,
)


def _make_calm_candles(n: int = 80) -> list[ForexCandle]:
    start = datetime(2026, 5, 6, 8, 0, tzinfo=timezone.utc)  # London/NY session
    candles: list[ForexCandle] = []
    px = 1.0850
    for i in range(n):
        ts = int((start + timedelta(minutes=15 * i)).timestamp())
        drift = 0.00015 if (i % 2 == 0) else -0.00012
        o = px
        c = round(o + drift, 5)
        h = round(max(o, c) + 0.00025, 5)
        l = round(min(o, c) - 0.00025, 5)
        px = c
        candles.append(ForexCandle(time=ts, open=o, high=h, low=l, close=c, volume=180.0))
    return candles


def _make_shock_candles() -> list[ForexCandle]:
    candles = _make_calm_candles(60)
    # Inject a massive illiquidity news shock cluster at bars 52-55
    for idx in range(52, 56):
        c = candles[idx]
        c.high = round(c.open + 0.0065, 5)
        c.close = round(c.open + 0.0055, 5)
        c.low = round(c.open - 0.0004, 5)
        c.volume = 12.0  # Thin liquidity vacuum
    return candles


def test_spread_zscore_and_liquidity_vacuum_detection():
    store = ForexToxicityTickStore()
    candles = _make_calm_candles(60)
    base_ts = float(candles[-1].time)

    # Seed 60 calm London ticks around 0.8 pips spread
    px = 1.0850
    for i in range(60):
        px += 0.00002 if (i % 2 == 0) else -0.00002
        bid = round(px, 5)
        ask = round(bid + 0.00008, 5)
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=bid,
                ask=ask,
                mid=(bid + ask) / 2.0,
                spread_pips=0.8,
                timestamp=base_ts + i * 2.0,
            ),
        )

    calm_snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=store,
    )
    assert calm_snap["data_source"] == "live_ticks"
    assert calm_snap["summary"]["toxicity_regime"] == "CLEAN"
    assert abs(calm_snap["summary"]["spread_zscore"]) < 1.0
    assert calm_snap["summary"]["vpin_pct"] < 20.0

    # Inject a sudden LP liquidity vacuum spread blowout to 4.2 pips
    store.ingest_tick(
        "exness",
        ForexTick(
            symbol="EUR/USD",
            broker="exness",
            bid=1.08460,
            ask=1.08502,
            mid=1.08481,
            spread_pips=4.2,
            timestamp=base_ts + 130.0,
        ),
    )

    vac_snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=store,
    )
    assert vac_snap["summary"]["spread_zscore"] >= 3.0
    assert vac_snap["summary"]["toxicity_regime"] == "LIQUIDITY_VACUUM"
    assert vac_snap["summary"]["toxicity_score"] >= 75.0
    assert len(vac_snap["vacuum_zones"]) >= 1


def test_50_tick_vpin_and_quote_skew_bid_vs_ask_led():
    store = ForexToxicityTickStore()
    candles = _make_calm_candles(50)
    base_ts = float(candles[-1].time)

    # 120 ticks of aggressive one-sided buying where Bid consistently leads upward
    # (2 of every 3 ticks Bid steps up while Ask pauses, then Ask catches up on the 3rd tick)
    bid = 1.08500
    ask = 1.08514
    for i in range(120):
        if i % 3 != 2:
            bid = round(bid + 0.00003, 5)
        else:
            ask = round(ask + 0.00006, 5)
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=bid,
                ask=ask,
                mid=(bid + ask) / 2.0,
                spread_pips=round((ask - bid) / 0.0001, 2),
                timestamp=base_ts + i * 1.5,
            ),
        )

    snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=store,
    )
    s = snap["summary"]
    assert s["vpin_buckets_completed"] == 2
    assert s["vpin_pct"] >= 90.0
    assert s["signed_ofi_pct"] >= 90.0
    assert s["quote_skew_score"] > 0.20
    assert s["bid_lead_pct"] > s["ask_lead_pct"]
    assert s["skew_label"] == "BID_LED_BULL"

    # Now test Ask-led bearish leaning on a separate symbol (GBP/USD)
    # (2 of every 3 ticks Ask leans down while Bid pauses, then Bid drops on the 3rd tick)
    bid2 = 1.27000
    ask2 = 1.27014
    for i in range(110):
        if i % 3 != 2:
            ask2 = round(ask2 - 0.00003, 5)
        else:
            bid2 = round(bid2 - 0.00006, 5)
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="GBP/USD",
                broker="exness",
                bid=bid2,
                ask=ask2,
                mid=(bid2 + ask2) / 2.0,
                spread_pips=round((ask2 - bid2) / 0.0001, 2),
                timestamp=base_ts + i * 1.5,
            ),
        )
    snap2 = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="GBP/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=store,
    )
    s2 = snap2["summary"]
    assert s2["vpin_pct"] >= 90.0
    assert s2["signed_ofi_pct"] <= -90.0
    assert s2["quote_skew_score"] < -0.20
    assert s2["ask_lead_pct"] > s2["bid_lead_pct"]
    assert s2["skew_label"] == "ASK_LED_BEAR"


def test_cold_start_candle_proxy_and_vacuum_zones():
    empty_store = ForexToxicityTickStore()
    candles = _make_shock_candles()
    snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=empty_store,
    )
    assert snap["data_source"] == "candle_proxy"
    assert len(snap["bars"]) == len(candles)
    assert len(snap["vacuum_zones"]) >= 1

    # Verify strict 1-to-1 Pydantic schema conformance
    validated = (
        ForexToxicityVpinResponse.model_validate(snap)
        if hasattr(ForexToxicityVpinResponse, "model_validate")
        else ForexToxicityVpinResponse.parse_obj(snap)
    )
    assert validated.symbol == "EUR/USD"
    assert validated.summary.vacuum_zones_count == len(validated.vacuum_zones)


def test_toxicity_bot_gate_modes():
    candles = _make_calm_candles(60)
    base_ts = float(candles[-1].time)

    # 1. Clean liquidity -> allowed in all modes
    clean_store = ForexToxicityTickStore()
    px = 1.0850
    for i in range(60):
        px += 0.00002 if (i % 2 == 0) else -0.00002
        clean_store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00008, 5),
                mid=round(px + 0.00004, 5),
                spread_pips=0.8,
                timestamp=base_ts + i,
            ),
        )
    ok_clean, _, _ = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="strict",
        live_store=clean_store,
    )
    assert ok_clean is True

    # 2. Toxic sell flow (VPIN ~76%, OFI negative) -> balanced blocks BUY (adverse), allows SELL; strict blocks both
    toxic_store = ForexToxicityTickStore()
    px = 1.0900
    for i in range(60):
        # 53 sells, 7 buys -> ~76% VPIN, strong negative OFI
        delta = -0.00003 if (i % 9 != 0) else 0.00002
        px += delta
        toxic_store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00009, 5),
                mid=round(px + 0.000045, 5),
                spread_pips=0.9,
                timestamp=base_ts + i,
            ),
        )

    ok_bal_buy, reason_bal_buy, _ = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="balanced",
        max_vpin_pct=70.0,
        live_store=toxic_store,
    )
    assert ok_bal_buy is False
    assert "Toxicity Gate" in reason_bal_buy

    ok_strict_sell, _, _ = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        candles=candles,
        mode="strict",
        max_vpin_pct=70.0,
        live_store=toxic_store,
    )
    assert ok_strict_sell is False

    # 3. Liquidity Vacuum spread spike -> blocks even vacuum_only mode
    toxic_store.ingest_tick(
        "exness",
        ForexTick(
            symbol="EUR/USD",
            broker="exness",
            bid=1.08800,
            ask=1.08845,
            mid=1.088225,
            spread_pips=4.5,
            timestamp=base_ts + 70.0,
        ),
    )
    ok_vac, reason_vac, _ = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="sell",
        candles=candles,
        mode="vacuum_only",
        live_store=toxic_store,
    )
    assert ok_vac is False
    assert "LIQUIDITY VACUUM" in reason_vac


def test_sustained_vacuum_median_mad_does_not_self_mask():
    """
    Deep-audit regression test: 25 consecutive crisis spread ticks (4.5 pips) must NOT
    pull the session baseline upward and mask an ongoing Liquidity Vacuum.
    """
    store = ForexToxicityTickStore()
    candles = _make_calm_candles(60)
    base_ts = float(candles[-1].time)

    px = 1.0850
    for i in range(80):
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
                timestamp=base_ts + i,
            ),
        )

    # Sustained 25-tick spread blowout at 4.5 pips
    for j in range(25):
        px -= 0.00003
        store.ingest_tick(
            "exness",
            ForexTick(
                symbol="EUR/USD",
                broker="exness",
                bid=round(px, 5),
                ask=round(px + 0.00045, 5),
                mid=round(px + 0.000225, 5),
                spread_pips=4.5,
                timestamp=base_ts + 90 + j,
            ),
        )

    snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        bucket_size=50,
        live_store=store,
    )
    assert snap["summary"]["session_baseline_spread_pips"] < 1.2
    assert snap["summary"]["spread_zscore"] >= 3.0
    assert snap["summary"]["toxicity_regime"] == "LIQUIDITY_VACUUM"


def test_live_tick_syncs_active_bar_and_redis_worker_bridge():
    """
    Deep-audit regression test:
    1. A live_tick spread blowout with empty store must sync BOTH summary AND bars[-1] + vacuum_zones.
    2. Cross-process Redis L1 telemetry must drive Celery worker bot gate when local store is empty,
       and fall back safely when telemetry is stale (>45s).
    """
    import time

    empty_store = ForexToxicityTickStore()
    candles = _make_calm_candles(60)
    last_bar_ts = float(candles[-1].time) + 30.0
    spike_tick = ForexTick(
        symbol="EUR/USD",
        broker="exness",
        bid=1.08500,
        ask=1.08550,
        mid=1.08525,
        spread_pips=5.0,
        timestamp=last_bar_ts,
    )
    snap = build_toxicity_vpin_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        live_store=empty_store,
        live_tick=spike_tick,
    )
    assert snap["summary"]["toxicity_regime"] == "LIQUIDITY_VACUUM"
    assert snap["bars"][-1]["regime"] == "LIQUIDITY_VACUUM"
    assert snap["bars"][-1]["is_live"] is True
    assert any(z["end_time"] == candles[-1].time and z["severity"] == "VACUUM" for z in snap["vacuum_zones"])

    # Cross-process Redis bridge (fresh telemetry blocks even when local store is empty)
    fresh_redis = {
        "broker": "exness",
        "symbol": "EUR/USD",
        "updated_at": time.time(),
        "live_ticks_sampled": 120,
        "vpin_buckets_completed": 2,
        "toxicity_score": 82.0,
        "toxicity_regime": "LIQUIDITY_VACUUM",
        "vpin_pct": 78.0,
        "signed_ofi_pct": -65.0,
        "spread_pips": 4.2,
        "session_baseline_spread_pips": 0.8,
        "spread_zscore": 4.5,
        "session": "LONDON",
        "quote_skew_score": -0.62,
        "skew_label": "ASK_LED_BEAR",
        "bid_lead_pct": 28.0,
        "ask_lead_pct": 72.0,
        "widening_bias": "ASK_FADE",
    }
    ok_redis, reason_redis, meta_redis = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="balanced",
        live_store=empty_store,
        redis_telemetry=fresh_redis,
    )
    assert ok_redis is False
    assert meta_redis["data_source"] == "redis_live_l1"
    assert "LIQUIDITY VACUUM" in reason_redis

    # Stale Redis telemetry (>45s) is ignored cleanly
    stale_redis = {**fresh_redis, "updated_at": time.time() - 120.0}
    ok_stale, _, meta_stale = evaluate_toxicity_bot_confirmation(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        signal="buy",
        candles=candles,
        mode="balanced",
        live_store=empty_store,
        redis_telemetry=stale_redis,
    )
    assert ok_stale is True
    assert meta_stale["data_source"] == "candle_proxy"

