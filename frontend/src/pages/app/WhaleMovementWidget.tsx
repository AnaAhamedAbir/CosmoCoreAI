import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, ArrowUpRight, Waves } from 'lucide-react';
import apiClient from '@/services/client';
import { AppView } from '@/types';
import { getPathFromView } from '@/utils/routeUtils';

interface WhaleAlert {
    symbol: string;
    volume: number;
    price: number;
    usd_value?: number;
    side?: 'buy' | 'sell' | string;
    timestamp: string;
    exchange: string;
}

const formatCompactUsd = (val: number): string => {
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
    return `$${val.toFixed(0)}`;
};

const formatRelative = (iso: string): string => {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const WhaleMovementWidget: React.FC<{ limit?: number }> = ({ limit = 6 }) => {
    const navigate = useNavigate();
    const [alerts, setAlerts] = useState<WhaleAlert[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);

    const fetchAlerts = useCallback(async (manual = false) => {
        if (manual) setIsRefreshing(true);
        try {
            const response = await apiClient.get(`/whale-alerts/recent?limit=${limit}`);
            if (Array.isArray(response.data)) {
                setAlerts(response.data);
            }
        } catch (error) {
            console.error('Failed to fetch live whale tape:', error);
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, [limit]);

    useEffect(() => {
        fetchAlerts(false);
        const interval = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchAlerts(false);
        }, 30000);
        return () => clearInterval(interval);
    }, [fetchAlerts]);

    return (
        <div className="h-full flex flex-col rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <div className="flex items-center justify-between gap-2 mb-3.5">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-600 dark:text-cyan-300">
                        <Waves className="w-4 h-4" />
                    </div>
                    <div>
                        <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                            Live Whale Tape
                        </h2>
                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                            Institutional prints ≥ $25K
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => fetchAlerts(true)}
                        disabled={isRefreshing}
                        aria-label="Refresh whale tape"
                        className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-gray-400 cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate(getPathFromView(AppView.BLOCK_TRADE_DETECTOR))}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/25 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold cursor-pointer"
                    >
                        <span>Tape</span>
                        <ArrowUpRight className="w-3 h-3" />
                    </button>
                </div>
            </div>

            {isLoading ? (
                <div className="space-y-2 animate-pulse">
                    {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-[#0a101d]" />
                    ))}
                </div>
            ) : alerts.length === 0 ? (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 text-center py-5 px-3 text-xs font-mono text-slate-500 dark:text-gray-400">
                    Waiting for institutional prints on Binance/Bybit...
                </div>
            ) : (
                <div className="space-y-2">
                    {alerts.map((alert, index) => {
                        const isSell = String(alert.side || '').toLowerCase() === 'sell';
                        const usdValue = alert.usd_value && alert.usd_value > 0
                            ? alert.usd_value
                            : alert.volume * alert.price;
                        const baseCoin = alert.symbol.split('/')[0] || alert.symbol;
                        return (
                            <div
                                key={`${alert.symbol}-${alert.timestamp}-${index}`}
                                onClick={() => navigate(getPathFromView(AppView.BLOCK_TRADE_DETECTOR))}
                                className="flex justify-between items-center p-2.5 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/10 hover:border-cyan-500/35 transition-colors cursor-pointer"
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                        className={`px-1.5 py-1 rounded-lg font-mono font-black text-[9.5px] uppercase border shrink-0 ${
                                            isSell
                                                ? 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-400'
                                                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                        }`}
                                    >
                                        {isSell ? 'SELL' : 'BUY'}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <p className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                                                {alert.symbol}
                                            </p>
                                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-slate-200/80 dark:bg-white/5 text-slate-500 dark:text-gray-400">
                                                {alert.exchange.slice(0, 3)}
                                            </span>
                                        </div>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                                            {alert.volume.toFixed(alert.volume >= 10 ? 1 : 3)} {baseCoin} • {formatRelative(alert.timestamp)}
                                        </p>
                                    </div>
                                </div>
                                <div className="text-right font-mono shrink-0 ml-2">
                                    <p
                                        className={`font-black text-xs sm:text-sm tabular-nums ${
                                            isSell ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                                        }`}
                                    >
                                        {formatCompactUsd(usdValue)}
                                    </p>
                                    <p className="text-[10px] text-slate-500 dark:text-gray-400 tabular-nums">
                                        @ ${alert.price.toLocaleString(undefined, { maximumFractionDigits: alert.price >= 100 ? 1 : 4 })}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default WhaleMovementWidget;
