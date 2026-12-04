"""
1-Click API Key Health & Permission Checker for SaaS Exchange Connections.

Safely tests exchange API credentials (before saving or for saved keys) using
the shared HTTP connection pool without ever closing the shared aiohttp session.
Reports:
  - Read access & USDT balance
  - Spot Trade / Futures Trade permissions (exact on Binance via apiRestrictions)
  - Withdrawal permission security warning (flags non-custodial risk if enabled)
  - Futures Position Mode (Hedge Mode vs One-Way Mode on Binance)
  - Live exchange REST latency (ms)
  - Actionable error categorization (IP block, invalid key, timestamp drift, etc.)
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

import ccxt.async_support as ccxt

from app.services import exchange_pool

logger = logging.getLogger(__name__)


def classify_exchange_error(exc: Exception | str) -> Tuple[str, str]:
    """Map raw CCXT/exchange exception text into a user-friendly SaaS error code & hint."""
    raw = str(exc or "").strip()
    lower = raw.lower()

    if any(tok in lower for tok in ("ip", "whitelist", "invalid ip", "-2015")):
        if "ip" in lower or "whitelist" in lower:
            return (
                "ip_restricted",
                "IP address is restricted on this API key. Whitelist the server IP or allow unrestricted read/trade access.",
            )
        # Binance -2015 can mean invalid API-key, IP, or missing permission
        return (
            "authentication_failed",
            "Invalid API key, IP restriction, or missing permission (-2015). Verify your key/secret and IP whitelist.",
        )

    if any(tok in lower for tok in ("timestamp", "recvwindow", "-1021", "ahead of the server")):
        return (
            "clock_sync_error",
            "Exchange rejected request due to clock drift (-1021). Retry in a moment.",
        )

    if any(tok in lower for tok in ("invalid api", "api-key", "signature", "invalid key", "passphrase", "auth", "-2014", "-1022", "401")):
        return (
            "authentication_failed",
            "Authentication failed. Double-check your API Key, Secret Key, and Passphrase.",
        )

    if any(tok in lower for tok in ("permission", "forbidden", "not authorized", "403")):
        return (
            "permission_denied",
            "API key lacks required permissions. Enable Reading + Spot/Futures Trading on your exchange.",
        )

    if any(tok in lower for tok in ("timeout", "timed out", "cannot connect", "dns", "network")):
        return (
            "exchange_unreachable",
            "Could not reach the exchange within timeout. Check exchange status and retry.",
        )

    return ("connection_failed", raw[:220] if raw else "Connection check failed.")


def _extract_usdt_balance(balance_payload: Any) -> Optional[float]:
    if not isinstance(balance_payload, dict):
        return None
    for bucket_key in ("total", "free"):
        bucket = balance_payload.get(bucket_key)
        if isinstance(bucket, dict):
            for stable in ("USDT", "USDC", "FDUSD"):
                val = bucket.get(stable)
                if val is not None:
                    try:
                        return round(float(val), 2)
                    except (TypeError, ValueError):
                        pass
    usdt_entry = balance_payload.get("USDT")
    if isinstance(usdt_entry, dict):
        for k in ("total", "free"):
            if usdt_entry.get(k) is not None:
                try:
                    return round(float(usdt_entry[k]), 2)
                except (TypeError, ValueError):
                    pass
    return 0.0


async def _safe_close_temp_exchange(exchange: Any) -> None:
    """Close temporary CCXT exchange WITHOUT touching the global shared aiohttp session."""
    if exchange is None:
        return
    try:
        sess = getattr(exchange, "session", None)
        if sess is not None and id(sess) in exchange_pool._shared_sessions.values():
            exchange.own_session = False
            exchange.session = None
    except Exception:
        pass
    try:
        if hasattr(exchange, "close"):
            await exchange.close()
    except Exception:
        pass


async def run_api_key_health_check(
    exchange_id: str,
    api_key: str,
    secret: str,
    passphrase: Optional[str] = None,
    timeout_secs: float = 7.0,
) -> Dict[str, Any]:
    """
    Execute a lightweight, non-mutating health & permission check against the exchange.
    """
    ex_id = (exchange_id or "").strip().lower()
    if not ex_id:
        return {
            "ok": False,
            "exchange": ex_id,
            "security_status": "error",
            "error_code": "invalid_exchange",
            "error": "Exchange is required.",
            "warnings": [],
            "permissions": {},
        }

    if not api_key or not secret:
        return {
            "ok": False,
            "exchange": ex_id,
            "security_status": "error",
            "error_code": "invalid_key_format",
            "error": "API Key and Secret Key are required.",
            "warnings": [],
            "permissions": {},
        }

    ex_cls = getattr(ccxt, ex_id, None)
    if ex_cls is None:
        return {
            "ok": False,
            "exchange": ex_id,
            "security_status": "error",
            "error_code": "unsupported_exchange",
            "error": f"Exchange '{ex_id}' is not supported.",
            "warnings": [],
            "permissions": {},
        }

    params: Dict[str, Any] = {
        "apiKey": api_key.strip(),
        "secret": secret.strip(),
        "enableRateLimit": True,
        "timeout": int(timeout_secs * 1000),
        "options": {
            "adjustForTimeDifference": True,
            "recvWindow": 10000,
        },
    }
    if passphrase and passphrase.strip():
        params["password"] = passphrase.strip()

    try:
        shared_session = exchange_pool._get_shared_http_session()
        if shared_session is not None:
            params["session"] = shared_session
    except Exception:
        shared_session = None

    exchange = ex_cls(params)
    if shared_session is not None:
        exchange.own_session = False

    t0 = time.monotonic()
    permissions: Dict[str, Optional[bool]] = {
        "read": None,
        "spot_trade": None,
        "futures_trade": None,
        "withdraw_enabled": None,
        "ip_restricted": None,
    }
    warnings: List[str] = []
    usdt_balance: Optional[float] = None
    futures_usdt_balance: Optional[float] = None
    position_mode: Optional[str] = None
    error_code: Optional[str] = None
    error_msg: Optional[str] = None

    try:
        is_binance = ex_id in ("binance", "binanceusdm", "binancecoinm")

        async def _check_balance():
            return await asyncio.wait_for(exchange.fetch_balance(), timeout=timeout_secs)

        async def _check_binance_futures_balance():
            return await asyncio.wait_for(exchange.fetch_balance({"type": "future"}), timeout=timeout_secs)

        async def _check_binance_restrictions():
            fn = getattr(exchange, "sapiGetAccountApiRestrictions", None) or getattr(
                exchange, "sapi_get_account_apirestrictions", None
            )
            if not callable(fn):
                return None
            return await asyncio.wait_for(fn(), timeout=timeout_secs)

        async def _check_binance_position_mode():
            fn = getattr(exchange, "fapiPrivateGetPositionSideDual", None) or getattr(
                exchange, "fapiPrivate_get_positionside_dual", None
            )
            if not callable(fn):
                return None
            return await asyncio.wait_for(fn(), timeout=timeout_secs)

        if is_binance:
            bal_res, fut_bal_res, restr_res, pos_mode_res = await asyncio.gather(
                _check_balance(),
                _check_binance_futures_balance(),
                _check_binance_restrictions(),
                _check_binance_position_mode(),
                return_exceptions=True,
            )

            # Restrictions endpoint gives exact Binance permissions
            if isinstance(restr_res, dict):
                permissions["read"] = bool(restr_res.get("enableReading", True))
                permissions["spot_trade"] = bool(restr_res.get("enableSpotAndMarginTrading", False))
                permissions["futures_trade"] = bool(restr_res.get("enableFutures", False))
                permissions["withdraw_enabled"] = bool(restr_res.get("enableWithdrawals", False))
                if "ipRestrict" in restr_res:
                    permissions["ip_restricted"] = bool(restr_res.get("ipRestrict"))

            if isinstance(fut_bal_res, dict):
                futures_usdt_balance = _extract_usdt_balance(fut_bal_res)
                permissions["read"] = True

            if isinstance(bal_res, dict):
                permissions["read"] = True
                usdt_balance = _extract_usdt_balance(bal_res)
            elif isinstance(bal_res, Exception):
                # If Spot balance failed AND neither restrictions nor Futures balance succeeded, classify the error
                if not isinstance(restr_res, dict) and not isinstance(fut_bal_res, dict):
                    error_code, error_msg = classify_exchange_error(bal_res)
                else:
                    warnings.append("Could not fetch Spot wallet balance (key may be Futures-only).")

            if isinstance(pos_mode_res, dict) and "dualSidePosition" in pos_mode_res:
                raw_dual = pos_mode_res.get("dualSidePosition")
                is_hedge = raw_dual is True or str(raw_dual).lower() == "true"
                position_mode = "Hedge Mode" if is_hedge else "One-Way Mode"
                if permissions["futures_trade"] is None:
                    permissions["futures_trade"] = True
        else:
            bal_res = await _check_balance()
            permissions["read"] = True
            usdt_balance = _extract_usdt_balance(bal_res)

        latency_ms = int(round((time.monotonic() - t0) * 1000))

        if error_code:
            return {
                "ok": False,
                "exchange": ex_id,
                "latency_ms": latency_ms,
                "usdt_balance": usdt_balance,
                "futures_usdt_balance": futures_usdt_balance,
                "position_mode": position_mode,
                "permissions": permissions,
                "security_status": "error",
                "warnings": warnings,
                "error_code": error_code,
                "error": error_msg,
            }

        if permissions.get("withdraw_enabled") is True:
            warnings.append(
                "Withdrawal permission is ENABLED on this API key. Disable Withdrawals on your exchange immediately for non-custodial safety."
            )
            security_status = "warning"
        elif permissions.get("withdraw_enabled") is False:
            security_status = "safe"
        else:
            security_status = "verified"

        if permissions.get("spot_trade") is False and permissions.get("futures_trade") is False:
            warnings.append("Both Spot and Futures trading are disabled — bots can only run in Paper mode with this key.")

        return {
            "ok": True,
            "exchange": ex_id,
            "latency_ms": latency_ms,
            "usdt_balance": usdt_balance,
            "futures_usdt_balance": futures_usdt_balance,
            "position_mode": position_mode,
            "permissions": permissions,
            "security_status": security_status,
            "warnings": warnings,
            "error_code": None,
            "error": None,
        }
    except Exception as exc:
        latency_ms = int(round((time.monotonic() - t0) * 1000))
        code, msg = classify_exchange_error(exc)
        return {
            "ok": False,
            "exchange": ex_id,
            "latency_ms": latency_ms,
            "usdt_balance": None,
            "futures_usdt_balance": None,
            "position_mode": None,
            "permissions": permissions,
            "security_status": "error",
            "warnings": warnings,
            "error_code": code,
            "error": msg,
        }
    finally:
        await _safe_close_temp_exchange(exchange)
