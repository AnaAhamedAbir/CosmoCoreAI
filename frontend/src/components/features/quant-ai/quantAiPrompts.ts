import { AppView } from '@/types';

export interface QuantAIStarterPrompt {
    label: string;
    prompt: string;
}

export const getQuickPromptsForView = (
    view: AppView,
    symbol: string,
    timeframe: string,
): QuantAIStarterPrompt[] => {
    const sym = symbol || 'BTC/USDT';
    const tf = timeframe || '15m';

    switch (view) {
        case AppView.MARKET:
        case AppView.ORDER_FLOW_HEATMAP:
        case AppView.MARKET_DEPTH:
            return [
                {
                    label: `Analyze ${sym} (${tf}) setup`,
                    prompt: `Analyze the current ${sym} setup on the ${tf} timeframe. Outline key confirmation criteria, invalidation levels, and risk sizing.`,
                },
                {
                    label: 'Orderflow & liquidity checklist',
                    prompt: `Give me an institutional orderflow & liquidity-wall checklist before entering a ${sym} position on ${tf}.`,
                },
                {
                    label: 'Draft Backtrader strategy',
                    prompt: `Design a disciplined trend + volatility filtered strategy idea for ${sym} on ${tf} that I can build in AI Foundry.`,
                },
            ];

        case AppView.BACKTESTER:
        case AppView.EVENT_DRIVEN:
            return [
                {
                    label: 'Audit my latest backtests',
                    prompt: 'Review my recent backtest results for Sharpe ratio, drawdown sustainability, and potential overfitting risks.',
                },
                {
                    label: 'Slippage & fee stress-test',
                    prompt: 'How should I configure commission, slippage, and walk-forward windows in Backtester to avoid false-positive curves?',
                },
                {
                    label: 'Improve risk-adjusted return',
                    prompt: 'Suggest concrete stop-loss, take-profit, and volatility filter refinements to lift Profit Factor without curve-fitting.',
                },
            ];

        case AppView.BOT_LAB:
        case AppView.GRID_BOT:
        case AppView.LEAD_LAG_BOT:
        case AppView.ARBITRAGE_BOT:
            return [
                {
                    label: 'Audit my active bots',
                    prompt: 'Audit my active bots and highlight any exposure, range, or drawdown risks I should address right now.',
                },
                {
                    label: `Grid bounds for ${sym}`,
                    prompt: `How should I size grid bounds, grid count, and capital per level for ${sym} based on ATR volatility?`,
                },
                {
                    label: 'Paper to live checklist',
                    prompt: 'Give me a pre-flight risk checklist before switching a profitable paper bot to live exchange capital.',
                },
            ];

        case AppView.PORTFOLIO:
            return [
                {
                    label: 'Diagnose portfolio risk',
                    prompt: 'Analyze my current portfolio equity, cash reserve ratio, and active bot exposure for concentration risk.',
                },
                {
                    label: 'Drawdown circuit breaker',
                    prompt: 'Recommend a daily & weekly max-drawdown allocation framework across spot, grid, and momentum bots.',
                },
                {
                    label: 'Rebalance plan',
                    prompt: 'How should I balance dry-powder stablecoins vs active strategy capital in the current market?',
                },
            ];

        case AppView.AI_FOUNDRY:
            return [
                {
                    label: 'Mean reversion prompt',
                    prompt: `Write a precise AI Foundry prompt for a Bollinger + RSI mean-reversion Backtrader strategy on ${sym} ${tf}.`,
                },
                {
                    label: 'Regime-filtered trend prompt',
                    prompt: 'Help me structure an EMA + ADX + ATR trailing stop strategy prompt that passes Backtrader AST validation cleanly.',
                },
                {
                    label: 'Avoid lookahead bias',
                    prompt: 'What common Backtrader mistakes cause lookahead bias or runtime errors in custom AI-generated strategies?',
                },
            ];

        case AppView.SENTIMENT_ENGINE:
        case AppView.LIQUIDATION_MAP:
        case AppView.MARKET_REGIME_CLASSIFIER:
        case AppView.TOKEN_UNLOCK_CALENDAR:
            return [
                {
                    label: 'Combine regime + execution',
                    prompt: 'How should I adapt my bot leverage and strategy selection across Trending, Ranging, and High-Volatility regimes?',
                },
                {
                    label: `Squeeze risk on ${sym}`,
                    prompt: `How do I pair Liquidation Map clusters and sentiment extremes to avoid getting caught in a stop-hunt on ${sym}?`,
                },
                {
                    label: 'Event risk playbook',
                    prompt: 'Give me a risk-reduction playbook around major token unlocks, CPI/FOMC releases, and funding spikes.',
                },
            ];

        default:
            return [
                {
                    label: 'Workspace briefing',
                    prompt: 'Give me a concise quantitative briefing on my current workspace state, active bots, and recent backtests.',
                },
                {
                    label: `Plan ${sym} trade thesis`,
                    prompt: `Help me structure a disciplined trade thesis and position-sizing plan for ${sym} (${tf}).`,
                },
                {
                    label: 'Workflow recommendation',
                    prompt: 'What is the cleanest end-to-end workflow in CosmoQuantAI from idea generation to paper validation and live bot deployment?',
                },
            ];
    }
};
