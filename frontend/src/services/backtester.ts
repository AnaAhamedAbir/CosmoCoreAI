import apiClient from './client';
import type { BacktestQuotaStatus, CustomStrategyItem } from '@/types';

export interface BacktestRequest {
    symbol: string;
    timeframe: string;
    secondary_timeframe?: string;
    strategy: string;
    initial_cash: number;
    start_date?: string;
    end_date?: string;
    params: Record<string, any>;
    custom_data_file?: string | null;
    commission?: number;
    slippage?: number;
    leverage?: number; // ✅ NEW
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
    indicator_id?: number;
    position_sizing?: 'percent' | 'risk_percent' | 'fixed_usd';
    position_size_value?: number;
    direction?: 'both' | 'long' | 'short';
}

export interface OptimizationRequest {
    symbol: string;
    timeframe: string;
    strategy: string;
    initial_cash: number;
    start_date?: string;
    end_date?: string;
    params: Record<string, { start: number; end: number; step: number }>;
    method: 'grid' | 'genetic';
    population_size?: number;
    generations?: number;
    commission?: number;
    slippage?: number;
    leverage?: number;
    opt_target?: string;
    min_trades?: number;
    custom_data_file?: string | null;
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
    position_sizing?: 'percent' | 'risk_percent' | 'fixed_usd';
    position_size_value?: number;
    direction?: 'both' | 'long' | 'short';
}

export interface BatchBacktestParams {
    strategies: string[];
    symbol: string;
    timeframe: string;
    initial_cash: number;
    start_date?: string;
    end_date?: string;
    commission?: number;
    slippage?: number;
    leverage?: number;
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
    position_sizing?: 'percent' | 'risk_percent' | 'fixed_usd';
    position_size_value?: number;
    direction?: 'both' | 'long' | 'short';
    custom_data_file?: string | null;
}

export interface WalkForwardRequest {
    symbol: string;
    timeframe: string;
    strategy: string;
    initial_cash: number;
    params: Record<string, any>;
    start_date: string;
    end_date: string;
    train_window_days: number;
    test_window_days: number;
    method?: string;
    population_size?: number;
    generations?: number;
    commission?: number;
    slippage?: number;
    leverage?: number;
    opt_target?: string;
    min_trades?: number;
    custom_data_file?: string | null;
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
    position_sizing?: 'percent' | 'risk_percent' | 'fixed_usd';
    position_size_value?: number;
    direction?: 'both' | 'long' | 'short';
}

// --- API Calls Updated with '/v1' prefix and correct router paths ---

export const runBacktestApi = async (payload: BacktestRequest) => {
    // আগে ছিল: '/backtest/run' -> এখন: '/v1/backtest/run'
    const response = await apiClient.post('/backtest/run', payload);
    return response.data;
};

export const runBatchBacktest = async (params: BatchBacktestParams) => {
    // আগে ছিল: '/backtest/batch-run' -> এখন: '/v1/backtest/batch-run'
    const response = await apiClient.post('/backtest/batch-run', params);
    return response.data;
};

export const runOptimizationApi = async (payload: OptimizationRequest) => {
    // আগে ছিল: '/backtest/optimize' -> এখন: '/v1/backtest/optimize'
    const response = await apiClient.post('/backtest/optimize', payload);
    return response.data;
};

export const runWalkForwardApi = async (payload: WalkForwardRequest) => {
    const response = await apiClient.post('/backtest/walk-forward', payload);
    return response.data;
};

export const getBacktestStatus = async (taskId: string) => {
    // আগে ছিল: `/backtest/status/${taskId}` -> এখন: `/v1/backtest/status/${taskId}`
    const response = await apiClient.get(`/backtest/status/${taskId}`);
    return response.data;
};

export const getTaskStatus = async (taskId: string) => {
    // এটি getBacktestStatus এর মতোই
    const response = await apiClient.get(`/backtest/status/${taskId}`);
    return response.data;
};

export const getExchangeList = async () => {
    // আগে ছিল: '/exchanges' -> এখন: '/v1/market-data/exchanges'
    const response = await apiClient.get('/market-data/exchanges');
    return response.data;
};

export const getExchangeMarkets = async (exchangeId: string) => {
    // আগে ছিল: `/markets/${exchangeId}` -> এখন: `/v1/market-data/markets/${exchangeId}`
    const response = await apiClient.get(`/market-data/markets/${exchangeId}`);
    return response.data;
};

export interface SaveCustomStrategyResponse {
    status: string;
    name: string;
    strategy_key: string;
    message: string;
    filename?: string;
}

export const saveCustomStrategy = async (
    name: string,
    code: string
): Promise<SaveCustomStrategyResponse> => {
    const response = await apiClient.post<SaveCustomStrategyResponse>('/strategies/save-custom', {
        name,
        code,
    });
    return response.data;
};

export const uploadStrategyFile = async (file: File): Promise<SaveCustomStrategyResponse> => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post<SaveCustomStrategyResponse>('/strategies/upload', formData, {
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    });
    return response.data;
};

export const uploadBacktestDataFile = async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    // আগে ছিল: '/backtest/upload-data' (যা ভুল ছিল)
    // এখন: '/v1/market-data/upload' (কারণ market_data.py তে upload হ্যান্ডলার আছে)
    const response = await apiClient.post('/market-data/upload', formData, {
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    });
    return response.data;
};

export const generateStrategy = async (prompt: string) => {
    // আগে ছিল: '/strategies/generate' -> এখন: '/v1/strategies/generate'
    const response = await apiClient.post('/strategies/generate', { prompt });
    return response.data;
};

export const fetchCustomStrategyList = async () => {
    // আগে ছিল: '/strategies/list' -> এখন: '/v1/strategies/list'
    const response = await apiClient.get('/strategies/list');
    return response.data;
};

export const fetchStrategyCode = async (strategyName: string) => {
    const response = await apiClient.get(`/strategies/source/${encodeURIComponent(strategyName)}`);
    return response.data;
};

export const revokeBacktestTask = async (taskId: string) => {
    const response = await apiClient.post(`/backtest/revoke/${encodeURIComponent(taskId)}`);
    return response.data;
};

export const downloadCandles = async (payload: { exchange: string; symbol: string; timeframe: string; start_date: string; end_date?: string }) => {
    const response = await apiClient.post('/backtest/download/candles', payload);
    return response.data;
};

export const downloadTrades = async (payload: { exchange: string; symbol: string; start_date: string; end_date?: string }) => {
    const response = await apiClient.post('/backtest/download/trades', payload);
    return response.data;
};

export const getDownloadStatus = async (taskId: string) => {
    const response = await apiClient.get(`/backtest/download/status/${encodeURIComponent(taskId)}`);
    return response.data;
};

export const syncMarketData = async (symbol: string, timeframe: string, start_date: string, end_date: string, exchange?: string) => {
    const response = await apiClient.post('/market-data/sync', null, {
        params: { symbol, timeframe, start_date, end_date, ...(exchange ? { exchange } : {}) }
    });
    return response.data;
};

export const fetchStandardStrategyParams = async () => {
    // আগে ছিল: '/strategies/standard-params' -> এখন: '/v1/strategies/standard-params'
    const response = await apiClient.get('/strategies/standard-params');
    return response.data;
};

// **নতুন ফাংশন** (আপনার লগের 404 এরর ফিক্স করার জন্য)
// ব্যাকএন্ডে এটি `backtest.py` তে `/trade-files` হিসেবে আছে
export const fetchTradeFiles = async () => {
    const response = await apiClient.get('/backtest/trade-files');
    return response.data;
};

export const convertData = async (payload: { filename: string; timeframe: string }) => {
    // আগে ভুল ছিল: '/v1/convert-data'
    // ✅ সঠিক রাউট: '/v1/backtest/convert-data'
    const response = await apiClient.post('/backtest/convert-data', payload);
    return response.data;
};


export const downloadBacktestReportApi = async (taskId: string) => {
    //আমরা ব্যবহার করি 'blob' টাইপ, কারণ এটি একটি PDF ফাইল
    const response = await apiClient.get(`/backtest/download-report/${taskId}`, {
        responseType: 'blob',
    });
    return response.data;
};

export const fetchBacktestHistory = async (limit = 30) => {
    const response = await apiClient.get('/backtest/history', { params: { limit } });
    return response.data;
};

export const fetchBacktestQuota = async (): Promise<BacktestQuotaStatus> => {
    const response = await apiClient.get<BacktestQuotaStatus>('/backtest/quota');
    return response.data;
};

export const fetchHistorySnapshot = async (taskId: string) => {
    const response = await apiClient.get(`/backtest/history/${encodeURIComponent(taskId)}/result`);
    return response.data;
};

export const fetchMyCustomStrategies = async (): Promise<CustomStrategyItem[]> => {
    const response = await apiClient.get<CustomStrategyItem[]>('/strategies/my-custom');
    return Array.isArray(response.data) ? response.data : [];
};

export const updateMyCustomStrategy = async (
    name: string,
    payload: { new_name?: string; code?: string }
): Promise<SaveCustomStrategyResponse> => {
    const response = await apiClient.put<SaveCustomStrategyResponse>(
        `/strategies/my-custom/${encodeURIComponent(name)}`,
        payload
    );
    return response.data;
};

export const duplicateMyCustomStrategy = async (
    name: string,
    newName?: string
): Promise<SaveCustomStrategyResponse> => {
    const response = await apiClient.post<SaveCustomStrategyResponse>(
        `/strategies/my-custom/${encodeURIComponent(name)}/duplicate`,
        newName ? { new_name: newName } : {}
    );
    return response.data;
};

export const deleteMyCustomStrategy = async (name: string): Promise<{ status: string; name: string; message: string }> => {
    const response = await apiClient.delete(`/strategies/my-custom/${encodeURIComponent(name)}`);
    return response.data;
};

export const backtestService = {
    runBacktest: runBacktestApi,
    runOptimization: runOptimizationApi,
    runWalkForward: runWalkForwardApi,
    runBatchBacktest: runBatchBacktest,
    getStatus: getTaskStatus,
    revokeTask: revokeBacktestTask,
    downloadReport: downloadBacktestReportApi,
    getHistory: fetchBacktestHistory,
    getQuota: fetchBacktestQuota,
    getHistorySnapshot: fetchHistorySnapshot,
};
