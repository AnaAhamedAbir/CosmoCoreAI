import React, { useEffect, useState, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Activity, Bell, Crosshair, Lock, X, Zap } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import { OrderFlowRenderSyncPrimitive } from '../OrderFlowRenderSyncPrimitive';
import type { DeltaDivergenceMeta, DeltaDivergenceRow } from '@/hooks/useDeltaDivergence';
import { DivergenceHitTarget, drawDeltaDivergences } from './deltaDivergenceCanvasDraw';

export interface DeltaDivBotSyncAction {
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    kind: string;
    strength: number;
    pivotLen: number;
    currentCvd: number;
}

interface DeltaDivergenceRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: DeltaDivergenceRow[];
    meta?: DeltaDivergenceMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    showTrendlines?: boolean;
    isProUser?: boolean;
    deltaProfileDockedRight?: boolean;
    footprintVisible?: boolean;
    tradeBubblesVisible?: boolean;
    anchoredVwapVisible?: boolean;
    candlesReadyTick?: number;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: DeltaDivBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

interface InteractiveDivHit {
    row: DeltaDivergenceRow;
    key: string;
    x: number;
    y: number;
    paneW: number;
    paneH: number;
}

export const DeltaDivergenceRenderer: React.FC<DeltaDivergenceRendererProps> = ({
    chart,
    series,
    visible,
    data = [],
    meta = null,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    showTrendlines = true,
    isProUser = false,
    deltaProfileDockedRight = false,
    footprintVisible = false,
    tradeBubblesVisible = false,
    anchoredVwapVisible = false,
    candlesReadyTick = 0,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);

    const dataRef = useRef<DeltaDivergenceRow[]>(data);
    dataRef.current = data;
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const showTrendlinesRef = useRef<boolean>(showTrendlines);
    showTrendlinesRef.current = showTrendlines;
    const formatPriceRef = useRef<((p: number) => string) | undefined>(formatPrice);
    formatPriceRef.current = formatPrice;

    const hitCacheRef = useRef<{ targets: DivergenceHitTarget[]; paneW: number; paneH: number }>({
        targets: [],
        paneW: 0,
        paneH: 0,
    });
    const hoveredKeyRef = useRef<string | null>(null);
    const [hoveredHit, setHoveredHit] = useState<InteractiveDivHit | null>(null);
    const [selectedHit, setSelectedHit] = useState<InteractiveDivHit | null>(null);

    const fmtPx = useCallback((px: number): string => {
        if (!Number.isFinite(px)) return '---';
        if (formatPriceRef.current) return formatPriceRef.current(px);
        const abs = Math.abs(px);
        if (abs > 0 && abs < 0.001) return px.toFixed(8);
        if (abs < 1) return px.toFixed(5);
        if (abs < 10) return px.toFixed(4);
        return px.toFixed(2);
    }, []);

    const paintDivergences = useCallback(() => {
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

        const rows = dataRef.current;
        if (!rows || rows.length === 0) {
            hitCacheRef.current = { targets: [], paneW: cssW, paneH: cssH };
            return;
        }

        try {
            const timeScale = chart.timeScale();
            const timeWidth = timeScale.width() || Math.max(0, cssW - leftOffsetRef.current);
            const leftOff = leftOffsetRef.current;

            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff, 0, timeWidth, cssH);
            ctx.clip();

            const targets = drawDeltaDivergences(
                {
                    ctx,
                    series,
                    timeScale,
                    cssH,
                    leftOff,
                    timeWidth,
                    dark: isDarkRef.current,
                    showTrendlines: showTrendlinesRef.current,
                    hoveredKey: hoveredKeyRef.current,
                },
                rows
            );

            hitCacheRef.current = { targets, paneW: cssW, paneH: cssH };
            ctx.restore();
        } catch (err) {
            console.error('Error in DeltaDivergenceRenderer:', err);
        }
    }, [chart, series, visible]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            paintDivergences();
        });
    }, [paintDivergences]);

    useEffect(() => {
        requestDraw();
    }, [data, meta, visible, isDark, leftAxisOffset, showTrendlines, candlesReadyTick, requestDraw]);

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
                    paintDivergences();
                }, 'top');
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

        const findTargetAtClientPos = (clientX: number, clientY: number): InteractiveDivHit | null => {
            const cache = hitCacheRef.current;
            if (!cache.targets.length || !canvas) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            if (x < leftOffsetRef.current || x > cache.paneW || y < 0 || y > cache.paneH) return null;

            for (let i = cache.targets.length - 1; i >= 0; i--) {
                const t = cache.targets[i];
                if (x >= t.x1 - 4 && x <= t.x2 + 4 && y >= t.y1 - 4 && y <= t.y2 + 4) {
                    return { row: t.row, key: t.key, x, y, paneW: cache.paneW, paneH: cache.paneH };
                }
            }
            return null;
        };

        let pointerDownPos: { x: number; y: number } | null = null;
        const handlePointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const handlePointerDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) {
                setSelectedHit(null);
                if (hoveredKeyRef.current !== null) {
                    hoveredKeyRef.current = null;
                    setHoveredHit(null);
                }
                requestDraw();
            }
        };
        const handleMouseMove = (e: MouseEvent) => {
            if (e.buttons !== 0) return;
            const hit = findTargetAtClientPos(e.clientX, e.clientY);
            if (hit) {
                if (hoveredKeyRef.current !== hit.key) {
                    hoveredKeyRef.current = hit.key;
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
    }, [visible, chart, series, paintDivergences, requestDraw]);

    if (!visible || !chart || !series) return null;

    const hasSignals = data.length > 0;
    const stackLevel =
        (deltaProfileDockedRight ? 1 : 0) +
        (footprintVisible ? 1 : 0) +
        (tradeBubblesVisible ? 1 : 0) +
        (anchoredVwapVisible ? 1 : 0);
    const pillBottomClass =
        stackLevel === 0
            ? 'bottom-2'
            : stackLevel === 1
              ? 'bottom-9'
              : stackLevel === 2
                ? 'bottom-16'
                : 'bottom-24';

    const bullCnt = meta?.bullish_count ?? data.filter((d) => d.type === 'bullish').length;
    const bearCnt = meta?.bearish_count ?? data.filter((d) => d.type === 'bearish').length;
    const latest = meta?.latest_signal || (data.length > 0 ? data[data.length - 1] : null);

    const triggerSummaryBotSync = () => {
        if (!onSyncToBot || !latest) return;
        onSyncToBot({
            targetPrice: latest.price,
            bias: latest.type === 'bullish' ? 'long' : 'short',
            kind: latest.kind || latest.type,
            strength: latest.strength || 65,
            pivotLen: meta?.pivot_len || 5,
            currentCvd: meta?.current_cvd || 0,
        });
    };

    return (
        <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Compact Delta Divergence HUD Pill */}
            <div
                onClick={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                className={`absolute ${pillBottomClass} right-2 z-20 pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-mono shadow-sm max-w-[calc(100%-24px)] ${
                    isDark
                        ? 'bg-slate-950/90 border-rose-500/30 text-slate-200'
                        : 'bg-white/95 border-rose-300 text-slate-800'
                }`}
            >
                <Activity className="w-3 h-3 text-rose-400 shrink-0" />
                <span className="font-bold text-rose-400">Δ Div</span>
                {loading && !hasSignals ? (
                    <span className="text-slate-400">Scanning…</span>
                ) : error && !hasSignals ? (
                    <span className="text-rose-400 max-w-[220px] truncate" title={error}>
                        {error}
                    </span>
                ) : meta && meta.supported === false ? (
                    <span className="text-amber-400 max-w-[240px] truncate" title={meta.reason || ''}>
                        {meta.reason || 'Feed not supported'}
                    </span>
                ) : (
                    <>
                        <span className="text-emerald-400 font-bold">▲{bullCnt}</span>
                        <span className="text-rose-400 font-bold">▼{bearCnt}</span>
                        {meta && (
                            <span
                                className={`hidden sm:inline px-1 py-0.2 rounded text-[9px] font-bold ${
                                    meta.is_true_delta
                                        ? 'bg-emerald-500/15 text-emerald-400'
                                        : 'bg-slate-500/15 text-slate-400'
                                }`}
                                title={`Source: ${meta.source}`}
                            >
                                {meta.is_true_delta ? 'TRUE Δ' : 'EST Δ'}
                            </span>
                        )}
                        {meta?.current_cvd !== undefined && (
                            <span className="hidden md:inline text-slate-400">
                                CVD {formatCompactOrderflowNumber(meta.current_cvd, true)}
                            </span>
                        )}
                        {meta?.live_ticks_merged ? (
                            <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-bold uppercase">
                                LIVE
                            </span>
                        ) : null}
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title={meta?.entitlement_notice || 'Free tier: Regular Swing Divergences'}
                            >
                                <Lock className="w-2.5 h-2.5" />
                                FREE
                            </span>
                        )}
                        {onSyncToBot && latest && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    triggerSummaryBotSync();
                                }}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold text-[9px] cursor-pointer transition-colors"
                                title={`1-Click sync latest ${latest.label || 'Divergence'} to WallHunter Bot (Pro)`}
                            >
                                <Zap className="w-2.5 h-2.5" />
                                <span>Bot</span>
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* Hover Tooltip */}
            {hoveredHit && (!selectedHit || selectedHit.key !== hoveredHit.key) && (
                <div
                    className={`absolute z-30 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-xl whitespace-nowrap pointer-events-none ${
                        isDark
                            ? 'bg-[#070b14]/95 border-rose-500/45 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(Math.max(leftAxisOffset + 8, hoveredHit.x + 14), Math.max(leftAxisOffset + 8, hoveredHit.paneW - 230)),
                        top: Math.max(8, Math.min(hoveredHit.paneH - 105, hoveredHit.y - 40)),
                    }}
                >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className={`font-bold ${hoveredHit.row.type === 'bullish' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {hoveredHit.row.label || (hoveredHit.row.type === 'bullish' ? 'BULL DIV' : 'BEAR DIV')} @ {fmtPx(hoveredHit.row.price)}
                        </span>
                        {hoveredHit.row.strength !== undefined && (
                            <span className="px-1 rounded bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[8.5px] font-bold">
                                {hoveredHit.row.strength}%
                            </span>
                        )}
                    </div>
                    {hoveredHit.row.pivot1_price && hoveredHit.row.pivot2_price ? (
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400">
                            Px: {fmtPx(hoveredHit.row.pivot1_price)} → {fmtPx(hoveredHit.row.pivot2_price)}
                        </div>
                    ) : null}
                    {hoveredHit.row.pivot1_cvd !== undefined && hoveredHit.row.pivot2_cvd !== undefined ? (
                        <div className="text-[9.5px] text-cyan-700 dark:text-cyan-400">
                            CVD: {formatCompactOrderflowNumber(hoveredHit.row.pivot1_cvd, true)} →{' '}
                            {formatCompactOrderflowNumber(hoveredHit.row.pivot2_cvd, true)}
                        </div>
                    ) : hoveredHit.row.candle_delta !== undefined ? (
                        <div className="text-[9.5px] text-cyan-700 dark:text-cyan-400">
                            Bar Δ: {formatCompactOrderflowNumber(hoveredHit.row.candle_delta, true)}
                        </div>
                    ) : null}
                    <div className="text-[8.5px] text-slate-400 mt-0.5">Click signal for Bot Sync / Alert</div>
                </div>
            )}

            {/* Click Action Popover */}
            {selectedHit && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-52 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-rose-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.min(Math.max(leftAxisOffset + 8, selectedHit.x + 14), Math.max(leftAxisOffset + 8, selectedHit.paneW - 224)),
                        top: Math.max(8, Math.min(selectedHit.paneH - 135, selectedHit.y - 45)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1 mb-1.5">
                        <span className={`font-bold flex items-center gap-1 ${selectedHit.row.type === 'bullish' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            <Crosshair className="w-3 h-3" />
                            <span>{selectedHit.row.label || 'DIV'} · {fmtPx(selectedHit.row.price)}</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedHit(null)}
                            className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 mb-2 leading-snug">
                        {selectedHit.row.message}
                    </div>
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = selectedHit.row;
                                    onSyncToBot({
                                        targetPrice: r.price,
                                        bias: r.type === 'bullish' ? 'long' : 'short',
                                        kind: r.kind || r.type,
                                        strength: r.strength || 65,
                                        pivotLen: meta?.pivot_len || 5,
                                        currentCvd: meta?.current_cvd || 0,
                                    });
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-600 dark:text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Signal to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = selectedHit.row;
                                    onCreatePriceAlert(r.price, r.label || 'Delta Divergence');
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-600 dark:text-rose-300 font-bold cursor-pointer transition-colors"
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
