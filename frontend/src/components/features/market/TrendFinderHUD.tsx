import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, RotateCcw } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { TrendFinderResult, TrendMtfConfluence } from '../../../utils/adaptiveTrendPro';
import { isTrendConfidenceMet } from '../../../utils/indicators';

interface TrendFinderHUDProps {
    chartId?: string;
    visible: boolean;
    data: TrendFinderResult | null;
    mtfConfluence: TrendMtfConfluence | null;
    threshold: string;
    devMultiplier: number;
    hideLowConfidenceTrend?: boolean;
    showSignals?: boolean;
    showMtf?: boolean;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    topOffset?: number;
    rightOffset?: number;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onSyncToBot: () => void;
}

const formatCompactVol = (v: number): string => {
    if (!Number.isFinite(v)) return '0';
    if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
    return v.toFixed(0);
};

export const TrendFinderHUD: React.FC<TrendFinderHUDProps> = ({
    chartId = 'main',
    visible,
    data,
    mtfConfluence,
    threshold,
    devMultiplier,
    hideLowConfidenceTrend = false,
    showSignals = true,
    showMtf = true,
    alertsEnabled,
    isThermalGuard = false,
    isCompactPhone = false,
    topOffset = 8,
    rightOffset = 8,
    formatPrice,
    onToggleAlerts,
    onSyncToBot,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const isMet = data ? isTrendConfidenceMet(data.confidence, threshold) : false;
    const isActive = Boolean(visible && data && (!hideLowConfidenceTrend || isMet));
    const hudWidth = isCompactPhone ? 235 : 280;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_adaptive_trend_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 270,
        maxCapHeight: 440,
        compactMaxCapHeight: 380,
        initialPlacement: 'top-right',
        initialOffset: {
            top: Math.max(64, topOffset + 84),
            right: Math.max(12, rightOffset + 68),
        },
        minClampHeight: 36,
    });

    if (!isActive || !data || typeof document === 'undefined') return null;

    const isBull = data.trendDirection === 'bullish';
    const isBear = data.trendDirection === 'bearish';

    const regimeBadgeClass = isBull
        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
        : isBear
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
            : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30';

    const clampedPct = Math.max(0, Math.min(100, data.channelPositionPct));
    const zAbs = Math.abs(data.zScore);
    const zColorClass =
        zAbs >= devMultiplier
            ? 'text-amber-600 dark:text-amber-400'
            : zAbs >= devMultiplier * 0.75
                ? 'text-cyan-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-gray-200';

    const mtfBadge = mtfConfluence
        ? mtfConfluence.alignment === 'ALIGNED_BULL'
            ? { text: 'ALIGNED BULL', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' }
            : mtfConfluence.alignment === 'ALIGNED_BEAR'
                ? { text: 'ALIGNED BEAR', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' }
                : mtfConfluence.alignment === 'CONFLICT'
                    ? { text: 'CONFLICT', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' }
                    : { text: 'NEUTRAL', cls: 'bg-slate-500/15 text-slate-600 dark:text-gray-400 border-slate-500/30' }
        : null;

    const activeSetup = data.activeSetup;
    const gradeClass =
        activeSetup?.grade === 'A+'
            ? 'bg-emerald-500 text-white'
            : activeSetup?.grade === 'B'
                ? 'bg-blue-500 text-white'
                : 'bg-slate-500 text-white';

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[235px]' : 'w-[280px]'} max-w-[calc(100vw-12px)] z-[9990] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/10 overflow-y-auto custom-scrollbar ${
                isThermalGuard ? 'bg-white/95 dark:bg-[#090b10]/95' : 'bg-white/92 dark:bg-[#090b10]/88 backdrop-blur-md'
            } shadow-xl text-slate-800 dark:text-gray-100`}
        >
            {/* Header Bar (Drag anywhere on HUD or header; double-click to reset position) */}
            <div
                onDoubleClick={resetPosition}
                title="Drag anywhere across screen · Double-click to reset position"
                className="flex items-center justify-between gap-1.5 px-2.5 py-2 sm:py-1.5 border-b border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]"
            >
                <div className="flex items-center gap-1 min-w-0 pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-gray-500 shrink-0" />
                    <span className="text-[10px] font-extrabold tracking-wider uppercase text-slate-700 dark:text-gray-200 truncate">
                        Adaptive Trend
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border shrink-0 ${regimeBadgeClass}`}>
                        {data.mode === 'auto' ? `AUTO ${data.period}p` : `FIX ${data.period}p`}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            resetPosition();
                        }}
                        title="Reset HUD position"
                        className="p-1 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleAlerts();
                        }}
                        title={alertsEnabled ? 'Mute Trend Signal Alerts' : 'Enable Sound & Toast Signal Alerts'}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors cursor-pointer ${
                            alertsEnabled
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 border-transparent hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                    >
                        {alertsEnabled ? '🔔' : '🔕'}
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setCollapsed((c) => !c);
                        }}
                        title={collapsed ? 'Expand Adaptive Trend HUD' : 'Minimize Adaptive Trend HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Regime + Confidence Header */}
                    <div className="flex items-center justify-between gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${regimeBadgeClass}`}>
                            {data.regime}
                        </span>
                        <span className={`font-mono font-bold text-[9.5px] ${isMet ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-gray-400'}`}>
                            {data.confidence} ({(data.pearsonR * 100).toFixed(0)}%)
                        </span>
                    </div>

                    {/* Quant Telemetry Grid */}
                    <div className="grid grid-cols-3 gap-1 font-mono bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1 rounded-md text-[9px]">
                        <div>
                            <div className="text-slate-400 text-[8px] uppercase">R² Fit</div>
                            <div className="font-bold text-slate-700 dark:text-gray-200">{(data.rSquared * 100).toFixed(1)}%</div>
                        </div>
                        <div className="text-center">
                            <div className="text-slate-400 text-[8px] uppercase">Z-Score</div>
                            <div className={`font-bold ${zColorClass}`}>
                                {data.zScore >= 0 ? `+${data.zScore.toFixed(2)}σ` : `${data.zScore.toFixed(2)}σ`}
                            </div>
                        </div>
                        <div className="text-right">
                            <div className="text-slate-400 text-[8px] uppercase">Slope/Bar</div>
                            <div className={`font-bold ${data.slopePctPerBar >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                {data.slopePctPerBar >= 0 ? `+${data.slopePctPerBar.toFixed(3)}%` : `${data.slopePctPerBar.toFixed(3)}%`}
                            </div>
                        </div>
                    </div>

                    {/* Channel Position Gauge (-dev to +dev) */}
                    <div className="flex flex-col gap-0.5 px-0.5">
                        <div className="flex justify-between text-[8px] font-mono text-slate-400">
                            <span>-{devMultiplier}σ</span>
                            <span>Fair Value (50%)</span>
                            <span>+{devMultiplier}σ</span>
                        </div>
                        <div className="relative h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                            <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-blue-500/60" />
                            <div
                                className={`absolute top-0 bottom-0 w-2 rounded-full -ml-1 ${
                                    zAbs >= devMultiplier
                                        ? 'bg-amber-500'
                                        : isBull
                                            ? 'bg-emerald-500'
                                            : isBear
                                                ? 'bg-rose-500'
                                                : 'bg-blue-500'
                                }`}
                                style={{ left: `${clampedPct}%` }}
                            />
                        </div>
                    </div>

                    {/* Top Adaptive Candidate Periods */}
                    {data.mode === 'auto' && data.topPeriods.length > 1 && (
                        <div className="flex items-center gap-1 flex-wrap text-[8.5px] font-mono text-slate-500 dark:text-gray-400">
                            <span className="uppercase text-[8px] font-bold">Scan:</span>
                            {data.topPeriods.map((cand, idx) => (
                                <span
                                    key={cand.period}
                                    className={`px-1 py-0.5 rounded ${
                                        idx === 0
                                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-bold border border-indigo-500/30'
                                            : 'bg-slate-100 dark:bg-white/5'
                                    }`}
                                >
                                    {cand.period}p ({cand.pearsonR.toFixed(2)})
                                </span>
                            ))}
                        </div>
                    )}

                    {/* Volume Confirmation Strip */}
                    {data.volumeFilterEnabled && (
                        <div className="flex items-center justify-between px-2 py-1 rounded bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 text-[9px] font-mono">
                            <span className="text-slate-500 dark:text-gray-400 font-bold">VOL CONFIRM</span>
                            <span className={`font-bold ${data.volumeConfirmed ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                {formatCompactVol(data.currentVolume)} / {formatCompactVol(data.requiredVolume)}
                            </span>
                        </div>
                    )}

                    {/* MTF Confluence Strip */}
                    {showMtf && mtfConfluence && mtfBadge && (
                        <div className="flex items-center justify-between gap-1 px-2 py-1 rounded bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5 text-[9px]">
                            <span className="font-mono text-slate-500 dark:text-gray-400">
                                HTF <strong className="text-slate-700 dark:text-gray-200">{mtfConfluence.timeframe}</strong> · R={mtfConfluence.pearsonR.toFixed(2)}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border ${mtfBadge.cls}`}>
                                {mtfBadge.text}
                            </span>
                        </div>
                    )}

                    {/* Rolling Channel Backtest & Active Setup */}
                    {showSignals && (
                        <div className="flex flex-col gap-1 border-t border-slate-200/70 dark:border-white/10 pt-1.5">
                            <div className="flex items-center justify-between font-mono text-[9px] text-slate-500 dark:text-gray-400">
                                <span>
                                    WR:{' '}
                                    <strong className={data.backtest.winRate >= 55 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                                        {data.backtest.totalTrades > 0 ? `${data.backtest.winRate}%` : '--'}
                                    </strong>{' '}
                                    ({data.backtest.wins}W/{data.backtest.losses}L)
                                </span>
                                <span className={`font-bold ${data.backtest.netR >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                    {data.backtest.netR >= 0 ? `+${data.backtest.netR}R` : `${data.backtest.netR}R`}
                                </span>
                            </div>

                            {activeSetup ? (
                                <div className="flex flex-col gap-1 bg-slate-100/70 dark:bg-white/[0.03] p-1.5 rounded-md border border-slate-200/60 dark:border-white/5">
                                    <div className="flex items-center justify-between">
                                        <span className={`text-[9.5px] font-extrabold ${activeSetup.side === 'buy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                            {activeSetup.kind.replace('_', ' ')} ({activeSetup.rr}R)
                                        </span>
                                        <span className={`px-1.5 py-0.2 rounded text-[8.5px] font-extrabold ${gradeClass}`}>
                                            {activeSetup.grade} · {activeSetup.score}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-1 font-mono text-[8.5px]">
                                        <div className="bg-rose-500/10 rounded px-1 py-0.5 text-rose-600 dark:text-rose-400 truncate">
                                            SL {formatPrice(activeSetup.sl)}
                                        </div>
                                        <div className="bg-emerald-500/10 rounded px-1 py-0.5 text-emerald-600 dark:text-emerald-400 truncate">
                                            T1 {formatPrice(activeSetup.tp1)}
                                        </div>
                                        <div className="bg-emerald-500/10 rounded px-1 py-0.5 text-emerald-600 dark:text-emerald-400 truncate">
                                            T2 {formatPrice(activeSetup.tp2)}
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="text-[8.5px] text-slate-400 italic">
                                    Monitoring channel bands for active setup...
                                </div>
                            )}
                        </div>
                    )}

                    {/* One-Click Sync to WallHunter Bot */}
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onSyncToBot();
                        }}
                        className="mt-0.5 w-full py-1 px-2 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-[9.5px] font-bold tracking-wide flex items-center justify-center gap-1 shadow-sm cursor-pointer transition-all"
                    >
                        <span>⚡ Sync Adaptive Trend to WallHunter</span>
                    </button>
                </div>
            )}
        </div>,
        document.body
    );
};
