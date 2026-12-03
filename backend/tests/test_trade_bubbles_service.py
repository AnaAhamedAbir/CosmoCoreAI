import math
import sys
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
from app.services.trade_bubbles_service import TradeBubblesService
from app.services.advanced_metrics_service import advanced_metrics_service


class TestTradeBubblesService(unittest.IsolatedAsyncioTestCase):
    async def test_candle_alignment_notional_zscore_and_sweep_clustering(self):
        service = TradeBubblesService()
        base_ms = 1700000100_000  # inside 5m bucket 1700000100 -> 1700000100 % 300 == 0? wait:
        # 1700000100 // 300 * 300 = 1700000100 (since 1700000100 / 300 = 5666667.0)
        # Put 18 small retail trades (~0.01 BTC) and 2 large buy fills + 1 huge sell print in next candle
        trades = [
            {
                "id": f"small_{i}",
                "timestamp": base_ms + i * 1000,
                "price": 50000.0 + (i % 3),
                "amount": 0.01,
                "side": "buy" if i % 2 == 0 else "sell",
            }
            for i in range(18)
        ]
        # 2 institutional buy prints at nearly same price inside same 5m candle -> should cluster into 1 sweep bubble
        trades.append({
            "id": "whale_b1",
            "timestamp": base_ms + 45_000,
            "price": 50002.0,
            "amount": 5.0,  # $250,010
            "side": "buy",
        })
        trades.append({
            "id": "whale_b2",
            "timestamp": base_ms + 46_000,
            "price": 50004.0,
            "amount": 7.0,  # $350,028 -> clustered = 12 BTC ($600,038), print_count=2
            "side": "buy",
        })
        # 1 huge sell print in next 5m candle (+312s)
        trades.append({
            "id": "whale_s1",
            "timestamp": base_ms + 312_000,
            "price": 50100.0,
            "amount": 4.0,  # $200,400
            "side": "sell",
        })

        with patch.object(service, "_fetch_trades", new=AsyncMock(return_value=(trades, "redis_trades"))):
            res = await service.detect_trade_bubbles_with_meta(
                symbol="BTC/USDT:USDT",
                exchange_id="binance",
                interval="5m",
                percentile=90.0,
                cluster_sweeps=True,
            )

        rows = res["rows"]
        meta = res["meta"]
        self.assertTrue(meta["supported"])
        self.assertEqual(meta["source"], "redis_trades")
        self.assertEqual(len(rows), 2)
        buy_bubble = rows[0]
        sell_bubble = rows[1]
        # Aligned strictly to 5m candle buckets!
        self.assertEqual(buy_bubble["time"] % 300, 0)
        self.assertEqual(sell_bubble["time"] % 300, 0)
        self.assertEqual(sell_bubble["time"] - buy_bubble["time"], 300)
        self.assertEqual(buy_bubble["print_count"], 2)
        self.assertAlmostEqual(buy_bubble["volume"], 12.0, places=4)
        self.assertGreater(buy_bubble["notional_usd"], 599000.0)
        self.assertEqual(buy_bubble["tier"], "whale")
        self.assertGreater(buy_bubble["z_score"], 2.0)
        self.assertGreater(meta["net_delta_usd"], 390000.0)
        self.assertEqual(meta["sweep_count"], 1)

    async def test_min_notional_filter_unclustered_and_bad_rows(self):
        service = TradeBubblesService()
        base_ms = 1700000100_000
        trades = [
            {"id": "dup", "timestamp": base_ms + 1000, "price": 100.0, "amount": 50.0, "side": "buy"},   # $5k
            {"id": "dup", "timestamp": base_ms + 1000, "price": 100.0, "amount": 50.0, "side": "buy"},   # duplicate ignored
            {"id": "bad1", "timestamp": None, "price": float("nan"), "amount": 10.0, "side": "buy"},
            {"id": "bad2", "timestamp": base_ms + 2000, "price": 100.0, "amount": 0.0, "side": "sell"},
            {"id": "mid", "timestamp": base_ms + 3000, "price": 100.0, "amount": 600.0, "side": "sell"},  # $60k
            {"id": "big", "datetime": "2023-11-14T22:15:10Z", "price": 100.0, "amount": 1500.0, "side": "buy"},  # $150k ISO dt
        ]
        # Add small baseline trades
        for i in range(20):
            trades.append({"id": f"r{i}", "timestamp": base_ms + i * 500, "price": 100.0, "amount": 1.0, "side": "buy"})

        with patch.object(service, "_fetch_trades", new=AsyncMock(return_value=(trades, "binance_aggTrades"))):
            res = await service.detect_trade_bubbles_with_meta(
                symbol="SOL/USDT",
                exchange_id="binance",
                interval="5m",
                percentile=90.0,
                min_notional_usd=100000.0,
                cluster_sweeps=False,
            )

        rows = res["rows"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["side"], "buy")
        self.assertAlmostEqual(rows[0]["notional_usd"], 150000.0, places=2)
        self.assertEqual(rows[0]["print_count"], 1)
        self.assertTrue(rows[0]["time"] > 0 and rows[0]["time"] % 300 == 0)

    async def test_sub_cent_oanda_cme_and_plans(self):
        service = TradeBubblesService()
        # OANDA unsupported
        oanda_res = await service.detect_trade_bubbles_with_meta("EUR/USD", exchange_id="oanda", interval="5m")
        self.assertFalse(oanda_res["meta"]["supported"])
        self.assertEqual(oanda_res["rows"], [])

        # CME unconfigured
        with patch("app.services.trade_bubbles_service.cme_futures_feed_adapter") as mock_cme:
            mock_cme.is_configured = False
            cme_res = await service.detect_trade_bubbles_with_meta("ES=F", exchange_id="cme", interval="5m")
            self.assertFalse(cme_res["meta"]["supported"])

        # Sub-cent PEPE precision preserved
        pepe_trades = [
            {"id": f"p{i}", "timestamp": 1700000100_000 + i * 1000, "price": 0.00001234, "amount": 1_000_000.0, "side": "buy"}
            for i in range(19)
        ] + [
            {"id": "p_whale", "timestamp": 1700000125_000, "price": 0.00001239, "amount": 2_000_000_000.0, "side": "sell"}
        ]
        with patch.object(service, "_fetch_trades", new=AsyncMock(return_value=(pepe_trades, "redis_trades"))):
            pepe_res = await service.detect_trade_bubbles_with_meta("PEPE/USDT", exchange_id="binance", interval="5m", percentile=95.0)
        self.assertEqual(len(pepe_res["rows"]), 1)
        self.assertTrue(math.isclose(pepe_res["rows"][0]["price"], 0.00001239, rel_tol=1e-4))
        self.assertGreater(pepe_res["rows"][0]["notional_usd"], 20000.0)

        # Plan catalog flags
        self.assertFalse(PLAN_CATALOG["free"].trade_bubbles_pro_enabled)
        self.assertTrue(PLAN_CATALOG["pro"].trade_bubbles_pro_enabled)
        self.assertTrue(PLAN_CATALOG["enterprise"].trade_bubbles_pro_enabled)

    async def test_advanced_metrics_service_delegation(self):
        sample_trades = [
            {"id": f"t{i}", "timestamp": 1700000100_000 + i * 1000, "price": 100.0, "amount": 1.0 if i < 19 else 50.0, "side": "buy"}
            for i in range(20)
        ]
        with patch("app.services.trade_bubbles_service.trade_bubbles_service._fetch_trades", new=AsyncMock(return_value=(sample_trades, "redis_trades"))):
            res = await advanced_metrics_service.calculate_trade_bubbles_with_meta("ETH/USDT", "binance", interval="1m")
            rows = await advanced_metrics_service.calculate_trade_bubbles("ETH/USDT", "binance", interval="1m")

        self.assertGreaterEqual(len(res["rows"]), 1)
        self.assertEqual(len(rows), len(res["rows"]))
        self.assertIn("net_delta_usd", res["meta"])

    async def test_uniform_retail_trades_do_not_form_fake_sweep_bubbles(self):
        service = TradeBubblesService()
        # 50 identical $10 retail trades in the same 5m candle -> must NOT aggregate into a fake $500 block
        flat_trades = [
            {"id": f"flat{i}", "timestamp": 1700000100_000 + i * 100, "price": 100.0, "amount": 0.1, "side": "buy"}
            for i in range(50)
        ]
        with patch.object(service, "_fetch_trades", new=AsyncMock(return_value=(flat_trades, "redis_trades"))):
            res = await service.detect_trade_bubbles_with_meta(
                symbol="SOL/USDT",
                exchange_id="binance",
                interval="5m",
                percentile=95.0,
                cluster_sweeps=True,
            )

        self.assertEqual(res["rows"], [])
        self.assertTrue(res["meta"]["supported"])
        self.assertEqual(res["meta"]["bubble_count"], 0)


if __name__ == "__main__":
    unittest.main()
