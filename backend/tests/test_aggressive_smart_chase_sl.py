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


def _install_stubs():
    if "fastapi" not in sys.modules:
        fastapi_mod = types.ModuleType("fastapi")

        class HTTPException(Exception):
            def __init__(self, status_code=400, detail=""):
                super().__init__(detail)
                self.status_code = status_code
                self.detail = detail

        fastapi_mod.HTTPException = HTTPException
        sys.modules["fastapi"] = fastapi_mod

    if "app.services.exchange_pool" not in sys.modules:
        ep_mod = types.ModuleType("app.services.exchange_pool")

        async def get_or_create_exchange(*args, **kwargs):
            return None

        def is_ws_api_ready(*args, **kwargs):
            return True

        ep_mod.get_or_create_exchange = get_or_create_exchange
        ep_mod.is_ws_api_ready = is_ws_api_ready
        sys.modules["app.services.exchange_pool"] = ep_mod

    if "app.core.security" not in sys.modules:
        sec_mod = types.ModuleType("app.core.security")
        sec_mod.decrypt_key = lambda v: v
        sys.modules["app.core.security"] = sec_mod

    if "app.services.notification" not in sys.modules:
        notif_mod = types.ModuleType("app.services.notification")

        class NotificationService:
            @staticmethod
            async def send_message(db, user_id, msg, **kwargs):
                pass

        notif_mod.NotificationService = NotificationService
        sys.modules["app.services.notification"] = notif_mod

    if "app.db.session" not in sys.modules:
        db_mod = types.ModuleType("app.db.session")

        class DummySession:
            def close(self):
                pass

        db_mod.SessionLocal = lambda: DummySession()
        sys.modules["app.db.session"] = db_mod

    if "app.services.manual_trade_service" not in sys.modules:
        mts_mod = types.ModuleType("app.services.manual_trade_service")

        class ManualTradeService:
            @staticmethod
            def _sanitize_ws_order_args(exchange, order_type, params, is_futures, is_edit=False):
                return order_type, dict(params or {})

            @staticmethod
            async def _is_binance_hedge_mode(exchange, symbol, is_inverse=False):
                return False

            @staticmethod
            async def _get_exchange(api_key_record, is_futures=False, purpose="general"):
                return None

        mts_mod.ManualTradeService = ManualTradeService
        sys.modules["app.services.manual_trade_service"] = mts_mod


_install_stubs()

from app.services import manual_smart_chase_executor as chase_exec  # noqa: E402
from app.services import smart_peg_entry_executor as peg_exec  # noqa: E402
from app.services.bracket_order_service import BracketOrderService  # noqa: E402


class FakeFuturesBinanceExchange:
    def __init__(self, symbol="SOL/USDT:USDT", tick=0.1, rtt_sec=0.0):
        self.id = "binance"
        self.urls = {"api": {"fapiPrivate": "https://fapi.binance.com"}}
        self.has = {
            "createOrderWs": True,
            "editOrderWs": True,
            "cancelOrderWs": True,
            "editOrder": True,
        }
        self.markets = {
            symbol: {
                "id": "SOLUSDT",
                "base": "SOL",
                "quote": "USDT",
                "contractSize": 1.0,
                "inverse": False,
                "linear": True,
                "precision": {"price": tick, "amount": 0.1},
                "limits": {"cost": {"min": 5.0}},
            }
        }
        self.rtt_sec = rtt_sec
        self._next_id = 100
        self.ws_creates = []
        self.ws_cancels = []
        self.rest_cancels = []
        self.market_orders = []
        self.fetch_positions_calls = 0
        self.fetch_order_calls = 0
        self.on_create_ws = None
        self.on_cancel_ws = None
        self.orders = {}

    def price_to_precision(self, sym, px):
        return f"{round(float(px), 4):.4f}"

    def amount_to_precision(self, sym, amt):
        return f"{round(float(amt), 4):.4f}"

    async def create_order_ws(self, symbol, otype, side, amount, price=None, params=None):
        if self.rtt_sec > 0:
            await asyncio.sleep(self.rtt_sec)
        self.ws_creates.append((time.perf_counter(), otype, side, float(amount), price, dict(params or {})))
        if otype.lower() == "market":
            self._next_id += 1
            res = {"id": str(self._next_id), "status": "closed", "filled": float(amount)}
            self.market_orders.append(res)
            return res
        if self.on_create_ws:
            custom = self.on_create_ws(symbol, otype, side, float(amount), float(price), params)
            if custom is not None:
                return custom
        self._next_id += 1
        oid = str(self._next_id)
        order = {"id": oid, "status": "open", "filled": 0.0, "price": float(price), "amount": float(amount)}
        self.orders[oid] = order
        return order

    async def cancel_order_ws(self, oid, symbol):
        if self.rtt_sec > 0:
            await asyncio.sleep(self.rtt_sec)
        self.ws_cancels.append((time.perf_counter(), str(oid)))
        if self.on_cancel_ws:
            custom = self.on_cancel_ws(str(oid), symbol)
            if custom is not None:
                return custom
        return {"id": str(oid), "status": "canceled", "filled": 0.0}

    async def cancel_order(self, oid, symbol, params=None):
        if self.rtt_sec > 0:
            await asyncio.sleep(self.rtt_sec)
        self.rest_cancels.append((time.perf_counter(), str(oid)))
        return {"id": str(oid), "status": "canceled", "filled": 0.0}

    async def fetch_positions(self, symbols=None, params=None):
        self.fetch_positions_calls += 1
        if self.rtt_sec > 0:
            await asyncio.sleep(self.rtt_sec)
        return [{"symbol": "SOL/USDT:USDT", "contracts": 5.0, "info": {"symbol": "SOLUSDT"}}]

    async def fetch_order(self, oid, symbol, params=None):
        self.fetch_order_calls += 1
        return self.orders.get(str(oid), {"id": str(oid), "status": "open", "filled": 0.0})

    async def create_market_order(self, symbol, side, amount, params=None):
        res = {"id": "mkt-1", "status": "closed", "filled": float(amount)}
        self.market_orders.append(res)
        return res


class TestAggressiveSmartChaseSL(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        chase_exec.ACTIVE_SMART_CHASES.clear()
        BracketOrderService.ACTIVE_SOFTWARE_SL.clear()

    async def asyncTearDown(self):
        for cdata in list(chase_exec.ACTIVE_SMART_CHASES.values()):
            ev = cdata.get("cancel_event")
            if ev:
                ev.set()
        await asyncio.sleep(0.02)
        chase_exec.ACTIVE_SMART_CHASES.clear()

    async def test_futures_1rtt_parallel_startup_skips_blocking_fetch_positions(self):
        """Futures startup cancels TP & Disaster SL concurrently with 1st maker order in 1 RTT (no blocking fetch_positions)."""
        ex = FakeFuturesBinanceExchange(rtt_sec=0.06)

        def fill_first(sym, otype, side, amt, px, params):
            return {"id": "first-1rtt", "status": "closed", "filled": amt, "average": px}

        ex.on_create_ws = fill_first

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[100.0, 10.0]], "asks": [[100.1, 10.0]]}

        async def _fake_cancel_universal(exchange, oid, symbol, is_conditional=False):
            await asyncio.sleep(0.06)
            ex.rest_cancels.append((time.perf_counter(), str(oid)))
            return {"id": str(oid), "status": "canceled"}

        t0 = time.perf_counter()
        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch.object(BracketOrderService, "_cancel_futures_order_universal", side_effect=_fake_cancel_universal), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            res = await chase_exec.execute_manual_smart_chase(
                exchange=ex,
                symbol="SOL/USDT:USDT",
                exit_side="sell",
                sell_amount_raw=5.0,
                entry_price=101.0,
                original_sl=100.0,
                max_deviation_pct=2.0,
                chase_delay_ms=1500,
                max_attempts=4,
                is_futures=True,
                tp_order_id="tp_99",
                disaster_sl_order_id="dis_99",
                chase_id="chase_1rtt_startup",
                chase_mode="dynamic_bbo",
                peg_strategy="bbo",
            )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        self.assertEqual(res["id"], "first-1rtt")
        self.assertEqual(res["status"], "closed")
        self.assertEqual(ex.fetch_positions_calls, 0)
        # TP & Disaster SL cancelled in parallel with 1st order: total ~60-110ms (NOT 3 sequential 60ms RTTs = 180ms+!)
        self.assertLess(elapsed_ms, 150.0)
        cancelled_ids = {oid for _, oid in ex.rest_cancels}
        self.assertEqual(cancelled_ids, {"tp_99", "dis_99"})

    async def test_1_tick_drift_micro_confirms_in_50ms_not_1500ms(self):
        """1-tick BBO shift re-pegs after ~50ms micro-confirm (not 1.5s!), while 2-tick shift triggers immediately."""
        ex = FakeFuturesBinanceExchange(rtt_sec=0.0)
        ob_state = {"bid": 100.0, "ask": 100.1}

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[ob_state["bid"], 10.0]], "asks": [[ob_state["ask"], 10.0]]}

        create_idx = 0

        def handle_create(sym, otype, side, amt, px, params):
            nonlocal create_idx
            create_idx += 1
            if create_idx == 1:
                return {"id": "o1", "status": "open", "filled": 0.0, "price": px}
            return {"id": "o2", "status": "closed", "filled": amt, "average": px}

        ex.on_create_ws = handle_create

        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            task = asyncio.create_task(
                chase_exec.execute_manual_smart_chase(
                    exchange=ex,
                    symbol="SOL/USDT:USDT",
                    exit_side="sell",
                    sell_amount_raw=5.0,
                    entry_price=101.0,
                    original_sl=100.0,
                    max_deviation_pct=2.0,
                    chase_delay_ms=1500,
                    max_attempts=5,
                    is_futures=True,
                    chase_id="chase_1tick_micro",
                    chase_mode="dynamic_bbo",
                    peg_strategy="bbo",
                )
            )
            # Wait for 1st order to rest, then shift ask down by exactly 1 tick (100.1 -> 100.0)
            for _ in range(20):
                if len(ex.ws_creates) >= 1:
                    break
                await asyncio.sleep(0.01)

            t_shift = time.perf_counter()
            ob_state["bid"] = 99.9
            ob_state["ask"] = 100.0

            res = await asyncio.wait_for(task, timeout=1.0)
            repeg_latency_ms = (time.perf_counter() - t_shift) * 1000.0

        self.assertEqual(res["id"], "o2")
        self.assertEqual(res["status"], "closed")
        # Must re-peg well under 250ms (50ms micro-confirm + ~25ms poll), nowhere near old 1,500ms!
        self.assertLess(repeg_latency_ms, 220.0)
        self.assertAlmostEqual(ex.ws_creates[1][4], 100.0, places=3)

    async def test_parallel_1rtt_inline_5022_recovery_deducts_partial_fill(self):
        """When PARALLEL-1RTT cancel succeeds with partial fill and create hits -5022, inline recovery places immediately."""
        ex = FakeFuturesBinanceExchange(rtt_sec=0.0)
        ob_state = {"bid": 100.0, "ask": 100.1}

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[ob_state["bid"], 10.0]], "asks": [[ob_state["ask"], 10.0]]}

        create_idx = 0

        def handle_create(sym, otype, side, amt, px, params):
            nonlocal create_idx
            create_idx += 1
            if create_idx == 1:
                # Immediately drop OB by 2 ticks so fast drift triggers PARALLEL-1RTT
                ob_state["bid"] = 99.8
                ob_state["ask"] = 99.9
                return {"id": "o1", "status": "open", "filled": 0.0, "price": px}
            if create_idx == 2:
                # Simulate favorable bounce causing -5022 Post-Only rejection!
                ob_state["bid"] = 100.0
                ob_state["ask"] = 100.1
                raise Exception("binance -5022 Post Only order will be rejected")
            # 3rd create is inline PARALLEL-RECOVER at new bounced BBO for remaining 3.0 (5.0 - 2.0 partial)
            return {"id": "o3_rec", "status": "closed", "filled": amt, "average": px}

        def handle_cancel(oid, sym):
            if oid == "o1":
                return {"id": "o1", "status": "canceled", "filled": 2.0}
            return {"id": oid, "status": "canceled", "filled": 0.0}

        ex.on_create_ws = handle_create
        ex.on_cancel_ws = handle_cancel

        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            res = await asyncio.wait_for(
                chase_exec.execute_manual_smart_chase(
                    exchange=ex,
                    symbol="SOL/USDT:USDT",
                    exit_side="sell",
                    sell_amount_raw=5.0,
                    entry_price=101.0,
                    original_sl=100.0,
                    max_deviation_pct=2.0,
                    chase_delay_ms=1500,
                    max_attempts=5,
                    is_futures=True,
                    chase_id="chase_5022_rec",
                    chase_mode="dynamic_bbo",
                    peg_strategy="bbo",
                ),
                timeout=1.0,
            )

        self.assertEqual(res["id"], "o3_rec")
        self.assertEqual(res["status"], "closed")
        # Only 1 cancel (never double-cancelled!), 3 creates (initial, -5022, inline recovery)
        self.assertEqual(len(ex.ws_cancels), 1)
        self.assertEqual(len(ex.ws_creates), 3)
        # Recovered order must use remaining 3.0 (5.0 - 2.0 partial fill) at bounced 100.1!
        self.assertAlmostEqual(ex.ws_creates[2][3], 3.0, places=3)
        self.assertAlmostEqual(ex.ws_creates[2][4], 100.1, places=3)

    async def test_user_order_stream_order_event_wakes_smart_chase_sub_ms(self):
        """UserOrderStream fill event wakes Smart Chase immediately without waiting for 500ms REST fetch_order."""
        ex = FakeFuturesBinanceExchange(rtt_sec=0.0)

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[100.0, 10.0]], "asks": [[100.1, 10.0]]}

        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            task = asyncio.create_task(
                chase_exec.execute_manual_smart_chase(
                    exchange=ex,
                    symbol="SOL/USDT:USDT",
                    exit_side="sell",
                    sell_amount_raw=5.0,
                    entry_price=101.0,
                    original_sl=100.0,
                    max_deviation_pct=2.0,
                    chase_delay_ms=1500,
                    max_attempts=4,
                    is_futures=True,
                    chase_id="chase_ws_wake",
                    chase_mode="dynamic_bbo",
                    peg_strategy="bbo",
                )
            )
            for _ in range(25):
                cdata = chase_exec.ACTIVE_SMART_CHASES.get("chase_ws_wake")
                if cdata and cdata.get("current_order_id"):
                    break
                await asyncio.sleep(0.01)

            cdata = chase_exec.ACTIVE_SMART_CHASES["chase_ws_wake"]
            oid = cdata["current_order_id"]
            t_ev = time.perf_counter()
            cdata["ws_order_snapshot"] = {"id": oid, "status": "closed", "filled": 5.0, "average": 100.1}
            cdata["order_event"].set()

            res = await asyncio.wait_for(task, timeout=1.0)
            wake_ms = (time.perf_counter() - t_ev) * 1000.0

        self.assertEqual(res["status"], "closed")
        self.assertEqual(ex.fetch_order_calls, 0)
        self.assertLess(wake_ms, 100.0)

    async def test_fetch_ticker_fast_uses_0ms_ram_bbo_without_redis_or_rest(self):
        """_fetch_ticker_fast(require_last=False) reads in-process RAM BBO with 0 Redis and 0 REST calls."""
        fake_streamer = types.SimpleNamespace(
            BBO_KEEPALIVE_SEC=3.0,
            _active_streams={"binance:SOL/USDT:USDT"},
            _normalize_exchange_and_key=lambda ex_id, sym: ("binance", "binance_futures", True),
            get_mem_bbo=lambda ex_id, sym, max_age_seconds=2.0: (99.8, 99.9),
        )
        fake_mds_mod = types.ModuleType("app.services.market_data_streamer")
        fake_mds_mod.market_data_streamer = fake_streamer

        fake_uos_mod = types.ModuleType("app.services.user_order_stream")
        fake_uos_mod._get_redis_pub = AsyncMock(side_effect=AssertionError("Redis must NOT be called when RAM BBO is hot"))

        ex = FakeFuturesBinanceExchange()
        ex.fetch_ticker = AsyncMock(side_effect=AssertionError("REST fetch_ticker must NOT be called when RAM BBO is hot"))

        with patch.dict(sys.modules, {
            "app.services.market_data_streamer": fake_mds_mod,
            "app.services.user_order_stream": fake_uos_mod,
        }):
            tick = await peg_exec._fetch_ticker_fast(ex, "SOL/USDT:USDT", require_last=False)

        self.assertAlmostEqual(tick["bid"], 99.8, places=4)
        self.assertAlmostEqual(tick["ask"], 99.9, places=4)

    async def test_1_tick_micro_flicker_does_not_waste_repeg_and_circuit_breaker_never_throttled(self):
        """Brief 1-tick flicker (<50ms) preserves queue priority, while Circuit Breaker breaks out immediately."""
        ex = FakeFuturesBinanceExchange(rtt_sec=0.0)
        ob_state = {"bid": 100.0, "ask": 100.1}

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[ob_state["bid"], 10.0]], "asks": [[ob_state["ask"], 10.0]]}

        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            task = asyncio.create_task(
                chase_exec.execute_manual_smart_chase(
                    exchange=ex,
                    symbol="SOL/USDT:USDT",
                    exit_side="sell",
                    sell_amount_raw=5.0,
                    entry_price=101.0,
                    original_sl=100.0,
                    max_deviation_pct=1.0,  # Circuit breaker at 99.0
                    chase_delay_ms=1500,
                    max_attempts=5,
                    is_futures=True,
                    chase_id="chase_flicker_cb",
                    chase_mode="dynamic_bbo",
                    peg_strategy="bbo",
                )
            )
            for _ in range(20):
                if len(ex.ws_creates) >= 1:
                    break
                await asyncio.sleep(0.01)

            # 1-tick micro-flicker that reverts within 20ms -> must NOT re-peg!
            ob_state["bid"] = 99.9
            ob_state["ask"] = 100.0
            await asyncio.sleep(0.02)
            ob_state["bid"] = 100.0
            ob_state["ask"] = 100.1
            await asyncio.sleep(0.08)
            self.assertEqual(len(ex.ws_creates), 1)

            # Now breach Circuit Breaker (98.5 < 99.0) -> must immediately sweep market!
            t_cb = time.perf_counter()
            ob_state["bid"] = 98.5
            ob_state["ask"] = 98.6
            res = await asyncio.wait_for(task, timeout=1.0)
            cb_ms = (time.perf_counter() - t_cb) * 1000.0

        self.assertEqual(res["status"], "closed")
        self.assertEqual(len(ex.market_orders), 1)
        self.assertLess(cb_ms, 150.0)

    async def test_spot_fast_startup_skips_blocking_fetch_balance_and_inline_cancel_replace_recovery(self):
        """Real Spot SL Smart Chase skips blocking fetch_balance() + 80ms sleep and recovers inline from cancelReplace -2021/-5022."""
        ex = FakeFuturesBinanceExchange(symbol="BTC/USDT", tick=0.01, rtt_sec=0.0)
        ex.markets["BTC/USDT"] = {
            "id": "BTCUSDT",
            "base": "BTC",
            "quote": "USDT",
            "contractSize": 1.0,
            "inverse": False,
            "linear": True,
            "precision": {"price": 0.01, "amount": 0.001},
            "limits": {"cost": {"min": 5.0}},
        }
        ex.fetch_balance_calls = 0
        ex.edit_ws_calls = 0

        async def _fail_fetch_bal(*args, **kwargs):
            ex.fetch_balance_calls += 1
            raise AssertionError("Real Spot fast startup must skip blocking fetch_balance() RTT when no -2010 occurs")

        async def _edit_ws_cancel_replace_5022(oid, symbol, otype, side, amount, price, params=None):
            ex.edit_ws_calls += 1
            raise Exception('binance {"code":-2021,"msg":"Order cancel-replace partially failed.","data":{"cancelResult":"SUCCESS","newOrderResult":"FAILURE","newOrderResponse":{"code":-2010,"msg":"Order would immediately match and take."}}}')

        ex.fetch_balance = _fail_fetch_bal
        ex.edit_order_ws = _edit_ws_cancel_replace_5022

        ob_state = {"bid": 100.00, "ask": 100.01}

        async def _fake_bbo(*args, **kwargs):
            return {"bids": [[ob_state["bid"], 10.0]], "asks": [[ob_state["ask"], 10.0]]}

        create_idx = 0

        def handle_create(sym, otype, side, amt, px, params):
            nonlocal create_idx
            create_idx += 1
            if create_idx == 1:
                ob_state["bid"] = 99.95
                ob_state["ask"] = 99.96
                return {"id": "spot-1", "status": "open", "filled": 0.0, "price": px}
            return {"id": "spot-2-rec", "status": "closed", "filled": amt, "average": px}

        ex.on_create_ws = handle_create

        with patch.object(peg_exec, "_fetch_bbo_fast", side_effect=_fake_bbo), \
             patch("app.services.manual_trade_persistence.schedule_upsert_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_update_monitor", MagicMock()), \
             patch("app.services.manual_trade_persistence.schedule_mark_terminal", MagicMock()):
            res = await asyncio.wait_for(
                chase_exec.execute_manual_smart_chase(
                    exchange=ex,
                    symbol="BTC/USDT",
                    exit_side="sell",
                    sell_amount_raw=1.0,
                    entry_price=101.0,
                    original_sl=100.0,
                    max_deviation_pct=2.0,
                    chase_delay_ms=1500,
                    max_attempts=5,
                    is_futures=False,
                    chase_id="chase_spot_fast",
                    chase_mode="dynamic_bbo",
                    peg_strategy="bbo",
                ),
                timeout=1.0,
            )

        self.assertEqual(res["id"], "spot-2-rec")
        self.assertEqual(res["status"], "closed")
        self.assertEqual(ex.fetch_balance_calls, 0)
        self.assertEqual(ex.edit_ws_calls, 1)
        # Must NOT call redundant cancel_order after cancelResult=SUCCESS!
        self.assertEqual(len(ex.ws_cancels), 0)
        self.assertEqual(len(ex.rest_cancels), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
