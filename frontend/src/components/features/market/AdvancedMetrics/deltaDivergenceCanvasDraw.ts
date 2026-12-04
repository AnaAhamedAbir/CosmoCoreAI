import type { ISeriesApi, ITimeScaleApi } from 'lightweight-charts';
import type { DeltaDivergenceRow } from '@/hooks/useDeltaDivergence';

export interface DivergenceHitTarget {
    row: DeltaDivergenceRow;
    key: string;
    x: number;
    y: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

export interface DivergenceDrawOptions {
    ctx: CanvasRenderingContext2D;
    series: ISeriesApi<'Candlestick'>;
    timeScale: ITimeScaleApi<any>;
    cssH: number;
    leftOff: number;
    timeWidth: number;
    dark: boolean;
    showTrendlines: boolean;
    hoveredKey: string | null;
}

export function drawDeltaDivergences(
    opts: DivergenceDrawOptions,
    rows: DeltaDivergenceRow[]
): DivergenceHitTarget[] {
    const { ctx, series, timeScale, cssH, leftOff, timeWidth, dark, showTrendlines, hoveredKey } = opts;
    if (!rows || rows.length === 0) return [];

    let visFrom: number | null = null;
    let visTo: number | null = null;
    try {
        const vr = timeScale.getVisibleRange();
        if (vr) {
            visFrom = Number(vr.from);
            visTo = Number(vr.to);
        }
    } catch {}

    const targets: DivergenceHitTarget[] = [];
    const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !Number.isFinite(r.price) || r.price <= 0) continue;

        const xRaw = timeScale.timeToCoordinate(r.time as any);
        const yRaw = series.priceToCoordinate(r.price);

        const isBull = r.type === 'bullish';
        const isHidden = String(r.kind || '').startsWith('hidden');
        const isCandle = String(r.kind || '').startsWith('candle');

        const strokeMain = isBull
            ? dark
                ? isHidden
                    ? '#38bdf8'
                    : '#10b981'
                : isHidden
                  ? '#0284c7'
                  : '#059669'
            : dark
              ? isHidden
                  ? '#f59e0b'
                  : '#f43f5e'
              : isHidden
                ? '#d97706'
                : '#e11d48';

        const fillBadge = isBull
            ? dark
                ? 'rgba(6, 78, 59, 0.92)'
                : 'rgba(209, 250, 229, 0.96)'
            : dark
              ? 'rgba(136, 19, 55, 0.92)'
              : 'rgba(255, 228, 230, 0.96)';

        // 1. Draw Pivot1 -> Pivot2 Trendline when swing divergence
        if (
            showTrendlines &&
            r.pivot1_time &&
            r.pivot1_price &&
            r.pivot2_time &&
            r.pivot2_price &&
            yRaw !== null
        ) {
            const p1y = series.priceToCoordinate(r.pivot1_price);
            if (p1y !== null) {
                const p1xRaw = timeScale.timeToCoordinate(r.pivot1_time as any);
                const p2xRaw = xRaw;
                const p1InRange =
                    visFrom === null ||
                    visTo === null ||
                    (r.pivot1_time <= visTo && r.pivot2_time >= visFrom);

                if (p1InRange && (p1xRaw !== null || p2xRaw !== null)) {
                    const tSpan = Math.max(1, r.pivot2_time - r.pivot1_time);
                    let x1Line: number;
                    let y1Line: number = Number(p1y);
                    if (p1xRaw !== null) {
                        x1Line = Number(p1xRaw);
                    } else if (visFrom !== null && r.pivot1_time < visFrom) {
                        const frac = Math.max(0, Math.min(1, (visFrom - r.pivot1_time) / tSpan));
                        const interpPx = r.pivot1_price + (r.pivot2_price - r.pivot1_price) * frac;
                        const interpY = series.priceToCoordinate(interpPx);
                        x1Line = leftOff + 4;
                        if (interpY !== null) y1Line = Number(interpY);
                    } else {
                        x1Line = leftOff + timeWidth - 4;
                    }

                    let x2Line: number;
                    let y2Line: number = Number(yRaw);
                    if (p2xRaw !== null) {
                        x2Line = Number(p2xRaw);
                    } else if (visTo !== null && r.pivot2_time > visTo) {
                        const frac = Math.max(0, Math.min(1, (visTo - r.pivot1_time) / tSpan));
                        const interpPx = r.pivot1_price + (r.pivot2_price - r.pivot1_price) * frac;
                        const interpY = series.priceToCoordinate(interpPx);
                        x2Line = leftOff + timeWidth - 4;
                        if (interpY !== null) y2Line = Number(interpY);
                    } else {
                        x2Line = leftOff + 4;
                    }

                    ctx.save();
                    ctx.strokeStyle = strokeMain;
                    ctx.lineWidth = isHidden ? 1.25 : 1.75;
                    ctx.setLineDash(isHidden ? [3, 3] : [6, 3]);
                    ctx.beginPath();
                    ctx.moveTo(x1Line, y1Line);
                    ctx.lineTo(x2Line, y2Line);
                    ctx.stroke();
                    ctx.setLineDash([]);

                    if (p1xRaw !== null) {
                        ctx.fillStyle = strokeMain;
                        ctx.beginPath();
                        ctx.arc(x1Line, y1Line, 3, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.restore();
                }
            }
        }

        if (xRaw === null || yRaw === null) continue;
        const x = Number(xRaw);
        const y = Number(yRaw);
        if (x < leftOff - 16 || x > leftOff + timeWidth + 16 || y < -24 || y > cssH + 24) {
            continue;
        }

        const key = `${r.time}:${r.type}`;
        const isHover = hoveredKey === key;

        // 2. Directional Chevron / Marker
        const dir = isBull ? 1 : -1; // bull below low (+y), bear above high (-y)
        const anchorY = Math.max(20, Math.min(cssH - 20, y + dir * 12));

        ctx.save();
        ctx.fillStyle = strokeMain;
        ctx.strokeStyle = dark ? '#020617' : '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        if (isCandle) {
            // Diamond marker for per-candle absorption/exhaustion
            const rad = isHover ? 6 : 5;
            ctx.moveTo(x, anchorY - rad);
            ctx.lineTo(x + rad, anchorY);
            ctx.lineTo(x, anchorY + rad);
            ctx.lineTo(x - rad, anchorY);
            ctx.closePath();
        } else {
            // Sharp directional triangle arrow
            const w = isHover ? 6.5 : 5.5;
            const h = isHover ? 8 : 7;
            if (isBull) {
                ctx.moveTo(x, anchorY - h * 0.6);
                ctx.lineTo(x + w, anchorY + h * 0.5);
                ctx.lineTo(x - w, anchorY + h * 0.5);
            } else {
                ctx.moveTo(x, anchorY + h * 0.6);
                ctx.lineTo(x + w, anchorY - h * 0.5);
                ctx.lineTo(x - w, anchorY - h * 0.5);
            }
            ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();

        // 3. Compact Label Pill
        const label = r.label || (isBull ? 'BULL DIV' : 'BEAR DIV');
        const strengthTxt = r.strength ? ` ${r.strength}%` : '';
        const pillText = isHover ? `${label}${strengthTxt}` : label;
        ctx.font = 'bold 8.5px monospace';
        const tw = ctx.measureText(pillText).width;
        const bw = tw + 8;
        const bh = 14;
        const bx = Math.max(leftOff + 4, Math.min(leftOff + timeWidth - bw - 4, x - bw / 2));
        let by = isBull
            ? Math.min(cssH - bh - 4, anchorY + 9)
            : Math.max(4, anchorY - bh - 9);

        // Nudge vertically if overlapping a previously placed signal badge
        for (let attempt = 0; attempt < 3; attempt++) {
            const overlaps = placedBoxes.some(
                (b) => bx < b.x2 + 2 && bx + bw + 2 > b.x1 && by < b.y2 + 2 && by + bh + 2 > b.y1
            );
            if (!overlaps) break;
            by = isBull
                ? Math.min(cssH - bh - 4, by + bh + 3)
                : Math.max(4, by - bh - 3);
        }
        placedBoxes.push({ x1: bx, y1: by, x2: bx + bw, y2: by + bh });

        ctx.fillStyle = fillBadge;
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(bx, by, bw, bh, 3.5);
        } else {
            ctx.rect(bx, by, bw, bh);
        }
        ctx.fill();
        ctx.strokeStyle = isHover ? (dark ? '#f8fafc' : '#0f172a') : strokeMain;
        ctx.lineWidth = isHover ? 1.5 : 1;
        ctx.stroke();

        ctx.fillStyle = strokeMain;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, bx + bw / 2, by + bh / 2 + 0.5);
        ctx.restore();

        targets.push({
            row: r,
            key,
            x,
            y: anchorY,
            x1: Math.min(bx, x - 8),
            y1: Math.min(by, anchorY - 8),
            x2: Math.max(bx + bw, x + 8),
            y2: Math.max(by + bh, anchorY + 8),
        });
    }

    return targets;
}
