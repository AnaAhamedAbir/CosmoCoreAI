import React, { useEffect, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { safeDetachPrimitive } from '@/utils/chartLifecycle';
import type { FootprintCandleData } from './FootprintRenderer';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';
import { OrderFlowRenderSyncPrimitive } from './OrderFlowRenderSyncPrimitive';

interface FootprintSummaryMatrixProps {
    chart: IChartApi | null;
    series?: ISeriesApi<'Candlestick'> | null;
    data: FootprintCandleData[];
    visible: boolean;
    leftAxisOffset?: number;
    rightAxisOffset?: number;
}

const MATRIX_ROWS = ['Δ', 'Δ%', 'Max/Min', 'Vol'] as const;
const ROW_H = 14;
export const FOOTPRINT_MATRIX_HEIGHT = MATRIX_ROWS.length * ROW_H + 6; // 62px

/**
 * Exocharts / ATAS-Style Pinned Bottom 4-Row Summary Matrix:
 *   Row 1: Net Candle Delta (Δ)
 *   Row 2: Delta % of Total Volume
 *   Row 3: Max / Min Intra-Candle Delta (catches trapped buyers/sellers)
 *   Row 4: Total Candle Volume
 */
export const FootprintSummaryMatrix: React.FC<FootprintSummaryMatrixProps> = ({
    chart,
    series,
    data,
    visible,
    leftAxisOffset = 0,
    rightAxisOffset = 64,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafRef = useRef<number | null>(null);
    const dataRef = useRef(data);
    dataRef.current = data;
    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;
    const leftRef = useRef(leftAxisOffset);
    leftRef.current = leftAxisOffset;

    const drawMatrix = useCallback(() => {
        const canvas = canvasRef.current;
        if (!chart || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const maxDpr = isThermalGuardActive() ? 1.35 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 0;
        const cssH = canvas.clientHeight || FOOTPRINT_MATRIX_HEIGHT;
        if (cssW <= 0 || cssH <= 0) return;

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const dark = isDarkRef.current;
        const leftOff = leftRef.current;
        const candles = dataRef.current;
        const timeScale = chart.timeScale();
        const logicalRange = timeScale.getVisibleLogicalRange();
        if (!logicalRange) return;

        const timeWidth = timeScale.width();
        const visibleBars = Math.max(1, logicalRange.to - logicalRange.from);
        const avgSpacing = timeWidth / visibleBars;

        // Background strip + horizontal row hairlines
        ctx.fillStyle = dark ? 'rgba(6, 10, 20, 0.94)' : 'rgba(248, 250, 252, 0.96)';
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)';
        ctx.lineWidth = 1;
        for (let r = 0; r <= MATRIX_ROWS.length; r++) {
            const y = Math.floor(r * ROW_H + 3) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(cssW, y);
            ctx.stroke();
        }

        const labelColW = 46;
        if (candles && candles.length > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff + labelColW, 0, Math.max(0, timeWidth - labelColW), cssH);
            ctx.clip();

            const colW = Math.max(18, avgSpacing * 0.9);
            ctx.font = 'bold 8.5px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let i = 0; i < candles.length; i++) {
                const c = candles[i];
                const rawX = timeScale.timeToCoordinate(c.time as any);
                if (rawX === null) continue;
                const x = rawX + leftOff;
                if (x < leftOff + labelColW - colW || x > leftOff + timeWidth + colW) continue;

                const delta = c.totalDelta ?? 0;
                const vol = c.totalVolume ?? 0;
                const deltaPct = vol > 0 ? (delta / vol) * 100 : 0;
                const maxD = c.maxDelta ?? delta;
                const minD = c.minDelta ?? delta;

                const rowVals = [
                    formatCompactOrderflowNumber(delta, true),
                    `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(0)}%`,
                    avgSpacing >= 42
                        ? `${formatCompactOrderflowNumber(maxD, true)}/${formatCompactOrderflowNumber(minD, true)}`
                        : formatCompactOrderflowNumber(Math.abs(maxD) >= Math.abs(minD) ? maxD : minD, true),
                    formatCompactOrderflowNumber(vol),
                ];

                for (let r = 0; r < MATRIX_ROWS.length; r++) {
                    const yTop = r * ROW_H + 3;
                    const yMid = yTop + ROW_H / 2;
                    if (r === 0 || r === 1) {
                        ctx.fillStyle =
                            delta >= 0
                                ? (dark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.12)')
                                : (dark ? 'rgba(244, 63, 94, 0.14)' : 'rgba(244, 63, 94, 0.12)');
                        ctx.fillRect(x - colW / 2, yTop + 1, colW, ROW_H - 2);
                        ctx.fillStyle =
                            delta >= 0
                                ? (dark ? '#6ee7b7' : '#047857')
                                : (dark ? '#fda4af' : '#be123c');
                    } else if (r === 2) {
                        ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
                    } else {
                        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
                    }
                    if (avgSpacing >= 24) {
                        ctx.fillText(rowVals[r], x, yMid, Math.max(12, colW - 3));
                    }
                }
            }
            ctx.restore();
        }

        // Pinned left header labels
        ctx.fillStyle = dark ? 'rgba(6, 10, 20, 0.97)' : 'rgba(241, 245, 249, 0.98)';
        ctx.fillRect(leftOff, 0, labelColW, cssH);
        ctx.font = 'bold 8.5px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
        for (let r = 0; r < MATRIX_ROWS.length; r++) {
            ctx.fillText(MATRIX_ROWS[r], leftOff + 5, r * ROW_H + 3 + ROW_H / 2);
        }
    }, [chart]);

    const requestDraw = useCallback(() => {
        if (rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            drawMatrix();
        });
    }, [drawMatrix]);

    useEffect(() => {
        if (visible) requestDraw();
    }, [visible, data, isDark, leftAxisOffset, requestDraw]);

    useEffect(() => {
        if (!visible || !chart) return;
        const ts = chart.timeScale();
        const syncPrimitive = series
            ? new OrderFlowRenderSyncPrimitive(() => drawMatrix(), 'top')
            : null;
        if (series && syncPrimitive) {
            series.attachPrimitive(syncPrimitive);
        }
        ts.subscribeVisibleTimeRangeChange(drawMatrix);
        ts.subscribeVisibleLogicalRangeChange(drawMatrix);
        ts.subscribeSizeChange(requestDraw);
        const ro = canvasRef.current?.parentElement ? new ResizeObserver(requestDraw) : null;
        if (ro && canvasRef.current?.parentElement) ro.observe(canvasRef.current.parentElement);
        requestDraw();
        return () => {
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            if (series && syncPrimitive) {
                safeDetachPrimitive(chart, series, syncPrimitive);
            }
            ro?.disconnect();
            try {
                ts.unsubscribeVisibleTimeRangeChange(drawMatrix);
                ts.unsubscribeVisibleLogicalRangeChange(drawMatrix);
                ts.unsubscribeSizeChange(requestDraw);
            } catch {}
        };
    }, [visible, chart, series, requestDraw, drawMatrix]);

    if (!visible) return null;

    return (
        <div
            className="w-full shrink-0 border-t border-slate-200 dark:border-white/10 relative select-none"
            style={{ height: FOOTPRINT_MATRIX_HEIGHT }}
        >
            <canvas
                ref={canvasRef}
                className="w-full h-full block"
                style={{ paddingRight: rightAxisOffset }}
            />
        </div>
    );
};
