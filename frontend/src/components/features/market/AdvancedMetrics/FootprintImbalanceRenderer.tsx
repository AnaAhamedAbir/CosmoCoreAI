import React, { useEffect, useState, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Lock, X, Zap } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import type {
    FootprintImbalanceRow,
    StackedImbalanceZone,
    FootprintImbalanceMeta,
} from '@/hooks/useFootprintImbalances';

export interface FootprintBotSyncAction {
    targetPrice: number;
    side: 'buy' | 'sell';
    ratio: number;
    stackedCount: number;
    bias: 'long' | 'short' | 'auto';
}

interface FootprintImbalanceRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: FootprintImbalanceRow[];
    stackedZones?: StackedImbalanceZone[];
    meta?: FootprintImbalanceMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    deltaProfileDockedRight?: boolean;
    showZones?: boolean;
    showMitigated?: boolean;
    isProUser?: boolean;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: FootprintBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, label: string) => void;
}

interface PlacedBadgeHit {
    kind: 'badge';
    row: FootprintImbalanceRow;
    x: number;
    y: number;
    w: number;
    h: number;
}

interface PlacedZoneHit {
    kind: 'zone';
    zone: StackedImbalanceZone;
    x1: number;
    x2: number;
    yTop: number;
    yBot: number;
}

type InteractiveHit = (PlacedBadgeHit | PlacedZoneHit) & {
    clientX: number;
    clientY: number;
    paneW: number;
    paneH: number;
};

export const FootprintImbalanceRenderer: React.FC<FootprintImbalanceRendererProps> = ({
    chart,
    series,
    visible,
    data,
    stackedZones = [],
    meta = null,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    deltaProfileDockedRight = false,
    showZones = true,
    showMitigated = true,
    isProUser = false,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);

    const dataRef = useRef<FootprintImbalanceRow[]>(data || []);
    dataRef.current = data || [];
    const zonesRef = useRef<StackedImbalanceZone[]>(stackedZones || []);
    zonesRef.current = stackedZones || [];
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const dpDockedRightRef = useRef<boolean>(deltaProfileDockedRight);
    dpDockedRightRef.current = deltaProfileDockedRight;
    const showZonesRef = useRef<boolean>(showZones);
    showZonesRef.current = showZones;
    const showMitigatedRef = useRef<boolean>(showMitigated);
    showMitigatedRef.current = showMitigated;

    const hitCacheRef = useRef<{
        badges: PlacedBadgeHit[];
        zones: PlacedZoneHit[];
        paneW: number;
        paneH: number;
    }>({ badges: [], zones: [], paneW: 0, paneH: 0 });
    const hoveredKeyRef = useRef<string | null>(null);
    const [hoveredHit, setHoveredHit] = useState<InteractiveHit | null>(null);
    const [selectedHit, setSelectedHit] = useState<InteractiveHit | null>(null);

    const drawImbalances = useCallback(() => {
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

        const items = dataRef.current;
        const zones = zonesRef.current;
        if ((!items || items.length === 0) && (!zones || zones.length === 0)) {
            hitCacheRef.current = { badges: [], zones: [], paneW: cssW, paneH: cssH };
            return;
        }

        try {
            const timeScale = chart.timeScale();
            const timeWidth = timeScale.width() || Math.max(0, cssW - leftOffsetRef.current);
            const leftOff = leftOffsetRef.current;
            const dark = isDarkRef.current;
            const rightReserve = dpDockedRightRef.current ? 184 : 8;
            const rightAnchorX = Math.max(leftOff + 100, leftOff + timeWidth - rightReserve);

            const placedZones: PlacedZoneHit[] = [];
            const placedBadges: PlacedBadgeHit[] = [];

            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff, 0, timeWidth, cssH);
            ctx.clip();

            // 1. Render Stacked Imbalance S/R Zones (Pro feature)
            let vrFrom: number | null = null;
            let vrTo: number | null = null;
            try {
                const vr = timeScale.getVisibleRange?.();
                if (vr && typeof vr.from === 'number' && typeof vr.to === 'number') {
                    vrFrom = vr.from;
                    vrTo = vr.to;
                }
            } catch {}

            if (showZonesRef.current && zones && zones.length > 0) {
                for (let i = 0; i < zones.length; i++) {
                    const z = zones[i];
                    if (z.mitigated && !showMitigatedRef.current) continue;
                    const yHi = series.priceToCoordinate(z.high_price);
                    const yLo = series.priceToCoordinate(z.low_price);
                    if (yHi === null || yLo === null) continue;
                    const yTop = Math.min(yHi, yLo);
                    const yBot = Math.max(yHi, yLo);
                    if (yBot < -10 || yTop > cssH + 10) continue;

                    const rawX1 = z.origin_time > 0 ? timeScale.timeToCoordinate(z.origin_time as any) : null;
                    if (rawX1 === null && vrTo !== null && z.origin_time > vrTo) {
                        continue; // Zone belongs to future candles off-screen to the right
                    }
                    const x1 = rawX1 !== null ? Math.max(leftOff, rawX1) : leftOff;

                    let x2 = leftOff + timeWidth - 4;
                    if (z.mitigated && z.mitigated_time) {
                        const rawX2 = timeScale.timeToCoordinate(z.mitigated_time as any);
                        if (rawX2 === null) {
                            if (vrFrom !== null && z.mitigated_time < vrFrom) {
                                continue; // Already mitigated before visible range started
                            }
                        } else {
                            x2 = Math.max(x1 + 24, rawX2);
                        }
                    }
                    if (x2 <= leftOff || x1 >= leftOff + timeWidth) continue;

                    const bandH = Math.max(6, yBot - yTop);
                    const isBuy = z.side === 'buy';
                    const zoneKey = `zone-${z.side}-${z.origin_time}-${z.mid_price}`;
                    const isHover = hoveredKeyRef.current === zoneKey;

                    const fillAlpha = z.mitigated ? (isHover ? 0.14 : 0.06) : isHover ? 0.24 : 0.14;
                    const strokeAlpha = z.mitigated ? 0.28 : isHover ? 0.95 : 0.65;
                    ctx.fillStyle = isBuy
                        ? `rgba(16, 185, 129, ${fillAlpha})`
                        : `rgba(244, 63, 94, ${fillAlpha})`;
                    ctx.fillRect(x1, yTop, x2 - x1, bandH);

                    ctx.strokeStyle = isBuy
                        ? `rgba(52, 211, 153, ${strokeAlpha})`
                        : `rgba(251, 113, 133, ${strokeAlpha})`;
                    ctx.lineWidth = z.mitigated ? 1 : 1.2;
                    ctx.setLineDash(z.mitigated ? [2, 3] : [5, 3]);
                    ctx.beginPath();
                    ctx.moveTo(x1, yTop);
                    ctx.lineTo(x2, yTop);
                    ctx.moveTo(x1, yTop + bandH);
                    ctx.lineTo(x2, yTop + bandH);
                    ctx.stroke();
                    ctx.setLineDash([]);

                    const tag = `${z.count}x ${isBuy ? 'ASK STACK' : 'BID STACK'}${z.mitigated ? ' · MIT' : ''}`;
                    ctx.font = 'bold 8.5px monospace';
                    const tw = ctx.measureText(tag).width;
                    const tagX = Math.min(x2 - tw - 8, Math.max(x1 + 4, rightAnchorX - tw - 12));
                    if (x2 - x1 > tw + 16) {
                        ctx.fillStyle = z.mitigated
                            ? (dark ? 'rgba(148, 163, 184, 0.7)' : 'rgba(100, 116, 139, 0.75)')
                            : isBuy
                              ? (dark ? '#6ee7b7' : '#065f46')
                              : (dark ? '#fda4af' : '#9f1239');
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(tag, tagX, yTop + bandH / 2);
                    }

                    placedZones.push({ kind: 'zone', zone: z, x1, x2, yTop, yBot: yTop + bandH });
                }
            }

            // 2. Render Top Non-Overlapping Diagonal Imbalance Edge Badges + Subtle Rays
            const candidates: Array<{ row: FootprintImbalanceRow; y: number }> = [];
            for (let i = 0; i < (items?.length || 0); i++) {
                const d = items[i];
                if (!d || !Number.isFinite(Number(d.price))) continue;
                const y = series.priceToCoordinate(Number(d.price));
                if (y === null || y < 12 || y > cssH - 12) continue;
                candidates.push({ row: d, y: Number(y) });
            }

            candidates.sort((a, b) => (b.row.score ?? b.row.ratio) - (a.row.score ?? a.row.ratio));

            for (let i = 0; i < candidates.length && placedBadges.length < 12; i++) {
                const c = candidates[i];
                if (placedBadges.some((p) => Math.abs(p.y - c.y) < 19)) continue;

                const isBuy = c.row.type === 'buy_imbalance';
                const ratioStr = c.row.ratio >= 99 ? '99x+' : `${Number(c.row.ratio).toFixed(1)}x`;
                const volStr = c.row.total_vol && c.row.total_vol > 0
                    ? ` · ${formatCompactOrderflowNumber(c.row.total_vol)}`
                    : '';
                const label = `${c.row.is_stacked ? '★ ' : ''}${ratioStr}${volStr}`;

                ctx.font = 'bold 9px monospace';
                const tw = ctx.measureText(label).width;
                const padX = 6;
                const badgeW = tw + padX * 2;
                const badgeH = 16;
                const badgeX = rightAnchorX - badgeW;
                const badgeY = Math.round(c.y - badgeH / 2);

                const badgeKey = `badge-${c.row.type}-${c.row.price}`;
                const isHover = hoveredKeyRef.current === badgeKey;

                // Subtle ray from origin candle (if known) to badge
                if (c.row.candle_time && c.row.candle_time > 0) {
                    const origX = timeScale.timeToCoordinate(c.row.candle_time as any);
                    if (origX !== null && origX < badgeX) {
                        ctx.strokeStyle = isBuy
                            ? (dark ? 'rgba(52, 211, 153, 0.22)' : 'rgba(5, 150, 105, 0.25)')
                            : (dark ? 'rgba(251, 113, 133, 0.22)' : 'rgba(225, 29, 72, 0.25)');
                        ctx.lineWidth = 1;
                        ctx.setLineDash([2, 3]);
                        ctx.beginPath();
                        ctx.moveTo(Math.max(leftOff, origX), c.y);
                        ctx.lineTo(badgeX, c.y);
                        ctx.stroke();
                        ctx.setLineDash([]);
                    }
                }

                ctx.fillStyle = isBuy
                    ? (dark ? (isHover ? 'rgba(6, 95, 70, 0.95)' : 'rgba(6, 78, 59, 0.85)') : 'rgba(209, 250, 229, 0.94)')
                    : (dark ? (isHover ? 'rgba(159, 18, 57, 0.95)' : 'rgba(136, 19, 55, 0.85)') : 'rgba(255, 228, 230, 0.94)');
                ctx.beginPath();
                if (ctx.roundRect) {
                    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 4);
                } else {
                    ctx.rect(badgeX, badgeY, badgeW, badgeH);
                }
                ctx.fill();

                ctx.strokeStyle = isHover
                    ? (dark ? '#f8fafc' : '#0f172a')
                    : isBuy
                      ? (dark ? '#34d399' : '#059669')
                      : (dark ? '#fb7185' : '#e11d48');
                ctx.lineWidth = isHover ? 1.5 : 1;
                ctx.stroke();

                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = isBuy ? (dark ? '#6ee7b7' : '#065f46') : (dark ? '#fda4af' : '#9f1239');
                ctx.fillText(label, badgeX + padX, c.y + 0.5);

                placedBadges.push({
                    kind: 'badge',
                    row: c.row,
                    x: badgeX,
                    y: badgeY,
                    w: badgeW,
                    h: badgeH,
                });
            }

            hitCacheRef.current = {
                badges: placedBadges,
                zones: placedZones,
                paneW: cssW,
                paneH: cssH,
            };

            ctx.restore();
        } catch (err) {
            console.error('Error in FootprintImbalanceRenderer:', err);
        }
    }, [chart, series, visible]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            drawImbalances();
        });
    }, [drawImbalances]);

    useEffect(() => {
        requestDraw();
    }, [
        data,
        stackedZones,
        meta,
        visible,
        isDark,
        leftAxisOffset,
        deltaProfileDockedRight,
        showZones,
        showMitigated,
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

        let interactiveRoot: HTMLElement | null = null;
        try {
            interactiveRoot = (chart as any).chartElement?.() || null;
        } catch {}
        if (!interactiveRoot) {
            interactiveRoot = parent.parentElement?.parentElement || parent.parentElement || null;
        }

        const findHitAtClientPos = (clientX: number, clientY: number): InteractiveHit | null => {
            const cache = hitCacheRef.current;
            if (!canvas) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;

            for (let i = 0; i < cache.badges.length; i++) {
                const b = cache.badges[i];
                if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 3 && y <= b.y + b.h + 3) {
                    return { ...b, clientX: x, clientY: y, paneW: cache.paneW, paneH: cache.paneH };
                }
            }
            // Avoid stealing clicks from DeltaProfile bars when DeltaProfile is docked on the right
            const zoneHitMaxX = dpDockedRightRef.current
                ? Math.max(leftOffsetRef.current + 60, cache.paneW - 182)
                : cache.paneW;
            if (x <= zoneHitMaxX) {
                for (let i = 0; i < cache.zones.length; i++) {
                    const z = cache.zones[i];
                    if (x >= z.x1 && x <= Math.min(z.x2, zoneHitMaxX) && y >= z.yTop - 3 && y <= z.yBot + 3) {
                        return { ...z, clientX: x, clientY: y, paneW: cache.paneW, paneH: cache.paneH };
                    }
                }
            }
            return null;
        };

        let pointerDownPos: { x: number; y: number } | null = null;
        const handlePointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const handlePointerDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) requestDraw();
        };
        const handleMouseMove = (e: MouseEvent) => {
            const hit = findHitAtClientPos(e.clientX, e.clientY);
            const nextKey = hit
                ? hit.kind === 'badge'
                    ? `badge-${hit.row.type}-${hit.row.price}`
                    : `zone-${hit.zone.side}-${hit.zone.origin_time}-${hit.zone.mid_price}`
                : null;
            if (hoveredKeyRef.current !== nextKey) {
                hoveredKeyRef.current = nextKey;
                requestDraw();
            }
            setHoveredHit(hit);
        };
        const handleClick = (e: MouseEvent) => {
            if (pointerDownPos) {
                const dx = e.clientX - pointerDownPos.x;
                const dy = e.clientY - pointerDownPos.y;
                pointerDownPos = null;
                if (Math.hypot(dx, dy) > 5) return;
            }
            const hit = findHitAtClientPos(e.clientX, e.clientY);
            setSelectedHit(hit);
        };
        const handleWheelClose = () => {
            setSelectedHit(null);
            requestDraw();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedHit(null);
        };
        const handleMouseLeave = () => {
            if (hoveredKeyRef.current !== null) {
                hoveredKeyRef.current = null;
                requestDraw();
            }
            setHoveredHit(null);
        };

        interactiveRoot?.addEventListener('pointerdown', handlePointerDown, { passive: true });
        interactiveRoot?.addEventListener('wheel', handleWheelClose, { passive: true });
        interactiveRoot?.addEventListener('pointermove', handlePointerDrag, { passive: true });
        interactiveRoot?.addEventListener('pointerup', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('touchmove', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('touchend', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('dblclick', handleWheelClose, { passive: true });
        interactiveRoot?.addEventListener('mousemove', handleMouseMove, { passive: true });
        interactiveRoot?.addEventListener('mouseleave', handleMouseLeave, { passive: true });
        interactiveRoot?.addEventListener('click', handleClick, { passive: true });
        window.addEventListener('keydown', handleKeyDown);

        requestDraw();

        return () => {
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            observer.disconnect();
            interactiveRoot?.removeEventListener('pointerdown', handlePointerDown);
            interactiveRoot?.removeEventListener('wheel', handleWheelClose);
            interactiveRoot?.removeEventListener('pointermove', handlePointerDrag);
            interactiveRoot?.removeEventListener('pointerup', requestDraw);
            interactiveRoot?.removeEventListener('touchmove', requestDraw);
            interactiveRoot?.removeEventListener('touchend', requestDraw);
            interactiveRoot?.removeEventListener('dblclick', handleWheelClose);
            interactiveRoot?.removeEventListener('mousemove', handleMouseMove);
            interactiveRoot?.removeEventListener('mouseleave', handleMouseLeave);
            interactiveRoot?.removeEventListener('click', handleClick);
            window.removeEventListener('keydown', handleKeyDown);
            try {
                timeScale.unsubscribeVisibleTimeRangeChange(requestDraw);
                timeScale.unsubscribeVisibleLogicalRangeChange(requestDraw);
                timeScale.unsubscribeSizeChange(requestDraw);
            } catch {}
        };
    }, [chart, series, visible, requestDraw]);

    if (!visible || !chart || !series) return null;

    const hasData = (data?.length || 0) > 0 || (stackedZones?.length || 0) > 0;
    const fmtPx = (p: number) => (formatPrice ? formatPrice(p) : p.toFixed(2));
    const pillBottomClass = deltaProfileDockedRight ? 'bottom-10' : 'bottom-2';

    const buildSyncPayload = (hit: InteractiveHit): FootprintBotSyncAction => {
        if (hit.kind === 'zone') {
            return {
                targetPrice: hit.zone.mid_price,
                side: hit.zone.side,
                ratio: hit.zone.max_ratio,
                stackedCount: hit.zone.count,
                bias: hit.zone.side === 'buy' ? 'long' : 'short',
            };
        }
        const isBuy = hit.row.type === 'buy_imbalance';
        return {
            targetPrice: hit.row.price,
            side: isBuy ? 'buy' : 'sell',
            ratio: hit.row.ratio,
            stackedCount: meta?.stacked_count || 3,
            bias: isBuy ? 'long' : 'short',
        };
    };

    return (
        <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Compact Status Pill (automatically stacks above Delta Profile pill if docked right) */}
            <div
                className={`absolute ${pillBottomClass} right-2 z-20 pointer-events-auto flex items-center gap-2 px-2 py-1 rounded-lg border text-[10px] font-mono shadow-sm ${
                    isDark
                        ? 'bg-slate-950/90 border-white/10 text-slate-200'
                        : 'bg-white/95 border-slate-200 text-slate-800'
                }`}
            >
                <span className="font-bold text-indigo-400">👣 Imbalance</span>
                {loading && !hasData ? (
                    <span className="text-slate-400">Loading…</span>
                ) : error && !hasData ? (
                    <span className="text-rose-400 max-w-[220px] truncate">{error}</span>
                ) : meta && meta.supported === false ? (
                    <span className="text-amber-400 max-w-[240px] truncate" title={meta.reason || ''}>
                        {meta.reason || 'Feed not supported'}
                    </span>
                ) : !hasData ? (
                    <span className="text-slate-400 max-w-[240px] truncate" title={meta?.reason || ''}>
                        {meta?.reason || `No >=${meta?.imbalance_ratio || 3}x imbalances detected yet`}
                    </span>
                ) : (
                    <>
                        <span className="text-emerald-400 font-bold">{meta?.buy_count ?? 0}B</span>
                        <span className="text-slate-500">/</span>
                        <span className="text-rose-400 font-bold">{meta?.sell_count ?? 0}S</span>
                        {isProUser && (meta?.unmitigated_zone_count ?? 0) > 0 && (
                            <span className="px-1 py-0.2 rounded bg-purple-500/20 text-purple-300 text-[9px] font-bold">
                                {meta?.unmitigated_zone_count} STACKED
                            </span>
                        )}
                        <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-bold uppercase">
                            {meta?.live_ticks_merged ? 'LIVE' : meta?.interval || '3.0x'}
                        </span>
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title={meta?.entitlement_notice || 'Free tier: 3.0x badges only'}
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
                            ? 'bg-[#070b14]/95 border-indigo-500/40 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(leftAxisOffset + 8, Math.min(hoveredHit.paneW - 210, hoveredHit.clientX - 195)),
                        top: Math.max(8, Math.min(hoveredHit.paneH - 92, hoveredHit.clientY - 40)),
                    }}
                >
                    {hoveredHit.kind === 'zone' ? (
                        <>
                            <div className="font-bold text-indigo-400 mb-0.5">
                                {hoveredHit.zone.count}x Stacked {hoveredHit.zone.side === 'buy' ? 'Ask Support' : 'Bid Resistance'}
                            </div>
                            <div>
                                Zone: {fmtPx(hoveredHit.zone.low_price)} – {fmtPx(hoveredHit.zone.high_price)}
                            </div>
                            <div className="flex items-center justify-between gap-3 mt-0.5">
                                <span>Max {hoveredHit.zone.max_ratio.toFixed(1)}x</span>
                                <span>Vol {formatCompactOrderflowNumber(hoveredHit.zone.total_vol)}</span>
                                <span className={hoveredHit.zone.mitigated ? 'text-slate-400' : 'text-amber-400 font-bold'}>
                                    {hoveredHit.zone.mitigated ? 'Mitigated' : 'Active'}
                                </span>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="font-bold text-indigo-400 mb-0.5">
                                {hoveredHit.row.type === 'buy_imbalance' ? 'Buy Ask Imbalance' : 'Sell Bid Imbalance'} · {fmtPx(hoveredHit.row.price)}
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-emerald-400">Ask: {formatCompactOrderflowNumber(hoveredHit.row.buy_vol || 0)}</span>
                                <span className="text-rose-400">Bid: {formatCompactOrderflowNumber(hoveredHit.row.sell_vol || 0)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 mt-0.5">
                                <span className="font-bold text-amber-400">Ratio {hoveredHit.row.ratio.toFixed(1)}x</span>
                                <span className="text-slate-400">Click for Bot / Alert</span>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Click Action Popover */}
            {selectedHit && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-52 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-indigo-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(leftAxisOffset + 8, Math.min(selectedHit.paneW - 220, selectedHit.clientX - 210)),
                        top: Math.max(8, Math.min(selectedHit.paneH - 120, selectedHit.clientY - 45)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1.5">
                        <span className="font-bold text-indigo-400 flex items-center gap-1">
                            <Crosshair className="w-3 h-3" />
                            <span>
                                {selectedHit.kind === 'zone'
                                    ? `${selectedHit.zone.count}x Stack · ${fmtPx(selectedHit.zone.mid_price)}`
                                    : fmtPx(selectedHit.row.price)}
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
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    onSyncToBot(buildSyncPayload(selectedHit));
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Zone to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const px =
                                        selectedHit.kind === 'zone'
                                            ? selectedHit.zone.mid_price
                                            : selectedHit.row.price;
                                    const lbl =
                                        selectedHit.kind === 'zone'
                                            ? `${selectedHit.zone.count}x Stacked ${selectedHit.zone.side.toUpperCase()}`
                                            : `${selectedHit.row.ratio.toFixed(1)}x Imbalance`;
                                    onCreatePriceAlert(px, lbl);
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 font-bold cursor-pointer transition-colors"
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
