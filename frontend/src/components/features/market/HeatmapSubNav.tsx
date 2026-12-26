import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, PanelRightClose, PanelRightOpen, Plus, Rocket, ShieldAlert, Sparkles, Zap } from 'lucide-react';
import { VolumeFilterControl } from './VolumeFilterControl';
import { AdvancedMetricsDropdown } from './AdvancedMetricsDropdown';
import { MLIndicatorsDropdown } from './MLIndicatorsDropdown';
import { ChartOverlaysDropdown, type ChartLayersBatchUpdates } from './ChartOverlaysDropdown';
import { WorkspacePresetsDropdown } from './WorkspacePresetsDropdown';
import { AdvancedMetricsSettings } from '../../../hooks/useAdvancedMetricsSettings';

export type HeatmapWorkspacePreset = 'scalping' | 'wallhunter' | 'breakout_pro' | 'clean' | 'custom';

interface HeatmapSubNavProps {
    activeTab: 'heatmap' | 'bot_settings' | 'bot_logs';
    onChange: (tab: 'heatmap' | 'bot_settings' | 'bot_logs') => void;
    volumeThreshold: number;
    setVolumeThreshold: (value: number) => void;
    volumeMode: 'base' | 'quote';
    setVolumeMode: (mode: 'base' | 'quote') => void;
    advancedMetrics: AdvancedMetricsSettings;
    onAdvancedMetricsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
    activeMLModelId: string | null;
    setActiveMLModelId: (id: string | null) => void;
    symbol: string;
    onAddChart?: () => void;
    isAddChartDisabled?: boolean;
    chartsCount?: number;
    showFootprint?: boolean;
    showCVD?: boolean;
    showHeatmap?: boolean;
    showVPVR?: boolean;
    showLastPriceLine?: boolean;
    showBidAsk?: boolean;
    showMarkPrice?: boolean;
    showCrosshairDelta?: boolean;
    onToggleFootprint?: () => void;
    onToggleCVD?: () => void;
    onToggleHeatmap?: () => void;
    onToggleVPVR?: () => void;
    onToggleLastPriceLine?: () => void;
    onToggleBidAsk?: () => void;
    onToggleMarkPrice?: () => void;
    onToggleCrosshairDelta?: () => void;
    onBatchUpdateChartLayers?: (updates: ChartLayersBatchUpdates) => void;
    workspacePreset?: HeatmapWorkspacePreset;
    onApplyWorkspacePreset?: (preset: Exclude<HeatmapWorkspacePreset, 'custom'>) => void;
    onOpenQuickStart?: () => void;
    isDockedDomOpen?: boolean;
    onToggleDockedDom?: () => void;
    isPhoneMobileUI?: boolean;
}

export const HeatmapSubNav: React.FC<HeatmapSubNavProps> = ({
    volumeThreshold,
    setVolumeThreshold,
    volumeMode,
    setVolumeMode,
    advancedMetrics,
    onAdvancedMetricsChange,
    activeMLModelId,
    setActiveMLModelId,
    symbol,
    onAddChart,
    isAddChartDisabled,
    chartsCount = 1,
    showFootprint = false,
    showCVD = false,
    showHeatmap,
    showVPVR = false,
    showLastPriceLine = true,
    showBidAsk = false,
    showMarkPrice = false,
    showCrosshairDelta = true,
    onToggleFootprint,
    onToggleCVD,
    onToggleHeatmap,
    onToggleVPVR,
    onToggleLastPriceLine,
    onToggleBidAsk,
    onToggleMarkPrice,
    onToggleCrosshairDelta,
    onBatchUpdateChartLayers,
    workspacePreset = 'custom',
    onApplyWorkspacePreset,
    onOpenQuickStart,
    isDockedDomOpen = false,
    onToggleDockedDom,
    isPhoneMobileUI = false,
}) => {
    const isHeatmapOn = showHeatmap !== undefined ? showHeatmap : showVPVR;
    const handleHeatmapClick = onToggleHeatmap || onToggleVPVR;
    const hasIndependentVpvr = Boolean(onToggleHeatmap && onToggleVPVR);

    const overlayScrollRef = useRef<HTMLDivElement | null>(null);
    const [overlayScrollState, setOverlayScrollState] = useState({
        hasOverflow: false,
        canScrollLeft: false,
        canScrollRight: false,
    });

    const updateOverlayScrollState = useCallback(() => {
        const el = overlayScrollRef.current;
        if (!el) return;
        const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
        const hasOverflow = maxScrollLeft > 2;
        const canScrollLeft = hasOverflow && el.scrollLeft > 2;
        const canScrollRight = hasOverflow && el.scrollLeft < maxScrollLeft - 2;
        setOverlayScrollState((prev) =>
            prev.hasOverflow === hasOverflow &&
            prev.canScrollLeft === canScrollLeft &&
            prev.canScrollRight === canScrollRight
                ? prev
                : { hasOverflow, canScrollLeft, canScrollRight }
        );
    }, []);

    useEffect(() => {
        const el = overlayScrollRef.current;
        if (!el) return;

        updateOverlayScrollState();
        const rafId = requestAnimationFrame(updateOverlayScrollState);

        const onScroll = () => updateOverlayScrollState();
        const onWheel = (e: WheelEvent) => {
            if (el.scrollWidth <= el.clientWidth + 2) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
            }
        };

        el.addEventListener('scroll', onScroll, { passive: true });
        el.addEventListener('wheel', onWheel, { passive: false });
        window.addEventListener('resize', updateOverlayScrollState);

        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(updateOverlayScrollState);
            ro.observe(el);
            if (el.parentElement) ro.observe(el.parentElement);
            if (el.parentElement?.parentElement) ro.observe(el.parentElement.parentElement);
        }

        return () => {
            cancelAnimationFrame(rafId);
            el.removeEventListener('scroll', onScroll);
            el.removeEventListener('wheel', onWheel);
            window.removeEventListener('resize', updateOverlayScrollState);
            ro?.disconnect();
        };
    }, [
        updateOverlayScrollState,
        isPhoneMobileUI,
        Boolean(handleHeatmapClick),
        hasIndependentVpvr,
        Boolean(onToggleFootprint),
        Boolean(onToggleCVD),
        Boolean(onToggleLastPriceLine),
        Boolean(onToggleBidAsk),
        Boolean(onToggleMarkPrice),
        Boolean(onToggleCrosshairDelta),
    ]);

    const scrollOverlayPills = useCallback((direction: 'left' | 'right') => {
        const el = overlayScrollRef.current;
        if (!el) return;
        const step = Math.max(140, Math.round(el.clientWidth * 0.65));
        el.scrollBy({
            left: direction === 'left' ? -step : step,
            behavior: 'smooth',
        });
    }, []);

    const overlayActiveClass =
        'bg-slate-900/5 dark:bg-white/[0.1] text-slate-900 dark:text-slate-100 border-slate-300 dark:border-white/[0.14]';
    const overlayIdleClass =
        'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/50 dark:hover:bg-white/[0.04]';

    const workspacePresetBar = onApplyWorkspacePreset ? (
        <div
            className="flex items-center gap-0.5 bg-slate-50 dark:bg-[#050810] p-0.5 rounded-xl border border-slate-200 dark:border-white/[0.08] shrink-0"
            role="group"
            aria-label="Workspace Layout Presets"
        >
            <button
                type="button"
                onClick={() => onApplyWorkspacePreset('scalping')}
                className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    workspacePreset === 'scalping'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                        : overlayIdleClass
                }`}
                title="Scalping Mode [1]: L2 Heatmap + Trade Bubbles + CVD + BBO + Docked DOM Ladder"
            >
                <Zap className="w-3 h-3 shrink-0" />
                <span>Scalp</span>
            </button>
            <button
                type="button"
                onClick={() => onApplyWorkspacePreset('wallhunter')}
                className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    workspacePreset === 'wallhunter'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                        : overlayIdleClass
                }`}
                title="WallHunter Mode [2]: L2 Heatmap + VPVR + Trade Bubbles + Spoofing Radar"
            >
                <Crosshair className="w-3 h-3 shrink-0" />
                <span>WallHunter</span>
            </button>
            <button
                type="button"
                onClick={() => onApplyWorkspacePreset('breakout_pro')}
                className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    workspacePreset === 'breakout_pro'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40'
                        : overlayIdleClass
                }`}
                title="Safe Breakout Pro: Auto Trading Zone + Spike Hazard Shield + News Signals + CVD"
            >
                <ShieldAlert className="w-3 h-3 shrink-0" />
                <span>Safe BRK</span>
            </button>
            <button
                type="button"
                onClick={() => onApplyWorkspacePreset('clean')}
                className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                    workspacePreset === 'clean'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35'
                        : overlayIdleClass
                }`}
                title="Clean Chart Mode [3]: Distraction-free price action with collapsed panels"
            >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>Clean</span>
            </button>
            {onOpenQuickStart && (
                <button
                    type="button"
                    onClick={onOpenQuickStart}
                    className="shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 text-[10px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Open Quick-Start Guided Setup & 1-Click Presets"
                >
                    <Rocket className="w-3 h-3 shrink-0" />
                    <span>Guide</span>
                </button>
            )}
        </div>
    ) : null;

    const overlayPills = (
        <div className="relative flex items-center bg-slate-50 dark:bg-[#050810] p-0.5 rounded-xl border border-slate-200 dark:border-white/[0.08] min-w-0 max-w-full">
            {overlayScrollState.hasOverflow && (
                <button
                    type="button"
                    onClick={() => scrollOverlayPills('left')}
                    disabled={!overlayScrollState.canScrollLeft}
                    aria-label="Scroll overlay options left"
                    title="Scroll left to view earlier options"
                    className={`cosmo-subnav-scroll-btn shrink-0 w-6 h-6 mr-0.5 rounded-lg flex items-center justify-center border transition-colors ${
                        overlayScrollState.canScrollLeft
                            ? 'bg-white dark:bg-white/[0.08] border-slate-200 dark:border-white/[0.14] text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.16] hover:text-cyan-600 dark:hover:text-cyan-300 hover:border-cyan-500/40 cursor-pointer shadow-sm'
                            : 'bg-transparent border-transparent text-slate-300 dark:text-slate-600 opacity-45 cursor-default'
                    }`}
                >
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                </button>
            )}

            <div className="relative flex-1 min-w-0 overflow-hidden">
                {overlayScrollState.canScrollLeft && (
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 top-0 bottom-0 w-4 z-10 bg-gradient-to-r from-slate-50 dark:from-[#050810] to-transparent"
                    />
                )}
                <div
                    ref={overlayScrollRef}
                    className="flex items-center gap-0.5 min-w-0 overflow-x-auto hide-scrollbar scroll-smooth"
                >
                    {handleHeatmapClick && (
                <button
                    type="button"
                    onClick={handleHeatmapClick}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isHeatmapOn ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle L2 Liquidity Heatmap [H] (250-Level Bookmap)"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isHeatmapOn ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>L2 Heatmap</span>
                </button>
            )}

            {hasIndependentVpvr && (
                <button
                    type="button"
                    onClick={onToggleVPVR}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showVPVR ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Volume Profile Visible Range (VPVR)"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showVPVR ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>VPVR</span>
                </button>
            )}

            {onToggleFootprint && (
                <button
                    type="button"
                    onClick={onToggleFootprint}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showFootprint ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Bid/Ask Footprint Clusters"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showFootprint ? 'bg-amber-400' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>Footprint</span>
                </button>
            )}

            {onToggleCVD && (
                <button
                    type="button"
                    onClick={onToggleCVD}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showCVD ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Cumulative Volume Delta (CVD) Sub-Pane"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showCVD ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>CVD</span>
                </button>
            )}

            {onToggleLastPriceLine && (
                <button
                    type="button"
                    onClick={onToggleLastPriceLine}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showLastPriceLine ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Main Last Traded Price Line"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showLastPriceLine ? 'bg-slate-700 dark:bg-slate-200' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>Last Line</span>
                </button>
            )}

            {onToggleBidAsk && (
                <button
                    type="button"
                    onClick={onToggleBidAsk}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showBidAsk ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Live Best Bid / Best Ask Spread Lines & Corridor"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showBidAsk ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>BBO Lines</span>
                </button>
            )}

            {onToggleMarkPrice && (
                <button
                    type="button"
                    onClick={onToggleMarkPrice}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showMarkPrice ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Futures Mark Price Line & Last–Mark Basis"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showMarkPrice ? 'bg-amber-400' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>Mark</span>
                </button>
            )}

            {onToggleCrosshairDelta && (
                <button
                    type="button"
                    onClick={onToggleCrosshairDelta}
                    className={`shrink-0 whitespace-nowrap px-2 py-1 rounded-lg border text-[10.5px] font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        showCrosshairDelta ? overlayActiveClass : overlayIdleClass
                    }`}
                    title="Toggle Crosshair Hover % Delta HUD (Shift+Click any price to pin an Anchor)"
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            showCrosshairDelta ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <span>Δ% Ruler</span>
                </button>
            )}
                </div>
                {overlayScrollState.canScrollRight && (
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 top-0 bottom-0 w-4 z-10 bg-gradient-to-l from-slate-50 dark:from-[#050810] to-transparent"
                    />
                )}
            </div>

            {overlayScrollState.hasOverflow && (
                <button
                    type="button"
                    onClick={() => scrollOverlayPills('right')}
                    disabled={!overlayScrollState.canScrollRight}
                    aria-label="Scroll overlay options right"
                    title="Scroll right to reveal hidden options"
                    className={`cosmo-subnav-scroll-btn shrink-0 w-6 h-6 ml-0.5 rounded-lg flex items-center justify-center border transition-colors ${
                        overlayScrollState.canScrollRight
                            ? 'bg-white dark:bg-white/[0.08] border-slate-200 dark:border-white/[0.14] text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.16] hover:text-cyan-600 dark:hover:text-cyan-300 hover:border-cyan-500/40 cursor-pointer shadow-sm'
                            : 'bg-transparent border-transparent text-slate-300 dark:text-slate-600 opacity-45 cursor-default'
                    }`}
                >
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
            )}
        </div>
    );

    if (isPhoneMobileUI) {
        return (
            <div className="cosmo-heatmap-subnav flex flex-col gap-1.5 bg-white dark:bg-[#090D16] border-b border-slate-200 dark:border-white/[0.08] px-2 py-1.5">
                {/* Row A: Workspace Presets + Horizontally scrollable single-line overlay toggles */}
                <div className="flex items-center gap-1 min-w-0 overflow-x-auto hide-scrollbar">
                    {workspacePresetBar}
                    {overlayPills}
                </div>

                {/* Row B: 2-Column Pro Suite & ML Indicators (Portal-rendered so never clipped) */}
                <div className="grid grid-cols-2 gap-1">
                    <AdvancedMetricsDropdown
                        settings={advancedMetrics}
                        onSettingsChange={onAdvancedMetricsChange}
                        isPhoneMobileUI
                    />
                    <MLIndicatorsDropdown
                        activeModelId={activeMLModelId}
                        onSelectModel={setActiveMLModelId}
                        symbol={symbol}
                        isPhoneMobileUI
                    />
                </div>

                {/* Row C: Full-width Whale Filter + Presets + Split Chart */}
                <VolumeFilterControl
                    threshold={volumeThreshold}
                    onThresholdChange={setVolumeThreshold}
                    mode={volumeMode}
                    onModeChange={setVolumeMode}
                    isPhoneMobileUI
                    mobileTrailingSlot={
                        onAddChart ? (
                            <button
                                type="button"
                                onClick={onAddChart}
                                disabled={isAddChartDisabled}
                                className="inline-flex items-center gap-1 text-[9.5px] font-mono font-semibold px-1.5 py-[3px] rounded-md border transition-colors bg-white dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                title={
                                    isAddChartDisabled
                                        ? 'Maximum 4 charts active'
                                        : 'Split workspace with an additional chart panel'
                                }
                            >
                                <Plus className="w-2.5 h-2.5 text-slate-500 dark:text-slate-400" />
                                <span>Split</span>
                                <span className="text-[9px] tabular-nums text-slate-500 dark:text-slate-400">
                                    {chartsCount}/4
                                </span>
                            </button>
                        ) : undefined
                    }
                />
            </div>
        );
    }

    return (
        <div className="cosmo-heatmap-subnav flex flex-nowrap items-center justify-between bg-white dark:bg-[#090D16] border-b border-slate-200 dark:border-white/[0.08] px-3 py-1.5 gap-2">
            {/* Left: Smart Workspace Presets Dropdown + Smart Chart Layers Dropdown + OrderFlow Suite + ML Engine */}
            <div className="flex flex-nowrap items-center gap-1.5 min-w-0 flex-1">
                {onApplyWorkspacePreset && (
                    <div className="shrink-0">
                        <WorkspacePresetsDropdown
                            workspacePreset={workspacePreset}
                            onApplyWorkspacePreset={onApplyWorkspacePreset}
                            onOpenQuickStart={onOpenQuickStart}
                        />
                    </div>
                )}

                <div className="shrink-0">
                    <ChartOverlaysDropdown
                        showHeatmap={isHeatmapOn}
                        showVPVR={showVPVR}
                        hasIndependentVpvr={hasIndependentVpvr}
                        showFootprint={showFootprint}
                        showCVD={showCVD}
                        showLastPriceLine={showLastPriceLine}
                        showBidAsk={showBidAsk}
                        showMarkPrice={showMarkPrice}
                        hasMarkPrice={Boolean(onToggleMarkPrice)}
                        showCrosshairDelta={showCrosshairDelta}
                        onToggleHeatmap={handleHeatmapClick}
                        onToggleVPVR={onToggleVPVR}
                        onToggleFootprint={onToggleFootprint}
                        onToggleCVD={onToggleCVD}
                        onToggleLastPriceLine={onToggleLastPriceLine}
                        onToggleBidAsk={onToggleBidAsk}
                        onToggleMarkPrice={onToggleMarkPrice}
                        onToggleCrosshairDelta={onToggleCrosshairDelta}
                        onBatchUpdate={onBatchUpdateChartLayers}
                    />
                </div>

                <div className="shrink-0">
                    <AdvancedMetricsDropdown
                        settings={advancedMetrics}
                        onSettingsChange={onAdvancedMetricsChange}
                    />
                </div>

                <div className="shrink-0">
                    <MLIndicatorsDropdown
                        activeModelId={activeMLModelId}
                        onSelectModel={setActiveMLModelId}
                        symbol={symbol}
                    />
                </div>
            </div>

            {/* Right: Whale Wall Threshold Filter + Docked DOM Panel + Multi-Chart Grid Split */}
            <div className="flex flex-nowrap items-center gap-2 shrink-0">
                <VolumeFilterControl
                    threshold={volumeThreshold}
                    onThresholdChange={setVolumeThreshold}
                    mode={volumeMode}
                    onModeChange={setVolumeMode}
                />

                {onToggleDockedDom && (
                    <button
                        type="button"
                        onClick={onToggleDockedDom}
                        className={`hidden lg:inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2.5 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                            isDockedDomOpen
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/35'
                                : 'bg-white dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        title={
                            isDockedDomOpen
                                ? 'Collapse Docked L2 DOM Side Panel [D]'
                                : 'Expand Docked L2 DOM Side Panel [D] (Click price to snap Manual Trade)'
                        }
                    >
                        {isDockedDomOpen ? (
                            <PanelRightClose className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                            <PanelRightOpen className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>DOM</span>
                    </button>
                )}

                {onAddChart && (
                    <button
                        type="button"
                        onClick={onAddChart}
                        disabled={isAddChartDisabled}
                        className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2.5 py-1.5 rounded-xl border transition-colors bg-white dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                        title={
                            isAddChartDisabled
                                ? 'Maximum 4 charts active'
                                : 'Split workspace with an additional chart panel'
                        }
                    >
                        <Plus className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>Split Chart</span>
                        <span className="text-[10px] font-mono tabular-nums px-1.5 py-[1px] rounded-md bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300">
                            {chartsCount}/4
                        </span>
                    </button>
                )}
            </div>
        </div>
    );
};
