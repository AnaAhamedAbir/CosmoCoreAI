import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    fetchExchangeTickers,
    getCachedExchangeTickers,
    lookupPairTicker,
    normalizeExchangeKey,
    PairTickerData,
} from '@/services/exchangeTickers';

export interface UseExchangeTickersOptions {
    enabled?: boolean;
    refreshIntervalMs?: number;
}

export interface UseExchangeTickersResult {
    tickersByExchange: Record<string, Record<string, PairTickerData>>;
    loadingExchanges: Record<string, boolean>;
    getTicker: (exchange: string, symbol: string) => PairTickerData | null;
    refreshExchange: (exchange: string) => void;
}

/**
 * Modular hook that fetches and periodically refreshes cached 24h ticker maps
 * for one or more exchanges while `enabled` is true.
 * Backed by the shared deduplicated cache in `exchangeTickers.ts`.
 */
export function useExchangeTickers(
    exchanges: string[],
    options: UseExchangeTickersOptions = {}
): UseExchangeTickersResult {
    const { enabled = true, refreshIntervalMs = 20_000 } = options;
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const exchangeKeySig = useMemo(() => {
        const unique = Array.from(
            new Set(
                exchanges
                    .map((ex) => normalizeExchangeKey(ex))
                    .filter((ex) => ex.length > 0)
            )
        ).sort();
        return unique.join(',');
    }, [exchanges]);

    const normalizedExchanges = useMemo(
        () => (exchangeKeySig ? exchangeKeySig.split(',') : []),
        [exchangeKeySig]
    );

    const [tickersByExchange, setTickersByExchange] = useState<
        Record<string, Record<string, PairTickerData>>
    >(() => {
        const initial: Record<string, Record<string, PairTickerData>> = {};
        for (const ex of normalizedExchanges) {
            const cached = getCachedExchangeTickers(ex);
            if (cached) initial[ex] = cached.tickers;
        }
        return initial;
    });

    const [loadingExchanges, setLoadingExchanges] = useState<Record<string, boolean>>({});

    const loadOne = useCallback(async (ex: string, force = false) => {
        const key = normalizeExchangeKey(ex);
        if (!key) return;

        // Immediately hydrate from shared cache if available (prevents spinner flicker on refresh)
        const cached = getCachedExchangeTickers(key);
        const hasCachedData = Boolean(cached && Object.keys(cached.tickers).length > 0);
        if (cached && mountedRef.current) {
            setTickersByExchange((prev) =>
                prev[key] === cached.tickers ? prev : { ...prev, [key]: cached.tickers }
            );
        }

        if (!hasCachedData && mountedRef.current) {
            setLoadingExchanges((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
        }
        try {
            const snap = await fetchExchangeTickers(key, { force });
            if (mountedRef.current && Object.keys(snap.tickers).length > 0) {
                setTickersByExchange((prev) => ({
                    ...prev,
                    [key]: snap.tickers,
                }));
            }
        } catch {
            // Keep any previously cached tickers silently; selector stays fully functional
        } finally {
            if (mountedRef.current) {
                setLoadingExchanges((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
            }
        }
    }, []);

    useEffect(() => {
        if (!enabled || normalizedExchanges.length === 0) return;

        let cancelled = false;

        const runFetchAll = async (force = false) => {
            await Promise.all(
                normalizedExchanges.map(async (ex) => {
                    if (cancelled) return;
                    await loadOne(ex, force);
                })
            );
        };

        runFetchAll(false);

        if (refreshIntervalMs <= 0) {
            return () => {
                cancelled = true;
            };
        }

        const timer = window.setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            runFetchAll(true);
        }, refreshIntervalMs);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [enabled, normalizedExchanges, refreshIntervalMs, loadOne]);

    const getTicker = useCallback(
        (exchange: string, symbol: string): PairTickerData | null => {
            const key = normalizeExchangeKey(exchange);
            return lookupPairTicker(tickersByExchange[key], symbol);
        },
        [tickersByExchange]
    );

    const refreshExchange = useCallback(
        (exchange: string) => {
            void loadOne(exchange, true);
        },
        [loadOne]
    );

    return {
        tickersByExchange,
        loadingExchanges,
        getTicker,
        refreshExchange,
    };
}
