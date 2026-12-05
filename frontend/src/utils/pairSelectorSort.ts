import type { PairSortMode, PairTickerData } from '@/services/exchangeTickers';

export const MIN_LIQUID_QUOTE_VOLUME = 5_000_000; // $5M 24h quote volume threshold for Wallhunter L2 walls
export const LIQUID_FILTER_STORAGE_KEY = 'cosmo_selector_liquid_only_v1';

export interface PairRowEntry {
    exchange: string;
    symbol: string;
}

export interface FilterAndSortPairsOptions {
    sourceRows: PairRowEntry[];
    searchQuery: string;
    activeTab: 'all' | 'favorites' | 'spot' | 'futures';
    sortMode: PairSortMode;
    liquidOnly: boolean;
    isForexVenue: boolean;
    maxVisible: number;
    isFavorited: (exchange: string, symbol: string) => boolean;
    getTicker: (exchange: string, symbol: string) => PairTickerData | null;
}

export interface FilterAndSortPairsResult {
    visibleRows: PairRowEntry[];
    totalMatchingCount: number;
    filteredOutByLiquidityCount: number;
}

const MAJOR_PAIRS = [
    'BTC/USDT',
    'BTC/USDT:USDT',
    'ETH/USDT',
    'ETH/USDT:USDT',
    'SOL/USDT',
    'SOL/USDT:USDT',
    'DOGE/USDT',
    'DOGE/USDT:USDT',
    'EUR/USD',
    'GBP/USD',
    'USD/JPY',
];

export function normalizeSearchToken(value: string): string {
    return value.toLowerCase().replace(/[\s/_\-:]+/g, '');
}

export function loadLiquidOnlyPref(): boolean {
    if (typeof window === 'undefined') return false;
    try {
        return localStorage.getItem(LIQUID_FILTER_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

export function saveLiquidOnlyPref(enabled: boolean): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(LIQUID_FILTER_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {}
}

function compareBySortMode(
    a: PairRowEntry,
    b: PairRowEntry,
    sortMode: PairSortMode,
    getTicker: (exchange: string, symbol: string) => PairTickerData | null
): number {
    if (sortMode === 'default') return 0;
    const ta = getTicker(a.exchange, a.symbol);
    const tb = getTicker(b.exchange, b.symbol);
    if (sortMode === 'gainers') {
        const va = ta ? ta.change24h : -Infinity;
        const vb = tb ? tb.change24h : -Infinity;
        if (va !== vb) return vb - va;
    } else if (sortMode === 'losers') {
        const va = ta ? ta.change24h : Infinity;
        const vb = tb ? tb.change24h : Infinity;
        if (va !== vb) return va - vb;
    } else if (sortMode === 'volume') {
        const va = ta ? ta.volume24h : -1;
        const vb = tb ? tb.volume24h : -1;
        if (va !== vb) return vb - va;
    }
    return 0;
}

/**
 * Pure modular filter + liquidity gate + sort pipeline for HeatmapSymbolSelector.
 */
export function filterAndSortPairs(options: FilterAndSortPairsOptions): FilterAndSortPairsResult {
    const {
        sourceRows,
        searchQuery,
        activeTab,
        sortMode,
        liquidOnly,
        isForexVenue,
        maxVisible,
        isFavorited,
        getTicker,
    } = options;

    const qRaw = searchQuery.trim().toLowerCase();
    const qCompact = normalizeSearchToken(qRaw);
    const wantsPerp = qRaw.includes('perp') || qRaw.includes('fut');
    const qClean = qCompact.replace(/(perp|fut)$/g, '');

    // 1. Apply text search filter
    let matched = qRaw
        ? sourceRows.filter((row) => {
              const symLower = row.symbol.toLowerCase();
              const symCompact = normalizeSearchToken(row.symbol);
              const baseSym = row.symbol.split('/')[0]?.toLowerCase() || '';
              if (wantsPerp && !row.symbol.includes(':')) return false;
              if (!qClean) return true;
              return (
                  symLower.includes(qRaw) ||
                  symCompact.includes(qClean) ||
                  baseSym.startsWith(qClean) ||
                  (activeTab === 'favorites' && row.exchange.toLowerCase().includes(qRaw))
              );
          })
        : [...sourceRows];

    // 2. Apply Liquid Only ($5M+ 24h Quote Volume) gate when enabled (Crypto venues only; never hides FX)
    let filteredOutByLiquidityCount = 0;
    if (liquidOnly && !isForexVenue && activeTab !== 'favorites') {
        // Check sourceRows (not narrowed matches) so $0-volume coins don't bypass the gate after search
        const hasAnyVolumeData = sourceRows.some((r) => {
            const t = getTicker(r.exchange, r.symbol);
            return Boolean(t && t.volume24h > 0);
        });
        if (hasAnyVolumeData) {
            const beforeLen = matched.length;
            matched = matched.filter((r) => {
                if (r.exchange.toLowerCase() === 'oanda') return true;
                const t = getTicker(r.exchange, r.symbol);
                return Boolean(t && t.volume24h >= MIN_LIQUID_QUOTE_VOLUME);
            });
            filteredOutByLiquidityCount = beforeLen - matched.length;
        }
    }

    // 3. Apply sorting
    if (qRaw) {
        matched.sort((a, b) => {
            const sortDiff = compareBySortMode(a, b, sortMode, getTicker);
            if (sortDiff !== 0) return sortDiff;
            const aBase = (a.symbol.split('/')[0] || '').toLowerCase();
            const bBase = (b.symbol.split('/')[0] || '').toLowerCase();
            const aExact = aBase === qClean ? 0 : aBase.startsWith(qClean) ? 1 : 2;
            const bExact = bBase === qClean ? 0 : bBase.startsWith(qClean) ? 1 : 2;
            if (aExact !== bExact) return aExact - bExact;
            const aUsdt = a.symbol.includes('/USDT') ? 0 : 1;
            const bUsdt = b.symbol.includes('/USDT') ? 0 : 1;
            if (aUsdt !== bUsdt) return aUsdt - bUsdt;
            return a.symbol.localeCompare(b.symbol);
        });
    } else if (sortMode !== 'default') {
        matched.sort((a, b) => {
            const sortDiff = compareBySortMode(a, b, sortMode, getTicker);
            if (sortDiff !== 0) return sortDiff;
            return a.symbol.localeCompare(b.symbol);
        });
    } else if (activeTab !== 'favorites') {
        matched.sort((a, b) => {
            const aFav = isFavorited(a.exchange, a.symbol) ? 0 : 1;
            const bFav = isFavorited(b.exchange, b.symbol) ? 0 : 1;
            if (aFav !== bFav) return aFav - bFav;
            const aMaj = MAJOR_PAIRS.indexOf(a.symbol);
            const bMaj = MAJOR_PAIRS.indexOf(b.symbol);
            if (aMaj !== -1 || bMaj !== -1) {
                return (aMaj === -1 ? 999 : aMaj) - (bMaj === -1 ? 999 : bMaj);
            }
            return a.symbol.localeCompare(b.symbol);
        });
    }

    return {
        visibleRows: matched.slice(0, maxVisible),
        totalMatchingCount: matched.length,
        filteredOutByLiquidityCount,
    };
}
