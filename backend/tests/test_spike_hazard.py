"""Unit tests for Spike Hazard, No-Trade Danger Zone, News Attribution & WallHunter Bot Veto."""

from datetime import datetime, timezone
from app.services.spike_hazard_service import compute_spike_hazard
from app.strategies.helpers.trading_zone_tracker import TradingZoneTracker


def _make_range_klines(n: int = 80, low: float = 100.0, high: float = 102.0, step_sec: int = 900, base_ts: int = 1700000000):
    klines = []
    for i in range(n):
        mid = (low + high) * 0.5
        o = mid - 0.3 if i % 2 == 0 else mid + 0.3
        c = mid + 0.3 if i % 2 == 0 else mid - 0.3
        klines.append(
            {
                "time": base_ts + i * step_sec,
                "open": o,
                "high": high,
                "low": low,
                "close": c,
                "volume": 1000.0,
            }
        )
    return klines


def test_air_pocket_and_cascade_danger_zones():
    candles = _make_range_klines(80, 100.0, 102.0)
    # Build orderbook with dense bids, and a thin air-pocket in asks right above 102.2
    bids = [[101.8 - i * 0.1, 500.0] for i in range(25)]
    asks = [
        [102.1, 2.0],
        [102.3, 2.0],
        [102.6, 2.0],
        [102.9, 2.0],
        [103.3, 2.0],
        [103.7, 2.0],
        [104.2, 600.0],
        [104.4, 650.0],
        [104.6, 700.0],
        [104.8, 700.0],
    ]
    sl_cluster_map = {
        "above_clusters": [{"price": 102.6, "estimated_usd": 2_500_000.0}],
        "below_clusters": [],
    }
    res = compute_spike_hazard(
        candles=candles,
        current_price=102.0,
        atr=1.2,
        squeeze_score=78,
        is_squeezing=True,
        orderbook={"bids": bids, "asks": asks},
        sl_cluster_map=sl_cluster_map,
        live_force={
            "source_status": "LIVE",
            "is_conflict": False,
            "psychology": {
                "wall_action": "ASK_PULLING",
                "tape_speed_ratio": 2.6,
                "whale_buy_usd": 240_000.0,
                "whale_sell_usd": 20_000.0,
                "whale_bias": 0.85,
                "psychology_state": "IGNITION_BULL",
            },
        },
        now_ms=1700072000 * 1000,
    )
    assert res["active"] is True
    assert res["hazard_level"] == "NO_TRADE"
    assert res["should_veto"] is True
    assert res["hazard_score"] >= 70
    kinds = {dz["kind"] for dz in res["danger_zones"]}
    assert "AIR_POCKET" in kinds or "CASCADE_MAGNET" in kinds
    assert len(res["reasons"]) >= 2


def test_flash_shock_freeze_and_macro_blackout():
    candles = _make_range_klines(80, 100.0, 102.0)
    # Inject sudden 4x ATR live flash pump on last bar
    last = dict(candles[-1])
    last["open"] = 101.0
    last["high"] = 108.5
    last["low"] = 100.8
    last["close"] = 108.2
    candles[-1] = last

    now_sec = int(last["time"]) + 120
    macro_events = [
        {
            "event": "US CPI YoY",
            "impact": "High",
            "timestamp": now_sec + 300,  # 5 minutes ahead -> Macro Blackout
            "forecast": "2.9%",
            "previous": "2.8%",
        }
    ]
    res = compute_spike_hazard(
        candles=candles,
        current_price=108.2,
        atr=1.5,
        macro_events=macro_events,
        now_ms=now_sec * 1000,
    )
    assert res["flash_shock_active"] is True
    assert res["flash_shock_direction"] == "UP"
    assert res["macro_blackout_active"] is True
    assert res["hazard_level"] == "NO_TRADE"
    assert res["should_veto"] is True
    assert res["hazard_score"] >= 90


def test_exness_style_news_and_macro_candle_attribution():
    base_ts = 1700000000
    candles = _make_range_klines(60, 100.0, 102.0, step_sec=900, base_ts=base_ts)

    # Spike candle #1 at idx 40 -> matches Macro Event
    c40 = dict(candles[40])
    c40["open"] = 101.0
    c40["high"] = 107.0
    c40["low"] = 100.8
    c40["close"] = 106.5
    c40["volume"] = 5000.0
    candles[40] = c40

    # Dump candle #2 at idx 50 -> matches Crypto News headline
    c50 = dict(candles[50])
    c50["open"] = 102.0
    c50["high"] = 102.2
    c50["low"] = 95.0
    c50["close"] = 95.4
    c50["volume"] = 6000.0
    candles[50] = c50

    macro_events = [
        {
            "event": "US FOMC Rate Decision",
            "impact": "High",
            "timestamp": c40["time"] + 120,
            "actual": "5.25%",
            "forecast": "5.25%",
            "source": "Economic Calendar",
        }
    ]
    news_items = [
        {
            "title": "Major exchange announces unexpected regulatory halt",
            "source": "CoinTelegraph",
            "sentiment": "Negative",
            "timestamp": c50["time"] + 180,
            "url": "https://example.com/news",
        }
    ]
    res = compute_spike_hazard(
        candles=candles,
        current_price=101.5,
        atr=1.4,
        macro_events=macro_events,
        news_items=news_items,
        now_ms=(candles[-1]["time"] + 60) * 1000,
    )
    markers = res["news_spike_markers"]
    assert len(markers) >= 2
    by_time = {m["candle_time"]: m for m in markers}
    assert by_time[c40["time"]]["category"] == "MACRO"
    assert "FOMC" in by_time[c40["time"]]["title"]
    assert by_time[c50["time"]]["category"] == "NEWS"
    assert by_time[c50["time"]]["direction"] == "DUMP"


def test_trading_zone_tracker_spike_veto_blocks_breakout():
    base = _make_range_klines(80, 100.0, 102.0)
    tracker = TradingZoneTracker(
        timeframe="15m",
        lookback=60,
        min_confidence=40,
        confirm_on_close=False,
        use_live_force=False,
        use_sl_clusters=False,
        use_footprint_confirm=False,
        enable_spike_veto=True,
        spike_veto_threshold=70,
    )
    # First boot baseline
    tracker.update(base)

    # Now append a huge sudden flash breakout candle (>= 3x ATR) that triggers BREAKOUT_CONFIRMED AND flash shock
    spike_bar = {
        "time": base[-1]["time"] + 900,
        "open": 101.8,
        "high": 112.0,
        "low": 101.5,
        "close": 111.5,
        "volume": 9000.0,
    }
    sig = tracker.evaluate_signal(base + [spike_bar], now_ts=float(spike_bar["time"] + 60))
    vetoed, reason = tracker.is_spike_veto_active(side="buy", price=111.5)
    assert vetoed is True
    assert "FLASH SPIKE" in reason or "SPIKE" in reason
    assert sig is None
