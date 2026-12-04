import React, { useEffect, useState, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Lock, X, Zap } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { OrderFlowRenderSyncPrimitive } from '../OrderFlowRenderSyncPrimitive';
import type { TpoProfileData, TpoProfileMeta } from '@/hooks/useTpoProfile';
import type { TpoDisplayMode, TpoVisualStyle } from '@/hooks/useAdvancedMetricsSettings';
import {
    drawCompositeTpo,
    drawNakedPocRays,
    drawSplitSessionsTpo,
    VisibleTpoRowHit,
} from './tpoCanvasDraw';

export interface TpoBotSyncAction {
    targetPrice: number;
    pocPrice: number;
    vahPrice: number;
    valPrice: number;
    shape: string;
    vaMigration: string;
    levelType: 'poc' | 'vah' | 'val' | 'npoc' | 'single_print' | 'level';
    bias: 'long' | 'short' | 'auto';
}

interface TPOProfileRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: TpoProfileData | null;
    meta?: TpoProfileMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    vpvrVisible?: boolean;
    deltaProfileDockedLeft?: boolean;
    displayMode?: TpoDisplayMode;
    visualStyle?: TpoVisualStyle;
    showValueArea?: boolean;
    showIB?: boolean;
    showNakedPoc?: boolean;
    showSinglePrints?: boolean;
    isProUser?: boolean;
    candlesReadyTick?: number;
    maxWidthPx?: number;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: TpoBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

interface HoveredTpoState {
    row: VisibleTpoRowHit;
    x: number;
    y: number;
    paneW: number;
    paneH: number;
}

export const TPOProfileRenderer: React.FC<TPOProfileRendererProps> = ({
    chart,
    series,
    visible,
    data = null,
    meta = null,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    vpvrVisible = false,
    deltaProfileDockedLeft = false,
    displayMode = 'composite',
    visualStyle = 'bars',
    showValueArea = true,
    showIB = true,
    showNakedPoc = true,
    showSinglePrints = true,
    isProUser = false,
    candlesReadyTick = 0,
    maxWidthPx = 190,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);

    const dataRef = useRef<TpoProfileData | null>(data);
    dataRef.current = data;
    const metaRef = useRef<TpoProfileMeta | null>(meta);
    metaRef.current = meta;
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const vpvrVisibleRef = useRef<boolean>(vpvrVisible);
    vpvrVisibleRef.current = vpvrVisible;
    const dpLeftRef = useRef<boolean>(deltaProfileDockedLeft);
    dpLeftRef.current = deltaProfileDockedLeft;
    const displayModeRef = useRef<TpoDisplayMode>(isProUser ? displayMode : 'composite');
    displayModeRef.current = isProUser ? displayMode : 'composite';
    const visualStyleRef = useRef<TpoVisualStyle>(isProUser ? visualStyle : 'bars');
    visualStyleRef.current = isProUser ? visualStyle : 'bars';
    const showValueAreaRef = useRef<boolean>(showValueArea);
    showValueAreaRef.current = showValueArea;
    const showIBRef = useRef<boolean>(showIB);
    showIBRef.current = showIB;
    const showNakedPocRef = useRef<boolean>(isProUser && showNakedPoc);
    showNakedPocRef.current = isProUser && showNakedPoc;
    const showSinglePrintsRef = useRef<boolean>(isProUser && showSinglePrints);
    showSinglePrintsRef.current = isProUser && showSinglePrints;
    const maxWidthRef = useRef<number>(maxWidthPx);
    maxWidthRef.current = maxWidthPx;
    const formatPriceRef = useRef<((p: number) => string) | undefined>(formatPrice);
    formatPriceRef.current = formatPrice;

    const visibleCacheRef = useRef<{
        rows: VisibleTpoRowHit[];
        paneW: number;
        paneH: number;
    }>({ rows: [], paneW: 0, paneH: 0 });

    const hoveredKeyRef = useRef<string | null>(null);
    const [hoveredRow, setHoveredRow] = useState<HoveredTpoState | null>(null);
    const [selectedRow, setSelectedRow] = useState<HoveredTpoState | null>(null);

    const fmtPx = useCallback((px: number): string => {
        if (!Number.isFinite(px)) return '---';
        if (formatPriceRef.current) return formatPriceRef.current(px);
        const abs = Math.abs(px);
        if (abs > 0 && abs < 0.001) return px.toFixed(8);
        if (abs < 1) return px.toFixed(5);
        if (abs < 10) return px.toFixed(4);
        return px.toFixed(2);
    }, []);

    const paintTpo = useCallback(() => {
        const canvas = canvasRef.current;
        if (!visible || !chart || !series || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const maxDpr = isThermalGuardActive() ? 1.35 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 0;
        const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 0;
        if (cssW <= 0 || cssH <= 0) return;

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const rawTpo = dataRef.current?.tpo || [];
        const sessions = dataRef.current?.sessions || [];
        if (rawTpo.length === 0 && sessions.length === 0) {
            visibleCacheRef.current = { rows: [], paneW: cssW, paneH: cssH };
            return;
        }

        try {
            const timeScale = chart.timeScale();
            const timeWidth = timeScale.width() || Math.max(0, cssW - leftOffsetRef.current);
            const leftOff = leftOffsetRef.current;
            const dark = isDarkRef.current;
            const maxBarW = Math.min(maxWidthRef.current, Math.max(72, timeWidth * 0.24));

            const extraLeftOffset =
                (vpvrVisibleRef.current ? 182 : 0) + (dpLeftRef.current ? 180 : 0);
            const maxAllowedStart = Math.max(leftOff + 4, leftOff + timeWidth - maxBarW - 8);
            const bandXStart = Math.min(maxAllowedStart, leftOff + 6 + extraLeftOffset);

            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff, 0, timeWidth, cssH);
            ctx.clip();

            const drawOpts = {
                ctx,
                series,
                timeScale,
                cssH,
                leftOff,
                timeWidth,
                dark,
                visualStyle: visualStyleRef.current,
                showValueArea: showValueAreaRef.current,
                showIB: showIBRef.current,
                showSinglePrints: showSinglePrintsRef.current,
                hoveredKey: hoveredKeyRef.current,
                fmtPx,
            };

            const curMeta = metaRef.current;
            let hitRows: VisibleTpoRowHit[];
            if (displayModeRef.current === 'sessions' && sessions.length > 0) {
                hitRows = drawSplitSessionsTpo(drawOpts, sessions, bandXStart, maxBarW);
            } else {
                hitRows = drawCompositeTpo(
                    drawOpts,
                    rawTpo,
                    bandXStart,
                    maxBarW,
                    curMeta?.poc_price || 0,
                    curMeta?.vah_price || 0,
                    curMeta?.val_price || 0,
                    curMeta?.ibh_price || 0,
                    curMeta?.ibl_price || 0
                );
            }

            if (showNakedPocRef.current && curMeta?.naked_pocs?.length) {
                drawNakedPocRays(drawOpts, curMeta.naked_pocs);
            }

            visibleCacheRef.current = { rows: hitRows, paneW: cssW, paneH: cssH };
            ctx.restore();
        } catch (err) {
            console.error('Error in TPOProfileRenderer:', err);
        }
    }, [chart, series, visible, fmtPx]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            paintTpo();
        });
    }, [paintTpo]);

    useEffect(() => {
        requestDraw();
    }, [
        data,
        meta,
        visible,
        isDark,
        leftAxisOffset,
        vpvrVisible,
        deltaProfileDockedLeft,
        displayMode,
        visualStyle,
        showValueArea,
        showIB,
        showNakedPoc,
        showSinglePrints,
        isProUser,
        candlesReadyTick,
        maxWidthPx,
        requestDraw,
    ]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const parent = canvas?.parentElement;
        if (!visible || !chart || !series || !canvas || !parent) return;

        const observer = new ResizeObserver(requestDraw);
        observer.observe(parent);

        const timeScale = chart.timeScale();
        timeScale.subscribeVisibleTimeRangeChange(requestDraw);
        timeScale.subscribeVisibleLogicalRangeChange(requestDraw);
        timeScale.subscribeSizeChange(requestDraw);

        let attachedPrimitive: OrderFlowRenderSyncPrimitive | null = null;
        try {
            if (typeof (series as any).attachPrimitive === 'function') {
                attachedPrimitive = new OrderFlowRenderSyncPrimitive(() => {
                    paintTpo();
                }, 'bottom');
                (series as any).attachPrimitive(attachedPrimitive);
            }
        } catch {
            attachedPrimitive = null;
        }

        let interactiveRoot: HTMLElement | null = null;
        try {
            interactiveRoot = (chart as any).chartElement?.() || null;
        } catch {}
        if (!interactiveRoot) {
            interactiveRoot = parent.parentElement?.parentElement || parent.parentElement || null;
        }

        const findRowAtClientPos = (clientX: number, clientY: number): HoveredTpoState | null => {
            const cache = visibleCacheRef.current;
            if (!cache.rows.length || !canvas) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            if (x < 0 || x > cache.paneW || y < 0 || y > cache.paneH) return null;

            let best: VisibleTpoRowHit | null = null;
            let bestDist = Infinity;
            for (let i = 0; i < cache.rows.length; i++) {
                const r = cache.rows[i];
                if (x < r.x1 - 6 || x > r.x2 + 8) continue;
                const dist = Math.abs(r.y - y);
                if (dist <= 9 && dist < bestDist) {
                    bestDist = dist;
                    best = r;
                }
            }
            return best ? { row: best, x, y, paneW: cache.paneW, paneH: cache.paneH } : null;
        };

        let pointerDownPos: { x: number; y: number } | null = null;
        const handlePointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const handlePointerDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) {
                setSelectedRow(null);
                if (hoveredKeyRef.current !== null) {
                    hoveredKeyRef.current = null;
                    setHoveredRow(null);
                }
                requestDraw();
            }
        };
        const handleMouseMove = (e: MouseEvent) => {
            if (e.buttons !== 0) return;
            const hit = findRowAtClientPos(e.clientX, e.clientY);
            if (hit) {
                const nextKey = `${hit.row.price}:${hit.row.sessionLabel || ''}`;
                if (hoveredKeyRef.current !== nextKey) {
                    hoveredKeyRef.current = nextKey;
                    requestDraw();
                }
                setHoveredRow(hit);
            } else if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                setHoveredRow(null);
                requestDraw();
            }
        };
        const handleClick = (e: MouseEvent) => {
            if (pointerDownPos) {
                const dx = e.clientX - pointerDownPos.x;
                const dy = e.clientY - pointerDownPos.y;
                pointerDownPos = null;
                if (Math.hypot(dx, dy) > 5) return;
            }
            const hit = findRowAtClientPos(e.clientX, e.clientY);
            setSelectedRow(hit);
        };
        const handleWheel = () => {
            setSelectedRow(null);
            requestDraw();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedRow(null);
        };
        const handleMouseLeave = () => {
            if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                setHoveredRow(null);
                requestDraw();
            }
        };

        if (interactiveRoot) {
            interactiveRoot.addEventListener('pointerdown', handlePointerDown);
            interactiveRoot.addEventListener('pointermove', handlePointerDrag);
            interactiveRoot.addEventListener('mousemove', handleMouseMove);
            interactiveRoot.addEventListener('click', handleClick);
            interactiveRoot.addEventListener('wheel', handleWheel, { passive: true });
            interactiveRoot.addEventListener('mouseleave', handleMouseLeave);
        }
        window.addEventListener('keydown', handleKeyDown);

        requestDraw();

        return () => {
            observer.disconnect();
            timeScale.unsubscribeVisibleTimeRangeChange(requestDraw);
            timeScale.unsubscribeVisibleLogicalRangeChange(requestDraw);
            timeScale.unsubscribeSizeChange(requestDraw);
            if (attachedPrimitive && typeof (series as any).detachPrimitive === 'function') {
                try {
                    (series as any).detachPrimitive(attachedPrimitive);
                } catch {}
            }
            if (interactiveRoot) {
                interactiveRoot.removeEventListener('pointerdown', handlePointerDown);
                interactiveRoot.removeEventListener('pointermove', handlePointerDrag);
                interactiveRoot.removeEventListener('mousemove', handleMouseMove);
                interactiveRoot.removeEventListener('click', handleClick);
                interactiveRoot.removeEventListener('wheel', handleWheel);
                interactiveRoot.removeEventListener('mouseleave', handleMouseLeave);
            }
            window.removeEventListener('keydown', handleKeyDown);
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };
    }, [visible, chart, series, paintTpo, requestDraw]);

    if (!visible || !chart || !series) return null;

    const rows = data?.tpo || [];
    const sessions = data?.sessions || [];
    const hasRows = rows.length > 0 || sessions.length > 0;
    const pillLeftPx = leftAxisOffset + 8;
    const pillBottomClass = deltaProfileDockedLeft ? 'bottom-10' : 'bottom-2';

    const pocPrice = meta?.poc_price || 0;
    const vahPrice = meta?.vah_price || 0;
    const valPrice = meta?.val_price || 0;
    const shape = meta?.shape || 'D-Balanced';
    const vaMigration = meta?.va_migration || 'Neutral';
    const nakedCount = meta?.naked_pocs?.length || 0;

    const triggerSummaryBotSync = () => {
        if (!onSyncToBot || pocPrice <= 0) return;
        const bias: 'long' | 'short' | 'auto' =
            shape === 'P-Bullish' || vaMigration === 'Higher'
                ? 'long'
                : shape === 'b-Bearish' || vaMigration === 'Lower'
                  ? 'short'
                  : 'auto';
        const targetPrice = bias === 'long' && valPrice > 0 ? valPrice : bias === 'short' && vahPrice > 0 ? vahPrice : pocPrice;
        const levelType = bias === 'long' && valPrice > 0 ? 'val' : bias === 'short' && vahPrice > 0 ? 'vah' : 'poc';
        onSyncToBot({
            targetPrice,
            pocPrice,
            vahPrice,
            valPrice,
            shape,
            vaMigration,
            levelType,
            bias,
        });
    };

    const vaMigColor =
        vaMigration === 'Higher'
            ? 'text-emerald-400 bg-emerald-500/15'
            : vaMigration === 'Lower'
              ? 'text-rose-400 bg-rose-500/15'
              : 'text-slate-400 bg-slate-500/15';

    return (
        <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Compact Institutional TPO Status & Bot Sync Pill */}
            <div
                onClick={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                className={`absolute ${pillBottomClass} z-20 pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-mono shadow-sm max-w-[calc(100%-24px)] ${
                    isDark
                        ? 'bg-slate-950/90 border-indigo-500/30 text-slate-200'
                        : 'bg-white/95 border-indigo-300 text-slate-800'
                }`}
                style={{ left: pillLeftPx }}
            >
                <span className="font-bold text-indigo-400">TPO</span>
                {loading && !hasRows ? (
                    <span className="text-slate-400">Loading…</span>
                ) : error && !hasRows ? (
                    <span className="text-rose-400 max-w-[220px] truncate" title={error}>
                        {error}
                    </span>
                ) : meta && meta.supported === false ? (
                    <span className="text-amber-400 max-w-[240px] truncate" title={meta.reason || ''}>
                        {meta.reason || 'Feed not supported'}
                    </span>
                ) : !hasRows ? (
                    <span className="text-slate-400 max-w-[220px] truncate" title={meta?.reason || ''}>
                        {meta?.reason || 'No TPO data'}
                    </span>
                ) : (
                    <>
                        {pocPrice > 0 && (
                            <span className="text-amber-400 font-bold">POC {fmtPx(pocPrice)}</span>
                        )}
                        {valPrice > 0 && vahPrice > 0 && (
                            <span className="hidden md:inline text-slate-400">
                                VA {fmtPx(valPrice)}–{fmtPx(vahPrice)}
                            </span>
                        )}
                        {meta?.vpoc_price && pocPrice > 0 && Math.abs(meta.vpoc_price - pocPrice) > (meta.tick_size || 0) * 1.5 ? (
                            <span
                                className="hidden lg:inline text-cyan-400"
                                title="Volume Profile POC diverges from Time POC"
                            >
                                VPOC {fmtPx(meta.vpoc_price)}
                            </span>
                        ) : null}
                        <span className="px-1 py-0.2 rounded bg-indigo-500/15 text-indigo-400 text-[9px] font-bold">
                            {shape}
                        </span>
                        {vaMigration !== 'Neutral' && (
                            <span className={`px-1 py-0.2 rounded text-[9px] font-bold ${vaMigColor}`}>
                                VA {vaMigration === 'Higher' ? '↑' : vaMigration === 'Lower' ? '↓' : vaMigration}
                            </span>
                        )}
                        {isProUser && meta?.opening_type && meta.opening_type !== 'Open-Auction' && (
                            <span className="hidden xl:inline px-1 py-0.2 rounded bg-purple-500/15 text-purple-300 text-[9px] font-bold">
                                {meta.opening_type}
                            </span>
                        )}
                        {isProUser && nakedCount > 0 && (
                            <span
                                className="px-1 py-0.2 rounded bg-fuchsia-500/15 text-fuchsia-300 text-[9px] font-bold"
                                title="Untested Virgin/Naked POCs from prior sessions"
                            >
                                {nakedCount} nPOC
                            </span>
                        )}
                        {(meta?.poor_high || meta?.poor_low) && (
                            <span
                                className="px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title="Unfinished auction (2+ TPOs at extreme)"
                            >
                                {meta.poor_high && meta.poor_low ? 'PH·PL' : meta.poor_high ? 'PH' : 'PL'}
                            </span>
                        )}
                        <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-bold uppercase">
                            {meta?.live_ticks_merged
                                ? 'LIVE'
                                : displayMode === 'sessions' && isProUser
                                  ? `${sessions.length}D`
                                  : meta?.interval || 'TPO'}
                        </span>
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title={meta?.entitlement_notice || 'Free tier: Composite Rolling Auto view'}
                            >
                                <Lock className="w-2.5 h-2.5" />
                                FREE
                            </span>
                        )}
                        {onSyncToBot && pocPrice > 0 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    triggerSummaryBotSync();
                                }}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold text-[9px] cursor-pointer transition-colors"
                                title="1-Click sync TPO Value Area / POC to WallHunter Bot (Pro)"
                            >
                                <Zap className="w-2.5 h-2.5" />
                                <span>Bot</span>
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* Hover Tooltip */}
            {hoveredRow && (!selectedRow || selectedRow.row.price !== hoveredRow.row.price) && (
                <div
                    className={`absolute z-30 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-xl whitespace-nowrap pointer-events-none ${
                        isDark
                            ? 'bg-[#070b14]/95 border-indigo-500/45 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(Math.max(leftAxisOffset + 8, hoveredRow.x + 14), Math.max(leftAxisOffset + 8, hoveredRow.paneW - 205)),
                        top: Math.max(8, Math.min(hoveredRow.paneH - 96, hoveredRow.y - 36)),
                    }}
                >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-bold text-indigo-400">
                            {hoveredRow.row.sessionLabel ? `${hoveredRow.row.sessionLabel} · ` : ''}
                            Px {fmtPx(hoveredRow.row.price)}
                        </span>
                        <div className="flex items-center gap-1">
                            {hoveredRow.row.is_poc && (
                                <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[8.5px] font-bold">POC</span>
                            )}
                            {hoveredRow.row.is_single_print && (
                                <span className="px-1 rounded bg-cyan-500/20 text-cyan-300 text-[8.5px] font-bold">SP</span>
                            )}
                            {hoveredRow.row.in_value_area && !hoveredRow.row.is_poc && (
                                <span className="px-1 rounded bg-indigo-500/20 text-indigo-300 text-[8.5px] font-bold">VA</span>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span>TPO: <strong className="text-slate-900 dark:text-white">{hoveredRow.row.count}</strong></span>
                        {hoveredRow.row.pct_of_max !== undefined && (
                            <span className="text-slate-400">{Math.round(hoveredRow.row.pct_of_max * 100)}% of POC</span>
                        )}
                    </div>
                    {hoveredRow.row.letters && (
                        <div className="text-[9px] text-slate-400 mt-0.5 max-w-[180px] truncate">
                            Periods: {hoveredRow.row.letters}
                        </div>
                    )}
                    <div className="text-[8.5px] text-slate-400 mt-0.5">Click bar for Bot Sync / Alert</div>
                </div>
            )}

            {/* Click Popover: WallHunter Sync + Sentinel Price Alert */}
            {selectedRow && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-52 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-indigo-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(Math.max(leftAxisOffset + 8, selectedRow.x + 14), Math.max(leftAxisOffset + 8, selectedRow.paneW - 220)),
                        top: Math.max(8, Math.min(selectedRow.paneH - 130, selectedRow.y - 45)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1 mb-1.5">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1 truncate max-w-[160px]">
                            <Crosshair className="w-3 h-3 shrink-0" />
                            <span>
                                {selectedRow.row.sessionLabel ? `${selectedRow.row.sessionLabel.split(' · ')[0]} · ` : ''}
                                {fmtPx(selectedRow.row.price)}
                            </span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedRow(null)}
                            className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] text-slate-500 dark:text-slate-400 mb-2">
                        <span>
                            TPO: <span className="text-slate-900 dark:text-white font-bold">{selectedRow.row.count}</span>
                        </span>
                        {selectedRow.row.letters && (
                            <span className="truncate max-w-[90px]">{selectedRow.row.letters}</span>
                        )}
                    </div>
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = selectedRow.row;
                                    const bias: 'long' | 'short' | 'auto' =
                                        pocPrice > 0 && r.price < pocPrice
                                            ? 'long'
                                            : pocPrice > 0 && r.price > pocPrice
                                              ? 'short'
                                              : 'auto';
                                    onSyncToBot({
                                        targetPrice: r.price,
                                        pocPrice,
                                        vahPrice,
                                        valPrice,
                                        shape,
                                        vaMigration,
                                        levelType: r.is_poc
                                            ? 'poc'
                                            : r.is_single_print
                                              ? 'single_print'
                                              : bias === 'long'
                                                ? 'val'
                                                : bias === 'short'
                                                  ? 'vah'
                                                  : 'level',
                                        bias,
                                    });
                                    setSelectedRow(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-600 dark:text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Level to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = selectedRow.row;
                                    const tag = r.is_poc
                                        ? 'TPO POC'
                                        : r.is_single_print
                                          ? 'TPO Single Print'
                                          : 'TPO Level';
                                    onCreatePriceAlert(r.price, tag);
                                    setSelectedRow(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer transition-colors"
                            >
                                <Bell className="w-3 h-3" />
                                <span>Set Sentinel Price Alert</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
