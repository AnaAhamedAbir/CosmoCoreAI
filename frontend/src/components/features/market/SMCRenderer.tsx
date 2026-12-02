import React, { useEffect, useRef } from 'react';
import type {
    IChartApi,
    ISeriesApi,
    ISeriesPrimitive,
    IPrimitivePaneView,
    IPrimitivePaneRenderer,
    SeriesAttachedParameter
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { isChartDisposed, safeDetachPrimitive } from '@/utils/chartLifecycle';
import type { SMCResult, SMCSettings } from '../../../utils/smartMoneyConcepts';
import type { SmcProOverlayData } from '../../../utils/smcPro';

const COLORS = {
    bullish: '#089981',
    bearish: '#F23645',
    neutral: '#878b94',
    monoBull: '#b2b5be',
    monoBear: '#5d606b',
    intBullOB: 'rgba(49, 121, 245, 0.18)',
    intBearOB: 'rgba(247, 124, 128, 0.18)',
    swBullOB: 'rgba(24, 72, 204, 0.22)',
    swBearOB: 'rgba(178, 40, 51, 0.22)',
    fvgBull: 'rgba(0, 255, 104, 0.13)',
    fvgBear: 'rgba(255, 0, 8, 0.13)',
    premium: 'rgba(242, 54, 69, 0.08)',
    discount: 'rgba(8, 153, 129, 0.08)',
    equilibrium: 'rgba(135, 139, 148, 0.18)',
};

interface SMCRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: SMCResult | null;
    proData?: SmcProOverlayData | null;
    settings: SMCSettings;
    visible: boolean;
}

class SMCRendererImpl implements IPrimitivePaneRenderer {
    private _primitive: SMCPrimitive;

    constructor(primitive: SMCPrimitive) {
        this._primitive = primitive;
    }

    draw(target: CanvasRenderingTarget2D): void {
        target.useMediaCoordinateSpace((scope) => {
            const ctx = scope.context;
            this._drawContent(ctx, scope.mediaSize.width, scope.mediaSize.height);
        });
    }

    private _drawContent(ctx: CanvasRenderingContext2D, W: number, H: number): void {
        const chart = this._primitive.chart;
        const series = this._primitive.series;
        const data = this._primitive.data;
        const proData = this._primitive.proData;
        const settings = this._primitive.settings;
        const visible = this._primitive.visible;

        if (!chart || isChartDisposed(chart) || !series || !data || !visible) return;
        if (W <= 0 || H <= 0) return;

        const timeScale = chart.timeScale();
        const priceScale = series.priceScale();
        if (!timeScale || !priceScale) return;

        let barSpacingPx = 8;
        let vrFromSec: number | null = null;
        let vrToSec: number | null = null;
        try {
            const lr = timeScale.getVisibleLogicalRange();
            if (lr && lr.to > lr.from) {
                barSpacingPx = Math.max(2, Math.min(40, W / (lr.to - lr.from)));
            }
            const vr = timeScale.getVisibleRange();
            if (vr) {
                const f = Number(vr.from);
                const t = Number(vr.to);
                if (Number.isFinite(f)) vrFromSec = f >= 10_000_000_000 ? Math.floor(f / 1000) : f;
                if (Number.isFinite(t)) vrToSec = t >= 10_000_000_000 ? Math.floor(t / 1000) : t;
            }
        } catch {}

        const drawnRightLabelYs: number[] = [];
        const drawRightEdgeLabel = (y: number, text: string, color: string, yOffset: number = 0, fontSize: number = 9, fontWeight: string = 'bold') => {
            const targetY = y + yOffset;
            if (targetY < 8 || targetY > H - 8) return;
            if (drawnRightLabelYs.some(prev => Math.abs(prev - targetY) < 11)) return;
            drawnRightLabelYs.push(targetY);
            drawLabel(W - 8, y, text, color, 'right', yOffset, fontSize, fontWeight);
        };

        const isMono = settings.style === 'Monochrome';
        const getColor = (type: 'bull' | 'bear', mono: boolean) => {
            if (mono) return type === 'bull' ? COLORS.monoBull : COLORS.monoBear;
            return type === 'bull' ? COLORS.bullish : COLORS.bearish;
        };

        const toX = (time: number): number | null => {
            try {
                const t = time < 10_000_000_000 ? time : Math.floor(time / 1000);
                const coord = timeScale.timeToCoordinate(t as any);
                return coord !== null && Number.isFinite(coord) ? coord : null;
            } catch {
                return null;
            }
        };

        const toY = (price: number): number | null => {
            try {
                const coord = series.priceToCoordinate(price);
                return coord !== null && Number.isFinite(coord) ? coord : null;
            } catch {
                return null;
            }
        };

        ctx.save();

        const drawBox = (
            x1: number, y1: number, x2: number, y2: number,
            bg: string, border: string = 'transparent', borderWidth: number = 0
        ) => {
            const left = Math.max(0, Math.min(x1, x2));
            const right = Math.min(W, Math.max(x1, x2));
            const top = Math.max(0, Math.min(y1, y2));
            const bottom = Math.min(H, Math.max(y1, y2));
            const width = right - left;
            const height = bottom - top;
            if (width < 1 || height < 1) return;

            ctx.fillStyle = bg;
            ctx.fillRect(left, top, width, height);

            if (borderWidth > 0 && border !== 'transparent') {
                ctx.strokeStyle = border;
                ctx.lineWidth = borderWidth;
                ctx.strokeRect(left, top, width, height);
            }
        };

        const drawLabel = (
            x: number, y: number,
            text: string, color: string,
            align: 'left' | 'center' | 'right' = 'center',
            yOffset: number = 0,
            fontSize: number = 9,
            fontWeight: string = 'bold',
        ) => {
            if (x < -50 || x > W + 50 || y < -50 || y > H + 50) return;
            ctx.fillStyle = color;
            ctx.font = `${fontWeight} ${fontSize}px monospace, sans-serif`;
            ctx.textAlign = align;
            ctx.textBaseline = 'middle';
            ctx.fillText(text, x, y + yOffset);
        };

        const drawLine = (
            x1: number, y1: number, x2: number, y2: number,
            color: string, dashed: boolean = false, width: number = 1
        ) => {
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            if (dashed) ctx.setLineDash([4, 4]);
            else ctx.setLineDash([]);
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.setLineDash([]);
        };

        // ── 1. Order Blocks ────────────────────────────────────────────────────
        if (settings.showInternalOB) {
            data.internalOrderBlocks.slice(0, settings.internalOBCount).forEach(ob => {
                const rawX1 = toX(ob.barTime);
                const rawX2 = toX(ob.toTime);
                if (rawX1 === null && rawX2 === null) return;
                const x1 = rawX1 ?? 0;
                const x2 = rawX2 ?? W;
                const y1 = toY(ob.barHigh);
                const y2 = toY(ob.barLow);
                if (y1 === null || y2 === null || x2 <= 0 || x1 >= W) return;

                let bg: string;
                let border: string;
                let borderWidth: number;

                if (ob.isValidated) {
                    bg = ob.bias === 'bearish' ? 'rgba(255, 0, 8, 0.25)' : 'rgba(0, 255, 104, 0.25)';
                    border = ob.bias === 'bearish' ? '#FF0008' : '#00FF68';
                    borderWidth = 1.5;
                } else if (ob.isValidated === false) {
                    bg = isMono ? 'rgba(150,150,150,0.05)' : (ob.bias === 'bearish' ? 'rgba(247, 124, 128, 0.05)' : 'rgba(49, 121, 245, 0.05)');
                    border = 'transparent';
                    borderWidth = 0;
                } else {
                    bg = isMono
                        ? (ob.bias === 'bearish' ? 'rgba(93,96,107,0.2)' : 'rgba(178,181,190,0.2)')
                        : (ob.bias === 'bearish' ? COLORS.intBearOB : COLORS.intBullOB);
                    border = 'transparent';
                    borderWidth = 0;
                }

                drawBox(x1, y1, x2, y2, bg, border, borderWidth);

                const boxRight = Math.min(x2, W - 8);
                const boxLeft = Math.max(x1, 0);
                if (boxRight - boxLeft >= 24) {
                    const yMid = (y1 + y2) / 2;
                    const conf = proData?.obConfluence.get(`int:${ob.barTime}:${ob.bias}`);
                    const baseLabel = ob.isValidated ? 'Valid OB' : (ob.bias === 'bullish' ? 'Bull OB' : 'Bear OB');
                    const labelText = conf ? `${baseLabel} · 🧱 ${conf.badgeText}` : baseLabel;
                    drawLabel(
                        boxRight - 6,
                        yMid,
                        labelText,
                        ob.isValidated && border !== 'transparent'
                            ? border
                            : getColor(ob.bias === 'bullish' ? 'bull' : 'bear', isMono),
                        'right',
                        0,
                        8
                    );
                }
            });
        }

        if (settings.showSwingOB) {
            data.swingOrderBlocks.slice(0, settings.swingOBCount).forEach(ob => {
                const rawX1 = toX(ob.barTime);
                const rawX2 = toX(ob.toTime);
                if (rawX1 === null && rawX2 === null) return;
                const x1 = rawX1 ?? 0;
                const x2 = rawX2 ?? W;
                const y1 = toY(ob.barHigh);
                const y2 = toY(ob.barLow);
                if (y1 === null || y2 === null || x2 <= 0 || x1 >= W) return;

                let bg: string;
                let border: string;
                let borderWidth = 1;

                if (ob.isValidated) {
                    bg = ob.bias === 'bearish' ? 'rgba(255, 0, 8, 0.3)' : 'rgba(0, 255, 104, 0.3)';
                    border = ob.bias === 'bearish' ? '#FF0008' : '#00FF68';
                    borderWidth = 2;
                } else if (ob.isValidated === false) {
                    bg = isMono ? 'rgba(150,150,150,0.1)' : (ob.bias === 'bearish' ? 'rgba(178, 40, 51, 0.1)' : 'rgba(24, 72, 204, 0.1)');
                    border = isMono ? 'rgba(150,150,150,0.5)' : (ob.bias === 'bearish' ? 'rgba(178, 40, 51, 0.5)' : 'rgba(24, 72, 204, 0.5)');
                } else {
                    bg = isMono
                        ? (ob.bias === 'bearish' ? 'rgba(93,96,107,0.25)' : 'rgba(178,181,190,0.25)')
                        : (ob.bias === 'bearish' ? COLORS.swBearOB : COLORS.swBullOB);
                    border = isMono
                        ? (ob.bias === 'bearish' ? '#5d606b' : '#b2b5be')
                        : (ob.bias === 'bearish' ? '#b22833' : '#1848cc');
                }

                drawBox(x1, y1, x2, y2, bg, border, borderWidth);

                const boxRight = Math.min(x2, W - 8);
                const boxLeft = Math.max(x1, 0);
                if (boxRight - boxLeft >= 24) {
                    const yMid = (y1 + y2) / 2;
                    const conf = proData?.obConfluence.get(`swg:${ob.barTime}:${ob.bias}`);
                    const baseLabel = ob.isValidated ? 'OB +' : (ob.bias === 'bullish' ? 'OB ▲' : 'OB ▼');
                    const labelText = conf ? `${baseLabel} · 🧱 ${conf.badgeText}` : baseLabel;
                    drawLabel(boxRight - 6, yMid, labelText,
                        ob.isValidated ? border : getColor(ob.bias === 'bullish' ? 'bull' : 'bear', isMono), 'right', 0, 8, '900');
                }
            });
        }

        // ── 1B. HTF MTF POI Overlay (Higher Timeframe OB / FVG) ────────────────
        if (proData?.showMtfPoi && proData.mtfPoi) {
            const mtf = proData.mtfPoi;
            mtf.orderBlocks.forEach(ob => {
                const obSec = ob.barTime >= 10_000_000_000 ? Math.floor(ob.barTime / 1000) : ob.barTime;
                if (vrToSec !== null && obSec > vrToSec) return;
                const rawX1 = toX(ob.barTime);
                const x1 = rawX1 !== null ? rawX1 : (vrFromSec !== null && obSec <= vrFromSec ? 0 : Math.max(0, W - 180));
                const x2 = W;
                const y1 = toY(ob.barHigh);
                const y2 = toY(ob.barLow);
                if (y1 === null || y2 === null || x1 >= W) return;

                const isBull = ob.bias === 'bullish';
                const bg = isBull ? 'rgba(6, 182, 212, 0.10)' : 'rgba(244, 63, 94, 0.10)';
                const border = isBull ? 'rgba(6, 182, 212, 0.65)' : 'rgba(244, 63, 94, 0.65)';
                drawBox(x1, y1, x2, y2, bg, border, 1);

                const label = `${ob.timeframe} OB ${isBull ? '▲' : '▼'}${ob.confluence ? ` · 🧱 ${ob.confluence.badgeText}` : ''}`;
                drawRightEdgeLabel((y1 + y2) / 2, label, isBull ? '#22d3ee' : '#fb7185', 0, 8.5, '900');
            });

            mtf.fairValueGaps.forEach(fvg => {
                const fvgSec = fvg.startTime >= 10_000_000_000 ? Math.floor(fvg.startTime / 1000) : fvg.startTime;
                if (vrToSec !== null && fvgSec > vrToSec) return;
                const rawX1 = toX(fvg.startTime);
                const x1 = rawX1 !== null ? rawX1 : (vrFromSec !== null && fvgSec <= vrFromSec ? 0 : Math.max(0, W - 140));
                const x2 = W;
                const yTop = toY(fvg.top);
                const yBot = toY(fvg.bottom);
                if (yTop === null || yBot === null || x1 >= W) return;

                const isBull = fvg.bias === 'bullish';
                const bg = isBull ? 'rgba(34, 211, 238, 0.08)' : 'rgba(251, 113, 133, 0.08)';
                const border = isBull ? 'rgba(34, 211, 238, 0.5)' : 'rgba(251, 113, 133, 0.5)';
                drawBox(x1, yTop, x2, yBot, bg, border, 0.75);
                drawRightEdgeLabel((yTop + yBot) / 2, `${fvg.timeframe} FVG`, isBull ? '#22d3ee' : '#fb7185', 0, 8, 'bold');
            });
        }

        // ── 1C. Breaker Blocks (BB) & Inverse FVGs (IFVG) ──────────────────────
        if (proData?.showBreakers) {
            proData.breakers.forEach(bb => {
                const rawX1 = toX(bb.startTime);
                const rawX2 = toX(bb.toTime);
                if (rawX1 === null && rawX2 === null) return;
                const x1 = rawX1 ?? 0;
                const x2 = rawX2 ?? W;
                const y1 = toY(bb.barHigh);
                const y2 = toY(bb.barLow);
                if (y1 === null || y2 === null || x2 <= 0 || x1 >= W) return;

                const isBull = bb.bias === 'bullish';
                const bg = isBull ? 'rgba(168, 85, 247, 0.14)' : 'rgba(245, 158, 11, 0.14)';
                const stroke = isBull ? '#a855f7' : '#f59e0b';
                drawBox(x1, y1, x2, y2, bg);
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = stroke;
                ctx.lineWidth = 1;
                const left = Math.max(0, Math.min(x1, x2));
                const right = Math.min(W, Math.max(x1, x2));
                const top = Math.max(0, Math.min(y1, y2));
                const bot = Math.min(H, Math.max(y1, y2));
                if (right - left > 1 && bot - top > 1) {
                    ctx.strokeRect(left, top, right - left, bot - top);
                }
                ctx.restore();

                const boxRight = Math.min(x2, W - 8);
                if (boxRight - Math.max(x1, 0) >= 28) {
                    const txt = `BB ${isBull ? '▲' : '▼'}${bb.confluence ? ` · 🧱 ${bb.confluence.badgeText}` : ''}`;
                    drawLabel(boxRight - 6, (y1 + y2) / 2, txt, stroke, 'right', 0, 8, '900');
                }
            });

            proData.inverseFvgs.forEach(inv => {
                const rawX1 = toX(inv.startTime);
                const rawX2 = toX(inv.toTime);
                if (rawX1 === null && rawX2 === null) return;
                const x1 = rawX1 ?? 0;
                const x2 = rawX2 ?? W;
                const yTop = toY(inv.top);
                const yMid = toY(inv.midpoint);
                const yBot = toY(inv.bottom);
                if (yTop === null || yMid === null || yBot === null || x2 <= 0 || x1 >= W) return;

                const isBull = inv.bias === 'bullish';
                const stroke = isBull ? '#38bdf8' : '#fb923c';
                const bg = isBull ? 'rgba(56, 189, 248, 0.10)' : 'rgba(251, 146, 60, 0.10)';
                drawBox(x1, yTop, x2, yBot, bg, stroke, 0.75);
                drawLine(Math.max(0, x1), yMid, Math.min(W, x2), yMid, stroke, true, 0.75);
                const boxRight = Math.min(x2, W - 8);
                if (boxRight - Math.max(x1, 0) >= 24) {
                    drawLabel(boxRight - 6, yMid, `IFVG ${isBull ? '▲' : '▼'}`, stroke, 'right', -6, 7.5, 'bold');
                }
            });
        }

        // ── 2. BOS / CHoCH Structure Labels ────────────────────────────────────
        data.structureEvents.forEach(ev => {
            const x1 = toX(ev.fromTime);
            const x2 = toX(ev.toTime);
            const y = toY(ev.level);
            if (x1 === null || x2 === null || y === null) return;

            let color = getColor(ev.bias === 'bullish' ? 'bull' : 'bear', isMono);
            let displayType: string = ev.type;
            let displayWeight = 'bold';

            if (ev.isTrap) {
                color = '#FFA500';
                displayType = `TRAP ${ev.bias === 'bullish' ? '▲' : '▼'}`;
                displayWeight = '900';
            }

            const xMid = (x1 + x2) / 2;
            const yOffset = ev.bias === 'bullish' ? -14 : 4;

            drawLine(x1, y, x2, y, color, ev.isInternal, ev.isTrap ? 2 : (ev.isInternal ? 1 : 1.5));
            const fontSize = ev.isInternal ? 9 : 10;
            drawLabel(xMid, y, displayType, color, 'center', yOffset, fontSize, displayWeight);
        });

        // ── 3. Equal Highs / Lows ──────────────────────────────────────────────
        if (settings.showEqualHL) {
            data.equalHighsLows.forEach(eq => {
                const x1 = toX(eq.fromTime);
                const x2 = toX(eq.toTime);
                const y = toY(eq.level);
                if (x1 === null || x2 === null || y === null) return;

                const color = eq.type === 'EQH'
                    ? getColor('bear', isMono)
                    : getColor('bull', isMono);
                const xMid = (x1 + x2) / 2;
                let yOffset = eq.type === 'EQH' ? -13 : 3;

                drawLine(x1, y, x2, y, color, true, 1);
                const eqConf = proData?.eqConfluence.get(`${eq.type}:${eq.toTime}`);
                const eqText = eqConf ? `${eq.type} · 🧱 ${eqConf.badgeText}` : eq.type;
                drawLabel(xMid, y, eqText, color, 'center', yOffset, 9);

                if (eq.isSweep) {
                    const sweepColor = '#9400D3';
                    yOffset += (eq.type === 'EQH' ? -12 : 12);
                    drawLabel(xMid, y, 'Inst. Sweep', sweepColor, 'center', yOffset, 10, '900');
                    drawLine(xMid - 20, y, xMid + 20, y, sweepColor, false, 2.5);
                }
            });
        }

        // ── 4. Fair Value Gaps ─────────────────────────────────────────────────
        if (settings.showFVG) {
            const totalFvgs = data.fairValueGaps.length;
            data.fairValueGaps.forEach((fvg, idx) => {
                const x1 = toX(fvg.startTime);
                let x2 = toX(fvg.endTime);
                if (x1 === null || x2 === null) return;

                const isNewestActive = proData?.fvgExtendUnmitigated && idx >= Math.max(0, totalFvgs - 2);
                const extendedEnd = x2 + Math.max(0, settings.fvgExtendBars) * barSpacingPx;
                x2 = Math.min(W, isNewestActive ? Math.max(extendedEnd, W - 28) : extendedEnd);

                const yTop = toY(fvg.top);
                const yMid = toY(fvg.midpoint);
                const yBot = toY(fvg.bottom);
                if (yTop === null || yMid === null || yBot === null) return;

                const bg = fvg.bias === 'bullish' ? COLORS.fvgBull : COLORS.fvgBear;
                const border = fvg.bias === 'bullish'
                    ? (isMono ? COLORS.monoBull : COLORS.bullish)
                    : (isMono ? COLORS.monoBear : COLORS.bearish);

                drawBox(x1, yTop, x2, yMid, bg, border, 0.5);
                drawBox(x1, yMid, x2, yBot, bg, border, 0.5);
                if (proData?.showOte) {
                    drawLine(Math.max(0, x1), yMid, Math.min(W, x2), yMid, border, true, 0.8);
                }

                if (fvg.microImbalances && fvg.microImbalances.length > 0) {
                    const intenseBg = fvg.bias === 'bullish' ? '#00FF68' : '#FF0008';
                    fvg.microImbalances.forEach(price => {
                        const tickY = toY(price);
                        if (tickY !== null) {
                            drawBox(x1, tickY - 0.5, x2, tickY + 0.5, intenseBg, 'transparent', 0);
                        }
                    });
                }

                const xMid = (x1 + x2) / 2;
                const yCenter = (yTop + yBot) / 2;
                drawLabel(xMid, yCenter, 'FVG', border, 'center', 0, 8, '700');
            });
        }

        // ── 5. Swing Candlestick Patterns ──────────────────────────────────────
        if (settings.smcShowSwingPatterns && data.swingPatterns) {
            data.swingPatterns.forEach(pat => {
                const x = toX(pat.time);
                const y = toY(pat.level);
                if (x === null || y === null) return;

                const isBullish = pat.type === 'bullish';
                const isBearish = pat.type === 'bearish';
                const color = isBullish
                    ? getColor('bull', isMono)
                    : (isBearish ? getColor('bear', isMono) : '#888888');

                const yOffset = isBullish ? 16 : -24;
                drawLabel(x, y, pat.patternName, color, 'center', yOffset, 10, 'bold');
            });
        }

        // ── 6. Premium / Discount Zones ────────────────────────────────────────
        if (settings.showPDZones && data.zones) {
            const z = data.zones;
            const xStart = toX(z.startTime);
            if (xStart !== null) {
                const xEnd = W;
                const yTop = toY(z.top);
                const yEqTop = toY(z.top * 0.95 + z.bottom * 0.05);
                const yEqHi = toY(z.top * 0.525 + z.bottom * 0.475);
                const yEqLo = toY(z.top * 0.475 + z.bottom * 0.525);
                const yEqBot = toY(z.top * 0.05 + z.bottom * 0.95);
                const yBot = toY(z.bottom);
                const yEq = toY(z.equilibrium);

                if (yTop !== null && yEqTop !== null) {
                    drawBox(xStart, yTop, xEnd, yEqTop, COLORS.premium);
                    drawRightEdgeLabel((yTop + yEqTop) / 2, 'Premium', isMono ? COLORS.monoBear : COLORS.bearish, 0, 9);
                }
                if (yEqHi !== null && yEqLo !== null) {
                    drawBox(xStart, yEqHi, xEnd, yEqLo, COLORS.equilibrium);
                    if (yEq !== null) drawRightEdgeLabel(yEq, 'Equilibrium', COLORS.neutral, 0, 9);
                }
                if (yEqBot !== null && yBot !== null) {
                    drawBox(xStart, yEqBot, xEnd, yBot, COLORS.discount);
                    drawRightEdgeLabel((yEqBot + yBot) / 2, 'Discount', isMono ? COLORS.monoBull : COLORS.bullish, 0, 9);
                }
            }
        }

        // ── 6B. OTE Golden Entry Zone (0.618 - 0.786 + 0.705 Sweet Spot) ───────
        if (proData?.showOte && proData.oteZone) {
            const ote = proData.oteZone;
            const xStart = toX(ote.startTime) ?? 0;
            const yTop = toY(ote.top);
            const yBot = toY(ote.bottom);
            const ySweet = toY(ote.sweetSpot);
            if (yTop !== null && yBot !== null && xStart < W) {
                const bg = ote.inOte ? 'rgba(245, 158, 11, 0.16)' : 'rgba(245, 158, 11, 0.08)';
                drawBox(Math.max(0, xStart), yTop, W, yBot, bg, 'rgba(245, 158, 11, 0.45)', 0.75);
                if (ySweet !== null) {
                    drawLine(Math.max(0, xStart), ySweet, W, ySweet, '#f59e0b', true, 1);
                    drawRightEdgeLabel(ySweet, `OTE 0.705 (${ote.bias === 'bullish' ? 'Long' : 'Short'})`, '#f59e0b', -7, 8, '900');
                }
            }
        }

        // ── 7. Strong / Weak High / Low ────────────────────────────────────────
        if (settings.showStrongWeakHL && data.trailingExtreme) {
            const te = data.trailingExtreme;
            const bullColor = getColor('bull', isMono);
            const bearColor = getColor('bear', isMono);

            const xTopStart = toX(te.lastTopTime);
            const xBotStart = toX(te.lastBottomTime);
            const yTop = toY(te.top);
            const yBot = toY(te.bottom);

            if (xTopStart !== null && yTop !== null) {
                drawLine(xTopStart, yTop, W, yTop, bearColor, false, 1.5);
                drawRightEdgeLabel(yTop,
                    data.swingBias === 'bearish' ? 'Strong High' : 'Weak High',
                    bearColor, -10, 9, '700');
            }
            if (xBotStart !== null && yBot !== null) {
                drawLine(xBotStart, yBot, W, yBot, bullColor, false, 1.5);
                drawRightEdgeLabel(yBot,
                    data.swingBias === 'bullish' ? 'Strong Low' : 'Weak Low',
                    bullColor, 10, 9, '700');
            }
        }

        ctx.restore();
    }
}

class SMCPaneView implements IPrimitivePaneView {
    private _renderer: SMCRendererImpl;

    constructor(primitive: SMCPrimitive) {
        this._renderer = new SMCRendererImpl(primitive);
    }

    zOrder(): 'bottom' {
        return 'bottom';
    }

    renderer(): IPrimitivePaneRenderer | null {
        return this._renderer;
    }
}

class SMCPrimitive implements ISeriesPrimitive<any> {
    public chart: IChartApi | null = null;
    public series: ISeriesApi<'Candlestick'> | null = null;
    public data: SMCResult | null = null;
    public proData: SmcProOverlayData | null = null;
    public settings: SMCSettings;
    public visible: boolean = true;

    private _requestUpdate?: () => void;
    private _paneViews: SMCPaneView[];

    constructor(data: SMCResult | null, proData: SmcProOverlayData | null, settings: SMCSettings, visible: boolean) {
        this.data = data;
        this.proData = proData;
        this.settings = settings;
        this.visible = visible;
        this._paneViews = [new SMCPaneView(this)];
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

    updateParams(data: SMCResult | null, proData: SmcProOverlayData | null, settings: SMCSettings, visible: boolean): void {
        this.data = data;
        this.proData = proData;
        this.settings = settings;
        this.visible = visible;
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

export const SMCRenderer: React.FC<SMCRendererProps> = ({
    chart,
    series,
    data,
    proData = null,
    settings,
    visible,
}) => {
    const primitiveRef = useRef<SMCPrimitive | null>(null);

    useEffect(() => {
        if (!series || !chart || isChartDisposed(chart)) return;

        const primitive = new SMCPrimitive(data, proData, settings, visible);
        primitiveRef.current = primitive;
        try {
            series.attachPrimitive(primitive);
        } catch {
            primitiveRef.current = null;
            return;
        }

        return () => {
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
        };
    }, [chart, series]);

    useEffect(() => {
        if (primitiveRef.current) {
            primitiveRef.current.updateParams(data, proData, settings, visible);
        }
    }, [data, proData, settings, visible]);

    return null;
};
