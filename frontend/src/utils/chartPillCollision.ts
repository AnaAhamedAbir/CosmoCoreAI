/**
 * Shared Live Chart Pill Collision Engine (60fps Zero-React-Render)
 * =================================================================
 * Coordinates interactive Manual Trade pills (`TradePositionOverlay`: Entry, SL, TP, Limit, Draft)
 * with Canvas Indicator pills (`StopLossClusterRenderer`, `TradingZoneRenderer`, `LiveOrderFlowForceRenderer`).
 *
 * Priority Model:
 *  - Priority 1 (Immutable): Manual Trade interactive pills stay anchored to their price lines so
 *    traders can click [+TP], [+SL], [BE], unlock, or drag SL/TP with zero jitter.
 *  - Priority 2 (Smart 2-Stage Dodge): Indicator pills yield smoothly when overlapping an active trade pill:
 *      Stage 1: Slide cleanly to the LEFT of the blocking trade pill (keeping the exact same price Y).
 *      Stage 2: If horizontal space is tight (narrow/mobile viewport), nudge vertically above or below.
 */

export interface OccupiedTradePillBox {
    key: string;
    kind: 'entry' | 'sl' | 'tp' | 'limit' | 'draft';
    /** Distance in px from the RIGHT edge of the Lightweight Charts central pane (`mediaSize.width`) */
    rightInset: number;
    /** Measured pixel width of the trade pill */
    width: number;
    /** Measured pixel height of the trade pill */
    height: number;
    /** Top Y in chart pane coordinate space */
    y1: number;
    /** Bottom Y in chart pane coordinate space */
    y2: number;
    /** Center Y in chart pane coordinate space */
    centerY: number;
}

export interface PillScreenRect {
    x1: number;
    x2: number;
    y1: number;
    y2: number;
    isTrade?: boolean;
}

export interface ResolveIndicatorPillParams {
    desiredX: number;
    desiredCenterY: number;
    pillW: number;
    pillH: number;
    canvasW: number;
    canvasH: number;
    tradeBoxes?: OccupiedTradePillBox[] | null;
    otherRects?: PillScreenRect[];
    /** 'left' slides left of blocking right-docked trade pills; 'flip' tries opposite side of anchorX first */
    preferredDodge?: 'left' | 'flip';
    /** Candle X coordinate used when preferredDodge === 'flip' */
    anchorX?: number;
    /** Gap when flipping around anchorX (default 14px) */
    flipGap?: number;
    padX?: number;
    padY?: number;
    minX?: number;
    maxX?: number;
    minY?: number;
    maxY?: number;
}

export interface ResolvedIndicatorPillPlacement {
    x: number;
    centerY: number;
    y1: number;
    y2: number;
    dodged: 'none' | 'left' | 'flip' | 'vertical';
    rect: PillScreenRect;
}

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

export function tradeBoxesToScreenRects(
    tradeBoxes: OccupiedTradePillBox[] | null | undefined,
    canvasW: number
): PillScreenRect[] {
    if (!Array.isArray(tradeBoxes) || tradeBoxes.length === 0 || canvasW <= 0) return [];
    const out: PillScreenRect[] = [];
    for (let i = 0; i < tradeBoxes.length; i++) {
        const b = tradeBoxes[i];
        if (!b || !Number.isFinite(b.width) || b.width <= 0) continue;
        const x2 = canvasW - b.rightInset;
        const x1 = x2 - b.width;
        out.push({
            x1,
            x2,
            y1: b.y1,
            y2: b.y2,
            isTrade: true,
        });
    }
    return out;
}

function rectsOverlap(
    ax1: number,
    ax2: number,
    ay1: number,
    ay2: number,
    b: PillScreenRect,
    padX: number,
    padY: number
): boolean {
    return ax1 < b.x2 + padX && ax2 > b.x1 - padX && ay1 < b.y2 + padY && ay2 > b.y1 - padY;
}

function computeOverlapArea(
    ax1: number,
    ax2: number,
    ay1: number,
    ay2: number,
    obstacles: PillScreenRect[],
    padX: number,
    padY: number
): number {
    let total = 0;
    for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        const ox = Math.min(ax2, o.x2 + padX) - Math.max(ax1, o.x1 - padX);
        if (ox <= 0) continue;
        const oy = Math.min(ay2, o.y2 + padY) - Math.max(ay1, o.y1 - padY);
        if (oy <= 0) continue;
        // Weight overlaps with interactive trade pills 4x higher so trade pills stay completely clear
        total += ox * oy * (o.isTrade ? 4 : 1);
    }
    return total;
}

function hasAnyCollision(
    x: number,
    centerY: number,
    pillW: number,
    pillH: number,
    obstacles: PillScreenRect[],
    padX: number,
    padY: number
): boolean {
    const x1 = x;
    const x2 = x + pillW;
    const y1 = centerY - pillH / 2;
    const y2 = centerY + pillH / 2;
    for (let i = 0; i < obstacles.length; i++) {
        if (rectsOverlap(x1, x2, y1, y2, obstacles[i], padX, padY)) {
            return true;
        }
    }
    return false;
}

/**
 * Resolve a collision-free `(x, centerY)` placement for an indicator Canvas pill against active
 * Manual Trade pills (and previously placed indicator pills).
 */
export function resolveIndicatorPillPlacement(
    params: ResolveIndicatorPillParams
): ResolvedIndicatorPillPlacement {
    const {
        desiredX,
        desiredCenterY,
        pillW,
        pillH,
        canvasW,
        canvasH,
        tradeBoxes,
        otherRects,
        preferredDodge = 'left',
        anchorX,
        flipGap = 14,
        padX = 8,
        padY = 4,
        minX = 8,
        maxX = Math.max(8, canvasW - pillW - 8),
        minY = 12,
        maxY = Math.max(12, canvasH - 12),
    } = params;

    const clampedMinCenterY = Math.min(maxY, minY + pillH / 2);
    const clampedMaxCenterY = Math.max(clampedMinCenterY, maxY - pillH / 2);
    const baseX = clamp(Math.round(desiredX), minX, maxX);
    const baseCenterY = clamp(Math.round(desiredCenterY), clampedMinCenterY, clampedMaxCenterY);

    const obstacles: PillScreenRect[] = tradeBoxesToScreenRects(tradeBoxes, canvasW);
    if (Array.isArray(otherRects) && otherRects.length > 0) {
        for (let i = 0; i < otherRects.length; i++) {
            obstacles.push(otherRects[i]);
        }
    }

    const makeResult = (
        x: number,
        centerY: number,
        dodged: 'none' | 'left' | 'flip' | 'vertical'
    ): ResolvedIndicatorPillPlacement => {
        const rx = Math.round(x);
        const rcy = Math.round(centerY);
        const y1 = rcy - pillH / 2;
        const y2 = rcy + pillH / 2;
        return {
            x: rx,
            centerY: rcy,
            y1,
            y2,
            dodged,
            rect: { x1: rx, x2: rx + pillW, y1, y2, isTrade: false },
        };
    };

    if (
        obstacles.length === 0 ||
        !hasAnyCollision(baseX, baseCenterY, pillW, pillH, obstacles, padX, padY)
    ) {
        return makeResult(baseX, baseCenterY, 'none');
    }

    // Stage 1A (Flip mode for candle-anchored badges like LiveOrderFlowForce)
    if (preferredDodge === 'flip' && anchorX !== undefined && Number.isFinite(anchorX)) {
        const isCurrentlyRight = baseX >= anchorX;
        const flippedX = isCurrentlyRight
            ? Math.round(anchorX - pillW - flipGap)
            : Math.round(anchorX + flipGap);
        if (
            flippedX >= minX &&
            flippedX <= maxX &&
            !hasAnyCollision(flippedX, baseCenterY, pillW, pillH, obstacles, padX, padY)
        ) {
            return makeResult(flippedX, baseCenterY, 'flip');
        }
    }

    // Stage 1B (Smart Slide-Left at the EXACT same price Y — ideal for Est. SL & Trading Zone pills!)
    let slideX = baseX;
    for (let hop = 0; hop < 4; hop++) {
        let blockingLeft = Infinity;
        const y1 = baseCenterY - pillH / 2;
        const y2 = baseCenterY + pillH / 2;
        for (let i = 0; i < obstacles.length; i++) {
            const o = obstacles[i];
            if (rectsOverlap(slideX, slideX + pillW, y1, y2, o, padX, padY)) {
                if (o.x1 < blockingLeft) blockingLeft = o.x1;
            }
        }
        if (!Number.isFinite(blockingLeft)) break;
        const nextX = Math.floor(blockingLeft - pillW - padX - 2);
        if (nextX < minX) break;
        if (!hasAnyCollision(nextX, baseCenterY, pillW, pillH, obstacles, padX, padY)) {
            return makeResult(nextX, baseCenterY, 'left');
        }
        slideX = nextX;
    }

    // Stage 2 (Smart Vertical Nudge around blocking trade pills — mobile / tight horizontal viewports)
    const candidateXs: number[] = [baseX];
    if (preferredDodge === 'flip' && anchorX !== undefined && Number.isFinite(anchorX)) {
        const isCurrentlyRight = baseX >= anchorX;
        const flippedX = clamp(
            Math.round(isCurrentlyRight ? anchorX - pillW - flipGap : anchorX + flipGap),
            minX,
            maxX
        );
        if (flippedX !== baseX) candidateXs.push(flippedX);
    }

    const step = Math.max(22, Math.ceil(pillH + padY + 3));
    const candidateYs: number[] = [];
    // Include exact clearance just above/below directly colliding obstacles first for tightest visual fidelity
    for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (baseX < o.x2 + padX && baseX + pillW > o.x1 - padX) {
            const aboveY = Math.round(o.y1 - pillH / 2 - padY - 2);
            const belowY = Math.round(o.y2 + pillH / 2 + padY + 2);
            if (aboveY >= clampedMinCenterY && aboveY <= clampedMaxCenterY) candidateYs.push(aboveY);
            if (belowY >= clampedMinCenterY && belowY <= clampedMaxCenterY) candidateYs.push(belowY);
        }
    }
    for (let k = 1; k <= 5; k++) {
        const up = baseCenterY - k * step;
        const dn = baseCenterY + k * step;
        if (up >= clampedMinCenterY) candidateYs.push(up);
        if (dn <= clampedMaxCenterY) candidateYs.push(dn);
    }

    // Sort vertical candidates by closest distance to the true price Y
    candidateYs.sort((a, b) => Math.abs(a - baseCenterY) - Math.abs(b - baseCenterY));

    for (let xi = 0; xi < candidateXs.length; xi++) {
        const cx = candidateXs[xi];
        for (let yi = 0; yi < candidateYs.length; yi++) {
            const cy = candidateYs[yi];
            if (!hasAnyCollision(cx, cy, pillW, pillH, obstacles, padX, padY)) {
                return makeResult(cx, cy, 'vertical');
            }
        }
    }

    // Last-resort fallback: pick candidate with minimum weighted overlap area (never hides or crashes)
    let bestX = baseX;
    let bestY = baseCenterY;
    let bestScore = computeOverlapArea(
        baseX,
        baseX + pillW,
        baseCenterY - pillH / 2,
        baseCenterY + pillH / 2,
        obstacles,
        padX,
        padY
    );
    for (let xi = 0; xi < candidateXs.length; xi++) {
        const cx = candidateXs[xi];
        for (let yi = 0; yi < candidateYs.length; yi++) {
            const cy = candidateYs[yi];
            const area = computeOverlapArea(
                cx,
                cx + pillW,
                cy - pillH / 2,
                cy + pillH / 2,
                obstacles,
                padX,
                padY
            );
            const score = area + Math.abs(cy - baseCenterY) * 2;
            if (score < bestScore) {
                bestScore = score;
                bestX = cx;
                bestY = cy;
            }
        }
    }

    return makeResult(bestX, bestY, bestY !== baseCenterY ? 'vertical' : 'none');
}
