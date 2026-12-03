import json
import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


def _install_optional_stubs() -> None:
    """Provide minimal stubs only for third-party / infra modules absent in standalone Windows runs."""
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
        aio_mod = types.ModuleType("aiohttp")
        aio_mod.ClientSession = object
        aio_mod.ClientTimeout = lambda *a, **kw: None
        aio_mod.WSMsgType = SimpleNamespace(TEXT="TEXT")
        sys.modules.setdefault("aiohttp", aio_mod)


_install_optional_stubs()

from app.core.plans import PLAN_CATALOG
from app.services.delta_profile_service import DeltaProfileService
from app.services.advanced_metrics_service import advanced_metrics_service


class TestDeltaProfileService(unittest.IsolatedAsyncioTestCase):
    async def test_aggregates_footprint_clusters(self):
        service = DeltaProfileService()
        mock_fp = {
            "symbol": "BTC/USDT:USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 10.0,
            "candles": [
                {
                    "time": 1700000000,
                    "ticks": [
                        {"price": 95000.0, "bidVolume": 4.0, "askVolume": 10.0},
                        {"price": 95010.0, "bidVolume": 12.0, "askVolume": 3.0},
                    ],
                },
                {
                    "time": 1700000300,
                    "ticks": [
                        {"price": 95000.0, "bidVolume": 1.0, "askVolume": 5.0},
                    ],
                },
            ],
        }

        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            result = await service.calculate_delta_profile_with_meta(
                symbol="BTC/USDT:USDT",
                exchange_id="binance",
                interval="5m",
                candles=120,
            )

        rows = {r["price"]: r for r in result["rows"]}
        self.assertEqual(result["meta"]["source"], "footprint_clusters")
        self.assertTrue(result["meta"]["supported"])
        self.assertEqual(result["meta"]["candle_count"], 2)
        self.assertEqual(result["meta"]["tick_step"], 10.0)

        self.assertEqual(rows[95000.0]["buy_vol"], 15.0)
        self.assertEqual(rows[95000.0]["sell_vol"], 5.0)
        self.assertEqual(rows[95000.0]["delta"], 10.0)

        self.assertEqual(rows[95010.0]["buy_vol"], 3.0)
        self.assertEqual(rows[95010.0]["sell_vol"], 12.0)
        self.assertEqual(rows[95010.0]["delta"], -9.0)

        self.assertEqual(result["meta"]["poc_price"], 95000.0)
        self.assertEqual(result["meta"]["dpoc_price"], 95000.0)
        self.assertEqual(result["meta"]["net_delta"], 1.0)

    async def test_sub_cent_adaptive_tick_no_001_collapse(self):
        service = DeltaProfileService()
        trades = [
            {
                "price": 0.00000810 + (i % 5) * 0.00000010,
                "amount": 1_000_000.0,
                "side": "buy" if i % 2 == 0 else "sell",
            }
            for i in range(20)
        ]
        mock_redis = MagicMock()
        mock_redis.lrange = AsyncMock(return_value=[json.dumps(t) for t in trades])

        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value={"candles": [], "tick_step": 0.0})), \
             patch("app.services.delta_profile_service.redis_manager.get_redis", return_value=mock_redis):
            result = await service.calculate_delta_profile_with_meta(
                symbol="PEPE/USDT",
                exchange_id="binance",
                interval="1m",
            )

        self.assertGreaterEqual(len(result["rows"]), 3)
        self.assertLess(result["meta"]["tick_step"], 0.0001)
        self.assertEqual(result["meta"]["source"], "redis_trades")

    async def test_oanda_and_unconfigured_cme_graceful(self):
        service = DeltaProfileService()

        oanda_res = await service.calculate_delta_profile_with_meta("EUR_USD", "oanda", "5m")
        self.assertEqual(oanda_res["rows"], [])
        self.assertFalse(oanda_res["meta"]["supported"])

        with patch("app.services.delta_profile_service.cme_futures_feed_adapter.bridge_ws_url", ""), \
             patch("app.services.delta_profile_service.cme_futures_feed_adapter.databento_key", ""):
            cme_res = await service.calculate_delta_profile_with_meta("ES/USD:CME", "cme", "5m")
        self.assertEqual(cme_res["rows"], [])
        self.assertFalse(cme_res["meta"]["supported"])

    async def test_advanced_metrics_service_delegation_backward_compatible(self):
        mock_fp = {
            "symbol": "ETH/USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 1.0,
            "candles": [
                {
                    "time": 1700000000,
                    "ticks": [
                        {"price": 3200.0, "bidVolume": 2.0, "askVolume": 6.0},
                    ],
                },
                {
                    "time": 1700000300,
                    "ticks": [
                        {"price": 3200.0, "bidVolume": 1.0, "askVolume": 2.0},
                    ],
                },
            ],
        }
        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            rows = await advanced_metrics_service.calculate_delta_profile("ETH/USDT", "binance", 1000)

        self.assertIsInstance(rows, list)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["price"], 3200.0)
        self.assertEqual(rows[0]["buy_vol"], 8.0)
        self.assertEqual(rows[0]["sell_vol"], 3.0)
        self.assertEqual(rows[0]["delta"], 5.0)

    async def test_thin_cold_start_cluster_falls_back_to_recent_trades(self):
        service = DeltaProfileService()
        thin_fp = {
            "symbol": "SOL/USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 0.05,
            "candles": [
                {
                    "time": 1700000000,
                    "ticks": [
                        {"price": 150.0, "bidVolume": 1.0, "askVolume": 2.0},
                    ],
                }
            ],
        }
        trades = [
            {"price": 150.0 + (i % 6) * 0.05, "amount": 10.0, "side": "buy" if i % 2 == 0 else "sell"}
            for i in range(15)
        ]
        mock_redis = MagicMock()
        mock_redis.lrange = AsyncMock(return_value=[json.dumps(t) for t in trades])

        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=thin_fp)), \
             patch("app.services.delta_profile_service.redis_manager.get_redis", return_value=mock_redis):
            result = await service.calculate_delta_profile_with_meta("SOL/USDT", "binance", "5m")

        self.assertEqual(result["meta"]["source"], "redis_trades")
        self.assertGreaterEqual(len(result["rows"]), 4)

    async def test_visible_range_developing_dpoc_and_tick_mult(self):
        service = DeltaProfileService()
        mock_fp = {
            "symbol": "BTC/USDT:USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 10.0,
            "candles": [
                {
                    "time": 1700000000,
                    "ticks": [
                        {"price": 95000.0, "bidVolume": 10.0, "askVolume": 1.0},
                    ],
                },
                {
                    "time": 1700000300,
                    "ticks": [
                        {"price": 95020.0, "bidVolume": 1.0, "askVolume": 20.0},
                        {"price": 95030.0, "bidVolume": 25.0, "askVolume": 24.0},
                    ],
                },
                {
                    "time": 1700000900,
                    "ticks": [
                        {"price": 95040.0, "bidVolume": 1.0, "askVolume": 50.0},
                    ],
                },
            ],
        }

        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            result = await service.calculate_delta_profile_with_meta(
                symbol="BTC/USDT:USDT",
                exchange_id="binance",
                interval="5m",
                scope="visible",
                from_ts=1700000100,
                until_ts=1700000500,
                tick_mult=2.0,
                include_developing_dpoc=True,
            )

        meta = result["meta"]
        self.assertEqual(meta["scope"], "visible")
        self.assertEqual(meta["tick_step"], 20.0)
        # Candle 1700000000 is within 1 interval (300s) padding, 1700000900 is outside
        self.assertEqual(meta["candle_count"], 2)
        self.assertGreaterEqual(len(meta["developing_dpoc"]), 1)
        self.assertGreater(meta["vah_price"], 0.0)
        self.assertGreater(meta["val_price"], 0.0)

    async def test_extremes_absorption_and_plan_entitlements(self):
        service = DeltaProfileService()
        mock_fp = {
            "symbol": "BTC/USDT:USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 10.0,
            "candles": [
                {
                    "time": 1700000000,
                    "ticks": [
                        {"price": 95000.0, "bidVolume": 2.0, "askVolume": 2.0},
                        {"price": 95010.0, "bidVolume": 3.0, "askVolume": 3.0},
                        {"price": 95020.0, "bidVolume": 60.0, "askVolume": 58.0},  # high vol balanced -> absorption
                        {"price": 95030.0, "bidVolume": 1.0, "askVolume": 30.0},  # high directional -> extreme
                    ],
                },
                {
                    "time": 1700000300,
                    "ticks": [
                        {"price": 95040.0, "bidVolume": 2.0, "askVolume": 2.0},
                    ],
                },
            ],
        }

        with patch("app.services.delta_profile_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.delta_profile_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            result = await service.calculate_delta_profile_with_meta(
                symbol="BTC/USDT:USDT",
                exchange_id="binance",
                interval="5m",
            )

        rows = {r["price"]: r for r in result["rows"]}
        self.assertTrue(rows[95020.0]["is_absorption"])
        self.assertTrue(rows[95030.0]["is_extreme"])
        self.assertIn(95020.0, result["meta"]["absorption_levels"])
        self.assertIn(95030.0, result["meta"]["extreme_levels"])
        self.assertEqual(result["meta"]["delta_skew"], "bullish_top")

        self.assertFalse(PLAN_CATALOG["free"].delta_profile_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].delta_profile_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].delta_profile_pro_enabled)


if __name__ == "__main__":
    unittest.main()
