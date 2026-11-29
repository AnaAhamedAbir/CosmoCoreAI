export interface AIProviderInfo {
    id: string;
    label: string;
    model: string;
    available: boolean;
}

export interface FoundryQuotaSummary {
    plan_tier: string;
    display_name: string;
    is_unlimited: boolean;
    usage: {
        backtests_this_month: number;
        ai_calls_today: number;
    };
    limits: {
        max_backtests_per_month: number | null;
        max_ai_calls_per_day: number | null;
    };
}

export interface OptimizableParamConfig {
    type: 'number' | 'boolean' | 'text';
    label: string;
    default: number | boolean | string;
    min?: number;
    max?: number;
    step?: number;
}

export interface ASTValidationResult {
    valid: boolean;
    errors: string[];
    warnings: string[];
    class_name: string | null;
    inferred_params: Record<string, OptimizableParamConfig>;
}

export interface SavedFoundryStrategy {
    name: string;
    filename: string;
    class_name: string | null;
    prompt: string;
    provider: string;
    default_symbol: string;
    default_timeframe: string;
    inferred_params: Record<string, OptimizableParamConfig>;
    updated_at?: string;
    code?: string;
    validation?: ASTValidationResult;
}

export interface KnowledgeContextFile {
    filename: string;
    size_bytes: number;
    updated_at: string;
    kind: 'csv' | 'notes';
    summary: string;
    rows: number | null;
    columns: string[];
}

export interface OptimizationParamRange {
    start: number;
    end: number;
    step: number;
}

export interface FoundryBacktestConfig {
    exchange: string;
    symbol: string;
    timeframe: string;
    startDate: string;
    endDate: string;
    initialCash: number;
    commission: number;
    leverage: number;
    stopLoss: number;
    takeProfit: number;
}

export interface EquityPoint {
    time: number;
    value: number;
}

export interface ClosedTradeItem {
    id?: number;
    entry_time?: number;
    exit_time?: number;
    side?: string;
    entry_price?: number;
    exit_price?: number;
    size?: number;
    pnl?: number;
    pnl_net?: number;
    return_pct?: number;
    pnl_percent?: number;
    duration_bars?: number;
    duration_seconds?: number;
    mae_pct?: number;
    mfe_pct?: number;
}

export interface RealBacktestResult {
    status: string;
    symbol: string;
    strategy: string;
    initial_cash: number;
    final_value: number;
    profit_percent: number;
    total_candles: number;
    total_trades: number;
    advanced_metrics: {
        sharpe?: number;
        sortino?: number;
        max_drawdown?: number;
        win_rate?: number;
        profit_factor?: number;
        cagr?: number;
        calmar?: number;
    };
    trade_analysis?: {
        total_closed?: number;
        total_won?: number;
        total_lost?: number;
        win_rate?: number;
        net_profit?: number;
    };
    equity_curve?: EquityPoint[];
    benchmark_curve?: EquityPoint[];
    closed_trades?: ClosedTradeItem[];
    message?: string;
    error?: string;
}

export interface RealOptimizationRow {
    params: Record<string, number>;
    profitPercent: number;
    maxDrawdown: number;
    sharpeRatio: number;
    winRate: number;
    total_trades: number;
    final_value: number;
}
