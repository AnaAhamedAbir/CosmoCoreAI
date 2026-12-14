import React, { Suspense, lazy, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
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
    }, [settings, isHeatmapActive, isCVDActive, isFootprintActive]);

    const computePortalPosition = useCallback(() => {
        if (!usePortal || !triggerButtonRef.current || typeof window === 'undefined') return null;
        const rect = triggerButtonRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const menuWidth = Math.min(340, Math.max(260, vw - 24));
        const margin = 12;

        let left = rect.left;
        if (left + menuWidth > vw - margin) {
            left = Math.max(margin, rect.right - menuWidth);
        }
        if (left < margin) left = margin;

        const spaceBelow = vh - rect.bottom - margin;
        const spaceAbove = rect.top - margin;
        const preferredHeight = Math.min(540, Math.floor(vh * 0.72));

        let top = rect.bottom + 6;
        let maxHeight = Math.max(220, spaceBelow - 48);

        if (spaceBelow < 280 && spaceAbove > spaceBelow) {
            const actualH = Math.min(preferredHeight, spaceAbove);
            top = Math.max(margin, rect.top - actualH - 6);
            maxHeight = Math.max(200, actualH - 48);
        } else {
            maxHeight = Math.max(220, Math.min(preferredHeight, spaceBelow) - 48);
        }

        return { top, left, width: menuWidth, maxHeight };
    }, [usePortal]);

    const updatePortalPosition = useCallback(() => {
        const next = computePortalPosition();
        if (!next) return;
        setPortalPos(prev => (
            prev &&
            prev.top === next.top &&
            prev.left === next.left &&
            prev.width === next.width &&
            prev.maxHeight === next.maxHeight
                ? prev
                : next
        ));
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
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            const inTrigger = dropdownRef.current?.contains(target);
            const inPortal = portalMenuRef.current?.contains(target);
            if (!inTrigger && !inPortal) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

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
        <div className="relative" ref={dropdownRef}>
            <button
                ref={triggerButtonRef}
                type="button"
                onClick={(e) => {
                    if (compact) e.stopPropagation();
                    if (!isOpen && usePortal) {
                        const pos = computePortalPosition();
                        if (pos) setPortalPos(pos);
                    }
                    setIsOpen(prev => !prev);
                }}
                title={chartLabel ? `Indicators for ${chartLabel}` : 'Indicators'}
                className={compact
                    ? `flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-bold transition-all cursor-pointer ${isOpen
                        ? 'bg-brand-primary/15 border-brand-primary text-brand-primary shadow-sm'
                        : activeCount > 0
                            ? 'bg-brand-primary/10 border-brand-primary/30 text-brand-primary hover:bg-brand-primary/15'
                            : 'bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/10 hover:bg-gray-200/70 dark:hover:bg-white/10'
                    }`
                    : `flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-medium transition-all cursor-pointer ${isOpen
                        ? 'bg-brand-primary/10 border-brand-primary text-brand-primary dark:text-brand-primary shadow-sm'
                        : 'bg-white dark:bg-black/20 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-white/10 hover:bg-gray-50 dark:hover:bg-white/5'
                    }`
                }
            >
                <svg className={compact ? 'w-3 h-3 shrink-0' : 'w-4 h-4 shrink-0'} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                </svg>
                <span>{compact ? 'Ind' : 'Indicators'}</span>
                {!compact && chartLabel && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-primary/15 text-brand-primary font-bold">
                        {chartLabel}
                    </span>
                )}
                {activeCount > 0 && (
                    <span className={`rounded-full font-bold leading-none ${compact ? 'text-[9px] px-1 py-0.5 bg-brand-primary text-white' : 'text-[10px] px-1.5 py-0.5 bg-brand-primary/15 text-brand-primary'}`}>
                        {activeCount}
                    </span>
                )}
                <svg className={`${compact ? 'w-3 h-3' : 'w-4 h-4'} transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {usePortal && typeof document !== 'undefined'
                ? (dropdownMenu ? createPortal(dropdownMenu, document.body) : null)
                : dropdownMenu}
        </div>
    );
};
