import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from ccxt.base.errors import NetworkError

from app.services.god_mode_liquidation_service import GodModeRunner
from app.services.true_cvd_service import TrueCVDService


class FakeExchange:
    def __init__(self, ex_id: str, close_gate: asyncio.Event | None = None, on_close_start: asyncio.Event | None = None):
        self.ex_id = ex_id
        self.session = SimpleNamespace(closed=False)
        self.closed_by_user = False
        self.markets = {"BTC/USDC:USDC": {}}
        self.closed_count = 0
        self._close_gate = close_gate
        self._on_close_start = on_close_start
        self.watch_calls = 0

    async def load_markets(self):
        return self.markets

    async def close(self):
        # Mirrors ccxt.pro Exchange.close(): marks closed_by_user=True and clears session=None
        self.closed_by_user = True
        self.session.closed = True
        if self._on_close_start is not None:
            self._on_close_start.set()
        if self._close_gate is not None:
            await self._close_gate.wait()
        self.session = None
        self.closed_count += 1

    async def watch_liquidations(self, symbol: str):
        self.watch_calls += 1
        if self.closed_by_user or self.session is None or self.session.closed:
            raise NetworkError("Session is closed")
        return []


def test_reconnect_mid_idle_stop_does_not_reuse_closed_exchange():
    async def run():
        runner = GodModeRunner("BTC/USDC:USDC", "binance")
        runner._running = True

        close_started = asyncio.Event()
        release_close = asyncio.Event()

        old_binance = FakeExchange("binance", close_gate=release_close, on_close_start=close_started)
        old_bybit = FakeExchange("bybit")
        runner.exchanges = {"binance": old_binance, "bybit": old_bybit}

        runner.true_cvd_service.stop = AsyncMock()
        runner.gex_options_service.stop = AsyncMock()
        runner.bookmap_store.flush_latest = AsyncMock()

        created_exchanges = []

        def fake_exchange_factory(ex_id):
            def _ctor(_cfg):
                ex = FakeExchange(ex_id)
                created_exchanges.append(ex)
                return ex
            return _ctor

        real_sleep = asyncio.sleep

        async def fast_sleep(_delay):
            await real_sleep(0)

        async def cb(_state):
            pass

        with (
            patch("app.services.god_mode_liquidation_service.asyncio.sleep", side_effect=fast_sleep),
            patch("app.services.god_mode_liquidation_service.ccxtpro") as mock_ccxt,
        ):
            for ex_name in ("binance", "bybit", "okx", "bitget"):
                setattr(mock_ccxt, ex_name, fake_exchange_factory(ex_name))
            runner.true_cvd_service.start = AsyncMock()
            runner.gex_options_service.start = AsyncMock()
            runner.bookmap_store.hydrate_from_persistence = AsyncMock(return_value=0)
            runner._fetch_derivatives_and_pools_loop = AsyncMock()
            runner._deep_l2_poll_loop = AsyncMock()
            runner._scan_global_vulnerabilities = AsyncMock()
            runner._watch_orderbook_loop = AsyncMock()
            runner._watch_ticker_for_arb = AsyncMock()
            runner._watch_liquidations = AsyncMock()

            runner._idle_stop_task = asyncio.create_task(runner._schedule_idle_stop())
            await asyncio.wait_for(close_started.wait(), timeout=2.0)

            # Simulate a WebSocket client reconnecting right while binance.close() is awaiting
            runner.register_callback(cb)
            start_task = asyncio.create_task(runner.start())

            # Let stop() finish closing old exchanges
            release_close.set()
            await asyncio.wait_for(start_task, timeout=2.0)

            assert old_binance.closed_count == 1
            assert old_bybit.closed_count == 1
            runner.true_cvd_service.stop.assert_awaited_once()
            runner.gex_options_service.stop.assert_awaited_once()

            # Verify _init_exchange returns a brand-new open exchange, never old_binance
            fresh = await runner._init_exchange("binance")
            assert fresh is not old_binance
            assert fresh.session.closed is False

            # Clean up tasks started by runner.start()
            await runner.stop()

    asyncio.run(run())


def test_reconnect_during_idle_sleep_cancels_stop():
    async def run():
        runner = GodModeRunner("BTC/USDC:USDC", "binance")
        runner._running = True
        runner.stop = AsyncMock()

        async def cb(_state):
            pass

        runner.register_callback(cb)
        runner.remove_callback(cb)
        assert runner._idle_stop_task is not None

        # Reconnect immediately before the 5s idle timer fires
        await asyncio.sleep(0.01)
        runner.register_callback(cb)
        await asyncio.sleep(0.02)

        assert runner._idle_stop_task is None
        runner.stop.assert_not_awaited()

    asyncio.run(run())


def test_watch_liquidations_recovers_from_closed_session():
    async def run():
        runner = GodModeRunner("BTC/USDC:USDC", "binance")
        runner._running = True

        closed_binance = FakeExchange("binance")
        closed_binance.session.closed = True
        fresh_binance = FakeExchange("binance")

        recovered = asyncio.Event()

        async def fresh_watch(_symbol):
            recovered.set()
            runner._running = False
            return []

        fresh_binance.watch_liquidations = fresh_watch

        init_sequence = [closed_binance, fresh_binance]

        async def fake_init(_ex_id):
            return init_sequence.pop(0)

        runner._init_exchange = fake_init

        real_sleep = asyncio.sleep

        async def instant_sleep(_delay):
            await real_sleep(0)

        with patch("app.services.god_mode_liquidation_service.asyncio.sleep", side_effect=instant_sleep):
            await asyncio.wait_for(runner._watch_liquidations("binance"), timeout=2.0)

        assert closed_binance.watch_calls == 1
        assert recovered.is_set()

    asyncio.run(run())


def test_true_cvd_init_replaces_closed_exchange_and_stop_detaches():
    async def run():
        svc = TrueCVDService()
        stale = FakeExchange("binance")
        stale.session.closed = True
        svc.exchange = stale

        with patch("app.services.true_cvd_service.ccxtpro") as mock_ccxt:
            mock_ccxt.binance = lambda _cfg: FakeExchange("binance")
            fresh = await svc._init_exchange("binance")

        assert fresh is not stale
        assert fresh.session.closed is False

        await svc.stop()
        assert svc.exchange is None
        assert fresh.closed_count == 1

    asyncio.run(run())


def test_ccxtpro_closed_by_user_with_none_session_and_recreate_dedup():
    async def run():
        runner = GodModeRunner("BTC/USDC:USDC", "binance")
        ex_closed = FakeExchange("binance")
        ex_closed.closed_by_user = True
        ex_closed.session = None
        assert runner._is_exchange_closed(ex_closed) is True

        # Even if session looks open, _recreate_exchange replaces failed_exchange once
        # and reuses the single replacement for subsequent callers holding the same stale ref
        stale_ws_ex = FakeExchange("binance")
        runner.exchanges["binance"] = stale_ws_ex
        created = []

        def factory(_cfg):
            ex = FakeExchange("binance")
            created.append(ex)
            return ex

        with patch("app.services.god_mode_liquidation_service.ccxtpro") as mock_ccxt:
            mock_ccxt.binance = factory
            new_ex_1 = await runner._recreate_exchange("binance", stale_ws_ex)
            new_ex_2 = await runner._recreate_exchange("binance", stale_ws_ex)

        assert len(created) == 1
        assert new_ex_1 is created[0]
        assert new_ex_2 is new_ex_1
        assert stale_ws_ex.closed_count == 1

    asyncio.run(run())


def test_start_with_no_subscribers_schedules_idle_stop():
    async def run():
        runner = GodModeRunner("BTC/USDC:USDC", "binance")
        runner.true_cvd_service.start = AsyncMock()
        runner.true_cvd_service.stop = AsyncMock()
        runner.gex_options_service.start = AsyncMock()
        runner.gex_options_service.stop = AsyncMock()
        runner.bookmap_store.hydrate_from_persistence = AsyncMock(return_value=0)
        runner.bookmap_store.flush_latest = AsyncMock()
        runner._fetch_derivatives_and_pools_loop = AsyncMock()
        runner._deep_l2_poll_loop = AsyncMock()
        runner._scan_global_vulnerabilities = AsyncMock()
        runner._watch_orderbook_loop = AsyncMock()
        runner._watch_ticker_for_arb = AsyncMock()
        runner._watch_liquidations = AsyncMock()

        # Simulate client disconnecting before start() runs (0 callbacks)
        await runner.start()
        assert runner._idle_stop_task is not None
        assert not runner._idle_stop_task.done()

        # Calling stop() cleans up the pending idle task cleanly
        await runner.stop()
        assert runner._running is False

    asyncio.run(run())


class TestGodModeIdleStopRace(unittest.TestCase):
    def test_1_reconnect_mid_idle_stop(self):
        test_reconnect_mid_idle_stop_does_not_reuse_closed_exchange()

    def test_2_reconnect_during_idle_sleep(self):
        test_reconnect_during_idle_sleep_cancels_stop()

    def test_3_watch_liquidations_recovers_closed_session(self):
        test_watch_liquidations_recovers_from_closed_session()

    def test_4_true_cvd_replaces_closed_exchange(self):
        test_true_cvd_init_replaces_closed_exchange_and_stop_detaches()

    def test_5_ccxtpro_closed_by_user_and_recreate_dedup(self):
        test_ccxtpro_closed_by_user_with_none_session_and_recreate_dedup()

    def test_6_start_with_no_subscribers_schedules_idle_stop(self):
        test_start_with_no_subscribers_schedules_idle_stop()


if __name__ == "__main__":
    unittest.main()
