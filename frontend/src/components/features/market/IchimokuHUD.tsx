import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, RotateCcw } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { ICHIMOKU_PRESETS, type IchimokuTelemetry } from '../../../utils/ichimokuPro';

interface IchimokuHUDProps {
    chartId?: string;
    visible: boolean;
    telemetry: IchimokuTelemetry | null;
    alertsEnabled: boolean;
    isProUser?: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onSnapPrice?: (price: number, label: string) => void;
}

export const IchimokuHUD: React.FC<IchimokuHUDProps> = ({
    chartId = 'main',
    visible,
    telemetry,
    alertsEnabled,
    isProUser = false,
    isThermalGuard = false,
    isCompactPhone = false,
    formatPrice,
    onToggleAlerts,
    onSnapPrice,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const isActive = Boolean(visible && telemetry);
    const hudWidth = isCompactPhone ? 245 : 288;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_ichimoku_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 235,
        maxCapHeight: 400,
        compactMaxCapHeight: 340,
        initialPlacement: 'top-right',
        initialOffset: {
            top: isCompactPhone ? 120 : 295,
            right: isCompactPhone ? 12 : 76,
        },
        minClampHeight: 36,
    });

    if (!isActive || !telemetry || typeof document === 'undefined') return null;

    const biasBadgeClass =
        telemetry.cloudBias === 'ABOVE_BULL'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
            : telemetry.cloudBias === 'BELOW_BEAR'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                : telemetry.cloudBias === 'IN_CLOUD'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                    : 'bg-slate-500/15 text-slate-500 dark:text-slate-400 border-slate-500/30';

    const biasLabel =
        telemetry.cloudBias === 'ABOVE_BULL'
            ? 'ABOVE KUMO'
            : telemetry.cloudBias === 'BELOW_BEAR'
                ? 'BELOW KUMO'
                : telemetry.cloudBias === 'IN_CLOUD'
                    ? 'IN KUMO'
                    : 'WARMING';

    const gradeClass =
        telemetry.setupGrade === 'A+'
            ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30'
            : telemetry.setupGrade === 'A'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                : telemetry.setupGrade === 'B'
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';

    const presetName =
        telemetry.presetId !== 'custom' ? ICHIMOKU_PRESETS[telemetry.presetId].shortLabel : 'Custom';

    const tkText =
        telemetry.tkState === 'BULL' ? 'Bullish (T > K)' : telemetry.tkState === 'BEAR' ? 'Bearish (T < K)' : 'Neutral';
    const tkColor =
        telemetry.tkState === 'BULL'
            ? 'text-emerald-600 dark:text-emerald-400'
            : telemetry.tkState === 'BEAR'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-gray-400';

    const chikouText =
        telemetry.chikouBias === 'CONFIRMED_BULL'
            ? 'Bull Confirmed'
            : telemetry.chikouBias === 'CONFIRMED_BEAR'
                ? 'Bear Confirmed'
                : 'Neutral / Blocked';
    const chikouColor =
        telemetry.chikouBias === 'CONFIRMED_BULL'
            ? 'text-emerald-600 dark:text-emerald-400'
            : telemetry.chikouBias === 'CONFIRMED_BEAR'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400';

    const futureKumoText =
        telemetry.futureKumo === 'BULL'
            ? 'Green (Bull)'
            : telemetry.futureKumo === 'BEAR'
                ? 'Red (Bear)'
                : 'Flat';
    const futureKumoColor =
        telemetry.futureKumo === 'BULL'
            ? 'text-emerald-600 dark:text-emerald-400'
            : telemetry.futureKumo === 'BEAR'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-gray-400';

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[245px]' : 'w-[288px]'} max-w-[calc(100vw-12px)] z-[9987] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/15 overflow-y-auto custom-scrollbar ${
                isThermalGuard ? 'bg-white/95 dark:bg-[#090b10]/95' : 'bg-white/92 dark:bg-[#090b10]/88 backdrop-blur-md'
            } shadow-xl text-slate-800 dark:text-gray-100`}
        >
            {/* Header / Drag Handle */}
            <div
                onDoubleClick={resetPosition}
                title="Drag anywhere across screen · Double-click to reset position"
                className="flex items-center justify-between gap-1.5 px-2.5 py-2 sm:py-1.5 border-b border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]"
            >
                <div className="flex items-center gap-1 min-w-0 pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-gray-500 shrink-0" />
                    <span className="text-[10px] font-extrabold tracking-wider uppercase text-slate-700 dark:text-gray-200 truncate">
                        Ichimoku
                    </span>
                    <span className={`px-1 py-0.5 rounded text-[8px] font-bold border shrink-0 ${gradeClass}`}>
                        {telemetry.setupGrade}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold border shrink-0 ${biasBadgeClass}`}>
                        {biasLabel}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={onToggleAlerts}
                        title={alertsEnabled ? 'Mute Ichimoku Alerts' : 'Enable Ichimoku TK & Kumo Breakout Alerts'}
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
                        onClick={resetPosition}
                        title="Reset HUD Position"
                        className="p-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                        <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setCollapsed((c) => !c)}
                        title={collapsed ? 'Expand Ichimoku HUD' : 'Minimize Ichimoku HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Profile & Confluence Score */}
                    <div className="bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1.5 rounded-md flex flex-col gap-1">
                        <div className="flex items-center justify-between font-mono text-[9px]">
                            <span className="text-slate-500 dark:text-gray-400">
                                {presetName} ({telemetry.tenkanPeriod}/{telemetry.kijunPeriod}/{telemetry.senkouBPeriod}/{telemetry.displacement})
                            </span>
                            <span className="font-extrabold text-sky-600 dark:text-sky-400">
                                {telemetry.confluenceScore}% CONF
                            </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                    telemetry.cloudBias === 'ABOVE_BULL'
                                        ? 'bg-emerald-500'
                                        : telemetry.cloudBias === 'BELOW_BEAR'
                                            ? 'bg-rose-500'
                                            : 'bg-amber-500'
                                }`}
                                style={{ width: `${Math.max(6, Math.min(100, telemetry.confluenceScore))}%` }}
                            />
                        </div>
                    </div>

                    {/* Key Clickable Price Levels */}
                    <div className="grid grid-cols-2 gap-1 text-[9.5px] font-mono">
                        {telemetry.tenkan !== null && (
                            <button
                                type="button"
                                onClick={() => onSnapPrice?.(telemetry.tenkan!, 'Ichimoku Tenkan')}
                                title="Click to snap Tenkan price to Manual Trade"
                                className="flex items-center justify-between px-1.5 py-1 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/20 transition-colors cursor-pointer"
                            >
                                <span className="text-sky-600 dark:text-sky-400 font-bold">TENKAN</span>
                                <span className="font-bold text-slate-800 dark:text-gray-100">{formatPrice(telemetry.tenkan)}</span>
                            </button>
                        )}
                        {telemetry.kijun !== null && (
                            <button
                                type="button"
                                onClick={() => onSnapPrice?.(telemetry.kijun!, 'Ichimoku Kijun')}
                                title="Click to snap Kijun price to Manual Trade"
                                className="flex items-center justify-between px-1.5 py-1 rounded bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/20 transition-colors cursor-pointer"
                            >
                                <span className="text-orange-600 dark:text-orange-400 font-bold">KIJUN</span>
                                <span className="font-bold text-slate-800 dark:text-gray-100">{formatPrice(telemetry.kijun)}</span>
                            </button>
                        )}
                        {telemetry.cloudTop !== null && (
                            <button
                                type="button"
                                onClick={() => onSnapPrice?.(telemetry.cloudTop!, 'Kumo Top')}
                                title="Click to snap Kumo Top price to Manual Trade"
                                className="flex items-center justify-between px-1.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 transition-colors cursor-pointer"
                            >
                                <span className="text-emerald-600 dark:text-emerald-400 font-bold">KUMO HI</span>
                                <span className="font-bold text-slate-800 dark:text-gray-100">{formatPrice(telemetry.cloudTop)}</span>
                            </button>
                        )}
                        {telemetry.cloudBottom !== null && (
                            <button
                                type="button"
                                onClick={() => onSnapPrice?.(telemetry.cloudBottom!, 'Kumo Bottom')}
                                title="Click to snap Kumo Bottom price to Manual Trade"
                                className="flex items-center justify-between px-1.5 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 transition-colors cursor-pointer"
                            >
                                <span className="text-rose-600 dark:text-rose-400 font-bold">KUMO LO</span>
                                <span className="font-bold text-slate-800 dark:text-gray-100">{formatPrice(telemetry.cloudBottom)}</span>
                            </button>
                        )}
                    </div>

                    {/* Diagnostics Rows */}
                    <div className="flex flex-col gap-0.5 text-[9.5px] px-0.5">
                        <div className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-white/5">
                            <span className="text-slate-500 dark:text-gray-400">TK Cross</span>
                            <span className={`font-semibold font-mono ${tkColor}`}>{tkText}</span>
                        </div>
                        <div className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-white/5">
                            <span className="text-slate-500 dark:text-gray-400">Chikou Span</span>
                            <span className={`font-semibold font-mono ${chikouColor}`}>{chikouText}</span>
                        </div>
                        <div className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-white/5">
                            <span className="text-slate-500 dark:text-gray-400">Future Kumo</span>
                            <span className={`font-semibold font-mono ${futureKumoColor}`}>
                                {futureKumoText}
                                {telemetry.cloudThicknessPct > 0 ? ` · ${telemetry.cloudThicknessPct.toFixed(2)}%` : ''}
                            </span>
                        </div>
                        {telemetry.latestSignal && (
                            <div className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-white/5">
                                <span className="text-slate-500 dark:text-gray-400">Last Trigger</span>
                                <span
                                    className={`font-bold font-mono ${
                                        telemetry.latestSignal.side === 'buy'
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                >
                                    {telemetry.latestSignal.label} ({telemetry.latestSignal.grade})
                                </span>
                            </div>
                        )}
                    </div>

                    {/* L2 Orderbook Wall Confluence Footer */}
                    {isProUser && telemetry.wallConfluenceSummary && (
                        <div className="px-2 py-1 rounded bg-amber-500/10 border border-amber-500/25 text-[9px] font-mono font-bold text-amber-600 dark:text-amber-300 truncate">
                            🧱 {telemetry.wallConfluenceSummary}
                        </div>
                    )}
                </div>
            )}
        </div>,
        document.body
    );
};
