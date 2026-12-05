import React, { useMemo } from 'react';
import { useExchangeTickers } from '@/hooks/useExchangeTickers';
import {
    formatChangePercent,
    formatCompactQuoteVolume,
    formatTickerPrice,
} from '@/services/exchangeTickers';

export interface LiveChangeBadgeProps {
    exchange: string;
    symbol: string;
    compact?: boolean;
}

/**
 * Isolated 24h percentage change pill backed by the shared deduplicated ticker cache.
 * Mounted inside the Live Price readout so 20s refreshes never re-render the parent chart tree.
 */
export const LiveChangeBadge: React.FC<LiveChangeBadgeProps> = React.memo(
    ({ exchange, symbol, compact = false }) => {
        const exchanges = useMemo(() => (exchange ? [exchange] : []), [exchange]);
        const { getTicker } = useExchangeTickers(exchanges, {
            enabled: Boolean(exchange && symbol),
            refreshIntervalMs: 20_000,
        });

        const ticker = getTicker(exchange, symbol);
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
