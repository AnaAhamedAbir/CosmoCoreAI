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
from app.services.market_depth_service import MarketDepthService  # noqa: E402


class TestSpoofingDetectionFixes(unittest.IsolatedAsyncioTestCase):
    async def test_normalize_raw_book_levels_handles_dicts_and_lists(self) -> None:
        raw = [
            {"price": "100.5", "size": "2.0"},
            [100.0, 1.5],
            {"price": -1, "size": 5},
            {"price": 99.0, "size": 0},
            "bad",
        ]
        normalized = MarketDepthService._normalize_raw_book_levels(raw, limit=10)
        self.assertEqual(
            normalized,
            [{"price": 100.5, "size": 2.0}, {"price": 100.0, "size": 1.5}],
        )

    async def test_fetch_raw_order_book_cme_returns_empty_without_ccxt_error(self) -> None:
        mds = MarketDepthService()
        with patch.object(mds, "get_exchange_instance", side_effect=AssertionError("Should not instantiate CCXT for CME")):
            res = await mds.fetch_raw_order_book("ES=F", "cme", limit=50)
        self.assertEqual(res["exchange"], "cme")
        self.assertEqual(res["bids"], [])
        self.assertEqual(res["asks"], [])

    async def test_oanda_and_cme_return_unsupported_meta(self) -> None:
        svc = AdvancedMetricsService()
        for ex, sym in [("oanda", "EUR/USD"), ("cme", "NQ=F")]:
            res = await svc.detect_spoofing_with_meta(sym, ex)
            self.assertEqual(res["rows"], [])
            self.assertFalse(res["meta"]["supported"])
            self.assertIn(ex.upper(), res["meta"]["reason"])

    async def test_binance_cold_cache_returns_clear_meta(self) -> None:
        svc = AdvancedMetricsService()
        empty_ob = {"symbol": "BTC/USDT", "exchange": "binance", "bids": [], "asks": [], "timestamp": None}
        with patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(return_value=empty_ob)):
            res = await svc.detect_spoofing_with_meta("BTC/USDT", "binance")
        self.assertEqual(res["rows"], [])
        self.assertTrue(res["meta"]["supported"])
        self.assertEqual(res["meta"]["source"], "cold_cache")

    async def test_pulled_wall_detected_as_spoof_when_unexecuted(self) -> None:
        svc = AdvancedMetricsService()
        now_ms = int(time.time() * 1000)

        # Normal resting book with 1 massive $500k ask wall at 100,500
        bids = [{"price": 100000 - i * 10, "size": 0.05} for i in range(20)]
        asks_with_wall = [{"price": 100010 + i * 10, "size": 0.05} for i in range(20)]
        asks_with_wall.append({"price": 100500.0, "size": 5.0})  # $502,500 wall

        ob1 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks_with_wall, "timestamp": now_ms}
        asks_pulled = [{"price": 100010 + i * 10, "size": 0.05} for i in range(22)]
        ob2 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks_pulled, "timestamp": now_ms + 1500}

        with (
            patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(side_effect=[ob1, ob2])),
            patch.object(svc, "fetch_recent_trades", new=AsyncMock(return_value=[])),
        ):
            r1 = await svc.detect_spoofing_with_meta("BTC/USDT", "binance")
            self.assertEqual(len(r1["rows"]), 1)
            self.assertEqual(r1["rows"][0]["status"], "active_suspect")

            r2 = await svc.detect_spoofing_with_meta("BTC/USDT", "binance")
            pulled = [r for r in r2["rows"] if r["status"] == "pulled"]
            self.assertEqual(len(pulled), 1)
            self.assertEqual(pulled[0]["price"], 100500.0)
            self.assertEqual(pulled[0]["side"], "sell")
            self.assertGreaterEqual(pulled[0]["confidence"], 50)

    async def test_absorbed_filled_wall_not_misclassified_as_spoof(self) -> None:
        svc = AdvancedMetricsService()
        now_sec = time.time()
        now_ms = int(now_sec * 1000)

        bids = [{"price": 100000 - i * 10, "size": 0.05} for i in range(20)]
        asks_with_wall = [{"price": 100010 + i * 10, "size": 0.05} for i in range(20)]
        asks_with_wall.append({"price": 100200.0, "size": 4.0})  # $400,800 wall

        ob1 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks_with_wall, "timestamp": now_ms}
        asks_gone = [{"price": 100010 + i * 10, "size": 0.05} for i in range(22)]
        ob2 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks_gone, "timestamp": now_ms + 1000}

        # Trades actually executed 3.5 BTC at 100200 -> 87.5% filled, NOT spoof!
        trades = [{"price": 100200.0, "amount": 3.5, "timestamp": now_ms + 500, "side": "buy"}]

        with (
            patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(side_effect=[ob1, ob2])),
            patch.object(svc, "fetch_recent_trades", new=AsyncMock(return_value=trades)),
        ):
            await svc.detect_spoofing_with_meta("BTC/USDT", "binance")
            r2 = await svc.detect_spoofing_with_meta("BTC/USDT", "binance")
            pulled = [r for r in r2["rows"] if r["status"] == "pulled"]
            self.assertEqual(pulled, [])

    async def test_layering_cluster_detection_and_trap_bias(self) -> None:
        svc = AdvancedMetricsService()
        now_ms = int(time.time() * 1000)

        bids = [{"price": 100000 - i * 10, "size": 0.04} for i in range(20)]
        asks = [{"price": 100010 + i * 10, "size": 0.04} for i in range(20)]
        # 4 contiguous elevated ask levels within 0.35% band (~$20k each, ~5x median, total $80k)
        asks.extend([
            {"price": 100220.0, "size": 0.20},
            {"price": 100240.0, "size": 0.22},
            {"price": 100260.0, "size": 0.21},
            {"price": 100280.0, "size": 0.25},
        ])
        ob1 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks, "timestamp": now_ms}
        asks_pulled = [{"price": 100010 + i * 10, "size": 0.04} for i in range(20)]
        ob2 = {"symbol": "BTC/USDT", "exchange": "binance", "bids": bids, "asks": asks_pulled, "timestamp": now_ms + 1200}

        with (
            patch("app.services.advanced_metrics_service.market_depth_service.fetch_raw_order_book", new=AsyncMock(side_effect=[ob1, ob2])),
            patch.object(svc, "fetch_recent_trades", new=AsyncMock(return_value=[])),
        ):
            r1 = await svc.detect_spoofing_with_meta("BTC/USDT", "binance", detect_layering=True)
            self.assertGreaterEqual(r1["meta"]["layering_count"], 1)
            layer_rows = [r for r in r1["rows"] if r.get("pattern") == "layering"]
            self.assertEqual(len(layer_rows), 1)
            self.assertEqual(layer_rows[0]["layer_count"], 4)

            r2 = await svc.detect_spoofing_with_meta("BTC/USDT", "binance", detect_layering=True)
            pulled_layers = [r for r in r2["rows"] if r.get("pattern") == "layering_pulled"]
            self.assertEqual(len(pulled_layers), 1)
            self.assertEqual(r2["meta"]["net_spoof_bias"], "bearish_trap")

    async def test_plan_catalog_defines_spoofing_pro_entitlement(self) -> None:
        from app.core.plans import PLAN_CATALOG
        self.assertFalse(PLAN_CATALOG["free"].spoofing_detection_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].spoofing_detection_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].spoofing_detection_pro_enabled)


if __name__ == "__main__":
    unittest.main()
