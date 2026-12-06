"""
Quant AI Copilot — Persistent Multi-Tenant Conversation Models
============================================================
Stores user-scoped Quant AI Copilot sessions and messages with context
metadata and suggested workspace action cards.
"""

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class QuantAISession(Base):
    __tablename__ = "quant_ai_sessions"
    __table_args__ = (
        Index("ix_quant_ai_sessions_user_updated", "user_id", "updated_at"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    title = Column(String(160), nullable=False, default="New Quant Session")
    view_context = Column(String(64), nullable=True)
    symbol = Column(String(40), nullable=True)
    exchange = Column(String(32), nullable=True)
    timeframe = Column(String(16), nullable=True)
    provider_used = Column(String(32), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    messages = relationship(
        "QuantAIMessage",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="QuantAIMessage.id.asc()",
    )


class QuantAIMessage(Base):
    __tablename__ = "quant_ai_messages"
    __table_args__ = (
        Index("ix_quant_ai_messages_session_id", "session_id", "id"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("quant_ai_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    # 'user' | 'assistant'
    role = Column(String(16), nullable=False)
    content = Column(Text, nullable=False)
    provider_used = Column(String(32), nullable=True)
    context_summary = Column(JSON, default=dict)
    actions = Column(JSON, default=list)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    session = relationship("QuantAISession", back_populates="messages")
