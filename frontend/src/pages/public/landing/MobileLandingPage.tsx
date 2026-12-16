import React, { useEffect, useRef, useState } from 'react';
import {
    Activity,
    ArrowRight,
    ArrowUpRight,
    Bot,
    BrainCircuit,
    Calendar,
    Check,
    CheckCircle2,
    Copy,
    Flame,
    Globe,
    LineChart,
    Radar,
    ShieldCheck,
    Sparkles,
    Terminal,
    TrendingUp,
    Zap,
} from 'lucide-react';
import MarketTicker from '@/components/features/market/MarketTicker';
import { useToast } from '@/context/ToastContext';
import { loadTradingViewScript } from '@/utils/tradingViewLoader';
import type { PublicView } from '../PublicWebsite';
import type { BriefingTopic } from '../PublicBriefingModal';
import {
    MARKET_SUMMARY_ASSETS,
    MARKET_SUMMARY_TABS,
    MarketCategory,
    PLATFORM_MODULES,
    PlatformModuleId,
    STRATEGY_PRESETS,
    StrategyPreset,
} from './landingData';
import { MarketWireTicker } from './MarketWireTicker';
import { renderHighlightedPython } from './AIStrategySandbox';

const MOBILE_MODULE_ICONS: Record<PlatformModuleId, React.ReactNode> = {
    wallhunter: <Radar className="w-4 h-4 text-cyan-400" />,
    'ml-studio': <BrainCircuit className="w-4 h-4 text-violet-400" />,
    'sentiment-ai': <TrendingUp className="w-4 h-4 text-[#089981]" />,
    backtester: <LineChart className="w-4 h-4 text-[#5B8DEF]" />,
    'liquidation-map': <Flame className="w-4 h-4 text-amber-400" />,
    'ai-builder': <Sparkles className="w-4 h-4 text-cyan-300" />,
    bots: <Bot className="w-4 h-4 text-emerald-400" />,
    'manual-api': <Terminal className="w-4 h-4 text-rose-400" />,
};

const MOBILE_SCANNER_SIGNALS = [
    { pair: 'BTC/USDT', tvSymbol: 'BINANCE:BTCUSDT', signal: 'BID ABSORPTION', conf: '88%', long: true },
    { pair: 'SOL/USDT', tvSymbol: 'BINANCE:SOLUSDT', signal: 'LIQ SWEEP', conf: '92%', long: true },
    { pair: 'ETH/USDT', tvSymbol: 'BINANCE:ETHUSDT', signal: 'ASK CLUSTER', conf: '79%', long: false },
    { pair: 'XAU/USD', tvSymbol: 'OANDA:XAUUSD', signal: 'REGIME BREAK', conf: '85%', long: true },
];

const MOBILE_WORKFLOW = [
    {
        step: '01',
        title: 'Market Intelligence',
        desc: 'Detect resting liquidity walls, liquidation clusters & smart-money sentiment.',
        modules: [
            { id: 'wallhunter' as PlatformModuleId, label: 'WallHunter' },
            { id: 'liquidation-map' as PlatformModuleId, label: 'Liq Map' },
            { id: 'sentiment-ai' as PlatformModuleId, label: 'Sentiment' },
        ],
    },
    {
        step: '02',
        title: 'Quant Engineering',
        desc: 'Train AutoML + SHAP models, synthesize AI strategies & run slippage-modeled backtests.',
        modules: [
            { id: 'ml-studio' as PlatformModuleId, label: 'ML Studio' },
            { id: 'ai-builder' as PlatformModuleId, label: 'AI Builder' },
            { id: 'backtester' as PlatformModuleId, label: 'Backtester' },
        ],
    },
    {
        step: '03',
        title: 'Precision Execution',
        desc: 'Run 24/7 Cloud Bots or trade manually via encrypted trade-only APIs with Smart Chase SL.',
        modules: [
            { id: 'bots' as PlatformModuleId, label: 'Cloud Bots' },
            { id: 'manual-api' as PlatformModuleId, label: 'Manual API' },
        ],
    },
];

const SUPPORTED_VENUES = [
    'Binance',
    'Bybit',
    'OKX',
    'Coinbase',
    'Kraken',
    'Bitfinex',
    'Alpaca',
    'Interactive Brokers',
];

const compileMobilePrompt = (rawPrompt: string): StrategyPreset => {
    const p = rawPrompt.toLowerCase();
    if (p.includes('wall') || p.includes('sweep') || p.includes('heatmap')) return STRATEGY_PRESETS[0];
    if (p.includes('liquidat') || p.includes('cascade') || p.includes('godmode')) return STRATEGY_PRESETS[1];
    if (p.includes('sentiment') || p.includes('fear') || p.includes('divergence')) return STRATEGY_PRESETS[2];
    if (p.includes('ml') || p.includes('xgboost') || p.includes('shap') || p.includes('regime')) {
        return STRATEGY_PRESETS[3];
    }
    const pairMatch = rawPrompt.toUpperCase().match(/\b(BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|SUI|EURUSD|XAUUSD)\b/);
    const pair = pairMatch ? (pairMatch[1].length > 4 ? pairMatch[1] : `${pairMatch[1]}/USDT`) : 'BTC/USDT';
    return {
        id: 'custom',
        label: 'Custom Blueprint',
        moduleTag: 'AI Builder',
        prompt: rawPrompt,
        metrics: { winRate: '60.8%', profitFactor: '1.97', maxDrawdown: '-7.5%' },
        code: `class CustomMobileStrategy(CosmoStrategy):
    symbol = "${pair}"
    timeframe = "15m"

    def on_bar(self, bar):
        if self.rsi(bar.close, 14) < 30 and not self.position:
            self.enter_long(size_pct=1.5, smart_chase=True)
            self.set_split_tp(tp1_rr=1.5, tp2_rr=2.5, move_sl_be_on_tp1=True)`,
    };
};

/* ============================================================================
   Compact 9:16 Thermal-Safe Interactive Module Previews (Zero blur / Zero ping)
   ============================================================================ */
const MobileModulePreview: React.FC<{
    moduleId: PlatformModuleId;
    onJumpSandbox: (presetId: string) => void;
}> = ({ moduleId, onJumpSandbox }) => {
    const [whPair, setWhPair] = useState<'BTC' | 'SOL'>('BTC');
    const [mlModel, setMlModel] = useState<'XGBoost' | 'RF' | 'LGBM'>('XGBoost');
    const [liqMode, setLiqMode] = useState<'Standard' | 'GodMode'>('GodMode');
    const [botMode, setBotMode] = useState<'Paper' | 'Live'>('Live');
    const [apiSide, setApiSide] = useState<'Long' | 'Short'>('Long');

    switch (moduleId) {
        case 'wallhunter': {
            const rows =
                whPair === 'BTC'
                    ? [
                          { p: '$98,450', v: '$4.8M', pct: 86, side: 'ask', tag: 'ASK WALL' },
                          { p: '$97,420', v: 'MARK', pct: 100, side: 'mark', tag: 'LIVE' },
                          { p: '$96,920', v: '$6.2M', pct: 95, side: 'bid', tag: 'BID WALL' },
                      ]
                    : [
                          { p: '$252.40', v: '$2.9M', pct: 78, side: 'ask', tag: 'ASK WALL' },
                          { p: '$244.60', v: 'MARK', pct: 100, side: 'mark', tag: 'LIVE' },
                          { p: '$238.50', v: '$5.0M', pct: 94, side: 'bid', tag: 'WHALE BID' },
                      ];
            return (
                <div className="space-y-2.5 font-mono text-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] text-cyan-300 font-bold">WALLHUNTER L2 DEPTH</span>
                        <div className="flex gap-1 bg-black/50 p-0.5 rounded-lg border border-white/10">
                            {(['BTC', 'SOL'] as const).map((p) => (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => setWhPair(p)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        whPair === p ? 'bg-[#2962FF] text-white' : 'text-slate-400'
                                    }`}
                                >
                                    {p}
                                </button>
                            ))}
                        </div>
                    </div>
                    {rows.map((r) =>
                        r.side === 'mark' ? (
                            <div
                                key={r.p}
                                className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#2962FF]/15 border border-[#2962FF]/45 text-white"
                            >
                                <span className="font-bold">{r.p}</span>
                                <span className="text-[10px] text-blue-300">{r.tag} • Smart Chase Armed</span>
                            </div>
                        ) : (
                            <div
                                key={r.p}
                                className="relative overflow-hidden rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 flex items-center justify-between"
                            >
                                <div
                                    className={`absolute inset-y-0 left-0 ${
                                        r.side === 'ask' ? 'bg-[#F23645]/20' : 'bg-[#089981]/20'
                                    }`}
                                    style={{ width: `${r.pct}%` }}
                                />
                                <span
                                    className={`relative z-10 font-bold ${
                                        r.side === 'ask' ? 'text-rose-300' : 'text-emerald-300'
                                    }`}
                                >
                                    {r.p}
                                </span>
                                <span className="relative z-10 text-[10px] text-slate-300">{r.tag}</span>
                                <span className="relative z-10 font-bold text-white">{r.v}</span>
                            </div>
                        )
                    )}
                </div>
            );
        }

        case 'ml-studio': {
            const acc = mlModel === 'XGBoost' ? '68.4%' : mlModel === 'RF' ? '65.9%' : '67.2%';
            return (
                <div className="space-y-2.5 font-mono text-xs">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex gap-1">
                            {(['XGBoost', 'RF', 'LGBM'] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setMlModel(m)}
                                    className={`px-2 py-1 rounded-md text-[10px] font-bold border ${
                                        mlModel === m
                                            ? 'bg-violet-500/20 border-violet-400/50 text-white'
                                            : 'bg-white/5 border-white/10 text-slate-400'
                                    }`}
                                >
                                    {m}
                                </button>
                            ))}
                        </div>
                        <span className="text-[10px] text-[#089981] font-bold">{acc} OOS</span>
                    </div>
                    {[
                        { n: 'Aether OrderFlow', w: 92, v: '+0.41' },
                        { n: 'CVD Micro-Delta', w: 80, v: '+0.34' },
                        { n: 'Liq Pool Distance', w: 72, v: '+0.29' },
                        { n: 'Volatility Regime', w: 61, v: '+0.22' },
                    ].map((f) => (
                        <div key={f.n} className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-200">{f.n}</span>
                                <span className="text-cyan-300 font-bold">{f.v}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-[#2962FF] to-cyan-400"
                                    style={{ width: `${f.w}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </div>
            );
        }

        case 'sentiment-ai':
            return (
                <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-[#070B14] border border-white/10 p-3">
                            <span className="text-[10px] font-mono text-slate-400 block">FEAR &amp; GREED</span>
                            <span className="text-2xl font-extrabold font-mono text-white">38</span>
                            <span className="text-[10px] text-amber-400 font-semibold block">Retail Fear</span>
                        </div>
                        <div className="rounded-xl bg-[#089981]/15 border border-[#089981]/35 p-3">
                            <span className="text-[10px] font-mono text-emerald-300 font-bold block">DIVERGENCE</span>
                            <span className="text-sm font-bold text-white block mt-1">Smart Money Buy</span>
                            <span className="text-[10px] font-mono text-emerald-200 block">+0.52 Flow</span>
                        </div>
                    </div>
                    <div className="rounded-xl bg-[#070B14] border border-white/10 p-3 space-y-2 text-[11px]">
                        <div className="flex justify-between">
                            <span className="text-slate-300">Institutional Wire NLP</span>
                            <span className="font-mono font-bold text-[#089981]">+0.64</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-300">Retail Social Crowd</span>
                            <span className="font-mono font-bold text-[#F23645]">-0.28</span>
                        </div>
                    </div>
                </div>
            );

        case 'backtester':
            return (
                <div className="space-y-2.5">
                    <div className="rounded-xl bg-[#070B14] border border-white/10 p-3">
                        <div className="flex justify-between text-[10px] font-mono mb-2">
                            <span className="text-cyan-300">Strategy +148.6%</span>
                            <span className="text-slate-400">Hold +52.1%</span>
                        </div>
                        <svg viewBox="0 0 320 96" className="w-full h-24 overflow-visible">
                            <path
                                d="M0,84 L55,80 L110,85 L170,66 L235,70 L320,52"
                                fill="none"
                                stroke="#64748b"
                                strokeWidth="1.5"
                                strokeDasharray="3 3"
                            />
                            <path
                                d="M0,84 L45,74 L95,68 L140,70 L190,48 L245,32 L320,10"
                                fill="none"
                                stroke="#38bdf8"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                            />
                            <circle cx="320" cy="10" r="3.5" fill="#38bdf8" />
                        </svg>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                        <div className="rounded-lg bg-[#070B14] border border-white/10 p-2.5">
                            <span className="text-[10px] text-slate-400 block">SHARPE / PF</span>
                            <span className="font-bold text-cyan-300">2.41 • 2.18</span>
                        </div>
                        <div className="rounded-lg bg-[#070B14] border border-white/10 p-2.5">
                            <span className="text-[10px] text-slate-400 block">WIN / MAX DD</span>
                            <span className="font-bold text-[#089981]">64.2%</span>{' '}
                            <span className="text-[#F23645]">-6.4%</span>
                        </div>
                    </div>
                </div>
            );

        case 'liquidation-map': {
            const pools =
                liqMode === 'GodMode'
                    ? [
                          { p: '$101,200', lbl: '50x Short', usd: '$48.2M', pct: 92, short: true },
                          { p: '$97,420', lbl: 'MARK • OI $18.4B', usd: '+0.012%', pct: 100, mark: true },
                          { p: '$94,150', lbl: '25x Long', usd: '$54.8M', pct: 96, short: false },
                      ]
                    : [
                          { p: '$100,500', lbl: 'Short Pool', usd: '$39.0M', pct: 80, short: true },
                          { p: '$97,420', lbl: 'MARK PRICE', usd: 'Standard', pct: 100, mark: true },
                          { p: '$93,800', lbl: 'Long Pool', usd: '$44.3M', pct: 88, short: false },
                      ];
            return (
                <div className="space-y-2 font-mono text-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] text-amber-300 font-bold">LIQUIDATION POOLS</span>
                        <div className="flex gap-1 bg-black/50 p-0.5 rounded-lg border border-white/10">
                            {(['Standard', 'GodMode'] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setLiqMode(m)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        liqMode === m
                                            ? m === 'GodMode'
                                                ? 'bg-amber-500 text-black'
                                                : 'bg-[#2962FF] text-white'
                                            : 'text-slate-400'
                                    }`}
                                >
                                    {m}
                                </button>
                            ))}
                        </div>
                    </div>
                    {pools.map((p) =>
                        'mark' in p && p.mark ? (
                            <div
                                key={p.p}
                                className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/10 border border-white/20 text-white"
                            >
                                <span className="font-bold">{p.p}</span>
                                <span className="text-[10px] text-amber-300">{p.lbl}</span>
                            </div>
                        ) : (
                            <div
                                key={p.p}
                                className="relative overflow-hidden rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 flex items-center justify-between"
                            >
                                <div
                                    className={`absolute inset-y-0 left-0 ${
                                        p.short ? 'bg-amber-500/25' : 'bg-[#089981]/25'
                                    }`}
                                    style={{ width: `${p.pct}%` }}
                                />
                                <span className="relative z-10 font-bold text-white">{p.p}</span>
                                <span className="relative z-10 text-[10px] text-slate-300">{p.lbl}</span>
                                <span
                                    className={`relative z-10 font-bold ${
                                        p.short ? 'text-amber-300' : 'text-emerald-300'
                                    }`}
                                >
                                    {p.usd}
                                </span>
                            </div>
                        )
                    )}
                </div>
            );
        }

        case 'ai-builder':
            return (
                <div className="space-y-2.5 font-mono text-xs">
                    <div className="space-y-1.5">
                        <div className="flex justify-between px-3 py-2 rounded-lg bg-[#2962FF]/15 border border-[#2962FF]/35 text-blue-200">
                            <span>1. Trigger</span>
                            <span className="text-white font-bold">WallHunter Sweep</span>
                        </div>
                        <div className="flex justify-between px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200">
                            <span>2. AI Filter</span>
                            <span className="text-white font-bold">Sentiment + VWAP</span>
                        </div>
                        <div className="flex justify-between px-3 py-2 rounded-lg bg-[#089981]/15 border border-[#089981]/35 text-emerald-200">
                            <span>3. Execute</span>
                            <span className="text-white font-bold">Smart Chase SL</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => onJumpSandbox('wallhunter')}
                        className="w-full py-2 rounded-lg bg-white/5 border border-white/15 text-cyan-300 text-[11px] font-bold"
                    >
                        Test Live Prompt Compiler ↓
                    </button>
                </div>
            );

        case 'bots':
            return (
                <div className="space-y-2 font-mono text-xs">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] text-emerald-300 font-bold">24/7 CLOUD BOT LAB</span>
                        <div className="flex gap-1 bg-black/50 p-0.5 rounded-lg border border-white/10">
                            {(['Paper', 'Live'] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => setBotMode(m)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        botMode === m ? 'bg-[#089981] text-white' : 'text-slate-400'
                                    }`}
                                >
                                    {m}
                                </button>
                            ))}
                        </div>
                    </div>
                    {[
                        { n: 'WallHunter BTC', e: 'Sweep', p: '+14.8%' },
                        { n: 'SOL Grid Bot', e: 'Grid', p: '+9.4%' },
                        { n: 'Spread Arb Bot', e: 'Arb', p: '+6.1%' },
                        { n: 'EUR/USD ML Bot', e: 'Forex', p: '+8.2%' },
                    ].map((b) => (
                        <div
                            key={b.n}
                            className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#070B14] border border-white/10"
                        >
                            <div>
                                <p className="text-white font-bold text-xs">{b.n}</p>
                                <p className="text-[10px] text-slate-400">
                                    {b.e} • {botMode} • Chase SL
                                </p>
                            </div>
                            <span className="text-[#089981] font-bold">{b.p}</span>
                        </div>
                    ))}
                </div>
            );

        case 'manual-api':
            return (
                <div className="space-y-2.5 font-mono text-xs">
                    <div className="flex justify-between items-center text-[10px]">
                        <span className="text-emerald-300 font-bold">TRADE-ONLY API • 11ms</span>
                        <span className="text-white font-bold">BTC $97,420.50</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                        {(['Long', 'Short'] as const).map((s) => (
                            <button
                                key={s}
                                type="button"
                                onClick={() => setApiSide(s)}
                                className={`py-2 rounded-lg font-bold ${
                                    apiSide === s
                                        ? s === 'Long'
                                            ? 'bg-[#089981] text-white'
                                            : 'bg-[#F23645] text-white'
                                        : 'bg-white/5 text-slate-400'
                                }`}
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                    <div className="rounded-lg bg-[#070B14] border border-white/10 p-2.5 space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                            <span className="text-slate-400">Split TP1 / TP2</span>
                            <span className="text-[#089981] font-bold">1.5R / 2.8R</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-cyan-300">Smart Chase SL</span>
                            <span className="text-white font-bold">ARMED (BE)</span>
                        </div>
                    </div>
                </div>
            );
    }
};

/* ============================================================================
   Dedicated 9:16 Portrait Mobile Landing Page (Zero Thermal Bloat)
   ============================================================================ */
interface MobileLandingPageProps {
    activeTvSymbol: string;
    onChangeTvSymbol: (tvSymbol: string) => void;
    activeModuleId: PlatformModuleId;
    onSelectModule: (id: PlatformModuleId) => void;
    requestedPreset: { id: string; nonce: number } | null;
    onScrollToTarget: (targetId: string, presetId?: string) => void;
    onSelectTickerCoin: (symbol: string) => void;
    onSignUp: () => void;
    onNavigate: (view: PublicView) => void;
    onOpenBriefing: (topic?: BriefingTopic) => void;
}

export const MobileLandingPage: React.FC<MobileLandingPageProps> = ({
    activeTvSymbol,
    onChangeTvSymbol,
    activeModuleId,
    onSelectModule,
    requestedPreset,
    onScrollToTarget,
    onSelectTickerCoin,
    onSignUp,
    onNavigate,
    onOpenBriefing,
}) => {
    const { showToast } = useToast();
    const [activeCategory, setActiveCategory] = useState<MarketCategory>('crypto');
    const [chartStatus, setChartStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
    const [prompt, setPrompt] = useState(STRATEGY_PRESETS[0].prompt);
    const [activeResult, setActiveResult] = useState<StrategyPreset>(STRATEGY_PRESETS[0]);
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<number | null>(null);
    const mobileTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const hasMountedRef = useRef(false);

    const activeModule = PLATFORM_MODULES.find((m) => m.id === activeModuleId) || PLATFORM_MODULES[0];
    const categoryAssets = MARKET_SUMMARY_ASSETS[activeCategory];

    // Keep the active pill horizontally centered in the 9:16 swipeable bar when jumped from Hero/Menu
    useEffect(() => {
        if (!hasMountedRef.current) {
            hasMountedRef.current = true;
            return;
        }
        const btn = mobileTabRefs.current[activeModuleId];
        if (btn && typeof btn.scrollIntoView === 'function') {
            btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
    }, [activeModuleId]);

    // Auto-sync Market Summary tab when symbol changes from search / scanner
    useEffect(() => {
        const upper = activeTvSymbol.toUpperCase();
        if (upper.startsWith('FX:') || upper.startsWith('OANDA:')) {
            setActiveCategory('forex');
        } else if (upper.startsWith('NASDAQ:') || upper.startsWith('SP:') || upper.startsWith('TVC:')) {
            setActiveCategory('indices');
        } else if (upper.startsWith('BINANCE:')) {
            setActiveCategory('crypto');
        }
    }, [activeTvSymbol]);

    // Sync requested preset from module showcase
    useEffect(() => {
        if (!requestedPreset?.id) return;
        const match = STRATEGY_PRESETS.find((p) => p.id === requestedPreset.id);
        if (match) {
            setPrompt(match.prompt);
            setActiveResult(match);
        }
    }, [requestedPreset]);

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        };
    }, []);

    // Strict IntersectionObserver lazy-mount for mobile thermal protection
    useEffect(() => {
        let cancelled = false;
        let mountAttempted = false;
        let observer: IntersectionObserver | undefined;
        let fallbackTimer: number | undefined;

        setChartStatus('loading');

        const mountChart = () => {
            if (cancelled || mountAttempted) return;
            mountAttempted = true;
            loadTradingViewScript(8000)
                .then((tv) => {
                    if (cancelled) return;
                    const container = document.getElementById('homepage_chart');
                    if (!container || !tv?.widget) {
                        setChartStatus('unavailable');
                        return;
                    }
                    container.innerHTML = '';
                    new tv.widget({
                        symbol: activeTvSymbol,
                        interval: '60',
                        autosize: true,
                        container_id: 'homepage_chart',
                        theme: 'Dark',
                        style: '1',
                        locale: 'en',
                        toolbar_bg: '#0B101B',
                        enable_publishing: false,
                        allow_symbol_change: false,
                        hide_top_toolbar: false,
                        hide_legend: true,
                        hide_side_toolbar: true,
                        withdateranges: false,
                        hotlist: false,
                        calendar: false,
                        save_image: false,
                        studies: [],
                    });
                    setChartStatus('ready');
                })
                .catch(() => {
                    if (!cancelled) setChartStatus('unavailable');
                });
        };

        const el = document.getElementById('homepage_chart');
        if (el && typeof IntersectionObserver !== 'undefined') {
            observer = new IntersectionObserver(
                ([entry]) => {
                    if (entry.isIntersecting) {
                        mountChart();
                        observer?.disconnect();
                    }
                },
                { rootMargin: '180px' }
            );
            observer.observe(el);
        } else {
            fallbackTimer = window.setTimeout(mountChart, 300);
        }

        return () => {
            cancelled = true;
            observer?.disconnect();
            if (fallbackTimer) window.clearTimeout(fallbackTimer);
        };
    }, [activeTvSymbol]);

    const handleModuleJump = (id: PlatformModuleId) => {
        onSelectModule(id);
        onScrollToTarget('platform-hub');
    };

    const handleGenerate = () => {
        if (!prompt.trim()) {
            showToast('Enter a trading rule or tap a preset.', 'error');
            return;
        }
        setActiveResult(compileMobilePrompt(prompt));
    };

    const handleCopy = () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            navigator.clipboard.writeText(activeResult.code).catch(() => {});
        }
        setCopied(true);
        showToast('Strategy Python blueprint copied.', 'success');
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    };

    return (
        <div className="relative w-full overflow-x-clip bg-transparent">
            {/* ========== 1. DEDICATED 9:16 PORTRAIT HERO ========== */}
            <section className="min-h-[calc(100svh-4.25rem)] flex flex-col justify-between">
                <div className="w-full max-w-[430px] mx-auto px-3.5 pt-3 pb-4 flex-1 flex flex-col justify-center text-center">
                    <div className="inline-flex items-center justify-center gap-2 self-center px-3 py-1 rounded-full bg-[#0B101B]/95 border border-white/15 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-cyan-300 mb-4">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#089981]" />
                        Institutional Quant • Retail Access
                    </div>

                    <h1 className="text-[2.25rem] leading-[1.06] font-extrabold tracking-[-0.03em] text-white mb-3">
                        Institutional Edge.
                        <br />
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                            In Retail Hands.
                        </span>
                    </h1>

                    <p className="text-[13px] leading-relaxed text-slate-300 mb-5 px-1">
                        WallHunter liquidity radar, ML Trading Studio, Sentiment AI, Liquidation Maps &amp; 24/7 Cloud Bots — engineered for precision execution.
                    </p>

                    {/* Thumb-Friendly 9:16 CTA Stack */}
                    <div className="flex flex-col gap-2.5 mb-5">
                        <button
                            type="button"
                            onClick={onSignUp}
                            className="w-full h-12 rounded-full bg-white text-[#070B14] font-bold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.98]"
                        >
                            <span>Start Free Workspace</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onScrollToTarget('platform-hub')}
                            className="w-full h-11 rounded-full bg-[#0B101B]/95 border border-white/15 text-white font-semibold text-sm active:scale-[0.98]"
                        >
                            Explore All 8 Modules
                        </button>
                    </div>

                    {/* Dedicated 9:16 2x4 Quick-Access Module Grid (Zero Horizontal Bleed) */}
                    <div className="text-left">
                        <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-400 text-center mb-2">
                            Tap any module to inspect
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                            {PLATFORM_MODULES.map((mod) => (
                                <button
                                    key={mod.id}
                                    type="button"
                                    onClick={() => handleModuleJump(mod.id)}
                                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#0B101B]/95 border border-white/10 active:border-[#2962FF] text-left"
                                >
                                    <span className="shrink-0">{MOBILE_MODULE_ICONS[mod.id]}</span>
                                    <span className="text-xs font-semibold text-slate-100 truncate">
                                        {mod.shortName}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    <p className="mt-4 text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#089981] shrink-0" />
                        <span>Trade-Only API Keys • Paper Mode Included</span>
                    </p>
                </div>

                {/* Bottom Anchored Compact Live Ticker Strip */}
                <div className="w-full border-t border-white/10 bg-[#050912]/95">
                    <MarketTicker variant="overlay" onCoinClick={onSelectTickerCoin} />
                    <MarketWireTicker onSignUp={onSignUp} />
                </div>
            </section>

            {/* ========== 2. 9:16 INTERACTIVE 8-MODULE PLATFORM HUB ========== */}
            <section id="platform-hub" className="py-12 scroll-mt-16" style={{ contain: 'layout style' }}>
                <div className="w-full max-w-[430px] mx-auto px-3.5">
                    <div className="mb-5">
                        <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400 mb-1.5">
                            8 Institutional Modules
                        </p>
                        <h2 className="text-2xl font-extrabold text-white tracking-tight leading-tight">
                            Built for Institutional Clarity on Every Screen.
                        </h2>
                    </div>

                    {/* Swipeable 8-Module Pill Strip */}
                    <div className="flex gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-3 mb-4 -mx-3.5 px-3.5">
                        {PLATFORM_MODULES.map((mod) => {
                            const active = mod.id === activeModule.id;
                            return (
                                <button
                                    key={mod.id}
                                    ref={(el) => {
                                        mobileTabRefs.current[mod.id] = el;
                                    }}
                                    type="button"
                                    onClick={() => onSelectModule(mod.id)}
                                    className={`snap-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 ${
                                        active
                                            ? 'bg-[#2962FF] border-[#2962FF] text-white'
                                            : 'bg-[#0B101B]/95 border-white/10 text-slate-300'
                                    }`}
                                >
                                    {MOBILE_MODULE_ICONS[mod.id]}
                                    <span>{mod.shortName}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Portrait 9:16 Interactive Showcase Card */}
                    <div className="rounded-2xl border border-white/15 bg-[#0B101B]/95 overflow-hidden">
                        <div className="h-[2px] bg-gradient-to-r from-[#2962FF] via-cyan-400 to-violet-500" />
                        <div className="p-4 border-b border-white/10">
                            <div className="flex items-center justify-between gap-2 mb-2.5">
                                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300">
                                    {activeModule.badge}
                                </span>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 text-slate-300">
                                    {activeModule.keyMetric.value}
                                </span>
                            </div>
                            <h3 className="text-lg font-extrabold text-white leading-snug mb-2">
                                {activeModule.headline}
                            </h3>
                            <p className="text-xs text-slate-300 leading-relaxed">{activeModule.summary}</p>
                        </div>

                        {/* Dedicated Mobile Interactive Stage */}
                        <div className="p-3.5 bg-[#070B14] border-b border-white/10">
                            <MobileModulePreview
                                moduleId={activeModule.id}
                                onJumpSandbox={(presetId) => onScrollToTarget('ai-strategy-demo', presetId)}
                            />
                        </div>

                        {/* Bullets + Full-Width CTA */}
                        <div className="p-4 space-y-3">
                            <ul className="space-y-2">
                                {activeModule.bullets.map((b) => (
                                    <li key={b} className="flex items-start gap-2 text-xs text-slate-200">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-[#089981] shrink-0 mt-0.5" />
                                        <span>{b}</span>
                                    </li>
                                ))}
                            </ul>
                            <button
                                type="button"
                                onClick={onSignUp}
                                className="w-full h-11 rounded-full bg-[#2962FF] text-white text-xs font-bold inline-flex items-center justify-center gap-2 active:scale-[0.98]"
                            >
                                <span>{activeModule.ctaLabel}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            {activeModule.secondaryAction && (
                                <button
                                    type="button"
                                    onClick={() =>
                                        onScrollToTarget(
                                            activeModule.secondaryAction!.targetId,
                                            activeModule.secondaryAction!.presetId
                                        )
                                    }
                                    className="w-full h-10 rounded-full bg-white/5 border border-white/10 text-slate-200 text-xs font-semibold"
                                >
                                    {activeModule.secondaryAction.label}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {/* ========== 3. 9:16 MARKET SUMMARY & PORTRAIT CHART ========== */}
            <section
                id="homepage_chart_card"
                className="py-12 border-t border-white/10 scroll-mt-16"
                style={{ contain: 'layout style' }}
            >
                <div className="w-full max-w-[430px] mx-auto px-3.5">
                    <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400 mb-1.5">
                        Market Summary
                    </p>
                    <h2 className="text-2xl font-extrabold text-white tracking-tight mb-4">
                        Multi-Asset Pulse &amp; Live Chart
                    </h2>

                    {/* 3-Segment Category Switcher */}
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#0B101B]/95 border border-white/10 mb-4">
                        {MARKET_SUMMARY_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => {
                                    setActiveCategory(tab.id);
                                    const first = MARKET_SUMMARY_ASSETS[tab.id]?.[0];
                                    if (first) onChangeTvSymbol(first.tvSymbol);
                                }}
                                className={`py-2 rounded-full text-[11px] font-bold transition-colors ${
                                    activeCategory === tab.id ? 'bg-white text-[#070B14]' : 'text-slate-400'
                                }`}
                            >
                                {tab.id === 'crypto' ? 'Crypto' : tab.id === 'forex' ? 'Forex' : 'Indices'}
                            </button>
                        ))}
                    </div>

                    {/* 2x2 Sparkline Grid (Ideal 9:16 Proportions) */}
                    <div className="grid grid-cols-2 gap-2.5 mb-4">
                        {categoryAssets.map((asset) => {
                            const selected = activeTvSymbol === asset.tvSymbol;
                            const isUp = asset.changePct >= 0;
                            return (
                                <button
                                    key={asset.id}
                                    type="button"
                                    onClick={() => onChangeTvSymbol(asset.tvSymbol)}
                                    className={`text-left rounded-xl p-3 border ${
                                        selected
                                            ? 'bg-[#11192E] border-[#2962FF]'
                                            : 'bg-[#0B101B]/95 border-white/10'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-1 mb-1.5">
                                        <span className="text-xs font-bold text-white truncate">
                                            {asset.displayPair}
                                        </span>
                                        <span
                                            className={`text-[10px] font-mono font-bold ${
                                                isUp ? 'text-[#089981]' : 'text-[#F23645]'
                                            }`}
                                        >
                                            {isUp ? '+' : ''}
                                            {asset.changePct.toFixed(2)}%
                                        </span>
                                    </div>
                                    <p className="text-sm font-extrabold font-mono text-white mb-1.5">
                                        {asset.price}
                                    </p>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[9px] font-mono text-cyan-300 truncate">
                                            {asset.signalTag}
                                        </span>
                                        <svg viewBox="0 0 100 28" className="w-12 h-4 shrink-0">
                                            <polyline
                                                fill="none"
                                                stroke={isUp ? '#089981' : '#F23645'}
                                                strokeWidth="2.5"
                                                points={asset.sparklinePoints}
                                            />
                                        </svg>
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    {/* Portrait 9:10 Live Chart Container (Lazy-Loaded via IntersectionObserver) */}
                    <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#0B101B]/95 mb-4">
                        <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0D1322] border-b border-white/10">
                            <span className="text-[11px] font-mono text-slate-200 truncate">
                                {activeTvSymbol}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-[#089981]">LIVE CHART</span>
                        </div>
                        <div className="relative w-full aspect-[9/10] max-h-[340px]">
                            <div id="homepage_chart" className="w-full h-full" />
                            {chartStatus === 'loading' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B101B] pointer-events-none">
                                    <div className="w-7 h-7 rounded-full border-2 border-[#2962FF]/25 border-t-[#2962FF] animate-spin" />
                                    <span className="text-[11px] font-mono text-slate-400">
                                        Loading {activeTvSymbol}...
                                    </span>
                                </div>
                            )}
                            {chartStatus === 'unavailable' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#0B101B] px-5 text-center">
                                    <Activity className="w-7 h-7 text-cyan-400" />
                                    <p className="text-xs font-bold text-white">External Feed Offline</p>
                                    <button
                                        type="button"
                                        onClick={onSignUp}
                                        className="px-4 py-2 rounded-full bg-[#2962FF] text-xs font-bold text-white"
                                    >
                                        Open Native Terminal
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Compact WallHunter Scanner List */}
                    <div className="rounded-2xl border border-white/15 bg-[#0B101B]/95 p-3.5">
                        <div className="flex items-center justify-between mb-2.5">
                            <span className="text-[11px] font-mono font-bold text-white uppercase">
                                WallHunter Scanner
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">Tap to load chart</span>
                        </div>
                        <div className="space-y-1.5">
                            {MOBILE_SCANNER_SIGNALS.map((sig) => (
                                <button
                                    key={sig.pair}
                                    type="button"
                                    onClick={() => {
                                        onChangeTvSymbol(sig.tvSymbol);
                                        onScrollToTarget('homepage_chart_card');
                                    }}
                                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-left"
                                >
                                    <span className="font-mono text-xs font-bold text-white">{sig.pair}</span>
                                    <span
                                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                                            sig.long
                                                ? 'bg-[#089981]/15 text-emerald-300'
                                                : 'bg-[#F23645]/15 text-rose-300'
                                        }`}
                                    >
                                        {sig.signal}
                                    </span>
                                    <span className="font-mono text-xs font-bold text-cyan-300 inline-flex items-center gap-0.5">
                                        {sig.conf}
                                        <ArrowUpRight className="w-3 h-3" />
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            {/* ========== 4. 9:16 AI STRATEGY BUILDER SANDBOX ========== */}
            <section
                id="ai-strategy-demo"
                className="py-12 border-t border-white/10 scroll-mt-16"
                style={{ contain: 'layout style' }}
            >
                <div className="w-full max-w-[430px] mx-auto px-3.5">
                    <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400 mb-1.5">
                        AI Strategy Builder
                    </p>
                    <h2 className="text-2xl font-extrabold text-white tracking-tight mb-3">
                        Prompt Your Edge. Get Clean Code.
                    </h2>

                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2.5 mb-3 -mx-3.5 px-3.5">
                        {STRATEGY_PRESETS.map((preset) => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                    setPrompt(preset.prompt);
                                    setActiveResult(preset);
                                }}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
                                    activeResult.id === preset.id
                                        ? 'bg-[#2962FF] border-[#2962FF] text-white'
                                        : 'bg-[#0B101B]/95 border-white/10 text-slate-300'
                                }`}
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>

                    <div className="rounded-2xl border border-white/15 bg-[#0B101B]/95 p-3 mb-3">
                        <textarea
                            value={prompt}
                            onChange={(e) => setPrompt(e.target.value)}
                            rows={2}
                            className="w-full bg-transparent text-xs text-white placeholder-slate-500 resize-none outline-none mb-2"
                            placeholder="Describe your entry, filter & Smart Chase SL rule..."
                        />
                        <button
                            type="button"
                            onClick={handleGenerate}
                            className="w-full h-10 rounded-full bg-[#2962FF] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                        >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Generate Blueprint</span>
                        </button>
                    </div>

                    <div className="rounded-2xl border border-white/15 bg-[#070B14] overflow-hidden">
                        <div className="px-3.5 py-2.5 bg-[#0D1322] border-b border-white/10 flex items-center justify-between">
                            <span className="text-[11px] font-mono text-cyan-300">
                                {activeResult.moduleTag} • .py
                            </span>
                            <button
                                type="button"
                                onClick={handleCopy}
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300"
                            >
                                {copied ? (
                                    <Check className="w-3 h-3 text-[#089981]" />
                                ) : (
                                    <Copy className="w-3 h-3" />
                                )}
                                {copied ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                        <pre className="p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-52 leading-relaxed">
                            <code>{renderHighlightedPython(activeResult.code)}</code>
                        </pre>
                        <div className="px-3.5 py-2.5 bg-[#0D1322] border-t border-white/10 flex items-center justify-between text-[11px] font-mono">
                            <span className="text-[#089981] font-bold">Win {activeResult.metrics.winRate}</span>
                            <span className="text-cyan-300 font-bold">PF {activeResult.metrics.profitFactor}</span>
                            <span className="text-[#F23645] font-bold">DD {activeResult.metrics.maxDrawdown}</span>
                        </div>
                    </div>
                </div>
            </section>

            {/* ========== 5. 9:16 WORKFLOW, STATS & VENUES ========== */}
            <section
                id="platform-workflow"
                className="py-12 border-t border-white/10 scroll-mt-16"
                style={{ contain: 'layout style' }}
            >
                <div className="w-full max-w-[430px] mx-auto px-3.5">
                    <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400 mb-1.5">
                        End-to-End Pipeline
                    </p>
                    <h2 className="text-2xl font-extrabold text-white tracking-tight mb-5">
                        Intelligence → Engineering → Execution
                    </h2>

                    <div className="space-y-3 mb-6">
                        {MOBILE_WORKFLOW.map((w) => (
                            <div
                                key={w.step}
                                className="rounded-2xl border border-white/15 bg-[#0B101B]/95 p-4"
                            >
                                <div className="flex items-center justify-between mb-1.5">
                                    <h3 className="text-sm font-bold text-white">{w.title}</h3>
                                    <span className="text-[10px] font-mono font-bold text-cyan-300 bg-white/5 px-2 py-0.5 rounded-full">
                                        STEP {w.step}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-400 leading-relaxed mb-3">{w.desc}</p>
                                <div className="flex flex-wrap gap-1.5">
                                    {w.modules.map((m) => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            onClick={() => handleModuleJump(m.id)}
                                            className="px-2.5 py-1 rounded-full text-[10px] font-mono font-semibold bg-white/5 border border-white/10 text-slate-200"
                                        >
                                            {m.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* 2x2 Institutional Metrics */}
                    <div className="grid grid-cols-2 gap-2.5 mb-6">
                        {[
                            { val: '< 15ms', lbl: 'API Routing', icon: <Zap className="w-4 h-4 text-cyan-400" /> },
                            { val: '99.98%', lbl: 'Cloud Uptime', icon: <ShieldCheck className="w-4 h-4 text-[#089981]" /> },
                            { val: '6+ Major', lbl: 'Exchanges', icon: <Globe className="w-4 h-4 text-[#5B8DEF]" /> },
                            { val: '24 / 7', lbl: 'Risk Guard', icon: <Activity className="w-4 h-4 text-violet-400" /> },
                        ].map((s) => (
                            <div
                                key={s.lbl}
                                className="rounded-xl border border-white/10 bg-[#0B101B]/95 p-3.5 text-center"
                            >
                                <div className="flex justify-center mb-1.5">{s.icon}</div>
                                <p className="text-lg font-extrabold font-mono text-white">{s.val}</p>
                                <p className="text-[10px] font-mono uppercase text-slate-400">{s.lbl}</p>
                            </div>
                        ))}
                    </div>

                    {/* Thermal-Safe Static Horizontal Venue Strip */}
                    <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 pb-1">
                        {SUPPORTED_VENUES.map((v) => (
                            <span
                                key={v}
                                className="px-3.5 py-2 rounded-xl bg-[#0B101B]/95 border border-white/10 text-[11px] font-mono font-bold text-slate-300 whitespace-nowrap shrink-0"
                            >
                                {v}
                            </span>
                        ))}
                    </div>
                </div>
            </section>

            {/* ========== 6. 9:16 CLOSING COSMIC CTA ========== */}
            <section className="py-14 border-t border-white/10">
                <div className="w-full max-w-[430px] mx-auto px-3.5 text-center">
                    <h2 className="text-3xl font-extrabold tracking-tight text-white leading-tight mb-3">
                        Trade With{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                            Institutional Clarity.
                        </span>
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed mb-6">
                        Start free with Paper Trading, WallHunter radar, ML Studio, Sentiment AI, Liquidation Map, Backtester &amp; Cloud Bots.
                    </p>
                    <div className="flex flex-col gap-2.5 mb-6">
                        <button
                            type="button"
                            onClick={onSignUp}
                            className="w-full h-12 rounded-full bg-white text-[#070B14] font-bold text-sm inline-flex items-center justify-center gap-2"
                        >
                            <span>Start Free Workspace</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => onNavigate('Pricing')}
                                className="h-11 rounded-full bg-[#0B101B]/95 border border-white/15 text-xs font-semibold text-white"
                            >
                                View Pricing
                            </button>
                            <button
                                type="button"
                                onClick={() => onOpenBriefing('custom_algo')}
                                className="h-11 rounded-full bg-[#0B101B]/95 border border-white/15 text-xs font-semibold text-cyan-300 inline-flex items-center justify-center gap-1.5"
                            >
                                <Calendar className="w-3.5 h-3.5" />
                                <span>Book Desk</span>
                            </button>
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-5 border-t border-white/10 text-[10px] font-mono text-slate-400">
                        <div>
                            <strong className="block text-white text-xs">Trade-Only</strong>API Keys
                        </div>
                        <div>
                            <strong className="block text-white text-xs">Paper Mode</strong>Zero Risk
                        </div>
                        <div>
                            <strong className="block text-white text-xs">9:16 Eco</strong>Thermal Safe
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
};

export default MobileLandingPage;
