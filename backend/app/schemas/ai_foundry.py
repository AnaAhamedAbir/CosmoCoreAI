"""
Pydantic Schemas for AI Foundry Endpoints
"""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class FoundryGenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=4000)
    provider: Optional[str] = None
    knowledge_files: List[str] = Field(default_factory=list)


class FoundryValidateRequest(BaseModel):
    code: str = Field(..., min_length=1)


class FoundrySaveStrategyRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    code: str = Field(..., min_length=1)
    prompt: Optional[str] = None
    provider: Optional[str] = None
    default_symbol: Optional[str] = None
    default_timeframe: Optional[str] = None


class FoundryBacktestRequest(BaseModel):
    strategy_name: str = Field(..., min_length=1, max_length=80)
    code: Optional[str] = None
    symbol: str = "BTC/USDT"
    timeframe: str = "1h"
    initial_cash: float = 10000.0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)
    custom_data_file: Optional[str] = None
    commission: float = 0.001
    slippage: float = 0.0
    leverage: float = 1.0
    stop_loss: float = 0.0
    take_profit: float = 0.0
    trailing_stop: float = 0.0


class FoundryOptParamRange(BaseModel):
    start: float
    end: float
    step: float


class FoundryOptimizeRequest(BaseModel):
    strategy_name: str = Field(..., min_length=1, max_length=80)
    code: Optional[str] = None
    symbol: str = "BTC/USDT"
    timeframe: str = "1h"
    initial_cash: float = 10000.0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, FoundryOptParamRange]
    method: str = "grid"
    population_size: int = 20
    generations: int = 5
    opt_target: str = "sharpe"
    min_trades: int = 3
    commission: float = 0.001
    slippage: float = 0.0
    leverage: float = 1.0
    custom_data_file: Optional[str] = None
    stop_loss: float = 0.0
    take_profit: float = 0.0
    trailing_stop: float = 0.0
