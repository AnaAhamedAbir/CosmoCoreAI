import React, { Suspense, lazy, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Activity, ChevronDown } from 'lucide-react';
import type { IndicatorSettings, SessionSettings } from '@/types/indicatorSettings';

export type { IndicatorSettings, SessionSettings };

const IndicatorSelectorMenu = lazy(() => import('./indicatorSelector/IndicatorSelectorMenu'));

interface IndicatorSelectorProps {
    settings: IndicatorSettings;
    onSettingsChange: (settings: IndicatorSettings) => void;
    showHeatmap?: boolean;
    onToggleHeatmap?: () => void;
    showVPVR?: boolean;
    onToggleVPVR?: () => void;
    showCVD?: boolean;
    onToggleCVD?: () => void;
    showFootprint?: boolean;
    onToggleFootprint?: () => void;
    compact?: boolean;
    chartLabel?: string;
    usePortal?: boolean;
    onResetAll?: () => void;
}

export const IndicatorSelector: React.FC<IndicatorSelectorProps> = ({
    settings,
    onSettingsChange,
    showHeatmap,
    onToggleHeatmap,
    showVPVR,
    onToggleVPVR,
    showCVD,
    onToggleCVD,
    showFootprint,
    onToggleFootprint,
    compact = false,
    chartLabel,
    usePortal = false,
    onResetAll,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const triggerButtonRef = useRef<HTMLButtonElement>(null);
    const portalMenuRef = useRef<HTMLDivElement>(null);
    const [portalPos, setPortalPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

    const isHeatmapActive = showHeatmap !== undefined ? showHeatmap : !!settings.showHeatmap;
    const isVPVRActive = showVPVR !== undefined ? showVPVR : !!settings.showVPVR;
    const isCVDActive = showCVD !== undefined ? showCVD : !!settings.showCVD;
    const isFootprintActive = showFootprint !== undefined ? showFootprint : !!settings.showFootprint;

    const activeCount = useMemo(() => {
        const flags = [
            settings.showEMA,
            settings.showBB,
            settings.showRSI,
            settings.showMACD,
            settings.showVolume,
            settings.showAutoFibo,
            settings.showIchimoku,
            settings.showTrendFinder,
            settings.showUTBot,
            settings.showSessions,
            settings.showQuantumAI,
            settings.showLiquidationHeatmap,
            settings.showSMC,
            isHeatmapActive,
            isVPVRActive,
            isCVDActive,
            isFootprintActive,
            settings.showDualEngine,
            settings.showWatchlistScanner,
            settings.showICTKillzones,
            settings.showICTPO3,
            settings.luxShowIndicator,
            settings.showSupertrend,
            settings.showMsbOb,
            settings.showCandlestickPatterns,
            settings.showWickSR,
            settings.showVWAPSD,
            settings.showAetherFlow,
            settings.showLiquiditySweepAbsorption,
            settings.showTradingZone,
        ];
        return flags.filter(Boolean).length;
    }, [settings, isHeatmapActive, isVPVRActive, isCVDActive, isFootprintActive]);

    const computePortalPosition = useCallback(() => {
        if (!usePortal || !triggerButtonRef.current || typeof window === 'undefined') return null;
        const rect = triggerButtonRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const menuWidth = Math.min(356, Math.max(288, vw - 16));
        const margin = 8;

        let left = rect.left;
        if (left + menuWidth > vw - margin) {
            left = Math.max(margin, rect.right - menuWidth);
        }
        if (left < margin) left = margin;

        const spaceBelow = vh - rect.bottom - margin;
        const spaceAbove = rect.top - margin;
        const preferredHeight = Math.min(580, Math.floor(vh * 0.76));

        let top = rect.bottom + 6;
        let maxHeight = Math.max(220, spaceBelow - 96);

        if (spaceBelow < 280 && spaceAbove > spaceBelow) {
            const actualH = Math.min(preferredHeight, spaceAbove);
            top = Math.max(margin, rect.top - actualH - 6);
            maxHeight = Math.max(180, actualH - 96);
        } else {
            maxHeight = Math.max(180, Math.min(preferredHeight, spaceBelow) - 96);
        }

        return { top, left, width: menuWidth, maxHeight };
    }, [usePortal]);

    const updatePortalPosition = useCallback(() => {
        const next = computePortalPosition();
        if (!next) return;
        setPortalPos((prev) =>
            prev &&
            prev.top === next.top &&
            prev.left === next.left &&
            prev.width === next.width &&
            prev.maxHeight === next.maxHeight
                ? prev
                : next
        );
    }, [computePortalPosition]);

    useLayoutEffect(() => {
        if (!isOpen || !usePortal) return;
        updatePortalPosition();
        window.addEventListener('resize', updatePortalPosition);
        window.addEventListener('scroll', updatePortalPosition, true);
        return () => {
            window.removeEventListener('resize', updatePortalPosition);
            window.removeEventListener('scroll', updatePortalPosition, true);
        };
    }, [isOpen, usePortal, updatePortalPosition]);

    const handleToggleHeatmap = () => {
        if (onToggleHeatmap) {
            onToggleHeatmap();
        } else {
            onSettingsChange({
                ...settings,
                showHeatmap: !isHeatmapActive,
            });
        }
    };

    const handleToggleVPVR = () => {
        if (onToggleVPVR) {
            onToggleVPVR();
        } else {
            onSettingsChange({
                ...settings,
                showVPVR: !isVPVRActive,
            });
        }
    };

    const handleToggleCVD = () => {
        if (onToggleCVD) {
            onToggleCVD();
        } else {
            onSettingsChange({
                ...settings,
                showCVD: !isCVDActive,
            });
        }
    };

    const handleToggleFootprint = () => {
        if (onToggleFootprint) {
            onToggleFootprint();
        } else {
            onSettingsChange({
                ...settings,
                showFootprint: !isFootprintActive,
            });
        }
    };

    useEffect(() => {
        if (!isOpen) return;
        const handleOutside = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node;
            const inTrigger = dropdownRef.current?.contains(target);
            const inPortal = portalMenuRef.current?.contains(target);
            if (!inTrigger && !inPortal) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside, { passive: true });
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('touchstart', handleOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    const dropdownMenu = isOpen ? (
        <Suspense fallback={null}>
            <IndicatorSelectorMenu
                settings={settings}
                onSettingsChange={onSettingsChange}
                isOpen={isOpen}
                usePortal={usePortal}
                portalMenuRef={portalMenuRef}
                portalPos={portalPos}
                chartLabel={chartLabel}
                activeCount={activeCount}
                onResetAll={onResetAll}
                isHeatmapActive={isHeatmapActive}
                handleToggleHeatmap={handleToggleHeatmap}
                isVPVRActive={isVPVRActive}
                handleToggleVPVR={handleToggleVPVR}
                isCVDActive={isCVDActive}
                handleToggleCVD={handleToggleCVD}
                isFootprintActive={isFootprintActive}
                handleToggleFootprint={handleToggleFootprint}
            />
        </Suspense>
    ) : null;

    return (
        <div className="relative shrink-0" ref={dropdownRef}>
            <button
                ref={triggerButtonRef}
                type="button"
                aria-haspopup="true"
                aria-expanded={isOpen}
                onClick={(e) => {
                    if (compact) e.stopPropagation();
                    if (!isOpen && usePortal) {
                        const pos = computePortalPosition();
                        if (pos) setPortalPos(pos);
                    }
                    setIsOpen((prev) => !prev);
                }}
                title={chartLabel ? `Indicators for ${chartLabel}` : 'Indicators & Overlays'}
                className={
                    compact
                        ? `px-2 py-1 rounded-lg border text-[10px] font-mono font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors active:scale-95 ${
                              isOpen || activeCount > 0
                                  ? 'bg-white dark:bg-[#0B1120] border-slate-300 dark:border-white/[0.18] text-slate-900 dark:text-white'
                                  : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                          }`
                        : `flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                              isOpen || activeCount > 0
                                  ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                                  : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                          }`
                }
            >
                <Activity
                    className={
                        compact
                            ? `w-3 h-3 shrink-0 ${activeCount > 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`
                            : `w-3.5 h-3.5 shrink-0 ${activeCount > 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`
                    }
                />
                <span>{compact ? 'Ind' : 'Indicators'}</span>
                {!compact && chartLabel && (
                    <span className="text-[9.5px] px-1.5 py-[2px] rounded-md bg-slate-200/80 dark:bg-white/[0.1] text-slate-700 dark:text-slate-200 font-semibold leading-none">
                        {chartLabel}
                    </span>
                )}
                {activeCount > 0 && (
                    <span
                        className={
                            compact
                                ? 'px-1 py-[1px] rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[9px] font-mono font-bold tabular-nums leading-none'
                                : 'px-1.5 py-[2px] rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 text-[9.5px] font-mono font-bold tabular-nums leading-none'
                        }
                    >
                        {activeCount}
                    </span>
                )}
                <ChevronDown
                    className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-slate-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                />
            </button>

            {usePortal && typeof document !== 'undefined'
                ? dropdownMenu
                    ? createPortal(dropdownMenu, document.body)
                    : null
                : dropdownMenu}
        </div>
    );
};
