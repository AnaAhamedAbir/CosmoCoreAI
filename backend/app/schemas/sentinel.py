"""
Pydantic v2 Schemas for Sentinels (Watchlists, Server-Side Alerts, Live Tickers & Trigger History).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MarketLiteral = Literal["spot", "futures"]
TriggerTypeLiteral = Literal[
    "price_above",
    "price_below",
    "change_24h_above",
    "change_24h_below",
    "rsi_above",
    "rsi_below",
    "sma_cross_up",
    "sma_cross_down",
    "volume_spike",
]
AlertStatusLiteral = Literal["active", "paused", "triggered", "expired"]
AlertFrequencyLiteral = Literal["once", "rearm"]
AlertChannelLiteral = Literal["in_app", "telegram", "email"]
TimeframeLiteral = Literal["1m", "5m", "15m", "30m", "1h", "4h", "1d"]

ALLOWED_TIMEFRAMES = {"1m", "5m", "15m", "30m", "1h", "4h", "1d"}
ALLOWED_CHANNELS = {"in_app", "telegram", "email"}


def validate_trigger_params(trigger_type: str, raw_params: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and normalize rule parameters strictly so bad rules never enter the engine."""
    params = dict(raw_params or {})

    if trigger_type in ("price_above", "price_below"):
        threshold = params.get("threshold")
        if threshold is None or float(threshold) <= 0:
            raise ValueError("Price threshold must be a positive number.")
        return {"threshold": float(threshold)}

    if trigger_type in ("change_24h_above", "change_24h_below"):
        threshold = params.get("threshold")
        if threshold is None:
            raise ValueError("24h percentage threshold is required.")
        val = float(threshold)
        if val < -99.9 or val > 10000:
            raise ValueError("24h percentage threshold is out of bounds.")
        return {"threshold": val}

    if trigger_type in ("rsi_above", "rsi_below"):
        threshold = float(params.get("threshold", 70 if trigger_type == "rsi_above" else 30))
        period = int(params.get("period", 14))
        timeframe = str(params.get("timeframe", "15m"))
        if not (1 <= threshold <= 99):
            raise ValueError("RSI threshold must be between 1 and 99.")
        if not (2 <= period <= 100):
            raise ValueError("RSI period must be between 2 and 100.")
        if timeframe not in ALLOWED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'.")
        return {"threshold": threshold, "period": period, "timeframe": timeframe}

    if trigger_type in ("sma_cross_up", "sma_cross_down"):
        fast = int(params.get("fast", 50))
        slow = int(params.get("slow", 200))
        timeframe = str(params.get("timeframe", "1h"))
        if fast < 2 or slow < 3 or fast >= slow:
            raise ValueError("Fast SMA period must be >= 2 and strictly less than Slow SMA period.")
        if slow > 400:
            raise ValueError("Slow SMA period cannot exceed 400 candles.")
        if timeframe not in ALLOWED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'.")
        return {"fast": fast, "slow": slow, "timeframe": timeframe}

    if trigger_type == "volume_spike":
        multiplier = float(params.get("multiplier", 2.0))
        lookback = int(params.get("lookback", 20))
        timeframe = str(params.get("timeframe", "15m"))
        if not (1.1 <= multiplier <= 50.0):
            raise ValueError("Volume multiplier must be between 1.1x and 50x.")
        if not (5 <= lookback <= 100):
            raise ValueError("Volume lookback must be between 5 and 100 bars.")
        if timeframe not in ALLOWED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'.")
        return {"multiplier": multiplier, "lookback": lookback, "timeframe": timeframe}

    raise ValueError(f"Unsupported trigger_type '{trigger_type}'.")


# ── Live Ticker & Symbol Search ───────────────────────────────────────────────

class LiveTickerOut(BaseModel):
    symbol: str
    display_symbol: str
    base_asset: str
    quote_asset: str
    market: MarketLiteral
    price: float
    change_percent_24h: float
    high_24h: float
    low_24h: float
    volume_24h: float
    quote_volume_24h: float
    updated_at: float


class SymbolCatalogItemOut(BaseModel):
    symbol: str
    display_symbol: str
    base_asset: str
    quote_asset: str
    market: MarketLiteral
    price: Optional[float] = None
    change_percent_24h: Optional[float] = None
    quote_volume_24h: Optional[float] = None


# ── Watchlists ────────────────────────────────────────────────────────────────

class WatchlistCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Watchlist name cannot be blank.")
        return cleaned


class WatchlistUpdate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Watchlist name cannot be blank.")
        return cleaned


class WatchlistItemCreate(BaseModel):
    symbol: str = Field(..., min_length=2, max_length=32)
    market: MarketLiteral = "spot"
    exchange: str = "binance"

    @field_validator("symbol")
    @classmethod
    def normalize_symbol(cls, v: str) -> str:
        return v.strip().upper().replace("/", "").replace("-", "")


class WatchlistItemOut(BaseModel):
    id: int
    watchlist_id: int
    exchange: str
    market: MarketLiteral
    symbol: str
    display_symbol: str
    base_asset: str
    quote_asset: str
    sort_order: int
    added_at: datetime
    ticker: Optional[LiveTickerOut] = None

    model_config = ConfigDict(from_attributes=True)


class WatchlistOut(BaseModel):
    id: int
    name: str
    sort_order: int
    created_at: datetime
    items: List[WatchlistItemOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# ── Alerts ────────────────────────────────────────────────────────────────────

class SentinelAlertCreate(BaseModel):
    symbol: str = Field(..., min_length=2, max_length=32)
    market: MarketLiteral = "spot"
    exchange: str = "binance"
    trigger_type: TriggerTypeLiteral
    params: Dict[str, Any] = Field(default_factory=dict)
    frequency: AlertFrequencyLiteral = "once"
    cooldown_minutes: int = Field(default=15, ge=1, le=1440)
    channels: List[AlertChannelLiteral] = Field(default_factory=lambda: ["in_app"])
    note: Optional[str] = Field(default=None, max_length=280)
    expires_at: Optional[datetime] = None

    @field_validator("symbol")
    @classmethod
    def normalize_symbol(cls, v: str) -> str:
        return v.strip().upper().replace("/", "").replace("-", "")

    @field_validator("channels")
    @classmethod
    def clean_channels(cls, v: List[str]) -> List[str]:
        unique = list(dict.fromkeys([c for c in v if c in ALLOWED_CHANNELS]))
        if not unique:
            raise ValueError("Select at least one notification channel.")
        return unique

    @model_validator(mode="after")
    def check_params(self) -> "SentinelAlertCreate":
        self.params = validate_trigger_params(self.trigger_type, self.params)
        if self.note is not None:
            self.note = self.note.strip() or None
        return self


class SentinelAlertUpdate(BaseModel):
    trigger_type: Optional[TriggerTypeLiteral] = None
    params: Optional[Dict[str, Any]] = None
    status: Optional[Literal["active", "paused"]] = None
    frequency: Optional[AlertFrequencyLiteral] = None
    cooldown_minutes: Optional[int] = Field(default=None, ge=1, le=1440)
    channels: Optional[List[AlertChannelLiteral]] = None
    note: Optional[str] = Field(default=None, max_length=280)
    expires_at: Optional[datetime] = None
    rearm: Optional[bool] = None

    @field_validator("channels")
    @classmethod
    def clean_channels(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        unique = list(dict.fromkeys([c for c in v if c in ALLOWED_CHANNELS]))
        if not unique:
            raise ValueError("Select at least one notification channel.")
        return unique


class SentinelAlertOut(BaseModel):
    id: int
    exchange: str
    market: MarketLiteral
    symbol: str
    display_symbol: str
    base_asset: str
    quote_asset: str
    trigger_type: TriggerTypeLiteral
    params: Dict[str, Any]
    condition_label: str
    status: AlertStatusLiteral
    frequency: AlertFrequencyLiteral
    cooldown_minutes: int
    channels: List[str]
    note: Optional[str] = None
    armed: bool
    trigger_count: int
    last_triggered_at: Optional[datetime] = None
    last_triggered_price: Optional[float] = None
    last_triggered_value: Optional[float] = None
    last_error: Optional[str] = None
    expires_at: Optional[datetime] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    live_price: Optional[float] = None
    live_change_percent_24h: Optional[float] = None

    model_config = ConfigDict(from_attributes=True)


class SentinelAlertEventOut(BaseModel):
    id: int
    alert_id: Optional[int] = None
    market: MarketLiteral
    symbol: str
    display_symbol: str
    trigger_type: str
    title: str
    message: str
    price: Optional[float] = None
    value: Optional[float] = None
    channels_delivered: List[str] = Field(default_factory=list)
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ── Overview & Engine Health ──────────────────────────────────────────────────

class ChannelCapabilitiesOut(BaseModel):
    in_app_enabled: bool = True
    telegram_connected: bool = False
    telegram_enabled: bool = False
    email_configured: bool = False


class SentinelQuotaOut(BaseModel):
    plan_tier: str
    display_name: str
    active_sentinels: int
    max_active_sentinels: Optional[int] = None
    watchlists: int
    max_watchlists: Optional[int] = None
    max_watchlist_symbols: Optional[int] = None
    indicator_sentinels_enabled: bool


class SentinelEngineHealthOut(BaseModel):
    running: bool
    spot_connected: bool
    futures_connected: bool
    spot_symbols_cached: int
    futures_symbols_cached: int
    last_spot_tick_at: Optional[float] = None
    last_futures_tick_at: Optional[float] = None
    active_alerts_evaluated: int = 0


class SentinelOverviewOut(BaseModel):
    watchlists: List[WatchlistOut]
    alerts: List[SentinelAlertOut]
    events: List[SentinelAlertEventOut]
    channels: ChannelCapabilitiesOut
    quota: SentinelQuotaOut
    engine: SentinelEngineHealthOut
