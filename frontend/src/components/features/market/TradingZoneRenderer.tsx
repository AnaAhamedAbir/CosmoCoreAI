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
import type { TradingZoneResult } from '@/utils/tradingZonePro';

interface TradingZoneRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: TradingZoneResult | null;
    visible: boolean;
    showTargets?: boolean;
    showFakeouts?: boolean;
    showHistorical?: boolean;
    showHud?: boolean;
    isThermalGuard?: boolean;
    topOffset?: number;
    formatPrice?: (price: number) => string;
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
        strokeColor: string,
        spacing: number = 14
    ) {
        if (w <= 2 || h <= 2) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let offset = -h; offset < w + h; offset += spacing) {
            ctx.moveTo(x + offset, y + h);
            ctx.lineTo(x + offset + h, y);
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
        font: string = '700 9.5px Inter, system-ui, sans-serif'
    ) {
        ctx.save();
        ctx.font = font;
        const tw = ctx.measureText(text).width;
        const padX = 6;
        const h = 16;
        const w = Math.ceil(tw + padX * 2);
        this._drawRoundedRect(ctx, x, y - h / 2, w, h, 4);
        ctx.fillStyle = bgColor;
        ctx.fill();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = textColor;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + padX, y + 0.5);
        ctx.restore();
        return w;
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const {
            chart,
            series,
            data,
            visible,
            showTargets,
            showFakeouts,
            showHistorical,
            showHud,
            isThermalGuard,
            topOffset,
            isDark,
            formatPrice,
        } = this._primitive;

        if (!chart || !series || !visible || !data) return;

        const timeScale = chart.timeScale();
        if (!timeScale) return;

        const visibleRange = timeScale.getVisibleRange();
        const visFromRaw = visibleRange ? Number(visibleRange.from) : NaN;
        const visToRaw = visibleRange ? Number(visibleRange.to) : NaN;
        const visFrom = Number.isFinite(visFromRaw) ? visFromRaw : null;
        const visTo = Number.isFinite(visToRaw) ? visToRaw : null;

        const resolveBoxX = (startSec: number, endSec: number): { x1: number; x2: number } | null => {
            if (visFrom !== null && visTo !== null) {
                if (endSec < visFrom || startSec > visTo) return null;
            }
            const x1Raw = timeScale.timeToCoordinate(startSec as any);
            const x2Raw = timeScale.timeToCoordinate(endSec as any);
            if (x1Raw === null && x2Raw === null) {
                if (visFrom !== null && visTo !== null && startSec <= visFrom && endSec >= visTo) {
                    return { x1: 0, x2: width - 4 };
                }
                return null;
            }
            const x1 = x1Raw !== null
                ? Math.max(0, x1Raw)
                : (visFrom !== null && startSec <= visFrom ? 0 : Math.max(0, width - 4));
            const x2 = x2Raw !== null
                ? Math.min(width - 4, x2Raw)
                : (visTo !== null && endSec >= visTo ? width - 4 : x1);
            if (x2 <= x1 + 2) return null;
            return { x1, x2 };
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

                if (x2 - x1 >= 52 && boxH >= 16) {
                    const tag = isBrk ? 'HIST · BRK ▲' : 'HIST · BKD ▼';
                    ctx.font = '700 8.5px Inter, system-ui, sans-serif';
                    ctx.fillStyle = isBrk
                        ? (isDark ? 'rgba(52, 211, 153, 0.7)' : 'rgba(5, 150, 105, 0.75)')
                        : (isDark ? 'rgba(251, 113, 133, 0.7)' : 'rgba(225, 29, 72, 0.75)');
                    ctx.fillText(tag, x1 + 5, yTop + 11);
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
        // Project slightly past live bar only when live bar is inside the right viewport
        const xRight = Math.min(width - 4, Math.max(xLive + 72, xStart + 60));
        const boxW = Math.max(12, xRight - xStart);
        const boxH = Math.max(4, yZoneBot - yZoneTop);

        const isCoiling = data.state === 'COILING';
        const isBreakout = data.state === 'BREAKOUT_CONFIRMED';
        const isBreakdown = data.state === 'BREAKDOWN_CONFIRMED';
        const isFakeout = data.state === 'FAKEOUT_BULL_TRAP' || data.state === 'FAKEOUT_BEAR_TRAP';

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

        // 2B. Upper Supply Band & Lower Demand Band inside the box
        if (yUpperBandBot !== null && yUpperBandBot > yZoneTop) {
            ctx.fillStyle = isDark ? 'rgba(244, 63, 94, 0.14)' : 'rgba(225, 29, 72, 0.10)';
            ctx.fillRect(xStart, yZoneTop, boxW, Math.max(2, yUpperBandBot - yZoneTop));
        }
        if (yLowerBandTop !== null && yZoneBot > yLowerBandTop) {
            ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(5, 150, 105, 0.10)';
            ctx.fillRect(xStart, yLowerBandTop, boxW, Math.max(2, yZoneBot - yLowerBandTop));
        }

        // Box Outline
        ctx.strokeStyle = zoneBorder;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(xStart, yZoneTop, boxW, boxH);

        // 2C. Volume Profile POC / Equilibrium dashed line
        if (yPoc !== null && yPoc >= yZoneTop && yPoc <= yZoneBot) {
            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = isDark ? 'rgba(250, 204, 21, 0.65)' : 'rgba(202, 138, 4, 0.72)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(xStart, yPoc);
            ctx.lineTo(xRight, yPoc);
            ctx.stroke();
            ctx.restore();

            if (boxW >= 110 && boxH >= 34) {
                const pocText = `POC ${formatPrice(az.poc)}`;
                ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
                const pw = ctx.measureText(pocText).width + 10;
                this._drawPill(
                    ctx,
                    Math.max(xStart + 4, xRight - pw - 4),
                    yPoc,
                    pocText,
                    isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.94)',
                    isDark ? 'rgba(250, 204, 21, 0.45)' : 'rgba(202, 138, 4, 0.5)',
                    isDark ? '#fde047' : '#a16207',
                    '700 8.5px ui-monospace, SFMono-Regular, monospace'
                );
            }
        }

        // Zone Header Pill inside top-left of Trading Zone
        if (boxW >= 120 && boxH >= 24) {
            const zoneTitle = `TRADING ZONE · ${az.widthPct.toFixed(2)}% · ${az.durationBars}b`;
            this._drawPill(
                ctx,
                xStart + 6,
                yZoneTop + 12,
                zoneTitle,
                isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)',
                zoneBorder,
                isDark ? '#c7d2fe' : '#3730a3',
                '700 8.5px Inter, system-ui, sans-serif'
            );
        }

        // 3. Breakout Zone Corridor (Above Active Zone)
        const yBrkTop = series.priceToCoordinate(data.breakoutZone.top);
        const yBrkTrigger = series.priceToCoordinate(data.breakoutZone.triggerPrice);
        if (yBrkTop !== null && yZoneTop > yBrkTop) {
            const brkH = Math.max(4, yZoneTop - yBrkTop);
            if (isThermalGuard) {
                // Flat translucent fill on mobile/tablet avoids per-frame gradient + ctx.clip() GPU heat
                ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.11)';
                ctx.fillRect(xStart, yBrkTop, boxW, brkH);
            } else {
                const grad = ctx.createLinearGradient(0, yZoneTop, 0, yBrkTop);
                grad.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.16)');
                grad.addColorStop(1, isDark ? 'rgba(16, 185, 129, 0.03)' : 'rgba(16, 185, 129, 0.02)');
                ctx.fillStyle = grad;
                ctx.fillRect(xStart, yBrkTop, boxW, brkH);

                this._drawHatchedBand(
                    ctx,
                    xStart,
                    yBrkTop,
                    boxW,
                    brkH,
                    isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(5, 150, 105, 0.14)',
                    14
                );
            }

            // Breakout Trigger Line
            if (yBrkTrigger !== null) {
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.92)' : 'rgba(5, 150, 105, 0.92)';
                ctx.lineWidth = isBreakout ? 1.8 : 1.25;
                ctx.beginPath();
                ctx.moveTo(xStart, yBrkTrigger);
                ctx.lineTo(xRight, yBrkTrigger);
                ctx.stroke();
                ctx.restore();

                const brkLabel = `▲ BREAKOUT ${formatPrice(data.breakoutZone.triggerPrice)}`;
                ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
                const bw = ctx.measureText(brkLabel).width + 12;
                const pillX = Math.max(xStart + 4, Math.min(width - bw - 8, xRight - bw - 4));
                const pillY = Math.max(12, Math.min(height - 12, yBrkTrigger - 10));
                this._drawPill(
                    ctx,
                    pillX,
                    pillY,
                    brkLabel,
                    isDark ? 'rgba(6, 78, 59, 0.92)' : 'rgba(236, 253, 245, 0.96)',
                    isDark ? 'rgba(52, 211, 153, 0.75)' : 'rgba(5, 150, 105, 0.65)',
                    isDark ? '#6ee7b7' : '#047857',
                    '700 9px ui-monospace, SFMono-Regular, monospace'
                );
            }
        }

        // 4. Breakdown Zone Corridor (Below Active Zone)
        const yBkdBot = series.priceToCoordinate(data.breakdownZone.bottom);
        const yBkdTrigger = series.priceToCoordinate(data.breakdownZone.triggerPrice);
        if (yBkdBot !== null && yBkdBot > yZoneBot) {
            const bkdH = Math.max(4, yBkdBot - yZoneBot);
            if (isThermalGuard) {
                ctx.fillStyle = isDark ? 'rgba(244, 63, 94, 0.14)' : 'rgba(225, 29, 72, 0.11)';
                ctx.fillRect(xStart, yZoneBot, boxW, bkdH);
            } else {
                const grad = ctx.createLinearGradient(0, yZoneBot, 0, yBkdBot);
                grad.addColorStop(0, isDark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(225, 29, 72, 0.16)');
                grad.addColorStop(1, isDark ? 'rgba(244, 63, 94, 0.03)' : 'rgba(225, 29, 72, 0.02)');
                ctx.fillStyle = grad;
                ctx.fillRect(xStart, yZoneBot, boxW, bkdH);

                this._drawHatchedBand(
                    ctx,
                    xStart,
                    yZoneBot,
                    boxW,
                    bkdH,
                    isDark ? 'rgba(251, 113, 133, 0.16)' : 'rgba(225, 29, 72, 0.14)',
                    14
                );
            }

            // Breakdown Trigger Line
            if (yBkdTrigger !== null) {
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = isDark ? 'rgba(251, 113, 133, 0.92)' : 'rgba(225, 29, 72, 0.92)';
                ctx.lineWidth = isBreakdown ? 1.8 : 1.25;
                ctx.beginPath();
                ctx.moveTo(xStart, yBkdTrigger);
                ctx.lineTo(xRight, yBkdTrigger);
                ctx.stroke();
                ctx.restore();

                const bkdLabel = `▼ BREAKDOWN ${formatPrice(data.breakdownZone.triggerPrice)}`;
                ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
                const bw = ctx.measureText(bkdLabel).width + 12;
                const pillX = Math.max(xStart + 4, Math.min(width - bw - 8, xRight - bw - 4));
                const pillY = Math.max(12, Math.min(height - 12, yBkdTrigger + 10));
                this._drawPill(
                    ctx,
                    pillX,
                    pillY,
                    bkdLabel,
                    isDark ? 'rgba(136, 19, 55, 0.92)' : 'rgba(255, 241, 242, 0.96)',
                    isDark ? 'rgba(251, 113, 133, 0.75)' : 'rgba(225, 29, 72, 0.65)',
                    isDark ? '#fda4af' : '#be123c',
                    '700 9px ui-monospace, SFMono-Regular, monospace'
                );
            }
        }

        // 5. Projected Measured Move Targets (TP1 / TP2 on right projection)
        if (showTargets) {
            const projX1 = Math.max(xStart, xLive - 10);
            const projX2 = xRight;
            const drawTargetLine = (price: number, label: string, side: 'bull' | 'bear', emphasized: boolean) => {
                const y = series.priceToCoordinate(price);
                if (y === null || y < 8 || y > height - 8) return;
                const alpha = emphasized ? 0.85 : 0.38;
                const stroke =
                    side === 'bull'
                        ? (isDark ? `rgba(52, 211, 153, ${alpha})` : `rgba(5, 150, 105, ${alpha})`)
                        : (isDark ? `rgba(251, 113, 133, ${alpha})` : `rgba(225, 29, 72, ${alpha})`);

                ctx.save();
                ctx.setLineDash([2, 3]);
                ctx.strokeStyle = stroke;
                ctx.lineWidth = emphasized ? 1.2 : 0.9;
                ctx.beginPath();
                ctx.moveTo(projX1, y);
                ctx.lineTo(projX2, y);
                ctx.stroke();
                ctx.restore();

                if (emphasized) {
                    const text = `${label} ${formatPrice(price)}`;
                    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
                    const tw = ctx.measureText(text).width + 10;
                    this._drawPill(
                        ctx,
                        Math.max(4, Math.min(width - tw - 6, projX2 - tw)),
                        y,
                        text,
                        isDark ? 'rgba(10, 14, 23, 0.86)' : 'rgba(255, 255, 255, 0.92)',
                        stroke,
                        side === 'bull'
                            ? (isDark ? '#6ee7b7' : '#047857')
                            : (isDark ? '#fda4af' : '#be123c'),
                        '700 8.5px ui-monospace, SFMono-Regular, monospace'
                    );
                }
            };

            const emphasizeBull =
                isBreakout || data.state === 'TESTING_UPPER' || data.biasDirection !== 'bearish';
            const emphasizeBear =
                isBreakdown || data.state === 'TESTING_LOWER' || data.biasDirection !== 'bullish';

            drawTargetLine(data.breakoutTargets.tp1, 'BRK TP1', 'bull', emphasizeBull);
            drawTargetLine(data.breakoutTargets.tp2, 'BRK TP2', 'bull', isBreakout);
            drawTargetLine(data.breakdownTargets.tp1, 'BKD TP1', 'bear', emphasizeBear);
            drawTargetLine(data.breakdownTargets.tp2, 'BKD TP2', 'bear', isBreakdown);
        }

        // 6. On-Chart Event Markers (Breakout / Breakdown / Fakeout Trap)
        if (data.events.length > 0) {
            for (const ev of data.events) {
                const isTrap = ev.kind === 'FAKEOUT_BULL_TRAP' || ev.kind === 'FAKEOUT_BEAR_TRAP';
                if (isTrap && !showFakeouts) continue;

                const ex = timeScale.timeToCoordinate(ev.time as any);
                const ey = series.priceToCoordinate(ev.price);
                if (ex === null || ey === null || ex < 4 || ex > width - 4) continue;

                const isUpMarker = ev.kind === 'BREAKOUT' || ev.kind === 'FAKEOUT_BULL_TRAP';
                const markerY = clampY(isUpMarker ? ey - 16 : ey + 16, 14, height - 14);

                const bg = isTrap
                    ? (isDark ? 'rgba(126, 34, 206, 0.92)' : 'rgba(243, 232, 255, 0.96)')
                    : ev.side === 'bull'
                        ? (isDark ? 'rgba(6, 95, 70, 0.92)' : 'rgba(209, 250, 229, 0.96)')
                        : (isDark ? 'rgba(159, 18, 57, 0.92)' : 'rgba(255, 228, 230, 0.96)');

                const border = isTrap
                    ? '#c084fc'
                    : ev.side === 'bull'
                        ? '#34d399'
                        : '#fb7185';

                const fg = isTrap
                    ? (isDark ? '#f3e8ff' : '#6b21a8')
                    : ev.side === 'bull'
                        ? (isDark ? '#a7f3d0' : '#065f46')
                        : (isDark ? '#fecdd3' : '#9f1239');

                const tag = isTrap ? `⚠ ${ev.label}` : `${ev.label} ${ev.confidence}%`;
                ctx.font = '800 8.5px Inter, system-ui, sans-serif';
                const tw = ctx.measureText(tag).width + 12;
                const px = Math.max(4, Math.min(width - tw - 4, ex - tw / 2));

                this._drawPill(ctx, px, markerY, tag, bg, border, fg, '800 8.5px Inter, system-ui, sans-serif');
            }
        }

        // 7. Minimal Fallback Corner Pill when floating HUD is disabled
        if (!showHud) {
            const text = `ZONE · ${data.stateLabel} · ${data.biasDirection.toUpperCase()} ${data.biasPct}% · SQZ ${data.squeezeScore}%`;
            this._drawPill(
                ctx,
                12,
                Math.max(16, topOffset + 12),
                text,
                isDark ? 'rgba(10, 14, 23, 0.88)' : 'rgba(255, 255, 255, 0.94)',
                zoneBorder,
                isDark ? '#e2e8f0' : '#1e293b',
                '700 9.5px Inter, system-ui, sans-serif'
            );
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
    visible: boolean = false;
    showTargets: boolean = true;
    showFakeouts: boolean = true;
    showHistorical: boolean = false;
    showHud: boolean = true;
    isThermalGuard: boolean = false;
    topOffset: number = 8;
    isDark: boolean = true;
    formatPrice: (price: number) => string = defaultFormatPrice;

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
    visible,
    showTargets = true,
    showFakeouts = true,
    showHistorical = false,
    showHud = true,
    isThermalGuard = false,
    topOffset = 8,
    formatPrice = defaultFormatPrice,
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

        return () => {
            if (primitiveRef.current) {
                safeDetachPrimitive(chart, series, primitiveRef.current);
                primitiveRef.current = null;
            }
        };
    }, [chart, series]);

    useEffect(() => {
        const primitive = primitiveRef.current;
        if (!primitive) return;

        primitive.data = data;
        primitive.visible = visible;
        primitive.showTargets = showTargets;
        primitive.showFakeouts = showFakeouts;
        primitive.showHistorical = showHistorical;
        primitive.showHud = showHud;
        primitive.isThermalGuard = isThermalGuard;
        primitive.topOffset = topOffset;
        primitive.isDark = isDark;
        primitive.formatPrice = formatPrice;
        primitive.updateAllViews();
    }, [
        data,
        visible,
        showTargets,
        showFakeouts,
        showHistorical,
        showHud,
        isThermalGuard,
        topOffset,
        isDark,
        formatPrice,
    ]);

    return null;
};
