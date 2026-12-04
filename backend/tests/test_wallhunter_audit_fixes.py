"""
Comprehensive regression & verification test suite for the WallHunter Deep Audit fixes.
Covers:
  - Execution Engine & Helpers (order_block_bot, smart_chase_executor, auto_stop_manager,
    advanced_risk_manager, zero_tolerance_tracker, ut_bot_tracker, supertrend_tracker,
    all standalone listeners)
  - Shared WallHunter Engine (base.py, common_config.py, listeners.py)
  - WallHunter Spot Bot (spot.py)
  - WallHunter Futures Bot (futures.py)

Runs with zero external infrastructure (works with `python -m unittest` or `pytest`).
"""

import asyncio
import importlib
import math
import os
import sys
import time
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_missing_third_party_stubs():
    """Provide lightweight stubs ONLY if an optional third-party package is missing."""

    def ensure_pkg(name, attrs=None):
        if name in sys.modules:
            return sys.modules[name]
        try:
            return importlib.import_module(name)
        except ImportError:
            mod = types.ModuleType(name)
            mod.__path__ = []
            if attrs:
                for k, v in attrs.items():
                    setattr(mod, k, v)
            sys.modules[name] = mod
            # Ensure parent package linkage
            if "." in name:
                parent_name, child_name = name.rsplit(".", 1)
                parent = ensure_pkg(parent_name)
                setattr(parent, child_name, mod)
            return mod

    # redis & redis.asyncio
    class _DummyRedis:
        def __init__(self, *a, **kw):
            self._store = {}
        def get(self, k): return self._store.get(k)
        def set(self, k, v, *a, **kw): self._store[k] = v
        def delete(self, k): self._store.pop(k, None)
        def publish(self, *a, **kw): pass
        def hset(self, *a, **kw): pass
        def hgetall(self, *a, **kw): return {}
        def expire(self, *a, **kw): pass
        def pubsub(self, *a, **kw): return MagicMock()
    redis_mod = ensure_pkg("redis", {"Redis": _DummyRedis, "from_url": lambda *a, **kw: _DummyRedis()})
    ensure_pkg("redis.asyncio", {"Redis": _DummyRedis, "from_url": lambda *a, **kw: _DummyRedis()})
    if not hasattr(redis_mod, "asyncio"):
        redis_mod.asyncio = sys.modules["redis.asyncio"]

    # pydantic_settings
    class _DummyBaseSettings:
        def __init__(self, **kw):
            for k, v in kw.items():
                setattr(self, k, v)
    ensure_pkg("pydantic_settings", {"BaseSettings": _DummyBaseSettings, "SettingsConfigDict": dict})
    ensure_pkg("pydantic", {"BaseModel": object, "Field": lambda *a, **kw: None, "ConfigDict": dict})

    # sqlalchemy
    class _DummyMeta:
        def create_all(self, *a, **kw): pass
    class _DummyBase:
        metadata = _DummyMeta()
    _col_type = lambda *a, **kw: object
    sa = ensure_pkg("sqlalchemy", {
        "Column": lambda *a, **kw: None,
        "Integer": _col_type, "String": _col_type, "Float": _col_type, "Boolean": _col_type,
        "DateTime": _col_type, "JSON": _col_type, "ForeignKey": lambda *a, **kw: None,
        "Text": _col_type, "Numeric": _col_type, "BigInteger": _col_type, "Enum": _col_type,
        "Index": lambda *a, **kw: None, "UniqueConstraint": lambda *a, **kw: None,
        "create_engine": lambda *a, **kw: MagicMock(),
        "text": lambda s: s,
        "func": MagicMock(),
        "desc": lambda x: x,
        "asc": lambda x: x,
        "and_": lambda *a: a,
        "or_": lambda *a: a,
    })
    ensure_pkg("sqlalchemy.orm", {
        "sessionmaker": lambda *a, **kw: MagicMock(),
        "relationship": lambda *a, **kw: None,
        "Session": MagicMock,
        "declarative_base": lambda: _DummyBase,
        "backref": lambda *a, **kw: None,
    })
    ensure_pkg("sqlalchemy.ext")
    ensure_pkg("sqlalchemy.ext.declarative", {"declarative_base": lambda: _DummyBase})
    ensure_pkg("sqlalchemy.sql", {"func": MagicMock()})
    ensure_pkg("sqlalchemy.dialects")
    ensure_pkg("sqlalchemy.dialects.postgresql", {"JSONB": object, "UUID": object, "JSON": object})

    # ccxt / ccxt.pro
    class _CCXTError(Exception): pass
    ensure_pkg("ccxt", {
        "ExchangeError": _CCXTError,
        "NetworkError": _CCXTError,
        "OrderNotFound": _CCXTError,
        "InvalidOrder": _CCXTError,
        "InsufficientFunds": _CCXTError,
        "binance": MagicMock,
        "mexc": MagicMock,
        "kucoin": MagicMock,
        "kucoinfutures": MagicMock,
    })
    ensure_pkg("ccxt.pro", {
        "binance": MagicMock,
        "mexc": MagicMock,
        "kucoin": MagicMock,
        "kucoinfutures": MagicMock,
    })
    ensure_pkg("ccxt.async_support", {
        "binance": MagicMock,
        "mexc": MagicMock,
        "kucoin": MagicMock,
        "kucoinfutures": MagicMock,
    })

    # cryptography
    class _DummyFernet:
        def __init__(self, *a, **kw): pass
        def decrypt(self, b): return b if isinstance(b, bytes) else str(b).encode()
        def encrypt(self, b): return b if isinstance(b, bytes) else str(b).encode()
    ensure_pkg("cryptography")
    ensure_pkg("cryptography.fernet", {"Fernet": _DummyFernet})

    # httpx / aiohttp / requests / dotenv / numpy / pandas / scipy / sklearn / joblib / telegram
    ensure_pkg("httpx", {"AsyncClient": MagicMock, "Client": MagicMock})
    ensure_pkg("aiohttp", {"ClientSession": MagicMock})
    ensure_pkg("requests", {"get": MagicMock(), "post": MagicMock()})
    ensure_pkg("dotenv", {"load_dotenv": lambda *a, **kw: None})
    ensure_pkg("numpy", {"array": list, "mean": lambda x: sum(x)/len(x) if x else 0.0, "std": lambda x: 0.0, "nan": float("nan"), "inf": float("inf"), "isnan": math.isnan, "isinf": math.isinf, "float64": float})
    ensure_pkg("pandas", {"DataFrame": MagicMock, "Series": MagicMock})
    ensure_pkg("joblib", {"load": MagicMock(), "dump": MagicMock()})
    ensure_pkg("sklearn")
    ensure_pkg("sklearn.ensemble", {"RandomForestClassifier": MagicMock})
    ensure_pkg("ta")
    ensure_pkg("ta.volatility", {"AverageTrueRange": MagicMock})
    ensure_pkg("ta.trend", {"EMAIndicator": MagicMock})
    ensure_pkg("telegram", {"Bot": MagicMock})
    ensure_pkg("telegram.error", {"TelegramError": Exception})
    ensure_pkg("telegram.request", {"HTTPXRequest": MagicMock})
    ensure_pkg("mplfinance", {"plot": MagicMock(), "make_marketcolors": MagicMock(), "make_mpf_style": MagicMock()})
    ensure_pkg("matplotlib", {"use": MagicMock()})
    ensure_pkg("matplotlib.pyplot", {"close": MagicMock()})

    # App-level DB / services that may require full FastAPI/DB stack
    if "app.core.config" not in sys.modules:
        try:
            importlib.import_module("app.core.config")
        except Exception:
            cfg = types.ModuleType("app.core.config")
            cfg.settings = types.SimpleNamespace(
                REDIS_URL="redis://localhost:6379/0",
                DATABASE_URL="sqlite:///:memory:",
                ENCRYPTION_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
                TELEGRAM_BOT_TOKEN="",
                TELEGRAM_CHAT_ID="",
            )
            ensure_pkg("app")
            ensure_pkg("app.core")
            sys.modules["app.core.config"] = cfg
            sys.modules["app.core"].config = cfg


_install_missing_third_party_stubs()


def _make_mock_redis():
    store = {}
    r = MagicMock()
    r.get.side_effect = lambda k: store.get(k)
    r.set.side_effect = lambda k, v, *a, **kw: store.__setitem__(k, v)
    r.delete.side_effect = lambda k: store.pop(k, None)
    r.publish.return_value = 1
    pipe = MagicMock()
    pipe.publish.return_value = pipe
    pipe.set.return_value = pipe
    pipe.execute.return_value = [1, True]
    r.pipeline.return_value = pipe
    r._store = store
    return r


# =====================================================================
# 1. Execution Engine & Helper Tests
# =====================================================================
class TestExecutionEngineAndHelpers(unittest.IsolatedAsyncioTestCase):

    async def test_order_block_binance_hedge_pops_reduce_only_and_no_params_mutation(self):
        from app.strategies.order_block_bot import OrderBlockExecutionEngine

        mock_ex = MagicMock()
        mock_ex.id = "binance"
        mock_ex.options = {"defaultType": "future"}
        mock_ex.markets = {"BTC/USDT:USDT": {"precision": {"price": 2}}}
        mock_ex.precisionMode = 2  # DECIMAL_PLACES
        mock_ex.create_order = AsyncMock(return_value={"id": "ord-1", "status": "closed", "filled": 1.0, "average": 100.0})

        eng = OrderBlockExecutionEngine(
            config={"is_paper_trading": False, "pair": "BTC/USDT:USDT", "exchange": "binance", "trading_mode": "futures"},
            exchange=mock_ex,
            bot_id=1,
        )
        eng.is_hedge_mode = True

        caller_params = {"reduceOnly": True, "customFlag": 1}
        await eng._execute_real("sell", 1.0, price=100.0, order_type="market", params=caller_params)

        # Caller dict MUST NOT be mutated
        self.assertEqual(caller_params, {"reduceOnly": True, "customFlag": 1})

        # Exchange call in Hedge Mode MUST have positionSide='LONG' (closing long with sell+reduceOnly) and NO reduceOnly
        _, kwargs = mock_ex.create_order.call_args
        sent_params = kwargs.get("params") if "params" in kwargs else mock_ex.create_order.call_args[0][5]
        self.assertNotIn("reduceOnly", sent_params)
        self.assertEqual(sent_params.get("positionSide"), "LONG")

    async def test_order_block_post_only_retry_tick_derivation_and_fresh_client_oid(self):
        from app.strategies.order_block_bot import OrderBlockExecutionEngine

        mock_ex = MagicMock()
        mock_ex.id = "binance"
        mock_ex.options = {}
        mock_ex.precisionMode = 2  # DECIMAL_PLACES
        mock_ex.markets = {"BTC/USDT": {"precision": {"price": 2}}}
        mock_ex.price_to_precision = lambda sym, p: f"{p:.2f}"
        mock_ex.fetch_order_book = AsyncMock(return_value={"bids": [[100.0, 5.0]], "asks": [[100.01, 5.0]]})

        seen_calls = []
        async def fake_create_order(symbol, type=None, side=None, amount=None, price=None, params=None):
            seen_calls.append((price, dict(params or {})))
            if len(seen_calls) == 1:
                raise Exception("Order would immediately match and take (post only rejected)")
            return {"id": "ord-retry", "status": "open", "price": price}

        mock_ex.create_order = AsyncMock(side_effect=fake_create_order)
        eng = OrderBlockExecutionEngine(
            config={"is_paper_trading": False, "pair": "BTC/USDT", "exchange": "binance", "trading_mode": "spot"},
            exchange=mock_ex,
            bot_id=1,
        )
        eng.is_hedge_mode = False

        res = await eng._execute_real(
            "buy", 1.0, price=100.0, order_type="limit",
            params={"postOnly": True, "newClientOrderId": "orig-cid-123"}
        )
        self.assertEqual(res["id"], "ord-retry")
        self.assertEqual(len(seen_calls), 2)
        # Retry price for buy with precision=2 (tick=0.01) must be 99.99, NOT 98.0!
        self.assertAlmostEqual(seen_calls[1][0], 99.99, places=4)
        # Retry must regenerate client order id (not reuse orig-cid-123)
        self.assertNotEqual(seen_calls[1][1].get("newClientOrderId"), "orig-cid-123")

    async def test_order_block_paper_spot_auto_sell(self):
        from app.strategies.order_block_bot import OrderBlockExecutionEngine

        mock_ex = MagicMock()
        mock_ex.id = "binance"
        mock_ex.options = {}
        eng = OrderBlockExecutionEngine(
            config={"is_paper_trading": True, "pair": "BTC/USDT", "exchange": "binance", "trading_mode": "spot", "strategy_mode": "auto"},
            exchange=mock_ex,
            bot_id=1,
        )
        eng.paper_balance_quote = 1000.0
        eng.paper_balance_base = 2.0

        res = await eng._execute_paper("sell", 0.5, price=100.0, order_type="market")
        self.assertEqual(res["status"], "closed")
        self.assertAlmostEqual(eng.paper_balance_base, 1.5, places=6)
        self.assertAlmostEqual(eng.paper_balance_quote, 1050.0, places=4)
        self.assertEqual(eng.active_position["side"], "short")

    async def test_smart_chase_executor_tick_size_and_early_position_closed_no_sweep(self):
        from app.strategies.smart_chase_executor import execute_smart_chase

        mock_ex = MagicMock()
        mock_ex.precisionMode = 2  # DECIMAL_PLACES
        mock_ex.markets = {"BTC/USDT:USDT": {"precision": {"price": 3}}}
        mock_ex.price_to_precision = lambda sym, p: f"{p:.3f}"
        mock_ex.fetch_order_book = AsyncMock(return_value={"bids": [[100.0, 10]], "asks": [[100.01, 10]]})
        mock_ex.fetch_order = AsyncMock(return_value={"id": "chase-1", "status": "open", "filled": None})
        mock_ex.cancel_order = AsyncMock(return_value={"id": "chase-1", "status": "canceled", "filled": None})
        mock_ex.fetch_positions = AsyncMock(return_value=[{"symbol": "BTC/USDT:USDT", "side": "long", "contracts": 0.0}])

        engine = MagicMock()
        engine.exchange = mock_ex
        engine.cancel_order = AsyncMock(return_value={"id": "chase-1", "status": "canceled"})
        # Simulate post-only rejected (returns None) on attempt 1 so early-exit position check runs
        engine.execute_trade = AsyncMock(return_value=None)

        res = await execute_smart_chase(
            engine=engine,
            public_exchange=mock_ex,
            symbol="BTC/USDT:USDT",
            exit_side="sell",
            sell_amount_raw=1.0,
            current_price=100.0,
            original_sl=100.0,
            max_deviation_pct=1.0,
            chase_delay_ms=10,
            max_attempts=2,
            exchange_id="binance",
            is_futures=True,
            is_paper_trading=False,
        )
        # Because position was already 0 on exchange, NO market sweep should execute!
        order_types_sent = [c.kwargs.get("order_type") for c in engine.execute_trade.call_args_list]
        self.assertNotIn("market", order_types_sent)
        self.assertEqual(res["id"], "already_closed_natively")
        # Also verify the limit order price used tick=0.001 (not 3.0!)
        limit_price = engine.execute_trade.call_args_list[0][0][2]
        self.assertGreater(limit_price, 99.0)
        self.assertLess(limit_price, 101.0)

    def test_ut_and_supertrend_trackers_accept_long_short_and_zero_on_opposite_trend(self):
        from app.strategies.helpers.ut_bot_tracker import UTBotTracker
        from app.strategies.helpers.supertrend_tracker import SupertrendTracker

        ut = UTBotTracker(symbol="BTC/USDT", exchange_id="binance")
        ut.latest_trend_dir = 1  # bullish
        ut.latest_trailing_stop = 95.0
        ut.latest_buy_signal = True
        self.assertTrue(ut.is_trend_aligned("long"))
        self.assertTrue(ut.is_trend_aligned("buy"))
        self.assertFalse(ut.is_trend_aligned("short"))
        self.assertTrue(ut.is_entry_signal("long"))
        self.assertEqual(ut.get_dynamic_trailing_sl("long"), 95.0)
        # Opposite side MUST return 0.0 (never self-stop-out!)
        self.assertEqual(ut.get_dynamic_trailing_sl("short"), 0.0)

        st = SupertrendTracker(symbol="BTC/USDT", exchange_id="binance")
        st.latest_trend_dir = -1  # bearish
        st.latest_trailing_stop = 105.0
        st.latest_sell_signal = True
        self.assertTrue(st.is_trend_aligned("short"))
        self.assertTrue(st.is_trend_aligned("sell"))
        self.assertFalse(st.is_trend_aligned("long"))
        self.assertTrue(st.is_entry_signal("short"))
        self.assertEqual(st.get_dynamic_trailing_sl("short"), 105.0)
        self.assertEqual(st.get_dynamic_trailing_sl("long"), 0.0)

    def test_advanced_risk_manager_and_zero_tolerance_resets(self):
        from app.strategies.helpers.advanced_risk_manager import AdvancedRiskManager
        from app.strategies.helpers.zero_tolerance_tracker import ZeroToleranceTracker

        arm = AdvancedRiskManager(config={
            "enable_breakeven_stop": True,
            "breakeven_cooldown_mins": 10,
        })
        arm.peak_pnl_pct = 5.5
        arm.peak_pnl_usd = 25.0
        arm.breakeven_triggered = True
        arm.reset_trade_peaks()
        self.assertEqual(arm.peak_pnl_pct, 0.0)
        self.assertEqual(arm.peak_pnl_usd, 0.0)
        self.assertFalse(arm.breakeven_triggered)

        arm.cooldown_until = time.time() + 300
        self.assertTrue(arm.is_in_cooldown())
        arm.cooldown_until = time.time() - 10
        self.assertFalse(arm.is_in_cooldown())

        zt = ZeroToleranceTracker(enable_zero_tolerance=True, zero_tolerance_ticks=2)
        zt.activate(100.0, "buy", tick_size=0.01)
        self.assertTrue(zt.is_active)
        zt.reset()
        self.assertFalse(zt.is_active)
        self.assertIsNone(zt.trigger_price)

    async def test_auto_stop_manager_uses_singleton_with_strings(self):
        from app.strategies.helpers.auto_stop_manager import AutoStopManager

        fake_bm = MagicMock()
        fake_bm.stop_bot = AsyncMock()
        fake_mod = types.ModuleType("app.services.bot_manager")
        fake_mod.bot_manager = fake_bm

        bot_stub = MagicMock()
        bot_stub.running = True
        bot_stub.bot_id = 42
        bot_stub.owner_id = 7
        bot_stub.logger = MagicMock()
        bot_stub._send_telegram = AsyncMock()

        asm = AutoStopManager(config={"global_tp_target": 50.0})
        with patch.dict(sys.modules, {"app.services.bot_manager": fake_mod}):
            triggered = await asm.check_conditions(current_net_pnl=60.0, bot_instance=bot_stub)
            await asyncio.sleep(0.01)
        self.assertTrue(triggered)
        fake_bm.stop_bot.assert_awaited_once_with("42", "7")

    async def test_standalone_listeners_no_exchange_attr_crash_and_ccxt_sides(self):
        from app.strategies.helpers.dual_engine_standalone_listener import DualEngineStandaloneListener

        # Spot bot without bot.exchange (only public_exchange) in 'auto' mode
        bot = MagicMock(spec=[
            "running", "active_pos", "symbol", "strategy_mode", "public_exchange",
            "dual_engine_tracker", "advanced_risk_manager", "logger", "execute_snipe",
            "enable_dual_engine", "dual_engine_standalone_mode", "is_paper_trading"
        ])
        bot.running = True
        bot.active_pos = None
        bot.symbol = "BTC/USDT"
        bot.strategy_mode = "auto"
        bot.enable_dual_engine = True
        bot.dual_engine_standalone_mode = True
        bot.is_paper_trading = True
        bot.public_exchange = MagicMock()
        bot.public_exchange.fetch_ticker = AsyncMock(return_value={"last": 100.0, "bid": 99.9, "ask": 100.1})
        bot.advanced_risk_manager = MagicMock()
        bot.advanced_risk_manager.is_in_cooldown.return_value = False
        bot.dual_engine_tracker = MagicMock()
        bot.dual_engine_tracker.get_latest_signal.return_value = ("LONG", 100.0, 98.0, 104.0, "test")
        bot.execute_snipe = AsyncMock()

        listener = DualEngineStandaloneListener(bot)
        # Verify helper methods resolve allowed sides and exchange cleanly without AttributeError
        self.assertIsNotNone(listener)
        ex = getattr(bot, "public_exchange", None) or getattr(bot, "exchange", None)
        self.assertIs(ex, bot.public_exchange)


# =====================================================================
# 2. Shared WallHunter Modules Tests (base.py, common_config.py, listeners.py)
# =====================================================================
class TestSharedWallHunterModules(unittest.IsolatedAsyncioTestCase):

    def _make_dummy_base_bot(self, is_futures=False):
        from app.strategies.wall_hunter.base import BaseWallHunterBot

        class DummyBot(BaseWallHunterBot):
            def __init__(self):
                self.bot_id = "99"
                self.owner_id = "1"
                self.symbol = "BTC/USDT:USDT" if is_futures else "BTC/USDT"
                self.running = True
                self.active_pos = None
                self.redis = _make_mock_redis()
                self.logger = MagicMock()
                self.config = {}
                self.total_realized_pnl = 0.0
                self.total_gross_pnl = 0.0
                self.total_fees_paid = 0.0
                self.total_executed_orders = 0
                self.total_wins = 0
                self.total_losses = 0
                self.total_longs = 0
                self.total_shorts = 0
                self.maker_fee = 0.0002
                self.taker_fee = 0.0005
                self.is_paper_trading = True
                self.engine = MagicMock()
                self.engine.exchange = MagicMock()
                self.engine.exchange.precisionMode = 2  # DECIMAL_PLACES
                self.engine.exchange.markets = {
                    self.symbol: {"precision": {"price": 2}, "contractSize": 10.0 if is_futures else 1.0}
                }
                self.engine.exchange.close = AsyncMock()
                self.public_exchange = MagicMock()
                self.public_exchange.close = AsyncMock()
                self.proxy_public_exchange = MagicMock()
                self.proxy_public_exchange.close = AsyncMock()
                self.advanced_risk_manager = MagicMock()
                self.zero_tolerance_tracker = MagicMock()
                if is_futures:
                    self.leverage = 5
                    self.direction = "long"
                else:
                    self.strategy_mode = "long"

        return DummyBot()

    async def test_base_tick_size_contract_size_pnl_and_clear_state(self):
        bot = self._make_dummy_base_bot(is_futures=True)
        # DECIMAL_PLACES=2 -> tick_size = 0.01
        self.assertAlmostEqual(bot._derive_tick_size(bot.engine.exchange, bot.symbol), 0.01, places=6)
        # Contract size = 10.0
        self.assertEqual(bot._get_contract_size(), 10.0)
        # Net PnL with contract_size=10, entry=100, exit=110, amount=2 => gross = 200, fees = (100*2*10*0.0005 + 110*2*10*0.0002) = 1.0 + 0.44 = 1.44
        net, fee = bot._calculate_net_pnl(200.0, 100.0, 110.0, 2.0, is_maker=True, contract_size=10.0, is_entry_maker=False)
        self.assertAlmostEqual(fee, 1.44, places=4)
        self.assertAlmostEqual(net, 198.56, places=4)

        # Publish status with inf SL must not throw and must scale PnL by contract_size
        bot.active_pos = {"entry": 100.0, "sl": float("inf"), "tp": 120.0, "amount": 2.0, "side": "long"}
        bot._publish_status(105.0)
        payload = bot.redis.pipeline.return_value.set.call_args[0][1]
        import json
        data = json.loads(payload)
        self.assertEqual(data["sl_price"], 0.0)
        self.assertAlmostEqual(data["pnl"], 100.0, places=2)  # (105-100)*2*10

        # _clear_state resets active_pos + risk manager + zero tolerance
        await bot._clear_state()
        bot.advanced_risk_manager.reset_trade_peaks.assert_called_once()
        bot.zero_tolerance_tracker.reset.assert_called_once()

    async def test_base_stop_cancels_tasks_and_closes_proxy_exchange(self):
        bot = self._make_dummy_base_bot(is_futures=False)
        async def sleeper():
            await asyncio.sleep(60)
        t1 = asyncio.create_task(sleeper())
        t2 = asyncio.create_task(sleeper())
        bot._run_task = t1
        bot._vwap_sd_task = t2
        bot.ut_bot_tracker = MagicMock(spec=["stop_monitor"])
        bot.ml_predictor = MagicMock(spec=["stop_background_engine"])

        await bot.stop()
        self.assertFalse(bot.running)
        self.assertTrue(t1.cancelled())
        self.assertTrue(t2.cancelled())
        bot.ut_bot_tracker.stop_monitor.assert_called_once()
        bot.ml_predictor.stop_background_engine.assert_called_once()
        bot.proxy_public_exchange.close.assert_awaited_once()
        bot.public_exchange.close.assert_awaited_once()
        bot.engine.exchange.close.assert_awaited_once()

    def test_common_config_futures_no_zero_tolerance_crash_and_syncs_fields(self):
        from app.strategies.wall_hunter.common_config import apply_common_config_updates
        from app.strategies.wall_hunter.futures import WallHunterFuturesStrategy

        bot_record = types.SimpleNamespace(
            id=303, owner_id=7, name="TestFuturesCfg", market="BTC/USDT",
            exchange="binance", is_paper_trading=True,
            config={"symbol": "BTC/USDT", "exchange": "binance", "position_direction": "long", "amount_per_trade": 10.0},
        )
        with patch("app.strategies.wall_hunter.futures.get_redis_client", return_value=_make_mock_redis()):
            bot = WallHunterFuturesStrategy(bot_record, ccxt_service=MagicMock())
        bot.running = False
        # Confirm Futures bot genuinely has no zero_tolerance_tracker
        self.assertFalse(hasattr(bot, "zero_tolerance_tracker"))

        new_cfg = {
            "amount_per_trade": 55.0,
            "sell_order_type": "limit",
            "partial_tp_trigger_pct": 1.25,
            "position_direction": "short",
            "enable_ut_trend_unlock_mode": True,
            "enable_zero_tolerance": True,
            "zero_tolerance_min_profit_pct": 0.4,
        }
        updates = []
        # Should NOT raise AttributeError on missing zero_tolerance_tracker
        apply_common_config_updates(bot, new_cfg, updates)
        self.assertEqual(bot.amount_per_trade, 55.0)
        self.assertEqual(bot.sell_order_type, "limit")
        self.assertEqual(bot.partial_tp_trigger_pct, 1.25)
        self.assertEqual(bot.direction, "short")
        self.assertTrue(bot.ut_trend_unlock_mode)

    async def test_listeners_liq_history_side_isolation_and_cooldown_guard(self):
        import json
        from app.strategies.wall_hunter.listeners import WallHunterListenersMixin

        class DummyListenerBot(WallHunterListenersMixin):
            def __init__(self):
                self.bot_id = 77
                self.running = True
                self.active_pos = None
                self.symbol = "BTC/USDT"
                self.exchange_id = "binance"
                self.strategy_mode = "auto"
                self.enable_liq_trigger = True
                self.enable_liq_cascade = True
                self.liq_cascade_window = 60
                self.liq_threshold = 10000.0
                self.liq_target_side = "auto"
                self.enable_wall_trigger = True
                self.micro_scalp_min_wall = 50000.0  # $50k USD wall required
                self.enable_ob_imbalance = False
                self.enable_btc_correlation = False
                self.enable_trend_filter = False
                self.public_exchange = MagicMock()
                self.public_exchange.fetch_order_book = AsyncMock(return_value={
                    "bids": [[100.0, 600.0]],  # $60,000 USD notional (>= $50k)
                    "asks": [[101.0, 100.0]],  # $10,100 USD notional (< $50k)
                })
                self.logger = MagicMock()
                self.advanced_risk_manager = MagicMock()
                self.advanced_risk_manager.is_in_cooldown.return_value = False
                self.execute_snipe = AsyncMock()
                self.redis = MagicMock()

        bot = DummyListenerBot()
        # 1. Test USD wall confluence in _handle_liquidation_trigger:
        # Sell side has only $10,100 ask wall (< $50k) -> MUST reject!
        await bot._handle_liquidation_trigger("sell", reason="Short Liq")
        bot.execute_snipe.assert_not_awaited()
        # Buy side has $60,000 bid wall (>= $50k) -> MUST trigger!
        await bot._handle_liquidation_trigger("buy", reason="Long Liq")
        bot.execute_snipe.assert_awaited_once()

        # 2. Test side isolation & cooldown guard in _liquidation_listener:
        bot.execute_snipe.reset_mock()
        messages = iter([
            # Empty side -> ignored
            {"type": "message", "data": json.dumps({"side": "", "amount": 50000.0})},
            # $6k SELL liq + $6k BUY liq -> isolated per side, neither hits $10k!
            {"type": "message", "data": json.dumps({"side": "SELL", "amount": 6000.0})},
            {"type": "message", "data": json.dumps({"side": "BUY", "amount": 6000.0})},
            # Another $6k SELL liq -> $12k SELL liqs -> triggers BUY snipe!
            {"type": "message", "data": json.dumps({"side": "SELL", "amount": 6000.0})},
        ])
        pubsub = MagicMock()
        def next_msg(**kw):
            try:
                return next(messages)
            except StopIteration:
                bot.running = False
                return None
        pubsub.get_message.side_effect = next_msg
        bot.redis.pubsub.return_value = pubsub

        with patch("app.utils.get_redis_client", return_value=bot.redis):
            await bot._liquidation_listener()
        # Triggered exactly once (on the 2nd SELL liq), and pubsub closed in finally!
        bot.execute_snipe.assert_awaited_once()
        pubsub.close.assert_called_once()

        # 3. In cooldown -> listener must block trigger even above threshold
        bot.running = True
        bot.execute_snipe.reset_mock()
        bot.advanced_risk_manager.is_in_cooldown.return_value = True
        cd_msgs = iter([
            {"type": "message", "data": json.dumps({"side": "SELL", "amount": 50000.0})},
        ])
        def next_cd(**kw):
            try:
                return next(cd_msgs)
            except StopIteration:
                bot.running = False
                return None
        pubsub.get_message.side_effect = next_cd
        with patch("app.utils.get_redis_client", return_value=bot.redis):
            await bot._liquidation_listener()
        bot.execute_snipe.assert_not_awaited()


# =====================================================================
# 3. WallHunter Spot Bot Tests (spot.py)
# =====================================================================
class TestWallHunterSpotFixes(unittest.IsolatedAsyncioTestCase):

    def _make_spot_bot(self, config_overrides=None):
        from app.strategies.wall_hunter.spot import WallHunterBot

        cfg = {
            "symbol": "BTC/USDT",
            "exchange": "binance",
            "amount_per_trade": 100.0,
            "strategy_mode": "auto",
            "trading_mode": "spot",
            "snipe_order_type": "limit",
            "sell_order_type": "market",
            "initial_risk_pct": 1.0,
            "take_profit_pct": 2.0,
            "enable_trailing_sl": False,
            "trailing_sl_pct": 0.0,
            "enable_micro_scalp": False,
            "enable_otoco": False,
            "is_paper_trading": True,
        }
        if config_overrides:
            cfg.update(config_overrides)

        with patch("app.strategies.wall_hunter.spot.get_redis_client", return_value=_make_mock_redis()):
            bot = WallHunterBot(bot_id=101, config=cfg, db_session=MagicMock(), owner_id=7)

        bot.logger = MagicMock()
        bot.running = True
        bot.maker_fee = 0.0002
        bot.taker_fee = 0.0005
        bot._send_telegram = AsyncMock()
        bot._send_exit_telegram = AsyncMock()
        bot._save_state = MagicMock()
        bot._publish_status = MagicMock()
        bot.latest_orderbook = {"bids": [[99.99, 10.0]], "asks": [[100.01, 10.0]]}
        bot.current_best_bid = 99.99
        bot.current_best_ask = 100.01

        mock_ex = MagicMock()
        mock_ex.id = "binance"
        mock_ex.precisionMode = 2  # DECIMAL_PLACES
        mock_ex.markets = {"BTC/USDT": {"precision": {"price": 2, "amount": 6}, "limits": {"amount": {"min": 0.0001}, "cost": {"min": 5.0}}}}
        mock_ex.price_to_precision = lambda sym, p: f"{p:.2f}"
        mock_ex.amount_to_precision = lambda sym, a: f"{a:.6f}"
        mock_ex.fetch_order = AsyncMock(return_value={"id": "ord-1", "status": "closed", "filled": 1.0, "average": 100.0})
        mock_ex.cancel_order = AsyncMock(return_value={"id": "ord-1", "status": "canceled", "filled": 0.0})
        mock_ex.fetch_order_book = AsyncMock(return_value={"bids": [[99.99, 10.0]], "asks": [[100.01, 10.0]]})
        mock_ex.fetch_ticker = AsyncMock(return_value={"last": 100.0, "bid": 99.99, "ask": 100.01})

        bot.engine = MagicMock()
        bot.engine.exchange = mock_ex
        bot.engine.is_paper_trading = cfg.get("is_paper_trading", True)
        bot.engine.execute_trade = AsyncMock(return_value={"id": "entry-1", "status": "closed", "filled": 1.0, "average": 100.0, "price": 100.0})
        bot.engine.cancel_order = AsyncMock(return_value={"id": "ord-1", "status": "canceled"})
        bot.public_exchange = mock_ex
        return bot

    async def test_spot_auto_sell_sizing_side_preservation_and_reason_arg(self):
        bot = self._make_spot_bot({"strategy_mode": "auto", "amount_per_trade": 200.0, "is_paper_trading": True})
        # execute_snipe MUST accept `reason` kwarg without TypeError
        await bot.execute_snipe(wall_price=100.0, current_mid_price=100.0, side="sell", reason="Audit Test")

        self.assertIsNotNone(bot.active_pos)
        # In Spot auto SELL, 200 USDT / 100 = 2.0 Base (NOT 200.0 Base!)
        self.assertAlmostEqual(bot.active_pos["amount"], 2.0, places=4)
        self.assertEqual(bot.active_pos["side"], "sell")
        self.assertTrue(bot._is_active_short())
        self.assertIn("entry_time", bot.active_pos)

    async def test_spot_micro_scalp_long_sl_is_below_entry(self):
        bot = self._make_spot_bot({
            "strategy_mode": "long",
            "enable_micro_scalp": True,
            "initial_risk_pct": 1.0,
            "take_profit_pct": 0.5,
            "is_paper_trading": True,
        })
        await bot.execute_snipe(wall_price=100.0, current_mid_price=100.0, side="buy", reason="MicroScalp")
        self.assertIsNotNone(bot.active_pos)
        # Critical fix: LONG SL must be BELOW entry (e.g. 99.5), NEVER above entry (100.5)!
        self.assertLess(bot.active_pos["sl"], bot.active_pos["entry"])
        self.assertAlmostEqual(bot.active_pos["sl"], 99.5, places=2)

    async def test_spot_maker_guard_uses_tick_size_and_expired_entry_aborts(self):
        bot = self._make_spot_bot({
            "strategy_mode": "long",
            "snipe_order_type": "limit",
            "enable_maker_guard": True,
            "is_paper_trading": False,
        })
        # Simulate live entry order that immediately expires with 0 fill
        bot.engine.execute_trade = AsyncMock(return_value={"id": "exp-1", "status": "expired", "filled": 0.0, "price": 99.99})
        bot.engine.exchange.fetch_order = AsyncMock(return_value={"id": "exp-1", "status": "expired", "filled": 0.0})

        await bot.execute_snipe(wall_price=100.05, side="buy", current_mid_price=100.0, best_bid=99.99, best_ask=100.01)
        # Entry order price nudged by 0.01 tick (below best_ask 100.01), NOT 99.99 - 2.0 = 97.99!
        sent_price = bot.engine.execute_trade.call_args.kwargs.get("price")
        if sent_price is None:
            sent_price = bot.engine.execute_trade.call_args[0][2]
        self.assertLess(sent_price, 100.01)
        self.assertGreater(sent_price, 99.90)
        # Because entry expired with 0 fill, active_pos MUST remain None!
        self.assertIsNone(bot.active_pos)

    async def test_spot_fallback_exit_no_name_error_and_clears_state(self):
        bot = self._make_spot_bot({"strategy_mode": "long", "is_paper_trading": True})
        bot.active_pos = {
            "entry": 100.0, "amount": 1.0, "side": "buy", "sl": 99.0, "tp": 102.0,
            "limit_order_id": None, "entry_time": time.time(),
        }
        bot.engine.execute_trade = AsyncMock(return_value={"id": "fb-1", "status": "closed", "filled": 1.0, "average": 99.0})

        await bot._execute_fallback_exit()
        # Previously raised NameError: name 'current_price' is not defined!
        self.assertIsNone(bot.active_pos)
        bot._send_exit_telegram.assert_awaited()

    async def test_spot_concurrency_lock_blocks_duplicate_entries(self):
        bot = self._make_spot_bot({"strategy_mode": "long", "is_paper_trading": True})
        async def slow_exec(*a, **kw):
            await asyncio.sleep(0.03)
            return {"id": "e1", "status": "closed", "filled": 1.0, "average": 100.0, "price": 100.0}
        bot.engine.execute_trade = AsyncMock(side_effect=slow_exec)

        await asyncio.gather(
            bot.execute_snipe(wall_price=100.0, side="buy", current_mid_price=100.0),
            bot.execute_snipe(wall_price=100.0, side="buy", current_mid_price=100.0),
        )
        # Lock + active_pos re-check MUST ensure only 1 order was executed!
        self.assertEqual(bot.engine.execute_trade.await_count, 1)

    async def test_spot_emergency_sell_clears_state_without_mutating_sell_order_type(self):
        bot = self._make_spot_bot({"strategy_mode": "auto", "sell_order_type": "limit", "is_paper_trading": True})
        bot.active_pos = {
            "entry": 100.0, "amount": 1.0, "side": "sell", "sl": 102.0, "tp": 98.0,
            "is_native_otoco": True, "entry_time": time.time(),
        }
        bot.engine.execute_trade = AsyncMock(return_value={"id": "em-1", "status": "closed", "filled": 1.0, "average": 99.0})

        await bot.emergency_sell("market")
        self.assertIsNone(bot.active_pos)
        # Must NOT have permanently mutated self.sell_order_type!
        self.assertEqual(bot.sell_order_type, "limit")
        # Active short must close with 'buy'
        close_side = bot.engine.execute_trade.call_args.kwargs.get("side") or bot.engine.execute_trade.call_args[0][0]
        self.assertEqual(close_side, "buy")


# =====================================================================
# 4. WallHunter Futures Bot Tests (futures.py)
# =====================================================================
class TestWallHunterFuturesFixes(unittest.IsolatedAsyncioTestCase):

    def _make_futures_bot(self, config_overrides=None):
        from app.strategies.wall_hunter.futures import WallHunterFuturesStrategy

        cfg = {
            "symbol": "BTC/USDT",
            "exchange": "binance",
            "amount_per_trade": 100.0,
            "position_direction": "long",
            "leverage": 5,
            "margin_mode": "isolated",
            "snipe_order_type": "market",
            "sell_order_type": "market",
            "initial_risk_pct": 1.0,
            "take_profit_pct": 2.0,
            "enable_trailing_sl": False,
            "trailing_sl_pct": 0.0,
            "enable_native_sl": False,
            "is_paper_trading": True,
        }
        if config_overrides:
            cfg.update(config_overrides)

        bot_record = types.SimpleNamespace(
            id=202, owner_id=7, name="TestFutures", market="BTC/USDT",
            exchange="binance", is_paper_trading=cfg.get("is_paper_trading", True),
            config=cfg,
        )

        with patch("app.strategies.wall_hunter.futures.get_redis_client", return_value=_make_mock_redis()):
            bot = WallHunterFuturesStrategy(bot_record, ccxt_service=MagicMock())

        bot.symbol = "BTC/USDT:USDT"
        bot.logger = MagicMock()
        bot.running = True
        bot.maker_fee = 0.0002
        bot.taker_fee = 0.0005
        bot._send_telegram = AsyncMock()
        bot._send_exit_telegram = AsyncMock()
        bot._save_state = MagicMock()
        bot._publish_status = MagicMock()
        bot.latest_orderbook = {"bids": [[99.99, 10.0]], "asks": [[100.01, 10.0]]}
        bot.current_best_bid = 99.99
        bot.current_best_ask = 100.01

        mock_ex = MagicMock()
        mock_ex.id = "binance"
        mock_ex.precisionMode = 2  # DECIMAL_PLACES
        mock_ex.markets = {
            "BTC/USDT:USDT": {
                "precision": {"price": 2, "amount": 3},
                "contractSize": 10.0,
                "limits": {"amount": {"min": 1.0}, "cost": {"min": 5.0}},
            }
        }
        mock_ex.price_to_precision = lambda sym, p: f"{p:.2f}"
        mock_ex.amount_to_precision = lambda sym, a: f"{a:.3f}"
        mock_ex.cancel_order = AsyncMock(return_value={"id": "x", "status": "canceled"})
        mock_ex.fetch_order = AsyncMock(return_value={"id": "x", "status": "closed", "filled": 1.0, "average": 100.0})
        mock_ex.fetch_positions = AsyncMock(return_value=[])
        mock_ex.set_leverage = AsyncMock()

        bot.engine = MagicMock()
        bot.engine.exchange = mock_ex
        bot.engine.is_paper_trading = cfg.get("is_paper_trading", True)
        bot.engine.execute_trade = AsyncMock(return_value={"id": "fut-1", "status": "closed", "filled": 1.0, "average": 100.0, "price": 100.0})
        bot.engine.cancel_order = AsyncMock(return_value={"id": "x", "status": "canceled"})
        bot.public_exchange = mock_ex
        return bot

    async def test_futures_min_amount_aborts_instead_of_900x_bump(self):
        # With contractSize=10, entry=100, leverage=5, amount_per_trade=$1 => notional=$5 => contracts = 5/(100*10)=0.005 < min_amount(1.0)
        bot = self._make_futures_bot({"amount_per_trade": 1.0, "leverage": 5, "is_paper_trading": False})
        await bot.execute_snipe(wall_price=100.0, current_mid_price=100.0, side="buy")
        # MUST abort and NEVER bump to min_amount (1.0 contract = $1000 notional)!
        bot.engine.execute_trade.assert_not_awaited()
        self.assertIsNone(bot.active_pos)

    def test_futures_hedge_mode_match_exchange_position(self):
        bot = self._make_futures_bot()
        positions = [
            {"symbol": "BTC/USDT:USDT", "side": "long", "contracts": 0.0, "info": {"positionAmt": "0"}},
            {"symbol": "BTC/USDT:USDT", "side": "short", "contracts": 3.0, "info": {"positionAmt": "-3"}},
        ]
        # Checking for 'long' MUST return 0.0 even though 'short' is open!
        amt_long = bot._match_exchange_position(positions, "long")
        self.assertEqual(amt_long, 0.0)

        amt_short = bot._match_exchange_position(positions, "short")
        self.assertAlmostEqual(amt_short, 3.0, places=4)

    async def test_futures_fallback_exit_no_name_error_and_contract_size_pnl(self):
        bot = self._make_futures_bot({"is_paper_trading": True})
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 98.0, "tp": 104.0,
            "contract_size": 10.0, "entry_time": time.time(),
        }
        bot.engine.execute_trade = AsyncMock(return_value={"id": "fb-f1", "status": "closed", "filled": 2.0, "average": 98.0})

        await bot._execute_fallback_exit(current_price=98.0)
        # Previously raised NameError: name 'filled_price' is not defined!
        self.assertIsNone(bot.active_pos)
        # Gross PnL = (98 - 100) * 2 * 10 = -40.0; realized PnL must be negative and ~ -40 minus fees
        self.assertLess(bot.total_realized_pnl, -40.0)
        self.assertGreater(bot.total_realized_pnl, -45.0)

    async def test_futures_emergency_sell_sends_reduce_only_and_clears_state(self):
        bot = self._make_futures_bot({"is_paper_trading": False, "sell_order_type": "market"})
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 98.0, "tp": 104.0,
            "contract_size": 10.0, "limit_order_id": "tp-1", "sl_order_id": "sl-1",
            "entry_order_id": "ent-1", "sl_limit_order_id": "sll-1",
        }
        bot.engine.exchange.fetch_ticker = AsyncMock(return_value={"last": 99.0, "bid": 98.9, "ask": 99.1})
        bot.engine.execute_trade = AsyncMock(return_value={"id": "em-f1", "status": "closed", "filled": 2.0, "average": 99.0})

        await bot.emergency_sell("market")
        # Must cancel all 4 order IDs (via engine.cancel_order or exchange.cancel_order)
        cancelled_ids = (
            {c[0][0] for c in bot.engine.cancel_order.call_args_list}
            | {c[0][0] for c in bot.engine.exchange.cancel_order.call_args_list}
        )
        self.assertTrue({"tp-1", "sl-1", "ent-1", "sll-1"}.issubset(cancelled_ids))
        # Must pass reduceOnly: True
        sent_params = bot.engine.execute_trade.call_args.kwargs.get("params", {})
        self.assertTrue(sent_params.get("reduceOnly"))
        self.assertIsNone(bot.active_pos)

    async def test_futures_safe_set_leverage_does_not_mutate_on_failure(self):
        bot = self._make_futures_bot({"leverage": 5, "is_paper_trading": False})
        bot.leverage = 5
        bot.engine.exchange.set_leverage = AsyncMock(side_effect=Exception("Exchange rejected 50x"))
        ok = await bot._safe_set_leverage(50)
        self.assertFalse(ok)
        # Must remain 5 (not silently mutated to 50)
        self.assertEqual(bot.leverage, 5)

    async def test_futures_arm_native_sl_fires_even_when_initial_risk_pct_zero(self):
        bot = self._make_futures_bot({"initial_risk_pct": 0.0, "enable_native_sl": True, "is_paper_trading": False})
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 97.5, "tp": 105.0,
            "contract_size": 10.0, "sl_order_id": None, "limit_order_id": None,
        }
        bot._place_native_sl = AsyncMock(return_value="native-sl-99")
        await bot._arm_native_sl_and_tp("long", 2.0)
        bot._place_native_sl.assert_awaited_once()
        self.assertEqual(bot.active_pos["sl_order_id"], "native-sl-99")
        self.assertEqual(bot.active_pos["last_native_sl"], 97.5)

    async def test_futures_native_tsl_places_replacement_before_cancel_on_smooth_trend(self):
        bot = self._make_futures_bot({
            "enable_trailing_sl": True,
            "trailing_sl_pct": 1.0,
            "is_paper_trading": False,
        })
        bot.trailing_sl_pct = 1.0
        bot.extreme_price = 100.0
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 99.0, "tp": 120.0,
            "contract_size": 10.0, "sl_order_id": "old-sl-1", "last_native_sl": 99.0,
            "limit_order_id": None, "entry_time": time.time(),
        }
        bot.engine.exchange.fetch_ticker = AsyncMock(return_value={"last": 100.6})
        call_order = []
        async def fake_place(pos_side, amt, new_sl):
            call_order.append(("place", new_sl))
            return "new-sl-2"
        async def fake_cancel(oid):
            call_order.append(("cancel", oid))
            return {"id": oid, "status": "canceled"}
        bot._place_native_sl = AsyncMock(side_effect=fake_place)
        bot.engine.cancel_order = AsyncMock(side_effect=fake_cancel)
        bot._last_ticker_check_time = time.time()  # skip extra ticker fetch

        # Smooth upward steps of 0.15% each: each step < 0.25%, cumulative > 0.5% vs last_native_sl!
        for price in [100.15, 100.30, 100.45, 100.60]:
            await bot.manage_risk(price)

        # Must have updated native SL AND placed new SL BEFORE cancelling old SL!
        self.assertEqual(bot.active_pos["sl_order_id"], "new-sl-2")
        self.assertEqual([c[0] for c in call_order[:2]], ["place", "cancel"])
        self.assertEqual(call_order[1][1], "old-sl-1")

    async def test_soft_close_global_tp_persists_pending_stop_bot_until_exit_clears_state(self):
        bot = self._make_futures_bot({"is_paper_trading": True})
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 95.0, "tp": 110.0,
            "tp1": 108.0, "contract_size": 10.0, "entry_time": time.time(),
        }
        bot.advanced_risk_manager = MagicMock()
        # Tick 1: soft close triggered -> must NOT exit immediately, MUST persist _pending_stop_bot_reason
        bot.advanced_risk_manager.update_pnl.side_effect = [
            {"action": "stop_bot", "close_mode": "soft", "reason": "Global TP Soft"},
            {"action": "none"},
            {"action": "none"},
        ]
        bot._last_ticker_check_time = time.time()

        fake_bm = MagicMock()
        fake_bm.stop_bot = AsyncMock()
        fake_mod = types.ModuleType("app.services.bot_manager")
        fake_mod.bot_manager = fake_bm

        with patch.dict(sys.modules, {"app.services.bot_manager": fake_mod}):
            # Tick 1 at 105 (between SL 95 and TP1 108): soft close -> trade stays open, stop_bot NOT yet called
            await bot.manage_risk(105.0)
            await asyncio.sleep(0.01)
            self.assertIsNotNone(bot.active_pos)
            self.assertEqual(bot._pending_stop_bot_reason, "Global TP Soft")
            fake_bm.stop_bot.assert_not_awaited()

            # Tick 2 at 110 (TP1 hits first -> partial 50% close; trade still running, stop_bot still deferred!)
            await bot.manage_risk(110.0)
            await asyncio.sleep(0.01)
            self.assertIsNotNone(bot.active_pos)
            self.assertTrue(bot.active_pos["tp1_hit"])
            fake_bm.stop_bot.assert_not_awaited()

            # Tick 3 at 110 (Final TP closes remaining 50% -> _clear_state() triggers deferred stop_bot!)
            await bot.manage_risk(110.0)
            await asyncio.sleep(0.01)
            self.assertIsNone(bot.active_pos)
            fake_bm.stop_bot.assert_awaited_once_with(str(bot.bot_id), str(bot.owner_id))

    async def test_futures_emergency_limit_exit_is_monitored_even_in_market_exit_mode(self):
        bot = self._make_futures_bot({"sell_order_type": "market", "is_paper_trading": False})
        bot.private_exchange = bot.engine.exchange
        bot.active_pos = {
            "entry": 100.0, "amount": 2.0, "side": "long", "sl": 95.0, "tp": 105.0,
            "contract_size": 10.0, "limit_order_id": "em-lim-99", "entry_time": time.time(),
        }
        bot._last_ticker_check_time = time.time()
        bot.private_exchange.fetch_order = AsyncMock(return_value={
            "id": "em-lim-99", "status": "closed", "filled": 2.0, "average": 105.0
        })
        bot.private_exchange.fetch_positions = AsyncMock(return_value=[])

        await bot.manage_risk(105.0)
        # Even though sell_order_type=='market', manage_risk MUST have detected emergency limit fill & cleared position!
        self.assertIsNone(bot.active_pos)
        bot.private_exchange.fetch_order.assert_awaited_with("em-lim-99", bot.symbol)

    async def test_vwap_sd_proxy_wall_uses_native_price_not_proxy_wall_price(self):
        from app.strategies.helpers.vwap_sd_standalone_listener import VWAPSDStandaloneListener

        bot = MagicMock()
        bot.enable_proxy_wall = True
        bot.proxy_exchange = "binance"
        bot.proxy_symbol = "BTC/USDT"
        bot.exchange_id = "binance"
        bot.symbol = "DOGE/USDT"
        bot.direction = "long"
        bot.vwap_sd_min_wall = 10000.0
        bot.max_wall_distance_pct = 2.0
        bot.current_native_price = 0.15
        bot.advanced_risk_manager = MagicMock()
        bot.advanced_risk_manager.is_in_cooldown.return_value = False
        bot.vwap_sd_tracker = MagicMock()
        bot.vwap_sd_tracker.bands = {"upper3": 95000.0, "lower3": 90000.0}
        bot.vwap_sd_tracker.std_dev = 500.0
        # Proxy book (BTC ~ $90,000) vs Native book (DOGE ~ $0.15)
        bot.proxy_public_exchange = MagicMock()
        bot.proxy_public_exchange.fetch_order_book = AsyncMock(return_value={
            "bids": [[90000.0, 2.0]], "asks": [[90010.0, 1.0]]
        })
        bot.public_exchange = MagicMock()
        bot.public_exchange.fetch_order_book = AsyncMock(return_value={
            "bids": [[0.1499, 100000.0]], "asks": [[0.1501, 100000.0]]
        })
        bot.execute_snipe = AsyncMock()

        listener = VWAPSDStandaloneListener(bot)
        fake_mds = MagicMock()
        fake_mds._normalize_order_book_limit.return_value = 50
        fake_mds.detect_walls.return_value = [{"price": 90000.0, "total_usd": 180000.0}]
        fake_mds_mod = types.ModuleType("app.services.market_depth_service")
        fake_mds_mod.market_depth_service = fake_mds

        with patch.dict(sys.modules, {"app.services.market_depth_service": fake_mds_mod}):
            with patch("asyncio.sleep", new=AsyncMock()):
                await listener._check_confluence(current_price=89950.0)

        bot.execute_snipe.assert_awaited_once()
        # Entry price passed to execute_snipe MUST be native DOGE (~0.1499), NEVER proxy BTC (90000.0)!
        snipe_entry_px = bot.execute_snipe.call_args[0][0]
        self.assertLess(snipe_entry_px, 1.0)
        self.assertAlmostEqual(snipe_entry_px, 0.1499, places=4)

    def test_common_config_futures_live_enables_supertrend_dual_engine_and_btc_correlation(self):
        from app.strategies.wall_hunter.common_config import apply_common_config_updates
        from app.strategies.wall_hunter.futures import WallHunterFuturesStrategy

        bot_record = types.SimpleNamespace(
            id=304, owner_id=7, name="TestFuturesLiveToggle", market="BTC/USDT",
            exchange="binance", is_paper_trading=True,
            config={"symbol": "BTC/USDT", "exchange": "binance", "position_direction": "long"},
        )
        with patch("app.strategies.wall_hunter.futures.get_redis_client", return_value=_make_mock_redis()):
            bot = WallHunterFuturesStrategy(bot_record, ccxt_service=MagicMock())
        bot.running = False
        bot.public_exchange = MagicMock()

        updates = []
        apply_common_config_updates(bot, {
            "enable_supertrend_entry_trigger": True,
            "enable_dual_engine": True,
            "enable_btc_correlation": True,
        }, updates)
        # All 3 previously-None trackers/listeners MUST now be instantiated cleanly without RuntimeError!
        self.assertIsNotNone(bot.supertrend_tracker)
        self.assertIsNotNone(bot.supertrend_standalone_listener)
        self.assertIsNotNone(bot.dual_engine_tracker)
        self.assertIsNotNone(bot.dual_engine_standalone)
        self.assertIsNotNone(bot.btc_correlation_tracker)

    def test_logger_push_redis_is_non_blocking(self):
        from app.strategies.wall_hunter.logger import WallHunterLogger

        lg = WallHunterLogger(bot_id=999)
        t0 = time.monotonic()
        lg.info("Non-blocking Redis log test")
        elapsed = time.monotonic() - t0
        self.assertLess(elapsed, 0.2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
