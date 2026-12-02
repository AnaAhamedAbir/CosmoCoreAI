import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, RotateCcw } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import type { SmcHudTelemetry } from '../../../utils/smcPro';

interface SmcProHUDProps {
    chartId?: string;
    visible: boolean;
    telemetry: SmcHudTelemetry | null;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onSnapPrice?: (price: number, label: string) => void;
    onSyncToBot?: () => void;
}

const biasPillClass = (bias: 'bullish' | 'bearish' | 'neutral' | null) => {
    if (bias === 'bullish') {
        return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    }
    if (bias === 'bearish') {
        return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
    }
    return 'bg-slate-500/15 text-slate-500 dark:text-gray-400 border-slate-500/30';
};

export const SmcProHUD: React.FC<SmcProHUDProps> = ({
    chartId = 'main',
    visible,
    telemetry,
    alertsEnabled,
    isThermalGuard = false,
    isCompactPhone = false,
    formatPrice,
    onToggleAlerts,
    onSnapPrice,
    onSyncToBot,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const isActive = Boolean(visible && telemetry);
    const hudWidth = isCompactPhone ? 255 : 300;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_smc_pro_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 275,
        maxCapHeight: 430,
        compactMaxCapHeight: 360,
        initialPlacement: 'top-right',
        initialOffset: {
            top: isCompactPhone ? 70 : 120,
            right: isCompactPhone ? 12 : 76,
        },
        minClampHeight: 36,
    });

    if (!isActive || !telemetry || typeof document === 'undefined') return null;

    const zoneColor =
        telemetry.zoneLabel === 'PREMIUM'
            ? 'text-rose-500'
            : telemetry.zoneLabel === 'DISCOUNT'
                ? 'text-emerald-500'
                : 'text-slate-400';

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[255px]' : 'w-[300px]'} max-w-[calc(100vw-12px)] z-[9987] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/15 overflow-y-auto custom-scrollbar ${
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
                        SMC Pro
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold border uppercase shrink-0 ${biasPillClass(telemetry.swingBias)}`}>
                        SWG {telemetry.swingBias === 'bullish' ? '▲' : telemetry.swingBias === 'bearish' ? '▼' : '•'}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold border uppercase shrink-0 ${biasPillClass(telemetry.internalBias)}`}>
                        INT {telemetry.internalBias === 'bullish' ? '▲' : telemetry.internalBias === 'bearish' ? '▼' : '•'}
                    </span>
                    {telemetry.htfTimeframe && telemetry.htfBias && (
                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold border uppercase shrink-0 ${biasPillClass(telemetry.htfBias)}`}>
                            {telemetry.htfTimeframe} {telemetry.htfBias === 'bullish' ? '▲' : telemetry.htfBias === 'bearish' ? '▼' : '•'}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={onToggleAlerts}
                        title={alertsEnabled ? 'Mute SMC CHoCH/BOS/POI Alerts' : 'Enable SMC CHoCH/BOS/POI Alerts'}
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
                        onClick={() => setCollapsed(c => !c)}
                        title={collapsed ? 'Expand SMC HUD' : 'Minimize SMC HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Dealing Range / Premium-Discount + OTE Gauge */}
                    <div className="bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1.5 rounded-md flex flex-col gap-1">
                        <div className="flex items-center justify-between font-mono text-[9px]">
                            <span className="text-slate-500 dark:text-gray-400 flex items-center gap-1">
                                RANGE POSITION
                                {telemetry.inOte && (
                                    <span className="px-1 rounded bg-amber-500/20 text-amber-500 font-extrabold text-[8px]">IN OTE</span>
                                )}
                            </span>
                            <span className={`font-extrabold ${zoneColor}`}>
                                {telemetry.zoneLabel} ({telemetry.pdPct.toFixed(0)}%)
                            </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden relative">
                            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400/60" />
                            <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                    telemetry.zoneLabel === 'PREMIUM'
                                        ? 'bg-rose-500'
                                        : telemetry.zoneLabel === 'DISCOUNT'
                                            ? 'bg-emerald-500'
                                            : 'bg-slate-400'
                                }`}
                                style={{ width: `${telemetry.pdPct}%` }}
                            />
                        </div>
                        <div className="flex items-center justify-between text-[8.5px] font-mono text-slate-500 dark:text-gray-400 pt-0.5">
                            <span>OB:{telemetry.unmitigatedObCount} · BB:{telemetry.breakerCount}</span>
                            <span>FVG:{telemetry.fvgCount} · SWP:{telemetry.sweepCount}{telemetry.trapCount > 0 ? ` · ⚠️${telemetry.trapCount}` : ''}</span>
                        </div>
                    </div>

                    {/* Nearest Actionable POI Matrix (Click to Snap Price) */}
                    {telemetry.poiRows.length > 0 && (
                        <div className="flex flex-col gap-1 max-h-[160px] overflow-y-auto custom-scrollbar pr-0.5">
                            {telemetry.poiRows.map((row) => {
                                const sideColor = row.side === 'bullish' ? 'text-emerald-500' : row.side === 'bearish' ? 'text-rose-500' : 'text-amber-500';
                                const badgeClass =
                                    row.kind === 'HTF'
                                        ? 'bg-cyan-500/15 text-cyan-500'
                                        : row.kind === 'BB' || row.kind === 'IFVG'
                                            ? 'bg-purple-500/15 text-purple-400'
                                            : row.kind === 'OTE'
                                                ? 'bg-amber-500/15 text-amber-500'
                                                : 'bg-slate-500/15 text-slate-400';

                                return (
                                    <button
                                        key={row.id}
                                        type="button"
                                        onClick={() => onSnapPrice?.(row.price, row.label)}
                                        title={`Click to snap ${row.label} @ $${formatPrice(row.price)} to Manual Trade`}
                                        className="flex flex-col gap-0.5 px-2 py-1 rounded border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] hover:border-amber-500/60 hover:bg-amber-500/10 transition-colors font-mono text-[9.5px] cursor-pointer text-left"
                                    >
                                        <div className="flex items-center justify-between w-full gap-1.5">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className={`px-1 rounded text-[7.5px] font-extrabold shrink-0 ${badgeClass}`}>
                                                    {row.kind}
                                                </span>
                                                <span className={`font-bold truncate ${sideColor}`}>{row.label}</span>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="text-[8.5px] text-slate-500 dark:text-gray-400">
                                                    {row.distPct >= 0 ? '+' : ''}{row.distPct.toFixed(2)}%
                                                </span>
                                                <span className="font-bold text-slate-900 dark:text-white">
                                                    {formatPrice(row.price)}
                                                </span>
                                            </div>
                                        </div>
                                        {row.confluence && (
                                            <span className={`text-[8px] font-bold ${row.confluence.wallSide === 'buy' ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                🧱 {row.confluence.badgeText} · {row.confluence.score}/100
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Latest Structure Event Banner */}
                    {telemetry.lastEvent && (
                        <div className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold border flex items-center justify-between ${
                            telemetry.lastEvent.isTrap
                                ? 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                                : telemetry.lastEvent.bias === 'bullish'
                                    ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                                    : 'bg-rose-500/10 text-rose-500 border-rose-500/25'
                        }`}>
                            <span>{telemetry.lastEvent.isTrap ? '⚠️ TRAP' : telemetry.lastEvent.label}</span>
                            <span>{formatPrice(telemetry.lastEvent.price)}</span>
                        </div>
                    )}

                    {/* Sync to WallHunter Bot */}
                    {onSyncToBot && (
                        <button
                            type="button"
                            onClick={onSyncToBot}
                            className="w-full py-1 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-[9.5px] font-bold tracking-wide transition-colors cursor-pointer"
                        >
                            ⚡ Sync SMC ({telemetry.swingBias.toUpperCase()} · {telemetry.zoneLabel}) to WallHunter
                        </button>
                    )}
                </div>
            )}
        </div>,
        document.body
    );
};
