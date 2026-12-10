import asyncio
import logging
import os
import sys
import time
import types
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import aiohttp
import ccxt.async_support as ccxt_async

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_stubs():
    """Install lightweight stubs for optional DB/FastAPI packages in standalone test runs."""
    if "fastapi" not in sys.modules:
        fastapi_mod = types.ModuleType("fastapi")
        fastapi_resp = types.ModuleType("fastapi.responses")
        fastapi_exc = types.ModuleType("fastapi.exceptions")

        class HTTPException(Exception):
            def __init__(self, status_code=400, detail=""):
                super().__init__(detail)
                self.status_code = status_code
                self.detail = detail

        class JSONResponse:
            def __init__(self, status_code=200, content=None):
                self.status_code = status_code
                self.content = content

        class RequestValidationError(Exception):
            pass

        fastapi_mod.HTTPException = HTTPException
        fastapi_mod.Request = object
        fastapi_mod.status = SimpleNamespace(
            HTTP_422_UNPROCESSABLE_ENTITY=422,
            HTTP_500_INTERNAL_SERVER_ERROR=500,
        )
        fastapi_resp.JSONResponse = JSONResponse
        fastapi_exc.RequestValidationError = RequestValidationError
        sys.modules["fastapi"] = fastapi_mod
        sys.modules["fastapi.responses"] = fastapi_resp
        sys.modules["fastapi.exceptions"] = fastapi_exc

    if "sqlalchemy" not in sys.modules:
        sa_mod = types.ModuleType("sqlalchemy")
        sa_orm = types.ModuleType("sqlalchemy.orm")
        sa_sql = types.ModuleType("sqlalchemy.sql")

        class _Col:
            def __init__(self, name="col"):
                self.name = name

            def __eq__(self, other):
                return ("eq", self.name, other)

            def in_(self, values):
                return ("in", self.name, list(values))

            def asc(self):
                return ("asc", self.name)

        def _dummy(*args, **kwargs):
            return _Col(args[0] if args else "col")

        class _Func:
            @staticmethod
            def now():
                return None

        sa_mod.Boolean = _dummy
        sa_mod.Column = lambda *a, **kw: _Col()
        sa_mod.DateTime = _dummy
        sa_mod.Float = _dummy
        sa_mod.ForeignKey = _dummy
        sa_mod.Integer = _dummy
        sa_mod.JSON = _dummy
        sa_mod.String = _dummy
        sa_mod.create_engine = lambda *a, **kw: None
        sa_orm.Session = object
        sa_orm.sessionmaker = lambda *a, **kw: (lambda: None)
        sa_sql.func = _Func
        sa_mod.orm = sa_orm
        sa_mod.sql = sa_sql
        sys.modules["sqlalchemy"] = sa_mod
        sys.modules["sqlalchemy.orm"] = sa_orm
        sys.modules["sqlalchemy.sql"] = sa_sql

    if "app.db.base_class" not in sys.modules:
        bc_mod = types.ModuleType("app.db.base_class")

        class Base:
            pass

        bc_mod.Base = Base
        sys.modules["app.db.base_class"] = bc_mod

    if "app.db.session" not in sys.modules:
        sess_mod = types.ModuleType("app.db.session")
        sess_mod.SessionLocal = lambda: None
        sys.modules["app.db.session"] = sess_mod

    if "app.core.security" not in sys.modules:
        sec_mod = types.ModuleType("app.core.security")
        sec_mod.decrypt_key = lambda v: v
        sys.modules["app.core.security"] = sec_mod

    if "app.core.config" not in sys.modules:
        cfg_mod = types.ModuleType("app.core.config")
        cfg_mod.settings = SimpleNamespace(REDIS_URL="redis://localhost:6379/0", DATABASE_URL="sqlite://")
        sys.modules["app.core.config"] = cfg_mod

    if "app.services.exchange_pool" not in sys.modules:
        ep_mod = types.ModuleType("app.services.exchange_pool")

        async def get_or_create_exchange(*args, **kwargs):
            return None

        ep_mod.get_or_create_exchange = get_or_create_exchange
        ep_mod.is_ws_api_ready = lambda *a, **kw: False
        ep_mod.prewarm_exchange_connections = AsyncMock()
        ep_mod.schedule_ws_api_prewarm = lambda *a, **kw: None
        sys.modules["app.services.exchange_pool"] = ep_mod

    if "app.services.notification" not in sys.modules:
        notif_mod = types.ModuleType("app.services.notification")

        class NotificationService:
            @staticmethod
            async def send_message(*args, **kwargs):
                return None

        notif_mod.NotificationService = NotificationService
        sys.modules["app.services.notification"] = notif_mod

    if "app.services.user_order_stream" not in sys.modules:
        uos_mod = types.ModuleType("app.services.user_order_stream")
        uos_mod.ensure_user_order_stream = lambda *a, **kw: None
        uos_mod.mark_order_replaced = lambda *a, **kw: None

        async def publish_order_sync_event(*args, **kwargs):
            return None

        uos_mod.publish_order_sync_event = publish_order_sync_event
        sys.modules["app.services.user_order_stream"] = uos_mod

    if "app.services.bracket_order_service" not in sys.modules:
        bos_mod = types.ModuleType("app.services.bracket_order_service")

        class BracketOrderService:
            KNOWN_TP_ORDER_IDS = set()
            ACTIVE_SOFTWARE_SL = {}
            ACTIVE_ENTRY_BRACKETS = {}

        bos_mod.BracketOrderService = BracketOrderService
        bos_mod.bracket_order_service = BracketOrderService()
        sys.modules["app.services.bracket_order_service"] = bos_mod

    if "app.services.manual_smart_chase_executor" not in sys.modules:
        sce_mod = types.ModuleType("app.services.manual_smart_chase_executor")
        sce_mod.ACTIVE_SMART_CHASES = {}
        sys.modules["app.services.manual_smart_chase_executor"] = sce_mod

    if "app.models" not in sys.modules:
        models_mod = types.ModuleType("app.models")
        models_mod.ApiKey = object
        models_mod.User = object
        sys.modules["app.models"] = models_mod


_install_stubs()

from fastapi import HTTPException
from app.services import manual_trade_service as mts
from app.services.manual_trade_service import (
    ManualTradeService,
    _classify_exchange_http_error,
    _format_exchange_error_for_log,
    _is_retryable_socket_drop,
    _sanitize_exchange_error_text,
)


def _make_socket_drop_ccxt_error(url: str) -> Exception:
    """Reproduces the exact CCXT 4.5.x exception chain for aiohttp.ServerDisconnectedError."""
    cause = aiohttp.ServerDisconnectedError()
    err = ccxt_async.ExchangeNotAvailable(f"binance GET {url}")
    err.__cause__ = cause
    return err


def _make_timeout_ccxt_error(url: str) -> Exception:
    """Reproduces the exact CCXT 4.5.x exception chain for asyncio.TimeoutError."""
    cause = asyncio.TimeoutError()
    err = ccxt_async.RequestTimeout(f"binance GET {url}")
    err.__cause__ = cause
    return err


class TestExchangeReadResilience(unittest.TestCase):
    SIGNED_URL = (
        "https://fapi.binance.com/fapi/v1/openOrders?"
        "timestamp=1796882119241&symbol=BTCUSDC&recvWindow=10000"
        "&signature=54d2743d87a62d4e358957b1ef0196917a0eb4fa99943f423284ded732c325cc"
    )

    def setUp(self):
        ManualTradeService._OPEN_ORDERS_CACHE.clear()
        ManualTradeService._POSITION_CACHE.clear()
        ManualTradeService._ORDER_META_CACHE.clear()
        ManualTradeService._PREWARM_INFLIGHT_TS.clear()

    def test_sanitize_redacts_signature_and_keeps_debug_params(self):
        err = _make_socket_drop_ccxt_error(self.SIGNED_URL)
        sanitized = _sanitize_exchange_error_text(err)
        self.assertNotIn("54d2743d87a62d4e358957b1ef0196917a0eb4fa99943f423284ded732c325cc", sanitized)
        self.assertIn("signature=[REDACTED]", sanitized)
        self.assertIn("symbol=BTCUSDC", sanitized)
        self.assertIn("timestamp=1796882119241", sanitized)

        formatted = _format_exchange_error_for_log(err)
        self.assertIn("ExchangeNotAvailable (cause=ServerDisconnectedError):", formatted)
        self.assertIn("signature=[REDACTED]", formatted)

    def test_retryable_classifier_only_allows_socket_drops(self):
        # 1. ServerDisconnectedError wrapped by CCXT -> RETRYABLE
        self.assertTrue(_is_retryable_socket_drop(_make_socket_drop_ccxt_error(self.SIGNED_URL)))

        # 2. ClientOSError & ClientConnectionResetError (aiohttp 3.10+/3.14) -> RETRYABLE
        os_err = ccxt_async.ExchangeNotAvailable(f"binance GET {self.SIGNED_URL}")
        os_err.__cause__ = aiohttp.ClientOSError(104, "Connection reset by peer")
        self.assertTrue(_is_retryable_socket_drop(os_err))

        reset_cls = getattr(aiohttp, "ClientConnectionResetError", None)
        if reset_cls is not None:
            reset_err = ccxt_async.ExchangeNotAvailable(f"binance GET {self.SIGNED_URL}")
            reset_err.__cause__ = reset_cls("Cannot write to closing transport")
            self.assertTrue(_is_retryable_socket_drop(reset_err))

        # 3. RequestTimeout -> NEVER RETRY (prevents 40s double-hang)
        self.assertFalse(_is_retryable_socket_drop(_make_timeout_ccxt_error(self.SIGNED_URL)))

        # 4. RateLimitExceeded & DDoSProtection -> NEVER RETRY (protects shared SaaS IP from 418 ban)
        rl_err = ccxt_async.RateLimitExceeded("binance 429 Too Many Requests")
        self.assertFalse(_is_retryable_socket_drop(rl_err))
        ddos_err = ccxt_async.DDoSProtection("binance 418 IP banned")
        self.assertFalse(_is_retryable_socket_drop(ddos_err))

        # 5. Plain HTTP 503 ExchangeNotAvailable (no socket-drop cause) -> NEVER RETRY
        http503 = ccxt_async.ExchangeNotAvailable("binance 503 Service Unavailable")
        self.assertFalse(_is_retryable_socket_drop(http503))

        # 6. AuthenticationError -> NEVER RETRY
        auth_err = ccxt_async.AuthenticationError('binance {"code":-2015,"msg":"Invalid API-key"}')
        self.assertFalse(_is_retryable_socket_drop(auth_err))

    def test_http_status_classification(self):
        # Never return 401 (triggers SaaS JWT refresh/logout in client.ts) or 502/504 (triggers app:version-updating)
        self.assertEqual(
            _classify_exchange_http_error(ccxt_async.RateLimitExceeded("429"), "binance", "Open Orders Error")[0],
            429,
        )
        self.assertEqual(
            _classify_exchange_http_error(ccxt_async.DDoSProtection("418"), "binance", "Open Orders Error")[0],
            429,
        )
        self.assertEqual(
            _classify_exchange_http_error(_make_timeout_ccxt_error(self.SIGNED_URL), "binance", "Open Orders Error"),
            (503, "Open Orders Error: BINANCE request timed out"),
        )
        self.assertEqual(
            _classify_exchange_http_error(_make_socket_drop_ccxt_error(self.SIGNED_URL), "binance", "Open Orders Error"),
            (503, "Open Orders Error: BINANCE temporarily unreachable"),
        )
        self.assertEqual(
            _classify_exchange_http_error(ccxt_async.AuthenticationError("bad key"), "binance", "Open Orders Error")[0],
            403,
        )
        self.assertEqual(
            _classify_exchange_http_error(ccxt_async.PermissionDenied("no perms"), "binance", "Open Orders Error")[0],
            403,
        )

    def test_open_limit_orders_retries_once_on_stale_socket_and_succeeds(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        std_calls = 0

        class FakeExchange:
            id = "binance"

            async def fetch_open_orders(self, symbol, params=None):
                nonlocal std_calls
                if params and params.get("stop"):
                    return []
                std_calls += 1
                if std_calls == 1:
                    raise _make_socket_drop_ccxt_error(self.SIGNED_URL)
                return [
                    {
                        "id": "99001",
                        "status": "open",
                        "type": "limit",
                        "side": "buy",
                        "price": 85000.0,
                        "amount": 0.01,
                        "filled": 0.0,
                        "remaining": 0.01,
                        "info": {"origType": "LIMIT"},
                    }
                ]

        fake_ex = FakeExchange()
        fake_ex.SIGNED_URL = self.SIGNED_URL

        async def _run():
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=fake_ex)),
                patch.object(ManualTradeService, "_get_contract_meta", return_value={"is_inverse": False}),
                patch.object(ManualTradeService, "_prewarm_futures_trading_state", new=AsyncMock()),
            ):
                return await ManualTradeService.get_open_limit_orders(None, 1, 1, "BTC/USDC:USDC")

        res = asyncio.run(_run())
        self.assertEqual(std_calls, 2)
        self.assertEqual(len(res["orders"]), 1)
        self.assertEqual(res["orders"][0]["id"], "99001")
        self.assertNotIn("stale", res)

    def test_open_limit_orders_never_retries_rate_limit_and_returns_429(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        std_calls = 0

        class FakeExchange:
            id = "binance"

            async def fetch_open_orders(self, symbol, params=None):
                nonlocal std_calls
                if params and params.get("stop"):
                    return []
                std_calls += 1
                raise ccxt_async.RateLimitExceeded(f"binance GET {TestExchangeReadResilience.SIGNED_URL} 429")

        # Pre-seed fresh-ish cache (4s old) — rate limit MUST NOT serve stale cache silently
        ManualTradeService._OPEN_ORDERS_CACHE[(1, "BTC/USDC:USDC")] = (
            time.time() - 4.0,
            {"orders": [{"id": "old"}], "symbol": "BTC/USDC:USDC", "exchange": "binance"},
        )

        async def _run():
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=FakeExchange())),
                patch.object(ManualTradeService, "_get_contract_meta", return_value={"is_inverse": False}),
                patch.object(ManualTradeService, "_prewarm_futures_trading_state", new=AsyncMock()),
                patch.object(mts, "_maybe_emit_api_health_alert", new=AsyncMock()),
            ):
                await ManualTradeService.get_open_limit_orders(None, 1, 1, "BTC/USDC:USDC")

        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(_run())
        self.assertEqual(std_calls, 1)  # NEVER retried!
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertNotIn("signature=", ctx.exception.detail)

    def test_open_limit_orders_bounded_stale_fallback_respects_ttl_and_force_refresh(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        timeout_err = _make_timeout_ccxt_error(self.SIGNED_URL)

        class AlwaysTimeoutExchange:
            id = "binance"

            def __init__(self):
                self.calls = 0

            async def fetch_open_orders(self, symbol, params=None):
                if params and params.get("stop"):
                    return []
                self.calls += 1
                raise timeout_err

        # Case A: Cache is 5s old (> 2.5s hot TTL, <= 8s stale fallback) & force_refresh=False -> bounded stale fallback
        ManualTradeService._OPEN_ORDERS_CACHE[(1, "BTC/USDC:USDC")] = (
            time.time() - 5.0,
            {"orders": [{"id": "cached-1"}], "symbol": "BTC/USDC:USDC", "exchange": "binance"},
        )
        ex_a = AlwaysTimeoutExchange()

        async def _call(ex, force_refresh=False):
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=ex)),
                patch.object(ManualTradeService, "_get_contract_meta", return_value={"is_inverse": False}),
                patch.object(ManualTradeService, "_prewarm_futures_trading_state", new=AsyncMock()),
                patch.object(mts, "_maybe_emit_api_health_alert", new=AsyncMock()),
            ):
                return await ManualTradeService.get_open_limit_orders(
                    None, 1, 1, "BTC/USDC:USDC", force_refresh=force_refresh
                )

        res_a = asyncio.run(_call(ex_a, force_refresh=False))
        self.assertEqual(ex_a.calls, 1)  # Timeout was NOT retried
        self.assertTrue(res_a["stale"])
        self.assertEqual(res_a["orders"][0]["id"], "cached-1")

        # Case B: Same 5s cache, but force_refresh=True -> NEVER serves stale cache, raises 503
        ex_b = AlwaysTimeoutExchange()
        with self.assertRaises(HTTPException) as ctx_b:
            asyncio.run(_call(ex_b, force_refresh=True))
        self.assertEqual(ctx_b.exception.status_code, 503)
        self.assertNotIn("signature=", ctx_b.exception.detail)

        # Case C: Cache is 10s old (> 8s max stale TTL) -> NEVER serves stale cache, raises 503
        ManualTradeService._OPEN_ORDERS_CACHE[(1, "BTC/USDC:USDC")] = (
            time.time() - 10.0,
            {"orders": [{"id": "too-old"}], "symbol": "BTC/USDC:USDC", "exchange": "binance"},
        )
        ex_c = AlwaysTimeoutExchange()
        with self.assertRaises(HTTPException) as ctx_c:
            asyncio.run(_call(ex_c, force_refresh=False))
        self.assertEqual(ctx_c.exception.status_code, 503)

    def test_active_position_never_serves_stale_cache_on_timeout(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        timeout_err = _make_timeout_ccxt_error(self.SIGNED_URL)

        class TimeoutPosExchange:
            id = "binance"

            async def fetch_positions(self, symbols, params=None):
                raise timeout_err

        # Even with a 4s old cached position, position endpoint MUST NOT serve stale PnL/size
        ManualTradeService._POSITION_CACHE[(1, "BTC/USDC:USDC")] = (
            time.time() - 4.0,
            {"amount": 0.5, "side": "long", "entry_price": 85000.0},
        )

        async def _run():
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=TimeoutPosExchange())),
                patch.object(ManualTradeService, "_get_contract_meta", return_value={"is_inverse": False, "contract_size": 1.0}),
                patch.object(mts, "_maybe_emit_api_health_alert", new=AsyncMock()),
            ):
                await ManualTradeService.get_active_position(None, 1, 1, "BTC/USDC:USDC")

        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(_run())
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(ctx.exception.detail, "Position Error: BINANCE request timed out")

    def test_active_position_retries_once_on_socket_drop_and_returns_fresh_data(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        calls = 0

        class FlakySocketPosExchange:
            id = "binance"

            async def fetch_positions(self, symbols, params=None):
                nonlocal calls
                calls += 1
                if calls == 1:
                    raise _make_socket_drop_ccxt_error(TestExchangeReadResilience.SIGNED_URL)
                return [
                    {
                        "symbol": "BTC/USDC:USDC",
                        "contracts": 0.05,
                        "side": "long",
                        "entryPrice": 85000.0,
                        "markPrice": 85500.0,
                        "liquidationPrice": 70000.0,
                        "leverage": 10,
                        "marginMode": "isolated",
                        "unrealizedPnl": 25.0,
                        "info": {},
                    }
                ]

        async def _run():
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=FlakySocketPosExchange())),
                patch.object(ManualTradeService, "_get_contract_meta", return_value={"is_inverse": False, "contract_size": 1.0}),
                patch.object(ManualTradeService, "_prewarm_futures_trading_state", new=AsyncMock()),
            ):
                return await ManualTradeService.get_active_position(None, 1, 1, "BTC/USDC:USDC")

        res = asyncio.run(_run())
        self.assertEqual(calls, 2)
        self.assertEqual(res["side"], "long")
        self.assertEqual(res["amount"], 0.05)

    def test_fast_balance_retries_once_on_socket_drop_and_never_serves_stale(self):
        api_rec = SimpleNamespace(id=1, exchange="binance")
        calls = 0

        async def _flaky_wallet(*args, **kwargs):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise _make_socket_drop_ccxt_error(self.SIGNED_URL)
            return {
                "BTC": {"free": 0.1, "used": 0.0, "total": 0.1},
                "USDC": {"free": 2500.0, "used": 100.0, "total": 2600.0},
            }

        async def _run_ok():
            with (
                patch.object(ManualTradeService, "_lookup_api_key_record", return_value=api_rec),
                patch.object(ManualTradeService, "_get_exchange", new=AsyncMock(return_value=SimpleNamespace(id="binance"))),
                patch.object(
                    ManualTradeService,
                    "_get_contract_meta",
                    return_value={"base": "BTC", "quote": "USDC", "settle": "USDC", "is_futures": True, "is_inverse": False, "contract_size": 1.0},
                ),
                patch.object(ManualTradeService, "_get_cached_wallet_balance", return_value=None),
                patch.object(ManualTradeService, "_fetch_wallet_balance", side_effect=_flaky_wallet),
                patch.object(ManualTradeService, "_prewarm_futures_trading_state", new=AsyncMock()),
            ):
                return await ManualTradeService.get_fast_balance(None, 1, 1, "BTC/USDC:USDC")

        res = asyncio.run(_run_ok())
        self.assertEqual(calls, 2)
        self.assertEqual(res["quote_free"], 2500.0)

    def test_global_errors_handler_redacts_signatures_and_distinguishes_503(self):
        from app.core.errors import _redact_sensitive_detail, http_exception_handler

        redacted = _redact_sensitive_detail(f"Open Orders Error: binance GET {self.SIGNED_URL}")
        self.assertNotIn("54d2743d87a62d4e358957b1ef0196917a0eb4fa99943f423284ded732c325cc", redacted)
        self.assertIn("signature=[REDACTED]", redacted)

        fake_req = SimpleNamespace(method="GET", url=SimpleNamespace(path="/api/v1/trading/open-limit-orders/1"))
        with self.assertLogs("app.core.errors", level="ERROR") as cm:
            resp_503 = asyncio.run(
                http_exception_handler(fake_req, HTTPException(status_code=503, detail=f"binance GET {self.SIGNED_URL}"))
            )
            resp_500 = asyncio.run(
                http_exception_handler(fake_req, HTTPException(status_code=500, detail="DB crashed"))
            )
        self.assertEqual(resp_503.status_code, 503)
        self.assertNotIn("54d2743d87a62d4e358957b1ef0196917a0eb4fa99943f423284ded732c325cc", resp_503.content["detail"])
        self.assertIn("signature=[REDACTED]", resp_503.content["detail"])
        self.assertTrue(any("HTTP 503 Upstream Service Unavailable" in line for line in cm.output))
        self.assertTrue(any("HTTP 500 Server Error" in line and "DB crashed" in line for line in cm.output))


if __name__ == "__main__":
    unittest.main()
