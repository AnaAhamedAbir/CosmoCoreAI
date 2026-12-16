"""
Runtime compatibility patches for CCXT / CCXT Pro.

OKX retired WebSocket port 8443 in favor of standard port 443 (code 64010 notice:
"WebSocket port 8443 will be retired soon. Please migrate to port 443.").
CCXT migrated OKX URLs from :8443 to 443 in v4.5.87 (PR #30715), but v4.5.87+
also bumped cryptography>=50,<51 which conflicts with the pinned fastapi-mail/
starlette stack in requirements.txt.

This module applies the exact port-443 migration to ccxt.pro OKX classes at
import time and safely handles OKX informational `"event": "notice"` frames so
they never reject live WebSocket futures with unhandled ExchangeError exceptions.
It is idempotent and forward-compatible with ccxt>=4.5.87.
"""

from __future__ import annotations

import logging
from typing import Any, Set, Tuple

logger = logging.getLogger(__name__)

_PATCH_ATTR = "_cosmo_okx_ws443_patched"
_NOTICE_PATCH_ATTR = "_cosmo_okx_notice_patched"
_SEEN_NOTICES: Set[Tuple[str, str]] = set()


def _strip_okx_port_8443(value: Any) -> Any:
    if isinstance(value, str):
        return value.replace(":8443/", "/")
    if isinstance(value, dict):
        return {k: _strip_okx_port_8443(v) for k, v in value.items()}
    return value


def _patch_okx_describe(exchange_cls: Any) -> None:
    if exchange_cls is None or exchange_cls.__dict__.get(_PATCH_ATTR, False):
        return
    orig_describe = getattr(exchange_cls, "describe", None)
    if not callable(orig_describe):
        return

    def _patched_describe(self: Any) -> Any:
        desc = orig_describe(self)
        if isinstance(desc, dict):
            urls = desc.get("urls")
            if isinstance(urls, dict):
                for section in ("api", "test"):
                    sec = urls.get(section)
                    if isinstance(sec, dict) and "ws" in sec:
                        sec["ws"] = _strip_okx_port_8443(sec["ws"])
        return desc

    setattr(exchange_cls, "describe", _patched_describe)
    setattr(exchange_cls, _PATCH_ATTR, True)


def _patch_okx_notice_handler(okx_cls: Any) -> None:
    if okx_cls is None or okx_cls.__dict__.get(_NOTICE_PATCH_ATTR, False):
        return
    orig_handle_error = getattr(okx_cls, "handle_error_message", None)
    if not callable(orig_handle_error):
        return

    def _patched_handle_error_message(self: Any, client: Any, message: Any) -> Any:
        if isinstance(message, dict) and message.get("event") == "notice":
            code = str(message.get("code") or "")
            msg = str(message.get("msg") or "")
            key = (code, msg)
            if key not in _SEEN_NOTICES:
                _SEEN_NOTICES.add(key)
                logger.warning("OKX WebSocket notice (code=%s): %s", code, msg)
            # Return False so handle_message ignores the informational frame
            # WITHOUT calling client.reject(ExchangeError(...)).
            return False
        return orig_handle_error(self, client, message)

    setattr(okx_cls, "handle_error_message", _patched_handle_error_message)
    setattr(okx_cls, _NOTICE_PATCH_ATTR, True)


def apply_ccxt_patches() -> None:
    """Idempotently patch ccxt.pro OKX classes for WS port 443 & notice safety."""
    try:
        import ccxt.pro as ccxtpro
    except Exception:
        return

    okx_cls = getattr(ccxtpro, "okx", None)
    myokx_cls = getattr(ccxtpro, "myokx", None)
    okxus_cls = getattr(ccxtpro, "okxus", None)

    for cls in (okx_cls, myokx_cls, okxus_cls):
        _patch_okx_describe(cls)

    _patch_okx_notice_handler(okx_cls)
