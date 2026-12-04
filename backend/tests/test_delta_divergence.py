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

    if "app.db.session" not in sys.modules:
        try:
            import sqlalchemy  # noqa: F401
        except ImportError:
            sa_mod = types.ModuleType("sqlalchemy")
            sa_orm = types.ModuleType("sqlalchemy.orm")
            sa_mod.and_ = lambda *a, **kw: None
            sa_mod.delete = lambda *a, **kw: None
            sa_mod.select = lambda *a, **kw: None
            sa_mod.Column = lambda *a, **kw: None
            sa_mod.Boolean = bool
            sa_mod.ForeignKey = lambda *a, **kw: None
            sa_mod.DateTime = object
            sa_mod.Integer = int
            sa_mod.Float = float
            sa_mod.String = str
            sa_mod.JSON = dict
            sa_mod.Text = str
            sa_mod.Index = lambda *a, **kw: None
            sa_mod.UniqueConstraint = lambda *a, **kw: None
            sa_mod.func = SimpleNamespace(now=lambda: None)
            sa_orm.Session = object
            sa_orm.relationship = lambda *a, **kw: None
            sa_orm.declarative_base = lambda: type("Base", (), {})
            sa_mod.orm = sa_orm
            sys.modules.setdefault("sqlalchemy", sa_mod)
            sys.modules.setdefault("sqlalchemy.orm", sa_orm)
            sa_ext = types.ModuleType("sqlalchemy.ext")
            sa_ext_decl = types.ModuleType("sqlalchemy.ext.declarative")
            sa_ext_decl.declarative_base = sa_orm.declarative_base
            sys.modules.setdefault("sqlalchemy.ext", sa_ext)
            sys.modules.setdefault("sqlalchemy.ext.declarative", sa_ext_decl)

            db_mod = types.ModuleType("app.db.session")
            db_mod.SessionLocal = lambda: SimpleNamespace(close=lambda: None)
            db_mod.engine = None
            sys.modules["app.db.session"] = db_mod

            if "app.models" not in sys.modules:
                models_pkg = types.ModuleType("app.models")
                models_pkg.__path__ = []
                sys.modules["app.models"] = models_pkg
            if "app.models.orderflow_history" not in sys.modules:
                of_mod = types.ModuleType("app.models.orderflow_history")
                of_mod.FootprintBarHistory = SimpleNamespace(__table__=SimpleNamespace(create=lambda *a, **kw: None))
                of_mod.L2HeatmapSnapshotHistory = SimpleNamespace(__table__=SimpleNamespace(create=lambda *a, **kw: None))
                sys.modules["app.models.orderflow_history"] = of_mod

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

from app.core.plans import PLAN_CATALOG  # noqa: E402
from app.services.advanced_metrics_service import AdvancedMetricsService  # noqa: E402
from app.services.delta_divergence_service import DeltaDivergenceService  # noqa: E402


class TestDeltaDivergenceService(unittest.IsolatedAsyncioTestCase):
    async def test_swing_regular_bearish_and_bullish_divergences_with_trendline_pivots(self) -> None:
        svc = DeltaDivergenceService()
        base = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())

        # Construct 20 footprint candles:
        # Pivot High 1 at idx 4 (high=110, positive delta +200 -> CVD high)
        # Pivot High 2 at idx 12 (high=115 HH, but negative deltas in between -> CVD LH!)
        fp_candles = []
        for i in range(20):
            t = base + i * 300
            if i == 4:
                fp_candles.append({"time": t, "open": 106, "high": 110, "low": 105, "close": 109, "totalVolume": 500, "totalDelta": 300})
            elif i == 12:
                fp_candles.append({"time": t, "open": 112, "high": 115, "low": 111, "close": 113, "totalVolume": 500, "totalDelta": -180})
            elif 5 <= i <= 11:
                fp_candles.append({"time": t, "open": 108, "high": 109, "low": 104, "close": 107, "totalVolume": 400, "totalDelta": -80})
            else:
                fp_candles.append({"time": t, "open": 103, "high": 106, "low": 102, "close": 104, "totalVolume": 300, "totalDelta": 40})

        fp_payload = {"symbol": "BTC/USDT", "exchange": "binance", "interval": "5m", "tick_step": 1.0, "candles": fp_candles}
        with (
            patch("app.services.delta_divergence_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=fp_payload)),
            patch("app.services.delta_divergence_service.orderflow_cvd_service.get_cvd_series", new=AsyncMock(return_value={})),
            patch("app.services.delta_divergence_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=[])),
        ):
            res = await svc.detect_delta_divergence_with_meta(
                "BTC/USDT", "binance", "5m", mode="swing", pivot_len=3, include_hidden=True
            )

        rows = res["rows"]
        self.assertGreaterEqual(len(rows), 1)
        bear = [r for r in rows if r["kind"] == "regular_bearish"]
        self.assertEqual(len(bear), 1)
        self.assertEqual(bear[0]["pivot1_price"], 110.0)
        self.assertEqual(bear[0]["pivot2_price"], 115.0)
        self.assertGreater(bear[0]["pivot1_cvd"], bear[0]["pivot2_cvd"])
        self.assertGreaterEqual(bear[0]["strength"], 40)
        self.assertEqual(res["meta"]["source"], "footprint_clusters")
        self.assertTrue(res["meta"]["is_true_delta"])

    async def test_candle_exhaustion_and_absorption_detection(self) -> None:
        svc = DeltaDivergenceService()
        base = int(datetime(2026, 12, 3, 6, 0, tzinfo=timezone.utc).timestamp())
        fp_candles = [
            {"time": base + i * 300, "open": 100.0, "high": 101.0, "low": 99.0, "close": 100.2, "totalVolume": 200.0, "totalDelta": 10.0}
            for i in range(14)
        ]
        # Bar 14: Red candle (close < open) with heavy positive delta -> Bullish Absorption!
        fp_candles.append({
            "time": base + 14 * 300,
            "open": 100.5,
            "high": 100.8,
            "low": 98.5,
            "close": 99.0,
            "totalVolume": 400.0,
            "totalDelta": 160.0,
        })
        # Bar 15: Green candle (close > open) with heavy negative delta -> Bearish Exhaustion!
        fp_candles.append({
            "time": base + 15 * 300,
            "open": 99.0,
            "high": 102.0,
            "low": 98.9,
            "close": 101.4,
            "totalVolume": 420.0,
            "totalDelta": -180.0,
        })

        fp_payload = {"symbol": "ETH/USDT", "exchange": "binance", "interval": "5m", "tick_step": 0.5, "candles": fp_candles}
        with (
            patch("app.services.delta_divergence_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=fp_payload)),
            patch("app.services.delta_divergence_service.orderflow_cvd_service.get_cvd_series", new=AsyncMock(return_value={})),
            patch("app.services.delta_divergence_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=[])),
        ):
            res = await svc.detect_delta_divergence_with_meta(
                "ETH/USDT", "binance", "5m", mode="candle"
            )

        kinds = {r["kind"] for r in res["rows"]}
        self.assertIn("candle_bullish", kinds)
        self.assertIn("candle_bearish", kinds)

    async def test_cme_unsupported_and_plan_entitlements(self) -> None:
        svc = AdvancedMetricsService()
        res = await svc.detect_delta_divergence_with_meta("ES1!", "cme", "5m")
        self.assertEqual(res["rows"], [])
        self.assertFalse(res["meta"]["supported"])
        self.assertFalse(PLAN_CATALOG["free"].delta_divergence_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].delta_divergence_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].delta_divergence_pro_enabled)

    async def test_partial_footprint_merges_with_full_history_cvd_and_ohlcv(self) -> None:
        svc = DeltaDivergenceService()
        base = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        ohlcv = [
            {"time": base + i * 300, "open": 100.0 + i * 0.1, "high": 101.0 + i * 0.1, "low": 99.5 + i * 0.1, "close": 100.5 + i * 0.1, "volume": 100.0}
            for i in range(60)
        ]
        cvd_points = [
            {"time": base + i * 300, "delta": 20.0, "value": (i + 1) * 20.0}
            for i in range(60)
        ]
        # Only last 15 bars recorded in footprint_recorder
        fp_recent = [
            {"time": base + i * 300, "open": 100.0 + i * 0.1, "high": 101.0 + i * 0.1, "low": 99.5 + i * 0.1, "close": 100.5 + i * 0.1, "totalVolume": 150.0, "totalDelta": -50.0}
            for i in range(45, 60)
        ]

        fp_payload = {"symbol": "BTC/USDT", "exchange": "binance", "interval": "5m", "tick_step": 0.5, "candles": fp_recent}
        with (
            patch("app.services.delta_divergence_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=fp_payload)),
            patch("app.services.delta_divergence_service.orderflow_cvd_service.get_cvd_series", new=AsyncMock(return_value={"points": cvd_points, "isTrueDelta": True})),
            patch("app.services.delta_divergence_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=ohlcv)),
        ):
            res = await svc.detect_delta_divergence_with_meta("BTC/USDT", "binance", "5m", candles=160)

        self.assertEqual(res["meta"]["source"], "footprint+taker_cvd")
        self.assertEqual(res["meta"]["candle_count"], 60)
        self.assertTrue(res["meta"]["is_true_delta"])

    async def test_empty_footprint_dict_response_does_not_raise_str_get_error(self) -> None:
        svc = DeltaDivergenceService()
        base = int(datetime(2026, 12, 3, 0, 0, tzinfo=timezone.utc).timestamp())
        ohlcv = [
            {"time": base + i * 300, "open": 0.38, "high": 0.39, "low": 0.37, "close": 0.385, "volume": 50000.0}
            for i in range(30)
        ]
        cvd_points = [
            {"time": base + i * 300, "delta": 1200.0, "value": (i + 1) * 1200.0}
            for i in range(30)
        ]
        empty_fp_dict = {"symbol": "DOGE/FDUSD", "exchange": "binance", "interval": "5m", "tick_step": 0.0, "candles": []}

        with (
            patch("app.services.delta_divergence_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=empty_fp_dict)),
            patch("app.services.delta_divergence_service.orderflow_cvd_service.get_cvd_series", new=AsyncMock(return_value={"points": cvd_points, "isTrueDelta": True})),
            patch("app.services.delta_divergence_service.market_depth_service.fetch_ohlcv", new=AsyncMock(return_value=ohlcv)),
        ):
            res = await svc.detect_delta_divergence_with_meta("DOGE/FDUSD", "binance", "5m", candles=160)

        self.assertTrue(res["meta"]["supported"])
        self.assertIsNone(res["meta"]["reason"])
        self.assertEqual(res["meta"]["source"], "binance_taker_cvd")
        self.assertEqual(res["meta"]["candle_count"], 30)


if __name__ == "__main__":
    unittest.main()
