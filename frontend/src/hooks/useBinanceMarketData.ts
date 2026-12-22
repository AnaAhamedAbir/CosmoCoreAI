import { useState, useEffect, useRef, useCallback } from 'react';
import { isFloatingModalDragging, subscribeFloatingModalDragEnd } from '@/hooks/useFloatingModalDrag';

export type BinanceWsStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error';

export interface TokenData {
    symbol: string;
    base: string;
    quote: string;
    lastPrice: number;
    highPrice: number;
    lowPrice: number;
    priceChangePercent: number;
    quoteVolume: number;
    usdVolume: number;
    volatilityRangePct: number;
    hotScore: number;
    priceHistory: number[];
    upTicks: number;
    downTicks: number;
    buyPressure: number; // 0 to 100
}

export interface MarketBreadth {
    advancers: number;
    decliners: number;
    unchanged: number;
    total: number;
    advancerPct: number;
    totalUsdVolume: number;
}

export interface DashboardData {
    allTokens: TokenData[];
    gainers: TokenData[];
    losers: TokenData[];
    hot: TokenData[];
    newTokens: TokenData[];
    volume: TokenData[];
    breadth: MarketBreadth;
    isLoading: boolean;
    error: string | null;
    wsStatus: BinanceWsStatus;
    lastUpdated: number | null;
    dataSource: 'primary' | 'mirror';
    refresh: () => void;
}

const KNOWN_QUOTES = [
    'FDUSD',
    'USDT',
    'USDC',
    'TUSD',
    'BUSD',
    'USDP',
    'EURI',
    'BTC',
    'ETH',
    'BNB',
    'EUR',
    'TRY',
    'BRL',
    'JPY',
    'AUD',
    'GBP',
    'DAI',
    'AED',
    'PLN',
    'RON',
    'ARS',
    'ZAR',
    'UAH',
    'MXN',
    'COP',
    'CZK',
] as const;

const STABLE_OR_FIAT_ASSETS = new Set([
    'USDT',
    'USDC',
    'FDUSD',
    'TUSD',
    'BUSD',
    'USDP',
    'DAI',
    'EURI',
    'AEUR',
    'EUR',
    'USD1',
    'USDE',
    'RLUSD',
    'BFUSD',
    'TRY',
    'BRL',
    'JPY',
    'AUD',
    'GBP',
    'PLN',
    'RON',
    'ARS',
    'ZAR',
    'UAH',
    'MXN',
    'COP',
    'CZK',
    'AED',
]);

const USD_STABLE_QUOTES = new Set(['USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'USDP', 'DAI', 'USD1']);

const REST_ENDPOINTS: Array<{ url: string; source: 'primary' | 'mirror' }> = [
    { url: 'https://api.binance.com/api/v3/ticker/24hr', source: 'primary' },
    { url: 'https://data-api.binance.vision/api/v3/ticker/24hr', source: 'mirror' },
];

const WS_ENDPOINTS: Array<{ url: string; source: 'primary' | 'mirror' }> = [
    { url: 'wss://stream.binance.com:9443/ws/!miniTicker@arr', source: 'primary' },
    { url: 'wss://data-stream.binance.vision/ws/!miniTicker@arr', source: 'mirror' },
];

export function parseBinanceSymbol(symbol: string): { base: string; quote: string } {
    const upper = (symbol || '').toUpperCase().trim();
    for (const quote of KNOWN_QUOTES) {
        if (upper.endsWith(quote) && upper.length > quote.length) {
            return {
                base: upper.slice(0, upper.length - quote.length),
                quote,
            };
        }
    }
    return { base: upper, quote: 'USDT' };
}

export function isStableOrFiatPair(base: string, quote: string): boolean {
    return STABLE_OR_FIAT_ASSETS.has(base) && STABLE_OR_FIAT_ASSETS.has(quote);
}

const LEVERAGED_TOKEN_REGEX =
    /^(BTC|ETH|BNB|ADA|LINK|LTC|XRP|DOT|EOS|TRX|SUSHI|UNI|AAVE|SXP|FIL|YFI|1INCH|BCH|XLM)(UP|DOWN|BEAR|BULL)$/;

export function isLeveragedTokenBase(base: string): boolean {
    return LEVERAGED_TOKEN_REGEX.test(base);
}

const EMPTY_BREADTH: MarketBreadth = {
    advancers: 0,
    decliners: 0,
    unchanged: 0,
    total: 0,
    advancerPct: 50,
    totalUsdVolume: 0,
};

function computeValidTokens(allValues: TokenData[], baseMarket: string): TokenData[] {
    const minUsdVolume =
        baseMarket === 'BTC' || baseMarket === 'BNB' || baseMarket === 'FDUSD' || baseMarket === 'USDC'
            ? 50_000
            : 250_000;

    return allValues.filter((t) => {
        if (!Number.isFinite(t.lastPrice) || t.lastPrice <= 0) return false;
        if (!Number.isFinite(t.priceChangePercent)) return false;
        if (!Number.isFinite(t.usdVolume) || t.usdVolume < minUsdVolume) return false;
        if (isStableOrFiatPair(t.base, t.quote)) return false;
        if (isLeveragedTokenBase(t.base)) return false;
        return true;
    });
}

export function rankTokenSections(validTokens: TokenData[], limit = 15) {
    const gainers = [...validTokens]
        .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
        .slice(0, limit);

    const losers = [...validTokens]
        .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
        .slice(0, limit);

    const volume = [...validTokens]
        .sort((a, b) => b.usdVolume - a.usdVolume)
        .slice(0, limit);

    const megaBases = ['BTC', 'ETH', 'SOL', 'BNB'];
    const hotMega = validTokens
        .filter((t) => megaBases.includes(t.base))
        .sort((a, b) => {
            const rankDiff = megaBases.indexOf(a.base) - megaBases.indexOf(b.base);
            if (rankDiff !== 0) return rankDiff;
            return b.usdVolume - a.usdVolume;
        });

    // Deduplicate mega caps by base asset when viewing 'All' markets
    const seenMegaBases = new Set<string>();
    const uniqueMega: TokenData[] = [];
    for (const item of hotMega) {
        if (!seenMegaBases.has(item.base)) {
            seenMegaBases.add(item.base);
            uniqueMega.push(item);
        }
    }

    const hotTrending = [...validTokens]
        .filter((t) => !seenMegaBases.has(t.base))
        .sort((a, b) => b.hotScore - a.hotScore)
        .slice(0, limit);

    const hot = [...uniqueMega, ...hotTrending].slice(0, limit);

    // Mid-cap high volatility & momentum movers
    const midCapVolatile = [...validTokens]
        .filter((t) => t.usdVolume >= 500_000 && t.usdVolume <= 120_000_000)
        .sort((a, b) => {
            const scoreA = Math.abs(a.priceChangePercent) * 0.65 + a.volatilityRangePct * 0.35;
            const scoreB = Math.abs(b.priceChangePercent) * 0.65 + b.volatilityRangePct * 0.35;
            return scoreB - scoreA;
        })
        .slice(0, limit);

    const newTokens =
        midCapVolatile.length > 0
            ? midCapVolatile
            : [...validTokens]
                  .sort((a, b) => Math.abs(b.priceChangePercent) - Math.abs(a.priceChangePercent))
                  .slice(0, limit);

    return { gainers, losers, volume, hot, newTokens };
}

export const useBinanceMarketData = (isOpen: boolean, baseMarket: string = 'USDT'): DashboardData => {
    const [snapshot, setSnapshot] = useState<{
        allTokens: TokenData[];
        gainers: TokenData[];
        losers: TokenData[];
        hot: TokenData[];
        newTokens: TokenData[];
        volume: TokenData[];
        breadth: MarketBreadth;
        lastUpdated: number | null;
    }>({
        allTokens: [],
        gainers: [],
        losers: [],
        hot: [],
        newTokens: [],
        volume: [],
        breadth: EMPTY_BREADTH,
        lastUpdated: null,
    });

    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [wsStatus, setWsStatus] = useState<BinanceWsStatus>('idle');
    const [dataSource, setDataSource] = useState<'primary' | 'mirror'>('primary');
    const [refreshNonce, setRefreshNonce] = useState(0);

    const wsRef = useRef<WebSocket | null>(null);
    const lastUpdateRef = useRef<number>(0);
    const pendingFlushRef = useRef<boolean>(false);
    const dataMapRef = useRef<Map<string, TokenData>>(new Map());
    const quoteUsdRatesRef = useRef<Record<string, number>>({
        USDT: 1,
        USDC: 1,
        FDUSD: 1,
        TUSD: 1,
        BUSD: 1,
        USDP: 1,
        DAI: 1,
        USD1: 1,
        BTC: 90000,
        ETH: 3000,
        BNB: 600,
        EUR: 1.08,
        TRY: 0.028,
        BRL: 0.17,
        JPY: 0.0065,
        AUD: 0.65,
        GBP: 1.27,
    });

    const refresh = useCallback(() => {
        setRefreshNonce((n) => n + 1);
    }, []);

    useEffect(() => {
        if (!isOpen) {
            if (wsRef.current) {
                wsRef.current.onopen = null;
                wsRef.current.onmessage = null;
                wsRef.current.onerror = null;
                wsRef.current.onclose = null;
                wsRef.current.close();
                wsRef.current = null;
            }
            setWsStatus('idle');
            return;
        }

        let cancelled = false;
        let reconnectTimer: number | null = null;
        let reconnectAttempt = 0;
        let activeWsEndpointIdx = 0;
        const abortController = new AbortController();

        dataMapRef.current = new Map();
        lastUpdateRef.current = 0;
        pendingFlushRef.current = false;

        // Clear stale pairs from the previous baseMarket so switching USDT -> BTC never flashes wrong data
        setSnapshot({
            allTokens: [],
            gainers: [],
            losers: [],
            hot: [],
            newTokens: [],
            volume: [],
            breadth: EMPTY_BREADTH,
            lastUpdated: null,
        });
        setIsLoading(true);
        setError(null);
        setWsStatus('connecting');

        const getQuoteUsdRate = (quote: string): number => {
            if (USD_STABLE_QUOTES.has(quote)) return 1;
            return quoteUsdRatesRef.current[quote] ?? 1;
        };

        const updateQuoteRateFromSymbol = (symbol: string, lastPrice: number) => {
            if (!Number.isFinite(lastPrice) || lastPrice <= 0) return;
            if (symbol === 'BTCUSDT') quoteUsdRatesRef.current.BTC = lastPrice;
            else if (symbol === 'ETHUSDT') quoteUsdRatesRef.current.ETH = lastPrice;
            else if (symbol === 'BNBUSDT') quoteUsdRatesRef.current.BNB = lastPrice;
            else if (symbol === 'EURUSDT') quoteUsdRatesRef.current.EUR = lastPrice;
            else if (symbol === 'USDTTRY') quoteUsdRatesRef.current.TRY = 1 / lastPrice;
            else if (symbol === 'USDTBRL') quoteUsdRatesRef.current.BRL = 1 / lastPrice;
            else if (symbol === 'USDTJPY') quoteUsdRatesRef.current.JPY = 1 / lastPrice;
        };

        const matchesBaseMarket = (quote: string): boolean => {
            if (baseMarket === 'All') return true;
            return quote === baseMarket;
        };

        const flushDashboardState = () => {
            if (cancelled) return;
            const allValues = Array.from(dataMapRef.current.values());
            const validTokens = computeValidTokens(allValues, baseMarket);

            let advancers = 0;
            let decliners = 0;
            let unchanged = 0;
            let totalUsdVolume = 0;

            for (const token of validTokens) {
                if (token.priceChangePercent > 0.05) advancers++;
                else if (token.priceChangePercent < -0.05) decliners++;
                else unchanged++;
                totalUsdVolume += token.usdVolume;
            }

            const total = validTokens.length;
            const advancerPct = total > 0 ? Math.round((advancers / total) * 100) : 50;
            const ranked = rankTokenSections(validTokens, 12);

            setSnapshot({
                allTokens: validTokens,
                ...ranked,
                breadth: {
                    advancers,
                    decliners,
                    unchanged,
                    total,
                    advancerPct,
                    totalUsdVolume,
                },
                lastUpdated: Date.now(),
            });
            pendingFlushRef.current = false;
        };

        const unsubDragEnd = subscribeFloatingModalDragEnd(() => {
            if (!cancelled && pendingFlushRef.current) {
                flushDashboardState();
                lastUpdateRef.current = Date.now();
            }
        });

        const fetchInitialData = async (): Promise<boolean> => {
            let lastErrMessage = 'Unable to connect to Binance market feed';

            for (const endpoint of REST_ENDPOINTS) {
                if (cancelled) return false;
                try {
                    const response = await fetch(endpoint.url, {
                        signal: abortController.signal,
                    });
                    if (!response.ok) {
                        lastErrMessage = `Market feed HTTP ${response.status}`;
                        continue;
                    }
                    const result = await response.json();
                    if (!Array.isArray(result)) {
                        lastErrMessage = result?.msg || 'Unexpected market ticker payload';
                        continue;
                    }
                    if (cancelled) return false;

                    // First pass: capture USD reference rates for BTC/ETH/BNB/fiat quotes
                    for (const item of result) {
                        const lp = parseFloat(item.lastPrice);
                        if (Number.isFinite(lp) && lp > 0) {
                            updateQuoteRateFromSymbol(item.symbol, lp);
                        }
                    }

                    const initialMap = new Map<string, TokenData>();

                    for (const item of result) {
                        const { base, quote } = parseBinanceSymbol(item.symbol);
                        if (!matchesBaseMarket(quote)) continue;

                        const lastPrice = parseFloat(item.lastPrice);
                        const highPrice = parseFloat(item.highPrice);
                        const lowPrice = parseFloat(item.lowPrice);
                        const quoteVolume = parseFloat(item.quoteVolume);
                        const priceChangePercent = parseFloat(item.priceChangePercent);

                        if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;
                        if (!Number.isFinite(quoteVolume) || quoteVolume <= 0) continue;

                        const usdVolume = quoteVolume * getQuoteUsdRate(quote);
                        const safeHigh = Number.isFinite(highPrice) && highPrice > 0 ? highPrice : lastPrice;
                        const safeLow = Number.isFinite(lowPrice) && lowPrice > 0 ? lowPrice : lastPrice;
                        const volatilityRangePct = safeLow > 0 ? ((safeHigh - safeLow) / safeLow) * 100 : 0;

                        // Estimate initial buy pressure from intraday range position (0..100)
                        const rangeSpan = safeHigh - safeLow;
                        const initialPressure =
                            rangeSpan > 0
                                ? Math.max(12, Math.min(88, Math.round(((lastPrice - safeLow) / rangeSpan) * 100)))
                                : 50;

                        initialMap.set(item.symbol, {
                            symbol: item.symbol,
                            base,
                            quote,
                            lastPrice,
                            highPrice: safeHigh,
                            lowPrice: safeLow,
                            priceChangePercent: Number.isFinite(priceChangePercent) ? priceChangePercent : 0,
                            quoteVolume,
                            usdVolume,
                            volatilityRangePct,
                            hotScore: usdVolume * Math.abs(Number.isFinite(priceChangePercent) ? priceChangePercent : 0),
                            priceHistory: [lastPrice],
                            upTicks: 0,
                            downTicks: 0,
                            buyPressure: initialPressure,
                        });
                    }

                    dataMapRef.current = initialMap;
                    setDataSource(endpoint.source);
                    if (endpoint.source === 'mirror') {
                        activeWsEndpointIdx = 1;
                    }
                    setError(null);
                    setIsLoading(false);
                    flushDashboardState();
                    lastUpdateRef.current = Date.now();
                    return true;
                } catch (err: any) {
                    if (cancelled || err?.name === 'AbortError') return false;
                    lastErrMessage = err?.message || lastErrMessage;
                }
            }

            if (!cancelled) {
                setIsLoading(false);
                setError(lastErrMessage);
                setWsStatus('error');
            }
            return false;
        };

        const connectWebSocket = () => {
            if (cancelled) return;

            if (wsRef.current) {
                wsRef.current.onopen = null;
                wsRef.current.onmessage = null;
                wsRef.current.onerror = null;
                wsRef.current.onclose = null;
                wsRef.current.close();
                wsRef.current = null;
            }

            const endpoint = WS_ENDPOINTS[activeWsEndpointIdx % WS_ENDPOINTS.length];
            setWsStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

            let ws: WebSocket;
            try {
                ws = new WebSocket(endpoint.url);
            } catch {
                if (!cancelled) {
                    setWsStatus('error');
                }
                return;
            }

            ws.onopen = () => {
                if (cancelled) {
                    ws.close();
                    return;
                }
                reconnectAttempt = 0;
                setDataSource(endpoint.source);
                setWsStatus('live');
                setError(null);
            };

            ws.onmessage = (event) => {
                if (cancelled) return;
                let tickers: any;
                try {
                    tickers = JSON.parse(event.data);
                } catch {
                    return;
                }
                if (!Array.isArray(tickers)) return;

                let hasChanges = false;

                for (const t of tickers) {
                    const sym = t.s;
                    if (!sym) continue;
                    const currentPrice = parseFloat(t.c);
                    if (!Number.isFinite(currentPrice) || currentPrice <= 0) continue;

                    updateQuoteRateFromSymbol(sym, currentPrice);

                    const { base, quote } = parseBinanceSymbol(sym);
                    if (!matchesBaseMarket(quote)) continue;

                    const quoteVolume = parseFloat(t.q);
                    const openPrice = parseFloat(t.o);
                    const highPrice = parseFloat(t.h);
                    const lowPrice = parseFloat(t.l);
                    const priceChangePercent =
                        t.P !== undefined
                            ? parseFloat(t.P)
                            : openPrice > 0
                              ? ((currentPrice - openPrice) / openPrice) * 100
                              : 0;

                    if (!Number.isFinite(quoteVolume) || quoteVolume <= 0) continue;

                    const existing = dataMapRef.current.get(sym);
                    const priceHistory = existing ? [...existing.priceHistory] : [currentPrice];
                    let upTicks = existing ? existing.upTicks : 0;
                    let downTicks = existing ? existing.downTicks : 0;

                    if (existing && currentPrice !== existing.lastPrice) {
                        priceHistory.push(currentPrice);
                        if (priceHistory.length > 24) {
                            priceHistory.shift();
                        }
                        if (currentPrice > existing.lastPrice) upTicks++;
                        else downTicks++;

                        if (upTicks + downTicks > 100) {
                            upTicks = Math.floor(upTicks * 0.9);
                            downTicks = Math.floor(downTicks * 0.9);
                        }
                    }

                    const safeHigh = Number.isFinite(highPrice) && highPrice > 0 ? highPrice : existing?.highPrice ?? currentPrice;
                    const safeLow = Number.isFinite(lowPrice) && lowPrice > 0 ? lowPrice : existing?.lowPrice ?? currentPrice;
                    const volatilityRangePct = safeLow > 0 ? ((safeHigh - safeLow) / safeLow) * 100 : 0;
                    const usdVolume = quoteVolume * getQuoteUsdRate(quote);
                    const totalTicks = upTicks + downTicks;
                    const buyPressure =
                        totalTicks >= 3
                            ? Math.round((upTicks / totalTicks) * 100)
                            : existing?.buyPressure ?? 50;

                    dataMapRef.current.set(sym, {
                        symbol: sym,
                        base,
                        quote,
                        lastPrice: currentPrice,
                        highPrice: safeHigh,
                        lowPrice: safeLow,
                        priceChangePercent: Number.isFinite(priceChangePercent) ? priceChangePercent : 0,
                        quoteVolume,
                        usdVolume,
                        volatilityRangePct,
                        hotScore: usdVolume * Math.abs(Number.isFinite(priceChangePercent) ? priceChangePercent : 0),
                        priceHistory,
                        upTicks,
                        downTicks,
                        buyPressure,
                    });
                    hasChanges = true;
                }

                if (!hasChanges) return;

                if (isFloatingModalDragging()) {
                    pendingFlushRef.current = true;
                    return;
                }

                const now = Date.now();
                if (now - lastUpdateRef.current >= 1200) {
                    flushDashboardState();
                    lastUpdateRef.current = now;
                }
            };

            ws.onerror = () => {
                // Switch to fallback mirror on next reconnect
                activeWsEndpointIdx = (activeWsEndpointIdx + 1) % WS_ENDPOINTS.length;
            };

            ws.onclose = () => {
                if (cancelled) return;
                reconnectAttempt += 1;
                setWsStatus('reconnecting');
                const delayMs = Math.min(15_000, 2500 * Math.pow(1.5, Math.min(reconnectAttempt - 1, 4)));
                reconnectTimer = window.setTimeout(() => {
                    if (!cancelled) {
                        connectWebSocket();
                    }
                }, delayMs);
            };

            wsRef.current = ws;
        };

        fetchInitialData().then(() => {
            if (!cancelled) {
                connectWebSocket();
            }
        });

        return () => {
            cancelled = true;
            abortController.abort();
            unsubDragEnd();
            if (reconnectTimer !== null) {
                window.clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (wsRef.current) {
                wsRef.current.onopen = null;
                wsRef.current.onmessage = null;
                wsRef.current.onerror = null;
                wsRef.current.onclose = null;
                wsRef.current.close();
                wsRef.current = null;
            }
        };
    }, [isOpen, baseMarket, refreshNonce]);

    return {
        ...snapshot,
        isLoading,
        error,
        wsStatus,
        dataSource,
        refresh,
    };
};
