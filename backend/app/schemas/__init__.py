from pydantic import BaseModel, EmailStr, Field, model_validator
from typing import Optional, Dict, Any, List, Literal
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
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, Any] = {}
    custom_data_file: Optional[str] = None
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    stop_loss: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    take_profit: Optional[float] = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    indicator_id: Optional[int] = None
    position_sizing: Literal["percent", "fixed_usd", "risk_percent"] = "percent"
    position_size_value: float = Field(90.0, gt=0, le=1e12)
    direction: Literal["both", "long", "short"] = "both"

class BatchBacktestRequest(BaseModel):
    symbol: str
    timeframe: str
    secondary_timeframe: Optional[str] = None
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    stop_loss: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    take_profit: Optional[float] = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    position_sizing: Literal["percent", "fixed_usd", "risk_percent"] = "percent"
    position_size_value: float = Field(90.0, gt=0, le=1e12)
    direction: Literal["both", "long", "short"] = "both"
    strategies: Optional[List[str]] = None 
    custom_data_file: Optional[str] = None

class GenerateStrategyRequest(BaseModel):
    prompt: str

class OptimizationParam(BaseModel):
    start: float
    end: float
    step: float = Field(..., gt=0)

    @model_validator(mode="after")
    def _validate_range(self):
        if self.end < self.start:
            raise ValueError("Optimization parameter 'end' must be >= 'start'")
        return self

class OptimizationRequest(BaseModel):
    symbol: str
    timeframe: str
    strategy: str
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    params: Dict[str, OptimizationParam]
    method: str = "grid"
    population_size: int = Field(50, ge=4, le=200)
    generations: int = Field(10, ge=1, le=50)
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    opt_target: str = "profit"
    min_trades: int = Field(5, ge=0, le=10000)
    custom_data_file: Optional[str] = None
    stop_loss: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    take_profit: Optional[float] = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    position_sizing: Literal["percent", "fixed_usd", "risk_percent"] = "percent"
    position_size_value: float = Field(90.0, gt=0, le=1e12)
    direction: Literal["both", "long", "short"] = "both"

class WalkForwardRequest(BaseModel):
    symbol: str
    timeframe: str
    strategy: str
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    params: Dict[str, Any]
    start_date: str
    end_date: str
    train_window_days: int = Field(90, ge=1, le=3650)
    test_window_days: int = Field(30, ge=1, le=3650)
    method: str = "grid"
    population_size: int = Field(20, ge=4, le=200)
    generations: int = Field(5, ge=1, le=50)
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    opt_target: str = "profit"
    min_trades: int = Field(5, ge=0, le=10000)
    custom_data_file: Optional[str] = None
    stop_loss: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    take_profit: Optional[float] = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    position_sizing: Literal["percent", "fixed_usd", "risk_percent"] = "percent"
    position_size_value: float = Field(90.0, gt=0, le=1e12)
    direction: Literal["both", "long", "short"] = "both"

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
