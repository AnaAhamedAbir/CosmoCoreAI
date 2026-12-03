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
from app.services.footprint_imbalance_service import FootprintImbalanceService
from app.services.advanced_metrics_service import advanced_metrics_service


class TestFootprintImbalanceService(unittest.IsolatedAsyncioTestCase):
    async def test_diagonal_stacked_zones_and_mitigation(self):
        service = FootprintImbalanceService()
        # Candle 1: 3 contiguous Ask (Buy) diagonal imbalances at 95010, 95020, 95030
        # Candle 2: stays above 95010 -> zone remains UNMITIGATED
        # Candle 3: Bearish 3-stack at 95060..95040, plus Candle 4 sweeps 95060 -> mitigates sell zone
        mock_fp = {
            "symbol": "BTC/USDT:USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 10.0,
            "candles": [
                {
                    "time": 1700000000,
                    "low": 95000.0,
                    "high": 95035.0,
                    "ticks": [
                        {"price": 95030.0, "bidVolume": 2.0, "askVolume": 20.0, "isStackedImbalance": True},
                        {"price": 95020.0, "bidVolume": 3.0, "askVolume": 25.0, "isStackedImbalance": True},
                        {"price": 95010.0, "bidVolume": 2.0, "askVolume": 18.0, "isStackedImbalance": True},
                        {"price": 95000.0, "bidVolume": 4.0, "askVolume": 4.0},
                    ],
                },
                {
                    "time": 1700000300,
                    "low": 95025.0,  # > 95010 so buy stack stays unmitigated
                    "high": 95070.0,
                    "ticks": [
                        {"price": 95070.0, "bidVolume": 3.0, "askVolume": 3.0},
                        {"price": 95060.0, "bidVolume": 22.0, "askVolume": 2.0, "isStackedImbalance": True},
                        {"price": 95050.0, "bidVolume": 24.0, "askVolume": 3.0, "isStackedImbalance": True},
                        {"price": 95040.0, "bidVolume": 19.0, "askVolume": 2.0, "isStackedImbalance": True},
                    ],
                },
                {
                    "time": 1700000600,
                    "low": 95020.0,
                    "high": 95065.0,  # >= 95060 -> mitigates sell stack
                    "ticks": [
                        {"price": 95050.0, "bidVolume": 5.0, "askVolume": 5.0},
                        {"price": 95040.0, "bidVolume": 5.0, "askVolume": 5.0},
                    ],
                },
            ],
        }

        with patch("app.services.footprint_imbalance_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.footprint_imbalance_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            res = await service.detect_imbalances_with_meta(
                symbol="BTC/USDT:USDT",
                exchange_id="binance",
                interval="5m",
                imbalance_ratio=3.0,
                stacked_count=3,
                include_stacked_zones=True,
            )

        self.assertTrue(res["meta"]["supported"])
        self.assertEqual(res["meta"]["source"], "footprint_clusters")
        self.assertEqual(res["meta"]["unmitigated_zone_count"], 1)
        self.assertEqual(res["meta"]["mitigated_zone_count"], 1)

        zones = {z["side"]: z for z in res["stacked_zones"]}
        self.assertFalse(zones["buy"]["mitigated"])
        self.assertEqual(zones["buy"]["count"], 3)
        self.assertTrue(zones["sell"]["mitigated"])
        self.assertEqual(zones["sell"]["mitigated_time"], 1700000600)

    async def test_dust_trade_does_not_trigger_999_max_imb(self):
        service = FootprintImbalanceService()
        # Level 95010 has tiny 0.01 buy vs 0 sell (dust), while 95020 has huge 50 buy vs 10 sell at 95010
        mock_fp = {
            "symbol": "BTC/USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 10.0,
            "candles": [
                {
                    "time": 1700000000,
                    "low": 95000.0,
                    "high": 95030.0,
                    "ticks": [
                        {"price": 95030.0, "bidVolume": 40.0, "askVolume": 40.0},
                        {"price": 95020.0, "bidVolume": 10.0, "askVolume": 80.0},
                        {"price": 95010.0, "bidVolume": 10.0, "askVolume": 0.01},
                        {"price": 95000.0, "bidVolume": 0.0, "askVolume": 0.02},  # tiny dust
                    ],
                },
                {
                    "time": 1700000300,
                    "low": 95000.0,
                    "high": 95030.0,
                    "ticks": [
                        {"price": 95020.0, "bidVolume": 20.0, "askVolume": 20.0},
                        {"price": 95010.0, "bidVolume": 20.0, "askVolume": 20.0},
                    ],
                },
            ],
        }

        with patch("app.services.footprint_imbalance_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.footprint_imbalance_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            res = await service.detect_imbalances_with_meta("BTC/USDT", "binance", "5m")

        prices = [r["price"] for r in res["rows"]]
        self.assertIn(95020.0, prices)
        self.assertNotIn(95000.0, prices)  # dust filtered out by min_meaningful_vol

    async def test_sub_cent_fallback_and_oanda_cme_and_plans(self):
        service = FootprintImbalanceService()

        oanda_res = await service.detect_imbalances_with_meta("EUR_USD", "oanda", "5m")
        self.assertFalse(oanda_res["meta"]["supported"])
        self.assertEqual(oanda_res["rows"], [])

        with patch("app.services.footprint_imbalance_service.cme_futures_feed_adapter.bridge_ws_url", ""), \
             patch("app.services.footprint_imbalance_service.cme_futures_feed_adapter.databento_key", ""):
            cme_res = await service.detect_imbalances_with_meta("ES/USD:CME", "cme", "5m")
        self.assertFalse(cme_res["meta"]["supported"])

        # Sub-cent PEPE fallback trades (adjacent adaptive steps: 2e-9 apart at 0.000008)
        trades = [
            {"price": 0.000008000, "amount": 500_000.0, "side": "sell"},
            {"price": 0.000008002, "amount": 3_000_000.0, "side": "buy"},
            {"price": 0.000008004, "amount": 400_000.0, "side": "sell"},
        ]
        mock_redis = MagicMock()
        mock_redis.lrange = AsyncMock(return_value=[json.dumps(t) for t in trades * 4])

        with patch("app.services.footprint_imbalance_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.footprint_imbalance_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value={"candles": [], "tick_step": 0.0})), \
             patch("app.services.delta_profile_service.redis_manager.get_redis", return_value=mock_redis):
            pepe_res = await service.detect_imbalances_with_meta("PEPE/USDT", "binance", "1m")

        self.assertTrue(pepe_res["meta"]["supported"])
        self.assertLess(pepe_res["meta"]["tick_step"], 0.0001)
        self.assertGreaterEqual(len(pepe_res["rows"]), 1)

        # Verify SaaS plan gates
        self.assertFalse(PLAN_CATALOG["free"].footprint_imbalance_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].footprint_imbalance_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].footprint_imbalance_pro_enabled)

    async def test_advanced_metrics_service_delegation(self):
        mock_fp = {
            "symbol": "ETH/USDT",
            "exchange": "binance",
            "interval": "5m",
            "tick_step": 1.0,
            "candles": [
                {
                    "time": 1700000000,
                    "low": 3200.0,
                    "high": 3201.0,
                    "ticks": [
                        {"price": 3201.0, "bidVolume": 1.0, "askVolume": 20.0},
                        {"price": 3200.0, "bidVolume": 2.0, "askVolume": 2.0},
                    ],
                },
                {
                    "time": 1700000300,
                    "low": 3200.0,
                    "high": 3201.0,
                    "ticks": [
                        {"price": 3201.0, "bidVolume": 2.0, "askVolume": 2.0},
                        {"price": 3200.0, "bidVolume": 2.0, "askVolume": 2.0},
                    ],
                },
            ],
        }
        with patch("app.services.footprint_imbalance_service.market_data_streamer.start_streaming", new=AsyncMock()), \
             patch("app.services.footprint_imbalance_service.footprint_recorder.get_footprint_candles", new=AsyncMock(return_value=mock_fp)):
            rows = await advanced_metrics_service.detect_footprint_imbalances("ETH/USDT", "binance", 1000)

        self.assertIsInstance(rows, list)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["price"], 3201.0)
        self.assertEqual(rows[0]["type"], "buy_imbalance")


if __name__ == "__main__":
    unittest.main()
