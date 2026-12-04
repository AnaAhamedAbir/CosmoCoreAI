import type { ISeriesApi, ITimeScaleApi } from 'lightweight-charts';
import type { TpoNakedPoc, TpoProfileRow, TpoSessionProfile } from '@/hooks/useTpoProfile';
import type { TpoVisualStyle } from '@/hooks/useAdvancedMetricsSettings';

export interface VisibleTpoRowHit extends TpoProfileRow {
    y: number;
    x1: number;
    x2: number;
    sessionLabel?: string;
}

export interface TpoDrawOptions {
    ctx: CanvasRenderingContext2D;
    series: ISeriesApi<'Candlestick'>;
    timeScale: ITimeScaleApi<any>;
    cssH: number;
    leftOff: number;
    timeWidth: number;
    dark: boolean;
    visualStyle: TpoVisualStyle;
    showValueArea: boolean;
    showIB: boolean;
    showSinglePrints: boolean;
    hoveredKey: string | null;
    fmtPx: (px: number) => string;
}

function drawTpoCluster(
    opts: TpoDrawOptions,
    rawRows: TpoProfileRow[],
    bandXStart: number,
    maxBarW: number,
    pocPrice: number,
    vahPrice: number,
    valPrice: number,
    ibhPrice: number,
    iblPrice: number,
    extendPocToRightEdge: boolean,
    sessionLabel?: string
): VisibleTpoRowHit[] {
    const {
        ctx,
        series,
        cssH,
        leftOff,
        timeWidth,
        dark,
        visualStyle,
        showValueArea,
        showIB,
        showSinglePrints,
        hoveredKey,
        fmtPx,
    } = opts;

    const bandXEnd = bandXStart + maxBarW;
    const visibleRows: Array<TpoProfileRow & { y: number }> = [];
    let maxCount = 0;
    let localPocPrice = 0;
    let localPocCount = -1;

    for (let i = 0; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (!row || !Number.isFinite(row.price) || row.count <= 0) continue;
        const y = series.priceToCoordinate(row.price);
        if (y === null || y < -18 || y > cssH + 18) continue;
        visibleRows.push({ ...row, y: Number(y) });
        if (row.count > maxCount) maxCount = row.count;
        if (row.count > localPocCount) {
            localPocCount = row.count;
            localPocPrice = row.price;
        }
    }

    if (visibleRows.length === 0 || maxCount <= 0) return [];

    visibleRows.sort((a, b) => a.y - b.y);

    const gaps: number[] = [];
    for (let i = 1; i < visibleRows.length; i++) {
        const g = Math.abs(visibleRows[i].y - visibleRows[i - 1].y);
        if (g > 0.5) gaps.push(g);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 10;
    const barH = Math.max(3, Math.min(18, medianGap * 0.84));

    const effPoc = pocPrice > 0 ? pocPrice : localPocPrice;
    const pocYRaw = effPoc > 0 ? series.priceToCoordinate(effPoc) : null;

    // 1. 70% Value Area Band (VAH / VAL)
    if (showValueArea && vahPrice > 0 && valPrice > 0 && vahPrice >= valPrice) {
        const vahY = series.priceToCoordinate(vahPrice);
        const valY = series.priceToCoordinate(valPrice);
        if (vahY !== null && valY !== null) {
            const topY = Math.min(vahY, valY);
            const bandH = Math.max(2, Math.abs(valY - vahY));
            ctx.fillStyle = dark ? 'rgba(99, 102, 241, 0.08)' : 'rgba(79, 70, 229, 0.06)';
            ctx.fillRect(bandXStart, topY, maxBarW, bandH);

            const rayEnd = Math.min(leftOff + timeWidth - 4, bandXEnd + (extendPocToRightEdge ? 46 : 16));
            ctx.strokeStyle = dark ? 'rgba(129, 140, 248, 0.55)' : 'rgba(79, 70, 229, 0.5)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(bandXStart, vahY);
            ctx.lineTo(rayEnd, vahY);
            ctx.moveTo(bandXStart, valY);
            ctx.lineTo(rayEnd, valY);
            ctx.stroke();
            ctx.setLineDash([]);

            if (extendPocToRightEdge || maxBarW >= 72) {
                const labelX = Math.min(leftOff + timeWidth - 26, bandXEnd + 4);
                ctx.font = 'bold 8.5px monospace';
                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                ctx.fillStyle = dark ? '#a5b4fc' : '#4338ca';
                const vahOff = pocYRaw !== null && Math.abs(vahY - pocYRaw) < 14 ? -12 : 0;
                const valOff = pocYRaw !== null && Math.abs(valY - pocYRaw) < 14 ? 12 : 0;
                ctx.fillText('VAH', labelX, vahY + vahOff);
                ctx.fillText('VAL', labelX, valY + valOff);
            }
        }
    }

    // 2. Initial Balance (IB) vertical bracket
    if (showIB && ibhPrice > 0 && iblPrice > 0 && ibhPrice >= iblPrice) {
        const ibhY = series.priceToCoordinate(ibhPrice);
        const iblY = series.priceToCoordinate(iblPrice);
        if (ibhY !== null && iblY !== null) {
            const ibX = Math.max(leftOff + 2, bandXStart - 4);
            ctx.strokeStyle = dark ? 'rgba(192, 132, 252, 0.78)' : 'rgba(147, 51, 234, 0.72)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(ibX, ibhY);
            ctx.lineTo(ibX, iblY);
            ctx.moveTo(ibX, ibhY);
            ctx.lineTo(ibX + 4, ibhY);
            ctx.moveTo(ibX, iblY);
            ctx.lineTo(ibX + 4, iblY);
            ctx.stroke();
        }
    }

    // 3. TPO Bars or Period Letters
    const hitRows: VisibleTpoRowHit[] = [];
    const renderLetters = visualStyle === 'letters' && barH >= 10 && maxBarW >= 48;

    for (let i = 0; i < visibleRows.length; i++) {
        const row = visibleRows[i];
        const yTop = Math.floor(row.y - barH / 2);
        const w = Math.max(4, (row.count / maxCount) * maxBarW);
        const isPoc = row.price === effPoc || Boolean(row.is_poc);
        const inVa =
            Boolean(row.in_value_area) ||
            (vahPrice > 0 && valPrice > 0 && row.price >= valPrice && row.price <= vahPrice);
        const isSinglePrint = showSinglePrints && Boolean(row.is_single_print);
        const rowKey = `${row.price}:${sessionLabel || ''}`;
        const isHover = hoveredKey !== null && hoveredKey === rowKey;

        if (renderLetters && row.letters) {
            const charW = Math.max(6, Math.min(9, maxBarW / Math.max(1, maxCount)));
            const lettersStr = row.letters.slice(0, Math.max(1, Math.floor(maxBarW / charW)));
            ctx.font = `bold ${Math.min(11, Math.max(8, Math.floor(barH - 1)))}px monospace`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            for (let cIdx = 0; cIdx < lettersStr.length; cIdx++) {
                const ch = lettersStr[cIdx];
                const cx = bandXStart + cIdx * charW;
                if (isPoc) {
                    ctx.fillStyle = dark ? 'rgba(250, 204, 21, 0.25)' : 'rgba(217, 119, 6, 0.22)';
                    ctx.fillRect(cx, yTop, charW - 1, barH);
                    ctx.fillStyle = dark ? '#fde047' : '#92400e';
                } else if (isSinglePrint) {
                    ctx.fillStyle = dark ? 'rgba(34, 211, 238, 0.22)' : 'rgba(6, 182, 212, 0.22)';
                    ctx.fillRect(cx, yTop, charW - 1, barH);
                    ctx.fillStyle = dark ? '#67e8f9' : '#0e7490';
                } else if (ch === 'A' || ch === 'B') {
                    ctx.fillStyle = dark ? '#c084fc' : '#7e22ce';
                } else if (inVa) {
                    ctx.fillStyle = dark ? '#a5b4fc' : '#4338ca';
                } else {
                    ctx.fillStyle = dark ? '#60a5fa' : '#2563eb';
                }
                ctx.fillText(ch, cx + 0.5, row.y + 0.5);
            }
            if (isHover) {
                ctx.strokeStyle = dark ? '#f8fafc' : '#0f172a';
                ctx.lineWidth = 1;
                ctx.strokeRect(bandXStart + 0.5, yTop + 0.5, Math.max(12, lettersStr.length * charW), Math.max(1, barH - 1));
            }
            hitRows.push({
                ...row,
                x1: bandXStart,
                x2: bandXStart + Math.max(16, lettersStr.length * charW),
                sessionLabel,
            });
            continue;
        }

        if (isPoc) {
            ctx.fillStyle = dark ? 'rgba(250, 204, 21, 0.85)' : 'rgba(217, 119, 6, 0.85)';
        } else if (isSinglePrint) {
            ctx.fillStyle = dark ? 'rgba(34, 211, 238, 0.55)' : 'rgba(6, 182, 212, 0.55)';
        } else if (inVa) {
            ctx.fillStyle = dark
                ? isHover
                    ? 'rgba(129, 140, 248, 0.9)'
                    : 'rgba(99, 102, 241, 0.65)'
                : isHover
                  ? 'rgba(79, 70, 229, 0.85)'
                  : 'rgba(79, 70, 229, 0.55)';
        } else {
            ctx.fillStyle = dark
                ? isHover
                    ? 'rgba(96, 165, 250, 0.78)'
                    : 'rgba(59, 130, 246, 0.38)'
                : isHover
                  ? 'rgba(37, 99, 235, 0.72)'
                  : 'rgba(59, 130, 246, 0.34)';
        }

        ctx.fillRect(bandXStart, yTop, w, barH);

        if (isHover || isPoc || isSinglePrint) {
            ctx.strokeStyle = isHover
                ? dark
                    ? '#f8fafc'
                    : '#0f172a'
                : isPoc
                  ? dark
                      ? '#fde047'
                      : '#b45309'
                  : dark
                    ? '#22d3ee'
                    : '#0891b2';
            ctx.lineWidth = isHover || isPoc ? 1.25 : 1;
            ctx.strokeRect(bandXStart + 0.5, yTop + 0.5, Math.max(1, w - 1), Math.max(1, barH - 1));
        }

        if (barH >= 10 && w >= 22) {
            ctx.font = 'bold 9px monospace';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillStyle = isPoc
                ? '#0f172a'
                : dark
                  ? 'rgba(248, 250, 252, 0.92)'
                  : 'rgba(15, 23, 42, 0.9)';
            const innerText =
                barH >= 12 && w >= 52 && row.letters
                    ? row.letters.slice(0, Math.max(1, Math.floor((w - 8) / 6)))
                    : String(row.count);
            ctx.fillText(innerText, bandXStart + 4, row.y + 0.5);
        }

        hitRows.push({ ...row, x1: bandXStart, x2: bandXStart + w, sessionLabel });
    }

    // 4. Session Top Header Tag (in Split Mode)
    if (sessionLabel && visibleRows.length > 0) {
        const topY = Math.max(14, visibleRows[0].y - 14);
        ctx.font = 'bold 9px monospace';
        const tw = ctx.measureText(sessionLabel).width;
        ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(241, 245, 249, 0.92)';
        ctx.fillRect(bandXStart, topY - 7, tw + 8, 13);
        ctx.strokeStyle = dark ? 'rgba(99, 102, 241, 0.45)' : 'rgba(79, 70, 229, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bandXStart + 0.5, topY - 6.5, tw + 7, 12);
        ctx.fillStyle = dark ? '#c7d2fe' : '#312e81';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(sessionLabel, bandXStart + 4, topY);
    }

    // 5. POC Ray & Badge
    if (effPoc > 0 && pocYRaw !== null) {
        const rayEndX = extendPocToRightEdge ? leftOff + timeWidth : bandXEnd + 4;
        ctx.strokeStyle = dark ? 'rgba(250, 204, 21, 0.65)' : 'rgba(217, 119, 6, 0.75)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(bandXStart, pocYRaw);
        ctx.lineTo(rayEndX, pocYRaw);
        ctx.stroke();
        ctx.setLineDash([]);

        if (extendPocToRightEdge) {
            const pocLabel = `TPO POC ${fmtPx(effPoc)}`;
            ctx.font = 'bold 9.5px monospace';
            const tw = ctx.measureText(pocLabel).width;
            const badgeW = tw + 10;
            const badgeH = 16;
            const badgeX = Math.min(leftOff + timeWidth - badgeW - 8, bandXEnd + 6);
            const badgeY = Math.max(badgeH / 2 + 2, Math.min(cssH - badgeH / 2 - 2, pocYRaw));

            ctx.fillStyle = dark ? 'rgba(113, 63, 18, 0.92)' : 'rgba(254, 243, 199, 0.96)';
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(badgeX, badgeY - badgeH / 2, badgeW, badgeH, 4);
            } else {
                ctx.rect(badgeX, badgeY - badgeH / 2, badgeW, badgeH);
            }
            ctx.fill();
            ctx.strokeStyle = dark ? 'rgba(250, 204, 21, 0.85)' : 'rgba(217, 119, 6, 0.9)';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = dark ? '#fef08a' : '#78350f';
            ctx.fillText(pocLabel, badgeX + 5, badgeY + 0.5);
        }
    }

    return hitRows;
}

export function drawCompositeTpo(
    opts: TpoDrawOptions,
    rows: TpoProfileRow[],
    bandXStart: number,
    maxBarW: number,
    pocPrice: number,
    vahPrice: number,
    valPrice: number,
    ibhPrice: number,
    iblPrice: number
): VisibleTpoRowHit[] {
    return drawTpoCluster(
        opts,
        rows,
        bandXStart,
        maxBarW,
        pocPrice,
        vahPrice,
        valPrice,
        ibhPrice,
        iblPrice,
        true
    );
}

export function drawSplitSessionsTpo(
    opts: TpoDrawOptions,
    sessions: TpoSessionProfile[],
    fallbackBandXStart: number,
    fallbackMaxBarW: number
): VisibleTpoRowHit[] {
    const { timeScale, leftOff, timeWidth } = opts;
    const allHits: VisibleTpoRowHit[] = [];
    let visibleRange: { from: any; to: any } | null = null;
    try {
        visibleRange = timeScale.getVisibleRange();
    } catch {}
    const visFrom = visibleRange ? Number(visibleRange.from) : null;
    const visTo = visibleRange ? Number(visibleRange.to) : null;

    for (let i = 0; i < sessions.length; i++) {
        const s = sessions[i];
        if (!s || !s.tpo || s.tpo.length === 0) continue;

        const x1Raw = timeScale.timeToCoordinate(s.start_time as any);
        const x2Raw = timeScale.timeToCoordinate(s.end_time as any);

        let xStart: number;
        let colMaxW: number;
        if (x1Raw !== null && x2Raw !== null) {
            xStart = Math.max(leftOff + 2, Number(x1Raw));
            const spanPx = Math.max(48, Number(x2Raw) - xStart);
            colMaxW = Math.min(130, Math.max(44, spanPx * 0.72));
        } else if (x1Raw !== null) {
            // Session started inside viewport and extends past the right edge
            xStart = Math.max(leftOff + 2, Number(x1Raw));
            const spanPx = Math.max(48, leftOff + timeWidth - xStart);
            colMaxW = Math.min(130, Math.max(44, spanPx * 0.72));
        } else if (x2Raw !== null && Number(x2Raw) > leftOff) {
            // Session starts off-screen left and ends inside viewport
            xStart = leftOff + 4;
            colMaxW = Math.min(120, Math.max(48, (Number(x2Raw) - xStart) * 0.7));
        } else if (
            visFrom !== null &&
            visTo !== null &&
            Number.isFinite(visFrom) &&
            Number.isFinite(visTo) &&
            s.start_time <= visTo &&
            s.end_time >= visFrom
        ) {
            // User zoomed inside a single session whose start and end are both off-screen
            xStart = leftOff + 4;
            colMaxW = Math.min(130, Math.max(64, timeWidth * 0.22));
        } else if (s.is_current && visFrom === null) {
            xStart = fallbackBandXStart;
            colMaxW = Math.min(140, fallbackMaxBarW);
        } else {
            continue;
        }

        if (xStart > leftOff + timeWidth - 16) continue;

        const hits = drawTpoCluster(
            opts,
            s.tpo,
            xStart,
            colMaxW,
            s.poc_price,
            s.vah_price,
            s.val_price,
            s.ibh_price || 0,
            s.ibl_price || 0,
            Boolean(s.is_current),
            `${s.label} · ${s.shape.split('-')[0]}`
        );
        for (let k = 0; k < hits.length; k++) {
            allHits.push(hits[k]);
        }
    }

    return allHits;
}

export function drawNakedPocRays(
    opts: TpoDrawOptions,
    nakedPocs: TpoNakedPoc[]
): void {
    if (!nakedPocs || nakedPocs.length === 0) return;
    const { ctx, series, timeScale, cssH, leftOff, timeWidth, dark, fmtPx } = opts;
    let visibleRange: { from: any; to: any } | null = null;
    try {
        visibleRange = timeScale.getVisibleRange();
    } catch {}
    const visTo = visibleRange ? Number(visibleRange.to) : null;

    for (let i = 0; i < nakedPocs.length; i++) {
        const np = nakedPocs[i];
        if (!np || !Number.isFinite(np.price) || np.price <= 0) continue;
        const originTime = np.start_time || np.session_time;
        if (visTo !== null && Number.isFinite(visTo) && originTime > visTo) continue;

        const y = series.priceToCoordinate(np.price);
        if (y === null || y < 8 || y > cssH - 8) continue;

        const xOrig = originTime ? timeScale.timeToCoordinate(originTime as any) : null;
        const xStart = xOrig !== null ? Math.max(leftOff + 4, Number(xOrig)) : leftOff + 8;
        const xEnd = leftOff + timeWidth;
        if (xStart >= xEnd - 24) continue;

        ctx.strokeStyle = dark ? 'rgba(232, 121, 249, 0.72)' : 'rgba(162, 28, 175, 0.72)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(xStart, y);
        ctx.lineTo(xEnd, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const lbl = `nPOC (${np.session_label}) ${fmtPx(np.price)}`;
        ctx.font = 'bold 9px monospace';
        const tw = ctx.measureText(lbl).width;
        const bw = tw + 10;
        const bh = 15;
        const bx = Math.max(leftOff + 6, xEnd - bw - 8);
        const by = Math.max(bh / 2 + 2, Math.min(cssH - bh / 2 - 2, y));

        ctx.fillStyle = dark ? 'rgba(88, 28, 135, 0.88)' : 'rgba(250, 232, 255, 0.95)';
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(bx, by - bh / 2, bw, bh, 4);
        } else {
            ctx.rect(bx, by - bh / 2, bw, bh);
        }
        ctx.fill();
        ctx.strokeStyle = dark ? 'rgba(232, 121, 249, 0.8)' : 'rgba(162, 28, 175, 0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = dark ? '#f5d0fe' : '#701a75';
        ctx.fillText(lbl, bx + 5, by + 0.5);
    }
}
