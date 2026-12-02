import React, { useEffect, useRef } from 'react';
import {
    IChartApi,
    ISeriesApi,
    ISeriesPrimitive,
    IPrimitivePaneView,
    IPrimitivePaneRenderer,
    SeriesAttachedParameter,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import type { EmaCloudData } from '../../../utils/emaPro';

interface EmaCloudRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: EmaCloudData | null;
}

class EmaCloudPrimitiveRenderer implements IPrimitivePaneRenderer {
    private _primitive: EmaCloudPrimitive;

    constructor(primitive: EmaCloudPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        target.useMediaCoordinateSpace((scope) => {
            this._drawContent(scope.context, scope.mediaSize.width, scope.mediaSize.height);
        });
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const chart = this._primitive.chart;
        const series = this._primitive.series;
        const data = this._primitive.data;

        if (!chart || isChartDisposed(chart) || !series || !data) return;
        if (width <= 0 || height <= 0) return;

        const timeScale = chart.timeScale();
        const priceScale = series.priceScale();
        if (!timeScale || !priceScale) return;

        const toX = (time: any): number | null => {
            try {
                const c = timeScale.timeToCoordinate(time);
                return c !== null && Number.isFinite(c) ? c : null;
            } catch {
                return null;
            }
        };

        const toY = (price: number): number | null => {
            try {
                const c = series.priceToCoordinate(price);
                return c !== null && Number.isFinite(c) ? c : null;
            } catch {
                return null;
            }
        };

        const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
                ctx.roundRect(x, y, w, h, r);
            } else {
                ctx.rect(x, y, w, h);
            }
        };

        ctx.save();

        // 1. Draw ATR Value / Overextension Bands (dashed indigo envelope)
        if (data.showAtrBand && data.atrBands.length >= 2) {
            const upperCoords: { x: number; y: number }[] = [];
            const lowerCoords: { x: number; y: number }[] = [];

            for (let i = 0; i < data.atrBands.length; i++) {
                const pt = data.atrBands[i];
                const x = toX(pt.time);
                if (x === null || x < -40 || x > width + 40) continue;
                const yU = toY(pt.upper);
                const yL = toY(pt.lower);
                if (yU !== null && yL !== null) {
                    upperCoords.push({ x, y: yU });
                    lowerCoords.push({ x, y: yL });
                }
            }

            if (upperCoords.length >= 2) {
                ctx.beginPath();
                ctx.moveTo(upperCoords[0].x, upperCoords[0].y);
                for (let i = 1; i < upperCoords.length; i++) {
                    ctx.lineTo(upperCoords[i].x, upperCoords[i].y);
                }
                for (let i = lowerCoords.length - 1; i >= 0; i--) {
                    ctx.lineTo(lowerCoords[i].x, lowerCoords[i].y);
                }
                ctx.closePath();
                ctx.fillStyle = 'rgba(99, 102, 241, 0.06)';
                ctx.fill();

                ctx.strokeStyle = 'rgba(99, 102, 241, 0.45)';
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 4]);

                ctx.beginPath();
                ctx.moveTo(upperCoords[0].x, upperCoords[0].y);
                for (let i = 1; i < upperCoords.length; i++) ctx.lineTo(upperCoords[i].x, upperCoords[i].y);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(lowerCoords[0].x, lowerCoords[0].y);
                for (let i = 1; i < lowerCoords.length; i++) ctx.lineTo(lowerCoords[i].x, lowerCoords[i].y);
                ctx.stroke();

                ctx.setLineDash([]);
            }
        }

        // 2. Draw Ribbon / MTF Trend Cloud (segmented by Bullish/Bearish crossover)
        if (data.showCloud && data.cloudPoints.length >= 2) {
            let segment: { x: number; yU: number; yL: number }[] = [];
            let currentBull = data.cloudPoints[0].isBullish;

            const flushSegment = (isBull: boolean) => {
                if (segment.length < 2) return;
                ctx.beginPath();
                ctx.moveTo(segment[0].x, segment[0].yU);
                for (let i = 1; i < segment.length; i++) {
                    ctx.lineTo(segment[i].x, segment[i].yU);
                }
                for (let i = segment.length - 1; i >= 0; i--) {
                    ctx.lineTo(segment[i].x, segment[i].yL);
                }
                ctx.closePath();
                ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)';
                ctx.fill();
            };

            for (let i = 0; i < data.cloudPoints.length; i++) {
                const pt = data.cloudPoints[i];
                const x = toX(pt.time);
                if (x === null || x < -40 || x > width + 40) continue;
                const yU = toY(pt.upper);
                const yL = toY(pt.lower);
                if (yU === null || yL === null) continue;

                if (pt.isBullish !== currentBull && segment.length > 0) {
                    segment.push({ x, yU, yL });
                    flushSegment(currentBull);
                    segment = [{ x, yU, yL }];
                    currentBull = pt.isBullish;
                } else {
                    segment.push({ x, yU, yL });
                }
            }
            flushSegment(currentBull);
        }

        // 3. Draw L2 Order Flow / Liquidation Confluence Tags right on matching MA levels
        const lines = data.telemetry?.lines || [];
        if (lines.length > 0 && width >= 180) {
            const drawnYs: number[] = [];
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (!line.confluence) continue;
                const y = toY(line.value);
                if (y === null || y < 12 || y > height - 12) continue;
                if (drawnYs.some(prev => Math.abs(prev - y) < 16)) continue;
                drawnYs.push(y);

                const badge = `${line.label} · 🧱 ${line.confluence.badgeText}`;
                const bw = ctx.measureText(badge).width + 10;
                const bh = 14;
                const bx = Math.max(8, width - bw - 12);
                const by = y - bh / 2;
                const isBuy = line.confluence.wallSide === 'buy';

                ctx.fillStyle = data.isDark ? 'rgba(9, 13, 22, 0.90)' : 'rgba(255, 255, 255, 0.95)';
                ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.7)' : 'rgba(244, 63, 94, 0.7)';
                ctx.lineWidth = 1;
                drawRoundedRect(bx, by, bw, bh, 3);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = isBuy ? '#10b981' : '#f43f5e';
                ctx.fillText(badge, bx + 5, y);
            }
        }

        ctx.restore();
    }
}

class EmaCloudPaneView implements IPrimitivePaneView {
    private _renderer: EmaCloudPrimitiveRenderer;

    constructor(primitive: EmaCloudPrimitive) {
        this._renderer = new EmaCloudPrimitiveRenderer(primitive);
    }

    zOrder(): 'bottom' {
        return 'bottom';
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

class EmaCloudPrimitive implements ISeriesPrimitive<any> {
    public chart: IChartApi | null = null;
    public series: ISeriesApi<'Candlestick'> | null = null;
    public data: EmaCloudData | null = null;

    private _requestUpdate?: () => void;
    private _paneViews: EmaCloudPaneView[];

    constructor(data: EmaCloudData | null) {
        this.data = data;
        this._paneViews = [new EmaCloudPaneView(this)];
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

    updateParams(data: EmaCloudData | null): void {
        this.data = data;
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

export const EmaCloudRenderer: React.FC<EmaCloudRendererProps> = ({ chart, series, data }) => {
    const primitiveRef = useRef<EmaCloudPrimitive | null>(null);

    useEffect(() => {
        if (!series || !chart || isChartDisposed(chart)) return;

        const primitive = new EmaCloudPrimitive(data);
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
            primitiveRef.current.updateParams(data);
        }
    }, [data]);

    return null;
};
