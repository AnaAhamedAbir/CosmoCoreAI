import React, { useEffect, useState, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Lock, X, Zap } from 'lucide-react';
import { TradeBubbleRow, TradeBubblesMeta } from '@/hooks/useTradeBubbles';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface TradeBubbleBotSyncAction {
    targetPrice: number;
    side: 'buy' | 'sell';
    notionalUsd: number;
    printCount: number;
    tier: string;
    bias: 'long' | 'short' | 'auto';
}

type BubbleNoiseFilterMode = 'auto' | 'whale' | 'all';

interface TradeBubbleChartRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: TradeBubbleRow[];
    meta?: TradeBubblesMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    deltaProfileDockedRight?: boolean;
    footprintVisible?: boolean;
    bubbleScale?: number;
    showLabels?: boolean;
    isProUser?: boolean;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: TradeBubbleBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

interface PlacedBubble {
    row: TradeBubbleRow;
    x: number;
    y: number;
    radius: number;
    mergedCount?: number;
}

interface InteractiveBubbleHit extends PlacedBubble {
    clientX: number;
    clientY: number;
    paneW: number;
    paneH: number;
}

const TIER_RANK: Record<string, number> = {
    whale: 3,
    institutional: 2,
    block: 1,
};

const formatCompactUsd = (val: number): string => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
    return `${sign}$${abs.toFixed(0)}`;
};

function computePercentile(sortedAsc: number[], pct: number): number {
    if (sortedAsc.length === 0) return 0;
    const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.floor((sortedAsc.length - 1) * pct)));
    return sortedAsc[idx];
}

export const TradeBubbleChartRenderer: React.FC<TradeBubbleChartRendererProps> = ({
    chart,
    series,
    visible,
    data,
    meta,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    deltaProfileDockedRight = false,
    footprintVisible = false,
    bubbleScale = 1,
    showLabels = true,
    isProUser = false,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const frameCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastDrawAtRef = useRef<number>(0);
    const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const dataRef = useRef<TradeBubbleRow[] | undefined>(data);
    const isDarkRef = useRef<boolean>(true);
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    const dpDockedRightRef = useRef<boolean>(deltaProfileDockedRight);
    const scaleRef = useRef<number>(bubbleScale);
    const showLabelsRef = useRef<boolean>(showLabels);
    const hoveredBubbleKeyRef = useRef<string | null>(null);

    const [lodEnabled, setLodEnabled] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('cosmo_trade_bubble_lod_v1');
            return saved !== 'false';
        } catch {
            return true;
        }
    });
    const [noiseFilterMode, setNoiseFilterMode] = useState<BubbleNoiseFilterMode>(() => {
        try {
            const saved = localStorage.getItem('cosmo_trade_bubble_filter_v1');
            if (saved === 'auto' || saved === 'whale' || saved === 'all') return saved;
        } catch {}
        return 'auto';
    });
    const [lodStats, setLodStats] = useState<{ raw: number; shown: number; merged: boolean }>({
        raw: 0,
        shown: 0,
        merged: false,
    });
    const lodEnabledRef = useRef<boolean>(lodEnabled);
    lodEnabledRef.current = lodEnabled;
    const noiseFilterModeRef = useRef<BubbleNoiseFilterMode>(noiseFilterMode);
    noiseFilterModeRef.current = noiseFilterMode;
    const lastLodStatsRef = useRef<string>('0:0:0');

    const hitCacheRef = useRef<{
        bubbles: PlacedBubble[];
        paneW: number;
        paneH: number;
    }>({ bubbles: [], paneW: 0, paneH: 0 });

    const [hoveredHit, setHoveredHit] = useState<InteractiveBubbleHit | null>(null);
    const [selectedHit, setSelectedHit] = useState<InteractiveBubbleHit | null>(null);
    const [isDark, setIsDark] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
    );

    useEffect(() => {
        dataRef.current = data;
    }, [data]);
    useEffect(() => {
        leftOffsetRef.current = leftAxisOffset;
    }, [leftAxisOffset]);
    useEffect(() => {
        dpDockedRightRef.current = deltaProfileDockedRight;
    }, [deltaProfileDockedRight]);
    useEffect(() => {
        scaleRef.current = Math.max(0.65, Math.min(1.6, Number(bubbleScale || 1)));
    }, [bubbleScale]);
    useEffect(() => {
        showLabelsRef.current = showLabels;
    }, [showLabels]);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const syncTheme = () => {
            const nextDark = document.documentElement.classList.contains('dark');
            isDarkRef.current = nextDark;
            setIsDark(nextDark);
        };
        syncTheme();
        const obs = new MutationObserver(syncTheme);
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => obs.disconnect();
    }, []);

    useEffect(() => {
        if (!visible) {
            setHoveredHit(null);
            setSelectedHit(null);
        }
    }, [visible]);

    const fmtPx = useCallback(
        (px: number) => {
            if (formatPrice) return formatPrice(px);
            if (px >= 1000) return px.toFixed(1);
            if (px >= 1) return px.toFixed(4);
            if (px >= 0.01) return px.toFixed(5);
            return px.toFixed(8);
        },
        [formatPrice]
    );

    const getBubbleKey = (row: TradeBubbleRow): string =>
        `${row.time}|${row.trade_time_ms}|${row.side}|${row.price}`;

    const drawBubbles = useCallback(() => {
        if (pulseTimerRef.current !== null) {
            clearTimeout(pulseTimerRef.current);
            pulseTimerRef.current = null;
        }
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const parent = canvas.parentElement;
        const cssW = parent?.clientWidth || canvas.clientWidth || 0;
        const cssH = parent?.clientHeight || canvas.clientHeight || 0;
        if (cssW <= 0 || cssH <= 0) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const rows = dataRef.current;
        if (!visible || !chart || !series || !rows || rows.length === 0) {
            hitCacheRef.current = { bubbles: [], paneW: cssW, paneH: cssH };
            return;
        }

        try {
            const timeScale = chart.timeScale();
            const plotLeft = Math.max(4, leftOffsetRef.current + 2);
            const plotRight = dpDockedRightRef.current
                ? Math.max(plotLeft + 60, cssW - 182)
                : cssW - 6;
            const dark = isDarkRef.current;
            const userScale = scaleRef.current;
            const nowMs = Date.now();

            const rawVisible: { row: TradeBubbleRow; x: number; y: number; metric: number }[] = [];
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const rawX = timeScale.timeToCoordinate(row.time as any);
                const rawY = series.priceToCoordinate(row.price);
                if (rawX === null || rawY === null) continue;
                const x = Number(rawX);
                const y = Number(rawY);
                if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
                if (x < plotLeft - 36 || x > plotRight + 36 || y < -36 || y > cssH + 36) continue;

                const metric = row.notional_usd > 0 ? row.notional_usd : row.volume;
                rawVisible.push({ row, x, y, metric });
            }

            // 1. Auto-Dynamic Volume Threshold (suppresses low-impact noise while preserving Whales & fresh live prints)
            const activeFilter = noiseFilterModeRef.current;
            let filteredVisible = rawVisible;
            if (activeFilter !== 'all' && rawVisible.length > 16) {
                const sortedMetrics = rawVisible.map((v) => v.metric).sort((a, b) => a - b);
                const pct =
                    activeFilter === 'whale'
                        ? 0.72
                        : rawVisible.length > 65
                          ? 0.55
                          : rawVisible.length > 28
                            ? 0.38
                            : 0;
                if (pct > 0) {
                    const floor = computePercentile(sortedMetrics, pct);
                    filteredVisible = rawVisible.filter((v) => {
                        if (v.row.tier === 'whale' || v.row.tier === 'institutional') return true;
                        if (v.row.live_detected_at && nowMs - v.row.live_detected_at < 5000) return true;
                        return v.metric >= floor;
                    });
                }
            }

            // 2. Dynamic LOD (spatial clustering when zoomed out or dense; full granular detail when zoomed in)
            let visibleBars = 80;
            try {
                const lr = timeScale.getVisibleLogicalRange();
                if (lr && Number.isFinite(lr.from) && Number.isFinite(lr.to)) {
                    visibleBars = Math.max(1, lr.to - lr.from);
                }
            } catch {}

            const thermal = isThermalGuardActive();
            const shouldCluster =
                lodEnabledRef.current &&
                (visibleBars > (thermal ? 45 : 65) || filteredVisible.length > (thermal ? 28 : 42));
            const mergeDistPx = shouldCluster
                ? Math.min(28, Math.max(12, Math.round((visibleBars - 50) * 0.14 + (filteredVisible.length > 60 ? 6 : 0))))
                : 0;
            const mergeDistSq = mergeDistPx * mergeDistPx;

            interface WorkingBubble {
                row: TradeBubbleRow;
                x: number;
                y: number;
                metric: number;
                mergedCount: number;
            }

            let working: WorkingBubble[];
            if (mergeDistPx > 0 && filteredVisible.length > 1) {
                // Seed clusters from highest-notional bubbles first so whale anchors stay centered
                const sortedDesc = [...filteredVisible].sort((a, b) => b.metric - a.metric);
                const clusters: WorkingBubble[] = [];
                for (let i = 0; i < sortedDesc.length; i++) {
                    const item = sortedDesc[i];
                    let target: WorkingBubble | null = null;
                    for (let c = 0; c < clusters.length; c++) {
                        const cl = clusters[c];
                        if (cl.row.side !== item.row.side) continue;
                        const dx = cl.x - item.x;
                        const dy = cl.y - item.y;
                        if (dx * dx + dy * dy <= mergeDistSq) {
                            target = cl;
                            break;
                        }
                    }
                    if (!target) {
                        clusters.push({
                            row: { ...item.row },
                            x: item.x,
                            y: item.y,
                            metric: item.metric,
                            mergedCount: 1,
                        });
                    } else {
                        const totalVol = target.row.volume + item.row.volume;
                        const totalNotional = target.row.notional_usd + item.row.notional_usd;
                        const weightA = Math.max(1e-9, target.metric);
                        const weightB = Math.max(1e-9, item.metric);
                        const totalWeight = weightA + weightB;
                        const vwapPrice =
                            totalVol > 0
                                ? (target.row.price * target.row.volume + item.row.price * item.row.volume) / totalVol
                                : target.row.price;
                        const nextTier =
                            (TIER_RANK[item.row.tier || 'block'] || 1) > (TIER_RANK[target.row.tier || 'block'] || 1)
                                ? item.row.tier
                                : target.row.tier;
                        target.x = (target.x * weightA + item.x * weightB) / totalWeight;
                        target.y = (target.y * weightA + item.y * weightB) / totalWeight;
                        target.metric = totalNotional > 0 ? totalNotional : totalVol;
                        target.mergedCount += 1;
                        target.row = {
                            ...target.row,
                            price: vwapPrice,
                            volume: totalVol,
                            notional_usd: totalNotional,
                            print_count: (target.row.print_count || 1) + (item.row.print_count || 1),
                            tier: nextTier,
                            z_score: Math.max(target.row.z_score || 0, item.row.z_score || 0),
                            trade_time_ms: Math.max(target.row.trade_time_ms || 0, item.row.trade_time_ms || 0),
                            live_detected_at:
                                target.row.live_detected_at && item.row.live_detected_at
                                    ? Math.max(target.row.live_detected_at, item.row.live_detected_at)
                                    : target.row.live_detected_at || item.row.live_detected_at,
                        };
                    }
                }
                working = clusters;
            } else {
                working = filteredVisible.map((v) => ({ ...v, mergedCount: 1 }));
            }

            const statsKey = `${rawVisible.length}:${working.length}:${mergeDistPx > 0 && working.length < filteredVisible.length ? 1 : 0}`;
            if (lastLodStatsRef.current !== statsKey) {
                lastLodStatsRef.current = statsKey;
                setLodStats({
                    raw: rawVisible.length,
                    shown: working.length,
                    merged: mergeDistPx > 0 && working.length < filteredVisible.length,
                });
            }

            let visibleMaxMetric = 0;
            for (let i = 0; i < working.length; i++) {
                if (working[i].metric > visibleMaxMetric) visibleMaxMetric = working[i].metric;
            }
            const maxMetric = Math.max(1, visibleMaxMetric);
            const placed: PlacedBubble[] = working.map(({ row, x, y, metric, mergedCount }) => {
                const sqrtNorm = Math.sqrt(Math.max(0, metric) / maxMetric);
                const radius = Math.max(7, Math.min(34, (7 + sqrtNorm * 26) * userScale));
                return { row, x, y, radius, mergedCount };
            });

            // Draw smallest bubbles first so largest whales stay prominent on top
            placed.sort((a, b) => a.radius - b.radius);

            ctx.save();
            ctx.beginPath();
            ctx.rect(plotLeft, 0, Math.max(10, plotRight - plotLeft), cssH);
            ctx.clip();

            let hasActivePulse = false;

            for (let i = 0; i < placed.length; i++) {
                const b = placed[i];
                const isBuy = b.row.side === 'buy';
                const isWhale = b.row.tier === 'whale';
                const isInst = b.row.tier === 'institutional';
                const printCount = b.row.print_count || 1;
                const isHovered = hoveredBubbleKeyRef.current === getBubbleKey(b.row);

                // Radial gradient body
                const grad = ctx.createRadialGradient(
                    b.x - b.radius * 0.28,
                    b.y - b.radius * 0.28,
                    b.radius * 0.12,
                    b.x,
                    b.y,
                    b.radius
                );
                if (isBuy) {
                    grad.addColorStop(0, isHoverAlpha(isHovered, isWhale, 'rgba(110, 231, 183, 0.72)', 'rgba(52, 211, 153, 0.52)'));
                    grad.addColorStop(0.65, isHoverAlpha(isHovered, isWhale, 'rgba(16, 185, 129, 0.45)', 'rgba(16, 185, 129, 0.30)'));
                    grad.addColorStop(1, 'rgba(5, 150, 105, 0.16)');
                } else {
                    grad.addColorStop(0, isHoverAlpha(isHovered, isWhale, 'rgba(253, 164, 175, 0.72)', 'rgba(251, 113, 133, 0.52)'));
                    grad.addColorStop(0.65, isHoverAlpha(isHovered, isWhale, 'rgba(244, 63, 94, 0.45)', 'rgba(244, 63, 94, 0.30)'));
                    grad.addColorStop(1, 'rgba(225, 29, 72, 0.16)');
                }

                ctx.beginPath();
                ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
                ctx.fillStyle = grad;
                ctx.fill();

                ctx.lineWidth = isHovered ? 2.2 : isWhale ? 1.8 : isInst ? 1.3 : 1;
                ctx.strokeStyle = isBuy
                    ? isHovered || isWhale
                        ? '#34d399'
                        : 'rgba(16, 185, 129, 0.85)'
                    : isHovered || isWhale
                      ? '#fb7185'
                      : 'rgba(244, 63, 94, 0.85)';
                ctx.stroke();

                // Concentric outer halo for Whales / Multi-Print Sweeps
                if (isWhale || printCount >= 2) {
                    ctx.beginPath();
                    ctx.arc(b.x, b.y, b.radius + 3.2, 0, Math.PI * 2);
                    ctx.lineWidth = isWhale ? 1.1 : 0.85;
                    ctx.setLineDash(printCount >= 2 ? [3, 2] : []);
                    ctx.strokeStyle = isBuy
                        ? 'rgba(52, 211, 153, 0.65)'
                        : 'rgba(251, 113, 133, 0.65)';
                    ctx.stroke();
                    ctx.setLineDash([]);
                }

                // Live sonar pulse animation for fresh WS whale detections
                if (b.row.live_detected_at && nowMs - b.row.live_detected_at < 3500) {
                    const age = (nowMs - b.row.live_detected_at) / 3500;
                    const pulseR = b.radius + 4 + age * 18;
                    const alpha = Math.max(0, 0.75 * (1 - age));
                    ctx.beginPath();
                    ctx.arc(b.x, b.y, pulseR, 0, Math.PI * 2);
                    ctx.lineWidth = 1.5;
                    ctx.strokeStyle = isBuy ? `rgba(52, 211, 153, ${alpha})` : `rgba(251, 113, 133, ${alpha})`;
                    ctx.stroke();
                    hasActivePulse = true;
                }

                // Center $Notional label inside sufficiently large bubbles
                if (showLabelsRef.current && b.radius >= 15) {
                    const lbl =
                        b.row.notional_usd > 0
                            ? formatCompactUsd(b.row.notional_usd)
                            : formatCompactOrderflowNumber(b.row.volume);
                    ctx.font = `700 ${b.radius >= 24 ? 10 : 9}px ui-monospace, SFMono-Regular, Menlo, monospace`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
                    ctx.fillText(lbl, b.x, b.y + 0.5);
                }

                // Sweep multi-print pill badge on top-right edge
                if (showLabelsRef.current && printCount >= 2 && b.radius >= 10) {
                    const badge = `×${printCount}`;
                    ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
                    const bw = ctx.measureText(badge).width + 6;
                    const bx = b.x + b.radius * 0.58;
                    const by = b.y - b.radius * 0.72;
                    ctx.fillStyle = isBuy ? 'rgba(6, 78, 59, 0.92)' : 'rgba(136, 19, 55, 0.92)';
                    ctx.beginPath();
                    ctx.roundRect(bx - bw / 2, by - 5.5, bw, 11, 3);
                    ctx.fill();
                    ctx.fillStyle = isBuy ? '#6ee7b7' : '#fda4af';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(badge, bx, by + 0.5);
                }
            }

            ctx.restore();
            hitCacheRef.current = { bubbles: placed, paneW: cssW, paneH: cssH };

            if (hasActivePulse && pulseTimerRef.current === null) {
                pulseTimerRef.current = setTimeout(() => {
                    pulseTimerRef.current = null;
                    drawBubbles();
                }, 90);
            }
        } catch (err) {
            console.error('Error in TradeBubbleChartRenderer:', err);
        }
    }, [chart, series, visible]);

    const requestDraw = useCallback(() => {
        const minFrameMs = isThermalGuardActive() ? 34 : 16.6;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const elapsed = now - lastDrawAtRef.current;

        const scheduleRaf = () => {
            if (rafIdRef.current !== null) return;
            rafIdRef.current = requestAnimationFrame(() => {
                rafIdRef.current = null;
                lastDrawAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
                drawBubbles();
            });
        };

        if (elapsed >= minFrameMs) {
            scheduleRaf();
        } else if (frameCapTimerRef.current === null) {
            frameCapTimerRef.current = setTimeout(() => {
                frameCapTimerRef.current = null;
                scheduleRaf();
            }, Math.max(1, Math.ceil(minFrameMs - elapsed)));
        }
    }, [drawBubbles]);

    const handleToggleLod = useCallback(() => {
        hoveredBubbleKeyRef.current = null;
        setHoveredHit(null);
        setSelectedHit(null);
        setLodEnabled((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('cosmo_trade_bubble_lod_v1', String(next));
            } catch {}
            return next;
        });
    }, []);

    const handleCycleNoiseFilter = useCallback(() => {
        hoveredBubbleKeyRef.current = null;
        setHoveredHit(null);
        setSelectedHit(null);
        setNoiseFilterMode((prev) => {
            const next: BubbleNoiseFilterMode = prev === 'auto' ? 'whale' : prev === 'whale' ? 'all' : 'auto';
            try {
                localStorage.setItem('cosmo_trade_bubble_filter_v1', next);
            } catch {}
            return next;
        });
    }, []);

    useEffect(() => {
        requestDraw();
    }, [
        data,
        meta,
        visible,
        isDark,
        leftAxisOffset,
        deltaProfileDockedRight,
        bubbleScale,
        showLabels,
        lodEnabled,
        noiseFilterMode,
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

        const findHitAtClientPos = (clientX: number, clientY: number): InteractiveBubbleHit | null => {
            const cache = hitCacheRef.current;
            if (!canvas) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;

            const maxHitX = dpDockedRightRef.current
                ? Math.max(leftOffsetRef.current + 60, cache.paneW - 182)
                : cache.paneW;
            if (x > maxHitX) return null;

            // Bubbles are sorted ascending by radius; reverse scan hits topmost/largest bubble first
            for (let i = cache.bubbles.length - 1; i >= 0; i--) {
                const b = cache.bubbles[i];
                const dx = x - b.x;
                const dy = y - b.y;
                if (dx * dx + dy * dy <= (b.radius + 4) * (b.radius + 4)) {
                    return { ...b, clientX: x, clientY: y, paneW: cache.paneW, paneH: cache.paneH };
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
            const hit = findHitAtClientPos(e.clientX, e.clientY);
            const nextKey = hit ? getBubbleKey(hit.row) : null;
            if (hoveredBubbleKeyRef.current !== nextKey) {
                hoveredBubbleKeyRef.current = nextKey;
                requestDraw();
            }
            setHoveredHit(hit);
        };
        const handlePointerLeave = () => {
            if (hoveredBubbleKeyRef.current !== null) {
                hoveredBubbleKeyRef.current = null;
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
            const hit = findHitAtClientPos(e.clientX, e.clientY);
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

        interactiveRoot?.addEventListener('pointerdown', handlePointerDown, { passive: true });
        interactiveRoot?.addEventListener('pointermove', handlePointerMove, { passive: true });
        interactiveRoot?.addEventListener('pointerleave', handlePointerLeave, { passive: true });
        interactiveRoot?.addEventListener('click', handleClick);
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
            window.removeEventListener('pointermove', handlePointerDrag);
            window.removeEventListener('keydown', handleKeyDown);
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            if (frameCapTimerRef.current !== null) {
                clearTimeout(frameCapTimerRef.current);
                frameCapTimerRef.current = null;
            }
            if (pulseTimerRef.current !== null) {
                clearTimeout(pulseTimerRef.current);
                pulseTimerRef.current = null;
            }
        };
    }, [chart, series, visible, requestDraw]);

    if (!visible || !chart || !series) return null;

    const hasData = Boolean(data && data.length > 0);
    const stackLevel = (deltaProfileDockedRight ? 1 : 0) + (footprintVisible ? 1 : 0);
    const pillBottomClass = stackLevel === 0 ? 'bottom-2' : stackLevel === 1 ? 'bottom-9' : 'bottom-16';
    const netDeltaUsd = meta?.net_delta_usd || 0;

    return (
        <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Compact Status Pill (dynamically stacks above DeltaProfile & Footprint pills) */}
            <div
                onClick={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                className={`absolute ${pillBottomClass} right-2 z-20 pointer-events-auto flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-mono shadow-sm ${
                    isDark
                        ? 'bg-slate-950/90 border-white/10 text-slate-200'
                        : 'bg-white/95 border-slate-200 text-slate-800'
                }`}
            >
                <span className="font-bold text-cyan-400">🫧 Blocks</span>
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
                        {meta?.reason || `No blocks above p${Math.round(meta?.percentile || 95)} yet`}
                    </span>
                ) : (
                    <>
                        <span className={`font-bold ${netDeltaUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            Net {netDeltaUsd >= 0 ? '+' : ''}{formatCompactUsd(netDeltaUsd)}
                        </span>
                        <span className="text-slate-400">
                            ({meta?.buy_count ?? 0}B/{meta?.sell_count ?? 0}S)
                        </span>
                        {(meta?.whale_count ?? 0) > 0 && (
                            <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                                {meta?.whale_count} WHALE
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={handleCycleNoiseFilter}
                            className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase transition-colors cursor-pointer ${
                                noiseFilterMode === 'auto'
                                    ? 'bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25'
                                    : noiseFilterMode === 'whale'
                                      ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                                      : 'bg-slate-500/15 text-slate-400 hover:bg-slate-500/25'
                            }`}
                            title="Cycle Volume Threshold Filter: AUTO (adaptive noise floor) → WHALE (high-impact only) → ALL"
                        >
                            {noiseFilterMode === 'auto' ? 'THR:AUTO' : noiseFilterMode === 'whale' ? 'THR:WHALE' : 'THR:ALL'}
                        </button>
                        <button
                            type="button"
                            onClick={handleToggleLod}
                            className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase transition-colors cursor-pointer ${
                                lodEnabled
                                    ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                                    : 'bg-slate-500/15 text-slate-400 hover:bg-slate-500/25'
                            }`}
                            title={
                                lodEnabled
                                    ? 'Dynamic LOD ON: merges nearby bubbles when zoomed out, full detail on zoom in. Click for RAW.'
                                    : 'Dynamic LOD OFF (RAW): showing every unmerged bubble. Click to enable Dynamic LOD.'
                            }
                        >
                            {lodEnabled
                                ? lodStats.merged
                                    ? `LOD ${lodStats.raw}→${lodStats.shown}`
                                    : 'LOD:ON'
                                : 'LOD:RAW'}
                        </button>
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title={meta?.entitlement_notice || 'Free tier: max 20 p95 bubbles'}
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
                            ? 'bg-[#070b14]/95 border-cyan-500/40 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(
                            leftAxisOffset + 8,
                            Math.min((deltaProfileDockedRight ? hoveredHit.paneW - 182 : hoveredHit.paneW) - 228, hoveredHit.clientX + 14)
                        ),
                        top: Math.max(8, Math.min(hoveredHit.paneH - 110, hoveredHit.clientY - 42)),
                    }}
                >
                    <div className="flex items-center justify-between gap-3 mb-0.5">
                        <span className={`font-bold ${hoveredHit.row.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {hoveredHit.row.side === 'buy' ? 'Aggressive Buy' : 'Aggressive Sell'} · {(hoveredHit.row.tier || 'block').toUpperCase()}
                        </span>
                        {(hoveredHit.mergedCount || 1) >= 2 ? (
                            <span className="px-1 rounded bg-cyan-500/20 text-cyan-300 font-bold">
                                LOD ×{hoveredHit.mergedCount}
                            </span>
                        ) : (hoveredHit.row.print_count || 1) >= 2 ? (
                            <span className="px-1 rounded bg-purple-500/20 text-purple-300 font-bold">
                                ×{hoveredHit.row.print_count} Sweep
                            </span>
                        ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-4">
                        <span className="font-bold text-slate-200">{formatCompactUsd(hoveredHit.row.notional_usd)}</span>
                        <span className="text-slate-400">@ {fmtPx(hoveredHit.row.price)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 mt-0.5 text-slate-400">
                        <span>Qty: {formatCompactOrderflowNumber(hoveredHit.row.volume)}</span>
                        {hoveredHit.row.z_score !== undefined && hoveredHit.row.z_score > 0 && (
                            <span className="text-amber-400 font-bold">+{hoveredHit.row.z_score.toFixed(1)}σ</span>
                        )}
                    </div>
                    <div className="mt-0.5 text-[9px] text-slate-500">
                        {hoveredHit.row.trade_time_ms
                            ? new Date(hoveredHit.row.trade_time_ms).toLocaleTimeString()
                            : ''} · Click for Bot / Alert
                    </div>
                </div>
            )}

            {/* Click Action Popover */}
            {selectedHit && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-56 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-cyan-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: Math.max(
                            leftAxisOffset + 8,
                            Math.min((deltaProfileDockedRight ? selectedHit.paneW - 182 : selectedHit.paneW) - 236, selectedHit.clientX + 12)
                        ),
                        top: Math.max(8, Math.min(selectedHit.paneH - 125, selectedHit.clientY - 45)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1.5">
                        <span className={`font-bold flex items-center gap-1 ${selectedHit.row.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            <Crosshair className="w-3 h-3" />
                            <span>
                                {formatCompactUsd(selectedHit.row.notional_usd)} @ {fmtPx(selectedHit.row.price)}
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
                                    onSyncToBot({
                                        targetPrice: selectedHit.row.price,
                                        side: selectedHit.row.side,
                                        notionalUsd: selectedHit.row.notional_usd,
                                        printCount: selectedHit.row.print_count || 1,
                                        tier: selectedHit.row.tier || 'block',
                                        bias: selectedHit.row.side === 'buy' ? 'long' : 'short',
                                    });
                                    setSelectedHit(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Block to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const sideLabel = selectedHit.row.side === 'buy' ? 'Whale Buy' : 'Whale Sell';
                                    onCreatePriceAlert(
                                        selectedHit.row.price,
                                        `${sideLabel} (${formatCompactUsd(selectedHit.row.notional_usd)})`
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

function isHoverAlpha(isHovered: boolean, isWhale: boolean, strong: string, soft: string): string {
    return isHovered || isWhale ? strong : soft;
}
