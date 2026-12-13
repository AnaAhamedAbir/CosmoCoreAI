import React from 'react';

export interface Influencer {
    id?: number;
    name: string;
    handle: string;
    platform: string;
    last_sentiment: string; // 'Bullish', 'Bearish', 'Neutral'
    reliability_score: number; // 0.0 to 10.0 or 0 to 100
}

interface InfluencerWatchlistProps {
    influencers: Influencer[];
}

const InfluencerWatchlist: React.FC<InfluencerWatchlistProps> = ({ influencers }) => {
    if (!influencers || influencers.length === 0) {
        return (
            <div className="bg-white dark:bg-[#070b14] rounded-2xl border border-slate-200 dark:border-white/10 p-6 flex items-center justify-center text-xs font-mono text-slate-400">
                No tracked market voices loaded yet.
            </div>
        );
    }

    return (
        <div className="bg-white dark:bg-[#070b14] rounded-2xl shadow-sm border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col h-full">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex items-center justify-between">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    Top Market Voices &amp; Desks
                </h3>
                <span className="text-[10px] font-mono text-slate-400">LIVE ({influencers.length})</span>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-white/5 overflow-y-auto flex-1">
                {influencers.map((inf, index) => {
                    const cleanHandle = String(inf.handle || '').replace(/^@+/, '');
                    const displayHandle = cleanHandle.startsWith('u/') ? cleanHandle : `@${cleanHandle}`;
                    const rawScore = Number(inf.reliability_score || 0);
                    const pctWidth = Math.min(100, Math.max(5, rawScore > 10 ? rawScore : rawScore * 10));
                    const sentLow = String(inf.last_sentiment || 'Neutral').toLowerCase();
                    const isBull = sentLow === 'bullish' || sentLow === 'positive';
                    const isBear = sentLow === 'bearish' || sentLow === 'negative';

                    return (
                        <div
                            key={inf.id ?? index}
                            className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                        >
                            <div className="flex items-center space-x-3 min-w-0">
                                <div className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-300 font-black text-xs shrink-0">
                                    {inf.name.charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                        {inf.name}
                                    </div>
                                    <div className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400 truncate">
                                        {displayHandle} • {inf.platform}
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-col items-end space-y-1 shrink-0">
                                <div className="flex items-center space-x-2">
                                    <div className="w-14 bg-slate-200 dark:bg-white/10 rounded-full h-1.5 overflow-hidden">
                                        <div
                                            className="bg-indigo-500 dark:bg-indigo-400 h-1.5 rounded-full"
                                            style={{ width: `${pctWidth}%` }}
                                        />
                                    </div>
                                    <span className="text-[10.5px] font-mono font-bold text-indigo-600 dark:text-indigo-300">
                                        {rawScore.toFixed(rawScore > 10 ? 0 : 1)}
                                    </span>
                                </div>
                                <span
                                    className={`px-2 py-0.5 rounded text-[9.5px] font-mono uppercase font-black tracking-wider ${
                                        isBull
                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                            : isBear
                                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                    }`}
                                >
                                    {isBull ? 'Bullish' : isBear ? 'Bearish' : 'Neutral'}
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default InfluencerWatchlist;
