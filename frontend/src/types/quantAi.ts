export interface QuantAIProvider {
    id: string;
    label: string;
    model: string;
    configured: boolean;
}

export interface QuantAIStatus {
    plan_tier: string;
    display_name: string;
    is_unlimited: boolean;
    live_context_enabled: boolean;
    provider_select_enabled: boolean;
    ai_calls_today: number;
    max_ai_calls_per_day: number | null;
    remaining_today: number | null;
    providers: QuantAIProvider[];
}

export interface QuantAIMarketContext {
    symbol?: string;
    exchange?: string;
    timeframe?: string;
    market_type?: string;
    current_view?: string;
    extra_metrics?: Record<string, string | number | boolean>;
}

export type QuantAIActionType =
    | 'open_foundry'
    | 'open_chart'
    | 'open_sentinel'
    | 'open_task_command'
    | 'open_bots'
    | 'open_backtester'
    | 'upgrade_pro';

export interface QuantAIActionCard {
    type: QuantAIActionType;
    label: string;
    description?: string;
    payload: Record<string, any>;
}

export interface QuantAIContextSummary {
    live_account_included?: boolean;
    badges?: string[];
}

export interface QuantAIMessage {
    id: number | string;
    session_id?: number;
    role: 'user' | 'assistant';
    content: string;
    provider_used?: string | null;
    context_summary?: QuantAIContextSummary;
    actions?: QuantAIActionCard[];
    created_at?: string;
    isStreaming?: boolean;
}

export interface QuantAISession {
    id: number;
    title: string;
    view_context?: string | null;
    symbol?: string | null;
    exchange?: string | null;
    timeframe?: string | null;
    provider_used?: string | null;
    created_at: string;
    updated_at?: string | null;
}

export interface QuantAISessionDetail {
    session: QuantAISession;
    messages: QuantAIMessage[];
}

export interface QuantAIChatRequestPayload {
    message: string;
    session_id?: number | null;
    provider?: string | null;
    include_live_context: boolean;
    market_context?: QuantAIMarketContext;
}
