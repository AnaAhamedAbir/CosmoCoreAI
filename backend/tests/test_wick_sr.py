import ast
import os
import sys
import types
import unittest
from types import SimpleNamespace

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)


def _install_stubs():
    if "app.services.market_depth_service" not in sys.modules:
        mds = types.ModuleType("app.services.market_depth_service")
        mds.market_depth_service = SimpleNamespace()
        sys.modules["app.services.market_depth_service"] = mds
    if "app.core.config" not in sys.modules:
        cfg = types.ModuleType("app.core.config")
        cfg.settings = SimpleNamespace(TRUST_PROXY_HEADERS=True, REDIS_URL="redis://localhost:6379/0")
        sys.modules["app.core.config"] = cfg
    if "app.models" not in sys.modules:
        sys.modules["app.models"] = types.ModuleType("app.models")


_install_stubs()

from app.core.plans import get_plan_limits  # noqa: E402
from app.services.smart_sr_service import compute_smart_sr_levels  # noqa: E402
from app.strategies.helpers.wick_sr_tracker import WickSRTracker  # noqa: E402


def _make_bar(t, o, h, l, c, v=100.0):
    return {"time": t, "open": o, "high": h, "low": l, "close": c, "volume": v}


class TestSmartSRServiceAndTracker(unittest.TestCase):
    def test_detects_distinct_wick_rejections_and_filters_chop(self):
        # Build 120 candles with 4 well-separated upper-wick rejections near 105.0
        # and choppy range candles around 100.0 (should NOT count consecutive chop as 30 touches)
        klines = []
        base_ts = 1700000000
        rejection_indices = {20, 40, 65, 90}
        for i in range(120):
            t = base_ts + i * 900
            if i in rejection_indices:
                # Clear swing high with prominent upper wick rejecting ~105.0
                klines.append(_make_bar(t, 102.0, 105.1, 101.6, 102.2, v=320.0))
            elif (i - 1) in rejection_indices or (i + 1) in rejection_indices:
                # Neighbor bars strictly lower high so i is a swing high pivot
                klines.append(_make_bar(t, 101.0, 102.3, 100.5, 101.5, v=110.0))
            else:
                # Sideways chop around 100.0 without forming strong swing wicks at 105
                klines.append(_make_bar(t, 99.8, 100.4, 99.6, 100.0, v=90.0))

        orderbook = {
            "bids": [{"price": 99.5, "size": 10.0}],
            "asks": [{"price": 105.0, "size": 500.0}],
        }
        res = compute_smart_sr_levels(
            klines=klines,
            lookback=120,
            min_touches=3,
            atr_period=14,
            atr_multiplier=0.5,
            timeframe="15m",
            orderbook=orderbook,
        )
        levels = res["levels"]
        self.assertGreaterEqual(len(levels), 1)
        top_res = next((lv for lv in levels if abs(lv["price"] - 105.1) < 1.0), None)
        self.assertIsNotNone(top_res)
        self.assertEqual(top_res["type"], "resistance")
        self.assertEqual(top_res["touch_count"], 4)
        self.assertGreater(top_res["resting_wall_usd"], 0)
        self.assertGreater(top_res["orderbook_score"], 0)

    def test_polarity_flip_when_price_closes_above_resistance(self):
        klines = []
        base_ts = 1700000000
        for i in range(90):
            t = base_ts + i * 900
            if i in (15, 35, 55):
                klines.append(_make_bar(t, 101.0, 105.0, 100.5, 101.2, v=250.0))
            elif i in (14, 16, 34, 36, 54, 56):
                klines.append(_make_bar(t, 100.0, 101.8, 99.5, 100.4, v=100.0))
            elif i >= 85:
                # Breakout holding cleanly above 105 zone
                klines.append(_make_bar(t, 107.0, 108.5, 106.8, 108.0, v=300.0))
            else:
                klines.append(_make_bar(t, 99.5, 100.6, 99.0, 100.0, v=90.0))

        res = compute_smart_sr_levels(klines, lookback=90, min_touches=3, include_flipped=True)
        flipped = [lv for lv in res["levels"] if lv["polarity_flipped"]]
        self.assertTrue(any(lv["original_type"] == "resistance" and lv["type"] == "support" for lv in flipped))

    def test_tracker_sweep_threshold_uses_candle_time_not_tick_count(self):
        tracker = WickSRTracker(timeframe="15m", sweep_threshold_candles=3, min_touches=3, atr_period=14, atr_multiplier=0.5)
        klines = []
        base_ts = 1700000000
        for i in range(80):
            t = base_ts + i * 900
            if i in (20, 40, 60):
                klines.append(_make_bar(t, 101.0, 105.0, 100.5, 101.2))
            elif i in (19, 21, 39, 41, 59, 61):
                klines.append(_make_bar(t, 100.0, 101.8, 99.5, 100.4))
            else:
                klines.append(_make_bar(t, 99.8, 100.5, 99.4, 100.0))

        levels = tracker.update_levels(klines)
        res_lvl = next((l for l in levels if l["original_type"] == "resistance"), None)
        self.assertIsNotNone(res_lvl)

        # First tick below resistance initializes state
        tracker.get_signals(100.0, now_ts=1700072000.0)
        # Breakout above resistance top_band
        break_px = res_lvl["top_band"] + 1.0
        sigs = tracker.get_signals(break_px, now_ts=1700072005.0)
        self.assertTrue(any(s["mode"] == "breakout" and s["side"] == "long" for s in sigs))
        self.assertEqual(res_lvl["status"], "BROKEN_SWEEP_WATCH")

        # Simulate 50 rapid WebSocket ticks within 20 seconds -> must NOT expire 3x15m candles!
        for k in range(50):
            tracker.get_signals(break_px, now_ts=1700072006.0 + k * 0.4)
        self.assertEqual(res_lvl["status"], "BROKEN_SWEEP_WATCH")

        # After 3 * 15m (2700s), it promotes to BROKEN_RETEST and flips type to support
        tracker.get_signals(break_px, now_ts=1700072005.0 + 2750.0)
        self.assertEqual(res_lvl["status"], "BROKEN_RETEST")
        self.assertEqual(res_lvl["type"], "support")

        # Dynamic TP also recognizes flipped BROKEN_RETEST support for short entries
        tp = tracker.get_dynamic_tp("sell", break_px, frontrun_pct=0.0)
        self.assertIsNotNone(tp)

        tracker.reset_state()
        self.assertEqual(tracker.levels, [])
        self.assertTrue(tracker._is_first_evaluation)

    def test_smart_sr_pro_plan_entitlement(self):
        free_u = SimpleNamespace(is_superuser=False, is_pro=False, plan_tier="free")
        pro_u = SimpleNamespace(is_superuser=False, is_pro=True, plan_tier="pro")
        self.assertFalse(get_plan_limits(free_u).smart_sr_pro_enabled)
        self.assertTrue(get_plan_limits(pro_u).smart_sr_pro_enabled)

    def test_smart_sr_python_files_parse(self):
        files = [
            "app/services/smart_sr_service.py",
            "app/strategies/helpers/wick_sr_tracker.py",
            "app/strategies/helpers/wick_sr_standalone_listener.py",
            "app/strategies/wall_hunter/common_config.py",
            "app/strategies/wall_hunter/spot.py",
            "app/strategies/wall_hunter/futures.py",
            "app/api/v1/endpoints/advanced_metrics.py",
        ]
        for rel in files:
            abs_p = os.path.join(BACKEND_ROOT, rel)
            with open(abs_p, encoding="utf-8") as f:
                ast.parse(f.read(), filename=abs_p)


if __name__ == "__main__":
    unittest.main()
