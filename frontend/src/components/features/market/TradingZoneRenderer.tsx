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
import { useTheme } from '@/context/ThemeContext';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import type { TradingZoneMtfConfluence, TradingZoneResult } from '@/utils/tradingZonePro';
import type { SpikeNewsMarker } from '@/utils/spikeHazardEngine';
import {
    resolveIndicatorPillPlacement,
    type OccupiedTradePillBox,
    type PillScreenRect,
} from '@/utils/chartPillCollision';

export type TradingZoneVisualStyle = 'minimal' | 'clean' | 'pro';

export interface SpikeNewsHitBox {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    marker: SpikeNewsMarker;
}

interface TradingZoneRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: TradingZoneResult | null;
    mtfConfluence?: TradingZoneMtfConfluence | null;
    visible: boolean;
    showTargets?: boolean;
    showFakeouts?: boolean;
    showHistorical?: boolean;
    showHud?: boolean;
    showSpikeShield?: boolean;
    showSpikeNewsMarkers?: boolean;
    visualStyle?: TradingZoneVisualStyle;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    topOffset?: number;
    formatPrice?: (price: number) => string;
    tradePillBoxesRef?: React.MutableRefObject<OccupiedTradePillBox[]>;
    sharedIndicatorRectsRef?: React.MutableRefObject<{ rects: PillScreenRect[]; updatedAtMs: number }>;
    newsMarkerHitBoxesRef?: React.MutableRefObject<SpikeNewsHitBox[]>;
    registerRedrawRef?: React.MutableRefObject<(() => void) | null>;
}

const defaultFormatPrice = (price: number): string => {
    if (!Number.isFinite(price)) return '0';
    if (price >= 1000) return price.toFixed(2);
    if (price >= 1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    return price.toFixed(7);
};

class TradingZonePaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: TradingZonePrimitive;

    constructor(primitive: TradingZonePrimitive) {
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

    private _drawHatchedBand(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        canvasW: number,
        canvasH: number,
        strokeColor: string,
        spacing: number = 14
    ) {
        const cx1 = Math.max(0, x);
        const cy1 = Math.max(0, y);
        const cx2 = Math.min(canvasW, x + w);
        const cy2 = Math.min(canvasH, y + h);
        const cw = cx2 - cx1;
        const ch = cy2 - cy1;
        if (cw <= 2 || ch <= 2) return;
        const safeStep = Math.max(8, spacing);
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx1, cy1, cw, ch);
        ctx.clip();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let offset = -ch; offset < cw + ch; offset += safeStep) {
            ctx.moveTo(cx1 + offset, cy1 + ch);
            ctx.lineTo(cx1 + offset + ch, cy1);
        }
        ctx.stroke();
        ctx.restore();
    }

    private _drawPill(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        text: string,
        bgColor: string,
        borderColor: string,
        textColor: string,
        font: string = '700 9px Inter, system-ui, sans-serif',
        isDark: boolean = true,
        compact: boolean = false
    ) {
        ctx.save();
        ctx.font = font;
        const tw = ctx.measureText(text).width;
        const padX = compact ? 4.5 : 7;
        const h = compact ? 13 : 17;
        const radius = compact ? 4 : 5.5;
        const w = Math.ceil(tw + padX * 2);
        const top = y - h / 2;

        // Light translucent glass fill so candles behind stay clearly visible
        this._drawRoundedRect(ctx, x, top, w, h, radius);
        ctx.fillStyle = bgColor;
        ctx.fill();

        // Subtle top glass sheen highlight
        ctx.save();
        this._drawRoundedRect(ctx, x, top, w, h, radius);
        ctx.clip();
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.35)';
        ctx.fillRect(x, top, w, h * 0.45);
        ctx.restore();

        ctx.strokeStyle = borderColor;
        ctx.lineWidth = compact ? 0.75 : 0.9;
        ctx.stroke();

        // Crisp readable text with subtle backdrop halo over candles
        ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.85)' : 'rgba(255, 255, 255, 0.85)';
        ctx.shadowBlur = compact ? 2 : 3;
        ctx.fillStyle = textColor;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + padX, y + 0.4);
        ctx.restore();
        return w;
    }

    private _drawCornerBrackets(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        color: string,
        glowColor: string | null
    ) {
        const len = Math.min(13, Math.floor(w * 0.22), Math.floor(h * 0.35));
        if (len < 4) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'square';
        if (glowColor) {
            ctx.shadowColor = glowColor;
            ctx.shadowBlur = 7;
        }
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + len);
        ctx.lineTo(x, y);
        ctx.lineTo(x + len, y);
        // Top-right
        ctx.moveTo(x + w - len, y);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, y + len);
        // Bottom-left
        ctx.moveTo(x, y + h - len);
        ctx.lineTo(x, y + h);
        ctx.lineTo(x + len, y + h);
        // Bottom-right
        ctx.moveTo(x + w - len, y + h);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x + w, y + h - len);
        ctx.stroke();
        ctx.restore();
    }

    private _drawAlignedRailPill(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        title: string,
        priceText: string,
        bgColor: string,
        borderColor: string,
        textColor: string,
        font: string,
        alpha: number = 1,
        isDark: boolean = true,
        compact: boolean = false
    ) {
        ctx.save();
        if (alpha < 1) ctx.globalAlpha = alpha;
        const padLeft = compact ? 5.5 : 9;
        const padRight = compact ? 4.5 : 7;
        const h = compact ? 13 : 18;
        const top = y - h / 2;
        const r = compact ? 4 : 6;

        // Translucent frosted glass capsule (candles remain clearly visible underneath)
        this._drawRoundedRect(ctx, x, top, w, h, r);
        ctx.fillStyle = bgColor;
        ctx.fill();

        // Top gloss sheen + sleek left color accent bar
        ctx.save();
        this._drawRoundedRect(ctx, x, top, w, h, r);
        ctx.clip();
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.35)';
        ctx.fillRect(x, top, w, h * 0.44);
        ctx.fillStyle = borderColor;
        ctx.fillRect(x, top, compact ? 2 : 2.6, h);
        ctx.restore();

        // Crisp hairline rim border
        this._drawRoundedRect(ctx, x, top, w, h, r);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = compact ? 0.75 : 0.9;
        ctx.stroke();

        // Subtle text shadow keeps title & price razor-sharp even over bright candles
        ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.88)' : 'rgba(255, 255, 255, 0.90)';
        ctx.shadowBlur = compact ? 2 : 3;
        ctx.textBaseline = 'middle';

        // Right: high-contrast tabular price (measured first so title never collides on long decimals)
        ctx.font = font;
        const priceW = ctx.measureText(priceText).width;
        ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
        ctx.textAlign = 'right';
        ctx.fillText(priceText, x + w - padRight, y + 0.3);

        // Left: sleek human-friendly label (safely clipped to remaining width before price)
        const availTitleW = Math.max(8, w - padLeft - padRight - priceW - (compact ? 3 : 5));
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + padLeft, top, availTitleW, h);
        ctx.clip();
        ctx.font = compact
            ? '700 6.8px Inter, system-ui, sans-serif'
            : '700 8.5px Inter, system-ui, sans-serif';
        ctx.fillStyle = textColor;
        ctx.textAlign = 'left';
        ctx.fillText(title, x + padLeft, y + 0.3);
        ctx.restore();

        ctx.restore();
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const {
            chart,
            series,
            data,
            mtfConfluence,
            visible,
            showTargets,
            showFakeouts,
            showHistorical,
            showHud,
            visualStyle,
            isThermalGuard,
            isCompactPhone,
            topOffset,
            isDark,
            formatPrice,
            sharedIndicatorRectsRef,
            newsMarkerHitBoxesRef,
        } = this._primitive;

        if (!chart || !series || !visible || !data) {
            if (sharedIndicatorRectsRef) {
                sharedIndicatorRectsRef.current = { rects: [], updatedAtMs: Date.now() };
            }
            if (newsMarkerHitBoxesRef) {
                newsMarkerHitBoxesRef.current = [];
            }
            return;
        }
        const isMinimal = visualStyle === 'minimal';
        const isProVisual = visualStyle === 'pro';
        const isMobileCompact = Boolean(isCompactPhone || (width < 430 && height > width));

        const timeScale = chart.timeScale();
        if (!timeScale) return;

        const visibleRange = timeScale.getVisibleRange();
        const visFromRaw = visibleRange ? Number(visibleRange.from) : NaN;
        const visToRaw = visibleRange ? Number(visibleRange.to) : NaN;
        const visFrom = Number.isFinite(visFromRaw) ? visFromRaw : null;
        const visTo = Number.isFinite(visToRaw) ? visToRaw : null;

        const resolveBoxX = (startSec: number, endSec: number): { x1: number; x2: number; leftClipped: boolean } | null => {
            if (visFrom !== null && visTo !== null) {
                if (endSec < visFrom || startSec > visTo) return null;
            }
            const x1Raw = timeScale.timeToCoordinate(startSec as any);
            const x2Raw = timeScale.timeToCoordinate(endSec as any);
            if (x1Raw === null && x2Raw === null) {
                if (visFrom !== null && visTo !== null && startSec <= visFrom && endSec >= visTo) {
                    return { x1: 0, x2: width - 4, leftClipped: true };
                }
                return null;
            }
            const leftClipped = x1Raw !== null ? x1Raw < 0 : (visFrom !== null && startSec <= visFrom);
            const x1 = x1Raw !== null
                ? Math.max(0, x1Raw)
                : (visFrom !== null && startSec <= visFrom ? 0 : Math.max(0, width - 4));
            const x2 = x2Raw !== null
                ? Math.min(width - 4, x2Raw)
                : (visTo !== null && endSec >= visTo ? width - 4 : x1);
            if (x2 <= x1 + 2) return null;
            return { x1, x2, leftClipped };
        };

        ctx.save();

        // 1. Optional Historical Broken Zones (muted context boxes)
        if (showHistorical && data.historicalZones.length > 0) {
            for (const hz of data.historicalZones) {
                const spanX = resolveBoxX(hz.startTime, hz.endTime);
                if (!spanX) continue;
                const yTop = series.priceToCoordinate(hz.top);
                const yBot = series.priceToCoordinate(hz.bottom);
                if (yTop === null || yBot === null) continue;
                const x1 = spanX.x1;
                const x2 = spanX.x2;
                if (x2 <= x1 + 4) continue;

                const boxH = Math.max(2, yBot - yTop);
                const isBrk = hz.resolution === 'BREAKOUT';
                ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.055)' : 'rgba(100, 116, 139, 0.06)';
                ctx.fillRect(x1, yTop, x2 - x1, boxH);

                ctx.save();
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.28)';
                ctx.lineWidth = 1;
                ctx.strokeRect(x1, yTop, x2 - x1, boxH);
                ctx.restore();

                if (x2 - x1 >= (isMobileCompact ? 38 : 52) && boxH >= (isMobileCompact ? 13 : 16)) {
                    const tag = isMobileCompact
                        ? (isBrk ? 'H·BRK▲' : 'H·BKD▼')
                        : (isBrk ? 'HIST · BRK ▲' : 'HIST · BKD ▼');
                    ctx.font = isMobileCompact
                        ? '700 7px Inter, system-ui, sans-serif'
                        : '700 8.5px Inter, system-ui, sans-serif';
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'alphabetic';
                    ctx.fillStyle = isBrk
                        ? (isDark ? 'rgba(52, 211, 153, 0.7)' : 'rgba(5, 150, 105, 0.75)')
                        : (isDark ? 'rgba(251, 113, 133, 0.7)' : 'rgba(225, 29, 72, 0.75)');
                    ctx.fillText(tag, x1 + (isMobileCompact ? 3 : 5), yTop + (isMobileCompact ? 9 : 11));
                }
            }
        }

        // 2. Active Trading Zone Geometry
        const az = data.activeZone;
        const activeSpanX = resolveBoxX(az.startTime, az.endTime);
        const yZoneTop = series.priceToCoordinate(az.top);
        const yZoneBot = series.priceToCoordinate(az.bottom);
        const yUpperBandBot = series.priceToCoordinate(az.upperBandBottom);
        const yLowerBandTop = series.priceToCoordinate(az.lowerBandTop);
        const yPoc = series.priceToCoordinate(az.poc);

        if (!activeSpanX || yZoneTop === null || yZoneBot === null) {
            ctx.restore();
            return;
        }

        const xStart = activeSpanX.x1;
        const xLive = activeSpanX.x2;
        // End the range box just past the live candle without stretching into empty future space when left-clipped
        const xRight = activeSpanX.leftClipped
            ? Math.min(width - 4, xLive + 16)
            : Math.min(width - 4, Math.max(xLive + 16, xStart + 44));
        if (xRight <= xStart + 4) {
            ctx.restore();
            return;
        }
        const boxW = xRight - xStart;
        const boxH = Math.max(4, yZoneBot - yZoneTop);

        const isCoiling = data.state === 'COILING';
        const isBreakout = data.state === 'BREAKOUT_CONFIRMED';
        const isBreakdown = data.state === 'BREAKDOWN_CONFIRMED';
        const isFakeout = showFakeouts && (data.state === 'FAKEOUT_BULL_TRAP' || data.state === 'FAKEOUT_BEAR_TRAP');
        const isOnScreenY = (y: number | null): y is number => y !== null && y >= -12 && y <= height + 12;

        interface RailItem {
            rawY: number;
            drawY: number;
            priority: number; // 1=triggers, 2=POC, 3=trap, 4=TP1, 5=TP2
            title: string;
            priceText: string;
            bg: string;
            border: string;
            fg: string;
            lineColor: string;
        }
        const railItems: RailItem[] = [];

        // 2A. Main Current Trading Zone Box Fill
        const zoneFill = isCoiling
            ? (isDark ? 'rgba(245, 158, 11, 0.085)' : 'rgba(217, 119, 6, 0.07)')
            : isFakeout
                ? (isDark ? 'rgba(168, 85, 247, 0.09)' : 'rgba(147, 51, 234, 0.07)')
                : (isDark ? 'rgba(99, 102, 241, 0.09)' : 'rgba(79, 70, 229, 0.065)');

        const zoneBorder = isCoiling
            ? (isDark ? 'rgba(251, 191, 36, 0.55)' : 'rgba(217, 119, 6, 0.50)')
            : isBreakout
                ? (isDark ? 'rgba(16, 185, 129, 0.65)' : 'rgba(5, 150, 105, 0.55)')
                : isBreakdown
                    ? (isDark ? 'rgba(244, 63, 94, 0.65)' : 'rgba(225, 29, 72, 0.55)')
                    : (isDark ? 'rgba(129, 140, 248, 0.45)' : 'rgba(79, 70, 229, 0.40)');

        ctx.fillStyle = zoneFill;
        ctx.fillRect(xStart, yZoneTop, boxW, boxH);

        // 2B. Upper Supply Band & Lower Demand Band inside the box (smooth vertical gradient)
        if (yUpperBandBot !== null && yUpperBandBot > yZoneTop) {
            const bandH = Math.max(2, yUpperBandBot - yZoneTop);
            if (isThermalGuard || isMinimal) {
                ctx.fillStyle = isDark ? 'rgba(244, 63, 94, 0.13)' : 'rgba(225, 29, 72, 0.09)';
            } else {
                const supGrad = ctx.createLinearGradient(0, yZoneTop, 0, yZoneTop + bandH);
                supGrad.addColorStop(0, isDark ? 'rgba(244, 63, 94, 0.24)' : 'rgba(225, 29, 72, 0.16)');
                supGrad.addColorStop(1, isDark ? 'rgba(244, 63, 94, 0.03)' : 'rgba(225, 29, 72, 0.02)');
                ctx.fillStyle = supGrad;
            }
            ctx.fillRect(xStart, yZoneTop, boxW, bandH);
        }
        if (yLowerBandTop !== null && yZoneBot > yLowerBandTop) {
            const bandH = Math.max(2, yZoneBot - yLowerBandTop);
            if (isThermalGuard || isMinimal) {
                ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.13)' : 'rgba(5, 150, 105, 0.09)';
            } else {
                const demGrad = ctx.createLinearGradient(0, yZoneBot, 0, yZoneBot - bandH);
                demGrad.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.24)' : 'rgba(5, 150, 105, 0.16)');
                demGrad.addColorStop(1, isDark ? 'rgba(16, 185, 129, 0.03)' : 'rgba(5, 150, 105, 0.02)');
                ctx.fillStyle = demGrad;
            }
            ctx.fillRect(xStart, yLowerBandTop, boxW, bandH);
        }

        // 2B-Pro. Embedded Mini Volume Profile Histogram (left spine inside box) + VAH/VAL markers
        if (
            isProVisual &&
            !isThermalGuard &&
            boxW >= 95 &&
            boxH >= 32 &&
            Array.isArray(az.volumeProfileBins) &&
            az.volumeProfileBins.length > 0
        ) {
            const bins = az.volumeProfileBins;
            const binCount = bins.length;
            const maxBarW = Math.min(48, Math.max(18, Math.floor(boxW * 0.22)));
            const priceSpan = az.top - az.bottom;
            const binPriceStep = priceSpan / binCount;
            const barH = Math.max(1.5, boxH / binCount - 1);

            ctx.save();
            for (let b = 0; b < binCount; b++) {
                const norm = bins[b];
                if (!Number.isFinite(norm) || norm <= 0.02) continue;
                const binMidPrice = az.bottom + (b + 0.5) * binPriceStep;
                const by = series.priceToCoordinate(binMidPrice);
                if (by === null || by < yZoneTop + 1 || by > yZoneBot - 1) continue;
                const bw = Math.max(3, norm * maxBarW);
                const isPocBin = norm >= 0.995;
                const inValueArea = binMidPrice >= az.val && binMidPrice <= az.vah;
                ctx.fillStyle = isPocBin
                    ? (isDark ? 'rgba(250, 204, 21, 0.52)' : 'rgba(202, 138, 4, 0.45)')
                    : inValueArea
                        ? (isDark ? 'rgba(129, 140, 248, 0.26)' : 'rgba(79, 70, 229, 0.18)')
                        : (isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(100, 116, 139, 0.10)');
                ctx.fillRect(xStart + 1.5, by - barH / 2, bw, barH);
            }

            // Crisp VAH / VAL Value Area spine ticks on left edge
            const yVah = series.priceToCoordinate(az.vah);
            const yVal = series.priceToCoordinate(az.val);
            if (yVah !== null && yVal !== null && yVal > yVah + 4) {
                ctx.strokeStyle = isDark ? 'rgba(165, 180, 252, 0.55)' : 'rgba(79, 70, 229, 0.50)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(xStart + 1, yVah);
                ctx.lineTo(xStart + 1, yVal);
                ctx.moveTo(xStart + 1, yVah);
                ctx.lineTo(xStart + 8, yVah);
                ctx.moveTo(xStart + 1, yVal);
                ctx.lineTo(xStart + 8, yVal);
                ctx.stroke();
            }
            ctx.restore();
        }

        // Box Outline + Institutional Corner Brackets
        ctx.strokeStyle = zoneBorder;
        ctx.lineWidth = isMinimal ? 1 : 1.15;
        ctx.strokeRect(xStart, yZoneTop, boxW, boxH);

        if (!isMinimal) {
            const bracketColor = isCoiling
                ? (isDark ? '#fbbf24' : '#d97706')
                : isBreakout
                    ? (isDark ? '#34d399' : '#059669')
                    : isBreakdown
                        ? (isDark ? '#fb7185' : '#e11d48')
                        : isFakeout
                            ? (isDark ? '#c084fc' : '#9333ea')
                            : (isDark ? '#818cf8' : '#4f46e5');
            const bracketGlow =
                isProVisual && !isThermalGuard && (isCoiling || isBreakout || isBreakdown || isFakeout)
                    ? bracketColor
                    : null;
            this._drawCornerBrackets(ctx, xStart, yZoneTop, boxW, boxH, bracketColor, bracketGlow);
        }

        // 2C. Volume Profile POC / Equilibrium dashed line
        if (isOnScreenY(yPoc) && yPoc >= yZoneTop && yPoc <= yZoneBot) {
            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = isDark ? 'rgba(250, 204, 21, 0.65)' : 'rgba(202, 138, 4, 0.72)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(xStart, yPoc);
            ctx.lineTo(xRight, yPoc);
            ctx.stroke();
            ctx.restore();

            railItems.push({
                rawY: yPoc,
                drawY: yPoc,
                priority: 2,
                title: '◆ POC',
                priceText: formatPrice(az.poc),
                bg: isDark ? 'rgba(15, 23, 42, 0.50)' : 'rgba(255, 255, 255, 0.68)',
                border: isDark ? 'rgba(250, 204, 21, 0.65)' : 'rgba(202, 138, 4, 0.65)',
                fg: isDark ? '#fde047' : '#a16207',
                lineColor: isDark ? 'rgba(250, 204, 21, 0.55)' : 'rgba(202, 138, 4, 0.60)',
            });
        }

        // Zone Header Pill inside top-left of Trading Zone
        let headerPillY: number | null = null;
        let headerPillRight = xStart + (isMobileCompact ? 4 : 6);
        const headerMinW = isMobileCompact ? 76 : 120;
        const headerMinH = isMobileCompact ? 18 : 24;
        const headerInsetY = isMobileCompact ? 9 : 12;
        if (boxW >= headerMinW && boxH >= headerMinH && yZoneTop + headerInsetY >= 6 && yZoneTop + headerInsetY <= height - 6) {
            const zoneTitle = isMobileCompact
                ? `ZONE · ${az.widthPct.toFixed(1)}% · ${az.durationBars}b`
                : `TRADING ZONE · ${az.widthPct.toFixed(2)}% · ${az.durationBars}b`;
            headerPillY = yZoneTop + headerInsetY;
            const pw = this._drawPill(
                ctx,
                xStart + (isMobileCompact ? 4 : 6),
                headerPillY,
                zoneTitle,
                isDark ? 'rgba(15, 23, 42, 0.48)' : 'rgba(255, 255, 255, 0.66)',
                zoneBorder,
                isDark ? '#e0e7ff' : '#3730a3',
                isMobileCompact ? '700 7px Inter, system-ui, sans-serif' : '700 8.5px Inter, system-ui, sans-serif',
                isDark,
                isMobileCompact
            );
            headerPillRight = xStart + (isMobileCompact ? 4 : 6) + pw;
        }

        // 3. Breakout Zone Corridor (Above Active Zone)
        const yBrkTop = series.priceToCoordinate(data.breakoutZone.top);
        const yBrkTrigger = series.priceToCoordinate(data.breakoutZone.triggerPrice);
        if (yBrkTop !== null && yZoneTop > yBrkTop) {
            const brkH = Math.max(4, yZoneTop - yBrkTop);
            if (isThermalGuard || isMinimal) {
                // Flat translucent fill on mobile/tablet or Minimal mode
                ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.12)' : 'rgba(16, 185, 129, 0.09)';
                ctx.fillRect(xStart, yBrkTop, boxW, brkH);
            } else {
                const grad = ctx.createLinearGradient(0, yZoneTop, 0, yBrkTop);
                grad.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.16)');
                grad.addColorStop(1, isDark ? 'rgba(16, 185, 129, 0.03)' : 'rgba(16, 185, 129, 0.02)');
                ctx.fillStyle = grad;
                ctx.fillRect(xStart, yBrkTop, boxW, brkH);

                if (isProVisual) {
                    this._drawHatchedBand(
                        ctx,
                        xStart,
                        yBrkTop,
                        boxW,
                        brkH,
                        width,
                        height,
                        isDark ? 'rgba(52, 211, 153, 0.15)' : 'rgba(5, 150, 105, 0.13)',
                        14
                    );
                }
            }

            // Breakout Trigger Line
            if (isOnScreenY(yBrkTrigger)) {
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.92)' : 'rgba(5, 150, 105, 0.92)';
                ctx.lineWidth = isBreakout ? 1.8 : 1.25;
                ctx.beginPath();
                ctx.moveTo(xStart, yBrkTrigger);
                ctx.lineTo(xRight, yBrkTrigger);
                ctx.stroke();
                ctx.restore();

                railItems.push({
                    rawY: yBrkTrigger,
                    drawY: yBrkTrigger,
                    priority: 1,
                    title: isMobileCompact ? '▲ BRK' : '▲ BREAKOUT',
                    priceText: formatPrice(data.breakoutZone.triggerPrice),
                    bg: isDark ? 'rgba(6, 52, 40, 0.52)' : 'rgba(236, 253, 245, 0.72)',
                    border: isDark ? 'rgba(52, 211, 153, 0.78)' : 'rgba(5, 150, 105, 0.68)',
                    fg: isDark ? '#6ee7b7' : '#047857',
                    lineColor: isDark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.65)',
                });
            }
        }

        // 4. Breakdown Zone Corridor (Below Active Zone)
        const yBkdBot = series.priceToCoordinate(data.breakdownZone.bottom);
        const yBkdTrigger = series.priceToCoordinate(data.breakdownZone.triggerPrice);
        if (yBkdBot !== null && yBkdBot > yZoneBot) {
            const bkdH = Math.max(4, yBkdBot - yZoneBot);
            if (isThermalGuard || isMinimal) {
                ctx.fillStyle = isDark ? 'rgba(244, 63, 94, 0.12)' : 'rgba(225, 29, 72, 0.09)';
                ctx.fillRect(xStart, yZoneBot, boxW, bkdH);
            } else {
                const grad = ctx.createLinearGradient(0, yZoneBot, 0, yBkdBot);
                grad.addColorStop(0, isDark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(225, 29, 72, 0.16)');
                grad.addColorStop(1, isDark ? 'rgba(244, 63, 94, 0.03)' : 'rgba(225, 29, 72, 0.02)');
                ctx.fillStyle = grad;
                ctx.fillRect(xStart, yZoneBot, boxW, bkdH);

                if (isProVisual) {
                    this._drawHatchedBand(
                        ctx,
                        xStart,
                        yZoneBot,
                        boxW,
                        bkdH,
                        width,
                        height,
                        isDark ? 'rgba(251, 113, 133, 0.15)' : 'rgba(225, 29, 72, 0.13)',
                        14
                    );
                }
            }

            // Breakdown Trigger Line
            if (isOnScreenY(yBkdTrigger)) {
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = isDark ? 'rgba(251, 113, 133, 0.92)' : 'rgba(225, 29, 72, 0.92)';
                ctx.lineWidth = isBreakdown ? 1.8 : 1.25;
                ctx.beginPath();
                ctx.moveTo(xStart, yBkdTrigger);
                ctx.lineTo(xRight, yBkdTrigger);
                ctx.stroke();
                ctx.restore();

                railItems.push({
                    rawY: yBkdTrigger,
                    drawY: yBkdTrigger,
                    priority: 1,
                    title: isMobileCompact ? '▼ BKD' : '▼ BREAKDOWN',
                    priceText: formatPrice(data.breakdownZone.triggerPrice),
                    bg: isDark ? 'rgba(76, 12, 32, 0.52)' : 'rgba(255, 241, 242, 0.72)',
                    border: isDark ? 'rgba(251, 113, 133, 0.78)' : 'rgba(225, 29, 72, 0.68)',
                    fg: isDark ? '#fda4af' : '#be123c',
                    lineColor: isDark ? 'rgba(251, 113, 133, 0.72)' : 'rgba(225, 29, 72, 0.65)',
                });
            }
        }

        // 4B. Subtle HTF Ceiling/Floor/Opposition Warning Guide in Pro visual mode when HTF_BLOCKED
        if (isProVisual && mtfConfluence && mtfConfluence.alignment === 'HTF_BLOCKED') {
            const sumLower = mtfConfluence.summary.toLowerCase();
            const isCeilingBlock = sumLower.includes('ceiling');
            const isFloorBlock = sumLower.includes('floor');
            const isBearOpposed = sumLower.includes('bearish opposition');
            const isUpperGuide = isCeilingBlock || isBearOpposed;
            const htfLevel = isUpperGuide ? mtfConfluence.zoneTop : mtfConfluence.zoneBottom;
            const htfTag = isCeilingBlock
                ? (isMobileCompact ? 'CEIL' : 'CEILING')
                : isFloorBlock
                    ? (isMobileCompact ? 'FLR' : 'FLOOR')
                    : isBearOpposed
                        ? (isMobileCompact ? 'BEAR' : 'BEAR OPPOSED')
                        : (isMobileCompact ? 'BULL' : 'BULL OPPOSED');
            const yHtf = series.priceToCoordinate(htfLevel);
            if (yHtf !== null && yHtf > 10 && yHtf < height - 10) {
                ctx.save();
                ctx.setLineDash([6, 4]);
                ctx.strokeStyle = isDark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.75)';
                ctx.lineWidth = 1.25;
                ctx.beginPath();
                ctx.moveTo(xStart, yHtf);
                ctx.lineTo(xRight, yHtf);
                ctx.stroke();
                ctx.restore();

                const htfStepY = isMobileCompact ? 15 : 19;
                const htfOffsetY = isMobileCompact ? 8.5 : 11;
                let htfPillX = xStart + (isMobileCompact ? 4 : 6);
                let htfPillY = clampY(isUpperGuide ? yHtf - htfOffsetY : yHtf + htfOffsetY, 10, height - 10);
                if (headerPillY !== null && Math.abs(htfPillY - headerPillY) < (isMobileCompact ? 14 : 18)) {
                    if (headerPillRight + (isMobileCompact ? 80 : 135) < xRight) {
                        htfPillX = headerPillRight + 4;
                    } else {
                        htfPillY = clampY(isUpperGuide ? Math.min(yHtf - htfOffsetY, headerPillY - htfStepY) : headerPillY + htfStepY, 10, height - 10);
                    }
                }
                this._drawPill(
                    ctx,
                    htfPillX,
                    htfPillY,
                    isMobileCompact
                        ? `⚠ ${mtfConfluence.timeframe.toUpperCase()} ${htfTag}`
                        : `⚠ HTF ${mtfConfluence.timeframe.toUpperCase()} ${htfTag}`,
                    isDark ? 'rgba(66, 32, 6, 0.54)' : 'rgba(254, 243, 199, 0.72)',
                    isDark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.65)',
                    isDark ? '#fde68a' : '#92400e',
                    isMobileCompact ? '700 6.8px Inter, system-ui, sans-serif' : '700 8px Inter, system-ui, sans-serif',
                    isDark,
                    isMobileCompact
                );
            }
        }

        // 5. Projected Measured Move Targets (TP1 / TP2 with R:R badges + Pro target projection ladder) — Left Side of Zone
        const leftTargetRailItems: typeof railItems = [];
        if (showTargets && !isMinimal) {
            const addTargetToLeftRail = (price: number, label: string, side: 'bull' | 'bear', emphasized: boolean, priority: number) => {
                const y = series.priceToCoordinate(price);
                if (y === null || y < 8 || y > height - 8) return;
                const alpha = emphasized ? 0.85 : 0.45;
                const stroke =
                    side === 'bull'
                        ? (isDark ? `rgba(52, 211, 153, ${alpha})` : `rgba(5, 150, 105, ${alpha})`)
                        : (isDark ? `rgba(251, 113, 133, ${alpha})` : `rgba(225, 29, 72, ${alpha})`);

                // Subtle dashed projection guide anchored to the left edge of the zone
                const targetLineEndX = Math.min(xRight, xStart + Math.max(36, Math.round((xRight - xStart) * 0.35)));
                ctx.save();
                ctx.setLineDash([2, 3]);
                ctx.strokeStyle = stroke;
                ctx.lineWidth = emphasized ? 1.15 : 0.9;
                ctx.beginPath();
                ctx.moveTo(xStart, y);
                ctx.lineTo(targetLineEndX, y);
                ctx.stroke();
                ctx.restore();

                leftTargetRailItems.push({
                    rawY: y,
                    drawY: y,
                    priority,
                    title: label,
                    priceText: formatPrice(price),
                    bg: emphasized
                        ? (isDark
                            ? (side === 'bull' ? 'rgba(6, 40, 32, 0.48)' : 'rgba(56, 10, 24, 0.48)')
                            : (side === 'bull' ? 'rgba(236, 253, 245, 0.68)' : 'rgba(255, 241, 242, 0.68)'))
                        : (isDark ? 'rgba(10, 14, 23, 0.36)' : 'rgba(255, 255, 255, 0.54)'),
                    border: stroke,
                    fg: side === 'bull'
                        ? (isDark ? (emphasized ? '#6ee7b7' : 'rgba(110, 231, 183, 0.82)') : (emphasized ? '#047857' : 'rgba(4, 120, 87, 0.78)'))
                        : (isDark ? (emphasized ? '#fda4af' : 'rgba(253, 164, 175, 0.82)') : (emphasized ? '#be123c' : 'rgba(190, 18, 60, 0.78)')),
                    lineColor: stroke,
                });
            };

            const explicitBull =
                isBreakout || data.state === 'TESTING_UPPER' || (showFakeouts && data.state === 'FAKEOUT_BEAR_TRAP');
            const explicitBear =
                isBreakdown || data.state === 'TESTING_LOWER' || (showFakeouts && data.state === 'FAKEOUT_BULL_TRAP');
            const emphasizeBull = explicitBull || (!explicitBear && data.biasDirection !== 'bearish');
            const emphasizeBear = explicitBear || (!explicitBull && data.biasDirection !== 'bullish');

            // Subtle measured-move projection ladder bar along LEFT edge of the zone in Pro visual mode
            if (isProVisual && !isThermalGuard) {
                const ribW = Math.min(14, Math.max(6, xRight - xStart));
                const yBrkTp1 = series.priceToCoordinate(data.breakoutTargets.tp1);
                if (emphasizeBull && yBrkTrigger !== null && yBrkTp1 !== null && yBrkTrigger > yBrkTp1 + 4) {
                    const ribH = yBrkTrigger - yBrkTp1;
                    const g = ctx.createLinearGradient(0, yBrkTrigger, 0, yBrkTp1);
                    g.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(5, 150, 105, 0.12)');
                    g.addColorStop(1, isDark ? 'rgba(16, 185, 129, 0.02)' : 'rgba(5, 150, 105, 0.02)');
                    ctx.fillStyle = g;
                    ctx.fillRect(xStart, yBrkTp1, ribW, ribH);
                }
                const yBkdTp1 = series.priceToCoordinate(data.breakdownTargets.tp1);
                if (emphasizeBear && yBkdTrigger !== null && yBkdTp1 !== null && yBkdTp1 > yBkdTrigger + 4) {
                    const ribH = yBkdTp1 - yBkdTrigger;
                    const g = ctx.createLinearGradient(0, yBkdTrigger, 0, yBkdTp1);
                    g.addColorStop(0, isDark ? 'rgba(244, 63, 94, 0.16)' : 'rgba(225, 29, 72, 0.12)');
                    g.addColorStop(1, isDark ? 'rgba(244, 63, 94, 0.02)' : 'rgba(225, 29, 72, 0.02)');
                    ctx.fillStyle = g;
                    ctx.fillRect(xStart, yBkdTrigger, ribW, ribH);
                }
            }

            addTargetToLeftRail(
                data.breakoutTargets.tp1,
                isMobileCompact ? `T1·${data.breakoutTargets.rrTp1.toFixed(1)}R` : `TP1 · ${data.breakoutTargets.rrTp1.toFixed(1)}R`,
                'bull',
                emphasizeBull,
                emphasizeBull ? 4 : 5
            );
            addTargetToLeftRail(
                data.breakoutTargets.tp2,
                isMobileCompact ? `T2·${data.breakoutTargets.rrTp2.toFixed(1)}R` : `TP2 · ${data.breakoutTargets.rrTp2.toFixed(1)}R`,
                'bull',
                emphasizeBull,
                emphasizeBull ? 5 : 6
            );
            addTargetToLeftRail(
                data.breakdownTargets.tp1,
                isMobileCompact ? `T1·${data.breakdownTargets.rrTp1.toFixed(1)}R` : `TP1 · ${data.breakdownTargets.rrTp1.toFixed(1)}R`,
                'bear',
                emphasizeBear,
                emphasizeBear ? 4 : 5
            );
            addTargetToLeftRail(
                data.breakdownTargets.tp2,
                isMobileCompact ? `T2·${data.breakdownTargets.rrTp2.toFixed(1)}R` : `TP2 · ${data.breakdownTargets.rrTp2.toFixed(1)}R`,
                'bear',
                emphasizeBear,
                emphasizeBear ? 5 : 6
            );
        }

        // 6. On-Chart Event Markers: minimal wick glyphs on bars + Trap title queued into unified outside rail
        let latestVisibleTrap: {
            kind: string;
            label: string;
            price: number;
            y: number;
        } | null = null;

        if (data.events.length > 0) {
            for (const ev of data.events) {
                const isTrap = ev.kind === 'FAKEOUT_BULL_TRAP' || ev.kind === 'FAKEOUT_BEAR_TRAP';
                if (isTrap && !showFakeouts) continue;

                const ex = timeScale.timeToCoordinate(ev.time as any);
                const ey = series.priceToCoordinate(ev.price);
                if (ex === null || ey === null || ex < 4 || ex > width - 4 || ey < 4 || ey > height - 4) continue;

                const isUpMarker = ev.kind === 'BREAKOUT' || ev.kind === 'FAKEOUT_BULL_TRAP';
                const gy = clampY(isUpMarker ? ey - 7 : ey + 7, 8, height - 8);
                const glyphColor = isTrap ? '#c084fc' : ev.side === 'bull' ? '#34d399' : '#fb7185';

                // Clean 4px diamond/triangle glyph on the bar without overlapping text pills on candles
                ctx.save();
                ctx.fillStyle = glyphColor;
                ctx.strokeStyle = isDark ? '#090b10' : '#ffffff';
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (isTrap) {
                    ctx.moveTo(ex, gy - 4);
                    ctx.lineTo(ex + 4, gy);
                    ctx.lineTo(ex, gy + 4);
                    ctx.lineTo(ex - 4, gy);
                } else if (ev.side === 'bull') {
                    ctx.moveTo(ex, gy - 4);
                    ctx.lineTo(ex + 4, gy + 3);
                    ctx.lineTo(ex - 4, gy + 3);
                } else {
                    ctx.moveTo(ex, gy + 4);
                    ctx.lineTo(ex + 4, gy - 3);
                    ctx.lineTo(ex - 4, gy - 3);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                if (isTrap) {
                    latestVisibleTrap = {
                        kind: ev.kind,
                        label: ev.label,
                        price: ev.price,
                        y: ey,
                    };
                }
            }
        }

        if (showFakeouts && latestVisibleTrap) {
            railItems.push({
                rawY: latestVisibleTrap.y,
                drawY: latestVisibleTrap.y,
                priority: 3,
                title: isMobileCompact
                    ? (latestVisibleTrap.kind === 'FAKEOUT_BULL_TRAP' ? '⚠ B-TRAP' : '⚠ S-TRAP')
                    : `⚠ ${latestVisibleTrap.label}`,
                priceText: formatPrice(latestVisibleTrap.price),
                bg: isDark ? 'rgba(59, 15, 96, 0.54)' : 'rgba(243, 232, 255, 0.72)',
                border: isDark ? 'rgba(192, 132, 252, 0.80)' : 'rgba(147, 51, 234, 0.65)',
                fg: isDark ? '#f3e8ff' : '#6b21a8',
                lineColor: isDark ? 'rgba(192, 132, 252, 0.72)' : 'rgba(147, 51, 234, 0.65)',
            });
        }

        const tradeBoxes = this._primitive.tradePillBoxesRef?.current ?? [];
        const placedZoneRects: PillScreenRect[] = [];
        if (headerPillY !== null) {
            const hdrH = isMobileCompact ? 13 : 17;
            placedZoneRects.push({
                x1: xStart + (isMobileCompact ? 4 : 6),
                x2: headerPillRight,
                y1: headerPillY - hdrH / 2,
                y2: headerPillY + hdrH / 2,
            });
        }

        // 6B. Footprint X-Ray Breakout/Breakdown Mini-Tag (lightly translucent frosted glass pill, BMP-safe)
        const fpVerdict = data.orderFlowFusion?.fpActive ? data.orderFlowFusion.fpVerdict : undefined;
        if (fpVerdict && fpVerdict !== 'FP_NEUTRAL') {
            let fpAnchorX: number | null = null;
            let fpAnchorY: number | null = null;
            let fpIsUp = true;

            if (data.events.length > 0) {
                for (let i = data.events.length - 1; i >= 0; i--) {
                    const ev = data.events[i];
                    // Only attach the live Footprint X-Ray pill to a fresh breakout/breakdown/trap bar (<= 2 bars old)
                    if (data.calculatedAtBar - ev.barIndex > 2) break;
                    const isTrapEv = ev.kind === 'FAKEOUT_BULL_TRAP' || ev.kind === 'FAKEOUT_BEAR_TRAP';
                    if (isTrapEv && !showFakeouts) continue;
                    if (
                        ev.kind !== 'BREAKOUT' &&
                        ev.kind !== 'BREAKDOWN' &&
                        !isTrapEv
                    ) continue;
                    const ex = timeScale.timeToCoordinate(ev.time as any);
                    const ey = series.priceToCoordinate(ev.price);
                    if (ex !== null && ey !== null && ex >= 6 && ex <= width - 6 && ey >= 6 && ey <= height - 6) {
                        fpAnchorX = ex;
                        fpAnchorY = ey;
                        fpIsUp = ev.kind === 'BREAKOUT' || ev.kind === 'FAKEOUT_BULL_TRAP';
                        break;
                    }
                }
            }

            if (
                (fpAnchorX === null || fpAnchorY === null) &&
                (
                    isBreakout ||
                    isBreakdown ||
                    data.state === 'TESTING_UPPER' ||
                    data.state === 'TESTING_LOWER' ||
                    data.state === 'FAKEOUT_BULL_TRAP' ||
                    data.state === 'FAKEOUT_BEAR_TRAP'
                )
            ) {
                const liveY = series.priceToCoordinate(data.currentPrice);
                const bullCtx =
                    isBreakout || data.state === 'TESTING_UPPER' || data.state === 'FAKEOUT_BULL_TRAP';
                const fallbackY = liveY ?? (bullCtx ? (yBrkTrigger ?? yZoneTop) : (yBkdTrigger ?? yZoneBot));
                if (fallbackY !== null) {
                    fpAnchorX = clampY(xLive, 12, Math.max(12, width - 12));
                    fpAnchorY = fallbackY;
                    fpIsUp = bullCtx;
                }
            }

            if (fpAnchorX !== null && fpAnchorY !== null) {
                const fpFont = isMobileCompact
                    ? '700 7px Inter, system-ui, sans-serif'
                    : '700 8.5px Inter, system-ui, sans-serif';
                const fpTagText = isMobileCompact
                    ? (fpVerdict === 'FP_TRAP_BULL' || fpVerdict === 'FP_TRAP_BEAR'
                        ? '⚠ TRAP POC'
                        : fpVerdict === 'FP_WEAK'
                            ? '◇ FP WEAK'
                            : '◆ FP OK')
                    : (data.orderFlowFusion?.fpShortCanvasLabel ||
                        (fpVerdict === 'FP_TRAP_BULL' || fpVerdict === 'FP_TRAP_BEAR'
                            ? '⚠ TRAPPED POC'
                            : fpVerdict === 'FP_WEAK'
                                ? '◇ FP WEAK'
                                : '◆ FP VERIFIED'));

                let fpBg: string;
                let fpBorder: string;
                let fpFg: string;
                if (fpVerdict === 'FP_VERIFIED_BULL') {
                    fpBg = isDark ? 'rgba(6, 52, 40, 0.50)' : 'rgba(236, 253, 245, 0.70)';
                    fpBorder = isDark ? 'rgba(52, 211, 153, 0.82)' : 'rgba(5, 150, 105, 0.72)';
                    fpFg = isDark ? '#6ee7b7' : '#047857';
                } else if (fpVerdict === 'FP_VERIFIED_BEAR') {
                    fpBg = isDark ? 'rgba(76, 12, 32, 0.50)' : 'rgba(255, 241, 242, 0.70)';
                    fpBorder = isDark ? 'rgba(251, 113, 133, 0.82)' : 'rgba(225, 29, 72, 0.72)';
                    fpFg = isDark ? '#fda4af' : '#be123c';
                } else if (fpVerdict === 'FP_TRAP_BULL' || fpVerdict === 'FP_TRAP_BEAR') {
                    fpBg = isDark ? 'rgba(59, 15, 96, 0.52)' : 'rgba(243, 232, 255, 0.70)';
                    fpBorder = isDark ? 'rgba(192, 132, 252, 0.88)' : 'rgba(147, 51, 234, 0.72)';
                    fpFg = isDark ? '#f3e8ff' : '#6b21a8';
                } else {
                    fpBg = isDark ? 'rgba(66, 32, 6, 0.50)' : 'rgba(254, 243, 199, 0.70)';
                    fpBorder = isDark ? 'rgba(251, 191, 36, 0.80)' : 'rgba(217, 119, 6, 0.68)';
                    fpFg = isDark ? '#fde68a' : '#92400e';
                }

                const fpPillH = isMobileCompact ? 13 : 18;
                ctx.save();
                ctx.font = fpFont;
                const fpPillW = Math.ceil(ctx.measureText(fpTagText).width + (isMobileCompact ? 9 : 14));
                ctx.restore();

                const desiredFpX = clampY(
                    Math.round(fpAnchorX - fpPillW / 2),
                    6,
                    Math.max(6, width - fpPillW - 6)
                );
                const fpOffsetY = isMobileCompact ? 16 : 22;
                const desiredFpY = clampY(fpIsUp ? fpAnchorY - fpOffsetY : fpAnchorY + fpOffsetY, 12, Math.max(12, height - 12));
                const fpPlaced =
                    tradeBoxes.length > 0
                        ? resolveIndicatorPillPlacement({
                            desiredX: desiredFpX,
                            desiredCenterY: desiredFpY,
                            pillW: fpPillW,
                            pillH: fpPillH,
                            canvasW: width,
                            canvasH: height,
                            tradeBoxes,
                            otherRects: placedZoneRects,
                            preferredDodge: 'left',
                            padX: isMobileCompact ? 4 : 6,
                            padY: isMobileCompact ? 2 : 3,
                            minX: 6,
                            maxX: Math.max(6, width - fpPillW - 6),
                            minY: 12,
                            maxY: Math.max(12, height - 12),
                        })
                        : null;
                const fpPillX = fpPlaced ? fpPlaced.x : desiredFpX;
                const fpPillY = fpPlaced ? fpPlaced.centerY : desiredFpY;
                placedZoneRects.push(
                    fpPlaced
                        ? fpPlaced.rect
                        : {
                            x1: fpPillX,
                            x2: fpPillX + fpPillW,
                            y1: fpPillY - fpPillH / 2,
                            y2: fpPillY + fpPillH / 2,
                        }
                );
                this._drawPill(ctx, fpPillX, fpPillY, fpTagText, fpBg, fpBorder, fpFg, fpFont, isDark, isMobileCompact);
            }
        }

        // 6C. Spike Hazard Danger Zones (Pre-Spike Air Pockets & Cascade Magnets)
        const spikeHazard = data.spikeHazard;
        if (this._primitive.showSpikeShield && spikeHazard && spikeHazard.dangerZones.length > 0 && !isMinimal) {
            for (const dz of spikeHazard.dangerZones) {
                const yTopDz = series.priceToCoordinate(dz.priceHigh);
                const yBotDz = series.priceToCoordinate(dz.priceLow);
                if (yTopDz === null || yBotDz === null) continue;
                const dzTop = Math.min(yTopDz, yBotDz);
                const dzBot = Math.max(yTopDz, yBotDz);
                if (dzBot < 0 || dzTop > height) continue;
                const dzH = Math.max(6, dzBot - dzTop);
                const isNoTradeBand = dz.severity === 'NO_TRADE';

                ctx.save();
                ctx.fillStyle = isNoTradeBand
                    ? (isDark ? 'rgba(239, 68, 68, 0.14)' : 'rgba(220, 38, 38, 0.10)')
                    : (isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(217, 119, 6, 0.09)');
                ctx.fillRect(xStart, dzTop, boxW, dzH);

                if (!isThermalGuard) {
                    this._drawHatchedBand(
                        ctx,
                        xStart,
                        dzTop,
                        boxW,
                        dzH,
                        width,
                        height,
                        isNoTradeBand
                            ? (isDark ? 'rgba(248, 113, 113, 0.24)' : 'rgba(220, 38, 38, 0.20)')
                            : (isDark ? 'rgba(251, 191, 36, 0.20)' : 'rgba(217, 119, 6, 0.18)'),
                        10
                    );
                }

                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = isNoTradeBand
                    ? (isDark ? 'rgba(248, 113, 113, 0.85)' : 'rgba(220, 38, 38, 0.78)')
                    : (isDark ? 'rgba(251, 191, 36, 0.78)' : 'rgba(217, 119, 6, 0.72)');
                ctx.lineWidth = 1.1;
                ctx.strokeRect(xStart, dzTop, boxW, dzH);
                ctx.restore();

                const pillCenterY = clampY((dzTop + dzBot) * 0.5, 12, height - 12);
                const pillFont = isMobileCompact
                    ? '700 6.8px Inter, system-ui, sans-serif'
                    : '700 8px Inter, system-ui, sans-serif';
                const dzLabel = isMobileCompact
                    ? `${isNoTradeBand ? '⛔' : '⚠'} ${dz.label}`
                    : `${isNoTradeBand ? '⛔ NO-TRADE' : '⚠ RISK'} · ${dz.label} (${dz.score}%)`;
                const dzPillX = Math.max(6, xStart + 6);
                const dzW = this._drawPill(
                    ctx,
                    dzPillX,
                    pillCenterY,
                    dzLabel,
                    isNoTradeBand
                        ? (isDark ? 'rgba(69, 10, 10, 0.72)' : 'rgba(254, 226, 226, 0.86)')
                        : (isDark ? 'rgba(66, 32, 6, 0.68)' : 'rgba(254, 243, 199, 0.84)'),
                    isNoTradeBand
                        ? (isDark ? 'rgba(248, 113, 113, 0.88)' : 'rgba(220, 38, 38, 0.75)')
                        : (isDark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(217, 119, 6, 0.72)'),
                    isNoTradeBand
                        ? (isDark ? '#fecaca' : '#991b1b')
                        : (isDark ? '#fde68a' : '#92400e'),
                    pillFont,
                    isDark,
                    isMobileCompact
                );
                placedZoneRects.push({
                    x1: dzPillX,
                    x2: dzPillX + dzW,
                    y1: pillCenterY - 9,
                    y2: pillCenterY + 9,
                });
            }
        }

        // 6D. Exness-style Historical & Live News/Macro Candle Attribution Markers (with Sentiment & Reaction Signal)
        const hitBoxesRef = this._primitive.newsMarkerHitBoxesRef;
        if (hitBoxesRef) {
            hitBoxesRef.current = [];
        }
        if (this._primitive.showSpikeNewsMarkers && spikeHazard && spikeHazard.newsSpikeMarkers.length > 0 && !isMinimal) {
            const newsFont = isMobileCompact
                ? '700 6.6px Inter, system-ui, sans-serif'
                : '700 7.8px Inter, system-ui, sans-serif';
            const newsPillH = isMobileCompact ? 12 : 16;

            for (const mk of spikeHazard.newsSpikeMarkers) {
                const mx = timeScale.timeToCoordinate(mk.candleTime as any);
                const my = series.priceToCoordinate(mk.price);
                if (mx === null || my === null || mx < 8 || mx > width - 8 || my < 8 || my > height - 8) continue;

                const isPump = mk.direction === 'PUMP';
                const sentLower = String(mk.sentiment || 'Neutral').toLowerCase();
                const isPosSent = sentLower.includes('pos') || sentLower.includes('bull');
                const isNegSent = sentLower.includes('neg') || sentLower.includes('bear');
                const rx = mk.reactionSignal;

                let badgeBg: string;
                let badgeBorder: string;
                let badgeFg: string;
                let dotColor: string;

                if (rx === 'SELL_THE_HYPE') {
                    // Positive news rejected -> Bearish Fade ("Sell the Hype")
                    badgeBg = isDark ? 'rgba(88, 28, 135, 0.84)' : 'rgba(243, 232, 255, 0.94)';
                    badgeBorder = isDark ? 'rgba(216, 180, 254, 0.92)' : 'rgba(147, 51, 234, 0.82)';
                    badgeFg = isDark ? '#f3e8ff' : '#6b21a8';
                    dotColor = '#c084fc';
                } else if (rx === 'BUY_THE_FEAR') {
                    // Negative news absorbed -> Bullish Reversal ("Buy the Fear")
                    badgeBg = isDark ? 'rgba(8, 51, 68, 0.84)' : 'rgba(207, 250, 254, 0.94)';
                    badgeBorder = isDark ? 'rgba(34, 211, 238, 0.92)' : 'rgba(8, 145, 178, 0.82)';
                    badgeFg = isDark ? '#cffafe' : '#155e75';
                    dotColor = '#22d3ee';
                } else if (rx === 'BUY_THE_NEWS' || (isPosSent && isPump)) {
                    badgeBg = isDark ? 'rgba(6, 78, 59, 0.84)' : 'rgba(209, 250, 229, 0.94)';
                    badgeBorder = isDark ? 'rgba(52, 211, 153, 0.92)' : 'rgba(5, 150, 105, 0.82)';
                    badgeFg = isDark ? '#a7f3d0' : '#065f46';
                    dotColor = '#34d399';
                } else if (rx === 'SELL_THE_NEWS' || (isNegSent && !isPump)) {
                    badgeBg = isDark ? 'rgba(127, 29, 29, 0.84)' : 'rgba(254, 226, 226, 0.94)';
                    badgeBorder = isDark ? 'rgba(248, 113, 113, 0.92)' : 'rgba(220, 38, 38, 0.82)';
                    badgeFg = isDark ? '#fecaca' : '#991b1b';
                    dotColor = '#fb7185';
                } else {
                    badgeBg = isDark ? 'rgba(124, 45, 18, 0.80)' : 'rgba(255, 237, 213, 0.92)';
                    badgeBorder = isDark ? 'rgba(251, 146, 60, 0.88)' : 'rgba(234, 88, 12, 0.78)';
                    badgeFg = isDark ? '#ffedd5' : '#9a3412';
                    dotColor = '#fb923c';
                }

                // Anchor circle on spike candle tip
                const dotY = clampY(isPump ? my - 6 : my + 6, 8, height - 8);
                ctx.save();
                ctx.fillStyle = dotColor;
                ctx.strokeStyle = isDark ? '#090b10' : '#ffffff';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.arc(mx, dotY, isMobileCompact ? 3.2 : 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                // Record generous click/tap hit box around anchor dot
                if (hitBoxesRef) {
                    const dotPad = isMobileCompact ? 14 : 11;
                    hitBoxesRef.current.push({
                        x1: mx - dotPad,
                        y1: dotY - dotPad,
                        x2: mx + dotPad,
                        y2: dotY + dotPad,
                        marker: mk,
                    });
                }

                const sentIcon = isPosSent ? '🟢' : isNegSent ? '🔴' : '⚪';
                const catIcon = mk.category === 'MACRO' ? '📅' : mk.category === 'NEWS' ? '📰' : '⚡';
                const signPct = `${mk.movePct >= 0 ? '+' : ''}${mk.movePct.toFixed(1)}%`;
                const shortTitle = mk.title.length > (isMobileCompact ? 12 : 22)
                    ? `${mk.title.slice(0, isMobileCompact ? 12 : 22).trimEnd()}…`
                    : mk.title;

                const signalShort =
                    rx === 'SELL_THE_HYPE'
                        ? 'SELL HYPE'
                        : rx === 'BUY_THE_FEAR'
                            ? 'BUY FEAR'
                            : rx === 'BUY_THE_NEWS'
                                ? 'BUY NEWS'
                                : rx === 'SELL_THE_NEWS'
                                    ? 'SELL NEWS'
                                    : '';

                const pillText = isMobileCompact
                    ? `${sentIcon}${catIcon} ${signalShort || signPct}`
                    : signalShort
                        ? `${sentIcon}${catIcon} ${signalShort} · ${shortTitle} (${signPct})`
                        : `${catIcon} ${shortTitle} (${signPct})`;

                ctx.save();
                ctx.font = newsFont;
                const estW = Math.ceil(ctx.measureText(pillText).width + (isMobileCompact ? 9 : 14));
                ctx.restore();

                const pillX = clampY(Math.round(mx - estW / 2), 6, Math.max(6, width - estW - 6));
                const pillY = clampY(
                    isPump ? dotY - (isMobileCompact ? 14 : 18) : dotY + (isMobileCompact ? 14 : 18),
                    12,
                    height - 12
                );
                const candidateRect: PillScreenRect = {
                    x1: pillX,
                    x2: pillX + estW,
                    y1: pillY - newsPillH / 2,
                    y2: pillY + newsPillH / 2,
                };
                const overlaps = placedZoneRects.some(
                    (r) =>
                        candidateRect.x1 < r.x2 + 4 &&
                        candidateRect.x2 + 4 > r.x1 &&
                        candidateRect.y1 < r.y2 + 3 &&
                        candidateRect.y2 + 3 > r.y1
                );
                if (!overlaps) {
                    placedZoneRects.push(candidateRect);
                    // Record generous click/tap hit box around drawn badge pill
                    if (hitBoxesRef) {
                        const pad = isMobileCompact ? 8 : 5;
                        hitBoxesRef.current.push({
                            x1: candidateRect.x1 - pad,
                            y1: candidateRect.y1 - pad,
                            x2: candidateRect.x2 + pad,
                            y2: candidateRect.y2 + pad,
                            marker: mk,
                        });
                    }
                    // Crisp vertical connector stem from candle dot to badge
                    ctx.save();
                    ctx.setLineDash([2, 2]);
                    ctx.strokeStyle = badgeBorder;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(mx, dotY);
                    ctx.lineTo(mx, isPump ? pillY + newsPillH / 2 : pillY - newsPillH / 2);
                    ctx.stroke();
                    ctx.restore();

                    this._drawPill(ctx, pillX, pillY, pillText, badgeBg, badgeBorder, badgeFg, newsFont, isDark, isMobileCompact);
                }
            }
        }

        // 6E. Live NO-TRADE / Flash-Shock Warning Pill when Spike Hazard Shield vetoes entry
        if (this._primitive.showSpikeShield && spikeHazard && spikeHazard.shouldVeto) {
            const warnFont = isMobileCompact
                ? '700 7.2px Inter, system-ui, sans-serif'
                : '700 9.5px Inter, system-ui, sans-serif';
            const warnText = isMobileCompact ? `⛔ SPIKE RISK ${spikeHazard.hazardScore}%` : spikeHazard.headline;
            ctx.save();
            ctx.font = warnFont;
            const warnW = Math.ceil(ctx.measureText(warnText).width + 16);
            ctx.restore();
            const warnX = Math.max(8, Math.round((width - warnW) * 0.5));
            const warnY = Math.max(16, topOffset + (isMobileCompact ? 22 : 28));
            this._drawPill(
                ctx,
                warnX,
                warnY,
                warnText,
                isDark ? 'rgba(127, 29, 29, 0.88)' : 'rgba(254, 226, 226, 0.96)',
                isDark ? 'rgba(248, 113, 113, 0.95)' : 'rgba(220, 38, 38, 0.88)',
                isDark ? '#fecaca' : '#991b1b',
                warnFont,
                isDark,
                isMobileCompact
            );
        }

        // 7. Smart Auto-Placed Vertically Aligned Label Stack (never overlaps live candles or active Manual Trade pills)
        if (railItems.length > 0) {
            const railFont = isMobileCompact
                ? '700 7px ui-monospace, SFMono-Regular, monospace'
                : '700 9px ui-monospace, SFMono-Regular, monospace';
            const railPillH = isMobileCompact ? 13 : 18;
            ctx.font = railFont;
            const minGap = isMobileCompact ? 14.5 : 19;
            const topBound = Math.min(Math.max(10, topOffset + (isMobileCompact ? 6 : 8)), Math.max(10, height - 20));
            const botBound = Math.max(topBound + minGap, height - 10);
            const maxSlots = Math.max(1, Math.floor((botBound - topBound) / minGap) + 1);

            // Drop lowest-priority labels cleanly on short chart heights instead of stacking into a blob
            let visibleRailItems = railItems;
            if (visibleRailItems.length > maxSlots) {
                visibleRailItems = [...visibleRailItems]
                    .sort((a, b) => a.priority - b.priority || a.rawY - b.rawY)
                    .slice(0, maxSlots);
            }

            let maxColW = isMobileCompact ? 68 : 114;
            const railPadExtra = isMobileCompact ? 13 : 18;
            for (const item of visibleRailItems) {
                const w = ctx.measureText(`${item.title} ${item.priceText}`).width + railPadExtra;
                if (w > maxColW) maxColW = w;
            }
            const colWidth = Math.ceil(
                Math.min(
                    maxColW,
                    isMobileCompact
                        ? Math.max(68, Math.floor(width * 0.31))
                        : Math.max(100, width - 16)
                )
            );
            const dockMargin = isMobileCompact ? 6 : 10;
            const edgePad = isMobileCompact ? 4 : 6;
            const rightDockX = xRight + dockMargin;
            const canDockRight = rightDockX + colWidth <= width - edgePad;
            const leftDockX = xStart - colWidth - dockMargin;
            // Reserve left-outside slot for TP1/TP2 targets when targets are visible
            const canDockLeft = !canDockRight && leftTargetRailItems.length === 0 && leftDockX >= edgePad;

            // Choose cleanest rail side: right margin -> left outside box -> translucent right-edge fallback
            const railPlacement: 'right' | 'left' | 'overlay' = canDockRight
                ? 'right'
                : canDockLeft
                    ? 'left'
                    : 'overlay';
            const labelColX =
                railPlacement === 'right'
                    ? rightDockX
                    : railPlacement === 'left'
                        ? leftDockX
                        : Math.max(edgePad, width - colWidth - edgePad);
            const pillAlpha = railPlacement === 'overlay' ? (isMobileCompact ? 0.72 : 0.76) : 1;

            // Sort top-to-bottom and resolve vertical overlaps (minGap = 19px)
            visibleRailItems.sort((a, b) => a.rawY - b.rawY);

            for (let i = 0; i < visibleRailItems.length; i++) {
                visibleRailItems[i].drawY = clampY(visibleRailItems[i].rawY, topBound, botBound);
                if (i > 0 && visibleRailItems[i].drawY - visibleRailItems[i - 1].drawY < minGap) {
                    visibleRailItems[i].drawY = visibleRailItems[i - 1].drawY + minGap;
                }
            }
            // Push up from bottom if overflowed, then keep top item inside viewport
            if (visibleRailItems[visibleRailItems.length - 1].drawY > botBound) {
                visibleRailItems[visibleRailItems.length - 1].drawY = botBound;
                for (let i = visibleRailItems.length - 2; i >= 0; i--) {
                    if (visibleRailItems[i + 1].drawY - visibleRailItems[i].drawY < minGap) {
                        visibleRailItems[i].drawY = visibleRailItems[i + 1].drawY - minGap;
                    }
                }
            }
            if (visibleRailItems[0].drawY < topBound) {
                const shift = topBound - visibleRailItems[0].drawY;
                for (let i = 0; i < visibleRailItems.length; i++) {
                    visibleRailItems[i].drawY = Math.min(botBound, visibleRailItems[i].drawY + shift);
                }
            }

            // Draw leader lines & pills (auto-dodging active Manual Trade Entry/SL/TP/Limit pills)
            for (const item of visibleRailItems) {
                let drawX = labelColX;
                let drawY = item.drawY;
                let dodgedMode: 'none' | 'left' | 'flip' | 'vertical' = 'none';

                if (tradeBoxes.length > 0) {
                    const placed = resolveIndicatorPillPlacement({
                        desiredX: labelColX,
                        desiredCenterY: item.drawY,
                        pillW: colWidth,
                        pillH: railPillH,
                        canvasW: width,
                        canvasH: height,
                        tradeBoxes,
                        otherRects: placedZoneRects,
                        preferredDodge: 'left',
                        padX: isMobileCompact ? 5 : 8,
                        padY: isMobileCompact ? 2 : 3,
                        minX: edgePad,
                        maxX: Math.max(edgePad, width - colWidth - edgePad),
                        minY: topBound,
                        maxY: botBound,
                    });
                    drawX = placed.x;
                    drawY = placed.centerY;
                    dodgedMode = placed.dodged;
                    placedZoneRects.push(placed.rect);
                } else {
                    placedZoneRects.push({
                        x1: drawX,
                        x2: drawX + colWidth,
                        y1: drawY - railPillH / 2,
                        y2: drawY + railPillH / 2,
                    });
                }

                if (railPlacement === 'right' && dodgedMode === 'none') {
                    const elbowX = xRight + Math.max(4, Math.floor((drawX - xRight) * 0.45));
                    ctx.save();
                    ctx.setLineDash([2, 2]);
                    ctx.strokeStyle = item.lineColor;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(xRight, item.rawY);
                    if (Math.abs(drawY - item.rawY) <= 1) {
                        ctx.lineTo(drawX, drawY);
                    } else {
                        ctx.lineTo(elbowX, item.rawY);
                        ctx.lineTo(elbowX, drawY);
                        ctx.lineTo(drawX, drawY);
                    }
                    ctx.stroke();
                    ctx.restore();
                } else if (railPlacement === 'left' && dodgedMode === 'none') {
                    const pillRightEdge = drawX + colWidth;
                    const elbowX = xStart - Math.max(4, Math.floor((xStart - pillRightEdge) * 0.45));
                    ctx.save();
                    ctx.setLineDash([2, 2]);
                    ctx.strokeStyle = item.lineColor;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(xStart, item.rawY);
                    if (Math.abs(drawY - item.rawY) <= 1) {
                        ctx.lineTo(pillRightEdge, drawY);
                    } else {
                        ctx.lineTo(elbowX, item.rawY);
                        ctx.lineTo(elbowX, drawY);
                        ctx.lineTo(pillRightEdge, drawY);
                    }
                    ctx.stroke();
                    ctx.restore();
                } else if (dodgedMode !== 'none') {
                    const pillRightEdge = drawX + colWidth;
                    const connectFromX = pillRightEdge < xRight ? pillRightEdge + 2 : drawX - 2;
                    const connectToX = xRight;
                    if (Math.abs(connectToX - connectFromX) >= 4) {
                        ctx.save();
                        ctx.setLineDash([2, 2]);
                        ctx.strokeStyle = item.lineColor;
                        ctx.lineWidth = 1;
                        ctx.globalAlpha = 0.65;
                        ctx.beginPath();
                        ctx.moveTo(connectFromX, drawY);
                        if (Math.abs(drawY - item.rawY) <= 1.5) {
                            ctx.lineTo(connectToX, item.rawY);
                        } else {
                            const midX = Math.round((connectFromX + connectToX) * 0.5);
                            ctx.lineTo(midX, drawY);
                            ctx.lineTo(midX, item.rawY);
                            ctx.lineTo(connectToX, item.rawY);
                        }
                        ctx.stroke();
                        ctx.restore();
                    }
                }

                this._drawAlignedRailPill(
                    ctx,
                    drawX,
                    drawY,
                    colWidth,
                    item.title,
                    item.priceText,
                    item.bg,
                    item.border,
                    item.fg,
                    railFont,
                    pillAlpha,
                    isDark,
                    isMobileCompact
                );
            }
        }

        // 7B. Dedicated Left-Side TP1 / TP2 Target Rail (always anchored to the LEFT side of the zone)
        if (leftTargetRailItems.length > 0) {
            const railFont = isMobileCompact
                ? '700 7px ui-monospace, SFMono-Regular, monospace'
                : '700 9px ui-monospace, SFMono-Regular, monospace';
            const railPillH = isMobileCompact ? 13 : 18;
            ctx.font = railFont;
            const minGap = isMobileCompact ? 15 : 21;
            const topBound = Math.min(Math.max(10, topOffset + (isMobileCompact ? 6 : 8)), Math.max(10, height - 20));
            const botBound = Math.max(topBound + minGap, height - 10);
            const maxSlots = Math.max(1, Math.floor((botBound - topBound) / minGap) + 1);

            let visibleTargets = leftTargetRailItems;
            if (visibleTargets.length > maxSlots) {
                visibleTargets = [...visibleTargets]
                    .sort((a, b) => a.priority - b.priority || a.rawY - b.rawY)
                    .slice(0, maxSlots);
            }

            let maxColW = isMobileCompact ? 64 : 114;
            const targetPadExtra = isMobileCompact ? 13 : 20;
            for (const item of visibleTargets) {
                const w = ctx.measureText(`${item.title} ${item.priceText}`).width + targetPadExtra;
                if (w > maxColW) maxColW = w;
            }
            const colWidth = Math.ceil(
                Math.min(
                    maxColW,
                    isMobileCompact
                        ? Math.max(64, Math.floor(width * 0.28))
                        : Math.max(100, width - 16)
                )
            );
            const edgePad = isMobileCompact ? 4 : 6;
            const outsideLeftX = xStart - colWidth - (isMobileCompact ? 6 : 10);
            const dockedOutsideLeft = outsideLeftX >= edgePad;
            const targetColX = dockedOutsideLeft ? outsideLeftX : Math.max(edgePad, xStart + (isMobileCompact ? 4 : 6));
            const targetPillAlpha = dockedOutsideLeft
                ? (isMobileCompact ? 0.88 : 0.96)
                : (isMobileCompact ? 0.72 : 0.88);

            visibleTargets.sort((a, b) => a.rawY - b.rawY);
            for (let i = 0; i < visibleTargets.length; i++) {
                visibleTargets[i].drawY = clampY(visibleTargets[i].rawY, topBound, botBound);
                if (i > 0 && visibleTargets[i].drawY - visibleTargets[i - 1].drawY < minGap) {
                    visibleTargets[i].drawY = visibleTargets[i - 1].drawY + minGap;
                }
            }
            if (visibleTargets[visibleTargets.length - 1].drawY > botBound) {
                visibleTargets[visibleTargets.length - 1].drawY = botBound;
                for (let i = visibleTargets.length - 2; i >= 0; i--) {
                    if (visibleTargets[i + 1].drawY - visibleTargets[i].drawY < minGap) {
                        visibleTargets[i].drawY = visibleTargets[i + 1].drawY - minGap;
                    }
                }
            }
            if (visibleTargets[0].drawY < topBound) {
                const shift = topBound - visibleTargets[0].drawY;
                for (let i = 0; i < visibleTargets.length; i++) {
                    visibleTargets[i].drawY = Math.min(botBound, visibleTargets[i].drawY + shift);
                }
            }

            for (const item of visibleTargets) {
                let drawX = targetColX;
                let drawY = item.drawY;
                if (tradeBoxes.length > 0) {
                    const placed = resolveIndicatorPillPlacement({
                        desiredX: targetColX,
                        desiredCenterY: item.drawY,
                        pillW: colWidth,
                        pillH: railPillH,
                        canvasW: width,
                        canvasH: height,
                        tradeBoxes,
                        otherRects: placedZoneRects,
                        preferredDodge: 'left',
                        padX: isMobileCompact ? 5 : 8,
                        padY: isMobileCompact ? 2 : 3,
                        minX: edgePad,
                        maxX: Math.max(edgePad, width - colWidth - edgePad),
                        minY: topBound,
                        maxY: botBound,
                    });
                    drawX = placed.x;
                    drawY = placed.centerY;
                    placedZoneRects.push(placed.rect);
                } else {
                    placedZoneRects.push({
                        x1: drawX,
                        x2: drawX + colWidth,
                        y1: drawY - railPillH / 2,
                        y2: drawY + railPillH / 2,
                    });
                }

                if (dockedOutsideLeft) {
                    const pillRightEdge = drawX + colWidth;
                    const elbowX = xStart - Math.max(4, Math.floor((xStart - pillRightEdge) * 0.45));
                    ctx.save();
                    ctx.setLineDash([2, 2]);
                    ctx.strokeStyle = item.lineColor;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(xStart, item.rawY);
                    if (Math.abs(drawY - item.rawY) <= 1) {
                        ctx.lineTo(pillRightEdge, drawY);
                    } else {
                        ctx.lineTo(elbowX, item.rawY);
                        ctx.lineTo(elbowX, drawY);
                        ctx.lineTo(pillRightEdge, drawY);
                    }
                    ctx.stroke();
                    ctx.restore();
                }

                this._drawAlignedRailPill(
                    ctx,
                    drawX,
                    drawY,
                    colWidth,
                    item.title,
                    item.priceText,
                    item.bg,
                    item.border,
                    item.fg,
                    railFont,
                    targetPillAlpha,
                    isDark,
                    isMobileCompact
                );
            }
        }

        // 7. Minimal Fallback Corner Pill when floating HUD is disabled (width-clamped for split/mobile panels)
        if (!showHud) {
            const pillFont = isMobileCompact
                ? '700 7.2px Inter, system-ui, sans-serif'
                : '700 9.5px Inter, system-ui, sans-serif';
            const displayState = !showFakeouts && (data.state === 'FAKEOUT_BULL_TRAP' || data.state === 'FAKEOUT_BEAR_TRAP')
                ? 'ACTIVE RANGE'
                : data.stateLabel;
            let text = isMobileCompact
                ? `ZONE · ${displayState} · ${data.biasPct}%`
                : `ZONE · ${displayState} · ${data.biasDirection.toUpperCase()} ${data.biasPct}% · SQZ ${data.squeezeScore}%`;
            const maxTextW = Math.max(54, width - (isMobileCompact ? 20 : 36));
            ctx.save();
            ctx.font = pillFont;
            if (ctx.measureText(text).width > maxTextW) {
                text = `ZONE · ${displayState} · ${data.biasPct}%`;
                while (text.length > 8 && ctx.measureText(`${text}…`).width > maxTextW) {
                    text = text.slice(0, -1);
                }
                if (ctx.measureText(text).width > maxTextW) {
                    text = `${text.trimEnd()}…`;
                }
            }
            ctx.restore();
            this._drawPill(
                ctx,
                isMobileCompact ? 6 : 12,
                Math.max(isMobileCompact ? 12 : 16, topOffset + (isMobileCompact ? 9 : 12)),
                text,
                isDark ? 'rgba(10, 14, 23, 0.88)' : 'rgba(255, 255, 255, 0.94)',
                zoneBorder,
                isDark ? '#e2e8f0' : '#1e293b',
                pillFont,
                isDark,
                isMobileCompact
            );
        }

        if (sharedIndicatorRectsRef) {
            sharedIndicatorRectsRef.current = {
                rects: placedZoneRects,
                updatedAtMs: Date.now(),
            };
        }

        ctx.restore();
    }
}

function clampY(val: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, val));
}

class TradingZonePaneView implements IPrimitivePaneView {
    private _renderer: TradingZonePaneRenderer;

    constructor(primitive: TradingZonePrimitive) {
        this._renderer = new TradingZonePaneRenderer(primitive);
    }

    zOrder(): 'top' | 'bottom' | 'normal' {
        return 'normal';
    }

    renderer(): IPrimitivePaneRenderer {
        return this._renderer;
    }
}

class TradingZonePrimitive implements ISeriesPrimitive {
    chart: IChartApi | null = null;
    series: ISeriesApi<'Candlestick'> | null = null;
    data: TradingZoneResult | null = null;
    mtfConfluence: TradingZoneMtfConfluence | null = null;
    visible: boolean = false;
    showTargets: boolean = true;
    showFakeouts: boolean = true;
    showHistorical: boolean = false;
    showHud: boolean = true;
    showSpikeShield: boolean = true;
    showSpikeNewsMarkers: boolean = true;
    visualStyle: TradingZoneVisualStyle = 'pro';
    isThermalGuard: boolean = false;
    isCompactPhone: boolean = false;
    topOffset: number = 8;
    isDark: boolean = true;
    formatPrice: (price: number) => string = defaultFormatPrice;
    tradePillBoxesRef: React.MutableRefObject<OccupiedTradePillBox[]> | null = null;
    sharedIndicatorRectsRef: React.MutableRefObject<{ rects: PillScreenRect[]; updatedAtMs: number }> | null = null;
    newsMarkerHitBoxesRef: React.MutableRefObject<SpikeNewsHitBox[]> | null = null;

    private _requestUpdate?: () => void;
    private _paneView: TradingZonePaneView;

    constructor() {
        this._paneView = new TradingZonePaneView(this);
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

export const TradingZoneRenderer: React.FC<TradingZoneRendererProps> = ({
    chart,
    series,
    data,
    mtfConfluence = null,
    visible,
    showTargets = true,
    showFakeouts = true,
    showHistorical = false,
    showHud = true,
    showSpikeShield = true,
    showSpikeNewsMarkers = true,
    visualStyle = 'pro',
    isThermalGuard = false,
    isCompactPhone = false,
    topOffset = 8,
    formatPrice = defaultFormatPrice,
    tradePillBoxesRef,
    sharedIndicatorRectsRef,
    newsMarkerHitBoxesRef,
    registerRedrawRef,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const primitiveRef = useRef<TradingZonePrimitive | null>(null);

    useEffect(() => {
        if (!chart || !series || isChartDisposed(chart)) return;

        const primitive = new TradingZonePrimitive();
        primitiveRef.current = primitive;

        try {
            series.attachPrimitive(primitive);
        } catch (err) {
            console.warn('TradingZoneRenderer attachPrimitive skipped:', err);
        }

        if (registerRedrawRef) {
            registerRedrawRef.current = () => {
                primitiveRef.current?.updateAllViews();
            };
        }

        return () => {
            if (sharedIndicatorRectsRef) {
                sharedIndicatorRectsRef.current = { rects: [], updatedAtMs: Date.now() };
            }
            if (newsMarkerHitBoxesRef) {
                newsMarkerHitBoxesRef.current = [];
            }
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

        primitive.data = data;
        primitive.mtfConfluence = mtfConfluence;
        primitive.visible = visible;
        primitive.showTargets = showTargets;
        primitive.showFakeouts = showFakeouts;
        primitive.showHistorical = showHistorical;
        primitive.showHud = showHud;
        primitive.showSpikeShield = showSpikeShield;
        primitive.showSpikeNewsMarkers = showSpikeNewsMarkers;
        primitive.visualStyle = visualStyle;
        primitive.isThermalGuard = isThermalGuard;
        primitive.isCompactPhone = isCompactPhone;
        primitive.topOffset = topOffset;
        primitive.isDark = isDark;
        primitive.formatPrice = formatPrice;
        primitive.tradePillBoxesRef = tradePillBoxesRef ?? null;
        primitive.sharedIndicatorRectsRef = sharedIndicatorRectsRef ?? null;
        primitive.newsMarkerHitBoxesRef = newsMarkerHitBoxesRef ?? null;
        primitive.updateAllViews();
    }, [
        chart,
        series,
        data,
        mtfConfluence,
        visible,
        showTargets,
        showFakeouts,
        showHistorical,
        showHud,
        showSpikeShield,
        showSpikeNewsMarkers,
        visualStyle,
        isThermalGuard,
        isCompactPhone,
        topOffset,
        isDark,
        formatPrice,
        tradePillBoxesRef,
        sharedIndicatorRectsRef,
        newsMarkerHitBoxesRef,
    ]);

    return null;
};
