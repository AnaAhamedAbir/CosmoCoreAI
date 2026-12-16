import React, { useEffect, useRef, useState } from 'react';
import {
    ArrowRight,
    Bot,
    BrainCircuit,
    CheckCircle2,
    Cpu,
    Flame,
    Layers,
    LineChart,
    Radar,
    ShieldCheck,
    Sparkles,
    Terminal,
    TrendingUp,
    Zap,
} from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { PLATFORM_MODULES, PlatformModule, PlatformModuleId } from './landingData';
import { useScrollAnimation } from './useScrollAnimation';

const MODULE_ICON_MAP: Record<PlatformModuleId, React.ReactNode> = {
    wallhunter: <Radar className="w-4 h-4" />,
    'ml-studio': <BrainCircuit className="w-4 h-4" />,
    'sentiment-ai': <TrendingUp className="w-4 h-4" />,
    backtester: <LineChart className="w-4 h-4" />,
    'liquidation-map': <Flame className="w-4 h-4" />,
    'ai-builder': <Sparkles className="w-4 h-4" />,
    bots: <Bot className="w-4 h-4" />,
    'manual-api': <Terminal className="w-4 h-4" />,
};

const ACCENT_STYLES: Record<
    PlatformModule['accentColor'],
    { badge: string; iconBg: string; border: string; tabActive: string }
> = {
    cyan: {
        badge: 'bg-cyan-500/10 border-cyan-400/30 text-cyan-300',
        iconBg: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/25',
        border: 'border-cyan-500/40',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
    violet: {
        badge: 'bg-violet-500/10 border-violet-400/30 text-violet-300',
        iconBg: 'bg-violet-500/15 text-violet-300 border-violet-400/25',
        border: 'border-violet-500/40',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
    emerald: {
        badge: 'bg-[#089981]/15 border-[#089981]/35 text-emerald-300',
        iconBg: 'bg-[#089981]/15 text-emerald-300 border-[#089981]/30',
        border: 'border-[#089981]/45',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
    blue: {
        badge: 'bg-[#2962FF]/15 border-[#2962FF]/35 text-blue-300',
        iconBg: 'bg-[#2962FF]/15 text-blue-300 border-[#2962FF]/30',
        border: 'border-[#2962FF]/45',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
    amber: {
        badge: 'bg-amber-500/10 border-amber-400/30 text-amber-300',
        iconBg: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
        border: 'border-amber-500/40',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
    rose: {
        badge: 'bg-[#F23645]/10 border-[#F23645]/30 text-rose-300',
        iconBg: 'bg-[#F23645]/15 text-rose-300 border-[#F23645]/25',
        border: 'border-[#F23645]/40',
        tabActive: 'bg-[#2962FF] text-white border-[#2962FF] shadow-[0_0_24px_rgba(41,98,255,0.35)]',
    },
};

/* ============================================================================
   Dedicated Authentic UI Previews for Each of the 8 Institutional Modules
   ============================================================================ */

const WallHunterPreview: React.FC = () => {
    const [pair, setPair] = useState<'BTC/USDT' | 'SOL/USDT'>('BTC/USDT');
    const levels =
        pair === 'BTC/USDT'
            ? [
                  { price: '$98,450', size: '$4.8M', pct: 86, side: 'ask', tag: 'ASK WALL' },
                  { price: '$98,120', size: '$2.1M', pct: 42, side: 'ask', tag: 'RESISTANCE' },
                  { price: '$97,420', size: 'MARK', pct: 100, side: 'mark', tag: 'LIVE PRICE' },
                  { price: '$97,080', size: '$3.4M', pct: 64, side: 'bid', tag: 'ABSORPTION' },
                  { price: '$96,920', size: '$6.2M', pct: 95, side: 'bid', tag: 'BID DEFENSE' },
              ]
            : [
                  { price: '$252.40', size: '$2.9M', pct: 78, side: 'ask', tag: 'ASK WALL' },
                  { price: '$248.10', size: '$1.3M', pct: 38, side: 'ask', tag: 'CLUSTER' },
                  { price: '$244.60', size: 'MARK', pct: 100, side: 'mark', tag: 'LIVE PRICE' },
                  { price: '$241.90', size: '$4.1M', pct: 88, side: 'bid', tag: 'SWEEP ZONE' },
                  { price: '$238.50', size: '$5.0M', pct: 94, side: 'bid', tag: 'WHALE BID' },
              ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                    <span className="text-xs font-mono font-bold text-white">WALLHUNTER_BOT • L2 HEATMAP</span>
                </div>
                <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
                    {(['BTC/USDT', 'SOL/USDT'] as const).map((p) => (
                        <button
                            key={p}
                            type="button"
                            onClick={() => setPair(p)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                                pair === p ? 'bg-[#2962FF] text-white' : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            {p}
                        </button>
                    ))}
                </div>
            </div>

            <div className="space-y-2 font-mono text-xs">
                {levels.map((lvl) =>
                    lvl.side === 'mark' ? (
                        <div
                            key={lvl.price}
                            className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-[#2962FF]/15 border border-[#2962FF]/40 text-white"
                        >
                            <span className="font-bold text-sm">{lvl.price}</span>
                            <span className="text-[10px] tracking-widest text-blue-300 font-bold">{lvl.tag}</span>
                            <span className="text-[11px] text-cyan-300">Smart Chase Armed</span>
                        </div>
                    ) : (
                        <div
                            key={lvl.price}
                            className="relative overflow-hidden rounded-lg border border-white/10 bg-[#070B14] px-3.5 py-2.5 flex items-center justify-between"
                        >
                            <div
                                className={`absolute inset-y-0 left-0 ${
                                    lvl.side === 'ask' ? 'bg-[#F23645]/20' : 'bg-[#089981]/20'
                                }`}
                                style={{ width: `${lvl.pct}%` }}
                            />
                            <span
                                className={`relative z-10 font-bold ${
                                    lvl.side === 'ask' ? 'text-rose-300' : 'text-emerald-300'
                                }`}
                            >
                                {lvl.price}
                            </span>
                            <span className="relative z-10 text-[10px] px-2 py-0.5 rounded bg-black/50 border border-white/10 text-slate-300">
                                {lvl.tag}
                            </span>
                            <span className="relative z-10 font-bold text-white">{lvl.size}</span>
                        </div>
                    )
                )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1 text-xs font-mono">
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">WALL IMBALANCE</span>
                    <span className="text-sm font-bold text-[#089981]">+1.84x Bid</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">SWEEP TRIGGER</span>
                    <span className="text-sm font-bold text-cyan-300">Absorption</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">BRACKET MODE</span>
                    <span className="text-sm font-bold text-white">Auto Split TP</span>
                </div>
            </div>
        </div>
    );
};

const MLStudioPreview: React.FC = () => {
    const [activeModel, setActiveModel] = useState<'XGBoost' | 'Random Forest' | 'LightGBM'>('XGBoost');
    const shapFeatures = [
        { name: 'Aether OrderFlow Imbalance', weight: 92, val: '+0.41' },
        { name: 'CVD Micro-Delta (5m/15m)', weight: 81, val: '+0.34' },
        { name: 'Liquidation Pool Proximity', weight: 74, val: '+0.29' },
        { name: 'Volatility Regime Classifier', weight: 63, val: '+0.22' },
        { name: 'Funding & OI Acceleration', weight: 52, val: '+0.17' },
    ];

    const modelAccuracy =
        activeModel === 'XGBoost' ? '68.4%' : activeModel === 'Random Forest' ? '65.9%' : '67.2%';

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-violet-400" />
                    <span className="text-xs font-mono font-bold text-white">ML TRAINING STUDIO • SHAP AutoML</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-violet-500/15 border border-violet-400/35 text-violet-300">
                    GODMODE FEATURES ON
                </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                {(['XGBoost', 'Random Forest', 'LightGBM'] as const).map((m) => (
                    <button
                        key={m}
                        type="button"
                        onClick={() => setActiveModel(m)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                            activeModel === m
                                ? 'bg-violet-500/20 border-violet-400/50 text-white'
                                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                        }`}
                    >
                        {m}
                    </button>
                ))}
                <span className="ml-auto text-xs font-mono text-slate-400">
                    Dataset: <strong className="text-white">100,000 rows</strong>
                </span>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span>TOP SHAP FEATURE IMPORTANCE</span>
                    <span className="text-violet-300">{activeModel} + SHAP</span>
                </div>
                {shapFeatures.map((feat) => (
                    <div key={feat.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-200 font-medium">{feat.name}</span>
                            <span className="font-mono text-cyan-300 font-semibold">{feat.val}</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-[#2962FF] via-violet-500 to-cyan-400"
                                style={{ width: `${feat.weight}%` }}
                            />
                        </div>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">OUT-OF-SAMPLE</span>
                    <span className="text-sm font-bold text-[#089981]">{modelAccuracy} Acc</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">PIPELINES</span>
                    <span className="text-sm font-bold text-white">Crypto &amp; Forex</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">EXPORT</span>
                    <span className="text-sm font-bold text-violet-300">1-Click Bot</span>
                </div>
            </div>
        </div>
    );
};

const SentimentAIPreview: React.FC = () => {
    const sources = [
        { source: 'Institutional Desk Wire', score: '+0.64', width: 82, positive: true },
        { source: 'On-Chain Smart Money Flow', score: '+0.52', width: 76, positive: true },
        { source: 'Retail Social Crowd NLP', score: '-0.28', width: 36, positive: false },
    ];

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <span className="text-xs font-mono font-bold text-white">SENTIMENT ENGINE • DIVERGENCE RADAR</span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#089981]/15 border border-[#089981]/35 text-emerald-300">
                    BULLISH DIVERGENCE
                </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#070B14] border border-white/10 p-4 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-mono uppercase text-slate-400">Fear &amp; Greed Index</p>
                        <p className="text-3xl font-extrabold text-white mt-1 font-mono">38</p>
                        <p className="text-xs font-semibold text-amber-400 mt-0.5">Retail Fear Zone</p>
                    </div>
                    <div className="w-16 h-16 relative shrink-0">
                        <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                            <circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
                            <circle
                                cx="18"
                                cy="18"
                                r="15.9"
                                fill="none"
                                stroke="#f59e0b"
                                strokeWidth="3"
                                strokeDasharray="38 62"
                                strokeLinecap="round"
                            />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center text-xs font-mono font-bold text-amber-300">
                            38
                        </div>
                    </div>
                </div>

                <div className="rounded-xl bg-[#089981]/10 border border-[#089981]/30 p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold text-emerald-300 uppercase">
                            Smart Money vs. Crowd
                        </span>
                        <Zap className="w-4 h-4 text-[#089981]" />
                    </div>
                    <p className="text-sm font-bold text-white mt-2">Accumulation During Fear</p>
                    <p className="text-xs text-slate-300 mt-1">
                        Smart Money (+0.52) diverging upward while crowd sentiment remains fearful.
                    </p>
                </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-white/10 p-4 space-y-3">
                {sources.map((s) => (
                    <div key={s.source} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-300">{s.source}</span>
                            <span
                                className={`font-mono font-bold ${
                                    s.positive ? 'text-[#089981]' : 'text-[#F23645]'
                                }`}
                            >
                                {s.score}
                            </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                            <div
                                className={`h-full rounded-full ${
                                    s.positive ? 'bg-[#089981]' : 'bg-[#F23645]'
                                }`}
                                style={{ width: `${s.width}%` }}
                            />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const BacktesterPreview: React.FC = () => (
    <div className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <span className="text-xs font-mono font-bold text-white">QUANT BACKTESTER • EVENT-DRIVEN SIM</span>
            <span className="text-[11px] font-mono text-blue-300">Fee 0.04% • Slippage On</span>
        </div>

        <div className="rounded-xl bg-[#070B14] border border-white/10 p-4">
            <div className="flex items-center justify-between text-[11px] font-mono mb-3">
                <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5 text-cyan-300">
                        <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" /> Strategy (+148.6%)
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                        <span className="w-2.5 h-0.5 bg-slate-500 inline-block" /> Buy &amp; Hold (+52.1%)
                    </span>
                </div>
                <span className="text-slate-500">12M Multi-Regime</span>
            </div>

            <svg viewBox="0 0 400 135" className="w-full h-36 overflow-visible">
                <defs>
                    <linearGradient id="btEquityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2962FF" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#2962FF" stopOpacity="0" />
                    </linearGradient>
                </defs>
                {/* Grid lines */}
                {[25, 60, 95, 125].map((y) => (
                    <line key={y} x1="0" y1={y} x2="400" y2={y} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                ))}
                {/* Buy & Hold benchmark */}
                <path
                    d="M 0,118 L 55,112 L 110,120 L 170,96 L 235,104 L 300,82 L 350,88 L 400,74"
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                />
                {/* Strategy equity curve fill */}
                <path
                    d="M 0,118 L 45,106 L 90,98 L 135,102 L 185,78 L 235,64 L 285,54 L 335,34 L 400,14 L 400,130 L 0,130 Z"
                    fill="url(#btEquityFill)"
                />
                {/* Strategy equity curve stroke */}
                <path
                    d="M 0,118 L 45,106 L 90,98 L 135,102 L 185,78 L 235,64 L 285,54 L 335,34 L 400,14"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                />
                <circle cx="400" cy="14" r="4" fill="#38bdf8" />
            </svg>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
            {[
                { label: 'SHARPE RATIO', val: '2.41', cls: 'text-cyan-300' },
                { label: 'WIN RATE', val: '64.2%', cls: 'text-[#089981]' },
                { label: 'PROFIT FACTOR', val: '2.18', cls: 'text-white' },
                { label: 'MAX DRAWDOWN', val: '-6.4%', cls: 'text-[#F23645]' },
            ].map((k) => (
                <div key={k.label} className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">{k.label}</span>
                    <span className={`text-sm font-bold ${k.cls}`}>{k.val}</span>
                </div>
            ))}
        </div>
    </div>
);

const LiquidationMapPreview: React.FC = () => {
    const [mode, setMode] = useState<'Standard' | 'GodMode'>('GodMode');
    const pools =
        mode === 'GodMode'
            ? [
                  { price: '$101,200', leverage: '25x-50x Short', usd: '$48.2M', pct: 92, side: 'short' },
                  { price: '$99,650', leverage: '50x-100x Short', usd: '$31.6M', pct: 72, side: 'short' },
                  { price: '$97,420', leverage: 'MARK PRICE', usd: 'OI $18.4B', pct: 100, side: 'mark' },
                  { price: '$95,800', leverage: '50x-100x Long', usd: '$27.4M', pct: 66, side: 'long' },
                  { price: '$94,150', leverage: '25x Long Cluster', usd: '$54.8M', pct: 96, side: 'long' },
              ]
            : [
                  { price: '$100,500', leverage: 'Short Pool', usd: '$39.0M', pct: 80, side: 'short' },
                  { price: '$98,900', leverage: 'Short Pool', usd: '$18.5M', pct: 46, side: 'short' },
                  { price: '$97,420', leverage: 'MARK PRICE', usd: 'Funding +0.012%', pct: 100, side: 'mark' },
                  { price: '$95,900', leverage: 'Long Pool', usd: '$22.1M', pct: 55, side: 'long' },
                  { price: '$93,800', leverage: 'Long Pool', usd: '$44.3M', pct: 88, side: 'long' },
              ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-mono font-bold text-white">LIQUIDATION HEATMAP • BTC/USDT</span>
                </div>
                <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
                    {(['Standard', 'GodMode'] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => setMode(m)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold transition-colors ${
                                mode === m
                                    ? m === 'GodMode'
                                        ? 'bg-amber-500 text-black'
                                        : 'bg-[#2962FF] text-white'
                                    : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            {m}
                        </button>
                    ))}
                </div>
            </div>

            <div className="space-y-2 font-mono text-xs">
                {pools.map((p) =>
                    p.side === 'mark' ? (
                        <div
                            key={p.price}
                            className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-white/10 border border-white/25 text-white"
                        >
                            <span className="font-bold">{p.price}</span>
                            <span className="text-[10px] tracking-widest text-amber-300">{p.leverage}</span>
                            <span className="text-[11px] text-slate-200">{p.usd}</span>
                        </div>
                    ) : (
                        <div
                            key={p.price}
                            className="relative overflow-hidden rounded-lg border border-white/10 bg-[#070B14] px-3.5 py-2.5 flex items-center justify-between"
                        >
                            <div
                                className={`absolute inset-y-0 left-0 ${
                                    p.side === 'short'
                                        ? 'bg-gradient-to-r from-amber-500/30 to-cyan-400/20'
                                        : 'bg-gradient-to-r from-[#089981]/30 to-[#2962FF]/20'
                                }`}
                                style={{ width: `${p.pct}%` }}
                            />
                            <span className="relative z-10 font-bold text-white">{p.price}</span>
                            <span className="relative z-10 text-[10px] text-slate-300">{p.leverage}</span>
                            <span
                                className={`relative z-10 font-bold ${
                                    p.side === 'short' ? 'text-amber-300' : 'text-emerald-300'
                                }`}
                            >
                                {p.usd}
                            </span>
                        </div>
                    )
                )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">OPEN INTEREST</span>
                    <span className="text-sm font-bold text-white">$18.42B</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">FUNDING RATE</span>
                    <span className="text-sm font-bold text-[#089981]">+0.012%</span>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <span className="text-[10px] text-slate-400 block">STREAM MODE</span>
                    <span className="text-sm font-bold text-amber-300">{mode} Live</span>
                </div>
            </div>
        </div>
    );
};

const AIBuilderPreview: React.FC<{ onJumpSandbox: () => void }> = ({ onJumpSandbox }) => (
    <div className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <span className="text-xs font-mono font-bold text-white">AI FOUNDRY • PROMPT &amp; VISUAL PIPELINE</span>
            <button
                type="button"
                onClick={onJumpSandbox}
                className="text-[11px] font-mono font-semibold text-cyan-300 hover:text-white inline-flex items-center gap-1"
            >
                Try Live Sandbox <ArrowRight className="w-3 h-3" />
            </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
            <div className="rounded-xl bg-[#2962FF]/10 border border-[#2962FF]/35 p-3">
                <span className="text-[10px] text-blue-300 block mb-1">1. TRIGGER NODE</span>
                <span className="text-white font-bold block">WallHunter Sweep</span>
                <span className="text-[10px] text-slate-400">15m + L2 Depth</span>
            </div>
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3">
                <span className="text-[10px] text-amber-300 block mb-1">2. AI FILTER</span>
                <span className="text-white font-bold block">Sentiment + VWAP</span>
                <span className="text-[10px] text-slate-400">Regime Verified</span>
            </div>
            <div className="rounded-xl bg-[#089981]/15 border border-[#089981]/35 p-3">
                <span className="text-[10px] text-emerald-300 block mb-1">3. EXECUTION</span>
                <span className="text-white font-bold block">Smart Chase SL</span>
                <span className="text-[10px] text-slate-400">Split TP1 / TP2</span>
            </div>
        </div>

        <div className="rounded-xl bg-[#070B14] border border-white/10 p-4 font-mono text-xs leading-relaxed text-slate-300 overflow-x-auto">
            <div>
                <span className="token-keyword">class</span>{' '}
                <span className="token-function">InstitutionalSweepStrategy</span>(CosmoStrategy):
            </div>
            <div className="pl-4">
                <span className="token-keyword">def</span> <span className="token-function">on_bar</span>(self, bar, orderbook):
            </div>
            <div className="pl-8">
                sweep = orderbook.<span className="token-function">detect_liquidity_sweep</span>(min_usd=<span className="token-number">1_500_000</span>)
            </div>
            <div className="pl-8">
                <span className="token-keyword">if</span> sweep <span className="token-keyword">and</span> bar.close &gt; self.<span className="token-function">vwap</span>(bar):
            </div>
            <div className="pl-12">
                self.<span className="token-function">enter_long</span>(size_pct=<span className="token-number">2.0</span>, smart_chase=<span className="token-keyword">True</span>)
            </div>
        </div>
    </div>
);

const AutomatedBotsPreview: React.FC = () => {
    const [mode, setMode] = useState<'Paper' | 'Live'>('Live');
    const bots = [
        { name: 'WallHunter BTC Perp', engine: 'WallHunter', pnl: '+14.8%', status: 'Active', sl: 'Smart Chase' },
        { name: 'SOL/USDT Dynamic Grid', engine: 'Grid Bot', pnl: '+9.4%', status: 'Active', sl: 'Auto Range' },
        { name: 'Binance ↔ Bybit Spread', engine: 'Arbitrage', pnl: '+6.1%', status: 'Active', sl: 'Delta Neutral' },
        { name: 'EUR/USD Session ML', engine: 'Forex Bot', pnl: '+8.2%', status: 'Active', sl: 'Breakeven' },
    ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#089981]" />
                    <span className="text-xs font-mono font-bold text-white">CLOUD BOT LABORATORY • 24/7 FLEET</span>
                </div>
                <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
                    {(['Paper', 'Live'] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => setMode(m)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold transition-colors ${
                                mode === m ? 'bg-[#089981] text-white' : 'text-slate-400 hover:text-white'
                            }`}
                        >
                            {m} Mode
                        </button>
                    ))}
                </div>
            </div>

            <div className="space-y-2">
                {bots.map((bot) => (
                    <div
                        key={bot.name}
                        className="rounded-xl bg-[#070B14] border border-white/10 px-4 py-3 flex items-center justify-between gap-3"
                    >
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-[#089981]" />
                                <p className="text-xs sm:text-sm font-bold text-white truncate">{bot.name}</p>
                            </div>
                            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {bot.engine} • {mode} • {bot.sl}
                            </p>
                        </div>
                        <div className="text-right shrink-0 font-mono">
                            <span className="text-sm font-bold text-[#089981] block">{bot.pnl}</span>
                            <span className="text-[10px] text-slate-500">30D ROI</span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const ManualAPIPreview: React.FC = () => {
    const [side, setSide] = useState<'Long' | 'Short'>('Long');

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#089981]" />
                    <span className="text-xs font-mono font-bold text-white">DIRECT API TERMINAL • BINANCE PERP</span>
                </div>
                <span className="text-[11px] font-mono text-cyan-300">Latency: 11ms • Trade-Only Key</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
                {/* Mini L2 Book */}
                <div className="rounded-xl bg-[#070B14] border border-white/10 p-3.5 space-y-1.5">
                    <div className="flex justify-between text-[10px] text-slate-500 pb-1 border-b border-white/5">
                        <span>PRICE (USDT)</span>
                        <span>SIZE (BTC)</span>
                    </div>
                    {[
                        { p: '97,448.0', s: '14.20', ask: true },
                        { p: '97,435.5', s: '8.95', ask: true },
                        { p: '97,424.0', s: '5.10', ask: true },
                    ].map((r) => (
                        <div key={r.p} className="flex justify-between text-rose-300">
                            <span>{r.p}</span>
                            <span className="text-slate-300">{r.s}</span>
                        </div>
                    ))}
                    <div className="py-1 text-center text-sm font-bold text-white border-y border-white/10">
                        97,420.50
                    </div>
                    {[
                        { p: '97,418.0', s: '11.40', ask: false },
                        { p: '97,410.5', s: '19.85', ask: false },
                        { p: '97,395.0', s: '28.60', ask: false },
                    ].map((r) => (
                        <div key={r.p} className="flex justify-between text-emerald-300">
                            <span>{r.p}</span>
                            <span className="text-slate-300">{r.s}</span>
                        </div>
                    ))}
                </div>

                {/* SmartOrderForm Preview */}
                <div className="rounded-xl bg-[#070B14] border border-white/10 p-3.5 flex flex-col justify-between gap-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                        {(['Long', 'Short'] as const).map((s) => (
                            <button
                                key={s}
                                type="button"
                                onClick={() => setSide(s)}
                                className={`py-1.5 rounded-lg font-bold transition-colors ${
                                    side === s
                                        ? s === 'Long'
                                            ? 'bg-[#089981] text-white'
                                            : 'bg-[#F23645] text-white'
                                        : 'bg-white/5 text-slate-400 hover:text-white'
                                }`}
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                    <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between px-2.5 py-1.5 rounded bg-white/[0.04] border border-white/10">
                            <span className="text-slate-400">Entry</span>
                            <span className="text-white font-bold">$97,420.50</span>
                        </div>
                        <div className="flex justify-between px-2.5 py-1.5 rounded bg-white/[0.04] border border-white/10">
                            <span className="text-slate-400">Split TP1 / TP2</span>
                            <span className="text-[#089981] font-bold">1.5R / 2.8R</span>
                        </div>
                        <div className="flex justify-between px-2.5 py-1.5 rounded bg-cyan-500/10 border border-cyan-400/30">
                            <span className="text-cyan-300">Smart Chase SL</span>
                            <span className="text-white font-bold">ARMED (BE)</span>
                        </div>
                    </div>
                    <div
                        className={`text-center py-2 rounded-lg font-bold text-white ${
                            side === 'Long' ? 'bg-[#089981]/90' : 'bg-[#F23645]/90'
                        }`}
                    >
                        Route {side} Bracket via API
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
   Main TradingView-Style 8-Module Interactive Platform Hub
   ============================================================================ */

interface PlatformShowcaseSectionProps {
    activeModuleId: PlatformModuleId;
    onSelectModule: (id: PlatformModuleId) => void;
    onSignUp: () => void;
    onScrollToTarget: (targetId: string, presetId?: string) => void;
}

export const PlatformShowcaseSection: React.FC<PlatformShowcaseSectionProps> = ({
    activeModuleId,
    onSelectModule,
    onSignUp,
    onScrollToTarget,
}) => {
    const ref = useScrollAnimation(0.02);
    const thermalGuard = isThermalGuardActive();
    const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const hasMountedRef = useRef(false);
    const activeModule = PLATFORM_MODULES.find((m) => m.id === activeModuleId) || PLATFORM_MODULES[0];
    const accent = ACCENT_STYLES[activeModule.accentColor];

    useEffect(() => {
        if (!hasMountedRef.current) {
            hasMountedRef.current = true;
            return;
        }
        const btn = tabBtnRefs.current[activeModuleId];
        if (btn && typeof btn.scrollIntoView === 'function') {
            btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
    }, [activeModuleId]);

    const renderPreview = (id: PlatformModuleId) => {
        switch (id) {
            case 'wallhunter':
                return <WallHunterPreview />;
            case 'ml-studio':
                return <MLStudioPreview />;
            case 'sentiment-ai':
                return <SentimentAIPreview />;
            case 'backtester':
                return <BacktesterPreview />;
            case 'liquidation-map':
                return <LiquidationMapPreview />;
            case 'ai-builder':
                return <AIBuilderPreview onJumpSandbox={() => onScrollToTarget('ai-strategy-demo', 'wallhunter')} />;
            case 'bots':
                return <AutomatedBotsPreview />;
            case 'manual-api':
                return <ManualAPIPreview />;
            default:
                return <WallHunterPreview />;
        }
    };

    const handleOverviewCardClick = (id: PlatformModuleId) => {
        onSelectModule(id);
        const hub = document.getElementById('platform-hub-stage');
        if (hub) {
            hub.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    return (
        <section id="platform-hub" ref={ref} className="py-20 md:py-28 relative fade-in-up scroll-mt-20">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* TradingView-Style Section Header */}
                <div className="text-center max-w-3xl mx-auto mb-10 md:mb-12">
                    <p className="text-xs font-mono font-bold uppercase tracking-[0.22em] text-cyan-400 mb-3">
                        Complete Institutional SaaS Suite
                    </p>
                    <h2 className="text-3xl sm:text-5xl md:text-[3.25rem] font-extrabold tracking-tight text-white leading-[1.08]">
                        Where Retail Traders Run{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                            Institutional Systems.
                        </span>
                    </h2>
                    <p className="mt-4 text-base sm:text-lg text-slate-300/90 leading-relaxed">
                        Every tool you need to read order flow, train ML models, decode sentiment, map liquidations, backtest, and execute — without switching platforms.
                    </p>
                </div>

                {/* 8-Module Pill Tab Bar (TradingView Supercharts Rhythm) */}
                <div
                    id="platform-hub-stage"
                    className="flex items-center justify-start lg:justify-center gap-2 overflow-x-auto no-scrollbar pb-3 mb-7 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                    {PLATFORM_MODULES.map((mod) => {
                        const isActive = mod.id === activeModule.id;
                        return (
                            <button
                                key={mod.id}
                                ref={(el) => {
                                    tabBtnRefs.current[mod.id] = el;
                                }}
                                type="button"
                                onClick={() => onSelectModule(mod.id)}
                                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold border whitespace-nowrap shrink-0 transition-all duration-200 ${
                                    isActive
                                        ? accent.tabActive
                                        : `bg-[#0B101B]/80 border-white/10 text-slate-300 hover:text-white hover:border-white/25 ${
                                              thermalGuard ? '' : 'backdrop-blur-md'
                                          }`
                                }`}
                            >
                                {MODULE_ICON_MAP[mod.id]}
                                <span>{mod.shortName}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Main Split Interactive Terminal Stage */}
                <div
                    className={`rounded-3xl border border-white/15 bg-[#0B101B]/95 ${
                        thermalGuard ? 'shadow-lg' : 'backdrop-blur-xl shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
                    } overflow-hidden`}
                >
                    <div className="h-[2px] bg-gradient-to-r from-[#2962FF] via-cyan-400 to-violet-500" />
                    <div className="grid grid-cols-1 lg:grid-cols-12">
                        {/* Left Info Column */}
                        <div className="lg:col-span-5 p-6 sm:p-8 lg:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-white/10">
                            <div>
                                <div className="flex items-center justify-between gap-2 mb-5">
                                    <span
                                        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider border ${accent.badge}`}
                                    >
                                        {MODULE_ICON_MAP[activeModule.id]}
                                        {activeModule.badge}
                                    </span>
                                    <span className="text-[11px] font-mono text-slate-400">
                                        {activeModule.keyMetric.value}
                                    </span>
                                </div>

                                <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight mb-4">
                                    {activeModule.headline}
                                </h3>
                                <p className="text-sm sm:text-base text-slate-300/90 leading-relaxed mb-6">
                                    {activeModule.summary}
                                </p>

                                <ul className="space-y-3 mb-8">
                                    {activeModule.bullets.map((bullet) => (
                                        <li key={bullet} className="flex items-start gap-2.5 text-sm text-slate-200">
                                            <CheckCircle2 className="w-4 h-4 text-[#089981] shrink-0 mt-0.5" />
                                            <span>{bullet}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={onSignUp}
                                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-white text-sm font-bold transition-all shadow-[0_0_25px_rgba(41,98,255,0.35)]"
                                >
                                    <span>{activeModule.ctaLabel}</span>
                                    <ArrowRight className="w-4 h-4" />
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
                                        className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-semibold transition-colors"
                                    >
                                        {activeModule.secondaryAction.label}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Right Interactive UI Stage */}
                        <div className="lg:col-span-7 p-5 sm:p-7 lg:p-9 bg-[#070B14]/75 flex flex-col justify-center">
                            <div className="rounded-2xl border border-white/10 bg-[#0D1322]/95 p-4 sm:p-5 shadow-inner">
                                {renderPreview(activeModule.id)}
                            </div>
                        </div>
                    </div>
                </div>

                {/* At-a-Glance 8-Feature Capability Grid (Instant Overview for Scanners) */}
                <div className="mt-8">
                    <div className="flex items-center justify-between mb-4 px-1">
                        <span className="text-xs font-mono uppercase tracking-[0.18em] text-slate-400">
                            All 8 Core Modules Included in Your Workspace
                        </span>
                        <span className="hidden sm:inline text-xs text-slate-500">
                            Select any card to inspect interactive preview
                        </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        {PLATFORM_MODULES.map((mod) => {
                            const isSelected = mod.id === activeModule.id;
                            const modAccent = ACCENT_STYLES[mod.accentColor];
                            return (
                                <button
                                    key={mod.id}
                                    type="button"
                                    onClick={() => handleOverviewCardClick(mod.id)}
                                    className={`text-left rounded-2xl p-4 sm:p-5 border transition-all duration-200 group ${
                                        isSelected
                                            ? `bg-[#11192E]/95 ${modAccent.border} shadow-[0_0_24px_rgba(41,98,255,0.16)]`
                                            : `bg-[#0B101B]/80 border-white/10 hover:border-white/25 hover:bg-[#10172A]/90 ${
                                                  thermalGuard ? '' : 'backdrop-blur-md'
                                              }`
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2 mb-3">
                                        <div
                                            className={`w-9 h-9 rounded-xl border flex items-center justify-center ${modAccent.iconBg}`}
                                        >
                                            {MODULE_ICON_MAP[mod.id]}
                                        </div>
                                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                                            {mod.category}
                                        </span>
                                    </div>
                                    <h4 className="text-sm sm:text-base font-bold text-white group-hover:text-cyan-300 transition-colors mb-1.5">
                                        {mod.name}
                                    </h4>
                                    <p className="text-xs text-slate-400 leading-relaxed">
                                        {mod.shortDescription}
                                    </p>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default PlatformShowcaseSection;
