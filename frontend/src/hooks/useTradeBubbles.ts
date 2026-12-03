import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { computeAdaptivePriceStep, snapPriceToStep } from '@/utils/orderflowMath';
import { alignCandleBucketSec } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface TradeBubbleRow {
    time: number;
    trade_time_ms: number;
    price: number;
    volume: number;
    notional_usd: number;
    max_fill_usd?: number;
    side: 'buy' | 'sell';
    print_count?: number;
    z_score?: number;
    tier?: 'whale' | 'institutional' | 'block' | string;
    live_detected_at?: number;
}

export interface TradeBubblesMeta {
    symbol: string;
    exchange: string;
    interval: string;
    percentile: number;
    min_notional_usd: number;
    cluster_sweeps: boolean;
    tick_step: number;
    source: string;
    trade_count: number;
    bubble_count: number;
    buy_count: number;
    sell_count: number;
    whale_count: number;
    sweep_count: number;
    buy_notional_usd: number;
    sell_notional_usd: number;
    net_delta_usd: number;
    threshold_volume: number;
    threshold_notional_usd: number;
    mean_notional_usd: number;
    max_notional_usd: number;
    largest_price: number;
    largest_side: 'buy' | 'sell' | null;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    supported: boolean;
    reason: string | null;
    live_ticks_merged?: number;
}

export interface UseTradeBubblesOptions {
    percentile?: number;
    minNotionalUsd?: number;
    clusterSweeps?: boolean;
    proUnlocked?: boolean;
}

const classifyBubbleTier = (
    notionalUsd: number,
    thresholdNotional: number,
    zScore: number,
    printCount: number
): 'whale' | 'institutional' | 'block' => {
    const ratio = notionalUsd / Math.max(thresholdNotional, 1e-9);
    if (zScore >= 4.0 || ratio >= 4.0 || printCount >= 5) return 'whale';
    if (zScore >= 2.0 || ratio >= 2.0 || printCount >= 3) return 'institutional';
    return 'block';
};

export const useTradeBubbles = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    limit: number = 1000,
    options?: UseTradeBubblesOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const effPct = proUnlocked ? Math.max(80, Math.min(99.5, Number(options?.percentile || 95))) : 95;
    const effMinNotional = proUnlocked ? Math.max(0, Number(options?.minNotionalUsd || 0)) : 0;
    const effCluster = proUnlocked ? options?.clusterSweeps !== false : true;
    const effMaxBubbles = proUnlocked ? 80 : 20;

    const [bubbles, setBubbles] = useState<TradeBubbleRow[]>([]);
    const [meta, setMeta] = useState<TradeBubblesMeta | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const bubblesMapRef = useRef<Map<string, TradeBubbleRow>>(new Map());
    const baseMetaRef = useRef<TradeBubblesMeta | null>(null);
    const tickStepRef = useRef<number>(0);
    const liveTicksCountRef = useRef<number>(0);
    const lastFetchedWallMsRef = useRef<number>(0);
    const seenTradeIdsRef = useRef<Set<string>>(new Set());
    const recentNotionalsRef = useRef<number[]>([]);
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            bubblesMapRef.current.clear();
            baseMetaRef.current = null;
            tickStepRef.current = 0;
            liveTicksCountRef.current = 0;
            seenTradeIdsRef.current.clear();
            recentNotionalsRef.current = [];
            setBubbles([]);
            setMeta(null);
            setLoading(false);
            setError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        const buildBubbleKey = (row: TradeBubbleRow): string => {
            if (effCluster) {
                const step = tickStepRef.current || computeAdaptivePriceStep(row.price, 0.0004);
                const snapped = step > 0 ? snapPriceToStep(row.price, step, 'floor') : row.price;
                return `${row.time}|${row.side}|${snapped.toPrecision(8)}`;
            }
            return `${row.time}|${row.trade_time_ms}|${row.side}|${row.price.toPrecision(8)}`;
        };

        const computeAndPublish = (isLiveUpdate: boolean) => {
            if (!isMounted) return;
            const list = Array.from(bubblesMapRef.current.values());
            list.sort((a, b) => (b.notional_usd - a.notional_usd) || (b.trade_time_ms - a.trade_time_ms));
            const capped = list.slice(0, effMaxBubbles);
            capped.sort((a, b) => (a.time - b.time) || (a.trade_time_ms - b.trade_time_ms));
            setBubbles(capped);

            const curMeta = baseMetaRef.current;
            if (curMeta) {
                let buyNotional = 0;
                let sellNotional = 0;
                let buyCount = 0;
                let sellCount = 0;
                let whaleCount = 0;
                let sweepCount = 0;
                let largest: TradeBubbleRow | null = null;
                for (let i = 0; i < capped.length; i++) {
                    const b = capped[i];
                    if (b.side === 'buy') {
                        buyNotional += b.notional_usd;
                        buyCount += 1;
                    } else {
                        sellNotional += b.notional_usd;
                        sellCount += 1;
                    }
                    if (b.tier === 'whale') whaleCount += 1;
                    if ((b.print_count || 1) >= 2) sweepCount += 1;
                    if (!largest || b.notional_usd > largest.notional_usd) largest = b;
                }
                setMeta({
                    ...curMeta,
                    bubble_count: capped.length,
                    buy_count: buyCount,
                    sell_count: sellCount,
                    whale_count: whaleCount,
                    sweep_count: sweepCount,
                    buy_notional_usd: Math.round(buyNotional * 100) / 100,
                    sell_notional_usd: Math.round(sellNotional * 100) / 100,
                    net_delta_usd: Math.round((buyNotional - sellNotional) * 100) / 100,
                    max_notional_usd: largest ? largest.notional_usd : curMeta.max_notional_usd,
                    largest_price: largest ? largest.price : curMeta.largest_price,
                    largest_side: largest ? largest.side : curMeta.largest_side,
                    live_ticks_merged: isLiveUpdate ? liveTicksCountRef.current : curMeta.live_ticks_merged,
                });
            }
        };

        const fetchBubbles = async (silent = false) => {
            if (!silent) {
                setLoading(true);
                setError(null);
            }
            const reqWallStart = Date.now();
            try {
                const res = await api.get('/advanced-metrics/trade-bubbles', {
                    params: {
                        symbol,
                        exchange,
                        interval: interval || '5m',
                        limit,
                        percentile: effPct,
                        min_notional_usd: effMinNotional,
                        cluster_sweeps: effCluster,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;
                if (res.data?.status === 'success') {
                    const nextRows: TradeBubbleRow[] = Array.isArray(res.data.data) ? res.data.data : [];
                    const nextMeta: TradeBubblesMeta | null = res.data.meta || null;

                    const prevMap = bubblesMapRef.current;
                    const mergedMap = new Map<string, TradeBubbleRow>();

                    // Retain recent WS-detected live bubbles from the current session unless superseded by backend
                    const retainCutoffMs = reqWallStart - 300_000;
                    prevMap.forEach((row, key) => {
                        if (row.live_detected_at && row.trade_time_ms >= retainCutoffMs) {
                            mergedMap.set(key, row);
                        }
                    });

                    if (nextMeta?.tick_step && nextMeta.tick_step > 0) {
                        tickStepRef.current = nextMeta.tick_step;
                    }
                    for (let i = 0; i < nextRows.length; i++) {
                        const row = nextRows[i];
                        const key = buildBubbleKey(row);
                        const existing = mergedMap.get(key);
                        if (!existing || row.notional_usd >= existing.notional_usd) {
                            mergedMap.set(key, {
                                ...row,
                                live_detected_at: existing?.live_detected_at,
                            });
                        }
                    }

                    bubblesMapRef.current = mergedMap;
                    baseMetaRef.current = nextMeta;
                    lastFetchedWallMsRef.current = Date.now();
                    setError(null);
                    computeAndPublish(liveTicksCountRef.current > 0);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                setError(err?.response?.data?.detail || err?.message || 'Failed to load trade bubbles');
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        bubblesMapRef.current.clear();
        baseMetaRef.current = null;
        tickStepRef.current = 0;
        liveTicksCountRef.current = 0;
        lastFetchedWallMsRef.current = 0;
        recentNotionalsRef.current = [];
        fetchBubbles(false);

        const flushLiveState = () => {
            flushTimerRef.current = null;
            if (!isMounted) return;
            computeAndPublish(true);
        };

        const flushDelayMs = isThermalGuardActive() ? 500 : 250;
        const scheduleFlush = () => {
            if (flushTimerRef.current !== null) return;
            flushTimerRef.current = setTimeout(flushLiveState, flushDelayMs);
        };

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (batch: TradeTickEvent[]) => {
            if (!isMounted || !batch || batch.length === 0) return;
            if (baseMetaRef.current && baseMetaRef.current.supported === false) return;

            const arrivalWallMs = Date.now();
            if (lastFetchedWallMsRef.current > 0 && arrivalWallMs < lastFetchedWallMsRef.current) return;

            let mutated = false;
            const notionals = recentNotionalsRef.current;

            for (let i = 0; i < batch.length; i++) {
                const tick = batch[i];
                const px = Number(tick.price);
                const qty = Number(tick.quantity ?? tick.volume ?? 0);
                if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(qty) || qty <= 0) continue;

                const tid = tick.id ? String(tick.id) : '';
                if (tid) {
                    if (seenTradeIdsRef.current.has(tid)) continue;
                    if (seenTradeIdsRef.current.size > 4000) seenTradeIdsRef.current.clear();
                    seenTradeIdsRef.current.add(tid);
                }

                const notional = px * qty;
                if (!Number.isFinite(notional) || notional <= 0) continue;
                notionals.push(notional);
                if (notionals.length > 800) notionals.shift();

                if (!tickStepRef.current || tickStepRef.current <= 0) {
                    tickStepRef.current = computeAdaptivePriceStep(px, 0.0004);
                }

                let threshNotional = baseMetaRef.current?.threshold_notional_usd || 0;
                if (threshNotional <= 0 && notionals.length >= 25) {
                    const sortedN = [...notionals].sort((a, b) => a - b);
                    const idx = Math.min(sortedN.length - 1, Math.floor((effPct / 100) * (sortedN.length - 1)));
                    const medIdx = Math.floor((sortedN.length - 1) * 0.5);
                    threshNotional = Math.max(sortedN[idx], sortedN[medIdx] * 2.5);
                }
                const effectiveThresh = Math.max(threshNotional, effMinNotional);
                if (effectiveThresh <= 0 || notional < effectiveThresh) continue;

                const rawTs = Number(tick.timestamp || Date.now());
                const tsMs = rawTs > 0 && rawTs < 10_000_000_000 ? rawTs * 1000 : rawTs;
                const tsSec = Math.floor(tsMs / 1000);
                const candleSec = alignCandleBucketSec(tsSec, interval || '5m');
                if (candleSec <= 0) continue;

                const side: 'buy' | 'sell' = tick.side || (tick.isBuyerMaker ? 'sell' : 'buy');
                const meanEst = baseMetaRef.current?.mean_notional_usd || Math.max(effectiveThresh * 0.15, 1);
                const estZ = (notional - meanEst) / Math.max(effectiveThresh * 0.45, 1);

                const candidate: TradeBubbleRow = {
                    time: candleSec,
                    trade_time_ms: Math.round(tsMs),
                    price: px,
                    volume: qty,
                    notional_usd: Math.round(notional * 100) / 100,
                    max_fill_usd: Math.round(notional * 100) / 100,
                    side,
                    print_count: 1,
                    z_score: Math.max(0, Math.round(estZ * 100) / 100),
                    tier: classifyBubbleTier(notional, effectiveThresh, estZ, 1),
                    live_detected_at: Date.now(),
                };

                const key = buildBubbleKey(candidate);
                const existing = bubblesMapRef.current.get(key);
                if (existing && effCluster) {
                    const mergedVol = existing.volume + qty;
                    const mergedNotional = existing.notional_usd + notional;
                    const nextPrints = (existing.print_count || 1) + 1;
                    bubblesMapRef.current.set(key, {
                        ...existing,
                        trade_time_ms: Math.max(existing.trade_time_ms, candidate.trade_time_ms),
                        price: mergedVol > 0 ? mergedNotional / mergedVol : px,
                        volume: mergedVol,
                        notional_usd: Math.round(mergedNotional * 100) / 100,
                        max_fill_usd: Math.max(existing.max_fill_usd || existing.notional_usd, notional),
                        print_count: nextPrints,
                        z_score: Math.max(existing.z_score || 0, candidate.z_score || 0),
                        tier: classifyBubbleTier(mergedNotional, effectiveThresh, Math.max(existing.z_score || 0, estZ), nextPrints),
                        live_detected_at: Date.now(),
                    });
                } else {
                    bubblesMapRef.current.set(key, candidate);
                }

                // Bound in-memory bubble map on long-running sessions
                if (bubblesMapRef.current.size > effMaxBubbles * 2) {
                    const sortedEntries = Array.from(bubblesMapRef.current.entries()).sort(
                        (a, b) => b[1].notional_usd - a[1].notional_usd
                    );
                    bubblesMapRef.current = new Map(sortedEntries.slice(0, effMaxBubbles + 20));
                }

                liveTicksCountRef.current += 1;
                mutated = true;
            }

            if (mutated) {
                if (!baseMetaRef.current) {
                    baseMetaRef.current = {
                        symbol: symbol.toUpperCase(),
                        exchange: exchange.toLowerCase(),
                        interval: interval || '5m',
                        percentile: effPct,
                        min_notional_usd: effMinNotional,
                        cluster_sweeps: effCluster,
                        tick_step: tickStepRef.current || 0,
                        source: 'live_stream',
                        trade_count: notionals.length,
                        bubble_count: bubblesMapRef.current.size,
                        buy_count: 0,
                        sell_count: 0,
                        whale_count: 0,
                        sweep_count: 0,
                        buy_notional_usd: 0,
                        sell_notional_usd: 0,
                        net_delta_usd: 0,
                        threshold_volume: 0,
                        threshold_notional_usd: effMinNotional,
                        mean_notional_usd: 0,
                        max_notional_usd: 0,
                        largest_price: 0,
                        largest_side: null,
                        supported: true,
                        reason: null,
                    };
                }
                scheduleFlush();
            }
        });

        const refreshInterval = setInterval(() => {
            fetchBubbles(true);
        }, 60000);

        return () => {
            isMounted = false;
            controller.abort();
            unsubscribeTrades();
            clearInterval(refreshInterval);
            if (flushTimerRef.current !== null) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
            }
        };
    }, [symbol, exchange, interval, enabled, limit, effPct, effMinNotional, effCluster, proUnlocked, effMaxBubbles]);

    return {
        tradeBubbles: bubbles,
        tradeBubblesMeta: meta,
        tradeBubblesLoading: loading,
        tradeBubblesError: error,
    };
};
