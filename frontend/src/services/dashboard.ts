import apiClient from './client';
import { botService } from './botService';

export type BotEngineType = 'standard' | 'wall_hunter' | 'grid' | 'lead_lag' | 'arbitrage';

export interface BotSummary {
    id: number;
    name: string;
    market: string;
    strategy: string;
    pnl: number;
    pnl_percent: number;
    status: string;
    engine: BotEngineType;
    exchange: string;
    is_paper_trading: boolean;
    trade_value: number;
    win_rate: number;
}

export interface PortfolioValuePoint {
    name: string;
    value: number;
    timestamp?: string | null;
}

export interface AllocationPoint {
    name: string;
    value: number;
    amount?: number | null;
    change_24h?: number | null;
    exchange?: string | null;
}

export interface BacktestSummary {
    id: number;
    strategy: string;
    market: string;
    timeframe: string;
    date: string;
    profit_percent: number;
    max_drawdown: number;
    win_rate: number;
    sharpe_ratio: number;
}

export interface RecentTradeSummary {
    id: number;
    symbol: string;
    side: string;
    entry_price: number;
    exit_price?: number | null;
    quantity: number;
    pnl: number;
    pnl_percent: number;
    status: string;
    source: string;
    timestamp: string;
}

export interface ActiveMonitorSummary {
    monitor_id: string;
    kind: string;
    symbol: string;
    side: string;
    sl_type?: string | null;
    entry_price: number;
    trigger_price?: number | null;
    tp_price?: number | null;
    amount: number;
    is_futures: boolean;
    breakeven_activated: boolean;
    created_at?: string | null;
}

export interface QuotaSummary {
    plan_tier: string;
    display_name: string;
    is_unlimited: boolean;
    usage: {
        exchanges: number;
        active_bots: number;
        backtests_this_month: number;
        ai_calls_today: number;
    };
    limits: {
        max_exchanges: number | null;
        max_active_bots: number | null;
        max_backtests_per_month: number | null;
        max_ai_calls_per_day: number | null;
        ml_training_enabled: boolean;
    };
}

export interface DashboardSummary {
    total_equity: number;
    equity_source: 'live_exchange' | 'synced_balance' | 'paper_wallet' | 'none';
    exchange_equity: number;
    paper_equity: number;
    equity_change_24h: number;
    total_profit_24h: number;
    profit_change_24h: number;
    unrealized_bot_pnl: number;
    active_bots: number;
    total_bots_count: number;
    avg_win_rate: number;
    win_rate_change_24h: number;
    connected_exchanges_count: number;
    active_monitors_count: number;
    has_real_history: boolean;
    profit_factor: number;
    avg_win: number;
    avg_loss: number;
    bots: BotSummary[];
    portfolio_value: PortfolioValuePoint[];
    portfolio_allocation: AllocationPoint[];
    recent_backtests: BacktestSummary[];
    recent_trades: RecentTradeSummary[];
    active_monitors: ActiveMonitorSummary[];
    quota?: QuotaSummary | null;
    last_updated?: string | null;
}

export interface MarketPulseTicker {
    symbol: string;
    price: number;
    changePercent: number;
    volume: number;
    logoUrl?: string | null;
}

export interface MarketPulseDerivative {
    symbol: string;
    funding_rate: number;
    mark_price: number;
    open_interest_usd: number;
    quote_volume_24h: number;
    next_funding_time: string;
}

export interface MarketPulseFearGreed {
    value: number;
    value_classification: string;
    timestamp: number;
    time_until_update?: string | null;
    error?: string;
}

export interface DashboardMarketPulse {
    tickers: MarketPulseTicker[];
    fear_greed: MarketPulseFearGreed | null;
    derivatives: MarketPulseDerivative[];
    updated_at: string;
}

export const getDashboardSummary = async (
    timeframe: '1W' | '1M' | '1Y' | 'ALL' = '1M',
    syncLive = false
): Promise<DashboardSummary> => {
    const response = await apiClient.get('/dashboard/summary', {
        params: {
            timeframe,
            sync_live: syncLive,
        },
    });
    return response.data;
};

export const getDashboardMarketPulse = async (): Promise<DashboardMarketPulse> => {
    const response = await apiClient.get('/dashboard/market-pulse');
    return response.data;
};

export interface StopAllBotsResult {
    status: 'success' | 'partial';
    stopped_count: number;
    errors: string[];
}

export const stopAllDashboardBots = async (): Promise<StopAllBotsResult> => {
    const response = await apiClient.post('/dashboard/stop-all-bots');
    return response.data;
};

export const toggleUnifiedBot = async (
    bot: BotSummary,
    action: 'start' | 'stop',
    options?: {
        confirmHighLatency?: boolean;
        liquidatePositions?: boolean;
        cancelExchangeOrders?: boolean;
    }
): Promise<any> => {
    if (bot.engine === 'grid') {
        const res = await apiClient.post(`/grid-bot/${bot.id}/${action}`);
        return res.data;
    }
    if (bot.engine === 'lead_lag') {
        const params =
            action === 'start' && options?.confirmHighLatency
                ? { confirm_high_latency: true }
                : undefined;
        const res = await apiClient.post(`/lead-lag-bot/${bot.id}/${action}`, null, { params });
        return res.data;
    }
    if (bot.engine === 'arbitrage') {
        if (action === 'stop') {
            const res = await apiClient.post('/arbitrage/stop');
            return res.data;
        }
        throw new Error('Configure and start Arbitrage Bot from the Arbitrage desk.');
    }
    return botService.controlBot(bot.id, action, options);
};
