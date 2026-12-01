import asyncio
import importlib.util
import os
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock


BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_stubs():
    if importlib.util.find_spec("fastapi") is None and "fastapi" not in sys.modules:
        fa = types.ModuleType("fastapi")
        fa.HTTPException = Exception
        sys.modules["fastapi"] = fa

    if importlib.util.find_spec("redis") is None and "redis" not in sys.modules:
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

    if "app.services.exchange_pool" not in sys.modules:
        ep = types.ModuleType("app.services.exchange_pool")
        ep.get_or_create_exchange = AsyncMock(return_value=None)
        ep.is_ws_api_ready = lambda *a, **kw: False
        ep.schedule_ws_api_prewarm = lambda *a, **kw: None
        sys.modules["app.services.exchange_pool"] = ep

    if "app.services.notification" not in sys.modules:
        notif = types.ModuleType("app.services.notification")

        class NotificationService:
            sent_messages = []

            @staticmethod
            async def send_message(db, user_id, msg, **kwargs):
                NotificationService.sent_messages.append((user_id, msg, kwargs))

        notif.NotificationService = NotificationService
        sys.modules["app.services.notification"] = notif

    if "app.services.websocket_manager" not in sys.modules:
        wsm = types.ModuleType("app.services.websocket_manager")
        wsm.manager = SimpleNamespace(broadcast=AsyncMock())
        sys.modules["app.services.websocket_manager"] = wsm

    if "app.db.session" not in sys.modules:
        dbs = types.ModuleType("app.db.session")

        class DummySession:
            def close(self):
                pass

        dbs.SessionLocal = lambda: DummySession()
        sys.modules["app.db.session"] = dbs


_install_stubs()

from app.services.bracket_order_service import BracketOrderService  # noqa: E402
from app.services.notification import NotificationService  # noqa: E402
from app.services.user_order_stream import _has_live_sl_or_entry_for_tp, _replaced_order_ttl  # noqa: E402


class MockFuturesExchange:
    def __init__(self, symbol="BTC/USDC:USDC", live_position_amt=0.0):
        self.id = "binance"
        self.symbol = symbol
        self.live_position_amt = live_position_amt
        self.markets = {
            symbol: {
                "id": "BTCUSDC",
                "symbol": symbol,
                "linear": True,
                "inverse": False,
                "precision": {"price": 0.1, "amount": 0.001},
                "limits": {"cost": {"min": 5.0}},
            }
        }
        self._bids = [[60500.0, 2.0]]
        self._asks = [[60501.0, 2.0]]
        self.orders = {}
        self.limit_orders_placed = []
        self.cancelled_orders = []
        self._next_id = 500

    def price_to_precision(self, symbol, price):
        return f"{round(float(price), 1):.1f}"

    def amount_to_precision(self, symbol, amount):
        import math
        stepped = math.floor(float(amount) * 1000.0) / 1000.0
        return f"{stepped:.3f}"

    async def fetch_ticker(self, symbol):
        return {"bid": self._bids[0][0], "ask": self._asks[0][0], "last": self._bids[0][0]}

    async def fetch_order_book(self, symbol, limit=5):
        return {"bids": list(self._bids), "asks": list(self._asks)}

    async def fetch_positions(self, symbols=None, params=None):
        if self.live_position_amt <= 0:
            return []
        return [
            {
                "symbol": self.symbol,
                "contracts": float(self.live_position_amt),
                "side": "long",
                "info": {"symbol": "BTCUSDC", "positionAmt": str(self.live_position_amt), "positionSide": "BOTH"},
            }
        ]

    async def fetch_order(self, order_id, symbol, params=None):
        return self.orders.get(str(order_id), {"id": str(order_id), "status": "open", "filled": 0.0})

    async def create_limit_order(self, symbol, side, amount, price, params=None):
        self._next_id += 1
        oid = str(self._next_id)
        order = {
            "id": oid,
            "symbol": symbol,
            "side": side,
            "amount": float(amount),
            "price": float(price),
            "status": "open",
            "filled": 0.0,
            "params": dict(params or {}),
        }
        self.orders[oid] = order
        self.limit_orders_placed.append(order)
        return order

    async def cancel_order(self, order_id, symbol, params=None):
        self.cancelled_orders.append(str(order_id))
        if str(order_id) in self.orders:
            self.orders[str(order_id)]["status"] = "canceled"
        return {"id": str(order_id), "status": "canceled", "filled": 0.0}


class TestPostTpReconciliationAndSmartPeg(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        BracketOrderService.ACTIVE_SOFTWARE_SL.clear()
        BracketOrderService.ACTIVE_ENTRY_BRACKETS.clear()
        BracketOrderService.ACTIVE_ENTRY_MONITORS.clear()
        BracketOrderService.ENTRY_BRACKET_LOCKS.clear()
        BracketOrderService.KNOWN_TP_ORDER_IDS.clear()
        _replaced_order_ttl.clear()
        NotificationService.sent_messages.clear()

    async def asyncTearDown(self):
        for sdata in list(BracketOrderService.ACTIVE_SOFTWARE_SL.values()):
            sdata["cancelled"] = True
        await asyncio.sleep(0.05)
        BracketOrderService.ACTIVE_SOFTWARE_SL.clear()
        BracketOrderService.ACTIVE_ENTRY_BRACKETS.clear()
        BracketOrderService.KNOWN_TP_ORDER_IDS.clear()
        _replaced_order_ttl.clear()

    async def test_post_tp_reconciliation_keeps_sl_and_rearms_tp_when_residual_open(self):
        """
        Reproduces the live BTC/USDC:USDC incident:
        - Total entry 0.005 BTC (~$300, $12 margin @ 25x)
        - TP_1 (0.002 BTC = ~$120) filled, but 0.003 BTC (~$180) remains open on exchange!
        Must NOT close SL monitor, must NOT remove ACTIVE_ENTRY_BRACKETS, must re-arm TP for 0.003 BTC.
        """
        ex = MockFuturesExchange(symbol="BTC/USDC:USDC", live_position_amt=0.003)
        ex.orders["tp_partial_1"] = {
            "id": "tp_partial_1",
            "symbol": "BTC/USDC:USDC",
            "status": "closed",
            "filled": 0.002,
            "amount": 0.002,
            "average": 60400.0,
            "price": 60400.0,
        }
        BracketOrderService.KNOWN_TP_ORDER_IDS.add("tp_partial_1")
        BracketOrderService.ACTIVE_ENTRY_BRACKETS["peg_btc_1"] = {
            "entry_order_id": "peg_btc_1",
            "api_key_id": 1,
            "symbol": "BTC/USDC:USDC",
            "side": "sell",
            "amount": 0.005,
            "entry_price": 60000.0,
            "tp_order_id": "tp_partial_1",
            "tp_price": 60400.0,
            "cancelled": False,
        }
        sl_meta = {
            "id": "sl_btc_1",
            "entry_order_id": "peg_btc_1",
            "api_key_id": 1,
            "symbol": "BTC/USDC:USDC",
            "side": "sell",
            "amount": 0.005,
            "status": "monitoring",
            "cancelled": False,
            "tp_order_id": "tp_partial_1",
            "tp_price": 60400.0,
            "tp_config": {"enabled": True, "order_type": "Limit", "strict_maker": True},
        }
        BracketOrderService.ACTIVE_SOFTWARE_SL["sl_btc_1"] = sl_meta

        # Verify UserOrderStream helper recognizes active SL protects this TP
        self.assertTrue(_has_live_sl_or_entry_for_tp(1, "tp_partial_1"))

        closed = await BracketOrderService._check_linked_tp_filled(
            exchange=ex,
            symbol="BTC/USDC:USDC",
            is_futures=True,
            sl_meta=sl_meta,
            user_id=10,
            entry_price=60000.0,
            opposite_side="sell",
            default_amount=0.005,
            context_label="Smart Chase monitor",
        )
        await asyncio.sleep(0.05)

        self.assertFalse(closed, "Must NOT close SL monitor while 0.003 BTC remains on exchange!")
        self.assertEqual(sl_meta["amount"], 0.003)
        self.assertIn("peg_btc_1", BracketOrderService.ACTIVE_ENTRY_BRACKETS)
        self.assertEqual(len(ex.limit_orders_placed), 1)
        rearmed_tp = ex.limit_orders_placed[0]
        self.assertEqual(rearmed_tp["amount"], 0.003)
        self.assertEqual(sl_meta["tp_order_id"], rearmed_tp["id"])
        self.assertIn(rearmed_tp["id"], BracketOrderService.KNOWN_TP_ORDER_IDS)
        # Notification must reflect partial TP residual, NOT "Position fully closed"
        self.assertTrue(
            any("PARTIAL TP FILLED" in msg for _, msg, _ in NotificationService.sent_messages)
        )
        self.assertFalse(
            any("Position fully closed" in msg for _, msg, _ in NotificationService.sent_messages)
        )

    async def test_post_tp_full_close_when_exchange_flat_or_covered_by_other_trade(self):
        ex = MockFuturesExchange(symbol="BTC/USDC:USDC", live_position_amt=0.003)
        ex.orders["tp_trade_a"] = {
            "id": "tp_trade_a",
            "symbol": "BTC/USDC:USDC",
            "status": "closed",
            "filled": 0.002,
            "amount": 0.002,
            "average": 60400.0,
            "price": 60400.0,
        }
        sl_a = {
            "id": "sl_a",
            "entry_order_id": "entry_a",
            "api_key_id": 1,
            "symbol": "BTC/USDC:USDC",
            "side": "sell",
            "amount": 0.002,
            "status": "monitoring",
            "cancelled": False,
            "tp_order_id": "tp_trade_a",
            "tp_price": 60400.0,
        }
        # Another independent concurrent trade (Trade B) covers the remaining 0.003 BTC
        sl_b = {
            "id": "sl_b",
            "entry_order_id": "entry_b",
            "api_key_id": 1,
            "symbol": "BTC/USDC:USDC",
            "side": "sell",
            "amount": 0.003,
            "status": "monitoring",
            "cancelled": False,
            "tp_order_id": "tp_trade_b",
            "tp_price": 60800.0,
        }
        BracketOrderService.ACTIVE_SOFTWARE_SL["sl_a"] = sl_a
        BracketOrderService.ACTIVE_SOFTWARE_SL["sl_b"] = sl_b

        closed = await BracketOrderService._check_linked_tp_filled(
            exchange=ex,
            symbol="BTC/USDC:USDC",
            is_futures=True,
            sl_meta=sl_a,
            user_id=10,
            entry_price=60000.0,
            opposite_side="sell",
            default_amount=0.002,
        )
        self.assertTrue(closed, "Trade A should close cleanly when remaining 0.003 BTC belongs to Trade B.")
        self.assertEqual(len(ex.limit_orders_placed), 0)

    async def test_consolidation_marks_old_tp_replaced_for_user_order_stream(self):
        ex = MockFuturesExchange(symbol="BTC/USDC:USDC", live_position_amt=0.005)
        api_rec = SimpleNamespace(id=1, exchange="binance", api_key="k", secret_key="s", passphrase=None)
        tp_cfg = {"enabled": True, "order_type": "Limit", "mode": "price", "value": 200.0, "strict_maker": True}
        sl_cfg = {"enabled": True, "type": "smart_chase", "mode": "price", "value": 200.0}

        res1 = await BracketOrderService._spawn_bracket_for_amount(
            exchange=ex,
            symbol="BTC/USDC:USDC",
            side="buy",
            filled_amount=0.002,
            average_price=60000.0,
            is_futures=True,
            tp_config=tp_cfg,
            sl_config=sl_cfg,
            user_id=0,
            api_key_record=api_rec,
            entry_order_id="peg_btc_cons_1",
            cumulative_filled=0.002,
        )
        old_tp_id = str(res1["tp_order_id"])

        res2 = await BracketOrderService._spawn_bracket_for_amount(
            exchange=ex,
            symbol="BTC/USDC:USDC",
            side="buy",
            filled_amount=0.003,
            average_price=60000.0,
            is_futures=True,
            tp_config=tp_cfg,
            sl_config=sl_cfg,
            user_id=0,
            api_key_record=api_rec,
            entry_order_id="peg_btc_cons_1",
            cumulative_filled=0.005,
        )
        self.assertIn(old_tp_id, _replaced_order_ttl, "Old TP ID must be marked replaced so WS cancel never removes chart lines!")
        self.assertIn(old_tp_id, ex.cancelled_orders)
        self.assertNotEqual(str(res2["tp_order_id"]), old_tp_id)
        self.assertEqual(ex.limit_orders_placed[-1]["amount"], 0.005)

    async def test_smart_peg_entry_never_double_fills_on_repeg(self):
        """
        Reproduces the live BTC/USDC:USDC 09:34:49 double-fill incident:
        Order #1 (0.004 BTC @ 60362.6) fills right as BBO shifts to 60367.3 during re-peg.
        SmartPeg Entry (reduce_only=False) MUST cancel/verify Order #1 BEFORE placing Order #2,
        so Order #2 is never placed and total position never doubles to 0.008 BTC!
        """
        import json
        from unittest.mock import patch
        from app.services import smart_peg_entry_executor as peg_mod

        bbo = {"bid": 60361.0, "ask": 60362.6}
        order_events = []

        class DoubleFillGuardExchange(MockFuturesExchange):
            def __init__(self):
                super().__init__(symbol="BTC/USDC:USDC", live_position_amt=0.004)
                self.has = {"editOrder": False, "editOrderWs": False, "createOrderWs": False, "cancelOrderWs": False}

            async def create_limit_order(self, symbol, side, amount, price, params=None):
                order_events.append(("create", float(price), float(amount)))
                res = await super().create_limit_order(symbol, side, amount, price, params)
                # Order #1 fills on book right before re-peg cancel arrives
                if len([e for e in order_events if e[0] == "create"]) == 1:
                    res["status"] = "open"
                return res

            async def cancel_order(self, order_id, symbol, params=None):
                order_events.append(("cancel", str(order_id)))
                # Simulate Order #1 filling on Binance matching engine right before cancel hits
                if str(order_id) == "501":
                    self.orders["501"]["status"] = "closed"
                    self.orders["501"]["filled"] = 0.004
                    self.orders["501"]["average"] = 60362.6
                    raise Exception("binance -2011 Unknown order sent (already filled)")
                return await super().cancel_order(order_id, symbol, params)

        ex = DoubleFillGuardExchange()

        class FakeRedis:
            async def get(self, key):
                return json.dumps({"bid": bbo["bid"], "ask": bbo["ask"], "ts": 9999999999.0})

        async def _shift_bbo():
            await asyncio.sleep(0.05)
            bbo["ask"] = 60367.3

        fake_mts = types.ModuleType("app.services.manual_trade_service")
        fake_mts.ManualTradeService = SimpleNamespace(
            _is_binance_hedge_mode=AsyncMock(return_value=False),
            _sanitize_ws_order_args=lambda ex, t, p, f, is_edit=False: (t, p),
            upsert_open_order_cache=lambda *a, **kw: None,
            _ORDER_META_CACHE={},
            invalidate_open_orders_cache=lambda *a, **kw: None,
            invalidate_position_cache=lambda *a, **kw: None,
        )

        async def _bbo_fn(*a, **kw):
            return {"bids": [[bbo["bid"], 1.0]], "asks": [[bbo["ask"], 1.0]]}

        with (
            patch.dict(sys.modules, {"app.services.manual_trade_service": fake_mts}),
            patch("app.services.user_order_stream._get_redis_pub", AsyncMock(return_value=FakeRedis())),
            patch("app.services.user_order_stream.ensure_user_order_stream", lambda *a, **kw: None),
            patch("app.services.user_order_stream.mark_order_replaced", lambda *a, **kw: None),
            patch("app.services.smart_peg_entry_executor._fetch_bbo_fast", side_effect=_bbo_fn),
        ):
            shifter = asyncio.create_task(_shift_bbo())
            res = await peg_mod.execute_smart_peg_entry(
                exchange=ex,
                symbol="BTC/USDC:USDC",
                side="sell",
                amount=0.004,
                is_futures=True,
                user_id=0,
                reduce_only=False,
                send_initial_notify=False,
                skip_exchange_upgrade=True,
            )
            await shifter

        creates = [e for e in order_events if e[0] == "create"]
        self.assertEqual(len(creates), 1, f"Must NEVER place Order #2 before Order #1 cancel is confirmed! Events: {order_events}")
        self.assertEqual(res.get("status"), "closed")
        self.assertEqual(float(res.get("filled")), 0.004)


if __name__ == "__main__":
    unittest.main(verbosity=2)
