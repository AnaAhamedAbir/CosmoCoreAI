export interface GridOrder {
    id: number;
    price: number;
    side: 'buy' | 'sell';
    status: string;
    quantity?: number;
}

export interface GridBotRecord {
    id: number;
    pair: string;
    is_active: boolean;
    paper_balance_current?: number;
    paper_balance_initial?: number;
    is_paper_trading: boolean;
    total_profit?: number;
    pnl_percent?: number;
    exchange: string;
    api_key_id?: number | null;
    lower_limit: number;
    upper_limit: number;
    grid_count: number;
    amount_per_grid: number;
    orders?: GridOrder[];
}

export interface GridApiKey {
    id: number;
    name: string;
    exchange: string;
    is_enabled?: boolean;
}

export interface GridLogEntry {
    id: number;
    timestamp: string;
    message: string;
    type: 'info' | 'success' | 'warning' | 'error';
}

export type GridWsStatus = 'connected' | 'connecting' | 'disconnected';
