import apiClient from './client';

export interface ApiKeyPayload {
    exchange: string;
    name: string;
    api_key: string;
    secret_key: string;
    passphrase?: string;
}

export interface ExchangeBalanceResult {
    id: number;
    name: string;
    exchange: string;
    balances: Record<string, number>;
    total_usdt: number;
    error?: string;
}

export interface SyncBalanceResult {
    success: boolean;
    new_balance: number;
    message: string;
}

export interface ApiKeyHealthPermissions {
    read?: boolean | null;
    spot_trade?: boolean | null;
    futures_trade?: boolean | null;
    withdraw_enabled?: boolean | null;
    ip_restricted?: boolean | null;
}

export interface ApiKeyHealthResult {
    ok: boolean;
    exchange: string;
    latency_ms?: number | null;
    usdt_balance?: number | null;
    futures_usdt_balance?: number | null;
    position_mode?: string | null;
    permissions: ApiKeyHealthPermissions;
    security_status: 'safe' | 'verified' | 'warning' | 'error';
    warnings: string[];
    error_code?: string | null;
    error?: string | null;
}

export interface ApiKeyTestPayload {
    exchange: string;
    api_key: string;
    secret_key: string;
    passphrase?: string;
}

export const testApiKeyCredentials = async (payload: ApiKeyTestPayload): Promise<ApiKeyHealthResult> => {
    const response = await apiClient.post<ApiKeyHealthResult>('/users/api-keys/test', payload);
    return response.data;
};

export const checkApiKeyHealth = async (keyId: number): Promise<ApiKeyHealthResult> => {
    const response = await apiClient.post<ApiKeyHealthResult>(`/users/api-keys/${keyId}/health`);
    return response.data;
};

export interface AccountRiskGuardStatus {
    enabled: boolean;
    daily_max_loss_usd: number;
    action_on_breach: 'stop_all_keep_positions' | 'stop_all_close_positions';
    block_new_starts: boolean;
    include_paper_trades: boolean;
    utc_date: string;
    daily_realized_pnl_usd: number;
    daily_loss_used_usd: number;
    remaining_loss_budget_usd: number;
    loss_used_pct: number;
    is_tripped: boolean;
    tripped_at?: string | null;
    tripped_reason?: string | null;
    bots_stopped_on_breach: number;
}

export interface AccountRiskGuardUpdatePayload {
    enabled?: boolean;
    daily_max_loss_usd?: number;
    action_on_breach?: 'stop_all_keep_positions' | 'stop_all_close_positions';
    block_new_starts?: boolean;
    include_paper_trades?: boolean;
}

export const fetchAccountRiskGuard = async (): Promise<AccountRiskGuardStatus> => {
    const response = await apiClient.get<AccountRiskGuardStatus>('/users/risk-guard');
    return response.data;
};

export const updateAccountRiskGuard = async (
    payload: AccountRiskGuardUpdatePayload
): Promise<AccountRiskGuardStatus> => {
    const response = await apiClient.put<AccountRiskGuardStatus>('/users/risk-guard', payload);
    return response.data;
};

export const resetAccountRiskGuard = async (
    resetDailyPnl: boolean = true
): Promise<AccountRiskGuardStatus> => {
    const response = await apiClient.post<AccountRiskGuardStatus>('/users/risk-guard/reset', {
        reset_daily_pnl: resetDailyPnl,
    });
    return response.data;
};

export const fetchApiKeys = async () => {
    const response = await apiClient.get('/users/api-keys');
    return response.data;
};

const markPortfolioCacheDirty = () => {
    try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const k = sessionStorage.key(i);
            if (k && k.startsWith('cosmo_portfolio_v1:')) {
                sessionStorage.removeItem(k);
            }
        }
        sessionStorage.setItem('cosmo_portfolio_dirty', '1');
    } catch {
        // Ignore storage access errors
    }
};

export const saveApiKey = async (data: ApiKeyPayload) => {
    const response = await apiClient.post('/users/api-keys', data);
    markPortfolioCacheDirty();
    return response.data;
};

export const deleteApiKey = async (keyId: number) => {
    const response = await apiClient.delete(`/users/api-keys/${keyId}`);
    markPortfolioCacheDirty();
    return response.data;
};

/**
 * সব connected exchange থেকে real-time balance fetch করো।
 * প্রতিটি exchange-এর per-coin breakdown সহ total USDT দেখায়।
 */
export const fetchExchangeBalance = async (): Promise<ExchangeBalanceResult[]> => {
    const response = await apiClient.get<ExchangeBalanceResult[]>('/users/exchange-balance');
    return response.data;
};

/**
 * সব exchange balance sum করে user.balance DB-তে sync করো।
 * Dashboard Total Equity এই value দেখাবে।
 */
export const syncExchangeBalance = async (): Promise<SyncBalanceResult> => {
    const response = await apiClient.post<SyncBalanceResult>('/users/sync-balance');
    return response.data;
};
