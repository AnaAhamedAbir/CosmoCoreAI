import React, { useEffect, useRef, useState, useCallback } from 'react';
import { IChartApi, ISeriesApi, LineSeries, LineStyle } from 'lightweight-charts';
import { Anchor, Bell, Crosshair, Lock, Pin, Zap } from 'lucide-react';
import { OrderFlowRenderSyncPrimitive } from '../OrderFlowRenderSyncPrimitive';
import { AnchoredVwapMeta, AnchoredVwapRow } from '@/hooks/useAnchoredVwap';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import toast from 'react-hot-toast';

export interface AnchoredVwapBotSyncAction {
    anchor: 'Session' | 'Daily' | 'Weekly';
    multiplier: number;
    vwapPrice: number;
    zScore: number;
    bias: 'long' | 'short' | 'auto';
}

interface AnchoredVWAPRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: AnchoredVwapRow[];
    meta?: AnchoredVwapMeta | null;
    loading?: boolean;
    error?: string | null;
    showBands?: boolean;
    isProUser?: boolean;
    leftAxisOffset?: number;
    deltaProfileDockedRight?: boolean;
    footprintVisible?: boolean;
    tradeBubblesVisible?: boolean;
    pickTrigger?: number;
    candlesReadyTick?: number;
    formatPrice?: (price: number) => string;
    onPickAnchorTime?: (anchorTimeSec: number) => void;
    onSyncToBot?: (action: AnchoredVwapBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

const ANCHOR_MODE_LABELS: Record<string, string> = {
    daily: 'Daily UTC',
    weekly: 'Weekly',
    swing_high: 'Swing High',
    swing_low: 'Swing Low',
    volume_spike: 'Vol Impulse',
    custom: 'Custom Pin',
};

export const AnchoredVWAPRenderer: React.FC<AnchoredVWAPRendererProps> = ({
    chart,
    series,
    visible,
    data = [],
    meta = null,
    loading = false,
    error = null,
    showBands = true,
    isProUser = false,
    leftAxisOffset = 0,
    deltaProfileDockedRight = false,
    footprintVisible = false,
    tradeBubblesVisible = false,
    pickTrigger = 0,
    candlesReadyTick = 0,
    formatPrice,
    onPickAnchorTime,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const attachedChartRef = useRef<IChartApi | null>(null);
    const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const upper1Ref = useRef<ISeriesApi<'Line'> | null>(null);
    const lower1Ref = useRef<ISeriesApi<'Line'> | null>(null);
    const upper2Ref = useRef<ISeriesApi<'Line'> | null>(null);
    const lower2Ref = useRef<ISeriesApi<'Line'> | null>(null);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const metaRef = useRef<AnchoredVwapMeta | null>(meta);
    metaRef.current = meta;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const formatPriceRef = useRef<((p: number) => string) | undefined>(formatPrice);
    formatPriceRef.current = formatPrice;

    const [pickMode, setPickMode] = useState<boolean>(false);
    const prevPickTriggerRef = useRef<number>(pickTrigger || 0);
    useEffect(() => {
        if (pickTrigger && pickTrigger !== prevPickTriggerRef.current) {
            prevPickTriggerRef.current = pickTrigger;
            if (isProUser && visible) setPickMode(true);
        }
    }, [pickTrigger, isProUser, visible]);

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

    const removeAllSeries = useCallback((targetChart: IChartApi | null) => {
        const refs = [vwapSeriesRef, upper1Ref, lower1Ref, upper2Ref, lower2Ref];
        for (let i = 0; i < refs.length; i++) {
            const s = refs[i].current;
            if (s && targetChart) {
                try {
                    targetChart.removeSeries(s);
                } catch {}
            }
            refs[i].current = null;
        }
        attachedChartRef.current = null;
    }, []);

    // Manage Lightweight Charts LineSeries lifecycle safely across chart re-creations
    useEffect(() => {
        if (!visible || !chart) {
            removeAllSeries(attachedChartRef.current || chart);
            return;
        }

        if (attachedChartRef.current && attachedChartRef.current !== chart) {
            removeAllSeries(attachedChartRef.current);
        }

        if (!vwapSeriesRef.current) {
            try {
                vwapSeriesRef.current = chart.addSeries(LineSeries, {
                    color: '#f59e0b',
                    lineWidth: 2,
                    crosshairMarkerVisible: true,
                    lastValueVisible: true,
                    priceLineVisible: false,
                });
                upper1Ref.current = chart.addSeries(LineSeries, {
                    color: 'rgba(56, 189, 248, 0.5)',
                    lineWidth: 1,
                    lineStyle: LineStyle.Dashed,
                    crosshairMarkerVisible: false,
                    lastValueVisible: false,
                    priceLineVisible: false,
                    autoscaleInfoProvider: () => null,
                });
                lower1Ref.current = chart.addSeries(LineSeries, {
                    color: 'rgba(56, 189, 248, 0.5)',
                    lineWidth: 1,
                    lineStyle: LineStyle.Dashed,
                    crosshairMarkerVisible: false,
                    lastValueVisible: false,
                    priceLineVisible: false,
                    autoscaleInfoProvider: () => null,
                });
                upper2Ref.current = chart.addSeries(LineSeries, {
                    color: 'rgba(244, 63, 94, 0.65)',
                    lineWidth: 1,
                    lineStyle: LineStyle.Dotted,
                    crosshairMarkerVisible: false,
                    lastValueVisible: false,
                    priceLineVisible: false,
                    autoscaleInfoProvider: () => null,
                });
                lower2Ref.current = chart.addSeries(LineSeries, {
                    color: 'rgba(16, 185, 129, 0.65)',
                    lineWidth: 1,
                    lineStyle: LineStyle.Dotted,
                    crosshairMarkerVisible: false,
                    lastValueVisible: false,
                    priceLineVisible: false,
                    autoscaleInfoProvider: () => null,
                });
                attachedChartRef.current = chart;
            } catch (err) {
                console.warn('[AnchoredVWAPRenderer] addSeries failed:', err);
                removeAllSeries(chart);
                return;
            }
        }

        const bandsVisible = Boolean(isProUser && showBands);
        upper1Ref.current?.applyOptions({ visible: bandsVisible });
        lower1Ref.current?.applyOptions({ visible: bandsVisible });
        upper2Ref.current?.applyOptions({ visible: bandsVisible });
        lower2Ref.current?.applyOptions({ visible: bandsVisible });

        try {
            if (!data || data.length === 0) {
                vwapSeriesRef.current?.setData([]);
                upper1Ref.current?.setData([]);
                lower1Ref.current?.setData([]);
                upper2Ref.current?.setData([]);
                lower2Ref.current?.setData([]);
                return;
            }

            // Strictly deduplicate & ascending-sort timestamps + filter finite values
            const dedup = new Map<number, AnchoredVwapRow>();
            for (let i = 0; i < data.length; i++) {
                const r = data[i];
                if (!r) continue;
                const t = Number(r.time);
                const v = Number(r.value);
                if (!Number.isFinite(t) || t <= 0 || !Number.isFinite(v) || v <= 0) continue;
                dedup.set(t, r);
            }
            const clean = Array.from(dedup.values()).sort((a, b) => a.time - b.time);

            vwapSeriesRef.current?.setData(clean.map((d) => ({ time: d.time as any, value: d.value })));
            if (bandsVisible) {
                upper1Ref.current?.setData(
                    clean.map((d) => ({ time: d.time as any, value: Number.isFinite(Number(d.upper1)) ? Number(d.upper1) : d.value }))
                );
                lower1Ref.current?.setData(
                    clean.map((d) => ({ time: d.time as any, value: Number.isFinite(Number(d.lower1)) ? Number(d.lower1) : d.value }))
                );
                upper2Ref.current?.setData(
                    clean.map((d) => ({ time: d.time as any, value: Number.isFinite(Number(d.upper2)) ? Number(d.upper2) : d.value }))
                );
                lower2Ref.current?.setData(
                    clean.map((d) => ({ time: d.time as any, value: Number.isFinite(Number(d.lower2)) ? Number(d.lower2) : d.value }))
                );
            } else {
                upper1Ref.current?.setData([]);
                lower1Ref.current?.setData([]);
                upper2Ref.current?.setData([]);
                lower2Ref.current?.setData([]);
            }
        } catch (err) {
            console.warn('[AnchoredVWAPRenderer] setData error:', err);
        }
    }, [chart, visible, data, showBands, isProUser, removeAllSeries]);

    useEffect(() => {
        return () => {
            removeAllSeries(attachedChartRef.current);
        };
    }, [removeAllSeries]);

    // Draw Anchor Pin Marker on Overlay Canvas
    const paintAnchorPin = useCallback(() => {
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

        const m = metaRef.current;
        if (!m || !m.anchor_time || !m.anchor_price) return;

        try {
            const x = chart.timeScale().timeToCoordinate(m.anchor_time as any);
            const y = series.priceToCoordinate(m.anchor_price);
            if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return;
            if (x < leftOffsetRef.current || x > cssW || y < -10 || y > cssH + 10) return;

            ctx.save();
            // Subtle vertical anchor guide
            ctx.beginPath();
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.moveTo(x, 0);
            ctx.lineTo(x, cssH);
            ctx.stroke();
            ctx.setLineDash([]);

            // Glowing Anchor Pin Circle
            ctx.beginPath();
            ctx.arc(x, y, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = isDarkRef.current ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#f59e0b';
            ctx.stroke();

            // Anchor Badge Tag
            const modeTag = ANCHOR_MODE_LABELS[m.anchor_mode] || 'Anchor';
            const badgeText = `⚓ ${modeTag}`;
            ctx.font = 'bold 9.5px monospace';
            const tw = ctx.measureText(badgeText).width;
            const padX = 5;
            const bw = tw + padX * 2;
            const bh = 15;
            const bx = Math.max(leftOffsetRef.current + 6, Math.min(cssW - bw - 6, x - bw / 2));
            const by = Math.max(4, y - 24);

            ctx.fillStyle = isDarkRef.current ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4);
            else ctx.rect(bx, by, bw, bh);
            ctx.fill();
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = '#fbbf24';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(badgeText, bx + padX, by + bh / 2 + 0.5);

            ctx.restore();
        } catch {}
    }, [chart, series, visible]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            paintAnchorPin();
        });
    }, [paintAnchorPin]);

    useEffect(() => {
        requestDraw();
    }, [meta, data, visible, isDark, leftAxisOffset, candlesReadyTick, requestDraw]);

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
                    paintAnchorPin();
                }, 'top');
                (series as any).attachPrimitive(attachedPrimitive);
            }
        } catch {
            attachedPrimitive = null;
        }

        const handleDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) requestDraw();
        };
        window.addEventListener('pointermove', handleDrag, { passive: true });

        return () => {
            observer.disconnect();
            timeScale.unsubscribeVisibleTimeRangeChange(requestDraw);
            timeScale.unsubscribeVisibleLogicalRangeChange(requestDraw);
            timeScale.unsubscribeSizeChange(requestDraw);
            window.removeEventListener('pointermove', handleDrag);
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
    }, [chart, series, visible, requestDraw, paintAnchorPin]);

    // Interactive Click-on-Chart Candle Picker Mode
    useEffect(() => {
        if (!pickMode || !visible || !chart || !onPickAnchorTime) return;

        const parseChartTime = (rawTime: any): number | null => {
            if (typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime > 0) {
                return rawTime > 1e11 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
            }
            if (rawTime && typeof rawTime === 'object' && 'year' in rawTime && 'month' in rawTime && 'day' in rawTime) {
                return Math.floor(Date.UTC(Number(rawTime.year), Number(rawTime.month) - 1, Number(rawTime.day)) / 1000);
            }
            return null;
        };

        const handleChartClick = (param: any) => {
            let targetTime: number | null = parseChartTime(param?.time);
            if (targetTime === null && param?.point?.x !== undefined) {
                try {
                    const coordTime = chart.timeScale().coordinateToTime(param.point.x);
                    targetTime = parseChartTime(coordTime);
                } catch {}
            }
            if (targetTime && targetTime > 0) {
                onPickAnchorTime(targetTime);
                setPickMode(false);
                toast.success(`⚓ Anchored VWAP pinned to ${new Date(targetTime * 1000).toLocaleString()}`);
            } else {
                toast('Click directly on a chart candle bar to anchor VWAP.', { icon: '📌' });
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setPickMode(false);
        };

        chart.subscribeClick(handleChartClick);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            try {
                chart.unsubscribeClick(handleChartClick);
            } catch {}
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [pickMode, visible, chart, onPickAnchorTime]);

    if (!visible || !chart || !series) return null;

    const fmtPx = (px: number) => (formatPriceRef.current ? formatPriceRef.current(px) : Number(px).toFixed(2));
    const currentVwap = meta?.current_vwap || (data.length ? data[data.length - 1].value : 0);
    const zScore = meta?.z_score ?? 0;
    const distPct = meta?.distance_pct ?? 0;
    const modeLabel = ANCHOR_MODE_LABELS[meta?.anchor_mode || 'daily'] || 'Daily UTC';
    const stackLevel =
        (deltaProfileDockedRight ? 1 : 0) + (footprintVisible ? 1 : 0) + (tradeBubblesVisible ? 1 : 0);
    const pillBottomClass =
        stackLevel === 0 ? 'bottom-2' : stackLevel === 1 ? 'bottom-9' : stackLevel === 2 ? 'bottom-16' : 'bottom-24';

    const regimeBadge = (() => {
        switch (meta?.regime) {
            case 'overbought_2sd':
                return { label: '+2σ OB', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' };
            case 'oversold_2sd':
                return { label: '-2σ OS', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
            case 'bullish_above':
                return { label: 'ABOVE', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
            case 'bearish_below':
                return { label: 'BELOW', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
            default:
                return { label: 'AT VWAP', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
        }
    })();

    return (
        <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
            <canvas ref={canvasRef} className="w-full h-full block" />

            {/* Pick Candle Mode Crosshair Banner */}
            {pickMode && (
                <div
                    className="absolute top-12 left-1/2 -translate-x-1/2 z-40 pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-mono font-black shadow-lg animate-pulse"
                    onClick={(e) => e.stopPropagation()}
                >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Click any candle on chart to anchor VWAP</span>
                    <button
                        type="button"
                        onClick={() => setPickMode(false)}
                        className="px-1.5 py-0.5 rounded bg-slate-950/20 hover:bg-slate-950/30 text-[10px] cursor-pointer"
                    >
                        Esc
                    </button>
                </div>
            )}

            {/* Bottom-Right Compact Anchored VWAP HUD Pill (stacked above DeltaProfile/Footprint/Blocks) */}
            <div
                onClick={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                className={`absolute ${pillBottomClass} right-2 z-20 pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold shadow-sm backdrop-blur-sm max-w-[calc(100%-24px)]`}
                style={{
                    backgroundColor: isDark ? 'rgba(9, 13, 24, 0.90)' : 'rgba(255, 255, 255, 0.95)',
                    borderColor: error ? 'rgba(244, 63, 94, 0.5)' : 'rgba(245, 158, 11, 0.45)',
                    color: isDark ? '#e2e8f0' : '#1e293b',
                }}
            >
                <Anchor className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="text-amber-400">AVWAP</span>
                <span className="text-[9.5px] text-slate-400">({modeLabel})</span>

                {loading && !data.length ? (
                    <span className="text-slate-400">Loading…</span>
                ) : error && !data.length ? (
                    <span className="text-rose-400 truncate max-w-[200px]">{error}</span>
                ) : currentVwap > 0 ? (
                    <>
                        <span className="text-amber-300 font-black">{fmtPx(currentVwap)}</span>
                        <span className={distPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {distPct >= 0 ? '+' : ''}
                            {distPct.toFixed(2)}%
                        </span>
                        <span className="text-cyan-400">
                            {zScore >= 0 ? '+' : ''}
                            {zScore.toFixed(2)}σ
                        </span>
                        <span className={`px-1 py-0.2 rounded border text-[8.5px] ${regimeBadge.cls}`}>
                            {regimeBadge.label}
                        </span>
                        {(meta?.live_ticks_merged ?? 0) > 0 && (
                            <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-400 text-[8.5px]">
                                LIVE
                            </span>
                        )}
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[8.5px]"
                                title={meta?.entitlement_notice || 'Free tier: Daily UTC anchor only'}
                            >
                                <Lock className="w-2.5 h-2.5" />
                                FREE
                            </span>
                        )}

                        <div className="flex items-center gap-1 pl-1 border-l border-slate-500/30">
                            {onPickAnchorTime && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!isProUser) {
                                            toast.error('Click-to-Pin Custom Anchored VWAP requires a Pro or Enterprise plan.');
                                            return;
                                        }
                                        setPickMode((prev) => !prev);
                                    }}
                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                        pickMode
                                            ? 'bg-amber-500 text-slate-950 font-black'
                                            : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400'
                                    }`}
                                    title="Pin VWAP anchor to any chart candle (Pro)"
                                >
                                    <Pin className="w-2.5 h-2.5" />
                                    <span>Pin</span>
                                </button>
                            )}
                            {onCreatePriceAlert && (
                                <button
                                    type="button"
                                    onClick={() => onCreatePriceAlert(currentVwap, `Anchored VWAP (${modeLabel})`)}
                                    className="p-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 cursor-pointer transition-colors"
                                    title="Set Sentinel Price Alert at current AVWAP"
                                >
                                    <Bell className="w-2.5 h-2.5" />
                                </button>
                            )}
                            {onSyncToBot && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const mappedAnchor: 'Session' | 'Daily' | 'Weekly' =
                                            meta?.anchor_mode === 'weekly' ? 'Weekly' : 'Daily';
                                        const bias: 'long' | 'short' | 'auto' =
                                            zScore <= -1.5 ? 'long' : zScore >= 1.5 ? 'short' : 'auto';
                                        onSyncToBot({
                                            anchor: mappedAnchor,
                                            multiplier: 2.0,
                                            vwapPrice: currentVwap,
                                            zScore,
                                            bias,
                                        });
                                    }}
                                    className="px-1.5 py-0.5 rounded flex items-center gap-0.5 bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 cursor-pointer transition-colors"
                                    title="Sync VWAP SD Confluence to WallHunter Bot (Pro)"
                                >
                                    <Zap className="w-2.5 h-2.5" />
                                    <span>Bot</span>
                                </button>
                            )}
                        </div>
                    </>
                ) : (
                    <span className="text-slate-400">{meta?.reason || 'No VWAP bars'}</span>
                )}
            </div>
        </div>
    );
};
