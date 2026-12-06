import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Layers, Lock, X, Zap } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { SRLevel, WickSRResult } from '@/utils/indicators';
import type { SmartSRMeta } from '@/hooks/useSmartSR';
import { OrderFlowRenderSyncPrimitive } from './OrderFlowRenderSyncPrimitive';
import { drawSmartSRZones, SmartSRHitTarget } from './smartSrCanvasDraw';

export interface WickSrBotSyncAction {
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    levelType: 'resistance' | 'support';
    polarityFlipped: boolean;
    timeframe: string;
    lookback: number;
    minTouches: number;
    atrPeriod: number;
    atrMultiplier: number;
    confluenceScore: number;
    enableOibConfluence: boolean;
}

interface WickSRRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: WickSRResult | null;
    meta?: SmartSRMeta | null;
    loading?: boolean;
    error?: string | null;
    showZones: boolean;
    showLabels: boolean;
    showFlipped?: boolean;
    showHud?: boolean;
    visible: boolean;
    isProUser?: boolean;
    leftAxisOffset?: number;
    currentPrice?: number;
    timeframe?: string;
    lookback?: number;
    minTouches?: number;
    atrPeriod?: number;
    atrMultiplier?: number;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: WickSrBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

interface InteractiveSRHit {
    target: SmartSRHitTarget;
    x: number;
    y: number;
}

export const WickSRRenderer: React.FC<WickSRRendererProps> = ({
    chart,
    series,
    data,
    meta = null,
    loading = false,
    error = null,
    showZones,
    showLabels,
    showFlipped = true,
    showHud = true,
    visible,
    isProUser = false,
    leftAxisOffset = 0,
    currentPrice = 0,
    timeframe = '15m',
    lookback = 300,
    minTouches = 3,
    atrPeriod = 14,
    atrMultiplier = 0.5,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);

    const levelsRef = useRef<SRLevel[]>(data?.levels || []);
    levelsRef.current = data?.levels || [];
    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;
    const showZonesRef = useRef(showZones);
    showZonesRef.current = showZones;
    const showLabelsRef = useRef(showLabels);
    showLabelsRef.current = showLabels;
    const showFlippedRef = useRef(showFlipped);
    showFlippedRef.current = showFlipped;
    const leftOffsetRef = useRef(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const formatPriceRef = useRef(formatPrice);
    formatPriceRef.current = formatPrice;

    const hitTargetsRef = useRef<SmartSRHitTarget[]>([]);
    const hoveredKeyRef = useRef<string | null>(null);
    const [hoveredHit, setHoveredHit] = useState<InteractiveSRHit | null>(null);
    const [selectedHit, setSelectedHit] = useState<InteractiveSRHit | null>(null);

    const fmtPx = useCallback((px: number): string => {
        if (!Number.isFinite(px)) return '---';
        if (formatPriceRef.current) return formatPriceRef.current(px);
        const abs = Math.abs(px);
        if (abs > 0 && abs < 0.001) return px.toFixed(8);
        if (abs < 1) return px.toFixed(5);
        if (abs < 10) return px.toFixed(4);
        return px.toFixed(2);
    }, []);

    const paintZones = useCallback(() => {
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

        hitTargetsRef.current = drawSmartSRZones(ctx, series, levelsRef.current, cssW, cssH, {
            isDark: isDarkRef.current,
            showZones: showZonesRef.current,
            showLabels: showLabelsRef.current,
            showFlipped: showFlippedRef.current,
            leftAxisOffset: leftOffsetRef.current,
            hoveredKey: hoveredKeyRef.current,
            formatPrice: fmtPx,
        });
    }, [visible, chart, series, fmtPx]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            paintZones();
        });
    }, [paintZones]);

    useEffect(() => {
        requestDraw();
    }, [data, showZones, showLabels, showFlipped, isDark, leftAxisOffset, requestDraw]);

    useEffect(() => {
        if (!visible || !chart || !series) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const timeScale = chart.timeScale();
        timeScale.subscribeVisibleTimeRangeChange(requestDraw);
        timeScale.subscribeVisibleLogicalRangeChange(requestDraw);
        timeScale.subscribeSizeChange(requestDraw);

        let attachedPrimitive: OrderFlowRenderSyncPrimitive | null = null;
        if (typeof (series as any).attachPrimitive === 'function') {
            attachedPrimitive = new OrderFlowRenderSyncPrimitive(requestDraw);
            try {
                (series as any).attachPrimitive(attachedPrimitive);
            } catch {
                attachedPrimitive = null;
            }
        }

        const observer = new ResizeObserver(requestDraw);
        if (canvas.parentElement) observer.observe(canvas.parentElement);

        const interactiveRoot = canvas.parentElement?.parentElement || canvas.parentElement;
        let pointerDownPos: { x: number; y: number } | null = null;

        const findTargetAtClientPos = (clientX: number, clientY: number): InteractiveSRHit | null => {
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            if (x < leftOffsetRef.current || x > rect.width || y < 0 || y > rect.height) return null;

            let best: SmartSRHitTarget | null = null;
            let bestDist = Infinity;
            for (const t of hitTargetsRef.current) {
                if (y >= t.bandTopY - 4 && y <= t.bandBottomY + 4) {
                    const dist = Math.abs(y - t.y);
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = t;
                    }
                }
            }
            if (!best) return null;
            return { target: best, x, y };
        };

        const handlePointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const handlePointerDrag = () => {
            requestDraw();
        };
        const handleMouseMove = (e: MouseEvent) => {
            const hit = findTargetAtClientPos(e.clientX, e.clientY);
            if (hit) {
                if (hoveredKeyRef.current !== hit.target.key) {
                    hoveredKeyRef.current = hit.target.key;
                    requestDraw();
                }
                setHoveredHit(hit);
            } else if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                setHoveredHit(null);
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
            const hit = findTargetAtClientPos(e.clientX, e.clientY);
            setSelectedHit(hit);
        };
        const handleWheel = () => {
            setSelectedHit(null);
            requestDraw();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedHit(null);
        };
        const handleMouseLeave = () => {
            if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                setHoveredHit(null);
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
    }, [visible, chart, series, paintZones, requestDraw]);

    if (!visible || !chart || !series) return null;

    const levels = data?.levels || [];
    const livePx = currentPrice > 0 ? currentPrice : meta?.current_price || 0;
    const nearestRes =
        livePx > 0
            ? levels
                  .filter((l) => l.price > livePx)
                  .sort((a, b) => a.price - b.price)[0] || null
            : null;
    const nearestSup =
        livePx > 0
            ? levels
                  .filter((l) => l.price < livePx)
                  .sort((a, b) => b.price - a.price)[0] || null
            : null;

    const resDistPct = nearestRes && livePx > 0 ? ((nearestRes.price - livePx) / livePx) * 100 : null;
    const supDistPct = nearestSup && livePx > 0 ? ((livePx - nearestSup.price) / livePx) * 100 : null;
    const rrRatio =
        resDistPct && supDistPct && supDistPct > 0 ? (resDistPct / supDistPct).toFixed(2) : null;

    const flippedCount = levels.filter((l) => l.polarityFlipped).length;
    const activeCount = levels.filter((l) => !l.isBroken).length;

    const triggerSummarySync = () => {
        if (!onSyncToBot) return;
        const primaryTarget = nearestSup || nearestRes || levels[0];
        const targetPrice = primaryTarget ? primaryTarget.price : livePx;
        const bias: 'long' | 'short' | 'auto' =
            nearestSup && nearestRes
                ? 'auto'
                : nearestSup
                ? 'long'
                : nearestRes
                ? 'short'
                : 'auto';
        onSyncToBot({
            targetPrice,
            bias,
            levelType: primaryTarget?.type || 'support',
            polarityFlipped: Boolean(primaryTarget?.polarityFlipped),
            timeframe,
            lookback,
            minTouches,
            atrPeriod,
            atrMultiplier,
            confluenceScore: primaryTarget?.confluenceScore || 75,
            enableOibConfluence: isProUser,
        });
    };

    return (
        <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Compact Smart S&R HUD Pill */}
            {showHud && (
                <div
                    onClick={(e) => e.stopPropagation()}
                    onPointerMove={(e) => e.stopPropagation()}
                    style={{ left: Math.max(8, leftAxisOffset + 8) }}
                    className={`absolute top-2 z-20 pointer-events-auto flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-sm max-w-[calc(100%-24px)] ${
                        isDark
                            ? 'bg-slate-950/90 border-emerald-500/30 text-slate-200'
                            : 'bg-white/95 border-emerald-300 text-slate-800'
                    }`}
                >
                    <Layers className="w-3 h-3 text-emerald-500 shrink-0" />
                    <span className="font-bold text-emerald-500">Smart S/R</span>
                    <span className="text-slate-400">({timeframe})</span>

                    {loading && levels.length === 0 ? (
                        <span className="text-slate-400">Scanning zones…</span>
                    ) : error && levels.length === 0 ? (
                        <span className="text-rose-400 truncate max-w-[200px]">{error}</span>
                    ) : levels.length === 0 ? (
                        <span className="text-amber-500">
                            0 zones (lower Min Touches or switch TF)
                        </span>
                    ) : (
                        <>
                            <span className="text-slate-600 dark:text-slate-300">
                                {activeCount} active{flippedCount > 0 ? ` · ${flippedCount} flip` : ''}
                            </span>
                            {nearestRes && resDistPct !== null && (
                                <span className="text-rose-500 font-semibold">
                                    R {fmtPx(nearestRes.price)} (+{resDistPct.toFixed(2)}%)
                                </span>
                            )}
                            {nearestSup && supDistPct !== null && (
                                <span className="text-emerald-500 font-semibold">
                                    S {fmtPx(nearestSup.price)} (-{supDistPct.toFixed(2)}%)
                                </span>
                            )}
                            {rrRatio && (
                                <span className="px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold">
                                    R:R {rrRatio}
                                </span>
                            )}
                            {meta?.orderbook_used && (
                                <span className="hidden sm:inline px-1 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[9px] font-bold">
                                    L2 WALLS
                                </span>
                            )}
                            {!isProUser && (
                                <span
                                    className="inline-flex items-center gap-0.5 px-1 rounded bg-amber-500/15 text-amber-500 text-[9px] font-bold"
                                    title={meta?.entitlement_notice || 'Free tier: Top 4 zones on 15m'}
                                >
                                    <Lock className="w-2.5 h-2.5" />
                                    FREE
                                </span>
                            )}
                            {onSyncToBot && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        triggerSummarySync();
                                    }}
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-600 dark:text-emerald-300 font-bold text-[9px] cursor-pointer transition-colors"
                                    title="1-Click sync Smart S&R parameters to WallHunter Bot (Pro)"
                                >
                                    <Zap className="w-2.5 h-2.5" />
                                    <span>Bot Sync</span>
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* Hover Tooltip */}
            {hoveredHit && (!selectedHit || selectedHit.target.key !== hoveredHit.target.key) && (
                <div
                    className={`absolute z-30 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-xl whitespace-nowrap pointer-events-none ${
                        isDark
                            ? 'bg-[#070b14]/95 border-emerald-500/45 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(
                            Math.max(leftAxisOffset + 8, hoveredHit.x - 110),
                            Math.max(leftAxisOffset + 8, hoveredHit.target.paneW - 250),
                        ),
                        top: Math.max(8, Math.min(hoveredHit.target.paneH - 115, hoveredHit.y - 45)),
                    }}
                >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span
                            className={`font-bold ${
                                hoveredHit.target.level.polarityFlipped
                                    ? 'text-cyan-400'
                                    : hoveredHit.target.level.type === 'resistance'
                                    ? 'text-rose-400'
                                    : 'text-emerald-400'
                            }`}
                        >
                            {hoveredHit.target.level.polarityFlipped
                                ? hoveredHit.target.level.originalType === 'resistance'
                                    ? 'R→S FLIP'
                                    : 'S→R FLIP'
                                : hoveredHit.target.level.type.toUpperCase()}{' '}
                            @ {fmtPx(hoveredHit.target.level.price)}
                        </span>
                        {hoveredHit.target.level.confluenceScore !== undefined && (
                            <span className="px-1 rounded bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[8.5px] font-bold">
                                {hoveredHit.target.level.confluenceScore}% CONF
                            </span>
                        )}
                    </div>
                    <div className="text-[9.5px] text-slate-500 dark:text-slate-400">
                        Zone: {fmtPx(hoveredHit.target.level.zone.bottom)} – {fmtPx(hoveredHit.target.level.zone.top)} ·{' '}
                        {hoveredHit.target.level.touchCount} rejections
                    </div>
                    {hoveredHit.target.level.restingWallUsd ? (
                        <div className="text-[9.5px] text-amber-500">
                            L2 Wall: ${Math.round(hoveredHit.target.level.restingWallUsd).toLocaleString()}
                        </div>
                    ) : null}
                    <div className="text-[8.5px] text-slate-400 mt-0.5">Click zone for Bot Sync / Alert</div>
                </div>
            )}

            {/* Click Action Popover */}
            {selectedHit && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2.5 rounded-xl border text-[10px] font-mono shadow-2xl w-56 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-emerald-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(
                            Math.max(leftAxisOffset + 8, selectedHit.x - 112),
                            Math.max(leftAxisOffset + 8, selectedHit.target.paneW - 235),
                        ),
                        top: Math.max(8, Math.min(selectedHit.target.paneH - 160, selectedHit.y - 50)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5 mb-1.5">
                        <span
                            className={`font-bold flex items-center gap-1 ${
                                selectedHit.target.level.polarityFlipped
                                    ? 'text-cyan-400'
                                    : selectedHit.target.level.type === 'resistance'
                                    ? 'text-rose-400'
                                    : 'text-emerald-400'
                            }`}
                        >
                            <Crosshair className="w-3 h-3" />
                            <span>
                                {selectedHit.target.level.type.toUpperCase()} · {fmtPx(selectedHit.target.level.price)}
                            </span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedHit(null)}
                            className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="space-y-0.5 text-[9.5px] text-slate-500 dark:text-slate-400 mb-2">
                        <div>
                            Band: {fmtPx(selectedHit.target.level.zone.bottom)} – {fmtPx(selectedHit.target.level.zone.top)}
                        </div>
                        <div>
                            Rejections: {selectedHit.target.level.touchCount}
                            {selectedHit.target.level.sweepCount ? ` · Sweeps: ${selectedHit.target.level.sweepCount}` : ''}
                        </div>
                        {selectedHit.target.level.mtfTimeframes && (
                            <div>TF: {selectedHit.target.level.mtfTimeframes.join(', ')}</div>
                        )}
                    </div>
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    const lv = selectedHit.target.level;
                                    onSyncToBot({
                                        targetPrice: lv.price,
                                        bias: lv.type === 'support' ? 'long' : 'short',
                                        levelType: lv.type,
                                        polarityFlipped: Boolean(lv.polarityFlipped),
                                        timeframe: lv.timeframe || timeframe,
                                        lookback,
                                        minTouches,
                                        atrPeriod,
                                        atrMultiplier,
                                        confluenceScore: lv.confluenceScore || 75,
                                        enableOibConfluence: isProUser,
                                    });
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-600 dark:text-emerald-300 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Zone to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const lv = selectedHit.target.level;
                                    const label = lv.polarityFlipped
                                        ? `Smart S/R Flip (${lv.type.toUpperCase()})`
                                        : `Smart ${lv.type === 'resistance' ? 'Resistance' : 'Support'}`;
                                    onCreatePriceAlert(lv.price, label);
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-600 dark:text-cyan-300 font-bold cursor-pointer transition-colors"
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
