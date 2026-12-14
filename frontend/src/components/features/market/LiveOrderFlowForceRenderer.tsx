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
import type { LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';

export interface LiveOrderFlowForceRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    candlesRef: React.MutableRefObject<any[]>;
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null>;
    isDark?: boolean;
    isThermalGuard?: boolean;
    registerRedrawRef?: React.MutableRefObject<(() => void) | null>;
}

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

class LiveOrderFlowForcePaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: LiveOrderFlowForcePrimitive;

    constructor(primitive: LiveOrderFlowForcePrimitive) {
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

    private _drawChevronVector(
        ctx: CanvasRenderingContext2D,
        cx: number,
        cy: number,
        glyph: LiveOrderFlowForceSnapshot['arrowGlyph'],
        color: string
    ) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2.1;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const drawUpChev = (yOffset: number) => {
            ctx.beginPath();
            ctx.moveTo(cx - 4.8, cy + 2.2 + yOffset);
            ctx.lineTo(cx, cy - 2.6 + yOffset);
            ctx.lineTo(cx + 4.8, cy + 2.2 + yOffset);
            ctx.stroke();
        };

        const drawDownChev = (yOffset: number) => {
            ctx.beginPath();
            ctx.moveTo(cx - 4.8, cy - 2.2 + yOffset);
            ctx.lineTo(cx, cy + 2.6 + yOffset);
            ctx.lineTo(cx + 4.8, cy - 2.2 + yOffset);
            ctx.stroke();
        };

        if (glyph === '▲▲') {
            drawUpChev(-2.6);
            drawUpChev(2.6);
        } else if (glyph === '▲') {
            drawUpChev(0);
        } else if (glyph === '▼▼') {
            drawDownChev(-2.6);
            drawDownChev(2.6);
        } else if (glyph === '▼') {
            drawDownChev(0);
        } else {
            // Crisp neutral diamond
            ctx.beginPath();
            ctx.moveTo(cx, cy - 4.2);
            ctx.lineTo(cx + 4.2, cy);
            ctx.lineTo(cx, cy + 4.2);
            ctx.lineTo(cx - 4.2, cy);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const { chart, series, visible, candlesRef, liveForceRef, isDark, isThermalGuard } = this._primitive;
        if (!chart || !series || !visible || !candlesRef || !liveForceRef) return;

        const snap = liveForceRef.current;
        if (!snap || snap.sourceStatus === 'OFFLINE') return;

        const candles = candlesRef.current;
        if (!Array.isArray(candles) || candles.length === 0) return;

        const lastCandle = candles[candles.length - 1];
        if (!lastCandle || lastCandle.time === undefined || !Number.isFinite(Number(lastCandle.close))) return;

        const timeScale = chart.timeScale();
        if (!timeScale) return;

        const candleX = timeScale.timeToCoordinate(lastCandle.time as any);
        const candleY = series.priceToCoordinate(Number(lastCandle.close));
        if (candleX === null || candleY === null) return;
        if (candleX < -24 || candleX > width + 24 || candleY < -30 || candleY > height + 30) return;

        const isBuy = snap.dominanceSide === 'buyers';
        const isSell = snap.dominanceSide === 'sellers';
        const isStrong = snap.strength === 'strong';
        const intensity = clamp(Math.abs(snap.netScore) / 100, 0.15, 1);

        // Directional palette
        const accentColor = isBuy
            ? (isDark ? '#10b981' : '#059669')
            : isSell
                ? (isDark ? '#f43f5e' : '#e11d48')
                : (isDark ? '#94a3b8' : '#475569');
        const accentBright = isBuy
            ? (isDark ? '#34d399' : '#047857')
            : isSell
                ? (isDark ? '#fb7185' : '#be123c')
                : (isDark ? '#cbd5e1' : '#334155');
        const borderRgba = isBuy
            ? `rgba(16, 185, 129, ${(0.38 + intensity * 0.48).toFixed(2)})`
            : isSell
                ? `rgba(244, 63, 94, ${(0.38 + intensity * 0.48).toFixed(2)})`
                : (isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.35)');
        const bgColor = isDark ? 'rgba(9, 12, 20, 0.88)' : 'rgba(255, 255, 255, 0.94)';
        const emblemBg = isBuy
            ? (isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.14)')
            : isSell
                ? (isDark ? 'rgba(244, 63, 94, 0.18)' : 'rgba(244, 63, 94, 0.14)')
                : (isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.12)');

        const netRounded = Math.round(snap.netScore);
        const primaryText = isBuy
            ? `BUYERS ${netRounded >= 0 ? '+' : ''}${netRounded}%`
            : isSell
                ? `SELLERS ${netRounded}%`
                : 'BALANCED';
        const subText = snap.subLabel || `AGG ${Math.round(snap.aggressiveScore)} · LMT ${Math.round(snap.limitScore)}`;

        const hasDualBadge = Boolean(snap.isAbsorption || snap.isConflict);
        const dualText =
            snap.regime === 'ABSORPTION_BULL'
                ? '⚡ BUY ABSORB'
                : snap.regime === 'ABSORPTION_BEAR'
                    ? '⚡ SELL ABSORB'
                    : '⚡ FIGHT';

        const primaryFont = '800 9.5px Inter, system-ui, sans-serif';
        const subFont = '600 8px ui-monospace, SFMono-Regular, monospace';
        const dualFont = '800 8.5px Inter, system-ui, sans-serif';

        ctx.save();
        ctx.font = primaryFont;
        const primW = ctx.measureText(primaryText).width;
        ctx.font = subFont;
        const subW = ctx.measureText(subText).width;

        const emblemSize = 22;
        const padLeft = 5;
        const padRight = 8;
        const gap = 6;
        const textColW = Math.ceil(Math.max(primW, subW));
        const pillW = padLeft + emblemSize + gap + textColW + padRight;
        const pillH = 29;
        const dualH = 16;
        const totalH = hasDualBadge ? pillH + 4 + dualH : pillH;

        // Place cleanly to the right of the live candle; fall back to left side if right edge is tight
        const preferRightX = candleX + 14;
        const dockRight = preferRightX + pillW <= width - 8;
        const pillX = dockRight
            ? preferRightX
            : clamp(candleX - pillW - 14, 8, Math.max(8, width - pillW - 8));
        const pillCenterY = clamp(candleY, totalH / 2 + 10, Math.max(totalH / 2 + 10, height - totalH / 2 - 10));
        const pillTop = Math.round(pillCenterY - totalH / 2);

        // Subtle leader line connecting live candle close to badge
        const leaderStartX = dockRight ? candleX + 4 : candleX - 4;
        const leaderEndX = dockRight ? pillX - 1 : pillX + pillW + 1;
        if (Math.abs(leaderEndX - leaderStartX) >= 4 && Math.abs(leaderEndX - leaderStartX) <= 44) {
            ctx.save();
            ctx.setLineDash([2, 2]);
            ctx.strokeStyle = borderRgba;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(leaderStartX, candleY);
            ctx.lineTo(leaderEndX, pillTop + pillH / 2);
            ctx.stroke();
            ctx.restore();
        }

        // Soft radial aura glow scaled by |netScore| (skipped under thermal guard)
        if (!isThermalGuard && (isBuy || isSell)) {
            const glowCx = pillX + padLeft + emblemSize / 2;
            const glowCy = pillTop + pillH / 2;
            const auraR = (isStrong ? 22 : 16) + intensity * 6;
            const auraGrad = ctx.createRadialGradient(glowCx, glowCy, 2, glowCx, glowCy, auraR);
            const rgb = isBuy ? '16, 185, 129' : '244, 63, 94';
            auraGrad.addColorStop(0, `rgba(${rgb}, ${(0.22 + intensity * 0.24).toFixed(2)})`);
            auraGrad.addColorStop(1, `rgba(${rgb}, 0)`);
            ctx.fillStyle = auraGrad;
            ctx.beginPath();
            ctx.arc(glowCx, glowCy, auraR, 0, Math.PI * 2);
            ctx.fill();
        }

        // Glassmorphic main pill container
        this._drawRoundedRect(ctx, pillX, pillTop, pillW, pillH, 7);
        ctx.fillStyle = bgColor;
        ctx.fill();
        ctx.strokeStyle = borderRgba;
        ctx.lineWidth = isStrong ? 1.35 : 1;
        ctx.stroke();

        // Vector arrow emblem squircle
        const emX = pillX + padLeft;
        const emY = pillTop + Math.round((pillH - emblemSize) / 2);
        this._drawRoundedRect(ctx, emX, emY, emblemSize, emblemSize, 5);
        ctx.fillStyle = emblemBg;
        ctx.fill();
        ctx.strokeStyle = borderRgba;
        ctx.lineWidth = 0.8;
        ctx.stroke();

        this._drawChevronVector(ctx, emX + emblemSize / 2, emY + emblemSize / 2, snap.arrowGlyph, accentBright);

        // Primary label & micro AGG/LMT breakdown
        const textX = emX + emblemSize + gap;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = primaryFont;
        ctx.fillStyle = accentBright;
        ctx.fillText(primaryText, textX, pillTop + 10.5);

        ctx.font = subFont;
        ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.78)' : 'rgba(71, 85, 105, 0.85)';
        ctx.fillText(subText, textX, pillTop + 21);

        // Live source dot on top-right corner of main pill
        const dotColor =
            snap.sourceStatus === 'FULL'
                ? '#10b981'
                : snap.sourceStatus === 'AGG_ONLY'
                    ? '#22d3ee'
                    : '#a78bfa';
        ctx.fillStyle = dotColor;
        ctx.beginPath();
        ctx.arc(pillX + pillW - 5.5, pillTop + 5.5, 2, 0, Math.PI * 2);
        ctx.fill();

        // Dual Absorption / Fight Pill underneath primary badge
        if (hasDualBadge) {
            ctx.font = dualFont;
            const dualTextW = ctx.measureText(dualText).width;
            const dualW = Math.min(pillW, Math.ceil(dualTextW + 14));
            const dualX = pillX;
            const dualY = pillTop + pillH + 4;

            const isBuyAbs = snap.regime === 'ABSORPTION_BULL';
            const isSellAbs = snap.regime === 'ABSORPTION_BEAR';
            const dualBg = isBuyAbs
                ? (isDark ? 'rgba(8, 51, 68, 0.92)' : 'rgba(236, 254, 255, 0.96)')
                : isSellAbs
                    ? (isDark ? 'rgba(120, 53, 15, 0.92)' : 'rgba(255, 251, 235, 0.96)')
                    : (isDark ? 'rgba(113, 63, 18, 0.90)' : 'rgba(254, 249, 195, 0.96)');
            const dualBorder = isBuyAbs
                ? (isDark ? 'rgba(34, 211, 238, 0.80)' : 'rgba(6, 182, 212, 0.70)')
                : isSellAbs
                    ? (isDark ? 'rgba(251, 146, 60, 0.82)' : 'rgba(234, 88, 12, 0.72)')
                    : (isDark ? 'rgba(250, 204, 21, 0.80)' : 'rgba(202, 138, 4, 0.70)');
            const dualFg = isBuyAbs
                ? (isDark ? '#67e8f9' : '#0e7490')
                : isSellAbs
                    ? (isDark ? '#fdba74' : '#c2410c')
                    : (isDark ? '#fde047' : '#a16207');

            this._drawRoundedRect(ctx, dualX, dualY, dualW, dualH, 4.5);
            ctx.fillStyle = dualBg;
            ctx.fill();
            ctx.strokeStyle = dualBorder;
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = dualFg;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(dualText, dualX + 7, dualY + dualH / 2 + 0.5);
        }

        // Subtle direction bar along left edge of main pill
        ctx.fillStyle = accentColor;
        this._drawRoundedRect(ctx, pillX, pillTop + 5, 2.5, pillH - 10, 1.5);
        ctx.fill();

        ctx.restore();
    }
}

class LiveOrderFlowForcePaneView implements IPrimitivePaneView {
    private _renderer: LiveOrderFlowForcePaneRenderer;

    constructor(primitive: LiveOrderFlowForcePrimitive) {
        this._renderer = new LiveOrderFlowForcePaneRenderer(primitive);
    }

    zOrder(): 'top' | 'bottom' | 'normal' {
        return 'top';
    }

    renderer(): IPrimitivePaneRenderer {
        return this._renderer;
    }
}

class LiveOrderFlowForcePrimitive implements ISeriesPrimitive {
    chart: IChartApi | null = null;
    series: ISeriesApi<'Candlestick'> | null = null;
    visible: boolean = false;
    candlesRef: React.MutableRefObject<any[]> | null = null;
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null> | null = null;
    isDark: boolean = true;
    isThermalGuard: boolean = false;

    private _requestUpdate?: () => void;
    private _paneView: LiveOrderFlowForcePaneView;

    constructor() {
        this._paneView = new LiveOrderFlowForcePaneView(this);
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

export const LiveOrderFlowForceRenderer: React.FC<LiveOrderFlowForceRendererProps> = React.memo(({
    chart,
    series,
    visible,
    candlesRef,
    liveForceRef,
    isDark = true,
    isThermalGuard = false,
    registerRedrawRef,
}) => {
    const primitiveRef = useRef<LiveOrderFlowForcePrimitive | null>(null);

    useEffect(() => {
        if (!chart || !series || isChartDisposed(chart)) return;

        const primitive = new LiveOrderFlowForcePrimitive();
        primitiveRef.current = primitive;

        try {
            series.attachPrimitive(primitive);
        } catch (err) {
            console.warn('LiveOrderFlowForceRenderer attachPrimitive skipped:', err);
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
        primitive.liveForceRef = liveForceRef;
        primitive.isDark = isDark;
        primitive.isThermalGuard = isThermalGuard;
        primitive.updateAllViews();
    }, [chart, series, visible, candlesRef, liveForceRef, isDark, isThermalGuard]);

    return null;
});
