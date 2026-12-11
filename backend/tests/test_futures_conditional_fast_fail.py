import asyncio
import importlib.util
import os
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_missing_stubs() -> None:
    if importlib.util.find_spec("jose") is None and "app.core.security" not in sys.modules:
        sec = types.ModuleType("app.core.security")
        sec.verify_token = MagicMock(return_value=None)
        sec.decrypt_key = lambda k: k
        sys.modules["app.core.security"] = sec
    if importlib.util.find_spec("redis") is None and "app.core.redis" not in sys.modules:
        rc = types.ModuleType("app.core.redis")
        rc.redis_manager = SimpleNamespace(get_redis=lambda: None)
        sys.modules["app.core.redis"] = rc
    if importlib.util.find_spec("telegram") is None and "app.services.notification" not in sys.modules:
        notif = types.ModuleType("app.services.notification")
        notif.NotificationService = SimpleNamespace(send_message=AsyncMock())
        sys.modules["app.services.notification"] = notif
    if "app.services.websocket_manager" not in sys.modules:
        wsm = types.ModuleType("app.services.websocket_manager")
        wsm.manager = SimpleNamespace(broadcast=AsyncMock())
        sys.modules["app.services.websocket_manager"] = wsm


_install_missing_stubs()

from app.services.bracket_order_service import BracketOrderService


class _FakeBinanceExchange:
    def __init__(self, markets):
        self.markets = markets
        self.create_order = AsyncMock()
        self.fapiPrivatePostAlgoOrder = AsyncMock()
        self.fapiPrivatePostOrder = AsyncMock()
        self.dapiPrivatePostOrder = AsyncMock()

    def amount_to_precision(self, symbol, amount):
        return f"{float(amount):.6f}".rstrip("0").rstrip(".") or "0"

    def price_to_precision(self, symbol, price):
        return f"{float(price):.2f}".rstrip("0").rstrip(".") or "0"


class TestFuturesConditionalFastFail(unittest.IsolatedAsyncioTestCase):
    async def test_linear_tier1_success_returns_without_fallback(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.create_order.return_value = {"id": "algo_101", "status": "open"}

        res = await BracketOrderService._place_futures_conditional_order(
            ex, "BTC/USDC:USDC", "STOP_MARKET", "buy", 0.006, stop_price=46765.5, extra_params={"reduceOnly": True}
        )

        self.assertEqual(res["id"], "algo_101")
        ex.create_order.assert_awaited_once()
        ex.fapiPrivatePostAlgoOrder.assert_not_awaited()
        ex.fapiPrivatePostOrder.assert_not_awaited()

    async def test_linear_tier1_minus_2021_fast_fails_without_tier2_or_tier3(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.create_order.side_effect = RuntimeError(
            'binance {"code":-2021,"msg":"Order would immediately trigger."}'
        )
        ex.fapiPrivatePostOrder.side_effect = RuntimeError(
            'binance {"code":-4120,"msg":"Order type not supported for this endpoint."}'
        )

        with self.assertRaises(RuntimeError) as ctx:
            await BracketOrderService._place_futures_conditional_order(
                ex, "BTC/USDC:USDC", "STOP_MARKET", "buy", 0.006, stop_price=46765.5, extra_params={"reduceOnly": True}
            )

        self.assertIn("-2021", str(ctx.exception))
        self.assertNotIn("-4120", str(ctx.exception))
        ex.create_order.assert_awaited_once()
        ex.fapiPrivatePostAlgoOrder.assert_not_awaited()
        ex.fapiPrivatePostOrder.assert_not_awaited()

    async def test_linear_retryable_tier1_error_falls_back_to_tier2_algo(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.create_order.side_effect = RuntimeError("transient ccxt parameter error")
        ex.fapiPrivatePostAlgoOrder.return_value = {"algoId": "998877"}

        res = await BracketOrderService._place_futures_conditional_order(
            ex, "BTC/USDC:USDC", "STOP_MARKET", "buy", 0.006, stop_price=46765.5, extra_params={"reduceOnly": True}
        )

        self.assertEqual(res["id"], "998877")
        ex.create_order.assert_awaited_once()
        ex.fapiPrivatePostAlgoOrder.assert_awaited_once()
        ex.fapiPrivatePostOrder.assert_not_awaited()

    async def test_linear_never_calls_deprecated_fapi_order_when_tier2_fails(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.create_order.side_effect = RuntimeError("tier1 network blip")
        ex.fapiPrivatePostAlgoOrder.side_effect = RuntimeError(
            'binance {"code":-4003,"msg":"Quantity less than or equal to zero."}'
        )
        ex.fapiPrivatePostOrder.side_effect = RuntimeError(
            'binance {"code":-4120,"msg":"Order type not supported for this endpoint."}'
        )

        with self.assertRaises(RuntimeError) as ctx:
            await BracketOrderService._place_futures_conditional_order(
                ex, "BTC/USDC:USDC", "STOP_MARKET", "buy", 0.006, stop_price=46765.5, extra_params={"reduceOnly": True}
            )

        self.assertIn("-4003", str(ctx.exception))
        self.assertNotIn("-4120", str(ctx.exception))
        ex.fapiPrivatePostOrder.assert_not_awaited()

    async def test_coinm_inverse_still_uses_dapi_post_order_and_fast_fails_on_2021(self):
        ex = _FakeBinanceExchange({"DOGE/USD:DOGE": {"id": "DOGEUSD_PERP", "inverse": True}})
        ex.dapiPrivatePostOrder.return_value = {"orderId": "554433"}

        res = await BracketOrderService._place_futures_conditional_order(
            ex, "DOGE/USD:DOGE", "STOP_MARKET", "sell", 5, stop_price=0.12, extra_params={"reduceOnly": True}
        )
        self.assertEqual(res["id"], "554433")
        ex.dapiPrivatePostOrder.assert_awaited_once()
        ex.fapiPrivatePostAlgoOrder.assert_not_awaited()
        ex.create_order.assert_not_awaited()

        ex.dapiPrivatePostOrder.reset_mock()
        ex.dapiPrivatePostOrder.side_effect = RuntimeError(
            'binance {"code":-2021,"msg":"Order would immediately trigger."}'
        )
        with self.assertRaises(RuntimeError) as ctx:
            await BracketOrderService._place_futures_conditional_order(
                ex, "DOGE/USD:DOGE", "STOP_MARKET", "sell", 5, stop_price=0.12, extra_params={"reduceOnly": True}
            )
        self.assertIn("-2021", str(ctx.exception))
        ex.create_order.assert_not_awaited()

    def test_non_retryable_error_does_not_false_match_unrelated_uuid_2021(self):
        self.assertFalse(
            BracketOrderService._is_non_retryable_conditional_error(
                RuntimeError("network timeout request_id=abcd-2021-ef99")
            )
        )
        self.assertTrue(
            BracketOrderService._is_non_retryable_conditional_error(
                RuntimeError('binance {"code":-2021,"msg":"Order would immediately trigger."}')
            )
        )

    async def test_update_software_bracket_clears_stale_disaster_id_on_2021_and_rearms_when_dragged_safe(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.cancel_order = AsyncMock(return_value={"status": "canceled"})
        ex.create_order.side_effect = RuntimeError(
            'binance {"code":-2021,"msg":"Order would immediately trigger."}'
        )
        sl_id = "test_sl_fixed_fallback_1"
        BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id] = {
            "id": sl_id,
            "api_key_id": 1,
            "user_id": 1,
            "symbol": "BTC/USDC:USDC",
            "side": "buy",
            "amount": 0.006,
            "type": "fixed",
            "mode": "STOP",
            "price": 46765.5,
            "trigger_price": 46765.5,
            "entry_price": 46760.5,
            "disaster_sl_order_id": "old_native_sl_999",
            "is_futures": True,
            "exchange": ex,
            "status": "monitoring",
            "anti_wick_mode": "instant",
        }
        try:
            with patch.object(
                BracketOrderService,
                "_apply_futures_exit_params",
                new=AsyncMock(return_value={"stopPrice": 46764.0, "reduceOnly": True}),
            ), patch.object(
                BracketOrderService,
                "_cancel_futures_order_universal",
                new=AsyncMock(return_value={"status": "canceled"}),
            ):
                await BracketOrderService.update_software_bracket(
                    sl_id, 46764.0, api_key_id=1, user_id=None, send_notify=False
                )

            # Must NOT retry on -2021, and MUST clear stale cancelled disaster_sl_order_id to None!
            ex.create_order.assert_awaited_once()
            self.assertIsNone(BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id]["disaster_sl_order_id"])
            self.assertIsNone(
                BracketOrderService._sync_live_disaster_id(
                    BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id], "old_native_sl_999"
                )
            )

            # Now user drags Fixed SL wider to a safe price -> automatically re-arms Native SL on Binance!
            ex.create_order.reset_mock()
            ex.create_order.side_effect = None
            ex.create_order.return_value = {"id": "rearmed_native_sl_777", "status": "open"}
            with patch.object(
                BracketOrderService,
                "_apply_futures_exit_params",
                new=AsyncMock(return_value={"stopPrice": 47000.0, "reduceOnly": True}),
            ):
                await BracketOrderService.update_software_bracket(
                    sl_id, 47000.0, api_key_id=1, user_id=None, send_notify=False
                )

            ex.create_order.assert_awaited_once()
            self.assertEqual(
                BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id]["disaster_sl_order_id"],
                "rearmed_native_sl_777",
            )
            self.assertEqual(
                BracketOrderService._sync_live_disaster_id(
                    BracketOrderService.ACTIVE_SOFTWARE_SL[sl_id], "old_native_sl_999"
                ),
                "rearmed_native_sl_777",
            )
        finally:
            BracketOrderService.ACTIVE_SOFTWARE_SL.pop(sl_id, None)

    async def test_fixed_sl_software_fallback_triggers_immediately_without_initial_1500ms_sleep(self):
        ex = _FakeBinanceExchange({"BTC/USDC:USDC": {"id": "BTCUSDC", "inverse": False}})
        ex.create_market_order = AsyncMock(return_value={"id": "mkt_exit_1", "status": "closed"})
        sleep_calls = []

        async def _fake_sleep(sec):
            sleep_calls.append(sec)

        with patch.object(
            BracketOrderService,
            "_fetch_ticker_fast",
            new=AsyncMock(return_value={"last": 46770.0}),
        ), patch.object(
            BracketOrderService,
            "_check_linked_tp_filled",
            new=AsyncMock(return_value=False),
        ), patch.object(
            BracketOrderService,
            "_cancel_futures_order_universal",
            new=AsyncMock(return_value=None),
        ), patch.object(
            BracketOrderService,
            "_apply_futures_exit_params",
            new=AsyncMock(return_value={"reduceOnly": True}),
        ), patch("app.services.bracket_order_service.asyncio.sleep", side_effect=_fake_sleep):
            await BracketOrderService._fixed_sl_auto_breakeven_loop(
                exchange=ex,
                symbol="BTC/USDC:USDC",
                opposite_side="buy",
                amount=0.006,
                entry_price=46760.5,
                initial_sl_price=46765.5,
                is_futures=True,
                user_id=None,
                api_key_record=SimpleNamespace(id=1, exchange="binance"),
                tp_order_id="tp_123",
                disaster_sl_order_id=None,
                auto_breakeven_enabled=False,
                anti_wick_mode="instant",
                sl_id="test_sw_fallback_instant",
            )

        # Must execute market exit immediately on tick 0 without sleeping 1.5s first!
        ex.create_market_order.assert_awaited_once()
        self.assertNotIn(1.5, sleep_calls)


if __name__ == "__main__":
    unittest.main()
