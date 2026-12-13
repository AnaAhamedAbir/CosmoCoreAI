import React, { useCallback, useEffect, useState } from 'react';
import { Code2, ExternalLink, GitBranch, Loader2, MessageSquare, RefreshCw, ShieldAlert, Star } from 'lucide-react';
import api from '@/services/client';

interface DevVsHypeResponse {
    symbol: string;
    dev_score: number;
    hype_score: number;
    fundamental_gap: number;
    verdict: string;
    verdict_tone: 'emerald' | 'rose' | 'cyan' | 'amber';
    explanation: string;
    github: {
        available: boolean;
        repo?: string | null;
        url?: string;
        language?: string;
        stars?: number;
        forks?: number;
        commits_30d?: number;
        active_contributors_30d?: number;
        days_since_last_push?: number;
        latest_release?: string | null;
        verdict?: string;
    };
    social: {
        reddit_posts_count: number;
        hackernews_stories_count: number;
        total_engagement: number;
        avg_compound: number;
        coingecko_bullish_pct?: number | null;
        watchlist_users?: number;
        top_discussions: Array<{
            source: string;
            title: string;
            url: string;
            sentiment: string;
            engagement: number;
        }>;
    };
    sources: string[];
    updated_at: string;
}

interface DevVsHypeWidgetProps {
    symbol: string;
}

export const DevVsHypeWidget: React.FC<DevVsHypeWidgetProps> = React.memo(({ symbol }) => {
    const [data, setData] = useState<DevVsHypeResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);

    const fetchDevVsHype = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get<DevVsHypeResponse>('/sentiment/dev-activity', {
                params: { symbol },
            });
            setData(res.data);
        } catch (err) {
            console.error('Dev vs Hype fetch error:', err);
        } finally {
            setLoading(false);
        }
    }, [symbol]);

    useEffect(() => {
        fetchDevVsHype();
    }, [fetchDevVsHype]);

    const tone = data?.verdict_tone || 'amber';
    const gh = data?.github;
    const social = data?.social;

    return (
        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02]">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-600 dark:text-purple-400">
                        <Code2 className="w-4 h-4" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                Hype vs Reality Matrix ({data?.symbol || symbol.split('/')[0]})
                            </h3>
                            {data?.verdict && (
                                <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black uppercase border ${
                                        tone === 'emerald'
                                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                                            : tone === 'rose'
                                              ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                              : tone === 'cyan'
                                                ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                                : 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
                                    }`}
                                >
                                    {data.verdict}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                            GitHub Core Engineering Velocity vs Live Reddit, Hacker News &amp; CoinGecko Buzz
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={fetchDevVsHype}
                    disabled={loading}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
                    title="Refresh GitHub & Social Intelligence"
                >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                </button>
            </div>

            {loading && !data ? (
                <div className="p-4 h-48 animate-pulse bg-slate-100 dark:bg-white/5" />
            ) : data ? (
                <div className="p-4 space-y-4">
                    {/* Dual Score Comparison Bars */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono">
                        {/* GitHub Core Dev Score */}
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10.5px] font-bold uppercase text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                                    <GitBranch className="w-3.5 h-3.5" /> GitHub Core Dev Velocity
                                </span>
                                <span className="text-lg font-black text-slate-900 dark:text-white">
                                    {data.dev_score}
                                    <span className="text-[10px] text-slate-400"> / 100</span>
                                </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500"
                                    style={{ width: `${Math.min(100, Math.max(3, data.dev_score))}%` }}
                                />
                            </div>
                            {gh?.available ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-gray-400 pt-1">
                                    <a
                                        href={gh.url || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                                    >
                                        {gh.repo} <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                    <span>
                                        {gh.commits_30d} commits (30d) • {gh.active_contributors_30d} devs
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <Star className="w-2.5 h-2.5 text-amber-500" />
                                        {(gh.stars || 0).toLocaleString()}
                                        {gh.latest_release ? ` • ${gh.latest_release}` : ''}
                                    </span>
                                </div>
                            ) : (
                                <div className="text-[10px] text-slate-400">
                                    {gh?.verdict || 'Open-source repository telemetry unavailable for this symbol.'}
                                </div>
                            )}
                        </div>

                        {/* Social Hype Score */}
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10.5px] font-bold uppercase text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                                    <MessageSquare className="w-3.5 h-3.5" /> Live Social Hype Score
                                </span>
                                <span className="text-lg font-black text-slate-900 dark:text-white">
                                    {data.hype_score}
                                    <span className="text-[10px] text-slate-400"> / 100</span>
                                </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500"
                                    style={{ width: `${Math.min(100, Math.max(3, data.hype_score))}%` }}
                                />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-gray-400 pt-1">
                                <span>
                                    Reddit: <strong>{social?.reddit_posts_count || 0}</strong> • HN:{' '}
                                    <strong>{social?.hackernews_stories_count || 0}</strong>
                                </span>
                                <span>
                                    Engagement: <strong>{(social?.total_engagement || 0).toLocaleString()}</strong>
                                </span>
                                {social?.coingecko_bullish_pct != null && (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                        CG Bullish: {social.coingecko_bullish_pct.toFixed(0)}%
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Institutional Interpretation Banner */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-start gap-2.5 text-xs">
                        <ShieldAlert className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            <strong className="font-mono text-slate-900 dark:text-white">Alpha Readout: </strong>
                            {data.explanation}
                        </p>
                    </div>

                    {/* Top Live Reddit / Hacker News Discussions */}
                    {social?.top_discussions && social.top_discussions.length > 0 && (
                        <div className="space-y-1.5">
                            <span className="block text-[10px] font-mono uppercase font-black text-slate-500 dark:text-gray-400">
                                Top Live Community Discussions (Reddit + Hacker News)
                            </span>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {social.top_discussions.slice(0, 4).map((post, idx) => (
                                    <a
                                        key={idx}
                                        href={post.url || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200/80 dark:border-white/10 hover:border-cyan-500/40 transition-colors flex items-start justify-between gap-2"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 text-[9.5px] font-mono mb-0.5">
                                                <span className="font-black text-cyan-600 dark:text-cyan-400">
                                                    {post.source}
                                                </span>
                                                <span
                                                    className={`px-1 rounded font-bold ${
                                                        post.sentiment === 'Positive'
                                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                            : post.sentiment === 'Negative'
                                                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                              : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                                                    }`}
                                                >
                                                    {post.sentiment}
                                                </span>
                                                <span className="text-slate-400">⚡ {post.engagement}</span>
                                            </div>
                                            <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                                                {post.title}
                                            </p>
                                        </div>
                                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 mt-1" />
                                    </a>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ) : null}
        </div>
    );
});

export default DevVsHypeWidget;
