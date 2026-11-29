import React from 'react';
import {
    Activity,
    ArrowRightLeft,
    Crown,
    DollarSign,
    Play,
    Radio,
    ShieldAlert,
    Square,
    TrendingUp,
    Zap,
} from 'lucide-react';
import type { QuotaSummary } from '@/services/dashboard';
import type { WsConnectionStatus } from './types';

interface ArbitrageHeaderProps {
    isRunning: boolean;
    isStarting: boolean;
    isStopping: boolean;
    isPaperTrading: boolean;
    wsStatus: WsConnectionStatus;
    quota: QuotaSummary | null;
    spread: number;
    minSpread: number;
    estProfit: number;
    estNetSpread: number;
    isProfitable: boolean;
    livePriceA: number | null;
    livePriceB: number | null;
    exchangeA: string;
    exchangeB: string;
    sessionTradesCount: number;
    sessionRealizedPnl: number;
    virtualBalance: number | null;
    syncedTotalEquity: number | null;
    onStartClick: () => void;
    onStopClick: () => void;
    onNavigateBilling: () => void;
}

const ArbitrageHeader: React.FC<ArbitrageHeaderProps> = ({
    isRunning,
    isStarting,
    isStopping,
    isPaperTrading,
    wsStatus,
    quota,
    spread,
    minSpread,
    estProfit,
    estNetSpread,
    isProfitable,
    livePriceA,
    livePriceB,
    exchangeA,
    exchangeB,
    sessionTradesCount,
    sessionRealizedPnl,
    virtualBalance,
    syncedTotalEquity,
    onStartClick,
    onStopClick,
    onNavigateBilling,
}) => {
    const wsDotClass =
        wsStatus === 'connected'
            ? 'bg-emerald-500'
            : wsStatus === 'connecting'
            ? 'bg-amber-400 animate-pulse'
            : 'bg-slate-400';

    const spreadHit = spread >= minSpread && spread > 0;

    return (
        <div className="space-y-4">
            {/* Top SaaS Command Bar */}
            <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-indigo-500/10 blur-3xl" />

                <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                                <Zap className="w-5 h-5" />
                            </div>
                            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                Arbitrage Execution Engine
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
                            Multi-exchange cross-venue spread monitoring, auto-rebalancing, and Smart Order Routing (SOR).
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {/* WebSocket Live Status Pill */}
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs font-mono">
                            <span className={`w-2 h-2 rounded-full ${wsDotClass}`} />
                            <Radio className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-slate-700 dark:text-slate-300 capitalize">{wsStatus}</span>
                        </div>

                        {/* SaaS Bot Quota Pill */}
                        {quota && (
                            <button
                                type="button"
                                onClick={onNavigateBilling}
                                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 text-xs transition-colors cursor-pointer"
                                title="View SaaS plan & bot quota"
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

                        {/* Engine Status + Start/Stop CTA */}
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
                                {isRunning ? 'Online' : 'Offline'}
                            </div>

                            {isRunning ? (
                                <button
                                    type="button"
                                    onClick={onStopClick}
                                    disabled={isStopping}
                                    className="h-9 px-4 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                >
                                    <Square size={13} fill="currentColor" />
                                    {isStopping ? 'Stopping...' : 'Terminate'}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={onStartClick}
                                    disabled={isStarting}
                                    className="h-9 px-4 rounded-lg bg-gradient-to-r from-cyan-500 to-indigo-500 hover:brightness-110 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
                                >
                                    <Play size={13} fill="currentColor" />
                                    {isStarting ? 'Starting...' : 'Initialize Engine'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* 4 Real-Time KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {/* KPI 1: Live Spread */}
                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Live Market Spread</span>
                        <ArrowRightLeft className="w-4 h-4 text-cyan-500" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span
                            className={`text-2xl font-black font-mono tabular-nums ${
                                spreadHit
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-900 dark:text-white'
                            }`}
                        >
                            {livePriceA !== null || spread !== 0 ? `${spread.toFixed(4)}%` : '—'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Target ≥ {minSpread.toFixed(2)}%
                        </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {isRunning
                            ? spreadHit
                                ? 'Threshold met — signal active'
                                : 'Monitoring cross-venue delta'
                            : 'Start engine to stream live spread'}
                    </div>
                </div>

                {/* KPI 2: Est Net Profit / Trade */}
                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Est. Net / Trade</span>
                        <TrendingUp className={`w-4 h-4 ${isProfitable ? 'text-emerald-500' : 'text-rose-500'}`} />
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span
                            className={`text-2xl font-black font-mono tabular-nums ${
                                isProfitable
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {isProfitable ? '+' : ''}${Number.isFinite(estProfit) ? estProfit.toFixed(2) : '0.00'}
                        </span>
                        <span
                            className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                isProfitable
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {Number.isFinite(estNetSpread) ? `${estNetSpread.toFixed(2)}%` : '0.00%'} net
                        </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        After taker fees across both venues
                    </div>
                </div>

                {/* KPI 3: Venue Price Delta */}
                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Venue Quotes (A → B)</span>
                        <Activity className="w-4 h-4 text-indigo-500" />
                    </div>
                    <div className="mt-2 flex items-center gap-2 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        <span className="truncate">
                            {livePriceA !== null ? `$${livePriceA.toLocaleString()}` : `${exchangeA || 'Exch A'}: —`}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="truncate">
                            {livePriceB !== null ? `$${livePriceB.toLocaleString()}` : `${exchangeB || 'Exch B'}: —`}
                        </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {livePriceA !== null && livePriceB !== null
                            ? `Delta: $${(livePriceB - livePriceA).toFixed(4)}`
                            : 'Awaiting real-time CCXT ticker'}
                    </div>
                </div>

                {/* KPI 4: Session Execution & Wallet */}
                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>{isPaperTrading ? 'Virtual Wallet' : 'Synced Equity'}</span>
                        {isPaperTrading ? (
                            <DollarSign className="w-4 h-4 text-violet-500" />
                        ) : (
                            <ShieldAlert className="w-4 h-4 text-amber-500" />
                        )}
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                            {isPaperTrading
                                ? `$${(virtualBalance ?? 1000).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                  })}`
                                : syncedTotalEquity !== null
                                ? `$${syncedTotalEquity.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                  })}`
                                : '—'}
                        </span>
                        {sessionTradesCount > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                {sessionTradesCount} trades
                            </span>
                        )}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {sessionRealizedPnl !== 0
                            ? `Session PnL: ${sessionRealizedPnl >= 0 ? '+' : ''}$${sessionRealizedPnl.toFixed(2)}`
                            : isPaperTrading
                            ? 'Paper engine starts with $1,000 virtual'
                            : 'Real exchange balance across connected keys'}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ArbitrageHeader;
