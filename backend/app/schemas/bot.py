from typing import Optional, Any, Dict, List
from pydantic import BaseModel, validator
from datetime import datetime

# Shared properties
class StrategyConfig(BaseModel):
    stop_loss: Optional[float] = 0.0
    take_profit: Optional[float] = None
    trailing_stop: Optional[float] = 0.0
    tsl_activation_pct: Optional[float] = 0.0
    target_spread: Optional[float] = None
    leverage: Optional[int] = 1
    timeframe: str = "1h"
    amount_per_trade: float
    amount_base_per_trade: Optional[float] = None
    vol_threshold: Optional[float] = None
    risk_pct: Optional[float] = 0.0
    sell_order_type: Optional[str] = "limit"
    sl_order_type: Optional[str] = "smart_chase"
    smart_chase_deviation_pct: Optional[float] = 1.0
    use_native_binance_otoco: Optional[bool] = False
    smart_chase_delay_ms: Optional[int] = 1500
    smart_chase_max_attempts: Optional[int] = 15
    min_wall_lifetime: Optional[float] = 3.0
    partial_tp_pct: Optional[float] = 0.0
    partial_tp_trigger_pct: Optional[float] = 0.0
    sl_breakeven_trigger_pct: Optional[float] = 0.0
    sl_breakeven_target_pct: Optional[float] = 0.0
    vpvr_enabled: Optional[bool] = False
    vpvr_tolerance: Optional[float] = 0.2
    
    # --- Cascading Multi-TF BB ---
    break_percentage: Optional[float] = 0.5
    cascading_tp_mode: Optional[str] = "dynamic"
    band_tolerance: Optional[float] = 0.1
    bb_length: Optional[int] = 20
    bb_std: Optional[float] = 2.0
    
    # --- ATR Dynamic Stop-Loss ---
    atr_sl_enabled: Optional[bool] = False
    atr_period: Optional[int] = 14
    atr_multiplier: Optional[float] = 2.0

    # --- NEW: Futures Config ---
    trading_mode: Optional[str] = "spot"
    strategy_mode: Optional[str] = "long"
    margin_mode: Optional[str] = "isolated"
    position_direction: Optional[str] = "auto"
    reduce_only: Optional[bool] = True
    liquidation_safety_pct: Optional[float] = 5.0

    # --- Liquidation & Micro-Scalp Config ---
    enable_wall_trigger: Optional[bool] = False
    max_wall_distance_pct: Optional[float] = 1.0
    enable_liq_trigger: Optional[bool] = False
    liq_threshold: Optional[float] = 50000.0
    liq_target_side: Optional[str] = "auto"
    enable_micro_scalp: Optional[bool] = False
    micro_scalp_profit_ticks: Optional[int] = 2
    micro_scalp_min_wall: Optional[float] = 100000.0
    
    # --- Proxy Orderbook Routing (Lead-Lag) ---
    enable_proxy_wall: Optional[bool] = False
    proxy_exchange: Optional[str] = None
    proxy_symbol: Optional[str] = None
    
    # --- WallHunter Smart Logic ---
    enable_oib_filter: Optional[bool] = False
    min_oib_threshold: Optional[float] = 0.4
    enable_dynamic_atr_scalp: Optional[bool] = False
    micro_scalp_atr_multiplier: Optional[float] = 0.5
    trading_session: Optional[str] = "None"
    trading_sessions: Optional[list[str]] = ["None"]

    # --- Advanced Liquidation (Smart HFT) ---
    enable_liq_cascade: Optional[bool] = False
    liq_cascade_window: Optional[int] = 5
    enable_dynamic_liq: Optional[bool] = False
    dynamic_liq_multiplier: Optional[float] = 1.0
    enable_ob_imbalance: Optional[bool] = False
    ob_imbalance_ratio: Optional[float] = 1.5
    
    # --- BTC Liquidation Follower ---
    follow_btc_liq: Optional[bool] = False
    btc_liq_threshold: Optional[float] = 500000.0

    # --- CVD Absorption Confirmation ---
    enable_absorption: Optional[bool] = False
    absorption_threshold: Optional[float] = 50000.0
    absorption_window: Optional[float] = 10.0

    # --- BTC Correlation Filter ---
    enable_btc_correlation: Optional[bool] = False
    btc_correlation_threshold: Optional[float] = 0.7
    btc_time_window: Optional[int] = 15
    btc_min_move_pct: Optional[float] = 0.1

    # --- Iceberg & Hidden Wall Trigger ---
    enable_iceberg_trigger: Optional[bool] = False
    iceberg_time_window_secs: Optional[int] = 10
    iceberg_min_absorbed_vol: Optional[float] = 100000.0

    # --- Entry Settings ---
    entry_order_timeout: Optional[float] = 30.0

    # --- Account Risk Limits (Auto-Stop) ---
    enable_breakeven_stop: Optional[bool] = False
    breakeven_type: Optional[str] = "pct"
    breakeven_activation_pct: Optional[float] = 0.0
    breakeven_fee_buffer_pct: Optional[float] = 0.0
    enable_trailing_breakeven: Optional[bool] = False
    trailing_breakeven_mode: Optional[str] = "auto"
    trailing_breakeven_type: Optional[str] = "pct"
    trailing_breakeven_distance: Optional[float] = 0.0
    enable_breakeven_cooldown: Optional[bool] = False
    breakeven_cooldown_mins: Optional[int] = 15
    enable_global_tp: Optional[bool] = False
    global_tp_target: Optional[float] = 0.0
    global_tp_type: Optional[str] = "daily"
    global_tp_close_mode: Optional[str] = "hard"
    global_tp_action: Optional[str] = "stop_bot"
    enable_trailing_global_tp: Optional[bool] = False
    trailing_global_tp_mode: Optional[str] = "auto"
    trailing_global_tp_type: Optional[str] = "pct"
    trailing_global_tp_distance: Optional[float] = 0.0

    # --- Buy Order Type Logic ---
    buy_order_type: Optional[str] = "limit"
    limit_buffer: Optional[float] = 1.0

    # --- Adaptive Trend Filter ---
    enable_trend_filter: Optional[bool] = False
    trend_filter_mode: Optional[str] = "fixed"
    trend_filter_lookback: Optional[int] = 200
    trend_filter_threshold: Optional[str] = "Strong"
    trend_filter_dev: Optional[float] = 2.0
    enable_trend_volume: Optional[bool] = False
    trend_volume_multiplier: Optional[float] = 1.5

    # --- Dual Engine Command Center ---
    enable_dual_engine: Optional[bool] = False
    dual_engine_mode: Optional[str] = "Classic"
    dual_engine_confluence_mode: Optional[bool] = False
    dual_engine_min_confluence: Optional[int] = 3
    dual_engine_ema_filter: Optional[bool] = False
    dual_engine_triple_ema_filter: Optional[bool] = False
    dual_engine_rsi_filter: Optional[bool] = False
    dual_engine_candle_filter: Optional[bool] = False
    dual_engine_macd_filter: Optional[bool] = False
    dual_engine_squeeze_filter: Optional[bool] = False
    dual_engine_adx_filter: Optional[bool] = False
    dual_engine_vol_filter: Optional[bool] = False
    dual_engine_ema_length: Optional[int] = 100
    dual_engine_ema_fast: Optional[int] = 10
    dual_engine_ema_med: Optional[int] = 15
    dual_engine_ema_slow: Optional[int] = 27
    dual_engine_rsi_length: Optional[int] = 14
    dual_engine_rsi_ob: Optional[int] = 70
    dual_engine_rsi_os: Optional[int] = 30
    dual_engine_macd_fast: Optional[int] = 12
    dual_engine_macd_slow: Optional[int] = 26
    dual_engine_macd_signal: Optional[int] = 9
    dual_engine_squeeze_length: Optional[int] = 20
    dual_engine_squeeze_bb_mult: Optional[float] = 2.0
    dual_engine_squeeze_kc_mult: Optional[float] = 1.5
    dual_engine_adx_length: Optional[int] = 14
    dual_engine_adx_threshold: Optional[int] = 25
    dual_engine_vol_length: Optional[int] = 20
    dual_engine_vol_multiplier: Optional[float] = 1.5
    dual_engine_timeframe: Optional[str] = "1m"

    # --- UT Bot Alerts ---
    enable_ut_trend_filter: Optional[bool] = False
    enable_ut_entry_trigger: Optional[bool] = False
    enable_ut_trend_unlock_mode: Optional[bool] = False
    enable_ut_trailing_sl: Optional[bool] = False
    ut_bot_sensitivity: Optional[float] = 1.0
    ut_bot_atr_period: Optional[int] = 10
    ut_bot_use_heikin_ashi: Optional[bool] = False
    ut_bot_timeframe: Optional[str] = "5m"
    ut_bot_candle_close: Optional[bool] = False
    ut_bot_validation_secs: Optional[int] = 0
    ut_bot_retest_snipe: Optional[bool] = False

    # --- NEW: Modular Supertrend ---
    enable_supertrend_trend_filter: Optional[bool] = False
    enable_supertrend_entry_trigger: Optional[bool] = False
    enable_supertrend_trend_unlock_mode: Optional[bool] = False
    enable_supertrend_trailing_sl: Optional[bool] = False
    enable_supertrend_exit: Optional[bool] = False
    supertrend_exit_timeout: Optional[int] = 5
    supertrend_period: Optional[int] = 10
    supertrend_multiplier: Optional[float] = 3.0
    supertrend_timeframe: Optional[str] = "5m"
    supertrend_candle_close: Optional[bool] = False

    # --- Smart Support & Resistance (Wick SR) ---
    enable_wick_sr: Optional[bool] = False
    wick_sr_modes: Optional[List[str]] = ["bounce"]
    wick_sr_timeframe: Optional[str] = "15m"
    wick_sr_sweep_threshold: Optional[int] = 3
    wick_sr_lookback: Optional[int] = 300
    wick_sr_min_touches: Optional[int] = 25
    wick_sr_atr_period: Optional[int] = 14
    wick_sr_atr_multiplier: Optional[float] = 0.5
    enable_wick_sr_oib: Optional[bool] = False
    enable_dynamic_wick_tp: Optional[bool] = False
    dynamic_tp_frontrun_pct: Optional[float] = 0.0

    # --- Auto Trading Zone & Breakout/Breakdown Strategy ---
    enable_trading_zone: Optional[bool] = False
    trading_zone_timeframe: Optional[str] = "15m"
    trading_zone_lookback: Optional[int] = 80
    trading_zone_sensitivity: Optional[str] = "balanced"
    trading_zone_atr_multiplier: Optional[float] = 0.45
    trading_zone_min_confidence: Optional[int] = 62
    trading_zone_enable_fakeout: Optional[bool] = True
    trading_zone_confirm_on_close: Optional[bool] = True
    trading_zone_use_live_force: Optional[bool] = True
    trading_zone_early_ignition: Optional[bool] = False
    trading_zone_use_sl_clusters: Optional[bool] = True
    trading_zone_anti_stop_hunt_sl: Optional[bool] = True
    trading_zone_footprint_confirm: Optional[bool] = True
    trading_zone_spike_veto: Optional[bool] = True
    trading_zone_spike_veto_threshold: Optional[int] = 72
    
    # --- Auto-Fibo Extensions TP ---
    enable_auto_fibo_tp: Optional[bool] = True
    auto_fibo_target_level: Optional[float] = 0.236
    auto_fibo_timeframe: Optional[str] = "5m"
    auto_fibo_lookback: Optional[int] = 50

    # --- God Mode ML Trigger ---
    enable_god_mode_entry_trigger: Optional[bool] = False
    god_mode_long_threshold: Optional[int] = 80
    god_mode_short_threshold: Optional[int] = -80

    # --- AI Model Execution ---
    ai_model_id: Optional[str] = None
    enable_ml_filter: Optional[bool] = False
    ml_execution_mode: Optional[str] = "basic"
    ml_bullish_threshold: Optional[float] = 0.5
    ml_bearish_threshold: Optional[float] = 0.5

    # --- TA Snapshot ---
    enable_ta_snapshot: Optional[bool] = False
    ta_snapshot_timeframe: Optional[str] = "15m"

    @validator('stop_loss')
    def validate_stop_loss(cls, v):
        if v is not None and (v < 0 or v > 100):
            raise ValueError('stop_loss must be between 0 and 100')
        return v

    @validator('take_profit')
    def validate_take_profit(cls, v):
        if v is not None and v <= 0:
            raise ValueError('take_profit must be greater than 0')
        return v
    
    @validator('leverage')
    def validate_leverage(cls, v):
        if v is not None and (v < 1 or v > 125):
             raise ValueError('leverage must be between 1 and 125')
        return v

    @validator('amount_per_trade')
    def validate_amount_per_trade(cls, v):
        if v <= 0:
            raise ValueError('amount_per_trade must be greater than 0')
        return v

class BotBase(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    exchange: Optional[str] = "binance"
    market: Optional[str] = "BTC/USDT"
    strategy: Optional[str] = None
    timeframe: Optional[str] = "1h"
    status: Optional[str] = "inactive"
    config: Optional[StrategyConfig] = None
    
    trade_value: Optional[float] = 100.0
    trade_unit: Optional[str] = "QUOTE"
    api_key_id: Optional[str] = None
    is_paper_trading: Optional[bool] = True 

class BotCreate(BotBase):
    name: str
    exchange: str
    market: str
    config: StrategyConfig 

class BotUpdate(BotBase):
    pass

class BotInDBBase(BotBase):
    id: int
    owner_id: int
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    config: Optional[Dict[str, Any]] = None 
    
    class Config:
        from_attributes = True

class Bot(BotInDBBase):
    pnl: Optional[float] = 0.0
    pnl_percent: Optional[float] = 0.0
    win_rate: Optional[float] = 0.0
    equity_history: List[float] = []
