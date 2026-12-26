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
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)
    custom_data_file: Optional[str] = None
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    stop_loss: float = Field(0.0, ge=0.0, le=100.0)
    take_profit: float = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: float = Field(0.0, ge=0.0, le=100.0)


class FoundryOptParamRange(BaseModel):
    start: float
    end: float
    step: float = Field(..., gt=0)

    def model_post_init(self, __context: Any) -> None:
        if self.end < self.start:
            raise ValueError("Parameter range 'end' must be greater than or equal to 'start'")


class FoundryOptimizeRequest(BaseModel):
    strategy_name: str = Field(..., min_length=1, max_length=80)
    code: Optional[str] = None
    symbol: str = "BTC/USDT"
    timeframe: str = "1h"
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, FoundryOptParamRange]
    method: str = "grid"
    population_size: int = Field(20, ge=4, le=200)
    generations: int = Field(5, ge=1, le=50)
    opt_target: str = "sharpe"
    min_trades: int = Field(3, ge=0, le=10000)
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    custom_data_file: Optional[str] = None
    stop_loss: float = Field(0.0, ge=0.0, le=100.0)
    take_profit: float = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: float = Field(0.0, ge=0.0, le=100.0)
