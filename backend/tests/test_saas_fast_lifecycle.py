"""
SaaS Ultra-Fast Start/Stop Lifecycle & Shared Public Exchange Pool Tests
========================================================================
Verifies:
  1. Multi-tenant Shared Public Exchange Pool reuse & KuCoin normalization
  2. Server time-offset caching (skips /time RTT on private exchanges)
  3. Multi-tenant stop safety: Bot #1 stopping NEVER closes shared public/proxy exchanges
  4. Fast background cleanup returns in <150ms even with slow 800ms exchange.close()
  5. Futures Paper mode 0ms fast-path & Live parallel initialize_futures_settings()
  6. Spot startup skips redundant load_markets() and runs fees/Telegram non-blockingly
  7. BotManager.stop_bot() skips redundant cancel_all_orders when idle, runs <150ms,
     and still cancels orders when active_pos is open
"""

import asyncio
import os
import sys
import time
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# Reuse the lightweight optional-dependency stubs from test_wallhunter_audit_fixes
from tests.test_wallhunter_audit_fixes import _install_missing_third_party_stubs, _make_mock_redis

_install_missing_third_party_stubs()
if "jose" not in sys.modules:
    _jose = types.ModuleType("jose")
    _jose.__path__ = []
    _jose.jwt = MagicMock()
    _jose.JWTError = Exception
    sys.modules["jose"] = _jose
    sys.modules["jose.jwt"] = _jose.jwt
if "passlib" not in sys.modules:
    _pl = types.ModuleType("passlib")
    _pl.__path__ = []
    _pl_ctx = types.ModuleType("passlib.context")
    _pl_ctx.CryptContext = MagicMock
    sys.modules["passlib"] = _pl
    sys.modules["passlib.context"] = _pl_ctx


class TestSaaSFastLifecycle(unittest.IsolatedAsyncioTestCase):

    async def asyncTearDown(self):
        from app.services import shared_public_exchange_pool, exchange_pool
        await shared_public_exchange_pool.close_all()
        await exchange_pool.close_all()

    async def test_shared_public_pool_reuses_instance_and_normalizes_kucoin(self):
        from app.services import shared_public_exchange_pool

        created = []
        def fake_exchange_ctor(params):
            ex = MagicMock()
            ex.id = "binance"
            ex.closed = False
            ex.markets = None
            ex.options = dict(params.get("options") or {})
            ex.set_markets = lambda items, cur=None: setattr(ex, "markets", {m["symbol"]: m for m in items})
            ex.close = AsyncMock()
            ex.fetch_time = AsyncMock(return_value=int(time.time() * 1000) + 120)
            created.append(ex)
            return ex

        fake_ccxt_service = MagicMock()
        fake_ccxt_service.normalize_exchange_id = lambda s: str(s).lower()
        fake_ccxt_service.get_full_markets = AsyncMock(return_value={
            "BTC/USDT": {"symbol": "BTC/USDT", "spot": True, "active": True},
        })
        fake_ccxt_mod = types.ModuleType("app.services.ccxt_service")
        fake_ccxt_mod.ccxt_service = fake_ccxt_service

        fake_pro = types.SimpleNamespace(binance=fake_exchange_ctor, kucoin=fake_exchange_ctor, kucoinfutures=fake_exchange_ctor)

        with patch.dict(sys.modules, {"app.services.ccxt_service": fake_ccxt_mod}):
            with patch.object(shared_public_exchange_pool, "ccxt_pro", fake_pro):
                ex1 = await shared_public_exchange_pool.get_public_exchange("binance", "spot")
                ex2 = await shared_public_exchange_pool.get_public_exchange("binance", "spot")
                self.assertIs(ex1, ex2)
                self.assertEqual(len(created), 1)
                self.assertTrue(shared_public_exchange_pool.is_shared_exchange(ex1))
                self.assertIn("BTC/USDT", ex1.markets)

                # KuCoin spot vs swap normalization
                self.assertEqual(shared_public_exchange_pool.normalize_public_exchange_id("kucoin", "spot"), ("kucoin", "spot"))
                self.assertEqual(shared_public_exchange_pool.normalize_public_exchange_id("kucoin", "swap"), ("kucoinfutures", "swap"))

                # Cached server time-offset applies cleanly
                shared_public_exchange_pool.set_cached_time_difference("binance", -85)
                priv = MagicMock()
                priv.options = {"adjustForTimeDifference": True}
                applied = shared_public_exchange_pool.apply_cached_time_difference(priv, "binance")
                self.assertTrue(applied)
                self.assertEqual(priv.options["timeDifference"], -85)
                self.assertFalse(priv.options["adjustForTimeDifference"])

                await shared_public_exchange_pool.close_all()
                ex1.close.assert_awaited_once()

    async def test_bot_stop_never_closes_shared_public_exchange_and_fast_background_cleanup(self):
        from app.strategies.wall_hunter.base import BaseWallHunterBot

        class DummyBot(BaseWallHunterBot):
            def __init__(self):
                self.bot_id = 55
                self.owner_id = 1
                self.symbol = "BTC/USDT"
                self.running = True
                self.is_ready = True
                self.active_pos = None
                self.redis = _make_mock_redis()
                self.logger = MagicMock()
                self.total_realized_pnl = 0.0
                self.total_gross_pnl = 0.0
                self.total_fees_paid = 0.0
                self.total_executed_orders = 0
                self.total_wins = 0
                self.total_losses = 0
                self.total_longs = 0
                self.total_shorts = 0

                # Shared pooled public & proxy exchanges (MUST NOT be closed by individual bot stop!)
                self.public_exchange = MagicMock()
                self.public_exchange._is_shared_pooled_exchange = True
                self.public_exchange.close = AsyncMock()

                self.proxy_public_exchange = MagicMock()
                self.proxy_public_exchange._is_shared_pooled_exchange = True
                self.proxy_public_exchange.close = AsyncMock()

                # Private exchange with slow 500ms close
                self.private_exchange = MagicMock()
                self.private_exchange._is_shared_pooled_exchange = False
                async def slow_close():
                    await asyncio.sleep(0.5)
                self.private_exchange.close = AsyncMock(side_effect=slow_close)

        bot = DummyBot()
        t0 = time.monotonic()
        await bot.stop(fast_background_cleanup=True)
        elapsed_ms = (time.monotonic() - t0) * 1000.0

        # Must return almost instantly (<150ms) instead of waiting 500ms for private_exchange.close()
        self.assertLess(elapsed_ms, 150.0)
        self.assertFalse(bot.running)
        self.assertFalse(bot.is_ready)

        # Shared public & proxy exchanges MUST NEVER be closed by bot.stop()!
        bot.public_exchange.close.assert_not_awaited()
        bot.proxy_public_exchange.close.assert_not_awaited()

        # Background cleanup task still closes private_exchange cleanly!
        await asyncio.sleep(0.55)
        bot.private_exchange.close.assert_awaited_once()

    async def test_futures_initialize_settings_paper_fast_path_and_live_parallel(self):
        from app.strategies.wall_hunter.futures import WallHunterFuturesStrategy

        # 1. Paper Trading Fast-Path: 0ms, zero private REST calls
        rec_paper = types.SimpleNamespace(
            id=501, owner_id=1, name="FPaper", market="BTC/USDT",
            exchange="binance", is_paper_trading=True,
            config={"symbol": "BTC/USDT", "exchange": "binance", "leverage": 10, "margin_mode": "isolated"},
        )
        with patch("app.strategies.wall_hunter.futures.get_redis_client", return_value=_make_mock_redis()):
            paper_bot = WallHunterFuturesStrategy(rec_paper, ccxt_service=MagicMock())
        paper_bot.private_exchange = MagicMock()
        paper_bot.private_exchange.set_leverage = AsyncMock()
        paper_bot.private_exchange.set_margin_mode = AsyncMock()

        t0 = time.monotonic()
        await paper_bot.initialize_futures_settings()
        self.assertLess((time.monotonic() - t0) * 1000.0, 50.0)
        paper_bot.private_exchange.set_leverage.assert_not_awaited()
        paper_bot.private_exchange.set_margin_mode.assert_not_awaited()

        # 2. Live Trading Parallel Path: 3 x 200ms calls finish in ~220ms (NOT 600ms serial!)
        rec_live = types.SimpleNamespace(
            id=502, owner_id=1, name="FLive", market="BTC/USDT",
            exchange="binance", is_paper_trading=False,
            config={"symbol": "BTC/USDT", "exchange": "binance", "leverage": 10, "margin_mode": "isolated"},
        )
        with patch("app.strategies.wall_hunter.futures.get_redis_client", return_value=_make_mock_redis()):
            live_bot = WallHunterFuturesStrategy(rec_live, ccxt_service=MagicMock())
        live_bot.private_exchange = MagicMock()
        async def delay_200(*a, **kw):
            await asyncio.sleep(0.2)
            return {"dualSidePosition": True}
        live_bot.private_exchange.set_leverage = AsyncMock(side_effect=delay_200)
        live_bot.private_exchange.set_margin_mode = AsyncMock(side_effect=delay_200)
        live_bot.private_exchange.fapiPrivateGetPositionSideDual = AsyncMock(side_effect=delay_200)

        t1 = time.monotonic()
        await live_bot.initialize_futures_settings()
        live_ms = (time.monotonic() - t1) * 1000.0
        self.assertLess(live_ms, 420.0)  # Parallel ~200ms vs serial 600ms+
        self.assertTrue(live_bot.is_hedge_mode)
        live_bot.private_exchange.set_leverage.assert_awaited_once()
        live_bot.private_exchange.set_margin_mode.assert_awaited_once()

    async def test_bot_manager_stop_bot_skips_cancel_when_idle_and_returns_fast(self):
        from app.services.bot_manager import BotManager

        bm = BotManager()
        bm.active_bots.clear()

        # Idle live WallHunter bot (active_pos=None) with slow close()
        idle_bot = MagicMock()
        idle_bot.running = True
        idle_bot.is_paper_trading = False
        idle_bot.active_pos = None
        idle_bot.symbol = "BTC/USDT"
        idle_bot.exchange = MagicMock()
        idle_bot.exchange.apiKey = "live-key"
        idle_bot.exchange.cancel_all_orders = AsyncMock()
        async def fast_stop(fast_background_cleanup=False):
            self.assertTrue(fast_background_cleanup)
        idle_bot.stop = AsyncMock(side_effect=fast_stop)

        bm.active_bots[777] = idle_bot

        mock_db = MagicMock()
        mock_bot_row = types.SimpleNamespace(id=777, status="active", strategy="wall_hunter", owner_id=None, market="BTC/USDT", exchange="binance")
        mock_db.query.return_value.filter.return_value.first.return_value = mock_bot_row

        # Also verify string bot_id ("777") is normalized cleanly to int(777)
        t0 = time.monotonic()
        res = await bm.stop_bot("777", db=mock_db)
        elapsed_ms = (time.monotonic() - t0) * 1000.0

        self.assertEqual(res["status"], "success")
        self.assertLess(elapsed_ms, 150.0)
        self.assertNotIn(777, bm.active_bots)
        self.assertEqual(mock_bot_row.status, "inactive")
        # Idle WallHunter bot MUST skip unnecessary cancel_all_orders REST call!
        idle_bot.exchange.cancel_all_orders.assert_not_awaited()

        # Active live bot (active_pos present) MUST still cancel orders!
        active_bot = MagicMock()
        active_bot.running = True
        active_bot.is_paper_trading = False
        active_bot.active_pos = {"entry": 100.0, "amount": 1.0, "side": "buy"}
        active_bot.symbol = "BTC/USDT"
        active_bot.private_exchange = MagicMock()
        active_bot.private_exchange.apiKey = "live-key"
        active_bot.private_exchange.cancel_all_orders = AsyncMock()
        active_bot.stop = AsyncMock()

        bm.active_bots[778] = active_bot
        await bm.stop_bot(778, db=mock_db)
        active_bot.private_exchange.cancel_all_orders.assert_awaited_once_with("BTC/USDT")

    async def test_spot_initialize_skips_redundant_load_markets_and_nonblocking_fees_telegram(self):
        from app.strategies.wall_hunter.spot import WallHunterBot
        from app.services import shared_public_exchange_pool

        cfg = {
            "symbol": "BTC/USDT",
            "exchange": "binance",
            "strategy_mode": "long",
            "is_paper_trading": False,
            "enable_proxy_wall": False,
        }
        with patch("app.strategies.wall_hunter.spot.get_redis_client", return_value=_make_mock_redis()):
            bot = WallHunterBot(bot_id=601, config=cfg, db_session=MagicMock(), owner_id=1)

        # Shared warm public exchange with pre-loaded markets
        shared_pub = MagicMock()
        shared_pub.id = "binance"
        shared_pub._is_shared_pooled_exchange = True
        shared_pub.markets = {"BTC/USDT": {"symbol": "BTC/USDT", "spot": True, "precision": {"price": 2}}}
        shared_pub.currencies = {}
        shared_pub.load_markets = AsyncMock()
        shared_pub.close = AsyncMock()

        # Private exchange with slow 1.5s fetch_trading_fee & tracked load_markets
        priv_ex = MagicMock()
        priv_ex.id = "binance"
        priv_ex.options = {}
        priv_ex.markets = None
        priv_ex.has = {"fetchTradingFee": True}
        priv_ex.set_markets = lambda items, cur=None: setattr(priv_ex, "markets", {m["symbol"]: m for m in items})
        priv_ex.load_markets = AsyncMock()
        priv_ex.fetch_open_orders = AsyncMock(return_value=[])
        async def slow_fee(_sym):
            await asyncio.sleep(1.5)
            return {"maker": 0.0001, "taker": 0.0004}
        priv_ex.fetch_trading_fee = AsyncMock(side_effect=slow_fee)
        priv_ex.close = AsyncMock()

        async def slow_tg(_msg):
            await asyncio.sleep(1.5)
        bot._send_telegram = AsyncMock(side_effect=slow_tg)
        bot.session_tracker = MagicMock()
        bot.session_tracker.start_monitor = AsyncMock()
        bot._run_loop = AsyncMock()
        bot._heartbeat_loop = AsyncMock()

        api_key_rec = types.SimpleNamespace(api_key="k", secret_key="s", passphrase=None)

        with patch.object(shared_public_exchange_pool, "get_public_exchange", AsyncMock(return_value=shared_pub)):
            with patch("app.strategies.wall_hunter.spot.decrypt_key", side_effect=lambda x: x):
                with patch("app.strategies.wall_hunter.spot.ccxt.binance", return_value=priv_ex):
                    t0 = time.monotonic()
                    await bot._initialize_async(api_key_record=api_key_rec)
                    elapsed_ms = (time.monotonic() - t0) * 1000.0

        # MUST become ready in <250ms despite 1.5s trading_fee + 1.5s telegram!
        self.assertTrue(bot.is_ready)
        self.assertLess(elapsed_ms, 250.0)
        # MUST NOT call redundant load_markets() when markets were copied off-loop from shared public exchange!
        priv_ex.load_markets.assert_not_awaited()
        shared_pub.load_markets.assert_not_awaited()
        self.assertIs(bot.public_exchange, shared_pub)

        # Clean up background tasks spawned by _initialize_async
        await bot.stop(fast_background_cleanup=False)
        # Shared public exchange MUST STILL NOT be closed!
        shared_pub.close.assert_not_awaited()

    async def test_bot_stop_never_closes_shared_aiohttp_session(self):
        from app.strategies.wall_hunter.base import BaseWallHunterBot
        from app.services import exchange_pool

        shared_sess = MagicMock()
        shared_sess.closed = False
        shared_sess.close = AsyncMock()
        exchange_pool._shared_sessions[999999] = shared_sess

        try:
            class DummySessBot(BaseWallHunterBot):
                def __init__(self):
                    self.bot_id = 88
                    self.owner_id = 1
                    self.symbol = "BTC/USDT"
                    self.running = True
                    self.active_pos = None
                    self.redis = _make_mock_redis()
                    self.logger = MagicMock()
                    self.total_realized_pnl = 0.0
                    self.total_gross_pnl = 0.0
                    self.total_fees_paid = 0.0
                    self.total_executed_orders = 0
                    self.total_wins = 0
                    self.total_losses = 0
                    self.total_longs = 0
                    self.total_shorts = 0

                    # Private exchange holding a reference to the shared multi-tenant aiohttp session
                    self.private_exchange = MagicMock()
                    self.private_exchange._is_shared_pooled_exchange = False
                    self.private_exchange.session = shared_sess
                    self.private_exchange.own_session = True
                    async def fake_close():
                        if self.private_exchange.own_session and self.private_exchange.session is not None:
                            await self.private_exchange.session.close()
                    self.private_exchange.close = AsyncMock(side_effect=fake_close)

            bot = DummySessBot()
            await bot.stop(fast_background_cleanup=False)
            # Private exchange closed, yet shared aiohttp session MUST remain untouched & open!
            bot.private_exchange.close.assert_awaited_once()
            shared_sess.close.assert_not_awaited()
            self.assertFalse(bot.private_exchange.own_session)
            self.assertIsNone(bot.private_exchange.session)
        finally:
            exchange_pool._shared_sessions.pop(999999, None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
