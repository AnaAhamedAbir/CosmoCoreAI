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
import type { IchimokuProResult, IchimokuSignalEvent } from '../../../utils/ichimokuPro';

export interface IchimokuRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: IchimokuProResult | null;
    showTenkan?: boolean;
    showKijun?: boolean;
    showChikou?: boolean;
    showCloud?: boolean;
    cloudOpacity?: number;
    showSignals?: boolean;
    showTwists?: boolean;
    showPriceTags?: boolean;
    isThermalGuard?: boolean;
    formatPrice?: (price: number) => string;
}

interface IchimokuRenderOptions {
    showTenkan: boolean;
    showKijun: boolean;
    showChikou: boolean;
    showCloud: boolean;
    cloudOpacity: number;
    showSignals: boolean;
    showTwists: boolean;
    showPriceTags: boolean;
    isThermalGuard: boolean;
    formatPrice: (price: number) => string;
}

const defaultFormatPrice = (price: number): string => {
    if (!Number.isFinite(price)) return '---';
    const abs = Math.abs(price);
    if (abs === 0) return '0.00';
    if (abs < 0.0001) return price.toFixed(8);
    if (abs < 1) return price.toFixed(5);
    if (abs < 10) return price.toFixed(4);
    return price.toFixed(2);
};

interface PolySegment {
    isBull: boolean;
    top: { x: number; y: number }[];
    bottom: { x: number; y: number }[];
    minY: number;
    maxY: number;
}

class IchimokuRendererImpl implements IPrimitivePaneRenderer {
    private _primitive: IchimokuPrimitive;

    constructor(primitive: IchimokuPrimitive) {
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
        const proData = this._primitive.data;
        const opts = this._primitive.options;

        if (!chart || isChartDisposed(chart) || !series || !proData || proData.points.length === 0) return;
        if (width <= 0 || height <= 0) return;

        const timeScale = chart.timeScale();
        const priceScale = series.priceScale();
        if (!timeScale || !priceScale) return;

        let logicalRange: { from: number; to: number } | null = null;
        try {
            logicalRange = timeScale.getVisibleLogicalRange();
        } catch {
            return;
        }
        if (!logicalRange) return;

        const points = proData.points;
        const displacement = Math.max(1, proData.displacement || 26);
        const isDark = proData.isDark;

        // Institutional Light/Dark adaptive palette
        const palette = isDark
            ? {
                  tenkan: '#38bdf8', // Sky 400
                  kijun: '#fb923c', // Orange 400
                  chikou: 'rgba(167, 139, 250, 0.72)', // Violet 400
                  spanABorder: 'rgba(16, 185, 129, 0.68)', // Emerald 500
                  spanBBorder: 'rgba(244, 63, 94, 0.68)', // Rose 500
                  bullRgb: '16, 185, 129',
                  bearRgb: '244, 63, 94',
                  tagBg: 'rgba(9, 13, 22, 0.90)',
                  tagBorder: 'rgba(255, 255, 255, 0.14)',
                  textPrimary: '#f1f5f9',
                  bullSignal: '#34d399',
                  bearSignal: '#fb7185',
              }
            : {
                  tenkan: '#0284c7', // Sky 600
                  kijun: '#ea580c', // Orange 600
                  chikou: 'rgba(124, 58, 237, 0.70)', // Violet 600
                  spanABorder: 'rgba(5, 150, 105, 0.75)', // Emerald 600
                  spanBBorder: 'rgba(225, 29, 72, 0.75)', // Rose 600
                  bullRgb: '5, 150, 105',
                  bearRgb: '225, 29, 72',
                  tagBg: 'rgba(255, 255, 255, 0.94)',
                  tagBorder: 'rgba(15, 23, 42, 0.14)',
                  textPrimary: '#0f172a',
                  bullSignal: '#059669',
                  bearSignal: '#e11d48',
              };

        const barSpacing = width / Math.max(1, logicalRange.to - logicalRange.from);
        const lastIdx = points.length - 1;
        let lastKnownX: number | null = null;
        try {
            const c = timeScale.logicalToCoordinate(lastIdx as any);
            if (c !== null && Number.isFinite(c)) lastKnownX = c;
            else {
                const tc = timeScale.timeToCoordinate(points[lastIdx].time as any);
                if (tc !== null && Number.isFinite(tc)) lastKnownX = tc;
            }
        } catch {
            lastKnownX = null;
        }

        const getX = (idx: number): number | null => {
            try {
                if (idx >= 0 && idx < points.length) {
                    const tc = timeScale.timeToCoordinate(points[idx].time as any);
                    if (tc !== null && Number.isFinite(tc)) return tc;
                }
                const lc = timeScale.logicalToCoordinate(idx as any);
                if (lc !== null && Number.isFinite(lc)) return lc;
            } catch {
                // fallback below
            }
            if (lastKnownX !== null) {
                return lastKnownX + (idx - lastIdx) * barSpacing;
            }
            return null;
        };

        const toY = (price: number | null): number | null => {
            if (price === null || !Number.isFinite(price)) return null;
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

        // 1. Kumo (Cloud) with smooth polygon interpolation & Senkou Span A/B strokes
        if (opts.showCloud) {
            const cloudStart = Math.max(0, Math.floor(logicalRange.from) - displacement - 3);
            const cloudEnd = Math.min(points.length - 1, Math.ceil(logicalRange.to) - displacement + 3);

            if (cloudEnd >= cloudStart) {
                const kumoPts: {
                    idx: number;
                    x: number;
                    yA: number;
                    yB: number;
                    diff: number;
                }[] = [];

                for (let i = cloudStart; i <= cloudEnd; i++) {
                    const pt = points[i];
                    if (!pt || pt.senkouA === null || pt.senkouB === null) continue;
                    const x = getX(i + displacement);
                    const yA = toY(pt.senkouA);
                    const yB = toY(pt.senkouB);
                    if (x === null || yA === null || yB === null) continue;
                    kumoPts.push({
                        idx: i,
                        x,
                        yA,
                        yB,
                        diff: pt.senkouA - pt.senkouB,
                    });
                }

                if (kumoPts.length >= 2) {
                    const baseAlpha = Math.min(0.45, Math.max(0.05, opts.cloudOpacity));
                    const segments: PolySegment[] = [];

                    const createSeg = (isBull: boolean, first: { x: number; yA: number; yB: number }): PolySegment => ({
                        isBull,
                        top: [{ x: first.x, y: Math.min(first.yA, first.yB) }],
                        bottom: [{ x: first.x, y: Math.max(first.yA, first.yB) }],
                        minY: Math.min(first.yA, first.yB),
                        maxY: Math.max(first.yA, first.yB),
                    });

                    let currentSeg = createSeg(kumoPts[0].diff >= 0, kumoPts[0]);

                    for (let k = 1; k < kumoPts.length; k++) {
                        const prev = kumoPts[k - 1];
                        const curr = kumoPts[k];

                        // Break segment on non-adjacent index gap
                        if (curr.idx - prev.idx > 1) {
                            segments.push(currentSeg);
                            currentSeg = createSeg(curr.diff >= 0, curr);
                            continue;
                        }

                        const prevBull = prev.diff >= 0;
                        const currBull = curr.diff >= 0;

                        if (prevBull !== currBull) {
                            const denom = Math.abs(prev.diff) + Math.abs(curr.diff);
                            const t = denom > 0 ? Math.abs(prev.diff) / denom : 0.5;
                            const xCross = prev.x + (curr.x - prev.x) * t;
                            const yCross = prev.yA + (curr.yA - prev.yA) * t;

                            currentSeg.top.push({ x: xCross, y: yCross });
                            currentSeg.bottom.push({ x: xCross, y: yCross });
                            currentSeg.minY = Math.min(currentSeg.minY, yCross);
                            currentSeg.maxY = Math.max(currentSeg.maxY, yCross);
                            segments.push(currentSeg);

                            currentSeg = {
                                isBull: currBull,
                                top: [
                                    { x: xCross, y: yCross },
                                    { x: curr.x, y: Math.min(curr.yA, curr.yB) },
                                ],
                                bottom: [
                                    { x: xCross, y: yCross },
                                    { x: curr.x, y: Math.max(curr.yA, curr.yB) },
                                ],
                                minY: Math.min(yCross, curr.yA, curr.yB),
                                maxY: Math.max(yCross, curr.yA, curr.yB),
                            };
                        } else {
                            const topY = Math.min(curr.yA, curr.yB);
                            const botY = Math.max(curr.yA, curr.yB);
                            currentSeg.top.push({ x: curr.x, y: topY });
                            currentSeg.bottom.push({ x: curr.x, y: botY });
                            currentSeg.minY = Math.min(currentSeg.minY, topY);
                            currentSeg.maxY = Math.max(currentSeg.maxY, botY);
                        }
                    }
                    segments.push(currentSeg);

                    for (let s = 0; s < segments.length; s++) {
                        const seg = segments[s];
                        if (seg.top.length < 2) continue;
                        const firstX = seg.top[0].x;
                        const lastX = seg.top[seg.top.length - 1].x;
                        if (lastX < -40 || firstX > width + 40) continue;

                        ctx.beginPath();
                        ctx.moveTo(seg.top[0].x, seg.top[0].y);
                        for (let p = 1; p < seg.top.length; p++) {
                            ctx.lineTo(seg.top[p].x, seg.top[p].y);
                        }
                        for (let p = seg.bottom.length - 1; p >= 0; p--) {
                            ctx.lineTo(seg.bottom[p].x, seg.bottom[p].y);
                        }
                        ctx.closePath();

                        const rgb = seg.isBull ? palette.bullRgb : palette.bearRgb;
                        if (!opts.isThermalGuard && seg.maxY - seg.minY > 4) {
                            const grad = ctx.createLinearGradient(0, Math.max(0, seg.minY), 0, Math.min(height, seg.maxY));
                            if (seg.isBull) {
                                grad.addColorStop(0, `rgba(${rgb}, ${baseAlpha.toFixed(3)})`);
                                grad.addColorStop(1, `rgba(${rgb}, ${(baseAlpha * 0.48).toFixed(3)})`);
                            } else {
                                grad.addColorStop(0, `rgba(${rgb}, ${(baseAlpha * 0.48).toFixed(3)})`);
                                grad.addColorStop(1, `rgba(${rgb}, ${baseAlpha.toFixed(3)})`);
                            }
                            ctx.fillStyle = grad;
                        } else {
                            ctx.fillStyle = `rgba(${rgb}, ${baseAlpha.toFixed(3)})`;
                        }
                        ctx.fill();
                    }

                    // Stroke Senkou Span A and Senkou Span B boundaries smoothly
                    const strokeSpan = (useA: boolean, strokeColor: string) => {
                        ctx.strokeStyle = strokeColor;
                        ctx.lineWidth = 1.15;
                        ctx.setLineDash([]);
                        ctx.beginPath();
                        let started = false;
                        let prevIdx = -2;
                        for (let k = 0; k < kumoPts.length; k++) {
                            const kp = kumoPts[k];
                            const y = useA ? kp.yA : kp.yB;
                            if (!started || kp.idx - prevIdx > 1) {
                                ctx.moveTo(kp.x, y);
                                started = true;
                            } else {
                                ctx.lineTo(kp.x, y);
                            }
                            prevIdx = kp.idx;
                        }
                        if (started) ctx.stroke();
                    };

                    strokeSpan(true, palette.spanABorder);
                    strokeSpan(false, palette.spanBBorder);
                }
            }
        }

        // Helper for continuous lines with clean gap-breaking
        const lineStart = Math.max(0, Math.floor(logicalRange.from) - 3);
        const lineEnd = Math.min(points.length - 1, Math.ceil(logicalRange.to) + 3);

        const drawIndicatorLine = (
            selector: (i: number) => number | null,
            color: string,
            lineWidth: number,
            dash: number[] = []
        ) => {
            if (lineEnd < lineStart) return;
            ctx.strokeStyle = color;
            ctx.lineWidth = lineWidth;
            ctx.setLineDash(dash);
            ctx.beginPath();
            let started = false;
            for (let i = lineStart; i <= lineEnd; i++) {
                const val = selector(i);
                const x = getX(i);
                const y = toY(val);
                if (x === null || y === null) {
                    started = false;
                    continue;
                }
                if (!started) {
                    ctx.moveTo(x, y);
                    started = true;
                } else {
                    ctx.lineTo(x, y);
                }
            }
            if (started) ctx.stroke();
            ctx.setLineDash([]);
        };

        // 2. Chikou Span (Lagging Span)
        if (opts.showChikou) {
            drawIndicatorLine((i) => points[i]?.chikou ?? null, palette.chikou, 1.35, [3, 3]);
        }

        // 3. Kijun-sen (Base Line)
        if (opts.showKijun) {
            drawIndicatorLine((i) => points[i]?.kijun ?? null, palette.kijun, 1.7);
        }

        // 4. Tenkan-sen (Conversion Line)
        if (opts.showTenkan) {
            drawIndicatorLine((i) => points[i]?.tenkan ?? null, palette.tenkan, 1.5);
        }

        // 5. Kumo Twists & Institutional TK / Breakout Signal Badges
        if ((opts.showSignals || opts.showTwists) && proData.signals.length > 0) {
            let lastSignalLabelX = -1000;
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let s = 0; s < proData.signals.length; s++) {
                const sig: IchimokuSignalEvent = proData.signals[s];
                const isTwist = sig.kind === 'twist_bull' || sig.kind === 'twist_bear';
                if (isTwist && !opts.showTwists) continue;
                if (!isTwist && !opts.showSignals) continue;

                const plotIdx = sig.barIndex + sig.plotOffsetBars;
                if (plotIdx < logicalRange.from - 3 || plotIdx > logicalRange.to + 3) continue;

                const x = getX(plotIdx);
                const y = toY(sig.price);
                if (x === null || y === null || x < -20 || x > width + 20 || y < 8 || y > height - 8) continue;

                const isBull = sig.side === 'buy';
                const accent = isBull ? palette.bullSignal : palette.bearSignal;

                if (isTwist) {
                    // Subtle Kumo Twist diamond marker
                    ctx.save();
                    ctx.translate(x, y);
                    ctx.rotate(Math.PI / 4);
                    ctx.fillStyle = accent;
                    ctx.strokeStyle = palette.tagBg;
                    ctx.lineWidth = 1.2;
                    ctx.fillRect(-3.5, -3.5, 7, 7);
                    ctx.strokeRect(-3.5, -3.5, 7, 7);
                    ctx.restore();
                    continue;
                }

                // Cull dense signal badges horizontally to keep chart clean
                if (Math.abs(x - lastSignalLabelX) < 46 && sig.grade !== 'STRONG') continue;
                lastSignalLabelX = x;

                const yOff = isBull ? 14 : -14;
                const badgeY = Math.max(14, Math.min(height - 14, y + yOff));
                const textW = ctx.measureText(sig.label).width;
                const bw = textW + 10;
                const bh = 15;

                ctx.fillStyle = palette.tagBg;
                ctx.strokeStyle = accent;
                ctx.lineWidth = sig.grade === 'STRONG' ? 1.3 : 0.9;
                drawRoundedRect(x - bw / 2, badgeY - bh / 2, bw, bh, 4);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = accent;
                ctx.fillText(sig.label, x, badgeY + 0.5);
            }
        }

        // 6. Right-Edge / Future Line Price Tags & L2 Wall Confluence Pills
        if (opts.showPriceTags && width >= 240 && proData.telemetry) {
            const tel = proData.telemetry;
            const tags: {
                label: string;
                price: number;
                xAnchor: number | null;
                color: string;
                confluenceText?: string;
            }[] = [];

            const lastBarX = getX(lastIdx);
            const futureEndX = getX(lastIdx + displacement);

            if (opts.showTenkan && tel.tenkan !== null) {
                const lvl = tel.levels.find((l) => l.key === 'tenkan');
                tags.push({
                    label: 'T',
                    price: tel.tenkan,
                    xAnchor: lastBarX,
                    color: palette.tenkan,
                    confluenceText: lvl?.confluence?.badgeText,
                });
            }
            if (opts.showKijun && tel.kijun !== null) {
                const lvl = tel.levels.find((l) => l.key === 'kijun');
                tags.push({
                    label: 'K',
                    price: tel.kijun,
                    xAnchor: lastBarX,
                    color: palette.kijun,
                    confluenceText: lvl?.confluence?.badgeText,
                });
            }
            if (opts.showCloud && tel.cloudSpanA !== null) {
                const lvl = tel.levels.find((l) => l.key === 'spanA');
                if (lvl?.confluence) {
                    tags.push({
                        label: 'Span A',
                        price: tel.cloudSpanA,
                        xAnchor: lastBarX,
                        color: palette.spanABorder,
                        confluenceText: lvl.confluence.badgeText,
                    });
                }
            }
            if (opts.showCloud && tel.cloudSpanB !== null) {
                const lvl = tel.levels.find((l) => l.key === 'spanB');
                if (lvl?.confluence) {
                    tags.push({
                        label: 'Span B',
                        price: tel.cloudSpanB,
                        xAnchor: lastBarX,
                        color: palette.spanBBorder,
                        confluenceText: lvl.confluence.badgeText,
                    });
                }
            }
            if (opts.showCloud && tel.futureSpanA !== null) {
                tags.push({
                    label: 'Fut A',
                    price: tel.futureSpanA,
                    xAnchor: futureEndX,
                    color: palette.spanABorder,
                });
            }
            if (opts.showCloud && tel.futureSpanB !== null) {
                tags.push({
                    label: 'Fut B',
                    price: tel.futureSpanB,
                    xAnchor: futureEndX,
                    color: palette.spanBBorder,
                });
            }

            const placedYs: number[] = [];
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            for (let i = 0; i < tags.length; i++) {
                const tag = tags[i];
                const y = toY(tag.price);
                if (y === null || y < 14 || y > height - 14) continue;
                if (placedYs.some((py) => Math.abs(py - y) < 16)) continue;
                placedYs.push(y);

                const txt = tag.confluenceText
                    ? `${tag.label} ${opts.formatPrice(tag.price)} · 🧱 ${tag.confluenceText}`
                    : `${tag.label} ${opts.formatPrice(tag.price)}`;
                const tw = ctx.measureText(txt).width;
                const bw = tw + 10;
                const bh = 15;

                // Keep pill cleanly visible inside right side of canvas
                const preferredX = tag.xAnchor !== null ? tag.xAnchor + 6 : width - bw - 8;
                const bx = Math.max(8, Math.min(width - bw - 6, preferredX));
                const by = y - bh / 2;

                ctx.fillStyle = palette.tagBg;
                ctx.strokeStyle = tag.color;
                ctx.lineWidth = 1;
                drawRoundedRect(bx, by, bw, bh, 3);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = tag.color;
                ctx.fillText(txt, bx + 5, y + 0.5);
            }
        }

        ctx.restore();
    }
}

class IchimokuPaneView implements IPrimitivePaneView {
    private _renderer: IchimokuRendererImpl;

    constructor(primitive: IchimokuPrimitive) {
        this._renderer = new IchimokuRendererImpl(primitive);
    }

    zOrder(): 'bottom' {
        return 'bottom';
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

class IchimokuPrimitive implements ISeriesPrimitive<any> {
    public chart: IChartApi | null = null;
    public series: ISeriesApi<'Candlestick'> | null = null;
    public data: IchimokuProResult | null = null;
    public options: IchimokuRenderOptions;

    private _requestUpdate?: () => void;
    private _paneViews: IchimokuPaneView[];

    constructor(data: IchimokuProResult | null, options: IchimokuRenderOptions) {
        this.data = data;
        this.options = options;
        this._paneViews = [new IchimokuPaneView(this)];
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

    updateParams(data: IchimokuProResult | null, options: IchimokuRenderOptions): void {
        this.data = data;
        this.options = options;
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

export const IchimokuRenderer: React.FC<IchimokuRendererProps> = ({
    chart,
    series,
    data,
    showTenkan = true,
    showKijun = true,
    showChikou = true,
    showCloud = true,
    cloudOpacity = 0.18,
    showSignals = true,
    showTwists = true,
    showPriceTags = true,
    isThermalGuard = false,
    formatPrice = defaultFormatPrice,
}) => {
    const primitiveRef = useRef<IchimokuPrimitive | null>(null);
    const mountedChartRef = useRef<{ chart: IChartApi; series: ISeriesApi<'Candlestick'> } | null>(null);

    const options: IchimokuRenderOptions = {
        showTenkan,
        showKijun,
        showChikou,
        showCloud,
        cloudOpacity,
        showSignals,
        showTwists,
        showPriceTags,
        isThermalGuard,
        formatPrice,
    };

    useEffect(() => {
        if (!series || !chart || isChartDisposed(chart)) return;

        const primitive = new IchimokuPrimitive(data, options);
        primitiveRef.current = primitive;
        mountedChartRef.current = { chart, series };
        try {
            series.attachPrimitive(primitive);
        } catch {
            primitiveRef.current = null;
            mountedChartRef.current = null;
            return;
        }

        return () => {
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
            mountedChartRef.current = null;
        };
    }, [chart, series]);

    useEffect(() => {
        if (primitiveRef.current && mountedChartRef.current?.chart === chart && !isChartDisposed(chart)) {
            primitiveRef.current.updateParams(data, {
                showTenkan,
                showKijun,
                showChikou,
                showCloud,
                cloudOpacity,
                showSignals,
                showTwists,
                showPriceTags,
                isThermalGuard,
                formatPrice,
            });
        }
    }, [
        chart,
        data,
        showTenkan,
        showKijun,
        showChikou,
        showCloud,
        cloudOpacity,
        showSignals,
        showTwists,
        showPriceTags,
        isThermalGuard,
        formatPrice,
    ]);

    return null;
};
