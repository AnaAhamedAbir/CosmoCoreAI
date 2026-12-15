import React from 'react';
import type {
    FootprintBreakoutVerdict,
    FootprintPocPosition,
} from '@/utils/footprintBreakoutEngine';

export interface TradingZoneFootprintStripProps {
    verdict: FootprintBreakoutVerdict | null;
    isProUser?: boolean;
    formatPrice: (price: number) => string;
    onSnapPrice?: (price: number, label: string) => void;
}

const formatPocPosition = (
    pos: FootprintPocPosition
): { text: string; cls: string } => {
    switch (pos) {
        case 'healthy_base':
            return { text: 'Healthy Base', cls: 'text-emerald-600 dark:text-emerald-400' };
        case 'healthy_top':
            return { text: 'Healthy Top', cls: 'text-rose-600 dark:text-rose-400' };
        case 'trapped_top':
            return { text: 'Trapped Top!', cls: 'text-purple-600 dark:text-purple-300' };
        case 'trapped_bottom':
            return { text: 'Trapped Bot!', cls: 'text-purple-600 dark:text-purple-300' };
        default:
            return { text: 'Mid POC', cls: 'text-slate-600 dark:text-gray-300' };
    }
};

export const TradingZoneFootprintStrip: React.FC<TradingZoneFootprintStripProps> = React.memo(({
    verdict,
    isProUser = true,
    formatPrice,
    onSnapPrice,
}) => {
    if (!isProUser) return null;

    if (!verdict || !verdict.isRealCluster) {
        return (
            <div
                title="Live 3-bar real tick-cluster Footprint X-Ray (300% Stacked Imbalances, POC Position & Delta Finish)"
                className="bg-slate-100/75 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10 rounded-md px-2 py-1 flex items-center justify-between gap-1.5 text-[8px] font-mono text-slate-400"
            >
                <span className="font-extrabold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                    FP X-RAY
                </span>
                <span className="flex items-center gap-1 truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/80 animate-pulse shrink-0" />
                    <span>Collecting live ticks…</span>
                </span>
            </div>
        );
    }

    const badgeCls =
        verdict.tone === 'bull'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
            : verdict.tone === 'bear'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
                : verdict.tone === 'trap'
                    ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/40'
                    : verdict.tone === 'warn'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                        : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25';

    const deltaFinishCls =
        verdict.deltaFinishPct >= 70
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
            : verdict.deltaFinishPct >= 45
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300';

    const pocDisplay = formatPocPosition(verdict.pocPosition);

    const dominantStack =
        verdict.stackedBuyCount >= verdict.stackedSellCount && verdict.stackedBuyCount > 0
            ? { label: `${verdict.stackedBuyCount}x Buy`, cls: 'text-emerald-600 dark:text-emerald-400' }
            : verdict.stackedSellCount > 0
                ? { label: `${verdict.stackedSellCount}x Sell`, cls: 'text-rose-600 dark:text-rose-400' }
                : { label: 'None', cls: 'text-slate-500 dark:text-gray-400' };

    const reasonsLine = verdict.reasons.length > 0 ? verdict.reasons.join(' · ') : '';

    return (
        <div
            title={`Footprint X-Ray (${verdict.tradeCount} live ticks)${reasonsLine ? ` · ${reasonsLine}` : ''}`}
            className="bg-slate-100/80 dark:bg-white/[0.035] border border-slate-200/70 dark:border-white/10 rounded-md px-2 py-1.5 flex flex-col gap-1"
        >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[7.5px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-gray-300 shrink-0">
                        FP X-RAY
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[7.5px] font-mono font-extrabold border truncate ${badgeCls}`}>
                        {verdict.badgeLabel}
                    </span>
                </div>
                <span className={`px-1.5 py-0.5 rounded text-[7.5px] font-mono font-bold shrink-0 ${deltaFinishCls}`}>
                    Δ Finish {verdict.deltaFinishPct}%
                </span>
            </div>

            {/* Compact Micro-Metrics & Clickable Retest Anchor */}
            <div className="flex items-center justify-between gap-1 font-mono text-[8px] flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-slate-500 dark:text-gray-400">
                        Stacked:{' '}
                        <span className={`font-bold ${dominantStack.cls}`}>{dominantStack.label}</span>
                    </span>
                    <span className="text-slate-300 dark:text-white/15">·</span>
                    <span className="text-slate-500 dark:text-gray-400 truncate">
                        POC: <span className={`font-bold ${pocDisplay.cls}`}>{pocDisplay.text}</span>
                    </span>
                </div>
                {verdict.retestAnchorPrice !== null && verdict.retestAnchorPrice > 0 && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (verdict.retestAnchorPrice !== null) {
                                onSnapPrice?.(verdict.retestAnchorPrice, 'Footprint Retest Anchor');
                            }
                        }}
                        title="Click to snap Footprint Imbalance / POC Retest Anchor to Manual Trade"
                        className="px-1 py-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25 font-bold transition-colors cursor-pointer shrink-0"
                    >
                        Anchor @ {formatPrice(verdict.retestAnchorPrice)}
                    </button>
                )}
            </div>

            {/* Single-line Reasons Summary */}
            {reasonsLine && (
                <div
                    className="text-[7.5px] font-mono text-slate-500 dark:text-gray-400 truncate"
                    title={reasonsLine}
                >
                    {reasonsLine}
                </div>
            )}
        </div>
    );
});
