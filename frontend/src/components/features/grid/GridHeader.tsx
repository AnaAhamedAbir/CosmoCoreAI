import React from 'react';
import {
    Activity,
    Crown,
    DollarSign,
    Grid3X3,
    Layers,
    Play,
    Plus,
    Radio,
    RefreshCw,
    Square,
    TrendingUp,
    Zap,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import type { QuotaSummary } from '@/services/dashboard';
import type { GridBotRecord, GridWsStatus } from './types';

interface GridHeaderProps {
    bots: GridBotRecord[];
    selectedBotId: number | null;
    isRunning: boolean;
    isBusy: boolean;
    isPaperTrading: boolean;
    pair: string;
    exchange: string;
    currentPrice: number;
    lowerLimit: number;
    upperLimit: number;
    gridCount: number;
    amountPerGrid: number;
    totalProfit: number;
    roi: number;
    paperBalance: number;
    syncedKeyBalance: number | null;
    wsStatus: GridWsStatus;
    quota: QuotaSummary | null;
    onSelectBot: (id: number) => void;
    onCreateNew: () => void;
    onStart: () => void;
    onStop: () => void;
    onPanicSell: () => void;
    onResetPaper: () => void;
    onNavigateBilling: () => void;
}

const GridHeader: React.FC<GridHeaderProps> = ({
    bots,
    selectedBotId,
    isRunning,
    isBusy,
    isPaperTrading,
    pair,
    exchange,
    currentPrice,
    lowerLimit,
    upperLimit,
    gridCount,
    amountPerGrid,
    totalProfit,
    roi,
    paperBalance,
    syncedKeyBalance,
    wsStatus,
    quota,
    onSelectBot,
    onCreateNew,
    onStart,
    onStop,
    onPanicSell,
    onResetPaper,
    onNavigateBilling,
}) => {
    const runningCount = bots.filter((b) => b.is_active).length;
    const totalAllocation =
        Number.isFinite(gridCount) && Number.isFinite(amountPerGrid)
            ? Math.max(0, gridCount * amountPerGrid)
            : 0;
    const gridSpacing =
        upperLimit > lowerLimit && gridCount >= 2 ? (upperLimit - lowerLimit) / gridCount : 0;
    const spacingPct = lowerLimit > 0 && gridSpacing > 0 ? (gridSpacing / lowerLimit) * 100 : 0;

    const rangeStatus =
        currentPrice <= 0 || upperLimit <= lowerLimit
            ? 'Awaiting quote'
            : currentPrice < lowerLimit
            ? 'Below Lower Band'
            : currentPrice > upperLimit
            ? 'Above Upper Band'
            : 'Inside Active Grid';

    const rangeBadgeClass =
        currentPrice <= 0 || upperLimit <= lowerLimit
            ? 'text-slate-400'
            : currentPrice >= lowerLimit && currentPrice <= upperLimit
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-amber-600 dark:text-amber-400';

    const wsDotClass =
        wsStatus === 'connected'
            ? 'bg-emerald-500'
            : wsStatus === 'connecting'
            ? 'bg-amber-400 animate-pulse'
            : 'bg-slate-400';

    return (
        <div className="space-y-4">
            {/* Top SaaS Command Header */}
            <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-emerald-500/10 blur-3xl" />

                <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                                <Grid3X3 className="w-5 h-5" />
                            </div>
                            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                {selectedBotId ? `Grid Bot #${selectedBotId}` : 'Grid Strategy Studio'}
                            </h1>
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                                    isPaperTrading
                                        ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                                }`}
                            >
                                {isPaperTrading ? 'Paper Simulation' : 'Live Capital'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            {selectedBotId
                                ? `Managing ${pair} geometric grid levels on ${exchange.toUpperCase()}`
                                : 'Configure price bounds, grid density, and deploy automated range trading.'}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs font-mono">
                            <span className={`w-2 h-2 rounded-full ${wsDotClass}`} />
                            <Radio className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-slate-700 dark:text-slate-300 capitalize">{wsStatus}</span>
                        </div>

                        {quota && (
                            <button
                                type="button"
                                onClick={onNavigateBilling}
                                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 text-xs transition-colors cursor-pointer"
                            >
                                <Crown className="w-3.5 h-3.5 text-amber-500" />
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    Bots:{' '}
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                        {quota.usage.active_bots}/
                                        {quota.is_unlimited || quota.limits.max_active_bots === null
                                            ? '∞'
                                            : quota.limits.max_active_bots}
                                    </span>
                                </span>
                            </button>
                        )}

                        <div
                            className={`flex items-center gap-2 p-1.5 rounded-xl border transition-all ${
                                isRunning
                                    ? 'bg-emerald-500/10 border-emerald-500/30'
                                    : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/10'
                            }`}
                        >
                            <div
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1.5 uppercase tracking-wider ${
                                    isRunning
                                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                <span
                                    className={`w-2 h-2 rounded-full ${
                                        isRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                                    }`}
                                />
                                {isRunning ? 'Running' : 'Idle'}
                            </div>

                            {isRunning ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={onStop}
                                        disabled={isBusy}
                                        className="h-9 px-3.5 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                                    >
                                        <Square size={13} fill="currentColor" />
                                        Stop
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onPanicSell}
                                        disabled={isBusy}
                                        className="h-9 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-slate-950 border border-amber-500/35 font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                                        title="Cancel open orders and market sell net position"
                                    >
                                        <Zap size={13} fill="currentColor" />
                                        Panic
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    onClick={onStart}
                                    disabled={isBusy}
                                    className="h-9 px-4 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 hover:brightness-110 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer transition-all"
                                >
                                    <Play size={13} fill="currentColor" />
                                    {selectedBotId ? 'Update & Start' : 'Deploy Bot'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* 4 Real-Time KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Live Market Price</span>
                        <Activity className="w-4 h-4 text-cyan-500" />
                    </div>
                    <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                        {currentPrice > 0
                            ? `$${currentPrice.toLocaleString(undefined, {
                                  minimumFractionDigits: currentPrice < 10 ? 4 : 2,
                                  maximumFractionDigits: currentPrice < 10 ? 4 : 2,
                              })}`
                            : '—'}
                    </div>
                    <div className={`mt-1.5 text-[11px] font-semibold ${rangeBadgeClass}`}>
                        {rangeStatus}
                    </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Grid Allocation</span>
                        <Grid3X3 className="w-4 h-4 text-indigo-500" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                            ${totalAllocation.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {gridCount || 0} levels
                        </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {gridSpacing > 0
                            ? `Step: $${gridSpacing.toFixed(gridSpacing < 1 ? 4 : 2)} (~${spacingPct.toFixed(2)}%)`
                            : 'Configure valid price bounds'}
                    </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Bot Realized P&L</span>
                        <TrendingUp
                            className={`w-4 h-4 ${totalProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}
                        />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span
                            className={`text-2xl font-black font-mono tabular-nums ${
                                totalProfit >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {totalProfit >= 0 ? '+' : ''}${totalProfit.toFixed(2)}
                        </span>
                        {selectedBotId && (
                            <span
                                className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                    roi >= 0
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {roi >= 0 ? '+' : ''}
                                {roi.toFixed(2)}%
                            </span>
                        )}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {selectedBotId ? 'Tracked by backend strategy ledger' : 'Select or deploy a bot to track'}
                    </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>{isPaperTrading ? 'Paper Wallet' : 'Synced Venue Equity'}</span>
                        <DollarSign className="w-4 h-4 text-violet-500" />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                            {isPaperTrading
                                ? `$${paperBalance.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                  })}`
                                : syncedKeyBalance !== null
                                ? `$${syncedKeyBalance.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                  })}`
                                : '—'}
                        </span>
                        {isPaperTrading && selectedBotId && (
                            <button
                                type="button"
                                onClick={onResetPaper}
                                disabled={isRunning || isBusy}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-cyan-500/15 text-[11px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10 disabled:opacity-50 cursor-pointer"
                                title="Reset virtual wallet"
                            >
                                <RefreshCw className="w-3 h-3" />
                                Reset
                            </button>
                        )}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {isPaperTrading
                            ? 'Simulated USDT fund for selected bot'
                            : 'Live balance from selected exchange API key'}
                    </div>
                </div>
            </div>

            {/* Bot Portfolio Strip */}
            <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-cyan-500" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                            Deployed Grid Strategies
                        </h3>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-white/5 px-2.5 py-0.5 rounded-lg">
                        {runningCount} Running / {bots.length} Total
                    </span>
                </div>

                <div className="flex gap-3 overflow-x-auto pb-1 hide-scrollbar">
                    <button
                        type="button"
                        onClick={onCreateNew}
                        className={`min-w-[170px] h-[72px] px-4 rounded-xl flex flex-col items-center justify-center gap-1.5 font-bold text-xs transition-all shrink-0 cursor-pointer border ${
                            !selectedBotId
                                ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-300 shadow-sm'
                                : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-cyan-500/40'
                        }`}
                    >
                        <Plus className="w-4 h-4" />
                        <span>New Grid Bot</span>
                    </button>

                    {bots.map((bot) => {
                        const isSelected = selectedBotId === bot.id;
                        const pnl = bot.total_profit ?? 0;
                        return (
                            <button
                                key={bot.id}
                                type="button"
                                onClick={() => onSelectBot(bot.id)}
                                className={`min-w-[215px] h-[72px] p-3 rounded-xl border text-left transition-all shrink-0 cursor-pointer flex flex-col justify-between ${
                                    isSelected
                                        ? 'bg-cyan-500/10 border-cyan-500/50 ring-1 ring-cyan-500/25'
                                        : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10 hover:border-cyan-500/35'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2 w-full">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <CoinLogo symbol={bot.pair} className="h-4 w-4" />
                                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate">
                                            {bot.pair}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span
                                            className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                                                bot.is_paper_trading
                                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                            }`}
                                        >
                                            {bot.is_paper_trading ? 'SIM' : 'LIVE'}
                                        </span>
                                        <span
                                            className={`w-2 h-2 rounded-full ${
                                                bot.is_active
                                                    ? 'bg-emerald-500 shadow-[0_0_8px_#10b981]'
                                                    : 'bg-slate-400'
                                            }`}
                                        />
                                    </div>
                                </div>

                                <div className="flex items-center justify-between text-[11px] w-full">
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

                    {bots.length === 0 && (
                        <div className="flex items-center px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            No grid bots saved yet. Configure parameters below and click Deploy Bot.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default GridHeader;
