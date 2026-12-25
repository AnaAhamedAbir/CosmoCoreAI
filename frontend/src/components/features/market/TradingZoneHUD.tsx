import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, Bell, GripVertical, Lock, RotateCcw, Zap } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import type { TradingZoneCandle, TradingZoneMtfConfluence, TradingZoneResult } from '@/utils/tradingZonePro';
import type { SpikeNewsMarker } from '@/utils/spikeHazardEngine';
import { computeTradingZoneReplayStats } from '@/utils/tradingZonePerformance';
import type { LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';
import type { StopLossClusterMap } from '@/utils/stopLossClusterModel';
import type { FootprintBreakoutVerdict } from '@/utils/footprintBreakoutEngine';
import { TradingZoneLiveForceMeter } from './TradingZoneLiveForceMeter';
import { TradingZoneSlMagnetBar } from './TradingZoneSlMagnetBar';
import { TradingZoneFootprintStrip } from './TradingZoneFootprintStrip';

export interface TradingZoneBotSyncPayload {
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    levelType: 'resistance' | 'support';
    confluenceScore: number;
    stateLabel: string;
}

interface TradingZoneHUDProps {
    chartId?: string;
    symbol?: string;
    interval?: string;
    visible: boolean;
    data: TradingZoneResult | null;
    mtfConfluence: TradingZoneMtfConfluence | null;
    showMtf?: boolean;
    showTargets?: boolean;
    showFakeouts?: boolean;
    showLiveForce?: boolean;
    showPreBreakout?: boolean;
    liveForceSnapshot?: LiveOrderFlowForceSnapshot | null;
    showSlClusters?: boolean;
    slClusterMap?: StopLossClusterMap | null;
    showFootprintConfirm?: boolean;
    footprintVerdict?: FootprintBreakoutVerdict | null;
    showSpikeShield?: boolean;
    showSpikeNewsMarkers?: boolean;
    candlesRef?: React.MutableRefObject<TradingZoneCandle[]>;
    atrMultiplier?: number;
    trendFinderHudActive?: boolean;
    isProUser?: boolean;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    topOffset?: number;
    rightOffset?: number;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onCreatePriceAlert?: (price: number, label: string) => void;
    onSnapPrice?: (price: number, label: string) => void;
    onSyncToBot?: (payload: TradingZoneBotSyncPayload) => void;
    onOpenNewsMarker?: (marker: SpikeNewsMarker) => void;
}

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
};

export const TradingZoneHUD: React.FC<TradingZoneHUDProps> = React.memo(({
    chartId = 'main',
    symbol,
    interval,
    visible,
    data,
    mtfConfluence,
    showMtf = true,
    showTargets = true,
    showFakeouts = true,
    showLiveForce = false,
    showPreBreakout = true,
    liveForceSnapshot = null,
    showSlClusters = false,
    slClusterMap = null,
    showFootprintConfirm = false,
    footprintVerdict = null,
    showSpikeShield = true,
    showSpikeNewsMarkers = true,
    candlesRef,
    atrMultiplier = 0.45,
    trendFinderHudActive = false,
    isProUser = true,
    alertsEnabled,
    isThermalGuard = false,
    isCompactPhone = false,
    topOffset = 8,
    rightOffset = 8,
    formatPrice,
    onToggleAlerts,
    onCreatePriceAlert,
    onSnapPrice,
    onSyncToBot,
    onOpenNewsMarker,
}) => {
    const [collapsed, setCollapsed] = useState(() => isCompactPhone);
    const [showReplayProof, setShowReplayProof] = useState(false);

    const replayStats = useMemo(() => {
        if (!showReplayProof || !candlesRef?.current) return null;
        return computeTradingZoneReplayStats(
            candlesRef.current,
            atrMultiplier,
            data?.spikeHazard?.newsSpikeMarkers
        );
    }, [showReplayProof, candlesRef, atrMultiplier, data?.calculatedAtBar, data?.spikeHazard?.newsSpikeMarkers?.length]);

    // Auto-collapse when switching into mobile portrait mode so the HUD never obscures candles
    useEffect(() => {
        if (isCompactPhone) {
            setCollapsed(true);
        }
    }, [isCompactPhone]);

    const isActive = Boolean(visible && data);
    const hudWidth = isCompactPhone ? (collapsed ? 192 : 206) : 292;
    const defaultTopOffset = isCompactPhone
        ? Math.max(46, topOffset + (trendFinderHudActive ? 54 : 36))
        : Math.max(68, topOffset + 88);
    const defaultRightOffset = isCompactPhone
        ? 6
        : trendFinderHudActive
            ? Math.max(12, rightOffset + 364)
            : Math.max(12, rightOffset + 76);

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_trading_zone_hud_pos_${chartId}_${isCompactPhone ? 'mobile' : 'desk'}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? (isCompactPhone ? 44 : 58) : (isCompactPhone ? 240 : 350),
        maxCapHeight: 480,
        compactMaxCapHeight: 280,
        initialPlacement: 'top-right',
        initialOffset: {
            top: defaultTopOffset,
            right: defaultRightOffset,
        },
        minClampHeight: 36,
    });

    if (!isActive || !data || typeof document === 'undefined') return null;

    const isBreakout = data.state === 'BREAKOUT_CONFIRMED';
    const isBreakdown = data.state === 'BREAKDOWN_CONFIRMED';
    const isCoiling = data.state === 'COILING';
    const isRawTrap = data.state === 'FAKEOUT_BULL_TRAP' || data.state === 'FAKEOUT_BEAR_TRAP';
    const isTrap = showFakeouts && isRawTrap;
    const displayStateLabel = isRawTrap && !showFakeouts ? 'ACTIVE RANGE' : data.stateLabel;
    const hasLivePreview = Boolean(
        data.isConfirmedOnClose &&
        data.livePreviewState &&
        data.livePreviewState !== data.state
    );

    const stateBadgeClass = isBreakout || data.state === 'TESTING_UPPER'
        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35'
        : isBreakdown || data.state === 'TESTING_LOWER'
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
            : isCoiling
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                : isTrap
                    ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/35'
                    : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/35';

    const mtfBadge = showMtf && mtfConfluence
        ? mtfConfluence.alignment === 'ALIGNED_BULL'
            ? { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} BULL`, cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' }
            : mtfConfluence.alignment === 'ALIGNED_BEAR'
                ? { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} BEAR`, cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' }
                : mtfConfluence.alignment === 'HTF_BLOCKED'
                    ? { text: `HTF ${mtfConfluence.timeframe.toUpperCase()} BLOCKED`, cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' }
                    : { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} RANGE`, cls: 'bg-slate-500/15 text-slate-600 dark:text-gray-400 border-slate-500/30' }
        : null;

    const handleBotSync = () => {
        if (!onSyncToBot) return;
        const explicitBull =
            isBreakout || data.state === 'TESTING_UPPER' || data.state === 'FAKEOUT_BEAR_TRAP';
        const explicitBear =
            isBreakdown || data.state === 'TESTING_LOWER' || data.state === 'FAKEOUT_BULL_TRAP';

        let bias: 'long' | 'short' | 'auto';
        if (explicitBull) {
            bias = 'long';
        } else if (explicitBear) {
            bias = 'short';
        } else if (data.biasDirection === 'bullish') {
            bias = 'long';
        } else if (data.biasDirection === 'bearish') {
            bias = 'short';
        } else {
            bias = 'auto';
        }

        const useBreakoutTrigger =
            bias === 'long' || (bias === 'auto' && data.pricePositionPct >= 50);

        onSyncToBot({
            targetPrice: useBreakoutTrigger ? data.breakoutZone.triggerPrice : data.breakdownZone.triggerPrice,
            bias,
            levelType: useBreakoutTrigger ? 'resistance' : 'support',
            confluenceScore: data.confirmationScore,
            stateLabel: data.stateLabel,
        });
    };

    const bullPct = data.biasPct;
    const bearPct = 100 - bullPct;

    // Live Price Position Mini-Gauge geometry (maps -15%..115% -> 4%..96% so breakouts overshoot cleanly)
    const zoneSpan = Math.max(data.activeZone.top - data.activeZone.bottom, 1e-12);
    const valPct = Math.max(0, Math.min(100, ((data.activeZone.val - data.activeZone.bottom) / zoneSpan) * 100));
    const vahPct = Math.max(valPct, Math.min(100, ((data.activeZone.vah - data.activeZone.bottom) / zoneSpan) * 100));
    const pocPct = Math.max(0, Math.min(100, ((data.activeZone.poc - data.activeZone.bottom) / zoneSpan) * 100));
    const clampMap = (pct: number) => 10 + (Math.max(-15, Math.min(115, pct)) / 100) * 80;
    const valTrackLeft = clampMap(valPct);
    const vahTrackRight = clampMap(vahPct);
    const pocTrackX = clampMap(pocPct);
    const priceDotX = Math.max(3, Math.min(97, clampMap(data.pricePositionPct)));

    const isPulsingState = isBreakout || isBreakdown || isCoiling || isTrap;
    const stateDotColor = isBreakout || data.state === 'TESTING_UPPER'
        ? 'bg-emerald-400'
        : isBreakdown || data.state === 'TESTING_LOWER'
            ? 'bg-rose-400'
            : isCoiling
                ? 'bg-amber-400'
                : isTrap
                    ? 'bg-purple-400'
                    : 'bg-indigo-400';

    const scoreBarColor =
        data.confirmationScore >= 75
            ? 'bg-emerald-500'
            : data.confirmationScore >= 58
                ? 'bg-indigo-500'
                : 'bg-amber-500';

    const favorBullLevels =
        isBreakout ||
        data.state === 'TESTING_UPPER' ||
        data.state === 'FAKEOUT_BEAR_TRAP' ||
        (!isBreakdown && data.state !== 'TESTING_LOWER' && data.state !== 'FAKEOUT_BULL_TRAP' && data.biasDirection !== 'bearish');
    const activeInvalidationPrice = favorBullLevels
        ? data.breakoutTargets.invalidation
        : data.breakdownTargets.invalidation;

    const chipSizeClass = isCompactPhone
        ? 'px-1 py-0.5 rounded text-[7px] font-bold border leading-none'
        : 'px-1.5 py-0.5 rounded text-[8px] font-bold border';

    return createPortal(
        <div
            ref={modalContainerRef}
            style={containerStyle}
            className={`fixed ${isCompactPhone ? (collapsed ? 'w-[192px]' : 'w-[206px]') : 'w-[292px]'} max-w-[calc(100vw-10px)] z-[100000] pointer-events-auto select-none rounded-xl border border-slate-200 dark:border-white/10 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar ${
                isThermalGuard ? 'bg-white/95 dark:bg-[#090b10]/95' : 'bg-white/92 dark:bg-[#090b10]/88 backdrop-blur-md'
            } shadow-xl text-slate-800 dark:text-gray-100`}
        >
            {/* Header Bar (Drag handle only so body stays touch-scrollable on mobile/tablet) */}
            <div
                onMouseDown={handleStartDrag}
                onTouchStart={handleStartDrag}
                onDoubleClick={resetPosition}
                style={{ touchAction: 'none' }}
                title="Drag header to move · Double-click to reset position"
                className={`flex items-center justify-between gap-1 ${isCompactPhone ? 'px-1.5 py-1' : 'px-2.5 py-2 sm:py-1.5'} border-b border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] cursor-grab active:cursor-grabbing sticky top-0 z-10 backdrop-blur-md`}
            >
                <div className="flex items-center gap-1 min-w-0 pointer-events-none">
                    <GripVertical className={`${isCompactPhone ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-slate-400 dark:text-gray-500 shrink-0`} />
                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-extrabold tracking-wider uppercase text-slate-700 dark:text-gray-200 truncate`}>
                        {isCompactPhone ? 'Zone' : 'Trading Zone'}
                    </span>
                    {symbol && (
                        <span className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[7px]' : 'text-[8px]'} font-mono font-bold bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-gray-300 shrink-0`}>
                            {symbol.split(':')[0].replace('/USDT', '')}{interval ? `·${interval}` : ''}
                        </span>
                    )}
                    <span className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[7px]' : 'text-[8px]'} font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25 shrink-0`}>
                        Q{data.activeZone.qualityScore}
                    </span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            resetPosition();
                        }}
                        title="Reset HUD position"
                        className={`${isCompactPhone ? 'p-0.5' : 'p-1'} rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer`}
                    >
                        <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleAlerts();
                        }}
                        title={alertsEnabled ? 'Mute Trading Zone Alerts' : 'Enable Sound & Toast Alerts'}
                        className={`${isCompactPhone ? 'px-1 py-0.5 text-[8px]' : 'px-1.5 py-0.5 text-[9px]'} rounded font-bold border transition-colors cursor-pointer ${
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
                        title={collapsed ? 'Expand HUD' : 'Minimize HUD'}
                        className={`${isCompactPhone ? 'px-1 py-0.5 text-[8px]' : 'px-1.5 py-0.5 text-[9px]'} rounded font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer`}
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {collapsed && (
                <div className={`${isCompactPhone ? 'px-1.5 py-1 text-[7.5px]' : 'px-2.5 py-1.5 text-[8.5px]'} flex items-center justify-between gap-1 font-mono bg-slate-50/60 dark:bg-white/[0.02]`}>
                    <div className="flex items-center gap-1 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stateDotColor} ${isPulsingState ? 'animate-pulse' : ''}`} />
                        <span className="font-extrabold truncate text-slate-700 dark:text-gray-200">{displayStateLabel}</span>
                        <span className={`${isCompactPhone ? 'text-[7px]' : 'text-[8px]'} font-bold text-slate-400 shrink-0`}>{data.confirmationScore}%</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">▲{formatPrice(data.breakoutZone.triggerPrice)}</span>
                        <span className="text-rose-600 dark:text-rose-400 font-bold">▼{formatPrice(data.breakdownZone.triggerPrice)}</span>
                    </div>
                </div>
            )}

            {!collapsed && (
                <div className={`${isCompactPhone ? 'p-1.5 gap-1 text-[8.5px]' : 'p-2 gap-1.5 text-[10px]'} flex flex-col`}>
                    {/* Live State + Segmented Confidence Meter Row */}
                    <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                            <span className={`inline-flex items-center gap-1 ${isCompactPhone ? 'px-1 py-0.5 text-[7.5px]' : 'px-1.5 py-0.5 text-[9px]'} rounded font-extrabold border truncate ${stateBadgeClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stateDotColor} ${isPulsingState ? 'animate-pulse' : ''}`} />
                                <span className="truncate">{displayStateLabel}</span>
                            </span>
                            {hasLivePreview && (
                                <span
                                    title={`Forming candle preview: ${data.livePreviewState?.replace(/_/g, ' ')} (waiting for candle close)`}
                                    className={`px-1 py-0.5 rounded ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} font-mono font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 shrink-0`}
                                >
                                    LIVE
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <div className={`${isCompactPhone ? 'w-8 h-1' : 'w-12 h-1.5'} rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden`}>
                                <div
                                    className={`h-full rounded-full transition-all duration-300 ${scoreBarColor}`}
                                    style={{ width: `${Math.max(8, Math.min(100, data.confirmationScore))}%` }}
                                />
                            </div>
                            <span className={`font-mono font-extrabold ${isCompactPhone ? 'text-[8px]' : 'text-[9.5px]'} text-slate-700 dark:text-gray-200`}>
                                {data.confirmationScore}%
                            </span>
                        </div>
                    </div>

                    {/* Live Price Position Mini-Gauge ([BKD] ── [VAL ══ ◆POC ══ VAH] ── [BRK]) */}
                    <div className={`bg-slate-100/75 dark:bg-white/[0.035] border border-slate-200/60 dark:border-white/5 rounded-md ${isCompactPhone ? 'px-1.5 py-1 gap-0.5' : 'px-2 py-1.5 gap-1'} flex flex-col`}>
                        <div className={`flex items-center justify-between ${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} font-mono font-bold uppercase tracking-wider`}>
                            <span className="text-rose-500/90 dark:text-rose-400/90">BKD</span>
                            <span className="text-slate-500 dark:text-gray-400">
                                POS <span className="text-slate-700 dark:text-gray-200">{Math.round(data.pricePositionPct)}%</span> · VA
                            </span>
                            <span className="text-emerald-600/90 dark:text-emerald-400/90">BRK</span>
                        </div>
                        <div className={`relative ${isCompactPhone ? 'h-2' : 'h-2.5'} flex items-center`}>
                            {/* Base track */}
                            <div className="w-full h-1 rounded-full bg-slate-200 dark:bg-white/10" />
                            {/* Zone [0%..100%] core range */}
                            <div
                                className="absolute h-1 rounded-full bg-indigo-500/25 dark:bg-indigo-400/25"
                                style={{ left: '10%', width: '80%' }}
                            />
                            {/* Value Area [VAL..VAH] segment */}
                            <div
                                className="absolute h-1.5 rounded-full bg-indigo-500/55 dark:bg-indigo-400/55"
                                style={{
                                    left: `${valTrackLeft}%`,
                                    width: `${Math.max(3, vahTrackRight - valTrackLeft)}%`,
                                }}
                            />
                            {/* Golden POC tick */}
                            <div
                                className="absolute w-0.5 h-2.5 rounded-full bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.8)]"
                                style={{ left: `${pocTrackX}%`, transform: 'translateX(-50%)' }}
                                title={`POC: ${formatPrice(data.activeZone.poc)}`}
                            />
                            {/* Live Price Marker Dot */}
                            <div
                                className={`absolute w-2.5 h-2.5 rounded-full border border-white dark:border-[#090b10] shadow-md transition-all duration-300 ${
                                    data.pricePositionPct > 100
                                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                                        : data.pricePositionPct < 0
                                            ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]'
                                            : isCoiling
                                                ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                                                : 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.8)]'
                                }`}
                                style={{ left: `${priceDotX}%`, transform: 'translateX(-50%)' }}
                                title={`Live Price: ${formatPrice(data.currentPrice)}`}
                            />
                        </div>
                    </div>

                    {/* 3-Column Quant Telemetry */}
                    <div className={`grid grid-cols-3 gap-1 font-mono bg-slate-100/80 dark:bg-white/[0.04] ${isCompactPhone ? 'px-1.5 py-0.5 text-[7.5px]' : 'px-2 py-1 text-[9px]'} rounded-md`}>
                        <div>
                            <div className={`text-slate-400 ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} uppercase`}>Range</div>
                            <div className="font-bold text-slate-700 dark:text-gray-200">
                                {data.activeZone.widthPct.toFixed(isCompactPhone ? 1 : 2)}%
                                <span className={`${isCompactPhone ? 'text-[6.5px]' : 'text-[8px]'} font-normal text-slate-400 ml-0.5`}>({data.activeZone.durationBars}b)</span>
                            </div>
                        </div>
                        <div>
                            <div className={`text-slate-400 ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} uppercase`}>Squeeze</div>
                            <div className={`font-bold ${data.isSqueezing ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-gray-200'}`}>
                                {data.squeezeScore}%{data.isSqueezing ? ' ⚡' : ''}
                            </div>
                        </div>
                        <div>
                            <div className={`text-slate-400 ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'} uppercase`}>Vol / ER</div>
                            <div className="font-bold text-slate-700 dark:text-gray-200">
                                {data.volumeRatio.toFixed(1)}x
                                <span className={`${isCompactPhone ? 'text-[6.5px]' : 'text-[8px]'} font-normal text-slate-400 ml-0.5`}>{Math.round(data.efficiencyRatio * 100)}%</span>
                            </div>
                        </div>
                    </div>

                    {/* Directional Breakout Pressure Bar */}
                    <div className="flex flex-col gap-0.5">
                        <div className={`flex items-center justify-between ${isCompactPhone ? 'text-[7.2px]' : 'text-[8.5px]'} font-bold`}>
                            <span className="text-emerald-600 dark:text-emerald-400">BULL {bullPct}%</span>
                            <span className={`text-slate-400 uppercase tracking-wider ${isCompactPhone ? 'text-[6.5px]' : 'text-[7.5px]'}`}>{isCompactPhone ? 'Bias' : 'Breakout Bias'}</span>
                            <span className="text-rose-600 dark:text-rose-400">BEAR {bearPct}%</span>
                        </div>
                        <div className={`w-full ${isCompactPhone ? 'h-1' : 'h-1.5'} rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10`}>
                            <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${bullPct}%` }}
                            />
                            <div
                                className="h-full bg-rose-500 transition-all duration-300"
                                style={{ width: `${bearPct}%` }}
                            />
                        </div>
                    </div>

                    {/* Real-Time Limit + Aggressive Order-Flow Dominance Power Meter */}
                    {isProUser && showLiveForce && (
                        <TradingZoneLiveForceMeter
                            snapshot={liveForceSnapshot}
                            isProUser={isProUser}
                            isThermalGuard={isThermalGuard}
                            showPreBreakout={showPreBreakout}
                            isCompactPhone={isCompactPhone}
                        />
                    )}

                    {/* Real-Time Estimated Stop-Loss Cluster Magnet Bar & Recent Sweeps */}
                    {isProUser && showSlClusters && (
                        <TradingZoneSlMagnetBar
                            slClusterMap={slClusterMap}
                            isProUser={isProUser}
                            isCompactPhone={isCompactPhone}
                            formatPrice={formatPrice}
                            onSnapPrice={onSnapPrice}
                        />
                    )}

                    {/* Real-Time 3-Bar Footprint X-Ray Breakout Confirmation Strip */}
                    {isProUser && showFootprintConfirm && (
                        <TradingZoneFootprintStrip
                            verdict={footprintVerdict}
                            isProUser={isProUser}
                            isCompactPhone={isCompactPhone}
                            formatPrice={formatPrice}
                            onSnapPrice={onSnapPrice}
                        />
                    )}

                    {/* Spike Hazard Shield & Exness-Style News Attribution Strip */}
                    {isProUser && data.spikeHazard && data.spikeHazard.active && (showSpikeShield || (showSpikeNewsMarkers && data.spikeHazard.newsSpikeMarkers.length > 0)) && (
                        <div
                            className={`flex flex-col gap-1 rounded-lg border ${isCompactPhone ? 'p-1 text-[7.5px]' : 'p-1.5 text-[8.5px]'} ${
                                showSpikeShield && data.spikeHazard.hazardLevel === 'NO_TRADE'
                                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-200'
                                    : showSpikeShield && data.spikeHazard.hazardLevel === 'CAUTION'
                                        ? 'bg-amber-500/12 border-amber-500/35 text-amber-700 dark:text-amber-200'
                                        : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                            }`}
                        >
                            {showSpikeShield && (
                                <>
                                    <div className="flex items-center justify-between gap-1 font-bold">
                                        <span className="truncate">{data.spikeHazard.headline}</span>
                                        <span className="font-mono shrink-0">{data.spikeHazard.hazardScore}%</span>
                                    </div>
                                    {data.spikeHazard.reasons.length > 0 && (
                                        <div className="text-[7.5px] opacity-90 leading-tight truncate" title={data.spikeHazard.reasons.join(' · ')}>
                                            {data.spikeHazard.reasons[0]}
                                        </div>
                                    )}
                                    {data.spikeHazard.upcomingMacro && (
                                        <div className="text-[7.5px] font-semibold text-purple-600 dark:text-purple-300 truncate">
                                            📅 {data.spikeHazard.upcomingMacro.title} ({data.spikeHazard.upcomingMacro.minutesAway >= 0 ? `in ${Math.round(data.spikeHazard.upcomingMacro.minutesAway)}m` : `${Math.round(data.spikeHazard.upcomingMacro.minutesAway)}m ago`})
                                        </div>
                                    )}
                                </>
                            )}
                            {showSpikeNewsMarkers && data.spikeHazard.newsSpikeMarkers.length > 0 && (() => {
                                const latestMk = data.spikeHazard!.newsSpikeMarkers[data.spikeHazard!.newsSpikeMarkers.length - 1];
                                const sentLow = String(latestMk.sentiment || 'Neutral').toLowerCase();
                                const sentTag = sentLow.includes('pos') ? '🟢+' : sentLow.includes('neg') ? '🔴-' : '⚪';
                                return (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenNewsMarker?.(latestMk);
                                        }}
                                        className={`w-full text-left flex flex-col gap-0.5 text-[7.5px] text-sky-700 dark:text-sky-300 rounded hover:bg-sky-500/15 px-1 py-0.5 transition-colors cursor-pointer ${showSpikeShield ? 'border-t border-current/15 pt-1' : ''}`}
                                        title={`Click to read details · ${latestMk.source} · ${latestMk.sentiment} · ${latestMk.reactionLabel}: ${latestMk.title}`}
                                    >
                                        <div className="flex items-center justify-between gap-1 font-bold">
                                            <span className="truncate">
                                                {sentTag} {latestMk.reactionLabel} ({latestMk.movePct >= 0 ? '+' : ''}{latestMk.movePct}%)
                                            </span>
                                            <span className="font-mono opacity-90 shrink-0 underline decoration-dotted">
                                                {data.spikeHazard!.newsSpikeMarkers.length} · Read ›
                                            </span>
                                        </div>
                                        <div className="truncate opacity-90">
                                            {latestMk.title}
                                        </div>
                                    </button>
                                );
                            })()}
                        </div>
                    )}

                    {/* Key Zone & Trigger Levels with R:R & SL (click any row to snap price into Manual Trade) */}
                    <div className={`flex flex-col gap-0.5 font-mono ${isCompactPhone ? 'text-[8px] p-1' : 'text-[9px] p-1.5'} bg-slate-50 dark:bg-white/[0.025] border border-slate-200/70 dark:border-white/10 rounded-lg`}>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.breakoutZone.triggerPrice, 'Breakout Trigger');
                            }}
                            title={`Click to snap Breakout Trigger · TP1 ${formatPrice(data.breakoutTargets.tp1)} (${data.breakoutTargets.rrTp1.toFixed(1)}R) · TP2 ${formatPrice(data.breakoutTargets.tp2)} (${data.breakoutTargets.rrTp2.toFixed(1)}R)`}
                            className="flex items-center justify-between w-full px-1 py-0.5 rounded hover:bg-emerald-500/10 transition-colors cursor-pointer text-left gap-1"
                        >
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">{isCompactPhone ? '▲ BRK' : '▲ Breakout'}</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">
                                {formatPrice(data.breakoutZone.triggerPrice)}
                                {showTargets && (
                                    <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} text-emerald-600/80 dark:text-emerald-400/80 ml-1`}>
                                        {data.breakoutTargets.rrTp1.toFixed(1)}R
                                    </span>
                                )}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.activeZone.poc, 'Trading Zone POC');
                            }}
                            title="Click to snap Zone POC price to Manual Trade"
                            className="flex items-center justify-between w-full px-1 py-0.5 border-y border-slate-200/60 dark:border-white/5 hover:bg-amber-500/10 transition-colors cursor-pointer text-left gap-1"
                        >
                            <span className="text-amber-600 dark:text-amber-400 font-bold shrink-0">{isCompactPhone ? '◆ POC' : '◆ Zone POC'}</span>
                            <span className="text-slate-700 dark:text-gray-200 truncate">
                                {formatPrice(data.activeZone.poc)}
                                <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[8px]'} text-slate-400 ml-1`}>
                                    ({data.activeZone.upperTouches}↑/{data.activeZone.lowerTouches}↓)
                                </span>
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.breakdownZone.triggerPrice, 'Breakdown Trigger');
                            }}
                            title={`Click to snap Breakdown Trigger · TP1 ${formatPrice(data.breakdownTargets.tp1)} (${data.breakdownTargets.rrTp1.toFixed(1)}R) · TP2 ${formatPrice(data.breakdownTargets.tp2)} (${data.breakdownTargets.rrTp2.toFixed(1)}R)`}
                            className="flex items-center justify-between w-full px-1 py-0.5 rounded hover:bg-rose-500/10 transition-colors cursor-pointer text-left gap-1"
                        >
                            <span className="text-rose-600 dark:text-rose-400 font-bold shrink-0">{isCompactPhone ? '▼ BKD' : '▼ Breakdown'}</span>
                            <span className="font-bold text-rose-700 dark:text-rose-300 truncate">
                                {formatPrice(data.breakdownZone.triggerPrice)}
                                {showTargets && (
                                    <span className={`${isCompactPhone ? 'text-[6.8px]' : 'text-[7.5px]'} text-rose-600/80 dark:text-rose-400/80 ml-1`}>
                                        {data.breakdownTargets.rrTp1.toFixed(1)}R
                                    </span>
                                )}
                            </span>
                        </button>
                        <div className={`flex items-center justify-between px-1 pt-1 mt-0.5 border-t border-slate-200/60 dark:border-white/5 ${isCompactPhone ? 'text-[7px]' : 'text-[8px]'} text-slate-500 dark:text-gray-400`}>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onSnapPrice?.(activeInvalidationPrice, 'Zone Invalidation (SL)');
                                }}
                                title="Click to snap Zone Invalidation (SL) price"
                                className="hover:text-amber-500 transition-colors cursor-pointer"
                            >
                                SL <span className="font-bold text-slate-700 dark:text-gray-200">{formatPrice(activeInvalidationPrice)}</span>
                            </button>
                            {showTargets && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const tp1 = favorBullLevels ? data.breakoutTargets.tp1 : data.breakdownTargets.tp1;
                                        onSnapPrice?.(tp1, favorBullLevels ? 'Breakout TP1' : 'Breakdown TP1');
                                    }}
                                    title="Click to snap Projected TP1 price"
                                    className="hover:text-indigo-400 transition-colors cursor-pointer"
                                >
                                    TP1 <span className={`font-bold ${favorBullLevels ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                        {formatPrice(favorBullLevels ? data.breakoutTargets.tp1 : data.breakdownTargets.tp1)}
                                    </span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* MTF, L2 Wall, & Opportunistic Order-Flow / Liquidation Chips */}
                    {(mtfBadge || data.l2Confluence.active || data.orderFlowFusion?.active) && (
                        <div className={`flex flex-wrap items-center ${isCompactPhone ? 'gap-0.5' : 'gap-1'}`}>
                            {mtfBadge && (
                                <span className={`${chipSizeClass} ${mtfBadge.cls}`}>
                                    {mtfBadge.text}
                                </span>
                            )}
                            {data.l2Confluence.active && (
                                <span
                                    className={`${chipSizeClass} ${
                                        data.l2Confluence.biasLabel === 'BULLISH_WALLS'
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                            : data.l2Confluence.biasLabel === 'BEARISH_WALLS'
                                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    L2 {formatCompactUsd(data.l2Confluence.bidWallUsd)}B / {formatCompactUsd(data.l2Confluence.askWallUsd)}A
                                </span>
                            )}
                            {data.orderFlowFusion?.cvdActive && (
                                <span
                                    className={`${chipSizeClass} ${
                                        data.orderFlowFusion.cvdStatus === 'ORGANIC_BULL'
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                            : data.orderFlowFusion.cvdStatus === 'ORGANIC_BEAR'
                                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                : data.orderFlowFusion.cvdStatus === 'BEAR_DIVERGENCE' || data.orderFlowFusion.cvdStatus === 'BULL_DIVERGENCE'
                                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                                                    : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    {data.orderFlowFusion.cvdLabel}
                                </span>
                            )}
                            {data.orderFlowFusion?.liqActive && (
                                <span
                                    className={`${chipSizeClass} ${
                                        data.orderFlowFusion.liqFlag === 'LIQ_SWEEP_TRAP_RISK'
                                            ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                            : data.orderFlowFusion.liqFlag === 'SHORT_LIQ_MAGNET'
                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                                : data.orderFlowFusion.liqFlag === 'LONG_LIQ_MAGNET'
                                                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                    : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    {data.orderFlowFusion.liqLabel}
                                </span>
                            )}
                            {data.orderFlowFusion?.liveForceActive && data.orderFlowFusion.liveForceLabel && (
                                <span
                                    className={`${chipSizeClass} ${
                                        data.orderFlowFusion.liveForceLabel.includes('TRAP') || data.orderFlowFusion.liveForceLabel.includes('FIGHT')
                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                            : (data.orderFlowFusion.liveForceScoreAdj ?? 0) > 0
                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                                : (data.orderFlowFusion.liveForceScoreAdj ?? 0) < 0
                                                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                    : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    {data.orderFlowFusion.liveForceLabel}
                                </span>
                            )}
                            {data.orderFlowFusion?.latestSlSweepLabel && (
                                <span
                                    className={`${chipSizeClass} ${
                                        data.orderFlowFusion.latestSlSweepLabel.includes('TRAP') ||
                                        data.orderFlowFusion.latestSlSweepLabel.includes('STOP-HUNT')
                                            ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                            : data.orderFlowFusion.latestSlSweepLabel.includes('SQUEEZE') ||
                                                data.orderFlowFusion.latestSlSweepLabel.includes('FUEL')
                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                    }`}
                                >
                                    {data.orderFlowFusion.latestSlSweepLabel}
                                </span>
                            )}
                            {data.orderFlowFusion?.fpActive &&
                                data.orderFlowFusion.fpLabel &&
                                data.orderFlowFusion.fpVerdict &&
                                data.orderFlowFusion.fpVerdict !== 'FP_NEUTRAL' && (
                                    <span
                                        className={`${chipSizeClass} ${
                                            data.orderFlowFusion.fpVerdict === 'FP_TRAP_BULL' ||
                                            data.orderFlowFusion.fpVerdict === 'FP_TRAP_BEAR'
                                                ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                                : data.orderFlowFusion.fpVerdict === 'FP_VERIFIED_BULL'
                                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                                    : data.orderFlowFusion.fpVerdict === 'FP_VERIFIED_BEAR'
                                                        ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                                        }`}
                                    >
                                        {data.orderFlowFusion.fpLabel}
                                    </span>
                                )}
                        </div>
                    )}

                    {/* Collapsible Historical Signal Replay & Spike Shield Proof */}
                    {showReplayProof && replayStats && (
                        <div className={`rounded-lg border border-indigo-500/30 bg-indigo-500/[0.06] ${isCompactPhone ? 'p-1.5 text-[7.5px]' : 'p-2 text-[8.5px]'} space-y-1.5`}>
                            <div className="flex items-center justify-between font-bold text-indigo-600 dark:text-indigo-300">
                                <span>📊 Signal Replay ({replayStats.barsEvaluated} bars)</span>
                                <span className="font-mono">{replayStats.totalSignals} setups</span>
                            </div>
                            <div className={`grid ${isCompactPhone ? 'grid-cols-2' : 'grid-cols-4'} gap-1 font-mono text-center bg-white/60 dark:bg-black/25 rounded p-1`}>
                                <div>
                                    <div className="text-[6.5px] text-slate-400 uppercase">Win%</div>
                                    <div className={`font-bold ${replayStats.winRatePct >= 50 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                        {replayStats.winRatePct}%
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[6.5px] text-slate-400 uppercase">Net R</div>
                                    <div className={`font-bold ${replayStats.netR >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                        {replayStats.netR >= 0 ? '+' : ''}{replayStats.netR}R
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[6.5px] text-slate-400 uppercase">PF</div>
                                    <div className="font-bold text-slate-700 dark:text-slate-200">{replayStats.profitFactor.toFixed(2)}</div>
                                </div>
                                <div>
                                    <div className="text-[6.5px] text-slate-400 uppercase">MaxDD</div>
                                    <div className="font-bold text-rose-600 dark:text-rose-400">-{replayStats.maxDrawdownR}R</div>
                                </div>
                            </div>
                            {replayStats.equityCurve.length >= 2 && (() => {
                                const pts = replayStats.equityCurve;
                                const minV = Math.min(...pts, 0);
                                const maxV = Math.max(...pts, 1);
                                const span = Math.max(0.5, maxV - minV);
                                const w = 220;
                                const h = 28;
                                const poly = pts
                                    .map((v, idx) => {
                                        const x = (idx / Math.max(1, pts.length - 1)) * w;
                                        const y = h - ((v - minV) / span) * (h - 4) - 2;
                                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                                    })
                                    .join(' ');
                                const isPositive = pts[pts.length - 1] >= 0;
                                return (
                                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-7 overflow-visible">
                                        <polyline
                                            fill="none"
                                            stroke={isPositive ? '#10b981' : '#f43f5e'}
                                            strokeWidth="1.8"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            points={poly}
                                        />
                                    </svg>
                                );
                            })()}
                            <div className="flex items-center justify-between text-[7.5px] text-slate-600 dark:text-slate-300 border-t border-indigo-500/20 pt-1">
                                <span>🛡️ Vetoed {replayStats.spikeVetoCount} shocks (saved {replayStats.spikeVetoSavedLosses} SL)</span>
                                <span>📰 {replayStats.newsCatalystCount} news</span>
                            </div>
                        </div>
                    )}

                    {/* Action Buttons: One-Click Alerts, Replay Proof & Bot Sync */}
                    <div className={`grid ${isCompactPhone ? 'grid-cols-2' : 'grid-cols-4'} gap-1 pt-0.5`}>
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCreatePriceAlert(data.breakoutZone.triggerPrice, 'Trading Zone Breakout');
                                }}
                                className={`flex items-center justify-center gap-0.5 ${isCompactPhone ? 'px-1 py-0.5 text-[7.2px]' : 'px-1 py-1 text-[8px]'} rounded-md font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer`}
                            >
                                <Bell className="w-2.5 h-2.5 shrink-0" />
                                BRK
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCreatePriceAlert(data.breakdownZone.triggerPrice, 'Trading Zone Breakdown');
                                }}
                                className={`flex items-center justify-center gap-0.5 ${isCompactPhone ? 'px-1 py-0.5 text-[7.2px]' : 'px-1 py-1 text-[8px]'} rounded-md font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-colors cursor-pointer`}
                            >
                                <Bell className="w-2.5 h-2.5 shrink-0" />
                                BKD
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowReplayProof((v) => !v);
                            }}
                            title="Toggle historical Signal Replay Win Rate, Net R, Equity Curve & Spike Shield saved count"
                            className={`flex items-center justify-center gap-0.5 ${isCompactPhone ? 'px-1 py-0.5 text-[7.2px]' : 'px-1 py-1 text-[8px]'} rounded-md font-bold border transition-colors cursor-pointer ${
                                showReplayProof
                                    ? 'bg-indigo-500/25 text-indigo-700 dark:text-indigo-200 border-indigo-400/50'
                                    : 'bg-slate-200/70 dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/10 hover:bg-indigo-500/15'
                            }`}
                        >
                            <BarChart3 className="w-2.5 h-2.5 shrink-0" />
                            Proof
                        </button>
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleBotSync();
                                }}
                                title={isProUser ? 'Sync Breakout/Breakdown trigger to WallHunter Bot' : 'Pro plan required for Bot Sync'}
                                className={`flex items-center justify-center gap-0.5 ${isCompactPhone ? 'px-1 py-0.5 text-[7.2px]' : 'px-1 py-1 text-[8px]'} rounded-md font-bold shadow-sm transition-colors cursor-pointer ${
                                    isProUser
                                        ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                        : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-300 hover:bg-slate-300 dark:hover:bg-white/15'
                                }`}
                            >
                                {isProUser ? <Zap className="w-2.5 h-2.5 shrink-0" /> : <Lock className="w-2.5 h-2.5 shrink-0" />}
                                Sync
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>,
        document.body
    );
});
