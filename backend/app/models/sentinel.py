"""
Sentinels — Persistent Watchlists & Server-Side Market Alerts
=============================================================
Multi-tenant tables backing the Sentinels page:
- SentinelWatchlist / SentinelWatchlistItem : user-curated symbol lists (live-priced in UI)
- SentinelAlert                             : 24/7 server-evaluated alert rules
- SentinelAlertEvent                        : immutable trigger history log
"""

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class SentinelWatchlist(Base):
    __tablename__ = "sentinel_watchlists"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(64), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    items = relationship(
        "SentinelWatchlistItem",
        back_populates="watchlist",
        cascade="all, delete-orphan",
        order_by="SentinelWatchlistItem.sort_order, SentinelWatchlistItem.id",
    )


class SentinelWatchlistItem(Base):
    __tablename__ = "sentinel_watchlist_items"
    __table_args__ = (
        UniqueConstraint("watchlist_id", "market", "symbol", name="uq_sentinel_watchlist_symbol"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, index=True)
    watchlist_id = Column(
        Integer, ForeignKey("sentinel_watchlists.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exchange = Column(String(32), nullable=False, default="binance")
    market = Column(String(16), nullable=False, default="spot")  # 'spot' | 'futures'
    symbol = Column(String(32), nullable=False)  # exchange-native id, e.g. BTCUSDT
    base_asset = Column(String(24), nullable=False)
    quote_asset = Column(String(24), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    added_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    watchlist = relationship("SentinelWatchlist", back_populates="items")


class SentinelAlert(Base):
    __tablename__ = "sentinel_alerts"
    __table_args__ = (
        Index("ix_sentinel_alerts_status_market", "status", "market"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    exchange = Column(String(32), nullable=False, default="binance")
    market = Column(String(16), nullable=False, default="spot")
    symbol = Column(String(32), nullable=False, index=True)
    base_asset = Column(String(24), nullable=False)
    quote_asset = Column(String(24), nullable=False)

    # price_above | price_below | change_24h_above | change_24h_below |
    # rsi_above | rsi_below | sma_cross_up | sma_cross_down | volume_spike
    trigger_type = Column(String(32), nullable=False)
    # threshold, timeframe, period, fast, slow, multiplier, lookback ...
    params = Column(JSON, nullable=False, default=dict)

    # active | paused | triggered | expired
    status = Column(String(16), nullable=False, default="active", index=True)
    frequency = Column(String(16), nullable=False, default="once")  # once | rearm
    cooldown_minutes = Column(Integer, nullable=False, default=15)
    channels = Column(JSON, nullable=False, default=list)  # ["in_app", "telegram", "email"]
    note = Column(String(280), nullable=True)

    # Edge-trigger state for rearm alerts: condition must reset (become false) before firing again.
    armed = Column(Boolean, nullable=False, default=True)
    trigger_count = Column(Integer, nullable=False, default=0)
    last_triggered_at = Column(DateTime(timezone=True), nullable=True)
    last_triggered_price = Column(Float, nullable=True)
    last_triggered_value = Column(Float, nullable=True)
    # Last indicator candle (open time ms) evaluated, prevents double-processing a closed bar.
    last_evaluated_bar = Column(Float, nullable=True)
    last_error = Column(String(255), nullable=True)

    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class SentinelAlertEvent(Base):
    __tablename__ = "sentinel_alert_events"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True, index=True)
    alert_id = Column(Integer, ForeignKey("sentinel_alerts.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    market = Column(String(16), nullable=False)
    symbol = Column(String(32), nullable=False)
    trigger_type = Column(String(32), nullable=False)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    price = Column(Float, nullable=True)
    value = Column(Float, nullable=True)
    channels_delivered = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
