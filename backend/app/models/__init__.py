from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, Float, DateTime, UniqueConstraint, Index
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.sql import func
from app.db.base_class import Base

# 1. User Model
class User(Base):
    __tablename__ = "users"
    __table_args__ = {'extend_existing': True}

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True)
    full_name = Column(String)
    hashed_password = Column(String, nullable=True)
    google_sub = Column(String, unique=True, index=True, nullable=True)
    auth_provider = Column(String, default="local", nullable=False)  # "local" | "google" | "both"
    is_active = Column(Boolean, default=True)
    
    # New Fields
    is_pro = Column(Boolean, default=False)
    plan_tier = Column(String, default="free") # free, pro, enterprise
    is_superuser = Column(Boolean, default=False) # এডমিন অ্যাক্সেসের জন্য এটি জরুরি
    is_email_verified = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    # Financials
    balance = Column(Float, default=25000.0)

    # Security
    allowed_ips = Column(JSON, default=[])
    is_ip_whitelist_enabled = Column(Boolean, default=False)
    totp_secret_encrypted = Column(String, nullable=True)
    is_2fa_enabled = Column(Boolean, default=False)
    
    # Profile
    avatar_url = Column(String, nullable=True)
    timezone = Column(String(64), default="UTC", nullable=False, server_default="UTC")
    currency = Column(String(16), default="USD", nullable=False, server_default="USD")

    # Relationships
    api_keys = relationship("ApiKey", back_populates="owner")
    bots = relationship("Bot", back_populates="owner")
    portfolio_snapshots = relationship("PortfolioSnapshot", back_populates="owner")
    indicators = relationship("UserIndicator", back_populates="owner")
    arbitrage_bots = relationship("ArbitrageBot", back_populates="owner")
    
    # 👇 এই লাইনটি মিসিং ছিল, এটি যোগ করা হয়েছে:
    education_progress = relationship("UserEducationProgress", back_populates="user")
    grid_bots = relationship("GridBot", back_populates="owner")
    lead_lag_bots = relationship("LeadLagBot", back_populates="owner")
    custom_models = relationship("CustomMLModel", back_populates="user")

# 2. API Keys Model
class ApiKey(Base):
    __tablename__ = "api_keys"
    __table_args__ = {'extend_existing': True}

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String) # ✅ Added name field
    exchange = Column(String)
    api_key = Column(String)
    secret_key = Column(String)
    passphrase = Column(String, nullable=True)
    is_enabled = Column(Boolean, default=True)
    user_id = Column(Integer, ForeignKey("users.id"))

    owner = relationship("User", back_populates="api_keys")

# 3. Strategy Templates Model
class StrategyTemplate(Base):
    __tablename__ = "strategy_templates"
    __table_args__ = {'extend_existing': True}

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True)
    description = Column(String)
    strategy_type = Column(String) 
    tags = Column(JSON)
    params = Column(JSON)

# 4. Market Data Model
class MarketData(Base):
    __tablename__ = "market_data"
    
    exchange = Column(String, primary_key=True)
    symbol = Column(String, primary_key=True)
    timeframe = Column(String, primary_key=True)
    timestamp = Column(DateTime, primary_key=True)
    
    open = Column(Float)
    high = Column(Float)
    low = Column(Float)
    close = Column(Float)
    volume = Column(Float)

    __table_args__ = (
        Index('idx_market_data_lookup', 'symbol', 'timeframe', 'timestamp'),
        {'extend_existing': True}
    )

# 👇 Imports (Education মডেলগুলোও ইম্পোর্ট করতে হবে)
from .bot import Bot
from .backtest import Backtest
from .portfolio import PortfolioSnapshot
from .indicator import UserIndicator
from .sentiment_history import SentimentHistory
from .trade import Trade
from .education import EducationResource, UserEducationProgress
from .arbitrage import ArbitrageBot
from .notification import NotificationSettings
from .grid import GridBot
from .whale_alert import WhaleAlert
from .prediction_log import PredictionLog
from .analysis import AnalysisSignal
from .sentiment import SentimentPoll
from .options_activity import OptionTrade, OptionSentiment
from .analyst_rating import AnalystRating
from .research_report import ResearchReport
from .lead_lag import LeadLagBot, LeadLagTradeLog
from .orderbook_snapshot import OrderBookSnapshot
from .ml_model import CustomMLModel, ModelVersion, ModelStatus
from .model_training import ModelTrainingJob, TrainingStatus
from .training_preset import TrainingPreset
from .manual_trade_monitor import ManualTradeMonitor
from .sentinel import SentinelWatchlist, SentinelWatchlistItem, SentinelAlert, SentinelAlertEvent
from .trader_task import TraderTask
from .quant_ai import QuantAISession, QuantAIMessage
