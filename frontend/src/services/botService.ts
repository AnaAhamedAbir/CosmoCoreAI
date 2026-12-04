import apiClient from './client';
import { ActiveBot, BotTradeRecord } from '@/types';

export interface BotLivePositionSnapshot {
    side?: string;
    entry?: number | null;
    amount?: number | null;
    sl?: number | null;
    tp?: number | null;
    entry_time?: number | null;
    pending_entry?: boolean;
}

export interface BotLiveStateSnapshot {
    bot_id: number;
    symbol?: string;
    exchange?: string;
    is_running: boolean;
    is_ready: boolean;
    is_paper_trading: boolean;
    trading_mode?: string;
    has_open_position: boolean;
    position?: BotLivePositionSnapshot | null;
    decision_state?: 'booting' | 'scanning' | 'blocked' | 'cooldown' | 'in_position' | 'stopped';
    decision_reason?: string;
}

export const botService = {
    getAllBots: async (skip: number = 0, limit: number = 100): Promise<ActiveBot[]> => {
        const response = await apiClient.get('/bots/', {
            params: { skip, limit },
        });
        return response.data;
    },

    getBotStats: async (): Promise<{ total_pnl: number; average_win_rate: number; active_bots: number; total_bots: number }> => {
        const response = await apiClient.get('/bots/stats');
        return response.data;
    },

    createBot: async (botData: any): Promise<ActiveBot> => {
        const response = await apiClient.post('/bots/', botData);
        return response.data;
    },

    getBotLiveState: async (botId: string | number): Promise<BotLiveStateSnapshot> => {
        const response = await apiClient.get(`/bots/${botId}/live-state`);
        return response.data;
    },

    controlBot: async (
        botId: string | number,
        action: 'start' | 'stop' | 'pause',
        options?: {
            confirmHighLatency?: boolean;
            liquidatePositions?: boolean;
            cancelExchangeOrders?: boolean;
        }
    ): Promise<ActiveBot> => {
        const params: Record<string, any> = { action };
        if (options?.confirmHighLatency) {
            params.confirm_high_latency = true;
        }
        if (options?.liquidatePositions !== undefined) {
            params.liquidate_positions = options.liquidatePositions;
        }
        if (options?.cancelExchangeOrders !== undefined) {
            params.cancel_exchange_orders = options.cancelExchangeOrders;
        }
        const response = await apiClient.post(`/bots/${botId}/action`, null, {
            params,
        });
        return response.data;
    },

    updateBot: async (id: number | string, data: any): Promise<ActiveBot> => {
        const response = await apiClient.put(`/bots/${id}`, data);
        return response.data;
    },

    deleteBot: async (botId: string | number): Promise<void> => {
        await apiClient.delete(`/bots/${botId}`);
    },

    emergencySell: async (botId: string | number, type: 'market' | 'limit'): Promise<any> => {
        const response = await apiClient.post(`/bots/${botId}/emergency_sell`, { sell_type: type });
        return response.data;
    },

    getBotTrades: async (botId: string | number, skip: number = 0, limit: number = 100): Promise<BotTradeRecord[]> => {
        const response = await apiClient.get(`/bots/${botId}/trades`, {
            params: { skip, limit },
        });
        return response.data;
    },

    panicStop: async (
        target: 'all' | 'losing' | 'strategy_type',
        value?: string,
        liquidatePositions: boolean = false
    ): Promise<{ message: string; stopped_count: number; details?: any[] }> => {
        const response = await apiClient.post('/bots/panic', {
            target,
            value,
            liquidate_positions: liquidatePositions,
        });
        return response.data;
    },
};
