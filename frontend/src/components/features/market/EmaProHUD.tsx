import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, RotateCcw } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import type { EmaHudTelemetry } from '../../../utils/emaPro';

interface EmaProHUDProps {
    chartId?: string;
    visible: boolean;
    telemetry: EmaHudTelemetry | null;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onSnapPrice?: (price: number, label: string) => void;
    onSyncToBot?: () => void;
}

export const EmaProHUD: React.FC<EmaProHUDProps> = ({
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

    const isActive = Boolean(visible && telemetry && telemetry.lines.length > 0);
    const hudWidth = isCompactPhone ? 245 : 290;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_ema_pro_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 240,
        maxCapHeight: 400,
        compactMaxCapHeight: 340,
        initialPlacement: 'top-right',
        initialOffset: {
            top: isCompactPhone ? 68 : 78,
            right: isCompactPhone ? 12 : 76,
        },
        minClampHeight: 36,
    });

    if (!isActive || !telemetry || typeof document === 'undefined') return null;

    const stackClass =
        telemetry.stackBias === 'BULL STACK'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
            : telemetry.stackBias === 'BEAR STACK'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';

    const stretchColor =
        telemetry.stretchState === 'EXTENDED BULL'
            ? 'text-amber-500'
            : telemetry.stretchState === 'EXTENDED BEAR'
                ? 'text-cyan-400'
                : 'text-emerald-500';

    const stretchBarPct = Math.max(0, Math.min(100, 50 + (telemetry.stretchAtr / 3.5) * 50));

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[245px]' : 'w-[290px]'} max-w-[calc(100vw-12px)] z-[9988] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/15 overflow-y-auto custom-scrollbar ${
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
                        {telemetry.maType} Pro
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border shrink-0 ${stackClass}`}>
                        {telemetry.stackScore}/{telemetry.stackTotal} {telemetry.stackBias === 'CONFLICT' ? 'CHOP' : telemetry.stackBias === 'BULL STACK' ? 'BULL' : 'BEAR'}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={onToggleAlerts}
                        title={alertsEnabled ? 'Mute EMA Cross & Touch Alerts' : 'Enable EMA Cross & Touch Alerts'}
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
                        title={collapsed ? 'Expand EMA HUD' : 'Minimize EMA HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Stretch / Overextension Gauge */}
                    <div className="bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1.5 rounded-md flex flex-col gap-1">
                        <div className="flex items-center justify-between font-mono text-[9px]">
                            <span className="text-slate-500 dark:text-gray-400">
                                STRETCH ({telemetry.lines[0]?.label})
                            </span>
                            <span className={`font-extrabold ${stretchColor}`}>
                                {telemetry.stretchAtr >= 0 ? '+' : ''}{telemetry.stretchAtr.toFixed(2)} ATR ({telemetry.stretchPct >= 0 ? '+' : ''}{telemetry.stretchPct.toFixed(2)}%)
                            </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden relative">
                            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400/50" />
                            <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                    Math.abs(telemetry.stretchAtr) >= 2.2
                                        ? 'bg-amber-500'
                                        : telemetry.stretchAtr >= 0
                                            ? 'bg-emerald-500'
                                            : 'bg-rose-500'
                                }`}
                                style={{ width: `${stretchBarPct}%` }}
                            />
                        </div>
                    </div>

                    {/* Active MA Lines Matrix (Click to Snap Price) */}
                    <div className="flex flex-col gap-1 max-h-[155px] overflow-y-auto custom-scrollbar pr-0.5">
                        {telemetry.lines.map((line) => {
                            const slopeArrow = line.slope === 'UP' ? '↗' : line.slope === 'DOWN' ? '↘' : '→';
                            const slopeColor = line.slope === 'UP' ? 'text-emerald-500' : line.slope === 'DOWN' ? 'text-rose-500' : 'text-amber-500';
                            const posBadge = line.position === 'ABOVE'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400';

                            return (
                                <button
                                    key={line.key}
                                    type="button"
                                    onClick={() => onSnapPrice?.(line.value, `${telemetry.maType} ${line.label}`)}
                                    title={`Click to snap ${line.label} @ $${formatPrice(line.value)} to Manual Trade`}
                                    className="flex flex-col gap-0.5 px-2 py-1 rounded border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] hover:border-amber-500/60 hover:bg-amber-500/10 transition-colors font-mono text-[9.5px] cursor-pointer text-left"
                                >
                                    <div className="flex items-center justify-between w-full gap-1.5">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: line.color }} />
                                            <span className="font-bold text-slate-700 dark:text-gray-200">{line.label}</span>
                                            <span className={`font-black ${slopeColor}`}>{slopeArrow}</span>
                                            <span className={`px-1 rounded text-[8px] font-bold ${posBadge}`}>
                                                {line.position === 'ABOVE' ? 'SUP' : 'RES'}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="text-[8.5px] text-slate-500 dark:text-gray-400">
                                                {line.pctDist >= 0 ? '+' : ''}{line.pctDist.toFixed(2)}%
                                            </span>
                                            <span className="font-bold text-slate-900 dark:text-white">
                                                {formatPrice(line.value)}
                                            </span>
                                        </div>
                                    </div>
                                    {line.confluence && (
                                        <span className={`text-[8px] font-bold ${line.confluence.wallSide === 'buy' ? 'text-emerald-500' : 'text-rose-500'}`}>
                                            🧱 {line.confluence.badgeText}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {telemetry.lastCross && (
                        <div className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold border flex items-center justify-between ${
                            telemetry.lastCross.type === 'golden'
                                ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                                : 'bg-rose-500/10 text-rose-500 border-rose-500/25'
                        }`}>
                            <span>{telemetry.lastCross.type === 'golden' ? '✨ GOLDEN CROSS' : '💀 DEATH CROSS'}</span>
                            <span>{telemetry.lastCross.label}</span>
                        </div>
                    )}

                    {/* Sync to WallHunter Bot */}
                    {onSyncToBot && (
                        <button
                            type="button"
                            onClick={onSyncToBot}
                            className="w-full py-1 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-[9.5px] font-bold tracking-wide transition-colors cursor-pointer"
                        >
                            ⚡ Sync {telemetry.maType} ({telemetry.mode === 'ribbon' ? telemetry.lines.map(l => l.period).slice(0, 3).join('/') : `${telemetry.lines[0]?.period}p`}) to WallHunter
                        </button>
                    )}
                </div>
            )}
        </div>,
        document.body
    );
};
