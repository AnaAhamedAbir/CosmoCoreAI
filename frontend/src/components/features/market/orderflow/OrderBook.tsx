import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ChevronDown, Zap } from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { getAdaptiveBuckets } from './orderFlowHelpers';
import { DepthChart } from './DepthChart';

export type L2Event = {
    id: number;
    time: string;
    type: 'new_wall' | 'removed' | 'absorbed' | 'spoof';
    side: 'bid' | 'ask';
    price: number;
    size: number;
};

export interface OrderBookProps {
    symbol?: string;
    bids: any[];
    asks: any[];
    maxTotal: number;
    volumeThreshold: number;
    volumeMode?: 'base' | 'quote';
    compact?: boolean;
    onPriceSelect?: (price: number, side?: 'buy' | 'sell') => void;
    onPriceHover?: (info: { price: number; side: 'buy' | 'sell' } | null) => void;
}

export const OrderBook: React.FC<OrderBookProps> = ({
    symbol = '',
    bids,
    asks,
    maxTotal,
    volumeThreshold,
    volumeMode = 'base',
    compact = false,
    onPriceSelect,
    onPriceHover,
}) => {
    const [view, setView] = useState<'side' | 'book' | 'depth'>(() => (compact ? 'side' : 'book'));
    const [isTapeExpanded, setIsTapeExpanded] = useState<boolean>(() => !compact);
    const asksScrollRef = useRef<HTMLDivElement>(null);
    const [bucket, setBucket] = useState<number>(0);
    const [events, setEvents] = useState<L2Event[]>([]);
    const prevBidsRef = useRef<Map<number, number>>(new Map());
    const prevAsksRef = useRef<Map<number, number>>(new Map());
    const wallTimestampsRef = useRef<Map<string, number>>(new Map());
    const hasSeededBookRef = useRef<boolean>(false);
    const prevSpanRef = useRef<{ bestBid: number; bestAsk: number; minBid: number; maxAsk: number }>({
        bestBid: 0,
        bestAsk: 0,
        minBid: 0,
        maxAsk: Infinity,
    });
    const eventIdRef = useRef(0);

    useEffect(() => {
        prevBidsRef.current.clear();
        prevAsksRef.current.clear();
        wallTimestampsRef.current.clear();
        hasSeededBookRef.current = false;
        prevSpanRef.current = { bestBid: 0, bestAsk: 0, minBid: 0, maxAsk: Infinity };
        setEvents([]);
    }, [symbol]);

    const isEmpty = bids.length === 0 && asks.length === 0;

    const refMidPrice = useMemo(() => {
        const b = bids.length > 0 ? Number(bids[0]?.price || 0) : 0;
        const a = asks.length > 0 ? Number(asks[0]?.price || 0) : 0;
        return b > 0 && a > 0 ? (b + a) / 2 : b || a || 0;
    }, [bids, asks]);

    const bucketOptions = useMemo(() => getAdaptiveBuckets(refMidPrice), [refMidPrice]);

    useEffect(() => {
        if (bucket !== 0 && !bucketOptions.includes(bucket)) {
            setBucket(0);
        }
    }, [bucket, bucketOptions]);

    const formatPrice = (price: number) => {
        if (price < 0.000001) return price.toFixed(12);
        if (price < 0.00001) return price.toFixed(10);
        if (price < 0.0001) return price.toFixed(8);
        if (price < 0.001) return price.toFixed(6);
        if (price < 1) return price.toFixed(5);
        if (price < 10) return price.toFixed(4);
        return price.toFixed(2);
    };
    const formatSize = (s: number) => {
        if (s >= 1_000_000_000) return (s / 1_000_000_000).toFixed(2) + 'B';
        if (s >= 1_000_000) return (s / 1_000_000).toFixed(2) + 'M';
        if (s >= 1_000) return (s / 1_000).toFixed(2) + 'k';
        return s.toFixed(2);
    };
    const nowStr = () => new Date().toLocaleTimeString('en-US', { hour12: false });
    const addEvent = (ev: Omit<L2Event, 'id' | 'time'>) =>
        setEvents(prev => [{ ...ev, id: ++eventIdRef.current, time: nowStr() }, ...prev].slice(0, 60));

    const sigSize = useMemo(() => {
        if (volumeThreshold > 0) {
            if (volumeMode === 'quote') return volumeThreshold;
            return volumeThreshold * (refMidPrice > 0 ? refMidPrice : 1);
        }
        const totalBidQuote = bids.reduce((s: number, b: any) => s + Number(b.size || 0) * Number(b.price || 0), 0);
        const totalAskQuote = asks.reduce((s: number, a: any) => s + Number(a.size || 0) * Number(a.price || 0), 0);
        return Math.max(10_000, Math.max(totalBidQuote, totalAskQuote) * 0.08);
    }, [bids, asks, volumeThreshold, volumeMode, refMidPrice]);

    // Absorption, Spoof & Event Detection
    useEffect(() => {
        if (bids.length === 0 && asks.length === 0) {
            prevBidsRef.current.clear();
            prevAsksRef.current.clear();
            wallTimestampsRef.current.clear();
            hasSeededBookRef.current = false;
            setEvents([]);
            return;
        }
        const nowMs = Date.now();
        const curBids = new Map<number, number>(bids.map((b: any) => [b.price, b.size * b.price]));
        const curAsks = new Map<number, number>(asks.map((a: any) => [a.price, a.size * a.price]));

        if (!hasSeededBookRef.current) {
            hasSeededBookRef.current = true;
            curBids.forEach((qv, price) => {
                if (qv >= sigSize) wallTimestampsRef.current.set(`bid-${price}`, nowMs);
            });
            curAsks.forEach((qv, price) => {
                if (qv >= sigSize) wallTimestampsRef.current.set(`ask-${price}`, nowMs);
            });
            prevBidsRef.current = curBids;
            prevAsksRef.current = curAsks;
            return;
        }

        curBids.forEach((qv, price) => {
            const key = `bid-${price}`;
            const prevQv = prevBidsRef.current.get(price) || 0;
            if (qv >= sigSize && prevQv < sigSize) {
                wallTimestampsRef.current.set(key, nowMs);
                addEvent({ type: 'new_wall', side: 'bid', price, size: qv });
            }
        });
        curAsks.forEach((qv, price) => {
            const key = `ask-${price}`;
            const prevQv = prevAsksRef.current.get(price) || 0;
            if (qv >= sigSize && prevQv < sigSize) {
                wallTimestampsRef.current.set(key, nowMs);
                addEvent({ type: 'new_wall', side: 'ask', price, size: qv });
            }
        });

        const curBestBid = bids.length > 0 ? Math.max(...bids.map((b: any) => Number(b.price || 0))) : 0;
        const curBestAsk = asks.length > 0 ? Math.min(...asks.map((a: any) => Number(a.price || 0))) : 0;
        const minBidPrice = bids.length > 0 ? Math.min(...bids.map((b: any) => Number(b.price || 0))) : 0;
        const maxAskPrice = asks.length > 0 ? Math.max(...asks.map((a: any) => Number(a.price || 0))) : Infinity;
        const prevSpan = prevSpanRef.current;

        prevBidsRef.current.forEach((qv, price) => {
            const key = `bid-${price}`;
            if (qv >= sigSize && !curBids.has(price)) {
                const scrolledOff =
                    bids.length >= 20 &&
                    price < minBidPrice &&
                    prevSpan.minBid > 0 &&
                    price <= prevSpan.minBid * 1.0005 &&
                    curBestBid > prevSpan.bestBid;
                if (scrolledOff) {
                    wallTimestampsRef.current.delete(key);
                    return;
                }
                const firstSeen = wallTimestampsRef.current.get(key);
                wallTimestampsRef.current.delete(key);
                if (firstSeen === undefined) return;
                const elapsed = nowMs - firstSeen;
                addEvent({ type: elapsed < 6000 ? 'spoof' : 'removed', side: 'bid', price, size: qv });
            }
        });
        prevAsksRef.current.forEach((qv, price) => {
            const key = `ask-${price}`;
            if (qv >= sigSize && !curAsks.has(price)) {
                const scrolledOff =
                    asks.length >= 20 &&
                    price > maxAskPrice &&
                    Number.isFinite(prevSpan.maxAsk) &&
                    price >= prevSpan.maxAsk * 0.9995 &&
                    curBestAsk < prevSpan.bestAsk;
                if (scrolledOff) {
                    wallTimestampsRef.current.delete(key);
                    return;
                }
                const firstSeen = wallTimestampsRef.current.get(key);
                wallTimestampsRef.current.delete(key);
                if (firstSeen === undefined) return;
                const elapsed = nowMs - firstSeen;
                addEvent({ type: elapsed < 6000 ? 'spoof' : 'removed', side: 'ask', price, size: qv });
            }
        });

        prevSpanRef.current = { bestBid: curBestBid, bestAsk: curBestAsk, minBid: minBidPrice, maxAsk: maxAskPrice };

        prevBidsRef.current.forEach((prevQv, price) => {
            const curQv = curBids.get(price);
            if (prevQv >= sigSize && curQv !== undefined && curQv < prevQv * 0.5)
                addEvent({ type: 'absorbed', side: 'bid', price, size: prevQv - curQv });
        });
        prevAsksRef.current.forEach((prevQv, price) => {
            const curQv = curAsks.get(price);
            if (prevQv >= sigSize && curQv !== undefined && curQv < prevQv * 0.5)
                addEvent({ type: 'absorbed', side: 'ask', price, size: prevQv - curQv });
        });

        prevBidsRef.current = curBids;
        prevAsksRef.current = curAsks;
    }, [bids, asks, sigSize]);

    const imbalance = useMemo(() => {
        const bidPow = bids.reduce((s: number, b: any) => s + b.size * b.price, 0);
        const askPow = asks.reduce((s: number, a: any) => s + a.size * a.price, 0);
        const total = bidPow + askPow;
        return total === 0 ? 0.5 : bidPow / total;
    }, [bids, asks]);
    const imbalancePct = Math.round(imbalance * 100);
    const imbalanceColor = imbalance > 0.6 ? '#10b981' : imbalance < 0.4 ? '#f43f5e' : '#f59e0b';
    const imbalanceLabel = imbalance > 0.65 ? 'Strong Buy' : imbalance < 0.35 ? 'Strong Sell' : imbalance > 0.55 ? 'Buy Bias' : imbalance < 0.45 ? 'Sell Bias' : 'Balanced';

    const isOrderBookThermalGuard = isThermalGuardActive();
    const { displayBids, displayAsks, displayMax } = useMemo(() => {
        const rowCap = isOrderBookThermalGuard ? 20 : 60;
        if (bucket === 0) {
            const topBids = bids.slice(0, rowCap);
            const topAsks = asks.slice(0, rowCap);
            const mxB = topBids.length > 0 ? Number(topBids[topBids.length - 1]?.total || 0) : 0;
            const mxA = topAsks.length > 0 ? Number(topAsks[topAsks.length - 1]?.total || 0) : 0;
            return {
                displayBids: topBids,
                displayAsks: topAsks,
                displayMax: Math.max(mxB, mxA, maxTotal, 1),
            };
        }
        const group = (levels: any[], side: 'bid' | 'ask') => {
            const map = new Map<number, { price: number; size: number; total: number }>();
            levels.forEach((l: any) => {
                const key = side === 'bid' ? Math.floor(l.price / bucket) * bucket : Math.ceil(l.price / bucket) * bucket;
                const ex = map.get(key);
                if (ex) ex.size += l.size;
                else map.set(key, { price: key, size: l.size, total: 0 });
            });
            const arr = Array.from(map.values()).sort((a, b) => side === 'bid' ? b.price - a.price : a.price - b.price);
            let cum = 0; arr.forEach(l => { cum += l.size; l.total = cum; });
            return arr.slice(0, rowCap);
        };
        const gb = group(bids, 'bid');
        const ga = group(asks, 'ask');
        const mxB = gb.length ? gb[gb.length - 1].total : 0;
        const mxA = ga.length ? ga[ga.length - 1].total : 0;
        return { displayBids: gb, displayAsks: ga, displayMax: Math.max(mxB, mxA, 1) };
    }, [bids, asks, bucket, maxTotal, isOrderBookThermalGuard]);

    const depthData = useMemo(() => {
        const bidLevels = [...bids].sort((a: any, b: any) => b.price - a.price);
        const askLevels = [...asks].sort((a: any, b: any) => a.price - b.price);
        let c = 0;
        const bidPoints = bidLevels.map((b: any) => { c += b.size; return { price: b.price, vol: c }; }).reverse();
        c = 0;
        const askPoints = askLevels.map((a: any) => { c += a.size; return { price: a.price, vol: c }; });
        return { bidPoints, askPoints };
    }, [bids, asks]);

    const eventCfg: Record<L2Event['type'], { label: string; textClass: string; indicator: 'emerald-dot' | 'rose-dot' | 'zap' | 'warn' }> = {
        new_wall: { label: 'NEW WALL', textClass: 'text-emerald-600 dark:text-emerald-400', indicator: 'emerald-dot' },
        removed: { label: 'REMOVED', textClass: 'text-rose-600 dark:text-rose-400', indicator: 'rose-dot' },
        absorbed: { label: 'ABSORBED', textClass: 'text-amber-600 dark:text-amber-400', indicator: 'zap' },
        spoof: { label: 'SPOOF?', textClass: 'text-amber-600 dark:text-amber-300', indicator: 'warn' },
    };

    const renderEventIndicator = (indicator: 'emerald-dot' | 'rose-dot' | 'zap' | 'warn') => {
        if (indicator === 'emerald-dot') return <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />;
        if (indicator === 'rose-dot') return <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />;
        if (indicator === 'zap') return <Zap className="w-2.5 h-2.5 shrink-0" />;
        return <AlertTriangle className="w-2.5 h-2.5 shrink-0" />;
    };

    const bestBidPrice = useMemo(
        () => (bids.length > 0 ? Math.max(...bids.map((b: any) => Number(b.price || 0))) : 0),
        [bids]
    );
    const bestAskPrice = useMemo(
        () => (asks.length > 0 ? Math.min(...asks.map((a: any) => Number(a.price || 0))) : 0),
        [asks]
    );
    const spreadInfo = useMemo(() => {
        if (bestBidPrice <= 0 || bestAskPrice <= 0) return null;
        const raw = Math.max(0, bestAskPrice - bestBidPrice);
        const bps = (raw / bestBidPrice) * 10000;
        return { raw, bps };
    }, [bestBidPrice, bestAskPrice]);

    // Ensure vertical Ladder asks always start scrolled to bottom (best ask right above Spread) on mobile Chrome
    useEffect(() => {
        if (view !== 'book' || !asksScrollRef.current) return;
        asksScrollRef.current.scrollTop = asksScrollRef.current.scrollHeight;
    }, [view, symbol, bucket, isEmpty]);

    const sideRowsCount = Math.max(displayBids.length, displayAsks.length);
    const ladderAsksTopDown = useMemo(() => [...displayAsks].reverse(), [displayAsks]);

    return (
        <div className="flex flex-col h-full font-mono text-[11px] select-none overflow-hidden bg-white dark:bg-[#090D16] text-slate-800 dark:text-slate-100">
            {isEmpty ? (
                <div className="flex-1 flex items-center justify-center text-slate-500 dark:text-slate-400 text-xs">Loading Level-2 order book...</div>
            ) : (<>
                {compact ? (
                    /* Ultra-slim Combined Imbalance + Spread Strip for Mobile Split Panel */
                    <div className="px-2 py-1 flex-shrink-0 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono tabular-nums">
                            <span className="font-bold" style={{ color: imbalanceColor }}>
                                {imbalancePct}% B · {100 - imbalancePct}% A
                            </span>
                            {spreadInfo && (
                                <span className="text-slate-500 dark:text-slate-400">
                                    Sprd <strong className="text-slate-900 dark:text-slate-100">${formatPrice(spreadInfo.raw)}</strong> ({spreadInfo.bps.toFixed(1)} bps)
                                </span>
                            )}
                        </div>
                        <div className="relative h-1 rounded-full bg-rose-500/30 overflow-hidden">
                            <div
                                className="absolute left-0 top-0 h-full rounded-full"
                                style={{ width: `${imbalancePct}%`, backgroundColor: imbalanceColor }}
                            />
                            <div className="absolute left-1/2 top-0 h-full w-px bg-slate-900/30 dark:bg-white/30" />
                        </div>
                    </div>
                ) : (
                    <div className="px-2.5 pt-2 pb-1.5 flex-shrink-0 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810]">
                        <div className="flex justify-between items-center mb-1">
                            <span className="text-[9.5px] uppercase tracking-wider font-bold" style={{ color: imbalanceColor }}>{imbalanceLabel}</span>
                            <span className="text-[9.5px] text-slate-600 dark:text-slate-400 font-mono tabular-nums font-semibold">{imbalancePct}% Bid · {100 - imbalancePct}% Ask</span>
                        </div>
                        <div className="relative h-1 rounded-full bg-rose-500/30 overflow-hidden">
                            <div className={`absolute left-0 top-0 h-full rounded-full ${isOrderBookThermalGuard ? '' : 'transition-all duration-300'}`}
                                style={{ width: `${imbalancePct}%`, backgroundColor: imbalanceColor }} />
                            <div className="absolute left-1/2 top-0 h-full w-px bg-slate-900/30 dark:bg-white/30" />
                        </div>
                        <div className="flex justify-between text-[8.5px] text-slate-500 dark:text-slate-400 mt-1 font-medium">
                            <span>Bids Dominance</span>
                            <span className="text-slate-500 dark:text-slate-400">Click row to snap price</span>
                            <span>Asks Dominance</span>
                        </div>
                    </div>
                )}

                <div className={`flex items-center justify-between ${compact ? 'px-2 py-1' : 'px-2.5 py-1.5'} border-b border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#090D16] flex-shrink-0 gap-1.5`}>
                    <div className="flex p-[2px] rounded-md bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-[9px] shrink-0">
                        {(compact
                            ? ([
                                { id: 'side', label: 'Side' },
                                { id: 'book', label: 'Ladder' },
                                { id: 'depth', label: 'Depth' },
                            ] as const)
                            : ([
                                { id: 'book', label: 'book' },
                                { id: 'side', label: 'side' },
                                { id: 'depth', label: 'depth' },
                            ] as const)
                        ).map((v) => (
                            <button
                                key={v.id}
                                type="button"
                                onClick={() => setView(v.id)}
                                className={`px-2 py-[2px] rounded-[4px] uppercase tracking-wider font-semibold transition-colors cursor-pointer ${view === v.id ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 shadow-sm ring-1 ring-slate-900/15 dark:ring-0' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`}
                            >
                                {v.label}
                            </button>
                        ))}
                    </div>
                    {view !== 'depth' && (
                        <div className={`flex items-center gap-0.5 ${compact ? 'flex-nowrap overflow-x-auto hide-scrollbar min-w-0' : 'flex-wrap justify-end'}`}>
                            <span className="text-[8.5px] text-slate-500 dark:text-slate-400 mr-0.5 uppercase tracking-wider font-semibold shrink-0">Grp</span>
                            {bucketOptions.map(b => (
                                <button key={b} type="button" onClick={() => setBucket(b)}
                                    className={`shrink-0 px-1.5 py-[2px] rounded text-[8.5px] font-mono tabular-nums font-semibold transition-colors cursor-pointer ${bucket === b ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 shadow-sm ring-1 ring-slate-900/15 dark:ring-0' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.05]'}`}>
                                    {b === 0 ? 'Tick' : b}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {view === 'depth' ? (
                    <div className="flex-1 p-2 overflow-hidden">
                        <DepthChart bidPoints={depthData.bidPoints} askPoints={depthData.askPoints} formatPrice={formatPrice} formatSize={formatSize} />
                    </div>
                ) : view === 'side' ? (
                    /* Mobile Pro Side-by-Side Order Book: Top Bids (Left) | Top Asks (Right) */
                    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                        <div className="grid grid-cols-2 text-slate-500 dark:text-slate-400 py-1 px-2 uppercase tracking-wider font-semibold flex-shrink-0 text-[9px] border-b border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#050810]/60">
                            <div className="flex justify-between pr-1.5 border-r border-slate-200 dark:border-white/[0.08]">
                                <span>Size</span>
                                <span className="text-emerald-600 dark:text-emerald-400">Bid (USD)</span>
                            </div>
                            <div className="flex justify-between pl-1.5">
                                <span className="text-rose-600 dark:text-rose-400">Ask (USD)</span>
                                <span>Size</span>
                            </div>
                        </div>
                        <div
                            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar touch-pan-y"
                            onMouseLeave={() => onPriceHover?.(null)}
                        >
                            {Array.from({ length: sideRowsCount }).map((_, idx) => {
                                const bid = displayBids[idx];
                                const ask = displayAsks[idx];
                                const isBidWall = bid ? bid.size * bid.price >= sigSize : false;
                                const isAskWall = ask ? ask.size * ask.price >= sigSize : false;
                                return (
                                    <div
                                        key={idx}
                                        className="grid grid-cols-2 border-b border-slate-100/80 dark:border-white/[0.03] last:border-0 text-[10.5px] font-mono tabular-nums"
                                    >
                                        {/* Left: Bid */}
                                        {bid ? (
                                            <div
                                                onClick={() => onPriceSelect?.(bid.price, 'buy')}
                                                onMouseEnter={() => onPriceHover?.({ price: bid.price, side: 'buy' })}
                                                className={`relative flex items-center justify-between px-2 py-[3px] border-r border-slate-200/80 dark:border-white/[0.06] cursor-pointer active:bg-emerald-500/15 ${isBidWall ? 'bg-emerald-500/[0.09] ring-1 ring-inset ring-emerald-500/35' : ''}`}
                                            >
                                                <div
                                                    className="absolute right-0 top-0 h-full bg-emerald-500/15 dark:bg-emerald-500/20 pointer-events-none"
                                                    style={{ width: `${Math.min(100, (bid.total / displayMax) * 100)}%` }}
                                                />
                                                <span className={`relative z-10 text-[10px] ${isBidWall ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                                                    {formatSize(bid.size)}
                                                </span>
                                                <span className={`relative z-10 font-bold flex items-center gap-1 ${isBidWall ? 'text-emerald-600 dark:text-emerald-300' : 'text-emerald-600/90 dark:text-emerald-400'}`}>
                                                    {isBidWall && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />}
                                                    {formatPrice(bid.price)}
                                                </span>
                                            </div>
                                        ) : (
                                            <div className="border-r border-slate-200/80 dark:border-white/[0.06]" />
                                        )}

                                        {/* Right: Ask */}
                                        {ask ? (
                                            <div
                                                onClick={() => onPriceSelect?.(ask.price, 'sell')}
                                                onMouseEnter={() => onPriceHover?.({ price: ask.price, side: 'sell' })}
                                                className={`relative flex items-center justify-between px-2 py-[3px] cursor-pointer active:bg-rose-500/15 ${isAskWall ? 'bg-rose-500/[0.09] ring-1 ring-inset ring-rose-500/35' : ''}`}
                                            >
                                                <div
                                                    className="absolute left-0 top-0 h-full bg-rose-500/15 dark:bg-rose-500/20 pointer-events-none"
                                                    style={{ width: `${Math.min(100, (ask.total / displayMax) * 100)}%` }}
                                                />
                                                <span className={`relative z-10 font-bold flex items-center gap-1 ${isAskWall ? 'text-rose-600 dark:text-rose-300' : 'text-rose-600/90 dark:text-rose-400'}`}>
                                                    {formatPrice(ask.price)}
                                                    {isAskWall && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />}
                                                </span>
                                                <span className={`relative z-10 text-[10px] ${isAskWall ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                                                    {formatSize(ask.size)}
                                                </span>
                                            </div>
                                        ) : (
                                            <div />
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="flex text-slate-500 dark:text-slate-400 py-1 px-2.5 uppercase tracking-wider font-semibold flex-shrink-0 text-[9px] border-b border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#050810]/60">
                            <div className="w-2/5 text-left">Price (USD)</div>
                            <div className="w-[30%] text-right">Size</div>
                            <div className="w-[30%] text-right">Cum. Total</div>
                        </div>

                        <div
                            ref={asksScrollRef}
                            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col touch-pan-y"
                            onMouseLeave={() => onPriceHover?.(null)}
                        >
                            <div className="mt-auto">
                            {ladderAsksTopDown.map((ask: any, i: number) => {
                                const isWall = ask.size * ask.price >= sigSize;
                                return (
                                    <div
                                        key={i}
                                        onClick={() => onPriceSelect?.(ask.price, 'sell')}
                                        onMouseEnter={() => onPriceHover?.({ price: ask.price, side: 'sell' })}
                                        title={`Click to snap Manual Trade to Ask @ $${formatPrice(ask.price)}`}
                                        className={`flex items-center px-2.5 py-[2px] leading-tight relative hover:bg-rose-500/10 cursor-pointer shrink-0 transition-colors font-mono tabular-nums ${isWall ? 'ring-1 ring-inset ring-rose-500/35 bg-rose-500/[0.06]' : ''}`}
                                    >
                                        <div className={`absolute right-0 top-0 h-full bg-rose-500/15 dark:bg-rose-500/20 ${isOrderBookThermalGuard ? '' : 'transition-all duration-300'} pointer-events-none`}
                                            style={{ width: `${Math.min(100, (ask.total / displayMax) * 100)}%` }} />
                                        <div className={`w-2/5 text-left relative z-10 font-mono tabular-nums font-semibold flex items-center gap-1 ${isWall ? 'text-rose-600 dark:text-rose-300' : 'text-rose-600/90 dark:text-rose-400/90'}`}>
                                            <span>{formatPrice(ask.price)}</span>
                                            {isWall && (
                                                <span className="px-1 py-[2px] leading-none rounded bg-amber-500/15 border border-amber-500/35 text-[7.5px] font-bold uppercase text-amber-700 dark:text-amber-300">
                                                    WALL
                                                </span>
                                            )}
                                        </div>
                                        <div className={`w-[30%] text-right relative z-10 font-mono tabular-nums ${isWall ? 'text-slate-900 dark:text-white font-bold' : 'text-slate-700 dark:text-slate-200'}`}>
                                            {formatSize(ask.size)}
                                        </div>
                                        <div className="w-[30%] text-right text-slate-500 dark:text-slate-400 relative z-10 font-mono tabular-nums">
                                            {formatSize(ask.total)}
                                        </div>
                                    </div>
                                );
                            })}
                            </div>
                        </div>

                        <div className="flex-shrink-0 px-2.5 py-1.5 border-y border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810]">
                            <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                                    Spread
                                </span>
                                {spreadInfo ? (
                                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                                        <span className="text-slate-900 dark:text-slate-100 font-bold">
                                            ${formatPrice(spreadInfo.raw)}
                                        </span>
                                        <span className="px-1.5 py-[2px] leading-none rounded bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 text-[9px] font-semibold">
                                            {spreadInfo.bps.toFixed(1)} bps
                                        </span>
                                    </div>
                                ) : (
                                    <span className="text-slate-400 font-mono tabular-nums">--</span>
                                )}
                            </div>
                        </div>

                        <div
                            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar touch-pan-y"
                            onMouseLeave={() => onPriceHover?.(null)}
                        >
                            {displayBids.map((bid: any, i: number) => {
                                const isWall = bid.size * bid.price >= sigSize;
                                return (
                                    <div
                                        key={i}
                                        onClick={() => onPriceSelect?.(bid.price, 'buy')}
                                        onMouseEnter={() => onPriceHover?.({ price: bid.price, side: 'buy' })}
                                        title={`Click to snap Manual Trade to Bid @ $${formatPrice(bid.price)}`}
                                        className={`flex items-center px-2.5 py-[2px] leading-tight relative hover:bg-emerald-500/10 cursor-pointer transition-colors font-mono tabular-nums ${isWall ? 'ring-1 ring-inset ring-emerald-500/35 bg-emerald-500/[0.06]' : ''}`}
                                    >
                                        <div className={`absolute right-0 top-0 h-full bg-emerald-500/15 dark:bg-emerald-500/20 ${isOrderBookThermalGuard ? '' : 'transition-all duration-300'} pointer-events-none`}
                                            style={{ width: `${Math.min(100, (bid.total / displayMax) * 100)}%` }} />
                                        <div className={`w-2/5 text-left relative z-10 font-mono tabular-nums font-semibold flex items-center gap-1 ${isWall ? 'text-emerald-600 dark:text-emerald-300' : 'text-emerald-600/90 dark:text-emerald-400/90'}`}>
                                            <span>{formatPrice(bid.price)}</span>
                                            {isWall && (
                                                <span className="px-1 py-[2px] leading-none rounded bg-amber-500/15 border border-amber-500/35 text-[7.5px] font-bold uppercase text-amber-700 dark:text-amber-300">
                                                    WALL
                                                </span>
                                            )}
                                        </div>
                                        <div className={`w-[30%] text-right relative z-10 font-mono tabular-nums ${isWall ? 'text-slate-900 dark:text-white font-bold' : 'text-slate-700 dark:text-slate-200'}`}>
                                            {formatSize(bid.size)}
                                        </div>
                                        <div className="w-[30%] text-right text-slate-500 dark:text-slate-400 relative z-10 font-mono tabular-nums">
                                            {formatSize(bid.total)}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}

                <div className="flex-shrink-0 border-t border-slate-200 dark:border-white/[0.08]">
                    <div
                        onClick={compact ? () => setIsTapeExpanded((v) => !v) : undefined}
                        className={`flex items-center justify-between px-2.5 py-1 bg-slate-50 dark:bg-[#050810] border-b border-slate-200/80 dark:border-white/[0.06] ${compact ? 'cursor-pointer' : ''}`}
                    >
                        <span className="text-[9.5px] uppercase tracking-wider text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1.5">
                            <Activity className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>Whale & Spoof Tape</span>
                            {events.length > 0 && (
                                <span className="px-1.5 py-[2px] leading-none rounded bg-slate-200/80 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 text-[9px] font-mono tabular-nums font-semibold">
                                    {events.length}
                                </span>
                            )}
                        </span>
                        <div className="flex items-center gap-1.5">
                            {events.length > 0 && isTapeExpanded && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setEvents([]);
                                    }}
                                    className="text-[9px] text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors uppercase font-semibold tracking-wider cursor-pointer"
                                >
                                    clear
                                </button>
                            )}
                            {compact && (
                                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${isTapeExpanded ? 'rotate-180' : ''}`} />
                            )}
                        </div>
                    </div>
                    {isTapeExpanded && (
                    <div
                        className="h-[68px] overflow-y-auto custom-scrollbar bg-white dark:bg-[#090D16]"
                        onMouseLeave={() => onPriceHover?.(null)}
                    >
                        {events.length === 0 ? (
                            <div className="text-center text-[10px] text-slate-500 dark:text-slate-400 py-6">Monitoring L2 depth for Whale Walls, Absorption & Spoofing...</div>
                        ) : events.map(ev => {
                            const cfg = eventCfg[ev.type];
                            return (
                                <div
                                    key={ev.id}
                                    onClick={() => onPriceSelect?.(ev.price, ev.side === 'bid' ? 'buy' : 'sell')}
                                    onMouseEnter={() => onPriceHover?.({ price: ev.price, side: ev.side === 'bid' ? 'buy' : 'sell' })}
                                    title={`Click to snap Manual Trade to ${cfg.label} @ $${formatPrice(ev.price)}`}
                                    className="flex items-center gap-2 px-2.5 py-[3px] hover:bg-slate-100/80 dark:hover:bg-white/[0.04] border-b border-slate-200/60 dark:border-white/[0.05] last:border-0 transition-colors cursor-pointer font-mono tabular-nums"
                                >
                                    <span className="text-[9px] text-slate-500 dark:text-slate-400 tabular-nums w-[48px] flex-shrink-0 font-medium">{ev.time}</span>
                                    <span className={`inline-flex items-center gap-1 text-[9.5px] font-semibold w-[68px] flex-shrink-0 ${cfg.textClass}`}>
                                        {renderEventIndicator(cfg.indicator)}
                                        <span>{cfg.label}</span>
                                    </span>
                                    <span className={`text-[9.5px] font-bold w-[24px] flex-shrink-0 ${ev.side === 'bid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{ev.side.toUpperCase()}</span>
                                    <span className="text-[10px] text-slate-800 dark:text-slate-200 truncate font-mono tabular-nums tracking-tight">${formatSize(ev.size)} <span className="text-slate-400 text-[9px] mx-0.5">@</span> ${formatPrice(ev.price)}</span>
                                </div>
                            );
                        })}
                    </div>
                    )}
                </div>
            </>)}
        </div>
    );
};
