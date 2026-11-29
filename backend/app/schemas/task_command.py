"""
Pydantic v2 Schemas for Unified SaaS Task Command
=================================================
- TraderTaskCreate / Update / Out : persistent multi-tenant trader workflow missions
- LiveSystemJobOut                : normalized live background jobs (ML training, Backtests,
                                    Manual Trade Guards, and Running Trading Bots)
- TaskCommandOverviewOut          : single-call hydration payload
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

TaskStatusLiteral = Literal["pending", "in_progress", "completed"]
TaskPriorityLiteral = Literal["high", "medium", "low"]
TaskCategoryLiteral = Literal["analysis", "execution", "research", "risk", "general"]
LinkedViewLiteral = Literal[
    "market",
    "backtester",
    "sentinels",
    "bot_lab",
    "training_studio",
    "portfolio",
    "on_chain",
    "sentiment",
    "wallhunter",
]

JobSourceLiteral = Literal["ml_training", "backtest", "trade_monitor", "trading_bot"]
JobStatusLiteral = Literal["running", "pending", "paused", "completed", "failed", "active"]


class TraderTaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    notes: Optional[str] = Field(default=None, max_length=2000)
    status: TaskStatusLiteral = "pending"
    priority: TaskPriorityLiteral = "medium"
    category: TaskCategoryLiteral = "general"
    linked_symbol: Optional[str] = Field(default=None, max_length=32)
    linked_view: Optional[LinkedViewLiteral] = None
    due_at: Optional[datetime] = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Mission title cannot be blank.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("linked_symbol")
    @classmethod
    def clean_symbol(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().upper()
        return cleaned or None


class TraderTaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    notes: Optional[str] = Field(default=None, max_length=2000)
    status: Optional[TaskStatusLiteral] = None
    priority: Optional[TaskPriorityLiteral] = None
    category: Optional[TaskCategoryLiteral] = None
    linked_symbol: Optional[str] = Field(default=None, max_length=32)
    linked_view: Optional[LinkedViewLiteral] = None
    due_at: Optional[datetime] = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Mission title cannot be blank.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip() or None

    @field_validator("linked_symbol")
    @classmethod
    def clean_symbol(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip().upper() or None


class TraderTaskOut(BaseModel):
    id: int
    title: str
    notes: Optional[str] = None
    status: TaskStatusLiteral
    priority: TaskPriorityLiteral
    category: TaskCategoryLiteral
    linked_symbol: Optional[str] = None
    linked_view: Optional[str] = None
    due_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class LiveSystemJobOut(BaseModel):
    job_key: str
    source: JobSourceLiteral
    ref_id: str
    title: str
    subtitle: str
    symbol: Optional[str] = None
    market_type: Optional[str] = None
    status: JobStatusLiteral
    progress: Optional[float] = None
    metrics: Dict[str, Any] = Field(default_factory=dict)
    can_pause: bool = False
    can_resume: bool = False
    can_cancel: bool = False
    target_path: str
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class TaskCommandSummaryOut(BaseModel):
    total_missions: int = 0
    pending_missions: int = 0
    in_progress_missions: int = 0
    completed_missions: int = 0
    overdue_missions: int = 0
    completion_rate: int = 0
    running_jobs_count: int = 0
    active_bots_count: int = 0
    active_monitors_count: int = 0


class TaskCommandQuotaOut(BaseModel):
    plan_tier: str
    display_name: str
    active_missions: int
    max_active_missions: Optional[int] = None


class TaskCommandOverviewOut(BaseModel):
    missions: List[TraderTaskOut]
    live_jobs: List[LiveSystemJobOut]
    summary: TaskCommandSummaryOut
    quota: TaskCommandQuotaOut
