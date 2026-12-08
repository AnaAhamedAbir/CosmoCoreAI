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
