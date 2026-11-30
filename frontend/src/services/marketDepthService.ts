import apiClient from './client';

export const marketDepthService = {
    getOHLCV: async (
        symbol: string,
        exchange: string,
        timeframe: string,
        limit: number = 200,
        before?: number
    ) => {
        const params: Record<string, any> = {
            symbol,
            exchange,
            timeframe,
            limit,
        };
        if (before !== undefined && Number.isFinite(before) && before > 0) {
            params.before = Math.floor(before);
        }
        const response = await apiClient.get('/market-depth/ohlcv', { params });
        return response.data;
    },
    getRawOrderBook: async (symbol: string, exchange: string, limit: number = 100) => {
        const response = await apiClient.get('/market-depth/book', {
            params: {
                symbol,
                exchange,
                limit
            }
        });
        return response.data;
    },
    getLiquiditySweepAbsorption: async (params: {
        symbol: string;
        exchange: string;
        interval: string;
        limit?: number;
        lookback?: number;
        min_absorbed_usd?: number;
        window_sec?: number;
        include_historical?: boolean;
    }) => {
        const response = await apiClient.get('/market-depth/liquidity-sweep-absorption', { params });
        return response.data;
    },
    getOrderflowCVD: async (symbol: string, exchange: string, interval: string, limit: number = 500) => {
        const response = await apiClient.get('/market-depth/orderflow/cvd', {
            params: { symbol, exchange, interval, limit }
        });
        return response.data;
    },
    getOrderflowHeatmapHistory: async (symbol: string, exchange: string, interval: string, limit: number = 200) => {
        const response = await apiClient.get('/market-depth/orderflow/heatmap-history', {
            params: { symbol, exchange, interval, limit }
        });
        return response.data;
    },
    getOrderflowFootprint: async (
        symbol: string,
        exchange: string,
        interval: string,
        limit: number = 120,
        options?: { tickStep?: number; imbalanceRatio?: number; stackedCount?: number }
    ) => {
        const params: Record<string, any> = { symbol, exchange, interval, limit };
        if (options?.tickStep && options.tickStep > 0) params.tick_step = options.tickStep;
        if (options?.imbalanceRatio && options.imbalanceRatio > 0) params.imbalance_ratio = options.imbalanceRatio;
        if (options?.stackedCount && options.stackedCount >= 2) params.stacked_count = options.stackedCount;
        const response = await apiClient.get('/market-depth/orderflow/footprint', { params });
        return response.data;
    },
    getOrderflowRecentTrades: async (
        symbol: string,
        exchange: string,
        sinceMs?: number,
        limit: number = 1000
    ) => {
        const params: Record<string, any> = { symbol, exchange, limit };
        if (sinceMs !== undefined && Number.isFinite(sinceMs) && sinceMs > 0) {
            params.since_ms = Math.floor(sinceMs);
        }
        const response = await apiClient.get('/market-depth/orderflow/recent-trades', { params });
        return response.data;
    },
    getOrderflowCapabilities: async () => {
        const response = await apiClient.get('/market-depth/orderflow/capabilities');
        return response.data;
    }
};
