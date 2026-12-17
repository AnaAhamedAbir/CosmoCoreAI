import React, { useEffect, useRef, useState } from 'react';
import { getLatestLiveTick, subscribeLiveTradeTicks } from '@/hooks/useLevel2MarketData';
import {
    computeLiveChangePercent,
    fetchSinglePairTicker,
    formatChangePercent,
    formatCompactQuoteVolume,
    formatTickerPrice,
    getCachedSinglePairTicker,
    PairTickerData,
} from '@/services/exchangeTickers';

export interface LiveChangeBadgeProps {
    exchange: string;
    symbol: string;
    compact?: boolean;
    enabled?: boolean;
}

const HEADER_REFRESH_MS = 30_000;
const TICK_THROTTLE_MS = 250;

/**
 * Ultra-lightweight isolated 24h percentage change pill:
 * - Fetches ~100-byte single-symbol anchor (`open24h`, `change24h`, `volume24h`) every 30s.
 * - Subscribes to the existing shared live trade-tick bus (0 extra sockets) to update 24h %
 *   in real time on every price tick, throttled to <=4Hz and skipping renders when displayed text is unchanged.
 */
export const LiveChangeBadge: React.FC<LiveChangeBadgeProps> = React.memo(
    ({ exchange, symbol, compact = false, enabled = true }) => {
        const [ticker, setTicker] = useState<PairTickerData | null>(() =>
            getCachedSinglePairTicker(exchange, symbol)
        );
        const [livePrice, setLivePrice] = useState<number | null>(() => {
            const latest = getLatestLiveTick(symbol, exchange);
            return latest && latest.price > 0 ? latest.price : null;
        });

        const tickerRef = useRef<PairTickerData | null>(ticker);
        tickerRef.current = ticker;
        const lastFormattedRef = useRef<string>('');
        const lastTickUpdateAtRef = useRef<number>(0);

        // 1. Lightweight 30s single-symbol anchor sync (populates `open24h` & `volume24h`)
        useEffect(() => {
            if (!enabled || !exchange || !symbol) return;

            let cancelled = false;
            const immediate = getCachedSinglePairTicker(exchange, symbol);
            setTicker(immediate);
            const latest = getLatestLiveTick(symbol, exchange);
            setLivePrice(latest && latest.price > 0 ? latest.price : null);
            lastFormattedRef.current = '';

            const load = async (force: boolean) => {
                const data = await fetchSinglePairTicker(exchange, symbol, { force });
                if (!cancelled && data) {
                    setTicker((prev) =>
                        prev &&
                        prev.price === data.price &&
                        prev.change24h === data.change24h &&
                        prev.volume24h === data.volume24h &&
                        prev.open24h === data.open24h
                            ? prev
                            : data
                    );
                    // Reset livePrice to null on fresh anchor sync so quiet pairs never stick to a stale tick
                    setLivePrice(null);
                    lastFormattedRef.current = '';
                }
            };

            void load(false);

            const timer = window.setInterval(() => {
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                    return;
                }
                void load(true);
            }, HEADER_REFRESH_MS);

            return () => {
                cancelled = true;
                window.clearInterval(timer);
            };
        }, [exchange, symbol, enabled]);

        // 2. Real-time sub-second 24h % via shared live trade tick stream (0 extra network calls)
        useEffect(() => {
            if (!enabled || !exchange || !symbol) return;

            const unsub = subscribeLiveTradeTicks(symbol, exchange, (tick) => {
                if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) return;
                const now = performance.now();
                if (now - lastTickUpdateAtRef.current < TICK_THROTTLE_MS) return;

                const currentTicker = tickerRef.current;
                if (!currentTicker) return;

                const nextPct = computeLiveChangePercent(currentTicker, tick.price);
                if (nextPct === null) return;

                const nextFormatted = formatChangePercent(nextPct);
                if (nextFormatted === lastFormattedRef.current) return;

                lastTickUpdateAtRef.current = now;
                lastFormattedRef.current = nextFormatted;
                setLivePrice(tick.price);
            });

            return () => {
                unsub();
            };
        }, [exchange, symbol, enabled]);

        const effectiveChange = computeLiveChangePercent(ticker, livePrice);
        if (!ticker || effectiveChange === null) return null;

        const formattedPct = formatChangePercent(effectiveChange);
        lastFormattedRef.current = formattedPct;

        const isPositive = effectiveChange > 0;
        const isNegative = effectiveChange < 0;
        const isFx = exchange.toLowerCase() === 'oanda';
        const displayPrice = livePrice && livePrice > 0 ? livePrice : ticker.price;

        const tooltipParts = [
            `${exchange.toUpperCase()} Live 24h Change: ${formattedPct}`,
            `Price: ${isFx ? '' : '$'}${formatTickerPrice(displayPrice, isFx)}`,
        ];
        if (ticker.open24h && ticker.open24h > 0) {
            tooltipParts.push(`24h Open: ${isFx ? '' : '$'}${formatTickerPrice(ticker.open24h, isFx)}`);
        }
        if (ticker.volume24h > 0) {
            tooltipParts.push(`24h Vol: ${formatCompactQuoteVolume(ticker.volume24h)}`);
        }

        return (
            <span
                title={tooltipParts.join(' · ')}
                className={`inline-flex items-center justify-center font-mono font-semibold tabular-nums rounded-md border shrink-0 transition-colors duration-150 ${
                    compact ? 'px-1 py-[2px] text-[9.5px] leading-none' : 'px-1.5 py-[2px] min-w-[52px] text-[10.5px] leading-none'
                } ${
                    isPositive
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : isNegative
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
                          : 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/20'
                }`}
            >
                {formattedPct}
            </span>
        );
    }
);

LiveChangeBadge.displayName = 'LiveChangeBadge';
