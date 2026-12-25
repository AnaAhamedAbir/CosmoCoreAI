import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    ArrowRight,
    Maximize2,
    Play,
    RefreshCw,
    SlidersHorizontal,
    Square,
    Terminal,
} from 'lucide-react';
import type { LeadLagBot as BotConfig, LeadLagTradeLog } from '@/services/leadLagService';

export type MobileLeadLagTab = 'chart' | 'config' | 'activity';

const TIMEFRAMES = ['1m', '5m', '15m', '1h'];
const QUICK_TARGETS = ['SOL/USDT', 'ETH/USDT', 'BNB/USDT', 'XRP/USDT', 'AVAX/USDT', 'DOGE/USDT'];

export interface MobileLeadLagBotShellProps {
    bot: BotConfig | null;
    isRunning: boolean;
    isToggling: boolean;
    targetPair: string;
    setTargetPair: (v: string) => void;
    timeframe: string;
    setTimeframe: (v: string) => void;
    tradeSize: number;
    setTradeSize: (v: number) => void;
    stopLoss: number;
    setStopLoss: (v: number) => void;
    takeProfit: number;
    setTakeProfit: (v: number) => void;
    indicators: string;
    setIndicators: (v: string) => void;
    logs: LeadLagTradeLog[];
    chartContainerRef: React.RefObject<HTMLDivElement | null>;
    onToggleBot: () => void;
    onRefreshLogs: () => void;
    onFitChart: () => void;
}

export const MobileLeadLagBotShell: React.FC<MobileLeadLagBotShellProps> = ({
    bot,
    isRunning,
    isToggling,
    targetPair,
    setTargetPair,
    timeframe,
    setTimeframe,
    tradeSize,
    setTradeSize,
    stopLoss,
    setStopLoss,
    takeProfit,
    setTakeProfit,
    indicators,
    setIndicators,
    logs,
    chartContainerRef,
    onToggleBot,
    onRefreshLogs,
    onFitChart,
}) => {
    const [activeTab, setActiveTab] = useState<MobileLeadLagTab>('chart');
    const [isRefreshingLogs, setIsRefreshingLogs] = useState(false);

    // Sync chart dimensions cleanly whenever returning to Chart tab
    useEffect(() => {
        if (activeTab === 'chart') {
            const raf = window.requestAnimationFrame(() => {
                onFitChart();
            });
            return () => window.cancelAnimationFrame(raf);
        }
    }, [activeTab, onFitChart]);

    const leaderPair = bot?.leader_pair || 'BTC/USDT';
    const isPaper = bot?.is_paper_trading !== false;
    const totalPnl = useMemo(() => {
        if (typeof bot?.total_profit === 'number' && Number.isFinite(bot.total_profit) && bot.total_profit !== 0) {
            return bot.total_profit;
        }
        return logs.reduce((acc, l) => acc + (l.pnl || 0), 0);
    }, [bot?.total_profit, logs]);

    const rrRatio = stopLoss > 0 && takeProfit > 0 ? takeProfit / stopLoss : 0;

    const handleManualRefresh = () => {
        setIsRefreshingLogs(true);
        onRefreshLogs();
        window.setTimeout(() => setIsRefreshingLogs(false), 600);
    };

    const navTabs: Array<{
        id: MobileLeadLagTab;
        label: string;
        icon: React.ReactNode;
        badge?: number;
        accent?: boolean;
    }> = [
        { id: 'chart', label: 'Momentum', icon: <Activity className="w-4 h-4" /> },
        { id: 'config', label: 'Config', icon: <SlidersHorizontal className="w-4 h-4" /> },
        {
            id: 'activity',
            label: 'Activity',
            icon: <Terminal className="w-4 h-4" />,
            badge: logs.length > 0 ? logs.length : undefined,
            accent: isRunning,
        },
    ];

    const inputClasses =
        'w-full bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-[13px] font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-cyan-500/60 disabled:opacity-55 disabled:cursor-not-allowed';

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] text-slate-900 dark:text-white select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: Identity + Status + Primary Start/Stop CTA */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Activity className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    Lead-Lag Bot
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-extrabold uppercase border shrink-0 ${
                                        isRunning
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 animate-pulse'
                                            : 'bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-white/10'
                                    }`}
                                >
                                    {isRunning ? 'SYNCING' : 'OFFLINE'}
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold uppercase border shrink-0 ${
                                        isPaper
                                            ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    }`}
                                >
                                    {isPaper ? 'SIM' : 'LIVE'}
                                </span>
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onToggleBot}
                        disabled={!bot || isToggling}
                        className={`h-7 px-3 rounded-lg font-bold text-[10.5px] flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer disabled:opacity-50 ${
                            isRunning
                                ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/25'
                                : 'bg-gradient-to-r from-cyan-500 to-emerald-500 text-white shadow-sm shadow-cyan-500/25'
                        }`}
                    >
                        {isToggling ? (
                            '...'
                        ) : isRunning ? (
                            <>
                                <Square className="w-2.5 h-2.5" fill="currentColor" />
                                STOP
                            </>
                        ) : (
                            <>
                                <Play className="w-2.5 h-2.5" fill="currentColor" />
                                START
                            </>
                        )}
                    </button>
                </div>

                {/* Row 2: Leader -> Target Route Pill + Position + Risk */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={() => setActiveTab('config')}
                        className="flex items-center gap-1.5 min-w-0 flex-1 h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-[10.5px] font-mono cursor-pointer active:scale-[0.99]"
                    >
                        <span className="font-bold text-cyan-600 dark:text-cyan-400 shrink-0">
                            {leaderPair}
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-black text-slate-900 dark:text-white truncate">
                            {targetPair || 'SOL/USDT'}
                        </span>
                        <span className="ml-auto text-[9.5px] text-slate-500 dark:text-slate-400 shrink-0">
                            {timeframe}
                        </span>
                    </button>

                    <div className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                        <span className="font-bold text-slate-900 dark:text-white">
                            ${Number.isFinite(tradeSize) ? tradeSize : 0}
                        </span>
                        <span className="text-slate-300 dark:text-white/20">|</span>
                        <span className="text-rose-600 dark:text-rose-400 font-bold">-{stopLoss}%</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">+{takeProfit}%</span>
                    </div>
                </div>
            </header>

            {/* Main Viewport Body */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {/* TAB 1: MOMENTUM CHART (Persistently mounted via CSS flex/hidden) */}
                <div
                    className={`h-full min-h-0 px-2.5 py-2 gap-2 ${
                        activeTab === 'chart' ? 'flex flex-col' : 'hidden'
                    }`}
                >
                    {/* 3-Col Compact KPI Strip */}
                    <div className="shrink-0 grid grid-cols-3 gap-1.5">
                        <div className="min-w-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                Trigger
                            </span>
                            <span className="block font-mono font-bold text-[10.5px] text-cyan-600 dark:text-cyan-400 truncate">
                                {indicators}
                            </span>
                        </div>

                        <div className="min-w-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                Realized PnL
                            </span>
                            <span
                                className={`block font-mono font-black text-[11px] tabular-nums truncate ${
                                    totalPnl >= 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {totalPnl >= 0 ? '+' : ''}${totalPnl.toFixed(2)}
                            </span>
                        </div>

                        <div className="min-w-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                {isPaper ? 'Paper Bal' : 'Risk/Reward'}
                            </span>
                            <span className="block font-mono font-black text-[11px] text-slate-900 dark:text-white tabular-nums truncate">
                                {isPaper && bot?.paper_balance !== undefined
                                    ? `$${bot.paper_balance.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                                    : rrRatio > 0
                                    ? `1 : ${rrRatio.toFixed(1)}`
                                    : '--'}
                            </span>
                        </div>
                    </div>

                    {/* Leader Pair Momentum Chart Card */}
                    <section className="flex-1 min-h-[250px] rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm flex flex-col">
                        <div className="shrink-0 px-2.5 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <Activity className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                                    <span className="text-[11px] font-mono font-bold text-slate-900 dark:text-white truncate">
                                        {leaderPair} Momentum
                                    </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <select
                                        value={indicators}
                                        onChange={(e) => setIndicators(e.target.value)}
                                        disabled={isRunning}
                                        className="h-6 px-1.5 rounded-md bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-200 outline-none disabled:opacity-55 [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#070B14] dark:[&>option]:text-white"
                                        aria-label="Select trigger indicator"
                                    >
                                        <option value="EMA Crossover">EMA Cross</option>
                                        <option value="Bollinger Breakout">Bollinger</option>
                                    </select>

                                    <button
                                        type="button"
                                        onClick={onFitChart}
                                        className="h-6 px-2 rounded-md bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                                        title="Fit chart content"
                                    >
                                        <Maximize2 className="w-2.5 h-2.5" />
                                        Fit
                                    </button>
                                </div>
                            </div>

                            {/* Quick Timeframe Pills */}
                            <div className="flex items-center gap-1">
                                {TIMEFRAMES.map((tf) => (
                                    <button
                                        key={tf}
                                        type="button"
                                        disabled={isRunning}
                                        onClick={() => setTimeframe(tf)}
                                        className={`flex-1 py-1 rounded-md text-[10px] font-mono font-bold transition-colors cursor-pointer disabled:opacity-55 ${
                                            timeframe === tf
                                                ? 'bg-cyan-500 text-slate-950'
                                                : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        {tf}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Persistent Chart Canvas */}
                        <div className="flex-1 min-h-0 relative w-full">
                            <div ref={chartContainerRef} className="w-full h-full" />
                        </div>
                    </section>
                </div>

                {/* TAB 2: EXECUTION CONFIG */}
                {activeTab === 'config' && (
                    <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-2.5">
                        {isRunning && (
                            <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-mono font-bold text-amber-700 dark:text-amber-300">
                                Parameters locked while bot is running. Stop bot to edit.
                            </div>
                        )}

                        <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3.5 space-y-3.5 shadow-sm">
                            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
                                <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                    Execution Settings
                                </span>
                                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    Leader: {leaderPair}
                                </span>
                            </div>

                            {/* Target Altcoin Pair + Quick Chips */}
                            <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Target Altcoin Pair
                                </label>
                                <input
                                    type="text"
                                    value={targetPair}
                                    onChange={(e) => setTargetPair(e.target.value)}
                                    disabled={isRunning || !bot}
                                    placeholder="e.g. SOL/USDT"
                                    className={inputClasses}
                                />
                                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar pt-0.5">
                                    {QUICK_TARGETS.map((sym) => (
                                        <button
                                            key={sym}
                                            type="button"
                                            disabled={isRunning || !bot}
                                            onClick={() => setTargetPair(sym)}
                                            className={`px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold border shrink-0 cursor-pointer disabled:opacity-45 ${
                                                targetPair.toUpperCase() === sym
                                                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/45'
                                                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                                            }`}
                                        >
                                            {sym.replace('/USDT', '')}
                                        </button>
                                    ))}
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Asset traded automatically based on {leaderPair} momentum.
                                </p>
                            </div>

                            {/* Timeframe & Trigger Indicator */}
                            <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Timeframe
                                    </label>
                                    <select
                                        value={timeframe}
                                        onChange={(e) => setTimeframe(e.target.value)}
                                        disabled={isRunning || !bot}
                                        className={`${inputClasses} [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white`}
                                    >
                                        {TIMEFRAMES.map((tf) => (
                                            <option key={tf} value={tf}>
                                                {tf}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Trigger Signal
                                    </label>
                                    <select
                                        value={indicators}
                                        onChange={(e) => setIndicators(e.target.value)}
                                        disabled={isRunning || !bot}
                                        className={`${inputClasses} [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white`}
                                    >
                                        <option value="EMA Crossover">EMA Crossover</option>
                                        <option value="Bollinger Breakout">Bollinger Breakout</option>
                                    </select>
                                </div>
                            </div>

                            {/* Trade Size */}
                            <div className="space-y-1">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Trade Size (USDT)
                                </label>
                                <input
                                    type="number"
                                    value={Number.isNaN(tradeSize) ? '' : tradeSize}
                                    onChange={(e) => setTradeSize(parseFloat(e.target.value) || 0)}
                                    disabled={isRunning || !bot}
                                    className={inputClasses}
                                />
                            </div>

                            {/* Stop-Loss & Take-Profit */}
                            <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                                        Stop-Loss (%)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={Number.isNaN(stopLoss) ? '' : stopLoss}
                                        onChange={(e) => setStopLoss(parseFloat(e.target.value) || 0)}
                                        disabled={isRunning || !bot}
                                        className={`${inputClasses} focus:border-rose-500/60`}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                        Take-Profit (%)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={Number.isNaN(takeProfit) ? '' : takeProfit}
                                        onChange={(e) => setTakeProfit(parseFloat(e.target.value) || 0)}
                                        disabled={isRunning || !bot}
                                        className={`${inputClasses} focus:border-emerald-500/60`}
                                    />
                                </div>
                            </div>

                            {/* Strategy Summary */}
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
                                <div className="flex items-center justify-between pb-1 border-b border-slate-200/70 dark:border-white/10">
                                    <span className="font-bold text-slate-900 dark:text-white">Strategy Summary</span>
                                    {rrRatio > 0 && (
                                        <span className="text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-400">
                                            R:R 1:{rrRatio.toFixed(1)}
                                        </span>
                                    )}
                                </div>
                                <div className="flex justify-between font-mono text-[11px]">
                                    <span className="text-slate-500 dark:text-slate-400">Watch</span>
                                    <span className="font-bold text-cyan-600 dark:text-cyan-400">
                                        {leaderPair} ({timeframe})
                                    </span>
                                </div>
                                <div className="flex justify-between font-mono text-[11px]">
                                    <span className="text-slate-500 dark:text-slate-400">Trigger</span>
                                    <span className="text-slate-800 dark:text-slate-200">{indicators}</span>
                                </div>
                                <div className="flex justify-between font-mono text-[11px]">
                                    <span className="text-slate-500 dark:text-slate-400">Execute On</span>
                                    <span className="font-bold text-slate-900 dark:text-white">{targetPair}</span>
                                </div>
                                <div className="flex justify-between font-mono text-[11px]">
                                    <span className="text-slate-500 dark:text-slate-400">Position</span>
                                    <span className="font-bold text-slate-900 dark:text-white">${tradeSize}</span>
                                </div>
                            </div>

                            {/* Action CTA */}
                            <button
                                type="button"
                                onClick={onToggleBot}
                                disabled={!bot || isToggling}
                                className={`w-full py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer disabled:opacity-50 ${
                                    isRunning
                                        ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/20'
                                        : 'bg-gradient-to-r from-cyan-500 to-emerald-500 text-white shadow-cyan-500/25'
                                }`}
                            >
                                {isToggling ? (
                                    'PROCESSING...'
                                ) : isRunning ? (
                                    <>
                                        <Square size={14} fill="currentColor" />
                                        STOP LEAD-LAG BOT
                                    </>
                                ) : (
                                    <>
                                        <Play size={14} fill="currentColor" />
                                        START LEAD-LAG BOT
                                    </>
                                )}
                            </button>
                        </section>
                    </div>
                )}

                {/* TAB 3: LIVE TRADE ACTIVITY */}
                {activeTab === 'activity' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2 gap-2">
                        <div className="shrink-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                <RefreshCw
                                    className={`w-3.5 h-3.5 text-cyan-500 shrink-0 ${
                                        isRunning || isRefreshingLogs ? 'animate-spin' : ''
                                    }`}
                                />
                                <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                                    Live Trade Activity ({logs.length})
                                </span>
                            </div>

                            <button
                                type="button"
                                onClick={handleManualRefresh}
                                disabled={!bot}
                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-200 active:scale-95 disabled:opacity-50 cursor-pointer"
                            >
                                Refresh
                            </button>
                        </div>

                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2">
                                {logs.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 p-6 gap-2">
                                        <Terminal className="w-7 h-7 opacity-25 text-cyan-500" />
                                        <p className="text-xs font-mono">No trades executed yet.</p>
                                    </div>
                                ) : (
                                    logs.map((log) => {
                                        const isBuy = log.side.toLowerCase() === 'buy';
                                        const pnlVal = log.pnl ?? 0;
                                        return (
                                            <div
                                                key={log.id}
                                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-1.5"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold uppercase shrink-0 ${
                                                                isBuy
                                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {log.side.toUpperCase()}
                                                        </span>
                                                        <span className="font-mono font-black text-xs text-slate-900 dark:text-white truncate">
                                                            {log.executed_pair}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                                        {new Date(log.created_at).toLocaleTimeString()}
                                                    </span>
                                                </div>

                                                <div className="text-[10.5px] font-mono text-cyan-600 dark:text-cyan-400 leading-snug">
                                                    Trigger: {log.trigger_reason}
                                                </div>

                                                <div className="flex items-center justify-between text-[11px] font-mono pt-1 border-t border-slate-200/70 dark:border-white/10">
                                                    <span className="text-slate-600 dark:text-slate-300">
                                                        Price: <strong className="text-slate-900 dark:text-white">${log.price.toFixed(4)}</strong>
                                                    </span>
                                                    <span
                                                        className={`font-bold ${
                                                            log.pnl !== undefined && pnlVal > 0
                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                : log.pnl !== undefined && pnlVal < 0
                                                                ? 'text-rose-600 dark:text-rose-400'
                                                                : 'text-slate-500 dark:text-slate-400'
                                                        }`}
                                                    >
                                                        PnL:{' '}
                                                        {log.pnl !== undefined && log.pnl !== null
                                                            ? `${pnlVal > 0 ? '+' : ''}${pnlVal.toFixed(2)}`
                                                            : '—'}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>
                )}
            </div>

            {/* Bottom Thumb-Zone Navigation Dock */}
            <nav
                aria-label="Lead-Lag Bot Navigation"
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
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <div className="relative">
                                    {tab.icon}
                                    {tab.accent && (
                                        <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    )}
                                </div>
                                <span className="text-[10px] leading-none">{tab.label}</span>
                                {tab.badge !== undefined && (
                                    <span
                                        className={`absolute top-1 right-3 px-1 min-w-[15px] h-[14px] rounded-full text-[8.5px] font-mono font-bold flex items-center justify-center ${
                                            isActive
                                                ? 'bg-cyan-500 text-slate-950'
                                                : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                                        }`}
                                    >
                                        {tab.badge > 99 ? '99+' : tab.badge}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};

export default MobileLeadLagBotShell;
