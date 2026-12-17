import React from 'react';
import type { LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';

export interface TradingZoneLiveForceMeterProps {
    snapshot: LiveOrderFlowForceSnapshot | null;
    isProUser?: boolean;
    isThermalGuard?: boolean;
    showPreBreakout?: boolean;
    isCompactPhone?: boolean;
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
    showPreBreakout = true,
    isCompactPhone = false,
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
            className={`bg-slate-100/80 dark:bg-white/[0.035] border border-slate-200/70 dark:border-white/10 rounded-md ${isCompactPhone ? 'px-1.5 py-1 gap-0.5' : 'px-2 py-1.5 gap-1'} flex flex-col`}
        >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-1 flex-wrap">
                <div className="flex items-center gap-1 min-w-0">
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${sourceDotClass} ${
                            isThermalGuard ? '' : 'animate-pulse'
                        }`}
                    />
                    <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} font-extrabold uppercase tracking-wider text-slate-600 dark:text-gray-300 truncate`}>
                        {isCompactPhone ? 'FLOW' : 'LIVE FLOW'}
                    </span>
                    <span className={`px-1 py-0.2 rounded ${isCompactPhone ? 'text-[6.5px]' : 'text-[7px]'} font-mono font-bold bg-slate-200/80 dark:bg-white/10 text-slate-500 dark:text-gray-400`}>
                        {sourceTag}
                    </span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    <span className={`${isCompactPhone ? 'px-1 py-0.5 text-[7px]' : 'px-1.5 py-0.5 text-[8px]'} rounded font-mono font-extrabold border leading-none ${dirPillClass}`}>
                        {dirLabel}
                    </span>
                    {dualBadge && (
                        <span className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} font-extrabold border leading-none ${dualBadge.cls}`}>
                            {dualBadge.text}
                        </span>
                    )}
                </div>
            </div>

            {/* Dual Split Horizontal Power Bars: AGG (Taker) & LMT (Passive L2) */}
            <div className={`flex flex-col ${isCompactPhone ? 'gap-0.5 text-[7px]' : 'gap-1 text-[8px]'} font-mono`}>
                {/* Row 1: Aggressive Taker Flow */}
                <div className={`flex flex-col gap-0.5 ${aggActive ? '' : 'opacity-45'}`}>
                    <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-500 dark:text-gray-400">
                            AGG{' '}
                            <span className="text-emerald-600 dark:text-emerald-400">{snapshot.aggBuyPct}%</span>
                            <span className="text-slate-400 mx-0.5">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{snapshot.aggSellPct}%</span>
                        </span>
                        <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} text-slate-500 dark:text-gray-400`}>
                            {aggActive ? formatCompactUsd(aggTotalUsd) : 'N/A'}
                        </span>
                    </div>
                    <div className={`w-full ${isCompactPhone ? 'h-1' : 'h-1.5'} rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10`}>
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
                    <div className={`w-full ${isCompactPhone ? 'h-1' : 'h-1.5'} rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10`}>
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

            {/* V2 Pre-Breakout Probability & Candle Psychology Section */}
            {showPreBreakout && snapshot.psychology && (() => {
                const psych = snapshot.psychology;
                const psychPillCls =
                    psych.psychologyTone === 'bull'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                        : psych.psychologyTone === 'bear'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
                            : psych.psychologyTone === 'warn'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25';

                const wallChipCls =
                    psych.wallAction === 'ASK_PULLING' || psych.wallAction === 'BID_RELOADING'
                        ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border-cyan-500/30'
                        : 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30';

                const probText = isCompactPhone
                    ? (psych.preBreakoutDirection === 'up'
                        ? `BRK ${psych.breakoutUpProb}%`
                        : psych.preBreakoutDirection === 'down'
                            ? `BKD ${psych.breakdownDownProb}%`
                            : `COIL ${psych.breakoutUpProb}/${psych.breakdownDownProb}%`)
                    : (psych.preBreakoutDirection === 'up'
                        ? `PRE-BRK UP ${psych.breakoutUpProb}%`
                        : psych.preBreakoutDirection === 'down'
                            ? `PRE-BKD DN ${psych.breakdownDownProb}%`
                            : `COIL ${psych.breakoutUpProb}/${psych.breakdownDownProb}%`);

                const probCls =
                    psych.preBreakoutDirection === 'up'
                        ? `text-emerald-600 dark:text-emerald-300 ${
                            psych.earlyIgnitionReady
                                ? `px-1 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/45 ${isThermalGuard ? '' : 'animate-pulse'}`
                                : ''
                        }`
                        : psych.preBreakoutDirection === 'down'
                            ? `text-rose-600 dark:text-rose-300 ${
                                psych.earlyIgnitionReady
                                    ? `px-1 py-0.2 rounded bg-rose-500/15 border border-rose-500/45 ${isThermalGuard ? '' : 'animate-pulse'}`
                                    : ''
                            }`
                            : 'text-slate-500 dark:text-gray-400';

                const reasonsLine = psych.reasons.length > 0 ? psych.reasons.join(' · ') : '';

                return (
                    <div className={`pt-1 mt-0.5 border-t border-slate-200/70 dark:border-white/10 flex flex-col ${isCompactPhone ? 'gap-0.5' : 'gap-1'}`}>
                        {/* Top Mini-Row: Candle Psychology + Wall Action + Pre-Breakout Prob */}
                        <div className="flex items-center justify-between gap-1 flex-wrap">
                            <div className="flex items-center gap-0.5 min-w-0 flex-wrap">
                                <span className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} font-extrabold border leading-none ${psychPillCls}`}>
                                    {psych.psychologyGlyph} {psych.psychologyLabel}
                                </span>
                                {psych.wallAction !== 'BALANCED' && psych.wallActionLabel && (
                                    <span className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[6.2px]' : 'text-[7px]'} font-mono font-bold border leading-none ${wallChipCls}`}>
                                        {psych.wallActionLabel}
                                    </span>
                                )}
                            </div>
                            <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} font-mono font-extrabold shrink-0 ${probCls}`}>
                                {probText}
                            </span>
                        </div>

                        {/* Split Pre-Breakout Probability Gauge Bar with 50% Center Tick */}
                        <div className={`flex flex-col gap-0.5 font-mono ${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'}`}>
                            <div className="flex items-center justify-between leading-none">
                                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                    UP {psych.breakoutUpProb}%
                                </span>
                                <span className={`text-slate-400 uppercase tracking-wider ${isCompactPhone ? 'text-[6.2px]' : 'text-[7px]'}`}>
                                    {isCompactPhone ? 'Pre-BRK' : 'Pre-Breakout'}
                                </span>
                                <span className="text-rose-600 dark:text-rose-400 font-bold">
                                    DN {psych.breakdownDownProb}%
                                </span>
                            </div>
                            <div className={`relative w-full ${isCompactPhone ? 'h-1' : 'h-1.5'} rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10`}>
                                <div
                                    className="h-full bg-emerald-500 transition-all duration-200"
                                    style={{ width: `${psych.breakoutUpProb}%` }}
                                />
                                <div
                                    className="h-full bg-rose-500 transition-all duration-200"
                                    style={{ width: `${psych.breakdownDownProb}%` }}
                                />
                                <div
                                    className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/80 dark:bg-[#090b10]/90 pointer-events-none"
                                />
                            </div>
                        </div>

                        {/* Single-Line Live Reasons Strip */}
                        {reasonsLine && (
                            <div
                                title={reasonsLine}
                                className="text-[7.5px] font-mono text-slate-500 dark:text-gray-400 truncate leading-tight"
                            >
                                {reasonsLine}
                            </div>
                        )}
                    </div>
                );
            })()}
        </div>
    );
});
