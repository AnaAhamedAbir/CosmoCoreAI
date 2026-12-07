import asyncio
import importlib.util
import os
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_stubs():
    if "fastapi" not in sys.modules and importlib.util.find_spec("fastapi") is None:
        fa = types.ModuleType("fastapi")
        fa.HTTPException = Exception
        sys.modules["fastapi"] = fa

    if "redis" not in sys.modules and importlib.util.find_spec("redis") is None:
        redis_mod = types.ModuleType("redis")
        redis_async = types.ModuleType("redis.asyncio")
        redis_async.Redis = object
        redis_async.from_url = MagicMock()
        redis_mod.asyncio = redis_async
        sys.modules["redis"] = redis_mod
        sys.modules["redis.asyncio"] = redis_async

    if "app.core.config" not in sys.modules:
        cfg = types.ModuleType("app.core.config")
        cfg.settings = SimpleNamespace(API_V1_STR="/api/v1", REDIS_URL="redis://localhost:6379/0")
        sys.modules["app.core.config"] = cfg

    if "app.core.security" not in sys.modules:
        sec = types.ModuleType("app.core.security")
        sec.decrypt_key = lambda v: v
        sys.modules["app.core.security"] = sec

    if "app.services.websocket_manager" not in sys.modules:
        ws_mod = types.ModuleType("app.services.websocket_manager")
        ws_mod.manager = SimpleNamespace(broadcast=AsyncMock())
        sys.modules["app.services.websocket_manager"] = ws_mod

    if "app.services.exchange_pool" not in sys.modules:
        ep = types.ModuleType("app.services.exchange_pool")
        ep.get_or_create_exchange = AsyncMock()
        ep.is_ws_api_ready = lambda *a, **kw: False
        ep.schedule_ws_api_prewarm = lambda *a, **kw: None
        sys.modules["app.services.exchange_pool"] = ep

    if "app.services.notification" not in sys.modules:
        notif = types.ModuleType("app.services.notification")
        notif.NotificationService = SimpleNamespace(send_message=AsyncMock())
        sys.modules["app.services.notification"] = notif

    if "app.db.session" not in sys.modules:
        db_sess = types.ModuleType("app.db.session")
        db_sess.SessionLocal = lambda: SimpleNamespace(close=lambda: None)
        sys.modules["app.db.session"] = db_sess

    if "app.services.manual_trade_persistence" not in sys.modules:
        pers = types.ModuleType("app.services.manual_trade_persistence")
        pers.schedule_upsert_monitor = MagicMock()
        pers.schedule_update_monitor = MagicMock()
        pers.schedule_mark_terminal = MagicMock()
        pers.schedule_replace_entry_monitor_id = MagicMock()
        pers.schedule_throttled_trailing_hwm = MagicMock()
        sys.modules["app.services.manual_trade_persistence"] = pers


_install_stubs()

from app.services.bracket_order_service import BracketOrderService
from app.services import user_order_stream as uos


class TestTPEditRaceAndStaleLinkFix(unittest.TestCase):
    def setUp(self):
        BracketOrderService.ACTIVE_SOFTWARE_SL.clear()
        BracketOrderService.ACTIVE_ENTRY_BRACKETS.clear()
        BracketOrderService.KNOWN_TP_ORDER_IDS.clear()
        uos._replaced_order_ttl.clear()
        uos._scoped_replaced_ttl.clear()
        uos._unscoped_replaced_ttl.clear()
        uos._replaced_order_map.clear()

    def tearDown(self):
        BracketOrderService.ACTIVE_SOFTWARE_SL.clear()
        BracketOrderService.ACTIVE_ENTRY_BRACKETS.clear()
        BracketOrderService.KNOWN_TP_ORDER_IDS.clear()
        uos._replaced_order_ttl.clear()
        uos._scoped_replaced_ttl.clear()
        uos._unscoped_replaced_ttl.clear()
        uos._replaced_order_map.clear()

    def test_1_inflight_edit_race_never_clobbers_new_tp_id(self):
        """
        Reproduces exact VPS BTC/FDUSD race:
        While `_check_linked_tp_filled` awaits `fetch_order('26180482744')`,
        `editOrderWs` replaces `26180482744 -> 26180484684` and updates `sl_meta['tp_order_id']`.
        Then `fetch_order` returns `'canceled'` for `26180482744`.
        `sl_meta['tp_order_id']` MUST remain `'26180484684'`, NOT be wiped to None!
        """
        async def _run():
            sl_meta = {
                "id": "sl-race-1",
                "api_key_id": 1,
                "entry_order_id": "peg_1_BTC_FDUSD_1796664128",
                "tp_order_id": "26180482744",
                "tp_price": 47500.0,
                "amount": 0.0021,
                "symbol": "BTC/FDUSD",
                "side": "buy",
                "status": "monitoring",
            }
            BracketOrderService.ACTIVE_SOFTWARE_SL["sl-race-1"] = sl_meta
            BracketOrderService.KNOWN_TP_ORDER_IDS.add("26180482744")

            ex = SimpleNamespace(
                id="binance",
                amount_to_precision=lambda sym, amt: f"{float(amt):.5f}",
            )

            async def _fetch_order(oid, sym):
                # Simulate editOrderWs finishing while fetch_order is in flight
                uos.mark_order_replaced("26180482744", ttl_seconds=12.0)
                uos.record_order_replacement("26180482744", "26180484684", ttl_seconds=180.0)
                sl_meta["tp_order_id"] = "26180484684"
                sl_meta["tp_price"] = 47489.81
                return {"id": oid, "status": "canceled", "filled": 0.0}

            ex.fetch_order = AsyncMock(side_effect=_fetch_order)

            res = await BracketOrderService._check_linked_tp_filled(
                exchange=ex,
                symbol="BTC/FDUSD",
                is_futures=False,
                sl_meta=sl_meta,
                fallback_tp_order_id=None,
                user_id=1,
                entry_price=47573.98,
                opposite_side="buy",
                default_amount=0.0021,
                context_label="Smart Chase monitor",
            )
            self.assertFalse(res)
            self.assertEqual(sl_meta["tp_order_id"], "26180484684")
            self.assertFalse(sl_meta.get("tp_explicitly_cleared", False))

        asyncio.run(_run())

    def test_2_tp_edit_in_progress_skips_poll(self):
        """While `tp_edit_in_progress > 0`, `_check_linked_tp_filled` skips REST polling cleanly."""
        async def _run():
            sl_meta = {
                "id": "sl-guard-2",
                "api_key_id": 1,
                "tp_order_id": "26180482744",
                "tp_edit_in_progress": 1,
                "amount": 0.0021,
            }
            ex = SimpleNamespace(id="binance", fetch_order=AsyncMock())
            res = await BracketOrderService._check_linked_tp_filled(
                exchange=ex,
                symbol="BTC/FDUSD",
                is_futures=False,
                sl_meta=sl_meta,
                fallback_tp_order_id=None,
                user_id=1,
                entry_price=47573.98,
                opposite_side="buy",
                default_amount=0.0021,
            )
            self.assertFalse(res)
            ex.fetch_order.assert_not_awaited()
            self.assertEqual(sl_meta["tp_order_id"], "26180482744")

        asyncio.run(_run())

    def test_3_chained_tp_edits_self_heal_and_close_on_fill(self):
        """
        Reproduces Trade #1 (3 consecutive TP edits: A -> B -> C -> D).
        `_sync_live_tp_id` follows the chain to D, and when D fills on Spot Buy-Back,
        `_check_linked_tp_filled` returns True!
        """
        async def _run():
            uos.record_order_replacement("26180458832", "26180459171")
            uos.record_order_replacement("26180459171", "26180473139")
            uos.record_order_replacement("26180473139", "26180476337")

            sl_meta = {
                "id": "sl-chain-3",
                "api_key_id": 1,
                "entry_order_id": "peg_1_BTC_FDUSD_1796663469",
                "tp_order_id": "26180458832",  # stale initial ID
                "amount": 0.00209,
                "symbol": "BTC/FDUSD",
                "side": "buy",
            }
            ex = SimpleNamespace(
                id="binance",
                amount_to_precision=lambda sym, amt: f"{float(amt):.5f}",
                fetch_order=AsyncMock(return_value={
                    "id": "26180476337",
                    "status": "closed",
                    "filled": 0.00209,
                    "average": 47606.45,
                }),
            )

            with patch.object(BracketOrderService, "_send_tp_completed_notification", new=AsyncMock()):
                res = await BracketOrderService._check_linked_tp_filled(
                    exchange=ex,
                    symbol="BTC/FDUSD",
                    is_futures=False,
                    sl_meta=sl_meta,
                    fallback_tp_order_id=None,
                    user_id=1,
                    entry_price=47691.94,
                    opposite_side="buy",
                    default_amount=0.00209,
                )

            self.assertTrue(res)
            self.assertEqual(sl_meta["tp_order_id"], "26180476337")
            ex.fetch_order.assert_awaited_once_with("26180476337", "BTC/FDUSD")

        asyncio.run(_run())

    def test_4_genuine_tp_cancel_clears_once_and_never_resurrects_or_spams(self):
        """
        When a TP is genuinely canceled (NOT replaced/edited), `_check_linked_tp_filled`
        clears `sl_meta['tp_order_id'] = None` ONCE and subsequent calls NEVER resurrect
        the dead TP ID or spam Binance REST API.
        """
        async def _run():
            sl_meta = {
                "id": "sl-cancel-4",
                "api_key_id": 1,
                "entry_order_id": "entry-4",
                "tp_order_id": "99999",
                "amount": 0.0021,
                "symbol": "BTC/FDUSD",
                "side": "buy",
            }
            BracketOrderService.ACTIVE_ENTRY_BRACKETS["eb-4"] = {
                "entry_order_id": "entry-4",
                "tp_order_id": "99999",
                "api_key_id": 1,
                "cancelled": False,
            }
            ex = SimpleNamespace(
                id="binance",
                amount_to_precision=lambda sym, amt: f"{float(amt):.5f}",
                fetch_order=AsyncMock(return_value={"id": "99999", "status": "canceled", "filled": 0.0}),
            )

            # First check detects genuine cancel and clears link
            res1 = await BracketOrderService._check_linked_tp_filled(
                exchange=ex,
                symbol="BTC/FDUSD",
                is_futures=False,
                sl_meta=sl_meta,
                fallback_tp_order_id="99999",
                user_id=1,
                entry_price=47573.98,
                opposite_side="buy",
                default_amount=0.0021,
            )
            self.assertFalse(res1)
            self.assertIsNone(sl_meta["tp_order_id"])
            self.assertTrue(sl_meta["tp_explicitly_cleared"])
            self.assertIsNone(BracketOrderService.ACTIVE_ENTRY_BRACKETS["eb-4"]["tp_order_id"])
            self.assertEqual(ex.fetch_order.await_count, 1)

            # Second check even with stale fallback_tp_order_id='99999' must NOT resurrect or poll!
            self.assertIsNone(BracketOrderService._sync_live_tp_id(sl_meta))
            res2 = await BracketOrderService._check_linked_tp_filled(
                exchange=ex,
                symbol="BTC/FDUSD",
                is_futures=False,
                sl_meta=sl_meta,
                fallback_tp_order_id="99999",
                user_id=1,
                entry_price=47573.98,
                opposite_side="buy",
                default_amount=0.0021,
            )
            self.assertFalse(res2)
            self.assertEqual(ex.fetch_order.await_count, 1)  # Zero extra REST calls!

        asyncio.run(_run())

    def test_5_ws_instant_tp_fill_closes_without_rest_poll(self):
        """WS-pushed TP fill (`ws_tp_filled_order`) closes SL monitor immediately with 0 REST calls."""
        async def _run():
            sl_meta = {
                "id": "sl-ws-5",
                "api_key_id": 1,
                "entry_order_id": "entry-5",
                "tp_order_id": "26180484684",
                "amount": 0.0021,
                "symbol": "BTC/FDUSD",
                "side": "buy",
                "ws_tp_filled_order": {
                    "id": "26180484684",
                    "status": "closed",
                    "filled": 0.0021,
                    "average": 47489.81,
                },
            }
            ex = SimpleNamespace(
                id="binance",
                amount_to_precision=lambda sym, amt: f"{float(amt):.5f}",
                fetch_order=AsyncMock(),
            )
            with patch.object(BracketOrderService, "_send_tp_completed_notification", new=AsyncMock()):
                res = await BracketOrderService._check_linked_tp_filled(
                    exchange=ex,
                    symbol="BTC/FDUSD",
                    is_futures=False,
                    sl_meta=sl_meta,
                    fallback_tp_order_id=None,
                    user_id=1,
                    entry_price=47573.98,
                    opposite_side="buy",
                    default_amount=0.0021,
                )
            self.assertTrue(res)
            ex.fetch_order.assert_not_awaited()

        asyncio.run(_run())

    def test_6_end_to_end_smart_chase_loop_after_tp_edit_auto_removes_sl_on_fill(self):
        """
        End-to-end simulation of `_smart_chase_monitor_loop`:
        1. Starts with TP #26180482744 on Spot Buy-Back BTC/FDUSD.
        2. TP is edited to #26180484684 (old #26180482744 is canceled).
        3. New TP #26180484684 fills on Binance.
        4. Smart Chase loop detects fill, exits cleanly, clears ACTIVE_SOFTWARE_SL,
           closes ACTIVE_ENTRY_BRACKETS, and emits `_emit_sl_chart_removal`!
        """
        async def _run():
            sl_id = "sl-e2e-6"
            entry_id = "peg_1_BTC_FDUSD_e2e"
            BracketOrderService.ACTIVE_ENTRY_BRACKETS[entry_id] = {
                "entry_order_id": entry_id,
                "tp_order_id": "26180482744",
                "tp_price": 47520.0,
                "amount": 0.0021,
                "symbol": "BTC/FDUSD",
                "side": "buy",
                "api_key_id": 1,
                "cancelled": False,
            }
            order_states = {
                "26180482744": {"id": "26180482744", "status": "open", "filled": 0.0, "price": 47520.0},
                "26180484684": {"id": "26180484684", "status": "open", "filled": 0.0, "price": 47489.81},
            }

            async def _fetch_order(oid, sym):
                return dict(order_states[str(oid)])

            ex = SimpleNamespace(
                id="binance",
                amount_to_precision=lambda sym, amt: f"{float(amt):.5f}",
                fetch_order=AsyncMock(side_effect=_fetch_order),
            )
            api_key_rec = SimpleNamespace(id=1, exchange="binance")
            emit_mock = AsyncMock()

            async def _driver():
                # Wait until loop registers sl_id
                while sl_id not in BracketOrderService.ACTIVE_SOFTWARE_SL:
                    await asyncio.sleep(0.01)
                await asyncio.sleep(0.05)

                # Simulate user dragging TP on chart: 26180482744 -> 26180484684
                uos.mark_order_replaced("26180482744", ttl_seconds=12.0)
                s_data = BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id]
                s_data["tp_edit_in_progress"] = 1
                order_states["26180482744"]["status"] = "canceled"
                await asyncio.sleep(0.05)
                uos.record_order_replacement("26180482744", "26180484684", ttl_seconds=180.0)
                s_data["tp_order_id"] = "26180484684"
                s_data["tp_price"] = 47489.81
                BracketOrderService.ACTIVE_ENTRY_BRACKETS[entry_id]["tp_order_id"] = "26180484684"
                s_data["tp_edit_in_progress"] = 0

                await asyncio.sleep(0.05)
                # Simulate new TP #26180484684 filling on Binance!
                order_states["26180484684"]["status"] = "closed"
                order_states["26180484684"]["filled"] = 0.0021
                order_states["26180484684"]["average"] = 47489.81

            with patch.object(
                BracketOrderService,
                "_fetch_ticker_fast",
                new=AsyncMock(return_value={"last": 47489.0, "bid": 47488.9, "ask": 47489.1}),
            ), patch.object(
                BracketOrderService,
                "_send_tp_completed_notification",
                new=AsyncMock(),
            ), patch.object(
                BracketOrderService,
                "_emit_sl_chart_removal",
                new=emit_mock,
            ):
                loop_task = asyncio.create_task(
                    BracketOrderService._smart_chase_monitor_loop(
                        exchange=ex,
                        symbol="BTC/FDUSD",
                        opposite_side="buy",
                        amount=0.0021,
                        entry_price=47573.98,
                        sl_price=47832.32,
                        max_deviation_pct=1.0,
                        chase_delay_ms=100,
                        max_attempts=5,
                        is_futures=False,
                        user_id=1,
                        api_key_record=api_key_rec,
                        tp_order_id="26180482744",
                        entry_order_id=entry_id,
                        tp_price=47520.0,
                        sl_id=sl_id,
                    )
                )
                driver_task = asyncio.create_task(_driver())
                await asyncio.wait_for(asyncio.gather(loop_task, driver_task), timeout=5.0)

            self.assertNotIn(sl_id, BracketOrderService.ACTIVE_SOFTWARE_SL)
            self.assertNotIn(entry_id, BracketOrderService.ACTIVE_ENTRY_BRACKETS)
            emit_mock.assert_awaited_once()
            call_kwargs = emit_mock.await_args.kwargs
            self.assertEqual(call_kwargs["sl_id"], sl_id)
            self.assertEqual(call_kwargs["extra_ids"], ["26180484684"])

        asyncio.run(_run())

    def test_7_multi_tenant_saas_isolation_between_users(self):
        """
        SaaS isolation: User 1 (api_key_id=1) replacing order '501' on BTC/FDUSD
        must NEVER mask or rewrite User 2's (api_key_id=2) order '501' on ETH/USDT.
        """
        uos.mark_order_replaced("501", ttl_seconds=12.0, api_key_id=1, symbol="BTC/FDUSD")
        uos.record_order_replacement("501", "502", ttl_seconds=180.0, api_key_id=1, symbol="BTC/FDUSD")

        self.assertTrue(uos.is_order_replaced("501", api_key_id=1, symbol="BTC/FDUSD"))
        self.assertEqual(uos.resolve_replaced_order_id("501", api_key_id=1, symbol="BTC/FDUSD"), "502")

        # Different tenant/user MUST NOT see User 1's replacement!
        self.assertFalse(uos.is_order_replaced("501", api_key_id=2, symbol="ETH/USDT"))
        self.assertEqual(uos.resolve_replaced_order_id("501", api_key_id=2, symbol="ETH/USDT"), "501")


if __name__ == "__main__":
    unittest.main()
