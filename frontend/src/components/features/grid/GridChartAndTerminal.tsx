import React, { useMemo, useState } from 'react';
import { Activity, Grid3X3, Maximize2, Monitor, Terminal, Trash2 } from 'lucide-react';
import type { GridLogEntry, GridOrder } from './types';

interface GridChartAndTerminalProps {
    chartContainerRef: React.RefObject<HTMLDivElement | null>;
    pair: string;
    exchange: string;
    timeframe: string;
    currentPrice: number;
    lowerLimit: number;
    upperLimit: number;
    gridCount: number;
    amountPerGrid: number;
    isRunning: boolean;
    activeOrders: GridOrder[];
    logs: GridLogEntry[];
    onClearLogs: () => void;
    onFitChart: () => void;
    isLoadingChart: boolean;
    chartError: string | null;
}

const GridChartAndTerminal: React.FC<GridChartAndTerminalProps> = ({
    chartContainerRef,
    pair,
    exchange,
    timeframe,
    currentPrice,
    lowerLimit,
    upperLimit,
    gridCount,
    amountPerGrid,
    isRunning,
    activeOrders,
    logs,
    onClearLogs,
    onFitChart,
    isLoadingChart,
    chartError,
}) => {
    const [activeTab, setActiveTab] = useState<'logs' | 'ladder'>('logs');
    const [logFilter, setLogFilter] = useState<'all' | 'success' | 'warning' | 'error'>('all');

    const filteredLogs =
        logFilter === 'all' ? logs : logs.filter((l) => l.type === logFilter);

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
        const rows = [];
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

    return (
        <div className="space-y-6">
            {/* Live Chart Card */}
            <section className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-xs">
                        <Activity className="w-4 h-4 text-cyan-500" />
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {pair} • {exchange.toUpperCase()} • {timeframe}
                        </span>
                        {currentPrice > 0 && (
                            <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                                ${currentPrice.toLocaleString(undefined, { maximumFractionDigits: currentPrice < 10 ? 4 : 2 })}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {isRunning && activeOrders.length > 0
                                ? `${activeOrders.length} active grid orders plotted`
                                : upperLimit > lowerLimit
                                ? `${gridCount + 1} preview grid lines`
                                : 'Invalid bounds'}
                        </span>
                        <button
                            type="button"
                            onClick={onFitChart}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-cyan-500/40 cursor-pointer"
                            title="Fit chart content"
                        >
                            <Maximize2 className="w-3 h-3" />
                            Fit
                        </button>
                    </div>
                </div>

                <div className="relative h-[440px] w-full">
                    <div ref={chartContainerRef} className="w-full h-full" />

                    {isLoadingChart && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/40 dark:bg-black/40 backdrop-blur-[1px]">
                            <span className="px-3 py-1.5 rounded-lg bg-slate-900/80 text-white text-xs font-mono">
                                Loading live market candles...
                            </span>
                        </div>
                    )}

                    {chartError && !isLoadingChart && (
                        <div className="pointer-events-none absolute bottom-4 left-4 right-4 flex justify-center">
                            <span className="px-3 py-1.5 rounded-lg bg-rose-500/90 text-white text-xs font-medium shadow">
                                {chartError}
                            </span>
                        </div>
                    )}
                </div>
            </section>

            {/* Bottom Tabbed Panel: Activity Log & Grid Ladder */}
            <section className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm flex flex-col h-[310px]">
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
                            Activity Log ({logs.length})
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('ladder')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                activeTab === 'ladder'
                                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <Grid3X3 className="w-3.5 h-3.5" />
                            Grid Ladder ({ladderRows.length})
                        </button>
                    </div>

                    {activeTab === 'logs' && (
                        <div className="flex items-center gap-1.5">
                            {(['all', 'success', 'warning', 'error'] as const).map((f) => (
                                <button
                                    key={f}
                                    type="button"
                                    onClick={() => setLogFilter(f)}
                                    className={`px-2 py-1 rounded-md text-[10px] font-mono uppercase font-bold cursor-pointer ${
                                        logFilter === f
                                            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                                            : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10'
                                    }`}
                                >
                                    {f === 'success' ? 'Fills' : f}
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
                    )}
                </div>

                {activeTab === 'logs' ? (
                    <div className="flex-1 p-4 overflow-y-auto font-mono text-xs space-y-1.5 bg-slate-950/[0.02] dark:bg-black/30">
                        {filteredLogs.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 text-center">
                                <Monitor size={32} className="mb-2 opacity-25" />
                                <p>
                                    {logs.length === 0
                                        ? 'No grid execution events yet. Deploy or start a bot to stream live logs.'
                                        : `No ${logFilter} entries recorded.`}
                                </p>
                            </div>
                        ) : (
                            filteredLogs.map((log) => (
                                <div
                                    key={log.id}
                                    className="flex gap-3 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.04]"
                                >
                                    <span className="text-slate-400 dark:text-slate-500 shrink-0">
                                        [{log.timestamp}]
                                    </span>
                                    <span
                                        className={
                                            log.type === 'error'
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : log.type === 'success'
                                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                                : log.type === 'warning'
                                                ? 'text-amber-600 dark:text-amber-400'
                                                : 'text-slate-700 dark:text-slate-300'
                                        }
                                    >
                                        {log.message}
                                    </span>
                                </div>
                            ))
                        )}
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto">
                        {ladderRows.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400">
                                Set valid Lower Limit &lt; Upper Limit to preview grid ladder.
                            </div>
                        ) : (
                            <table className="w-full text-left text-xs">
                                <thead className="sticky top-0 bg-slate-50 dark:bg-[#0A0F1C] text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-white/10">
                                    <tr>
                                        <th className="px-4 py-2.5">Level</th>
                                        <th className="px-4 py-2.5">Side</th>
                                        <th className="px-4 py-2.5">Trigger Price</th>
                                        <th className="px-4 py-2.5">Order Size</th>
                                        <th className="px-4 py-2.5 text-right">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 dark:divide-white/5 font-mono">
                                    {ladderRows.map((row) => (
                                        <tr
                                            key={`${row.level}-${row.price}`}
                                            className="hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                                        >
                                            <td className="px-4 py-2 text-slate-500">#{row.level}</td>
                                            <td className="px-4 py-2">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        row.side === 'buy'
                                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                    }`}
                                                >
                                                    {row.side}
                                                </span>
                                            </td>
                                            <td className="px-4 py-2 font-bold text-slate-900 dark:text-white">
                                                ${row.price.toFixed(row.price < 10 ? 4 : 2)}
                                            </td>
                                            <td className="px-4 py-2 text-slate-600 dark:text-slate-300">
                                                ${amountPerGrid.toFixed(2)}
                                            </td>
                                            <td className="px-4 py-2 text-right uppercase text-[10px] text-slate-400">
                                                {row.status}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
};

export default GridChartAndTerminal;
