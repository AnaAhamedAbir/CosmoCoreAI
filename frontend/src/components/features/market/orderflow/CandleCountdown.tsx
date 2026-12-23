import React, { useEffect, useState } from 'react';
import type {
    CandlestickData,
    ISeriesPrimitive,
    ISeriesPrimitiveAxisView,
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

class OrderFlowCountdownAxisView implements ISeriesPrimitiveAxisView {
    private _primitive: CandleCountdownPriceAxisPrimitive;

    constructor(primitive: CandleCountdownPriceAxisPrimitive) {
        this._primitive = primitive;
    }

    coordinate(): number {
        return this._primitive.cachedCoord;
    }

    text(): string {
        return this._primitive.cachedCountdown.text;
    }

    textColor(): string {
        if (this._primitive.cachedCountdown.urgent) return '#fef3c7';
        return '#ffffff';
    }

    backColor(): string {
        if (this._primitive.cachedCountdown.urgent) return '#b45309'; // Crisp institutional amber on closing seconds
        if (this._primitive.cachedSide === 'sell') return '#991b1b';  // Paired deep crimson below bearish price tag
        return '#166534';                                             // Paired deep emerald below bullish price tag
    }

    visible(): boolean {
        return this._primitive.cachedVisible;
    }

    tickVisible(): boolean {
        return false;
    }
}

/**
 * Lightweight Charts v5 Series Primitive rendering a TradingView / Binance-style
 * Candle Close Countdown badge flush beneath the live price tag on the right Price Axis.
 * - Zero React re-renders on tick (repaints canvas only when text, color, or Y-coordinate changes)
 * - Auto-flips above the live price tag if the price approaches the bottom edge of the pane
 * - Never covers candlesticks or collides with the bottom-right Floating Tools Command Dock
 */
export class CandleCountdownPriceAxisPrimitive implements ISeriesPrimitive<Time> {
    private _attached: SeriesAttachedParameter<Time> | null = null;
    private _interval: string;
    private _anchorPrice: number | null = null;
    private _candleStartSec: number | null = null;
    private _side: 'buy' | 'sell' = 'buy';
    private _enabled = true;
    private _views: readonly ISeriesPrimitiveAxisView[];

    public cachedCoord = -9999;
    public cachedVisible = false;
    public cachedSide: 'buy' | 'sell' = 'buy';
    public cachedCountdown: FormattedCountdown = { text: '00:00', remainingSec: 0, urgent: false };

    constructor(interval: string = '15m') {
        this._interval = interval;
        this._views = [new OrderFlowCountdownAxisView(this)];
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

        this.updateAllViews(nowMs);

        if (
            forceRequest ||
            this.cachedCountdown.text !== prevText ||
            this.cachedCountdown.urgent !== prevUrgent ||
            this.cachedSide !== prevSide ||
            this.cachedVisible !== prevVisible ||
            Math.abs(this.cachedCoord - prevCoord) >= 0.5
        ) {
            this._attached?.requestUpdate();
        }
    }

    updateAllViews(nowMs: number = Date.now()): void {
        this.cachedSide = this._side;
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

        const y = this._attached.series.priceToCoordinate(price);
        if (y === null || !Number.isFinite(y)) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        // Keep flush 20px directly beneath the live price badge; flip 20px above if near bottom edge
        let paneHeight = 0;
        try {
            paneHeight = this._attached.chart.paneSize().height;
        } catch {
            paneHeight = 0;
        }

        const offsetPx = paneHeight > 60 && y + 34 > paneHeight ? -20 : 20;
        const targetY = y + offsetPx;

        if (paneHeight > 0 && (targetY < -10 || targetY > paneHeight + 10)) {
            this.cachedVisible = false;
            this.cachedCoord = -9999;
            return;
        }

        this.cachedCoord = targetY;
        this.cachedVisible = true;
    }

    priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
        return this._views;
    }
}

export interface CandleCountdownProps {
    interval: string;
    lastCandleRef: React.MutableRefObject<CandlestickData | null>;
    compact?: boolean;
}

/**
 * Legacy standalone badge component (kept exported for compatibility; now uses the fixed formatter).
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
        const timerId = window.setInterval(tick, 250);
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
            className={`font-mono font-bold tabular-nums rounded-md border shadow-sm ${
                countdown.urgent
                    ? 'bg-amber-600/90 border-amber-400/50 text-amber-50'
                    : 'bg-slate-900/85 border-white/10 text-slate-200'
            } ${compact || isThermalGuardActive() ? '' : 'backdrop-blur-md'} ${
                compact ? 'text-[10px] px-1.5 py-0.5' : 'text-[12px] px-2 py-0.5'
            }`}
        >
            {countdown.text}
        </div>
    );
});
