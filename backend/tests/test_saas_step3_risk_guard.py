"""
Step 3 SaaS Features Verification Tests (Account-Level Daily Max Loss Kill-Switch)
==================================================================================
Covers:
  1. Config normalization & live UTC daily budget telemetry
  2. Paper trade isolation (paper losses never trip live kill-switch by default)
  3. Multi-tenant breach enforcement: stops ONLY breached user's bots, never other users
  4. Breach action: stop_all_keep_positions vs stop_all_close_positions (+ liquidation fallback)
  5. Idempotent breach lock (concurrent/subsequent losses do not double-stop)
  6. Start guard blocking new live starts until manual reset_kill_switch()
  7. BaseWallHunterBot.total_realized_pnl setter integration
"""

import asyncio
import os
import sys
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from tests.test_wallhunter_audit_fixes import _install_missing_third_party_stubs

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


class TestAccountRiskGuardKillSwitch(unittest.IsolatedAsyncioTestCase):

    def _fresh_guard(self):
        from app.services.account_risk_guard import AccountRiskGuardService
        guard = AccountRiskGuardService()
        # Disable real Redis/DB side effects for deterministic unit testing
        guard._get_sync_redis = lambda: None
        return guard

    async def test_config_budget_and_paper_isolation(self):
        guard = self._fresh_guard()
        guard.update_config(10, {"enabled": True, "daily_max_loss_usd": 100.0, "include_paper_trades": False})

        # Huge paper loss must be ignored
        res_paper = await guard.record_realized_pnl(10, -5000.0, bot_id=1, symbol="BTC/USDT", is_paper=True)
        self.assertFalse(res_paper["tripped"])
        self.assertTrue(res_paper.get("ignored_paper"))

        # Small live loss stays within budget
        res_live = await guard.record_realized_pnl(10, -40.0, bot_id=1, symbol="BTC/USDT", is_paper=False)
        self.assertFalse(res_live["tripped"])
        st = guard.get_status(10)
        self.assertEqual(st["daily_realized_pnl_usd"], -40.0)
        self.assertEqual(st["daily_loss_used_usd"], 40.0)
        self.assertEqual(st["remaining_loss_budget_usd"], 60.0)
        self.assertEqual(st["loss_used_pct"], 40.0)
        self.assertFalse(st["is_tripped"])

    async def test_live_breach_stops_only_owner_bots_blocks_start_and_resets(self):
        guard = self._fresh_guard()
        guard.update_config(
            1,
            {
                "enabled": True,
                "daily_max_loss_usd": 100.0,
                "action_on_breach": "stop_all_keep_positions",
                "block_new_starts": True,
            },
        )

        # Build mock BotManager with User 1 bots (101, 102) and User 2 bot (201)
        fake_mgr = MagicMock()
        fake_mgr.active_bots = {
            101: types.SimpleNamespace(owner_id=1),
            102: types.SimpleNamespace(owner_id=1),
            201: types.SimpleNamespace(owner_id=2),
        }
        fake_mgr.stop_bot = AsyncMock(return_value={"status": "success"})

        with patch.object(guard, "_emit_breach_notifications", new=AsyncMock()):
            res = await guard.record_realized_pnl(
                1,
                -125.0,
                bot_id=101,
                symbol="ETH/USDT",
                is_paper=False,
                manager=fake_mgr,
            )

        self.assertTrue(res["tripped"])
        self.assertTrue(res["newly_tripped"])
        self.assertEqual(sorted(res["stopped_bot_ids"]), [101, 102])
        # Only User 1's bots stopped with keep-positions flags; User 2 untouched!
        called_ids = sorted(call.args[0] for call in fake_mgr.stop_bot.await_args_list)
        self.assertEqual(called_ids, [101, 102])
        for call in fake_mgr.stop_bot.await_args_list:
            self.assertFalse(call.kwargs["liquidate_positions"])
            self.assertFalse(call.kwargs["cancel_exchange_orders"])

        # Subsequent loss on same day is idempotent (no duplicate stop storm)
        fake_mgr.stop_bot.reset_mock()
        res2 = await guard.record_realized_pnl(1, -20.0, bot_id=101, is_paper=False, manager=fake_mgr)
        self.assertTrue(res2["already_tripped"])
        fake_mgr.stop_bot.assert_not_awaited()

        # Start guard blocks LIVE starts for User 1, allows PAPER starts, allows User 2
        can_live, reason = guard.check_can_start_bot(1, is_paper_trading=False)
        self.assertFalse(can_live)
        self.assertIn("Kill-Switch ACTIVE", reason)

        can_paper, _ = guard.check_can_start_bot(1, is_paper_trading=True)
        self.assertTrue(can_paper)

        can_u2, _ = guard.check_can_start_bot(2, is_paper_trading=False)
        self.assertTrue(can_u2)

        # Manual reset unlocks User 1
        reset_st = guard.reset_kill_switch(1, reset_daily_pnl=True)
        self.assertFalse(reset_st["is_tripped"])
        self.assertEqual(reset_st["daily_realized_pnl_usd"], 0.0)
        can_after, _ = guard.check_can_start_bot(1, is_paper_trading=False)
        self.assertTrue(can_after)

    async def test_breach_close_positions_action_and_fallback_on_liquidation_error(self):
        guard = self._fresh_guard()
        guard.update_config(
            5,
            {
                "enabled": True,
                "daily_max_loss_usd": 50.0,
                "action_on_breach": "stop_all_close_positions",
            },
        )

        fake_mgr = MagicMock()
        fake_mgr.active_bots = {501: types.SimpleNamespace(owner_id=5)}

        async def _stop_side_effect(bid, liquidate_positions=False, cancel_exchange_orders=False):
            if liquidate_positions:
                return {"status": "error", "message": "Exchange margin error"}
            return {"status": "success"}

        fake_mgr.stop_bot = AsyncMock(side_effect=_stop_side_effect)

        with patch.object(guard, "_emit_breach_notifications", new=AsyncMock()):
            res = await guard.record_realized_pnl(5, -75.0, bot_id=501, is_paper=False, manager=fake_mgr)

        self.assertTrue(res["tripped"])
        # First attempted liquidate=True, then fell back to liquidate=False so automation halts!
        self.assertEqual(fake_mgr.stop_bot.await_count, 2)
        self.assertTrue(fake_mgr.stop_bot.await_args_list[0].kwargs["liquidate_positions"])
        self.assertFalse(fake_mgr.stop_bot.await_args_list[1].kwargs["liquidate_positions"])

    async def test_base_wallhunter_pnl_setter_feeds_account_risk_guard(self):
        from app.strategies.wall_hunter.base import BaseWallHunterBot
        from app.services import account_risk_guard as arg_mod

        bot = BaseWallHunterBot()
        bot.bot_id = 901
        bot.owner_id = 77
        bot.symbol = "SOL/USDT"
        bot.is_paper_trading = False
        bot._total_realized_pnl = 0.0

        mock_schedule = MagicMock()
        with patch.object(arg_mod.account_risk_guard, "schedule_realized_pnl_record", mock_schedule):
            bot.total_realized_pnl = -65.5

        mock_schedule.assert_called_once_with(
            user_id=77,
            delta_usd=-65.5,
            bot_id=901,
            symbol="SOL/USDT",
            is_paper=False,
        )

    def test_get_config_falls_back_to_sessionlocal_when_db_none_and_redis_empty(self):
        guard = self._fresh_guard()
        fake_row = types.SimpleNamespace(
            enabled=True,
            daily_max_loss_usd=250.0,
            action_on_breach="stop_all_close_positions",
            block_new_starts=True,
            include_paper_trades=False,
        )
        fake_session = MagicMock()
        fake_session.query.return_value.filter.return_value.first.return_value = fake_row
        guard._table_ensured = True

        with patch("app.db.session.SessionLocal", return_value=fake_session):
            cfg = guard.get_config(42, db=None)

        self.assertTrue(cfg["enabled"])
        self.assertEqual(cfg["daily_max_loss_usd"], 250.0)
        self.assertEqual(cfg["action_on_breach"], "stop_all_close_positions")
        fake_session.close.assert_called_once()

    async def test_bot_manager_start_bot_enforces_account_kill_switch_and_clears_starting_lock(self):
        from app.services.bot_manager import BotManager
        from app.services import account_risk_guard as arg_mod

        mgr = BotManager()
        mock_db = MagicMock()
        live_bot = MagicMock(
            id=955,
            owner_id=88,
            is_paper_trading=False,
            exchange="binance",
            market="BTC/USDT",
            timeframe="1m",
            strategy="wall_hunter",
            config={},
        )
        mock_db.query.return_value.filter.return_value.first.return_value = live_bot

        with patch.object(
            arg_mod.account_risk_guard,
            "check_can_start_bot",
            return_value=(False, "Account Kill-Switch ACTIVE: Daily max loss reached."),
        ):
            res = await mgr.start_bot(955, db=mock_db)

        self.assertEqual(res["status"], "error")
        self.assertIn("Kill-Switch ACTIVE", res["message"])
        self.assertNotIn(955, mgr.active_bots)


if __name__ == "__main__":
    unittest.main()
