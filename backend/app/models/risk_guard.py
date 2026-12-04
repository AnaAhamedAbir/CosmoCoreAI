from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.sql import func
from app.db.base_class import Base


class UserRiskGuard(Base):
    """Account-Level Daily Max Loss Kill-Switch configuration per SaaS user."""

    __tablename__ = "user_risk_guards"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, index=True, nullable=False)
    enabled = Column(Boolean, default=False, nullable=False)
    daily_max_loss_usd = Column(Float, default=100.0, nullable=False)
    # "stop_all_keep_positions" | "stop_all_close_positions"
    action_on_breach = Column(String, default="stop_all_keep_positions", nullable=False)
    block_new_starts = Column(Boolean, default=True, nullable=False)
    include_paper_trades = Column(Boolean, default=False, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
