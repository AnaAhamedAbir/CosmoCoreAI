import React, { useEffect, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { useTheme } from '@/context/ThemeContext';
import { safeDetachPrimitive } from '@/utils/chartLifecycle';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';
import {
    analyzeCandleFlowDominance,
    type CandleFlowAnalysis,
    type OhlcBarLike,
} from '../../../utils/candleBiasMath';
import type { CVDDataPoint } from './CVDChart';
import type { FootprintCandleData } from './FootprintRenderer';
import type { HeatmapLevel } from './LiquidityHeatmapRenderer';
import { OrderFlowRenderSyncPrimitive } from './OrderFlowRenderSyncPrimitive';

interface CandleFlowDominanceRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    candlesRef: React.MutableRefObject<OhlcBarLike[]>;
    cvdData: CVDDataPoint[];
    footprintData: FootprintCandleData[];
    liveLevels?: HeatmapLevel[];
    lookbackCount: number;
    hasFootprintOverlay?: boolean;
}

function drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, rr);
    } else {
        ctx.moveTo(x + rr, y);
        ctx.lineTo(x + w - rr, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
        ctx.lineTo(x + w, y + h - rr);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
        ctx.lineTo(x + rr, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
        ctx.lineTo(x, y + rr);
        ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.closePath();
    }
}

/**
 * Modular Order-Flow Candle Dominance & Next-Candle Bias Overlay:
 * - Renders a clean Buyer vs Seller dominance badge above the Top Wick of the last N candles
 *   in ANY active chart timeframe (`1m`, `5m`, `15m`, `1h`, etc.).
 * - Renders a Next-Candle Flow Bias Pill combining cumulative `ΣBuy vs ΣSell`, Price Action
 *   Absorption detection, and nearby L2 Resting Liquidity Walls — 0-frame locked via `OrderFlowRenderSyncPrimitive`.
 */
export const CandleFlowDominanceRenderer: React.FC<CandleFlowDominanceRendererProps> = ({
    chart,
    series,
    visible,
    candlesRef,
    cvdData,
    footprintData,
    liveLevels,
    lookbackCount,
    hasFootprintOverlay = false,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const primitiveRef = useRef<OrderFlowRenderSyncPrimitive | null>(null);
    const cvdRef = useRef(cvdData);
    cvdRef.current = cvdData;
    const fpRef = useRef(footprintData);
    fpRef.current = footprintData;
    const liveLevelsRef = useRef(liveLevels);
    liveLevelsRef.current = liveLevels;
    const lookbackRef = useRef(lookbackCount);
    lookbackRef.current = lookbackCount;
    const cachedSigRef = useRef<string>('');

    const analysisRef = useRef<CandleFlowAnalysis>({ bars: [], nextForecast: null });
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const visibleRef = useRef<boolean>(visible);
    visibleRef.current = visible;
    const fpOffsetRef = useRef<boolean>(hasFootprintOverlay);
    fpOffsetRef.current = hasFootprintOverlay;

    const getFreshAnalysis = useCallback((): CandleFlowAnalysis => {
        const candles = candlesRef.current || [];
        const cvd = cvdRef.current || [];
        const fp = fpRef.current || [];
        const lv = liveLevelsRef.current;
        const n = lookbackRef.current;
        const lastC = candles.length > 0 ? candles[candles.length - 1] : null;
        const lastCvd = cvd.length > 0 ? cvd[cvd.length - 1] : null;
        const lastFp = fp.length > 0 ? fp[fp.length - 1] : null;
        const sig = `${candles.length}|${lastC?.time ?? 0}|${lastC?.high ?? 0}|${lastC?.close ?? 0}|${cvd.length}|${lastCvd?.time ?? 0}|${lastCvd?.value ?? 0}|${fp.length}|${lastFp?.time ?? 0}|${lastFp?.totalVolume ?? 0}|${lv?.length ?? 0}|${n}`;
        if (sig !== cachedSigRef.current) {
            cachedSigRef.current = sig;
            analysisRef.current = analyzeCandleFlowDominance({
                candles,
                cvdData: cvd,
                footprintData: fp,
                liveLevels: lv,
                lookbackCount: n,
            });
        }
        return analysisRef.current;
    }, [candlesRef]);

    const drawOverlayTarget = useCallback(
        (target: CanvasRenderingTarget2D) => {
            if (!visibleRef.current || !chart || !series) return;
            const { bars, nextForecast } = getFreshAnalysis();
            if (!bars || bars.length === 0) return;

            target.useMediaCoordinateSpace((scope) => {
                const ctx = scope.context;
                const cssW = scope.mediaSize.width;
                const cssH = scope.mediaSize.height;
                if (cssW <= 0 || cssH <= 0) return;

                const timeScale = chart.timeScale();
                const logicalRange = timeScale.getVisibleLogicalRange();
                if (!logicalRange) return;

                const visibleBars = Math.max(1, logicalRange.to - logicalRange.from);
                const barSpacing = cssW / visibleBars;
                const dark = isDarkRef.current;
                const wickPad = fpOffsetRef.current ? 24 : 15;

                // 1. Per-Candle Buyer vs Seller Dominance Pills above Top Wick (Last N Candles)
                let prevRightX = -Infinity;
                let prevRow = 0;

                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                for (let i = 0; i < bars.length; i++) {
                    const bar = bars[i];
                    const x = timeScale.timeToCoordinate(bar.time as any);
                    if (x === null || x < -20 || x > cssW + 20) continue;

                    const yHigh = series.priceToCoordinate(bar.high);
                    if (yHigh === null || yHigh < -20 || yHigh > cssH + 20) continue;

                    const isBuyDom = bar.winner === 'buy';
                    const isSellDom = bar.winner === 'sell';
                    const winPct = Math.round(isBuyDom ? bar.buyPct : isSellDom ? bar.sellPct : 50);

                    // Compact chip vs full badge depending on current zoom spacing
                    let text: string;
                    if (barSpacing < 18) {
                        continue; // Too zoomed out for readable per-bar wick badges; keep Next-Candle Forecast visible
                    } else if (barSpacing < 34) {
                        text = isBuyDom ? `B${winPct}` : isSellDom ? `S${winPct}` : `${winPct}`;
                    } else if (barSpacing < 62) {
                        text = isBuyDom ? `B ${winPct}%` : isSellDom ? `S ${winPct}%` : `= ${winPct}%`;
                    } else {
                        const usdTag = formatCompactOrderflowNumber(Math.abs(bar.netDeltaUsd));
                        text = isBuyDom
                            ? `▲ B ${winPct}% · $${usdTag}`
                            : isSellDom
                              ? `▼ S ${winPct}% · $${usdTag}`
                              : `= 50%`;
                    }

                    ctx.font = barSpacing >= 40 ? 'bold 8.5px monospace' : 'bold 7.5px monospace';
                    const tw = ctx.measureText(text).width;
                    const pw = tw + 8;
                    const ph = 14;
                    const px = x - pw / 2;

                    // Vertical stagger if adjacent wick badges would collide horizontally
                    let stagger = 0;
                    if (px < prevRightX + 3) {
                        stagger = prevRow === 0 ? 15 : 0;
                        prevRow = stagger > 0 ? 1 : 0;
                    } else {
                        prevRow = 0;
                    }
                    prevRightX = px + pw;

                    const py = Math.max(6, Math.min(cssH - ph - 6, yHigh - wickPad - ph / 2 - stagger));

                    drawRoundedRect(ctx, px, py, pw, ph, 4);
                    if (isBuyDom) {
                        ctx.fillStyle = dark ? 'rgba(6, 78, 59, 0.84)' : 'rgba(209, 250, 229, 0.92)';
                        ctx.strokeStyle = dark ? 'rgba(52, 211, 153, 0.78)' : 'rgba(5, 150, 105, 0.78)';
                    } else if (isSellDom) {
                        ctx.fillStyle = dark ? 'rgba(136, 19, 55, 0.84)' : 'rgba(255, 228, 230, 0.92)';
                        ctx.strokeStyle = dark ? 'rgba(251, 113, 133, 0.78)' : 'rgba(225, 29, 72, 0.78)';
                    } else {
                        ctx.fillStyle = dark ? 'rgba(30, 41, 59, 0.82)' : 'rgba(241, 245, 249, 0.92)';
                        ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.5)' : 'rgba(100, 116, 139, 0.5)';
                    }
                    ctx.lineWidth = 1;
                    ctx.fill();
                    ctx.stroke();

                    ctx.fillStyle = isBuyDom
                        ? (dark ? '#a7f3d0' : '#065f46')
                        : isSellDom
                          ? (dark ? '#fecdd3' : '#9f1239')
                          : (dark ? '#cbd5e1' : '#334155');
                    ctx.fillText(text, x, py + ph / 2 + 0.5);
                }

                // 2. Next-Candle Flow Bias Callout Card (anchored at upcoming candle slot)
                if (nextForecast) {
                    const lastX = timeScale.timeToCoordinate(nextForecast.latestTime as any);
                    const yPrice = series.priceToCoordinate(nextForecast.latestClose);
                    if (lastX !== null && yPrice !== null) {
                        const rawNextX = lastX + Math.max(18, Math.min(44, barSpacing));
                        const bUsd = formatCompactOrderflowNumber(nextForecast.sumBuyUsd);
                        const sUsd = formatCompactOrderflowNumber(nextForecast.sumSellUsd);
                        const line1 = `${nextForecast.label} (${nextForecast.confidencePct}%)`;
                        const line2 = `N=${nextForecast.sampleCount} · ΣB $${bUsd} vs ΣS $${sUsd}${
                            nextForecast.nearbyWallNote ? ` · ${nextForecast.nearbyWallNote}` : ''
                        }`;

                        ctx.font = '900 10px monospace';
                        const w1 = ctx.measureText(line1).width;
                        ctx.font = 'bold 8.5px monospace';
                        const w2 = ctx.measureText(line2).width;

                        const cardW = Math.max(w1, w2) + 16;
                        const cardH = 34;
                        const rightClearance = cssW > 320 ? 64 : 12;
                        const clampedAnchorX = Math.max(
                            cardW / 2 + 8,
                            Math.min(cssW - cardW / 2 - rightClearance, rawNextX)
                        );
                        const cardX = clampedAnchorX - cardW / 2;

                        const isBullCard =
                            nextForecast.signal === 'BUY' || nextForecast.signal === 'SELL_ABSORBED';
                        const isBearCard =
                            nextForecast.signal === 'SELL' || nextForecast.signal === 'BUY_ABSORBED';
                        const isTrap =
                            nextForecast.signal === 'BUY_ABSORBED' || nextForecast.signal === 'SELL_ABSORBED';

                        // Place above current close for Bullish bias, below for Bearish bias (clamped in viewport)
                        const desiredY = isBearCard ? yPrice + 18 : yPrice - cardH - 18;
                        const cardY = Math.max(10, Math.min(cssH - cardH - 10, desiredY));

                        // Vertical projection dashed guide + glowing pulse marker at current price on next bar slot
                        const dotX = Math.max(8, Math.min(cssW - 8, rawNextX));
                        ctx.save();
                        ctx.setLineDash([3, 3]);
                        ctx.strokeStyle = isTrap
                            ? (dark ? 'rgba(251, 191, 36, 0.7)' : 'rgba(217, 119, 6, 0.7)')
                            : isBullCard
                              ? (dark ? 'rgba(52, 211, 153, 0.7)' : 'rgba(5, 150, 105, 0.7)')
                              : isBearCard
                                ? (dark ? 'rgba(251, 113, 133, 0.7)' : 'rgba(225, 29, 72, 0.7)')
                                : 'rgba(148, 163, 184, 0.55)';
                        ctx.lineWidth = 1.1;
                        ctx.beginPath();
                        ctx.moveTo(dotX, yPrice);
                        ctx.lineTo(clampedAnchorX, cardY + (isBearCard ? 0 : cardH));
                        ctx.stroke();
                        ctx.setLineDash([]);

                        ctx.beginPath();
                        ctx.arc(dotX, yPrice, 3.5, 0, Math.PI * 2);
                        ctx.fillStyle = isTrap
                            ? '#fbbf24'
                            : isBullCard
                              ? '#34d399'
                              : isBearCard
                                ? '#fb7185'
                                : '#94a3b8';
                        ctx.fill();
                        ctx.restore();

                        // Forecast Card Box
                        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 6);
                        if (isTrap) {
                            ctx.fillStyle = dark ? 'rgba(120, 53, 15, 0.9)' : 'rgba(254, 243, 199, 0.95)';
                            ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
                        } else if (isBullCard) {
                            ctx.fillStyle = dark ? 'rgba(6, 78, 59, 0.9)' : 'rgba(209, 250, 229, 0.95)';
                            ctx.strokeStyle = dark ? '#34d399' : '#059669';
                        } else if (isBearCard) {
                            ctx.fillStyle = dark ? 'rgba(136, 19, 55, 0.9)' : 'rgba(255, 228, 230, 0.95)';
                            ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
                        } else {
                            ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(241, 245, 249, 0.94)';
                            ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(100, 116, 139, 0.65)';
                        }
                        ctx.lineWidth = 1.4;
                        ctx.fill();
                        ctx.stroke();

                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.font = '900 10px monospace';
                        ctx.fillStyle = isTrap
                            ? (dark ? '#fde68a' : '#92400e')
                            : isBullCard
                              ? (dark ? '#ecfdf5' : '#064e3b')
                              : isBearCard
                                ? (dark ? '#fff1f2' : '#881337')
                                : (dark ? '#e2e8f0' : '#1e293b');
                        ctx.fillText(line1, cardX + cardW / 2, cardY + 11.5);

                        ctx.font = 'bold 8.5px monospace';
                        ctx.fillStyle = dark ? 'rgba(226, 232, 240, 0.88)' : 'rgba(51, 65, 85, 0.92)';
                        ctx.fillText(line2, cardX + cardW / 2, cardY + 24.5);
                    }
                }
            });
        },
        [chart, series, getFreshAnalysis]
    );

    useEffect(() => {
        if (!visible || !chart || !series) return;
        const primitive = new OrderFlowRenderSyncPrimitive(drawOverlayTarget, 'top');
        primitiveRef.current = primitive;
        series.attachPrimitive(primitive);
        primitive.requestUpdate();
        return () => {
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
        };
    }, [visible, chart, series, drawOverlayTarget]);

    useEffect(() => {
        if (visible) {
            primitiveRef.current?.requestUpdate();
        }
    }, [visible, cvdData, footprintData, liveLevels, lookbackCount, isDark, hasFootprintOverlay]);

    return null;
};
