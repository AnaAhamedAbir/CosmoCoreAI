from pydantic import BaseModel, EmailStr
from typing import Optional, Dict, Any, List
from datetime import datetime

# --- User Schemas ---
class UserCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str

class UserResponse(BaseModel):
    id: int
    email: EmailStr
    full_name: Optional[str] = None
    is_active: bool
    is_pro: bool
    plan_tier: str = "free"
    is_superuser: bool = False
    is_email_verified: bool = False
    is_2fa_enabled: bool = False
    auth_provider: str = "local"
    email_verification_required: bool = False
    created_at: Optional[datetime] = None
    allowed_ips: Optional[List[str]] = []
    is_ip_whitelist_enabled: Optional[bool] = False
    avatar_url: Optional[str] = None
    timezone: str = "UTC"
    currency: str = "USD"

    class Config:
        from_attributes = True

class UserSecurityUpdate(BaseModel):
    allowed_ips: Optional[List[str]] = None
    is_ip_whitelist_enabled: Optional[bool] = None


class UserProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    timezone: Optional[str] = None
    currency: Optional[str] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str


class HeartbeatResponse(BaseModel):
    status: str = "online"
    user_id: int
    ttl_seconds: int


class LogoutRequest(BaseModel):
    access_token: Optional[str] = None


class LogoutResponse(BaseModel):
    status: str = "logged_out"

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


class VerifyEmailRequest(BaseModel):
    email: EmailStr
    code: str


class ResendVerificationRequest(BaseModel):
    email: EmailStr


class TwoFactorSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str


class TwoFactorVerifyRequest(BaseModel):
    code: str


class TwoFactorDisableRequest(BaseModel):
    code: str
    password: str = ""


class GoogleAuthRequest(BaseModel):
    code: Optional[str] = None
    credential: Optional[str] = None
    otp_code: Optional[str] = None


class GoogleTwoFactorVerifyRequest(BaseModel):
    challenge_token: str
    otp_code: str

# --- API Key Schemas ---
class ApiKeyCreate(BaseModel):
    exchange: str
    name: str  # User defined label
    api_key: str
    secret_key: str
    passphrase: Optional[str] = None

class ApiKeyResponse(BaseModel):
    id: int
    exchange: str
    name: str  # User defined label
    api_key: str
    is_enabled: bool
    
    class Config:
        from_attributes = True

# --- Backtest & Strategy Schemas ---
class BacktestRequest(BaseModel):
    symbol: str
    timeframe: str
    secondary_timeframe: Optional[str] = None
    strategy: str
    initial_cash: float = 10000.0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, Any] = {}
    custom_data_file: Optional[str] = None
    commission: float = 0.001
    slippage: float = 0.0
    leverage: float = 1.0
    stop_loss: Optional[float] = 0.0
    take_profit: Optional[float] = 0.0
    trailing_stop: Optional[float] = 0.0
    indicator_id: Optional[int] = None
    position_sizing: str = "percent"
    position_size_value: float = 90.0
    direction: str = "both"

class BatchBacktestRequest(BaseModel):
    symbol: str
    timeframe: str
    initial_cash: float = 10000.0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    commission: float = 0.001
    slippage: float = 0.0
    strategies: Optional[List[str]] = None 
    custom_data_file: Optional[str] = None

class GenerateStrategyRequest(BaseModel):
    prompt: str

class OptimizationParam(BaseModel):
    start: float
    end: float
    step: float

class OptimizationRequest(BaseModel):
    symbol: str
    timeframe: str
    strategy: str
    initial_cash: float = 10000.0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, OptimizationParam]
    method: str = "grid"
    population_size: int = 50
    generations: int = 10
    commission: float = 0.001
    slippage: float = 0.0
    leverage: float = 1.0
    opt_target: str = "profit"
    min_trades: int = 5
    custom_data_file: Optional[str] = None
    stop_loss: Optional[float] = 0.0
    take_profit: Optional[float] = 0.0
    trailing_stop: Optional[float] = 0.0
    position_sizing: str = "percent"
    position_size_value: float = 90.0
    direction: str = "both"

class WalkForwardRequest(BaseModel):
    symbol: str
    timeframe: str
    strategy: str
    initial_cash: float = 10000.0
    params: Dict[str, Any]
    start_date: str
    end_date: str
    train_window_days: int = 90
    test_window_days: int = 30
    method: str = "grid"
    population_size: int = 20
    generations: int = 5
    commission: float = 0.001
    slippage: float = 0.0
    leverage: float = 1.0
    opt_target: str = "profit"
    min_trades: int = 5
    custom_data_file: Optional[str] = None
    stop_loss: Optional[float] = 0.0
    take_profit: Optional[float] = 0.0
    trailing_stop: Optional[float] = 0.0
    position_sizing: str = "percent"
    position_size_value: float = 90.0
    direction: str = "both"

class DownloadRequest(BaseModel):
    exchange: str
    symbol: str
    start_date: str
    end_date: Optional[str] = None
    timeframe: Optional[str] = "1h"

class ConversionRequest(BaseModel):
    filename: str
    timeframe: str = "1min"

# --- Bot & Indicator Schemas ---
from .bot import Bot, BotCreate, BotUpdate
from .indicator import *
from .model_training import TrainingJobCreate, TrainingJobResponse, StartL2CollectorRequest, StartHybridCollectorRequest, StartForexCollectorRequest

# 👇 This is the new line
from .education import *
from .ml_model import *
