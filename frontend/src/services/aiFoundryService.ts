import apiClient from './client';
import {
    AIProviderInfo,
    ASTValidationResult,
    FoundryQuotaSummary,
    KnowledgeContextFile,
    OptimizationParamRange,
    SavedFoundryStrategy,
} from '@/pages/app/ai-foundry/types';

export interface ProvidersQuotaResponse {
    providers: AIProviderInfo[];
    quota: FoundryQuotaSummary;
}

export interface GenerateFoundryPayload {
    prompt: string;
    provider?: string;
    knowledge_files?: string[];
}

export interface GenerateFoundryResponse {
    code: string;
    validation: ASTValidationResult;
    class_name: string | null;
    inferred_params: Record<string, any>;
    provider_used: string;
}

export interface SaveFoundryStrategyPayload {
    name: string;
    code: string;
    prompt?: string;
    provider?: string;
    default_symbol?: string;
    default_timeframe?: string;
}

export interface RunFoundryBacktestPayload {
    strategy_name: string;
    code?: string;
    symbol: string;
    timeframe: string;
    initial_cash: number;
    start_date?: string;
    end_date?: string;
    params: Record<string, any>;
    commission?: number;
    slippage?: number;
    leverage?: number;
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
}

export interface RunFoundryOptimizePayload {
    strategy_name: string;
    code?: string;
    symbol: string;
    timeframe: string;
    initial_cash: number;
    start_date?: string;
    end_date?: string;
    params: Record<string, OptimizationParamRange>;
    method: 'grid' | 'genetic';
    population_size?: number;
    generations?: number;
    opt_target?: 'profit' | 'sharpe' | 'win_rate' | 'drawdown';
    min_trades?: number;
    commission?: number;
    slippage?: number;
    leverage?: number;
    stop_loss?: number;
    take_profit?: number;
    trailing_stop?: number;
}

export const aiFoundryService = {
    getProvidersAndQuota: async (): Promise<ProvidersQuotaResponse> => {
        const res = await apiClient.get('/ai-foundry/providers');
        return res.data;
    },

    generateStrategy: async (payload: GenerateFoundryPayload): Promise<GenerateFoundryResponse> => {
        const res = await apiClient.post('/ai-foundry/generate', payload);
        return res.data;
    },

    validateCode: async (code: string): Promise<ASTValidationResult> => {
        const res = await apiClient.post('/ai-foundry/validate', { code });
        return res.data;
    },

    listStrategies: async (): Promise<SavedFoundryStrategy[]> => {
        const res = await apiClient.get('/ai-foundry/strategies');
        return res.data?.strategies || [];
    },

    getStrategy: async (name: string): Promise<SavedFoundryStrategy> => {
        const res = await apiClient.get(`/ai-foundry/strategies/${encodeURIComponent(name)}`);
        return res.data;
    },

    saveStrategy: async (payload: SaveFoundryStrategyPayload): Promise<SavedFoundryStrategy> => {
        const res = await apiClient.post('/ai-foundry/strategies/save', payload);
        return res.data;
    },

    deleteStrategy: async (name: string): Promise<void> => {
        await apiClient.delete(`/ai-foundry/strategies/${encodeURIComponent(name)}`);
    },

    listKnowledgeFiles: async (): Promise<KnowledgeContextFile[]> => {
        const res = await apiClient.get('/ai-foundry/knowledge');
        return res.data?.files || [];
    },

    uploadKnowledgeFile: async (file: File): Promise<KnowledgeContextFile> => {
        const formData = new FormData();
        formData.append('file', file);
        const res = await apiClient.post('/ai-foundry/knowledge/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return res.data;
    },

    deleteKnowledgeFile: async (filename: string): Promise<void> => {
        await apiClient.delete(`/ai-foundry/knowledge/${encodeURIComponent(filename)}`);
    },

    runBacktest: async (payload: RunFoundryBacktestPayload): Promise<{ task_id: string; status: string; strategy_name: string }> => {
        const res = await apiClient.post('/ai-foundry/backtest', payload);
        return res.data;
    },

    runOptimization: async (payload: RunFoundryOptimizePayload): Promise<{ task_id: string; status: string; strategy_name: string }> => {
        const res = await apiClient.post('/ai-foundry/optimize', payload);
        return res.data;
    },

    getTaskStatus: async (taskId: string) => {
        const res = await apiClient.get(`/backtest/status/${encodeURIComponent(taskId)}`);
        return res.data;
    },

    revokeTask: async (taskId: string) => {
        const res = await apiClient.post(`/backtest/revoke/${encodeURIComponent(taskId)}`);
        return res.data;
    },

    getExchanges: async (): Promise<string[]> => {
        const res = await apiClient.get('/market-data/exchanges');
        return Array.isArray(res.data) ? res.data : [];
    },

    getMarkets: async (exchangeId: string): Promise<string[]> => {
        const res = await apiClient.get(`/market-data/markets/${encodeURIComponent(exchangeId)}`);
        return Array.isArray(res.data) ? res.data : [];
    },
};
