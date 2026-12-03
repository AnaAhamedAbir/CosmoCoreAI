import sys
import time
import types
import unittest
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


class TestOibOscillatorFixesAndFeatures(unittest.IsolatedAsyncioTestCase):
    async def test_oanda_and_cme_unsupported_and_binance_cold_cache(self) -> None:
        svc = AdvancedMetricsService()
        for ex, sym in [("oanda", "EUR/USD"), ("cme", "ES=F")]:
            res = await svc.calculate_oib_oscillator_with_meta(sym, ex)
            self.assertFalse(res["meta"]["supported"])
            self.assertGreater(res["data"]["timestamp"], 0)

        empty_ob = {"symbol": "BTC/USDT", "exchange": "binance", "bids": [], "asks": [], "timestamp": None}
        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(return_value=empty_ob)):
            res_cold = await svc.calculate_oib_oscillator_with_meta("BTC/USDT", "binance")
        self.assertTrue(res_cold["meta"]["supported"])
        self.assertEqual(res_cold["meta"]["source"], "cold_cache")

    async def test_weighted_near_spread_vs_far_book_and_history_ema(self) -> None:
        svc = AdvancedMetricsService()
        now_ms = int(time.time() * 1000)

        # Near spread: strong bid pressure (bids @ 100k = 2.0 BTC each; asks @ 100.01k = 0.2 BTC each)
        # Far book (levels 15..29): huge ask wall 3% away so full-book OIB is negative while top10/weighted is strongly positive!
        bids = [{"price": 100000 - i * 5, "size": 2.0 if i < 5 else 0.2} for i in range(25)]
        asks = [{"price": 100005 + i * 5, "size": 0.2} for i in range(15)]
        asks.extend([{"price": 103000 + i * 10, "size": 5.0} for i in range(10)])

        ob1 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks, "timestamp": now_ms}
        ob2 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks, "timestamp": now_ms + 500}

        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(side_effect=[ob1, ob2, ob2])):
            r1 = await svc.calculate_oib_oscillator_with_meta("BTC/USDT", "binance", depth_band="top10", weighted=True)
            r2 = await svc.calculate_oib_oscillator_with_meta("BTC/USDT", "binance", depth_band="top10", weighted=True)
            legacy = await svc.calculate_oib_oscillator("BTC/USDT", "binance")

        self.assertGreater(r1["data"]["oib_top10"], 0.4)
        self.assertGreater(r1["data"]["oib_weighted"], 0.3)
        self.assertLess(r1["data"]["oib_full"], 0.0)
        self.assertEqual(len(r2["data"]["history"]), 2)
        self.assertIn("oib", legacy)
        self.assertIn("timestamp", legacy)

    async def test_plan_catalog_defines_oib_pro_entitlement(self) -> None:
        from app.core.plans import PLAN_CATALOG
        self.assertFalse(PLAN_CATALOG["free"].oib_oscillator_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].oib_oscillator_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].oib_oscillator_pro_enabled)


if __name__ == "__main__":
    unittest.main()
