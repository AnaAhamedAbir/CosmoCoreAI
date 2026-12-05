import api from './api';

export interface PairTickerData {
    price: number;
    change24h: number;
    volume24h: number;
    open24h?: number;
}

export interface ExchangeTickerSnapshot {
    exchange: string;
    updatedAt: number;
    source: string;
    tickers: Record<string, PairTickerData>;
}

export type PairSortMode = 'default' | 'gainers' | 'losers' | 'volume';

const CLIENT_TTL_MS = 15_000;
const SINGLE_CLIENT_TTL_MS = 25_000;
const OANDA_CLIENT_TTL_MS = 45_000;

interface CacheEntry {
    fetchedAt: number;
    snapshot: ExchangeTickerSnapshot;
}

interface SingleCacheEntry {
    fetchedAt: number;
    ticker: PairTickerData;
}

const snapshotCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<ExchangeTickerSnapshot>>();
const singleTickerCache = new Map<string, SingleCacheEntry>();
const singleInflightRequests = new Map<string, Promise<PairTickerData | null>>();

export function normalizeExchangeKey(exchange: string): string {
    const raw = (exchange || '').trim().toLowerCase();
    if (raw === 'gateio') return 'gate';
    if (raw === 'huobi') return 'htx';
    if (raw === 'coinbasepro') return 'coinbase';
    return raw;
}

export function getCachedExchangeTickers(exchange: string): ExchangeTickerSnapshot | null {
    const key = normalizeExchangeKey(exchange);
    if (!key) return null;
    return snapshotCache.get(key)?.snapshot || null;
}

export async function fetchExchangeTickers(
    exchange: string,
    options?: { force?: boolean }
): Promise<ExchangeTickerSnapshot> {
    const key = normalizeExchangeKey(exchange);
    if (!key) {
        return { exchange: '', updatedAt: 0, source: 'empty', tickers: {} };
    }

    const ttl = key === 'oanda' ? OANDA_CLIENT_TTL_MS : CLIENT_TTL_MS;
    const cached = snapshotCache.get(key);
    const now = Date.now();

    if (!options?.force && cached && now - cached.fetchedAt < ttl) {
        return cached.snapshot;
    }

    const existingPromise = inflightRequests.get(key);
    if (existingPromise) {
        return existingPromise;
    }

    const reqPromise = (async (): Promise<ExchangeTickerSnapshot> => {
        try {
            const res = await api.get('/market-depth/tickers', {
                params: { exchange: key },
                timeout: 15000,
            });
            const data = res?.data || {};
            const rawTickers = data?.tickers && typeof data.tickers === 'object' ? data.tickers : {};
            const normalizedTickers: Record<string, PairTickerData> = {};

            for (const [sym, val] of Object.entries(rawTickers)) {
                if (!val || typeof val !== 'object') continue;
                const entry = val as Record<string, unknown>;
                const price = Number(entry.price);
                const change24h = Number(entry.change24h);
                const volume24h = Number(entry.volume24h ?? 0);
                if (Number.isFinite(price) && price > 0 && Number.isFinite(change24h)) {
                    normalizedTickers[sym.toUpperCase()] = {
                        price,
                        change24h,
                        volume24h: Number.isFinite(volume24h) && volume24h >= 0 ? volume24h : 0,
                    };
                }
            }

            const snapshot: ExchangeTickerSnapshot = {
                exchange: String(data.exchange || key),
                updatedAt: Number(data.updated_at || Math.floor(Date.now() / 1000)),
                source: String(data.source || 'api'),
                tickers: normalizedTickers,
            };

            if (Object.keys(normalizedTickers).length > 0) {
                snapshotCache.set(key, { fetchedAt: Date.now(), snapshot });
                return snapshot;
            }
            return cached ? cached.snapshot : snapshot;
        } catch (err) {
            if (cached) {
                return cached.snapshot;
            }
            throw err;
        } finally {
            inflightRequests.delete(key);
        }
    })();

    inflightRequests.set(key, reqPromise);
    return reqPromise;
}

export function getCachedSinglePairTicker(exchange: string, symbol: string): PairTickerData | null {
    const exKey = normalizeExchangeKey(exchange);
    const symKey = (symbol || '').trim().toUpperCase();
    if (!exKey || !symKey) return null;

    const single = singleTickerCache.get(`${exKey}:${symKey}`);
    const bulk = snapshotCache.get(exKey);
    const fromBulk = bulk ? lookupPairTicker(bulk.snapshot.tickers, symKey) : null;

    if (single && bulk && fromBulk) {
        return single.fetchedAt >= bulk.fetchedAt ? single.ticker : fromBulk;
    }
    if (single) return single.ticker;
    if (fromBulk) return fromBulk;
    return null;
}

export async function fetchSinglePairTicker(
    exchange: string,
    symbol: string,
    options?: { force?: boolean }
): Promise<PairTickerData | null> {
    const exKey = normalizeExchangeKey(exchange);
    const symKey = (symbol || '').trim().toUpperCase();
    if (!exKey || !symKey) return null;

    const ttl = exKey === 'oanda' ? OANDA_CLIENT_TTL_MS : SINGLE_CLIENT_TTL_MS;
    const now = Date.now();
    const compositeKey = `${exKey}:${symKey}`;

    if (!options?.force) {
        // 1. Reuse fresh bulk cache with 0 HTTP overhead if selector was opened recently
        const bulk = snapshotCache.get(exKey);
        if (bulk && now - bulk.fetchedAt < ttl) {
            const hit = lookupPairTicker(bulk.snapshot.tickers, symKey);
            if (hit) return hit;
        }
        // 2. Reuse fresh single-symbol cache
        const cached = singleTickerCache.get(compositeKey);
        if (cached && now - cached.fetchedAt < ttl) {
            return cached.ticker;
        }
    }

    const existingPromise = singleInflightRequests.get(compositeKey);
    if (existingPromise) {
        return existingPromise;
    }

    const reqPromise = (async (): Promise<PairTickerData | null> => {
        try {
            const res = await api.get('/market-depth/ticker', {
                params: { exchange: exKey, symbol: symKey },
                timeout: 10000,
            });
            const raw = res?.data?.ticker;
            if (raw && typeof raw === 'object') {
                const price = Number(raw.price);
                const change24h = Number(raw.change24h);
                const volume24h = Number(raw.volume24h ?? 0);
                const open24hRaw = Number(raw.open24h);
                if (Number.isFinite(price) && price > 0 && Number.isFinite(change24h)) {
                    const parsed: PairTickerData = {
                        price,
                        change24h,
                        volume24h: Number.isFinite(volume24h) && volume24h >= 0 ? volume24h : 0,
                        ...(Number.isFinite(open24hRaw) && open24hRaw > 0
                            ? { open24h: open24hRaw }
                            : {}),
                    };
                    singleTickerCache.set(compositeKey, { fetchedAt: Date.now(), ticker: parsed });
                    return parsed;
                }
            }
            return getCachedSinglePairTicker(exKey, symKey);
        } catch {
            return getCachedSinglePairTicker(exKey, symKey);
        } finally {
            singleInflightRequests.delete(compositeKey);
        }
    })();

    singleInflightRequests.set(compositeKey, reqPromise);
    return reqPromise;
}

export function lookupPairTicker(
    tickers: Record<string, PairTickerData> | undefined,
    symbol: string
): PairTickerData | null {
    if (!tickers || !symbol) return null;
    const upper = symbol.trim().toUpperCase();
    if (tickers[upper]) return tickers[upper];

    // Fallback for minor slash/underscore formatting differences (e.g. OANDA EUR_USD vs EUR/USD)
    const slashNorm = upper.replace('_', '/');
    if (tickers[slashNorm]) return tickers[slashNorm];

    return null;
}

export function formatTickerPrice(price: number, isForex = false): string {
    if (!Number.isFinite(price) || price <= 0) return '--';
    if (isForex) {
        return price >= 50 ? price.toFixed(3) : price.toFixed(5);
    }
    if (price >= 10000) {
        return price.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    if (price >= 100) {
        return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    if (price >= 1) {
        return price.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
    }
    if (price >= 0.01) {
        return price.toFixed(4);
    }
    if (price >= 0.0001) {
        return price.toFixed(6);
    }
    return price.toExponential(2);
}

export function computeLiveChangePercent(
    ticker: PairTickerData | null,
    livePrice?: number | null
): number | null {
    if (!ticker) return null;
    if (livePrice && Number.isFinite(livePrice) && livePrice > 0) {
        let anchorOpen = ticker.open24h;
        if (!anchorOpen || !Number.isFinite(anchorOpen) || anchorOpen <= 0) {
            const denom = 1 + ticker.change24h / 100;
            if (denom > 1e-6 && ticker.price > 0) {
                anchorOpen = ticker.price / denom;
            }
        }
        if (anchorOpen && Number.isFinite(anchorOpen) && anchorOpen > 0) {
            const livePct = ((livePrice - anchorOpen) / anchorOpen) * 100;
            if (Number.isFinite(livePct)) return livePct;
        }
    }
    return Number.isFinite(ticker.change24h) ? ticker.change24h : null;
}

export function formatChangePercent(change24h: number): string {
    if (!Number.isFinite(change24h)) return '--';
    const abs = Math.abs(change24h);
    const decimals = abs >= 100 ? 1 : 2;
    const sign = change24h > 0 ? '+' : '';
    return `${sign}${change24h.toFixed(decimals)}%`;
}

export function formatCompactQuoteVolume(volume24h: number): string {
    if (!Number.isFinite(volume24h) || volume24h <= 0) return '--';
    if (volume24h >= 1_000_000_000) return `$${(volume24h / 1_000_000_000).toFixed(2)}B`;
    if (volume24h >= 1_000_000) return `$${(volume24h / 1_000_000).toFixed(1)}M`;
    if (volume24h >= 1_000) return `$${(volume24h / 1_000).toFixed(1)}K`;
    return `$${volume24h.toFixed(0)}`;
}
