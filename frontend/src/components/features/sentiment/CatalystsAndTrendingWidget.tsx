import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, ExternalLink, Flame, Loader2, RefreshCw, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import api from '@/services/client';

interface CatalystEvent {
    id: string;
    symbol: string;
    name: string;
    description?: string;
    date: string;
    status: 'Upcoming' | 'Recent' | string;
    is_conference?: boolean;
    link?: string;
    source?: string;
}

interface TrendingCoin {
    id: string;
    symbol: string;
    name: string;
    market_cap_rank?: number;
    thumb?: string;
    price?: number;
    price_change_24h?: number;
}

interface TrendingCategory {
    id: number | string;
    name: string;
    market_cap_change_24h: number;
}

interface CatalystsResponse {
    symbol: string;
    catalysts: CatalystEvent[];
    trending: {
        coins: TrendingCoin[];
        categories: TrendingCategory[];
    };
    global?: {
        total_market_cap_usd?: number;
        market_cap_change_24h_pct?: number;
    };
}

interface CatalystsAndTrendingWidgetProps {
    symbol: string;
    onSelectPair?: (pair: string) => void;
}

export const CatalystsAndTrendingWidget: React.FC<CatalystsAndTrendingWidgetProps> = React.memo(
    ({ symbol, onSelectPair }) => {
        const [data, setData] = useState<CatalystsResponse | null>(null);
        const [loading, setLoading] = useState<boolean>(true);

        const fetchCatalysts = useCallback(async () => {
            setLoading(true);
            try {
                const res = await api.get<CatalystsResponse>('/sentiment/catalysts', {
                    params: { symbol },
                });
                setData(res.data);
            } catch (err) {
                console.error('Catalysts fetch error:', err);
            } finally {
                setLoading(false);
            }
        }, [symbol]);

        useEffect(() => {
            fetchCatalysts();
        }, [fetchCatalysts]);

        const trendingCoins = data?.trending?.coins || [];
        const trendingCategories = data?.trending?.categories || [];
        const catalysts = data?.catalysts || [];

        return (
            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02]">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400">
                            <Flame className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                Trending Narrative Radar &amp; Coin Catalysts
                            </h3>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                                CoinGecko Live Search Velocity • CoinPaprika Protocol Catalysts &amp; Upgrades
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={fetchCatalysts}
                        disabled={loading}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
                        title="Refresh Catalysts & Trending"
                    >
                        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    </button>
                </div>

                {loading && !data ? (
                    <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="h-48 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
                        <div className="h-48 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
                    </div>
                ) : (
                    <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Left: CoinGecko Trending Coins & Sectors */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-mono font-black uppercase text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                    Trending Mindshare Coins (Click to Inspect)
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">CoinGecko Live</span>
                            </div>

                            {trendingCoins.length === 0 ? (
                                <div className="p-6 text-center text-xs font-mono text-slate-500 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                                    Trending feed refreshing...
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {trendingCoins.slice(0, 9).map((coin) => {
                                        const chg = Number(coin.price_change_24h || 0);
                                        const isUp = chg >= 0;
                                        return (
                                            <button
                                                key={coin.id || coin.symbol}
                                                type="button"
                                                onClick={() => onSelectPair?.(`${coin.symbol}/USDT`)}
                                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 hover:border-amber-500/45 text-left transition-colors cursor-pointer"
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        {coin.thumb && (
                                                            <img
                                                                src={coin.thumb}
                                                                alt={coin.symbol}
                                                                className="w-4 h-4 rounded-full shrink-0"
                                                                loading="lazy"
                                                            />
                                                        )}
                                                        <span className="text-xs font-mono font-black text-slate-900 dark:text-white truncate">
                                                            {coin.symbol}
                                                        </span>
                                                    </div>
                                                    {coin.market_cap_rank && (
                                                        <span className="text-[9px] font-mono text-slate-400">
                                                            #{coin.market_cap_rank}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center justify-between mt-1.5 font-mono text-[10px]">
                                                    <span className="text-slate-500 dark:text-gray-400 truncate max-w-[72px]">
                                                        {coin.name}
                                                    </span>
                                                    <span
                                                        className={`font-bold flex items-center gap-0.5 ${
                                                            isUp
                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                : 'text-rose-600 dark:text-rose-400'
                                                        }`}
                                                    >
                                                        {isUp ? (
                                                            <TrendingUp className="w-2.5 h-2.5" />
                                                        ) : (
                                                            <TrendingDown className="w-2.5 h-2.5" />
                                                        )}
                                                        {isUp ? '+' : ''}
                                                        {chg.toFixed(1)}%
                                                    </span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {trendingCategories.length > 0 && (
                                <div className="pt-2">
                                    <span className="block text-[10px] font-mono uppercase font-bold text-slate-500 mb-1.5">
                                        Hot Narrative Sectors (24h MCap)
                                    </span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {trendingCategories.map((cat) => (
                                            <span
                                                key={cat.id || cat.name}
                                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#050811] border border-slate-200 dark:border-white/10 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                                            >
                                                <span>{cat.name}</span>
                                                <span
                                                    className={
                                                        cat.market_cap_change_24h >= 0
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-rose-600 dark:text-rose-400'
                                                    }
                                                >
                                                    {cat.market_cap_change_24h >= 0 ? '+' : ''}
                                                    {cat.market_cap_change_24h.toFixed(1)}%
                                                </span>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Right: CoinPaprika Upcoming & Recent Catalysts */}
                        <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-mono font-black uppercase text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                    <Calendar className="w-3.5 h-3.5 text-cyan-500" />
                                    Protocol Catalysts &amp; Events ({data?.symbol || symbol.split('/')[0]})
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">CoinPaprika Live</span>
                            </div>

                            {catalysts.length === 0 ? (
                                <div className="p-6 text-center text-xs font-mono text-slate-500 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                                    No scheduled protocol catalysts returned right now.
                                </div>
                            ) : (
                                <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                                    {catalysts.map((ev) => (
                                        <div
                                            key={ev.id}
                                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-start justify-between gap-3"
                                        >
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-mono font-black">
                                                        {ev.symbol}
                                                    </span>
                                                    <span
                                                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold uppercase ${
                                                            ev.status === 'Upcoming'
                                                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                                                : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-300'
                                                        }`}
                                                    >
                                                        {ev.status}
                                                    </span>
                                                    <span className="text-[10px] font-mono text-slate-400">
                                                        {ev.date ? ev.date.slice(0, 10) : ''}
                                                    </span>
                                                </div>
                                                <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                                                    {ev.name}
                                                </div>
                                                {ev.description && (
                                                    <p className="text-[10.5px] text-slate-500 dark:text-gray-400 line-clamp-2">
                                                        {ev.description}
                                                    </p>
                                                )}
                                            </div>
                                            {ev.link && (
                                                <a
                                                    href={ev.link}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-500 shrink-0"
                                                    title="View Catalyst Proof"
                                                >
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                </a>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        );
    }
);

export default CatalystsAndTrendingWidget;
