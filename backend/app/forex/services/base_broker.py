"""
Normalized interfaces, domain DTOs, and symbol/pip helpers for multi-broker Forex execution.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class BrokerAccountInfo:
    broker: str
    account_id: str
    environment: str
    currency: str = "USD"
    balance: float = 0.0
    equity: float = 0.0
    used_margin: float = 0.0
    free_margin: float = 0.0
    margin_level_percent: float = 0.0
    leverage: int = 100
    trade_mode: str = "enabled"
    account_status: str = "active"
    execution_mode: str = "market"
    connected: bool = False
    is_simulated: bool = False
    extra: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ForexInstrumentSpec:
    symbol: str           # UI canonical e.g. "EUR/USD"
    broker_symbol: str    # Broker native e.g. "EURUSD" or "EUR_USD"
    category: str = "Forex"
    base_currency: str = "EUR"
    quote_currency: str = "USD"
    point_digits: int = 5
    pip_size: float = 0.0001
    contract_size: float = 100000.0
    volume_min: float = 0.01
    volume_max: float = 200.0
    volume_step: float = 0.01
    swap_long: float = 0.0
    swap_short: float = 0.0
    trade_mode: str = "enabled"
    exec_mode: str = "market"


@dataclass
class ForexTick:
    symbol: str
    broker: str
    bid: float
    ask: float
    mid: float
    spread_pips: float
    timestamp: float
    is_simulated: bool = False


@dataclass
class ForexCandle:
    time: int  # Unix seconds
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


@dataclass
class ForexPosition:
    position_id: str
    symbol: str
    side: str          # "buy" | "sell"
    volume: float      # lots
    open_price: float
    current_price: float = 0.0
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    unrealized_pnl: float = 0.0
    pips: float = 0.0
    swap: float = 0.0
    commission: float = 0.0
    open_time: Optional[str] = None
    comment: Optional[str] = None


@dataclass
class ForexPendingOrder:
    order_id: str
    symbol: str
    order_type: str    # "limit" | "stop" | "sltp"
    side: str          # "buy" | "sell"
    volume: float
    price: float
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    state: str = "placed"
    create_time: Optional[str] = None


@dataclass
class HmrPeriodInfo:
    period_id: str
    event_type: str    # "regular" | "periodic"
    instruments: List[str]
    leverage: str
    start_time: str
    end_time: str


@dataclass
class OrderExecutionResult:
    ok: bool
    broker: str
    status: str                  # "confirmed" | "accepted" | "rejected" | "paper"
    order_id: Optional[str] = None
    position_id: Optional[str] = None
    operation_id: Optional[str] = None
    client_request_id: Optional[str] = None
    fill_price: Optional[float] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    raw: Dict[str, Any] = field(default_factory=dict)


def to_canonical_pair(symbol: Any) -> str:
    """Normalize 'EURUSD', 'EURUSDm', 'EURUSDc', 'EUR_USD', 'EUR/USD' -> 'EUR/USD'."""
    if isinstance(symbol, dict):
        symbol = symbol.get("instrument") or symbol.get("name") or symbol.get("symbol") or ""
    s = str(symbol or "").strip().upper()
    if not s:
        return ""
    if "/" in s:
        return s
    if "_" in s:
        return s.replace("_", "/")
    # Strip common Exness account-type suffix (m=Standard, c=Cent, r=Raw, z=Zero, p=Pro) on 7-char symbols
    clean = s[:-1] if len(s) == 7 and s[-1] in ("M", "C", "R", "Z", "P") and s[:6].isalpha() else s
    if len(clean) == 6 and clean.isalpha():
        return f"{clean[:3]}/{clean[3:]}"
    return s


def to_exness_symbol(symbol: str) -> str:
    """Normalize 'EUR/USD' or 'EUR_USD' -> 'EURUSD'."""
    return str(symbol or "").strip().upper().replace("/", "").replace("_", "")


def to_oanda_symbol(symbol: str) -> str:
    """Normalize 'EUR/USD' or 'EURUSD' -> 'EUR_USD'."""
    canonical = to_canonical_pair(symbol)
    return canonical.replace("/", "_")


def get_pip_size(symbol: str) -> float:
    """Return standard 1-pip price increment for FX pairs, Metals, and Crypto CFDs."""
    s = to_exness_symbol(symbol)
    if "JPY" in s:
        return 0.01
    if "XAU" in s or "XAG" in s:
        return 0.1
    if "BTC" in s or "ETH" in s or "US30" in s or "NAS" in s or "SPX" in s:
        return 1.0
    return 0.0001


def get_price_decimals(symbol: str) -> int:
    s = to_exness_symbol(symbol)
    if "JPY" in s:
        return 3
    if "XAU" in s or "BTC" in s or "ETH" in s:
        return 2
    return 5


def price_diff_to_pips(symbol: str, diff: float) -> float:
    pip = get_pip_size(symbol)
    return round(diff / pip, 2) if pip > 0 else 0.0


def pips_to_price_delta(symbol: str, pips: float) -> float:
    return pips * get_pip_size(symbol)


class BaseForexBroker(ABC):
    """Unified async interface implemented by ExnessAdapter, OandaAdapter, and PaperFallback."""

    broker_name: str = "base"

    @abstractmethod
    async def test_connection(self) -> BrokerAccountInfo:
        ...

    @abstractmethod
    async def get_account_info(self) -> BrokerAccountInfo:
        ...

    @abstractmethod
    async def get_instruments(self) -> List[str]:
        ...

    @abstractmethod
    async def get_instrument_spec(self, symbol: str) -> ForexInstrumentSpec:
        ...

    @abstractmethod
    async def get_candles(
        self,
        symbol: str,
        timeframe: str = "15m",
        limit: int = 200,
        before_sec: Optional[int] = None,
    ) -> List[ForexCandle]:
        ...

    @abstractmethod
    async def get_live_tick(self, symbol: str) -> Optional[ForexTick]:
        ...

    @abstractmethod
    async def get_trading_snapshot(self) -> Dict[str, Any]:
        """Returns {'account': BrokerAccountInfo, 'positions': List[ForexPosition], 'orders': List[ForexPendingOrder], 'hmr_periods': List[HmrPeriodInfo]}."""
        ...

    @abstractmethod
    async def place_market_order(
        self,
        symbol: str,
        side: str,
        lots: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        ...

    @abstractmethod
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
        ...

    @abstractmethod
    async def close_position(
        self,
        position_id: str,
        lots: Optional[float] = None,
    ) -> OrderExecutionResult:
        ...

    @abstractmethod
    async def modify_position_sltp(
        self,
        position_id: str,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        order_id: Optional[str] = None,
        symbol: Optional[str] = None,
    ) -> OrderExecutionResult:
        ...

    @abstractmethod
    async def cancel_order(self, order_id: str) -> OrderExecutionResult:
        ...

    @abstractmethod
    async def get_trade_history(self, limit: int = 50) -> List[Dict[str, Any]]:
        ...
