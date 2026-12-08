from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ------------------------------------------------------------------
# Broker Vault Schemas
# ------------------------------------------------------------------
class ForexBrokerTestRequest(BaseModel):
    broker: str                           # "exness" | "oanda"
    environment: str = "demo"             # "demo" | "live"
    account_id: str
    api_key: str
    private_key: Optional[str] = None     # Required for Exness Ed25519
    base_url: Optional[str] = None


class ForexBrokerCreateRequest(ForexBrokerTestRequest):
    name: str
    is_default: bool = True


class ForexBrokerResponse(BaseModel):
    id: int
    name: str
    broker: str
    environment: str
    account_id: str
    masked_api_key: str
    base_url: Optional[str] = None
    is_default: bool
    is_active: bool
    last_status: str
    last_error: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ------------------------------------------------------------------
# Bot Schemas
# ------------------------------------------------------------------
class ForexBotBase(BaseModel):
    name: str
    pair: str
    strategy: str
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    timeframe: str = "15m"
    lot_size: float = 0.01
    leverage: int = 100
    max_drawdown_percent: float = 5.0
    use_news_filter: bool = True
    max_spread_pips: float = 2.5
    default_take_profit: float = 40.0
    default_stop_loss: float = 20.0
    is_paper_trading: bool = True
    config: Optional[Dict[str, Any]] = Field(default_factory=dict)


class ForexBotCreate(ForexBotBase):
    pass


class ForexBotResponse(ForexBotBase):
    id: int
    status: str
    total_pips: float
    total_pnl: float
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class ForexBotStatusUpdate(BaseModel):
    status: str  # "active" | "stopped" | "paused"


class ForexBotSettingsUpdate(BaseModel):
    lot_size: Optional[float] = None
    max_drawdown_percent: Optional[float] = None
    default_take_profit: Optional[float] = None
    default_stop_loss: Optional[float] = None
    max_spread_pips: Optional[float] = None
    use_news_filter: Optional[bool] = None
    is_paper_trading: Optional[bool] = None
    broker_account_id: Optional[int] = None
    config: Optional[Dict[str, Any]] = None


# ------------------------------------------------------------------
# Terminal Manual Execution Schemas
# ------------------------------------------------------------------
class ForexOrderRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    symbol: str
    side: str                              # "buy" | "sell"
    order_type: str = "market"             # "market" | "limit" | "stop"
    lot_size: float = 0.01
    price: Optional[float] = None          # Required for limit/stop
    stop_loss_pips: Optional[float] = None
    take_profit_pips: Optional[float] = None
    stop_loss_price: Optional[float] = None
    take_profit_price: Optional[float] = None
    max_spread_pips: float = 4.0
    use_news_filter: bool = False
    use_hmr_guard: bool = True
    is_paper_trading: bool = True
    comment: Optional[str] = None


class ForexClosePositionRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    position_id: str
    trade_id: Optional[int] = None
    lot_size: Optional[float] = None
    is_paper_trading: bool = True


class ForexModifySltpRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    position_id: str
    order_id: Optional[str] = None
    trade_id: Optional[int] = None
    symbol: Optional[str] = None
    stop_loss_price: Optional[float] = None
    take_profit_price: Optional[float] = None
    is_paper_trading: bool = True


class ForexTradeResponse(BaseModel):
    id: int
    bot_id: Optional[int] = None
    broker: str
    external_order_id: Optional[str] = None
    external_position_id: Optional[str] = None
    pair: str
    side: str
    lot_size: float
    entry_price: float
    exit_price: Optional[float] = None
    take_profit: Optional[float] = None
    stop_loss: Optional[float] = None
    pips_gained: float
    pnl: float
    swap_fee: float
    commission: float
    is_paper: bool
    status: str
    comment: Optional[str] = None
    opened_at: datetime
    closed_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class DashboardMetricsResponse(BaseModel):
    floating_pnl: float
    floating_pips: float
    margin_level_percent: float
    free_margin: float
    balance: float = 0.0
    equity: float = 0.0
    daily_swap_fees: float
    active_bots_count: int
    total_bots_count: int
    connected_brokers_count: int = 0
    active_broker: Optional[str] = None
    is_simulated: bool = True


# ------------------------------------------------------------------
# Quantitative Tick-Footprint Schemas (ATAS / Quantower L1 Standard)
# ------------------------------------------------------------------
class ForexFootprintLevelSchema(BaseModel):
    price: float
    bid: int
    ask: int
    total: int
    delta: int
    imbalance: Optional[str] = None
    is_poc: bool = False


class ForexFootprintBarSchema(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    poc: float
    vah: float
    val: float
    buy_ticks: int
    sell_ticks: int
    total_ticks: int
    delta: int
    delta_pct: float
    cvd: int
    max_delta: int
    min_delta: int
    spread_peak: float
    unfinished_high: bool
    unfinished_low: bool
    absorption: Optional[str] = None
    divergence: Optional[str] = None
    stacked_count: int
    source: str
    levels: List[ForexFootprintLevelSchema]


class ForexStackedZoneSchema(BaseModel):
    bar_time: int
    side: str
    low_price: float
    high_price: float
    count: int


class ForexNakedPocSchema(BaseModel):
    bar_time: int
    price: float
    total_ticks: int
    side: str


class ForexSessionProfileLevelSchema(BaseModel):
    price: float
    bid: int
    ask: int
    total: int
    delta: int


class ForexFootprintSummarySchema(BaseModel):
    net_cvd: int
    last_bar_delta: int
    total_ticks: int
    buy_pressure_pct: float
    session_poc: float
    session_vah: float
    session_val: float
    stacked_imbalance_count: int
    absorption_count: int
    divergence_count: int = 0
    naked_poc_count: int = 0
    tick_velocity_per_min: float
    bias: str


class ForexFootprintResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    row_size: float
    decimals: int
    is_simulated: bool
    data_source: str
    bars: List[ForexFootprintBarSchema]
    stacked_zones: List[ForexStackedZoneSchema]
    naked_pocs: List[ForexNakedPocSchema] = Field(default_factory=list)
    session_profile: List[ForexSessionProfileLevelSchema]
    summary: ForexFootprintSummarySchema
