import apiClient from './client';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export type ForexBrokerType = 'exness' | 'oanda';

export interface ForexBrokerAccount {
  id: number;
  name: string;
  broker: ForexBrokerType | string;
  environment: 'demo' | 'live' | string;
  account_id: string;
  masked_api_key: string;
  base_url?: string | null;
  is_default: boolean;
  is_active: boolean;
  last_status: string;
  last_error?: string | null;
  created_at: string;
}

export interface ForexBrokerTestPayload {
  broker: ForexBrokerType;
  environment: 'demo' | 'live';
  account_id: string;
  api_key: string;
  private_key?: string;
  base_url?: string;
}

export interface ForexBrokerCreatePayload extends ForexBrokerTestPayload {
  name: string;
  is_default: boolean;
}

export interface ForexAccountSnapshot {
  broker: string;
  account_id: string;
  environment: string;
  currency: string;
  balance: number;
  equity: number;
  used_margin: number;
  free_margin: number;
  margin_level_percent: number;
  leverage: number;
  trade_mode: string;
  account_status: string;
  execution_mode: string;
  connected: boolean;
  is_simulated: boolean;
}

export interface ForexPositionItem {
  position_id: string;
  trade_id?: number;
  symbol: string;
  side: 'buy' | 'sell' | string;
  volume: number;
  open_price: number;
  current_price?: number;
  stop_loss?: number | null;
  take_profit?: number | null;
  unrealized_pnl: number;
  pips?: number;
  swap?: number;
  commission?: number;
  open_time?: string | null;
  is_paper?: boolean;
}

export interface ForexPendingOrderItem {
  order_id: string;
  symbol: string;
  order_type: string;
  side: string;
  volume: number;
  price: number;
  stop_loss?: number | null;
  take_profit?: number | null;
  state: string;
  create_time?: string | null;
}

export interface HmrPeriodItem {
  period_id: string;
  event_type: string;
  instruments: string[];
  leverage: string;
  start_time: string;
  end_time: string;
}

export interface ForexCandleItem {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ForexFootprintLevel {
  price: number;
  bid: number;
  ask: number;
  total: number;
  delta: number;
  imbalance: 'buy' | 'sell' | null;
  is_poc: boolean;
}

export interface ForexFootprintBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  poc: number;
  vah: number;
  val: number;
  buy_ticks: number;
  sell_ticks: number;
  total_ticks: number;
  delta: number;
  delta_pct: number;
  cvd: number;
  max_delta: number;
  min_delta: number;
  spread_peak: number;
  unfinished_high: boolean;
  unfinished_low: boolean;
  absorption: 'buy' | 'sell' | null;
  divergence?: 'bullish' | 'bearish' | null;
  stacked_count: number;
  source: 'live_ticks' | 'sub_candles' | 'ohlc_profile' | string;
  levels: ForexFootprintLevel[];
}

export interface ForexStackedZone {
  bar_time: number;
  side: 'buy' | 'sell';
  low_price: number;
  high_price: number;
  count: number;
}

export interface ForexNakedPoc {
  bar_time: number;
  price: number;
  total_ticks: number;
  side: 'buy' | 'sell';
}

export interface ForexSessionProfileLevel {
  price: number;
  bid: number;
  ask: number;
  total: number;
  delta: number;
}

export interface ForexFootprintSummary {
  net_cvd: number;
  last_bar_delta: number;
  total_ticks: number;
  buy_pressure_pct: number;
  session_poc: number;
  session_vah: number;
  session_val: number;
  stacked_imbalance_count: number;
  absorption_count: number;
  divergence_count?: number;
  naked_poc_count?: number;
  tick_velocity_per_min: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface ForexFootprintResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  row_size: number;
  decimals: number;
  is_simulated: boolean;
  data_source: string;
  bars: ForexFootprintBar[];
  stacked_zones: ForexStackedZone[];
  naked_pocs?: ForexNakedPoc[];
  session_profile: ForexSessionProfileLevel[];
  summary: ForexFootprintSummary;
}

export type ForexVwapAnchorMode = 'session' | 'daily' | 'weekly';

export interface ForexSessionVwapPoint {
  time: number;
  session: 'asia' | 'london' | 'ny' | 'rollover' | string;
  anchor_id: string;
  is_reset: boolean;
  vwap: number;
  upper_1: number;
  lower_1: number;
  upper_2: number;
  lower_2: number;
  std: number;
  z_score: number;
}

export interface ForexSessionBox {
  id: string;
  day: string;
  session: 'asia' | 'london' | 'ny' | string;
  label: string;
  start_time: number;
  end_time: number;
  high: number;
  low: number;
  open: number;
  close: number;
  range_pips: number;
  tick_volume: number;
}

export interface ForexInitialBalanceBox {
  id: string;
  day: string;
  session: 'london' | 'ny' | string;
  label: string;
  start_time: number;
  ib_end_time: number;
  session_end_time: number;
  ib_high: number;
  ib_low: number;
  ib_mid: number;
  ext_up_15: number;
  ext_dn_15: number;
  ext_up_20: number;
  ext_dn_20: number;
  range_pips: number;
  status: 'INSIDE_IB' | 'IB_BREAK_UP' | 'IB_BREAK_DOWN' | string;
}

export interface ForexLiquidityRail {
  id: string;
  label: string;
  session: string;
  side: 'high' | 'low' | string;
  price: number;
  start_time: number;
  end_time: number;
  status: 'UNTAPPED' | 'SWEPT' | 'RECLAIMED' | string;
  swept_time?: number | null;
  reclaimed: boolean;
}

export interface ForexSessionVwapSummary {
  current_session: string;
  current_vwap: number;
  upper_1: number;
  lower_1: number;
  upper_2: number;
  lower_2: number;
  price_vs_vwap_pips: number;
  z_score: number;
  zone_label: 'EXTREME_PREMIUM' | 'PREMIUM' | 'FAIR_VALUE' | 'DISCOUNT' | 'EXTREME_DISCOUNT' | string;
  active_ib_status: string;
  active_ib_high: number;
  active_ib_low: number;
  untapped_rails_count: number;
  swept_rails_count: number;
  nearest_above_label?: string | null;
  nearest_above_price?: number | null;
  nearest_below_label?: string | null;
  nearest_below_price?: number | null;
  sessions_analyzed: number;
  asia_high_sweep_pct: number;
  asia_low_sweep_pct: number;
  sweep_reversal_pct: number;
}

export interface ForexSessionVwapResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  anchor_mode: ForexVwapAnchorMode | string;
  decimals: number;
  pip_size: number;
  is_simulated: boolean;
  points: ForexSessionVwapPoint[];
  session_boxes: ForexSessionBox[];
  ib_boxes: ForexInitialBalanceBox[];
  liquidity_rails: ForexLiquidityRail[];
  summary: ForexSessionVwapSummary;
}

export interface ForexHmrZoneOverlay {
  id: string;
  event_type: string;
  leverage: string;
  start_time: number;
  end_time: number;
  status: 'ACTIVE' | 'UPCOMING' | 'PAST' | string;
  minutes_until: number;
  label: string;
}

export interface ForexNewsMarkerOverlay {
  id: string;
  title: string;
  currency: string;
  impact: 'High' | 'Medium' | string;
  time: number;
  forecast: string;
  previous: string;
  status: 'ACTIVE' | 'UPCOMING' | 'PAST' | string;
  minutes_until: number;
  expected_shock_pips: number;
  realized_shock_pips?: number | null;
}

export interface ForexRolloverMarkerOverlay {
  id: string;
  start_time: number;
  end_time: number;
  is_triple_swap: boolean;
  label: string;
}

export interface ForexExecutionOverlaySummary {
  risk_level: 'SAFE' | 'CAUTION' | 'DANGER' | string;
  active_hmr_leverage?: string | null;
  next_hmr_in_min?: number | null;
  next_hmr_leverage?: string | null;
  next_high_news_title?: string | null;
  next_high_news_currency?: string | null;
  next_high_news_in_min?: number | null;
  expected_news_shock_pips: number;
  is_rollover_active: boolean;
  is_triple_swap_today: boolean;
  swap_long_points: number;
  swap_short_points: number;
  swap_long_usd_per_lot: number;
  swap_short_usd_per_lot: number;
  live_spread_pips?: number | null;
  hmr_count: number;
  news_count: number;
}

export interface ForexExecutionOverlayResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  is_simulated: boolean;
  hmr_zones: ForexHmrZoneOverlay[];
  news_markers: ForexNewsMarkerOverlay[];
  rollover_markers: ForexRolloverMarkerOverlay[];
  summary: ForexExecutionOverlaySummary;
}

export interface ForexRegimeConePoint {
  step: number;
  time: number;
  mid: number;
  upper_1: number;
  lower_1: number;
  upper_2: number;
  lower_2: number;
}

export interface ForexRegimeConeSummary {
  regime: 'TRENDING' | 'MEAN_REVERTING' | 'RANDOM_CHOP' | string;
  hurst_exponent: number;
  variance_ratio: number;
  yz_bar_vol_pct: number;
  yz_annualized_vol_pct: number;
  vol_percentile: number;
  vol_regime: 'COMPRESSION' | 'NORMAL' | 'EXPANDING' | 'EXTREME_SHOCK' | string;
  expected_move_1s_pips: number;
  expected_move_2s_pips: number;
  anchor_price: number;
  anchor_time: number;
  adr_pips: number;
  today_range_pips: number;
  adr_used_pct: number;
  adr_days_sampled: number;
  adr_high_target: number;
  adr_low_target: number;
  today_start_time: number;
  recommended_playbook: string;
}

export interface ForexRegimeConeResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  decimals: number;
  pip_size: number;
  horizon_bars: number;
  is_simulated: boolean;
  cone_points: ForexRegimeConePoint[];
  summary: ForexRegimeConeSummary;
}

export interface ForexToxicityBarItem {
  time: number;
  toxicity_score: number;
  vpin_pct: number;
  spread_zscore: number;
  avg_spread_pips: number;
  max_spread_pips: number;
  quote_skew: number;
  ofi_pct: number;
  regime: 'CLEAN' | 'ELEVATED' | 'TOXIC_FLOW' | 'LIQUIDITY_VACUUM' | string;
  is_live: boolean;
}

export interface ForexLiquidityVacuumZone {
  start_time: number;
  end_time: number;
  high_price: number;
  low_price: number;
  peak_toxicity: number;
  peak_spread_zscore: number;
  peak_vpin_pct: number;
  severity: 'VACUUM' | 'TOXIC' | string;
  dominant_flow: 'BUY_TOXIC' | 'SELL_TOXIC' | 'TWO_SIDED' | string;
  label: string;
}

export interface ForexVpinBucketItem {
  bucket_index: number;
  end_time: number;
  buy_ticks: number;
  sell_ticks: number;
  imbalance_pct: number;
  signed_ofi_pct: number;
  avg_spread_pips: number;
}

export interface ForexToxicitySummary {
  toxicity_score: number;
  toxicity_regime: 'CLEAN' | 'ELEVATED' | 'TOXIC_FLOW' | 'LIQUIDITY_VACUUM' | string;
  vpin_pct: number;
  signed_ofi_pct: number;
  spread_pips: number;
  session_baseline_spread_pips: number;
  spread_zscore: number;
  session: string;
  quote_skew_score: number;
  skew_label: 'BID_LED_BULL' | 'BID_LED_BEAR' | 'ASK_LED_BULL' | 'ASK_LED_BEAR' | 'BALANCED' | string;
  bid_lead_pct: number;
  ask_lead_pct: number;
  widening_bias: 'ASK_FADE' | 'BID_FADE' | 'TWO_SIDED_PULL' | 'NEUTRAL' | string;
  live_ticks_sampled: number;
  vpin_buckets_completed: number;
  vacuum_zones_count: number;
  recommended_action: string;
}

export interface ForexToxicityVpinResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  decimals: number;
  pip_size: number;
  bucket_size: number;
  is_simulated: boolean;
  data_source: 'live_ticks' | 'hybrid' | 'candle_proxy' | 'empty' | string;
  bars: ForexToxicityBarItem[];
  vacuum_zones: ForexLiquidityVacuumZone[];
  vpin_buckets: ForexVpinBucketItem[];
  summary: ForexToxicitySummary;
}

export type ForexHawkesSensitivity = 'fast' | 'balanced' | 'smooth';

export interface ForexHawkesBarItem {
  time: number;
  hawkes_lambda: number;
  burst_ratio: number;
  efficiency_ratio: number;
  kyle_lambda_ratio: number;
  event_type: 'ALGO_BURST_BUY' | 'ALGO_BURST_SELL' | 'ICEBERG_BID' | 'ICEBERG_ASK' | 'NONE' | string;
  is_live: boolean;
}

export interface ForexHawkesEventMarker {
  time: number;
  price: number;
  event_type: 'ALGO_BURST_BUY' | 'ALGO_BURST_SELL' | 'ICEBERG_BID' | 'ICEBERG_ASK' | string;
  side: 'buy' | 'sell' | string;
  burst_ratio: number;
  efficiency_ratio: number;
  kyle_lambda_ratio: number;
  label: string;
}

export interface ForexHawkesSummary {
  state: 'CALM' | 'ELEVATED' | 'BURST_ACTIVE' | 'ALGO_BURST' | 'ICEBERG_WALL' | string;
  hawkes_lambda: number;
  baseline_rate: number;
  burst_ratio: number;
  efficiency_ratio: number;
  kyle_lambda_pips_per_tick: number;
  kyle_lambda_ratio: number;
  directional_bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | string;
  active_event: 'ALGO_BURST_BUY' | 'ALGO_BURST_SELL' | 'ICEBERG_BID' | 'ICEBERG_ASK' | 'NONE' | string;
  algo_bursts_count: number;
  iceberg_walls_count: number;
  live_ticks_sampled: number;
  recommended_action: string;
}

export interface ForexHawkesIcebergResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  decimals: number;
  pip_size: number;
  sensitivity: ForexHawkesSensitivity | string;
  is_simulated: boolean;
  data_source: 'live_ticks' | 'hybrid' | 'candle_proxy' | 'empty' | string;
  bars: ForexHawkesBarItem[];
  markers: ForexHawkesEventMarker[];
  summary: ForexHawkesSummary;
}

export interface ForexSmtLine {
  start_time: number;
  start_price: number;
  end_time: number;
  end_price: number;
  kind: 'BULLISH_SMT' | 'BEARISH_SMT' | string;
  peer_symbol: string;
  peer_action: string;
  strength_score: number;
  is_recent: boolean;
  label: string;
}

export interface ForexSyntheticPoint {
  time: number;
  value: number;
}

export interface ForexCurrencyStrengthItem {
  currency: string;
  score: number;
  delta_bps: number;
  pairs_used: number;
  status: 'STRONG' | 'NEUTRAL' | 'WEAK' | string;
  rank: number;
}

export interface ForexSyntheticFairValue {
  available: boolean;
  formula: string;
  spot_price: number;
  synthetic_price: number;
  dislocation_pips: number;
  dislocation_bps: number;
  signal: 'UNDERVALUED_BUY' | 'OVERVALUED_SELL' | 'FAIR' | string;
}

export interface ForexCrossPairSmtSummary {
  active_smt: 'BULLISH_SMT' | 'BEARISH_SMT' | 'NONE' | string;
  active_smt_strength: number;
  smt_count: number;
  peer_correlation: number;
  lead_lag_status: 'PRIMARY_LEADING' | 'PEER_LEADING' | 'SYNCED' | string;
  base_currency: string;
  quote_currency: string;
  base_strength: number;
  quote_strength: number;
  pair_strength_spread: number;
  strongest_currency: string;
  weakest_currency: string;
  top_divergence_pair: string;
  pairs_sampled: number;
  recommended_action: string;
}

export interface ForexCrossPairSmtResponse {
  broker: string;
  symbol: string;
  peer_symbol: string;
  correlation_sign: number;
  timeframe: string;
  decimals: number;
  pip_size: number;
  is_simulated: boolean;
  smt_lines: ForexSmtLine[];
  synthetic_series: ForexSyntheticPoint[];
  currency_strength: ForexCurrencyStrengthItem[];
  synthetic_fv: ForexSyntheticFairValue;
  summary: ForexCrossPairSmtSummary;
}

export type ForexHeatmapIntensity = 'subtle' | 'medium' | 'vivid';

export interface ForexThermalBand {
  price_low: number;
  price_high: number;
  price_mid: number;
  heat_pct: number;
  side: 'BSL' | 'SSL' | string;
  tag: string;
}

export interface ForexLiquidityPool {
  price: number;
  side: 'BSL' | 'SSL' | string;
  source: string;
  strength: number;
  touches: number;
  start_time: number;
  status: string;
  label: string;
  distance_pips: number;
}

export interface ForexFvgZone {
  start_time: number;
  top_price: number;
  bottom_price: number;
  mid_price: number;
  direction: 'BULL_FVG' | 'BEAR_FVG' | string;
  size_pips: number;
  strength: number;
}

export interface ForexLiquidityHeatmapSummary {
  spot_price: number;
  atr_pips: number;
  upward_gravity_pct: number;
  downward_gravity_pct: number;
  magnet_bias: 'BULL_MAGNET_UP' | 'BEAR_MAGNET_DOWN' | 'BALANCED' | string;
  nearest_bsl_price: number;
  nearest_bsl_pips: number;
  nearest_bsl_heat: number;
  nearest_bsl_label: string;
  nearest_ssl_price: number;
  nearest_ssl_pips: number;
  nearest_ssl_heat: number;
  nearest_ssl_label: string;
  total_pools_count: number;
  eqh_eql_count: number;
  unmitigated_fvg_count: number;
  recommended_action: string;
}

export interface ForexLiquidityHeatmapResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  decimals: number;
  pip_size: number;
  is_simulated: boolean;
  thermal_bands: ForexThermalBand[];
  pools: ForexLiquidityPool[];
  fvgs: ForexFvgZone[];
  summary: ForexLiquidityHeatmapSummary;
}

export interface ForexExecutionTradeOverlay {
  trade_id: string;
  position_id: string;
  symbol: string;
  side: 'BUY' | 'SELL' | string;
  status: 'OPEN' | 'CLOSED' | string;
  source: 'broker_deals' | 'db_live' | 'paper_db' | string;
  is_paper: boolean;
  lot_size: number;
  entry_time: number;
  exit_time: number;
  entry_candle_time: number;
  exit_candle_time: number;
  in_chart_window: boolean;
  entry_price: number;
  exit_price: number;
  stop_loss?: number | null;
  take_profit?: number | null;
  mfe_price: number;
  mae_price: number;
  mfe_time: number;
  mae_time: number;
  mfe_pips: number;
  mae_pips: number;
  realized_pips: number;
  risk_pips?: number | null;
  mfe_r?: number | null;
  mae_r?: number | null;
  realized_r?: number | null;
  giveback_pips: number;
  capture_efficiency_pct: number;
  entry_precision_pct: number;
  estimated_slippage_pips: number;
  pnl_usd: number;
  commission_usd: number;
  swap_usd: number;
  net_pnl_usd: number;
  hold_minutes: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN' | string;
  excursion_quality: string;
  bot_id?: number | null;
  comment?: string | null;
}

export interface ForexExecutionAnalyticsSummary {
  total_trades: number;
  closed_trades: number;
  open_trades: number;
  visible_on_chart_trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  win_rate_pct: number;
  profit_factor: number;
  expectancy_pips: number;
  expectancy_usd: number;
  gross_pnl_usd: number;
  net_pnl_usd: number;
  avg_mfe_pips: number;
  avg_mae_pips: number;
  median_mfe_pips: number;
  median_mae_pips: number;
  edge_ratio: number;
  avg_capture_efficiency_pct: number;
  avg_giveback_pips: number;
  avg_entry_precision_pct: number;
  avg_hold_minutes: number;
  avg_slippage_pips: number;
  max_adverse_slippage_pips: number;
  total_commission_usd: number;
  total_swap_usd: number;
  total_cost_drag_usd: number;
  estimated_slippage_cost_usd: number;
  cost_drag_pct_of_gross: number;
  current_losing_streak: number;
  max_consecutive_losses: number;
  optimal_sl_pips?: number | null;
  optimal_tp_pips?: number | null;
  optimal_rr_ratio?: number | null;
  avg_actual_sl_pips?: number | null;
  avg_actual_tp_pips?: number | null;
  execution_grade: string;
  sl_insight: string;
  tp_insight: string;
  slippage_insight: string;
  data_source: string;
}

export interface ForexExecutionAnalyticsResponse {
  broker: string;
  symbol: string;
  timeframe: string;
  is_simulated: boolean;
  pip_size: number;
  price_decimals: number;
  chart_window_start: number;
  chart_window_end: number;
  trades: ForexExecutionTradeOverlay[];
  summary: ForexExecutionAnalyticsSummary;
}

export interface ForexLiveTick {
  symbol: string;
  bid: string;
  ask: string;
  mid?: number;
  spread: string;
  timestamp: number;
  broker: string;
  change?: string;
  flashClass?: string;
  is_fallback?: boolean;
}

export interface ForexBotRecord {
  id: number;
  name: string;
  pair: string;
  strategy: string;
  broker: string;
  broker_account_id?: number | null;
  timeframe: string;
  lot_size: number;
  leverage: number;
  max_drawdown_percent: number;
  use_news_filter: boolean;
  max_spread_pips: number;
  default_take_profit: number;
  default_stop_loss: number;
  is_paper_trading: boolean;
  config?: Record<string, any>;
  status: 'active' | 'stopped' | 'paused';
  total_pips: number;
  total_pnl: number;
  created_at: string;
  updated_at?: string | null;
}

export interface ForexTradeRecord {
  id: number;
  bot_id?: number | null;
  broker: string;
  external_order_id?: string | null;
  external_position_id?: string | null;
  pair: string;
  side: string;
  lot_size: number;
  entry_price: number;
  exit_price?: number | null;
  take_profit?: number | null;
  stop_loss?: number | null;
  pips_gained: number;
  pnl: number;
  swap_fee: number;
  commission: number;
  is_paper: boolean;
  status: string;
  comment?: string | null;
  opened_at: string;
  closed_at?: string | null;
}

export interface ForexDashboardMetrics {
  floating_pnl: number;
  floating_pips: number;
  margin_level_percent: number;
  free_margin: number;
  balance: number;
  equity: number;
  daily_swap_fees: number;
  active_bots_count: number;
  total_bots_count: number;
  connected_brokers_count: number;
  active_broker?: string | null;
  is_simulated: boolean;
}

export const forexService = {
  async getDashboardMetrics(broker?: string, brokerAccountId?: number | null): Promise<ForexDashboardMetrics> {
    const res = await apiClient.get('/forex/dashboard', {
      params: {
        ...(broker ? { broker } : {}),
        ...(brokerAccountId ? { broker_account_id: brokerAccountId } : {}),
      },
    });
    return res.data;
  },

  async listBrokers(): Promise<ForexBrokerAccount[]> {
    const res = await apiClient.get('/forex/brokers');
    return res.data;
  },

  async testBroker(payload: ForexBrokerTestPayload) {
    const res = await apiClient.post('/forex/brokers/test', payload);
    return res.data;
  },

  async saveBroker(payload: ForexBrokerCreatePayload): Promise<ForexBrokerAccount> {
    const res = await apiClient.post('/forex/brokers', payload);
    return res.data;
  },

  async setDefaultBroker(id: number): Promise<ForexBrokerAccount> {
    const res = await apiClient.patch(`/forex/brokers/${id}/default`);
    return res.data;
  },

  async deleteBroker(id: number) {
    const res = await apiClient.delete(`/forex/brokers/${id}`);
    return res.data;
  },

  async getInstruments(broker = 'exness', brokerAccountId?: number | null): Promise<string[]> {
    const res = await apiClient.get('/forex/terminal/instruments', {
      params: { broker, ...(brokerAccountId ? { broker_account_id: brokerAccountId } : {}) },
    });
    return res.data?.instruments || [];
  },

  async getCandles(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    before?: number;
    broker_account_id?: number | null;
  }): Promise<{ candles: ForexCandleItem[]; is_simulated: boolean }> {
    const res = await apiClient.get('/forex/terminal/candles', { params });
    return {
      candles: res.data?.candles || [],
      is_simulated: Boolean(res.data?.is_simulated),
    };
  },

  async getFootprint(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    step_multiplier?: number;
    imbalance_ratio?: number;
    broker_account_id?: number | null;
  }): Promise<ForexFootprintResponse> {
    const res = await apiClient.get('/forex/terminal/footprint', { params });
    return res.data;
  },

  async getSessionVwap(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    anchor_mode?: ForexVwapAnchorMode;
    broker_account_id?: number | null;
  }): Promise<ForexSessionVwapResponse> {
    const res = await apiClient.get('/forex/terminal/session-vwap', { params });
    return res.data;
  },

  async getExecutionOverlay(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    broker_account_id?: number | null;
  }): Promise<ForexExecutionOverlayResponse> {
    const res = await apiClient.get('/forex/terminal/execution-overlay', { params });
    return res.data;
  },

  async getRegimeCone(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    horizon_bars?: number;
    broker_account_id?: number | null;
  }): Promise<ForexRegimeConeResponse> {
    const res = await apiClient.get('/forex/terminal/regime-cone', { params });
    return res.data;
  },

  async getToxicityVpin(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    bucket_size?: number;
    broker_account_id?: number | null;
  }): Promise<ForexToxicityVpinResponse> {
    const res = await apiClient.get('/forex/terminal/toxicity-vpin', { params });
    return res.data;
  },

  async getHawkesIceberg(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    sensitivity?: ForexHawkesSensitivity;
    broker_account_id?: number | null;
  }): Promise<ForexHawkesIcebergResponse> {
    const res = await apiClient.get('/forex/terminal/hawkes-iceberg', { params });
    return res.data;
  },

  async getCrossPairSmt(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    pivot_len?: number;
    peer_symbol?: string;
    broker_account_id?: number | null;
  }): Promise<ForexCrossPairSmtResponse> {
    const res = await apiClient.get('/forex/terminal/cross-pair-smt', { params });
    return res.data;
  },

  async getLiquidityHeatmap(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    num_bands?: number;
    broker_account_id?: number | null;
  }): Promise<ForexLiquidityHeatmapResponse> {
    const res = await apiClient.get('/forex/terminal/liquidity-heatmap', { params });
    return res.data;
  },

  async getExecutionAnalytics(params: {
    broker: string;
    symbol: string;
    timeframe: string;
    limit?: number;
    lookback_days?: number;
    include_paper?: boolean;
    force_refresh?: boolean;
    broker_account_id?: number | null;
  }): Promise<ForexExecutionAnalyticsResponse> {
    const res = await apiClient.get('/forex/terminal/execution-analytics', { params });
    return res.data;
  },

  async getSnapshot(broker = 'exness', brokerAccountId?: number | null): Promise<{
    account: ForexAccountSnapshot;
    positions: ForexPositionItem[];
    orders: ForexPendingOrderItem[];
    hmr_periods: HmrPeriodItem[];
  }> {
    const res = await apiClient.get('/forex/terminal/snapshot', {
      params: { broker, ...(brokerAccountId ? { broker_account_id: brokerAccountId } : {}) },
    });
    return res.data;
  },

  async placeOrder(payload: {
    broker: string;
    broker_account_id?: number | null;
    symbol: string;
    side: 'buy' | 'sell';
    order_type?: 'market' | 'limit' | 'stop';
    lot_size: number;
    price?: number;
    stop_loss_pips?: number;
    take_profit_pips?: number;
    stop_loss_price?: number;
    take_profit_price?: number;
    max_spread_pips?: number;
    use_news_filter?: boolean;
    use_hmr_guard?: boolean;
    is_paper_trading: boolean;
    comment?: string;
  }) {
    const res = await apiClient.post('/forex/trade/order', payload);
    return res.data;
  },

  async closePosition(payload: {
    broker: string;
    broker_account_id?: number | null;
    position_id: string;
    trade_id?: number;
    lot_size?: number;
    is_paper_trading: boolean;
  }) {
    const res = await apiClient.post('/forex/trade/close', payload);
    return res.data;
  },

  async modifyPositionSltp(payload: {
    broker: string;
    broker_account_id?: number | null;
    position_id: string;
    trade_id?: number;
    symbol?: string;
    stop_loss_price?: number | null;
    take_profit_price?: number | null;
    is_paper_trading: boolean;
  }) {
    const res = await apiClient.patch('/forex/trade/modify', payload);
    return res.data;
  },

  async cancelPendingOrder(orderId: string, broker = 'exness', brokerAccountId?: number | null) {
    const res = await apiClient.delete(`/forex/trade/pending/${orderId}`, {
      params: { broker, ...(brokerAccountId ? { broker_account_id: brokerAccountId } : {}) },
    });
    return res.data;
  },

  async listTrades(limit = 50): Promise<ForexTradeRecord[]> {
    const res = await apiClient.get('/forex/trades', { params: { limit } });
    return res.data;
  },

  async listBots(): Promise<ForexBotRecord[]> {
    const res = await apiClient.get('/forex/bots');
    return res.data;
  },

  async createBot(payload: Partial<ForexBotRecord>): Promise<ForexBotRecord> {
    const res = await apiClient.post('/forex/bots', payload);
    return res.data;
  },

  async updateBotStatus(botId: number, status: 'active' | 'stopped' | 'paused'): Promise<ForexBotRecord> {
    const res = await apiClient.patch(`/forex/bots/${botId}/status`, { status });
    return res.data;
  },

  async updateBotSettings(botId: number, payload: Partial<ForexBotRecord>): Promise<ForexBotRecord> {
    const res = await apiClient.patch(`/forex/bots/${botId}`, payload);
    return res.data;
  },

  async deleteBot(botId: number) {
    const res = await apiClient.delete(`/forex/bots/${botId}`);
    return res.data;
  },

  async emergencyStopAll() {
    const res = await apiClient.post('/forex/bots/emergency-stop');
    return res.data;
  },

  async getEconomicCalendar() {
    const res = await apiClient.get('/forex/calendar');
    return res.data?.events || [];
  },

  async buildMarketWsUrl(broker: string, symbol: string, brokerAccountId?: number | null): Promise<string | null> {
    const qs = new URLSearchParams({
      broker,
      symbol,
      ...(brokerAccountId ? { broker_account_id: String(brokerAccountId) } : {}),
    });
    return buildAuthenticatedWsUrl(`/api/v1/forex/ws/market-data?${qs.toString()}`);
  },
};
