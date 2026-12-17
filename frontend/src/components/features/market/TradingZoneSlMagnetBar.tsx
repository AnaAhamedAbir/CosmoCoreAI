import React from 'react';
import type { StopLossClusterMap } from '@/utils/stopLossClusterModel';

export interface TradingZoneSlMagnetBarProps {
    slClusterMap: StopLossClusterMap | null;
    isProUser?: boolean;
    isCompactPhone?: boolean;
    formatPrice: (price: number) => string;
    onSnapPrice?: (price: number, label: string) => void;
}

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}k`;
    return `$${val.toFixed(0)}`;
};

export const TradingZoneSlMagnetBar: React.FC<TradingZoneSlMagnetBarProps> = React.memo(({
    slClusterMap,
    isProUser = true,
    isCompactPhone = false,
    formatPrice,
    onSnapPrice,
}) => {
    if (!isProUser) return null;

    if (
        !slClusterMap ||
        (slClusterMap.totalAboveUsd <= 0 && slClusterMap.totalBelowUsd <= 0 && !slClusterMap.latestSweep)
    ) {
        return (
            <div
                title="Estimated Stop-Loss Clusters (Structural Swings + Zone Bounds + Live Tape Build-Up + Futures ΔOI)"
                className="bg-slate-100/75 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10 rounded-md px-2 py-1 flex items-center justify-between text-[8px] font-mono text-slate-400"
            >
                <span className="font-bold uppercase tracking-wider">Est. SL Clusters</span>
                <span>Scanning…</span>
            </div>
        );
    }

    const totalUsd = slClusterMap.totalAboveUsd + slClusterMap.totalBelowUsd;
    const abovePct = totalUsd > 0 ? Math.round((slClusterMap.totalAboveUsd / totalUsd) * 100) : 50;
    const belowPct = 100 - abovePct;

    const magnetCls =
        slClusterMap.magnetDirection === 'ABOVE'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
            : slClusterMap.magnetDirection === 'BELOW'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
                : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25';

    const latestSweep =
        slClusterMap.latestSweep && Date.now() - slClusterMap.latestSweep.sweptAtMs <= 120_000
            ? slClusterMap.latestSweep
            : null;

    return (
        <div
            title="Estimated Stop-Loss Clusters (Structural Swings + Zone Bounds + Live Tape Build-Up + Futures ΔOI)"
            className={`bg-slate-100/80 dark:bg-white/[0.035] border border-slate-200/70 dark:border-white/10 rounded-md ${isCompactPhone ? 'px-1.5 py-1 gap-0.5' : 'px-2 py-1.5 gap-1'} flex flex-col`}
        >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-1 flex-wrap">
                <div className="flex items-center gap-1 min-w-0">
                    <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} font-extrabold uppercase tracking-wider text-slate-600 dark:text-gray-300 truncate`}>
                        {isCompactPhone ? 'EST. SL' : 'EST. SL CLUSTERS'}
                    </span>
                    <span
                        className={`px-1 py-0.2 rounded ${isCompactPhone ? 'text-[6.5px]' : 'text-[7px]'} font-mono font-bold ${
                            slClusterMap.hasLiquidationFusion
                                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                                : 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                        }`}
                    >
                        {slClusterMap.hasLiquidationFusion ? 'ΔOI + LIVE' : 'LIVE TAPE'}
                    </span>
                </div>
                <span className={`${isCompactPhone ? 'px-1 py-0.5 text-[6.8px]' : 'px-1.5 py-0.5 text-[7.5px]'} rounded font-mono font-extrabold border leading-none shrink-0 ${magnetCls}`}>
                    {slClusterMap.magnetLabel}
                </span>
            </div>

            {/* Split Magnet Bar (Short SL Above vs Long SL Below) */}
            <div className={`relative w-full ${isCompactPhone ? 'h-1' : 'h-1.5'} rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10`}>
                <div
                    className="h-full bg-rose-400 dark:bg-rose-500 transition-all duration-300"
                    style={{ width: `${abovePct}%` }}
                />
                <div
                    className="h-full bg-cyan-500 transition-all duration-300"
                    style={{ width: `${belowPct}%` }}
                />
                <div className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/80 dark:bg-[#090b10]/90 pointer-events-none" />
            </div>

            {/* Ultra-Compact Dual-Side Readout Rows */}
            <div className={`flex flex-col gap-0.5 font-mono ${isCompactPhone ? 'text-[7px]' : 'text-[8px]'}`}>
                <button
                    type="button"
                    disabled={!slClusterMap.nearestAbove}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (slClusterMap.nearestAbove) {
                            onSnapPrice?.(slClusterMap.nearestAbove.price, 'Nearest Est. Short SL');
                        }
                    }}
                    className="flex items-center justify-between w-full text-left px-1 py-0.5 rounded hover:bg-rose-500/10 transition-colors disabled:opacity-60 disabled:cursor-default cursor-pointer gap-1"
                >
                    <span className="text-rose-600 dark:text-rose-400 font-bold shrink-0">
                        {isCompactPhone ? '▲ S-SL:' : 'ABOVE (Short SL):'}
                    </span>
                    <span className="flex items-center gap-1 min-w-0 truncate">
                        <span className="font-extrabold text-slate-700 dark:text-gray-200">
                            {formatCompactUsd(slClusterMap.totalAboveUsd)}
                        </span>
                        {slClusterMap.nearestAbove && (
                            <span className="text-slate-500 dark:text-gray-400 truncate">
                                @ {formatPrice(slClusterMap.nearestAbove.price)}
                            </span>
                        )}
                        {slClusterMap.liveBuildupAboveUsd >= 1000 && (
                            <span className="text-amber-600 dark:text-amber-300 font-bold shrink-0">
                                +{formatCompactUsd(slClusterMap.liveBuildupAboveUsd)} ↑
                            </span>
                        )}
                    </span>
                </button>
                <button
                    type="button"
                    disabled={!slClusterMap.nearestBelow}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (slClusterMap.nearestBelow) {
                            onSnapPrice?.(slClusterMap.nearestBelow.price, 'Nearest Est. Long SL');
                        }
                    }}
                    className="flex items-center justify-between w-full text-left px-1 py-0.5 rounded hover:bg-cyan-500/10 transition-colors disabled:opacity-60 disabled:cursor-default cursor-pointer gap-1"
                >
                    <span className="text-cyan-600 dark:text-cyan-400 font-bold shrink-0">
                        {isCompactPhone ? '▼ L-SL:' : 'BELOW (Long SL):'}
                    </span>
                    <span className="flex items-center gap-1 min-w-0 truncate">
                        <span className="font-extrabold text-slate-700 dark:text-gray-200">
                            {formatCompactUsd(slClusterMap.totalBelowUsd)}
                        </span>
                        {slClusterMap.nearestBelow && (
                            <span className="text-slate-500 dark:text-gray-400 truncate">
                                @ {formatPrice(slClusterMap.nearestBelow.price)}
                            </span>
                        )}
                        {slClusterMap.liveBuildupBelowUsd >= 1000 && (
                            <span className="text-emerald-600 dark:text-emerald-300 font-bold shrink-0">
                                +{formatCompactUsd(slClusterMap.liveBuildupBelowUsd)} ↑
                            </span>
                        )}
                    </span>
                </button>
            </div>

            {/* Recent Sweep Strip */}
            {latestSweep && (
                <div
                    className={`px-1.5 py-0.5 rounded text-[7.5px] font-mono font-extrabold border truncate ${
                        latestSweep.classification === 'STOP_HUNT_TRAP'
                            ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                            : latestSweep.classification === 'SQUEEZE_FUEL'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                    }`}
                    title={latestSweep.label}
                >
                    {latestSweep.classification === 'STOP_HUNT_TRAP'
                        ? '🪤 '
                        : latestSweep.classification === 'SQUEEZE_FUEL'
                            ? '🚀 '
                            : '💥 '}
                    {latestSweep.side === 'short_sl' ? 'SHORT SL SWEPT' : 'LONG SL SWEPT'} ·{' '}
                    {formatCompactUsd(latestSweep.estimatedUsd)} ·{' '}
                    {latestSweep.classification === 'STOP_HUNT_TRAP'
                        ? 'STOP-HUNT'
                        : latestSweep.classification === 'SQUEEZE_FUEL'
                            ? 'SQUEEZE'
                            : 'SWEEP'}
                </div>
            )}
        </div>
    );
});
