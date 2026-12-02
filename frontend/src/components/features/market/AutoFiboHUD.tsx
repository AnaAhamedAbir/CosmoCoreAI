import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, RotateCcw } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import type { FibonacciData, FibonacciLevel } from '../../../utils/autoFibo';

interface AutoFiboHUDProps {
    chartId?: string;
    visible: boolean;
    data: FibonacciData | null;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onSnapPrice?: (price: number, levelLabel: string) => void;
    onSyncToBot?: (targetLevel: number) => void;
}

export const AutoFiboHUD: React.FC<AutoFiboHUDProps> = ({
    chartId = 'main',
    visible,
    data,
    alertsEnabled,
    isThermalGuard = false,
    isCompactPhone = false,
    formatPrice,
    onToggleAlerts,
    onSnapPrice,
    onSyncToBot,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const isActive = Boolean(visible && data && data.levels.length > 0);
    const hudWidth = isCompactPhone ? 235 : 275;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_auto_fibo_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 215,
        maxCapHeight: 360,
        compactMaxCapHeight: 320,
        initialPlacement: 'top-right',
        initialOffset: {
            top: isCompactPhone ? 72 : 120,
            right: isCompactPhone ? 12 : 368,
        },
        minClampHeight: 36,
    });

    if (!isActive || !data || typeof document === 'undefined') return null;

    const curPx = data.currentPrice;
    const goldenLevel = data.levels.find(l => l.level === 0.618);
    const oteOrEqLevel = data.levels.find(l => l.level === 0.705) || data.levels.find(l => l.level === 0.5);
    const extLevel = data.levels.find(l => l.level === 1.618) || data.levels.find(l => l.isExtension);

    const confluenceLevels = data.levels.filter(l => Boolean(l.confluence));
    const keyQuickLevels: FibonacciLevel[] = [oteOrEqLevel, goldenLevel, extLevel].filter(
        (v): v is FibonacciLevel => Boolean(v)
    );

    const pctText = (p: number): string => {
        if (!curPx || curPx <= 0 || !Number.isFinite(p)) return '';
        const diffPct = ((p - curPx) / curPx) * 100;
        return `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`;
    };

    const regimeBadgeClass = data.isBullish
        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[235px]' : 'w-[275px]'} max-w-[calc(100vw-12px)] z-[9990] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/15 overflow-y-auto custom-scrollbar ${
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
                        Auto Fibo
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border shrink-0 ${regimeBadgeClass}`}>
                        {data.isBullish ? 'BULL' : 'BEAR'}
                    </span>
                    <span className="px-1 py-0.5 rounded text-[8.5px] font-mono font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 shrink-0">
                        {data.timeframeLabel}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={onToggleAlerts}
                        title={alertsEnabled ? 'Mute Fibo Touch Alerts' : 'Enable Fibo Touch Sound & Toast Alerts'}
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
                        title={collapsed ? 'Expand Auto Fibo HUD' : 'Minimize Auto Fibo HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Swing Range Summary */}
                    <div className="flex items-center justify-between gap-2 font-mono bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1 rounded-md text-[9.5px]">
                        <div>
                            <span className="text-slate-500 dark:text-gray-400">H </span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatPrice(data.highest)}</span>
                        </div>
                        <div>
                            <span className="text-slate-500 dark:text-gray-400">L </span>
                            <span className="font-bold text-rose-600 dark:text-rose-400">{formatPrice(data.lowest)}</span>
                        </div>
                        <span className="text-[8.5px] uppercase font-bold text-indigo-500 dark:text-indigo-400">
                            {data.anchorMode}
                        </span>
                    </div>

                    {/* Clickable Key Levels (Snap to Manual Trade) */}
                    {keyQuickLevels.length > 0 && (
                        <div className="grid grid-cols-3 gap-1 font-mono text-[9px]">
                            {keyQuickLevels.map((lvl) => (
                                <button
                                    key={lvl.level}
                                    type="button"
                                    onClick={() => onSnapPrice?.(lvl.price, lvl.shortTitle)}
                                    title={`Click to snap ${lvl.title} @ ${formatPrice(lvl.price)} to Manual Trade`}
                                    className="flex flex-col items-start px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] hover:border-indigo-500/60 hover:bg-indigo-500/10 transition-colors text-left cursor-pointer"
                                >
                                    <div className="flex items-center justify-between w-full">
                                        <span className="font-extrabold" style={{ color: lvl.color }}>
                                            {lvl.shortTitle}
                                        </span>
                                        <span className="text-[8px] text-slate-400">{pctText(lvl.price)}</span>
                                    </div>
                                    <span className="font-bold text-slate-800 dark:text-gray-100 truncate w-full">
                                        {formatPrice(lvl.price)}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Active L2 Order Flow / Liquidation Confluences */}
                    {confluenceLevels.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                            {confluenceLevels.slice(0, 3).map((lvl) => (
                                <button
                                    key={`conf-${lvl.level}`}
                                    type="button"
                                    onClick={() => onSnapPrice?.(lvl.price, lvl.shortTitle)}
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border cursor-pointer ${
                                        lvl.confluence?.wallSide === 'buy'
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                            : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                    }`}
                                >
                                    {lvl.shortTitle} · {lvl.confluence?.badgeText}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Sync to WallHunter Bot Action */}
                    {onSyncToBot && (
                        <button
                            type="button"
                            onClick={() => onSyncToBot(extLevel?.level ?? 1.618)}
                            className="mt-0.5 w-full py-1 px-2 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 text-[9.5px] font-bold tracking-wide transition-colors cursor-pointer"
                        >
                            ⚡ Sync Auto-Fibo ({extLevel?.shortTitle || '1.618'} TP) to WallHunter Bot
                        </button>
                    )}
                </div>
            )}
        </div>,
        document.body
    );
};
