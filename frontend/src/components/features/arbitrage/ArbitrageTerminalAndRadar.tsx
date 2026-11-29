import React, { useEffect, useRef, useState } from 'react';
import {
    ArrowDownRight,
    ArrowUpRight,
    Monitor,
    Radar,
    RefreshCw,
    Terminal,
    Trash2,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import type { ArbitrageOpportunityItem, LogEntry } from './types';

interface ArbitrageTerminalAndRadarProps {
    logs: LogEntry[];
    onClearLogs: () => void;
    opportunities: ArbitrageOpportunityItem[];
    isLoadingOpportunities: boolean;
    opportunitiesError: string | null;
    exchangeA: string;
    onRefreshOpportunities: () => void;
    onApplyOpportunityPair: (symbol: string) => void;
}

const ArbitrageTerminalAndRadar: React.FC<ArbitrageTerminalAndRadarProps> = ({
    logs,
    onClearLogs,
    opportunities,
    isLoadingOpportunities,
    opportunitiesError,
    exchangeA,
    onRefreshOpportunities,
    onApplyOpportunityPair,
}) => {
    const [activeTab, setActiveTab] = useState<'logs' | 'radar'>('logs');
    const [logFilter, setLogFilter] = useState<'all' | 'success' | 'warning' | 'error'>('all');
    const logsContainerRef = useRef<HTMLDivElement>(null);

    const filteredLogs =
        logFilter === 'all' ? logs : logs.filter((l) => l.type === logFilter);

    useEffect(() => {
        if (activeTab === 'logs' && logsContainerRef.current) {
            logsContainerRef.current.scrollTop = logsContainerRef.current.scrollHeight;
        }
    }, [logs, activeTab]);

    return (
        <section className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm flex flex-col h-[430px]">
            {/* Tab Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setActiveTab('logs')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            activeTab === 'logs'
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <Terminal className="w-3.5 h-3.5" />
                        System Logs ({logs.length})
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('radar')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            activeTab === 'radar'
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <Radar className="w-3.5 h-3.5" />
                        Live Opportunity Radar ({opportunities.length})
                    </button>
                </div>

                {activeTab === 'logs' ? (
                    <div className="flex items-center gap-1.5">
                        {(['all', 'success', 'warning', 'error'] as const).map((f) => (
                            <button
                                key={f}
                                type="button"
                                onClick={() => setLogFilter(f)}
                                className={`px-2 py-1 rounded-md text-[10px] font-mono uppercase font-bold cursor-pointer transition-colors ${
                                    logFilter === f
                                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                                        : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10'
                                }`}
                            >
                                {f === 'success' ? 'Trades' : f}
                            </button>
                        ))}
                        {logs.length > 0 && (
                            <button
                                type="button"
                                onClick={onClearLogs}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                title="Clear logs"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={onRefreshOpportunities}
                        disabled={isLoadingOpportunities}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-cyan-500/40 cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3 h-3 ${isLoadingOpportunities ? 'animate-spin' : ''}`} />
                        Scan {(exchangeA || 'binance').toUpperCase()}
                    </button>
                )}
            </div>

            {/* Body */}
            {activeTab === 'logs' ? (
                <div
                    ref={logsContainerRef}
                    className="flex-1 p-4 overflow-y-auto font-mono text-xs space-y-1.5 bg-slate-950/[0.02] dark:bg-black/30"
                >
                    {filteredLogs.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 text-center">
                            <Monitor size={36} className="mb-3 opacity-25" />
                            <p>
                                {logs.length === 0
                                    ? 'Engine console ready. Initialize to receive real-time execution logs.'
                                    : `No ${logFilter} log entries in this session.`}
                            </p>
                        </div>
                    ) : (
                        filteredLogs.map((log) => (
                            <div
                                key={log.id}
                                className="flex gap-3 hover:bg-slate-100 dark:hover:bg-white/[0.04] px-2 py-1 rounded-lg transition-colors"
                            >
                                <span className="text-slate-400 dark:text-slate-500 shrink-0 select-none">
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
            ) : (
                <div className="flex-1 p-4 overflow-y-auto space-y-2.5">
                    {isLoadingOpportunities ? (
                        <div className="space-y-2.5 animate-pulse">
                            {[1, 2, 3, 4].map((n) => (
                                <div key={n} className="h-14 rounded-xl bg-slate-200 dark:bg-white/5" />
                            ))}
                        </div>
                    ) : opportunitiesError ? (
                        <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                            <p>{opportunitiesError}</p>
                            <button
                                type="button"
                                onClick={onRefreshOpportunities}
                                className="px-3 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-semibold cursor-pointer"
                            >
                                Retry Scan
                            </button>
                        </div>
                    ) : opportunities.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
                            <Radar className="w-8 h-8 mb-2 opacity-30" />
                            <p>No live divergence signals detected right now on {(exchangeA || 'binance').toUpperCase()}.</p>
                        </div>
                    ) : (
                        opportunities.map((opp) => {
                            const isBullish = opp.type.includes('Bullish');
                            return (
                                <div
                                    key={`${opp.symbol}-${opp.type}`}
                                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 transition-colors"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <CoinLogo symbol={opp.symbol} className="h-7 w-7" />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                                                    {opp.symbol}
                                                </span>
                                                <span
                                                    className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                        isBullish
                                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                    }`}
                                                >
                                                    {isBullish ? (
                                                        <ArrowUpRight className="w-3 h-3" />
                                                    ) : (
                                                        <ArrowDownRight className="w-3 h-3" />
                                                    )}
                                                    {opp.type}
                                                </span>
                                            </div>
                                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                                24h: {opp.price_change >= 0 ? '+' : ''}
                                                {Number(opp.price_change).toFixed(2)}% • Sentiment:{' '}
                                                {Number(opp.sentiment).toFixed(2)} • {opp.signal_strength}
                                            </div>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => onApplyOpportunityPair(opp.symbol)}
                                        className="shrink-0 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500 hover:text-white text-cyan-700 dark:text-cyan-300 text-xs font-bold transition-colors cursor-pointer"
                                    >
                                        Load Pair
                                    </button>
                                </div>
                            );
                        })
                    )}
                </div>
            )}
        </section>
    );
};

export default ArbitrageTerminalAndRadar;
