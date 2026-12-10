from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ------------------------------------------------------------------
# Broker Vault Schemas
# ------------------------------------------------------------------
class ForexBrokerTestRequest(BaseModel):
    broker: str                           # "exness" | "oanda"
    environment: str = "demo"             # "demo" | "live"
    account_id: str
    api_key: str
    private_key: Optional[str] = None     # Required for Exness Ed25519
    base_url: Optional[str] = None


class ForexBrokerCreateRequest(ForexBrokerTestRequest):
    name: str
    is_default: bool = True


class ForexBrokerResponse(BaseModel):
    id: int
    name: str
    broker: str
    environment: str
    account_id: str
    masked_api_key: str
    base_url: Optional[str] = None
    is_default: bool
    is_active: bool
    last_status: str
    last_error: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ------------------------------------------------------------------
# Bot Schemas
# ------------------------------------------------------------------
class ForexBotBase(BaseModel):
    name: str
    pair: str
    strategy: str
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    timeframe: str = "15m"
    lot_size: float = 0.01
    leverage: int = 100
    max_drawdown_percent: float = 5.0
    use_news_filter: bool = True
    max_spread_pips: float = 2.5
    default_take_profit: float = 40.0
    default_stop_loss: float = 20.0
    is_paper_trading: bool = True
    config: Optional[Dict[str, Any]] = Field(default_factory=dict)


class ForexBotCreate(ForexBotBase):
    pass


class ForexBotResponse(ForexBotBase):
    id: int
    status: str
    total_pips: float
    total_pnl: float
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class ForexBotStatusUpdate(BaseModel):
    status: str  # "active" | "stopped" | "paused"


class ForexBotSettingsUpdate(BaseModel):
    lot_size: Optional[float] = None
    max_drawdown_percent: Optional[float] = None
    default_take_profit: Optional[float] = None
    default_stop_loss: Optional[float] = None
    max_spread_pips: Optional[float] = None
    use_news_filter: Optional[bool] = None
    is_paper_trading: Optional[bool] = None
    broker_account_id: Optional[int] = None
    config: Optional[Dict[str, Any]] = None


# ------------------------------------------------------------------
# Terminal Manual Execution Schemas
# ------------------------------------------------------------------
class ForexOrderRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    symbol: str
    side: str                              # "buy" | "sell"
    order_type: str = "market"             # "market" | "limit" | "stop"
    lot_size: float = 0.01
    price: Optional[float] = None          # Required for limit/stop
    stop_loss_pips: Optional[float] = None
    take_profit_pips: Optional[float] = None
    stop_loss_price: Optional[float] = None
    take_profit_price: Optional[float] = None
    max_spread_pips: float = 4.0
    use_news_filter: bool = False
    use_hmr_guard: bool = True
    is_paper_trading: bool = True
    comment: Optional[str] = None


class ForexClosePositionRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    position_id: str
    trade_id: Optional[int] = None
    lot_size: Optional[float] = None
    is_paper_trading: bool = True


class ForexModifySltpRequest(BaseModel):
    broker: str = "exness"
    broker_account_id: Optional[int] = None
    position_id: str
    order_id: Optional[str] = None
    trade_id: Optional[int] = None
    symbol: Optional[str] = None
    stop_loss_price: Optional[float] = None
    take_profit_price: Optional[float] = None
    is_paper_trading: bool = True


class ForexTradeResponse(BaseModel):
    id: int
    bot_id: Optional[int] = None
    broker: str
    external_order_id: Optional[str] = None
    external_position_id: Optional[str] = None
    pair: str
    side: str
    lot_size: float
    entry_price: float
    exit_price: Optional[float] = None
    take_profit: Optional[float] = None
    stop_loss: Optional[float] = None
    pips_gained: float
    pnl: float
    swap_fee: float
    commission: float
    is_paper: bool
    status: str
    comment: Optional[str] = None
    opened_at: datetime
    closed_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class DashboardMetricsResponse(BaseModel):
    floating_pnl: float
    floating_pips: float
    margin_level_percent: float
    free_margin: float
    balance: float = 0.0
    equity: float = 0.0
    daily_swap_fees: float
    active_bots_count: int
    total_bots_count: int
    connected_brokers_count: int = 0
    active_broker: Optional[str] = None
    is_simulated: bool = True


# ------------------------------------------------------------------
# Quantitative Tick-Footprint Schemas (ATAS / Quantower L1 Standard)
# ------------------------------------------------------------------
class ForexFootprintLevelSchema(BaseModel):
    price: float
    bid: int
    ask: int
    total: int
    delta: int
    imbalance: Optional[str] = None
    is_poc: bool = False


class ForexFootprintBarSchema(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    poc: float
    vah: float
    val: float
    buy_ticks: int
    sell_ticks: int
    total_ticks: int
    delta: int
    delta_pct: float
    cvd: int
    max_delta: int
    min_delta: int
    spread_peak: float
    unfinished_high: bool
    unfinished_low: bool
    absorption: Optional[str] = None
    divergence: Optional[str] = None
    stacked_count: int
    source: str
    levels: List[ForexFootprintLevelSchema]


class ForexStackedZoneSchema(BaseModel):
    bar_time: int
    side: str
    low_price: float
    high_price: float
    count: int


class ForexNakedPocSchema(BaseModel):
    bar_time: int
    price: float
    total_ticks: int
    side: str


class ForexSessionProfileLevelSchema(BaseModel):
    price: float
    bid: int
    ask: int
    total: int
    delta: int


class ForexFootprintSummarySchema(BaseModel):
    net_cvd: int
    last_bar_delta: int
    total_ticks: int
    buy_pressure_pct: float
    session_poc: float
    session_vah: float
    session_val: float
    stacked_imbalance_count: int
    absorption_count: int
    divergence_count: int = 0
    naked_poc_count: int = 0
    tick_velocity_per_min: float
    bias: str


class ForexFootprintResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    row_size: float
    decimals: int
    is_simulated: bool
    data_source: str
    bars: List[ForexFootprintBarSchema]
    stacked_zones: List[ForexStackedZoneSchema]
    naked_pocs: List[ForexNakedPocSchema] = Field(default_factory=list)
    session_profile: List[ForexSessionProfileLevelSchema]
    summary: ForexFootprintSummarySchema


# ------------------------------------------------------------------
# Modular Quant: Institutional Multi-Session VWAP & Liquidity Sweep
# ------------------------------------------------------------------
class ForexSessionVwapPointSchema(BaseModel):
    time: int
    session: str
    anchor_id: str
    is_reset: bool
    vwap: float
    upper_1: float
    lower_1: float
    upper_2: float
    lower_2: float
    std: float
    z_score: float


class ForexSessionBoxSchema(BaseModel):
    id: str
    day: str
    session: str
    label: str
    start_time: int
    end_time: int
    high: float
    low: float
    open: float
    close: float
    range_pips: float
    tick_volume: int


class ForexInitialBalanceBoxSchema(BaseModel):
    id: str
    day: str
    session: str
    label: str
    start_time: int
    ib_end_time: int
    session_end_time: int
    ib_high: float
    ib_low: float
    ib_mid: float
    ext_up_15: float
    ext_dn_15: float
    ext_up_20: float
    ext_dn_20: float
    range_pips: float
    status: str


class ForexLiquidityRailSchema(BaseModel):
    id: str
    label: str
    session: str
    side: str
    price: float
    start_time: int
    end_time: int
    status: str
    swept_time: Optional[int] = None
    reclaimed: bool = False


class ForexSessionVwapSummarySchema(BaseModel):
    current_session: str
    current_vwap: float
    upper_1: float
    lower_1: float
    upper_2: float
    lower_2: float
    price_vs_vwap_pips: float
    z_score: float
    zone_label: str
    active_ib_status: str
    active_ib_high: float
    active_ib_low: float
    untapped_rails_count: int
    swept_rails_count: int
    nearest_above_label: Optional[str] = None
    nearest_above_price: Optional[float] = None
    nearest_below_label: Optional[str] = None
    nearest_below_price: Optional[float] = None
    sessions_analyzed: int
    asia_high_sweep_pct: float
    asia_low_sweep_pct: float
    sweep_reversal_pct: float


class ForexSessionVwapResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    anchor_mode: str
    decimals: int
    pip_size: float
    is_simulated: bool
    points: List[ForexSessionVwapPointSchema]
    session_boxes: List[ForexSessionBoxSchema]
    ib_boxes: List[ForexInitialBalanceBoxSchema]
    liquidity_rails: List[ForexLiquidityRailSchema]
    summary: ForexSessionVwapSummarySchema


# ------------------------------------------------------------------
# Modular Quant: Exness HMR, Macro News Shock & Rollover/Swap Overlay
# ------------------------------------------------------------------
class ForexHmrZoneOverlaySchema(BaseModel):
    id: str
    event_type: str
    leverage: str
    start_time: int
    end_time: int
    status: str
    minutes_until: int
    label: str


class ForexNewsMarkerOverlaySchema(BaseModel):
    id: str
    title: str
    currency: str
    impact: str
    time: int
    forecast: str
    previous: str
    status: str
    minutes_until: int
    expected_shock_pips: float
    realized_shock_pips: Optional[float] = None


class ForexRolloverMarkerOverlaySchema(BaseModel):
    id: str
    start_time: int
    end_time: int
    is_triple_swap: bool
    label: str


class ForexExecutionOverlaySummarySchema(BaseModel):
    risk_level: str
    active_hmr_leverage: Optional[str] = None
    next_hmr_in_min: Optional[int] = None
    next_hmr_leverage: Optional[str] = None
    next_high_news_title: Optional[str] = None
    next_high_news_currency: Optional[str] = None
    next_high_news_in_min: Optional[int] = None
    expected_news_shock_pips: float
    is_rollover_active: bool
    is_triple_swap_today: bool
    swap_long_points: float
    swap_short_points: float
    swap_long_usd_per_lot: float
    swap_short_usd_per_lot: float
    live_spread_pips: Optional[float] = None
    hmr_count: int
    news_count: int


class ForexExecutionOverlayResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    is_simulated: bool
    hmr_zones: List[ForexHmrZoneOverlaySchema]
    news_markers: List[ForexNewsMarkerOverlaySchema]
    rollover_markers: List[ForexRolloverMarkerOverlaySchema]
    summary: ForexExecutionOverlaySummarySchema


# ------------------------------------------------------------------
# Modular Quant: Volatility Regime, Yang-Zhang Expected Move Cone & ADR
# ------------------------------------------------------------------
class ForexRegimeConePointSchema(BaseModel):
    step: int
    time: int
    mid: float
    upper_1: float
    lower_1: float
    upper_2: float
    lower_2: float


class ForexRegimeConeSummarySchema(BaseModel):
    regime: str
    hurst_exponent: float
    variance_ratio: float
    yz_bar_vol_pct: float
    yz_annualized_vol_pct: float
    vol_percentile: float
    vol_regime: str
    expected_move_1s_pips: float
    expected_move_2s_pips: float
    anchor_price: float
    anchor_time: int
    adr_pips: float
    today_range_pips: float
    adr_used_pct: float
    adr_days_sampled: int
    adr_high_target: float
    adr_low_target: float
    today_start_time: int
    recommended_playbook: str


class ForexRegimeConeResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    decimals: int
    pip_size: float
    horizon_bars: int
    is_simulated: bool
    cone_points: List[ForexRegimeConePointSchema]
    summary: ForexRegimeConeSummarySchema


# ==============================================================================
# Modular Quant Engine #4: Spread-Toxicity, VPIN & LP Quote-Skew Schemas
# ==============================================================================
class ForexToxicityBarSchema(BaseModel):
    time: int
    toxicity_score: float
    vpin_pct: float
    spread_zscore: float
    avg_spread_pips: float
    max_spread_pips: float
    quote_skew: float
    ofi_pct: float
    regime: str
    is_live: bool


class ForexLiquidityVacuumZoneSchema(BaseModel):
    start_time: int
    end_time: int
    high_price: float
    low_price: float
    peak_toxicity: float
    peak_spread_zscore: float
    peak_vpin_pct: float
    severity: str
    dominant_flow: str
    label: str


class ForexVpinBucketSchema(BaseModel):
    bucket_index: int
    end_time: int
    buy_ticks: int
    sell_ticks: int
    imbalance_pct: float
    signed_ofi_pct: float
    avg_spread_pips: float


class ForexToxicitySummarySchema(BaseModel):
    toxicity_score: float
    toxicity_regime: str
    vpin_pct: float
    signed_ofi_pct: float
    spread_pips: float
    session_baseline_spread_pips: float
    spread_zscore: float
    session: str
    quote_skew_score: float
    skew_label: str
    bid_lead_pct: float
    ask_lead_pct: float
    widening_bias: str
    live_ticks_sampled: int
    vpin_buckets_completed: int
    vacuum_zones_count: int
    recommended_action: str


class ForexToxicityVpinResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    decimals: int
    pip_size: float
    bucket_size: int
    is_simulated: bool
    data_source: str
    bars: List[ForexToxicityBarSchema]
    vacuum_zones: List[ForexLiquidityVacuumZoneSchema]
    vpin_buckets: List[ForexVpinBucketSchema]
    summary: ForexToxicitySummarySchema


# ==============================================================================
# Modular Quant Engine #5: Hawkes Tick-Intensity & Hidden Iceberg Schemas
# ==============================================================================
class ForexHawkesBarSchema(BaseModel):
    time: int
    hawkes_lambda: float
    burst_ratio: float
    efficiency_ratio: float
    kyle_lambda_ratio: float
    event_type: str
    is_live: bool


class ForexHawkesEventMarkerSchema(BaseModel):
    time: int
    price: float
    event_type: str
    side: str
    burst_ratio: float
    efficiency_ratio: float
    kyle_lambda_ratio: float
    label: str


class ForexHawkesSummarySchema(BaseModel):
    state: str
    hawkes_lambda: float
    baseline_rate: float
    burst_ratio: float
    efficiency_ratio: float
    kyle_lambda_pips_per_tick: float
    kyle_lambda_ratio: float
    directional_bias: str
    active_event: str
    algo_bursts_count: int
    iceberg_walls_count: int
    live_ticks_sampled: int
    recommended_action: str


class ForexHawkesIcebergResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    decimals: int
    pip_size: float
    sensitivity: str
    is_simulated: bool
    data_source: str
    bars: List[ForexHawkesBarSchema]
    markers: List[ForexHawkesEventMarkerSchema]
    summary: ForexHawkesSummarySchema


# ==============================================================================
# Modular Quant Engine #6: Auto SMT Divergence, Synthetic FV & 8-FX Strength
# ==============================================================================
class ForexSmtLineSchema(BaseModel):
    start_time: int
    start_price: float
    end_time: int
    end_price: float
    kind: str
    peer_symbol: str
    peer_action: str
    strength_score: float
    is_recent: bool
    label: str


class ForexSyntheticPointSchema(BaseModel):
    time: int
    value: float


class ForexCurrencyStrengthItemSchema(BaseModel):
    currency: str
    score: float
    delta_bps: float
    pairs_used: int
    status: str
    rank: int


class ForexSyntheticFairValueSchema(BaseModel):
    available: bool
    formula: str
    spot_price: float
    synthetic_price: float
    dislocation_pips: float
    dislocation_bps: float
    signal: str


class ForexCrossPairSmtSummarySchema(BaseModel):
    active_smt: str
    active_smt_strength: float
    smt_count: int
    peer_correlation: float
    lead_lag_status: str
    base_currency: str
    quote_currency: str
    base_strength: float
    quote_strength: float
    pair_strength_spread: float
    strongest_currency: str
    weakest_currency: str
    top_divergence_pair: str
    pairs_sampled: int
    recommended_action: str


class ForexCrossPairSmtResponse(BaseModel):
    broker: str
    symbol: str
    peer_symbol: str
    correlation_sign: int
    timeframe: str
    decimals: int
    pip_size: float
    is_simulated: bool
    smt_lines: List[ForexSmtLineSchema]
    synthetic_series: List[ForexSyntheticPointSchema]
    currency_strength: List[ForexCurrencyStrengthItemSchema]
    synthetic_fv: ForexSyntheticFairValueSchema
    summary: ForexCrossPairSmtSummarySchema


# ==============================================================================
# Modular Quant Engine #7: Bookmap-Style Liquidity Pool & Stop-Hunt Heatmap
# ==============================================================================
class ForexThermalBandSchema(BaseModel):
    price_low: float
    price_high: float
    price_mid: float
    heat_pct: float
    side: str
    tag: str


class ForexLiquidityPoolSchema(BaseModel):
    price: float
    side: str
    source: str
    strength: float
    touches: int
    start_time: int
    status: str
    label: str
    distance_pips: float


class ForexFvgZoneSchema(BaseModel):
    start_time: int
    top_price: float
    bottom_price: float
    mid_price: float
    direction: str
    size_pips: float
    strength: float


class ForexLiquidityHeatmapSummarySchema(BaseModel):
    spot_price: float
    atr_pips: float
    upward_gravity_pct: float
    downward_gravity_pct: float
    magnet_bias: str
    nearest_bsl_price: float
    nearest_bsl_pips: float
    nearest_bsl_heat: float
    nearest_bsl_label: str
    nearest_ssl_price: float
    nearest_ssl_pips: float
    nearest_ssl_heat: float
    nearest_ssl_label: str
    total_pools_count: int
    eqh_eql_count: int
    unmitigated_fvg_count: int
    recommended_action: str


class ForexLiquidityHeatmapResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    decimals: int
    pip_size: float
    is_simulated: bool
    thermal_bands: List[ForexThermalBandSchema]
    pools: List[ForexLiquidityPoolSchema]
    fvgs: List[ForexFvgZoneSchema]
    summary: ForexLiquidityHeatmapSummarySchema


# ------------------------------------------------------------------
# Live Account Execution Overlay (MFE / MAE & Slippage Quant Analyzer — Module #8)
# ------------------------------------------------------------------
class ForexExecutionTradeOverlaySchema(BaseModel):
    trade_id: str
    position_id: str
    symbol: str
    side: str
    status: str
    source: str
    is_paper: bool
    lot_size: float
    entry_time: int
    exit_time: int
    entry_candle_time: int
    exit_candle_time: int
    in_chart_window: bool
    entry_price: float
    exit_price: float
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    mfe_price: float
    mae_price: float
    mfe_time: int
    mae_time: int
    mfe_pips: float
    mae_pips: float
    realized_pips: float
    risk_pips: Optional[float] = None
    mfe_r: Optional[float] = None
    mae_r: Optional[float] = None
    realized_r: Optional[float] = None
    giveback_pips: float
    capture_efficiency_pct: float
    entry_precision_pct: float
    estimated_slippage_pips: float
    pnl_usd: float
    commission_usd: float
    swap_usd: float
    net_pnl_usd: float
    hold_minutes: float
    outcome: str
    excursion_quality: str
    bot_id: Optional[int] = None
    comment: Optional[str] = None


class ForexExecutionAnalyticsSummarySchema(BaseModel):
    total_trades: int
    closed_trades: int
    open_trades: int
    visible_on_chart_trades: int
    wins: int
    losses: int
    breakevens: int
    win_rate_pct: float
    profit_factor: float
    expectancy_pips: float
    expectancy_usd: float
    gross_pnl_usd: float
    net_pnl_usd: float
    avg_mfe_pips: float
    avg_mae_pips: float
    median_mfe_pips: float
    median_mae_pips: float
    edge_ratio: float
    avg_capture_efficiency_pct: float
    avg_giveback_pips: float
    avg_entry_precision_pct: float
    avg_hold_minutes: float
    avg_slippage_pips: float
    max_adverse_slippage_pips: float
    total_commission_usd: float
    total_swap_usd: float
    total_cost_drag_usd: float
    estimated_slippage_cost_usd: float
    cost_drag_pct_of_gross: float
    current_losing_streak: int
    max_consecutive_losses: int
    optimal_sl_pips: Optional[float] = None
    optimal_tp_pips: Optional[float] = None
    optimal_rr_ratio: Optional[float] = None
    avg_actual_sl_pips: Optional[float] = None
    avg_actual_tp_pips: Optional[float] = None
    execution_grade: str
    sl_insight: str
    tp_insight: str
    slippage_insight: str
    data_source: str


class ForexExecutionAnalyticsResponse(BaseModel):
    broker: str
    symbol: str
    timeframe: str
    is_simulated: bool
    pip_size: float
    price_decimals: int
    chart_window_start: int
    chart_window_end: int
    trades: List[ForexExecutionTradeOverlaySchema]
    summary: ForexExecutionAnalyticsSummarySchema
