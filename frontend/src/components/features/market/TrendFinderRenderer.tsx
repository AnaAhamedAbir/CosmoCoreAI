import React, { useEffect, useRef } from 'react';
import {
    IChartApi,
    ISeriesApi,
    LineSeries,
    ISeriesPrimitive,
    IPrimitivePaneView,
    IPrimitivePaneRenderer,
    SeriesAttachedParameter,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { useTheme } from '@/context/ThemeContext';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import { isTrendConfidenceMet, TrendFinderCandle, TrendFinderResult } from '../../../utils/adaptiveTrendPro';

interface TrendFinderRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: TrendFinderResult | null;
    candles?: TrendFinderCandle[];
    visible?: boolean;
    threshold?: string;
    hideLowConfidenceTrend?: boolean;
    showSignals?: boolean;
    showHud?: boolean;
    topOffset?: number;
}

class TrendFinderPrimitiveRenderer implements IPrimitivePaneRenderer {
    private _primitive: TrendFinderPrimitive;

    constructor(primitive: TrendFinderPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        target.useMediaCoordinateSpace((scope) => {
            const ctx = scope.context;
            this._drawContent(ctx, scope.mediaSize.width, scope.mediaSize.height);
        });
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
        const chart = this._primitive.chart;
        const series = this._primitive.series;
        const data = this._primitive.data;
        const candles = this._primitive.candles;
        const visible = this._primitive.visible;
        const threshold = this._primitive.threshold;
        const hideLowConfidenceTrend = this._primitive.hideLowConfidenceTrend;
        const showSignals = this._primitive.showSignals;
        const showHud = this._primitive.showHud;
        const topOffset = this._primitive.topOffset;
        const isDark = this._primitive.isDark;

        if (!chart || !series || !visible || !data || data.points.length === 0) return;

        const timeScale = chart.timeScale();
        const priceScale = series.priceScale();
        if (!timeScale || !priceScale) return;

        const isBearish = data.trendDirection === 'bearish';
        const isBullish = data.trendDirection === 'bullish';
        const isMet = isTrendConfidenceMet(data.confidence, threshold);

        if (hideLowConfidenceTrend && !isMet) {
            return;
        }

        ctx.save();

        const accentColor = isBearish
            ? (isDark ? '#ef4444' : '#dc2626')
            : isBullish
                ? (isDark ? '#22c55e' : '#16a34a')
                : (isDark ? '#3b82f6' : '#2563eb');

        const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.lineTo(x + w - r, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + r);
            ctx.lineTo(x + w, y + h - r);
            ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
            ctx.lineTo(x + r, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - r);
            ctx.lineTo(x, y + r);
            ctx.quadraticCurveTo(x, y, x + r, y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        };

        // 1. Minimal fallback corner pill ONLY when floating Quant HUD is disabled
        if (!showHud) {
            const pillBg = isDark ? 'rgba(10, 14, 23, 0.80)' : 'rgba(255, 255, 255, 0.92)';
            const labelColor = isDark ? '#94a3b8' : '#475569';
            const badgeX = 12;
            const badgeY = Math.max(8, topOffset);
            const badgeHeight = 24;
            const padX = 8;
            const maxBadgeW = Math.max(140, width - badgeX * 2);
            const rStr = Number.isFinite(data.pearsonR) ? Math.abs(data.pearsonR).toFixed(2) : '0.00';
            const text = `TREND · ${data.trendDirection.toUpperCase()} · ${data.confidence.toUpperCase()} (R=${rStr}, ${data.period}p)`;

            ctx.font = '700 10px Inter, sans-serif';
            const tw = ctx.measureText(text).width;
            const bw = Math.min(maxBadgeW, Math.ceil(tw + padX * 2));
            ctx.fillStyle = pillBg;
            ctx.strokeStyle = isMet ? accentColor : (isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.14)');
            ctx.lineWidth = 1;
            drawRoundedRect(badgeX, badgeY, bw, badgeHeight, 6);
            ctx.fillStyle = isMet ? accentColor : labelColor;
            ctx.fillText(text, badgeX + padX, badgeY + 15.5, maxBadgeW - padX * 2);
        }

        // 2. Draw Channel Cloud (strictly paired coordinates)
        const cloudCoords: { x: number; yTop: number; yBot: number; yInTop: number | null; yInBot: number | null }[] = [];
        for (let i = 0; i < data.points.length; i++) {
            const pt = data.points[i];
            const x = timeScale.timeToCoordinate(pt.time as any);
            const yTop = series.priceToCoordinate(pt.upper);
            const yBot = series.priceToCoordinate(pt.lower);
            if (x !== null && yTop !== null && yBot !== null) {
                cloudCoords.push({
                    x,
                    yTop,
                    yBot,
                    yInTop: series.priceToCoordinate(pt.innerUpper),
                    yInBot: series.priceToCoordinate(pt.innerLower),
                });
            }
        }

        if (cloudCoords.length >= 2) {
            const opacity = isMet ? (isDark ? 0.20 : 0.14) : (isDark ? 0.08 : 0.06);
            ctx.fillStyle = isBearish
                ? `rgba(239, 68, 68, ${opacity})`
                : isBullish
                    ? `rgba(34, 197, 94, ${opacity})`
                    : `rgba(59, 130, 246, ${opacity})`;

            ctx.beginPath();
            ctx.moveTo(cloudCoords[0].x, cloudCoords[0].yTop);
            for (let i = 1; i < cloudCoords.length; i++) {
                ctx.lineTo(cloudCoords[i].x, cloudCoords[i].yTop);
            }
            for (let i = cloudCoords.length - 1; i >= 0; i--) {
                ctx.lineTo(cloudCoords[i].x, cloudCoords[i].yBot);
            }
            ctx.closePath();
            ctx.fill();

            // Subtle +/-1 sigma inner reference bands
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1;
            ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(71, 85, 105, 0.25)';

            ctx.beginPath();
            let startedInTop = false;
            for (const c of cloudCoords) {
                if (c.yInTop === null) continue;
                if (!startedInTop) {
                    ctx.moveTo(c.x, c.yInTop);
                    startedInTop = true;
                } else {
                    ctx.lineTo(c.x, c.yInTop);
                }
            }
            if (startedInTop) ctx.stroke();

            ctx.beginPath();
            let startedInBot = false;
            for (const c of cloudCoords) {
                if (c.yInBot === null) continue;
                if (!startedInBot) {
                    ctx.moveTo(c.x, c.yInBot);
                    startedInBot = true;
                } else {
                    ctx.lineTo(c.x, c.yInBot);
                }
            }
            if (startedInBot) ctx.stroke();
            ctx.restore();
        }

        // 3. Draw On-Chart Signal Markers (REV / PB / BRK)
        if (showSignals && data.signals.length > 0 && candles && candles.length > 0) {
            const candleByTime = new Map<string | number, TrendFinderCandle>();
            for (const c of candles) {
                if (c && c.time !== undefined && c.time !== null) {
                    const key = typeof c.time === 'number' ? c.time : String(c.time);
                    candleByTime.set(key, c);
                }
            }

            for (const sig of data.signals) {
                const key = typeof sig.time === 'number' ? sig.time : String(sig.time);
                const bar = candleByTime.get(key);
                const x = timeScale.timeToCoordinate(sig.time as any);
                if (x === null || x < -30 || x > width + 30) continue;

                const anchorPrice = sig.side === 'buy'
                    ? (bar && Number.isFinite(bar.low) ? Number(bar.low) : sig.entry)
                    : (bar && Number.isFinite(bar.high) ? Number(bar.high) : sig.entry);
                const y = series.priceToCoordinate(anchorPrice);
                if (y === null) continue;

                const isBuy = sig.side === 'buy';
                const markerColor = isBuy ? (isDark ? '#22c55e' : '#16a34a') : (isDark ? '#ef4444' : '#dc2626');
                const yOffset = isBuy ? y + 14 : y - 14;
                const shortLabel = sig.kind.split('_')[0]; // REV | PB | BRK
                const badgeTxt = sig.grade === 'A+' ? `${shortLabel}★` : shortLabel;

                // Triangle pointer
                ctx.fillStyle = markerColor;
                ctx.beginPath();
                if (isBuy) {
                    ctx.moveTo(x, y + 4);
                    ctx.lineTo(x - 4.5, y + 11);
                    ctx.lineTo(x + 4.5, y + 11);
                } else {
                    ctx.moveTo(x, y - 4);
                    ctx.lineTo(x - 4.5, y - 11);
                    ctx.lineTo(x + 4.5, y - 11);
                }
                ctx.closePath();
                ctx.fill();

                // Label pill
                ctx.font = 'bold 8.5px Inter, sans-serif';
                const txtW = ctx.measureText(badgeTxt).width;
                const pillW = txtW + 8;
                const pillH = 14;
                const pillX = x - pillW / 2;
                const pillY = isBuy ? yOffset : yOffset - pillH;

                ctx.fillStyle = isDark ? 'rgba(9, 11, 16, 0.88)' : 'rgba(255, 255, 255, 0.94)';
                ctx.strokeStyle = markerColor;
                ctx.lineWidth = 1;
                drawRoundedRect(pillX, pillY, pillW, pillH, 3);

                ctx.fillStyle = markerColor;
                ctx.textAlign = 'center';
                ctx.fillText(badgeTxt, x, pillY + 10);
                ctx.textAlign = 'left';
            }
        }

        ctx.restore();
    }
}

class TrendFinderPaneView implements IPrimitivePaneView {
    private _renderer: TrendFinderPrimitiveRenderer;

    constructor(primitive: TrendFinderPrimitive) {
        this._renderer = new TrendFinderPrimitiveRenderer(primitive);
    }

    zOrder(): 'bottom' {
        return 'bottom';
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

class TrendFinderPrimitive implements ISeriesPrimitive<any> {
    public chart: IChartApi | null = null;
    public series: ISeriesApi<'Candlestick'> | null = null;
    public data: TrendFinderResult | null = null;
    public candles: TrendFinderCandle[] = [];
    public visible: boolean = true;
    public threshold: string = 'Strong';
    public hideLowConfidenceTrend: boolean = false;
    public showSignals: boolean = true;
    public showHud: boolean = true;
    public topOffset: number = 10;
    public isDark: boolean = true;

    private _requestUpdate?: () => void;
    private _paneViews: TrendFinderPaneView[];

    constructor(
        data: TrendFinderResult | null,
        candles: TrendFinderCandle[],
        visible: boolean,
        threshold: string,
        hideLowConfidenceTrend: boolean,
        showSignals: boolean,
        showHud: boolean,
        topOffset: number,
        isDark: boolean
    ) {
        this.data = data;
        this.candles = candles;
        this.visible = visible;
        this.threshold = threshold;
        this.hideLowConfidenceTrend = hideLowConfidenceTrend;
        this.showSignals = showSignals;
        this.showHud = showHud;
        this.topOffset = topOffset;
        this.isDark = isDark;
        this._paneViews = [new TrendFinderPaneView(this)];
    }

    attached(param: SeriesAttachedParameter<any, any>): void {
        this.chart = param.chart as unknown as IChartApi;
        this.series = param.series as unknown as ISeriesApi<'Candlestick'>;
        this._requestUpdate = param.requestUpdate;
        this.requestUpdate();
    }

    detached(): void {
        this.chart = null;
        this.series = null;
        this._requestUpdate = undefined;
    }

    updateParams(
        data: TrendFinderResult | null,
        candles: TrendFinderCandle[],
        visible: boolean,
        threshold: string,
        hideLowConfidenceTrend: boolean,
        showSignals: boolean,
        showHud: boolean,
        topOffset: number,
        isDark: boolean
    ): void {
        this.data = data;
        this.candles = candles;
        this.visible = visible;
        this.threshold = threshold;
        this.hideLowConfidenceTrend = hideLowConfidenceTrend;
        this.showSignals = showSignals;
        this.showHud = showHud;
        this.topOffset = topOffset;
        this.isDark = isDark;
        this.requestUpdate();
    }

    requestUpdate(): void {
        this._requestUpdate?.();
    }

    updateAllViews(): void {}

    paneViews(): readonly IPrimitivePaneView[] {
        return this._paneViews;
    }
}

export const TrendFinderRenderer: React.FC<TrendFinderRendererProps> = ({
    chart,
    series,
    data,
    candles = [],
    visible = true,
    threshold = 'Strong',
    hideLowConfidenceTrend = false,
    showSignals = true,
    showHud = true,
    topOffset = 10,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const midlineRef = useRef<ISeriesApi<'Line'> | null>(null);
    const upperLineRef = useRef<ISeriesApi<'Line'> | null>(null);
    const lowerLineRef = useRef<ISeriesApi<'Line'> | null>(null);
    const initedRef = useRef<boolean>(false);
    const primitiveRef = useRef<TrendFinderPrimitive | null>(null);

    // Setup native LineSeries for Mid/Upper/Lower
    useEffect(() => {
        if (!chart || !series || isChartDisposed(chart)) return;

        if (!initedRef.current) {
            midlineRef.current = chart.addSeries(LineSeries, {
                color: '#3b82f6',
                lineWidth: 1,
                lastValueVisible: false,
                priceLineVisible: false,
                crosshairMarkerVisible: false,
            });

            upperLineRef.current = chart.addSeries(LineSeries, {
                color: '#22c55e',
                lineWidth: 1,
                lastValueVisible: false,
                priceLineVisible: false,
                crosshairMarkerVisible: false,
            });

            lowerLineRef.current = chart.addSeries(LineSeries, {
                color: '#ef4444',
                lineWidth: 1,
                lastValueVisible: false,
                priceLineVisible: false,
                crosshairMarkerVisible: false,
            });

            initedRef.current = true;
        }

        const primitive = new TrendFinderPrimitive(
            data,
            candles,
            visible,
            threshold,
            hideLowConfidenceTrend,
            showSignals,
            showHud,
            topOffset,
            isDark
        );
        primitiveRef.current = primitive;
        series.attachPrimitive(primitive);

        return () => {
            if (chart && !isChartDisposed(chart)) {
                if (midlineRef.current) {
                    try { chart.removeSeries(midlineRef.current); } catch {}
                }
                if (upperLineRef.current) {
                    try { chart.removeSeries(upperLineRef.current); } catch {}
                }
                if (lowerLineRef.current) {
                    try { chart.removeSeries(lowerLineRef.current); } catch {}
                }
            }
            midlineRef.current = null;
            upperLineRef.current = null;
            lowerLineRef.current = null;
            initedRef.current = false;
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
        };
    }, [chart, series]);

    useEffect(() => {
        if (primitiveRef.current) {
            primitiveRef.current.updateParams(
                data,
                candles,
                visible,
                threshold,
                hideLowConfidenceTrend,
                showSignals,
                showHud,
                topOffset,
                isDark
            );
        }

        const clearLines = () => {
            if (chart && isChartDisposed(chart)) return;
            midlineRef.current?.setData([]);
            upperLineRef.current?.setData([]);
            lowerLineRef.current?.setData([]);
        };

        if (!chart || isChartDisposed(chart) || !visible || !data || !initedRef.current) {
            clearLines();
            return;
        }

        const isMet = isTrendConfidenceMet(data.confidence, threshold);
        if (hideLowConfidenceTrend && !isMet) {
            clearLines();
            return;
        }

        try {
            const validPoints = data.points.filter((p) =>
                p && p.time !== undefined && p.time !== null &&
                Number.isFinite(p.value) &&
                Number.isFinite(p.upper) &&
                Number.isFinite(p.lower)
            );

            const deduplicated: typeof validPoints = [];
            const seenTimes = new Set<string | number>();

            for (const p of validPoints) {
                const key = typeof p.time === 'number' ? p.time : String(p.time);
                if (!seenTimes.has(key)) {
                    seenTimes.add(key);
                    deduplicated.push(p);
                }
            }

            deduplicated.sort((a, b) => {
                if (typeof a.time === 'number' && typeof b.time === 'number') {
                    return a.time - b.time;
                }
                return String(a.time).localeCompare(String(b.time));
            });

            if (deduplicated.length > 0) {
                midlineRef.current?.setData(deduplicated.map(p => ({ time: p.time as any, value: p.value })));
                upperLineRef.current?.setData(deduplicated.map(p => ({ time: p.time as any, value: p.upper })));
                lowerLineRef.current?.setData(deduplicated.map(p => ({ time: p.time as any, value: p.lower })));
            } else {
                clearLines();
            }
        } catch (err) {
            console.error('[TrendFinderRenderer] Error setting data:', err);
        }
    }, [chart, series, data, candles, visible, threshold, hideLowConfidenceTrend, showSignals, showHud, topOffset, isDark]);

    return null;
};
