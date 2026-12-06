"""
Pydantic v2 Schemas for Quant AI SaaS Copilot
=============================================
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


class QuantAIMarketContext(BaseModel):
    symbol: Optional[str] = Field(default=None, max_length=40)
    exchange: Optional[str] = Field(default=None, max_length=32)
    timeframe: Optional[str] = Field(default=None, max_length=16)
    market_type: Optional[str] = Field(default="crypto", max_length=24)
    current_view: Optional[str] = Field(default="Dashboard", max_length=64)
    extra_metrics: Optional[Dict[str, Any]] = None


class QuantAIChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    session_id: Optional[int] = None
    provider: Optional[str] = Field(default=None, max_length=32)
    include_live_context: bool = True
    market_context: Optional[QuantAIMarketContext] = None

    @field_validator("message")
    @classmethod
    def clean_message(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned

    @field_validator("provider")
    @classmethod
    def normalize_provider(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if cleaned in ("", "auto"):
            return None
        return cleaned


class QuantAIActionCard(BaseModel):
    type: Literal[
        "open_foundry",
        "open_chart",
        "open_sentinel",
        "open_task_command",
        "open_bots",
        "open_backtester",
        "upgrade_pro",
    ]
    label: str
    description: Optional[str] = None
    payload: Dict[str, Any] = Field(default_factory=dict)


class QuantAIMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    role: Literal["user", "assistant"]
    content: str
    provider_used: Optional[str] = None
    context_summary: Dict[str, Any] = Field(default_factory=dict)
    actions: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime


class QuantAISessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    view_context: Optional[str] = None
    symbol: Optional[str] = None
    exchange: Optional[str] = None
    timeframe: Optional[str] = None
    provider_used: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None


class QuantAISessionDetailOut(BaseModel):
    session: QuantAISessionOut
    messages: List[QuantAIMessageOut]


class QuantAIChatResponseOut(BaseModel):
    session: QuantAISessionOut
    user_message: QuantAIMessageOut
    assistant_message: QuantAIMessageOut


class QuantAIProviderItem(BaseModel):
    id: str
    label: str
    model: str
    configured: bool


class QuantAIStatusOut(BaseModel):
    plan_tier: str
    display_name: str
    is_unlimited: bool
    live_context_enabled: bool
    provider_select_enabled: bool
    ai_calls_today: int
    max_ai_calls_per_day: Optional[int] = None
    remaining_today: Optional[int] = None
    providers: List[QuantAIProviderItem] = Field(default_factory=list)
