import React, { useEffect, useRef, useState } from 'react';
import {
    Activity,
    ArrowDownRight,
    ArrowRightLeft,
    ArrowUpRight,
    Crown,
    DollarSign,
    Monitor,
    Play,
    Radar,
    Radio,
    RefreshCw,
    ShieldAlert,
    SlidersHorizontal,
    Square,
    Terminal,
    Trash2,
    TrendingUp,
    Zap,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import type { QuotaSummary } from '@/services/dashboard';
import type { ExchangeBalanceResult } from '@/services/settings';
import ArbitrageConfigPanel from './ArbitrageConfigPanel';
import SpreadTelemetryPanel from './SpreadTelemetryPanel';
import type {
    ArbitrageOpportunityItem,
    LogEntry,
    SpreadSample,
    WsConnectionStatus,
} from './types';

export type MobileArbTab = 'live' | 'config' | 'radar' | 'logs';

export interface MobileArbitrageBotShellProps {
    isRunning: boolean;
    isStarting: boolean;
    isStopping: boolean;
    isPaperTrading: boolean;
    setIsPaperTrading: (v: boolean) => void;
    wsStatus: WsConnectionStatus;
    quota: QuotaSummary | null;
    autoBalance: boolean;
    setAutoBalance: (v: boolean) => void;
    strategy: string;
    setStrategy: (v: string) => void;
    mode: 'auto' | 'manual';
    setMode: (v: 'auto' | 'manual') => void;
    minSpread: number;
    setMinSpread: (v: number) => void;
    tradeSize: number;
    setTradeSize: (v: number) => void;
    feeExA: number;
    setFeeExA: (v: number) => void;
    feeExB: number;
    setFeeExB: (v: number) => void;
    isTrailingStopEnabled: boolean;
    setIsTrailingStopEnabled: (v: boolean) => void;
    trailingStop: number;
    setTrailingStop: (v: number) => void;
    isSorEnabled: boolean;
    setIsSorEnabled: (v: boolean) => void;
    sorThreshold: number;
    setSorThreshold: (v: number) => void;
    exchangeA: string;
    setExchangeA: (v: string) => void;
    exchangeB: string;
    setExchangeB: (v: string) => void;
    apiKeyA: string;
    setApiKeyA: (v: string) => void;
    apiKeyB: string;
    setApiKeyB: (v: string) => void;
    pair: string;
    setPair: (v: string) => void;
    availableExchanges: string[];
    apiProfiles: Record<string, string[]>;
    availablePairs: string[];
    isLoadingPairs: boolean;
    pairsError: string | null;
    spread: number;
    estProfit: number;
    estNetSpread: number;
    isProfitable: boolean;
    livePriceA: number | null;
    livePriceB: number | null;
    spreadHistory: SpreadSample[];
    balanceA?: ExchangeBalanceResult;
    balanceB?: ExchangeBalanceResult;
    sessionTradesCount: number;
    sessionRealizedPnl: number;
    virtualBalance: number | null;
    syncedTotalEquity: number | null;
    logs: LogEntry[];
    onClearLogs: () => void;
    opportunities: ArbitrageOpportunityItem[];
    isLoadingOpportunities: boolean;
    opportunitiesError: string | null;
    onRefreshPairs: () => void;
    onSwapExchanges: () => void;
    onRefreshOpportunities: () => void;
    onApplyOpportunityPair: (symbol: string) => boolean | void;
    onStartClick: () => void;
    onStopClick: () => void;
    onNavigateBilling: () => void;
    onNavigateApiKeys: () => void;
}

export const MobileArbitrageBotShell: React.FC<MobileArbitrageBotShellProps> = ({
    isRunning,
    isStarting,
    isStopping,
    isPaperTrading,
    setIsPaperTrading,
    wsStatus,
    quota,
    autoBalance,
    setAutoBalance,
    strategy,
    setStrategy,
    mode,
    setMode,
    minSpread,
    setMinSpread,
    tradeSize,
    setTradeSize,
    feeExA,
    setFeeExA,
    feeExB,
    setFeeExB,
    isTrailingStopEnabled,
    setIsTrailingStopEnabled,
    trailingStop,
    setTrailingStop,
    isSorEnabled,
    setIsSorEnabled,
    sorThreshold,
    setSorThreshold,
    exchangeA,
    setExchangeA,
    exchangeB,
    setExchangeB,
    apiKeyA,
    setApiKeyA,
    apiKeyB,
    setApiKeyB,
    pair,
    setPair,
    availableExchanges,
    apiProfiles,
    availablePairs,
    isLoadingPairs,
    pairsError,
    spread,
    estProfit,
    estNetSpread,
    isProfitable,
    livePriceA,
    livePriceB,
    spreadHistory,
    balanceA,
    balanceB,
    sessionTradesCount,
    sessionRealizedPnl,
    virtualBalance,
    syncedTotalEquity,
    logs,
    onClearLogs,
    opportunities,
    isLoadingOpportunities,
    opportunitiesError,
    onRefreshPairs,
    onSwapExchanges,
    onRefreshOpportunities,
    onApplyOpportunityPair,
    onStartClick,
    onStopClick,
    onNavigateBilling,
    onNavigateApiKeys,
}) => {
    const [activeTab, setActiveTab] = useState<MobileArbTab>('live');
    const [logFilter, setLogFilter] = useState<'all' | 'success' | 'warning' | 'error'>('all');
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const logsContainerRef = useRef<HTMLDivElement>(null);

    const spreadHit = spread >= minSpread && spread > 0;

    const wsDotClass =
        wsStatus === 'connected'
            ? 'bg-emerald-500'
            : wsStatus === 'connecting'
            ? 'bg-amber-400 animate-pulse'
            : 'bg-slate-400';

    const filteredLogs =
        logFilter === 'all' ? logs : logs.filter((l) => l.type === logFilter);

    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
        }
    }, [activeTab]);

    useEffect(() => {
        if (activeTab === 'logs' && logsContainerRef.current) {
            logsContainerRef.current.scrollTop = logsContainerRef.current.scrollHeight;
        }
    }, [logs, activeTab]);

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* ── SLIM 2-ROW STICKY PHONE ARBITRAGE HEADER ── */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10">
                <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-violet-500 to-emerald-400" />

                {/* Row 1: Title + Paper/Live Pill + WS + Quota + Start/Stop */}
                <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="relative w-7 h-7 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Zap className="w-4 h-4" />
                            <span
                                className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#070B14] ${
                                    isRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                                }`}
                            />
                        </div>
                        <div className="min-w-0 leading-tight">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[12.5px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    Arbitrage
                                </span>
                                <span
                                    className={`shrink-0 px-1.5 py-0.5 rounded-md text-[8.5px] font-mono font-black uppercase border ${
                                        isPaperTrading
                                            ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                                    }`}
                                >
                                    {isPaperTrading ? 'Paper' : 'Live'}
                                </span>
                            </div>
                            <span className="flex items-center gap-1 text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${wsDotClass}`} />
                                <Radio className="w-2.5 h-2.5 shrink-0" />
                                <span className="capitalize">{wsStatus}</span>
                                <span>•</span>
                                <span>{isRunning ? 'Online' : 'Offline'}</span>
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {quota && (
                            <button
                                type="button"
                                onClick={onNavigateBilling}
                                className="px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[9.5px] font-mono font-black text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 active:scale-95"
                                title="SaaS Bot Quota"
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
                            <button
                                type="button"
                                onClick={onStopClick}
                                disabled={isStopping}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-500 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95 disabled:opacity-50"
                            >
                                <Square className="w-3 h-3 fill-current" />
                                <span>{isStopping ? '...' : 'Stop'}</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onStartClick}
                                disabled={isStarting}
                                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95 disabled:opacity-50"
                            >
                                <Play className="w-3 h-3 fill-current" />
                                <span>{isStarting ? '...' : 'Start'}</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Row 2: Active Venue Route + Live Spread Pill + Est Net */}
                <div className="px-2.5 pb-2 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar font-mono text-[9.5px]">
                    <button
                        type="button"
                        onClick={() => setActiveTab('config')}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 font-bold"
                    >
                        <span className="uppercase text-cyan-600 dark:text-cyan-400">
                            {exchangeA || 'A'}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="uppercase text-violet-600 dark:text-violet-400">
                            {exchangeB || 'B'}
                        </span>
                        <span className="text-slate-400">•</span>
                        <span>{pair}</span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                        <span
                            className={`px-2 py-0.5 rounded-lg font-black border ${
                                spreadHit
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                                    : 'bg-slate-100 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                            }`}
                        >
                            {livePriceA !== null || spread !== 0
                                ? `${spread.toFixed(3)}%`
                                : `≥${minSpread}%`}
                        </span>
                        <span
                            className={`px-2 py-0.5 rounded-lg font-black ${
                                isProfitable
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {isProfitable ? '+' : ''}$
                            {Number.isFinite(estProfit) ? estProfit.toFixed(2) : '0.00'}
                        </span>
                    </div>
                </div>
            </header>

            {/* ── SCROLLABLE TAB WORKSPACE BODY ── */}
            {activeTab === 'logs' ? (
                /* LOGS TAB: Full-height live execution terminal */
                <div className="flex-1 min-h-0 flex flex-col p-2 overflow-hidden">
                    <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 shadow-sm flex flex-col overflow-hidden">
                        <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                                {(['all', 'success', 'warning', 'error'] as const).map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setLogFilter(f)}
                                        className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-mono uppercase font-black transition-colors ${
                                            logFilter === f
                                                ? 'bg-cyan-500 text-slate-950'
                                                : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-white/5'
                                        }`}
                                    >
                                        {f === 'success' ? 'Trades' : f}
                                    </button>
                                ))}
                            </div>
                            {logs.length > 0 && (
                                <button
                                    type="button"
                                    onClick={onClearLogs}
                                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 shrink-0"
                                    title="Clear logs"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        <div
                            ref={logsContainerRef}
                            className="flex-1 min-h-0 p-3 overflow-y-auto touch-pan-y font-mono text-[11px] space-y-1.5 bg-slate-950/[0.02] dark:bg-black/30"
                        >
                            {filteredLogs.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 text-center px-4">
                                    <Monitor size={32} className="mb-2.5 opacity-25" />
                                    <p className="text-xs">
                                        {logs.length === 0
                                            ? 'Engine console ready. Tap Start to stream live execution logs.'
                                            : `No ${logFilter} log entries in this session.`}
                                    </p>
                                </div>
                            ) : (
                                filteredLogs.map((log) => (
                                    <div
                                        key={log.id}
                                        className="flex gap-2 px-1.5 py-1 rounded-lg bg-slate-100/60 dark:bg-white/[0.02]"
                                    >
                                        <span className="text-slate-400 dark:text-slate-500 shrink-0 text-[10px]">
                                            [{log.timestamp}]
                                        </span>
                                        <span
                                            className={`break-words whitespace-pre-wrap ${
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
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <main
                    ref={scrollContainerRef}
                    className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
                >
                    {/* ═════════════════════════════════════════════════════════════
                        TAB 1: LIVE (2x2 KPIs + Cross-Exchange Spread Bridge)
                       ═════════════════════════════════════════════════════════════ */}
                    {activeTab === 'live' && (
                        <div className="space-y-3">
                            {/* Compact 2x2 Real-Time KPIs */}
                            <div className="grid grid-cols-2 gap-2">
                                {/* KPI 1: Live Spread */}
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 shadow-sm">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-500">
                                        <span>Live Spread</span>
                                        <ArrowRightLeft className="w-3.5 h-3.5 text-cyan-500" />
                                    </div>
                                    <div
                                        className={`mt-1 text-lg font-black font-mono tabular-nums ${
                                            spreadHit
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-slate-900 dark:text-white'
                                        }`}
                                    >
                                        {livePriceA !== null || spread !== 0
                                            ? `${spread.toFixed(4)}%`
                                            : '—'}
                                    </div>
                                    <div className="text-[9.5px] font-mono text-slate-400 mt-0.5 truncate">
                                        Target ≥ {minSpread.toFixed(2)}%
                                    </div>
                                </div>

                                {/* KPI 2: Est Net / Trade */}
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 shadow-sm">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-500">
                                        <span>Est. Net/Trade</span>
                                        <TrendingUp
                                            className={`w-3.5 h-3.5 ${
                                                isProfitable ? 'text-emerald-500' : 'text-rose-500'
                                            }`}
                                        />
                                    </div>
                                    <div
                                        className={`mt-1 text-lg font-black font-mono tabular-nums ${
                                            isProfitable
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {isProfitable ? '+' : ''}$
                                        {Number.isFinite(estProfit) ? estProfit.toFixed(2) : '0.00'}
                                    </div>
                                    <div className="text-[9.5px] font-mono text-slate-400 mt-0.5 truncate">
                                        {Number.isFinite(estNetSpread)
                                            ? `${estNetSpread.toFixed(2)}% net`
                                            : '0.00% net'}
                                    </div>
                                </div>

                                {/* KPI 3: Venue Quotes */}
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 shadow-sm">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-500">
                                        <span>Quotes (A→B)</span>
                                        <Activity className="w-3.5 h-3.5 text-indigo-500" />
                                    </div>
                                    <div className="mt-1 text-[11px] font-mono font-black text-slate-900 dark:text-white truncate">
                                        {livePriceA !== null && livePriceB !== null
                                            ? `$${livePriceA.toLocaleString()} → $${livePriceB.toLocaleString()}`
                                            : livePriceA !== null
                                            ? `$${livePriceA.toLocaleString()}`
                                            : `${(exchangeA || 'A').toUpperCase()} → ${(exchangeB || 'B').toUpperCase()}`}
                                    </div>
                                    <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                        {livePriceA !== null && livePriceB !== null
                                            ? `Δ $${(livePriceB - livePriceA).toFixed(4)}`
                                            : 'Awaiting CCXT'}
                                    </div>
                                </div>

                                {/* KPI 4: Wallet / Equity */}
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 shadow-sm">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-500">
                                        <span>{isPaperTrading ? 'Virtual' : 'Equity'}</span>
                                        {isPaperTrading ? (
                                            <DollarSign className="w-3.5 h-3.5 text-violet-500" />
                                        ) : (
                                            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                                        )}
                                    </div>
                                    <div className="mt-1 text-base font-black font-mono tabular-nums text-slate-900 dark:text-white truncate">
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
                                    </div>
                                    <div className="text-[9.5px] font-mono text-slate-400 truncate mt-0.5">
                                        {sessionTradesCount > 0
                                            ? `${sessionTradesCount} trades • ${
                                                  sessionRealizedPnl >= 0 ? '+' : ''
                                              }$${sessionRealizedPnl.toFixed(2)}`
                                            : isPaperTrading
                                            ? 'Paper $1,000 start'
                                            : 'Connected keys'}
                                    </div>
                                </div>
                            </div>

                            {/* Cross-Exchange Spread Bridge & Live History Chart */}
                            <SpreadTelemetryPanel
                                isRunning={isRunning}
                                isPaperTrading={isPaperTrading}
                                pair={pair}
                                exchangeA={exchangeA}
                                exchangeB={exchangeB}
                                apiKeyA={apiKeyA}
                                apiKeyB={apiKeyB}
                                spread={spread}
                                minSpread={minSpread}
                                livePriceA={livePriceA}
                                livePriceB={livePriceB}
                                spreadHistory={spreadHistory}
                                balanceA={balanceA}
                                balanceB={balanceB}
                            />
                        </div>
                    )}

                    {/* ═════════════════════════════════════════════════════════════
                        TAB 2: CONFIG (Full Routing, Parameters & Risk Guardrails)
                       ═════════════════════════════════════════════════════════════ */}
                    {activeTab === 'config' && (
                        <ArbitrageConfigPanel
                            isRunning={isRunning}
                            isPaperTrading={isPaperTrading}
                            setIsPaperTrading={setIsPaperTrading}
                            autoBalance={autoBalance}
                            setAutoBalance={setAutoBalance}
                            strategy={strategy}
                            setStrategy={setStrategy}
                            mode={mode}
                            setMode={setMode}
                            minSpread={minSpread}
                            setMinSpread={setMinSpread}
                            tradeSize={tradeSize}
                            setTradeSize={setTradeSize}
                            feeExA={feeExA}
                            setFeeExA={setFeeExA}
                            feeExB={feeExB}
                            setFeeExB={setFeeExB}
                            isTrailingStopEnabled={isTrailingStopEnabled}
                            setIsTrailingStopEnabled={setIsTrailingStopEnabled}
                            trailingStop={trailingStop}
                            setTrailingStop={setTrailingStop}
                            isSorEnabled={isSorEnabled}
                            setIsSorEnabled={setIsSorEnabled}
                            sorThreshold={sorThreshold}
                            setSorThreshold={setSorThreshold}
                            exchangeA={exchangeA}
                            setExchangeA={setExchangeA}
                            exchangeB={exchangeB}
                            setExchangeB={setExchangeB}
                            apiKeyA={apiKeyA}
                            setApiKeyA={setApiKeyA}
                            apiKeyB={apiKeyB}
                            setApiKeyB={setApiKeyB}
                            pair={pair}
                            setPair={setPair}
                            availableExchanges={availableExchanges}
                            apiProfiles={apiProfiles}
                            availablePairs={availablePairs}
                            isLoadingPairs={isLoadingPairs}
                            pairsError={pairsError}
                            onRefreshPairs={onRefreshPairs}
                            onSwapExchanges={onSwapExchanges}
                            onNavigateApiKeys={onNavigateApiKeys}
                        />
                    )}

                    {/* ═════════════════════════════════════════════════════════════
                        TAB 3: RADAR (Live Cross-Market Opportunity Scanner)
                       ═════════════════════════════════════════════════════════════ */}
                    {activeTab === 'radar' && (
                        <div className="space-y-2.5">
                            <div className="flex items-center justify-between px-1">
                                <span className="text-[10.5px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                    <Radar className="w-3.5 h-3.5 text-cyan-500" />
                                    Live Opportunity Radar ({opportunities.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={onRefreshOpportunities}
                                    disabled={isLoadingOpportunities}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 disabled:opacity-50"
                                >
                                    <RefreshCw
                                        className={`w-3 h-3 ${
                                            isLoadingOpportunities ? 'animate-spin' : ''
                                        }`}
                                    />
                                    <span>Scan {(exchangeA || 'binance').toUpperCase()}</span>
                                </button>
                            </div>

                            {isLoadingOpportunities ? (
                                <div className="space-y-2 animate-pulse">
                                    {[1, 2, 3, 4].map((n) => (
                                        <div
                                            key={n}
                                            className="h-16 rounded-2xl bg-slate-200 dark:bg-white/5"
                                        />
                                    ))}
                                </div>
                            ) : opportunitiesError ? (
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-2.5">
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        {opportunitiesError}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={onRefreshOpportunities}
                                        className="px-3 py-1.5 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 text-xs font-mono font-bold"
                                    >
                                        Retry Scan
                                    </button>
                                </div>
                            ) : opportunities.length === 0 ? (
                                <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-2">
                                    <Radar className="w-8 h-8 mx-auto text-slate-400 opacity-30" />
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        No live divergence signals detected right now on{' '}
                                        {(exchangeA || 'binance').toUpperCase()}.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {opportunities.map((opp) => {
                                        const isBullish = opp.type.includes('Bullish');
                                        return (
                                            <div
                                                key={`${opp.symbol}-${opp.type}`}
                                                className="p-3 rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2.5 shadow-sm"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <CoinLogo
                                                        symbol={opp.symbol}
                                                        className="w-7 h-7 shrink-0"
                                                    />
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                                                                {opp.symbol}
                                                            </span>
                                                            <span
                                                                className={`inline-flex items-center gap-0.5 text-[9px] font-mono font-black px-1.5 py-0.5 rounded-full ${
                                                                    isBullish
                                                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                                }`}
                                                            >
                                                                {isBullish ? (
                                                                    <ArrowUpRight className="w-2.5 h-2.5" />
                                                                ) : (
                                                                    <ArrowDownRight className="w-2.5 h-2.5" />
                                                                )}
                                                                {isBullish ? 'Bull' : 'Bear'}
                                                            </span>
                                                        </div>
                                                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                            24h: {opp.price_change >= 0 ? '+' : ''}
                                                            {Number(opp.price_change).toFixed(2)}% •
                                                            Sent {Number(opp.sentiment).toFixed(2)} •{' '}
                                                            {opp.signal_strength}
                                                        </div>
                                                    </div>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const applied = onApplyOpportunityPair(opp.symbol);
                                                        if (applied !== false) {
                                                            setActiveTab('config');
                                                        }
                                                    }}
                                                    className="shrink-0 px-2.5 py-1.5 rounded-xl bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 text-[10.5px] font-mono font-black active:scale-95"
                                                >
                                                    Load
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </main>
            )}

            {/* ── THUMB-ZONE 4-TAB BOTTOM NAVIGATION DOCK ── */}
            <nav
                aria-label="Arbitrage Bot sections"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            {
                                id: 'live' as const,
                                label: 'Live',
                                icon: Activity,
                                badge: null,
                                dot: isRunning,
                            },
                            {
                                id: 'config' as const,
                                label: 'Config',
                                icon: SlidersHorizontal,
                                badge: null,
                                dot: false,
                            },
                            {
                                id: 'radar' as const,
                                label: 'Radar',
                                icon: Radar,
                                badge:
                                    opportunities.length > 0 ? String(opportunities.length) : null,
                                dot: false,
                            },
                            {
                                id: 'logs' as const,
                                label: 'Logs',
                                icon: Terminal,
                                badge:
                                    logs.length > 0
                                        ? logs.length > 99
                                            ? '99+'
                                            : String(logs.length)
                                        : null,
                                dot: false,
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
                                    {item.dot && (
                                        <span className="absolute -top-0.5 -left-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                    )}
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
        </div>
    );
};

export default MobileArbitrageBotShell;
