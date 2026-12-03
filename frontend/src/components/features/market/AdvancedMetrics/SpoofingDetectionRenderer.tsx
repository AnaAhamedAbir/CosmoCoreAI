import React, { useEffect, useRef, useCallback, useState } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Lock, ShieldAlert, X, Zap } from 'lucide-react';
import { OrderFlowRenderSyncPrimitive } from '../OrderFlowRenderSyncPrimitive';
import { SpoofingMeta, SpoofingRow } from '@/hooks/useSpoofingDetection';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface SpoofingBotSyncAction {
    targetPrice: number;
    side: 'buy' | 'sell';
    notionalUsd: number;
    lifetimeSec: number;
    confidence: number;
    pattern: string;
    bias: 'long' | 'short' | 'auto';
}

interface SpoofingDetectionRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: SpoofingRow[];
    meta?: SpoofingMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    deltaProfileDockedRight?: boolean;
    heatmapVisible?: boolean;
    showHistoryMarkers?: boolean;
    isProUser?: boolean;
    candlesReadyTick?: number;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: SpoofingBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

interface HitTarget {
    row: SpoofingRow;
    key: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    cx: number;
    cy: number;
}

interface InteractiveSpoofHit {
    row: SpoofingRow;
    key: string;
    clientX: number;
    clientY: number;
    paneW: number;
    paneH: number;
}

const formatUsdCompact = (usd: number): string => {
    if (!Number.isFinite(usd) || usd <= 0) return '$0';
    if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
    if (usd >= 1_000) return `$${(usd / 1_000).toFixed(usd >= 100_000 ? 0 : 1)}K`;
    return `$${usd.toFixed(0)}`;
};

const getRowKey = (row: SpoofingRow): string =>
    `${row.status || 's'}:${row.side}:${Number(row.price).toFixed(8)}:${row.timestamp || 0}`;

const formatPatternLabel = (pattern?: string): string => {
    if (pattern === 'layering_pulled') return 'Layering Pulled';
    if (pattern === 'layering') return 'Layering Stack';
    if (pattern === 'pulled_wall') return 'Pulled Spoof';
    return 'Suspect Wall';
};

export const SpoofingDetectionRenderer: React.FC<SpoofingDetectionRendererProps> = ({
    chart,
    series,
    visible,
    data = [],
    meta = null,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    deltaProfileDockedRight = false,
    heatmapVisible = false,
    showHistoryMarkers = true,
    isProUser = false,
    candlesReadyTick = 0,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rafIdRef = useRef<number | null>(null);

    const dataRef = useRef<SpoofingRow[]>(data);
    dataRef.current = data || [];
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const dpDockedRightRef = useRef<boolean>(deltaProfileDockedRight);
    dpDockedRightRef.current = deltaProfileDockedRight;
    const showHistoryRef = useRef<boolean>(showHistoryMarkers);
    showHistoryRef.current = showHistoryMarkers;
    const formatPriceRef = useRef<((p: number) => string) | undefined>(formatPrice);
    formatPriceRef.current = formatPrice;
    const hoveredKeyRef = useRef<string | null>(null);
    const hitCacheRef = useRef<{ targets: HitTarget[]; paneW: number; paneH: number }>({
        targets: [],
        paneW: 0,
        paneH: 0,
    });

    const [hoveredHit, setHoveredHit] = useState<InteractiveSpoofHit | null>(null);
    const [selectedHit, setSelectedHit] = useState<InteractiveSpoofHit | null>(null);
    const [isDark, setIsDark] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
    );
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const syncTheme = () => {
            const nextDark = document.documentElement.classList.contains('dark');
            isDarkRef.current = nextDark;
            setIsDark(nextDark);
        };
        const observer = new MutationObserver(syncTheme);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    const fmtPx = useCallback(
        (px: number) => (formatPriceRef.current ? formatPriceRef.current(px) : Number(px).toFixed(2)),
        []
    );

    const paintSpoofing = useCallback(() => {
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
            const leftOff = leftOffsetRef.current;
            const timeWidth = timeScale.width() || Math.max(0, cssW - leftOff);
            const rightDockEdge = dpDockedRightRef.current
                ? Math.max(leftOff + 140, leftOff + timeWidth - 188)
                : leftOff + timeWidth - 8;
            const rayStartMin = leftOff + Math.max(80, timeWidth * 0.42);
            const dark = isDarkRef.current;

            const projected: Array<{ row: SpoofingRow; y: number; key: string }> = [];
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                if (!row || !Number.isFinite(Number(row.price)) || Number(row.price) <= 0) continue;
                const y = series.priceToCoordinate(Number(row.price));
                if (y === null || !Number.isFinite(y) || y < -14 || y > cssH + 14) continue;
                projected.push({ row, y, key: getRowKey(row) });
            }

            if (!projected.length) {
                hitCacheRef.current = { targets: [], paneW: cssW, paneH: cssH };
                return;
            }

            // Sort back-to-front (lowest priority first, highest pulled spoof on top)
            projected.sort((a, b) => {
                const aPulled = a.row.status === 'pulled' ? 1 : 0;
                const bPulled = b.row.status === 'pulled' ? 1 : 0;
                if (aPulled !== bPulled) return aPulled - bPulled;
                return (a.row.confidence || 0) - (b.row.confidence || 0);
            });

            const nextTargets: HitTarget[] = [];
            ctx.save();

            // Pass 1: Draw threat bands, horizontal rays, right anchor bars, and candle ghost markers
            for (let i = 0; i < projected.length; i++) {
                const { row, y, key } = projected[i];
                const isBuy = String(row.side).toLowerCase() === 'buy';
                const isPulled = row.status === 'pulled';
                const isLayering = row.pattern === 'layering' || row.pattern === 'layering_pulled';
                const isHovered = hoveredKeyRef.current === key;

                const primaryColor = isPulled
                    ? isBuy
                        ? '#10b981'
                        : '#f43f5e'
                    : isBuy
                      ? '#22c55e'
                      : '#ef4444';
                const bandFill = isPulled
                    ? isBuy
                        ? 'rgba(16, 185, 129, 0.24)'
                        : 'rgba(244, 63, 94, 0.24)'
                    : isBuy
                      ? 'rgba(34, 197, 94, 0.14)'
                      : 'rgba(239, 68, 68, 0.14)';

                const notionalUsd = Number(row.notional_usd || Number(row.price) * Number(row.size || 0));
                const barWidth = Math.min(185, Math.max(48, Math.log10(Math.max(notionalUsd, 1000)) * 22));
                const rayStartX = Math.max(leftOff + 10, Math.min(rayStartMin, rightDockEdge - barWidth));

                const bandH = isPulled ? (isHovered ? 11 : 8) : isHovered ? 9 : 6;
                const grad = ctx.createLinearGradient(rayStartX, 0, rightDockEdge, 0);
                grad.addColorStop(0, 'rgba(0,0,0,0)');
                grad.addColorStop(1, bandFill);
                ctx.fillStyle = grad;
                ctx.fillRect(rayStartX, y - bandH / 2, Math.max(12, rightDockEdge - rayStartX), bandH);

                ctx.beginPath();
                ctx.strokeStyle = primaryColor;
                ctx.lineWidth = isHovered ? 2.0 : isPulled ? 1.5 : 1.1;
                if (isPulled) ctx.setLineDash([4, 3]);
                else ctx.setLineDash([]);
                ctx.moveTo(rayStartX, y);
                ctx.lineTo(rightDockEdge, y);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = primaryColor;
                ctx.fillRect(rightDockEdge - 3, y - 6, 3, 12);

                // Time-Pinned Candle Ghost Marker for Pulled Spoofs
                if (isPulled && showHistoryRef.current && row.candle_time) {
                    const xCoord = timeScale.timeToCoordinate(row.candle_time as any);
                    if (xCoord !== null && Number.isFinite(xCoord)) {
                        const gx = xCoord;
                        if (gx >= leftOff + 8 && gx <= rightDockEdge - 12) {
                            // Short horizontal fade line from candle to right
                            ctx.beginPath();
                            ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)';
                            ctx.lineWidth = 1;
                            ctx.setLineDash([2, 3]);
                            ctx.moveTo(gx, y);
                            ctx.lineTo(Math.min(rightDockEdge - 6, gx + 48), y);
                            ctx.stroke();
                            ctx.setLineDash([]);

                            // Diamond Ghost Marker
                            const r = isHovered ? 6.5 : isLayering ? 6 : 4.8;
                            ctx.beginPath();
                            ctx.moveTo(gx, y - r);
                            ctx.lineTo(gx + r, y);
                            ctx.lineTo(gx, y + r);
                            ctx.lineTo(gx - r, y);
                            ctx.closePath();
                            ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.95)';
                            ctx.fill();
                            ctx.lineWidth = isHovered ? 2 : 1.5;
                            ctx.strokeStyle = primaryColor;
                            ctx.stroke();

                            nextTargets.push({
                                row,
                                key,
                                x1: gx - 10,
                                y1: y - 10,
                                x2: gx + 10,
                                y2: y + 10,
                                cx: gx,
                                cy: y,
                            });
                        }
                    }
                }
            }

            // Pass 2: Draw labels front-to-back (highest priority pulled spoofs claim slots first)
            const occupiedLabelYs: number[] = [];
            for (let i = projected.length - 1; i >= 0; i--) {
                const { row, y, key } = projected[i];
                const hasOverlap = occupiedLabelYs.some((py) => Math.abs(py - y) < 18);
                if (hasOverlap) continue;
                occupiedLabelYs.push(y);

                const isBuy = String(row.side).toLowerCase() === 'buy';
                const isPulled = row.status === 'pulled';
                const isLayering = row.pattern === 'layering' || row.pattern === 'layering_pulled';
                const isHovered = hoveredKeyRef.current === key;

                const primaryColor = isPulled
                    ? isBuy
                        ? '#10b981'
                        : '#f43f5e'
                    : isBuy
                      ? '#22c55e'
                      : '#ef4444';
                const badgeBg = dark
                    ? isPulled
                        ? 'rgba(15, 23, 42, 0.94)'
                        : 'rgba(9, 13, 24, 0.90)'
                    : 'rgba(255, 255, 255, 0.95)';

                const notionalUsd = Number(row.notional_usd || Number(row.price) * Number(row.size || 0));
                const usdTxt =
                    notionalUsd > 0 ? formatUsdCompact(notionalUsd) : formatCompactOrderflowNumber(Number(row.size || 0));
                const pxTxt = fmtPx(Number(row.price));
                const lifeTxt = row.lifetime_sec !== undefined ? `${Number(row.lifetime_sec).toFixed(1)}s` : '';
                const confTxt = row.confidence ? `${Math.round(row.confidence)}%` : '';
                const tagPrefix = isPulled
                    ? isLayering
                        ? `🚨 LAYER×${row.layer_count || 3}`
                        : '🚨 PULLED'
                    : isLayering
                      ? `⚠️ LAYER×${row.layer_count || 3}`
                      : '⚠️ WALL';
                const detailParts = [usdTxt, `@${pxTxt}`];
                if (isPulled && lifeTxt) detailParts.push(lifeTxt);
                else if (row.ratio_to_median) detailParts.push(`${Number(row.ratio_to_median).toFixed(1)}x`);
                if (confTxt && isPulled) detailParts.push(confTxt);

                const labelText = `${tagPrefix} · ${detailParts.join(' · ')}`;
                ctx.font = 'bold 9.5px monospace';
                const textW = ctx.measureText(labelText).width;
                const padX = 6;
                const pillW = textW + padX * 2;
                const pillH = 16;
                const pillX = Math.max(leftOff + 6, rightDockEdge - pillW - 6);
                const pillY = Math.max(2, Math.min(cssH - pillH - 2, y - pillH / 2));

                ctx.fillStyle = badgeBg;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(pillX, pillY, pillW, pillH, 4);
                else ctx.rect(pillX, pillY, pillW, pillH);
                ctx.fill();

                ctx.strokeStyle = primaryColor;
                ctx.lineWidth = isHovered ? 1.8 : isPulled ? 1.2 : 0.85;
                ctx.stroke();

                ctx.fillStyle = primaryColor;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(labelText, pillX + padX, pillY + pillH / 2 + 0.5);

                nextTargets.push({
                    row,
                    key,
                    x1: pillX - 3,
                    y1: pillY - 3,
                    x2: pillX + pillW + 3,
                    y2: pillY + pillH + 3,
                    cx: pillX + pillW / 2,
                    cy: pillY + pillH / 2,
                });
            }

            hitCacheRef.current = { targets: nextTargets, paneW: cssW, paneH: cssH };
            ctx.restore();
        } catch (err) {
            console.error('[SpoofingDetectionRenderer] paint error:', err);
        }
    }, [chart, series, visible, fmtPx]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            paintSpoofing();
        });
    }, [paintSpoofing]);

    useEffect(() => {
        requestDraw();
    }, [
        data,
        meta,
        visible,
        isDark,
        leftAxisOffset,
        deltaProfileDockedRight,
        showHistoryMarkers,
        candlesReadyTick,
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
                    paintSpoofing();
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

        const findTargetAtClientPos = (clientX: number, clientY: number): InteractiveSpoofHit | null => {
            const cache = hitCacheRef.current;
            if (!canvas || !cache.targets.length) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            const maxHitX = dpDockedRightRef.current
                ? Math.max(leftOffsetRef.current + 60, cache.paneW - 182)
                : cache.paneW;
            if (x < leftOffsetRef.current || x > maxHitX || y < 0 || y > cache.paneH) return null;

            for (let i = cache.targets.length - 1; i >= 0; i--) {
                const t = cache.targets[i];
                if (x >= t.x1 && x <= t.x2 && y >= t.y1 && y <= t.y2) {
                    return { row: t.row, key: t.key, clientX: x, clientY: y, paneW: cache.paneW, paneH: cache.paneH };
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
                requestDraw();
            }
        };
        const handlePointerMove = (e: PointerEvent) => {
            if (e.buttons !== 0) {
                requestDraw();
                return;
            }
            const hit = findTargetAtClientPos(e.clientX, e.clientY);
            const nextKey = hit ? hit.key : null;
            if (hoveredKeyRef.current !== nextKey) {
                hoveredKeyRef.current = nextKey;
                requestDraw();
            }
            setHoveredHit(hit);
        };
        const handlePointerLeave = () => {
            if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                requestDraw();
            }
            setHoveredHit(null);
        };
        const handleClick = (e: MouseEvent) => {
            if (pointerDownPos) {
                const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
                pointerDownPos = null;
                if (dist > 6) return;
            }
            const hit = findTargetAtClientPos(e.clientX, e.clientY);
            if (!hit) {
                setSelectedHit(null);
                return;
            }
            setSelectedHit(hit);
            setHoveredHit(null);
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedHit(null);
        };
        const handleWheel = () => requestDraw();

        interactiveRoot?.addEventListener('pointerdown', handlePointerDown, { passive: true });
        interactiveRoot?.addEventListener('pointermove', handlePointerMove, { passive: true });
        interactiveRoot?.addEventListener('pointerleave', handlePointerLeave, { passive: true });
        interactiveRoot?.addEventListener('click', handleClick);
        interactiveRoot?.addEventListener('wheel', handleWheel, { passive: true });
        window.addEventListener('pointermove', handlePointerDrag, { passive: true });
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            observer.disconnect();
            timeScale.unsubscribeVisibleTimeRangeChange(requestDraw);
            timeScale.unsubscribeVisibleLogicalRangeChange(requestDraw);
            timeScale.unsubscribeSizeChange(requestDraw);
            interactiveRoot?.removeEventListener('pointerdown', handlePointerDown);
            interactiveRoot?.removeEventListener('pointermove', handlePointerMove);
            interactiveRoot?.removeEventListener('pointerleave', handlePointerLeave);
            interactiveRoot?.removeEventListener('click', handleClick);
            interactiveRoot?.removeEventListener('wheel', handleWheel);
            window.removeEventListener('pointermove', handlePointerDrag);
            window.removeEventListener('keydown', handleKeyDown);
            if (attachedPrimitive) {
                try {
                    (series as any).detachPrimitive?.(attachedPrimitive);
                } catch {}
            }
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };
    }, [chart, series, visible, requestDraw, paintSpoofing]);

    if (!visible || !chart || !series) return null;

    const pulledRows = data.filter((d) => d.status === 'pulled');
    const pulledCount = pulledRows.length;
    const suspectCount = data.filter((d) => d.status !== 'pulled').length;
    const pulledTotalUsd = pulledRows.reduce((s, r) => s + Number(r.notional_usd || 0), 0);
    const trapBias = meta?.net_spoof_bias || 'neutral';
    const layeringCount = meta?.layering_count || 0;

    return (
        <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
            <canvas ref={canvasRef} className="w-full h-full block" />

            {/* Compact Spoof Guard Status HUD Pill */}
            <div
                onClick={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                className={`absolute ${heatmapVisible ? 'top-10' : 'top-2'} pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono font-bold shadow-sm backdrop-blur-sm max-w-[calc(100%-16px)]`}
                style={{
                    left: `${Math.max(8, leftAxisOffset + 8)}px`,
                    backgroundColor: isDark ? 'rgba(9, 13, 24, 0.88)' : 'rgba(255, 255, 255, 0.94)',
                    borderColor:
                        meta?.supported === false || error
                            ? 'rgba(245, 158, 11, 0.45)'
                            : pulledCount > 0
                              ? 'rgba(244, 63, 94, 0.5)'
                              : 'rgba(168, 85, 247, 0.4)',
                    color: isDark ? '#e2e8f0' : '#1e293b',
                }}
            >
                <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
                {loading && !data.length ? (
                    <span className="text-amber-400">Scanning L2 Spoof Walls…</span>
                ) : error ? (
                    <span className="text-rose-400">{error}</span>
                ) : meta?.supported === false ? (
                    <span className="text-amber-400">{meta.reason || 'L2 Spoofing unsupported on this feed'}</span>
                ) : (
                    <>
                        <span className="text-purple-400">Spoof Guard</span>
                        <span className="text-slate-400">·</span>
                        <span className={meta?.source === 'live_ws' ? 'text-emerald-400' : 'text-cyan-400'}>
                            {meta?.source === 'live_ws' ? 'LIVE WS' : 'SNAPSHOT'}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className={pulledCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                            {pulledCount} Pulled{pulledTotalUsd > 0 ? ` (${formatUsdCompact(pulledTotalUsd)})` : ''}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className={suspectCount > 0 ? 'text-amber-400' : 'text-slate-400'}>
                            {suspectCount} Suspect
                        </span>
                        {layeringCount > 0 && (
                            <span className="px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300 text-[9px]">
                                {layeringCount} LAYER
                            </span>
                        )}
                        {trapBias !== 'neutral' && (
                            <span
                                className={`px-1 py-0.2 rounded text-[9px] font-black uppercase ${
                                    trapBias === 'bearish_trap'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                }`}
                                title={
                                    trapBias === 'bearish_trap'
                                        ? 'Heavy Ask spoofs pulled (shorts trapped / upside squeeze risk)'
                                        : 'Heavy Bid spoofs pulled (longs baited / downside flush risk)'
                                }
                            >
                                {trapBias === 'bearish_trap' ? 'ASK TRAP' : 'BID TRAP'}
                            </span>
                        )}
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px]"
                                title={meta?.entitlement_notice || 'Free tier: max 8 alerts, Auto floor'}
                            >
                                <Lock className="w-2.5 h-2.5" />
                                FREE
                            </span>
                        )}
                    </>
                )}
            </div>

            {/* Hover Tooltip */}
            {hoveredHit && !selectedHit && (
                <div
                    className={`absolute z-30 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-xl whitespace-nowrap pointer-events-none ${
                        isDark
                            ? 'bg-[#070b14]/95 border-rose-500/45 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(
                            leftAxisOffset + 8,
                            Math.min(
                                (deltaProfileDockedRight ? hoveredHit.paneW - 182 : hoveredHit.paneW) - 244,
                                hoveredHit.clientX + 14
                            )
                        ),
                        top: Math.max(8, Math.min(hoveredHit.paneH - 125, hoveredHit.clientY - 46)),
                    }}
                >
                    <div className="flex items-center justify-between gap-3 mb-0.5">
                        <span
                            className={`font-bold ${
                                hoveredHit.row.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                        >
                            {hoveredHit.row.side === 'buy' ? 'BID' : 'ASK'} · {formatPatternLabel(hoveredHit.row.pattern)}
                        </span>
                        {hoveredHit.row.confidence !== undefined && (
                            <span className="px-1 rounded bg-purple-500/20 text-purple-300 font-bold">
                                {Math.round(hoveredHit.row.confidence)}% Conf
                            </span>
                        )}
                    </div>
                    <div className="flex items-center justify-between gap-4">
                        <span className="font-bold">
                            {formatUsdCompact(
                                Number(hoveredHit.row.notional_usd || Number(hoveredHit.row.price) * Number(hoveredHit.row.size || 0))
                            )}
                        </span>
                        <span className="text-slate-400">@ {fmtPx(Number(hoveredHit.row.price))}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 mt-0.5 text-slate-400">
                        <span>Qty: {formatCompactOrderflowNumber(Number(hoveredHit.row.size || 0))}</span>
                        <span>
                            {hoveredHit.row.lifetime_sec !== undefined ? `${hoveredHit.row.lifetime_sec.toFixed(1)}s` : ''}
                            {hoveredHit.row.status === 'pulled' && hoveredHit.row.executed_ratio !== undefined
                                ? ` · ${Math.round((1 - hoveredHit.row.executed_ratio) * 100)}% Cancelled`
                                : hoveredHit.row.ratio_to_median
                                  ? ` · ${hoveredHit.row.ratio_to_median.toFixed(1)}x Med`
                                  : ''}
                        </span>
                    </div>
                    {hoveredHit.row.price_reaction_bps !== undefined && hoveredHit.row.price_reaction_bps !== 0 && (
                        <div className="mt-0.5 text-[9.5px] text-cyan-400">
                            Mid Reaction: {hoveredHit.row.price_reaction_bps > 0 ? '+' : ''}
                            {hoveredHit.row.price_reaction_bps.toFixed(1)} bps
                        </div>
                    )}
                    <div className="mt-0.5 text-[9px] text-slate-500">
                        {hoveredHit.row.timestamp ? new Date(hoveredHit.row.timestamp).toLocaleTimeString() : ''} · Click for Bot / Alert
                    </div>
                </div>
            )}

            {/* Click Action Popover */}
            {selectedHit && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-60 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-rose-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(
                            leftAxisOffset + 8,
                            Math.min(
                                (deltaProfileDockedRight ? selectedHit.paneW - 182 : selectedHit.paneW) - 252,
                                selectedHit.clientX + 12
                            )
                        ),
                        top: Math.max(8, Math.min(selectedHit.paneH - 135, selectedHit.clientY - 45)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1.5">
                        <span
                            className={`font-bold flex items-center gap-1 ${
                                selectedHit.row.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                        >
                            <Crosshair className="w-3 h-3" />
                            <span>
                                {formatUsdCompact(
                                    Number(
                                        selectedHit.row.notional_usd ||
                                            Number(selectedHit.row.price) * Number(selectedHit.row.size || 0)
                                    )
                                )}{' '}
                                @ {fmtPx(Number(selectedHit.row.price))}
                            </span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedHit(null)}
                            className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="text-[9.5px] text-slate-400 mb-1.5 flex items-center justify-between">
                        <span>{formatPatternLabel(selectedHit.row.pattern)}</span>
                        <span>
                            {selectedHit.row.lifetime_sec !== undefined
                                ? `${selectedHit.row.lifetime_sec.toFixed(1)}s`
                                : ''}
                        </span>
                    </div>
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    const notional = Number(
                                        selectedHit.row.notional_usd ||
                                            Number(selectedHit.row.price) * Number(selectedHit.row.size || 0)
                                    );
                                    const isSell = String(selectedHit.row.side).toLowerCase() === 'sell';
                                    onSyncToBot({
                                        targetPrice: Number(selectedHit.row.price),
                                        side: isSell ? 'sell' : 'buy',
                                        notionalUsd: notional,
                                        lifetimeSec: Number(selectedHit.row.lifetime_sec || 3),
                                        confidence: Number(selectedHit.row.confidence || 70),
                                        pattern: String(selectedHit.row.pattern || 'pulled_wall'),
                                        bias:
                                            selectedHit.row.status === 'pulled'
                                                ? isSell
                                                    ? 'long'
                                                    : 'short'
                                                : 'auto',
                                    });
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Anti-Spoof to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const notional = Number(
                                        selectedHit.row.notional_usd ||
                                            Number(selectedHit.row.price) * Number(selectedHit.row.size || 0)
                                    );
                                    onCreatePriceAlert(
                                        Number(selectedHit.row.price),
                                        `${formatPatternLabel(selectedHit.row.pattern)} (${formatUsdCompact(notional)})`
                                    );
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-bold cursor-pointer transition-colors"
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
