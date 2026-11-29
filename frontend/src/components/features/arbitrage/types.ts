export interface LogEntry {
    id: number;
    timestamp: string;
    message: string;
    type: 'info' | 'success' | 'warning' | 'error';
}

export interface ApiKeyItem {
    id: number;
    name: string;
    exchange: string;
    is_enabled: boolean;
}

export interface SpreadSample {
    time: string;
    spread: number;
    priceA: number;
    priceB: number;
}

export interface ArbitrageOpportunityItem {
    symbol: string;
    name?: string;
    type: 'Bullish Divergence' | 'Bearish Divergence';
    price_change: number;
    sentiment: number;
    signal_strength: 'High' | 'Medium';
    action: 'Buy/Long' | 'Sell/Short';
}

export type WsConnectionStatus = 'connected' | 'connecting' | 'disconnected';
