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

from app.core.plans import PLAN_CATALOG, resolve_user_plan_tier  # noqa: E402
from app.services.advanced_metrics_service import AdvancedMetricsService  # noqa: E402
from app.services.tpo_profile_service import TpoProfileService  # noqa: E402


class TestTpoProfileService(unittest.IsolatedAsyncioTestCase):
    async def test_sub_penny_token_precision_not_collapsed_to_zero_or_0_01(self) -> None:
        svc = TpoProfileService()
        base = int(datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc).timestamp())
        klines = []
        for i in range(12):
            px = 0.00000800 + (i % 4) * 0.00000010
            klines.append({
                "time": base + i * 1800,
                "open": px,
                "high": px + 0.00000025,
                "low": px - 0.00000015,
                "close": px + 0.00000010,
                "volume": 1000000.0,
            })

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta("PEPE/USDT", "binance", "30m", limit=200)

        self.assertGreater(res["tick_size"], 0.0)
        self.assertLess(res["tick_size"], 0.0001)
        self.assertGreater(len(res["tpo"]), 4)
        prices = [r["price"] for r in res["tpo"]]
        self.assertEqual(prices, sorted(prices))
        self.assertGreater(res["meta"]["poc_price"], 0.0)
        self.assertLessEqual(res["meta"]["val_price"], res["meta"]["poc_price"])
        self.assertLessEqual(res["meta"]["poc_price"], res["meta"]["vah_price"])

    async def test_forex_pair_and_30m_period_grouping(self) -> None:
        svc = TpoProfileService()
        # Four 5m candles inside the exact same 30m period (12:00..12:25 UTC) -> must count as 1 period 'A'
        t0 = int(datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc).timestamp())
        klines = [
            {"time": t0 + 0, "open": 1.0850, "high": 1.0858, "low": 1.0848, "close": 1.0855, "volume": 100},
            {"time": t0 + 300, "open": 1.0855, "high": 1.0860, "low": 1.0850, "close": 1.0856, "volume": 100},
            {"time": t0 + 600, "open": 1.0856, "high": 1.0859, "low": 1.0849, "close": 1.0852, "volume": 100},
            # Second 30m period (12:30 UTC) -> period 'B'
            {"time": t0 + 1800, "open": 1.0852, "high": 1.0856, "low": 1.0846, "close": 1.0850, "volume": 120},
        ]

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta("EUR/USD", "oanda", "5m", limit=200)

        self.assertEqual(res["meta"]["period_count"], 2)
        self.assertEqual(res["meta"]["period_sec"], 1800)
        self.assertLess(res["tick_size"], 0.005)
        max_cnt = max(r["count"] for r in res["tpo"])
        self.assertEqual(max_cnt, 2)  # Max 2 periods touched overlapping prices, not 4 candles!

    async def test_flash_crash_wick_is_bounded_and_finite(self) -> None:
        svc = TpoProfileService()
        base = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        klines = [
            {"time": base + i * 300, "open": 95000.0, "high": 95150.0, "low": 94950.0, "close": 95050.0, "volume": 50.0}
            for i in range(20)
        ]
        # Extreme flash crash candle
        klines.append({
            "time": base + 20 * 300,
            "open": 95000.0,
            "high": 95200.0,
            "low": 50000.0,
            "close": 94800.0,
            "volume": 5000.0,
        })

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta("BTC/USDT", "binance", "5m", limit=200)

        self.assertGreater(len(res["tpo"]), 0)
        self.assertLessEqual(len(res["tpo"]), 180)
        for r in res["tpo"]:
            self.assertTrue(math.isfinite(r["price"]))
            self.assertGreater(r["count"], 0)

    async def test_cme_unsupported_and_legacy_wrapper(self) -> None:
        svc = AdvancedMetricsService()
        res_cme = await svc.calculate_tpo_profile("ES1!", "cme", "5m", 200)
        self.assertEqual(res_cme["tpo"], [])
        self.assertFalse(res_cme["meta"]["supported"])
        self.assertIsNotNone(res_cme["meta"]["reason"])

    async def test_p_bullish_shape_and_poor_high_detection(self) -> None:
        svc = TpoProfileService()
        base = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        # Lower tail period A, then 5 periods consolidating near the top [110..112]
        klines = [
            {"time": base, "open": 100.0, "high": 112.0, "low": 100.0, "close": 111.0, "volume": 100.0},
        ]
        for i in range(1, 6):
            klines.append({
                "time": base + i * 1800,
                "open": 110.5,
                "high": 112.0,
                "low": 110.0,
                "close": 111.5,
                "volume": 100.0,
            })

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta("SOL/USDT", "binance", "30m", limit=200)

        self.assertEqual(res["meta"]["shape"], "P-Bullish")
        self.assertTrue(res["meta"]["poor_high"])
        self.assertFalse(res["meta"]["poor_low"])
        self.assertGreater(res["meta"]["single_print_count"], 0)

    async def test_subminute_scalping_chart_uses_micro_periods_instead_of_single_brick(self) -> None:
        svc = TpoProfileService()
        base = int(datetime(2026, 12, 3, 14, 0, tzinfo=timezone.utc).timestamp())
        # 60 5-second candles (5 minutes total -> 10 micro-periods of 30s each)
        klines = []
        for i in range(60):
            mid = 95000.0 + ((i // 10) % 3) * 20.0
            klines.append({
                "time": base + i * 5,
                "open": mid,
                "high": mid + 25.0,
                "low": mid - 15.0,
                "close": mid + 5.0,
                "volume": 5.0,
            })

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta("BTC/USDT", "binance", "5s", limit=200)

        self.assertEqual(res["meta"]["period_sec"], 30)
        self.assertGreaterEqual(res["meta"]["period_count"], 8)
        self.assertGreater(max(r["count"] for r in res["tpo"]), 1)

    async def test_multi_session_split_naked_poc_and_va_migration(self) -> None:
        svc = TpoProfileService()
        day1 = int(datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc).timestamp())
        day2 = int(datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc).timestamp())
        day3 = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())

        klines = []
        # Day 1: trades around 100..104 -> POC ~102 (will remain untouched -> Naked POC!)
        for i in range(6):
            klines.append({"time": day1 + i * 3600, "open": 101.0, "high": 103.5, "low": 100.5, "close": 102.0, "volume": 100.0})
        # Day 2: gaps up to 112..116 -> POC ~114 (will be touched on Day 3 -> NOT naked)
        for i in range(6):
            klines.append({"time": day2 + i * 3600, "open": 113.0, "high": 115.5, "low": 112.5, "close": 114.0, "volume": 150.0})
        # Day 3: opens above Day 2 VAH (116+) and stays high, touching 114 only at low wick? Let's keep Day 3 >= 117 so Day 2 is also higher, or touch Day 2 POC 114!
        klines.append({"time": day3, "open": 117.0, "high": 122.0, "low": 114.0, "close": 121.0, "volume": 200.0})
        for i in range(1, 6):
            klines.append({"time": day3 + i * 3600, "open": 119.0, "high": 123.0, "low": 118.0, "close": 121.5, "volume": 250.0})

        with patch("app.services.tpo_profile_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=klines)):
            res = await svc.calculate_tpo_profile_with_meta(
                "SOL/USDT",
                "binance",
                "1h",
                limit=200,
                mode="sessions",
                session_tz="utc",
                sessions_count=3,
                include_sessions=True,
                include_naked_pocs=True,
            )

        self.assertEqual(len(res["sessions"]), 3)
        self.assertEqual(res["meta"]["session_count"], 3)
        self.assertEqual(res["meta"]["va_migration"], "Higher")
        self.assertGreater(res["meta"]["vpoc_price"], 0.0)
        naked_prices = [n["price"] for n in res["meta"]["naked_pocs"]]
        # Day 1 POC (~102) was never revisited on Day 2 or Day 3 -> naked!
        self.assertTrue(any(100.0 <= p <= 104.0 for p in naked_prices))
        self.assertTrue(all("start_time" in n and n["start_time"] > 0 for n in res["meta"]["naked_pocs"]))
        # Day 2 POC (~114) was revisited on Day 3 low=114.0 -> NOT naked!
        self.assertFalse(any(112.0 <= p <= 116.0 for p in naked_prices))

    def test_saas_plan_catalog_tpo_pro_entitlements(self) -> None:
        self.assertFalse(PLAN_CATALOG["free"].tpo_profile_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].tpo_profile_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].tpo_profile_pro_enabled)
        self.assertEqual(resolve_user_plan_tier(SimpleNamespace(is_superuser=False, plan_tier="free", is_pro=False)), "free")
        self.assertEqual(resolve_user_plan_tier(SimpleNamespace(is_superuser=False, plan_tier="pro", is_pro=True)), "pro")


if __name__ == "__main__":
    unittest.main()
