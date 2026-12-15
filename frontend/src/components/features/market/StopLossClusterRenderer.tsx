import React, { useEffect, useRef } from 'react';
import type {
    IChartApi,
    ISeriesApi,
    ISeriesPrimitive,
    IPrimitivePaneView,
    IPrimitivePaneRenderer,
    SeriesAttachedParameter,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import type {
    StopLossClusterLevel,
    StopLossClusterMap,
    SweptStopLossEvent,
} from '@/utils/stopLossClusterModel';

export interface StopLossClusterRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    candlesRef: React.MutableRefObject<any[]>;
    slClustersRef: React.MutableRefObject<StopLossClusterMap | null>;
    isDark?: boolean;
    isThermalGuard?: boolean;
    formatPrice?: (price: number) => string;
    registerRedrawRef?: React.MutableRefObject<(() => void) | null>;
}

const defaultFormatPrice = (price: number): string => {
    if (!Number.isFinite(price)) return '0';
    if (price >= 1000) return price.toFixed(2);
    if (price >= 1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    return price.toFixed(7);
};

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}k`;
    return `$${val.toFixed(0)}`;
};

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

class StopLossClusterPaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: StopLossClusterPrimitive;

    constructor(primitive: StopLossClusterPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        target.useMediaCoordinateSpace((scope) => {
            this._drawContent(scope.context, scope.mediaSize.width, scope.mediaSize.height);
        });
    }

    private _drawRoundedRect(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        r: number
    ) {
        const radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const { chart, series, visible, slClustersRef, isDark, isThermalGuard } = this._primitive;
        if (!chart || !series || !visible || !slClustersRef) return;

        const map = slClustersRef.current;
        if (!map) return;

        const allClusters: StopLossClusterLevel[] = [
            ...(map.aboveClusters || []),
            ...(map.belowClusters || []),
        ];
        const sweeps: SweptStopLossEvent[] = Array.isArray(map.recentSweeps) ? map.recentSweeps : [];
        if (allClusters.length === 0 && sweeps.length === 0) return;

        // Keep pills neatly offset left of the TradingZone target rail on wide viewports
        const pillRightEdge = width >= 620 ? width - 148 : width - 10;
        const usedPillYs: number[] = [];
        const hasPillConflict = (y: number, minGap = 18): boolean =>
            usedPillYs.some((uy) => Math.abs(uy - y) < minGap);

        const pillFont = '700 8.5px Inter, system-ui, sans-serif';
        const buildupFont = '800 8px ui-monospace, SFMono-Regular, monospace';

        ctx.save();

        // 1. Draw Dual-Side Est. SL Cluster Heat-Bands & Pills
        for (let i = 0; i < allClusters.length; i++) {
            const c = allClusters[i];
            if (!c || !Number.isFinite(c.price)) continue;

            const yCenter = series.priceToCoordinate(c.price);
            if (yCenter === null || yCenter < 12 || yCenter > height - 12) continue;

            const yTopRaw = series.priceToCoordinate(c.bandTop);
            const yBotRaw = series.priceToCoordinate(c.bandBottom);
            const bandTop = yTopRaw !== null ? clamp(yTopRaw, 0, height) : clamp(yCenter - 4, 0, height);
            const bandBot = yBotRaw !== null ? clamp(yBotRaw, 0, height) : clamp(yCenter + 4, 0, height);
            const bandH = Math.max(5, Math.min(26, Math.abs(bandBot - bandTop)));
            const bandY = Math.round(yCenter - bandH / 2);

            const normInt = clamp((c.intensity || 25) / 100, 0.15, 1);
            const maxBandW = Math.min(270, width * 0.48);
            const bandW = clamp(72 + normInt * (maxBandW - 72), 68, maxBandW);
            const bandX1 = Math.max(4, width - 4 - bandW);
            const bandX2 = width - 4;

            const isShortSl = c.side === 'short_sl';

            // Horizontal heat-band fill (coral/rose above price, cyan/emerald below price)
            if (isThermalGuard) {
                ctx.fillStyle = isShortSl
                    ? (isDark ? `rgba(251, 113, 133, ${(0.08 + normInt * 0.12).toFixed(2)})` : `rgba(225, 29, 72, ${(0.06 + normInt * 0.10).toFixed(2)})`)
                    : (isDark ? `rgba(34, 211, 238, ${(0.08 + normInt * 0.12).toFixed(2)})` : `rgba(6, 182, 212, ${(0.06 + normInt * 0.10).toFixed(2)})`);
            } else {
                const grad = ctx.createLinearGradient(bandX1, 0, bandX2, 0);
                if (isShortSl) {
                    grad.addColorStop(0, 'rgba(251, 113, 133, 0)');
                    grad.addColorStop(0.45, isDark ? `rgba(245, 158, 11, ${(0.06 + normInt * 0.08).toFixed(2)})` : `rgba(217, 119, 6, ${(0.05 + normInt * 0.07).toFixed(2)})`);
                    grad.addColorStop(1, isDark ? `rgba(244, 63, 94, ${(0.14 + normInt * 0.18).toFixed(2)})` : `rgba(225, 29, 72, ${(0.11 + normInt * 0.14).toFixed(2)})`);
                } else {
                    grad.addColorStop(0, 'rgba(34, 211, 238, 0)');
                    grad.addColorStop(0.45, isDark ? `rgba(16, 185, 129, ${(0.06 + normInt * 0.08).toFixed(2)})` : `rgba(5, 150, 105, ${(0.05 + normInt * 0.07).toFixed(2)})`);
                    grad.addColorStop(1, isDark ? `rgba(34, 211, 238, ${(0.14 + normInt * 0.18).toFixed(2)})` : `rgba(8, 145, 178, ${(0.11 + normInt * 0.14).toFixed(2)})`);
                }
                ctx.fillStyle = grad;
            }
            ctx.fillRect(bandX1, bandY, bandX2 - bandX1, bandH);

            // Crisp dashed center stop-loss pocket line
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isShortSl
                ? (isDark ? `rgba(251, 113, 133, ${(0.42 + normInt * 0.42).toFixed(2)})` : `rgba(225, 29, 72, ${(0.40 + normInt * 0.40).toFixed(2)})`)
                : (isDark ? `rgba(34, 211, 238, ${(0.42 + normInt * 0.42).toFixed(2)})` : `rgba(8, 145, 178, ${(0.40 + normInt * 0.40).toFixed(2)})`);
            ctx.lineWidth = normInt >= 0.7 ? 1.35 : 1;
            ctx.beginPath();
            ctx.moveTo(bandX1 + 6, yCenter);
            ctx.lineTo(bandX2, yCenter);
            ctx.stroke();
            ctx.restore();

            // Compact Est. SL label pill + optional live build-up chip (`+$120k ↑`)
            if (!hasPillConflict(yCenter, 18)) {
                usedPillYs.push(yCenter);

                const mainText = `🎯 ${c.label}`;
                const buildupText = c.buildupLabel || '';

                ctx.font = pillFont;
                const mainW = Math.ceil(ctx.measureText(mainText).width + 12);
                let buildW = 0;
                if (buildupText) {
                    ctx.font = buildupFont;
                    buildW = Math.ceil(ctx.measureText(buildupText).width + 10);
                }
                const totalPillW = mainW + (buildW > 0 ? 4 + buildW : 0);
                const pillH = 16;
                const px = clamp(pillRightEdge - totalPillW, 8, Math.max(8, width - totalPillW - 8));
                const py = Math.round(yCenter - pillH / 2);

                const pillBg = isShortSl
                    ? (isDark ? 'rgba(69, 10, 26, 0.88)' : 'rgba(255, 241, 242, 0.94)')
                    : (isDark ? 'rgba(8, 47, 73, 0.88)' : 'rgba(236, 254, 255, 0.94)');
                const pillBorder = isShortSl
                    ? (isDark ? 'rgba(251, 113, 133, 0.68)' : 'rgba(225, 29, 72, 0.55)')
                    : (isDark ? 'rgba(34, 211, 238, 0.68)' : 'rgba(8, 145, 178, 0.55)');
                const pillFg = isShortSl
                    ? (isDark ? '#fda4af' : '#be123c')
                    : (isDark ? '#67e8f9' : '#0e7490');

                this._drawRoundedRect(ctx, px, py, mainW, pillH, 4);
                ctx.fillStyle = pillBg;
                ctx.fill();
                ctx.strokeStyle = pillBorder;
                ctx.lineWidth = 1;
                ctx.stroke();

                ctx.font = pillFont;
                ctx.fillStyle = pillFg;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(mainText, px + 6, yCenter + 0.5);

                if (buildW > 0) {
                    const bx = px + mainW + 4;
                    const bBg = isShortSl
                        ? (isDark ? 'rgba(120, 53, 15, 0.90)' : 'rgba(254, 243, 199, 0.95)')
                        : (isDark ? 'rgba(6, 78, 59, 0.90)' : 'rgba(209, 250, 229, 0.95)');
                    const bBorder = isShortSl
                        ? (isDark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.62)')
                        : (isDark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.62)');
                    const bFg = isShortSl
                        ? (isDark ? '#fde68a' : '#b45309')
                        : (isDark ? '#6ee7b7' : '#047857');

                    this._drawRoundedRect(ctx, bx, py, buildW, pillH, 4);
                    ctx.fillStyle = bBg;
                    ctx.fill();
                    ctx.strokeStyle = bBorder;
                    ctx.lineWidth = 1;
                    ctx.stroke();

                    ctx.font = buildupFont;
                    ctx.fillStyle = bFg;
                    ctx.fillText(buildupText, bx + 5, yCenter + 0.5);
                }
            }
        }

        // 2. Draw Recent Live Stop-Loss Sweeps (`💥 SL SWEPT` / `🪤 STOP-HUNT` / `🚀 SQUEEZE`)
        const nowMs = Date.now();
        let drawnSweeps = 0;
        for (let i = sweeps.length - 1; i >= 0 && drawnSweeps < 2; i--) {
            const sw = sweeps[i];
            if (!sw || !Number.isFinite(sw.price)) continue;
            if (nowMs - sw.sweptAtMs > 120_000) continue;

            const sy = series.priceToCoordinate(sw.price);
            if (sy === null || sy < 14 || sy > height - 14) continue;

            const isTrap = sw.classification === 'STOP_HUNT_TRAP';
            const isSqueeze = sw.classification === 'SQUEEZE_FUEL';
            const lineStroke = isTrap
                ? (isDark ? 'rgba(192, 132, 252, 0.78)' : 'rgba(147, 51, 234, 0.72)')
                : isSqueeze
                    ? (isDark ? 'rgba(52, 211, 153, 0.78)' : 'rgba(5, 150, 105, 0.72)')
                    : (isDark ? 'rgba(251, 191, 36, 0.75)' : 'rgba(217, 119, 6, 0.70)');

            const lineStartX = Math.max(8, width - Math.min(260, width * 0.45));
            ctx.save();
            ctx.setLineDash([2, 3]);
            ctx.strokeStyle = lineStroke;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(lineStartX, sy);
            ctx.lineTo(width - 6, sy);
            ctx.stroke();
            ctx.restore();

            if (!hasPillConflict(sy, 18)) {
                usedPillYs.push(sy);
                const sideWord = sw.side === 'short_sl' ? 'SHORT SL' : 'LONG SL';
                const usdStr = formatCompactUsd(sw.estimatedUsd);
                const tag = isTrap
                    ? `🪤 STOP-HUNT · Est. ${sideWord} ${usdStr}`
                    : isSqueeze
                        ? `🚀 SQUEEZE · Est. ${sideWord} ${usdStr}`
                        : `💥 ${sideWord} SWEPT · ${usdStr}`;

                ctx.font = pillFont;
                const tw = Math.min(width - 24, Math.ceil(ctx.measureText(tag).width + 14));
                const sx = clamp(pillRightEdge - tw, 8, Math.max(8, width - tw - 8));
                const py = Math.round(sy - 8);

                const sBg = isTrap
                    ? (isDark ? 'rgba(88, 28, 135, 0.92)' : 'rgba(243, 232, 255, 0.96)')
                    : isSqueeze
                        ? (isDark ? 'rgba(6, 78, 59, 0.92)' : 'rgba(236, 253, 245, 0.96)')
                        : (isDark ? 'rgba(120, 53, 15, 0.92)' : 'rgba(254, 243, 199, 0.96)');
                const sFg = isTrap
                    ? (isDark ? '#e9d5ff' : '#6b21a8')
                    : isSqueeze
                        ? (isDark ? '#6ee7b7' : '#047857')
                        : (isDark ? '#fde68a' : '#92400e');

                this._drawRoundedRect(ctx, sx, py, tw, 16, 4);
                ctx.fillStyle = sBg;
                ctx.fill();
                ctx.strokeStyle = lineStroke;
                ctx.lineWidth = 1.1;
                ctx.stroke();

                ctx.fillStyle = sFg;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(tag, sx + 7, sy + 0.5);
                drawnSweeps++;
            }
        }

        ctx.restore();
    }
}

class StopLossClusterPaneView implements IPrimitivePaneView {
    private _renderer: StopLossClusterPaneRenderer;

    constructor(primitive: StopLossClusterPrimitive) {
        this._renderer = new StopLossClusterPaneRenderer(primitive);
    }

    zOrder(): 'top' | 'bottom' | 'normal' {
        return 'normal';
    }

    renderer(): IPrimitivePaneRenderer {
        return this._renderer;
    }
}

class StopLossClusterPrimitive implements ISeriesPrimitive {
    chart: IChartApi | null = null;
    series: ISeriesApi<'Candlestick'> | null = null;
    visible: boolean = false;
    candlesRef: React.MutableRefObject<any[]> | null = null;
    slClustersRef: React.MutableRefObject<StopLossClusterMap | null> | null = null;
    isDark: boolean = true;
    isThermalGuard: boolean = false;
    formatPrice: (price: number) => string = defaultFormatPrice;

    private _requestUpdate?: () => void;
    private _paneView: StopLossClusterPaneView;

    constructor() {
        this._paneView = new StopLossClusterPaneView(this);
    }

    attached(param: SeriesAttachedParameter<any>) {
        this.chart = param.chart;
        this.series = param.series as ISeriesApi<'Candlestick'>;
        this._requestUpdate = param.requestUpdate;
    }

    detached() {
        this.chart = null;
        this.series = null;
        this._requestUpdate = undefined;
    }

    paneViews() {
        return [this._paneView];
    }

    updateAllViews() {
        this._requestUpdate?.();
    }
}

export const StopLossClusterRenderer: React.FC<StopLossClusterRendererProps> = React.memo(({
    chart,
    series,
    visible,
    candlesRef,
    slClustersRef,
    isDark = true,
    isThermalGuard = false,
    formatPrice = defaultFormatPrice,
    registerRedrawRef,
}) => {
    const primitiveRef = useRef<StopLossClusterPrimitive | null>(null);

    useEffect(() => {
        if (!chart || !series || isChartDisposed(chart)) return;

        const primitive = new StopLossClusterPrimitive();
        primitiveRef.current = primitive;

        try {
            series.attachPrimitive(primitive);
        } catch (err) {
            console.warn('StopLossClusterRenderer attachPrimitive skipped:', err);
        }

        if (registerRedrawRef) {
            registerRedrawRef.current = () => {
                primitiveRef.current?.updateAllViews();
            };
        }

        return () => {
            if (registerRedrawRef) {
                registerRedrawRef.current = null;
            }
            if (primitiveRef.current) {
                safeDetachPrimitive(chart, series, primitiveRef.current);
                primitiveRef.current = null;
            }
        };
    }, [chart, series, registerRedrawRef]);

    useEffect(() => {
        const primitive = primitiveRef.current;
        if (!primitive) return;

        primitive.visible = visible;
        primitive.candlesRef = candlesRef;
        primitive.slClustersRef = slClustersRef;
        primitive.isDark = isDark;
        primitive.isThermalGuard = isThermalGuard;
        primitive.formatPrice = formatPrice;
        primitive.updateAllViews();
    }, [chart, series, visible, candlesRef, slClustersRef, isDark, isThermalGuard, formatPrice]);

    return null;
});
