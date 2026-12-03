import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { computeAdaptivePriceStep, snapPriceToStep } from '@/utils/orderflowMath';
import { alignCandleBucketSec } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface FootprintImbalanceRow {
    price: number;
    type: 'buy_imbalance' | 'sell_imbalance' | string;
    ratio: number;
    buy_vol?: number;
    sell_vol?: number;
    total_vol?: number;
    candle_time?: number;
    is_stacked?: boolean;
    score?: number;
}

export interface StackedImbalanceZone {
    side: 'buy' | 'sell';
    high_price: number;
    low_price: number;
    mid_price: number;
    count: number;
    max_ratio: number;
    total_vol: number;
    origin_time: number;
    mitigated: boolean;
    mitigated_time: number | null;
}

export interface FootprintImbalanceMeta {
    symbol: string;
    exchange: string;
    interval: string;
    tick_step: number;
    imbalance_ratio: number;
    stacked_count: number;
    source: string;
    candle_count: number;
    buy_count: number;
    sell_count: number;
    unmitigated_zone_count: number;
    mitigated_zone_count: number;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    supported: boolean;
    reason: string | null;
    live_ticks_merged?: number;
}

export interface UseFootprintImbalancesOptions {
    imbalanceRatio?: number;
    stackedCount?: number;
    proUnlocked?: boolean;
}

export const useFootprintImbalances = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    candles: number = 120,
    options?: UseFootprintImbalancesOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const effRatio = proUnlocked ? Math.max(1.5, Math.min(10, Number(options?.imbalanceRatio || 3.0))) : 3.0;
    const effStacked = proUnlocked ? Math.max(2, Math.min(8, Math.round(Number(options?.stackedCount || 3)))) : 3;

    const [rows, setRows] = useState<FootprintImbalanceRow[]>([]);
    const [stackedZones, setStackedZones] = useState<StackedImbalanceZone[]>([]);
    const [meta, setMeta] = useState<FootprintImbalanceMeta | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const baseRowsRef = useRef<Map<string, FootprintImbalanceRow>>(new Map());
    const zonesRef = useRef<StackedImbalanceZone[]>([]);
    const baseMetaRef = useRef<FootprintImbalanceMeta | null>(null);
    const tickStepRef = useRef<number>(0);
    const liveTicksCountRef = useRef<number>(0);
    const lastFetchedWallMsRef = useRef<number>(0);
    const seenTradeIdsRef = useRef<Set<string>>(new Set());
    const activeCandleBucketsRef = useRef<Map<number, Map<number, { buy: number; sell: number }>>>(new Map());
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            baseRowsRef.current.clear();
            zonesRef.current = [];
            baseMetaRef.current = null;
            tickStepRef.current = 0;
            liveTicksCountRef.current = 0;
            seenTradeIdsRef.current.clear();
            activeCandleBucketsRef.current.clear();
            setRows([]);
            setStackedZones([]);
            setMeta(null);
            setLoading(false);
            setError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        baseRowsRef.current.clear();
        zonesRef.current = [];
        baseMetaRef.current = null;
        tickStepRef.current = 0;
        liveTicksCountRef.current = 0;
        seenTradeIdsRef.current.clear();
        activeCandleBucketsRef.current.clear();
        setRows([]);
        setStackedZones([]);
        setMeta(null);
        setError(null);
        setLoading(true);

        const fetchImbalances = async (isBackgroundRefresh: boolean) => {
            if (!isBackgroundRefresh) setLoading(true);
            try {
                const res = await api.get('/advanced-metrics/footprint-imbalances', {
                    params: {
                        symbol,
                        exchange,
                        interval: interval || '5m',
                        candles,
                        limit: 1000,
                        imbalance_ratio: effRatio,
                        stacked_count: effStacked,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;

                if (res.data?.status === 'success' && Array.isArray(res.data.data)) {
                    if (flushTimerRef.current !== null) {
                        clearTimeout(flushTimerRef.current);
                        flushTimerRef.current = null;
                    }

                    const incomingRows: FootprintImbalanceRow[] = res.data.data;
                    const incomingZones: StackedImbalanceZone[] = Array.isArray(res.data.stacked_zones)
                        ? res.data.stacked_zones
                        : [];
                    const incomingMeta: FootprintImbalanceMeta | null = res.data.meta || null;

                    const rowMap = new Map<string, FootprintImbalanceRow>();
                    for (let i = 0; i < incomingRows.length; i++) {
                        const r = incomingRows[i];
                        const px = Number(r.price);
                        if (!Number.isFinite(px) || px <= 0) continue;
                        rowMap.set(`${r.type}-${px}`, {
                            ...r,
                            price: px,
                            ratio: Number(r.ratio || 0),
                        });
                    }

                    baseRowsRef.current = rowMap;
                    zonesRef.current = incomingZones;
                    baseMetaRef.current = incomingMeta;
                    tickStepRef.current = Number(incomingMeta?.tick_step || 0);
                    liveTicksCountRef.current = 0;
                    seenTradeIdsRef.current.clear();
                    activeCandleBucketsRef.current.clear();
                    lastFetchedWallMsRef.current = Date.now();

                    setRows(Array.from(rowMap.values()).sort((a, b) => (b.score || b.ratio) - (a.score || a.ratio)));
                    setStackedZones(incomingZones);
                    setMeta(incomingMeta);
                    setError(null);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                setError(err?.response?.data?.detail || err?.message || 'Failed to load Footprint Imbalances');
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        fetchImbalances(false);

        const flushLiveState = () => {
            flushTimerRef.current = null;
            if (!isMounted) return;

            const step = tickStepRef.current;
            const stepTol = step > 0 ? Math.max(step * 0.15, 1e-9) : 1e-9;
            const isAdjacent = (hi: number, lo: number) => step <= 0 || Math.abs((hi - lo) - step) <= stepTol;

            const mergedMap = new Map<string, FootprintImbalanceRow>(baseRowsRef.current);
            const liveZones: StackedImbalanceZone[] = [...zonesRef.current];

            for (const [candleSec, pxMap] of activeCandleBucketsRef.current.entries()) {
                const levels = Array.from(pxMap.entries())
                    .map(([price, v]) => ({ price, buy: v.buy, sell: v.sell, total: v.buy + v.sell }))
                    .sort((a, b) => b.price - a.price);
                if (levels.length < 2) continue;

                const candleTotal = levels.reduce((s, l) => s + l.total, 0);
                const avgRow = candleTotal / levels.length;
                const minMeaningful = Math.max(avgRow * 0.25, 1e-9);

                const askFlags: boolean[] = new Array(levels.length).fill(false);
                const askRatios: number[] = new Array(levels.length).fill(0);
                const bidFlags: boolean[] = new Array(levels.length).fill(false);
                const bidRatios: number[] = new Array(levels.length).fill(0);

                for (let i = 0; i < levels.length; i++) {
                    const cur = levels[i];
                    if (i + 1 < levels.length && isAdjacent(cur.price, levels[i + 1].price)) {
                        const lowerSell = levels[i + 1].sell;
                        if (
                            cur.buy >= minMeaningful &&
                            ((lowerSell > 0 && cur.buy >= lowerSell * effRatio) ||
                                (lowerSell === 0 && cur.buy >= avgRow * 1.25))
                        ) {
                            askFlags[i] = true;
                            askRatios[i] = lowerSell > 0 ? Math.min(99, cur.buy / lowerSell) : 99;
                            const score = Math.min(askRatios[i], 25) * Math.log1p(cur.total) * 1.35;
                            mergedMap.set(`buy_imbalance-${cur.price}`, {
                                price: cur.price,
                                type: 'buy_imbalance',
                                ratio: Number(askRatios[i].toFixed(2)),
                                buy_vol: cur.buy,
                                sell_vol: cur.sell,
                                total_vol: cur.total,
                                candle_time: candleSec,
                                is_stacked: false,
                                score,
                            });
                        }
                    }
                    if (i - 1 >= 0 && isAdjacent(levels[i - 1].price, cur.price)) {
                        const higherBuy = levels[i - 1].buy;
                        if (
                            cur.sell >= minMeaningful &&
                            ((higherBuy > 0 && cur.sell >= higherBuy * effRatio) ||
                                (higherBuy === 0 && cur.sell >= avgRow * 1.25))
                        ) {
                            bidFlags[i] = true;
                            bidRatios[i] = higherBuy > 0 ? Math.min(99, cur.sell / higherBuy) : 99;
                            const score = Math.min(bidRatios[i], 25) * Math.log1p(cur.total) * 1.35;
                            mergedMap.set(`sell_imbalance-${cur.price}`, {
                                price: cur.price,
                                type: 'sell_imbalance',
                                ratio: Number(bidRatios[i].toFixed(2)),
                                buy_vol: cur.buy,
                                sell_vol: cur.sell,
                                total_vol: cur.total,
                                candle_time: candleSec,
                                is_stacked: false,
                                score,
                            });
                        }
                    }
                }

                if (proUnlocked) {
                    const extractRun = (side: 'buy' | 'sell', flags: boolean[], ratios: number[]) => {
                        let run: number[] = [];
                        const commit = () => {
                            if (run.length < effStacked) return;
                            const prices = run.map((idx) => levels[idx].price);
                            const hi = Math.max(...prices);
                            const lo = Math.min(...prices);
                            const alreadyIdx = liveZones.findIndex(
                                (z) => z.side === side && z.origin_time === candleSec && Math.abs(z.mid_price - (hi + lo) / 2) <= stepTol
                            );
                            const existingZone = alreadyIdx >= 0 ? liveZones[alreadyIdx] : null;
                            const zone: StackedImbalanceZone = {
                                side,
                                high_price: hi,
                                low_price: lo,
                                mid_price: (hi + lo) / 2,
                                count: run.length,
                                max_ratio: Math.max(...run.map((idx) => ratios[idx])),
                                total_vol: run.reduce((s, idx) => s + levels[idx].total, 0),
                                origin_time: candleSec,
                                mitigated: existingZone ? existingZone.mitigated : false,
                                mitigated_time: existingZone ? existingZone.mitigated_time : null,
                            };
                            if (alreadyIdx >= 0) {
                                liveZones[alreadyIdx] = zone;
                            } else {
                                zonesRef.current.unshift(zone);
                                liveZones.unshift(zone);
                            }
                        };
                        for (let i = 0; i < levels.length; i++) {
                            if (flags[i] && (run.length === 0 || isAdjacent(levels[run[run.length - 1]].price, levels[i].price))) {
                                run.push(i);
                            } else {
                                commit();
                                run = flags[i] ? [i] : [];
                            }
                        }
                        commit();
                    };
                    extractRun('buy', askFlags, askRatios);
                    extractRun('sell', bidFlags, bidRatios);
                }
            }

            const sortedRows = Array.from(mergedMap.values())
                .sort((a, b) => (b.score || b.ratio) - (a.score || a.ratio))
                .slice(0, proUnlocked ? 30 : 8);
            const buyCnt = sortedRows.filter((r) => r.type === 'buy_imbalance').length;
            const sellCnt = sortedRows.length - buyCnt;
            const unmitigatedCnt = liveZones.filter((z) => !z.mitigated).length;

            setRows(sortedRows);
            setStackedZones(liveZones.slice(0, 16));
            if (baseMetaRef.current) {
                setMeta({
                    ...baseMetaRef.current,
                    buy_count: buyCnt,
                    sell_count: sellCnt,
                    unmitigated_zone_count: unmitigatedCnt,
                    mitigated_zone_count: Math.max(0, liveZones.length - unmitigatedCnt),
                    live_ticks_merged: liveTicksCountRef.current,
                });
            }
        };

        const flushDelayMs = isThermalGuardActive() ? 500 : 300;
        const scheduleFlush = () => {
            if (flushTimerRef.current !== null) return;
            flushTimerRef.current = setTimeout(flushLiveState, flushDelayMs);
        };

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (batch: TradeTickEvent[]) => {
            if (!isMounted || !batch || batch.length === 0) return;
            if (baseMetaRef.current && baseMetaRef.current.supported === false) return;

            const arrivalWallMs = Date.now();
            if (lastFetchedWallMsRef.current > 0 && arrivalWallMs < lastFetchedWallMsRef.current) return;

            let step = tickStepRef.current;
            if (!step || step <= 0) {
                const samplePx = Number(batch[batch.length - 1]?.price || 0);
                if (samplePx > 0) {
                    step = computeAdaptivePriceStep(samplePx, 0.0004);
                    tickStepRef.current = step;
                }
            }
            if (!step || step <= 0) return;

            let mutated = false;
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

                const rawTs = Number(tick.timestamp || Date.now());
                const tsSec = Math.floor((rawTs > 0 && rawTs < 10_000_000_000 ? rawTs * 1000 : rawTs) / 1000);
                const candleSec = alignCandleBucketSec(tsSec, interval || '5m');
                const side = tick.side || (tick.isBuyerMaker ? 'sell' : 'buy');
                const snapped = snapPriceToStep(px, step, 'floor');

                let cMap = activeCandleBucketsRef.current.get(candleSec);
                if (!cMap) {
                    cMap = new Map();
                    activeCandleBucketsRef.current.set(candleSec, cMap);
                    if (activeCandleBucketsRef.current.size > 4) {
                        const oldestKey = activeCandleBucketsRef.current.keys().next().value;
                        if (oldestKey !== undefined) activeCandleBucketsRef.current.delete(oldestKey);
                    }
                }
                const cell = cMap.get(snapped);
                if (cell) {
                    if (side === 'buy') cell.buy += qty;
                    else cell.sell += qty;
                } else {
                    cMap.set(snapped, {
                        buy: side === 'buy' ? qty : 0,
                        sell: side === 'sell' ? qty : 0,
                    });
                }

                // Real-time mitigation check on existing Stacked Zones
                for (let z = 0; z < zonesRef.current.length; z++) {
                    const zone = zonesRef.current[z];
                    if (zone.mitigated || candleSec <= zone.origin_time) continue;
                    if ((zone.side === 'buy' && px <= zone.low_price) || (zone.side === 'sell' && px >= zone.high_price)) {
                        zone.mitigated = true;
                        zone.mitigated_time = candleSec;
                    }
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
                        tick_step: step,
                        imbalance_ratio: effRatio,
                        stacked_count: effStacked,
                        source: 'live_stream',
                        candle_count: 1,
                        buy_count: 0,
                        sell_count: 0,
                        unmitigated_zone_count: 0,
                        mitigated_zone_count: 0,
                        supported: true,
                        reason: null,
                    };
                }
                scheduleFlush();
            }
        });

        const refreshInterval = setInterval(() => {
            fetchImbalances(true);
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
    }, [symbol, exchange, interval, enabled, candles, effRatio, effStacked, proUnlocked]);

    return {
        footprintData: rows,
        footprintStackedZones: stackedZones,
        footprintMeta: meta,
        footprintLoading: loading,
        footprintError: error,
    };
};
