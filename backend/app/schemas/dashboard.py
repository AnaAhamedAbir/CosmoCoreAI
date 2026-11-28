from pydantic import BaseModel
from typing import List, Optional, Dict, Any


class BotSummary(BaseModel):
    id: int
    name: str
    market: str
    strategy: str
    pnl: float
    pnl_percent: float
    status: str
    engine: str = "standard"  # standard | wall_hunter | grid | lead_lag | arbitrage
    exchange: str = "binance"
    is_paper_trading: bool = True
    trade_value: float = 0.0
    win_rate: float = 0.0


class PortfolioValuePoint(BaseModel):
    name: str
    value: float
    timestamp: Optional[str] = None


class AllocationPoint(BaseModel):
    name: str
    value: float
    amount: Optional[float] = None
    change_24h: Optional[float] = None
    exchange: Optional[str] = None


class BacktestSummary(BaseModel):
    id: int
    strategy: str
    market: str
    timeframe: str
    date: str
    profit_percent: float
    max_drawdown: float
    win_rate: float
    sharpe_ratio: float


class RecentTradeSummary(BaseModel):
    id: int
    symbol: str
    side: str
    entry_price: float
    exit_price: Optional[float] = None
    quantity: float
    pnl: float
    pnl_percent: float
    status: str
    source: str = "bot"
    timestamp: str


class ActiveMonitorSummary(BaseModel):
    monitor_id: str
    kind: str
    symbol: str
    side: str
    sl_type: Optional[str] = None
    entry_price: float
    trigger_price: Optional[float] = None
    tp_price: Optional[float] = None
    amount: float
    is_futures: bool = False
    breakeven_activated: bool = False
    created_at: Optional[str] = None


class QuotaSummary(BaseModel):
    plan_tier: str
    display_name: str
    is_unlimited: bool = False
    usage: Dict[str, int]
    limits: Dict[str, Any]


class DashboardSummary(BaseModel):
    total_equity: float
    equity_source: str = "none"  # live_exchange | synced_balance | paper_wallet | none
    exchange_equity: float = 0.0
    paper_equity: float = 0.0
    equity_change_24h: float
    total_profit_24h: float
    profit_change_24h: float
    unrealized_bot_pnl: float = 0.0
    active_bots: int
    total_bots_count: int = 0
    avg_win_rate: float
    win_rate_change_24h: float
    connected_exchanges_count: int = 0
    active_monitors_count: int = 0
    has_real_history: bool = False
    profit_factor: float = 0.0
    avg_win: float = 0.0
    avg_loss: float = 0.0
    bots: List[BotSummary]
    portfolio_value: List[PortfolioValuePoint]
    portfolio_allocation: List[AllocationPoint]
    recent_backtests: List[BacktestSummary]
    recent_trades: List[RecentTradeSummary] = []
    active_monitors: List[ActiveMonitorSummary] = []
    quota: Optional[QuotaSummary] = None
    last_updated: Optional[str] = None
