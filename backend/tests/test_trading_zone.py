import math

from app.services.trading_zone_service import compute_trading_zone, evaluate_mtf_trading_zone
from app.strategies.helpers.trading_zone_tracker import TradingZoneTracker


def _make_range_klines(count: int, low: float = 100.0, high: float = 105.0, start_sec: int = 1700000000, step_sec: int = 900):
    mid = (low + high) / 2.0
    amp = (high - low) / 2.0
    rows = []
    for i in range(count):
        wave = math.sin(i * 0.65)
        prev_wave = math.sin((i - 1) * 0.65)
        o = mid + prev_wave * amp * 0.72
        c = mid + wave * amp * 0.78
        h = min(high + 0.12, max(o, c) + amp * 0.22)
        l = max(low - 0.12, min(o, c) - amp * 0.22)
        rows.append(
            {
                "time": start_sec + i * step_sec,
                "open": o,
                "high": h,
                "low": l,
                "close": c,
                "volume": 1000.0 + (i % 5) * 80.0,
            }
        )
    return rows


def test_consolidation_and_volume_profile():
    klines = _make_range_klines(60, 100.0, 106.0)
    klines[-1].update({"open": 102.8, "high": 103.5, "low": 102.4, "close": 103.1, "volume": 1050.0})
    res = compute_trading_zone(klines, lookback=80, sensitivity="balanced")
    assert res is not None
    assert res["state"] == "CONSOLIDATING"
    az = res["active_zone"]
    assert 104.5 <= az["top"] <= 106.5
    assert 99.5 <= az["bottom"] <= 101.5
    assert az["bottom"] <= az["poc"] <= az["top"]
    assert res["breakout_zone"]["trigger_price"] > az["top"]
    assert res["breakdown_zone"]["trigger_price"] < az["bottom"]
    assert res["breakout_targets"]["tp2"] > res["breakout_targets"]["tp1"] > res["breakout_zone"]["trigger_price"]


def test_coiling_squeeze_detection():
    wide = _make_range_klines(40, 95.0, 110.0, 1700000000)
    tight = _make_range_klines(24, 102.0, 103.2, 1700000000 + 40 * 900)
    tight[-1].update({"open": 102.55, "high": 102.75, "low": 102.45, "close": 102.62, "volume": 650.0})
    res = compute_trading_zone(wide + tight, lookback=80, sensitivity="tight", confirm_on_close=False)
    assert res is not None
    assert res["is_squeezing"] is True
    assert res["state"] == "COILING"
    assert res["squeeze_score"] >= 72


def test_confirmed_breakout_and_breakdown():
    base = _make_range_klines(55, 100.0, 105.0)
    last_t = base[-1]["time"]

    brk = base + [{"time": last_t + 900, "open": 104.2, "high": 107.6, "low": 104.0, "close": 107.3, "volume": 3400.0}]
    res_brk = compute_trading_zone(brk, lookback=80, confirm_on_close=False)
    assert res_brk is not None
    assert res_brk["state"] == "BREAKOUT_CONFIRMED"
    assert res_brk["confirmation_score"] >= 60

    bkd = base + [{"time": last_t + 900, "open": 100.8, "high": 101.0, "low": 97.2, "close": 97.5, "volume": 3500.0}]
    res_bkd = compute_trading_zone(bkd, lookback=80, confirm_on_close=False)
    assert res_bkd is not None
    assert res_bkd["state"] == "BREAKDOWN_CONFIRMED"
    assert res_bkd["confirmation_score"] >= 60


def test_fakeout_bull_and_bear_traps():
    base = _make_range_klines(55, 100.0, 105.0)
    last_t = base[-1]["time"]

    bull_trap = base + [{"time": last_t + 900, "open": 104.4, "high": 107.9, "low": 103.5, "close": 103.8, "volume": 2800.0}]
    res_bull = compute_trading_zone(bull_trap, lookback=80, confirm_on_close=False)
    assert res_bull is not None
    assert res_bull["state"] == "FAKEOUT_BULL_TRAP"
    assert res_bull["bias_pct"] <= 40

    bear_trap = base + [{"time": last_t + 900, "open": 100.6, "high": 101.4, "low": 97.1, "close": 101.2, "volume": 2900.0}]
    res_bear = compute_trading_zone(bear_trap, lookback=80, confirm_on_close=False)
    assert res_bear is not None
    assert res_bear["state"] == "FAKEOUT_BEAR_TRAP"
    assert res_bear["bias_pct"] >= 60


def test_l2_orderbook_boost_and_mtf_and_historical():
    h1 = _make_range_klines(40, 88.0, 93.0, 1700000000)
    h2 = _make_range_klines(45, 100.0, 106.0, 1700000000 + 40 * 900)
    h2[-1].update({"open": 102.5, "high": 103.0, "low": 102.1, "close": 102.6, "volume": 1000.0})
    combined = h1 + h2

    res = compute_trading_zone(
        combined,
        lookback=60,
        include_historical=True,
        orderbook={"bids": [[100.3, 5000.0], [99.8, 4000.0]], "asks": [[105.8, 400.0]]},
    )
    assert res is not None
    assert res["l2_confluence"]["active"] is True
    assert res["l2_confluence"]["bias_label"] == "BULLISH_WALLS"
    assert len(res["historical_zones"]) >= 1

    mtf = evaluate_mtf_trading_zone(res, combined, "4h", lookback=60)
    assert mtf is not None
    assert mtf["timeframe"] == "4h"


def test_trading_zone_tracker_live_signals_and_guards():
    base = _make_range_klines(55, 100.0, 105.0)
    last_t = base[-1]["time"]
    tracker = TradingZoneTracker(
        timeframe="15m",
        lookback=80,
        min_confidence=55,
        cooldown_seconds=60,
        confirm_on_close=False,
        enable_spike_veto=False,
    )

    # First evaluation arms baseline -> no retroactive signal
    sig0 = tracker.evaluate_signal(base, now_ts=1000.0)
    assert sig0 is None

    # Live breakout candle triggers BREAKOUT_LONG
    brk = base + [{"time": last_t + 900, "open": 104.2, "high": 107.6, "low": 104.0, "close": 107.3, "volume": 3400.0}]
    sig1 = tracker.evaluate_signal(brk, now_ts=1100.0)
    assert sig1 is not None
    assert sig1["action"] == "BUY"
    assert sig1["signal_type"] == "BREAKOUT_LONG"
    assert sig1["tp1"] > sig1["entry_price"] > sig1["stop_loss"]

    # Same candle re-eval -> suppressed
    assert tracker.evaluate_signal(brk, now_ts=1110.0) is None


def test_strategy_config_preserves_trading_zone_fields():
    import importlib.util
    from pathlib import Path

    bot_schema_path = Path(__file__).resolve().parents[1] / "app" / "schemas" / "bot.py"
    spec = importlib.util.spec_from_file_location("bot_schema_isolated", str(bot_schema_path))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    sc = mod.StrategyConfig(
        amount_per_trade=100.0,
        enable_trading_zone=True,
        trading_zone_timeframe="5m",
        trading_zone_lookback=120,
        trading_zone_sensitivity="tight",
        trading_zone_atr_multiplier=0.65,
        trading_zone_min_confidence=70,
        trading_zone_enable_fakeout=False,
        trading_zone_spike_veto=True,
        trading_zone_spike_veto_threshold=78,
    )
    dumped = sc.model_dump() if hasattr(sc, "model_dump") else sc.dict()
    assert dumped["enable_trading_zone"] is True
    assert dumped["trading_zone_timeframe"] == "5m"
    assert dumped["trading_zone_lookback"] == 120
    assert dumped["trading_zone_sensitivity"] == "tight"
    assert dumped["trading_zone_atr_multiplier"] == 0.65
    assert dumped["trading_zone_min_confidence"] == 70
    assert dumped["trading_zone_enable_fakeout"] is False
    assert dumped["trading_zone_spike_veto"] is True
    assert dumped["trading_zone_spike_veto_threshold"] == 78


def test_tracker_rejected_side_does_not_burn_cooldown():
    base = _make_range_klines(55, 100.0, 105.0)
    last_t = base[-1]["time"]
    tracker = TradingZoneTracker(
        timeframe="15m",
        lookback=80,
        min_confidence=50,
        cooldown_seconds=120,
        confirm_on_close=False,
        enable_spike_veto=False,
    )
    assert tracker.evaluate_signal(base, now_ts=1000.0) is None

    # Breakdown fires SELL, but bot is long-only -> must return None AND not start cooldown
    bkd = base + [{"time": last_t + 900, "open": 100.8, "high": 101.0, "low": 97.2, "close": 97.5, "volume": 3500.0}]
    assert tracker.evaluate_signal(bkd, now_ts=1050.0, allowed_sides=("BUY",), auto_commit=False) is None

    # 10 seconds later a valid BUY breakout happens -> must NOT be blocked by cooldown
    brk = base + [{"time": last_t + 1800, "open": 104.2, "high": 107.6, "low": 104.0, "close": 107.3, "volume": 3400.0}]
    sig = tracker.evaluate_signal(brk, now_ts=1060.0, allowed_sides=("BUY",), auto_commit=False)
    assert sig is not None
    assert sig["action"] == "BUY"
    assert sig["signal_key"]
    tracker.commit_signal(sig["signal_key"], now_ts=1060.0)
    assert tracker.evaluate_signal(brk, now_ts=1070.0, allowed_sides=("BUY",), auto_commit=False) is None


def test_tracker_no_duplicate_on_sustained_two_bar_breakout_without_event():
    base = _make_range_klines(55, 100.0, 105.0)
    tracker = TradingZoneTracker(timeframe="15m", lookback=80, min_confidence=30, cooldown_seconds=0)
    # Inject a synthetic sustained breakout state where latest_event is None
    az_base = {
        "start_time": 1700000000,
        "end_time": 1700050000,
        "top": 105.0,
        "bottom": 100.0,
        "poc": 102.5,
        "equilibrium": 102.5,
    }
    res1 = {
        "state": "BREAKOUT_CONFIRMED",
        "confirmation_score": 75,
        "current_price": 105.6,
        "atr": 1.0,
        "bias_pct": 70,
        "squeeze_score": 40,
        "volume_ratio": 1.4,
        "evaluated_bar_time": 1700050000,
        "active_zone": dict(az_base),
        "breakout_zone": {"bottom": 105.0, "top": 106.5, "trigger_price": 105.8},
        "breakdown_zone": {"top": 100.0, "bottom": 98.5, "trigger_price": 99.2},
        "breakout_targets": {"tp1": 108.09, "tp2": 110.0, "invalidation": 102.5},
        "breakdown_targets": {"tp1": 96.91, "tp2": 95.0, "invalidation": 102.5},
        "latest_event": None,
    }
    tracker.latest_result = res1
    tracker._is_first_eval = False
    sig1 = tracker.evaluate_signal(now_ts=2000.0)
    assert sig1 is not None

    # Same bar re-evaluation while staying in the same zone -> must NOT fire duplicate
    res2 = dict(res1, active_zone=dict(az_base, end_time=1700050000))
    tracker.latest_result = res2
    assert tracker.evaluate_signal(now_ts=2900.0) is None


def test_tracker_tp1_never_inverted_vs_entry():
    tracker = TradingZoneTracker(timeframe="15m", lookback=80, min_confidence=30, cooldown_seconds=0)
    tracker._is_first_eval = False
    # Bull trap where rejection bar already closed below POC (101.0 < poc 103.0)
    tracker.latest_result = {
        "state": "FAKEOUT_BULL_TRAP",
        "confirmation_score": 80,
        "current_price": 101.0,
        "atr": 1.0,
        "bias_pct": 30,
        "squeeze_score": 40,
        "volume_ratio": 1.8,
        "calculated_at_bar": 55,
        "evaluated_bar_time": 1700050000,
        "active_zone": {"start_time": 1700000000, "end_time": 1700050000, "top": 105.0, "bottom": 100.0, "poc": 103.0},
        "breakout_zone": {"bottom": 105.0, "top": 106.5, "trigger_price": 105.5},
        "breakdown_zone": {"top": 100.0, "bottom": 98.5, "trigger_price": 99.5},
        "breakout_targets": {"tp1": 108.09, "tp2": 110.0, "invalidation": 102.5},
        "breakdown_targets": {"tp1": 96.91, "tp2": 95.0, "invalidation": 102.5},
        "latest_event": {"kind": "FAKEOUT_BULL_TRAP", "time": 1700050000, "bar_index": 55},
    }
    sig = tracker.evaluate_signal(now_ts=3000.0)
    assert sig is not None
    assert sig["action"] == "SELL"
    assert sig["stop_loss"] > sig["entry_price"] > sig["tp1"] > sig["tp2"]


def test_volume_profile_ignores_candles_outside_zone_bounds():
    from app.services.trading_zone_service import _compute_volume_profile

    inside_bars = [
        {"open": 102.0, "high": 103.0, "low": 102.0, "close": 102.5, "volume": 100.0}
        for _ in range(10)
    ]
    # Huge outlier candle completely above high_bound (105.0) must not pull POC to 105.0
    outlier = [{"open": 120.0, "high": 125.0, "low": 118.0, "close": 122.0, "volume": 1_000_000.0}]
    poc, vah, val, _bins = _compute_volume_profile(inside_bars + outlier, 100.0, 105.0, bins=24)
    assert 101.8 <= poc <= 103.2


def test_mtf_mutual_exclusion():
    base = _make_range_klines(55, 100.0, 105.0)
    ltf = compute_trading_zone(base, lookback=80)
    assert ltf is not None
    # Force conflicting state + bias_direction (e.g. TESTING_UPPER with bearish bias)
    ltf["state"] = "TESTING_UPPER"
    ltf["bias_direction"] = "bearish"
    mtf = evaluate_mtf_trading_zone(ltf, base, "4h", lookback=80)
    assert mtf is not None
    assert mtf["alignment"] in ("HTF_BLOCKED", "ALIGNED_BULL", "NEUTRAL")
