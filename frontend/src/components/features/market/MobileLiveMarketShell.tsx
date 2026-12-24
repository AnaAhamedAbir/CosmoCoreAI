import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    BookOpen,
    CandlestickChart,
    ChevronDown,
    Newspaper,
    RefreshCw,
    Search,
    ShieldCheck,
    TrendingDown,
    TrendingUp,
    Wallet,
    X,
    Zap,
} from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import SmartOrderForm from '@/components/features/trading/SmartOrderForm';
import { ExpandIcon, CollapseIcon, MOCK_CRYPTO_NEWS } from '@/constants';
import apiClient from '@/services/client';
import type { FastBalanceResponse } from '@/services/manualTradeService';
import type { Exchange, Timeframe, Trade } from '@/types';

export interface MobileOrderBookEntry {
    price: number;
    amount: number;
    total: number;
}

export type MobileTradeEntry = Trade & { isNew?: boolean };
export type MobileMarketTab = 'chart' | 'book' | 'tape' | 'trade';

const CHART_TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

const formatAdaptivePrice = (price: number): string => {
    if (!Number.isFinite(price) || price <= 0) return '0.00';
    if (price >= 1000) return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (price >= 1) return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    if (price >= 0.001) return price.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 5 });
    return price.toLocaleString(undefined, { minimumFractionDigits: 6, maximumFractionDigits: 8 });
};

export interface MobileLiveMarketShellProps {
    activeMarket: string;
    activePair: string;
    setActivePair: (pair: string) => void;
    baseCoin: string;
    quoteCoin: string;
    activeTimeframe: Timeframe;
    setActiveTimeframe: (tf: Timeframe) => void;
    activeExchange?: Exchange;
    wsConnected: boolean;
    thermalGuard: boolean;
    lastPrice: number;
    priceUpdateStatus: 'up' | 'down' | 'none';
    change24h: number;
    changePercent24h: number;
    isPositive: boolean;
    high24h: number;
    low24h: number;
    volume24h: number;
    bids: MobileOrderBookEntry[];
    asks: MobileOrderBookEntry[];
    spread: number;
    spreadPercent: number;
    recentTrades: MobileTradeEntry[];
    watchlist: string[];
    watchlistSearch: string;
    setWatchlistSearch: (s: string) => void;
    widgetKey: number;
    isChartFullScreen: boolean;
    onToggleFullScreen: () => void;
    onOpenExchangeModal: () => void;
    // Order form state & handlers
    activeOrderFormTab: 'buy' | 'sell';
    setActiveOrderFormTab: (t: 'buy' | 'sell') => void;
    activeOrderType: 'Market' | 'Limit' | 'SmartPeg';
    setActiveOrderType: (t: 'Market' | 'Limit' | 'SmartPeg') => void;
    isSmartOrderMode: boolean;
    setIsSmartOrderMode: (v: boolean) => void;
    orderAmount: string;
    setOrderAmount: (v: string) => void;
    orderPrice: string;
    setOrderPrice: (v: string) => void;
    orderAmountSlider: number;
    setOrderAmountSlider: (v: number) => void;
    onPercentChange: (pct: number) => void;
    walletBalance: FastBalanceResponse | null;
    hasMatchingApiKey: boolean;
    isLoadingBalance: boolean;
    onRefreshBalance: () => void;
    estOrderNotional: number;
    estFeeUsd: number;
    isSubmittingOrder: boolean;
    onSubmitOrder: () => void;
}

export const MobileLiveMarketShell: React.FC<MobileLiveMarketShellProps> = ({
    activeMarket,
    activePair,
    setActivePair,
    baseCoin,
    quoteCoin,
    activeTimeframe,
    setActiveTimeframe,
    activeExchange,
    wsConnected,
    thermalGuard,
    lastPrice,
    priceUpdateStatus,
    change24h,
    changePercent24h,
    isPositive,
    high24h,
    low24h,
    volume24h,
    bids,
    asks,
    spread,
    spreadPercent,
    recentTrades,
    watchlist,
    watchlistSearch,
    setWatchlistSearch,
    widgetKey,
    isChartFullScreen,
    onToggleFullScreen,
    onOpenExchangeModal,
    activeOrderFormTab,
    setActiveOrderFormTab,
    activeOrderType,
    setActiveOrderType,
    isSmartOrderMode,
    setIsSmartOrderMode,
    orderAmount,
    setOrderAmount,
    orderPrice,
    setOrderPrice,
    orderAmountSlider,
    setOrderAmountSlider,
    onPercentChange,
    walletBalance,
    hasMatchingApiKey,
    isLoadingBalance,
    onRefreshBalance,
    estOrderNotional,
    estFeeUsd,
    isSubmittingOrder,
    onSubmitOrder,
}) => {
    const [activeTab, setActiveTab] = useState<MobileMarketTab>('chart');
    const [bookLayout, setBookLayout] = useState<'side' | 'ladder'>('side');
    const [isWatchlistSheetOpen, setIsWatchlistSheetOpen] = useState(false);
    const [isNewsSheetOpen, setIsNewsSheetOpen] = useState(false);
    const [newsData, setNewsData] = useState<any[]>(MOCK_CRYPTO_NEWS);
    const [selectedNews, setSelectedNews] = useState<any>(null);
    const spreadRowRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (activeTab === 'book' && bookLayout === 'ladder' && spreadRowRef.current) {
            spreadRowRef.current.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
    }, [activeTab, bookLayout]);

    useEffect(() => {
        let mounted = true;
        const fetchNews = async () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            try {
                const res = await apiClient.get('/trading/news');
                if (mounted && Array.isArray(res.data) && res.data.length > 0) {
                    setNewsData(res.data);
                }
            } catch {
                // Keep fallback silently
            }
        };
        fetchNews();
        const interval = setInterval(fetchNews, 60_000);
        return () => {
            mounted = false;
            clearInterval(interval);
        };
    }, []);

    const isBuySide = activeOrderFormTab === 'buy';

    const handlePickPrice = (px: number) => {
        setActiveOrderType('Limit');
        setOrderPrice(px.toString());
        setIsSmartOrderMode(false);
        setActiveTab('trade');
    };

    const visibleAsks = asks.slice(-16);
    const visibleBids = bids.slice(0, 16);
    const maxBookTotal = Math.max(
        visibleBids[visibleBids.length - 1]?.total || visibleBids[0]?.total || 0,
        visibleAsks[0]?.total || visibleAsks[visibleAsks.length - 1]?.total || 0,
        1
    );

    const sideAsks = [...asks].reverse().slice(0, 15);
    const sideBids = bids.slice(0, 15);
    const sideRowCount = Math.max(sideAsks.length, sideBids.length);

    return (
        <div className="h-full flex flex-col bg-slate-100 dark:bg-[#05070B] overflow-hidden relative">
            {/* Slim 2-Row Top Market Header */}
            <div className="shrink-0 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] px-2.5 pt-1.5 pb-1.5 space-y-1.5 z-20">
                {/* Row 1: Pair Selector + Live Price + Venue & News Triggers */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={() => {
                            setWatchlistSearch('');
                            setIsWatchlistSheetOpen(true);
                        }}
                        className="flex items-center gap-1.5 min-w-0 text-left active:scale-95 cursor-pointer"
                    >
                        {activeMarket === 'crypto' && (
                            <CoinLogo symbol={activePair} className="w-6 h-6 shrink-0" />
                        )}
                        <div className="min-w-0">
                            <div className="flex items-center gap-1">
                                <span className="text-[13px] font-black text-slate-900 dark:text-white tracking-tight truncate">
                                    {activePair}
                                </span>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            </div>
                            <div className="flex items-center gap-1 text-[9px] font-mono leading-none mt-0.5">
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        wsConnected ? 'bg-emerald-500' : 'bg-amber-400'
                                    }`}
                                />
                                <span className="text-slate-500 dark:text-slate-400 truncate">
                                    {activeExchange?.name || 'Binance'}
                                </span>
                            </div>
                        </div>
                    </button>

                    {/* Live Price + 24h % */}
                    <div className="text-right min-w-0">
                        <div
                            className={`text-[14px] font-mono font-black leading-tight ${
                                priceUpdateStatus === 'up'
                                    ? 'text-emerald-500'
                                    : priceUpdateStatus === 'down'
                                        ? 'text-rose-500'
                                        : 'text-slate-900 dark:text-white'
                            }`}
                        >
                            ${formatAdaptivePrice(lastPrice)}
                        </div>
                        <div
                            className={`text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 leading-none ${
                                isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            {isPositive ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                            <span>
                                {isPositive ? '+' : '-'}
                                {Math.abs(changePercent24h).toFixed(2)}%
                            </span>
                        </div>
                    </div>

                    {/* Venue & News Wire Icon Triggers */}
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => setIsNewsSheetOpen(true)}
                            aria-label="Live News Wire"
                            className="w-7 h-7 rounded-lg bg-rose-500/12 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center active:scale-95 cursor-pointer"
                        >
                            <Newspaper className="w-3.5 h-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={onOpenExchangeModal}
                            aria-label="Switch Exchange Venue"
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center active:scale-95 cursor-pointer ${
                                activeExchange?.isConnected
                                    ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-slate-100 dark:bg-white/[0.06] border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            <ShieldCheck className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Row 2: Swipeable 24h Telemetry Ribbon */}
                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar text-[9.5px] font-mono">
                    <span className="shrink-0 px-2 py-[2px] rounded-md bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07]">
                        <span className="text-slate-400 mr-1">24H</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">${formatAdaptivePrice(high24h)}</span>
                    </span>
                    <span className="shrink-0 px-2 py-[2px] rounded-md bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07]">
                        <span className="text-slate-400 mr-1">24L</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">${formatAdaptivePrice(low24h)}</span>
                    </span>
                    <span className="shrink-0 px-2 py-[2px] rounded-md bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07]">
                        <span className="text-slate-400 mr-1">VOL</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                            {volume24h.toLocaleString(undefined, { maximumFractionDigits: 0 })} {baseCoin}
                        </span>
                    </span>
                    <span className="shrink-0 px-2 py-[2px] rounded-md bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07]">
                        <span className="text-slate-400 mr-1">SPR</span>
                        <span className="font-bold text-cyan-600 dark:text-cyan-300">
                            {Math.abs(spreadPercent).toFixed(3)}%
                        </span>
                    </span>
                    <span className="shrink-0 px-2 py-[2px] rounded-md bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07]">
                        <span className="text-slate-400 mr-1">Δ</span>
                        <span className={`font-bold ${isPositive ? 'text-emerald-500' : 'text-rose-500'}`}>
                            {isPositive ? '+' : '-'}${formatAdaptivePrice(Math.abs(change24h))}
                        </span>
                    </span>
                </div>
            </div>

            {/* Main Viewport — Chart stays mounted (hidden via CSS when on other tabs to avoid TV reload) */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
                {/* TAB 1: CHART (Persistent mount) */}
                <div className={`${activeTab === 'chart' ? 'flex' : 'hidden'} flex-1 min-h-0 flex-col bg-white dark:bg-[#070b14]`}>
                    {/* Slim Timeframe & Expand Bar */}
                    <div className="shrink-0 flex items-center justify-between gap-1.5 px-2 py-1.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#080C15]">
                        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                            {CHART_TIMEFRAMES.map((tf) => (
                                <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setActiveTimeframe(tf)}
                                    className={`px-2 py-1 rounded-lg text-[10.5px] font-mono font-bold transition-colors cursor-pointer ${
                                        activeTimeframe === tf
                                            ? 'bg-cyan-500 text-slate-950'
                                            : 'text-slate-600 dark:text-slate-400'
                                    }`}
                                >
                                    {tf}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={onToggleFullScreen}
                            aria-label="Toggle Fullscreen Chart"
                            className="p-1.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
                        >
                            {isChartFullScreen ? <CollapseIcon /> : <ExpandIcon />}
                        </button>
                    </div>

                    {/* Full-Height TradingView Container */}
                    <div className="flex-1 min-h-0 w-full relative bg-white dark:bg-[#070b14]">
                        <div id={`tv_chart_container_${widgetKey}`} className="w-full h-full" />
                    </div>
                </div>

                {/* TAB 2: L2 ORDER BOOK */}
                {activeTab === 'book' && (
                    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#070b14] overflow-hidden">
                        {/* Spread & Layout Toggle Bar */}
                        <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#080C15] flex items-center justify-between gap-2">
                            <div className="text-[10.5px] font-mono">
                                <span className="text-slate-400 uppercase mr-1.5 font-bold">Spread</span>
                                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                    ${formatAdaptivePrice(Math.abs(spread))} ({Math.abs(spreadPercent).toFixed(3)}%)
                                </span>
                            </div>
                            <div className="flex bg-slate-200/70 dark:bg-[#050810] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-[9.5px] font-mono font-bold">
                                <button
                                    type="button"
                                    onClick={() => setBookLayout('side')}
                                    className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                        bookLayout === 'side' ? 'bg-cyan-500 text-slate-950' : 'text-slate-500'
                                    }`}
                                >
                                    Side
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setBookLayout('ladder')}
                                    className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                        bookLayout === 'ladder' ? 'bg-cyan-500 text-slate-950' : 'text-slate-500'
                                    }`}
                                >
                                    Ladder
                                </button>
                            </div>
                        </div>

                        {visibleAsks.length === 0 && visibleBids.length === 0 ? (
                            <div className="flex-1 flex items-center justify-center text-xs font-mono text-slate-400">
                                Waiting for L2 depth stream...
                            </div>
                        ) : bookLayout === 'side' ? (
                            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                                <div className="grid grid-cols-2 border-b border-slate-200 dark:border-white/[0.08] text-[9.5px] font-mono font-bold uppercase text-slate-400">
                                    <div className="flex justify-between px-2.5 py-1.5 border-r border-slate-200 dark:border-white/[0.08]">
                                        <span>Size ({baseCoin})</span>
                                        <span className="text-emerald-500">Bid</span>
                                    </div>
                                    <div className="flex justify-between px-2.5 py-1.5">
                                        <span className="text-rose-500">Ask</span>
                                        <span>Size ({baseCoin})</span>
                                    </div>
                                </div>
                                <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y divide-y divide-slate-100 dark:divide-white/[0.04]">
                                    {Array.from({ length: sideRowCount }).map((_, idx) => {
                                        const bid = sideBids[idx];
                                        const ask = sideAsks[idx];
                                        const bidPct = bid ? Math.min(100, Math.max(4, (bid.total / maxBookTotal) * 100)) : 0;
                                        const askPct = ask ? Math.min(100, Math.max(4, (ask.total / maxBookTotal) * 100)) : 0;
                                        return (
                                            <div key={idx} className="grid grid-cols-2 text-[11px] font-mono">
                                                {/* Bid Half */}
                                                <div
                                                    onClick={() => bid && handlePickPrice(bid.price)}
                                                    className="relative flex justify-between px-2.5 py-1.5 border-r border-slate-200 dark:border-white/[0.06] cursor-pointer active:bg-emerald-500/15"
                                                >
                                                    {bid && (
                                                        <>
                                                            <div
                                                                className="absolute top-0 bottom-0 right-0 bg-emerald-500/15 pointer-events-none"
                                                                style={{ width: `${bidPct}%` }}
                                                            />
                                                            <span className="relative z-10 text-slate-600 dark:text-slate-300">
                                                                {bid.amount.toFixed(3)}
                                                            </span>
                                                            <span className="relative z-10 font-bold text-emerald-600 dark:text-emerald-400">
                                                                {formatAdaptivePrice(bid.price)}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                                {/* Ask Half */}
                                                <div
                                                    onClick={() => ask && handlePickPrice(ask.price)}
                                                    className="relative flex justify-between px-2.5 py-1.5 cursor-pointer active:bg-rose-500/15"
                                                >
                                                    {ask && (
                                                        <>
                                                            <div
                                                                className="absolute top-0 bottom-0 left-0 bg-rose-500/15 pointer-events-none"
                                                                style={{ width: `${askPct}%` }}
                                                            />
                                                            <span className="relative z-10 font-bold text-rose-600 dark:text-rose-400">
                                                                {formatAdaptivePrice(ask.price)}
                                                            </span>
                                                            <span className="relative z-10 text-slate-600 dark:text-slate-300">
                                                                {ask.amount.toFixed(3)}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                                <div className="grid grid-cols-3 text-[9.5px] font-mono font-bold uppercase text-slate-400 px-3 py-1.5 border-b border-slate-200 dark:border-white/[0.08]">
                                    <span>Price ({quoteCoin})</span>
                                    <span className="text-right">Size ({baseCoin})</span>
                                    <span className="text-right">Total</span>
                                </div>
                                <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y">
                                    <div className="flex flex-col-reverse">
                                        {visibleAsks.map((ask, idx) => (
                                            <div
                                                key={`m-ask-${idx}`}
                                                onClick={() => handlePickPrice(ask.price)}
                                                className="relative grid grid-cols-3 text-[11px] font-mono py-1.5 px-3 cursor-pointer"
                                            >
                                                <div
                                                    className="absolute top-0 bottom-0 right-0 bg-rose-500/15 pointer-events-none"
                                                    style={{ width: `${Math.min(100, Math.max(3, (ask.total / maxBookTotal) * 100))}%` }}
                                                />
                                                <span className="relative z-10 font-bold text-rose-600 dark:text-rose-400">
                                                    {formatAdaptivePrice(ask.price)}
                                                </span>
                                                <span className="relative z-10 text-right text-slate-700 dark:text-slate-300">
                                                    {ask.amount.toFixed(4)}
                                                </span>
                                                <span className="relative z-10 text-right text-slate-500">{ask.total.toFixed(2)}</span>
                                            </div>
                                        ))}
                                    </div>
                                    <div
                                        ref={spreadRowRef}
                                        className="py-1.5 px-3 bg-slate-100 dark:bg-[#0b101d] border-y border-slate-200 dark:border-white/[0.08] flex justify-between text-[11px] font-mono font-extrabold"
                                    >
                                        <span className="text-slate-900 dark:text-white">${formatAdaptivePrice(lastPrice)}</span>
                                        <span className="text-slate-500">Tap any row to set Limit</span>
                                    </div>
                                    {visibleBids.map((bid, idx) => (
                                        <div
                                            key={`m-bid-${idx}`}
                                            onClick={() => handlePickPrice(bid.price)}
                                            className="relative grid grid-cols-3 text-[11px] font-mono py-1.5 px-3 cursor-pointer"
                                        >
                                            <div
                                                className="absolute top-0 bottom-0 right-0 bg-emerald-500/15 pointer-events-none"
                                                style={{ width: `${Math.min(100, Math.max(3, (bid.total / maxBookTotal) * 100))}%` }}
                                            />
                                            <span className="relative z-10 font-bold text-emerald-600 dark:text-emerald-400">
                                                {formatAdaptivePrice(bid.price)}
                                            </span>
                                            <span className="relative z-10 text-right text-slate-700 dark:text-slate-300">
                                                {bid.amount.toFixed(4)}
                                            </span>
                                            <span className="relative z-10 text-right text-slate-500">{bid.total.toFixed(2)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 3: LIVE MARKET TAPE */}
                {activeTab === 'tape' && (
                    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#070b14] overflow-hidden">
                        <div className="shrink-0 grid grid-cols-3 text-[10px] font-mono font-bold uppercase text-slate-400 px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#080C15]">
                            <span>Time</span>
                            <span className="text-right">Price ({quoteCoin})</span>
                            <span className="text-right">Size ({baseCoin})</span>
                        </div>
                        <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y divide-y divide-slate-100 dark:divide-white/[0.04]">
                            {recentTrades.length === 0 ? (
                                <div className="h-full flex items-center justify-center text-xs font-mono text-slate-400">
                                    Waiting for market tape...
                                </div>
                            ) : (
                                (thermalGuard ? recentTrades.slice(0, 30) : recentTrades).map((t) => (
                                    <div
                                        key={t.id}
                                        onClick={() => handlePickPrice(t.price)}
                                        className="grid grid-cols-3 text-[11px] font-mono py-2 px-3 active:bg-cyan-500/10 cursor-pointer"
                                    >
                                        <span className="text-slate-500 dark:text-slate-400">{t.time}</span>
                                        <span
                                            className={`text-right font-bold ${
                                                t.type === 'buy'
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            {formatAdaptivePrice(t.price)}
                                        </span>
                                        <span
                                            className={`text-right ${
                                                t.amount > 0.1
                                                    ? 'text-slate-900 dark:text-white font-bold'
                                                    : 'text-slate-600 dark:text-slate-400'
                                            }`}
                                        >
                                            {t.amount.toFixed(4)}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* TAB 4: EXECUTION DESK */}
                {activeTab === 'trade' && (
                    <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-2.5 space-y-3 custom-scrollbar">
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3 space-y-3 shadow-sm">
                            {/* Buy / Sell Segmented Toggle */}
                            <div className="grid grid-cols-2 bg-slate-100 dark:bg-[#050810] p-1 rounded-xl border border-slate-200 dark:border-white/[0.08] gap-1">
                                <button
                                    type="button"
                                    onClick={() => setActiveOrderFormTab('buy')}
                                    className={`py-2 text-xs font-mono font-black uppercase rounded-lg transition-colors cursor-pointer ${
                                        isBuySide ? 'bg-emerald-500 text-white' : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    Buy / Long
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveOrderFormTab('sell')}
                                    className={`py-2 text-xs font-mono font-black uppercase rounded-lg transition-colors cursor-pointer ${
                                        !isBuySide ? 'bg-rose-600 text-white' : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    Sell / Short
                                </button>
                            </div>

                            {/* Standard vs ALGO TWAP/VWAP */}
                            <div className="flex items-center gap-3 border-b border-slate-200 dark:border-white/[0.08] pb-2">
                                <button
                                    type="button"
                                    onClick={() => setIsSmartOrderMode(false)}
                                    className={`text-[11px] font-mono font-black uppercase pb-1 border-b-2 cursor-pointer ${
                                        !isSmartOrderMode
                                            ? 'text-cyan-600 dark:text-cyan-400 border-cyan-500'
                                            : 'text-slate-400 border-transparent'
                                    }`}
                                >
                                    Standard Order
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsSmartOrderMode(true)}
                                    className={`text-[11px] font-mono font-black uppercase pb-1 border-b-2 inline-flex items-center gap-1 cursor-pointer ${
                                        isSmartOrderMode
                                            ? 'text-purple-600 dark:text-purple-400 border-purple-500'
                                            : 'text-slate-400 border-transparent'
                                    }`}
                                >
                                    <span className="px-1 rounded bg-purple-500/15 text-purple-600 dark:text-purple-300 text-[9px]">
                                        ALGO
                                    </span>
                                    TWAP / VWAP
                                </button>
                            </div>

                            {!isSmartOrderMode ? (
                                <div className="space-y-3">
                                    {/* Execution Type */}
                                    <div className="grid grid-cols-3 bg-slate-100 dark:bg-[#050810] p-1 rounded-xl border border-slate-200 dark:border-white/[0.08] gap-1">
                                        {(
                                            [
                                                { key: 'Market', label: 'Market' },
                                                { key: 'Limit', label: 'Limit' },
                                                { key: 'SmartPeg', label: '⚡ SmartPeg' },
                                            ] as const
                                        ).map((t) => (
                                            <button
                                                key={t.key}
                                                type="button"
                                                onClick={() => setActiveOrderType(t.key)}
                                                className={`py-1.5 rounded-lg text-[10.5px] font-mono font-bold cursor-pointer ${
                                                    activeOrderType === t.key
                                                        ? 'bg-white dark:bg-cyan-500 text-slate-900 dark:text-slate-950 shadow-sm'
                                                        : 'text-slate-500 dark:text-slate-400'
                                                }`}
                                            >
                                                {t.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Price Input */}
                                    <div className={`space-y-1 ${activeOrderType !== 'Limit' ? 'opacity-65' : ''}`}>
                                        <div className="flex items-center justify-between text-[11px] font-mono">
                                            <label className="text-slate-500 dark:text-slate-400 font-bold">
                                                {activeOrderType === 'Limit'
                                                    ? `Limit Price (${quoteCoin})`
                                                    : activeOrderType === 'SmartPeg'
                                                        ? 'Execution Peg'
                                                        : 'Execution Price'}
                                            </label>
                                            {activeOrderType === 'Limit' && lastPrice > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setOrderPrice(lastPrice.toString())}
                                                    className="text-cyan-600 dark:text-cyan-400 font-bold cursor-pointer"
                                                >
                                                    Last: ${formatAdaptivePrice(lastPrice)}
                                                </button>
                                            )}
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="number"
                                                step="any"
                                                value={activeOrderType === 'Limit' ? orderPrice : ''}
                                                onChange={(e) => setOrderPrice(e.target.value)}
                                                placeholder={
                                                    activeOrderType === 'Market'
                                                        ? 'Best Market Price'
                                                        : activeOrderType === 'SmartPeg'
                                                            ? 'Dynamic BBO Maker (0% Fee)'
                                                            : lastPrice > 0
                                                                ? formatAdaptivePrice(lastPrice)
                                                                : 'Enter Price'
                                                }
                                                disabled={activeOrderType !== 'Limit'}
                                                className="w-full bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.12] focus:border-cyan-400 rounded-xl pl-3 pr-14 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 font-mono font-bold">
                                                {quoteCoin}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Quantity Input */}
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 block">
                                            Quantity ({baseCoin})
                                        </label>
                                        <div className="relative">
                                            <input
                                                type="number"
                                                step="any"
                                                value={orderAmount}
                                                onChange={(e) => {
                                                    setOrderAmount(e.target.value);
                                                    setOrderAmountSlider(0);
                                                }}
                                                placeholder="0.00"
                                                className="w-full bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.12] focus:border-cyan-400 rounded-xl pl-3 pr-14 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 font-mono font-bold">
                                                {baseCoin}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Quick Fill % + Slider */}
                                    <div className="space-y-2">
                                        <div className="grid grid-cols-4 gap-1.5">
                                            {[25, 50, 75, 100].map((pct) => (
                                                <button
                                                    key={pct}
                                                    type="button"
                                                    onClick={() => onPercentChange(pct)}
                                                    className={`py-1.5 rounded-lg text-[10.5px] font-mono font-bold border cursor-pointer ${
                                                        orderAmountSlider === pct
                                                            ? isBuySide
                                                                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                                                                : 'bg-rose-500/20 border-rose-400 text-rose-700 dark:text-rose-300'
                                                            : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {pct}%
                                                </button>
                                            ))}
                                        </div>
                                        <input
                                            type="range"
                                            min="0"
                                            max="100"
                                            step="25"
                                            value={orderAmountSlider}
                                            onChange={(e) => onPercentChange(Number(e.target.value))}
                                            className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-slate-200 dark:bg-white/10 ${
                                                isBuySide ? 'accent-emerald-500' : 'accent-rose-500'
                                            }`}
                                        />
                                    </div>

                                    {/* Real Wallet Summary */}
                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] space-y-1.5 text-[11px] font-mono">
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500 flex items-center gap-1">
                                                <Wallet className="w-3 h-3" /> Avail
                                            </span>
                                            <div className="flex items-center gap-1.5">
                                                {walletBalance ? (
                                                    <span className="font-bold text-slate-900 dark:text-white">
                                                        {isBuySide
                                                            ? `${(walletBalance.quote_free || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${quoteCoin}`
                                                            : `${(walletBalance.base_free || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })} ${baseCoin}`}
                                                    </span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={onOpenExchangeModal}
                                                        className="text-cyan-600 dark:text-cyan-400 font-bold cursor-pointer"
                                                    >
                                                        Connect API →
                                                    </button>
                                                )}
                                                {hasMatchingApiKey && (
                                                    <button
                                                        type="button"
                                                        onClick={onRefreshBalance}
                                                        className="text-slate-400 cursor-pointer"
                                                    >
                                                        <RefreshCw className={`w-3 h-3 ${isLoadingBalance ? 'animate-spin' : ''}`} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">Est. Total</span>
                                            <span className="font-bold text-slate-900 dark:text-white">
                                                {estOrderNotional > 0
                                                    ? `$${estOrderNotional.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                                                    : '--'}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">Est. Fee</span>
                                            <span className="font-bold text-slate-600 dark:text-slate-300">
                                                {activeOrderType === 'SmartPeg'
                                                    ? '0.00 (0% Maker)'
                                                    : estFeeUsd > 0
                                                        ? `~$${estFeeUsd.toFixed(3)}`
                                                        : '--'}
                                            </span>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        disabled={isSubmittingOrder}
                                        onClick={onSubmitOrder}
                                        className={`w-full py-3 rounded-xl text-xs font-mono font-black uppercase tracking-wider text-white shadow-md active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                                            isBuySide ? 'bg-emerald-600' : 'bg-rose-600'
                                        }`}
                                    >
                                        {isSubmittingOrder
                                            ? 'Executing Order...'
                                            : `${isBuySide ? 'Buy / Long' : 'Sell / Short'} ${baseCoin}`}
                                    </button>
                                </div>
                            ) : (
                                <SmartOrderForm symbol={activePair} activeSide={activeOrderFormTab} />
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Bottom Dock: Instant Buy/Sell Strip on Chart + 4-Tab Thumb Navigation */}
            <div className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] space-y-1.5">
                {activeTab !== 'trade' && (
                    <div className="grid grid-cols-2 gap-1.5">
                        <button
                            type="button"
                            onClick={() => {
                                setActiveOrderFormTab('buy');
                                setActiveTab('trade');
                            }}
                            className="h-8 rounded-xl bg-emerald-600 text-white text-[10.5px] font-mono font-extrabold uppercase tracking-wider active:scale-95 shadow-sm cursor-pointer"
                        >
                            Buy / Long {baseCoin}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveOrderFormTab('sell');
                                setActiveTab('trade');
                            }}
                            className="h-8 rounded-xl bg-rose-600 text-white text-[10.5px] font-mono font-extrabold uppercase tracking-wider active:scale-95 shadow-sm cursor-pointer"
                        >
                            Sell / Short {baseCoin}
                        </button>
                    </div>
                )}

                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            { id: 'chart', label: 'Chart', icon: CandlestickChart },
                            { id: 'book', label: 'Order Book', icon: BookOpen },
                            { id: 'tape', label: 'Tape', icon: Activity },
                            { id: 'trade', label: 'Trade', icon: Zap },
                        ] as { id: MobileMarketTab; label: string; icon: any }[]
                    ).map((t) => {
                        const Icon = t.icon;
                        const active = activeTab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveTab(t.id)}
                                className={`h-10 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors active:scale-95 cursor-pointer ${
                                    active
                                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="text-[9px] font-mono font-bold leading-none">{t.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Frosted-Glass Markets Watchlist Sheet */}
            {isWatchlistSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[99985] flex flex-col justify-end">
                        <div
                            className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/60"
                            onClick={() => setIsWatchlistSheetOpen(false)}
                        />
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="cosmo-phone-glass-sheet relative w-full h-[78dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-2xl flex flex-col overflow-hidden"
                        >
                            <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0 space-y-2">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25 mx-auto" />
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        {activeMarket} Markets ({watchlist.length})
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={() => setIsWatchlistSheetOpen(false)}
                                        className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={watchlistSearch}
                                        onChange={(e) => setWatchlistSearch(e.target.value)}
                                        placeholder="Search pair (BTC, SOL, PEPE)..."
                                        className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.1] text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                                    />
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                                {watchlist.length > 0 ? (
                                    watchlist.map((pair) => (
                                        <button
                                            key={pair}
                                            type="button"
                                            onClick={() => {
                                                setActivePair(pair);
                                                setIsWatchlistSheetOpen(false);
                                                setWatchlistSearch('');
                                            }}
                                            className={`w-full px-4 py-3 text-left text-xs font-mono font-bold flex items-center justify-between cursor-pointer ${
                                                activePair === pair
                                                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                                                    : 'text-slate-800 dark:text-slate-200'
                                            }`}
                                        >
                                            <span className="flex items-center gap-2.5">
                                                {activeMarket === 'crypto' && (
                                                    <CoinLogo symbol={pair} className="w-5 h-5 shrink-0" />
                                                )}
                                                <span>{pair}</span>
                                            </span>
                                            {activePair === pair && (
                                                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                                            )}
                                        </button>
                                    ))
                                ) : (
                                    <p className="p-6 text-center text-xs font-mono text-slate-400">No matching pairs</p>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}

            {/* Frosted-Glass Live News Wire Sheet */}
            {isNewsSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[99985] flex flex-col justify-end">
                        <div
                            className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/60"
                            onClick={() => {
                                setSelectedNews(null);
                                setIsNewsSheetOpen(false);
                            }}
                        />
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="cosmo-phone-glass-sheet relative w-full max-h-[80dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-2xl flex flex-col overflow-hidden"
                        >
                            <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25 mx-auto mb-2" />
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-mono font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                                        <Newspaper className="w-3.5 h-3.5" />
                                        Live Market Wire ({newsData.length})
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedNews(null);
                                            setIsNewsSheetOpen(false);
                                        }}
                                        className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                                {selectedNews ? (
                                    <div className="space-y-3 p-2">
                                        <div className="flex items-center justify-between">
                                            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 border border-rose-500/30 text-[10px] font-mono font-bold uppercase">
                                                {selectedNews.source}
                                            </span>
                                            <span
                                                className={`text-[10.5px] font-mono font-black uppercase ${
                                                    selectedNews.sentiment === 'positive'
                                                        ? 'text-emerald-500'
                                                        : selectedNews.sentiment === 'negative'
                                                            ? 'text-rose-500'
                                                            : 'text-amber-500'
                                                }`}
                                            >
                                                {selectedNews.sentiment || 'Neutral'}
                                            </span>
                                        </div>
                                        <h4 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                                            {selectedNews.text}
                                        </h4>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedNews(null)}
                                            className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] text-xs font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                        >
                                            ← Back to All Headlines
                                        </button>
                                    </div>
                                ) : (
                                    newsData.slice(0, 20).map((item, idx) => (
                                        <button
                                            key={`${item.id || idx}-${idx}`}
                                            type="button"
                                            onClick={() => setSelectedNews(item)}
                                            className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-left space-y-1 active:scale-[0.99] cursor-pointer"
                                        >
                                            <div className="flex items-center justify-between text-[9.5px] font-mono">
                                                <span className="font-black text-cyan-600 dark:text-cyan-400 uppercase">
                                                    [{item.source}]
                                                </span>
                                                <span
                                                    className={`font-bold uppercase ${
                                                        item.sentiment === 'positive'
                                                            ? 'text-emerald-500'
                                                            : item.sentiment === 'negative'
                                                                ? 'text-rose-500'
                                                                : 'text-amber-500'
                                                    }`}
                                                >
                                                    {item.sentiment || 'Neutral'}
                                                </span>
                                            </div>
                                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
                                                {item.text}
                                            </p>
                                        </button>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default MobileLiveMarketShell;
