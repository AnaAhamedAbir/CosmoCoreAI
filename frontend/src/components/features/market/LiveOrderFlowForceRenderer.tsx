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
import {
    resolveIndicatorPillPlacement,
    type OccupiedTradePillBox,
} from '@/utils/chartPillCollision';

export interface LiveOrderFlowForceRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    showPreBreakout?: boolean;
    candlesRef: React.MutableRefObject<any[]>;
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null>;
    tradePillBoxesRef?: React.MutableRefObject<OccupiedTradePillBox[]>;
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
        const { chart, series, visible, showPreBreakout, candlesRef, liveForceRef, tradePillBoxesRef, isDark, isThermalGuard } = this._primitive;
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
        const bgColor = isDark ? 'rgba(9, 12, 20, 0.52)' : 'rgba(255, 255, 255, 0.70)';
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

        // Optional v2 Pre-Breakout & Candle Psychology pill (avoid duplicating ABSORB text)
        const psych = showPreBreakout ? snap.psychology : null;
        let psychBadgeText = '';
        let psychTone: 'bull' | 'bear' | 'warn' | 'neutral' = 'neutral';
        let psychEarlyReady = false;
        if (psych && (psych.psychologyState !== 'BALANCED' || psych.preBreakoutDirection !== 'neutral')) {
            psychEarlyReady = Boolean(psych.earlyIgnitionReady);
            const isRedundantAbsorb =
                hasDualBadge &&
                (psych.psychologyState === 'ABSORBING_BULL' || psych.psychologyState === 'ABSORBING_BEAR');

            if (isRedundantAbsorb) {
                if (psych.preBreakoutDirection !== 'neutral') {
                    psychBadgeText = psych.preBreakoutLabel;
                    psychTone = psych.preBreakoutDirection === 'up' ? 'bull' : 'bear';
                } else if (psych.wallAction !== 'BALANCED' && psych.wallActionLabel) {
                    psychBadgeText = psych.wallActionLabel;
                    psychTone =
                        psych.wallAction === 'ASK_PULLING' || psych.wallAction === 'BID_RELOADING'
                            ? 'bull'
                            : 'bear';
                }
            } else if (psych.psychologyState !== 'BALANCED') {
                psychTone = psych.psychologyTone;
                const safeGlyph =
                    psych.psychologyState === 'IGNITION_BULL'
                        ? '▲'
                        : psych.psychologyState === 'IGNITION_BEAR'
                            ? '▼'
                            : psych.psychologyState === 'TRAPPED_SELLERS' || psych.psychologyState === 'TRAPPED_BUYERS'
                                ? '⚠'
                                : psych.psychologyState === 'ABSORBING_BULL' || psych.psychologyState === 'ABSORBING_BEAR'
                                    ? '◈'
                                    : '◇';
                if (psych.preBreakoutDirection === 'up') {
                    psychBadgeText = `${safeGlyph} ${psych.psychologyLabel} · BRK ${psych.breakoutUpProb}%`;
                } else if (psych.preBreakoutDirection === 'down') {
                    psychBadgeText = `${safeGlyph} ${psych.psychologyLabel} · BKD ${psych.breakdownDownProb}%`;
                } else {
                    psychBadgeText = `${safeGlyph} ${psych.psychologyLabel} · ${psych.breakoutUpProb}%`;
                }
            } else if (psych.preBreakoutDirection !== 'neutral') {
                psychBadgeText = psych.preBreakoutLabel;
                psychTone = psych.preBreakoutDirection === 'up' ? 'bull' : 'bear';
            }
        }
        const hasPsychBadge = psychBadgeText.length > 0;

        const primaryFont = '800 9.5px Inter, system-ui, sans-serif';
        const subFont = '600 8px ui-monospace, SFMono-Regular, monospace';
        const dualFont = '800 8.5px Inter, system-ui, sans-serif';
        const psychFont = '800 8px Inter, system-ui, sans-serif';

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
        const psychH = 16;
        let psychW = 0;
        if (hasPsychBadge) {
            ctx.font = psychFont;
            psychW = Math.min(Math.max(pillW + 24, 156), Math.ceil(ctx.measureText(psychBadgeText).width + 14));
        }
        const stackMaxW = Math.max(pillW, psychW);
        const totalH =
            pillH +
            (hasDualBadge ? 4 + dualH : 0) +
            (hasPsychBadge ? 4 + psychH : 0);

        // Place cleanly to the right of the live candle; flip left or nudge if colliding with active Manual Trade pills
        const preferRightX = candleX + 14;
        const defaultDockRight = preferRightX + stackMaxW <= width - 8;
        const desiredPillX = defaultDockRight
            ? preferRightX
            : clamp(candleX - stackMaxW - 14, 8, Math.max(8, width - stackMaxW - 8));
        const desiredTop = clamp(
            Math.round(candleY - pillH / 2),
            10,
            Math.max(10, height - totalH - 10)
        );
        const tradeBoxes = tradePillBoxesRef?.current ?? [];
        const stackPlacement = resolveIndicatorPillPlacement({
            desiredX: desiredPillX,
            desiredCenterY: desiredTop + totalH / 2,
            pillW: stackMaxW,
            pillH: totalH,
            canvasW: width,
            canvasH: height,
            tradeBoxes,
            preferredDodge: 'flip',
            anchorX: candleX,
            flipGap: 14,
            padX: 8,
            padY: 4,
            minX: 8,
            maxX: Math.max(8, width - stackMaxW - 8),
            minY: 10,
            maxY: Math.max(10, height - 10),
        });
        const dockRight = stackPlacement.x >= candleX;
        const pillX = dockRight
            ? stackPlacement.x
            : stackPlacement.x + (stackMaxW - pillW);
        const pillTop = Math.round(stackPlacement.centerY - totalH / 2);

        // Subtle leader line connecting live candle close to badge
        const leaderStartX = dockRight ? candleX + 4 : candleX - 4;
        const leaderEndX = dockRight ? pillX - 1 : pillX + pillW + 1;
        if (Math.abs(leaderEndX - leaderStartX) >= 4 && Math.abs(leaderEndX - leaderStartX) <= 64) {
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

        // Primary label & micro AGG/LMT breakdown (crisp text halo over translucent glass pill)
        const textX = emX + emblemSize + gap;
        ctx.save();
        ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.90)' : 'rgba(255, 255, 255, 0.88)';
        ctx.shadowBlur = 3;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = primaryFont;
        ctx.fillStyle = accentBright;
        ctx.fillText(primaryText, textX, pillTop + 10.5);

        ctx.font = subFont;
        ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.88)' : 'rgba(51, 65, 85, 0.92)';
        ctx.fillText(subText, textX, pillTop + 21);
        ctx.restore();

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
        let nextRowY = pillTop + pillH + 4;
        if (hasDualBadge) {
            ctx.font = dualFont;
            const dualTextW = ctx.measureText(dualText).width;
            const dualW = Math.min(pillW, Math.ceil(dualTextW + 14));
            const dualX = dockRight ? pillX : pillX + (pillW - dualW);
            const dualY = nextRowY;

            const isBuyAbs = snap.regime === 'ABSORPTION_BULL';
            const isSellAbs = snap.regime === 'ABSORPTION_BEAR';
            const dualBg = isBuyAbs
                ? (isDark ? 'rgba(8, 51, 68, 0.52)' : 'rgba(236, 254, 255, 0.72)')
                : isSellAbs
                    ? (isDark ? 'rgba(120, 53, 15, 0.52)' : 'rgba(255, 251, 235, 0.72)')
                    : (isDark ? 'rgba(113, 63, 18, 0.50)' : 'rgba(254, 249, 195, 0.72)');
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
            nextRowY += dualH + 4;
        }

        // V2 Pre-Breakout & Candle Psychology Pill
        if (hasPsychBadge) {
            ctx.font = psychFont;
            const pX = dockRight
                ? clamp(stackPlacement.x, 8, Math.max(8, width - psychW - 8))
                : clamp(stackPlacement.x + (stackMaxW - psychW), 8, Math.max(8, width - psychW - 8));
            const pY = nextRowY;

            const pBg = psychTone === 'bull'
                ? (isDark ? 'rgba(6, 78, 59, 0.52)' : 'rgba(236, 253, 245, 0.72)')
                : psychTone === 'bear'
                    ? (isDark ? 'rgba(136, 19, 55, 0.52)' : 'rgba(255, 241, 242, 0.72)')
                    : psychTone === 'warn'
                        ? (isDark ? 'rgba(120, 53, 15, 0.52)' : 'rgba(255, 251, 235, 0.72)')
                        : (isDark ? 'rgba(30, 41, 59, 0.50)' : 'rgba(241, 245, 249, 0.72)');
            const pBorder = psychTone === 'bull'
                ? (isDark ? 'rgba(52, 211, 153, 0.82)' : 'rgba(5, 150, 105, 0.72)')
                : psychTone === 'bear'
                    ? (isDark ? 'rgba(251, 113, 133, 0.82)' : 'rgba(225, 29, 72, 0.72)')
                    : psychTone === 'warn'
                        ? (isDark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(217, 119, 6, 0.72)')
                        : (isDark ? 'rgba(148, 163, 184, 0.50)' : 'rgba(100, 116, 139, 0.45)');
            const pFg = psychTone === 'bull'
                ? (isDark ? '#6ee7b7' : '#047857')
                : psychTone === 'bear'
                    ? (isDark ? '#fda4af' : '#be123c')
                    : psychTone === 'warn'
                        ? (isDark ? '#fde68a' : '#b45309')
                        : (isDark ? '#e2e8f0' : '#334155');

            this._drawRoundedRect(ctx, pX, pY, psychW, psychH, 4.5);
            ctx.fillStyle = pBg;
            ctx.fill();
            ctx.strokeStyle = pBorder;
            ctx.lineWidth = psychEarlyReady ? 1.4 : 1;
            ctx.stroke();

            ctx.fillStyle = pFg;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(psychBadgeText, pX + 7, pY + psychH / 2 + 0.5);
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
    showPreBreakout: boolean = true;
    candlesRef: React.MutableRefObject<any[]> | null = null;
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null> | null = null;
    tradePillBoxesRef: React.MutableRefObject<OccupiedTradePillBox[]> | null = null;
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
    showPreBreakout = true,
    candlesRef,
    liveForceRef,
    tradePillBoxesRef,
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
        primitive.showPreBreakout = showPreBreakout;
        primitive.candlesRef = candlesRef;
        primitive.liveForceRef = liveForceRef;
        primitive.tradePillBoxesRef = tradePillBoxesRef ?? null;
        primitive.isDark = isDark;
        primitive.isThermalGuard = isThermalGuard;
        primitive.updateAllViews();
    }, [chart, series, visible, showPreBreakout, candlesRef, liveForceRef, tradePillBoxesRef, isDark, isThermalGuard]);

    return null;
});
