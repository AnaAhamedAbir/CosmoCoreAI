import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IChartApi, ISeriesApi, LineStyle } from 'lightweight-charts';
import { getLatestLiveTick, subscribeLiveTradeTicks } from '@/hooks/useLevel2MarketData';
import {
    clampCrosshairY,
    computeCrosshairDelta,
    CrosshairDeltaDirection,
} from '@/utils/crosshairPriceDelta';

export interface CrosshairDeltaOverlayProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    containerRef: React.RefObject<HTMLDivElement | null>;
    symbol: string;
    exchange: string;
    interval: string;
    currentPrice: number;
    candlesReadyTick: number;
    rightAxisWidth: number;
    showAIPredictButton?: boolean;
    enabled?: boolean;
    isDark?: boolean;
    isThermalGuard?: boolean;
}

const TICK_REDRAW_THROTTLE_MS = 120;

const BASE_PILL_CLASSES =
    'pointer-events-none select-none absolute top-0 right-0 z-40 flex items-center gap-1.5 px-2 h-6 rounded-md border font-mono tabular-nums whitespace-nowrap will-change-transform';

const DIRECTION_STYLES: Record<
    CrosshairDeltaDirection,
    { dark: string; light: string; anchorDark: string; anchorLight: string }
> = {
    up: {
        dark: 'bg-[#071a14]/95 text-emerald-300 border-emerald-500/50 shadow-[0_4px_16px_rgba(16,185,129,0.28)]',
        light: 'bg-emerald-50/95 text-emerald-800 border-emerald-500/45 shadow-[0_4px_14px_rgba(16,185,129,0.2)]',
        anchorDark: 'bg-[#061826]/95 text-cyan-200 border-emerald-400/60 shadow-[0_4px_16px_rgba(6,182,212,0.3)]',
        anchorLight: 'bg-cyan-50/95 text-emerald-800 border-cyan-500/55 shadow-[0_4px_14px_rgba(6,182,212,0.2)]',
    },
    down: {
        dark: 'bg-[#1f0910]/95 text-rose-300 border-rose-500/50 shadow-[0_4px_16px_rgba(244,63,94,0.28)]',
        light: 'bg-rose-50/95 text-rose-800 border-rose-500/45 shadow-[0_4px_14px_rgba(244,63,94,0.2)]',
        anchorDark: 'bg-[#061826]/95 text-rose-200 border-rose-400/60 shadow-[0_4px_16px_rgba(244,63,94,0.28)]',
        anchorLight: 'bg-cyan-50/95 text-rose-800 border-rose-500/55 shadow-[0_4px_14px_rgba(244,63,94,0.2)]',
    },
    flat: {
        dark: 'bg-[#0b101d]/95 text-slate-300 border-white/20 shadow-[0_4px_14px_rgba(0,0,0,0.45)]',
        light: 'bg-white/95 text-slate-700 border-slate-300 shadow-[0_4px_12px_rgba(15,23,42,0.12)]',
        anchorDark: 'bg-[#061826]/95 text-cyan-200 border-cyan-500/50 shadow-[0_4px_14px_rgba(6,182,212,0.25)]',
        anchorLight: 'bg-cyan-50/95 text-cyan-900 border-cyan-500/45 shadow-[0_4px_12px_rgba(6,182,212,0.15)]',
    },
};

/**
 * Institutional zero-lag Crosshair Price Delta HUD:
 * - Shows live % and $/pips distance from Last Price right beside the price axis on hover.
 * - Uses ResizeObserver-cached dimensions + imperative DOM transforms/textContent
 *   (0 forced reflows, 0 React re-renders on mousemove/ticks, 0 impact on live BBO or candles).
 * - Supports Shift+Click inside the plot area to pin a temporary Anchor Reference Line.
 */
export const CrosshairDeltaOverlay: React.FC<CrosshairDeltaOverlayProps> = React.memo(
    ({
        chart,
        series,
        containerRef,
        symbol,
        exchange,
        interval,
        currentPrice,
        candlesReadyTick,
        rightAxisWidth,
        showAIPredictButton = false,
        enabled = true,
        isDark = true,
        isThermalGuard = false,
    }) => {
        const pillRef = useRef<HTMLDivElement>(null);
        const iconRef = useRef<HTMLSpanElement>(null);
        const pctRef = useRef<HTMLSpanElement>(null);
        const absRef = useRef<HTMLSpanElement>(null);

        const [anchorPrice, setAnchorPrice] = useState<number | null>(null);
        const anchorPriceRef = useRef<number | null>(null);
        const anchorLineRef = useRef<any>(null);

        const lastHoverRef = useRef<{ y: number; price: number } | null>(null);
        const livePriceRef = useRef<number>(currentPrice > 0 ? currentPrice : 0);
        const lastDirectTickAtRef = useRef<number>(0);
        const lastTickDomUpdateRef = useRef<number>(0);
        const lastStyleKeyRef = useRef<string>('');
        const containerSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 300 });

        const symbolRef = useRef(symbol);
        symbolRef.current = symbol;
        const exchangeRef = useRef(exchange);
        exchangeRef.current = exchange;
        const isDarkRef = useRef(isDark);
        isDarkRef.current = isDark;
        const isThermalGuardRef = useRef(isThermalGuard);
        isThermalGuardRef.current = isThermalGuard;
        const rightAxisWidthRef = useRef(rightAxisWidth);
        rightAxisWidthRef.current = rightAxisWidth;

        // Cache container dimensions via ResizeObserver so mousemove/ticks NEVER trigger forced layout reflows
        useEffect(() => {
            if (!enabled) return;
            const el = containerRef.current;
            if (!el) return;

            const syncSize = () => {
                containerSizeRef.current = {
                    width: el.clientWidth || 0,
                    height: el.clientHeight || 300,
                };
            };
            syncSize();

            if (typeof ResizeObserver === 'undefined') return;
            const ro = new ResizeObserver(syncSize);
            ro.observe(el);
            return () => {
                ro.disconnect();
            };
        }, [enabled, containerRef, candlesReadyTick]);

        // Initialize pill hidden imperatively once so React never resets imperative style/className on re-render
        useLayoutEffect(() => {
            const el = pillRef.current;
            if (!el) return;
            if (!lastHoverRef.current) {
                el.style.opacity = '0';
                el.style.visibility = 'hidden';
                el.style.transition = 'none';
            }
        }, [enabled]);

        const removeAnchorLine = () => {
            if (anchorLineRef.current && series) {
                try {
                    series.removePriceLine(anchorLineRef.current);
                } catch {}
            }
            anchorLineRef.current = null;
        };

        const clearAnchor = () => {
            removeAnchorLine();
            anchorPriceRef.current = null;
            setAnchorPrice(null);
        };

        const hidePill = () => {
            lastHoverRef.current = null;
            if (pillRef.current) {
                pillRef.current.style.opacity = '0';
                pillRef.current.style.visibility = 'hidden';
            }
        };

        const paintPill = (y: number, hoverPrice: number, forceStyleRefresh = false) => {
            const el = pillRef.current;
            const iconEl = iconRef.current;
            const pctEl = pctRef.current;
            const absEl = absRef.current;
            if (!el || !iconEl || !pctEl || !absEl) return;

            const isAnchored = anchorPriceRef.current !== null && anchorPriceRef.current > 0;
            const refPrice = isAnchored ? (anchorPriceRef.current as number) : livePriceRef.current;
            const metrics = computeCrosshairDelta(
                hoverPrice,
                refPrice,
                symbolRef.current,
                exchangeRef.current
            );

            if (!metrics) {
                el.style.opacity = '0';
                el.style.visibility = 'hidden';
                return;
            }

            const clampedY = clampCrosshairY(y, containerSizeRef.current.height || 300);
            el.style.transform = `translate3d(0, ${clampedY}px, 0) translateY(-50%)`;
            el.style.visibility = 'visible';
            el.style.opacity = '1';

            const styleKey = `${metrics.direction}:${isAnchored ? 'a' : 'l'}:${isDarkRef.current ? 'd' : 'l'}:${isThermalGuardRef.current ? 't' : 'n'}`;
            if (forceStyleRefresh || styleKey !== lastStyleKeyRef.current) {
                lastStyleKeyRef.current = styleKey;
                const palette = DIRECTION_STYLES[metrics.direction];
                const toneClass = isAnchored
                    ? isDarkRef.current
                        ? palette.anchorDark
                        : palette.anchorLight
                    : isDarkRef.current
                      ? palette.dark
                      : palette.light;
                const blurClass = isThermalGuardRef.current ? '' : 'backdrop-blur-md';
                el.className = `${BASE_PILL_CLASSES} ${blurClass} ${toneClass}`;
            }

            iconEl.textContent = isAnchored
                ? '📍'
                : metrics.direction === 'up'
                  ? '▲'
                  : metrics.direction === 'down'
                    ? '▼'
                    : '•';
            pctEl.textContent = metrics.formattedPct;
            absEl.textContent = metrics.formattedAbs;
        };

        // Fallback sync with currentPrice prop ONLY when direct trade ticks are idle (>2.5s) or uninitialized
        useEffect(() => {
            if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;
            const directActive =
                lastDirectTickAtRef.current > 0 &&
                performance.now() - lastDirectTickAtRef.current < 2500;
            if (directActive) return;

            livePriceRef.current = currentPrice;
            if (enabled && lastHoverRef.current && anchorPriceRef.current === null) {
                paintPill(lastHoverRef.current.y, lastHoverRef.current.price);
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [currentPrice, enabled]);

        // Reset anchor & hide pill whenever symbol/exchange/interval changes or overlay disabled
        useEffect(() => {
            clearAnchor();
            hidePill();
            lastDirectTickAtRef.current = 0;
            lastStyleKeyRef.current = '';
            const latest = getLatestLiveTick(symbol, exchange);
            if (latest && latest.price > 0) {
                livePriceRef.current = latest.price;
            }
            return () => {
                removeAnchorLine();
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [symbol, exchange, interval, enabled, series]);

        // Re-apply pill visual classes if theme / thermal guard / anchor state changes while hovering
        useEffect(() => {
            if (enabled && lastHoverRef.current) {
                paintPill(lastHoverRef.current.y, lastHoverRef.current.price, true);
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [isDark, isThermalGuard, anchorPrice]);

        // Subscribe to Lightweight Charts crosshair move (0 React re-renders, 0 layout reads)
        useEffect(() => {
            if (!enabled || !chart || !series) {
                hidePill();
                return;
            }

            const handleCrosshairMove = (param: any) => {
                const { width, height } = containerSizeRef.current;
                if (
                    !param ||
                    !param.point ||
                    typeof param.point.y !== 'number' ||
                    typeof param.point.x !== 'number' ||
                    param.point.x < 0 ||
                    param.point.y < 0 ||
                    (width > 0 && param.point.x > width) ||
                    (height > 0 && param.point.y > height)
                ) {
                    hidePill();
                    return;
                }

                const price = series.coordinateToPrice(param.point.y as any);
                if (price === null || !Number.isFinite(Number(price)) || Number(price) <= 0) {
                    hidePill();
                    return;
                }

                const numPrice = Number(price);
                lastHoverRef.current = { y: param.point.y, price: numPrice };
                paintPill(param.point.y, numPrice);
            };

            const handleExit = () => {
                hidePill();
            };

            chart.subscribeCrosshairMove(handleCrosshairMove);
            const containerEl = containerRef.current;
            containerEl?.addEventListener('mouseleave', handleExit, { passive: true });
            containerEl?.addEventListener('touchend', handleExit, { passive: true });
            containerEl?.addEventListener('touchcancel', handleExit, { passive: true });

            return () => {
                try {
                    chart.unsubscribeCrosshairMove(handleCrosshairMove);
                } catch {}
                containerEl?.removeEventListener('mouseleave', handleExit);
                containerEl?.removeEventListener('touchend', handleExit);
                containerEl?.removeEventListener('touchcancel', handleExit);
                hidePill();
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [enabled, chart, series, candlesReadyTick]);

        // Keep pill live-synced on trade ticks even when cursor is held stationary on a wall
        useEffect(() => {
            if (!enabled || !symbol || !exchange) return;

            const unsub = subscribeLiveTradeTicks(symbol, exchange, (tick) => {
                if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) return;
                const now = performance.now();
                livePriceRef.current = tick.price;
                lastDirectTickAtRef.current = now;

                // Zero DOM work when cursor is not hovering or when measuring from a fixed Anchor
                if (!lastHoverRef.current || anchorPriceRef.current !== null) return;
                if (now - lastTickDomUpdateRef.current < TICK_REDRAW_THROTTLE_MS) return;
                lastTickDomUpdateRef.current = now;

                paintPill(lastHoverRef.current.y, lastHoverRef.current.price);
            });

            return () => {
                unsub();
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [enabled, symbol, exchange]);

        // Shift+Click quick anchor ruler inside the plot area + Escape to clear
        useEffect(() => {
            if (!enabled || !series) return;
            const containerEl = containerRef.current;
            if (!containerEl) return;

            const handlePointerDown = (e: MouseEvent) => {
                if (!e.shiftKey || e.button !== 0) return;
                const rect = containerEl.getBoundingClientRect();
                const localX = e.clientX - rect.left;
                const localY = e.clientY - rect.top;

                // Only trigger inside the main plot area (ignore clicks on right price axis or bottom time axis)
                if (
                    localX < 0 ||
                    localY < 0 ||
                    localX > rect.width - Math.max(rightAxisWidthRef.current, 54) ||
                    localY > rect.height - 28
                ) {
                    return;
                }

                const rawPrice = series.coordinateToPrice(localY as any);
                if (rawPrice === null || !Number.isFinite(Number(rawPrice)) || Number(rawPrice) <= 0) {
                    return;
                }

                e.preventDefault();
                e.stopPropagation();

                // Second Shift+Click toggles anchor off
                if (anchorPriceRef.current !== null) {
                    clearAnchor();
                    if (lastHoverRef.current) {
                        paintPill(lastHoverRef.current.y, lastHoverRef.current.price, true);
                    }
                    return;
                }

                const pinned = Number(rawPrice);
                removeAnchorLine();
                try {
                    anchorLineRef.current = series.createPriceLine({
                        price: pinned,
                        color: '#22d3ee',
                        lineWidth: 1,
                        lineStyle: LineStyle.Dashed,
                        axisLabelVisible: true,
                        title: '📍 Anchor',
                    });
                } catch {}

                anchorPriceRef.current = pinned;
                setAnchorPrice(pinned);
                if (lastHoverRef.current) {
                    paintPill(lastHoverRef.current.y, lastHoverRef.current.price, true);
                }
            };

            const handleShiftClickSuppress = (e: MouseEvent) => {
                if (!e.shiftKey) return;
                e.preventDefault();
                e.stopPropagation();
            };

            const handleKeyDown = (e: KeyboardEvent) => {
                if (e.key === 'Escape' && anchorPriceRef.current !== null) {
                    clearAnchor();
                    if (lastHoverRef.current) {
                        paintPill(lastHoverRef.current.y, lastHoverRef.current.price, true);
                    }
                }
            };

            containerEl.addEventListener('mousedown', handlePointerDown, true);
            containerEl.addEventListener('click', handleShiftClickSuppress, true);
            window.addEventListener('keydown', handleKeyDown);
            return () => {
                containerEl.removeEventListener('mousedown', handlePointerDown, true);
                containerEl.removeEventListener('click', handleShiftClickSuppress, true);
                window.removeEventListener('keydown', handleKeyDown);
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [enabled, series, candlesReadyTick]);

        if (!enabled) return null;

        // Avoid colliding with the purple AI Predict button (which sits at right: 65px, ~106px wide)
        const rightOffsetPx = showAIPredictButton
            ? Math.max(rightAxisWidth + 8, 178)
            : Math.max(rightAxisWidth + 8, 72);

        return (
            <>
                {/* Position wrapper owned by React; inner pill styles & classes owned imperatively so re-renders never wipe hover state */}
                <div
                    className="pointer-events-none absolute top-0 z-40"
                    style={{ right: `${rightOffsetPx}px` }}
                >
                    <div ref={pillRef}>
                        <span ref={iconRef} className="text-[9px] leading-none opacity-90" />
                        <span ref={pctRef} className="text-[11px] font-black tracking-tight" />
                        <span ref={absRef} className="text-[9.5px] font-bold opacity-80" />
                    </div>
                </div>

                {/* Active Shift+Click Anchor Banner (only rendered when user pins an anchor) */}
                {anchorPrice !== null && (
                    <div
                        style={{ right: `${Math.max(rightAxisWidth + 8, 72)}px`, bottom: '32px' }}
                        className="absolute z-40 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-cyan-950/90 border border-cyan-500/45 text-cyan-200 text-[10px] font-mono font-bold shadow-lg"
                    >
                        <span>📍 Anchor Active</span>
                        <span className="text-cyan-400/75 hidden sm:inline">· ESC to reset</span>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                clearAnchor();
                            }}
                            className="ml-1 px-1 rounded hover:bg-cyan-500/25 text-cyan-300 cursor-pointer"
                            title="Clear Anchor Reference"
                        >
                            ✕
                        </button>
                    </div>
                )}
            </>
        );
    }
);

CrosshairDeltaOverlay.displayName = 'CrosshairDeltaOverlay';
