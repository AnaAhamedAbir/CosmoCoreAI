"""
Exness Trader API v1.0.2 Adapter (REST + WebSocket Events & Ticks).
Fully conforms to trading.public.yaml (OpenAPI 3.1.1).
"""

import asyncio
import email.utils
import json
import logging
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Mapping, Optional, Tuple
from urllib.parse import urlparse

import aiohttp
from yarl import URL

from app.forex.services.base_broker import (
    BaseForexBroker,
    BrokerAccountInfo,
    ForexCandle,
    ForexInstrumentSpec,
    ForexPendingOrder,
    ForexPosition,
    ForexTick,
    HmrPeriodInfo,
    OrderExecutionResult,
    get_pip_size,
    to_canonical_pair,
    to_exness_symbol,
)
from app.forex.services.exness_auth import (
    build_exness_signed_headers,
    generate_idempotency_key,
    load_ed25519_private_key,
)

logger = logging.getLogger(__name__)

DEFAULT_EXNESS_REST_URL = os.getenv("EXNESS_API_BASE_URL", "https://api.exness-api.com")
_CANONICAL_EXNESS_REST_URL = "https://api.exness-api.com"
_DEPRECATED_GATEWAY_HOSTS = {"api.exness.com"}
_VALID_HOSTNAME_RE = re.compile(
    r"^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$"
)
# Module-level cache: (gateway_url, account_id, api_key) -> (access_point_url, expires_at_monotonic)
_ACCESS_POINT_CACHE: Dict[Tuple[str, str, str], Tuple[str, float]] = {}
_ACCESS_POINT_TTL_SEC = 3600.0
# Module-level cache: (gateway_url, account_id, api_key) -> (canonical_to_native_map, ordered_canonical_list, expires_at)
_ACCOUNT_INSTRUMENTS_CACHE: Dict[Tuple[str, str, str], Tuple[Dict[str, str], List[str], float]] = {}
_ACCOUNT_INSTRUMENTS_TTL_SEC = 600.0
# Per-(event_loop, account_cache_key) locks to prevent cold-start thundering herd against Exness 2 req/s limits
_SHARED_AP_LOCKS: Dict[Tuple[int, Tuple[str, str, str]], asyncio.Lock] = {}
_SHARED_INSTRUMENTS_LOCKS: Dict[Tuple[int, Tuple[str, str, str]], asyncio.Lock] = {}
# Per-event-loop shared aiohttp ClientSession for TCP/TLS keep-alive pooling across Exness REST requests
_SHARED_HTTP_SESSIONS: Dict[int, aiohttp.ClientSession] = {}
# Calibrated Exness server clock offset in milliseconds (`server_ms - local_ms`), keyed by domain group
_EXNESS_CLOCK_OFFSETS_MS: Dict[str, int] = {}


def _clock_domain_for_url(raw_url: str) -> str:
    host = (urlparse(str(raw_url or "")).hostname or "").lower()
    if not host or "exness-api.com" in host:
        return "exness-api.com"
    return host


def sync_exness_clock_from_headers(
    clock_domain: str,
    headers: Optional[Mapping[str, str]],
    req_started_sec: float,
    req_finished_sec: float,
    force: bool = False,
) -> Optional[int]:
    """
    Calibrate `server_ms - local_ms` from the standard HTTP `Date` response header.
    HTTP `Date` has 1-second resolution (floor), so `(srv_sec + 0.5)` estimates the true
    server midpoint while the request was in flight (`(t0 + t1) / 2`).
    """
    if not headers:
        return None
    date_hdr = headers.get("Date") or headers.get("date")
    if not date_hdr:
        return None
    rtt = max(0.0, req_finished_sec - req_started_sec)
    if rtt > 6.0:
        return None
    try:
        dt = email.utils.parsedate_to_datetime(date_hdr)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        srv_mid_sec = dt.timestamp() + 0.5
    except (TypeError, ValueError, OverflowError):
        return None

    local_mid_sec = (req_started_sec + req_finished_sec) * 0.5
    est_offset_ms = int(round((srv_mid_sec - local_mid_sec) * 1000.0))
    prev_offset_ms = _EXNESS_CLOCK_OFFSETS_MS.get(clock_domain, 0)

    if force or (rtt <= 2.5 and abs(est_offset_ms - prev_offset_ms) >= 900):
        next_offset_ms = (
            est_offset_ms
            if force or prev_offset_ms == 0
            else int(round(prev_offset_ms * 0.4 + est_offset_ms * 0.6))
        )
        if abs(next_offset_ms) < 600 and not force:
            next_offset_ms = 0
        if next_offset_ms != prev_offset_ms:
            _EXNESS_CLOCK_OFFSETS_MS[clock_domain] = next_offset_ms
            logger.info(
                "Calibrated Exness server clock offset for %s: %+dms (RTT=%.0fms)",
                clock_domain,
                next_offset_ms,
                rtt * 1000.0,
            )
        return next_offset_ms
    return prev_offset_ms


def _get_shared_lock(
    pool: Dict[Tuple[int, Tuple[str, str, str]], asyncio.Lock],
    cache_key: Tuple[str, str, str],
) -> asyncio.Lock:
    loop_id = id(asyncio.get_running_loop())
    lock_key = (loop_id, cache_key)
    lock = pool.get(lock_key)
    if lock is None:
        lock = asyncio.Lock()
        pool[lock_key] = lock
    return lock


def _get_shared_http_session() -> aiohttp.ClientSession:
    loop = asyncio.get_running_loop()
    loop_id = id(loop)
    session = _SHARED_HTTP_SESSIONS.get(loop_id)
    if session is not None and not session.closed:
        return session
    connector = aiohttp.TCPConnector(limit=64, limit_per_host=24, ttl_dns_cache=300, keepalive_timeout=45.0)
    session = aiohttp.ClientSession(connector=connector)
    _SHARED_HTTP_SESSIONS[loop_id] = session
    # Prune closed sessions from prior event loops (e.g. test runs)
    for k in list(_SHARED_HTTP_SESSIONS.keys()):
        if k != loop_id and _SHARED_HTTP_SESSIONS[k].closed:
            _SHARED_HTTP_SESSIONS.pop(k, None)
    return session

PRIORITY_EXNESS_PAIRS: List[str] = [
    "EUR/USD", "GBP/USD", "USD/JPY", "XAU/USD",
    "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
    "EUR/GBP", "EUR/JPY", "GBP/JPY", "BTC/USD",
    "ETH/USD", "XAG/USD",
]


def _coerce_valid_http_url(raw: str) -> Optional[str]:
    val = raw.strip().rstrip("/")
    if not val or any(ch.isspace() for ch in val):
        return None
    if val.startswith("wss://"):
        val = "https://" + val[6:]
    elif val.startswith("ws://"):
        val = "http://" + val[5:]
    elif not val.startswith(("http://", "https://")):
        val = "https://" + val.lstrip("/")

    try:
        parsed = urlparse(val)
    except ValueError:
        return None
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or not host or any(ch.isspace() for ch in parsed.netloc):
        return None
    if not _VALID_HOSTNAME_RE.match(host):
        return None
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path.rstrip('/')}"


def _get_safe_default_exness_url() -> str:
    candidate = _coerce_valid_http_url(DEFAULT_EXNESS_REST_URL)
    if candidate:
        host = (urlparse(candidate).hostname or "").lower()
        if host not in _DEPRECATED_GATEWAY_HOSTS:
            return candidate
    return _CANONICAL_EXNESS_REST_URL


def normalize_exness_base_url(raw_url: Optional[str]) -> str:
    """
    Ensure base_url always has an explicit http(s):// scheme, valid RFC-1123 hostname
    (no whitespace like 'main api.exness.com'), no trailing slash, and valid gateway host.
    Self-heals legacy/corrupted DB rows back to the official Exness Gateway automatically.
    """
    default_url = _get_safe_default_exness_url()
    val = str(raw_url or "").strip().rstrip("/")
    if not val:
        return default_url

    coerced = _coerce_valid_http_url(val)
    if not coerced:
        # Handle accidentally pasted labels + URLs like "main api.exness.com" or "Main https://api.exness-api.com"
        for token in reversed(val.split()):
            token_url = _coerce_valid_http_url(token)
            if token_url:
                coerced = token_url
                break
        if coerced:
            logger.warning("Sanitized malformed Exness base_url %r -> %s", raw_url, coerced)
        else:
            logger.warning(
                "Invalid Exness base_url %r (misformatted hostname); falling back to %s",
                raw_url,
                default_url,
            )
            return default_url

    parsed = urlparse(coerced)
    if (parsed.hostname or "").lower() in _DEPRECATED_GATEWAY_HOSTS and parsed.path in ("", "/"):
        return default_url
    return coerced.rstrip("/")


def validate_custom_base_url(raw_url: Optional[str], broker: str = "exness") -> Optional[str]:
    """Strict input validator for broker creation/testing endpoints."""
    val = str(raw_url or "").strip()
    if not val:
        return None
    if any(ch.isspace() for ch in val):
        raise ValueError(
            "Invalid API Host URL: hostname cannot contain spaces. Leave blank for the default gateway or enter e.g. https://api.exness-api.com"
        )
    coerced = _coerce_valid_http_url(val)
    if not coerced:
        raise ValueError(
            "Invalid API Host URL format. Leave blank for the default gateway or enter a valid https:// host."
        )
    if broker.lower() == "exness":
        return normalize_exness_base_url(coerced)
    return coerced


def _parse_leverage(raw_lev: Any, default: int = 100) -> int:
    """Parse Exness leverage strings like '100', '1:2000', or numeric values into an int."""
    if raw_lev is None or raw_lev == "":
        return default
    text = str(raw_lev).strip()
    if ":" in text:
        text = text.split(":")[-1].strip()
    try:
        val = int(float(text))
        return val if val > 0 else default
    except (TypeError, ValueError):
        return default

# Map UI chart timeframes -> Exness OpenAPI Candle Timeframes
EXNESS_TIMEFRAME_MAP: Dict[str, str] = {
    "1s": "S1",
    "5s": "S5",
    "15s": "S15",
    "1m": "M1",
    "3m": "M3",
    "5m": "M5",
    "10m": "M10",
    "15m": "M15",
    "30m": "M30",
    "1h": "H1",
    "2h": "H2",
    "4h": "H4",
    "1d": "D1",
    "1w": "W1",
    "1M": "MN",
}

TIMEFRAME_SECONDS: Dict[str, int] = {
    "1s": 1, "5s": 5, "15s": 15,
    "1m": 60, "3m": 180, "5m": 300, "10m": 600, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400, "1w": 604800, "1M": 2592000,
}


class ExnessTraderAdapter(BaseForexBroker):
    """
    Production multi-tenant adapter for the official Exness Trader API.
    """

    broker_name = "exness"

    def __init__(
        self,
        account_id: str,
        api_key: str,
        private_key: str,
        environment: str = "demo",
        base_url: Optional[str] = None,
    ):
        self.account_id = str(account_id).strip()
        self.api_key = str(api_key).strip()
        self._private_key_raw = str(private_key).strip()
        self._private_key = load_ed25519_private_key(self._private_key_raw)
        self.environment = environment or "demo"
        self.base_url = normalize_exness_base_url(base_url)
        parsed = urlparse(self.base_url)
        self._base_path_prefix = parsed.path.rstrip("/")
        self._resolved_access_point: Optional[str] = (
            self.base_url if (parsed.netloc or "").lower().startswith("ap-") else None
        )
        self.ws_base_url = (
            (self._resolved_access_point or self.base_url)
            .replace("https://", "wss://", 1)
            .replace("http://", "ws://", 1)
        )
        self._ap_lock: Optional[asyncio.Lock] = None
        self._instrument_cache: Dict[str, ForexInstrumentSpec] = {}

    def _cache_key(self) -> Tuple[str, str, str]:
        return (self.base_url, self.account_id, self.api_key)

    async def _resolve_access_point(self, force_refresh: bool = False) -> str:
        """
        Resolve and cache the account-specific Exness Access Point via Gateway
        (`GET /v1/trading/access-point?account_id=...`) before any Trader API REST or WS call.
        """
        parsed_gateway = urlparse(self.base_url)
        if (parsed_gateway.netloc or "").lower().startswith("ap-"):
            self._resolved_access_point = self.base_url
            return self.base_url

        cache_key = self._cache_key()
        lock = _get_shared_lock(_SHARED_AP_LOCKS, cache_key)

        async with lock:
            now_mono = time.monotonic()

            if not force_refresh:
                if self._resolved_access_point:
                    return self._resolved_access_point
                cached = _ACCESS_POINT_CACHE.get(cache_key)
                if cached and cached[1] > now_mono:
                    self._resolved_access_point = cached[0]
                    self.ws_base_url = (
                        cached[0].replace("https://", "wss://", 1).replace("http://", "ws://", 1)
                    )
                    return cached[0]

            discovery_url = URL(f"{self.base_url}/v1/trading/access-point").with_query(
                [("account_id", self.account_id)]
            )
            timeout = aiohttp.ClientTimeout(total=12.0)
            session = _get_shared_http_session()
            clock_domain = _clock_domain_for_url(self.base_url)

            for ap_attempt in range(2):
                headers = self._signed_headers("GET", discovery_url.raw_path_qs)
                req_t0 = time.time()
                async with session.get(discovery_url, headers=headers, timeout=timeout, allow_redirects=False) as resp:
                    req_t1 = time.time()
                    raw_text = await resp.text()
                    try:
                        data = json.loads(raw_text) if raw_text else {}
                    except json.JSONDecodeError:
                        data = {"raw": raw_text}

                    is_ts_err = (
                        resp.status == 401
                        and "timestamp" in f"{data.get('description', '')} {raw_text}".lower()
                    )
                    sync_exness_clock_from_headers(
                        clock_domain,
                        resp.headers,
                        req_t0,
                        req_t1,
                        force=is_ts_err,
                    )

                    if is_ts_err and ap_attempt == 0:
                        logger.warning(
                            "Exness Access Point timestamp outside window (%s); synced clock offset and retrying immediately.",
                            self.account_id,
                        )
                        continue

                    if resp.status >= 400:
                        err_code = data.get("error_message") or data.get("code") or f"HTTP_{resp.status}"
                        detail = data.get("description") or data.get("message") or data.get("detail") or raw_text[:240]
                        if resp.status == 404 and "exness-api.com" not in (parsed_gateway.netloc or "").lower():
                            logger.warning(
                                "Custom Exness host %s returned 404 on access-point discovery; using it directly.",
                                self.base_url,
                            )
                            self._resolved_access_point = self.base_url
                            return self.base_url
                        raise RuntimeError(f"Exness Access Point Discovery {resp.status} ({err_code}): {detail}")

                    ap_raw = data.get("access_point") if isinstance(data, dict) else None
                    if not isinstance(ap_raw, str) or not ap_raw.strip():
                        raise RuntimeError(
                            f"Exness Access Point Discovery returned no access_point: {raw_text[:200]}"
                        )

                    ap_url = normalize_exness_base_url(ap_raw)
                    _ACCESS_POINT_CACHE[cache_key] = (ap_url, now_mono + _ACCESS_POINT_TTL_SEC)
                    self._resolved_access_point = ap_url
                    self.ws_base_url = (
                        ap_url.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
                    )
                    logger.info("Resolved Exness Access Point for %s -> %s", self.account_id, ap_url)
                    return ap_url

    def _signed_headers(
        self,
        method: str,
        path_with_query: str,
        body_bytes: Optional[bytes] = None,
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, str]:
        offset_ms = _EXNESS_CLOCK_OFFSETS_MS.get(_clock_domain_for_url(self.base_url), 0)
        ts_ms = int(time.time() * 1000.0) + offset_ms
        headers = build_exness_signed_headers(
            api_key=self.api_key,
            private_key=self._private_key,
            method=method,
            path_with_query=path_with_query,
            body=body_bytes,
            idempotency_key=idempotency_key,
            timestamp_ms=ts_ms,
        )
        if body_bytes is not None:
            headers["Content-Type"] = "application/json"
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        query: Optional[Dict[str, Any]] = None,
        json_body: Optional[Dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
        timeout_sec: float = 12.0,
    ) -> Dict[str, Any]:
        clean_items: List[Tuple[str, str]] = (
            [(k, str(v)) for k, v in query.items() if v is not None] if query else []
        )

        body_bytes: Optional[bytes] = None
        if json_body is not None:
            body_bytes = json.dumps(json_body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

        upper_method = method.upper()
        max_attempts = 3 if upper_method == "GET" else 2
        force_ap_refresh = False
        for attempt in range(max_attempts):
            target_base = await self._resolve_access_point(force_refresh=force_ap_refresh)
            force_ap_refresh = False
            url_obj = URL(f"{target_base}{path}")
            if clean_items:
                url_obj = url_obj.with_query(clean_items)
            # Sign yarl's exact raw_path_qs (aiohttp's own wire serializer) so signed path and
            # transmitted HTTP request-target are 100% identical (avoids %3A vs ':' mismatch on ISO timestamps).
            headers = self._signed_headers(
                method=upper_method,
                path_with_query=url_obj.raw_path_qs,
                body_bytes=body_bytes,
                idempotency_key=idempotency_key,
            )
            timeout = aiohttp.ClientTimeout(total=timeout_sec)

            try:
                session = _get_shared_http_session()
                req_t0 = time.time()
                async with session.request(
                    upper_method,
                    url_obj,
                    headers=headers,
                    data=body_bytes,
                    timeout=timeout,
                    allow_redirects=False,
                ) as resp:
                    req_t1 = time.time()
                    raw_text = await resp.text()
                    try:
                        data = json.loads(raw_text) if raw_text else {}
                    except json.JSONDecodeError:
                        data = {"raw": raw_text}

                    is_ts_err = (
                        resp.status == 401
                        and "timestamp" in f"{data.get('description', '')} {raw_text}".lower()
                    )
                    sync_exness_clock_from_headers(
                        _clock_domain_for_url(target_base),
                        resp.headers,
                        req_t0,
                        req_t1,
                        force=is_ts_err,
                    )

                    if is_ts_err and attempt < max_attempts - 1:
                        logger.warning(
                            "Exness API timestamp outside window on %s %s; calibrated clock and retrying.",
                            upper_method,
                            path,
                        )
                        continue

                    if resp.status == 404 and attempt == 0 and upper_method == "GET":
                        _ACCESS_POINT_CACHE.pop(self._cache_key(), None)
                        self._resolved_access_point = None
                        force_ap_refresh = True
                        continue

                    if resp.status == 429 and upper_method == "GET" and attempt < max_attempts - 1:
                        # Respect Exness 2 req/1s endpoint window cleanly before retrying once
                        await asyncio.sleep(0.65 * (attempt + 1))
                        continue

                    if resp.status >= 400:
                        err_code = data.get("error_message") or data.get("code") or f"HTTP_{resp.status}"
                        detail = data.get("description") or data.get("message") or data.get("detail") or raw_text[:240]
                        raise RuntimeError(f"Exness API {resp.status} ({err_code}): {detail}")
                    return data
            except aiohttp.ClientError:
                if attempt == 0 and upper_method == "GET":
                    _ACCESS_POINT_CACHE.pop(self._cache_key(), None)
                    self._resolved_access_point = None
                    force_ap_refresh = True
                    continue
                raise

        raise RuntimeError("Exness API request failed after Access Point refresh.")

    async def test_connection(self) -> BrokerAccountInfo:
        return await self.get_account_info()

    def _build_account_info(
        self,
        details: Dict[str, Any],
        snap: Optional[Dict[str, Any]],
    ) -> BrokerAccountInfo:
        settings = (details.get("settings") if isinstance(details, dict) else None) or {}
        acct_state = (snap.get("account_state") if isinstance(snap, dict) else None) or {}

        balance = float(acct_state.get("balance", 0) or 0)
        equity = float(acct_state.get("equity", balance) or balance)
        used_margin = float(acct_state.get("used_margin", 0) or 0)
        free_margin = max(0.0, equity - used_margin)
        margin_level = (equity / used_margin * 100.0) if used_margin > 0 else 0.0

        currency = str(settings.get("currency") or details.get("currency") or "USD")
        leverage = _parse_leverage(
            acct_state.get("leverage") or settings.get("leverage") or details.get("leverage"),
            100,
        )
        trade_mode = str(settings.get("trade_mode") or details.get("trade_mode") or "enabled")
        account_status = str(settings.get("account_status") or details.get("account_status") or "active")
        execution_mode = str(settings.get("execution_mode") or details.get("execution_mode") or "market")

        return BrokerAccountInfo(
            broker="exness",
            account_id=self.account_id,
            environment=self.environment,
            currency=currency,
            balance=round(balance, 2),
            equity=round(equity, 2),
            used_margin=round(used_margin, 2),
            free_margin=round(free_margin, 2),
            margin_level_percent=round(margin_level, 2),
            leverage=leverage,
            trade_mode=trade_mode,
            account_status=account_status,
            execution_mode=execution_mode,
            connected=True,
            is_simulated=False,
            extra={
                "account_name": details.get("account_name"),
                "access_point": self._resolved_access_point,
                "margin_call_level": settings.get("margin_call_level") or details.get("margin_call_level"),
                "stopout_level": settings.get("stopout_level") or details.get("stop_out_level"),
            },
        )

    async def get_account_info(self) -> BrokerAccountInfo:
        details_task = self._request("GET", f"/v1/configuration/accounts/{self.account_id}/account")
        snap_task = self._request("GET", f"/v1/trading/accounts/{self.account_id}/snapshot")
        details, snap = await asyncio.gather(details_task, snap_task, return_exceptions=True)

        if isinstance(details, Exception):
            raise details

        return self._build_account_info(details, snap if isinstance(snap, dict) else None)

    async def _ensure_symbol_map(self) -> Dict[str, str]:
        """
        Fetch and cache the account's native Exness instrument names (e.g. 'EURUSDm' on Standard,
        'EURUSDc' on Cent, 'EURUSD' on Raw/Pro) mapped by canonical UI pair ('EUR/USD').
        """
        cache_key = self._cache_key()
        now_mono = time.monotonic()
        cached = _ACCOUNT_INSTRUMENTS_CACHE.get(cache_key)
        if cached and cached[2] > now_mono:
            return cached[0]

        lock = _get_shared_lock(_SHARED_INSTRUMENTS_LOCKS, cache_key)
        async with lock:
            now_mono = time.monotonic()
            cached = _ACCOUNT_INSTRUMENTS_CACHE.get(cache_key)
            if cached and cached[2] > now_mono:
                return cached[0]

            data = await self._request("GET", f"/v1/configuration/accounts/{self.account_id}/instruments")
            raw_list = data.get("instruments") if isinstance(data, dict) else (data if isinstance(data, list) else [])
            raw_list = raw_list or []

            sym_map: Dict[str, str] = {}
            for item in raw_list:
                native = (
                    str(item.get("instrument") or item.get("name") or "").strip()
                    if isinstance(item, dict)
                    else str(item or "").strip()
                )
                if not native:
                    continue
                canon = to_canonical_pair(native)
                if not canon:
                    continue
                # Prefer exact unsuffixed variant if duplicates exist
                if canon not in sym_map or native.upper() == to_exness_symbol(canon):
                    sym_map[canon] = native

            priority_set = set(PRIORITY_EXNESS_PAIRS)
            ordered = [p for p in PRIORITY_EXNESS_PAIRS if p in sym_map]
            ordered.extend(sorted(c for c in sym_map.keys() if c not in priority_set))
            if not ordered:
                ordered = list(PRIORITY_EXNESS_PAIRS[:12])

            _ACCOUNT_INSTRUMENTS_CACHE[cache_key] = (sym_map, ordered, now_mono + _ACCOUNT_INSTRUMENTS_TTL_SEC)
            return sym_map

    async def resolve_broker_symbol(self, symbol: str) -> str:
        """Resolve UI pair ('EUR/USD') to the exact native instrument string on this Exness account."""
        canon = to_canonical_pair(symbol)
        try:
            sym_map = await self._ensure_symbol_map()
            if canon in sym_map:
                return sym_map[canon]
        except Exception:
            pass
        return to_exness_symbol(symbol)

    async def get_instruments(self) -> List[str]:
        await self._ensure_symbol_map()
        cached = _ACCOUNT_INSTRUMENTS_CACHE.get(self._cache_key())
        if cached and cached[1]:
            return list(cached[1])
        return list(PRIORITY_EXNESS_PAIRS[:12])

    async def get_instrument_spec(self, symbol: str) -> ForexInstrumentSpec:
        ex_sym = await self.resolve_broker_symbol(symbol)
        if ex_sym in self._instrument_cache:
            return self._instrument_cache[ex_sym]

        data = await self._request(
            "GET",
            f"/v1/configuration/accounts/{self.account_id}/instruments/{ex_sym}/conditions",
        )
        point_digits = int(data.get("point_digits", 5) or 5)
        spec = ForexInstrumentSpec(
            symbol=data.get("international_name") or to_canonical_pair(ex_sym),
            broker_symbol=ex_sym,
            category=str(data.get("category") or "Forex"),
            base_currency=str(data.get("base_currency") or ex_sym[:3]),
            quote_currency=str(data.get("quote_currency") or ex_sym[3:6]),
            point_digits=point_digits,
            pip_size=get_pip_size(ex_sym),
            contract_size=float(data.get("contract_size", 100000) or 100000),
            volume_min=float(data.get("volume_min", 0.01) or 0.01),
            volume_max=float(data.get("volume_max", 200) or 200),
            volume_step=float(data.get("volume_step", 0.01) or 0.01),
            swap_long=float(data.get("swap_long", 0) or 0),
            swap_short=float(data.get("swap_short", 0) or 0),
            trade_mode=str(data.get("trade_mode") or "enabled"),
            exec_mode=str(data.get("exec_mode") or "market"),
        )
        self._instrument_cache[ex_sym] = spec
        return spec

    def _format_price(self, price: float, point_digits: int) -> str:
        return f"{price:.{point_digits}f}"

    def _format_volume(self, lots: float, spec: ForexInstrumentSpec) -> str:
        clamped = max(spec.volume_min, min(spec.volume_max, lots))
        steps = round((clamped - spec.volume_min) / spec.volume_step)
        aligned = spec.volume_min + steps * spec.volume_step
        return f"{aligned:.2f}".rstrip("0").rstrip(".") or "0.01"

    async def get_candles(
        self,
        symbol: str,
        timeframe: str = "15m",
        limit: int = 200,
        before_sec: Optional[int] = None,
    ) -> List[ForexCandle]:
        ex_sym = await self.resolve_broker_symbol(symbol)
        ex_tf = EXNESS_TIMEFRAME_MAP.get(timeframe, "M15")
        safe_limit = max(1, min(int(limit or 200), 1000))

        # Exness spec: 'from' is required; negative 'count' fetches `abs(count)` candles strictly ending before `from`
        end_dt = (
            datetime.fromtimestamp(before_sec, tz=timezone.utc)
            if before_sec and before_sec > 0
            else datetime.now(timezone.utc) + timedelta(seconds=TIMEFRAME_SECONDS.get(timeframe, 900))
        )
        query = {
            "instrument": ex_sym,
            "price_type": "bid",
            "timeframe": ex_tf,
            "from": end_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "count": -safe_limit,
        }
        data = await self._request(
            "GET",
            f"/v1/market-data/accounts/{self.account_id}/candles",
            query=query,
        )
        out: List[ForexCandle] = []
        for c in data.get("candles") or []:
            t_raw = c.get("time")
            ts = int(datetime.fromisoformat(str(t_raw).replace("Z", "+00:00")).timestamp())
            if before_sec and ts >= before_sec:
                continue
            out.append(
                ForexCandle(
                    time=ts,
                    open=float(c["open"]),
                    high=float(c["high"]),
                    low=float(c["low"]),
                    close=float(c["close"]),
                    volume=float(c.get("volume", 0) or 0),
                )
            )
        out.sort(key=lambda bar: bar.time)
        return out

    async def get_live_tick(self, symbol: str) -> Optional[ForexTick]:
        # Fetch latest S1 or M1 candle if no live WS tick is cached externally
        candles = await self.get_candles(symbol, timeframe="1m", limit=1)
        if not candles:
            return None
        last = candles[-1]
        pip = get_pip_size(symbol)
        return ForexTick(
            symbol=to_canonical_pair(symbol),
            broker="exness",
            bid=last.close,
            ask=last.close,
            mid=last.close,
            spread_pips=0.0 if pip <= 0 else 0.0,
            timestamp=time.time(),
            is_simulated=False,
        )

    async def get_trading_snapshot(self) -> Dict[str, Any]:
        details_task = self._request("GET", f"/v1/configuration/accounts/{self.account_id}/account")
        snap_task = self._request("GET", f"/v1/trading/accounts/{self.account_id}/snapshot")
        details, snap = await asyncio.gather(details_task, snap_task, return_exceptions=True)

        if isinstance(snap, Exception):
            raise snap
        if isinstance(details, Exception):
            details = {}

        acct_info = self._build_account_info(details if isinstance(details, dict) else {}, snap)

        positions: List[ForexPosition] = []
        for p in (snap.get("positions") if isinstance(snap, dict) else None) or []:
            if not isinstance(p, dict):
                continue
            pos_id = p.get("position_id") or p.get("id")
            if pos_id is None:
                continue
            sl_raw = p.get("stop_loss_price") if p.get("stop_loss_price") is not None else p.get("stop_loss")
            tp_raw = p.get("take_profit_price") if p.get("take_profit_price") is not None else p.get("take_profit")
            profit_raw = p.get("profit", p.get("unrealized_pnl", 0))
            if isinstance(profit_raw, dict):
                profit_raw = profit_raw.get("amount", 0)
            positions.append(
                ForexPosition(
                    position_id=str(pos_id),
                    symbol=to_canonical_pair(p.get("instrument") or p.get("symbol") or ""),
                    side=str(p.get("direction") or p.get("side") or "buy").lower(),
                    volume=float(p.get("volume", 0) or 0),
                    open_price=float(p.get("open_price", 0) or 0),
                    current_price=float(p.get("current_price", 0) or 0),
                    stop_loss=float(sl_raw) if sl_raw else None,
                    take_profit=float(tp_raw) if tp_raw else None,
                    unrealized_pnl=float(profit_raw or 0),
                    swap=float(p.get("swap", 0) or 0),
                    commission=float(p.get("commission", 0) or 0),
                    open_time=p.get("create_time") or p.get("open_time"),
                )
            )

        orders: List[ForexPendingOrder] = []
        for o in (snap.get("orders") if isinstance(snap, dict) else None) or []:
            if not isinstance(o, dict):
                continue
            ord_id = o.get("order_id") or o.get("id")
            if ord_id is None:
                continue
            orders.append(
                ForexPendingOrder(
                    order_id=str(ord_id),
                    symbol=to_canonical_pair(o.get("instrument") or o.get("symbol") or ""),
                    order_type=str(o.get("order_type") or o.get("type") or "limit"),
                    side=str(o.get("direction") or o.get("side") or "buy").lower(),
                    volume=float(o.get("volume", 0) or 0),
                    price=float(o.get("price", 0) or 0),
                    stop_loss=float(o["stop_loss_price"]) if o.get("stop_loss_price") else None,
                    take_profit=float(o["take_profit_price"]) if o.get("take_profit_price") else None,
                    state=str(o.get("state") or "placed"),
                    create_time=o.get("create_time"),
                )
            )

        return {
            "account": acct_info,
            "positions": positions,
            "orders": orders,
            "hmr_periods": [],
        }

    async def get_operation_status(self, operation_id: str) -> Dict[str, Any]:
        return await self._request(
            "GET",
            f"/v1/trading/accounts/{self.account_id}/operations/{operation_id}",
        )

    async def _poll_operation_result(self, ack: Dict[str, Any], max_wait_sec: float = 3.5) -> Dict[str, Any]:
        op_id = ack.get("operation_id")
        if not op_id:
            return {"status": ack.get("status", "accepted")}
        deadline = time.monotonic() + max_wait_sec
        while time.monotonic() < deadline:
            await asyncio.sleep(0.35)
            try:
                op = await self.get_operation_status(str(op_id))
                if op.get("status") in ("confirmed", "rejected", "failed"):
                    return op
            except Exception as e:
                logger.debug(f"Exness operation poll err ({op_id}): {e}")
                break
        return {"operation_id": str(op_id), "status": "accepted"}

    async def place_market_order(
        self,
        symbol: str,
        side: str,
        lots: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        ex_sym = await self.resolve_broker_symbol(symbol)
        spec = await self.get_instrument_spec(ex_sym)
        body: Dict[str, Any] = {
            "instrument": ex_sym,
            "side": side.lower(),
            "volume": self._format_volume(lots, spec),
        }
        if spec.exec_mode == "instant":
            tick = await self.get_live_tick(ex_sym)
            if tick:
                req_px = tick.ask if side.lower() == "buy" else tick.bid
                body["price"] = self._format_price(req_px, spec.point_digits)
                body["deviation"] = "20"
        if stop_loss_price is not None and stop_loss_price > 0:
            body["stop_loss_price"] = self._format_price(stop_loss_price, spec.point_digits)
        if take_profit_price is not None and take_profit_price > 0:
            body["take_profit_price"] = self._format_price(take_profit_price, spec.point_digits)
        if comment:
            body["comment"] = comment[:64]

        idem = generate_idempotency_key("pos")
        ack = await self._request(
            "POST",
            f"/v1/trading/accounts/{self.account_id}/positions",
            json_body=body,
            idempotency_key=idem,
        )
        op_res = await self._poll_operation_result(ack)
        op_status = op_res.get("status", "accepted")
        is_ok = op_status in ("confirmed", "accepted")
        return OrderExecutionResult(
            ok=is_ok,
            broker="exness",
            status=op_status,
            operation_id=ack.get("operation_id"),
            client_request_id=ack.get("client_request_id") or idem,
            error_code=str(op_res["error_code"]) if op_res.get("error_code") else None,
            error_message=op_res.get("error_message"),
            raw={"ack": ack, "operation": op_res},
        )

    async def place_pending_order(
        self,
        symbol: str,
        order_type: str,
        side: str,
        lots: float,
        price: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        ex_sym = await self.resolve_broker_symbol(symbol)
        spec = await self.get_instrument_spec(ex_sym)
        body: Dict[str, Any] = {
            "instrument": ex_sym,
            "side": side.lower(),
            "type": order_type.lower(),  # "limit" | "stop"
            "volume": self._format_volume(lots, spec),
            "price": self._format_price(price, spec.point_digits),
        }
        if stop_loss_price is not None and stop_loss_price > 0:
            body["stop_loss_price"] = self._format_price(stop_loss_price, spec.point_digits)
        if take_profit_price is not None and take_profit_price > 0:
            body["take_profit_price"] = self._format_price(take_profit_price, spec.point_digits)
        if comment:
            body["comment"] = comment[:64]

        idem = generate_idempotency_key("ord")
        ack = await self._request(
            "POST",
            f"/v1/trading/accounts/{self.account_id}/orders",
            json_body=body,
            idempotency_key=idem,
        )
        op_res = await self._poll_operation_result(ack)
        op_status = op_res.get("status", "accepted")
        return OrderExecutionResult(
            ok=op_status in ("confirmed", "accepted"),
            broker="exness",
            status=op_status,
            operation_id=ack.get("operation_id"),
            client_request_id=ack.get("client_request_id") or idem,
            error_code=str(op_res["error_code"]) if op_res.get("error_code") else None,
            error_message=op_res.get("error_message"),
            raw={"ack": ack, "operation": op_res},
        )

    async def close_position(
        self,
        position_id: str,
        lots: Optional[float] = None,
    ) -> OrderExecutionResult:
        vol_str = f"{lots:.2f}".rstrip("0").rstrip(".") if lots and lots > 0 else None
        query = {"volume": vol_str} if vol_str else None
        idem = generate_idempotency_key("cls")
        ack = await self._request(
            "DELETE",
            f"/v1/trading/accounts/{self.account_id}/positions/{position_id}",
            query=query,
            idempotency_key=idem,
        )
        op_res = await self._poll_operation_result(ack)
        op_status = op_res.get("status", "accepted")
        return OrderExecutionResult(
            ok=op_status in ("confirmed", "accepted"),
            broker="exness",
            status=op_status,
            position_id=position_id,
            operation_id=ack.get("operation_id"),
            client_request_id=ack.get("client_request_id") or idem,
            error_code=str(op_res["error_code"]) if op_res.get("error_code") else None,
            error_message=op_res.get("error_message"),
            raw={"ack": ack, "operation": op_res},
        )

    async def modify_position_sltp(
        self,
        position_id: str,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        order_id: Optional[str] = None,
        symbol: Optional[str] = None,
    ) -> OrderExecutionResult:
        idem = generate_idempotency_key("sltp")
        point_digits = 5
        if symbol:
            try:
                spec = await self.get_instrument_spec(symbol)
                point_digits = spec.point_digits
            except Exception:
                pass
        if order_id:
            # PATCH existing SLTP / pending order
            body: Dict[str, Any] = {}
            if stop_loss_price is not None:
                body["stop_loss_price"] = (
                    self._format_price(stop_loss_price, point_digits) if stop_loss_price > 0 else None
                )
            if take_profit_price is not None:
                body["take_profit_price"] = (
                    self._format_price(take_profit_price, point_digits) if take_profit_price > 0 else None
                )
            ack = await self._request(
                "PATCH",
                f"/v1/trading/accounts/{self.account_id}/orders/{order_id}",
                json_body=body,
                idempotency_key=idem,
            )
        else:
            # POST new SLTP order attached to position_id
            body = {"position_id": str(position_id), "type": "sltp"}
            if stop_loss_price is not None and stop_loss_price > 0:
                body["stop_loss_price"] = self._format_price(stop_loss_price, point_digits)
            if take_profit_price is not None and take_profit_price > 0:
                body["take_profit_price"] = self._format_price(take_profit_price, point_digits)
            ack = await self._request(
                "POST",
                f"/v1/trading/accounts/{self.account_id}/orders",
                json_body=body,
                idempotency_key=idem,
            )

        op_res = await self._poll_operation_result(ack)
        op_status = op_res.get("status", "accepted")
        return OrderExecutionResult(
            ok=op_status in ("confirmed", "accepted"),
            broker="exness",
            status=op_status,
            position_id=position_id,
            operation_id=ack.get("operation_id"),
            client_request_id=ack.get("client_request_id") or idem,
            error_code=str(op_res["error_code"]) if op_res.get("error_code") else None,
            error_message=op_res.get("error_message"),
            raw={"ack": ack, "operation": op_res},
        )

    async def cancel_order(self, order_id: str) -> OrderExecutionResult:
        idem = generate_idempotency_key("cnl")
        ack = await self._request(
            "DELETE",
            f"/v1/trading/accounts/{self.account_id}/orders/{order_id}",
            idempotency_key=idem,
        )
        op_res = await self._poll_operation_result(ack)
        op_status = op_res.get("status", "accepted")
        return OrderExecutionResult(
            ok=op_status in ("confirmed", "accepted"),
            broker="exness",
            status=op_status,
            order_id=order_id,
            operation_id=ack.get("operation_id"),
            client_request_id=ack.get("client_request_id") or idem,
            error_code=str(op_res["error_code"]) if op_res.get("error_code") else None,
            error_message=op_res.get("error_message"),
            raw={"ack": ack, "operation": op_res},
        )

    async def get_trade_history(self, limit: int = 50, lookback_days: int = 14) -> List[Dict[str, Any]]:
        # Exness `/v1/history/accounts/{id}/deals` enforces an allowed history window (~14d max, 7d safe fallback).
        days = max(1, min(int(lookback_days or 14), 14))
        try:
            since = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
            data = await self._request(
                "GET",
                f"/v1/history/accounts/{self.account_id}/deals",
                query={"from": since, "limit": max(1, min(limit, 200))},
            )
        except RuntimeError as e:
            if "REQUEST_INVALID_TIME_RANGE" in str(e) and days > 7:
                since = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
                data = await self._request(
                    "GET",
                    f"/v1/history/accounts/{self.account_id}/deals",
                    query={"from": since, "limit": max(1, min(limit, 200))},
                )
            else:
                raise
        items = data.get("items") or []
        out = []
        for item in reversed(items):
            deal = item.get("deal") or {}
            profit_obj = deal.get("profit") or {}
            swap_raw = deal.get("swap", 0)
            if isinstance(swap_raw, dict):
                swap_val = float(swap_raw.get("amount", 0) or 0)
            else:
                swap_val = float(swap_raw or 0)
            comm_raw = deal.get("commission", 0)
            if isinstance(comm_raw, dict):
                comm_val = float(comm_raw.get("amount", 0) or 0)
            else:
                comm_val = float(comm_raw or 0)
            out.append({
                "deal_id": deal.get("deal_id"),
                "order_id": deal.get("order_id"),
                "position_id": deal.get("position_id"),
                "type": deal.get("type"),
                "entry": deal.get("entry"),
                "side": deal.get("direction"),
                "symbol": to_canonical_pair(deal.get("instrument") or ""),
                "volume": float(deal.get("volume", 0) or 0),
                "price": float(deal.get("price", 0) or 0),
                "profit": float(profit_obj.get("amount", 0) or 0),
                "currency": profit_obj.get("currency", "USD"),
                "commission": comm_val,
                "swap": swap_val,
                "comment": deal.get("comment"),
                "time": deal.get("create_time") or item.get("event_time"),
            })
        return out

    def _prepare_ws_reconnect(
        self,
        exc: Exception,
        ws_started_sec: Optional[float],
        backoff: float,
    ) -> float:
        """Sync clock on timestamp errors and compute next WS reconnect delay."""
        err_str = str(exc)
        ws_headers = getattr(exc, "headers", None)
        is_ts_err = "timestamp" in err_str.lower()
        if ws_headers:
            sync_exness_clock_from_headers(
                _clock_domain_for_url(self.base_url),
                ws_headers,
                ws_started_sec if ws_started_sec is not None else time.time() - 0.5,
                time.time(),
                force=is_ts_err or getattr(exc, "status", None) == 401,
            )
        if "404" in err_str or isinstance(exc, aiohttp.ClientConnectorDNSError):
            _ACCESS_POINT_CACHE.pop(self._cache_key(), None)
            self._resolved_access_point = None
        if is_ts_err:
            return min(backoff, 1.5)
        if any(code in err_str for code in ("401", "403", "404", "AUTH_INVALID", "Misformatted domain")):
            return max(backoff, 20.0)
        return backoff

    async def stream_ticks_ws(
        self,
        instruments: List[str],
        on_tick: Callable[[ForexTick], Any],
        stop_event: asyncio.Event,
    ) -> None:
        """
        Connect to Exness `/v1/server-events/accounts/{account_id}/ws/ticks` using signed GET handshake.
        """
        path = f"/v1/server-events/accounts/{self.account_id}/ws/ticks"
        backoff = 3.0

        while not stop_event.is_set():
            ws_t0: Optional[float] = None
            try:
                target_base = await self._resolve_access_point()
                # Resolve exact account-native instrument names (e.g. EURUSDm vs EURUSD) & drop unsupported pairs
                ex_instruments: List[str] = []
                try:
                    sym_map = await self._ensure_symbol_map()
                    for s in instruments:
                        canon = to_canonical_pair(s)
                        if canon in sym_map and sym_map[canon] not in ex_instruments:
                            ex_instruments.append(sym_map[canon])
                    if not ex_instruments and sym_map:
                        ex_instruments = list(sym_map.values())[:12]
                except Exception:
                    ex_instruments = [to_exness_symbol(s) for s in instruments]

                if not ex_instruments:
                    ex_instruments = [to_exness_symbol(s) for s in instruments]

                ws_prefix = urlparse(target_base).path.rstrip("/")
                ws_base = target_base.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
                headers = self._signed_headers("GET", f"{ws_prefix}{path}")
                url = f"{ws_base}{path}"
                ws_t0 = time.time()
                async with aiohttp.ClientSession() as session:
                    async with session.ws_connect(url, headers=headers, heartbeat=15.0) as ws:
                        backoff = 3.0
                        sub_msg = {
                            "id": f"ticks-{int(time.time() * 1000)}",
                            "subscribe": {"event": "ticks", "instruments": ex_instruments},
                        }
                        await ws.send_json(sub_msg)
                        async for msg in ws:
                            if stop_event.is_set():
                                break
                            if msg.type == aiohttp.WSMsgType.TEXT:
                                payload = json.loads(msg.data)
                                if payload.get("error_message"):
                                    logger.warning(f"Exness ticks WS error: {payload}")
                                    continue
                                tick_obj = (
                                    payload.get("tick")
                                    if isinstance(payload.get("tick"), dict)
                                    else (payload.get("data") if isinstance(payload.get("data"), dict) else payload)
                                )
                                inst = tick_obj.get("instrument")
                                if inst and "bid" in tick_obj and "ask" in tick_obj:
                                    bid = float(tick_obj["bid"])
                                    ask = float(tick_obj["ask"])
                                    pip = get_pip_size(inst)
                                    tick = ForexTick(
                                        symbol=to_canonical_pair(inst),
                                        broker="exness",
                                        bid=bid,
                                        ask=ask,
                                        mid=(bid + ask) / 2.0,
                                        spread_pips=round((ask - bid) / pip, 2) if pip > 0 else 0.0,
                                        timestamp=time.time(),
                                        is_simulated=False,
                                    )
                                    res = on_tick(tick)
                                    if asyncio.iscoroutine(res):
                                        await res
                            elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                                break
            except asyncio.CancelledError:
                break
            except Exception as e:
                backoff = self._prepare_ws_reconnect(e, ws_t0, backoff)
                logger.warning(f"Exness ticks WS reconnect in {backoff:.0f}s ({type(e).__name__}: {e})")
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2.0)

    async def stream_events_ws(
        self,
        hmr_instruments: List[str],
        on_event: Callable[[Dict[str, Any]], Any],
        stop_event: asyncio.Event,
    ) -> None:
        """
        Connect to Exness `/v1/server-events/accounts/{account_id}/ws/events`
        and subscribe to transactions, account_state, and hmr.
        """
        path = f"/v1/server-events/accounts/{self.account_id}/ws/events"
        backoff = 4.0

        while not stop_event.is_set():
            ws_t0: Optional[float] = None
            try:
                target_base = await self._resolve_access_point()
                ex_instruments: List[str] = []
                try:
                    sym_map = await self._ensure_symbol_map()
                    for s in (hmr_instruments or ["EUR/USD", "XAU/USD"]):
                        canon = to_canonical_pair(s)
                        if canon in sym_map and sym_map[canon] not in ex_instruments:
                            ex_instruments.append(sym_map[canon])
                except Exception:
                    ex_instruments = [to_exness_symbol(s) for s in (hmr_instruments or ["EUR/USD", "XAU/USD"])]

                ws_prefix = urlparse(target_base).path.rstrip("/")
                ws_base = target_base.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
                headers = self._signed_headers("GET", f"{ws_prefix}{path}")
                url = f"{ws_base}{path}"
                ws_t0 = time.time()
                async with aiohttp.ClientSession() as session:
                    async with session.ws_connect(url, headers=headers, heartbeat=15.0) as ws:
                        backoff = 4.0
                        await ws.send_json({"id": "sub-tx", "subscribe": {"event": "transactions"}})
                        await ws.send_json({"id": "sub-acct", "subscribe": {"event": "account_state"}})
                        if ex_instruments:
                            await ws.send_json({
                                "id": "sub-hmr",
                                "subscribe": {"event": "hmr", "instruments": ex_instruments},
                            })
                        async for msg in ws:
                            if stop_event.is_set():
                                break
                            if msg.type == aiohttp.WSMsgType.TEXT:
                                data = json.loads(msg.data)
                                if data.get("error_message"):
                                    logger.warning(f"Exness events WS error: {data}")
                                res = on_event(data)
                                if asyncio.iscoroutine(res):
                                    await res
                            elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                                break
            except asyncio.CancelledError:
                break
            except Exception as e:
                backoff = self._prepare_ws_reconnect(e, ws_t0, backoff)
                logger.warning(f"Exness events WS reconnect in {backoff:.0f}s ({type(e).__name__}: {e})")
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2.0)
