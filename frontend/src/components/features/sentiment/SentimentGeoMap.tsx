import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Globe, Loader2, RefreshCw } from 'lucide-react';
import api from '@/services/client';

interface RegionSentimentItem {
    code: string;
    region: string;
    market_hub: string;
    sentiment: 'Bullish' | 'Bearish' | 'Neutral' | string;
    score: number; // 0 to 1
    compound: number; // -1 to +1
    headlines_analyzed: number;
    bullish_count: number;
    bearish_count: number;
    neutral_count: number;
    top_headline?: string;
    top_url?: string;
}

interface GeoSentimentResponse {
    symbol: string;
    regions: RegionSentimentItem[];
    source: string;
    updated_at: string;
}

interface SentimentGeoMapProps {
    symbol?: string;
}

const SentimentGeoMap: React.FC<SentimentGeoMapProps> = React.memo(({ symbol = 'BTC/USDT' }) => {
    const [data, setData] = useState<GeoSentimentResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetchGeo = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await api.get<GeoSentimentResponse>('/sentiment/geo-sentiment', {
                params: { symbol },
            });
            setData(res.data);
        } catch (err) {
            console.error('Geo sentiment fetch error:', err);
            setError('Unable to load regional sentiment feed.');
        } finally {
            setLoading(false);
        }
    }, [symbol]);

    useEffect(() => {
        fetchGeo();
    }, [fetchGeo]);

    const regions = data?.regions || [];

    return (
        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02]">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-600 dark:text-cyan-400">
                        <Globe className="w-4 h-4" />
                    </div>
                    <div>
                        <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
                            Global Regional Sentiment ({data?.symbol || symbol.split('/')[0]})
                        </h3>
                        <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                            Live Regional News Flow • NA / EU / Asia-Pacific / LatAm
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={fetchGeo}
                    disabled={loading}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
                    title="Refresh Regional Sentiment"
                >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                </button>
            </div>

            <div className="p-4 flex-1 space-y-3">
                {loading && regions.length === 0 ? (
                    <div className="space-y-2.5">
                        {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-white/5 animate-pulse" />
                        ))}
                    </div>
                ) : error && regions.length === 0 ? (
                    <div className="py-8 text-center text-xs font-mono text-slate-500">{error}</div>
                ) : (
                    regions.map((item) => {
                        const pct = Math.min(100, Math.max(4, Math.round((item.score ?? 0.5) * 100)));
                        const isBull = item.sentiment === 'Bullish';
                        const isBear = item.sentiment === 'Bearish';

                        return (
                            <div
                                key={item.code}
                                className="p-3 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200/80 dark:border-white/10 space-y-2"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 text-[10px] font-mono font-black text-slate-700 dark:text-slate-200">
                                                {item.code}
                                            </span>
                                            <span className="text-xs font-black text-slate-900 dark:text-white">
                                                {item.region}
                                            </span>
                                            <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                                                • {item.market_hub}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 font-mono">
                                        <span className="text-[10px] text-slate-500 dark:text-gray-400">
                                            {item.headlines_analyzed} items
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${
                                                isBull
                                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                                                    : isBear
                                                      ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                                      : 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
                                            }`}
                                        >
                                            {item.sentiment} ({item.compound >= 0 ? '+' : ''}
                                            {item.compound.toFixed(2)})
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center gap-3">
                                    <div className="flex-1 h-2 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${
                                                isBull
                                                    ? 'bg-emerald-500'
                                                    : isBear
                                                      ? 'bg-rose-500'
                                                      : 'bg-amber-400'
                                            }`}
                                            style={{ width: `${pct}%` }}
                                        />
                                    </div>
                                    <div className="text-[10px] font-mono flex items-center gap-1.5 shrink-0">
                                        <span className="text-emerald-600 dark:text-emerald-400">{item.bullish_count}B</span>
                                        <span className="text-slate-400">/</span>
                                        <span className="text-rose-600 dark:text-rose-400">{item.bearish_count}S</span>
                                    </div>
                                </div>

                                {item.top_headline && (
                                    <a
                                        href={item.top_url || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors truncate"
                                    >
                                        <span className="truncate">{item.top_headline}</span>
                                        <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                                    </a>
                                )}
                            </div>
                        );
                    })
                )}
            </div>

            <div className="px-4 py-2 border-t border-slate-100 dark:border-white/5 bg-slate-50/70 dark:bg-white/[0.01] flex items-center justify-between text-[10px] font-mono text-slate-500">
                <span>Source: {data?.source || 'Regional News RSS + NLP'}</span>
                <span>
                    {data?.updated_at ? new Date(data.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'LIVE'}
                </span>
            </div>
        </div>
    );
});

export default SentimentGeoMap;
