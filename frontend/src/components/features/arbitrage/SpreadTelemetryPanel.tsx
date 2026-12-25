import React from 'react';
import {
    Area,
    AreaChart,
    CartesianGrid,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { Activity, ArrowRight, RefreshCw } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import type { ExchangeBalanceResult } from '@/services/settings';
import type { SpreadSample } from './types';

interface SpreadTelemetryPanelProps {
    isRunning: boolean;
    isPaperTrading: boolean;
    pair: string;
    exchangeA: string;
    exchangeB: string;
    apiKeyA: string;
    apiKeyB: string;
    spread: number;
    minSpread: number;
    livePriceA: number | null;
    livePriceB: number | null;
    spreadHistory: SpreadSample[];
    balanceA?: ExchangeBalanceResult;
    balanceB?: ExchangeBalanceResult;
}

const SpreadTelemetryPanel: React.FC<SpreadTelemetryPanelProps> = ({
    isRunning,
    isPaperTrading,
    pair,
    exchangeA,
    exchangeB,
    apiKeyA,
    apiKeyB,
    spread,
    minSpread,
    livePriceA,
    livePriceB,
    spreadHistory,
    balanceA,
    balanceB,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    const isHit = spread >= minSpread && spread > 0;
    const progressPct = Math.max(0, Math.min(100, minSpread > 0 ? (spread / (minSpread * 1.5)) * 100 : 0));

    return (
        <section className={`rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 ${isPhoneMobileUI ? 'p-3.5 space-y-3.5' : 'p-5 sm:p-6 space-y-6'} shadow-sm`}>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2.5">
                    <RefreshCw
                        size={16}
                        className={`text-cyan-500 ${isRunning ? 'animate-spin' : ''}`}
                        style={{ animationDuration: '3s' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Cross-Exchange Spread Bridge — <span className="font-mono text-cyan-500">{pair}</span>
                    </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {spreadHistory.length > 0
                        ? `${spreadHistory.length} live heartbeat samples`
                        : isRunning
                        ? 'Awaiting next 3s CCXT heartbeat...'
                        : 'Engine idle'}
                </span>
            </div>

            {/* Source A -> Spread Gauge -> Target B */}
            <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-4">
                {/* Source A */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                            Buy Venue (A)
                        </span>
                        <span className="w-2 h-2 rounded-full bg-cyan-500" />
                    </div>
                    <div className="text-lg font-black uppercase text-slate-900 dark:text-white">
                        {exchangeA || 'Not Selected'}
                    </div>
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        Quote:{' '}
                        <span className="font-bold text-slate-900 dark:text-white">
                            {livePriceA !== null ? `$${livePriceA.toLocaleString()}` : '—'}
                        </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {isPaperTrading
                            ? 'Public CCXT Feed'
                            : balanceA && !balanceA.error
                            ? `${apiKeyA} • $${balanceA.total_usdt.toFixed(2)}`
                            : apiKeyA || 'No API key selected'}
                    </div>
                </div>

                {/* Spread Center Bridge */}
                <div className="flex flex-col items-center justify-center p-4 rounded-xl bg-gradient-to-b from-cyan-500/[0.06] to-indigo-500/[0.04] border border-cyan-500/20 text-center space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        <span>{exchangeA ? exchangeA.toUpperCase() : 'A'}</span>
                        <ArrowRight className="w-3 h-3 text-cyan-500" />
                        <span>{exchangeB ? exchangeB.toUpperCase() : 'B'}</span>
                    </div>

                    <div
                        className={`text-3xl font-black font-mono tabular-nums ${
                            isHit
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : spread < 0
                                ? 'text-rose-500'
                                : 'text-slate-900 dark:text-white'
                        }`}
                    >
                        {livePriceA !== null || spread !== 0 ? `${spread.toFixed(4)}%` : '—'}
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-500 ${
                                isHit
                                    ? 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                                    : 'bg-gradient-to-r from-cyan-500 to-indigo-500'
                            }`}
                            style={{ width: `${progressPct}%` }}
                        />
                    </div>

                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Trigger Target: <strong className="text-slate-800 dark:text-slate-200">{minSpread}%</strong>
                    </div>
                </div>

                {/* Target B */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                            Sell Venue (B)
                        </span>
                        <span className="w-2 h-2 rounded-full bg-violet-500" />
                    </div>
                    <div className="text-lg font-black uppercase text-slate-900 dark:text-white">
                        {exchangeB || 'Not Selected'}
                    </div>
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        Quote:{' '}
                        <span className="font-bold text-slate-900 dark:text-white">
                            {livePriceB !== null ? `$${livePriceB.toLocaleString()}` : '—'}
                        </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {isPaperTrading
                            ? 'Public CCXT Feed'
                            : balanceB && !balanceB.error
                            ? `${apiKeyB} • $${balanceB.total_usdt.toFixed(2)}`
                            : apiKeyB || 'No API key selected'}
                    </div>
                </div>
            </div>

            {/* Live Spread History Chart (Strictly from real WS Heartbeats) */}
            <div className="rounded-xl bg-slate-50/70 dark:bg-black/30 border border-slate-200 dark:border-white/10 p-4">
                <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-cyan-500" />
                        Real-Time Spread History (%)
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                        Dashed line = {minSpread}% trigger
                    </span>
                </div>

                {spreadHistory.length === 0 ? (
                    <div className="h-44 flex flex-col items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500">
                        <Activity className="w-8 h-8 mb-2 opacity-25" />
                        <p>
                            {isRunning
                                ? 'Waiting for live WebSocket heartbeat samples...'
                                : 'Initialize the engine to stream real cross-exchange spread data.'}
                        </p>
                    </div>
                ) : (
                    <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={spreadHistory} margin={{ top: 8, right: 8, left: isPhoneMobileUI ? -4 : -16, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="arbSpreadGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                                <XAxis
                                    dataKey="time"
                                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                                    tickLine={false}
                                    axisLine={false}
                                />
                                <YAxis
                                    width={isPhoneMobileUI ? 48 : 60}
                                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                                    tickLine={false}
                                    axisLine={false}
                                    tickFormatter={(val) => `${Number(val).toFixed(2)}%`}
                                />
                                <Tooltip
                                    contentStyle={{
                                        backgroundColor: '#0A0F1C',
                                        borderColor: 'rgba(255,255,255,0.12)',
                                        borderRadius: '10px',
                                        fontSize: '12px',
                                        color: '#f8fafc',
                                    }}
                                    formatter={(val: number) => [`${Number(val).toFixed(4)}%`, 'Spread']}
                                />
                                <ReferenceLine
                                    y={minSpread}
                                    stroke="#10b981"
                                    strokeDasharray="4 4"
                                    strokeWidth={1.5}
                                />
                                <Area
                                    type="monotone"
                                    dataKey="spread"
                                    stroke="#06b6d4"
                                    strokeWidth={2}
                                    fill="url(#arbSpreadGrad)"
                                    isAnimationActive={false}
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>
        </section>
    );
};

export default SpreadTelemetryPanel;
