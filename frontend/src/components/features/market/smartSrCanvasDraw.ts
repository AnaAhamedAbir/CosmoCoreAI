import { ISeriesApi } from 'lightweight-charts';
import type { SRLevel } from '@/utils/indicators';

export interface SmartSRHitTarget {
    level: SRLevel;
    key: string;
    x: number;
    y: number;
    bandTopY: number;
    bandBottomY: number;
    paneW: number;
    paneH: number;
}

const getStrengthAlpha = (strength: SRLevel['strength'], isBroken: boolean, isFlipped: boolean): { fill: number; line: number } => {
    if (isBroken && !isFlipped) return { fill: 0.04, line: 0.42 };
    if (isFlipped) return { fill: 0.11, line: 0.82 };
    switch (strength) {
        case 'ultra':
            return { fill: 0.18, line: 0.95 };
        case 'strong':
            return { fill: 0.14, line: 0.85 };
        case 'moderate':
            return { fill: 0.10, line: 0.72 };
        default:
            return { fill: 0.07, line: 0.56 };
    }
};

export const drawSmartSRZones = (
    ctx: CanvasRenderingContext2D,
    series: ISeriesApi<'Candlestick'>,
    levels: SRLevel[],
    cssW: number,
    cssH: number,
    options: {
        isDark: boolean;
        showZones: boolean;
        showLabels: boolean;
        showFlipped: boolean;
        leftAxisOffset: number;
        hoveredKey: string | null;
        formatPrice: (px: number) => string;
    },
): SmartSRHitTarget[] => {
    const targets: SmartSRHitTarget[] = [];
    if (!levels || levels.length === 0) return targets;

    const { isDark, showZones, showLabels, showFlipped, leftAxisOffset, hoveredKey, formatPrice } = options;
    const startX = Math.max(0, leftAxisOffset);
    const rightPad = 76; // Leave clear room before right price axis
    const pillMaxRight = Math.max(startX + 120, cssW - rightPad);

    ctx.save();
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i];
        const isFlipped = Boolean(lv.polarityFlipped);
        if (lv.isBroken && !isFlipped && !showFlipped) continue;

        const yMid = series.priceToCoordinate(lv.price);
        if (yMid === null || !Number.isFinite(yMid)) continue;

        const yTopRaw = series.priceToCoordinate(lv.zone?.top ?? lv.price);
        const yBotRaw = series.priceToCoordinate(lv.zone?.bottom ?? lv.price);
        const bandTopY = yTopRaw !== null && Number.isFinite(yTopRaw) ? Math.min(yTopRaw, yBotRaw ?? yTopRaw) : yMid - 4;
        const bandBottomY = yBotRaw !== null && Number.isFinite(yBotRaw) ? Math.max(yBotRaw, yTopRaw ?? yBotRaw) : yMid + 4;
        const bandHeight = Math.max(3, bandBottomY - bandTopY);

        // Skip off-screen zones cleanly
        if (bandBottomY < -10 || bandTopY > cssH + 10) continue;

        const key = `${lv.originalType || lv.type}:${lv.price.toFixed(8)}:${lv.timeframe || 'base'}`;
        const isHovered = hoveredKey === key;

        const isRes = lv.type === 'resistance';
        const rgb = isFlipped
            ? isRes
                ? '245, 158, 11' // Amber for S->R flipped resistance
                : '6, 182, 212'   // Cyan for R->S flipped support
            : isRes
            ? '244, 63, 94'       // Rose/Crimson Supply
            : '16, 185, 129';     // Emerald Demand

        const { fill, line } = getStrengthAlpha(lv.strength, lv.isBroken, isFlipped);

        // 1. Shaded Supply/Demand Zone Band
        if (showZones) {
            ctx.fillStyle = `rgba(${rgb}, ${isHovered ? Math.min(0.28, fill + 0.08) : fill})`;
            ctx.fillRect(startX, bandTopY, cssW - startX, bandHeight);

            // Subtle top/bottom zone boundary borders
            ctx.strokeStyle = `rgba(${rgb}, ${isHovered ? 0.55 : 0.25})`;
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(startX, bandTopY);
            ctx.lineTo(cssW, bandTopY);
            ctx.moveTo(startX, bandBottomY);
            ctx.lineTo(cssW, bandBottomY);
            ctx.stroke();
        }

        // 2. Core Cluster Line
        ctx.strokeStyle = `rgba(${rgb}, ${isHovered ? 1.0 : line})`;
        ctx.lineWidth = isHovered ? 2 : lv.strength === 'ultra' ? 1.5 : 1;
        if (isFlipped || lv.strength === 'weak') {
            ctx.setLineDash([6, 4]);
        } else {
            ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(startX, yMid);
        ctx.lineTo(cssW, yMid);
        ctx.stroke();
        ctx.setLineDash([]);

        // 3. Institutional Right-Edge Label Pill
        let hitX = pillMaxRight - 40;
        if (showLabels) {
            const typeTag = isFlipped
                ? lv.originalType === 'resistance'
                    ? 'R→S'
                    : 'S→R'
                : isRes
                ? 'R'
                : 'S';
            const stars =
                lv.strength === 'ultra' ? '★★★' : lv.strength === 'strong' ? '★★' : lv.strength === 'moderate' ? '★' : '';
            const tfTag = lv.mtfAligned && lv.mtfTimeframes && lv.mtfTimeframes.length > 1
                ? ` · ${lv.mtfTimeframes.join('+')}`
                : lv.timeframe
                ? ` · ${lv.timeframe}`
                : '';
            const wallTag =
                lv.restingWallUsd && lv.restingWallUsd >= 10000
                    ? ` · $${lv.restingWallUsd >= 1000000 ? `${(lv.restingWallUsd / 1000000).toFixed(1)}M` : `${Math.round(lv.restingWallUsd / 1000)}K`}`
                    : '';
            const scoreTag = lv.confluenceScore ? ` · ${lv.confluenceScore}%` : '';

            const labelText = `${typeTag}${stars ? ' ' + stars : ''} ×${lv.touchCount}${tfTag}${wallTag}${scoreTag}  ${formatPrice(lv.price)}`;
            const textWidth = ctx.measureText(labelText).width;
            const pillW = textWidth + 14;
            const pillH = 18;
            const pillX = Math.max(startX + 6, pillMaxRight - pillW);
            const pillY = Math.max(4, Math.min(cssH - pillH - 4, yMid - pillH / 2));

            hitX = pillX + pillW / 2;

            ctx.fillStyle = isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)';
            ctx.strokeStyle = `rgba(${rgb}, ${isHovered ? 0.95 : 0.6})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY, pillW, pillH, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = `rgb(${rgb})`;
            ctx.fillText(labelText, pillX + 7, pillY + pillH / 2 + 0.5);
        }

        targets.push({
            level: lv,
            key,
            x: hitX,
            y: yMid,
            bandTopY: Math.min(bandTopY, yMid - 8),
            bandBottomY: Math.max(bandBottomY, yMid + 8),
            paneW: cssW,
            paneH: cssH,
        });
    }

    ctx.restore();
    return targets;
};
