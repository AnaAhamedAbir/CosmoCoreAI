"""
Per-User Log Correlation Context, Service Classification & Secret Redaction
=========================================================================
Zero-dependency module providing:
1. Async/thread-safe `contextvars` to attribute backend logs to the active user & service.
2. Canonical service classification from HTTP paths, WebSocket paths, and Celery tasks.
3. Zero-trust secret redaction so JWTs, API keys, secrets, and passwords never leak into logs.
"""

import contextvars
import re
from typing import Optional, Tuple

log_user_id_var: contextvars.ContextVar[Optional[int]] = contextvars.ContextVar(
    "cosmo_log_user_id", default=None
)
log_service_var: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar(
    "cosmo_log_service", default=None
)
log_source_var: contextvars.ContextVar[str] = contextvars.ContextVar(
    "cosmo_log_source", default="api"
)

ContextTokens = Tuple[
    contextvars.Token[Optional[int]],
    contextvars.Token[Optional[str]],
    contextvars.Token[str],
]

# Endpoints that are noisy health/presence probes or self-referential log endpoints
_IGNORED_PATH_PREFIXES: Tuple[str, ...] = (
    "/api/v1/auth/heartbeat",
    "/api/v1/system/ping",
    "/api/v1/system/health",
    "/api/v1/system/update-status",
    "/api/v1/admin/users/presence-summary",
    "/ws/admin/user-logs",
    "/docs",
    "/redoc",
    "/openapi.json",
    "/static",
    "/metrics",
)

_IGNORED_PATH_REGEX = re.compile(r"^/api/v1/admin/users/\d+/logs(?:/|$)")

# Ordered prefix -> canonical service name map (more specific prefixes first)
_PATH_SERVICE_MAP: Tuple[Tuple[str, str], ...] = (
    ("/api/v1/forex-model-training", "Forex ML"),
    ("/api/v1/forex", "Forex"),
    ("/api/v1/trading", "Trading"),
    ("/api/v1/grid-bot", "Grid Bot"),
    ("/api/v1/lead-lag-bot", "Lead-Lag Bot"),
    ("/api/v1/arbitrage", "Arbitrage"),
    ("/api/v1/order-block-bot", "Order Block Bot"),
    ("/api/v1/bots", "Bots"),
    ("/api/v1/backtest", "Backtest"),
    ("/api/v1/simulation", "Simulation"),
    ("/api/v1/market-depth", "OrderFlow"),
    ("/api/v1/block-trades", "Block Trades"),
    ("/api/v1/advanced_liquidation", "Liquidations"),
    ("/api/v1/liquidation", "Liquidations"),
    ("/api/v1/quant-ai", "Quant AI"),
    ("/api/v1/ai-foundry", "AI Foundry"),
    ("/api/v1/ml-models", "ML Studio"),
    ("/api/v1/model-training", "ML Studio"),
    ("/api/v1/portfolio", "Portfolio"),
    ("/api/v1/dashboard", "Dashboard"),
    ("/api/v1/sentinels", "Sentinels"),
    ("/api/v1/sys-notifications", "Alerts"),
    ("/api/v1/notifications", "Alerts"),
    ("/api/v1/strategies", "Strategies"),
    ("/api/v1/billing", "Billing"),
    ("/api/v1/education", "Academy"),
    ("/api/v1/admin", "Admin"),
    ("/api/v1/users", "Account"),
    ("/api/v1/auth", "Account"),
    ("/api/v1/system", "System"),
    ("/api/v1/task-command", "System"),
    ("/api/v1/sentiment", "Intelligence"),
    ("/api/v1/nlp-sentiment", "Intelligence"),
    ("/api/v1/fng", "Intelligence"),
    ("/api/v1/on-chain", "Intelligence"),
    ("/api/v1/whale-alerts", "Intelligence"),
    ("/api/v1/token-unlocks", "Intelligence"),
    ("/api/v1/insider", "Intelligence"),
    ("/api/v1/institutional", "Intelligence"),
    ("/api/v1/analyst", "Intelligence"),
    ("/api/v1/market-data", "Market Data"),
    ("/api/v1/market", "Market Data"),
    ("/api/v1/indicators", "Market Data"),
    ("/api/v1/analytics", "Market Data"),
    ("/api/v1/derivatives", "Market Data"),
    ("/api/v1/options", "Market Data"),
    ("/api/v1/advanced-metrics", "Market Data"),
    # WebSocket paths
    ("/ws/logs", "Bots"),
    ("/ws/status", "Bots"),
    ("/ws/backtest", "Backtest"),
    ("/ws/sentinels", "Sentinels"),
    ("/ws/notifications", "Alerts"),
    ("/ws/block_trades", "Block Trades"),
    ("/ws/system-alerts", "System"),
    ("/ws/container-logs", "System"),
    ("/ws", "Live Stream"),
)

# Zero-trust redaction regexes
_BEARER_RE = re.compile(r"(?i)\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*")
_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")
_QUERY_SECRET_RE = re.compile(
    r"(?i)([?&](?:token|access_token|refresh_token|api_key|apikey|secret|secret_key|password|passphrase)=)[^&\s]+"
)
_KV_SECRET_RE = re.compile(
    r'(?i)(["\']?(?:password|new_password|secret|secret_key|api_key|api_secret|passphrase|totp_secret|access_token|refresh_token|authorization)["\']?\s*[:=]\s*["\']?)([^"\'\s,}\]]+)'
)


def bind_user_log_context(
    user_id: Optional[int],
    service: Optional[str],
    source: str = "api",
) -> ContextTokens:
    """Bind active user_id, service tag, and source to the current async/thread context."""
    uid = int(user_id) if user_id is not None else None
    t_uid = log_user_id_var.set(uid)
    t_svc = log_service_var.set(service)
    t_src = log_source_var.set(source)
    return (t_uid, t_svc, t_src)


def reset_user_log_context(tokens: ContextTokens) -> None:
    """Restore previous logging context cleanly."""
    t_uid, t_svc, t_src = tokens
    try:
        log_user_id_var.reset(t_uid)
    except Exception:
        pass
    try:
        log_service_var.reset(t_svc)
    except Exception:
        pass
    try:
        log_source_var.reset(t_src)
    except Exception:
        pass


def get_user_log_context() -> Tuple[Optional[int], Optional[str], str]:
    """Read (user_id, service, source) from the active execution context."""
    return (
        log_user_id_var.get(),
        log_service_var.get(),
        log_source_var.get(),
    )


def classify_service_from_path(path: str) -> Optional[str]:
    """
    Map an HTTP or WebSocket path to a canonical user-facing service tag.
    Returns None for noisy health/heartbeat/self-log endpoints that should be skipped.
    """
    clean = (path or "").split("?", 1)[0].strip()
    if not clean:
        return None
    if any(clean.startswith(prefix) for prefix in _IGNORED_PATH_PREFIXES):
        return None
    if _IGNORED_PATH_REGEX.match(clean):
        return None

    for prefix, service_name in _PATH_SERVICE_MAP:
        if clean.startswith(prefix):
            return service_name

    if clean.startswith("/api/"):
        return "API"
    return None


def classify_service_from_celery_task(task_name: Optional[str]) -> str:
    """Map a Celery task name to a clean service tag."""
    low = (task_name or "").lower()
    if "forex" in low:
        return "Forex"
    if any(k in low for k in ("backtest", "wfa", "walk_forward", "optim", "batch")):
        return "Backtest"
    if any(k in low for k in ("grid",)):
        return "Grid Bot"
    if any(k in low for k in ("arb",)):
        return "Arbitrage"
    if any(k in low for k in ("lead_lag", "leadlag")):
        return "Lead-Lag Bot"
    if any(k in low for k in ("bot", "trade", "wall_hunter", "live_engine")):
        return "Bots"
    if any(k in low for k in ("train", "model", "ml", "dataset", "finetune", "merge")):
        return "ML Studio"
    if any(k in low for k in ("sentiment", "news", "analyst", "whale", "insider")):
        return "Intelligence"
    if any(k in low for k in ("download", "candle", "ohlcv", "sync_data")):
        return "Market Data"
    return "Worker"


def redact_sensitive_text(text: str) -> str:
    """Mask JWTs, Bearer tokens, passwords, and exchange API keys before storing or streaming logs."""
    if not text:
        return ""
    out = _BEARER_RE.sub(r"\1[REDACTED]", text)
    out = _JWT_RE.sub("[JWT_REDACTED]", out)
    out = _QUERY_SECRET_RE.sub(r"\1[REDACTED]", out)
    out = _KV_SECRET_RE.sub(r"\1[REDACTED]", out)
    return out
