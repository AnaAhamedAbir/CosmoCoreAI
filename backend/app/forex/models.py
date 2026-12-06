from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String
from sqlalchemy.sql import func

from app.db.base_class import Base


class ForexBrokerAccount(Base):
    """Per-user AES-256 encrypted Forex broker credentials (Exness Trader API / OANDA v20)."""
    __tablename__ = "forex_broker_accounts"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    broker = Column(String, nullable=False, index=True)  # "exness" | "oanda"
    environment = Column(String, default="demo")         # "demo" | "live"
    account_id = Column(String, nullable=False)
    api_key_encrypted = Column(String, nullable=False)
    secret_or_private_key_encrypted = Column(String, nullable=True)  # Exness Ed25519 private key
    base_url = Column(String, nullable=True)             # Optional custom host override
    is_default = Column(Boolean, default=False)
    is_active = Column(Boolean, default=True)
    last_status = Column(String, default="connected")
    last_error = Column(String, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())


class ForexBot(Base):
    __tablename__ = "forex_bots"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    broker = Column(String, default="exness")            # "exness" | "oanda"
    broker_account_id = Column(Integer, ForeignKey("forex_broker_accounts.id"), nullable=True, index=True)
    name = Column(String, index=True)
    pair = Column(String, index=True)                    # e.g., "EUR/USD"
    timeframe = Column(String, default="15m")
    strategy = Column(String)                            # e.g., "SMC OrderBlock FX"
    lot_size = Column(Float, default=0.01)
    leverage = Column(Integer, default=100)
    max_drawdown_percent = Column(Float, default=5.0)
    use_news_filter = Column(Boolean, default=True)
    max_spread_pips = Column(Float, default=2.5)
    default_take_profit = Column(Float, default=40.0)
    default_stop_loss = Column(Float, default=20.0)
    is_paper_trading = Column(Boolean, default=True)
    config = Column(JSON, default=dict)

    status = Column(String, default="active")            # active, stopped, paused
    total_pips = Column(Float, default=0.0)
    total_pnl = Column(Float, default=0.0)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())


class ForexTrade(Base):
    __tablename__ = "forex_trades"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    bot_id = Column(Integer, nullable=True, index=True)  # NULL for manual terminal trades
    broker = Column(String, default="exness")
    broker_account_id = Column(Integer, nullable=True, index=True)
    external_order_id = Column(String, nullable=True, index=True)
    external_position_id = Column(String, nullable=True, index=True)

    pair = Column(String, index=True)
    side = Column(String)                                # BUY, SELL
    lot_size = Column(Float)
    entry_price = Column(Float)
    exit_price = Column(Float, nullable=True)
    take_profit = Column(Float, nullable=True)
    stop_loss = Column(Float, nullable=True)
    pips_gained = Column(Float, default=0.0)
    pnl = Column(Float, default=0.0)
    swap_fee = Column(Float, default=0.0)
    commission = Column(Float, default=0.0)
    is_paper = Column(Boolean, default=True)
    status = Column(String, default="OPEN")              # OPEN, CLOSED, CANCELLED
    comment = Column(String, nullable=True)

    opened_at = Column(DateTime(timezone=True), server_default=func.now())
    closed_at = Column(DateTime(timezone=True), nullable=True)
