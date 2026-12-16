export type PlatformModuleId =
    | 'wallhunter'
    | 'ml-studio'
    | 'sentiment-ai'
    | 'backtester'
    | 'liquidation-map'
    | 'ai-builder'
    | 'bots'
    | 'manual-api';

export interface PlatformModule {
    id: PlatformModuleId;
    name: string;
    shortName: string;
    badge: string;
    category: 'Orderflow' | 'Machine Learning' | 'Intelligence' | 'Simulation' | 'Automation' | 'Execution';
    headline: string;
    summary: string;
    shortDescription: string;
    bullets: string[];
    accentColor: 'cyan' | 'violet' | 'emerald' | 'blue' | 'amber' | 'rose';
    ctaLabel: string;
    secondaryAction?: {
        label: string;
        targetId: string;
        presetId?: string;
    };
    keyMetric: {
        label: string;
        value: string;
    };
}

export const PLATFORM_MODULES: PlatformModule[] = [
    {
        id: 'wallhunter',
        name: 'WallHunter Bot',
        shortName: 'WallHunter Bot',
        badge: 'L2 OrderFlow & Liquidity Radar',
        category: 'Orderflow',
        headline: 'See Institutional Bid & Ask Walls Before Price Reacts.',
        summary:
            'Track live order-book liquidity clusters, resting whale walls, spoofing shifts, and absorption sweeps directly overlaid on an interactive OrderFlow Heatmap with automated WallHunter execution.',
        shortDescription: 'L2 OrderFlow Heatmap, resting liquidity walls & automated sweep triggers.',
        bullets: [
            'Real-time bid/ask liquidity magnet detection across major perpetual venues',
            'OrderFlow Heatmap canvas with multi-chart slots & drag-to-adjust brackets',
            'Automated liquidity-sweep entry triggers paired with Smart Chase SL',
        ],
        accentColor: 'cyan',
        ctaLabel: 'Launch WallHunter',
        secondaryAction: { label: 'Inspect Live Chart', targetId: 'homepage_chart_card' },
        keyMetric: { label: 'L2 Depth Feed', value: 'Real-Time' },
    },
    {
        id: 'ml-studio',
        name: 'ML Trading Studio',
        shortName: 'ML Studio',
        badge: 'AutoML • XGBoost • SHAP',
        category: 'Machine Learning',
        headline: 'Train Institutional Ensemble Models — Zero Boilerplate.',
        summary:
            'Build, evaluate, and deploy custom machine learning trading models for Crypto and Forex using Random Forest, XGBoost, AutoML + SHAP feature selection, and Aether GodMode order-flow features.',
        shortDescription: 'AutoML ensemble training with SHAP feature ranking & GodMode L2 inputs.',
        bullets: [
            'Train on 100k+ historical rows with L2 order-book & market-structure features',
            'Automated XGBoost + SHAP feature importance selection to cut noise',
            'Dedicated Crypto & Forex training pipelines deployable straight to Bot Lab',
        ],
        accentColor: 'violet',
        ctaLabel: 'Open ML Studio',
        secondaryAction: { label: 'See Workflow', targetId: 'platform-workflow' },
        keyMetric: { label: 'Model Pipelines', value: 'Crypto + FX' },
    },
    {
        id: 'sentiment-ai',
        name: 'Sentiment AI',
        shortName: 'Sentiment AI',
        badge: 'NLP & Smart Money Divergence',
        category: 'Intelligence',
        headline: 'Spot Smart Money Divergence Against Crowd Emotion.',
        summary:
            'Combine real-time news NLP polarity, Fear & Greed market regime scoring, and smart-money positioning to catch bullish or bearish divergences before retail crowds react.',
        shortDescription: 'Multi-source NLP scoring, Fear & Greed gauge & smart-money divergence alerts.',
        bullets: [
            'Live multi-source headline NLP polarity scoring with instant market wire',
            'Automated Bullish & Bearish Smart Money vs. Retail divergence alerts',
            'Unified Fear & Greed + Regime score usable as a bot execution filter',
        ],
        accentColor: 'emerald',
        ctaLabel: 'Explore Sentiment AI',
        secondaryAction: { label: 'Try Sentiment Preset', targetId: 'ai-strategy-demo', presetId: 'sentiment' },
        keyMetric: { label: 'Regime Engine', value: '24/7 NLP' },
    },
    {
        id: 'backtester',
        name: 'Quant Backtester',
        shortName: 'Backtester',
        badge: 'Multi-Regime Simulation',
        category: 'Simulation',
        headline: 'Stress-Test Every Edge Before Risking a Single Dollar.',
        summary:
            'Run parallel historical and event-driven simulations with realistic exchange fees, slippage modeling, drawdown profiling, and benchmark equity curves across multi-year feeds.',
        shortDescription: 'Parallel & event-driven backtesting with Sharpe, PF, drawdown & slippage.',
        bullets: [
            'Full equity-curve comparison against Buy & Hold with regime breakdowns',
            'Institutional KPIs: Sharpe ratio, profit factor, max drawdown & win rate',
            'One-click promotion from validated backtest to Paper or Live cloud bots',
        ],
        accentColor: 'blue',
        ctaLabel: 'Start Backtesting',
        secondaryAction: { label: 'Compile ML Strategy', targetId: 'ai-strategy-demo', presetId: 'ml_regime' },
        keyMetric: { label: 'Fee & Slippage', value: 'Modeled' },
    },
    {
        id: 'liquidation-map',
        name: 'Liquidation Map',
        shortName: 'Liquidation Map',
        badge: 'Standard & GodMode Pools',
        category: 'Intelligence',
        headline: 'Locate High-Leverage Cascade Zones With Precision.',
        summary:
            'Visualize resting long and short liquidation pools across key leverage tiers with both Standard and GodMode real-time streams, enriched by Open Interest and Funding Rate telemetry.',
        shortDescription: 'Real-time Standard & GodMode leveraged liquidation heatmaps + OI & Funding.',
        bullets: [
            'Switch instantly between Standard overview and GodMode high-density pool streams',
            'Track live Open Interest shifts and Funding Rate extremes alongside price',
            'Identify stop-hunt magnets to time entries and avoid crowded traps',
        ],
        accentColor: 'amber',
        ctaLabel: 'Open Liquidation Map',
        secondaryAction: { label: 'View Market Summary', targetId: 'homepage_chart_card' },
        keyMetric: { label: 'Pool Horizons', value: 'GodMode Live' },
    },
    {
        id: 'ai-builder',
        name: 'AI Strategy Builder',
        shortName: 'AI Builder',
        badge: 'Prompt -> Python & Visual Nodes',
        category: 'Automation',
        headline: 'Turn Plain-English Trade Ideas Into Clean Quant Code.',
        summary:
            'Describe your indicators, WallHunter filters, and risk brackets in natural language — or wire blocks visually — to synthesize backtest-ready Python CosmoStrategy and PineScript blueprints.',
        shortDescription: 'Natural-language AI Foundry, visual node builder & PineScript studio.',
        bullets: [
            'Instant natural-language to structured Python CosmoStrategy compilation',
            'Visual node strategy builder + PineScript studio for custom indicators',
            'Built-in Smart Chase SL, split take-profit, and breakeven templates',
        ],
        accentColor: 'cyan',
        ctaLabel: 'Open AI Foundry',
        secondaryAction: { label: 'Try Live Sandbox', targetId: 'ai-strategy-demo', presetId: 'wallhunter' },
        keyMetric: { label: 'Code Synthesis', value: 'Instant' },
    },
    {
        id: 'bots',
        name: 'Automated Bots',
        shortName: 'Cloud Bots',
        badge: '24/7 Cloud Bot Laboratory',
        category: 'Automation',
        headline: 'Deploy Multi-Strategy Cloud Bots Around the Clock.',
        summary:
            'Orchestrate Grid, Arbitrage, Lead-Lag, WallHunter, and Forex bots from one cloud Bot Laboratory — with isolated Paper/Live modes, daily circuit breakers, and Smart Chase protection.',
        shortDescription: 'Grid, Arbitrage, Lead-Lag, WallHunter & Forex bots running 24/7 in cloud.',
        bullets: [
            'Dedicated engines for Grid, Cross-Venue Arbitrage, Lead-Lag & Forex',
            'Zero-risk Paper Trading sandbox before switching to live exchange execution',
            'Adaptive Smart Chase trailing SL, split TPs & automatic breakeven shifts',
        ],
        accentColor: 'emerald',
        ctaLabel: 'Launch Bot Lab',
        secondaryAction: { label: 'See Execution Flow', targetId: 'platform-workflow' },
        keyMetric: { label: 'Cloud Workers', value: '99.98% Up' },
    },
    {
        id: 'manual-api',
        name: 'Manual API Trading',
        shortName: 'Manual API',
        badge: 'Direct Exchange API Terminal',
        category: 'Execution',
        headline: 'Institutional Manual Execution Across Your Exchanges.',
        summary:
            'Trade directly via encrypted trade-only API keys with an interactive L2 order book, SmartOrderForm, visual chart drag-brackets, fast balance sync, and automatic risk protection.',
        shortDescription: 'Trade-only API terminal with L2 book, SmartOrderForm & drag brackets.',
        bullets: [
            'Sub-15ms order routing to Binance, Bybit, OKX, Kraken, Coinbase & more',
            'SmartOrderForm with multi-tranche Split TPs and Smart Chase trailing stops',
            'Non-custodial trade-only API keys — withdrawals are strictly disabled',
        ],
        accentColor: 'rose',
        ctaLabel: 'Open API Terminal',
        secondaryAction: { label: 'Inspect Live Chart', targetId: 'homepage_chart_card' },
        keyMetric: { label: 'Order Routing', value: '< 15ms' },
    },
];

export type MarketCategory = 'crypto' | 'forex' | 'indices';

export interface MarketSummaryAsset {
    id: string;
    symbol: string;
    displayPair: string;
    name: string;
    tvSymbol: string;
    price: string;
    changePct: number;
    signalTag: string;
    signalBullish: boolean;
    sparklinePoints: string;
}

export const MARKET_SUMMARY_TABS: { id: MarketCategory; label: string }[] = [
    { id: 'crypto', label: 'Crypto Perpetuals' },
    { id: 'forex', label: 'Major Forex' },
    { id: 'indices', label: 'Global Indices' },
];

export const MARKET_SUMMARY_ASSETS: Record<MarketCategory, MarketSummaryAsset[]> = {
    crypto: [
        {
            id: 'btc',
            symbol: 'BTCUSDT',
            displayPair: 'BTC / USDT',
            name: 'Bitcoin Perp',
            tvSymbol: 'BINANCE:BTCUSDT',
            price: '$97,420.50',
            changePct: 2.34,
            signalTag: 'Bid Wall $6.2M',
            signalBullish: true,
            sparklinePoints: '0,22 14,19 28,21 42,14 56,16 70,9 84,11 100,4',
        },
        {
            id: 'eth',
            symbol: 'ETHUSDT',
            displayPair: 'ETH / USDT',
            name: 'Ethereum Perp',
            tvSymbol: 'BINANCE:ETHUSDT',
            price: '$3,685.20',
            changePct: 1.82,
            signalTag: 'Ask Cluster',
            signalBullish: false,
            sparklinePoints: '0,20 14,22 28,17 42,15 56,18 70,12 84,10 100,8',
        },
        {
            id: 'sol',
            symbol: 'SOLUSDT',
            displayPair: 'SOL / USDT',
            name: 'Solana Perp',
            tvSymbol: 'BINANCE:SOLUSDT',
            price: '$244.60',
            changePct: 4.15,
            signalTag: 'Sweep Reclaim',
            signalBullish: true,
            sparklinePoints: '0,25 14,23 28,19 42,20 56,13 70,9 84,6 100,3',
        },
        {
            id: 'bnb',
            symbol: 'BNBUSDT',
            displayPair: 'BNB / USDT',
            name: 'BNB Perp',
            tvSymbol: 'BINANCE:BNBUSDT',
            price: '$658.40',
            changePct: -0.48,
            signalTag: 'Liq Pool Below',
            signalBullish: false,
            sparklinePoints: '0,10 14,12 28,9 42,14 56,16 70,15 84,19 100,18',
        },
    ],
    forex: [
        {
            id: 'eurusd',
            symbol: 'EURUSD',
            displayPair: 'EUR / USD',
            name: 'Euro / US Dollar',
            tvSymbol: 'FX:EURUSD',
            price: '1.0842',
            changePct: 0.36,
            signalTag: 'ML Regime: Trend',
            signalBullish: true,
            sparklinePoints: '0,21 14,20 28,18 42,19 56,14 70,13 84,9 100,7',
        },
        {
            id: 'gbpusd',
            symbol: 'GBPUSD',
            displayPair: 'GBP / USD',
            name: 'British Pound',
            tvSymbol: 'FX:GBPUSD',
            price: '1.2715',
            changePct: 0.24,
            signalTag: 'Smart Money Buy',
            signalBullish: true,
            sparklinePoints: '0,19 14,22 28,17 42,16 56,14 70,15 84,11 100,9',
        },
        {
            id: 'usdjpy',
            symbol: 'USDJPY',
            displayPair: 'USD / JPY',
            name: 'US Dollar / Yen',
            tvSymbol: 'FX:USDJPY',
            price: '153.48',
            changePct: -0.52,
            signalTag: 'Sentiment Bear',
            signalBullish: false,
            sparklinePoints: '0,8 14,9 28,12 42,11 56,16 70,18 84,21 100,23',
        },
        {
            id: 'xauusd',
            symbol: 'XAUUSD',
            displayPair: 'XAU / USD',
            name: 'Gold Spot',
            tvSymbol: 'OANDA:XAUUSD',
            price: '$2,684.30',
            changePct: 0.91,
            signalTag: 'Breakout Signal',
            signalBullish: true,
            sparklinePoints: '0,24 14,21 28,18 42,17 56,13 70,11 84,8 100,5',
        },
    ],
    indices: [
        {
            id: 'ndx',
            symbol: 'NDX',
            displayPair: 'US100 / NDX',
            name: 'Nasdaq 100',
            tvSymbol: 'NASDAQ:NDX',
            price: '21,185.40',
            changePct: 1.14,
            signalTag: 'Risk-On Flow',
            signalBullish: true,
            sparklinePoints: '0,22 14,20 28,18 42,15 56,16 70,11 84,8 100,5',
        },
        {
            id: 'spx',
            symbol: 'SPX',
            displayPair: 'US500 / SPX',
            name: 'S&P 500',
            tvSymbol: 'SP:SPX',
            price: '6,012.80',
            changePct: 0.68,
            signalTag: 'Low Vol Uptrend',
            signalBullish: true,
            sparklinePoints: '0,21 14,19 28,19 42,16 56,14 70,12 84,10 100,7',
        },
        {
            id: 'dxy',
            symbol: 'DXY',
            displayPair: 'DXY Index',
            name: 'US Dollar Index',
            tvSymbol: 'TVC:DXY',
            price: '105.62',
            changePct: -0.31,
            signalTag: 'Macro Headwind',
            signalBullish: false,
            sparklinePoints: '0,9 14,11 28,10 42,14 56,16 70,17 84,20 100,21',
        },
        {
            id: 'vix',
            symbol: 'VIX',
            displayPair: 'CBOE VIX',
            name: 'Volatility Index',
            tvSymbol: 'TVC:VIX',
            price: '14.28',
            changePct: -3.45,
            signalTag: 'Calm Regime',
            signalBullish: true,
            sparklinePoints: '0,6 14,9 28,11 42,15 56,17 70,19 84,22 100,24',
        },
    ],
};

export interface StrategyPreset {
    id: string;
    label: string;
    moduleTag: string;
    prompt: string;
    metrics: { winRate: string; profitFactor: string; maxDrawdown: string };
    code: string;
}

export const STRATEGY_PRESETS: StrategyPreset[] = [
    {
        id: 'wallhunter',
        label: 'WallHunter Liquidity Sweep',
        moduleTag: 'WallHunter Bot',
        prompt: 'Enter long on BTC/USDT when a bid liquidity sweep absorbs sell pressure below VWAP, with Smart Chase SL and 2R split TP.',
        metrics: { winRate: '64.2%', profitFactor: '2.18', maxDrawdown: '-6.4%' },
        code: `class WallHunterLiquiditySweep(CosmoStrategy):
    symbol = "BTC/USDT"
    timeframe = "15m"
    chase_sl_atr = 1.25

    def on_bar(self, bar, orderbook):
        sweep = orderbook.detect_liquidity_sweep(side="bid", min_usd=1_500_000)
        reclaim = bar.close > self.vwap(bar)
        if sweep and reclaim and not self.position:
            stop_price = bar.low - (1.25 * self.atr(14))
            self.enter_long(size_pct=2.0, stop_loss=stop_price, smart_chase=True)
            self.set_split_tp(tp1_rr=1.5, tp2_rr=2.5, move_sl_be_on_tp1=True)`,
    },
    {
        id: 'liquidation',
        label: 'Liquidation Cascade Reversal',
        moduleTag: 'Liquidation Map',
        prompt: 'Fade SOL/USDT after a $5M+ long liquidation pool clears on GodMode stream while funding turns negative and RSI rebounds above 32.',
        metrics: { winRate: '62.8%', profitFactor: '2.34', maxDrawdown: '-7.1%' },
        code: `class LiquidationCascadeReversal(CosmoStrategy):
    symbol = "SOL/USDT"
    timeframe = "5m"

    def on_bar(self, bar, liq_stream):
        cleared = liq_stream.godmode_cluster_cleared(side="long", min_usd=5_000_000)
        funding_neg = liq_stream.funding_rate < 0.0
        rsi_reclaim = self.rsi(bar.close, 14) > 32
        if cleared and funding_neg and rsi_reclaim and not self.position:
            self.enter_long(size_pct=1.75, smart_chase=True)
            self.set_split_tp(tp1_rr=1.8, tp2_rr=3.0, move_sl_be_on_tp1=True)`,
    },
    {
        id: 'sentiment',
        label: 'Sentiment AI Divergence',
        moduleTag: 'Sentiment AI',
        prompt: 'Long ETH/USDT on 1h when Smart Money flow diverges bullish against Fear & Greed below 40 and EMA(21) turns upward.',
        metrics: { winRate: '61.5%', profitFactor: '2.04', maxDrawdown: '-6.9%' },
        code: `class SentimentSmartMoneyDivergence(CosmoStrategy):
    symbol = "ETH/USDT"
    timeframe = "1h"

    def on_bar(self, bar, sentiment):
        bull_div = sentiment.smart_money_score > 0.18 and sentiment.fear_greed < 40
        trend_up = self.ema(bar.close, 21) > self.ema(bar.close, 55)
        if bull_div and trend_up and not self.position:
            self.enter_long(size_pct=2.0, trailing_stop_pct=1.6, smart_chase=True)
        elif self.position and sentiment.fear_greed > 72:
            self.close_position()`,
    },
    {
        id: 'ml_regime',
        label: 'ML Studio Regime Breakout',
        moduleTag: 'ML Trading Studio',
        prompt: 'Deploy trained XGBoost + SHAP regime model on BTC/USDT 1h when probability exceeds 0.72 and volatility expands.',
        metrics: { winRate: '65.4%', profitFactor: '2.42', maxDrawdown: '-5.8%' },
        code: `class MlStudioRegimeBreakout(CosmoStrategy):
    symbol = "BTC/USDT"
    timeframe = "1h"
    model_id = "xgboost_aether_godmode_v4"

    def on_bar(self, bar, features):
        prob_up = self.ml_predict(self.model_id, features.top_shap())
        vol_expand = self.atr(14) > self.sma(self.atr_series(14), 20)
        if prob_up >= 0.72 and vol_expand and not self.position:
            self.enter_long(size_pct=2.0, smart_chase=True)
            self.set_split_tp(tp1_rr=1.5, tp2_rr=2.8, move_sl_be_on_tp1=True)`,
    },
];
