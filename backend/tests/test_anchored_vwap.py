import math
import sys
import types
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


def _install_optional_stubs() -> None:
    if "app.core.config" not in sys.modules:
        try:
            import pydantic_settings  # noqa: F401
        except ImportError:
            cfg_mod = types.ModuleType("app.core.config")
            cfg_mod.settings = SimpleNamespace(
                ENVIRONMENT="test",
                ENABLE_API_DOCS=False,
                TRUST_PROXY_HEADERS=False,
                REDIS_URL="redis://localhost:6379/0",
            )
            sys.modules["app.core.config"] = cfg_mod

    if "app.core.redis" not in sys.modules:
        try:
            import redis  # noqa: F401
        except ImportError:
            redis_core = types.ModuleType("app.core.redis")

            class _DummyRedisManager:
                def get_redis(self):
                    return None

            redis_core.redis_manager = _DummyRedisManager()
            sys.modules["app.core.redis"] = redis_core

    try:
        import aiohttp  # noqa: F401
    except ImportError:
        aiohttp_mod = types.ModuleType("aiohttp")
        aiohttp_mod.ClientTimeout = lambda *a, **kw: None
        aiohttp_mod.ClientSession = object
        sys.modules["aiohttp"] = aiohttp_mod

    try:
        import ccxt  # noqa: F401
    except ImportError:
        ccxt_mod = types.ModuleType("ccxt")
        ccxt_async = types.ModuleType("ccxt.async_support")
        ccxt_pro = types.ModuleType("ccxt.pro")
        ccxt_mod.async_support = ccxt_async
        ccxt_mod.pro = ccxt_pro
        sys.modules["ccxt"] = ccxt_mod
        sys.modules["ccxt.async_support"] = ccxt_async
        sys.modules["ccxt.pro"] = ccxt_pro


_install_optional_stubs()

from app.services.advanced_metrics_service import AdvancedMetricsService  # noqa: E402


class TestAnchoredVwapFixesAndFeatures(unittest.IsolatedAsyncioTestCase):
    async def test_zero_volume_and_duplicate_ms_timestamps_produce_finite_sorted_rows(self) -> None:
        svc = AdvancedMetricsService()
        day0 = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        klines = [
            {"time": (day0 + 300) * 1000, "high": 102.0, "low": 98.0, "close": 101.0, "volume": 0.0},
            {"time": day0 * 1000, "high": 100.0, "low": 99.0, "close": 99.5, "volume": 0.0},
            {"time": (day0 + 300) * 1000, "high": 103.0, "low": 99.0, "close": 102.0, "volume": 50.0},
            {"time": (day0 + 600) * 1000, "high": 105.0, "low": 101.0, "close": 104.0, "volume": 100.0},
        ]
        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_anchored_vwap_with_meta("BTC/USDT", "binance", "5m", anchor_mode="daily")

        rows = res["rows"]
        self.assertEqual(len(rows), 3)
        self.assertEqual([r["time"] for r in rows], [day0, day0 + 300, day0 + 600])
        for r in rows:
            self.assertTrue(math.isfinite(r["value"]))
            self.assertGreaterEqual(r["upper1"], r["value"])
            self.assertLessEqual(r["lower1"], r["value"])
            self.assertGreaterEqual(r["upper2"], r["upper1"])
            self.assertLessEqual(r["lower2"], r["lower1"])

    async def test_swing_high_swing_low_volume_spike_and_custom_anchors(self) -> None:
        svc = AdvancedMetricsService()
        base = int(datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc).timestamp())
        klines = [
            {"time": base + 0, "high": 105.0, "low": 100.0, "close": 102.0, "volume": 10.0},
            {"time": base + 300, "high": 120.0, "low": 110.0, "close": 115.0, "volume": 20.0},  # swing_high
            {"time": base + 600, "high": 112.0, "low": 90.0, "close": 95.0, "volume": 30.0},   # swing_low
            {"time": base + 900, "high": 108.0, "low": 96.0, "close": 106.0, "volume": 500.0}, # volume_spike
            {"time": base + 1200, "high": 110.0, "low": 104.0, "close": 109.0, "volume": 40.0},
        ]

        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res_high = await svc.calculate_anchored_vwap_with_meta("ETH/USDT", "binance", "5m", anchor_mode="swing_high")
            res_low = await svc.calculate_anchored_vwap_with_meta("ETH/USDT", "binance", "5m", anchor_mode="swing_low")
            res_vol = await svc.calculate_anchored_vwap_with_meta("ETH/USDT", "binance", "5m", anchor_mode="volume_spike")
            res_custom = await svc.calculate_anchored_vwap_with_meta(
                "ETH/USDT", "binance", "5m", anchor_mode="custom", anchor_time=base + 600
            )
            legacy_list = await svc.calculate_anchored_vwap("ETH/USDT", "binance", "5m")

        self.assertEqual(res_high["meta"]["anchor_time"], base + 300)
        self.assertEqual(len(res_high["rows"]), 4)
        self.assertEqual(res_low["meta"]["anchor_time"], base + 600)
        self.assertEqual(len(res_low["rows"]), 3)
        self.assertEqual(res_vol["meta"]["anchor_time"], base + 900)
        self.assertEqual(len(res_vol["rows"]), 2)
        self.assertEqual(res_custom["meta"]["anchor_time"], base + 600)
        self.assertIsInstance(legacy_list, list)

    async def test_daily_anchor_starts_at_utc_day_open_and_plan_entitlements(self) -> None:
        from app.core.plans import PLAN_CATALOG

        self.assertFalse(PLAN_CATALOG["free"].anchored_vwap_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].anchored_vwap_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].anchored_vwap_pro_enabled)

        svc = AdvancedMetricsService()
        prev_day = int(datetime(2026, 12, 2, 23, 55, tzinfo=timezone.utc).timestamp())
        curr_day_open = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        klines = [
            {"time": prev_day, "high": 50.0, "low": 48.0, "close": 49.0, "volume": 1000.0},
            {"time": curr_day_open, "high": 100.0, "low": 98.0, "close": 99.0, "volume": 10.0},
            {"time": curr_day_open + 300, "high": 104.0, "low": 100.0, "close": 103.0, "volume": 20.0},
        ]
        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_anchored_vwap_with_meta("SOL/USDT", "binance", "5m", anchor_mode="daily", include_bands=False)

        self.assertEqual(res["meta"]["anchor_time"], curr_day_open)
        self.assertEqual(len(res["rows"]), 2)
        self.assertNotIn("upper1", res["rows"][0])


if __name__ == "__main__":
    unittest.main()
