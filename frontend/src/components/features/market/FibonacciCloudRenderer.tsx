import React, { useEffect, useRef } from 'react';
import {
    IChartApi,
    ISeriesApi,
    ISeriesPrimitive,
    IPrimitivePaneView,
    IPrimitivePaneRenderer,
    SeriesAttachedParameter
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import type { FibonacciData, FibonacciLevel } from '../../../utils/autoFibo';

export type { FibonacciData, FibonacciLevel };

interface FibonacciCloudRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: FibonacciData | null;
    isDark?: boolean;
    formatPrice?: (price: number) => string;
}

const fallbackFormatPrice = (price: number): string => {
    if (!Number.isFinite(price)) return '---';
    const abs = Math.abs(price);
    if (abs === 0) return '0.00';
    if (abs < 0.0001) return price.toFixed(8);
    if (abs < 1) return price.toFixed(5);
    if (abs < 10) return price.toFixed(4);
    return price.toFixed(2);
};

class FibonacciCloudRendererImpl implements IPrimitivePaneRenderer {
    private _primitive: FibonacciCloudPrimitive;

    constructor(primitive: FibonacciCloudPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        target.useMediaCoordinateSpace((scope) => {
            const ctx = scope.context;
            this._drawContent(ctx, scope.mediaSize.width, scope.mediaSize.height);
        });
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const chart = this._primitive.chart;
        const series = this._primitive.series;
        const data = this._primitive.data;
        const isDark = this._primitive.isDark;
        const formatPrice = this._primitive.formatPrice;

        if (!chart || isChartDisposed(chart) || !series || !data || !data.levels?.length) return;
        if (width <= 0 || height <= 0) return;

        const timeScale = chart.timeScale();
        const priceScale = series.priceScale();
        if (!timeScale || !priceScale) return;

        const toX = (time: number): number | null => {
            try {
                const coord = timeScale.timeToCoordinate(time as any);
                return coord !== null && Number.isFinite(coord) ? coord : null;
            } catch {
                return null;
            }
        };

        const toY = (price: number): number | null => {
            try {
                const coord = series.priceToCoordinate(price);
                return coord !== null && Number.isFinite(coord) ? coord : null;
            } catch {
                return null;
            }
        };

        const { levels, zones = [], highest, lowest, highTime, lowTime } = data;
        const startTime = Math.min(highTime, lowTime);
        const rawXStart = toX(startTime);

        const xEnd = width;
        let resolvedDrawX = 0;
        if (rawXStart !== null) {
            resolvedDrawX = Math.max(0, rawXStart);
            if (resolvedDrawX >= width) return;
        } else {
            try {
                const visibleRange = timeScale.getVisibleRange();
                if (!visibleRange) return;
                const visFrom = Number(visibleRange.from);
                const visTo = Number(visibleRange.to);
                if (!Number.isFinite(visFrom) || !Number.isFinite(visTo)) return;
                if (visTo < startTime) return;
                if (visFrom >= startTime) {
                    resolvedDrawX = 0;
                } else {
                    const ratio = (startTime - visFrom) / Math.max(1, visTo - visFrom);
                    resolvedDrawX = Math.max(0, Math.min(width - 1, ratio * width));
                }
            } catch {
                return;
            }
        }
        const activeSpanWidth = Math.max(0, xEnd - resolvedDrawX);
        if (activeSpanWidth <= 1) return;

        const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
                ctx.roundRect(x, y, w, h, r);
            } else {
                ctx.rect(x, y, w, h);
            }
        };

        ctx.save();

        // 1. Draw Retracement Clouds (using base retracement bands without splitting GP/OTE)
        if (data.showCloud) {
            const retLevels = levels.filter(l => !l.isExtension && l.level <= 1 && l.level !== 0.65 && l.level !== 0.705);
            for (let i = 0; i < retLevels.length - 1; i++) {
                const current = retLevels[i];
                const next = retLevels[i + 1];
                if (!current.cloudColor || current.cloudColor === 'rgba(0,0,0,0)') continue;

                const y1 = toY(current.price);
                const y2 = toY(next.price);
                if (y1 === null || y2 === null) continue;

                const topY = Math.min(y1, y2);
                const botY = Math.max(y1, y2);
                if (botY < 0 || topY > height) continue;

                const clampedTop = Math.max(0, topY);
                const clampedBot = Math.min(height, botY);
                const rectH = clampedBot - clampedTop;
                if (rectH <= 0) continue;

                ctx.fillStyle = current.cloudColor;
                ctx.fillRect(resolvedDrawX, clampedTop, activeSpanWidth, rectH);
            }
        }

        // 2. Draw Highlighted Institutional Zones (Golden Pocket & ICT OTE)
        for (let z = 0; z < zones.length; z++) {
            const zone = zones[z];
            const yTop = toY(zone.topPrice);
            const yBot = toY(zone.bottomPrice);
            if (yTop === null || yBot === null) continue;

            const topY = Math.min(yTop, yBot);
            const botY = Math.max(yTop, yBot);
            if (botY < 0 || topY > height) continue;

            const clampedTop = Math.max(0, topY);
            const clampedBot = Math.min(height, botY);
            const rectH = clampedBot - clampedTop;
            if (rectH <= 0.5) continue;

            ctx.fillStyle = zone.fillColor;
            ctx.fillRect(resolvedDrawX, clampedTop, activeSpanWidth, rectH);

            ctx.strokeStyle = zone.borderColor;
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(resolvedDrawX, clampedTop, activeSpanWidth, rectH);
            ctx.setLineDash([]);

            if (rectH >= 12 && activeSpanWidth >= 110) {
                ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.fillStyle = zone.textColor;
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                ctx.fillText(zone.label, xEnd - 10, (clampedTop + clampedBot) / 2);
            }
        }

        // 3. Draw Fibonacci Lines, % Distance & Order Flow Confluence Badges (with label collision prevention)
        const isRightAlign = data.labelAlign === 'right';
        const curPx = data.currentPrice;
        const drawableLevels = levels
            .map((lvl) => ({ lvl, y: toY(lvl.price) }))
            .filter((item): item is { lvl: FibonacciLevel; y: number } => item.y !== null && item.y >= -20 && item.y <= height + 20);

        // Draw all horizontal lines first
        for (let i = 0; i < drawableLevels.length; i++) {
            const { lvl, y } = drawableLevels[i];
            const lineColor = !isDark && lvl.color.toLowerCase() === '#ffffff' ? '#0f172a' : lvl.color;
            ctx.beginPath();
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = lvl.isKeyLevel ? 1.5 : 1;
            ctx.setLineDash(lvl.isExtension ? [4, 4] : []);
            ctx.moveTo(resolvedDrawX, y);
            ctx.lineTo(xEnd, y);
            ctx.stroke();
        }
        ctx.setLineDash([]);

        // Draw labels prioritized by importance (Key levels & anchors first, then others) to avoid overlap
        if (width >= 90) {
            const prioritized = [...drawableLevels].sort((a, b) => {
                const pa = a.lvl.isKeyLevel || a.lvl.level === 0 || a.lvl.level === 1 || a.lvl.confluence ? 0 : 1;
                const pb = b.lvl.isKeyLevel || b.lvl.level === 0 || b.lvl.level === 1 || b.lvl.confluence ? 0 : 1;
                return pa - pb;
            });
            const drawnLabelYs: number[] = [];

            for (let i = 0; i < prioritized.length; i++) {
                const { lvl, y } = prioritized[i];
                if (drawnLabelYs.some(prevY => Math.abs(prevY - y) < 13)) continue;
                drawnLabelYs.push(y);

                const lineColor = !isDark && lvl.color.toLowerCase() === '#ffffff' ? '#0f172a' : lvl.color;
                const formattedPrice = formatPrice ? formatPrice(lvl.price) : fallbackFormatPrice(lvl.price);
                const titlePart = data.compactLabels ? lvl.shortTitle : (lvl.title || String(lvl.level));

                let pctPart = '';
                if (data.showPctDistance && curPx > 0 && Number.isFinite(curPx)) {
                    const pctDiff = ((lvl.price - curPx) / curPx) * 100;
                    const sign = pctDiff >= 0 ? '+' : '';
                    pctPart = ` · ${sign}${pctDiff.toFixed(2)}%`;
                }

                const label = `${titlePart} (${formattedPrice}${pctPart})`;
                ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
                const textWidth = ctx.measureText(label).width;

                const placeBelow = y < 18;
                const textY = placeBelow ? y + 3 : y - 3;
                ctx.textBaseline = placeBelow ? 'top' : 'bottom';
                ctx.textAlign = 'left';

                const labelX = isRightAlign
                    ? Math.max(8, xEnd - textWidth - 10)
                    : Math.max(8, Math.min(resolvedDrawX + 8, width - textWidth - 10));

                ctx.fillStyle = lineColor;
                ctx.fillText(label, labelX, textY);

                // Draw L2 Wall / Liquidation Confluence Pill
                if (lvl.confluence && activeSpanWidth >= 140) {
                    const badgeText = `🧱 ${lvl.confluence.badgeText}`;
                    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
                    const bw = ctx.measureText(badgeText).width + 10;
                    const bh = 14;
                    const bx = isRightAlign
                        ? Math.max(8, labelX - bw - 6)
                        : Math.min(width - bw - 8, labelX + textWidth + 8);

                    if (bx >= 6 && bx + bw <= width - 6) {
                        const by = placeBelow ? y + 2 : y - bh - 2;
                        const isBuyWall = lvl.confluence.wallSide === 'buy';
                        ctx.fillStyle = isDark ? 'rgba(10, 14, 23, 0.88)' : 'rgba(255, 255, 255, 0.94)';
                        ctx.strokeStyle = isBuyWall ? 'rgba(16, 185, 129, 0.7)' : 'rgba(244, 63, 94, 0.7)';
                        ctx.lineWidth = 1;
                        ctx.setLineDash([]);
                        drawRoundedRect(bx, by, bw, bh, 3);
                        ctx.fill();
                        ctx.stroke();

                        ctx.fillStyle = isBuyWall ? '#10b981' : '#f43f5e';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(badgeText, bx + 5, by + bh / 2);
                    }
                }
            }
        }

        // 4. Draw Diagonal Swing Anchor Line + Regime Tag
        const xHigh = toX(highTime);
        const yHigh = toY(highest);
        const xLow = toX(lowTime);
        const yLow = toY(lowest);

        if (xHigh !== null && yHigh !== null && xLow !== null && yLow !== null) {
            ctx.beginPath();
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(15, 23, 42, 0.45)';
            ctx.lineWidth = 1.25;
            ctx.moveTo(xHigh, yHigh);
            ctx.lineTo(xLow, yLow);
            ctx.stroke();
            ctx.setLineDash([]);

            const anchorX = Math.max(8, Math.min(width - 140, Math.min(xHigh, xLow)));
            const anchorY = data.isBullish ? Math.min(height - 20, yLow + 12) : Math.max(14, yHigh - 12);
            const tag = `${data.isBullish ? '▲ BULL' : '▼ BEAR'} ${data.anchorMode.toUpperCase()} · ${data.timeframeLabel}`;
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            const tagW = ctx.measureText(tag).width + 10;
            ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)';
            ctx.strokeStyle = data.isBullish ? 'rgba(16, 185, 129, 0.55)' : 'rgba(244, 63, 94, 0.55)';
            ctx.lineWidth = 1;
            drawRoundedRect(anchorX, anchorY - 7, tagW, 14, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = data.isBullish ? '#10b981' : '#f43f5e';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, anchorX + 5, anchorY);
        }

        ctx.restore();
    }
}

class FibonacciCloudPaneView implements IPrimitivePaneView {
    private _renderer: FibonacciCloudRendererImpl;

    constructor(primitive: FibonacciCloudPrimitive) {
        this._renderer = new FibonacciCloudRendererImpl(primitive);
    }

    zOrder(): 'bottom' {
        return 'bottom';
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

class FibonacciCloudPrimitive implements ISeriesPrimitive<any> {
    public chart: IChartApi | null = null;
    public series: ISeriesApi<'Candlestick'> | null = null;
    public data: FibonacciData | null = null;
    public isDark: boolean = true;
    public formatPrice?: (price: number) => string;

    private _requestUpdate?: () => void;
    private _paneViews: FibonacciCloudPaneView[];

    constructor(data: FibonacciData | null, isDark: boolean, formatPrice?: (price: number) => string) {
        this.data = data;
        this.isDark = isDark;
        this.formatPrice = formatPrice;
        this._paneViews = [new FibonacciCloudPaneView(this)];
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

    updateParams(data: FibonacciData | null, isDark: boolean, formatPrice?: (price: number) => string): void {
        this.data = data;
        this.isDark = isDark;
        this.formatPrice = formatPrice;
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

export const FibonacciCloudRenderer: React.FC<FibonacciCloudRendererProps> = ({
    chart,
    series,
    data,
    isDark = true,
    formatPrice,
}) => {
    const primitiveRef = useRef<FibonacciCloudPrimitive | null>(null);

    useEffect(() => {
        if (!series || !chart || isChartDisposed(chart)) return;

        const primitive = new FibonacciCloudPrimitive(data, isDark, formatPrice);
        primitiveRef.current = primitive;
        try {
            series.attachPrimitive(primitive);
        } catch {
            primitiveRef.current = null;
            return;
        }

        return () => {
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
        };
    }, [chart, series]);

    useEffect(() => {
        if (primitiveRef.current) {
            primitiveRef.current.updateParams(data, isDark, formatPrice);
        }
    }, [data, isDark, formatPrice]);

    return null;
};
