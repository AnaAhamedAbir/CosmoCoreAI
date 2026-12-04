"""
Step 2 SaaS Features Verification Tests
=======================================
Covers:
  1. Live Decision Status telemetry & 0ms live-state snapshot (BaseWallHunterBot)
  2. Smart Stop Options (Keep Open Position vs Close Position at Market)
  3. 1-Click API Key Health & Permission Checker (Binance permissions, Withdraw warning,
     Hedge Mode detection, shared HTTP session safety, error classification)
"""

import asyncio
import json
import os
import sys
import time
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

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


class TestSaaSStep2Features(unittest.IsolatedAsyncioTestCase):

    async def asyncTearDown(self):
        from app.services import shared_public_exchange_pool, exchange_pool
        await shared_public_exchange_pool.close_all()
        await exchange_pool.close_all()

    async def test_live_decision_status_lifecycle_and_snapshot(self):
        from app.strategies.wall_hunter.base import BaseWallHunterBot

        bot = BaseWallHunterBot()
        bot.bot_id = 701
        bot.symbol = "BTC/USDT"
        bot.exchange_id = "binance"
        bot.trading_mode = "FUTURES"
        bot.is_paper_trading = True
        bot.active_pos = None
        bot.pending_stop_bot = False
        bot.cooldown_until = 0
        bot.total_realized_pnl = 0.0
        bot.total_gross_pnl = 0.0
        bot.total_fees_paid = 0.0
        bot.total_executed_orders = 0
        bot.total_wins = 0
        bot.total_losses = 0
        bot.total_longs = 0
        bot.total_shorts = 0
        bot.config = {"trading_mode": "FUTURES", "is_paper_trading": True}
        bot.redis = types.SimpleNamespace(publish=MagicMock(), set=MagicMock())
        bot.running = True
        bot.is_ready = False

        # 1. Booting
        st, reason = bot._get_live_decision_status()
        self.assertEqual(st, "booting")
        self.assertIn("Connecting", reason)

        # 2. Ready -> Scanning
        bot.is_ready = True
        st, reason = bot._get_live_decision_status()
        self.assertEqual(st, "scanning")

        # 3. Blocked with explicit filter reason
        bot._set_decision_status("blocked", "Blocked by UT Bot Trend alignment")
        st, reason = bot._get_live_decision_status()
        self.assertEqual(st, "blocked")
        self.assertEqual(reason, "Blocked by UT Bot Trend alignment")

        # _publish_status emits decision fields and bypasses throttle on reason change
        bot.redis.publish = MagicMock()
        bot._publish_status(65000.0)
        self.assertEqual(bot.redis.publish.call_count, 1)
        payload1 = json.loads(bot.redis.publish.call_args_list[-1].args[1])
        self.assertEqual(payload1["decision_state"], "blocked")
        self.assertEqual(payload1["decision_reason"], "Blocked by UT Bot Trend alignment")
        self.assertTrue(payload1["is_ready"])

        # Immediate second publish with NEW reason bypasses 0.5s throttle
        bot._set_decision_status("blocked", "Waiting for BTC correlation alignment")
        bot._publish_status(65001.0)
        self.assertEqual(bot.redis.publish.call_count, 2)
        payload2 = json.loads(bot.redis.publish.call_args_list[-1].args[1])
        self.assertEqual(payload2["decision_reason"], "Waiting for BTC correlation alignment")

        # 4. Auto-decay after 15s back to scanning
        bot._decision_updated_at = time.time() - 20.0
        st, _ = bot._get_live_decision_status()
        self.assertEqual(st, "scanning")

        # 5. In Position + 0ms snapshot
        bot.active_pos = {"side": "LONG", "entry": 65000.0, "amount": 0.05, "sl": 64500.0, "tp": 66000.0}
        snap = bot.get_live_state_snapshot()
        self.assertTrue(snap["has_open_position"])
        self.assertEqual(snap["trading_mode"], "FUTURES")
        self.assertEqual(snap["exchange"], "binance")
        self.assertEqual(snap["decision_state"], "in_position")
        self.assertEqual(snap["position"]["side"], "LONG")
        self.assertEqual(snap["position"]["entry"], 65000.0)

        # 6. Stopped
        bot.running = False
        st, _ = bot._get_live_decision_status()
        self.assertEqual(st, "stopped")

    async def test_smart_stop_keep_vs_close_position(self):
        from app.services.bot_manager import BotManager

        mgr = BotManager()

        def _make_live_bot(bid):
            b = MagicMock()
            b.bot_id = bid
            b.running = True
            b.is_paper_trading = False
            b.symbol = "ETH/USDT"
            b.active_pos = {"side": "LONG", "entry": 3200.0, "amount": 0.5}
            b.private_exchange = MagicMock()
            b.private_exchange.apiKey = "live_key"
            b.private_exchange.cancel_all_orders = AsyncMock()
            b.emergency_sell = AsyncMock()
            b.stop = AsyncMock()
            return b

        mock_db = MagicMock()
        db_bot = MagicMock(id=801, status="active", strategy="wall_hunter", owner_id=1, market="ETH/USDT", exchange="binance")
        mock_db.query.return_value.filter.return_value.first.return_value = db_bot

        # Option A: Stop & Keep Open Position (liquidate=False, cancel_exchange_orders=False)
        bot_keep = _make_live_bot(801)
        mgr.active_bots[801] = bot_keep
        res_keep = await mgr.stop_bot(801, db=mock_db, liquidate_positions=False, cancel_exchange_orders=False)
        self.assertEqual(res_keep["status"], "success")
        bot_keep.private_exchange.cancel_all_orders.assert_not_awaited()
        bot_keep.emergency_sell.assert_not_awaited()
        bot_keep.stop.assert_awaited_once_with(fast_background_cleanup=True)

        # Option B: Stop & Close Position at Market (liquidate=True, cancel_exchange_orders=True)
        bot_close = _make_live_bot(802)
        mgr.active_bots[802] = bot_close
        res_close = await mgr.stop_bot(802, db=mock_db, liquidate_positions=True, cancel_exchange_orders=True)
        self.assertEqual(res_close["status"], "success")
        bot_close.private_exchange.cancel_all_orders.assert_awaited_once_with("ETH/USDT")
        bot_close.emergency_sell.assert_awaited_once_with("market")
        bot_close.stop.assert_awaited_once_with(fast_background_cleanup=True)

        # Option C (CRITICAL SAFETY): If emergency_sell('market') fails, abort stop so position stays monitored!
        bot_fail = _make_live_bot(803)
        bot_fail.emergency_sell = AsyncMock(side_effect=RuntimeError("Binance margin error"))
        mgr.active_bots[803] = bot_fail
        db_bot_fail = MagicMock(id=803, status="active", strategy="wall_hunter", owner_id=1, market="ETH/USDT", exchange="binance")
        mock_db.query.return_value.filter.return_value.first.return_value = db_bot_fail
        res_fail = await mgr.stop_bot(803, db=mock_db, liquidate_positions=True, cancel_exchange_orders=True)
        self.assertEqual(res_fail["status"], "error")
        self.assertIn("Failed to close open position", res_fail["message"])
        self.assertIn(803, mgr.active_bots)
        self.assertTrue(bot_fail.running)
        bot_fail.stop.assert_not_awaited()
        self.assertEqual(db_bot_fail.status, "active")

    async def test_api_key_health_check_binance_safe_and_withdraw_warning(self):
        from app.services.api_key_health_service import run_api_key_health_check
        from app.services import exchange_pool

        shared_sess = MagicMock()
        shared_sess.closed = False
        fake_sessions_dict = {id(asyncio.get_running_loop()): id(shared_sess)}

        def _make_fake_binance(withdraw_on: bool):
            ex = MagicMock()
            ex.session = shared_sess
            ex.own_session = True
            async def _fake_fetch_balance(params=None):
                if isinstance(params, dict) and params.get("type") == "future":
                    return {"total": {"USDT": 4320.125}}
                return {"total": {"USDT": 1250.567}}
            ex.fetch_balance = AsyncMock(side_effect=_fake_fetch_balance)
            ex.sapiGetAccountApiRestrictions = AsyncMock(return_value={
                "enableReading": True,
                "enableSpotAndMarginTrading": True,
                "enableFutures": True,
                "enableWithdrawals": withdraw_on,
                "ipRestrict": True,
            })
            ex.fapiPrivateGetPositionSideDual = AsyncMock(return_value={"dualSidePosition": True})
            ex.close = AsyncMock()
            return ex

        # Case 1: Trade-only safe key (Withdraw OFF)
        safe_ex = _make_fake_binance(withdraw_on=False)
        with patch("app.services.api_key_health_service.ccxt.binance", return_value=safe_ex), \
             patch.object(exchange_pool, "_get_shared_http_session", return_value=shared_sess), \
             patch.object(exchange_pool, "_shared_sessions", fake_sessions_dict):
            res = await run_api_key_health_check("binance", "my_key", "my_secret")

        self.assertTrue(res["ok"])
        self.assertEqual(res["security_status"], "safe")
        self.assertEqual(res["usdt_balance"], 1250.57)
        self.assertEqual(res["futures_usdt_balance"], 4320.12)
        self.assertEqual(res["position_mode"], "Hedge Mode")
        self.assertTrue(res["permissions"]["spot_trade"])
        self.assertTrue(res["permissions"]["futures_trade"])
        self.assertFalse(res["permissions"]["withdraw_enabled"])
        self.assertEqual(res["warnings"], [])
        # Shared session must be detached before close!
        self.assertFalse(safe_ex.own_session)
        self.assertIsNone(safe_ex.session)
        safe_ex.close.assert_awaited_once()

        # Case 2: Withdraw ENABLED warning
        warn_ex = _make_fake_binance(withdraw_on=True)
        with patch("app.services.api_key_health_service.ccxt.binance", return_value=warn_ex), \
             patch.object(exchange_pool, "_get_shared_http_session", return_value=shared_sess), \
             patch.object(exchange_pool, "_shared_sessions", fake_sessions_dict):
            res_warn = await run_api_key_health_check("binance", "my_key", "my_secret")

        self.assertTrue(res_warn["ok"])
        self.assertEqual(res_warn["security_status"], "warning")
        self.assertTrue(res_warn["permissions"]["withdraw_enabled"])
        self.assertTrue(any("Withdrawal" in w for w in res_warn["warnings"]))

    def test_api_key_error_classification(self):
        from app.services.api_key_health_service import classify_exchange_error

        self.assertEqual(classify_exchange_error("Invalid IP address whitelist")[0], "ip_restricted")
        self.assertEqual(classify_exchange_error("Timestamp for this request is outside of the recvWindow (-1021)")[0], "clock_sync_error")
        self.assertEqual(classify_exchange_error("Invalid API-key format (-2014)")[0], "authentication_failed")
        self.assertEqual(classify_exchange_error("Permission denied for endpoint")[0], "permission_denied")

    def test_publish_status_resilient_on_fresh_booting_bot(self):
        from app.strategies.wall_hunter.base import BaseWallHunterBot

        bot = BaseWallHunterBot()
        bot.bot_id = 799
        bot.running = True
        bot.is_ready = False
        bot.active_pos = None
        bot.redis = types.SimpleNamespace(publish=MagicMock(), set=MagicMock())

        # Must succeed without AttributeError even before stats counters are initialized
        bot._publish_status(0.0)
        self.assertEqual(bot.redis.publish.call_count, 1)
        payload = json.loads(bot.redis.publish.call_args.args[1])
        self.assertEqual(payload["decision_state"], "booting")
        self.assertFalse(payload["is_ready"])

    async def test_paper_spot_limit_entry_then_emergency_market_sell_succeeds(self):
        """Regression test for live Docker log: Paper Spot LIMIT BUY -> Limit TP -> Smart Stop Market Close."""
        from app.strategies.order_block_bot import OrderBlockExecutionEngine
        from app.strategies.wall_hunter.spot import WallHunterBot

        engine = OrderBlockExecutionEngine({
            "pair": "DOGE/FDUSD",
            "exchange": "binance",
            "is_paper_trading": True,
            "trading_mode": "spot",
            "strategy_mode": "long",
            "paper_balance_initial": 10000.0,
        })

        # 1. Paper LIMIT BUY returns open order without crediting base balance directly
        buy_res = await engine.execute_trade("buy", 1811.0, 0.055215, order_type="limit")
        self.assertIsNotNone(buy_res)
        self.assertEqual(engine.paper_balance_base, 0.0)

        # 2. sync_paper_position hydrates paper base balance after Limit entry fill
        engine.sync_paper_position("buy", 1811.0, 0.055215)
        self.assertAlmostEqual(engine.paper_balance_base, 1811.0, places=6)

        # 3. Resting Limit TP placed, then cancelled during Smart Stop Market Close
        tp_res = await engine.execute_trade("sell", 1811.0, 0.055415, order_type="limit")
        self.assertIsNotNone(tp_res)
        ok_cancel = await engine.cancel_order(tp_res["id"])
        self.assertTrue(ok_cancel)

        # 4. Market SELL now succeeds cleanly (previously failed with 'Need 1811.0, have 0.0')
        sell_res = await engine.execute_trade("sell", 1811.0, 0.055205, order_type="market")
        self.assertIsNotNone(sell_res)
        self.assertEqual(sell_res["status"], "closed")
        self.assertAlmostEqual(engine.paper_balance_base, 0.0, places=6)


if __name__ == "__main__":
    unittest.main()
