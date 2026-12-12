import React, { useEffect, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { useTheme } from '@/context/ThemeContext';
import { safeDetachPrimitive } from '@/utils/chartLifecycle';
import { formatFootprintVolume } from '../../../utils/volumeFormatter';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';
import { OrderFlowRenderSyncPrimitive } from './OrderFlowRenderSyncPrimitive';

import type { FootprintViewMode, FootprintLayoutStyle } from '../../../types/orderflow';

export type FootprintMode = 'bid-ask' | 'delta' | 'imbalance';

export interface FootprintDataTick {
    price: number;
    bidVolume: number;
    askVolume: number;
    isImbalance?: boolean;
    imbalanceType?: 'bid' | 'ask';
    isAskImbalance?: boolean;
    isBidImbalance?: boolean;
    isStackedImbalance?: boolean;
    isUnfinishedAuction?: boolean;
    isAbsorption?: boolean;
}

export interface FootprintCandleData {
    time: number;
    open?: number;
    high: number;
    low: number;
    close?: number;
    pocPrice?: number;
    totalDelta?: number;
    maxDelta?: number;
    minDelta?: number;
    totalVolume?: number;
    hasDeltaDivergence?: boolean;
    divergenceType?: 'bullish' | 'bearish';
    isRealCluster?: boolean;
    tickStep?: number;
    ticks: FootprintDataTick[];
}

interface FootprintRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: FootprintCandleData[];
    visible: boolean;
    mode?: FootprintMode;
    viewMode?: FootprintViewMode;
    layoutStyle?: FootprintLayoutStyle;
    showHistogramBars?: boolean;
    showSignalCallouts?: boolean;
    showDevelopingPoc?: boolean;
    showNakedPoc?: boolean;
    leftAxisOffset?: number;
}

const FONT_CELL = '700 9.5px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_CELL_BOLD = '800 10px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_BADGE = '700 9px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_MICRO = '700 8.5px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_STAR = 'bold 11px monospace';
const FONT_POC_2X = '900 16px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_POC_2X_COMPACT = '900 12px "JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/**
 * Exocharts / ATAS-Style Institutional Footprint Renderer:
 * - Zero listener churn on 5Hz data updates (subscriptions mount once per chart/series/visible).
 * - Median visible candle spacing (immune to weekend/session gaps) + clamped boxWidth.
 * - Full Light/Dark contrast support + 3 Pro Modes (`bid-ask`, `delta`, `imbalance`).
 * - Developing POC (dPOC) gold trail + Naked POC (nPOC) auto-terminating forward rays.
 * - Independent Bid & Ask 300% diagonal imbalances, Stacked Imbalance S/R rays, Absorption glow,
 *   Unfinished Auctions, and bottom Delta + Volume institutional strip.
 */
export const FootprintRenderer: React.FC<FootprintRendererProps> = ({
    chart,
    series,
    data,
    visible,
    mode = 'bid-ask',
    viewMode = 'pro',
    layoutStyle = 'overlay',
    showHistogramBars = true,
    showSignalCallouts = true,
    showDevelopingPoc = true,
    showNakedPoc = true,
    leftAxisOffset = 0,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);
    const dataRef = useRef<FootprintCandleData[]>(data);
    dataRef.current = data;
    const modeRef = useRef<FootprintMode>(mode);
    modeRef.current = mode;
    const viewModeRef = useRef<FootprintViewMode>(viewMode);
    viewModeRef.current = viewMode;
    const layoutStyleRef = useRef<FootprintLayoutStyle>(layoutStyle);
    layoutStyleRef.current = layoutStyle;
    const showBarsRef = useRef<boolean>(showHistogramBars);
    showBarsRef.current = showHistogramBars;
    const showCalloutsRef = useRef<boolean>(showSignalCallouts);
    showCalloutsRef.current = showSignalCallouts;
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const showDpocRef = useRef<boolean>(showDevelopingPoc);
    showDpocRef.current = showDevelopingPoc;
    const showNpocRef = useRef<boolean>(showNakedPoc);
    showNpocRef.current = showNakedPoc;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;

    const drawFootprint = useCallback(() => {
        const canvas = canvasRef.current;
        if (!chart || !series || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const candles = dataRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 0;
        const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 0;
        if (cssW <= 0 || cssH <= 0) return;

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(targetW / cssW, 0, 0, targetH / cssH, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        if ((!candles || candles.length === 0) && layoutStyleRef.current !== 'atas') return;

        try {
            const timeScale = chart.timeScale();
            const logicalRange = timeScale.getVisibleLogicalRange();
            if (!logicalRange) return;

            const timeWidth = timeScale.width();
            const visibleBars = Math.max(1, logicalRange.to - logicalRange.from);
            const avgBarSpacing = timeWidth / visibleBars;
            const leftOff = leftOffsetRef.current;
            const dark = isDarkRef.current;
            const activeMode = modeRef.current;
            const activeViewMode = viewModeRef.current;
            const activeLayoutStyle = layoutStyleRef.current;
            const drawHistogramBars = showBarsRef.current;
            const drawSignalCallouts = showCalloutsRef.current;

            // Pre-compute visible candle X coords and robust median spacing (immune to weekend/session gaps)
            const visibleCandles: Array<{ idx: number; candle: FootprintCandleData; x: number }> = [];
            const spacings: number[] = [];

            for (let i = 0; i < candles.length; i++) {
                const candle = candles[i];
                if (!candle || !candle.ticks || candle.ticks.length === 0) continue;
                const rawX = timeScale.timeToCoordinate(candle.time as any);
                if (rawX === null || rawX < -140 || rawX > timeWidth + 140) continue;
                const x = rawX + leftOff;
                if (visibleCandles.length > 0) {
                    const diff = x - visibleCandles[visibleCandles.length - 1].x;
                    if (diff > 1 && diff < avgBarSpacing * 3.5) {
                        spacings.push(diff);
                    }
                }
                visibleCandles.push({ idx: i, candle, x });
            }

            spacings.sort((a, b) => a - b);
            const candleSpacing =
                spacings.length > 0 ? spacings[Math.floor(spacings.length / 2)] : avgBarSpacing;
            const isZoomedIn = candleSpacing >= (activeLayoutStyle === 'atas' ? 26 : 34);
            const isAtasSide = activeLayoutStyle === 'atas' && isZoomedIn;

            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff, 0, timeWidth, cssH);
            ctx.clip();

            // ATAS Side-by-Side Candlestick Layer: draws crisp candles cleanly on the left spine
            // of each slot (and standard centered candles when zoomed out or on older bars without clusters)
            if (activeLayoutStyle === 'atas') {
                const footprintBarTimes = new Set<number>();
                if (isAtasSide) {
                    for (let i = 0; i < visibleCandles.length; i++) {
                        footprintBarTimes.add(Number(visibleCandles[i].candle.time));
                    }
                }
                const seriesDataFn = (series as any)?.data;
                const seriesBars: Array<{ time: number; open?: number; high?: number; low?: number; close?: number }> =
                    typeof seriesDataFn === 'function' ? seriesDataFn.call(series) || [] : [];
                const visTimeRange = timeScale.getVisibleRange();
                let startBarIdx = 0;
                if (visTimeRange && typeof visTimeRange.from === 'number' && seriesBars.length > 64) {
                    let lo = 0;
                    let hi = seriesBars.length - 1;
                    while (lo < hi) {
                        const mid = (lo + hi) >> 1;
                        if (Number(seriesBars[mid]?.time) < Number(visTimeRange.from)) lo = mid + 1;
                        else hi = mid;
                    }
                    startBarIdx = Math.max(0, lo - 4);
                }

                const barsToRender = seriesBars.length > 0 ? seriesBars : candles;
                const loopStart = seriesBars.length > 0 ? startBarIdx : 0;
                const slotMaxW = Math.max(24, candleSpacing * 0.92);
                const atasColW = Math.min(11, Math.max(5, Math.floor(candleSpacing * 0.14)));

                for (let b = loopStart; b < barsToRender.length; b++) {
                    const bar = barsToRender[b] as any;
                    if (!bar) continue;
                    const barTime = Number(bar.time);
                    const rawBarX = timeScale.timeToCoordinate(bar.time as any);
                    if (rawBarX === null) continue;
                    if (rawBarX > timeWidth + 140) {
                        if (visTimeRange && typeof visTimeRange.to === 'number' && barTime > Number(visTimeRange.to)) {
                            break;
                        }
                        continue;
                    }
                    if (rawBarX < -140) continue;

                    const oVal = Number(bar.open ?? bar.close ?? bar.low);
                    const hVal = Number(bar.high);
                    const lVal = Number(bar.low);
                    const cVal = Number(bar.close ?? bar.open ?? bar.high);
                    if (!Number.isFinite(oVal) || !Number.isFinite(hVal) || !Number.isFinite(lVal) || !Number.isFinite(cVal)) {
                        continue;
                    }

                    const highY = series.priceToCoordinate(hVal);
                    const lowY = series.priceToCoordinate(lVal);
                    const openY = series.priceToCoordinate(oVal);
                    const closeY = series.priceToCoordinate(cVal);
                    if (highY === null || lowY === null || openY === null || closeY === null) continue;

                    const barX = rawBarX + leftOff;
                    const hasAtasClusterHere = isAtasSide && footprintBarTimes.has(barTime);
                    const isBull = cVal >= oVal;
                    const cColor = isBull ? '#22c55e' : '#ef4444';

                    let cCenterX = barX;
                    let bodyW = Math.max(1, Math.min(14, Math.floor(candleSpacing * 0.72)));

                    if (hasAtasClusterHere) {
                        const slotLeftX = barX - slotMaxW / 2;
                        cCenterX = slotLeftX + atasColW / 2;
                        bodyW = Math.max(4, atasColW - 2);

                        // Full-height crisp Open-Close left spine strip + subtle divider
                        const divX = Math.round(slotLeftX + atasColW + 1) + 0.5;
                        ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.20)' : 'rgba(100, 116, 139, 0.20)';
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(divX, Math.min(highY, lowY));
                        ctx.lineTo(divX, Math.max(highY, lowY));
                        ctx.stroke();

                        // Left spine high/low wick stays clean & tight
                        const wickX = Math.round(cCenterX) + 0.5;
                        ctx.strokeStyle = cColor;
                        ctx.lineWidth = 1.2;
                        ctx.beginPath();
                        ctx.moveTo(wickX, highY);
                        ctx.lineTo(wickX, lowY);
                        ctx.stroke();

                        const bodyTop = Math.min(openY, closeY);
                        const bodyH = Math.max(2, Math.abs(closeY - openY));
                        ctx.fillStyle = cColor;
                        ctx.fillRect(cCenterX - bodyW / 2, bodyTop, bodyW, bodyH);
                        continue;
                    }

                    const wickX = Math.round(cCenterX) + 0.5;
                    ctx.strokeStyle = cColor;
                    ctx.lineWidth = bodyW >= 5 ? 1.3 : 1;
                    ctx.beginPath();
                    ctx.moveTo(wickX, highY);
                    ctx.lineTo(wickX, lowY);
                    ctx.stroke();

                    const bodyTop = Math.min(openY, closeY);
                    const bodyH = Math.max(1.5, Math.abs(closeY - openY));
                    ctx.fillStyle = cColor;
                    ctx.fillRect(cCenterX - bodyW / 2, bodyTop, bodyW, bodyH);
                }
            }

            if (visibleCandles.length === 0) {
                ctx.restore();
                return;
            }

            const isCompactWidth = timeWidth < 460;
            const pocFont = isCompactWidth ? FONT_POC_2X_COMPACT : FONT_POC_2X;
            const pocBadgeH = isCompactWidth ? 17 : 21;
            const placedPocLabelYs: number[] = [];

            const drawPocPill = (
                label: string,
                anchorX: number,
                centerY: number,
                align: 'left' | 'right' | 'center',
                variant: 'npoc' | 'dpoc' | 'poc'
            ) => {
                ctx.save();
                ctx.font = pocFont;
                const tw = ctx.measureText(label).width;
                const padX = isCompactWidth ? 5 : 7;
                const pillW = tw + padX * 2;
                const clampedY = Math.max(pocBadgeH / 2 + 2, Math.min(cssH - pocBadgeH / 2 - 2, centerY));
                let px = anchorX;
                if (align === 'right') px = anchorX - pillW;
                else if (align === 'center') px = anchorX - pillW / 2;
                px = Math.max(leftOff + 4, Math.min(leftOff + timeWidth - pillW - 4, px));
                const py = clampedY - pocBadgeH / 2;

                const bg =
                    variant === 'dpoc'
                        ? (dark ? 'rgba(120, 53, 15, 0.88)' : 'rgba(254, 243, 199, 0.95)')
                        : variant === 'poc'
                          ? (dark ? 'rgba(161, 98, 7, 0.92)' : 'rgba(254, 240, 138, 0.96)')
                          : (dark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 251, 235, 0.94)');
                const border =
                    variant === 'dpoc'
                        ? (dark ? 'rgba(251, 191, 36, 0.85)' : 'rgba(217, 119, 6, 0.85)')
                        : (dark ? 'rgba(250, 204, 21, 0.9)' : 'rgba(180, 83, 9, 0.85)');
                const textColor =
                    variant === 'poc'
                        ? (dark ? '#fef9c3' : '#713f12')
                        : (dark ? '#fde047' : '#92400e');

                ctx.fillStyle = bg;
                ctx.beginPath();
                if (ctx.roundRect) {
                    ctx.roundRect(px, py, pillW, pocBadgeH, 6);
                } else {
                    ctx.rect(px, py, pillW, pocBadgeH);
                }
                ctx.fill();
                ctx.strokeStyle = border;
                ctx.lineWidth = 1.5;
                ctx.stroke();

                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = textColor;
                ctx.fillText(label, px + padX, clampedY + 1);
                ctx.restore();
            };

            // 0A. Naked POC (nPOC) Auto-Terminating Forward Rays (3x Bold Labels with anti-collision)
            if (showNpocRef.current && candles.length >= 3) {
                const startLook = Math.max(0, candles.length - 100);
                const rightEdge = leftOff + timeWidth;
                let drawnRays = 0;

                for (let i = candles.length - 2; i >= startLook && drawnRays < 6; i--) {
                    const c = candles[i];
                    const poc = c.pocPrice;
                    if (!poc || !Number.isFinite(poc)) continue;

                    // Check if any subsequent candle touched this POC
                    let touched = false;
                    for (let k = i + 1; k < candles.length; k++) {
                        if (candles[k].low <= poc && candles[k].high >= poc) {
                            touched = true;
                            break;
                        }
                    }
                    if (touched) continue;

                    const y = series.priceToCoordinate(poc);
                    if (y === null || y < 10 || y > cssH - 10) continue;
                    const rawStartX = timeScale.timeToCoordinate(c.time as any);
                    const startX = rawStartX !== null ? Math.max(leftOff, rawStartX + leftOff) : leftOff;
                    if (startX >= rightEdge - 24) continue;

                    drawnRays++;
                    ctx.save();
                    ctx.strokeStyle = dark ? 'rgba(250, 204, 21, 0.55)' : 'rgba(202, 138, 4, 0.65)';
                    ctx.lineWidth = 1.4;
                    ctx.setLineDash([5, 4]);
                    ctx.beginPath();
                    ctx.moveTo(startX, y);
                    ctx.lineTo(rightEdge - 2, y);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.restore();

                    if (!placedPocLabelYs.some((py) => Math.abs(py - y) < pocBadgeH + 4)) {
                        placedPocLabelYs.push(y);
                        drawPocPill('nPOC', rightEdge - 6, y, 'right', 'npoc');
                    }
                }
            }

            // 0B. Developing POC (dPOC) Connecting Gold Line across visible bars + 3x dPOC Badge
            let lastDpocPoint: { x: number; y: number } | null = null;
            let midDpocPoint: { x: number; y: number } | null = null;
            if (showDpocRef.current && visibleCandles.length >= 2) {
                ctx.save();
                ctx.strokeStyle = dark ? 'rgba(250, 204, 21, 0.55)' : 'rgba(202, 138, 4, 0.62)';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                let started = false;
                const dpocPts: Array<{ x: number; y: number }> = [];
                for (let v = 0; v < visibleCandles.length; v++) {
                    const { candle, x } = visibleCandles[v];
                    if (!candle.pocPrice) continue;
                    const py = series.priceToCoordinate(candle.pocPrice);
                    if (py === null) continue;
                    dpocPts.push({ x, y: py });
                    if (!started) {
                        ctx.moveTo(x, py);
                        started = true;
                    } else {
                        ctx.lineTo(x, py);
                    }
                }
                if (started) ctx.stroke();
                ctx.restore();

                if (dpocPts.length > 0) {
                    lastDpocPoint = dpocPts[dpocPts.length - 1];
                    midDpocPoint = dpocPts[Math.max(0, Math.floor(dpocPts.length * 0.65))];
                }
            }

            ctx.font = FONT_CELL;
            ctx.textBaseline = 'middle';
            const charWidth = ctx.measureText('0').width;
            const boxHeight = isAtasSide && candleSpacing < 42 ? 11.5 : 13;
            const minVerticalGap = isAtasSide && candleSpacing < 42 ? 12 : 14;

            for (let v = 0; v < visibleCandles.length; v++) {
                const { candle, x } = visibleCandles[v];

                // Anti-overlap vertical clustering: merge rows within `minVerticalGap` px with weighted Y center
                const renderRows: {
                    y: number;
                    yWeightSum: number;
                    ySum: number;
                    price: number;
                    bidVolume: number;
                    askVolume: number;
                    isPoc: boolean;
                    isImbalance: boolean;
                    imbalanceType?: 'bid' | 'ask';
                    isAskImbalance: boolean;
                    isBidImbalance: boolean;
                    isStackedImbalance: boolean;
                    isUnfinishedAuction: boolean;
                    isAbsorption: boolean;
                }[] = [];

                for (let j = 0; j < candle.ticks.length; j++) {
                    const tick = candle.ticks[j];
                    const y = series.priceToCoordinate(tick.price);
                    if (y === null || y < -20 || y > cssH + 20) continue;

                    const isPoc = tick.price === candle.pocPrice;
                    const tickAskImb = Boolean(tick.isAskImbalance || (tick.isImbalance && tick.imbalanceType === 'ask'));
                    const tickBidImb = Boolean(tick.isBidImbalance || (tick.isImbalance && tick.imbalanceType === 'bid'));
                    const tickVol = Math.max(tick.bidVolume + tick.askVolume, 1e-6);
                    const lastRow = renderRows.length > 0 ? renderRows[renderRows.length - 1] : null;

                    if (lastRow && Math.abs(y - lastRow.y) < minVerticalGap) {
                        lastRow.bidVolume += tick.bidVolume;
                        lastRow.askVolume += tick.askVolume;
                        lastRow.ySum += y * tickVol;
                        lastRow.yWeightSum += tickVol;
                        lastRow.y = lastRow.ySum / lastRow.yWeightSum;
                        if (isPoc) lastRow.isPoc = true;
                        if (tickAskImb) lastRow.isAskImbalance = true;
                        if (tickBidImb) lastRow.isBidImbalance = true;
                        if (tick.isImbalance) {
                            lastRow.isImbalance = true;
                            if (!lastRow.imbalanceType) lastRow.imbalanceType = tick.imbalanceType;
                        }
                        if (tick.isStackedImbalance) lastRow.isStackedImbalance = true;
                        if (tick.isUnfinishedAuction) lastRow.isUnfinishedAuction = true;
                        if (tick.isAbsorption) lastRow.isAbsorption = true;
                    } else {
                        renderRows.push({
                            y,
                            ySum: y * tickVol,
                            yWeightSum: tickVol,
                            price: tick.price,
                            bidVolume: tick.bidVolume,
                            askVolume: tick.askVolume,
                            isPoc,
                            isImbalance: Boolean(tick.isImbalance),
                            imbalanceType: tick.imbalanceType,
                            isAskImbalance: tickAskImb,
                            isBidImbalance: tickBidImb,
                            isStackedImbalance: Boolean(tick.isStackedImbalance),
                            isUnfinishedAuction: Boolean(tick.isUnfinishedAuction),
                            isAbsorption: Boolean(tick.isAbsorption),
                        });
                    }
                }

                // Recompute max row volume AFTER vertical merging so intensity normalization is exact
                let mergedMaxRowVol = 0;
                let mergedMaxAbsDelta = 0;
                for (let r = 0; r < renderRows.length; r++) {
                    const rv = renderRows[r].bidVolume + renderRows[r].askVolume;
                    const ad = Math.abs(renderRows[r].askVolume - renderRows[r].bidVolume);
                    if (rv > mergedMaxRowVol) mergedMaxRowVol = rv;
                    if (ad > mergedMaxAbsDelta) mergedMaxAbsDelta = ad;
                }
                if (mergedMaxRowVol <= 0) mergedMaxRowVol = 1;
                if (mergedMaxAbsDelta <= 0) mergedMaxAbsDelta = 1;

                // Clamp boxWidth strictly inside candleSpacing * 0.92 so neighboring candles NEVER collide
                const maxAllowedW = Math.max(24, candleSpacing * 0.92);
                const atasCandleColW = isAtasSide ? Math.min(11, Math.max(5, Math.floor(candleSpacing * 0.14))) : 0;
                const atasCandleGap = isAtasSide ? 3 : 0;
                const slotLeftX = x - maxAllowedW / 2;
                const clusterLeftX = isAtasSide ? slotLeftX + atasCandleColW + atasCandleGap : slotLeftX;
                const clusterAvailW = isAtasSide
                    ? Math.max(20, maxAllowedW - atasCandleColW - atasCandleGap)
                    : maxAllowedW;

                // Pre-compute uniform column width + center line in ATAS mode so every row aligns cleanly
                let maxAtasChars = 6;
                if (isAtasSide) {
                    for (let r = 0; r < renderRows.length; r++) {
                        const rr = renderRows[r];
                        const rDelta = rr.askVolume - rr.bidVolume;
                        const cLen =
                            activeMode === 'delta'
                                ? formatCompactOrderflowNumber(rDelta, true).length + 2
                                : formatFootprintVolume(rr.bidVolume).length +
                                  1 +
                                  formatFootprintVolume(rr.askVolume).length +
                                  2;
                        if (cLen > maxAtasChars) maxAtasChars = cLen;
                    }
                }
                const atasUniformBoxW = isAtasSide
                    ? Math.min(clusterAvailW, Math.max(28, maxAtasChars * charWidth + 10))
                    : 0;

                // ATAS Open-Close body backdrop, center High-Low wick, and top/bottom price bounds
                if (isAtasSide) {
                    const cHighY = series.priceToCoordinate(candle.high);
                    const cLowY = series.priceToCoordinate(candle.low);
                    const cOpenVal = Number(candle.open ?? candle.close ?? candle.low);
                    const cCloseVal = Number(candle.close ?? candle.open ?? candle.high);
                    const cOpenY = series.priceToCoordinate(cOpenVal);
                    const cCloseY = series.priceToCoordinate(cCloseVal);
                    const isBullCandle = cCloseVal >= cOpenVal;
                    const cMidX = Math.round(clusterLeftX + atasUniformBoxW / 2) + 0.5;

                    if (cHighY !== null && cLowY !== null) {
                        // Subtle High-Low center wick running along '|' column center
                        ctx.strokeStyle = isBullCandle
                            ? (dark ? 'rgba(34, 197, 94, 0.35)' : 'rgba(5, 150, 105, 0.32)')
                            : (dark ? 'rgba(239, 68, 68, 0.35)' : 'rgba(225, 29, 72, 0.32)');
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(cMidX, cHighY);
                        ctx.lineTo(cMidX, cLowY);
                        ctx.stroke();

                        // Crisp High (cyan) & Low (amber) candle cluster bounds
                        ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.78)' : 'rgba(2, 132, 199, 0.75)';
                        ctx.lineWidth = 1.4;
                        ctx.beginPath();
                        ctx.moveTo(clusterLeftX, Math.round(cHighY) + 0.5);
                        ctx.lineTo(clusterLeftX + atasUniformBoxW, Math.round(cHighY) + 0.5);
                        ctx.stroke();

                        ctx.strokeStyle = dark ? 'rgba(250, 204, 21, 0.78)' : 'rgba(202, 138, 4, 0.75)';
                        ctx.beginPath();
                        ctx.moveTo(clusterLeftX, Math.round(cLowY) + 0.5);
                        ctx.lineTo(clusterLeftX + atasUniformBoxW, Math.round(cLowY) + 0.5);
                        ctx.stroke();
                    }

                    if (cOpenY !== null && cCloseY !== null) {
                        const bodyTopY = Math.min(cOpenY, cCloseY);
                        const bodyRectH = Math.max(2, Math.abs(cCloseY - cOpenY));
                        ctx.fillStyle = isBullCandle
                            ? (dark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.07)')
                            : (dark ? 'rgba(244, 63, 94, 0.08)' : 'rgba(244, 63, 94, 0.07)');
                        ctx.fillRect(clusterLeftX, bodyTopY, atasUniformBoxW, bodyRectH);
                        ctx.strokeStyle = isBullCandle
                            ? (dark ? 'rgba(16, 185, 129, 0.30)' : 'rgba(5, 150, 105, 0.26)')
                            : (dark ? 'rgba(244, 63, 94, 0.30)' : 'rgba(225, 29, 72, 0.26)');
                        ctx.lineWidth = 1;
                        ctx.strokeRect(clusterLeftX + 0.5, bodyTopY + 0.5, Math.max(1, atasUniformBoxW - 1), Math.max(1, bodyRectH - 1));
                    }
                }

                for (let r = 0; r < renderRows.length; r++) {
                    const row = renderRows[r];
                    const bidStr = formatFootprintVolume(row.bidVolume);
                    const askStr = formatFootprintVolume(row.askVolume);
                    const sepStr = isAtasSide ? '|' : '×';
                    const rowVol = row.bidVolume + row.askVolume;
                    const rowDelta = row.askVolume - row.bidVolume;

                    const isFeatureRow =
                        row.isPoc ||
                        row.isImbalance ||
                        row.isStackedImbalance ||
                        row.isAbsorption ||
                        row.isUnfinishedAuction;

                    const totalChars =
                        activeMode === 'delta'
                            ? formatCompactOrderflowNumber(rowDelta, true).length + 2
                            : bidStr.length + sepStr.length + askStr.length + 2;
                    const rawBoxWidth = isAtasSide
                        ? atasUniformBoxW
                        : Math.min(clusterAvailW, Math.max(30, totalChars * charWidth + 8));
                    const rawBoxX = isAtasSide ? clusterLeftX : x - rawBoxWidth / 2;
                    const boxWidth = Math.round(rawBoxWidth);
                    const boxH = Math.round(boxHeight);
                    const rowY = Math.round(row.y);
                    const boxX = Math.round(rawBoxX);
                    const boxCenterX = Math.round(boxX + boxWidth / 2);
                    const boxY = Math.round(rowY - boxH / 2);

                    // 1. Absorption Glow
                    if (row.isAbsorption) {
                        const radius = isZoomedIn ? boxWidth * 0.65 : 14;
                        const glowX = isAtasSide ? boxCenterX : Math.round(x);
                        const grad = ctx.createRadialGradient(glowX, rowY, 1, glowX, rowY, radius);
                        grad.addColorStop(0, dark ? 'rgba(168, 85, 247, 0.36)' : 'rgba(147, 51, 234, 0.25)');
                        grad.addColorStop(1, 'rgba(168, 85, 247, 0)');
                        ctx.fillStyle = grad;
                        ctx.fillRect(glowX - radius, rowY - boxH, radius * 2, boxH * 2);
                    }

                    // 2. Stacked Imbalance Horizontal S/R Zone Ray
                    if (row.isStackedImbalance && (row.isAskImbalance || row.isBidImbalance || row.imbalanceType)) {
                        const rayW = isZoomedIn ? Math.max(candleSpacing * 1.8, 48) : Math.max(candleSpacing * 1.1, 18);
                        const startX = isZoomedIn ? boxX + boxWidth : Math.round(x + 4);
                        const isBuyZone = row.isAskImbalance || row.imbalanceType === 'ask';
                        ctx.fillStyle = isBuyZone ? 'rgba(16, 185, 129, 0.14)' : 'rgba(244, 63, 94, 0.14)';
                        ctx.fillRect(startX, boxY, rayW, boxH);

                        ctx.strokeStyle = isBuyZone ? 'rgba(16, 185, 129, 0.6)' : 'rgba(244, 63, 94, 0.6)';
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(startX, boxY + 0.5);
                        ctx.lineTo(startX + rayW, boxY + 0.5);
                        ctx.stroke();
                    }

                    if (!isZoomedIn) continue;

                    // Signal Mode: skip dense micro-numbers so beginner/mobile users see only POC, Stacked Zones, Absorption & Callout Pills
                    if (activeViewMode === 'signal' && !isFeatureRow) {
                        continue;
                    }

                    // In 'imbalance' focus mode, dim non-key noise rows so POC/Imbalance/Absorption pop
                    const dimAlpha = activeMode === 'imbalance' && !isFeatureRow ? 0.26 : 1.0;
                    ctx.save();
                    if (dimAlpha < 1.0) ctx.globalAlpha = dimAlpha;

                    // 3. Crisp Pixel-Snapped Cell Background Shading
                    const dominance = rowVol > 0 ? Math.abs(rowDelta) / rowVol : 0;
                    const volRatio = Math.min(1, rowVol / mergedMaxRowVol);
                    const alpha = (isAtasSide ? 0.22 : 0.18) + volRatio * 0.28 + dominance * 0.16;

                    ctx.fillStyle =
                        rowDelta >= 0
                            ? `rgba(16, 185, 129, ${Math.min(0.56, alpha).toFixed(2)})`
                            : `rgba(244, 63, 94, ${Math.min(0.56, alpha).toFixed(2)})`;

                    ctx.fillRect(boxX, boxY, boxWidth, boxH);

                    // Light theme-aware contrast scrim without dimming crispness
                    ctx.fillStyle = dark ? 'rgba(4, 7, 15, 0.28)' : 'rgba(255, 255, 255, 0.58)';
                    ctx.fillRect(boxX, boxY, boxWidth, boxH);

                    // Horizontal Bid (left red) & Ask (right green) Volume Profile Bars inside row
                    if (drawHistogramBars && activeMode !== 'delta' && activeViewMode === 'pro') {
                        const maxSideW = Math.max(4, Math.floor(boxWidth / 2) - 2);
                        const bidBarW = Math.round(Math.min(maxSideW, (row.bidVolume / mergedMaxRowVol) * maxSideW * 1.45));
                        const askBarW = Math.round(Math.min(maxSideW, (row.askVolume / mergedMaxRowVol) * maxSideW * 1.45));
                        if (bidBarW > 1) {
                            ctx.fillStyle = dark ? 'rgba(244, 63, 94, 0.36)' : 'rgba(225, 29, 72, 0.26)';
                            ctx.fillRect(boxCenterX - bidBarW, boxY + 1, bidBarW, boxH - 2);
                        }
                        if (askBarW > 1) {
                            ctx.fillStyle = dark ? 'rgba(16, 185, 129, 0.36)' : 'rgba(5, 150, 105, 0.26)';
                            ctx.fillRect(boxCenterX, boxY + 1, askBarW, boxH - 2);
                        }
                    }

                    // Delta-Profile bar overlay when mode === 'delta'
                    if (activeMode === 'delta') {
                        const deltaFrac = Math.min(1, Math.abs(rowDelta) / mergedMaxAbsDelta);
                        const barW = Math.round(Math.max(3, deltaFrac * (boxWidth - 2)));
                        ctx.fillStyle =
                            rowDelta >= 0
                                ? (dark ? 'rgba(16, 185, 129, 0.44)' : 'rgba(16, 185, 129, 0.36)')
                                : (dark ? 'rgba(244, 63, 94, 0.44)' : 'rgba(244, 63, 94, 0.36)');
                        ctx.fillRect(boxX + 1, boxY + 1, barW, boxH - 2);
                    }

                    // 4. Crisp Half-Pixel Snapped POC Box or Imbalance Border
                    if (row.isPoc) {
                        ctx.strokeStyle = dark ? '#facc15' : '#ca8a04';
                        ctx.lineWidth = 1.4;
                        ctx.strokeRect(boxX + 0.5, boxY + 0.5, Math.max(1, boxWidth - 1), Math.max(1, boxH - 1));
                    } else if (row.isImbalance) {
                        ctx.strokeStyle = row.isAskImbalance
                            ? (dark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(5, 150, 105, 0.85)')
                            : (dark ? 'rgba(251, 113, 133, 0.85)' : 'rgba(225, 29, 72, 0.85)');
                        ctx.lineWidth = 1;
                        ctx.strokeRect(boxX + 0.5, boxY + 0.5, Math.max(1, boxWidth - 1), Math.max(1, boxH - 1));
                    }

                    // 5. Unfinished Auction Marker
                    if (row.isUnfinishedAuction) {
                        ctx.font = FONT_STAR;
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = dark ? '#fbbf24' : '#d97706';
                        if (isAtasSide) {
                            ctx.textAlign = 'left';
                            ctx.fillText('★', boxX + boxWidth + 2, rowY);
                        } else {
                            ctx.textAlign = 'right';
                            ctx.fillText('★', boxX - 2, rowY);
                        }
                    }

                    // 6. Monospace Cluster Digits OR Clean Signal Mode Tags (integer pixel coords for razor-sharp text)
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(boxX + 1, boxY, Math.max(4, boxWidth - 2), boxH);
                    ctx.clip();
                    ctx.textBaseline = 'middle';
                    if (activeViewMode === 'signal') {
                        const sigTag = row.isAbsorption
                            ? 'ABSORB'
                            : row.isStackedImbalance
                              ? (row.isAskImbalance ? 'STACK BUY' : 'STACK SELL')
                              : row.isPoc
                                ? 'POC'
                                : row.isAskImbalance
                                  ? 'BUY IMB'
                                  : 'SELL IMB';
                        ctx.font = FONT_MICRO;
                        ctx.textAlign = 'center';
                        ctx.fillStyle = row.isAbsorption
                            ? (dark ? '#d8b4fe' : '#6b21a8')
                            : row.isPoc
                              ? (dark ? '#fde047' : '#854d0e')
                              : row.isAskImbalance
                                ? (dark ? '#6ee7b7' : '#065f46')
                                : (dark ? '#fda4af' : '#9f1239');
                        ctx.fillText(sigTag, boxCenterX, rowY, Math.max(12, boxWidth - 4));
                    } else if (activeMode === 'delta') {
                        const dLabel = formatCompactOrderflowNumber(rowDelta, true);
                        ctx.font = row.isImbalance ? FONT_CELL_BOLD : FONT_CELL;
                        ctx.textAlign = 'center';
                        ctx.fillStyle =
                            rowDelta >= 0
                                ? (dark ? '#6ee7b7' : '#047857')
                                : (dark ? '#fda4af' : '#be123c');
                        ctx.fillText(dLabel, boxCenterX, rowY, Math.max(10, boxWidth - 4));
                    } else {
                        const halfW = Math.max(8, Math.floor(boxWidth / 2) - 4);
                        // Divider '|' in ATAS mode or '×' in Overlay mode centered
                        ctx.font = FONT_CELL;
                        ctx.textAlign = 'center';
                        ctx.fillStyle = isAtasSide
                            ? (dark ? 'rgba(203, 213, 225, 0.65)' : 'rgba(51, 65, 85, 0.65)')
                            : (dark ? 'rgba(148, 163, 184, 0.7)' : 'rgba(71, 85, 105, 0.7)');
                        ctx.fillText(sepStr, boxCenterX, rowY);

                        // Bid Volume (left of divider) — independent isBidImbalance highlight
                        ctx.font = row.isBidImbalance ? FONT_CELL_BOLD : FONT_CELL;
                        ctx.textAlign = 'right';
                        ctx.fillStyle = row.isBidImbalance
                            ? (dark ? '#fda4af' : '#9f1239')
                            : isAtasSide
                              ? (dark ? '#f1f5f9' : '#0f172a')
                              : (dark ? '#f87171' : '#e11d48');
                        ctx.fillText(bidStr, boxCenterX - 4, rowY, halfW);

                        // Ask Volume (right of divider) — independent isAskImbalance highlight
                        ctx.font = row.isAskImbalance ? FONT_CELL_BOLD : FONT_CELL;
                        ctx.textAlign = 'left';
                        ctx.fillStyle = row.isAskImbalance
                            ? (dark ? '#6ee7b7' : '#065f46')
                            : isAtasSide
                              ? (dark ? '#e2e8f0' : '#1e293b')
                              : (dark ? '#4ade80' : '#059669');
                        ctx.fillText(askStr, boxCenterX + 4, rowY, halfW);
                    }
                    ctx.restore();

                    ctx.restore();
                }

                // 7. Bottom Candle Delta + Volume Institutional Readout + Divergence Badge
                const lowY = series.priceToCoordinate(candle.low);
                if (lowY !== null && lowY < cssH - 16) {
                    let cursorY = lowY + 12;

                    if (isZoomedIn && candle.totalDelta !== undefined) {
                        const dVal = candle.totalDelta;
                        const deltaLabel = `Δ ${formatCompactOrderflowNumber(dVal, true)}`;
                        ctx.font = FONT_BADGE;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        const pillW = Math.min(maxAllowedW, Math.max(34, deltaLabel.length * 5.5 + 8));
                        ctx.fillStyle = dVal >= 0
                            ? (dark ? 'rgba(6, 78, 59, 0.88)' : 'rgba(209, 250, 229, 0.94)')
                            : (dark ? 'rgba(136, 19, 55, 0.88)' : 'rgba(255, 228, 230, 0.94)');
                        ctx.beginPath();
                        if (ctx.roundRect) {
                            ctx.roundRect(x - pillW / 2, cursorY - 6.5, pillW, 13, 3);
                        } else {
                            ctx.rect(x - pillW / 2, cursorY - 6.5, pillW, 13);
                        }
                        ctx.fill();
                        ctx.fillStyle = dVal >= 0
                            ? (dark ? '#6ee7b7' : '#065f46')
                            : (dark ? '#fda4af' : '#9f1239');
                        ctx.fillText(deltaLabel, x, cursorY, Math.max(12, pillW - 4));
                        cursorY += 14;

                        // Total Volume micro-row when zoomed in cleanly
                        if (candleSpacing >= 46 && candle.totalVolume && candle.totalVolume > 0 && cursorY < cssH - 10) {
                            ctx.font = FONT_MICRO;
                            ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.85)' : 'rgba(71, 85, 105, 0.85)';
                            ctx.fillText(`V ${formatCompactOrderflowNumber(candle.totalVolume)}`, x, cursorY, maxAllowedW);
                            cursorY += 12;
                        }
                    }

                    if (candle.hasDeltaDivergence && candleSpacing > 18 && cursorY < cssH - 6) {
                        const isBullDiv = candle.divergenceType === 'bullish';
                        const divText = candleSpacing >= 44 ? (isBullDiv ? '▲ BULL DIV' : '▼ BEAR DIV') : (isBullDiv ? '▲ DIV' : '▼ DIV');
                        ctx.font = FONT_BADGE;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = isBullDiv
                            ? (dark ? '#34d399' : '#059669')
                            : (dark ? '#fb7185' : '#e11d48');
                        ctx.fillText(divText, x, cursorY, maxAllowedW);
                    }
                }

                // 7B. High-Conviction Actionable Callout Pill (Absorption + Divergence / Stacked Confluence)
                if (drawSignalCallouts && candleSpacing >= 20) {
                    const hasAbsorb = candle.ticks.some((tk) => tk.isAbsorption);
                    const hasStackedBuy = candle.ticks.some((tk) => tk.isStackedImbalance && tk.isAskImbalance);
                    const hasStackedSell = candle.ticks.some((tk) => tk.isStackedImbalance && tk.isBidImbalance);
                    const highY = series.priceToCoordinate(candle.high);
                    const lowPxY = series.priceToCoordinate(candle.low);

                    let calloutText: string | null = null;
                    let isBullCallout = true;
                    if (hasAbsorb && candle.divergenceType === 'bullish') {
                        calloutText = '🟢 BUY ABSORB';
                        isBullCallout = true;
                    } else if (hasAbsorb && candle.divergenceType === 'bearish') {
                        calloutText = '🔴 SELL TRAP';
                        isBullCallout = false;
                    } else if (hasStackedBuy && (candle.totalDelta ?? 0) > 0 && activeViewMode === 'signal') {
                        calloutText = '🟢 STACK BUY';
                        isBullCallout = true;
                    } else if (hasStackedSell && (candle.totalDelta ?? 0) < 0 && activeViewMode === 'signal') {
                        calloutText = '🔴 STACK SELL';
                        isBullCallout = false;
                    }

                    if (calloutText) {
                        const cy = isBullCallout
                            ? (lowPxY !== null ? Math.min(cssH - 14, lowPxY + (isZoomedIn ? 52 : 20)) : null)
                            : (highY !== null ? Math.max(14, highY - 14) : null);
                        if (cy !== null) {
                            ctx.save();
                            ctx.font = FONT_MICRO;
                            const cw = ctx.measureText(calloutText).width + 10;
                            const cx = Math.max(leftOff + 4, Math.min(leftOff + timeWidth - cw - 4, x - cw / 2));
                            ctx.fillStyle = isBullCallout
                                ? (dark ? 'rgba(6, 78, 59, 0.92)' : 'rgba(209, 250, 229, 0.96)')
                                : (dark ? 'rgba(136, 19, 55, 0.92)' : 'rgba(255, 228, 230, 0.96)');
                            ctx.beginPath();
                            if (ctx.roundRect) ctx.roundRect(cx, cy - 7, cw, 14, 4);
                            else ctx.rect(cx, cy - 7, cw, 14);
                            ctx.fill();
                            ctx.strokeStyle = isBullCallout
                                ? (dark ? 'rgba(52, 211, 153, 0.7)' : 'rgba(5, 150, 105, 0.7)')
                                : (dark ? 'rgba(251, 113, 133, 0.7)' : 'rgba(225, 29, 72, 0.7)');
                            ctx.lineWidth = 1;
                            ctx.stroke();
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillStyle = isBullCallout
                                ? (dark ? '#a7f3d0' : '#065f46')
                                : (dark ? '#fecdd3' : '#9f1239');
                            ctx.fillText(calloutText, cx + cw / 2, cy);
                            ctx.restore();
                        }
                    }
                }
            }

            // 8. Prominent 3x POC & dPOC Badges (drawn on top of clusters for crisp legibility)
            const latestVis = visibleCandles[visibleCandles.length - 1];
            if (latestVis && latestVis.candle.pocPrice) {
                const livePocY = series.priceToCoordinate(latestVis.candle.pocPrice);
                if (livePocY !== null && livePocY >= 12 && livePocY <= cssH - 12) {
                    const pocAnchorX = latestVis.x + Math.min(120, Math.max(18, candleSpacing * 0.52));
                    drawPocPill('POC', pocAnchorX, livePocY, 'left', 'poc');
                }
            }
            if (midDpocPoint && (!lastDpocPoint || Math.abs(midDpocPoint.x - lastDpocPoint.x) > 48)) {
                drawPocPill('dPOC', midDpocPoint.x, midDpocPoint.y - pocBadgeH * 0.72, 'center', 'dpoc');
            } else if (lastDpocPoint) {
                drawPocPill('dPOC', lastDpocPoint.x, lastDpocPoint.y - pocBadgeH * 0.85, 'center', 'dpoc');
            }

            ctx.restore();
        } catch (err) {
            console.error('Error in FootprintRenderer:', err);
        }
    }, [chart, series]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            drawFootprint();
        });
    }, [drawFootprint]);

    // Trigger lightweight repaint on data/mode/theme changes WITHOUT tearing down chart listeners!
    useEffect(() => {
        if (!visible) return;
        requestDraw();
    }, [
        data,
        visible,
        mode,
        viewMode,
        layoutStyle,
        showHistogramBars,
        showSignalCallouts,
        isDark,
        showDevelopingPoc,
        showNakedPoc,
        leftAxisOffset,
        requestDraw,
    ]);

    // Mount chart/DOM listeners + Lightweight Charts RenderSync primitive once per chart/series/visible lifecycle
    useEffect(() => {
        if (!visible || !chart || !series || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const parent = canvas.parentElement;
        const resizeObserver = parent ? new ResizeObserver(requestDraw) : null;
        if (parent && resizeObserver) resizeObserver.observe(parent);

        const syncPrimitive = new OrderFlowRenderSyncPrimitive(() => {
            drawFootprint();
        }, 'top');
        series.attachPrimitive(syncPrimitive);

        const timeScale = chart.timeScale();
        timeScale.subscribeVisibleLogicalRangeChange(drawFootprint);
        timeScale.subscribeVisibleTimeRangeChange(drawFootprint);
        timeScale.subscribeSizeChange(requestDraw);

        const chartRoot = parent?.parentElement;
        const handlePointerDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) drawFootprint();
        };
        chartRoot?.addEventListener('wheel', drawFootprint, { passive: true });
        chartRoot?.addEventListener('pointermove', handlePointerDrag, { passive: true });
        chartRoot?.addEventListener('pointerup', drawFootprint, { passive: true });
        chartRoot?.addEventListener('touchmove', drawFootprint, { passive: true });
        chartRoot?.addEventListener('touchend', drawFootprint, { passive: true });
        chartRoot?.addEventListener('dblclick', drawFootprint, { passive: true });

        requestDraw();

        return () => {
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            safeDetachPrimitive(chart, series, syncPrimitive);
            resizeObserver?.disconnect();
            chartRoot?.removeEventListener('wheel', drawFootprint);
            chartRoot?.removeEventListener('pointermove', handlePointerDrag);
            chartRoot?.removeEventListener('pointerup', drawFootprint);
            chartRoot?.removeEventListener('touchmove', drawFootprint);
            chartRoot?.removeEventListener('touchend', drawFootprint);
            chartRoot?.removeEventListener('dblclick', drawFootprint);
            try {
                timeScale.unsubscribeVisibleLogicalRangeChange(drawFootprint);
                timeScale.unsubscribeVisibleTimeRangeChange(drawFootprint);
                timeScale.unsubscribeSizeChange(requestDraw);
            } catch {}
        };
    }, [chart, series, visible, requestDraw, drawFootprint]);

    if (!visible) return null;

    return (
        <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
        />
    );
};
