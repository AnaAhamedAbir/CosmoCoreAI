import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    GripVertical,
    X,
    TrendingUp,
    TrendingDown,
    Flame,
    Sparkles,
    BarChart2,
    Search,
    Activity,
    ZoomIn,
    RefreshCw,
    RotateCcw,
    Star,
    LayoutGrid,
    AlertTriangle,
    Wifi,
    WifiOff,
    ArrowUpDown,
} from 'lucide-react';
import {
    useBinanceMarketData,
    rankTokenSections,
    TokenData,
} from '../hooks/useBinanceMarketData';
import { useMarketStore } from '../store/marketStore';
import { useFloatingModalDrag } from '../hooks/useFloatingModalDrag';
import { useDeviceProfile } from '../hooks/useDeviceProfile';
import { MobileCenteredModal } from './features/market/orderflow/MobileWallHunterShell';

interface TopTokensModalProps {
    isOpen: boolean;
    onClose: () => void;
    activeSymbol?: string;
    targetChartLabel?: string;
    onSelectSymbol?: (formattedSymbol: string) => void;
}

type SectorKey = 'All' | 'AI' | 'Meme' | 'Layer 1' | 'DeFi' | 'RWA' | 'Gaming';
type ViewTab = 'overview' | 'gainers' | 'losers' | 'hot' | 'newTokens' | 'volume' | 'watchlist';
type SortField = 'rank' | 'price' | 'change' | 'volume' | 'pressure';

const SECTORS: Record<SectorKey, Set<string>> = {
    All: new Set(),
    AI: new Set([
        'TAO', 'FET', 'RENDER', 'NEAR', 'WLD', 'GRT', 'AR', 'ICP', 'VIRTUAL',
        'AKT', 'THETA', 'ROSE', 'IO', 'ARKM', 'FIL', 'AI', 'AIXBT', 'CGPT', 'PHB',
    ]),
    Meme: new Set([
        'DOGE', 'SHIB', 'PEPE', 'WIF', 'BONK', 'FLOKI', 'BOME', 'PENGU',
        'TRUMP', 'MEME', 'PNUT', 'NEIRO', 'PEOPLE', 'TURBO', '1000SATS', 'ORDI', 'ACT',
    ]),
    'Layer 1': new Set([
        'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'AVAX', 'SUI', 'TON',
        'DOT', 'APT', 'SEI', 'INJ', 'TIA', 'HBAR', 'ATOM', 'TRX', 'LTC', 'KAS', 'ALGO',
    ]),
    DeFi: new Set([
        'UNI', 'AAVE', 'LDO', 'ENA', 'PENDLE', 'CRV', 'RUNE', 'CAKE', 'COMP',
        'DYDX', 'JUP', 'RAY', 'SNX', 'SUSHI', 'GMX', 'SKY', 'MORPHO', 'EIGEN', 'ETHFI',
    ]),
    RWA: new Set([
        'ONDO', 'LINK', 'OM', 'POLYX', 'TRU', 'RSR', 'VET', 'XLM', 'QNT', 'HBAR', 'PENDLE',
    ]),
    Gaming: new Set([
        'IMX', 'GALA', 'AXS', 'SAND', 'MANA', 'BEAMX', 'PIXEL', 'RONIN',
        'SUPER', 'ILV', 'PORTAL', 'YGG', 'NOT', 'HMSTR', 'MAGIC',
    ]),
};

const MARKET_QUOTES = ['USDT', 'USDC', 'FDUSD', 'BTC', 'BNB', 'All'] as const;
const USD_QUOTES = new Set(['USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'USDP', 'DAI', 'USD1']);
const WATCHLIST_STORAGE_KEY = 'cosmo_top_tokens_watchlist_v1';

interface MagnifiedTarget {
    token: TokenData;
    listTitle: string;
    rank: number;
    accentColor: string;
    x: number;
    y: number;
}

function formatTokenPrice(price: number, quote: string): string {
    if (!Number.isFinite(price) || price <= 0) return '—';
    const isUsd = USD_QUOTES.has(quote);
    const prefix = isUsd ? '$' : quote === 'EUR' ? '€' : '';

    let formatted: string;
    if (price >= 1000) {
        formatted = price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    } else if (price >= 1) {
        formatted = price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    } else if (price >= 0.01) {
        formatted = price.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 5 });
    } else if (price >= 0.0001) {
        formatted = price.toFixed(6);
    } else {
        formatted = price.toFixed(8);
    }

    return prefix ? `${prefix}${formatted}` : `${formatted} ${quote}`;
}

function formatCompactUsd(amount: number): string {
    if (!Number.isFinite(amount) || amount <= 0) return '$0';
    if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
    if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
    if (amount >= 1_000) return `$${(amount / 1_000).toFixed(0)}K`;
    return `$${amount.toFixed(0)}`;
}

function normalizePairForCompare(sym?: string): string {
    if (!sym) return '';
    return sym.split(':')[0].replace('/', '').toUpperCase().trim();
}

function loadWatchlist(): string[] {
    try {
        const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
        if (!raw) return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return parsed.filter((item): item is string => typeof item === 'string');
        }
    } catch {
        // Ignore storage read errors
    }
    return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
}

export const TopTokensModal: React.FC<TopTokensModalProps> = ({
    isOpen,
    onClose,
    activeSymbol,
    targetChartLabel,
    onSelectSymbol,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [sector, setSector] = useState<SectorKey>('All');
    const [baseMarket, setBaseMarket] = useState<string>('USDT');
    const [activeView, setActiveView] = useState<ViewTab>('overview');
    const [sortField, setSortField] = useState<SortField>('rank');
    const [sortAsc, setSortAsc] = useState(false);
    const [isMagnifyMode, setIsMagnifyMode] = useState(false);
    const [magnifier, setMagnifier] = useState<MagnifiedTarget | null>(null);
    const [watchlist, setWatchlist] = useState<string[]>(loadWatchlist);

    const { isThermalGuardActive, isPhoneMobileUI } = useDeviceProfile();
    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen,
        storageKey: 'cosmo_top_tokens_modal_pos_v1',
        defaultWidth: 740,
        defaultHeight: 740,
        maxCapHeight: 800,
        compactMaxCapHeight: 700,
        disabled: isPhoneMobileUI,
    });

    const data = useBinanceMarketData(isOpen, baseMarket);
    const { globalSymbol, setGlobalSymbol } = useMarketStore();

    const normalizedActiveSymbol = useMemo(
        () => normalizePairForCompare(activeSymbol || globalSymbol),
        [activeSymbol, globalSymbol]
    );

    const watchlistSet = useMemo(() => new Set(watchlist), [watchlist]);

    const toggleWatchlist = useCallback((symbol: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setWatchlist((prev) => {
            const exists = prev.includes(symbol);
            const next = exists ? prev.filter((s) => s !== symbol) : [symbol, ...prev].slice(0, 40);
            try {
                localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(next));
            } catch {
                // Ignore storage write errors
            }
            return next;
        });
    }, []);

    // Filter ENTIRE market BEFORE ranking (fixes the pre-sliced Top 10 search/sector bug!)
    const filteredMarketTokens = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const sectorSet = SECTORS[sector];

        return data.allTokens.filter((token) => {
            if (sector !== 'All' && !sectorSet.has(token.base)) return false;
            if (!q) return true;
            const pairLabel = `${token.base}/${token.quote}`.toLowerCase();
            return (
                token.symbol.toLowerCase().includes(q) ||
                token.base.toLowerCase().includes(q) ||
                pairLabel.includes(q)
            );
        });
    }, [data.allTokens, searchQuery, sector]);

    const rankedSections = useMemo(
        () => rankTokenSections(filteredMarketTokens, activeView === 'overview' ? 12 : 40),
        [filteredMarketTokens, activeView]
    );

    const watchlistTokens = useMemo(() => {
        return filteredMarketTokens
            .filter((t) => watchlistSet.has(t.symbol))
            .sort((a, b) => b.usdVolume - a.usdVolume);
    }, [filteredMarketTokens, watchlistSet]);

    const listSections = useMemo(
        () => [
            {
                key: 'gainers' as const,
                title: 'Top Gainers',
                shortTitle: 'Gainers',
                tokens: rankedSections.gainers,
                icon: TrendingUp,
                badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
                iconClass: 'text-emerald-600 dark:text-emerald-400',
                accentColor: 'text-emerald-600 dark:text-emerald-400',
            },
            {
                key: 'losers' as const,
                title: 'Top Losers',
                shortTitle: 'Losers',
                tokens: rankedSections.losers,
                icon: TrendingDown,
                badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
                iconClass: 'text-rose-600 dark:text-rose-400',
                accentColor: 'text-rose-600 dark:text-rose-400',
            },
            {
                key: 'hot' as const,
                title: 'Hot Momentum',
                shortTitle: 'Hot',
                tokens: rankedSections.hot,
                icon: Flame,
                badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
                iconClass: 'text-amber-600 dark:text-amber-400',
                accentColor: 'text-amber-600 dark:text-amber-400',
            },
            {
                key: 'newTokens' as const,
                title: 'High Volatility',
                shortTitle: 'Volatile',
                tokens: rankedSections.newTokens,
                icon: Sparkles,
                badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
                iconClass: 'text-violet-600 dark:text-violet-400',
                accentColor: 'text-violet-600 dark:text-violet-400',
            },
            {
                key: 'volume' as const,
                title: 'Highest 24h Volume',
                shortTitle: 'Volume',
                tokens: rankedSections.volume,
                icon: BarChart2,
                badgeClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
                iconClass: 'text-cyan-600 dark:text-cyan-400',
                accentColor: 'text-cyan-600 dark:text-cyan-400',
            },
        ],
        [rankedSections]
    );

    const focusedTableTokens = useMemo(() => {
        if (activeView === 'overview') return [];
        const baseList =
            activeView === 'watchlist'
                ? watchlistTokens
                : listSections.find((s) => s.key === activeView)?.tokens ?? [];

        if (sortField === 'rank') return baseList;
        const sorted = [...baseList].sort((a, b) => {
            let diff = 0;
            if (sortField === 'price') diff = a.lastPrice - b.lastPrice;
            else if (sortField === 'change') diff = a.priceChangePercent - b.priceChangePercent;
            else if (sortField === 'volume') diff = a.usdVolume - b.usdVolume;
            else if (sortField === 'pressure') diff = a.buyPressure - b.buyPressure;
            return sortAsc ? diff : -diff;
        });
        return sorted;
    }, [activeView, watchlistTokens, listSections, sortField, sortAsc]);

    const tokenLookupMap = useMemo(() => {
        const map = new Map<string, { token: TokenData; listTitle: string; rank: number; accentColor: string }>();
        listSections.forEach((sec) => {
            sec.tokens.forEach((tok, idx) => {
                map.set(`${sec.key}:${tok.symbol}`, {
                    token: tok,
                    listTitle: sec.title,
                    rank: idx + 1,
                    accentColor: sec.accentColor,
                });
            });
        });
        watchlistTokens.forEach((tok, idx) => {
            map.set(`watchlist:${tok.symbol}`, {
                token: tok,
                listTitle: 'Watchlist',
                rank: idx + 1,
                accentColor: 'text-amber-500 dark:text-amber-400',
            });
        });
        return map;
    }, [listSections, watchlistTokens]);

    const gridContainerRef = useRef<HTMLDivElement>(null);
    const longPressTimerRef = useRef<number | null>(null);
    const didMagnifyTimerRef = useRef<number | null>(null);
    const magnifierRafRef = useRef<number | null>(null);
    const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
    const isMagnifyingRef = useRef(false);
    const didMagnifyRef = useRef(false);
    const isMagnifyModeRef = useRef(isMagnifyMode);
    isMagnifyModeRef.current = isMagnifyMode;

    const tokenLookupRef = useRef(tokenLookupMap);
    tokenLookupRef.current = tokenLookupMap;

    const clearLongPressTimer = useCallback(() => {
        if (longPressTimerRef.current !== null) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }, []);

    const updateMagnifierAtPoint = useCallback((clientX: number, clientY: number) => {
        if (typeof document === 'undefined') return false;
        const el = document.elementFromPoint(clientX, clientY)?.closest('[data-token-symbol]') as HTMLElement | null;
        if (!el) return false;
        const sym = el.dataset.tokenSymbol;
        const listKey = el.dataset.tokenList;
        if (!sym || !listKey) return false;
        const entry = tokenLookupRef.current.get(`${listKey}:${sym}`);
        if (!entry) return false;
        setMagnifier({
            token: entry.token,
            listTitle: entry.listTitle,
            rank: entry.rank,
            accentColor: entry.accentColor,
            x: clientX,
            y: clientY,
        });
        return true;
    }, []);

    const scheduleMagnifierUpdate = useCallback(
        (clientX: number, clientY: number) => {
            if (magnifierRafRef.current !== null) return;
            magnifierRafRef.current = requestAnimationFrame(() => {
                magnifierRafRef.current = null;
                updateMagnifierAtPoint(clientX, clientY);
            });
        },
        [updateMagnifierAtPoint]
    );

    const stopMagnifying = useCallback(() => {
        clearLongPressTimer();
        pointerStartRef.current = null;
        if (magnifierRafRef.current !== null) {
            cancelAnimationFrame(magnifierRafRef.current);
            magnifierRafRef.current = null;
        }
        if (isMagnifyingRef.current) {
            isMagnifyingRef.current = false;
            didMagnifyRef.current = true;
            if (didMagnifyTimerRef.current !== null) {
                window.clearTimeout(didMagnifyTimerRef.current);
            }
            didMagnifyTimerRef.current = window.setTimeout(() => {
                didMagnifyRef.current = false;
                didMagnifyTimerRef.current = null;
            }, 320);
        }
        setMagnifier(null);
    }, [clearLongPressTimer]);

    // Global mouseup / blur / Escape cleanup (prevents stuck magnifier & supports keyboard Escape)
    useEffect(() => {
        if (!isOpen) return;

        const handleWindowMouseUp = () => {
            if (isMagnifyingRef.current || longPressTimerRef.current !== null) {
                stopMagnifying();
            }
        };
        const handleWindowBlur = () => {
            stopMagnifying();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };

        window.addEventListener('mouseup', handleWindowMouseUp);
        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            window.removeEventListener('mouseup', handleWindowMouseUp);
            window.removeEventListener('blur', handleWindowBlur);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, onClose, stopMagnifying]);

    // Native non-passive touch listeners so touch-and-hold magnifier locks scroll cleanly on tablets
    useEffect(() => {
        const gridEl = gridContainerRef.current;
        if (!isOpen || !gridEl) return;

        const onTouchStart = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            const touch = e.touches[0];
            const tokenEl = (e.target as HTMLElement | null)?.closest('[data-token-symbol]') as HTMLElement | null;
            if (!tokenEl) return;

            pointerStartRef.current = { x: touch.clientX, y: touch.clientY };
            clearLongPressTimer();

            if (isMagnifyModeRef.current) {
                isMagnifyingRef.current = true;
                updateMagnifierAtPoint(touch.clientX, touch.clientY);
                return;
            }

            longPressTimerRef.current = window.setTimeout(() => {
                isMagnifyingRef.current = true;
                updateMagnifierAtPoint(touch.clientX, touch.clientY);
            }, 220);
        };

        const onTouchMove = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            const touch = e.touches[0];

            if (isMagnifyingRef.current) {
                if (e.cancelable) e.preventDefault();
                scheduleMagnifierUpdate(touch.clientX, touch.clientY);
                return;
            }

            if (pointerStartRef.current) {
                const dx = touch.clientX - pointerStartRef.current.x;
                const dy = touch.clientY - pointerStartRef.current.y;
                if (Math.hypot(dx, dy) > 14) {
                    clearLongPressTimer();
                    pointerStartRef.current = null;
                }
            }
        };

        const onTouchEndOrCancel = () => {
            stopMagnifying();
        };

        gridEl.addEventListener('touchstart', onTouchStart, { passive: true });
        gridEl.addEventListener('touchmove', onTouchMove, { passive: false });
        gridEl.addEventListener('touchend', onTouchEndOrCancel);
        gridEl.addEventListener('touchcancel', onTouchEndOrCancel);

        return () => {
            clearLongPressTimer();
            gridEl.removeEventListener('touchstart', onTouchStart);
            gridEl.removeEventListener('touchmove', onTouchMove);
            gridEl.removeEventListener('touchend', onTouchEndOrCancel);
            gridEl.removeEventListener('touchcancel', onTouchEndOrCancel);
        };
    }, [isOpen, clearLongPressTimer, updateMagnifierAtPoint, scheduleMagnifierUpdate, stopMagnifying]);

    // Cleanup timers on close or unmount
    useEffect(() => {
        if (!isOpen) {
            stopMagnifying();
        }
        return () => {
            clearLongPressTimer();
            if (didMagnifyTimerRef.current !== null) {
                window.clearTimeout(didMagnifyTimerRef.current);
                didMagnifyTimerRef.current = null;
            }
            if (magnifierRafRef.current !== null) {
                cancelAnimationFrame(magnifierRafRef.current);
                magnifierRafRef.current = null;
            }
        };
    }, [isOpen, clearLongPressTimer, stopMagnifying]);

    const handleTokenClick = useCallback(
        (token: TokenData) => {
            if (didMagnifyRef.current || isMagnifyingRef.current) return;
            const formatted = `${token.base}/${token.quote}`;
            if (onSelectSymbol) {
                onSelectSymbol(formatted);
            } else {
                setGlobalSymbol(formatted);
            }
            onClose();
        },
        [onSelectSymbol, setGlobalSymbol, onClose]
    );

    const handleSortClick = useCallback(
        (field: SortField) => {
            if (sortField === field) {
                setSortAsc((prev) => !prev);
            } else {
                setSortField(field);
                setSortAsc(false);
            }
        },
        [sortField]
    );

    if (!isOpen || typeof document === 'undefined') return null;

    const renderSparkline = (history: number[], isPositive: boolean, width = 44, height = 16) => {
        if (!history || history.length < 2) {
            return (
                <svg width={width} height={height} className="shrink-0 opacity-45">
                    <line
                        x1="0"
                        y1={height / 2}
                        x2={width}
                        y2={height / 2}
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeDasharray="2,2"
                    />
                </svg>
            );
        }
        const min = Math.min(...history);
        const max = Math.max(...history);
        const range = max - min || 1;
        const strokeColor = isPositive ? '#10b981' : '#f43f5e';
        const fillColor = isPositive ? 'rgba(16, 185, 129, 0.14)' : 'rgba(244, 63, 94, 0.14)';
        const pad = 2;
        const linePoints = history
            .map(
                (val, i) =>
                    `${((i / (history.length - 1)) * width).toFixed(1)},${(
                        height -
                        pad -
                        ((val - min) / range) * (height - pad * 2)
                    ).toFixed(1)}`
            )
            .join(' ');
        const areaPoints = `${linePoints} ${width},${height} 0,${height}`;

        return (
            <svg width={width} height={height} className="shrink-0 overflow-visible">
                <polygon points={areaPoints} fill={fillColor} />
                <polyline
                    points={linePoints}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={width > 80 ? '2' : '1.4'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        );
    };

    const renderMagnifierOverlay = () => {
        if (!magnifier) return null;
        const { token, listTitle, rank, accentColor, x, y } = magnifier;
        const isPositive = token.priceChangePercent >= 0;
        const buyPct = Math.round(token.buyPressure ?? 50);
        const sellPct = 100 - buyPct;
        const rangeSpan = token.highPrice - token.lowPrice;
        const rangePositionPct =
            rangeSpan > 0
                ? Math.max(2, Math.min(98, Math.round(((token.lastPrice - token.lowPrice) / rangeSpan) * 100)))
                : 50;

        const winW = window.visualViewport?.width || window.innerWidth;
        const winH = window.visualViewport?.height || window.innerHeight;
        const lensW = Math.min(324, winW - 20);
        const lensH = 236;
        const left = Math.max(10, Math.min(winW - lensW - 10, Math.round(x - lensW / 2)));
        const top =
            y - lensH - 32 >= 10
                ? Math.round(y - lensH - 32)
                : Math.min(winH - lensH - 10, Math.round(y + 38));

        return createPortal(
            <div
                style={{ left: `${left}px`, top: `${top}px`, width: `${lensW}px` }}
                className="fixed z-[100020] pointer-events-none select-none rounded-2xl border border-slate-300/90 dark:border-cyan-400/45 bg-white/95 dark:bg-[#070B14]/95 shadow-[0_24px_60px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.06)] backdrop-blur-2xl overflow-hidden"
            >
                <div className="h-[2px] w-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-blue-500" />
                <div className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-mono font-bold uppercase tracking-wider">
                            <ZoomIn className="w-3 h-3" />
                            2.2x Inspector
                        </span>
                        <span className={`text-[10.5px] font-mono font-bold ${accentColor}`}>
                            #{rank} · {listTitle}
                        </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-1 min-w-0">
                            <span className="text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                                {token.base}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                                /{token.quote}
                            </span>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                            <div className="text-base font-mono font-bold text-slate-900 dark:text-white leading-tight">
                                {formatTokenPrice(token.lastPrice, token.quote)}
                            </div>
                            <div
                                className={`inline-flex items-center gap-0.5 text-xs font-mono font-bold ${
                                    isPositive
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                                <span>
                                    {isPositive ? '+' : ''}
                                    {token.priceChangePercent.toFixed(2)}%
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-center py-1.5 px-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07]">
                        {renderSparkline(token.priceHistory, isPositive, 272, 42)}
                    </div>

                    {/* 24h High/Low Range + Volume */}
                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
                        <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06]">
                            <div className="text-[8.5px] text-slate-500 uppercase">24h Low</div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {formatTokenPrice(token.lowPrice, token.quote)}
                            </div>
                        </div>
                        <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06]">
                            <div className="text-[8.5px] text-slate-500 uppercase">24h High</div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {formatTokenPrice(token.highPrice, token.quote)}
                            </div>
                        </div>
                        <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06]">
                            <div className="text-[8.5px] text-slate-500 uppercase">24h Vol</div>
                            <div className="font-semibold text-cyan-700 dark:text-cyan-300 truncate">
                                {formatCompactUsd(token.usdVolume)}
                            </div>
                        </div>
                    </div>

                    {/* Intraday Range + Buy/Sell Flow */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono font-bold tabular-nums">
                            <span className="text-emerald-600 dark:text-emerald-400">BUY FLOW {buyPct}%</span>
                            <span className="text-slate-400 text-[8.5px]">RANGE {rangePositionPct}%</span>
                            <span className="text-rose-600 dark:text-rose-400">{sellPct}% SELL</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 dark:bg-black/70 rounded-full overflow-hidden flex">
                            <div className="h-full bg-emerald-500" style={{ width: `${buyPct}%` }} />
                            <div className="h-full bg-rose-500" style={{ width: `${sellPct}%` }} />
                        </div>
                    </div>
                </div>
            </div>,
            document.body
        );
    };

    const renderStatusPill = () => {
        if (data.wsStatus === 'live') {
            return (
                <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-emerald-500/15 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[9px] font-mono font-bold uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live {data.dataSource === 'mirror' ? '· Mirror' : ''}
                </span>
            );
        }
        if (data.wsStatus === 'connecting' || data.wsStatus === 'reconnecting' || data.isLoading) {
            return (
                <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-amber-500/15 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[9px] font-mono font-bold uppercase tracking-wider">
                    <Wifi className="w-2.5 h-2.5 animate-pulse" />
                    {data.wsStatus === 'reconnecting' ? 'Reconnecting' : 'Syncing'}
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-rose-500/15 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[9px] font-mono font-bold uppercase tracking-wider">
                <WifiOff className="w-2.5 h-2.5" />
                Offline
            </span>
        );
    };

    const renderCompactRow = (token: TokenData, index: number, listKey: string) => {
        const isPositive = token.priceChangePercent >= 0;
        const isSelected = token.symbol === normalizedActiveSymbol;
        const isStarred = watchlistSet.has(token.symbol);

        return (
            <div
                key={`${listKey}-${token.symbol}`}
                role="button"
                tabIndex={0}
                data-token-symbol={token.symbol}
                data-token-list={listKey}
                data-token-rank={index + 1}
                style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => handleTokenClick(token)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleTokenClick(token);
                    }
                }}
                onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    if ((e.target as HTMLElement).closest('[data-star-btn="true"]')) return;
                    clearLongPressTimer();
                    const cx = e.clientX;
                    const cy = e.clientY;
                    longPressTimerRef.current = window.setTimeout(() => {
                        isMagnifyingRef.current = true;
                        updateMagnifierAtPoint(cx, cy);
                    }, 220);
                }}
                onMouseMove={(e) => {
                    if (isMagnifyMode || isMagnifyingRef.current) {
                        scheduleMagnifierUpdate(e.clientX, e.clientY);
                    }
                }}
                onMouseUp={() => stopMagnifying()}
                className={`group/row relative w-full flex flex-col px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer select-none ${
                    isSelected
                        ? 'bg-cyan-500/10 border-cyan-500/35 dark:bg-cyan-500/15 dark:border-cyan-400/35'
                        : 'bg-slate-50/75 hover:bg-slate-100/90 dark:bg-white/[0.025] dark:hover:bg-white/[0.06] border-transparent hover:border-slate-300/80 dark:hover:border-white/[0.12]'
                }`}
            >
                <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <button
                            type="button"
                            data-star-btn="true"
                            onClick={(e) => toggleWatchlist(token.symbol, e)}
                            className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                                isStarred
                                    ? 'text-amber-500 dark:text-amber-400'
                                    : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
                            }`}
                            title={isStarred ? 'Remove from Watchlist' : 'Add to Watchlist'}
                        >
                            <Star className={`w-3 h-3 ${isStarred ? 'fill-current' : ''}`} />
                        </button>
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 w-4 shrink-0">
                            {index + 1}
                        </span>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1">
                                <span className="text-[12px] font-bold text-slate-900 dark:text-slate-100 group-hover/row:text-cyan-700 dark:group-hover/row:text-white tracking-tight truncate">
                                    {token.base}
                                </span>
                                {baseMarket === 'All' && (
                                    <span className="text-[9px] font-mono text-slate-400 dark:text-slate-500">
                                        /{token.quote}
                                    </span>
                                )}
                                {isSelected && (
                                    <span className="px-1 py-[1px] rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-bold uppercase leading-none">
                                        Live
                                    </span>
                                )}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-slate-500 dark:text-slate-400 leading-none mt-0.5">
                                Vol {formatCompactUsd(token.usdVolume)}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <div className="hidden sm:block">
                            {renderSparkline(token.priceHistory, isPositive, 42, 16)}
                        </div>
                        <div className="flex flex-col items-end min-w-[74px] tabular-nums">
                            <span className="text-[11.5px] font-mono font-bold text-slate-900 dark:text-white leading-tight">
                                {formatTokenPrice(token.lastPrice, token.quote)}
                            </span>
                            <span
                                className={`inline-flex items-center gap-0.5 text-[10px] font-mono font-bold leading-tight ${
                                    isPositive
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {isPositive ? '+' : ''}
                                {token.priceChangePercent.toFixed(2)}%
                            </span>
                        </div>
                    </div>
                </div>

                {/* Subtle Buy/Sell Micro-Flow Bar */}
                <div className="w-full mt-1.5 flex items-center gap-1.5 opacity-70 group-hover/row:opacity-100 transition-opacity">
                    <div className="flex-1 h-[3px] bg-slate-200 dark:bg-white/[0.08] rounded-full overflow-hidden flex">
                        <div className="h-full bg-emerald-500/90" style={{ width: `${token.buyPressure}%` }} />
                        <div className="h-full bg-rose-500/90" style={{ width: `${100 - token.buyPressure}%` }} />
                    </div>
                    <span className="text-[8.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 w-7 text-right">
                        {token.buyPressure}%B
                    </span>
                </div>
            </div>
        );
    };

    const innerModalContent = (
        <>
                {/* Institutional Hairline Sheen (Desktop; MobileCenteredModal renders its own hairline accent) */}
                {!isPhoneMobileUI && (
                    <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-cyan-500/60 to-transparent shrink-0" />
                )}

                {/* Draggable Header */}
                <div
                    onMouseDown={isPhoneMobileUI ? undefined : handleStartDrag}
                    onTouchStart={isPhoneMobileUI ? undefined : handleStartDrag}
                    style={{ touchAction: isPhoneMobileUI ? 'auto' : 'none' }}
                    className={`flex items-center justify-between gap-2 ${isPhoneMobileUI ? 'px-3 py-2' : 'px-3.5 py-2.5'} border-b border-slate-200 dark:border-white/[0.08] bg-slate-50/90 dark:bg-[#050810]/90 ${isPhoneMobileUI ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0`}
                    title={isPhoneMobileUI ? undefined : 'Drag to move Market Intelligence Scanner'}
                >
                    <div className="flex items-center gap-2 pointer-events-none min-w-0">
                        {!isPhoneMobileUI && (
                            <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                        )}
                        <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                            <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                                <h2 className="text-[12px] sm:text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                                    {isPhoneMobileUI ? 'Market Scanner' : 'Market Intelligence Scanner'}
                                </h2>
                                {renderStatusPill()}
                                {targetChartLabel && (
                                    <span className="hidden sm:inline-flex items-center px-1.5 py-[2px] rounded bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/80 dark:border-white/[0.08] text-[9px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                                        Target: {targetChartLabel}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsMagnifyMode((prev) => {
                                    if (prev) stopMagnifying();
                                    return !prev;
                                });
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                                isMagnifyMode
                                    ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                                    : 'bg-white dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                            }`}
                            title="Toggle Hover Inspector Lens (or hold any token row)"
                        >
                            <ZoomIn className="w-3 h-3" />
                            <span className="hidden sm:inline">Lens {isMagnifyMode ? 'ON' : ''}</span>
                        </button>

                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                data.refresh();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="p-1.5 rounded-lg bg-white dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                            title="Force Refresh Market Feed"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${data.isLoading ? 'animate-spin text-cyan-500' : ''}`} />
                        </button>

                        {!isPhoneMobileUI && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    resetPosition();
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                className="p-1.5 rounded-lg bg-white dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                                title="Center Window Position"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="p-1.5 rounded-lg bg-white dark:bg-white/[0.04] hover:bg-rose-500/15 border border-slate-200 dark:border-white/[0.08] hover:border-rose-500/35 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                            title="Close Scanner (Esc)"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Live Market Breadth & Telemetry Strip */}
                <div className="px-3.5 py-2 border-b border-slate-200 dark:border-white/[0.07] bg-slate-50/50 dark:bg-[#060a13] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-slate-500 dark:text-slate-400 uppercase font-semibold tracking-wider text-[9px]">
                            Breadth
                        </span>
                        <div className="flex items-center gap-1.5">
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                {data.breadth.advancerPct}% ▲ {data.breadth.advancers}
                            </span>
                            <div className="w-20 sm:w-28 h-1.5 rounded-full bg-rose-500/30 overflow-hidden flex">
                                <div
                                    className="h-full bg-emerald-500 transition-all duration-500"
                                    style={{ width: `${Math.min(96, Math.max(4, data.breadth.advancerPct))}%` }}
                                />
                            </div>
                            <span className="text-rose-600 dark:text-rose-400 font-bold">
                                {data.breadth.decliners} ▼
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                        <span>
                            <span className="text-slate-400 dark:text-slate-500">24h Vol </span>
                            <strong className="text-slate-900 dark:text-white">
                                {formatCompactUsd(data.breadth.totalUsdVolume)}
                            </strong>
                        </span>
                        <span className="h-3 w-px bg-slate-200 dark:bg-white/10" />
                        <span>
                            <strong className="text-slate-900 dark:text-white">{filteredMarketTokens.length}</strong>
                            <span className="text-slate-400 dark:text-slate-500"> / {data.breadth.total} Pairs</span>
                        </span>
                    </div>
                </div>

                {/* Controls Toolbar: Search + Quote Market + Sectors */}
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#090D16] space-y-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Full-Market Search (rounded-full preserves seamless transparent input under html.light .cosmo-theme-modal) */}
                        <div className="relative flex-1 min-w-[175px] flex items-center bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.09] focus-within:border-cyan-500/60 rounded-full px-3 py-1.5 transition-colors">
                            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <input
                                type="text"
                                placeholder="Search all pairs (BTC, SOL, PEPE)..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full bg-transparent border-none text-[12px] font-medium text-slate-900 dark:text-white ml-2 focus:outline-none placeholder-slate-400 dark:placeholder-slate-500"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                                    title="Clear search"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* Quote Market Segmented Pills */}
                        <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] overflow-x-auto no-scrollbar max-w-full">
                            {MARKET_QUOTES.map((q) => (
                                <button
                                    key={q}
                                    type="button"
                                    onClick={() => setBaseMarket(q)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                                        baseMarket === q
                                            ? 'bg-cyan-600 text-white shadow-sm'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Sector Filter Pills + View Mode Switcher */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                            {(Object.keys(SECTORS) as SectorKey[]).map((secKey) => (
                                <button
                                    key={secKey}
                                    type="button"
                                    onClick={() => setSector(secKey)}
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                                        sector === secKey
                                            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                            : 'bg-transparent border-slate-200/80 dark:border-white/[0.07] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-white/15'
                                    }`}
                                >
                                    {secKey}
                                </button>
                            ))}
                        </div>

                        {/* View Tabs */}
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveView('overview');
                                    setSortField('rank');
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                    activeView === 'overview'
                                        ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <LayoutGrid className="w-2.5 h-2.5" />
                                Overview
                            </button>
                            {listSections.map((sec) => (
                                <button
                                    key={sec.key}
                                    type="button"
                                    onClick={() => {
                                        setActiveView(sec.key);
                                        setSortField('rank');
                                    }}
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                                        activeView === sec.key
                                            ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                                            : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {sec.shortTitle}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveView('watchlist');
                                    setSortField('rank');
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                                    activeView === 'watchlist'
                                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/45'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-300'
                                }`}
                            >
                                <Star className="w-2.5 h-2.5 fill-current" />
                                {watchlistTokens.length}
                            </button>
                        </div>
                    </div>
                </div>

                {/* Main Content Area */}
                <div
                    ref={gridContainerRef}
                    style={{ touchAction: 'pan-y' }}
                    onContextMenu={(e) => e.preventDefault()}
                    onMouseLeave={() => {
                        if (isMagnifyMode) stopMagnifying();
                    }}
                    className="flex-1 min-h-0 overflow-y-auto p-3 custom-scrollbar bg-slate-50/40 dark:bg-[#070B13]"
                >
                    {data.error && data.allTokens.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                            <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500">
                                <AlertTriangle className="w-5 h-5" />
                            </div>
                            <div className="space-y-1 max-w-sm">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Market Feed Unavailable
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {data.error}. Check network connectivity or retry connecting to Binance market mirrors.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={data.refresh}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold transition-colors cursor-pointer"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Retry Connection
                            </button>
                        </div>
                    ) : data.isLoading && data.allTokens.length === 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {Array.from({ length: 4 }).map((_, idx) => (
                                <div
                                    key={idx}
                                    className="h-[250px] rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0a0f1b] p-3 space-y-2.5 animate-pulse"
                                >
                                    <div className="h-4 w-28 rounded bg-slate-200 dark:bg-white/10" />
                                    {Array.from({ length: 4 }).map((__, rIdx) => (
                                        <div key={rIdx} className="h-10 w-full rounded-lg bg-slate-100 dark:bg-white/[0.04]" />
                                    ))}
                                </div>
                            ))}
                        </div>
                    ) : activeView === 'overview' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {listSections.map((sec, secIdx) => {
                                const IconComp = sec.icon;
                                return (
                                    <div
                                        key={sec.key}
                                        className={`flex flex-col h-[272px] overflow-hidden rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0A0F1A] shadow-sm ${
                                            secIdx === 4 ? 'sm:col-span-2 h-[240px]' : ''
                                        }`}
                                    >
                                        <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02] shrink-0">
                                            <div className="flex items-center gap-2">
                                                <div className={`p-1 rounded-lg border ${sec.badgeClass}`}>
                                                    <IconComp className="w-3 h-3" />
                                                </div>
                                                <h3 className="font-bold text-[11.5px] uppercase tracking-wider text-slate-800 dark:text-slate-100">
                                                    {sec.title}
                                                </h3>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveView(sec.key);
                                                    setSortField('rank');
                                                }}
                                                className="text-[9.5px] font-mono font-semibold text-slate-500 hover:text-cyan-600 dark:text-slate-400 dark:hover:text-cyan-300 transition-colors cursor-pointer"
                                            >
                                                Expand ({sec.tokens.length}) →
                                            </button>
                                        </div>

                                        <div
                                            className={`flex-1 min-h-0 overflow-y-auto p-2 custom-scrollbar ${
                                                secIdx === 4
                                                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 content-start'
                                                    : 'space-y-1.5'
                                            }`}
                                        >
                                            {sec.tokens.length === 0 ? (
                                                <div className="col-span-full flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-500 space-y-1 py-8">
                                                    <Activity className="w-4 h-4 opacity-40" />
                                                    <span className="text-[10px] font-mono uppercase tracking-wider">
                                                        No matching pairs
                                                    </span>
                                                </div>
                                            ) : (
                                                sec.tokens.map((token, idx) => renderCompactRow(token, idx, sec.key))
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        /* Focused Institutional Scanner Table */
                        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0A0F1A] overflow-x-auto">
                            <div className="min-w-[540px]">
                            <div className="grid grid-cols-[28px_1fr_56px_96px_78px_72px_74px] items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-white/[0.07] bg-slate-50/80 dark:bg-white/[0.02] text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span>#</span>
                                <span>Pair</span>
                                <span className="text-center">Trend</span>
                                <button
                                    type="button"
                                    onClick={() => handleSortClick('price')}
                                    className="inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                    Price <ArrowUpDown className="w-2.5 h-2.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSortClick('change')}
                                    className="inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                    24h % <ArrowUpDown className="w-2.5 h-2.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSortClick('volume')}
                                    className="inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                    24h Vol <ArrowUpDown className="w-2.5 h-2.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSortClick('pressure')}
                                    className="inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                    Flow <ArrowUpDown className="w-2.5 h-2.5" />
                                </button>
                            </div>

                            <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                                {focusedTableTokens.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-16 text-slate-400 dark:text-slate-500 space-y-1.5">
                                        <Activity className="w-5 h-5 opacity-40" />
                                        <span className="text-xs font-mono">
                                            {activeView === 'watchlist'
                                                ? 'Star any token to track it in your Watchlist'
                                                : 'No pairs match your current filters'}
                                        </span>
                                    </div>
                                ) : (
                                    focusedTableTokens.map((token, idx) => {
                                        const isPositive = token.priceChangePercent >= 0;
                                        const isSelected = token.symbol === normalizedActiveSymbol;
                                        const isStarred = watchlistSet.has(token.symbol);

                                        return (
                                            <div
                                                key={`${activeView}-tbl-${token.symbol}`}
                                                role="button"
                                                tabIndex={0}
                                                data-token-symbol={token.symbol}
                                                data-token-list={activeView}
                                                data-token-rank={idx + 1}
                                                onClick={() => handleTokenClick(token)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        handleTokenClick(token);
                                                    }
                                                }}
                                                onMouseDown={(e) => {
                                                    if (e.button !== 0) return;
                                                    if ((e.target as HTMLElement).closest('[data-star-btn="true"]')) return;
                                                    clearLongPressTimer();
                                                    const cx = e.clientX;
                                                    const cy = e.clientY;
                                                    longPressTimerRef.current = window.setTimeout(() => {
                                                        isMagnifyingRef.current = true;
                                                        updateMagnifierAtPoint(cx, cy);
                                                    }, 220);
                                                }}
                                                onMouseMove={(e) => {
                                                    if (isMagnifyMode || isMagnifyingRef.current) {
                                                        scheduleMagnifierUpdate(e.clientX, e.clientY);
                                                    }
                                                }}
                                                onMouseUp={() => stopMagnifying()}
                                                className={`grid grid-cols-[28px_1fr_56px_96px_78px_72px_74px] items-center gap-2 px-3 py-2 text-[11.5px] font-mono tabular-nums transition-colors cursor-pointer ${
                                                    isSelected
                                                        ? 'bg-cyan-500/10 dark:bg-cyan-500/15'
                                                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                                                }`}
                                            >
                                                <span className="text-[10px] text-slate-400">{idx + 1}</span>
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <button
                                                        type="button"
                                                        data-star-btn="true"
                                                        onClick={(e) => toggleWatchlist(token.symbol, e)}
                                                        className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                                                            isStarred
                                                                ? 'text-amber-500 dark:text-amber-400'
                                                                : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
                                                        }`}
                                                    >
                                                        <Star className={`w-3 h-3 ${isStarred ? 'fill-current' : ''}`} />
                                                    </button>
                                                    <span className="font-sans font-bold text-slate-900 dark:text-white truncate">
                                                        {token.base}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                                        /{token.quote}
                                                    </span>
                                                </div>
                                                <div className="flex justify-center">
                                                    {renderSparkline(token.priceHistory, isPositive, 46, 16)}
                                                </div>
                                                <span className="text-right font-bold text-slate-900 dark:text-slate-100 truncate">
                                                    {formatTokenPrice(token.lastPrice, token.quote)}
                                                </span>
                                                <span
                                                    className={`text-right font-bold ${
                                                        isPositive
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-rose-600 dark:text-rose-400'
                                                    }`}
                                                >
                                                    {isPositive ? '+' : ''}
                                                    {token.priceChangePercent.toFixed(2)}%
                                                </span>
                                                <span className="text-right text-slate-600 dark:text-slate-300">
                                                    {formatCompactUsd(token.usdVolume)}
                                                </span>
                                                <div className="flex flex-col items-end gap-0.5">
                                                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden flex">
                                                        <div
                                                            className="h-full bg-emerald-500"
                                                            style={{ width: `${token.buyPressure}%` }}
                                                        />
                                                        <div
                                                            className="h-full bg-rose-500"
                                                            style={{ width: `${100 - token.buyPressure}%` }}
                                                        />
                                                    </div>
                                                    <span className="text-[9px] text-slate-400">{token.buyPressure}% Buy</span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Subtle Footer Hint Bar */}
                <div className="px-3.5 py-1.5 border-t border-slate-200 dark:border-white/[0.07] bg-slate-50/90 dark:bg-[#050810] flex items-center justify-between gap-2 text-[9.5px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    <span className="truncate">
                        {isPhoneMobileUI ? 'Tap pair to load · Hold for 2.2x Lens' : 'Click any pair to load chart · Hold row for 2.2x Inspector'}
                    </span>
                    <span className="shrink-0">
                        {data.lastUpdated
                            ? `Updated ${new Date(data.lastUpdated).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                              })}`
                            : 'Waiting for stream...'}
                    </span>
                </div>
        </>
    );

    if (isPhoneMobileUI) {
        return (
            <>
                <MobileCenteredModal
                    isOpen={isOpen}
                    onClose={onClose}
                    width="min(94vw, 420px)"
                    height="78dvh"
                    maxHeight="80dvh"
                    accentGradientClass="from-amber-400 via-cyan-400 to-emerald-400"
                    ariaLabel="Market Intelligence Scanner"
                >
                    {innerModalContent}
                </MobileCenteredModal>
                {renderMagnifierOverlay()}
            </>
        );
    }

    return createPortal(
        <>
            <div
                ref={modalContainerRef}
                style={containerStyle}
                className={`cosmo-theme-modal fixed w-[740px] max-w-[calc(100vw-12px)] h-[740px] rounded-2xl border z-[99999] overflow-hidden transition-colors duration-200 select-none flex flex-col animate-cosmo-modal-fast ${
                    isThermalGuardActive
                        ? 'bg-white dark:bg-[#090D16] border-slate-200 dark:border-white/[0.11] shadow-[0_14px_36px_rgba(0,0,0,0.85)]'
                        : 'bg-white/95 dark:bg-[#080C15]/95 dark:bg-gradient-to-b dark:from-[#101726]/95 dark:via-[#0a0f1b]/[0.98] dark:to-[#060911]/[0.99] border-slate-200 dark:border-white/[0.11] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.88),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'
                }`}
            >
                {innerModalContent}
            </div>
            {renderMagnifierOverlay()}
        </>,
        document.body
    );
};
