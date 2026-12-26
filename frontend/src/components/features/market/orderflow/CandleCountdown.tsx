import React, { useEffect, useState } from 'react';
import type {
    CandlestickData,
    IPrimitivePaneRenderer,
    IPrimitivePaneView,
    ISeriesPrimitive,
    PrimitivePaneViewZOrder,
    SeriesAttachedParameter,
    Time,
} from 'lightweight-charts';
import { getNextCandleCloseMs, intervalToMs } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface FormattedCountdown {
    text: string;
    remainingSec: number;
    urgent: boolean;
}

/**
 * Formats remaining time until candle close in clean TradingView / Binance Price-Axis style:
 * - >= 24h (e.g. 1w, 1M): "6d 23h" (compact so it fits the right Price Axis cleanly)
 * - >= 1h  (e.g. 4h, 1d): "03:45:12"
 * - <  1h  (e.g. 1m..30m): "00:27"
 * Uses Math.ceil(remainingMs / 1000) clamped to [0, maxSec] so the timer never stalls on 00:00
 * for an entire second or overshoots the timeframe on minor clock skew.
 */
export function formatOrderFlowCountdown(
    candleStartSecOrMs: number | null | undefined,
    interval: string,
    nowMs: number = Date.now()
): FormattedCountdown {
    const stepMs = Math.max(1000, intervalToMs(interval));
    const nextCloseMs = getNextCandleCloseMs(candleStartSecOrMs, interval, nowMs);
    const rawRemainingMs = Math.max(0, nextCloseMs - nowMs);
    const isMonthly = String(interval || '').trim().endsWith('M');
    const clampedRemainingMs = isMonthly ? rawRemainingMs : Math.min(rawRemainingMs, stepMs);

    const totalSec = Math.max(0, Math.ceil(clampedRemainingMs / 1000));
    const urgentThresholdSec = stepMs < 60_000 ? 2 : 5;
    const urgent = totalSec > 0 && totalSec <= urgentThresholdSec;

    const pad = (n: number) => String(n).padStart(2, '0');

    if (totalSec >= 86400) {
        const d = Math.floor(totalSec / 86400);
        const h = Math.floor((totalSec % 86400) / 3600);
        return { text: `${d}d ${pad(h)}h`, remainingSec: totalSec, urgent: false };
    }

    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;

    if (h > 0) {
        return { text: `${pad(h)}:${pad(m)}:${pad(s)}`, remainingSec: totalSec, urgent };
    }
    return { text: `${pad(m)}:${pad(s)}`, remainingSec: totalSec, urgent };
}

/**
 * Simulates Lightweight Charts v5's exact `_private__fixLabelOverlap` layout for all visible
 * price lines (Last, BID, ASK, MARK, LIQ, Open Orders, etc.) in their true creation order.
 * Returns the final drawn Y-center coordinates on the right Price Axis so the countdown badge
 * never overlaps any stacked price tag.
 */
function simulateAlignedPriceAxisCoords(
    rawCoordsInOrder: number[],
    labelHeight: number,
    scaleHeight: number,
    centerCoord: number
): number[] {
    if (rawCoordsInOrder.length === 0) return [];

    interface SimulatedView {
        coord: number;
        fixed: number;
    }

    const views: SimulatedView[] = rawCoordsInOrder.map((c) => ({ coord: c, fixed: c }));
    const center = Number.isFinite(centerCoord) ? centerCoord : views[0].coord;
    const halfHeight = Math.floor(labelHeight / 2);

    // Clamp edge labels identically to Lightweight Charts
    if (scaleHeight > 0) {
        for (const v of views) {
            if (v.coord > -halfHeight && v.coord < halfHeight) {
                v.fixed = halfHeight;
            } else if (v.coord > scaleHeight - halfHeight && v.coord < scaleHeight + halfHeight) {
                v.fixed = scaleHeight - halfHeight;
            }
        }
    }

    const top = views.filter((v) => v.coord <= center).sort((a, b) => b.coord - a.coord);
    const bottom = views.filter((v) => v.coord > center);
    if (top.length > 0 && bottom.length > 0) {
        bottom.push(top[0]);
    }
    bottom.sort((a, b) => a.coord - b.coord);

    const resolveGroup = (group: SimulatedView[], direction: 1 | -1) => {
        if (group.length < 2) return;
        let currentGroupStart = 0;
        let spaceBeforeCurrentGroup =
            direction === 1
                ? scaleHeight / 2 - (group[0].fixed - labelHeight / 2)
                : group[0].fixed - labelHeight / 2 - scaleHeight / 2;
        spaceBeforeCurrentGroup = Math.max(0, spaceBeforeCurrentGroup);

        for (let i = 1; i < group.length; i++) {
            const view = group[i];
            const prev = group[i - 1];
            const overlap =
                direction === 1
                    ? view.fixed > prev.fixed - labelHeight
                    : view.fixed < prev.fixed + labelHeight;

            if (overlap) {
                const nextFixed = prev.fixed - labelHeight * direction;
                view.fixed = nextFixed;
                if (scaleHeight > 0) {
                    const edgePoint = nextFixed - (direction * labelHeight) / 2;
                    const outOfViewport = direction === 1 ? edgePoint < 0 : edgePoint > scaleHeight;
                    if (outOfViewport && spaceBeforeCurrentGroup > 0) {
                        const desiredShift = direction === 1 ? -1 - edgePoint : edgePoint - scaleHeight;
                        const possibleShift = Math.min(desiredShift, spaceBeforeCurrentGroup);
                        for (let k = currentGroupStart; k < group.length; k++) {
                            group[k].fixed += direction * possibleShift;
                        }
                        spaceBeforeCurrentGroup -= possibleShift;
                    }
                }
            } else {
                currentGroupStart = i;
                spaceBeforeCurrentGroup =
                    direction === 1
                        ? prev.fixed - labelHeight - view.fixed
                        : view.fixed - (prev.fixed + labelHeight);
            }
        }
    };

    resolveGroup(top, 1);
    resolveGroup(bottom, -1);

    return views.map((v) => v.fixed);
}

function drawRightRoundedPill(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
): void {
    const rad = Math.max(0, Math.min(r, h / 2, w / 2));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x, y + h);
    ctx.closePath();
}

class OrderFlowCountdownAxisPaneRenderer implements IPrimitivePaneRenderer {
    private _primitive: CandleCountdownPriceAxisPrimitive;

    constructor(primitive: CandleCountdownPriceAxisPrimitive) {
        this._primitive = primitive;
    }

    draw(target: any): void {
        if (!this._primitive.cachedVisible) return;
        const text = this._primitive.cachedCountdown.text;
        if (!text) return;

        const coord = this._primitive.cachedCoord;
        const pillHeight = this._primitive.cachedPillHeight;
        const urgent = this._primitive.cachedCountdown.urgent;
        const isSell = this._primitive.cachedSide === 'sell';
        const isCompact = this._primitive.cachedCompact;

        const bgColor = urgent ? '#b45309' : isSell ? '#991b1b' : '#166534';
        const borderColor = urgent
            ? 'rgba(253, 224, 71, 0.55)'
            : isSell
                ? 'rgba(252, 165, 165, 0.28)'
                : 'rgba(134, 239, 172, 0.28)';
        const textColor = urgent ? '#fef3c7' : '#ffffff';

        target.useBitmapCoordinateSpace(
            ({
                context: ctx,
                bitmapSize,
                horizontalPixelRatio,
                verticalPixelRatio,
            }: {
                context: CanvasRenderingContext2D;
                bitmapSize: { width: number; height: number };
                horizontalPixelRatio: number;
                verticalPixelRatio: number;
            }) => {
                if (bitmapSize.width <= 4 || bitmapSize.height <= 4) return;
                const borderPx = Math.max(1, Math.round(horizontalPixelRatio));
                const rightInset = Math.max(1, Math.round(2 * horizontalPixelRatio));
                const x = borderPx;
                const w = Math.max(10, bitmapSize.width - borderPx - rightInset);
                const h = Math.max(10, Math.round(pillHeight * verticalPixelRatio));
                const yMid = Math.round(coord * verticalPixelRatio);
                const yTop = Math.round(yMid - h / 2);
                const radius = Math.round((isCompact ? 2.5 : 3) * horizontalPixelRatio);

                ctx.save();
                drawRightRoundedPill(ctx, x, yTop, w, h, radius);
                ctx.fillStyle = bgColor;
                ctx.fill();

                ctx.lineWidth = Math.max(1, horizontalPixelRatio * 0.75);
                ctx.strokeStyle = borderColor;
                ctx.stroke();
                ctx.restore();
            }
        );

        target.useMediaCoordinateSpace(
            ({
                context: ctx,
                mediaSize,
            }: {
                context: CanvasRenderingContext2D;
                mediaSize: { width: number; height: number };
            }) => {
                const maxTextWidth = Math.max(18, mediaSize.width - (isCompact ? 6 : 10));
                let fontSize = isCompact ? 9.5 : 11.5;
                const minFontSize = isCompact ? 7.5 : 9;
                const fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

                ctx.save();
                ctx.font = `700 ${fontSize}px ${fontFamily}`;
                while (fontSize > minFontSize && ctx.measureText(text).width > maxTextWidth) {
                    fontSize -= 0.5;
                    ctx.font = `700 ${fontSize}px ${fontFamily}`;
                }

                ctx.fillStyle = textColor;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(text, mediaSize.width / 2, coord + 0.5);
                ctx.restore();
            }
        );
    }
}

class OrderFlowCountdownAxisPaneView implements IPrimitivePaneView {
    private _renderer: OrderFlowCountdownAxisPaneRenderer;

    constructor(primitive: CandleCountdownPriceAxisPrimitive) {
        this._renderer = new OrderFlowCountdownAxisPaneRenderer(primitive);
    }

    zOrder(): PrimitivePaneViewZOrder {
        // Draws cleanly above price-axis tick numbers, strictly beneath price tags & crosshair tooltip
        return 'normal';
    }

    renderer(): IPrimitivePaneRenderer {
        return this._renderer;
    }
}

/**
 * Lightweight Charts v5 Series Primitive rendering a TradingView / Binance-style
 * Candle Close Countdown pill directly on the right Price Axis canvas via `priceAxisPaneViews()`.
 *
 * Key guarantees:
 * - Bypasses Lightweight Charts' `SeriesPrimitivePriceAxisViewWrapper` additionalPadding height
 *   mismatch bug that causes primitive axis views to overlap adjacent price labels.
 * - Inspects `series.priceLines()` in real time (Last, BBO Bid/Ask, Mark, Liquidation, Orders)
 *   and simulates Lightweight Charts' exact label stacking so the countdown pill ALWAYS clears
 *   every active price tag with clean vertical padding on both Desktop and Dedicated Mobile UI.
 * - Auto-fits font width to slim 46px mobile price scales and flips above the cluster near the
 *   bottom edge with anti-jitter hysteresis.
 */
export class CandleCountdownPriceAxisPrimitive implements ISeriesPrimitive<Time> {
    private _attached: SeriesAttachedParameter<Time> | null = null;
    private _interval: string;
    private _anchorPrice: number | null = null;
    private _candleStartSec: number | null = null;
    private _side: 'buy' | 'sell' = 'buy';
    private _enabled = true;
    private _compact: boolean;
    private _lastSideDir: 'below' | 'above' = 'below';
    private _paneViews: readonly IPrimitivePaneView[];

    public cachedCoord = -9999;
    public cachedVisible = false;
    public cachedSide: 'buy' | 'sell' = 'buy';
    public cachedCompact = false;
    public cachedPillHeight = 18;
    public cachedCountdown: FormattedCountdown = { text: '00:00', remainingSec: 0, urgent: false };

    constructor(interval: string = '15m', compact: boolean = false) {
        this._interval = interval;
        this._compact = compact;
        this.cachedCompact = compact;
        this._paneViews = [new OrderFlowCountdownAxisPaneView(this)];
    }

    attached(param: SeriesAttachedParameter<Time>): void {
        this._attached = param;
        this.updateAllViews();
    }

    detached(): void {
        this._attached = null;
        this.cachedVisible = false;
        this.cachedCoord = -9999;
    }

    setConfig(opts: {
        interval?: string;
        anchorPrice?: number | null;
        candleStartSec?: number | null;
        side?: 'buy' | 'sell';
        enabled?: boolean;
        compact?: boolean;
    }): void {
        let dirty = false;
        if (opts.interval !== undefined && opts.interval !== this._interval) {
            this._interval = opts.interval;
            dirty = true;
        }
        if (opts.anchorPrice !== undefined && opts.anchorPrice !== this._anchorPrice) {
            this._anchorPrice = opts.anchorPrice;
            dirty = true;
        }
        if (opts.candleStartSec !== undefined && opts.candleStartSec !== this._candleStartSec) {
            this._candleStartSec = opts.candleStartSec;
            dirty = true;
        }
        if (opts.side !== undefined && opts.side !== this._side) {
            this._side = opts.side;
            dirty = true;
        }
        if (opts.enabled !== undefined && opts.enabled !== this._enabled) {
            this._enabled = opts.enabled;
            dirty = true;
        }
        if (opts.compact !== undefined && opts.compact !== this._compact) {
            this._compact = opts.compact;
            dirty = true;
        }
        if (dirty) {
            this.tick(Date.now(), true);
        }
    }

    tick(nowMs: number = Date.now(), forceRequest = false): void {
        if (!forceRequest && typeof document !== 'undefined' && document.hidden) return;

        const prevText = this.cachedCountdown.text;
        const prevUrgent = this.cachedCountdown.urgent;
        const prevSide = this.cachedSide;
        const prevCoord = this.cachedCoord;
        const prevVisible = this.cachedVisible;
        const prevCompact = this.cachedCompact;

        this.updateAllViews(nowMs);

        if (
            forceRequest ||
            this.cachedCountdown.text !== prevText ||
            this.cachedCountdown.urgent !== prevUrgent ||
            this.cachedSide !== prevSide ||
            this.cachedVisible !== prevVisible ||
            this.cachedCompact !== prevCompact ||
            Math.abs(this.cachedCoord - prevCoord) >= 0.5
        ) {
            this._attached?.requestUpdate();
        }
    }

    updateAllViews(nowMs: number = Date.now()): void {
        this.cachedSide = this._side;
        this.cachedCompact = this._compact;
        this.cachedCountdown = formatOrderFlowCountdown(this._candleStartSec, this._interval, nowMs);

        if (!this._attached || !this._enabled) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        const price = this._anchorPrice;
        if (price === null || !Number.isFinite(price) || price <= 0) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        const anchorY = this._attached.series.priceToCoordinate(price);
        if (anchorY === null || !Number.isFinite(anchorY)) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        let paneHeight = 0;
        let axisFontSize = this._compact ? 10.5 : 14;
        try {
            paneHeight = this._attached.chart.paneSize().height;
            const layoutFont = this._attached.chart.options()?.layout?.fontSize;
            if (typeof layoutFont === 'number' && Number.isFinite(layoutFont) && layoutFont > 6) {
                axisFontSize = layoutFont;
            }
        } catch {
            paneHeight = 0;
        }

        // Exact Lightweight Charts CustomPriceLine label height: fontSize + 2 * (2.5/12 * fontSize)
        const priceLabelHeight = axisFontSize + 2 * ((2.5 / 12) * axisFontSize);
        const pillHeight = this._compact ? 15 : 18;
        this.cachedPillHeight = pillHeight;
        const halfPill = pillHeight / 2;
        const gapPx = this._compact ? 2.5 : 3;
        const minClearance = Math.ceil((priceLabelHeight + pillHeight) / 2 + gapPx);

        // Collect all visible right-axis price tags (Last, BBO Bid/Ask, Mark, Liq, Orders, etc.)
        const rawLineCoords: number[] = [];
        try {
            const lines = this._attached.series.priceLines();
            for (let i = 0; i < lines.length; i++) {
                const opt = lines[i].options();
                if (opt.axisLabelVisible === false) continue;
                if (!Number.isFinite(opt.price)) continue;
                const ly = this._attached.series.priceToCoordinate(opt.price);
                if (ly === null || !Number.isFinite(ly)) continue;
                if (paneHeight > 0 && (ly < -priceLabelHeight * 2 || ly > paneHeight + priceLabelHeight * 2)) {
                    continue;
                }
                rawLineCoords.push(ly);
            }
        } catch {
            // Fall back cleanly if priceLines() is unavailable
        }

        const occupiedYs = simulateAlignedPriceAxisCoords(rawLineCoords, priceLabelHeight, paneHeight, anchorY);

        const collidesAt = (candidateY: number): boolean => {
            for (let i = 0; i < occupiedYs.length; i++) {
                if (Math.abs(candidateY - occupiedYs[i]) < minClearance) return true;
            }
            return false;
        };

        // Resolve nearest non-overlapping slot going downward (preferred: flush beneath live tag cluster)
        const resolveDirection = (startY: number, dir: 1 | -1): number => {
            let y = startY;
            for (let iter = 0; iter < 20; iter++) {
                let blockingY: number | null = null;
                for (let i = 0; i < occupiedYs.length; i++) {
                    const oy = occupiedYs[i];
                    if (Math.abs(y - oy) < minClearance) {
                        if (
                            blockingY === null ||
                            (dir === 1 ? oy > blockingY : oy < blockingY)
                        ) {
                            blockingY = oy;
                        }
                    }
                }
                if (blockingY === null) break;
                y = blockingY + dir * minClearance;
            }
            return y;
        };

        const downY = resolveDirection(anchorY, 1);
        const upY = resolveDirection(anchorY, -1);

        const edgePad = halfPill + 3;
        const inBounds = (y: number) =>
            paneHeight <= 0 || (y >= edgePad && y <= paneHeight - edgePad);

        const downValid = inBounds(downY) && !collidesAt(downY);
        const upValid = inBounds(upY) && !collidesAt(upY);

        let targetY: number | null = null;
        if (downValid && upValid) {
            const downDist = Math.abs(downY - anchorY);
            const upDist = Math.abs(upY - anchorY);
            // Anti-jitter hysteresis: prefer 'below', switch sides only when substantially closer
            const switchThreshold = priceLabelHeight * 1.6;
            if (this._lastSideDir === 'above') {
                if (downDist + switchThreshold < upDist) {
                    this._lastSideDir = 'below';
                    targetY = downY;
                } else {
                    targetY = upY;
                }
            } else {
                if (upDist + switchThreshold < downDist) {
                    this._lastSideDir = 'above';
                    targetY = upY;
                } else {
                    targetY = downY;
                }
            }
        } else if (downValid) {
            this._lastSideDir = 'below';
            targetY = downY;
        } else if (upValid) {
            this._lastSideDir = 'above';
            targetY = upY;
        }

        if (targetY === null) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        this.cachedCoord = targetY;
        this.cachedVisible = true;
    }

    priceAxisPaneViews(): readonly IPrimitivePaneView[] {
        return this._paneViews;
    }
}

export interface CandleCountdownProps {
    interval: string;
    lastCandleRef: React.MutableRefObject<CandlestickData | null>;
    compact?: boolean;
}

/**
 * Standalone HUD badge (used on Dedicated Mobile UI when the right Price Axis column is hidden
 * via `Hide $`, ensuring the candle close countdown remains cleanly visible without overlap).
 */
export const CandleCountdown = React.memo<CandleCountdownProps>(({ interval, lastCandleRef, compact = false }) => {
    const [countdown, setCountdown] = useState<FormattedCountdown>(() =>
        formatOrderFlowCountdown(lastCandleRef.current ? Number(lastCandleRef.current.time) : null, interval)
    );

    useEffect(() => {
        const tick = () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const next = formatOrderFlowCountdown(
                lastCandleRef.current ? Number(lastCandleRef.current.time) : null,
                interval
            );
            setCountdown((prev) =>
                prev.text === next.text && prev.urgent === next.urgent ? prev : next
            );
        };

        tick();
        const timerId = window.setInterval(tick, isThermalGuardActive() ? 1000 : 250);
        const handleVisibility = () => {
            if (!document.hidden) tick();
        };
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            window.clearInterval(timerId);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [interval, lastCandleRef]);

    if (!countdown.text) return null;

    return (
        <div
            title={`Next ${interval} candle close countdown`}
            className={`pointer-events-none inline-flex items-center gap-1 font-mono font-bold tabular-nums rounded-md border shadow-md select-none ${
                countdown.urgent
                    ? 'bg-amber-600/90 border-amber-400/60 text-amber-50'
                    : isThermalGuardActive()
                        ? 'bg-black/85 border-white/15 text-slate-100'
                        : 'bg-black/65 backdrop-blur-md border-white/10 text-slate-100'
            } ${compact ? 'text-[9px] px-1.5 py-0.5' : 'text-[10.5px] px-2 py-0.5'}`}
        >
            <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    countdown.urgent ? 'bg-amber-200 animate-pulse' : 'bg-cyan-400'
                }`}
            />
            <span>{countdown.text}</span>
        </div>
    );
});
