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
import type {
    StopLossClusterLevel,
    StopLossClusterMap,
    SweptStopLossEvent,
} from '@/utils/stopLossClusterModel';
import {
    resolveIndicatorPillPlacement,
    type OccupiedTradePillBox,
    type PillScreenRect,
} from '@/utils/chartPillCollision';

export interface StopLossClusterRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    visible: boolean;
    candlesRef: React.MutableRefObject<any[]>;
    slClustersRef: React.MutableRefObject<StopLossClusterMap | null>;
    tradePillBoxesRef?: React.MutableRefObject<OccupiedTradePillBox[]>;
    sharedIndicatorRectsRef?: React.MutableRefObject<{ rects: PillScreenRect[]; updatedAtMs: number }>;
    isDark?: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    formatPrice?: (price: number) => string;
    registerRedrawRef?: React.MutableRefObject<(() => void) | null>;
}

const defaultFormatPrice = (price: number): string => {
    if (!Number.isFinite(price)) return '0';
    if (price >= 1000) return price.toFixed(2);
    if (price >= 1) return price.toFixed(4);
    if (price >= 0.01) return price.toFixed(5);
    return price.toFixed(7);
};

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}k`;
    return `$${val.toFixed(0)}`;
};

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

function easeOutCubic(t: number): number {
    const inv = 1 - clamp(t, 0, 1);
    return 1 - inv * inv * inv;
}

function easeOutQuint(t: number): number {
    const inv = 1 - clamp(t, 0, 1);
    return 1 - inv * inv * inv * inv * inv;
}

/** Deterministic string hash for repeatable per-sweep firework sparks (zero per-frame GC). */
function hashSeed(str: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1337;
}

function pseudoRand(seed: number, idx: number): number {
    let x = (seed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x85ebca6b) >>> 0;
    x ^= x >>> 13;
    x = Math.imul(x, 0xc2b2ae35) >>> 0;
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
}

const BLAST_DURATION_MS = 2300;
const SHIMMER_DURATION_MS = 3200;
const PULSE_DURATION_MS = 12_000;
const SWEEP_TTL_MS = 120_000;

interface SweepPalette {
    primaryRgb: string;
    secondaryRgb: string;
    coreHex: string;
    fgHex: string;
    bgDark: string;
    bgLight: string;
    emblemBgDark: string;
    emblemBgLight: string;
}

function getSweepPalette(classification: SweptStopLossEvent['classification']): SweepPalette {
    if (classification === 'STOP_HUNT_TRAP') {
        return {
            primaryRgb: '192, 132, 252',   // neon violet
            secondaryRgb: '244, 114, 182', // neon magenta-pink spark accent
            coreHex: '#fdf4ff',
            fgHex: '#f3e8ff',
            bgDark: 'rgba(30, 11, 52, 0.56)',
            bgLight: 'rgba(250, 245, 255, 0.72)',
            emblemBgDark: 'rgba(168, 85, 247, 0.24)',
            emblemBgLight: 'rgba(147, 51, 234, 0.14)',
        };
    }
    if (classification === 'SQUEEZE_FUEL') {
        return {
            primaryRgb: '52, 211, 153',    // neon emerald
            secondaryRgb: '34, 211, 238',  // electric cyan spark accent
            coreHex: '#ecfdf5',
            fgHex: '#a7f3d0',
            bgDark: 'rgba(4, 34, 28, 0.56)',
            bgLight: 'rgba(236, 253, 245, 0.72)',
            emblemBgDark: 'rgba(16, 185, 129, 0.24)',
            emblemBgLight: 'rgba(5, 150, 105, 0.14)',
        };
    }
    return {
        primaryRgb: '251, 191, 36',    // electric gold
        secondaryRgb: '251, 146, 60',  // ember orange spark accent
        coreHex: '#fffbeb',
        fgHex: '#fde68a',
        bgDark: 'rgba(45, 23, 6, 0.56)',
        bgLight: 'rgba(255, 251, 235, 0.72)',
        emblemBgDark: 'rgba(245, 158, 11, 0.24)',
        emblemBgLight: 'rgba(217, 119, 6, 0.14)',
    };
}

class StopLossClusterPaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: StopLossClusterPrimitive;

    constructor(primitive: StopLossClusterPrimitive) {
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

    /** Crisp vector crosshair icon for Est. SL cluster pills (no emoji tofu boxes). */
    private _drawTargetIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string, scale: number = 1) {
        ctx.save();
        if (scale !== 1) {
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);
            ctx.translate(-cx, -cy);
        }
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx - 5.2, cy);
        ctx.lineTo(cx - 2.6, cy);
        ctx.moveTo(cx + 2.6, cy);
        ctx.lineTo(cx + 5.2, cy);
        ctx.moveTo(cx, cy - 5.2);
        ctx.lineTo(cx, cy - 2.6);
        ctx.moveTo(cx, cy + 2.6);
        ctx.lineTo(cx, cy + 5.2);
        ctx.stroke();
        ctx.restore();
    }

    /** Crisp vector icon inside Sweep / Stop-Hunt / Squeeze pill emblem. */
    private _drawSweepEmblemIcon(
        ctx: CanvasRenderingContext2D,
        cx: number,
        cy: number,
        classification: SweptStopLossEvent['classification'],
        color: string,
        scale: number = 1
    ) {
        ctx.save();
        if (scale !== 1) {
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);
            ctx.translate(-cx, -cy);
        }
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (classification === 'STOP_HUNT_TRAP') {
            // Sharp warning diamond + exclamation core
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 4.8);
            ctx.lineTo(cx + 4.8, cy);
            ctx.lineTo(cx, cy + 4.8);
            ctx.lineTo(cx - 4.8, cy);
            ctx.closePath();
            ctx.stroke();

            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 2.1);
            ctx.lineTo(cx, cy + 0.5);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy + 2.2, 0.75, 0, Math.PI * 2);
            ctx.fill();
        } else if (classification === 'SQUEEZE_FUEL') {
            // Double neon thrust chevrons
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            ctx.moveTo(cx - 3.2, cy + 0.6);
            ctx.lineTo(cx, cy - 2.8);
            ctx.lineTo(cx + 3.2, cy + 0.6);
            ctx.moveTo(cx - 3.2, cy + 3.4);
            ctx.lineTo(cx, cy);
            ctx.lineTo(cx + 3.2, cy + 3.4);
            ctx.stroke();
        } else {
            // 4-point electric starburst
            ctx.beginPath();
            ctx.moveTo(cx, cy - 4.6);
            ctx.lineTo(cx + 1.4, cy - 1.4);
            ctx.lineTo(cx + 4.6, cy);
            ctx.lineTo(cx + 1.4, cy + 1.4);
            ctx.lineTo(cx, cy + 4.6);
            ctx.lineTo(cx - 1.4, cy + 1.4);
            ctx.lineTo(cx - 4.6, cy);
            ctx.lineTo(cx - 1.4, cy - 1.4);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }

    /**
     * Live 60fps Firework / Shockwave Blast animation at the stop-hunt impact point `(ix, iy)`.
     * Pure deterministic math from `(seed, ageMs)` — zero per-frame allocations.
     */
    private _drawBlastFirework(
        ctx: CanvasRenderingContext2D,
        ix: number,
        iy: number,
        sw: SweptStopLossEvent,
        ageMs: number,
        palette: SweepPalette,
        isThermalGuard: boolean
    ) {
        if (ageMs < 0 || ageMs > BLAST_DURATION_MS) return;

        const seed = hashSeed(sw.id);
        const usdScale = clamp(Math.log10(Math.max(sw.estimatedUsd || 50_000, 10_000)) / 6.5, 0.72, 1.35);

        ctx.save();

        // 1. Core Impact Flash + Rotating 4-Point Supernova Star (0..520ms)
        if (ageMs <= 540) {
            const ft = ageMs / 540;
            const flashAlpha = Math.pow(1 - ft, 1.6);
            const coreRadius = (16 + easeOutCubic(ft) * 26) * usdScale;
            const coreGrad = ctx.createRadialGradient(ix, iy, 0, ix, iy, coreRadius);
            coreGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.92 * flashAlpha).toFixed(3)})`);
            coreGrad.addColorStop(0.32, `rgba(${palette.primaryRgb}, ${(0.72 * flashAlpha).toFixed(3)})`);
            coreGrad.addColorStop(0.7, `rgba(${palette.secondaryRgb}, ${(0.28 * flashAlpha).toFixed(3)})`);
            coreGrad.addColorStop(1, `rgba(${palette.primaryRgb}, 0)`);
            ctx.fillStyle = coreGrad;
            ctx.beginPath();
            ctx.arc(ix, iy, coreRadius, 0, Math.PI * 2);
            ctx.fill();

            // Crisp 4-point star flare
            if (!isThermalGuard) {
                const flareLen = (14 + easeOutCubic(ft) * 20) * usdScale;
                const rot = ft * 0.45;
                ctx.save();
                ctx.translate(ix, iy);
                ctx.rotate(rot);
                ctx.fillStyle = `rgba(255, 255, 255, ${(0.88 * flashAlpha).toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(0, -flareLen);
                ctx.quadraticCurveTo(1.8, -1.8, flareLen, 0);
                ctx.quadraticCurveTo(1.8, 1.8, 0, flareLen);
                ctx.quadraticCurveTo(-1.8, 1.8, -flareLen, 0);
                ctx.quadraticCurveTo(-1.8, -1.8, 0, -flareLen);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
        }

        // 2. Concentric Neon Shockwave Ripple Rings (0..1850ms)
        const ringCount = isThermalGuard ? 1 : 2;
        for (let rIdx = 0; rIdx < ringCount; rIdx++) {
            const delay = rIdx * 190;
            const dur = rIdx === 0 ? 1550 : 1400;
            const localAge = ageMs - delay;
            if (localAge <= 0 || localAge >= dur) continue;
            const rt = localAge / dur;
            const radius = (4 + easeOutCubic(rt) * (rIdx === 0 ? 58 : 44)) * usdScale;
            const alpha = Math.pow(1 - rt, 1.45) * (rIdx === 0 ? 0.85 : 0.62);

            ctx.beginPath();
            ctx.arc(ix, iy, radius, 0, Math.PI * 2);
            ctx.strokeStyle =
                rIdx === 0
                    ? `rgba(${palette.primaryRgb}, ${alpha.toFixed(3)})`
                    : `rgba(${palette.secondaryRgb}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, (2.6 - rt * 1.9) * (rIdx === 0 ? 1 : 0.8));
            ctx.stroke();
        }

        // 3. Firework Spark Particles with Comet Streak Trails (0..2150ms)
        const sparkCount = isThermalGuard ? 10 : 24;
        const sparkDur = 2150;
        if (ageMs < sparkDur) {
            for (let p = 0; p < sparkCount; p++) {
                const startDelay = pseudoRand(seed, p * 7) * 120;
                const pAge = ageMs - startDelay;
                const pLife = sparkDur * (0.58 + pseudoRand(seed, p * 7 + 1) * 0.42);
                if (pAge <= 0 || pAge >= pLife) continue;

                const pt = pAge / pLife;
                const baseAngle = (p / sparkCount) * Math.PI * 2 + (pseudoRand(seed, p * 7 + 2) - 0.5) * 0.34;
                const maxDist = (28 + pseudoRand(seed, p * 7 + 3) * 66) * usdScale;
                const gravity = (8 + pseudoRand(seed, p * 7 + 4) * 14) * pt * pt;

                const distNow = easeOutQuint(pt) * maxDist;
                const px = ix + Math.cos(baseAngle) * distNow;
                const py = iy + Math.sin(baseAngle) * distNow + gravity;

                // Twinkle modulation near tail of spark life
                const twinkle = 0.72 + 0.28 * Math.sin(pt * 24 + p * 1.9);
                const fade = Math.pow(1 - pt, 1.35) * twinkle;
                const isAltColor = p % 3 === 1;
                const isHotWhite = p % 4 === 0 && pt < 0.45;
                const rgb = isAltColor ? palette.secondaryRgb : palette.primaryRgb;

                // Comet streak trail
                if (!isThermalGuard) {
                    const ptPrev = Math.max(0, pt - 0.085);
                    const distPrev = easeOutQuint(ptPrev) * maxDist;
                    const gravPrev = (8 + pseudoRand(seed, p * 7 + 4) * 14) * ptPrev * ptPrev;
                    const tx = ix + Math.cos(baseAngle) * distPrev;
                    const ty = iy + Math.sin(baseAngle) * distPrev + gravPrev;

                    ctx.beginPath();
                    ctx.moveTo(tx, ty);
                    ctx.lineTo(px, py);
                    ctx.strokeStyle = `rgba(${rgb}, ${(fade * 0.72).toFixed(3)})`;
                    ctx.lineWidth = Math.max(0.75, (1.85 - pt * 1.1));
                    ctx.lineCap = 'round';
                    ctx.stroke();
                }

                // Glowing spark head
                const headR = (1.1 + (1 - pt) * 1.55) * (isHotWhite ? 1.15 : 1);
                if (!isThermalGuard && fade > 0.2) {
                    ctx.fillStyle = `rgba(${rgb}, ${(fade * 0.35).toFixed(3)})`;
                    ctx.beginPath();
                    ctx.arc(px, py, headR * 2.4, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.fillStyle = isHotWhite
                    ? `rgba(255, 255, 255, ${Math.min(1, fade * 1.1).toFixed(3)})`
                    : `rgba(${rgb}, ${Math.min(1, fade * 1.05).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(px, py, headR, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // 4. Secondary Micro-Crackle Twinkle Glints (550..2000ms, desktop only)
        if (!isThermalGuard && ageMs >= 520 && ageMs <= 2050) {
            const crackleCount = 6;
            for (let c = 0; c < crackleCount; c++) {
                const cStart = 520 + pseudoRand(seed, 500 + c * 5) * 420;
                const cDur = 520 + pseudoRand(seed, 500 + c * 5 + 1) * 320;
                const cAge = ageMs - cStart;
                if (cAge <= 0 || cAge >= cDur) continue;
                const ct = cAge / cDur;
                const cAlpha = Math.sin(ct * Math.PI) * 0.9;
                const angle = pseudoRand(seed, 500 + c * 5 + 2) * Math.PI * 2;
                const rad = (24 + pseudoRand(seed, 500 + c * 5 + 3) * 44) * usdScale;
                const gx = ix + Math.cos(angle) * rad;
                const gy = iy + Math.sin(angle) * rad;
                const arm = 3.2 * Math.sin(ct * Math.PI) + 1.2;

                ctx.strokeStyle = `rgba(255, 255, 255, ${cAlpha.toFixed(3)})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(gx - arm, gy);
                ctx.lineTo(gx + arm, gy);
                ctx.moveTo(gx, gy - arm);
                ctx.lineTo(gx, gy + arm);
                ctx.stroke();
            }
        }

        ctx.restore();
    }

    private _drawContent(ctx: CanvasRenderingContext2D, width: number, height: number): void {
        const {
            chart,
            series,
            visible,
            candlesRef,
            slClustersRef,
            tradePillBoxesRef,
            sharedIndicatorRectsRef,
            isDark,
            isThermalGuard,
            isCompactPhone,
        } = this._primitive;
        if (!chart || !series || !visible || !slClustersRef) return;
        const compact = Boolean(isCompactPhone || (width < 430 && height > width));

        const map = slClustersRef.current;
        if (!map) return;

        const allClusters: StopLossClusterLevel[] = [
            ...(map.aboveClusters || []),
            ...(map.belowClusters || []),
        ];
        const sweeps: SweptStopLossEvent[] = Array.isArray(map.recentSweeps) ? map.recentSweeps : [];
        if (allClusters.length === 0 && sweeps.length === 0) return;

        // Resolve live candle X coordinate for anchoring firework blasts right at the impact candle
        let liveCandleX = Math.max(40, width - 160);
        const candles = candlesRef?.current;
        if (Array.isArray(candles) && candles.length > 0) {
            const lastBar = candles[candles.length - 1];
            const barTime = lastBar?.time;
            if (barTime !== undefined && barTime !== null) {
                try {
                    const cx = chart.timeScale().timeToCoordinate(barTime as any);
                    if (cx !== null && Number.isFinite(cx)) {
                        liveCandleX = clamp(cx, 32, Math.max(32, width - 32));
                    }
                } catch {
                    // fallback to default liveCandleX
                }
            }
        }

        // Keep pills neatly offset left of the TradingZone target rail (desktop & compact mobile)
        const pillRightEdge = compact
            ? (width >= 260 ? width - 88 : width - 6)
            : (width >= 620 ? width - 148 : width - 10);
        const tradeBoxes = tradePillBoxesRef?.current ?? [];
        const nowCheckMs = Date.now();
        const sharedSnap = sharedIndicatorRectsRef?.current;
        const placedPillRects: PillScreenRect[] =
            compact && sharedSnap && nowCheckMs - sharedSnap.updatedAtMs < 600
                ? [...sharedSnap.rects]
                : [];
        const usedPillYs: number[] = [];
        const hasPillConflict = (y: number, minGap = compact ? 18 : 20): boolean =>
            usedPillYs.some((uy) => Math.abs(uy - y) < minGap);

        // On compact mobile, keep all SL nebula bands visible but cap text pills to top 2 above + top 2 below
        // (prioritizing approaching / live build-up / closest tactical pockets) so candles stay wide open.
        const allowedMobilePillIds = new Set<string>();
        if (compact) {
            const pickTopPillIds = (list: StopLossClusterLevel[]) => {
                const ranked = [...list].sort((a, b) => {
                    const scoreA = (a.isApproaching ? 1000 : 0) + ((a.liveBuildupUsd || 0) >= 1000 ? 300 : 0) + (a.tier === 'tactical' ? 100 : 0) - a.distPct * 20;
                    const scoreB = (b.isApproaching ? 1000 : 0) + ((b.liveBuildupUsd || 0) >= 1000 ? 300 : 0) + (b.tier === 'tactical' ? 100 : 0) - b.distPct * 20;
                    return scoreB - scoreA;
                });
                for (let k = 0; k < Math.min(2, ranked.length); k++) {
                    allowedMobilePillIds.add(ranked[k].id);
                }
            };
            pickTopPillIds(map.aboveClusters || []);
            pickTopPillIds(map.belowClusters || []);
        }

        const pillFont = compact
            ? '700 7px Inter, system-ui, sans-serif'
            : '700 8.5px Inter, system-ui, sans-serif';
        const sweepFont = compact
            ? '800 7px Inter, system-ui, sans-serif'
            : '800 8.5px Inter, system-ui, sans-serif';
        const buildupFont = compact
            ? '800 6.5px ui-monospace, SFMono-Regular, monospace'
            : '800 8px ui-monospace, SFMono-Regular, monospace';

        ctx.save();

        // 1. Draw Dual-Side Premium Volumetric Est. SL Nebula Bands & Frosted Glass Pills
        const clusterNowMs = Date.now();
        for (let i = 0; i < allClusters.length; i++) {
            const c = allClusters[i];
            if (!c || !Number.isFinite(c.price)) continue;

            const yCenter = series.priceToCoordinate(c.price);
            if (yCenter === null || yCenter < 12 || yCenter > height - 12) continue;

            const yTopRaw = series.priceToCoordinate(c.bandTop);
            const yBotRaw = series.priceToCoordinate(c.bandBottom);
            const bandTop = yTopRaw !== null ? clamp(yTopRaw, 0, height) : clamp(yCenter - 6, 0, height);
            const bandBot = yBotRaw !== null ? clamp(yBotRaw, 0, height) : clamp(yCenter + 6, 0, height);
            const bandH = compact
                ? Math.max(6, Math.min(18, Math.abs(bandBot - bandTop)))
                : Math.max(9, Math.min(30, Math.abs(bandBot - bandTop)));
            const bandY = Math.round(yCenter - bandH / 2);

            const normInt = clamp((c.intensity || 25) / 100, 0.22, 1);
            const hasLiveBuildup = (c.liveBuildupUsd || 0) >= 1000;
            const isApproaching = Boolean(c.isApproaching);
            const approachPulse = isApproaching
                ? 0.5 + 0.5 * Math.sin((clusterNowMs / 280) * Math.PI)
                : 0;
            const maxBandW = compact ? Math.min(125, width * 0.34) : Math.min(290, width * 0.50);
            const minBandBase = compact ? 48 : 88;
            const bandW = clamp(
                minBandBase + normInt * (maxBandW - minBandBase) + (isApproaching ? (compact ? 10 : 18) : 0),
                compact ? 44 : 84,
                maxBandW
            );
            const bandX1 = Math.max(4, width - 4 - bandW);
            const bandX2 = width - 4;
            const bw = bandX2 - bandX1;

            const isShortSl = c.side === 'short_sl';
            const priRgb = isShortSl ? '244, 63, 94' : '34, 211, 238';     // rose vs electric cyan
            const secRgb = isShortSl ? '251, 146, 60' : '16, 185, 129';    // amber-coral vs neon emerald
            const lightPriRgb = isShortSl ? '225, 29, 72' : '8, 145, 178';

            if (isThermalGuard) {
                // Lightweight clean gradient for thermal guard
                const tGrad = ctx.createLinearGradient(bandX1, 0, bandX2, 0);
                tGrad.addColorStop(0, `rgba(${isDark ? priRgb : lightPriRgb}, 0)`);
                tGrad.addColorStop(1, `rgba(${isDark ? priRgb : lightPriRgb}, ${(0.09 + normInt * 0.11).toFixed(2)})`);
                ctx.fillStyle = tGrad;
                this._drawRoundedRect(ctx, bandX1, bandY, bw, bandH, 4);
                ctx.fill();
            } else {
                // A. Soft Volumetric Outer Nebula Halo (vertical Gaussian fade — no hard box edges)
                const haloH = bandH + 10;
                const haloY = Math.round(yCenter - haloH / 2);
                ctx.save();
                const hGrad = ctx.createLinearGradient(bandX1, 0, bandX2, 0);
                hGrad.addColorStop(0, `rgba(${priRgb}, 0)`);
                hGrad.addColorStop(0.35, `rgba(${secRgb}, ${(0.04 + normInt * 0.05).toFixed(3)})`);
                hGrad.addColorStop(0.78, `rgba(${priRgb}, ${(0.10 + normInt * 0.11).toFixed(3)})`);
                hGrad.addColorStop(1, `rgba(${priRgb}, ${(0.16 + normInt * 0.14).toFixed(3)})`);

                // Clip with soft vertical vignette by layering outer soft cloud + tighter plasma core
                ctx.fillStyle = hGrad;
                this._drawRoundedRect(ctx, bandX1, haloY, bw, haloH, haloH / 2);
                ctx.globalAlpha = isDark ? 0.55 : 0.42;
                ctx.fill();

                // B. Inner Concentrated Plasma Band
                const coreH = Math.max(4, Math.round(bandH * 0.58));
                const coreY = Math.round(yCenter - coreH / 2);
                const coreGrad = ctx.createLinearGradient(bandX1 + bw * 0.15, 0, bandX2, 0);
                coreGrad.addColorStop(0, `rgba(${secRgb}, 0)`);
                coreGrad.addColorStop(0.50, `rgba(${secRgb}, ${(0.08 + normInt * 0.08).toFixed(3)})`);
                coreGrad.addColorStop(1, `rgba(${priRgb}, ${(0.18 + normInt * 0.18).toFixed(3)})`);
                ctx.globalAlpha = 1;
                ctx.fillStyle = coreGrad;
                this._drawRoundedRect(ctx, bandX1 + bw * 0.15, coreY, bw * 0.85, coreH, coreH / 2);
                ctx.fill();

                // C. Subtle Holographic Diagonal Micro-Texture inside core pocket
                ctx.save();
                this._drawRoundedRect(ctx, bandX1 + bw * 0.22, bandY + 1, bw * 0.78, bandH - 2, 4);
                ctx.clip();
                ctx.strokeStyle = `rgba(${priRgb}, ${(isDark ? 0.10 + normInt * 0.08 : 0.08 + normInt * 0.06).toFixed(3)})`;
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                const step = 9;
                for (let hx = bandX1 + bw * 0.22 - bandH; hx < bandX2 + bandH; hx += step) {
                    ctx.moveTo(hx, bandY + bandH);
                    ctx.lineTo(hx + bandH, bandY);
                }
                ctx.stroke();

                // D. Travelling Live Build-Up / Approaching Energy Shimmer
                if (hasLiveBuildup || isApproaching) {
                    const cycleMs = isApproaching ? 1300 : 2800;
                    const phase = ((clusterNowMs + i * 700) % cycleMs) / cycleMs;
                    const pulseX = bandX1 + bw * 0.15 + phase * (bw * 0.90);
                    const pGrad = ctx.createLinearGradient(pulseX - 28, 0, pulseX + 28, 0);
                    pGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
                    pGrad.addColorStop(
                        0.5,
                        isApproaching
                            ? `rgba(255, 255, 255, ${(isDark ? 0.30 + approachPulse * 0.18 : 0.22).toFixed(2)})`
                            : `rgba(${secRgb}, ${isDark ? '0.26' : '0.20'})`
                    );
                    pGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
                    ctx.fillStyle = pGrad;
                    ctx.fillRect(bandX1, bandY, bw, bandH);
                }
                ctx.restore();

                // E. Top & Bottom Hairline Edge Sheen (fading right-to-left)
                const edgeGrad = ctx.createLinearGradient(bandX1 + bw * 0.2, 0, bandX2, 0);
                edgeGrad.addColorStop(0, `rgba(${priRgb}, 0)`);
                edgeGrad.addColorStop(1, `rgba(${priRgb}, ${(0.28 + normInt * 0.25).toFixed(2)})`);
                ctx.strokeStyle = edgeGrad;
                ctx.lineWidth = 0.75;
                ctx.beginPath();
                ctx.moveTo(bandX1 + bw * 0.2, bandY + 0.5);
                ctx.lineTo(bandX2 - 2, bandY + 0.5);
                ctx.moveTo(bandX1 + bw * 0.2, bandY + bandH - 0.5);
                ctx.lineTo(bandX2 - 2, bandY + bandH - 0.5);
                ctx.stroke();

                // F. Right-Edge Neon Liquidity Anchor Cap
                const capGrad = ctx.createLinearGradient(0, bandY, 0, bandY + bandH);
                capGrad.addColorStop(0, `rgba(${secRgb}, 0.25)`);
                capGrad.addColorStop(0.5, `rgba(${priRgb}, ${(0.75 + normInt * 0.25).toFixed(2)})`);
                capGrad.addColorStop(1, `rgba(${secRgb}, 0.25)`);
                ctx.fillStyle = capGrad;
                this._drawRoundedRect(ctx, bandX2 - 2.5, bandY + 1, 2.5, Math.max(3, bandH - 2), 1.25);
                ctx.fill();

                ctx.restore();
            }

            // Crisp Gradient Center Spine Line (smoothly brightening toward price scale)
            ctx.save();
            const spineGrad = ctx.createLinearGradient(bandX1 + 6, 0, bandX2, 0);
            spineGrad.addColorStop(0, `rgba(${isDark ? priRgb : lightPriRgb}, 0)`);
            spineGrad.addColorStop(0.35, `rgba(${isDark ? secRgb : lightPriRgb}, ${(0.32 + normInt * 0.25).toFixed(2)})`);
            spineGrad.addColorStop(1, `rgba(${isDark ? priRgb : lightPriRgb}, ${(0.58 + normInt * 0.34).toFixed(2)})`);
            ctx.setLineDash([5, 3]);
            ctx.strokeStyle = spineGrad;
            ctx.lineWidth = normInt >= 0.7 ? 1.35 : 1;
            ctx.beginPath();
            ctx.moveTo(bandX1 + 6, yCenter);
            ctx.lineTo(bandX2 - 3, yCenter);
            ctx.stroke();
            ctx.restore();

            // Frosted Glassmorphic Est. SL Pill with Vector Target Emblem & Micro-Intensity Bar
            const allowClusterPill = !compact || allowedMobilePillIds.has(c.id);
            if (allowClusterPill && !hasPillConflict(yCenter, compact ? 18 : 21)) {
                const mainText = compact
                    ? `${isShortSl ? 'S-SL' : 'L-SL'} ${formatCompactUsd(c.estimatedUsd)}`
                    : c.label;
                const compactBuildRaw = c.buildupLabel ? c.buildupLabel.replace(/\s+/g, '') : '';
                const buildupText = compact
                    ? (isApproaching
                        ? (compactBuildRaw ? `⚡${compactBuildRaw}` : '⚡NEAR')
                        : compactBuildRaw)
                    : (isApproaching
                        ? (c.buildupLabel ? `⚡ ${c.buildupLabel}` : '⚡ IN RANGE')
                        : (c.buildupLabel || ''));

                ctx.font = pillFont;
                const iconSlotW = compact ? 11 : 16;
                const mainW = Math.ceil(iconSlotW + ctx.measureText(mainText).width + (compact ? 8 : 13));
                let buildW = 0;
                if (buildupText) {
                    ctx.font = buildupFont;
                    buildW = Math.ceil(ctx.measureText(buildupText).width + (compact ? 10 : 15));
                }
                const buildGap = compact ? 2.5 : 4;
                const totalPillW = mainW + (buildW > 0 ? buildGap + buildW : 0);
                const pillH = compact ? 13.5 : 19;
                const pillR = compact ? 3.5 : 5;
                const edgePad = compact ? 4 : 8;
                const desiredPx = clamp(pillRightEdge - totalPillW, edgePad, Math.max(edgePad, width - totalPillW - edgePad));
                const placement = resolveIndicatorPillPlacement({
                    desiredX: desiredPx,
                    desiredCenterY: yCenter,
                    pillW: totalPillW,
                    pillH,
                    canvasW: width,
                    canvasH: height,
                    tradeBoxes,
                    otherRects: placedPillRects,
                    preferredDodge: 'left',
                    padX: compact ? 5 : 8,
                    padY: compact ? 2.5 : 4,
                    minX: edgePad,
                    maxX: Math.max(edgePad, width - totalPillW - edgePad),
                    minY: 10,
                    maxY: Math.max(10, height - 10),
                });
                const px = placement.x;
                const pillCenterY = placement.centerY;
                const py = Math.round(pillCenterY - pillH / 2);
                usedPillYs.push(yCenter);
                placedPillRects.push(placement.rect);

                // Subtle dashed connector hairline when dodged left/vertically around an active Manual Trade pill
                if (placement.dodged !== 'none') {
                    const anchorEndX = Math.max(px + totalPillW + 8, bandX1 + 6);
                    if (anchorEndX > px + totalPillW + 2) {
                        ctx.save();
                        ctx.setLineDash([3, 3]);
                        ctx.strokeStyle = `rgba(${isDark ? priRgb : lightPriRgb}, 0.45)`;
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(px + totalPillW + 2, pillCenterY);
                        if (Math.abs(pillCenterY - yCenter) <= 1.5) {
                            ctx.lineTo(anchorEndX, yCenter);
                        } else {
                            const elbowX = Math.min(anchorEndX, px + totalPillW + 10);
                            ctx.lineTo(elbowX, pillCenterY);
                            ctx.lineTo(elbowX, yCenter);
                            ctx.lineTo(anchorEndX, yCenter);
                        }
                        ctx.stroke();
                        ctx.restore();
                    }
                }

                const pillFg = isShortSl
                    ? (isDark ? '#ffe4e6' : '#9f1239')
                    : (isDark ? '#cffafe' : '#155e75');
                const iconCol = isShortSl
                    ? (isDark ? '#fb7185' : '#e11d48')
                    : (isDark ? '#22d3ee' : '#0891b2');

                // Frosted see-through glass fill gradient (candles stay clearly visible behind)
                const glassGrad = ctx.createLinearGradient(px, py, px, py + pillH);
                if (isDark) {
                    glassGrad.addColorStop(0, isShortSl ? 'rgba(34, 12, 22, 0.46)' : 'rgba(8, 26, 38, 0.46)');
                    glassGrad.addColorStop(1, isShortSl ? 'rgba(18, 6, 14, 0.56)' : 'rgba(5, 16, 26, 0.56)');
                } else {
                    glassGrad.addColorStop(0, isShortSl ? 'rgba(255, 245, 246, 0.72)' : 'rgba(240, 253, 255, 0.72)');
                    glassGrad.addColorStop(1, isShortSl ? 'rgba(255, 228, 232, 0.64)' : 'rgba(220, 249, 254, 0.64)');
                }

                ctx.save();
                if (!isThermalGuard && (normInt >= 0.65 || isApproaching)) {
                    ctx.shadowColor = isApproaching
                        ? `rgba(${priRgb}, ${(0.45 + approachPulse * 0.35).toFixed(2)})`
                        : `rgba(${priRgb}, 0.28)`;
                    ctx.shadowBlur = isApproaching ? 12 + approachPulse * 5 : 8;
                }
                this._drawRoundedRect(ctx, px, py, mainW, pillH, pillR);
                ctx.fillStyle = glassGrad;
                ctx.fill();
                ctx.shadowBlur = 0;

                // Subtle neon rim border (brightens & thickens when live price enters hunt range)
                const borderGrad = ctx.createLinearGradient(px, py, px + mainW, py + pillH);
                borderGrad.addColorStop(
                    0,
                    `rgba(${priRgb}, ${(isApproaching ? 0.90 + approachPulse * 0.10 : isDark ? 0.72 : 0.58).toFixed(2)})`
                );
                borderGrad.addColorStop(
                    1,
                    `rgba(${secRgb}, ${(isApproaching ? 0.78 : isDark ? 0.42 : 0.38).toFixed(2)})`
                );
                ctx.strokeStyle = borderGrad;
                ctx.lineWidth = isApproaching ? (compact ? 1.15 : 1.45) : (compact ? 0.8 : 1);
                ctx.stroke();

                // Left vertical neon accent rail + bottom micro-intensity bar (clipped cleanly)
                ctx.save();
                this._drawRoundedRect(ctx, px, py, mainW, pillH, pillR);
                ctx.clip();
                ctx.fillStyle = `rgba(${priRgb}, 0.92)`;
                ctx.fillRect(px, py, compact ? 2 : 2.5, pillH);

                // Bottom micro-intensity fill bar proportional to cluster heat
                const meterW = Math.max(6, Math.round((mainW - 3) * normInt));
                const meterGrad = ctx.createLinearGradient(px + 3, 0, px + 3 + meterW, 0);
                meterGrad.addColorStop(0, `rgba(${priRgb}, 0.85)`);
                meterGrad.addColorStop(1, `rgba(${secRgb}, 0.35)`);
                ctx.fillStyle = meterGrad;
                ctx.fillRect(px + (compact ? 2 : 2.5), py + pillH - (compact ? 1.4 : 1.8), meterW, compact ? 1.4 : 1.8);
                ctx.restore();

                // Crisp Vector Crosshair Icon + Label with subtle text halo over translucent pill
                this._drawTargetIcon(ctx, px + (compact ? 8 : 11.5), pillCenterY - 0.2, iconCol, compact ? 0.72 : 1);

                ctx.save();
                ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.90)' : 'rgba(255, 255, 255, 0.88)';
                ctx.shadowBlur = compact ? 2 : 3;
                ctx.font = pillFont;
                ctx.fillStyle = pillFg;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(mainText, px + (compact ? 14 : 20), pillCenterY);
                ctx.restore();

                // Frosted See-Through Live Build-Up Chip (`+$120k ↑`) with glowing live pulse dot
                if (buildW > 0) {
                    const bx = px + mainW + buildGap;
                    const bGrad = ctx.createLinearGradient(bx, py, bx, py + pillH);
                    if (isDark) {
                        bGrad.addColorStop(0, isShortSl ? 'rgba(66, 28, 8, 0.50)' : 'rgba(6, 46, 36, 0.50)');
                        bGrad.addColorStop(1, isShortSl ? 'rgba(38, 16, 4, 0.58)' : 'rgba(4, 28, 22, 0.58)');
                    } else {
                        bGrad.addColorStop(0, isShortSl ? 'rgba(255, 251, 235, 0.72)' : 'rgba(236, 253, 245, 0.72)');
                        bGrad.addColorStop(1, isShortSl ? 'rgba(254, 243, 199, 0.66)' : 'rgba(209, 250, 229, 0.66)');
                    }
                    const bBorder = isShortSl
                        ? (isDark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.60)')
                        : (isDark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.60)');
                    const bFg = isShortSl
                        ? (isDark ? '#fde68a' : '#b45309')
                        : (isDark ? '#6ee7b7' : '#047857');
                    const dotCol = isShortSl ? '#fbbf24' : '#34d399';

                    this._drawRoundedRect(ctx, bx, py, buildW, pillH, pillR);
                    ctx.fillStyle = bGrad;
                    ctx.fill();
                    ctx.strokeStyle = bBorder;
                    ctx.lineWidth = compact ? 0.8 : 1;
                    ctx.stroke();

                    // Live pulsing dot
                    ctx.fillStyle = dotCol;
                    ctx.beginPath();
                    ctx.arc(bx + (compact ? 4.2 : 6), pillCenterY, compact ? 1.5 : 2.1, 0, Math.PI * 2);
                    ctx.fill();

                    ctx.font = buildupFont;
                    ctx.fillStyle = bFg;
                    ctx.fillText(buildupText, bx + (compact ? 7.5 : 11), pillCenterY);
                }

                ctx.restore();
            }
        }

        // 2. Draw Live Animated Stop-Hunt / Squeeze Blast Fireworks & Shimmering Glassmorphic Pills
        const nowMs = Date.now();
        const maxSweepPills = compact ? 1 : 2;
        let drawnSweeps = 0;
        for (let i = sweeps.length - 1; i >= 0 && drawnSweeps < maxSweepPills; i--) {
            const sw = sweeps[i];
            if (!sw || !Number.isFinite(sw.price)) continue;
            const ageMs = nowMs - sw.sweptAtMs;
            if (ageMs < 0 || ageMs > SWEEP_TTL_MS) continue;

            const sy = series.priceToCoordinate(sw.price);
            if (sy === null || sy < 16 || sy > height - 16) continue;

            const palette = getSweepPalette(sw.classification);
            const isTrap = sw.classification === 'STOP_HUNT_TRAP';
            const isSqueeze = sw.classification === 'SQUEEZE_FUEL';

            // Graceful fade-out over the final 15 seconds of the 120s window
            const ttlFade = ageMs > SWEEP_TTL_MS - 15_000
                ? clamp((SWEEP_TTL_MS - ageMs) / 15_000, 0, 1)
                : 1;
            const freshBoost = ageMs < PULSE_DURATION_MS
                ? 0.5 + 0.5 * Math.sin((ageMs / 420) * Math.PI)
                : 0;

            ctx.save();
            ctx.globalAlpha = ttlFade;

            // A. Glowing Laser Filament from impact candle to right edge
            const laserStartX = Math.min(liveCandleX, Math.max(8, width - Math.min(280, width * 0.50)));
            const laserEndX = width - 6;
            const laserGrad = ctx.createLinearGradient(laserStartX, 0, laserEndX, 0);
            const beamAlpha = ageMs < 2500 ? 0.88 : 0.52 + freshBoost * 0.18;
            laserGrad.addColorStop(0, `rgba(${palette.primaryRgb}, 0)`);
            laserGrad.addColorStop(0.25, `rgba(${palette.primaryRgb}, ${beamAlpha.toFixed(3)})`);
            laserGrad.addColorStop(0.85, `rgba(${palette.secondaryRgb}, ${(beamAlpha * 0.85).toFixed(3)})`);
            laserGrad.addColorStop(1, `rgba(${palette.primaryRgb}, 0.15)`);

            ctx.save();
            if (ageMs >= 2500) {
                ctx.setLineDash([4, 3]);
            }
            ctx.strokeStyle = laserGrad;
            ctx.lineWidth = ageMs < 2000 ? 2.0 : 1.25;
            ctx.beginPath();
            ctx.moveTo(laserStartX, sy);
            ctx.lineTo(laserEndX, sy);
            ctx.stroke();
            ctx.restore();

            // B. Firework Particle Burst + Shockwave Rings right at impact `(liveCandleX, sy)`
            if (ageMs <= BLAST_DURATION_MS) {
                this._drawBlastFirework(ctx, liveCandleX, sy, sw, ageMs, palette, isThermalGuard);
            } else if (ageMs <= PULSE_DURATION_MS) {
                // Subtle glowing impact beacon dot on the swept level for 12s after blast
                const beaconR = 2.6 + freshBoost * 1.4;
                ctx.fillStyle = `rgba(${palette.primaryRgb}, ${(0.25 + freshBoost * 0.22).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(liveCandleX, sy, beaconR * 2.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = palette.coreHex;
                ctx.beginPath();
                ctx.arc(liveCandleX, sy, 2.0, 0, Math.PI * 2);
                ctx.fill();
            }

            // C. Shimmering Glassmorphic Pill with Custom Crisp Vector Emblem (Zero Tofu Boxes!)
            if (!hasPillConflict(sy, compact ? 16 : 22)) {
                const sideWord = compact
                    ? (sw.side === 'short_sl' ? 'S-SL' : 'L-SL')
                    : (sw.side === 'short_sl' ? 'SHORT SL' : 'LONG SL');
                const usdStr = formatCompactUsd(sw.estimatedUsd);
                const labelText = compact
                    ? (isTrap
                        ? `HUNT·${sideWord} ${usdStr}`
                        : isSqueeze
                            ? `SQZ·${sideWord} ${usdStr}`
                            : `${sideWord} ${usdStr}`)
                    : (isTrap
                        ? `STOP-HUNT · ${sideWord} ${usdStr}`
                        : isSqueeze
                            ? `SQUEEZE · ${sideWord} ${usdStr}`
                            : `${sideWord} SWEPT · ${usdStr}`);

                ctx.font = sweepFont;
                const emblemBox = compact ? 11 : 15;
                const textW = ctx.measureText(labelText).width;
                const edgePad = compact ? 4 : 8;
                const pillW = Math.min(
                    width - edgePad * 2,
                    Math.ceil((compact ? 4 : 6) + emblemBox + (compact ? 4 : 6) + textW + (compact ? 6 : 9))
                );
                const pillH = compact ? 15 : 21;
                const pillR = compact ? 4 : 6;
                const desiredSx = clamp(pillRightEdge - pillW, edgePad, Math.max(edgePad, width - pillW - edgePad));
                const sweepPlacement = resolveIndicatorPillPlacement({
                    desiredX: desiredSx,
                    desiredCenterY: sy,
                    pillW,
                    pillH,
                    canvasW: width,
                    canvasH: height,
                    tradeBoxes,
                    otherRects: placedPillRects,
                    preferredDodge: 'left',
                    padX: compact ? 5 : 8,
                    padY: compact ? 2.5 : 4,
                    minX: edgePad,
                    maxX: Math.max(edgePad, width - pillW - edgePad),
                    minY: 12,
                    maxY: Math.max(12, height - 12),
                });
                const sx = sweepPlacement.x;
                const sweepCy = sweepPlacement.centerY;
                const py = Math.round(sweepCy - pillH / 2);
                usedPillYs.push(sy);
                placedPillRects.push(sweepPlacement.rect);

                // Pop-in scale bounce during first 280ms
                const popScale = ageMs < 280 ? 0.86 + 0.14 * easeOutCubic(ageMs / 280) : 1;
                ctx.save();
                if (popScale !== 1) {
                    const cx = sx + pillW / 2;
                    ctx.translate(cx, sweepCy);
                    ctx.scale(popScale, popScale);
                    ctx.translate(-cx, -sweepCy);
                }

                // Soft neon outer aura glow on fresh sweeps
                if (!isThermalGuard && ageMs < PULSE_DURATION_MS) {
                    ctx.shadowColor = `rgba(${palette.primaryRgb}, ${(0.45 + freshBoost * 0.35).toFixed(2)})`;
                    ctx.shadowBlur = ageMs < 2400 ? 14 : 7 + freshBoost * 4;
                }

                this._drawRoundedRect(ctx, sx, py, pillW, pillH, pillR);
                ctx.fillStyle = isDark ? palette.bgDark : palette.bgLight;
                ctx.fill();

                ctx.shadowBlur = 0;
                ctx.strokeStyle = `rgba(${palette.primaryRgb}, ${(0.72 + freshBoost * 0.25).toFixed(2)})`;
                ctx.lineWidth = ageMs < 2400 ? (compact ? 1.15 : 1.45) : (compact ? 0.9 : 1.15);
                ctx.stroke();

                // Left accent bar glow + emblem squircle
                const emX = sx + (compact ? 3 : 4);
                const emY = py + (compact ? 2 : 3);
                this._drawRoundedRect(ctx, emX, emY, emblemBox, emblemBox, compact ? 3 : 4);
                ctx.fillStyle = isDark ? palette.emblemBgDark : palette.emblemBgLight;
                ctx.fill();
                ctx.strokeStyle = `rgba(${palette.primaryRgb}, 0.55)`;
                ctx.lineWidth = compact ? 0.7 : 0.85;
                ctx.stroke();

                const iconColor = isDark
                    ? palette.coreHex
                    : isTrap
                        ? '#7e22ce'
                        : isSqueeze
                            ? '#047857'
                            : '#b45309';
                this._drawSweepEmblemIcon(
                    ctx,
                    emX + emblemBox / 2,
                    emY + emblemBox / 2,
                    sw.classification,
                    iconColor,
                    compact ? 0.72 : 1
                );

                // Label text with crisp halo over translucent glass pill
                ctx.save();
                ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.92)' : 'rgba(255, 255, 255, 0.88)';
                ctx.shadowBlur = compact ? 2 : 3;
                ctx.font = sweepFont;
                ctx.fillStyle = isDark
                    ? palette.fgHex
                    : isTrap
                        ? '#581c87'
                        : isSqueeze
                            ? '#065f46'
                            : '#92400e';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(labelText, emX + emblemBox + (compact ? 4 : 6), sweepCy + 0.4);
                ctx.restore();

                // Diagonal light shimmer sweeping across the pill (0..1600ms, repeats once at 1600..3200ms)
                if (!isThermalGuard && ageMs < SHIMMER_DURATION_MS) {
                    const shimCycle = (ageMs % 1600) / 1600;
                    const shimX = sx - 24 + shimCycle * (pillW + 48);
                    ctx.save();
                    this._drawRoundedRect(ctx, sx, py, pillW, pillH, pillR);
                    ctx.clip();
                    const shimGrad = ctx.createLinearGradient(shimX - 18, py, shimX + 18, py + pillH);
                    shimGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
                    shimGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.28)');
                    shimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
                    ctx.fillStyle = shimGrad;
                    ctx.fillRect(sx, py, pillW, pillH);
                    ctx.restore();
                }

                ctx.restore();
                drawnSweeps++;
            }

            ctx.restore();
        }

        ctx.restore();
    }
}

class StopLossClusterPaneView implements IPrimitivePaneView {
    private _renderer: StopLossClusterPaneRenderer;

    constructor(primitive: StopLossClusterPrimitive) {
        this._renderer = new StopLossClusterPaneRenderer(primitive);
    }

    zOrder(): 'top' | 'bottom' | 'normal' {
        return 'top';
    }

    renderer(): IPrimitivePaneRenderer {
        return this._renderer;
    }
}

class StopLossClusterPrimitive implements ISeriesPrimitive {
    chart: IChartApi | null = null;
    series: ISeriesApi<'Candlestick'> | null = null;
    visible: boolean = false;
    candlesRef: React.MutableRefObject<any[]> | null = null;
    slClustersRef: React.MutableRefObject<StopLossClusterMap | null> | null = null;
    tradePillBoxesRef: React.MutableRefObject<OccupiedTradePillBox[]> | null = null;
    sharedIndicatorRectsRef: React.MutableRefObject<{ rects: PillScreenRect[]; updatedAtMs: number }> | null = null;
    isDark: boolean = true;
    isThermalGuard: boolean = false;
    isCompactPhone: boolean = false;
    formatPrice: (price: number) => string = defaultFormatPrice;

    private _requestUpdate?: () => void;
    private _paneView: StopLossClusterPaneView;

    constructor() {
        this._paneView = new StopLossClusterPaneView(this);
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

    requestUpdate() {
        this._requestUpdate?.();
    }
}

export const StopLossClusterRenderer: React.FC<StopLossClusterRendererProps> = React.memo(({
    chart,
    series,
    visible,
    candlesRef,
    slClustersRef,
    tradePillBoxesRef,
    sharedIndicatorRectsRef,
    isDark = true,
    isThermalGuard = false,
    isCompactPhone = false,
    formatPrice = defaultFormatPrice,
    registerRedrawRef,
}) => {
    const primitiveRef = useRef<StopLossClusterPrimitive | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const lastPulseFrameRef = useRef<number>(0);

    useEffect(() => {
        if (!chart || !series || isChartDisposed(chart)) return;

        const primitive = new StopLossClusterPrimitive();
        primitive.chart = chart;
        primitive.series = series;
        primitive.visible = visible;
        primitive.candlesRef = candlesRef;
        primitive.slClustersRef = slClustersRef;
        primitive.tradePillBoxesRef = tradePillBoxesRef ?? null;
        primitive.sharedIndicatorRectsRef = sharedIndicatorRectsRef ?? null;
        primitive.isDark = isDark;
        primitive.isThermalGuard = isThermalGuard;
        primitive.isCompactPhone = isCompactPhone;
        primitive.formatPrice = formatPrice;
        primitiveRef.current = primitive;

        try {
            series.attachPrimitive(primitive);
        } catch {
            return;
        }

        const stopRaf = () => {
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };

        const hasActiveBuildup = (map: StopLossClusterMap | null | undefined, thermal: boolean): boolean => {
            if (thermal || !map) return false;
            if ((map.liveBuildupAboveUsd || 0) >= 1000 || (map.liveBuildupBelowUsd || 0) >= 1000) return true;
            const anyApproaching =
                (map.aboveClusters || []).some((c) => c.isApproaching) ||
                (map.belowClusters || []).some((c) => c.isApproaching);
            return anyApproaching;
        };

        const runAnimationLoop = (frameNow: number) => {
            rafIdRef.current = null;
            const prim = primitiveRef.current;
            if (!prim || !prim.visible || !prim.slClustersRef) return;
            if (typeof document !== 'undefined' && document.hidden) return;

            const curMap = prim.slClustersRef.current;
            const sweeps = Array.isArray(curMap?.recentSweeps) ? curMap!.recentSweeps : [];

            const nowMs = Date.now();
            let hasActiveBlast = false;
            let hasActivePulse = false;
            for (let i = sweeps.length - 1; i >= 0; i--) {
                const age = nowMs - sweeps[i].sweptAtMs;
                if (age >= 0 && age <= SHIMMER_DURATION_MS) {
                    hasActiveBlast = true;
                    break;
                }
                if (age > SHIMMER_DURATION_MS && age <= PULSE_DURATION_MS) {
                    hasActivePulse = true;
                }
            }
            const hasShimmer = hasActiveBuildup(curMap, prim.isThermalGuard);

            if (!hasActiveBlast && !hasActivePulse && !hasShimmer) return;

            // 60fps during firework blast & shimmer; ~18fps during live-buildup nebula shimmer / gentle glow pulse
            const minFrameGap = hasActiveBlast
                ? (prim.isThermalGuard ? 33 : 0)
                : hasActivePulse
                    ? (prim.isThermalGuard ? 120 : 55)
                    : 55;

            if (minFrameGap === 0 || frameNow - lastPulseFrameRef.current >= minFrameGap) {
                lastPulseFrameRef.current = frameNow;
                prim.requestUpdate();
            }

            rafIdRef.current = requestAnimationFrame(runAnimationLoop);
        };

        const ensureAnimationLoop = () => {
            if (rafIdRef.current !== null) return;
            const curMap = slClustersRef.current;
            if (!curMap) return;
            const sweeps = Array.isArray(curMap.recentSweeps) ? curMap.recentSweeps : [];
            const nowMs = Date.now();
            const needsSweepAnim = sweeps.some((s) => {
                const age = nowMs - s.sweptAtMs;
                return age >= 0 && age <= PULSE_DURATION_MS;
            });
            const needsShimmer = hasActiveBuildup(curMap, Boolean(primitiveRef.current?.isThermalGuard));
            if (needsSweepAnim || needsShimmer) {
                rafIdRef.current = requestAnimationFrame(runAnimationLoop);
            }
        };

        if (registerRedrawRef) {
            registerRedrawRef.current = () => {
                primitiveRef.current?.requestUpdate();
                ensureAnimationLoop();
            };
        }

        primitive.requestUpdate();
        ensureAnimationLoop();

        return () => {
            stopRaf();
            if (registerRedrawRef) {
                registerRedrawRef.current = null;
            }
            safeDetachPrimitive(chart, series, primitive);
            primitiveRef.current = null;
        };
    }, [chart, series]);

    useEffect(() => {
        const primitive = primitiveRef.current;
        if (!primitive) return;
        primitive.visible = visible;
        primitive.candlesRef = candlesRef;
        primitive.slClustersRef = slClustersRef;
        primitive.tradePillBoxesRef = tradePillBoxesRef ?? null;
        primitive.sharedIndicatorRectsRef = sharedIndicatorRectsRef ?? null;
        primitive.isDark = isDark;
        primitive.isThermalGuard = isThermalGuard;
        primitive.isCompactPhone = isCompactPhone;
        primitive.formatPrice = formatPrice;
        primitive.requestUpdate();
    }, [visible, candlesRef, slClustersRef, tradePillBoxesRef, sharedIndicatorRectsRef, isDark, isThermalGuard, isCompactPhone, formatPrice]);

    return null;
});
