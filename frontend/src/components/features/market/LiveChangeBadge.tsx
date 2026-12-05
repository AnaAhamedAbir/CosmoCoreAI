import React, { useEffect, useState } from 'react';
import {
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

/**
 * Ultra-lightweight isolated 24h percentage change pill (~80-byte single-symbol endpoint).
 * Never fetches bulk multi-thousand-pair catalogs and never re-renders the parent chart tree.
 */
export const LiveChangeBadge: React.FC<LiveChangeBadgeProps> = React.memo(
    ({ exchange, symbol, compact = false, enabled = true }) => {
        const [ticker, setTicker] = useState<PairTickerData | null>(() =>
            getCachedSinglePairTicker(exchange, symbol)
        );

        useEffect(() => {
            if (!enabled || !exchange || !symbol) return;

            let cancelled = false;
            const immediate = getCachedSinglePairTicker(exchange, symbol);
            setTicker(immediate);

            const load = async (force: boolean) => {
                const data = await fetchSinglePairTicker(exchange, symbol, { force });
                if (!cancelled && data) {
                    setTicker((prev) =>
                        prev &&
                        prev.price === data.price &&
                        prev.change24h === data.change24h &&
                        prev.volume24h === data.volume24h
                            ? prev
                            : data
                    );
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

        if (!ticker) return null;

        const isPositive = ticker.change24h > 0;
        const isNegative = ticker.change24h < 0;
        const isFx = exchange.toLowerCase() === 'oanda';

        const tooltipParts = [
            `${exchange.toUpperCase()} 24h Change: ${formatChangePercent(ticker.change24h)}`,
            `Ref Price: ${isFx ? '' : '$'}${formatTickerPrice(ticker.price, isFx)}`,
        ];
        if (ticker.volume24h > 0) {
            tooltipParts.push(`24h Vol: ${formatCompactQuoteVolume(ticker.volume24h)}`);
        }

        return (
            <span
                title={tooltipParts.join(' · ')}
                className={`inline-flex items-center font-mono font-black tabular-nums rounded-md border shrink-0 ${
                    compact ? 'px-1 py-0.5 text-[9.5px]' : 'px-1.5 py-0.5 text-[10.5px]'
                } ${
                    isPositive
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                        : isNegative
                          ? 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25'
                          : 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/20'
                }`}
            >
                {formatChangePercent(ticker.change24h)}
            </span>
        );
    }
);

LiveChangeBadge.displayName = 'LiveChangeBadge';
