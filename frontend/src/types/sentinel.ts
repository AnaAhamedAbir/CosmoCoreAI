export type SentinelMarket = 'spot' | 'futures';

export type SentinelTriggerType =
  | 'price_above'
  | 'price_below'
  | 'change_24h_above'
  | 'change_24h_below'
  | 'rsi_above'
  | 'rsi_below'
  | 'sma_cross_up'
  | 'sma_cross_down'
  | 'volume_spike';

export type SentinelAlertStatus = 'active' | 'paused' | 'triggered' | 'expired';
export type SentinelFrequency = 'once' | 'rearm';
export type SentinelChannel = 'in_app' | 'telegram' | 'email';
export type SentinelTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';

export interface LiveTicker {
  symbol: string;
  display_symbol: string;
  base_asset: string;
  quote_asset: string;
  market: SentinelMarket;
  price: number;
  change_percent_24h: number;
  high_24h: number;
  low_24h: number;
  volume_24h: number;
  quote_volume_24h: number;
  updated_at: number;
}

export interface SymbolCatalogItem {
  symbol: string;
  display_symbol: string;
  base_asset: string;
  quote_asset: string;
  market: SentinelMarket;
  price: number | null;
  change_percent_24h: number | null;
  quote_volume_24h: number | null;
}

export interface SentinelWatchlistItem {
  id: number;
  watchlist_id: number;
  exchange: string;
  market: SentinelMarket;
  symbol: string;
  display_symbol: string;
  base_asset: string;
  quote_asset: string;
  sort_order: number;
  added_at: string;
  ticker: LiveTicker | null;
}

export interface SentinelWatchlist {
  id: number;
  name: string;
  sort_order: number;
  created_at: string;
  items: SentinelWatchlistItem[];
}

export interface SentinelAlert {
  id: number;
  exchange: string;
  market: SentinelMarket;
  symbol: string;
  display_symbol: string;
  base_asset: string;
  quote_asset: string;
  trigger_type: SentinelTriggerType;
  params: Record<string, any>;
  condition_label: string;
  status: SentinelAlertStatus;
  frequency: SentinelFrequency;
  cooldown_minutes: number;
  channels: SentinelChannel[];
  note: string | null;
  armed: boolean;
  trigger_count: number;
  last_triggered_at: string | null;
  last_triggered_price: number | null;
  last_triggered_value: number | null;
  last_error: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string | null;
  live_price: number | null;
  live_change_percent_24h: number | null;
}

export interface SentinelAlertEvent {
  id: number;
  alert_id: number | null;
  market: SentinelMarket;
  symbol: string;
  display_symbol: string;
  trigger_type: string;
  title: string;
  message: string;
  price: number | null;
  value: number | null;
  channels_delivered: string[];
  created_at: string;
}

export interface ChannelCapabilities {
  in_app_enabled: boolean;
  telegram_connected: boolean;
  telegram_enabled: boolean;
  email_configured: boolean;
}

export interface SentinelQuota {
  plan_tier: string;
  display_name: string;
  active_sentinels: number;
  max_active_sentinels: number | null;
  watchlists: number;
  max_watchlists: number | null;
  max_watchlist_symbols: number | null;
  indicator_sentinels_enabled: boolean;
}

export interface SentinelEngineHealth {
  running: boolean;
  spot_connected: boolean;
  futures_connected: boolean;
  spot_symbols_cached: number;
  futures_symbols_cached: number;
  last_spot_tick_at: number | null;
  last_futures_tick_at: number | null;
  active_alerts_evaluated: number;
}

export interface SentinelOverview {
  watchlists: SentinelWatchlist[];
  alerts: SentinelAlert[];
  events: SentinelAlertEvent[];
  channels: ChannelCapabilities;
  quota: SentinelQuota;
  engine: SentinelEngineHealth;
}

export interface SentinelAlertCreatePayload {
  symbol: string;
  market: SentinelMarket;
  exchange?: string;
  trigger_type: SentinelTriggerType;
  params: Record<string, any>;
  frequency: SentinelFrequency;
  cooldown_minutes: number;
  channels: SentinelChannel[];
  note?: string | null;
  expires_at?: string | null;
}

export interface SentinelAlertUpdatePayload {
  trigger_type?: SentinelTriggerType;
  params?: Record<string, any>;
  status?: 'active' | 'paused';
  frequency?: SentinelFrequency;
  cooldown_minutes?: number;
  channels?: SentinelChannel[];
  note?: string | null;
  expires_at?: string | null;
  rearm?: boolean;
}

export type SentinelWsMessage =
  | {
      type: 'sentinel_snapshot' | 'sentinel_tickers';
      tickers: Record<string, LiveTicker>;
      engine: SentinelEngineHealth;
    }
  | {
      type: 'sentinel_triggered';
      alert: SentinelAlert | null;
      event: SentinelAlertEvent | null;
    };
