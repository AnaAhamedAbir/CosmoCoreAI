import React, { useMemo, useState } from 'react';
import {
    Area,
    AreaChart,
    CartesianGrid,
    ComposedChart,
    Line,
    ReferenceArea,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import {
    Activity,
    AlertTriangle,
    Compass,
    GitBranch,
    RefreshCw,
} from 'lucide-react';
import { REGIME_DEFINITIONS } from '@/constants';
import { useTheme } from '@/context/ThemeContext';
import type { MarketRegime, RegimeDataPoint } from '@/types';
import type { RegimeResponse } from '@/services/regimeService';

export type MobileRegimeTab = 'overview' | 'history' | 'markov';

export interface MobileRegimeClassifierShellProps {
    pairs: string[];
    activePair: string;
    onPairChange: (pair: string) => void;
    loading: boolean;
    error: string | null;
    data: RegimeResponse | null;
    regimeData: RegimeDataPoint[];
    currentRegime: MarketRegime;
    onRefresh: () => void;
}

const REGIME_HEX: Record<string, string> = {
    'Bull Volatile': '#34D399',
    'Bull Stable': '#10B981',
    'Bear Volatile': '#FB7185',
    'Bear Stable': '#F43F5E',
    Ranging: '#FBBF24',
};

const getRegimeHeadingClass = (regime: MarketRegime) => {
    switch (regime) {
        case 'Bull Volatile':
        case 'Bull Stable':
            return 'text-emerald-600 dark:text-emerald-400';
        case 'Bear Volatile':
        case 'Bear Stable':
            return 'text-rose-600 dark:text-rose-400';
        case 'Ranging':
            return 'text-amber-600 dark:text-amber-400';
        default:
            return 'text-slate-700 dark:text-slate-300';
    }
};

const getRegimeBadgeClass = (regime: MarketRegime) => {
    switch (regime) {
        case 'Bull Volatile':
        case 'Bull Stable':
            return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
        case 'Bear Volatile':
        case 'Bear Stable':
            return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
        case 'Ranging':
            return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
        default:
            return 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/15';
    }
};

export const MobileRegimeClassifierShell: React.FC<MobileRegimeClassifierShellProps> = ({
    pairs,
    activePair,
    onPairChange,
    loading,
    error,
    data,
    regimeData,
    currentRegime,
    onRefresh,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const [activeTab, setActiveTab] = useState<MobileRegimeTab>('overview');
    const [historyWindow, setHistoryWindow] = useState<'all' | '60' | '30'>('all');

    const currentRegimeInfo = REGIME_DEFINITIONS[currentRegime] || REGIME_DEFINITIONS['Bull Stable'];
    const latestPoint = regimeData.length > 0 ? regimeData[regimeData.length - 1] : null;
    const trendScore = data?.trend_score;
    const volatilityScore = data?.volatility_score;

    const compassCoords = useMemo(() => {
        const color = REGIME_HEX[currentRegime] || '#94A3B8';
        if (trendScore !== undefined && volatilityScore !== undefined) {
            const x = Math.max(-0.9, Math.min(0.9, volatilityScore * 1.6 - 0.8));
            const y = Math.max(-0.9, Math.min(0.9, trendScore * 0.8));
            return { x, y, color };
        }
        switch (currentRegime) {
            case 'Bull Stable':
                return { x: -0.5, y: 0.7, color };
            case 'Bull Volatile':
                return { x: 0.7, y: 0.7, color };
            case 'Bear Stable':
                return { x: -0.5, y: -0.7, color };
            case 'Bear Volatile':
                return { x: 0.7, y: -0.7, color };
            case 'Ranging':
                return { x: 0, y: 0, color };
            default:
                return { x: 0, y: 0, color };
        }
    }, [currentRegime, trendScore, volatilityScore]);

    const markovTransitions = useMemo(() => {
        if (data?.transition_matrix && data?.regime_map) {
            const currentIdx = Object.keys(data.regime_map).find(
                (key) => data.regime_map[key] === currentRegime,
            );
            if (currentIdx !== undefined) {
                const row = data.transition_matrix[parseInt(currentIdx, 10)];
                if (Array.isArray(row)) {
                    return row
                        .map((prob, idx) => ({
                            target: data.regime_map[String(idx)] as MarketRegime,
                            prob,
                        }))
                        .sort((a, b) => b.prob - a.prob);
                }
            }
        }
        const fallbackRegimes: MarketRegime[] = [
            'Bull Stable',
            'Bull Volatile',
            'Ranging',
            'Bear Stable',
            'Bear Volatile',
        ];
        return fallbackRegimes.map((target) => ({
            target,
            prob: target === currentRegime ? 0.6 : 0.1,
        }));
    }, [currentRegime, data?.transition_matrix, data?.regime_map]);

    const volCurveData = useMemo(() => {
        const points: Array<{ x: number; val: number }> = [];
        let stdDev = 1;
        if (currentRegime.includes('Volatile')) stdDev = 2.5;
        if (currentRegime === 'Ranging') stdDev = 1.5;
        for (let i = -3; i <= 3; i += 0.2) {
            const val =
                (1 / (stdDev * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow(i / stdDev, 2));
            points.push({ x: Number(i.toFixed(1)), val });
        }
        return points;
    }, [currentRegime]);

    const slicedHistory = useMemo(() => {
        if (historyWindow === 'all' || regimeData.length <= 20) return regimeData;
        const pct = historyWindow === '60' ? 0.6 : 0.3;
        const count = Math.max(12, Math.round(regimeData.length * pct));
        return regimeData.slice(-count);
    }, [regimeData, historyWindow]);

    const regimeSpans = useMemo(() => {
        if (slicedHistory.length < 2) return [];
        const spans: Array<{ x1: number; x2: number; regime: MarketRegime }> = [];
        let start = slicedHistory[0].time;
        let activeRegime = slicedHistory[0].regime;
        for (let i = 1; i < slicedHistory.length; i++) {
            const pt = slicedHistory[i];
            if (pt.regime !== activeRegime) {
                spans.push({ x1: start, x2: pt.time, regime: activeRegime });
                start = pt.time;
                activeRegime = pt.regime;
            }
        }
        const lastTime = slicedHistory[slicedHistory.length - 1].time;
        if (lastTime > start) {
            spans.push({ x1: start, x2: lastTime, regime: activeRegime });
        }
        return spans;
    }, [slicedHistory]);

    const regimeBreakdown = useMemo(() => {
        let bull = 0;
        let bear = 0;
        let range = 0;
        for (const pt of slicedHistory) {
            if (pt.regime.startsWith('Bull')) bull += 1;
            else if (pt.regime.startsWith('Bear')) bear += 1;
            else range += 1;
        }
        const total = Math.max(1, slicedHistory.length);
        return {
            bullPct: (bull / total) * 100,
            bearPct: (bear / total) * 100,
            rangePct: (range / total) * 100,
        };
    }, [slicedHistory]);

    const axisColor = isDark ? '#64748B' : '#64748B';
    const gridColor = isDark ? 'rgba(148,163,184,0.12)' : '#E2E8F0';

    const CustomHistoryTooltip = ({ active, payload, label }: any) => {
        if (active && payload && payload.length) {
            const pt = payload[0].payload as RegimeDataPoint;
            return (
                <div className="p-2.5 bg-white/95 dark:bg-[#070B14]/95 rounded-xl shadow-xl border border-slate-200 dark:border-white/15 text-[11px] font-mono">
                    <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mb-1">
                        {new Date(label).toLocaleDateString()}{' '}
                        {new Date(label).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <div className="text-sm font-black text-slate-900 dark:text-white mb-1">
                        ${pt.price.toLocaleString()}
                    </div>
                    <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border inline-block ${getRegimeBadgeClass(
                            pt.regime,
                        )}`}
                    >
                        {pt.regime}
                    </span>
                </div>
            );
        }
        return null;
    };

    const navTabs: Array<{ id: MobileRegimeTab; label: string; icon: React.ReactNode }> = [
        { id: 'overview', label: 'Compass', icon: <Compass className="w-4 h-4" /> },
        { id: 'history', label: 'History', icon: <Activity className="w-4 h-4" /> },
        { id: 'markov', label: 'Markov & Risk', icon: <GitBranch className="w-4 h-4" /> },
    ];

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] text-slate-900 dark:text-white select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: Identity + State Pill + Pair + Refresh */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Compass className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    Regime HMM
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-extrabold uppercase border shrink-0 ${getRegimeBadgeClass(
                                        currentRegime,
                                    )}`}
                                >
                                    {currentRegime}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <select
                            value={activePair}
                            onChange={(e) => onPairChange(e.target.value)}
                            className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[10.5px] font-mono font-bold text-slate-900 dark:text-white outline-none cursor-pointer [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#070B14] dark:[&>option]:text-white"
                            aria-label="Select asset pair"
                        >
                            {pairs.map((p) => (
                                <option key={p} value={p}>
                                    {p}
                                </option>
                            ))}
                        </select>

                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={loading}
                            className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 active:scale-95 disabled:opacity-50 cursor-pointer"
                            title="Refresh HMM Regime Analysis"
                            aria-label="Refresh regime data"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Row 2: 3-Col HMM Telemetry Strip */}
                <div className="grid grid-cols-3 gap-1.5">
                    <div className="min-w-0 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1">
                        <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                            Last Price
                        </span>
                        <span className="block font-mono font-black text-[11.5px] text-slate-900 dark:text-white tabular-nums truncate">
                            {latestPoint ? `$${latestPoint.price.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '--'}
                        </span>
                    </div>

                    <div className="min-w-0 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1">
                        <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                            Trend Score
                        </span>
                        <span
                            className={`block font-mono font-black text-[11.5px] tabular-nums truncate ${
                                trendScore === undefined
                                    ? 'text-slate-500'
                                    : trendScore >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {trendScore !== undefined
                                ? `${trendScore >= 0 ? '+' : ''}${trendScore.toFixed(2)}`
                                : '--'}
                        </span>
                    </div>

                    <div className="min-w-0 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1">
                        <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                            Volatility
                        </span>
                        <span className="block font-mono font-black text-[11.5px] text-purple-600 dark:text-purple-400 tabular-nums truncate">
                            {volatilityScore !== undefined
                                ? `${(volatilityScore * 100).toFixed(0)}% (${volatilityScore > 0.5 ? 'High' : 'Low'})`
                                : currentRegime.includes('Volatile')
                                ? 'High'
                                : 'Low'}
                        </span>
                    </div>
                </div>
            </header>

            {/* Main Viewport Body */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {loading && !data ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2.5 text-slate-500 dark:text-slate-400 p-6">
                        <div className="w-7 h-7 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
                        <span className="text-xs font-mono">Initializing HMM Model...</span>
                    </div>
                ) : (
                    <>
                        {/* TAB 1: OVERVIEW & COMPASS */}
                        {activeTab === 'overview' && (
                            <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-2.5">
                                {error && (
                                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                        <span>{error}</span>
                                    </div>
                                )}

                                {/* Current State Hero Card */}
                                <section className="relative overflow-hidden rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm">
                                    <div className={`absolute top-0 left-0 w-1 h-full ${currentRegimeInfo.color}`} />
                                    <div className="pl-2 space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[9.5px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                                                Current HMM State
                                            </span>
                                            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-bold">
                                                LIVE
                                            </span>
                                        </div>
                                        <h2 className={`text-xl font-black tracking-tight ${getRegimeHeadingClass(currentRegime)}`}>
                                            {currentRegime}
                                        </h2>
                                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                            {currentRegimeInfo.description}
                                        </p>
                                    </div>
                                </section>

                                {/* Regime Compass Quadrant Card */}
                                <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 shadow-sm space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                                            Regime Compass
                                        </h3>
                                        <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                            X: Volatility • Y: Trend
                                        </span>
                                    </div>

                                    <div className="relative w-full h-56 bg-slate-50 dark:bg-[#050505] rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-inner">
                                        {/* Crosshairs */}
                                        <div className="absolute inset-0 flex items-center justify-center">
                                            <div className="w-full h-px bg-slate-200 dark:bg-white/10" />
                                        </div>
                                        <div className="absolute inset-0 flex items-center justify-center">
                                            <div className="h-full w-px bg-slate-200 dark:bg-white/10" />
                                        </div>

                                        {/* Quadrant Labels */}
                                        <span className="absolute top-2 left-1/2 -translate-x-1/2 text-[9px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400 bg-white/90 dark:bg-black/80 px-2 py-0.5 rounded border border-slate-200/70 dark:border-white/10">
                                            Bullish Trend
                                        </span>
                                        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[9px] font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400 bg-white/90 dark:bg-black/80 px-2 py-0.5 rounded border border-slate-200/70 dark:border-white/10">
                                            Bearish Trend
                                        </span>
                                        <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400 [writing-mode:vertical-lr] rotate-180 bg-white/90 dark:bg-black/80 py-1.5 px-0.5 rounded border border-slate-200/70 dark:border-white/10">
                                            Stable
                                        </span>
                                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px] font-bold uppercase tracking-widest text-purple-600 dark:text-purple-400 [writing-mode:vertical-lr] bg-white/90 dark:bg-black/80 py-1.5 px-0.5 rounded border border-slate-200/70 dark:border-white/10">
                                            Volatile
                                        </span>

                                        {/* Live Puck */}
                                        <div
                                            className="absolute w-5 h-5 rounded-full shadow-[0_0_18px_currentColor] transition-all duration-1000 ease-out flex items-center justify-center z-10"
                                            style={{
                                                left: `calc(50% + ${compassCoords.x * 40}%)`,
                                                top: `calc(50% - ${compassCoords.y * 40}%)`,
                                                transform: 'translate(-50%, -50%)',
                                                backgroundColor: compassCoords.color,
                                                color: compassCoords.color,
                                            }}
                                        >
                                            <div className="w-2 h-2 bg-white rounded-full animate-ping" />
                                        </div>

                                        {/* Radar Sweep */}
                                        <div className="absolute inset-0 bg-[conic-gradient(from_0deg,transparent_0_340deg,rgba(99,102,241,0.12)_360deg)] dark:bg-[conic-gradient(from_0deg,transparent_0_340deg,rgba(255,255,255,0.05)_360deg)] animate-[spin_4s_linear_infinite] rounded-full scale-150 opacity-30 pointer-events-none" />
                                    </div>

                                    {/* Top Next Transition Shortcut */}
                                    {markovTransitions[0] && (
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('markov')}
                                            className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between text-xs cursor-pointer active:scale-[0.99]"
                                        >
                                            <span className="text-slate-500 dark:text-slate-400 font-medium">
                                                Highest Markov Next State
                                            </span>
                                            <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">
                                                {markovTransitions[0].target} ({(markovTransitions[0].prob * 100).toFixed(0)}%) →
                                            </span>
                                        </button>
                                    )}
                                </section>
                            </div>
                        )}

                        {/* TAB 2: REGIME HISTORY CHART */}
                        {activeTab === 'history' && (
                            <div className="h-full flex flex-col min-h-0 px-2.5 py-2.5 gap-2">
                                {error && (
                                    <div className="shrink-0 p-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[11px] flex items-center gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate">{error}</span>
                                    </div>
                                )}

                                {/* Legend + Window Selector */}
                                <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                                    <div className="flex items-center gap-2.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                        <span className="flex items-center gap-1">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Bull
                                        </span>
                                        <span className="flex items-center gap-1">
                                            <span className="w-2 h-2 rounded-full bg-rose-500" /> Bear
                                        </span>
                                        <span className="flex items-center gap-1">
                                            <span className="w-2 h-2 rounded-full bg-amber-400" /> Range
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1">
                                        {[
                                            { id: 'all' as const, label: 'All' },
                                            { id: '60' as const, label: '60%' },
                                            { id: '30' as const, label: '30%' },
                                        ].map((w) => (
                                            <button
                                                key={w.id}
                                                type="button"
                                                onClick={() => setHistoryWindow(w.id)}
                                                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold cursor-pointer ${
                                                    historyWindow === w.id
                                                        ? 'bg-cyan-500 text-slate-950'
                                                        : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400'
                                                }`}
                                            >
                                                {w.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Main History Chart Card */}
                                <section className="flex-1 min-h-[240px] rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2 flex flex-col">
                                    <div className="flex-1 min-h-0 w-full">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <ComposedChart data={slicedHistory} margin={{ top: 10, right: 2, left: 2, bottom: 0 }}>
                                                <defs>
                                                    <linearGradient id="mobRegimePriceLine" x1="0" y1="0" x2="0" y2="1">
                                                        <stop offset="0%" stopColor="#6366F1" stopOpacity={1} />
                                                        <stop offset="100%" stopColor="#A855F7" stopOpacity={1} />
                                                    </linearGradient>
                                                </defs>
                                                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                                                <XAxis
                                                    dataKey="time"
                                                    stroke={axisColor}
                                                    tickFormatter={(t) =>
                                                        new Date(t).toLocaleDateString(undefined, {
                                                            month: 'short',
                                                            day: 'numeric',
                                                        })
                                                    }
                                                    tick={{ fontSize: 9.5 }}
                                                    axisLine={false}
                                                    tickLine={false}
                                                    minTickGap={32}
                                                />
                                                <YAxis
                                                    orientation="right"
                                                    stroke={axisColor}
                                                    domain={['auto', 'auto']}
                                                    tickFormatter={(price) => `$${(price / 1000).toFixed(1)}k`}
                                                    tick={{ fontSize: 9.5 }}
                                                    axisLine={false}
                                                    tickLine={false}
                                                    width={48}
                                                />
                                                <Tooltip
                                                    content={<CustomHistoryTooltip />}
                                                    cursor={{ stroke: '#64748B', strokeWidth: 1, strokeDasharray: '4 4' }}
                                                />
                                                {regimeSpans.map((span, i) => (
                                                    <ReferenceArea
                                                        key={`mob-regime-span-${i}-${span.x1}`}
                                                        x1={span.x1}
                                                        x2={span.x2}
                                                        fill={REGIME_HEX[span.regime] || '#94A3B8'}
                                                        fillOpacity={0.18}
                                                        strokeOpacity={0}
                                                    />
                                                ))}
                                                <Line
                                                    type="monotone"
                                                    dataKey="price"
                                                    stroke="url(#mobRegimePriceLine)"
                                                    strokeWidth={2}
                                                    dot={false}
                                                    isAnimationActive={false}
                                                    activeDot={{
                                                        r: 5,
                                                        fill: isDark ? '#fff' : '#6366F1',
                                                        stroke: isDark ? '#6366F1' : '#fff',
                                                        strokeWidth: 2,
                                                    }}
                                                />
                                            </ComposedChart>
                                        </ResponsiveContainer>
                                    </div>
                                </section>

                                {/* Regime Occupancy Distribution Strip */}
                                <section className="shrink-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5 space-y-1.5">
                                    <div className="flex items-center justify-between text-[10px] font-mono font-bold">
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                            Bull {regimeBreakdown.bullPct.toFixed(0)}%
                                        </span>
                                        <span className="text-amber-600 dark:text-amber-400">
                                            Range {regimeBreakdown.rangePct.toFixed(0)}%
                                        </span>
                                        <span className="text-rose-600 dark:text-rose-400">
                                            Bear {regimeBreakdown.bearPct.toFixed(0)}%
                                        </span>
                                    </div>
                                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden flex">
                                        <div className="h-full bg-emerald-500" style={{ width: `${regimeBreakdown.bullPct}%` }} />
                                        <div className="h-full bg-amber-400" style={{ width: `${regimeBreakdown.rangePct}%` }} />
                                        <div className="h-full bg-rose-500 flex-1" />
                                    </div>
                                </section>
                            </div>
                        )}

                        {/* TAB 3: MARKOV MATRIX & RISK DISTRIBUTION */}
                        {activeTab === 'markov' && (
                            <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-2.5">
                                {error && (
                                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                        <span>{error}</span>
                                    </div>
                                )}
                                {/* Markov Transition Probabilities */}
                                <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                                            Next State Probability (Markov)
                                        </h3>
                                        <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                            From {currentRegime}
                                        </span>
                                    </div>

                                    <div className="space-y-2.5">
                                        {markovTransitions.map((t) => {
                                            const isSelf = t.target === currentRegime;
                                            return (
                                                <div key={t.target} className="space-y-1">
                                                    <div className="flex items-center justify-between text-xs">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span
                                                                className={`w-2 h-2 rounded-full shrink-0 ${
                                                                    isSelf ? 'bg-cyan-500 animate-pulse' : 'bg-slate-400 dark:bg-slate-600'
                                                                }`}
                                                            />
                                                            <span
                                                                className={`truncate ${
                                                                    isSelf
                                                                        ? 'text-slate-900 dark:text-white font-bold'
                                                                        : 'text-slate-600 dark:text-slate-400'
                                                                }`}
                                                            >
                                                                {t.target}
                                                            </span>
                                                        </div>
                                                        <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                            {(t.prob * 100).toFixed(0)}%
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-2 bg-slate-100 dark:bg-white/10 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full transition-all duration-700 ${
                                                                isSelf ? 'bg-cyan-500' : 'bg-slate-400 dark:bg-slate-600'
                                                            }`}
                                                            style={{ width: `${Math.max(2, t.prob * 100)}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </section>

                                {/* Risk & Return Distribution Card */}
                                <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                                            Risk Distribution
                                        </h3>
                                        <span className="text-[9.5px] font-mono text-purple-600 dark:text-purple-400">
                                            Gaussian Model
                                        </span>
                                    </div>

                                    <div className="h-36 w-full bg-slate-50 dark:bg-black/25 rounded-xl border border-slate-200 dark:border-white/10 p-1.5">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <AreaChart data={volCurveData}>
                                                <defs>
                                                    <linearGradient id="mobVolGrad" x1="0" y1="0" x2="0" y2="1">
                                                        <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.5} />
                                                        <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
                                                    </linearGradient>
                                                </defs>
                                                <Area
                                                    type="monotone"
                                                    dataKey="val"
                                                    stroke="#8B5CF6"
                                                    strokeWidth={2}
                                                    fill="url(#mobVolGrad)"
                                                    isAnimationActive={false}
                                                />
                                            </AreaChart>
                                        </ResponsiveContainer>
                                    </div>

                                    <p className="text-[10px] text-center font-mono text-slate-500 dark:text-slate-400">
                                        Return Distribution (Simulated)
                                    </p>

                                    <div className="grid grid-cols-2 gap-2 pt-1">
                                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between text-xs">
                                            <span className="text-slate-500 dark:text-slate-400">Est. Volatility</span>
                                            <span className="font-mono font-black text-slate-900 dark:text-white">
                                                {volatilityScore !== undefined && volatilityScore > 0.5 ? 'High' : 'Low'}
                                            </span>
                                        </div>
                                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between text-xs">
                                            <span className="text-slate-500 dark:text-slate-400">Tail Risk</span>
                                            <span className="font-mono font-black text-amber-600 dark:text-amber-400">
                                                Fat
                                            </span>
                                        </div>
                                    </div>
                                </section>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Bottom Thumb-Zone Navigation Dock */}
            <nav
                aria-label="Regime Classifier Navigation"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-3 gap-1">
                    {navTabs.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {tab.icon}
                                <span className="text-[10px] leading-none">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};

export default MobileRegimeClassifierShell;
