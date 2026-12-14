import React from 'react';
import type { LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';

export interface TradingZoneLiveForceMeterProps {
    snapshot: LiveOrderFlowForceSnapshot | null;
    isProUser?: boolean;
    isThermalGuard?: boolean;
}

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}k`;
    return `$${val.toFixed(0)}`;
};

export const TradingZoneLiveForceMeter: React.FC<TradingZoneLiveForceMeterProps> = React.memo(({
    snapshot,
    isProUser = true,
    isThermalGuard = false,
}) => {
    if (!isProUser) return null;

    if (!snapshot || snapshot.sourceStatus === 'OFFLINE') {
        return (
            <div
                title="60% Aggressive (@aggTrade) + 40% Limit (L2 Depth)"
                className="bg-slate-100/75 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10 rounded-md px-2 py-1 flex items-center justify-between text-[8px] font-mono text-slate-400"
            >
                <span className="font-bold uppercase tracking-wider">Live Flow (AGG + LMT)</span>
                <span>Listening…</span>
            </div>
        );
    }

    const isBuy = snapshot.dominanceSide === 'buyers';
    const isSell = snapshot.dominanceSide === 'sellers';
    const netRounded = Math.round(snapshot.netScore);

    const sourceDotClass =
        snapshot.sourceStatus === 'FULL'
            ? 'bg-emerald-400'
            : snapshot.sourceStatus === 'AGG_ONLY'
                ? 'bg-cyan-400'
                : 'bg-violet-400';
    const sourceTag =
        snapshot.sourceStatus === 'FULL'
            ? 'FULL'
            : snapshot.sourceStatus === 'AGG_ONLY'
                ? 'AGG'
                : 'LMT';

    const dirPillClass = isBuy
        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
        : isSell
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
            : 'bg-slate-500/15 text-slate-600 dark:text-gray-300 border-slate-500/30';

    const dirLabel = isBuy
        ? `${snapshot.arrowGlyph} BUYERS ${netRounded >= 0 ? '+' : ''}${netRounded}%`
        : isSell
            ? `${snapshot.arrowGlyph} SELLERS ${netRounded}%`
            : `${snapshot.arrowGlyph} BALANCED`;

    const hasDualFlag = Boolean(snapshot.isAbsorption || snapshot.isConflict);
    const dualBadge = hasDualFlag
        ? snapshot.regime === 'ABSORPTION_BULL'
            ? { text: '⚡ BUY ABSORB', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/35' }
            : snapshot.regime === 'ABSORPTION_BEAR'
                ? { text: '⚡ SELL ABSORB', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35' }
                : { text: '⚡ FIGHT', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35' }
        : null;

    const aggTotalUsd = snapshot.aggBuyUsd + snapshot.aggSellUsd;
    const lmtTotalUsd = snapshot.limitBidUsd + snapshot.limitAskUsd;
    const aggActive = snapshot.sourceStatus === 'FULL' || snapshot.sourceStatus === 'AGG_ONLY';
    const lmtActive = snapshot.sourceStatus === 'FULL' || snapshot.sourceStatus === 'LMT_ONLY';

    return (
        <div
            title="60% Aggressive (@aggTrade) + 40% Limit (L2 Depth)"
            className="bg-slate-100/80 dark:bg-white/[0.035] border border-slate-200/70 dark:border-white/10 rounded-md px-2 py-1.5 flex flex-col gap-1"
        >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-1 flex-wrap">
                <div className="flex items-center gap-1 min-w-0">
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${sourceDotClass} ${
                            isThermalGuard ? '' : 'animate-pulse'
                        }`}
                    />
                    <span className="text-[7.5px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-gray-300 truncate">
                        LIVE FLOW
                    </span>
                    <span className="px-1 py-0.2 rounded text-[7px] font-mono font-bold bg-slate-200/80 dark:bg-white/10 text-slate-500 dark:text-gray-400">
                        {sourceTag}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-extrabold border ${dirPillClass}`}>
                        {dirLabel}
                    </span>
                    {dualBadge && (
                        <span className={`px-1 py-0.5 rounded text-[7.5px] font-extrabold border ${dualBadge.cls}`}>
                            {dualBadge.text}
                        </span>
                    )}
                </div>
            </div>

            {/* Dual Split Horizontal Power Bars: AGG (Taker) & LMT (Passive L2) */}
            <div className="flex flex-col gap-1 font-mono text-[8px]">
                {/* Row 1: Aggressive Taker Flow */}
                <div className={`flex flex-col gap-0.5 ${aggActive ? '' : 'opacity-45'}`}>
                    <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-500 dark:text-gray-400">
                            AGG{' '}
                            <span className="text-emerald-600 dark:text-emerald-400">{snapshot.aggBuyPct}%</span>
                            <span className="text-slate-400 mx-0.5">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{snapshot.aggSellPct}%</span>
                        </span>
                        <span className="text-[7.5px] text-slate-500 dark:text-gray-400">
                            {aggActive ? formatCompactUsd(aggTotalUsd) : 'N/A'}
                        </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10">
                        <div
                            className="h-full bg-emerald-500 transition-all duration-200"
                            style={{ width: `${snapshot.aggBuyPct}%` }}
                        />
                        <div
                            className="h-full bg-rose-500 transition-all duration-200"
                            style={{ width: `${snapshot.aggSellPct}%` }}
                        />
                    </div>
                </div>

                {/* Row 2: Passive Limit L2 Depth */}
                <div className={`flex flex-col gap-0.5 ${lmtActive ? '' : 'opacity-45'}`}>
                    <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-500 dark:text-gray-400">
                            LMT{' '}
                            <span className="text-emerald-600 dark:text-emerald-400">{snapshot.limitBidPct}%</span>
                            <span className="text-slate-400 mx-0.5">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{snapshot.limitAskPct}%</span>
                        </span>
                        <span className="text-[7.5px] text-slate-500 dark:text-gray-400">
                            {lmtActive ? formatCompactUsd(lmtTotalUsd) : 'N/A'}
                        </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10">
                        <div
                            className="h-full bg-teal-500 transition-all duration-200"
                            style={{ width: `${snapshot.limitBidPct}%` }}
                        />
                        <div
                            className="h-full bg-pink-500 transition-all duration-200"
                            style={{ width: `${snapshot.limitAskPct}%` }}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
});
