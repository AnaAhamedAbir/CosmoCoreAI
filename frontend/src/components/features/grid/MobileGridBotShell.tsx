import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    ChevronDown,
    Crown,
    DollarSign,
    Grid3X3,
    Layers,
    Maximize2,
    Monitor,
    Play,
    Plus,
    Radio,
    RefreshCw,
    SlidersHorizontal,
    Square,
    Terminal,
    Trash2,
    TrendingUp,
    X,
    Zap,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import type { QuotaSummary } from '@/services/dashboard';
import GridConfigPanel from './GridConfigPanel';
import type {
    GridApiKey,
    GridBotRecord,
    GridLogEntry,
    GridOrder,
    GridWsStatus,
} from './types';

export type MobileGridTab = 'chart' | 'config' | 'ladder' | 'logs';

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

export interface MobileGridBotShellProps {
    bots: GridBotRecord[];
    selectedBotId: number | null;
    isRunning: boolean;
    isBusy: boolean;
    isPaperTrading: boolean;
    setIsPaperTrading: (v: boolean) => void;
    exchange: string;
    setExchange: (v: string) => void;
    pair: string;
    setPair: (v: string) => void;
    timeframe: string;
    setTimeframe: (v: string) => void;
    lowerLimit: number;
    setLowerLimit: (v: number) => void;
    upperLimit: number;
    setUpperLimit: (v: number) => void;
    gridCount: number;
    setGridCount: (v: number) => void;
    amountPerGrid: number;
    setAmountPerGrid: (v: number) => void;
    paperBalance: number;
    paperBalanceInit: number;
    setPaperBalanceInit: (v: number) => void;
    apiKeyId: number | undefined;
    setApiKeyId: (v: number | undefined) => void;
    currentPrice: number;
    totalProfit: number;
    roi: number;
    syncedKeyBalance: number | null;
    wsStatus: GridWsStatus;
    quota: QuotaSummary | null;
    availableExchanges: string[];
    availablePairs: string[];
    isLoadingPairs: boolean;
    pairsError: string | null;
    userApiKeys: GridApiKey[];
    activeOrders: GridOrder[];
    logs: GridLogEntry[];
    chartContainerRef: React.RefObject<HTMLDivElement | null>;
    isLoadingChart: boolean;
    chartError: string | null;
    onSelectBot: (id: number) => void;
    onCreateNew: () => void;
    onRefreshPairs: () => void;
    onSaveOnly: () => void;
    onStart: () => void;
    onStop: () => void;
    onPanicSell: () => void;
    onResetPaper: () => void;
    onClearLogs: () => void;
    onFitChart: () => void;
    onNavigateBilling: () => void;
    onNavigateApiKeys: () => void;
}

const formatPrice = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return '—';
    const digits = val < 1 ? 6 : val < 10 ? 4 : 2;
    return `$${val.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    })}`;
};

export const MobileGridBotShell: React.FC<MobileGridBotShellProps> = ({
    bots,
    selectedBotId,
    isRunning,
    isBusy,
    isPaperTrading,
    setIsPaperTrading,
    exchange,
    setExchange,
    pair,
    setPair,
    timeframe,
    setTimeframe,
    lowerLimit,
    setLowerLimit,
    upperLimit,
    setUpperLimit,
    gridCount,
    setGridCount,
    amountPerGrid,
    setAmountPerGrid,
    paperBalance,
    paperBalanceInit,
    setPaperBalanceInit,
    apiKeyId,
    setApiKeyId,
    currentPrice,
    totalProfit,
    roi,
    syncedKeyBalance,
    wsStatus,
    quota,
    availableExchanges,
    availablePairs,
    isLoadingPairs,
    pairsError,
    userApiKeys,
    activeOrders,
    logs,
    chartContainerRef,
    isLoadingChart,
    chartError,
    onSelectBot,
    onCreateNew,
    onRefreshPairs,
    onSaveOnly,
    onStart,
    onStop,
    onPanicSell,
    onResetPaper,
    onClearLogs,
    onFitChart,
    onNavigateBilling,
    onNavigateApiKeys,
}) => {
    const [activeTab, setActiveTab] = useState<MobileGridTab>('chart');
    const [logFilter, setLogFilter] = useState<'all' | 'success' | 'warning' | 'error'>('all');
    const [isFleetSheetOpen, setIsFleetSheetOpen] = useState(false);

    // Re-fit chart cleanly whenever returning to Chart tab
    useEffect(() => {
        if (activeTab === 'chart') {
            const raf = window.requestAnimationFrame(() => {
                onFitChart();
            });
            return () => window.cancelAnimationFrame(raf);
        }
    }, [activeTab, onFitChart]);

    const runningCount = useMemo(() => bots.filter((b) => b.is_active).length, [bots]);

    const totalAllocation =
        Number.isFinite(gridCount) && Number.isFinite(amountPerGrid)
            ? Math.max(0, gridCount * amountPerGrid)
            : 0;

    const gridSpacing =
        upperLimit > lowerLimit && gridCount >= 2 ? (upperLimit - lowerLimit) / gridCount : 0;
    const spacingPct = lowerLimit > 0 && gridSpacing > 0 ? (gridSpacing / lowerLimit) * 100 : 0;

    const rangeStatus =
        currentPrice <= 0 || upperLimit <= lowerLimit
            ? { label: 'Awaiting Quote', short: 'Awaiting', cls: 'text-slate-400', bg: 'bg-slate-500/10 border-slate-500/20' }
            : currentPrice < lowerLimit
            ? { label: 'Below Lower Band', short: 'Below Band', cls: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10 border-amber-500/25' }
            : currentPrice > upperLimit
            ? { label: 'Above Upper Band', short: 'Above Band', cls: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10 border-amber-500/25' }
            : { label: 'Inside Active Grid', short: 'In Range', cls: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/25' };

    const wsDotClass =
        wsStatus === 'connected'
            ? 'bg-emerald-500 shadow-[0_0_6px_#10b981]'
            : wsStatus === 'connecting'
            ? 'bg-amber-400 animate-pulse'
            : 'bg-slate-400';

    const ladderRows = useMemo(() => {
        if (isRunning && activeOrders.length > 0) {
            return [...activeOrders]
                .sort((a, b) => b.price - a.price)
                .map((o, idx) => ({
                    level: activeOrders.length - idx,
                    price: o.price,
                    side: o.side,
                    status: o.status,
                }));
        }
        if (upperLimit <= lowerLimit || gridCount < 2) return [];
        const step = (upperLimit - lowerLimit) / gridCount;
        const rows: Array<{ level: number; price: number; side: 'buy' | 'sell'; status: string }> = [];
        for (let i = gridCount; i >= 0; i--) {
            const p = lowerLimit + i * step;
            const side: 'buy' | 'sell' = currentPrice > 0 && p > currentPrice ? 'sell' : 'buy';
            rows.push({
                level: i + 1,
                price: p,
                side,
                status: 'preview',
            });
        }
        return rows;
    }, [isRunning, activeOrders, upperLimit, lowerLimit, gridCount, currentPrice]);

    const buyCount = useMemo(() => ladderRows.filter((r) => r.side === 'buy').length, [ladderRows]);
    const sellCount = useMemo(() => ladderRows.filter((r) => r.side === 'sell').length, [ladderRows]);

    const filteredLogs = useMemo(
        () => (logFilter === 'all' ? logs : logs.filter((l) => l.type === logFilter)),
        [logs, logFilter]
    );

    const rangePositionPct = useMemo(() => {
        if (currentPrice <= 0 || upperLimit <= lowerLimit) return null;
        const pct = ((currentPrice - lowerLimit) / (upperLimit - lowerLimit)) * 100;
        return Math.max(0, Math.min(100, pct));
    }, [currentPrice, lowerLimit, upperLimit]);

    const handleSelectBotFromSheet = (id: number) => {
        onSelectBot(id);
        setIsFleetSheetOpen(false);
    };

    const handleCreateNewFromSheet = () => {
        onCreateNew();
        setIsFleetSheetOpen(false);
        setActiveTab('config');
    };

    const navTabs: Array<{
        id: MobileGridTab;
        label: string;
        icon: React.ReactNode;
        badge?: number;
        accent?: boolean;
    }> = [
        { id: 'chart', label: 'Chart', icon: <Activity className="w-4 h-4" /> },
        { id: 'config', label: 'Config', icon: <SlidersHorizontal className="w-4 h-4" /> },
        {
            id: 'ladder',
            label: 'Ladder',
            icon: <Grid3X3 className="w-4 h-4" />,
            badge: ladderRows.length > 0 ? ladderRows.length : undefined,
        },
        {
            id: 'logs',
            label: 'Logs',
            icon: <Terminal className="w-4 h-4" />,
            badge: logs.length > 0 ? logs.length : undefined,
            accent: wsStatus === 'connected',
        },
    ];

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: Identity + Status + Quota + Primary Action */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Grid3X3 className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-black text-slate-900 dark:text-white tracking-tight truncate">
                                    {selectedBotId ? `Grid #${selectedBotId}` : 'Grid Studio'}
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-extrabold uppercase shrink-0 border ${
                                        isPaperTrading
                                            ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    }`}
                                >
                                    {isPaperTrading ? 'SIM' : 'LIVE'}
                                </span>
                                <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${wsDotClass}`}
                                    title={`WebSocket: ${wsStatus}`}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {quota && (
                            <button
                                type="button"
                                onClick={onNavigateBilling}
                                className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex items-center gap-1 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 active:scale-95 cursor-pointer"
                                title="Active bot quota & plan"
                            >
                                <Crown className="w-3 h-3 text-amber-500" />
                                <span>
                                    {quota.usage.active_bots}/
                                    {quota.is_unlimited || quota.limits.max_active_bots === null
                                        ? '∞'
                                        : quota.limits.max_active_bots}
                                </span>
                            </button>
                        )}

                        {isRunning ? (
                            <>
                                <button
                                    type="button"
                                    onClick={onStop}
                                    disabled={isBusy}
                                    className="h-7 px-2.5 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white font-bold text-[10.5px] flex items-center gap-1 active:scale-95 cursor-pointer"
                                >
                                    <Square className="w-2.5 h-2.5" fill="currentColor" />
                                    Stop
                                </button>
                                <button
                                    type="button"
                                    onClick={onPanicSell}
                                    disabled={isBusy}
                                    className="h-7 px-2 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 font-bold text-[10.5px] flex items-center gap-0.5 active:scale-95 cursor-pointer"
                                    title="Panic Exit: cancel orders & market sell"
                                >
                                    <Zap className="w-3 h-3" fill="currentColor" />
                                    Panic
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={onStart}
                                disabled={isBusy}
                                className="h-7 px-2.5 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 disabled:opacity-60 text-white font-bold text-[10.5px] flex items-center gap-1 shadow-sm shadow-cyan-500/20 active:scale-95 cursor-pointer"
                            >
                                <Play className="w-2.5 h-2.5" fill="currentColor" />
                                {selectedBotId ? 'Start' : 'Deploy'}
                            </button>
                        )}
                    </div>
                </div>

                {/* Row 2: Bot Fleet Selector Chip + Live Price + Status + New Bot */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={() => setIsFleetSheetOpen(true)}
                        className="flex items-center gap-1.5 min-w-0 flex-1 h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 active:scale-[0.99] cursor-pointer"
                    >
                        {pair && <CoinLogo symbol={pair} className="w-3.5 h-3.5 shrink-0" />}
                        <span className="font-mono font-bold text-[11px] text-slate-900 dark:text-white truncate">
                            {pair}
                        </span>
                        <span className="text-[9.5px] font-mono uppercase text-slate-500 dark:text-slate-400 shrink-0">
                            {exchange}
                        </span>
                        <span className="ml-auto inline-flex items-center gap-1 text-[9.5px] font-mono font-semibold text-cyan-600 dark:text-cyan-400 shrink-0">
                            <Layers className="w-2.5 h-2.5" />
                            {runningCount}/{bots.length}
                            <ChevronDown className="w-3 h-3 text-slate-400" />
                        </span>
                    </button>

                    <div
                        className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[10px] font-mono font-bold shrink-0 ${
                            isRunning
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <span
                            className={`w-1.5 h-1.5 rounded-full ${
                                isRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                            }`}
                        />
                        <span className="tabular-nums">
                            {currentPrice > 0 ? formatPrice(currentPrice) : isRunning ? 'LIVE' : 'IDLE'}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            onCreateNew();
                            setActiveTab('config');
                        }}
                        className="h-7 w-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
                        title="Create New Grid Bot"
                        aria-label="Create New Grid Bot"
                    >
                        <Plus className="w-3.5 h-3.5" />
                    </button>
                </div>
            </header>

            {/* Main Viewport Body */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {/* TAB 1: CHART & KPIs (Kept persistently mounted so Lightweight-Charts never unmounts) */}
                <div
                    className={`h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 py-2.5 space-y-2.5 ${
                        activeTab === 'chart' ? 'flex flex-col' : 'hidden'
                    }`}
                >
                    {/* 2x2 Compact KPI Bento Grid */}
                    <div className="grid grid-cols-2 gap-2 shrink-0">
                        {/* KPI 1: Live Price & Range */}
                        <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5">
                            <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span>Market Price</span>
                                <Activity className="w-3 h-3 text-cyan-500" />
                            </div>
                            <div className="mt-1 text-[15px] font-black font-mono tabular-nums text-slate-900 dark:text-white truncate">
                                {formatPrice(currentPrice)}
                            </div>
                            <div className={`mt-0.5 text-[10px] font-semibold truncate ${rangeStatus.cls}`}>
                                {rangeStatus.label}
                            </div>
                        </div>

                        {/* KPI 2: Realized P&L & ROI */}
                        <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5">
                            <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span>Realized P&amp;L</span>
                                <TrendingUp
                                    className={`w-3 h-3 ${
                                        totalProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                    }`}
                                />
                            </div>
                            <div className="mt-1 flex items-baseline gap-1.5 min-w-0">
                                <span
                                    className={`text-[15px] font-black font-mono tabular-nums truncate ${
                                        totalProfit >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                >
                                    {totalProfit >= 0 ? '+' : ''}${totalProfit.toFixed(2)}
                                </span>
                                {selectedBotId && (
                                    <span
                                        className={`text-[9.5px] font-mono font-bold px-1 py-0.5 rounded shrink-0 ${
                                            roi >= 0
                                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {roi >= 0 ? '+' : ''}
                                        {roi.toFixed(1)}%
                                    </span>
                                )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {selectedBotId ? 'Backend strategy ledger' : 'Unsaved draft'}
                            </div>
                        </div>

                        {/* KPI 3: Grid Allocation & Spacing */}
                        <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5">
                            <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span>Allocation</span>
                                <Grid3X3 className="w-3 h-3 text-indigo-500" />
                            </div>
                            <div className="mt-1 flex items-baseline gap-1 min-w-0">
                                <span className="text-[15px] font-black font-mono tabular-nums text-slate-900 dark:text-white truncate">
                                    ${totalAllocation.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                    {gridCount || 0}L
                                </span>
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {gridSpacing > 0
                                    ? `Step $${gridSpacing.toFixed(gridSpacing < 1 ? 4 : 2)} (${spacingPct.toFixed(2)}%)`
                                    : 'Set valid bounds'}
                            </div>
                        </div>

                        {/* KPI 4: Paper Wallet / Venue Equity */}
                        <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5">
                            <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span className="truncate">
                                    {isPaperTrading ? 'Paper Wallet' : 'Venue Equity'}
                                </span>
                                <DollarSign className="w-3 h-3 text-violet-500 shrink-0" />
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-1 min-w-0">
                                <span className="text-[14px] font-black font-mono tabular-nums text-slate-900 dark:text-white truncate">
                                    {isPaperTrading
                                        ? `$${paperBalance.toLocaleString(undefined, {
                                              minimumFractionDigits: 0,
                                              maximumFractionDigits: 2,
                                          })}`
                                        : syncedKeyBalance !== null
                                        ? `$${syncedKeyBalance.toLocaleString(undefined, {
                                              minimumFractionDigits: 0,
                                              maximumFractionDigits: 2,
                                          })}`
                                        : '—'}
                                </span>
                                {isPaperTrading && selectedBotId && (
                                    <button
                                        type="button"
                                        onClick={onResetPaper}
                                        disabled={isRunning || isBusy}
                                        className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[9.5px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-0.5 disabled:opacity-45 shrink-0 cursor-pointer"
                                        title="Reset virtual paper wallet"
                                    >
                                        <RefreshCw className="w-2.5 h-2.5" />
                                        Reset
                                    </button>
                                )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {isPaperTrading ? 'Simulated USDT fund' : 'Live API balance'}
                            </div>
                        </div>
                    </div>

                    {/* Live Candlestick & Grid Overlay Chart Card */}
                    <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm shrink-0">
                        <div className="px-2.5 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[10.5px] font-mono font-bold text-slate-900 dark:text-white truncate">
                                        {pair} • {exchange.toUpperCase()}
                                    </span>
                                    <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 shrink-0">
                                        {isRunning && activeOrders.length > 0
                                            ? `${activeOrders.length} active`
                                            : upperLimit > lowerLimit
                                            ? `${gridCount + 1} preview`
                                            : 'No range'}
                                    </span>
                                </div>

                                <button
                                    type="button"
                                    onClick={onFitChart}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-600 dark:text-slate-300 active:scale-95 shrink-0 cursor-pointer"
                                >
                                    <Maximize2 className="w-2.5 h-2.5" />
                                    Fit
                                </button>
                            </div>

                            {/* Quick Timeframe Pills */}
                            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                                {TIMEFRAMES.map((tf) => (
                                    <button
                                        key={tf}
                                        type="button"
                                        onClick={() => setTimeframe(tf)}
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-colors shrink-0 cursor-pointer ${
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

                        {/* Persistent Chart Canvas Container */}
                        <div className="relative h-[285px] w-full">
                            <div ref={chartContainerRef} className="w-full h-full" />

                            {isLoadingChart && (
                                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/40 dark:bg-black/45">
                                    <span className="px-2.5 py-1 rounded-lg bg-slate-900/85 text-white text-[11px] font-mono">
                                        Loading candles...
                                    </span>
                                </div>
                            )}

                            {chartError && !isLoadingChart && (
                                <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex justify-center">
                                    <span className="px-2.5 py-1 rounded-lg bg-rose-500/90 text-white text-[11px] font-medium text-center shadow">
                                        {chartError}
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Compact Band Range Visualizer Footer */}
                        {upperLimit > lowerLimit && (
                            <div className="px-2.5 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.015] space-y-1">
                                <div className="flex items-center justify-between text-[10px] font-mono">
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                        Low {formatPrice(lowerLimit)}
                                    </span>
                                    <span className={`font-bold ${rangeStatus.cls}`}>
                                        {rangeStatus.short}
                                    </span>
                                    <span className="text-rose-600 dark:text-rose-400 font-bold">
                                        High {formatPrice(upperLimit)}
                                    </span>
                                </div>
                                <div className="relative h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                    <div className="absolute inset-0 bg-gradient-to-r from-emerald-500/50 via-cyan-500/50 to-rose-500/50" />
                                    {rangePositionPct !== null && (
                                        <div
                                            className="absolute top-0 bottom-0 w-1.5 rounded-full bg-white shadow-[0_0_6px_#22d3ee] border border-cyan-500 -translate-x-1/2"
                                            style={{ left: `${rangePositionPct}%` }}
                                        />
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Horizontal Deployed Strategies Strip */}
                    <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5 space-y-2 shrink-0">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5 text-cyan-500" />
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                    Deployed Grids
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsFleetSheetOpen(true)}
                                className="text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-400 cursor-pointer"
                            >
                                {runningCount} Running / {bots.length} Total
                            </button>
                        </div>

                        <div className="flex gap-2 overflow-x-auto pb-0.5 hide-scrollbar">
                            <button
                                type="button"
                                onClick={() => {
                                    onCreateNew();
                                    setActiveTab('config');
                                }}
                                className={`min-w-[116px] h-[58px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-1 font-bold text-[10.5px] shrink-0 cursor-pointer border ${
                                    !selectedBotId
                                        ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                <Plus className="w-3.5 h-3.5" />
                                <span>New Grid</span>
                            </button>

                            {bots.map((bot) => {
                                const isSelected = selectedBotId === bot.id;
                                const pnl = bot.total_profit ?? 0;
                                return (
                                    <button
                                        key={bot.id}
                                        type="button"
                                        onClick={() => onSelectBot(bot.id)}
                                        className={`min-w-[168px] h-[58px] p-2 rounded-xl border text-left shrink-0 cursor-pointer flex flex-col justify-between ${
                                            isSelected
                                                ? 'bg-cyan-500/10 border-cyan-500/50 ring-1 ring-cyan-500/20'
                                                : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-1.5 w-full">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <CoinLogo symbol={bot.pair} className="w-3.5 h-3.5 shrink-0" />
                                                <span className="font-mono font-bold text-[11px] text-slate-900 dark:text-white truncate">
                                                    {bot.pair}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <span
                                                    className={`text-[8.5px] font-mono font-bold px-1 py-0.5 rounded uppercase ${
                                                        bot.is_paper_trading
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                                    }`}
                                                >
                                                    {bot.is_paper_trading ? 'SIM' : 'LIVE'}
                                                </span>
                                                <span
                                                    className={`w-1.5 h-1.5 rounded-full ${
                                                        bot.is_active
                                                            ? 'bg-emerald-500 shadow-[0_0_6px_#10b981]'
                                                            : 'bg-slate-400'
                                                    }`}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between text-[10px] w-full">
                                            <span className="font-mono uppercase text-slate-500 dark:text-slate-400">
                                                {bot.exchange} • {bot.grid_count}L
                                            </span>
                                            <span
                                                className={`font-mono font-bold ${
                                                    pnl >= 0
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-rose-600 dark:text-rose-400'
                                                }`}
                                            >
                                                {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                </div>

                {/* TAB 2: CONFIG STUDIO */}
                {activeTab === 'config' && (
                    <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-2.5">
                        {/* Quick Summary Strip */}
                        <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] font-mono">
                            <div className="min-w-0">
                                <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-sans font-bold">
                                    Total Capital
                                </span>
                                <span className="font-bold text-slate-900 dark:text-white">
                                    ${totalAllocation.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({gridCount}L)
                                </span>
                            </div>
                            <div className="text-right min-w-0">
                                <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-sans font-bold">
                                    Grid Step
                                </span>
                                <span className="font-bold text-cyan-600 dark:text-cyan-400">
                                    {gridSpacing > 0 ? `~${spacingPct.toFixed(2)}% / level` : 'Invalid range'}
                                </span>
                            </div>
                        </div>

                        <GridConfigPanel
                            selectedBotId={selectedBotId}
                            isRunning={isRunning}
                            isBusy={isBusy}
                            exchange={exchange}
                            setExchange={setExchange}
                            pair={pair}
                            setPair={setPair}
                            timeframe={timeframe}
                            setTimeframe={setTimeframe}
                            lowerLimit={lowerLimit}
                            setLowerLimit={setLowerLimit}
                            upperLimit={upperLimit}
                            setUpperLimit={setUpperLimit}
                            gridCount={gridCount}
                            setGridCount={setGridCount}
                            amountPerGrid={amountPerGrid}
                            setAmountPerGrid={setAmountPerGrid}
                            isPaperTrading={isPaperTrading}
                            setIsPaperTrading={setIsPaperTrading}
                            paperBalanceInit={paperBalanceInit}
                            setPaperBalanceInit={setPaperBalanceInit}
                            apiKeyId={apiKeyId}
                            setApiKeyId={setApiKeyId}
                            currentPrice={currentPrice}
                            availableExchanges={availableExchanges}
                            availablePairs={availablePairs}
                            isLoadingPairs={isLoadingPairs}
                            pairsError={pairsError}
                            userApiKeys={userApiKeys}
                            onRefreshPairs={onRefreshPairs}
                            onSaveOnly={onSaveOnly}
                            onStart={onStart}
                            onStop={onStop}
                            onNavigateApiKeys={onNavigateApiKeys}
                            compactMobile
                        />
                    </div>
                )}

                {/* TAB 3: GRID LADDER */}
                {activeTab === 'ladder' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2.5 gap-2">
                        {/* Ladder Summary Strip */}
                        <div className="shrink-0 grid grid-cols-3 gap-1.5">
                            <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2 text-center">
                                <span className="text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                                    Buy Levels
                                </span>
                                <span className="font-mono font-black text-sm text-emerald-600 dark:text-emerald-400">
                                    {buyCount}
                                </span>
                            </div>
                            <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2 text-center">
                                <span className="text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                                    Sell Levels
                                </span>
                                <span className="font-mono font-black text-sm text-rose-600 dark:text-rose-400">
                                    {sellCount}
                                </span>
                            </div>
                            <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2 text-center">
                                <span className="text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                                    Size / Grid
                                </span>
                                <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                                    ${amountPerGrid.toFixed(0)}
                                </span>
                            </div>
                        </div>

                        {/* Ladder List Card */}
                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex items-center justify-between text-[10px] font-mono">
                                <span className="font-bold uppercase text-slate-600 dark:text-slate-300">
                                    {isRunning && activeOrders.length > 0
                                        ? `Active Orders (${ladderRows.length})`
                                        : `Preview Ladder (${ladderRows.length})`}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${rangeStatus.bg} ${rangeStatus.cls}`}>
                                    {currentPrice > 0 ? `Spot ${formatPrice(currentPrice)}` : rangeStatus.short}
                                </span>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain divide-y divide-slate-100 dark:divide-white/5">
                                {ladderRows.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                        <Grid3X3 className="w-7 h-7 mb-2 opacity-25" />
                                        <p>Set valid Lower Limit &lt; Upper Limit in Config to generate the grid ladder.</p>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('config')}
                                            className="mt-3 px-3 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold text-[11px] cursor-pointer"
                                        >
                                            Open Config
                                        </button>
                                    </div>
                                ) : (
                                    ladderRows.map((row, idx) => {
                                        const prevRow = idx > 0 ? ladderRows[idx - 1] : null;
                                        const showSpotDivider =
                                            currentPrice > 0 &&
                                            prevRow &&
                                            prevRow.price >= currentPrice &&
                                            row.price < currentPrice;

                                        return (
                                            <React.Fragment key={`${row.level}-${row.price}`}>
                                                {showSpotDivider && (
                                                    <div className="px-3 py-1.5 bg-cyan-500/15 border-y border-cyan-500/30 flex items-center justify-between text-[10.5px] font-mono font-bold text-cyan-700 dark:text-cyan-300">
                                                        <span>LIVE MARKET PRICE</span>
                                                        <span>{formatPrice(currentPrice)}</span>
                                                    </div>
                                                )}
                                                <div className="px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px]">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span className="text-[10px] text-slate-400 w-7 shrink-0">
                                                            #{row.level}
                                                        </span>
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase shrink-0 ${
                                                                row.side === 'buy'
                                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {row.side}
                                                        </span>
                                                        <span className="font-bold text-slate-900 dark:text-white truncate">
                                                            ${row.price.toFixed(row.price < 1 ? 6 : row.price < 10 ? 4 : 2)}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0 text-right">
                                                        <span className="text-[10.5px] text-slate-600 dark:text-slate-300">
                                                            ${amountPerGrid.toFixed(0)}
                                                        </span>
                                                        <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400">
                                                            {row.status}
                                                        </span>
                                                    </div>
                                                </div>
                                            </React.Fragment>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>
                )}

                {/* TAB 4: ACTIVITY LOGS */}
                {activeTab === 'logs' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2.5 gap-2">
                        {/* Filter & WS Status Bar */}
                        <div className="shrink-0 flex items-center justify-between gap-1.5 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-1.5">
                            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                                {(['all', 'success', 'warning', 'error'] as const).map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setLogFilter(f)}
                                        className={`px-2 py-1 rounded-md text-[10px] font-mono uppercase font-bold shrink-0 cursor-pointer ${
                                            logFilter === f
                                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                                                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                                        }`}
                                    >
                                        {f === 'success' ? 'Fills' : f === 'warning' ? 'Warn' : f}
                                    </button>
                                ))}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    <span className={`w-1.5 h-1.5 rounded-full ${wsDotClass}`} />
                                    <Radio className="w-3 h-3" />
                                    <span className="capitalize">{wsStatus}</span>
                                </span>
                                {logs.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={onClearLogs}
                                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                        title="Clear logs"
                                        aria-label="Clear logs"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Terminal Stream */}
                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 font-mono text-[11px] space-y-1.5 bg-slate-950/[0.02] dark:bg-black/30">
                                {filteredLogs.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 text-center px-4">
                                        <Monitor className="w-8 h-8 mb-2 opacity-25" />
                                        <p className="text-xs">
                                            {logs.length === 0
                                                ? 'No grid execution events yet. Deploy or start a bot to stream live logs.'
                                                : `No ${logFilter} entries recorded.`}
                                        </p>
                                    </div>
                                ) : (
                                    filteredLogs.map((log) => (
                                        <div
                                            key={log.id}
                                            className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 space-y-0.5"
                                        >
                                            <div className="text-[9.5px] text-slate-400 dark:text-slate-500">
                                                [{log.timestamp}]
                                            </div>
                                            <div
                                                className={`leading-snug break-words ${
                                                    log.type === 'error'
                                                        ? 'text-rose-600 dark:text-rose-400'
                                                        : log.type === 'success'
                                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                                        : log.type === 'warning'
                                                        ? 'text-amber-600 dark:text-amber-400'
                                                        : 'text-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                {log.message}
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>
                    </div>
                )}
            </div>

            {/* Bottom Thumb-Zone Navigation Dock */}
            <nav
                aria-label="Grid Bot Navigation"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 gap-1">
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
                                        className={`absolute top-1 right-2 px-1 min-w-[15px] h-[14px] rounded-full text-[8.5px] font-mono font-bold flex items-center justify-center ${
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

            {/* Portaled Frosted-Glass Bot Fleet Switcher Bottom Sheet */}
            {isFleetSheetOpen &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                        onClick={() => setIsFleetSheetOpen(false)}
                    >
                        <div
                            className="w-full max-h-[78dvh] rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 flex flex-col overflow-hidden pb-[max(14px,env(safe-area-inset-bottom))]"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Drag Handle */}
                            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>

                            <div className="px-4 py-2 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between shrink-0">
                                <div className="flex items-center gap-2">
                                    <Layers className="w-4 h-4 text-cyan-500" />
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                                            Deployed Grid Strategies
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            {runningCount} Running / {bots.length} Total
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsFleetSheetOpen(false)}
                                    className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                    aria-label="Close bot list"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-3.5 space-y-2">
                                <button
                                    type="button"
                                    onClick={handleCreateNewFromSheet}
                                    className={`w-full p-3 rounded-xl border flex items-center justify-center gap-2 font-bold text-xs cursor-pointer ${
                                        !selectedBotId
                                            ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                                            : 'bg-slate-100/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                                    }`}
                                >
                                    <Plus className="w-4 h-4" />
                                    Create New Grid Bot
                                </button>

                                {bots.map((bot) => {
                                    const isSelected = selectedBotId === bot.id;
                                    const pnl = bot.total_profit ?? 0;
                                    return (
                                        <button
                                            key={bot.id}
                                            type="button"
                                            onClick={() => handleSelectBotFromSheet(bot.id)}
                                            className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                                                isSelected
                                                    ? 'bg-cyan-500/15 border-cyan-500/50 ring-1 ring-cyan-500/25'
                                                    : 'bg-white/80 dark:bg-white/[0.03] border-slate-200 dark:border-white/10'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <CoinLogo symbol={bot.pair} className="w-6 h-6 shrink-0" />
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate">
                                                            #{bot.id} {bot.pair}
                                                        </span>
                                                        <span
                                                            className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                                                                bot.is_paper_trading
                                                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                                                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                                            }`}
                                                        >
                                                            {bot.is_paper_trading ? 'SIM' : 'LIVE'}
                                                        </span>
                                                    </div>
                                                    <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                                        {bot.exchange.toUpperCase()} • {bot.grid_count}L • ${bot.lower_limit}–${bot.upper_limit}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="text-right shrink-0 space-y-0.5">
                                                <div
                                                    className={`font-mono font-bold text-xs ${
                                                        pnl >= 0
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-rose-600 dark:text-rose-400'
                                                    }`}
                                                >
                                                    {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                                                </div>
                                                <div className="flex items-center justify-end gap-1 text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                                    <span
                                                        className={`w-1.5 h-1.5 rounded-full ${
                                                            bot.is_active ? 'bg-emerald-500' : 'bg-slate-400'
                                                        }`}
                                                    />
                                                    {bot.is_active ? 'Running' : 'Idle'}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}

                                {bots.length === 0 && (
                                    <p className="text-center text-xs text-slate-500 dark:text-slate-400 py-4">
                                        No grid bots saved yet. Configure bounds and tap Deploy.
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default MobileGridBotShell;
