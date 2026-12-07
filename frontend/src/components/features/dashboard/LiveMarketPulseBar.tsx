import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Activity,
    Flame,
    Gauge,
    RefreshCw,
    Radio,
    ShieldCheck,
    AlertTriangle,
    ArrowUpRight,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import {
    DashboardMarketPulse,
    getDashboardMarketPulse,
} from '@/services/dashboard';
import { useLatencyGuard } from '@/context/LatencyGuardContext';
import { useMarketStore } from '@/store/marketStore';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';
import { isThermalGuardActive } from '@/utils/deviceProfile';

const formatPrice = (price: number): string => {
    if (!Number.isFinite(price) || price <= 0) return '$0.00';
    if (price >= 1000) return `$${price.toLocaleString(undefined, { maximumFractionDigits: 1 })}`;
    if (price >= 1) return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
    return `$${price.toFixed(5)}`;
};

const formatCompactBillions = (val: number): string => {
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
};

const getFngColor = (value: number) => {
    if (value <= 25) return { text: 'text-rose-600 dark:text-rose-400', bar: 'bg-rose-500', badge: 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300' };
    if (value <= 45) return { text: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500', badge: 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300' };
    if (value <= 55) return { text: 'text-cyan-600 dark:text-cyan-300', bar: 'bg-cyan-500', badge: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-700 dark:text-cyan-300' };
    if (value <= 75) return { text: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500', badge: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' };
    return { text: 'text-teal-600 dark:text-teal-300', bar: 'bg-teal-400', badge: 'bg-teal-500/15 border-teal-500/30 text-teal-700 dark:text-teal-300' };
};

const LiveMarketPulseBar: React.FC = () => {
    const navigate = useNavigate();
    const { activeMarket, setGlobalSymbol } = useMarketStore();
    const { clientToVpsMs, network, severity, refreshLatencyNow } = useLatencyGuard();

    const [pulse, setPulse] = useState<DashboardMarketPulse | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const fetchPulse = useCallback(async (manual = false) => {
        if (manual) setRefreshing(true);
        try {
            const data = await getDashboardMarketPulse();
            setPulse(data);
        } catch (err) {
            console.error('Failed to fetch dashboard market pulse:', err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchPulse(false);
        const intervalMs = isThermalGuardActive() ? 45000 : 25000;
        const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchPulse(false);
        }, intervalMs);
        return () => clearInterval(timer);
    }, [fetchPulse]);

    if (activeMarket !== 'crypto') return null;

    const fng = pulse?.fear_greed && !pulse.fear_greed.error ? pulse.fear_greed : null;
    const hasFng = fng !== null && Number.isFinite(Number(fng.value));
    const fngVal = hasFng ? Number(fng.value) : 50;
    const fngStyle = getFngColor(fngVal);
    const derivatives = pulse?.derivatives || [];
    const tickers = pulse?.tickers || [];

    const latencyTone =
        severity === 'optimal' || severity === 'good'
            ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
            : severity === 'warning'
                ? 'text-amber-600 dark:text-amber-300 bg-amber-500/10 border-amber-500/30'
                : 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30';

    return (
        <div className="space-y-3.5">
            {/* Row A: 3 Institutional Intelligence Tiles (Fear & Greed + Perp Derivatives + Execution Latency) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {/* 1. Live Fear & Greed Sentiment Index */}
                <div
                    onClick={() => navigate(getPathFromView(AppView.SENTIMENT_ENGINE))}
                    className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 p-4 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-colors cursor-pointer flex flex-col justify-between"
                >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/25 text-amber-600 dark:text-amber-300">
                                <Gauge className="w-4 h-4" />
                            </div>
                            <div>
                                <p className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                                    Fear &amp; Greed Index
                                </p>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                                    Live Market Sentiment
                                </p>
                            </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-black uppercase ${hasFng ? fngStyle.badge : 'bg-slate-200/80 dark:bg-white/10 border-slate-300 dark:border-white/15 text-slate-500 dark:text-gray-400'}`}>
                            {hasFng ? fng!.value_classification : (loading ? 'Loading...' : 'Unavailable')}
                        </span>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-baseline justify-between font-mono">
                            <span className={`text-2xl font-black tabular-nums ${hasFng ? fngStyle.text : 'text-slate-400 dark:text-gray-500'}`}>
                                {hasFng ? fngVal : '--'}
                                <span className="text-xs text-slate-400 font-bold ml-1">/ 100</span>
                            </span>
                            <span className="text-[10px] text-cyan-600 dark:text-cyan-400 font-bold flex items-center gap-0.5">
                                Sentiment AI <ArrowUpRight className="w-3 h-3" />
                            </span>
                        </div>
                        <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500 overflow-visible">
                            <div
                                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-950 border-2 border-slate-900 dark:border-white shadow transition-all duration-500"
                                style={{ left: `${Math.min(100, Math.max(0, fngVal))}%` }}
                            />
                        </div>
                        <div className="flex justify-between text-[9px] font-mono text-slate-400 uppercase">
                            <span>Extreme Fear</span>
                            <span>Neutral</span>
                            <span>Extreme Greed</span>
                        </div>
                    </div>
                </div>

                {/* 2. Live Perpetual Futures Funding & Open Interest */}
                <div
                    onClick={() => navigate(getPathFromView(AppView.LIQUIDATION_MAP))}
                    className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 hover:border-indigo-500/40 p-4 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-colors cursor-pointer flex flex-col justify-between"
                >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/25 text-indigo-600 dark:text-indigo-300">
                                <Flame className="w-4 h-4" />
                            </div>
                            <div>
                                <p className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                                    Perp Funding &amp; OI
                                </p>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                                    Live Binance / Bybit Futures
                                </p>
                            </div>
                        </div>
                        <span className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {derivatives[0]?.next_funding_time || '8h cycle'}
                        </span>
                    </div>

                    {derivatives.length > 0 ? (
                        <div className="space-y-1.5">
                            {derivatives.slice(0, 3).map((d) => {
                                const frPct = d.funding_rate * 100;
                                const isPos = frPct >= 0;
                                const base = d.symbol.split('/')[0];
                                return (
                                    <div
                                        key={d.symbol}
                                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/5 text-[11px] font-mono"
                                    >
                                        <span className="flex items-center gap-1.5 font-black text-slate-800 dark:text-white">
                                            <CoinLogo symbol={base} className="w-4 h-4" />
                                            {base}
                                        </span>
                                        <span
                                            className={`font-extrabold tabular-nums ${
                                                Math.abs(frPct) >= 0.03
                                                    ? 'text-amber-600 dark:text-amber-300'
                                                    : isPos
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            {isPos ? '+' : ''}{frPct.toFixed(4)}%
                                        </span>
                                        <span className="text-slate-500 dark:text-gray-400 tabular-nums">
                                            OI {formatCompactBillions(d.open_interest_usd)}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    ) : loading ? (
                        <div className="space-y-1.5 animate-pulse">
                            {[1, 2, 3].map((i) => (
                                <div key={i} className="h-7 rounded-lg bg-slate-100 dark:bg-[#0a101d]" />
                            ))}
                        </div>
                    ) : (
                        <div className="rounded-lg bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 px-3 py-4 text-center text-[11px] font-mono text-slate-500 dark:text-gray-400">
                            Perpetual funding feed temporarily unavailable
                        </div>
                    )}
                </div>

                {/* 3. Live Execution & Exchange Latency Guard */}
                <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-300">
                                <Radio className="w-4 h-4" />
                            </div>
                            <div>
                                <p className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                                    Execution Latency Guard
                                </p>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                                    VPS &amp; Exchange RTT Telemetry
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[9.5px] font-mono font-black uppercase ${latencyTone}`}>
                                {severity === 'optimal' || severity === 'good' ? (
                                    <ShieldCheck className="w-3 h-3" />
                                ) : (
                                    <AlertTriangle className="w-3 h-3" />
                                )}
                                {severity}
                            </span>
                            <button
                                type="button"
                                onClick={() => void refreshLatencyNow()}
                                aria-label="Ping exchange latency"
                                className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-gray-400 cursor-pointer"
                            >
                                <RefreshCw className="w-3 h-3" />
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 font-mono">
                        <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/5">
                            <p className="text-[9px] text-slate-500 dark:text-gray-400 uppercase">Device ↔ VPS</p>
                            <p className="text-xs font-black text-slate-900 dark:text-white tabular-nums">
                                {clientToVpsMs !== null ? `${Math.round(clientToVpsMs)} ms` : '-- ms'}
                            </p>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/5">
                            <p className="text-[9px] text-slate-500 dark:text-gray-400 uppercase">VPS → Spot</p>
                            <p className="text-xs font-black text-cyan-600 dark:text-cyan-300 tabular-nums">
                                {network?.binance_spot_ms != null ? `${Math.round(network.binance_spot_ms)} ms` : '-- ms'}
                            </p>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/5">
                            <p className="text-[9px] text-slate-500 dark:text-gray-400 uppercase">VPS → Futures</p>
                            <p className="text-xs font-black text-indigo-600 dark:text-indigo-300 tabular-nums">
                                {network?.binance_futures_ms != null ? `${Math.round(network.binance_futures_ms)} ms` : '-- ms'}
                            </p>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/5">
                            <p className="text-[9px] text-slate-500 dark:text-gray-400 uppercase">VPS → WS Feed</p>
                            <p className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {network?.binance_ws_ms != null ? `${Math.round(network.binance_ws_ms)} ms` : '-- ms'}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Row B: Live Top Liquid Markets Strip (Clickable to jump into Live Market) */}
            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-cyan-500" />
                        <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-gray-200">
                            Live Benchmark Tape
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-gray-400 hidden sm:inline">
                            Click any pair to open live execution terminal
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => fetchPulse(true)}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                    </button>
                </div>

                {tickers.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        {tickers.slice(0, 6).map((coin) => {
                            const isUp = coin.changePercent >= 0;
                            const base = coin.symbol.split('/')[0];
                            return (
                                <button
                                    key={coin.symbol}
                                    type="button"
                                    onClick={() => {
                                        setGlobalSymbol(coin.symbol);
                                        navigate(getPathFromView(AppView.MARKET));
                                    }}
                                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/10 hover:border-cyan-500/45 transition-all cursor-pointer text-left group"
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        <CoinLogo symbol={base} logoUrl={coin.logoUrl} className="w-5 h-5" />
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-slate-900 dark:text-white truncate group-hover:text-cyan-600 dark:group-hover:text-cyan-300">
                                                {base}
                                            </p>
                                            <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400 tabular-nums">
                                                Vol {formatCompactBillions(coin.volume)}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="text-right font-mono shrink-0">
                                        <p className="text-[11px] font-black text-slate-900 dark:text-white tabular-nums">
                                            {formatPrice(coin.price)}
                                        </p>
                                        <p
                                            className={`text-[10px] font-bold tabular-nums ${
                                                isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            {isUp ? '▲' : '▼'} {Math.abs(coin.changePercent).toFixed(2)}%
                                        </p>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : loading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 animate-pulse">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                            <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-[#0a101d]" />
                        ))}
                    </div>
                ) : (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 px-3 py-3 text-center text-[11px] font-mono text-slate-500 dark:text-gray-400">
                        Live benchmark prices temporarily unavailable. Click Refresh to retry.
                    </div>
                )}
            </div>
        </div>
    );
};

export default LiveMarketPulseBar;
