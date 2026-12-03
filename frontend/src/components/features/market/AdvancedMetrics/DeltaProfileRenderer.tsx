import React, { useEffect, useState, useRef, useCallback } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, Crosshair, Lock, RefreshCw, X, Zap } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import type { DeltaProfileRow, DeltaProfileMeta } from '@/hooks/useDeltaProfile';
import type { DeltaProfileDock, DeltaProfileMode } from '@/hooks/useAdvancedMetricsSettings';

export type { DeltaProfileRow as DeltaProfileData };

export interface DeltaProfileBotSyncAction {
    targetPrice: number;
    dpocPrice: number;
    pocPrice: number;
    netDelta: number;
    bias: 'long' | 'short' | 'auto';
    enableAbsorption: boolean;
    levelType: 'dpoc' | 'poc' | 'absorption' | 'extreme' | 'level';
}

interface DeltaProfileRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    data?: DeltaProfileRow[];
    meta?: DeltaProfileMeta | null;
    loading?: boolean;
    error?: string | null;
    leftAxisOffset?: number;
    mode?: DeltaProfileMode;
    dock?: DeltaProfileDock;
    showPocAndVa?: boolean;
    showDevelopingDpoc?: boolean;
    showExtremes?: boolean;
    isProUser?: boolean;
    watchedFlipPrices?: number[];
    maxWidthPx?: number;
    formatPrice?: (price: number) => string;
    onSyncToBot?: (action: DeltaProfileBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
    onToggleFlipWatch?: (price: number) => void;
}

interface VisibleProjectedRow extends DeltaProfileRow {
    y: number;
    totalVol: number;
}

interface HoveredRowState {
    row: VisibleProjectedRow;
    x: number;
    y: number;
    paneW: number;
    paneH: number;
}

export const DeltaProfileRenderer: React.FC<DeltaProfileRendererProps> = ({
    chart,
    series,
    visible,
    data,
    meta = null,
    loading = false,
    error = null,
    leftAxisOffset = 0,
    mode = 'both',
    dock = 'right',
    showPocAndVa = true,
    showDevelopingDpoc = true,
    showExtremes = true,
    isProUser = false,
    watchedFlipPrices = [],
    maxWidthPx = 172,
    formatPrice,
    onSyncToBot,
    onCreatePriceAlert,
    onToggleFlipWatch,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafIdRef = useRef<number | null>(null);

    const dataRef = useRef<DeltaProfileRow[]>(data || []);
    dataRef.current = data || [];
    const metaRef = useRef<DeltaProfileMeta | null>(meta);
    metaRef.current = meta;
    const isDarkRef = useRef<boolean>(isDark);
    isDarkRef.current = isDark;
    const leftOffsetRef = useRef<number>(leftAxisOffset);
    leftOffsetRef.current = leftAxisOffset;
    const modeRef = useRef<DeltaProfileMode>(mode);
    modeRef.current = mode;
    const dockRef = useRef<DeltaProfileDock>(dock);
    dockRef.current = dock;
    const showPocVaRef = useRef<boolean>(showPocAndVa);
    showPocVaRef.current = showPocAndVa;
    const showDevDpocRef = useRef<boolean>(showDevelopingDpoc);
    showDevDpocRef.current = showDevelopingDpoc;
    const showExtremesRef = useRef<boolean>(showExtremes);
    showExtremesRef.current = showExtremes;
    const watchedFlipRef = useRef<Set<number>>(new Set(watchedFlipPrices));
    watchedFlipRef.current = new Set(watchedFlipPrices);
    const maxWidthRef = useRef<number>(maxWidthPx);
    maxWidthRef.current = maxWidthPx;

    const visibleRowsCacheRef = useRef<{
        rows: VisibleProjectedRow[];
        barH: number;
        bandXStart: number;
        bandXEnd: number;
        paneW: number;
        paneH: number;
    }>({ rows: [], barH: 8, bandXStart: 0, bandXEnd: 0, paneW: 0, paneH: 0 });
    const hoveredPriceRef = useRef<number | null>(null);
    const [hoveredRow, setHoveredRow] = useState<HoveredRowState | null>(null);
    const [selectedRow, setSelectedRow] = useState<HoveredRowState | null>(null);

    const drawProfile = useCallback(() => {
        const canvas = canvasRef.current;
        if (!visible || !chart || !series || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const maxDpr = isThermalGuardActive() ? 1.35 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 0;
        const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 0;
        if (cssW <= 0 || cssH <= 0) return;

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const rows = dataRef.current;
        if (!rows || rows.length === 0) {
            visibleRowsCacheRef.current = { rows: [], barH: 8, bandXStart: 0, bandXEnd: 0, paneW: cssW, paneH: cssH };
            return;
        }

        try {
            const timeScale = chart.timeScale();
            const timeWidth = timeScale.width() || Math.max(0, cssW - leftOffsetRef.current);
            const leftOff = leftOffsetRef.current;
            const dark = isDarkRef.current;
            const activeMode = modeRef.current;
            const activeDock = dockRef.current;
            const maxBarW = Math.min(maxWidthRef.current, Math.max(68, timeWidth * 0.24));

            const visibleRows: VisibleProjectedRow[] = [];
            let maxTotalVol = 0;
            let maxAbsDelta = 0;
            let localDpocPrice = 0;
            let localDpocAbs = -1;
            let localPocPrice = 0;
            let localPocVol = -1;

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                if (!row || !Number.isFinite(row.price)) continue;
                const bv = Math.max(0, Number(row.buy_vol || 0));
                const sv = Math.max(0, Number(row.sell_vol || 0));
                const tv = bv + sv;
                if (tv <= 0) continue;
                const y = series.priceToCoordinate(row.price);
                if (y === null || y < -16 || y > cssH + 16) continue;
                const delta = Number.isFinite(row.delta) ? Number(row.delta) : bv - sv;
                visibleRows.push({
                    ...row,
                    buy_vol: bv,
                    sell_vol: sv,
                    delta,
                    total_vol: tv,
                    delta_pct: tv > 0 ? delta / tv : 0,
                    y: Number(y),
                    totalVol: tv,
                });
                if (tv > maxTotalVol) maxTotalVol = tv;
                if (tv > localPocVol) {
                    localPocVol = tv;
                    localPocPrice = row.price;
                }
                const absD = Math.abs(delta);
                if (absD > maxAbsDelta) maxAbsDelta = absD;
                if (absD > localDpocAbs) {
                    localDpocAbs = absD;
                    localDpocPrice = row.price;
                }
            }

            if (visibleRows.length === 0 || maxTotalVol <= 0) {
                visibleRowsCacheRef.current = { rows: [], barH: 8, bandXStart: 0, bandXEnd: 0, paneW: cssW, paneH: cssH };
                return;
            }

            visibleRows.sort((a, b) => a.y - b.y);

            const gaps: number[] = [];
            for (let i = 1; i < visibleRows.length; i++) {
                const g = Math.abs(visibleRows[i].y - visibleRows[i - 1].y);
                if (g > 0.5) gaps.push(g);
            }
            gaps.sort((a, b) => a - b);
            const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 10;
            const barH = Math.max(3, Math.min(16, medianGap * 0.82));

            const edgePad = 4;
            const isRight = activeDock === 'right';
            const bandXStart = isRight ? Math.max(leftOff, leftOff + timeWidth - maxBarW - edgePad) : leftOff + edgePad;
            const bandXEnd = bandXStart + maxBarW;

            visibleRowsCacheRef.current = {
                rows: visibleRows,
                barH,
                bandXStart,
                bandXEnd,
                paneW: cssW,
                paneH: cssH,
            };

            ctx.save();
            ctx.beginPath();
            ctx.rect(leftOff, 0, timeWidth, cssH);
            ctx.clip();

            const safeMaxAbsDelta = maxAbsDelta > 0 ? maxAbsDelta : maxTotalVol;
            const curMeta = metaRef.current;
            const dpocPrice = curMeta?.dpoc_price && curMeta.dpoc_price > 0 ? curMeta.dpoc_price : localDpocPrice;
            const pocPrice = curMeta?.poc_price && curMeta.poc_price > 0 ? curMeta.poc_price : localPocPrice;
            const hoveredPx = hoveredPriceRef.current;

            // 1. Developing dPOC stepped trace across visible candles (Pro feature)
            const devPoints = curMeta?.developing_dpoc;
            if (showDevDpocRef.current && devPoints && devPoints.length > 1) {
                ctx.save();
                ctx.strokeStyle = dark ? 'rgba(34, 211, 238, 0.48)' : 'rgba(2, 132, 199, 0.55)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([2, 2]);
                ctx.beginPath();
                let started = false;
                let prevY = 0;
                for (let i = 0; i < devPoints.length; i++) {
                    const pt = devPoints[i];
                    const x = timeScale.timeToCoordinate(pt.time as any);
                    const y = series.priceToCoordinate(pt.price);
                    if (x === null || y === null) continue;
                    if (!started) {
                        ctx.moveTo(x, y);
                        started = true;
                    } else {
                        ctx.lineTo(x, prevY);
                        ctx.lineTo(x, y);
                    }
                    prevY = y;
                }
                if (started) ctx.stroke();
                ctx.restore();
            }

            // 2. 70% Value Area band (VAH / VAL) when enabled
            if (showPocVaRef.current && curMeta?.vah_price && curMeta?.val_price && curMeta.vah_price > curMeta.val_price) {
                const vahY = series.priceToCoordinate(curMeta.vah_price);
                const valY = series.priceToCoordinate(curMeta.val_price);
                if (vahY !== null && valY !== null) {
                    const topY = Math.min(vahY, valY);
                    const bandH = Math.abs(valY - vahY);
                    ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.04)' : 'rgba(14, 165, 233, 0.05)';
                    ctx.fillRect(bandXStart, topY, maxBarW, bandH);

                    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.35)';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([2, 3]);
                    ctx.beginPath();
                    ctx.moveTo(bandXStart - 8, vahY);
                    ctx.lineTo(bandXEnd, vahY);
                    ctx.moveTo(bandXStart - 8, valY);
                    ctx.lineTo(bandXEnd, valY);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }
            }

            // 3. Profile Bars
            if (activeMode === 'net') {
                const centerX = bandXStart + maxBarW * 0.5;
                const halfW = maxBarW * 0.48;
                ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.28)';
                ctx.lineWidth = 1;
                ctx.setLineDash([2, 3]);
                ctx.beginPath();
                ctx.moveTo(centerX, 0);
                ctx.lineTo(centerX, cssH);
                ctx.stroke();
                ctx.setLineDash([]);

                for (let i = 0; i < visibleRows.length; i++) {
                    const row = visibleRows[i];
                    const yTop = Math.floor(row.y - barH / 2);
                    const ratio = Math.min(1, Math.abs(row.delta) / safeMaxAbsDelta);
                    const w = Math.max(2, ratio * halfW);
                    const isPos = row.delta >= 0;
                    const isDpoc = row.price === dpocPrice;
                    const isExtreme = showExtremesRef.current && Boolean(row.is_extreme);
                    const isAbs = showExtremesRef.current && Boolean(row.is_absorption);
                    const isHover = hoveredPx !== null && row.price === hoveredPx;
                    const isWatched = watchedFlipRef.current.has(row.price);
                    const alpha = isHover ? 0.96 : isExtreme ? 0.9 : isDpoc ? 0.85 : 0.64;

                    ctx.fillStyle = isPos
                        ? (dark ? `rgba(16, 185, 129, ${alpha})` : `rgba(5, 150, 105, ${alpha})`)
                        : (dark ? `rgba(244, 63, 94, ${alpha})` : `rgba(225, 29, 72, ${alpha})`);

                    const xRect = isPos ? centerX : centerX - w;
                    ctx.fillRect(xRect, yTop, w, barH);

                    if (isHover || isDpoc || isAbs || isWatched) {
                        ctx.strokeStyle = isWatched
                            ? '#f59e0b'
                            : isAbs
                              ? '#a855f7'
                              : isDpoc
                                ? (dark ? '#22d3ee' : '#0284c7')
                                : (dark ? '#f8fafc' : '#0f172a');
                        ctx.lineWidth = isAbs || isWatched ? 1.5 : 1;
                        ctx.strokeRect(xRect + 0.5, yTop + 0.5, Math.max(1, w - 1), Math.max(1, barH - 1));
                    }

                    if (barH >= 10 && w >= 34) {
                        const label = formatCompactOrderflowNumber(row.delta, true);
                        ctx.font = 'bold 9px monospace';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = dark ? 'rgba(248, 250, 252, 0.92)' : 'rgba(15, 23, 42, 0.92)';
                        if (isPos) {
                            ctx.textAlign = 'left';
                            ctx.fillText(label, xRect + 3, row.y + 0.5);
                        } else {
                            ctx.textAlign = 'right';
                            ctx.fillText(label, centerX - 3, row.y + 0.5);
                        }
                    }
                }
            } else {
                for (let i = 0; i < visibleRows.length; i++) {
                    const row = visibleRows[i];
                    const yTop = Math.floor(row.y - barH / 2);
                    const totalW = Math.max(3, (row.totalVol / maxTotalVol) * maxBarW);
                    const buyRatio = row.totalVol > 0 ? Math.max(0, Math.min(1, row.buy_vol / row.totalVol)) : 0.5;
                    const buyW = totalW * buyRatio;
                    const sellW = totalW - buyW;
                    const isDpoc = row.price === dpocPrice;
                    const isPoc = showPocVaRef.current && row.price === pocPrice;
                    const isExtreme = showExtremesRef.current && Boolean(row.is_extreme);
                    const isAbs = showExtremesRef.current && Boolean(row.is_absorption);
                    const isHover = hoveredPx !== null && row.price === hoveredPx;
                    const isWatched = watchedFlipRef.current.has(row.price);

                    const bgAlpha =
                        activeMode === 'both'
                            ? (isHover ? 0.48 : isExtreme ? 0.42 : 0.27)
                            : (isHover ? 0.9 : isExtreme ? 0.85 : isDpoc ? 0.78 : 0.58);
                    const anchorStart = isRight ? bandXEnd - totalW : bandXStart;

                    if (buyW > 0.4) {
                        ctx.fillStyle = dark ? `rgba(16, 185, 129, ${bgAlpha})` : `rgba(5, 150, 105, ${bgAlpha})`;
                        ctx.fillRect(anchorStart, yTop, buyW, barH);
                    }
                    if (sellW > 0.4) {
                        ctx.fillStyle = dark ? `rgba(244, 63, 94, ${bgAlpha})` : `rgba(225, 29, 72, ${bgAlpha})`;
                        ctx.fillRect(anchorStart + buyW, yTop, sellW, barH);
                    }

                    if (activeMode === 'both') {
                        const deltaW = Math.max(2, (Math.abs(row.delta) / safeMaxAbsDelta) * maxBarW * 0.78);
                        const deltaX = isRight ? bandXEnd - deltaW : bandXStart;
                        const isPos = row.delta >= 0;
                        const deltaAlpha = isHover ? 0.98 : isExtreme ? 0.95 : isDpoc ? 0.92 : 0.8;
                        ctx.fillStyle = isPos
                            ? (dark ? `rgba(52, 211, 153, ${deltaAlpha})` : `rgba(4, 120, 87, ${deltaAlpha})`)
                            : (dark ? `rgba(251, 113, 133, ${deltaAlpha})` : `rgba(190, 18, 60, ${deltaAlpha})`);
                        const innerH = Math.max(2, barH * 0.52);
                        const innerY = yTop + (barH - innerH) / 2;
                        ctx.fillRect(deltaX, innerY, deltaW, innerH);
                    }

                    if (isHover || isDpoc || isPoc || isAbs || isWatched) {
                        ctx.strokeStyle = isWatched
                            ? '#f59e0b'
                            : isAbs
                              ? '#a855f7'
                              : isDpoc
                                ? (dark ? '#22d3ee' : '#0284c7')
                                : isPoc
                                  ? (dark ? '#facc15' : '#b45309')
                                  : (dark ? '#f8fafc' : '#0f172a');
                        ctx.lineWidth = isAbs || isWatched ? 1.5 : 1;
                        ctx.strokeRect(anchorStart + 0.5, yTop + 0.5, Math.max(1, totalW - 1), Math.max(1, barH - 1));
                    }

                    // Absorption micro-dot on extreme edge
                    if (isAbs && barH >= 6) {
                        ctx.fillStyle = '#c084fc';
                        const dotX = isRight ? anchorStart - 4 : anchorStart + totalW + 4;
                        ctx.beginPath();
                        ctx.arc(dotX, row.y, 2.5, 0, Math.PI * 2);
                        ctx.fill();
                    }

                    if (barH >= 10 && totalW >= 34) {
                        const label = formatCompactOrderflowNumber(row.delta, true);
                        ctx.font = 'bold 9px monospace';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = dark ? 'rgba(248, 250, 252, 0.92)' : 'rgba(15, 23, 42, 0.92)';
                        if (isRight) {
                            ctx.textAlign = 'right';
                            ctx.fillText(label, bandXEnd - 3, row.y + 0.5);
                        } else {
                            ctx.textAlign = 'left';
                            ctx.fillText(label, bandXStart + 3, row.y + 0.5);
                        }
                    }
                }
            }

            // 4. Reference Rays & Badges (dPOC + Gold POC)
            const drawLevelRay = (
                price: number,
                labelText: string,
                strokeCss: string,
                fillCss: string,
                borderCss: string,
                textCss: string,
                offsetY: number = 0
            ) => {
                if (!price || price <= 0) return;
                const y = series.priceToCoordinate(price);
                if (y === null || y < 6 || y > cssH - 6) return;
                ctx.strokeStyle = strokeCss;
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(leftOff, y);
                ctx.lineTo(leftOff + timeWidth, y);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.font = 'bold 9.5px monospace';
                const tw = ctx.measureText(labelText).width;
                const badgePad = 5;
                const badgeW = tw + badgePad * 2;
                const badgeH = 16;
                const badgeX = isRight
                    ? Math.max(leftOff + 6, bandXStart - badgeW - 6)
                    : Math.min(leftOff + timeWidth - badgeW - 6, bandXEnd + 6);
                const badgeY = Math.max(badgeH / 2 + 2, Math.min(cssH - badgeH / 2 - 2, y + offsetY));

                ctx.fillStyle = fillCss;
                ctx.beginPath();
                if (ctx.roundRect) {
                    ctx.roundRect(badgeX, badgeY - badgeH / 2, badgeW, badgeH, 4);
                } else {
                    ctx.rect(badgeX, badgeY - badgeH / 2, badgeW, badgeH);
                }
                ctx.fill();
                ctx.strokeStyle = borderCss;
                ctx.lineWidth = 1;
                ctx.stroke();

                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = textCss;
                ctx.fillText(labelText, badgeX + badgePad, badgeY + 0.5);
            };

            const dpocRow = visibleRows.find((r) => r.price === dpocPrice);
            const samePocDpoc = showPocVaRef.current && pocPrice > 0 && pocPrice === dpocPrice;
            if (samePocDpoc) {
                const combinedLabel = dpocRow
                    ? `POC·dPOC ${formatCompactOrderflowNumber(dpocRow.delta, true)}`
                    : 'POC · dPOC';
                drawLevelRay(
                    dpocPrice,
                    combinedLabel,
                    dark ? 'rgba(34, 211, 238, 0.65)' : 'rgba(2, 132, 199, 0.7)',
                    dark ? 'rgba(8, 51, 68, 0.92)' : 'rgba(224, 242, 254, 0.95)',
                    dark ? 'rgba(250, 204, 21, 0.85)' : 'rgba(217, 119, 6, 0.85)',
                    dark ? '#67e8f9' : '#075985'
                );
            } else {
                if (showPocVaRef.current && pocPrice > 0) {
                    const pocRow = visibleRows.find((r) => r.price === pocPrice);
                    const pocLabel = pocRow
                        ? `POC ${formatCompactOrderflowNumber(pocRow.totalVol)}`
                        : 'POC';
                    drawLevelRay(
                        pocPrice,
                        pocLabel,
                        dark ? 'rgba(250, 204, 21, 0.55)' : 'rgba(202, 138, 4, 0.65)',
                        dark ? 'rgba(113, 63, 18, 0.9)' : 'rgba(254, 243, 199, 0.95)',
                        dark ? 'rgba(250, 204, 21, 0.85)' : 'rgba(217, 119, 6, 0.85)',
                        dark ? '#fef08a' : '#78350f'
                    );
                }
                if (dpocPrice > 0) {
                    const dpocLabel = dpocRow
                        ? `dPOC ${formatCompactOrderflowNumber(dpocRow.delta, true)}`
                        : 'dPOC';
                    const dpocY = series.priceToCoordinate(dpocPrice);
                    const pocY = pocPrice > 0 ? series.priceToCoordinate(pocPrice) : null;
                    const overlapOffset = dpocY !== null && pocY !== null && Math.abs(dpocY - pocY) < 18 ? 18 : 0;
                    drawLevelRay(
                        dpocPrice,
                        dpocLabel,
                        dark ? 'rgba(34, 211, 238, 0.55)' : 'rgba(2, 132, 199, 0.65)',
                        dark ? 'rgba(8, 51, 68, 0.92)' : 'rgba(224, 242, 254, 0.95)',
                        dark ? 'rgba(34, 211, 238, 0.75)' : 'rgba(2, 132, 199, 0.8)',
                        dark ? '#67e8f9' : '#075985',
                        overlapOffset
                    );
                }
            }

            ctx.restore();
        } catch (err) {
            console.error('Error in DeltaProfileRenderer:', err);
        }
    }, [chart, series, visible]);

    const requestDraw = useCallback(() => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            drawProfile();
        });
    }, [drawProfile]);

    useEffect(() => {
        requestDraw();
    }, [
        data,
        meta,
        visible,
        isDark,
        leftAxisOffset,
        mode,
        dock,
        showPocAndVa,
        showDevelopingDpoc,
        showExtremes,
        watchedFlipPrices,
        maxWidthPx,
        requestDraw,
    ]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const parent = canvas?.parentElement;
        if (!visible || !chart || !series || !canvas || !parent) return;

        const observer = new ResizeObserver(requestDraw);
        observer.observe(parent);

        const timeScale = chart.timeScale();
        timeScale.subscribeVisibleTimeRangeChange(requestDraw);
        timeScale.subscribeVisibleLogicalRangeChange(requestDraw);
        timeScale.subscribeSizeChange(requestDraw);

        let interactiveRoot: HTMLElement | null = null;
        try {
            interactiveRoot = (chart as any).chartElement?.() || null;
        } catch {}
        if (!interactiveRoot) {
            interactiveRoot = parent.parentElement?.parentElement || parent.parentElement || null;
        }

        const findRowAtClientPos = (clientX: number, clientY: number): HoveredRowState | null => {
            const cache = visibleRowsCacheRef.current;
            if (!cache.rows.length || !canvas) return null;
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            if (x < cache.bandXStart - 8 || x > cache.bandXEnd + 8 || y < 0 || y > cache.paneH) {
                return null;
            }
            const tol = Math.max(6, cache.barH * 0.7);
            let best: VisibleProjectedRow | null = null;
            let bestDist = Infinity;
            for (let i = 0; i < cache.rows.length; i++) {
                const dist = Math.abs(cache.rows[i].y - y);
                if (dist <= tol && dist < bestDist) {
                    bestDist = dist;
                    best = cache.rows[i];
                }
            }
            return best ? { row: best, x, y, paneW: cache.paneW, paneH: cache.paneH } : null;
        };

        let pointerDownPos: { x: number; y: number } | null = null;
        const handlePointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const handlePointerDrag = (e: PointerEvent) => {
            if (e.buttons !== 0) requestDraw();
        };
        const handleMouseMove = (e: MouseEvent) => {
            const hit = findRowAtClientPos(e.clientX, e.clientY);
            if (hit) {
                if (hoveredPriceRef.current !== hit.row.price) {
                    hoveredPriceRef.current = hit.row.price;
                    requestDraw();
                }
                setHoveredRow(hit);
            } else if (hoveredPriceRef.current !== null) {
                hoveredPriceRef.current = null;
                setHoveredRow(null);
                requestDraw();
            }
        };
        const handleClick = (e: MouseEvent) => {
            if (pointerDownPos) {
                const dx = e.clientX - pointerDownPos.x;
                const dy = e.clientY - pointerDownPos.y;
                pointerDownPos = null;
                if (Math.hypot(dx, dy) > 5) return; // Ignore chart drag/pan gestures
            }
            const hit = findRowAtClientPos(e.clientX, e.clientY);
            if (hit) {
                setSelectedRow(hit);
            } else {
                setSelectedRow(null);
            }
        };
        const handleWheelClosePopover = () => {
            setSelectedRow(null);
            requestDraw();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedRow(null);
        };
        const handleMouseLeave = () => {
            if (hoveredPriceRef.current !== null) {
                hoveredPriceRef.current = null;
                setHoveredRow(null);
                requestDraw();
            }
        };

        interactiveRoot?.addEventListener('pointerdown', handlePointerDown, { passive: true });
        interactiveRoot?.addEventListener('wheel', handleWheelClosePopover, { passive: true });
        interactiveRoot?.addEventListener('pointermove', handlePointerDrag, { passive: true });
        interactiveRoot?.addEventListener('pointerup', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('touchmove', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('touchend', requestDraw, { passive: true });
        interactiveRoot?.addEventListener('dblclick', handleWheelClosePopover, { passive: true });
        interactiveRoot?.addEventListener('mousemove', handleMouseMove, { passive: true });
        interactiveRoot?.addEventListener('mouseleave', handleMouseLeave, { passive: true });
        interactiveRoot?.addEventListener('click', handleClick, { passive: true });
        window.addEventListener('keydown', handleKeyDown);

        requestDraw();

        return () => {
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            observer.disconnect();
            interactiveRoot?.removeEventListener('pointerdown', handlePointerDown);
            interactiveRoot?.removeEventListener('wheel', handleWheelClosePopover);
            interactiveRoot?.removeEventListener('pointermove', handlePointerDrag);
            interactiveRoot?.removeEventListener('pointerup', requestDraw);
            interactiveRoot?.removeEventListener('touchmove', requestDraw);
            interactiveRoot?.removeEventListener('touchend', requestDraw);
            interactiveRoot?.removeEventListener('dblclick', handleWheelClosePopover);
            interactiveRoot?.removeEventListener('mousemove', handleMouseMove);
            interactiveRoot?.removeEventListener('mouseleave', handleMouseLeave);
            interactiveRoot?.removeEventListener('click', handleClick);
            window.removeEventListener('keydown', handleKeyDown);
            try {
                timeScale.unsubscribeVisibleTimeRangeChange(requestDraw);
                timeScale.unsubscribeVisibleLogicalRangeChange(requestDraw);
                timeScale.unsubscribeSizeChange(requestDraw);
            } catch {}
        };
    }, [chart, series, visible, requestDraw]);

    if (!visible || !chart || !series) return null;

    const hasRows = Boolean(data && data.length > 0);
    const fmtPx = (p: number) => (formatPrice ? formatPrice(p) : p.toFixed(2));
    const netDelta = meta?.net_delta ?? 0;
    const isNetPositive = netDelta >= 0;
    const dpocPrice = meta?.dpoc_price || 0;
    const pocPrice = meta?.poc_price || 0;

    const triggerDpocSync = () => {
        if (!onSyncToBot || !dpocPrice) return;
        const dpocRow = data?.find((r) => r.price === dpocPrice);
        const levelDelta = dpocRow ? dpocRow.delta : netDelta;
        onSyncToBot({
            targetPrice: dpocPrice,
            dpocPrice,
            pocPrice,
            netDelta,
            bias: levelDelta > 0 ? 'long' : levelDelta < 0 ? 'short' : 'auto',
            enableAbsorption: Boolean(dpocRow?.is_absorption || (meta?.absorption_levels?.length || 0) > 0),
            levelType: 'dpoc',
        });
    };

    const skewLabel =
        meta?.delta_skew === 'bullish_top'
            ? 'Top +Δ'
            : meta?.delta_skew === 'bearish_bottom'
              ? 'Bot -Δ'
              : 'Bal';

    const activeRowPopover = selectedRow;
    const isSelectedWatched = activeRowPopover ? watchedFlipRef.current.has(activeRowPopover.row.price) : false;

    return (
        <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Interactive Status, Skew & 1-Click Bot Sync Pill */}
            <div
                className={`absolute bottom-2 ${dock === 'right' ? 'right-2' : 'left-2'} z-20 pointer-events-auto flex items-center gap-2 px-2 py-1 rounded-lg border text-[10px] font-mono shadow-sm ${
                    isDark
                        ? 'bg-slate-950/90 border-white/10 text-slate-200'
                        : 'bg-white/95 border-slate-200 text-slate-800'
                }`}
                style={dock === 'left' && leftAxisOffset > 0 ? { left: leftAxisOffset + 8 } : undefined}
            >
                <span className="font-bold text-cyan-500">Δ Profile</span>
                {loading && !hasRows ? (
                    <span className="text-slate-400">Loading…</span>
                ) : error && !hasRows ? (
                    <span className="text-rose-400 max-w-[220px] truncate">{error}</span>
                ) : meta && meta.supported === false ? (
                    <span className="text-amber-400 max-w-[240px] truncate" title={meta.reason || ''}>
                        {meta.reason || 'Feed not supported'}
                    </span>
                ) : !hasRows ? (
                    <span className="text-slate-400 max-w-[240px] truncate" title={meta?.reason || ''}>
                        {meta?.reason || 'Waiting for live trades…'}
                    </span>
                ) : (
                    <>
                        <span className={`font-bold ${isNetPositive ? 'text-emerald-500' : 'text-rose-500'}`}>
                            Net {formatCompactOrderflowNumber(netDelta, true)}
                        </span>
                        <span className="hidden sm:inline text-slate-400">
                            (B {formatCompactOrderflowNumber(meta?.total_buy_vol || 0)} / S {formatCompactOrderflowNumber(meta?.total_sell_vol || 0)})
                        </span>
                        <span
                            className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                                meta?.delta_skew === 'bullish_top'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : meta?.delta_skew === 'bearish_bottom'
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : 'bg-slate-500/15 text-slate-400'
                            }`}
                            title={`Top Δ: ${formatCompactOrderflowNumber(meta?.top_delta || 0, true)} | Bottom Δ: ${formatCompactOrderflowNumber(meta?.bottom_delta || 0, true)}`}
                        >
                            {skewLabel}
                        </span>
                        <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-bold uppercase">
                            {meta?.live_ticks_merged
                                ? 'LIVE'
                                : meta?.scope === 'visible'
                                  ? 'VIS'
                                  : meta?.scope === 'session'
                                    ? 'SESS'
                                    : meta?.interval || 'ROLL'}
                        </span>
                        {!isProUser && (
                            <span
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold"
                                title={meta?.entitlement_notice || 'Free tier: Rolling Auto view'}
                            >
                                <Lock className="w-2.5 h-2.5" />
                                FREE
                            </span>
                        )}
                        {onSyncToBot && dpocPrice > 0 && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    triggerDpocSync();
                                }}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold text-[9px] cursor-pointer transition-colors"
                                title={`1-Click sync dPOC (${fmtPx(dpocPrice)}) to WallHunter Bot`}
                            >
                                <Zap className="w-2.5 h-2.5" />
                                <span>Bot</span>
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* Passive Hover Readout */}
            {hoveredRow && (!activeRowPopover || activeRowPopover.row.price !== hoveredRow.row.price) && (
                <div
                    className={`absolute z-30 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-xl whitespace-nowrap pointer-events-none ${
                        isDark
                            ? 'bg-[#070b14]/95 border-cyan-500/40 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: dock === 'right'
                            ? Math.max(leftAxisOffset + 8, hoveredRow.x - 190)
                            : Math.min(hoveredRow.paneW - 195, hoveredRow.x + 14),
                        top: Math.max(8, Math.min(hoveredRow.paneH - 92, hoveredRow.y - 40)),
                    }}
                >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-bold text-cyan-400">Px {fmtPx(hoveredRow.row.price)}</span>
                        <div className="flex items-center gap-1">
                            {hoveredRow.row.is_absorption && (
                                <span className="px-1 rounded bg-purple-500/20 text-purple-300 text-[8.5px] font-bold">ABS</span>
                            )}
                            {hoveredRow.row.is_extreme && (
                                <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[8.5px] font-bold">EXT</span>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-emerald-500">Buy: {formatCompactOrderflowNumber(hoveredRow.row.buy_vol)}</span>
                        <span className="text-rose-500">Sell: {formatCompactOrderflowNumber(hoveredRow.row.sell_vol)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 mt-0.5">
                        <span className={hoveredRow.row.delta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                            Net Δ: {formatCompactOrderflowNumber(hoveredRow.row.delta, true)}
                        </span>
                        <span className="text-slate-400">{((hoveredRow.row.delta_pct || 0) * 100).toFixed(0)}%</span>
                    </div>
                    <div className="text-[8.5px] text-slate-400 mt-0.5">Click bar for Bot Sync / Alert</div>
                </div>
            )}

            {/* Pinned Click-on-Level Action Popover (WallHunter Sync + Price Alert + Delta Flip Watch) */}
            {activeRowPopover && (
                <div
                    className={`absolute z-40 pointer-events-auto p-2 rounded-xl border text-[10px] font-mono shadow-2xl w-52 ${
                        isDark
                            ? 'bg-[#070b14]/95 border-cyan-500/50 text-slate-100'
                            : 'bg-white/95 border-slate-300 text-slate-900'
                    }`}
                    style={{
                        left: dock === 'right'
                            ? Math.max(leftAxisOffset + 8, activeRowPopover.x - 220)
                            : Math.min(activeRowPopover.paneW - 224, activeRowPopover.x + 14),
                        top: Math.max(8, Math.min(activeRowPopover.paneH - 132, activeRowPopover.y - 50)),
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1.5">
                        <span className="font-bold text-cyan-400 flex items-center gap-1">
                            <Crosshair className="w-3 h-3" />
                            <span>{fmtPx(activeRowPopover.row.price)}</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedRow(null)}
                            className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] mb-2">
                        <span className={activeRowPopover.row.delta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                            Δ {formatCompactOrderflowNumber(activeRowPopover.row.delta, true)}
                        </span>
                        <span className="text-slate-400">Vol {formatCompactOrderflowNumber(activeRowPopover.row.totalVol)}</span>
                    </div>
                    <div className="flex flex-col gap-1">
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = activeRowPopover.row;
                                    onSyncToBot({
                                        targetPrice: r.price,
                                        dpocPrice,
                                        pocPrice,
                                        netDelta,
                                        bias: r.delta > 0 ? 'long' : r.delta < 0 ? 'short' : 'auto',
                                        enableAbsorption: Boolean(r.is_absorption || r.is_extreme),
                                        levelType: r.is_dpoc ? 'dpoc' : r.is_poc ? 'poc' : r.is_absorption ? 'absorption' : r.is_extreme ? 'extreme' : 'level',
                                    });
                                    setSelectedRow(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 font-bold cursor-pointer transition-colors"
                            >
                                <Zap className="w-3 h-3" />
                                <span>Sync Level to WallHunter</span>
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={() => {
                                    const r = activeRowPopover.row;
                                    const tag = r.is_dpoc ? 'dPOC' : r.is_absorption ? 'Absorption' : 'Delta Level';
                                    onCreatePriceAlert(r.price, tag);
                                    setSelectedRow(null);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-400 font-bold cursor-pointer transition-colors"
                            >
                                <Bell className="w-3 h-3" />
                                <span>Set Sentinel Price Alert</span>
                            </button>
                        )}
                        {onToggleFlipWatch && (
                            <button
                                type="button"
                                onClick={() => {
                                    onToggleFlipWatch(activeRowPopover.row.price);
                                    setSelectedRow(null);
                                }}
                                className={`w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg border font-bold cursor-pointer transition-colors ${
                                    isSelectedWatched
                                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                                        : 'bg-purple-500/15 hover:bg-purple-500/25 border-purple-500/40 text-purple-300'
                                }`}
                            >
                                <RefreshCw className="w-3 h-3" />
                                <span>{isSelectedWatched ? 'Remove Δ Flip Watch' : 'Watch Live Δ Flip'}</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
