import asyncio
import unittest
from unittest.mock import MagicMock

import ccxt.pro as ccxtpro
from ccxt.base.errors import ExchangeError

from app.core.ccxt_patches import _patch_ws_client_receive_loop, apply_ccxt_patches


class TestCcxtOkxWsPatch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        apply_ccxt_patches()

    def test_okx_ws_urls_use_port_443(self):
        ex = ccxtpro.okx()
        self.assertEqual(ex.urls["api"]["ws"], "wss://ws.okx.com/ws/v5")
        self.assertEqual(ex.urls["test"]["ws"], "wss://wspap.okx.com/ws/v5")
        self.assertEqual(ex.get_url("tickers", "public"), "wss://ws.okx.com/ws/v5/public")
        self.assertEqual(ex.get_url("orders", "private"), "wss://ws.okx.com/ws/v5/private")
        self.assertEqual(ex.get_url("candle1m", "public"), "wss://ws.okx.com/ws/v5/business")

    def test_okx_sandbox_mode_uses_port_443(self):
        ex = ccxtpro.okx()
        ex.set_sandbox_mode(True)
        self.assertEqual(ex.urls["api"]["ws"], "wss://wspap.okx.com/ws/v5")
        self.assertNotIn(":8443", ex.get_url("tickers", "public"))

    def test_myokx_and_okxus_ws_urls_use_port_443(self):
        if hasattr(ccxtpro, "myokx"):
            myokx = ccxtpro.myokx()
            self.assertEqual(myokx.urls["api"]["ws"], "wss://wseea.okx.com/ws/v5")
            self.assertEqual(myokx.urls["test"]["ws"], "wss://wseeapap.okx.com/ws/v5")
        if hasattr(ccxtpro, "okxus"):
            okxus = ccxtpro.okxus()
            self.assertEqual(okxus.urls["api"]["ws"], "wss://wsus.okx.com/ws/v5")
            self.assertEqual(okxus.urls["test"]["ws"], "wss://wsuspap.okx.com/ws/v5")

    def test_notice_event_does_not_reject_client_futures(self):
        ex = ccxtpro.okx()
        client = MagicMock()
        notice_msg = {
            "event": "notice",
            "msg": "WebSocket port 8443 will be retired soon. Please migrate to port 443.",
            "code": "64010",
            "connId": "cadb6fdf",
        }
        res = ex.handle_error_message(client, notice_msg)
        self.assertFalse(res)
        client.reject.assert_not_called()

    def test_real_error_event_still_rejects_client(self):
        ex = ccxtpro.okx()
        client = MagicMock()
        err_msg = {
            "event": "error",
            "msg": "channel:invalid doesn't exist",
            "code": "60018",
            "connId": "abc123",
        }
        res = ex.handle_error_message(client, err_msg)
        self.assertFalse(res)
        client.reject.assert_called_once()
        rejected_exc = client.reject.call_args[0][0]
        self.assertIsInstance(rejected_exc, ExchangeError)

    def test_normal_data_frame_passes_through(self):
        ex = ccxtpro.okx()
        client = MagicMock()
        data_msg = {"arg": {"channel": "tickers", "instId": "BTC-USDT"}, "data": [{"last": "100000"}]}
        self.assertTrue(ex.handle_error_message(client, data_msg))
        client.reject.assert_not_called()

    def test_patch_is_idempotent(self):
        describe_before = ccxtpro.okx.describe
        handler_before = ccxtpro.okx.handle_error_message
        apply_ccxt_patches()
        self.assertIs(ccxtpro.okx.describe, describe_before)
        self.assertIs(ccxtpro.okx.handle_error_message, handler_before)

    def test_ws_client_receive_loop_handles_cancelled_task(self):
        # Simulate ccxt<=4.5.56 Client.receive_loop that calls resolved.exception()
        # without checking resolved.cancelled() first.
        class LegacyWsClient:
            def __init__(self, loop):
                self.asyncio_loop = loop
                self.handled = []
                self.rejected = []
                self.tasks = []

            async def receive(self):
                await asyncio.sleep(10)
                return "msg"

            def receive_loop(self):
                task = self.asyncio_loop.create_task(self.receive())
                self.tasks.append(task)

                def after_interrupt(resolved):
                    exc = resolved.exception()
                    if exc is None:
                        self.handled.append(resolved.result())
                    else:
                        self.rejected.append(exc)

                task.add_done_callback(after_interrupt)

        _patch_ws_client_receive_loop(LegacyWsClient)

        async def run():
            loop = asyncio.get_running_loop()
            loop_exceptions = []
            loop.set_exception_handler(lambda _l, ctx: loop_exceptions.append(ctx))

            client = LegacyWsClient(loop)
            client.receive_loop()
            # Ensure receive was restored cleanly on instance
            self.assertNotIn("receive", client.__dict__)
            self.assertIs(client.asyncio_loop, loop)

            client.tasks[0].cancel()
            try:
                await client.tasks[0]
            except asyncio.CancelledError:
                pass
            await asyncio.sleep(0)
            return loop_exceptions, client

        loop_exceptions, client = asyncio.run(run())
        self.assertEqual(loop_exceptions, [])
        self.assertEqual(client.handled, [])
        self.assertEqual(client.rejected, [])

    def test_ws_client_receive_loop_still_passes_real_errors_and_messages(self):
        class LegacyWsClient:
            def __init__(self, loop):
                self.asyncio_loop = loop
                self.handled = []
                self.rejected = []
                self.tasks = []
                self.mode = "ok"

            async def receive(self):
                if self.mode == "err":
                    raise RuntimeError("boom")
                return "hello"

            def receive_loop(self):
                task = self.asyncio_loop.create_task(self.receive())
                self.tasks.append(task)

                def after_interrupt(resolved):
                    exc = resolved.exception()
                    if exc is None:
                        self.handled.append(resolved.result())
                    else:
                        self.rejected.append(str(exc))

                task.add_done_callback(after_interrupt)

        _patch_ws_client_receive_loop(LegacyWsClient)

        async def run():
            loop = asyncio.get_running_loop()
            client = LegacyWsClient(loop)
            client.receive_loop()
            await asyncio.sleep(0)
            client.mode = "err"
            client.receive_loop()
            for t in client.tasks:
                try:
                    await t
                except RuntimeError:
                    pass
            await asyncio.sleep(0)
            return client

        client = asyncio.run(run())
        self.assertEqual(client.handled, ["hello"])
        self.assertEqual(client.rejected, ["boom"])


if __name__ == "__main__":
    unittest.main()
