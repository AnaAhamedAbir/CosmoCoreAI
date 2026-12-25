import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    AlertTriangle,
    BarChart2,
    CandlestickChart,
    DollarSign,
    FastForward,
    Globe,
    Layers,
    Pause,
    Play,
    Settings2,
    SlidersHorizontal,
    Square,
    Terminal,
    TrendingUp,
    Wifi,
    X,
} from 'lucide-react';
import type { CandlestickData } from 'lightweight-charts';
import Button from '@/components/common/Button';
import SimulationChart, { SimulationChartHandle } from './SimulationChart';
import EquityCurve from './EquityCurve';
import OrderBookWidget from './OrderBookWidget';
import LogConsole, { LogMessage } from './LogConsole';

export type MobileSimTab = 'chart' | 'book' | 'equity' | 'logs';
export type SimConfigTab = 'strategy' | 'execution' | 'environment';

const SPEED_OPTIONS = [
    { label: '1x', value: 1.0 },
    { label: '10x', value: 10.0 },
    { label: '100x', value: 100.0 },
    { label: 'MAX', value: 0 },
] as const;

export interface MobileLiveSimulationShellProps {
    isRunning: boolean;
    isPaused: boolean;
    symbol: string;
    setSymbol: (sym: string) => void;
    price: number;
    pnl: number;
    holdings: number;
    marketData: CandlestickData[];
    equityData: { time: string; value: number; timestamp: number }[];
    bids: number[][];
    asks: number[][];
    logs: LogMessage[];
    onClearLogs: () => void;
    chartRef: React.RefObject<SimulationChartHandle | null>;
    playbackSpeed: number;
    setPlaybackSpeed: (speed: number) => void;
    latency: number;
    setLatency: (ms: number) => void;
    slippage: number;
    setSlippage: (pct: number) => void;
    makerFee: number;
    setMakerFee: (fee: number) => void;
    takerFee: number;
    setTakerFee: (fee: number) => void;
    volumeParticipation: number;
    setVolumeParticipation: (pct: number) => void;
    strategyParams: {
        stop_loss: number;
        take_profit: number;
        buy_probability: number;
    };
    setStrategyParams: React.Dispatch<
        React.SetStateAction<{
            stop_loss: number;
            take_profit: number;
            buy_probability: number;
        }>
    >;
    activeConfigTab: SimConfigTab;
    setActiveConfigTab: (tab: SimConfigTab) => void;
    onStart: () => void;
    onStop: () => void;
    onPause: () => void;
    onResume: () => void;
    onStep: () => void;
    onUpdateParams: () => void;
}

export const MobileLiveSimulationShell: React.FC<MobileLiveSimulationShellProps> = ({
    isRunning,
    isPaused,
    symbol,
    setSymbol,
    price,
    pnl,
    holdings,
    marketData,
    equityData,
    bids,
    asks,
    logs,
    onClearLogs,
    chartRef,
    playbackSpeed,
    setPlaybackSpeed,
    latency,
    setLatency,
    slippage,
    setSlippage,
    makerFee,
    setMakerFee,
    takerFee,
    setTakerFee,
    volumeParticipation,
    setVolumeParticipation,
    strategyParams,
    setStrategyParams,
    activeConfigTab,
    setActiveConfigTab,
    onStart,
    onStop,
    onPause,
    onResume,
    onStep,
    onUpdateParams,
}) => {
    const [activeTab, setActiveTab] = useState<MobileSimTab>('chart');
    const [isConfigSheetOpen, setIsConfigSheetOpen] = useState(false);

    const currentSpeedLabel =
        SPEED_OPTIONS.find((opt) => opt.value === playbackSpeed)?.label || 'MAX';

    const handleCycleSpeed = () => {
        const idx = SPEED_OPTIONS.findIndex((opt) => opt.value === playbackSpeed);
        const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
        setPlaybackSpeed(next.value);
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* ── SLIM 2-ROW STICKY PHONE SIMULATION HEADER ── */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-b border-slate-200 dark:border-white/10">
                <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400" />

                {/* Row 1: Status + Asset Input + Speed Cycle + Config + Start/Stop */}
                <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="relative w-7 h-7 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-300 shrink-0">
                            <Activity className="w-4 h-4" />
                            <span
                                className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#070b14] ${
                                    isRunning
                                        ? isPaused
                                            ? 'bg-amber-400'
                                            : 'bg-emerald-500 animate-pulse'
                                        : 'bg-slate-400'
                                }`}
                            />
                        </div>
                        <input
                            type="text"
                            value={symbol}
                            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                            aria-label="Simulation asset symbol"
                            className="w-24 bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2 py-1 text-xs font-mono font-black text-slate-900 dark:text-white uppercase text-center outline-none focus:ring-1 focus:ring-cyan-500"
                        />
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {/* 1-Tap Playback Speed Cycle */}
                        <button
                            type="button"
                            onClick={handleCycleSpeed}
                            className="px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[10px] font-mono font-black text-indigo-600 dark:text-indigo-300 active:scale-95"
                            title="Cycle playback speed"
                        >
                            {currentSpeedLabel}
                        </button>

                        {/* Config Sheet Button */}
                        <button
                            type="button"
                            onClick={() => setIsConfigSheetOpen(true)}
                            className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95"
                            aria-label="Open simulation configuration"
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                        </button>

                        {/* Primary Transport CTA */}
                        {!isRunning ? (
                            <button
                                type="button"
                                onClick={onStart}
                                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95"
                            >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Start</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onStop}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-300 text-[10px] font-mono font-black uppercase flex items-center gap-1 active:scale-95"
                            >
                                <Square className="w-3 h-3 fill-current" />
                                <span>Stop</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Row 2: Live 3-KPI Strip + Running Pause/Resume/Step Bar */}
                <div className="px-2.5 pb-2 flex items-center justify-between gap-1.5">
                    <div className="grid grid-cols-3 gap-1 flex-1 min-w-0 font-mono">
                        <div className="px-1.5 py-1 rounded-lg bg-slate-100/90 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5 min-w-0">
                            <span className="block text-[8px] uppercase text-slate-500">Price</span>
                            <span className="block text-[10.5px] font-black text-slate-900 dark:text-white truncate">
                                ${price.toFixed(2)}
                            </span>
                        </div>
                        <div className="px-1.5 py-1 rounded-lg bg-slate-100/90 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5 min-w-0">
                            <span className="block text-[8px] uppercase text-slate-500">Net PnL</span>
                            <span
                                className={`block text-[10.5px] font-black truncate ${
                                    pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                }`}
                            >
                                {pnl >= 0 ? '+' : '-'}${Math.abs(pnl).toFixed(2)}
                            </span>
                        </div>
                        <div className="px-1.5 py-1 rounded-lg bg-slate-100/90 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5 min-w-0">
                            <span className="block text-[8px] uppercase text-slate-500">Hold</span>
                            <span className="block text-[10.5px] font-black text-blue-500 truncate">
                                {holdings}
                            </span>
                        </div>
                    </div>

                    {/* Inline Live Transport Controls while running */}
                    {isRunning && (
                        <div className="flex items-center gap-1 shrink-0">
                            {!isPaused ? (
                                <button
                                    type="button"
                                    onClick={onPause}
                                    className="px-2.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-[10px] font-mono font-black flex items-center gap-1 shadow-sm active:scale-95"
                                    title="Pause simulation"
                                >
                                    <Pause className="w-3 h-3 fill-current" />
                                    <span>Pause</span>
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={onResume}
                                        className="p-2 rounded-xl bg-emerald-500 text-slate-950 shadow-sm active:scale-95"
                                        title="Resume simulation"
                                    >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onStep}
                                        className="p-2 rounded-xl bg-blue-500 text-white shadow-sm active:scale-95"
                                        title="Step 1 tick"
                                    >
                                        <FastForward className="w-3.5 h-3.5" />
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </header>

            {/* ── WORKSPACE BODY (PERSISTENT CHART MOUNT SO STREAMING CANDLES NEVER RESET) ── */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {/* TAB 1: PERSISTENT CANDLESTICK CHART */}
                <div
                    className={`absolute inset-0 p-2 flex flex-col ${
                        activeTab === 'chart' ? 'flex' : 'hidden'
                    }`}
                >
                    <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm relative overflow-hidden flex flex-col p-2">
                        <div className="flex items-center justify-between gap-2 pb-1.5 px-1 shrink-0">
                            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[10px] font-mono font-black text-slate-700 dark:text-slate-200">
                                <Activity
                                    className={`w-3 h-3 ${
                                        isRunning
                                            ? isPaused
                                                ? 'text-amber-400'
                                                : 'text-emerald-500 animate-pulse'
                                            : 'text-slate-400'
                                    }`}
                                />
                                <span>
                                    {isPaused ? 'PAUSED' : isRunning ? 'LIVE FEED' : 'READY'}
                                </span>
                                {isRunning && (
                                    <span className="text-cyan-600 dark:text-cyan-400">
                                        ({currentSpeedLabel})
                                    </span>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={() => setIsConfigSheetOpen(true)}
                                className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 hover:text-cyan-500"
                            >
                                SL {strategyParams.stop_loss}% · TP {strategyParams.take_profit}%
                            </button>
                        </div>

                        <div className="flex-1 min-h-0 w-full relative">
                            <SimulationChart
                                ref={chartRef}
                                data={marketData}
                                colors={{
                                    backgroundColor: 'transparent',
                                    textColor: '#94a3b8',
                                }}
                            />
                        </div>
                    </div>
                </div>

                {/* TAB 2: ORDER BOOK */}
                {activeTab === 'book' && (
                    <div className="h-full p-2 flex flex-col overflow-hidden">
                        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden flex flex-col">
                            <div className="shrink-0 px-3 py-2 bg-slate-50 dark:bg-[#0b101d] border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
                                <span className="text-[11px] font-mono font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                    <Layers className="w-3.5 h-3.5 text-cyan-500" />
                                    Live Order Book ({symbol})
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                    {asks.length}A / {bids.length}B
                                </span>
                            </div>
                            <div className="flex-1 min-h-0 overflow-hidden">
                                <OrderBookWidget
                                    bids={bids}
                                    asks={asks}
                                    currentPrice={price}
                                    symbol={symbol}
                                />
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 3: EQUITY CURVE & TELEMETRY */}
                {activeTab === 'equity' && (
                    <div className="h-full overflow-y-auto touch-pan-y p-2.5 space-y-2.5">
                        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm h-[320px] flex flex-col">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[11px] font-mono font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                    <TrendingUp className="w-3.5 h-3.5 text-indigo-500" />
                                    Equity Curve
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">
                                    {equityData.length} ticks
                                </span>
                            </div>
                            <div className="flex-1 min-h-0">
                                <EquityCurve data={equityData} />
                            </div>
                        </div>

                        {/* Active Simulation Environment Snapshot */}
                        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Active Simulation Conditions
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setIsConfigSheetOpen(true)}
                                    className="text-[10.5px] font-mono font-black text-cyan-600 dark:text-cyan-400"
                                >
                                    Tune →
                                </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                                <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5">
                                    <span className="block text-[9px] text-slate-400 uppercase">
                                        Latency / Slippage
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                        {latency}ms · {slippage}%
                                    </span>
                                </div>
                                <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5">
                                    <span className="block text-[9px] text-slate-400 uppercase">
                                        Maker / Taker Fee
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                        {makerFee}% / {takerFee}%
                                    </span>
                                </div>
                                <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5">
                                    <span className="block text-[9px] text-slate-400 uppercase">
                                        Vol Participation
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                        {volumeParticipation}%
                                    </span>
                                </div>
                                <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200/80 dark:border-white/5">
                                    <span className="block text-[9px] text-slate-400 uppercase">
                                        Buy Prob / SL-TP
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                        {(strategyParams.buy_probability * 100).toFixed(0)}% ·{' '}
                                        {strategyParams.stop_loss}/{strategyParams.take_profit}%
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 4: SYSTEM LOG CONSOLE */}
                {activeTab === 'logs' && (
                    <div className="h-full p-2 flex flex-col overflow-hidden">
                        <LogConsole
                            logs={logs}
                            onClear={onClearLogs}
                            className="flex-1 min-h-0 rounded-2xl shadow-sm"
                        />
                    </div>
                )}
            </div>

            {/* ── THUMB-ZONE 4-TAB BOTTOM NAVIGATION DOCK ── */}
            <nav
                aria-label="Live Simulation views"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            {
                                id: 'chart' as const,
                                label: 'Chart',
                                icon: CandlestickChart,
                                badge: null,
                            },
                            {
                                id: 'book' as const,
                                label: 'Book',
                                icon: Layers,
                                badge: bids.length + asks.length > 0 ? String(bids.length + asks.length) : null,
                            },
                            {
                                id: 'equity' as const,
                                label: 'Equity',
                                icon: TrendingUp,
                                badge: null,
                            },
                            {
                                id: 'logs' as const,
                                label: 'Logs',
                                icon: Terminal,
                                badge: logs.length > 0 ? (logs.length > 99 ? '99+' : String(logs.length)) : null,
                            },
                        ] as const
                    ).map((item) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setActiveTab(item.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/35 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 border border-transparent'
                                }`}
                            >
                                <div className="relative">
                                    <Icon className="w-4 h-4" />
                                    {item.badge && (
                                        <span
                                            className={`absolute -top-1.5 -right-3.5 px-1 min-w-[15px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                                                isActive
                                                    ? 'bg-cyan-500 text-slate-950'
                                                    : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[9.5px] font-mono font-black uppercase tracking-tight leading-none">
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>

            {/* ── PORTALED FROSTED-GLASS SHEET: STRATEGY / EXECUTION / ENVIRONMENT CONFIG ── */}
            {isConfigSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
                        onClick={() => setIsConfigSheetOpen(false)}
                    >
                        <div
                            className="w-full max-w-md max-h-[86dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Grab Handle + Header */}
                            <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                            Simulation Engine Controls
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            Strategy rules, execution fees &amp; network environment
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsConfigSheetOpen(false)}
                                        className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                        aria-label="Close config sheet"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Segmented Config Sub-Tabs */}
                                <div className="grid grid-cols-3 gap-1.5 mt-3 p-1 rounded-xl bg-slate-100 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                                    {(
                                        [
                                            { id: 'strategy' as const, label: 'Strategy', icon: TrendingUp },
                                            { id: 'execution' as const, label: 'Exec', icon: SlidersHorizontal },
                                            { id: 'environment' as const, label: 'Env', icon: Globe },
                                        ] as const
                                    ).map((t) => {
                                        const Icon = t.icon;
                                        const active = activeConfigTab === t.id;
                                        return (
                                            <button
                                                key={t.id}
                                                type="button"
                                                onClick={() => setActiveConfigTab(t.id)}
                                                className={`py-1.5 rounded-lg text-[11px] font-mono font-black flex items-center justify-center gap-1 transition-colors ${
                                                    active
                                                        ? 'bg-white dark:bg-cyan-500 text-slate-900 dark:text-slate-950 shadow-sm'
                                                        : 'text-slate-500 dark:text-slate-400'
                                                }`}
                                            >
                                                <Icon className="w-3.5 h-3.5" />
                                                <span>{t.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Sheet Content */}
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4">
                                {activeConfigTab === 'strategy' && (
                                    <div className="space-y-4">
                                        <div className="space-y-3">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase tracking-wider">
                                                Risk Parameters
                                            </label>
                                            <div>
                                                <div className="flex justify-between mb-1">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        Stop Loss
                                                    </span>
                                                    <span className="text-xs font-mono font-black text-cyan-600 dark:text-cyan-400">
                                                        {strategyParams.stop_loss}%
                                                    </span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="0.01"
                                                    max="5.0"
                                                    step="0.01"
                                                    value={strategyParams.stop_loss}
                                                    onChange={(e) =>
                                                        setStrategyParams({
                                                            ...strategyParams,
                                                            stop_loss: parseFloat(e.target.value),
                                                        })
                                                    }
                                                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                                />
                                            </div>
                                            <div>
                                                <div className="flex justify-between mb-1">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        Take Profit
                                                    </span>
                                                    <span className="text-xs font-mono font-black text-cyan-600 dark:text-cyan-400">
                                                        {strategyParams.take_profit}%
                                                    </span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="0.01"
                                                    max="10.0"
                                                    step="0.01"
                                                    value={strategyParams.take_profit}
                                                    onChange={(e) =>
                                                        setStrategyParams({
                                                            ...strategyParams,
                                                            take_profit: parseFloat(e.target.value),
                                                        })
                                                    }
                                                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                                />
                                            </div>
                                        </div>

                                        <div className="space-y-3 pt-3 border-t border-slate-200/70 dark:border-white/10">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase tracking-wider">
                                                Signal Generation
                                            </label>
                                            <div>
                                                <div className="flex justify-between mb-1">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        Buy Probability
                                                    </span>
                                                    <span className="text-xs font-mono font-black text-cyan-600 dark:text-cyan-400">
                                                        {(strategyParams.buy_probability * 100).toFixed(0)}%
                                                    </span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="0"
                                                    max="1"
                                                    step="0.05"
                                                    value={strategyParams.buy_probability}
                                                    onChange={(e) =>
                                                        setStrategyParams({
                                                            ...strategyParams,
                                                            buy_probability: parseFloat(e.target.value),
                                                        })
                                                    }
                                                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                                />
                                            </div>
                                        </div>

                                        <Button
                                            onClick={() => {
                                                onUpdateParams();
                                                setIsConfigSheetOpen(false);
                                            }}
                                            className="w-full py-2.5 rounded-xl text-xs font-mono font-black flex items-center justify-center gap-2"
                                            disabled={!isRunning}
                                        >
                                            <Settings2 className="w-4 h-4" /> APPLY TO LIVE
                                        </Button>
                                    </div>
                                )}

                                {activeConfigTab === 'execution' && (
                                    <div className="space-y-4">
                                        <div className="space-y-2.5">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                                <BarChart2 className="w-3.5 h-3.5" /> Volume Participation
                                            </label>
                                            <input
                                                type="range"
                                                min="1"
                                                max="100"
                                                step="1"
                                                value={volumeParticipation}
                                                onChange={(e) =>
                                                    setVolumeParticipation(parseInt(e.target.value))
                                                }
                                                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                            />
                                            <div className="flex justify-between text-xs font-mono text-slate-500">
                                                <span>Drip Feed (1%)</span>
                                                <span className="text-cyan-600 dark:text-cyan-400 font-black">
                                                    {volumeParticipation}%
                                                </span>
                                            </div>
                                        </div>

                                        <div className="space-y-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                                <DollarSign className="w-3.5 h-3.5" /> Commission Structure
                                            </label>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-[10px] font-mono text-slate-400 block mb-1">
                                                        Maker Fee (%)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        value={makerFee}
                                                        onChange={(e) =>
                                                            setMakerFee(parseFloat(e.target.value))
                                                        }
                                                        className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-mono text-slate-400 block mb-1">
                                                        Taker Fee (%)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        value={takerFee}
                                                        onChange={(e) =>
                                                            setTakerFee(parseFloat(e.target.value))
                                                        }
                                                        className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {activeConfigTab === 'environment' && (
                                    <div className="space-y-4">
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="text-[10px] font-mono font-black text-slate-500 uppercase block mb-1">
                                                    Timeframe
                                                </label>
                                                <select className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none">
                                                    <option>1m</option>
                                                    <option>5m</option>
                                                    <option>1h</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="text-[10px] font-mono font-black text-slate-500 uppercase block mb-1">
                                                    Initial Cash
                                                </label>
                                                <input
                                                    type="number"
                                                    defaultValue={10000}
                                                    className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                                                />
                                            </div>
                                        </div>

                                        <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase flex items-center gap-1.5">
                                                <Wifi className="w-3.5 h-3.5" /> Network Latency
                                            </label>
                                            <input
                                                type="range"
                                                min="0"
                                                max="2000"
                                                step="50"
                                                value={latency}
                                                onChange={(e) => setLatency(parseInt(e.target.value))}
                                                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                            />
                                            <div className="flex justify-between text-xs font-mono text-slate-500">
                                                <span>Instant</span>
                                                <span className="text-cyan-600 dark:text-cyan-400 font-black">
                                                    {latency}ms
                                                </span>
                                            </div>
                                        </div>

                                        <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase flex items-center gap-1.5">
                                                <AlertTriangle className="w-3.5 h-3.5" /> Simulation Slippage
                                            </label>
                                            <input
                                                type="range"
                                                min="0"
                                                max="5"
                                                step="0.1"
                                                value={slippage}
                                                onChange={(e) =>
                                                    setSlippage(parseFloat(e.target.value))
                                                }
                                                className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                            />
                                            <div className="flex justify-between text-xs font-mono text-slate-500">
                                                <span>Zero</span>
                                                <span className="text-cyan-600 dark:text-cyan-400 font-black">
                                                    {slippage}%
                                                </span>
                                            </div>
                                            <p className="text-[10px] text-slate-400">
                                                Adds price drift and execution noise to simulate real conditions.
                                            </p>
                                        </div>

                                        <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
                                            <label className="text-[10.5px] font-mono font-black text-slate-500 uppercase flex items-center gap-1.5">
                                                <FastForward className="w-3.5 h-3.5" /> Playback Engine
                                            </label>
                                            <div className="grid grid-cols-4 gap-1.5 bg-slate-100 dark:bg-[#050811] p-1 rounded-xl border border-slate-200 dark:border-white/10">
                                                {SPEED_OPTIONS.map((opt) => (
                                                    <button
                                                        key={opt.label}
                                                        type="button"
                                                        onClick={() => setPlaybackSpeed(opt.value)}
                                                        className={`py-1.5 text-xs font-mono font-black rounded-lg transition-all ${
                                                            playbackSpeed === opt.value
                                                                ? 'bg-white dark:bg-cyan-500 text-slate-900 dark:text-slate-950 shadow-sm'
                                                                : 'text-slate-500 dark:text-slate-400'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default MobileLiveSimulationShell;
