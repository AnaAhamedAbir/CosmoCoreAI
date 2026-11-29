"""
Task Command — Persistent Multi-Tenant Trader Missions
====================================================
Backs the user-curated Trader Missions / Workflow Checklist in Task Command.
"""

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.sql import func

from app.db.base_class import Base


class TraderTask(Base):
    __tablename__ = "trader_tasks"
    __table_args__ = (
        Index("ix_trader_tasks_user_status", "user_id", "status"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    title = Column(String(200), nullable=False)
    notes = Column(Text, nullable=True)

    # pending | in_progress | completed
    status = Column(String(16), nullable=False, default="pending", index=True)
    # high | medium | low
    priority = Column(String(16), nullable=False, default="medium")
    # analysis | execution | research | risk | general
    category = Column(String(32), nullable=False, default="general")

    # Optional cross-module context (e.g. BTC/USDT -> market | backtester | sentinels)
    linked_symbol = Column(String(32), nullable=True)
    linked_view = Column(String(48), nullable=True)

    due_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
