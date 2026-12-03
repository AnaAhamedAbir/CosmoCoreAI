import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { computeAdaptivePriceStep, computeVpvrValueArea, snapPriceToStep } from '@/utils/orderflowMath';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { DeltaProfileScope } from './useAdvancedMetricsSettings';

export interface DeltaProfileRow {
    price: number;
    buy_vol: number;
    sell_vol: number;
    delta: number;
    total_vol?: number;
    delta_pct?: number;
    is_poc?: boolean;
    is_dpoc?: boolean;
    is_extreme?: boolean;
    is_absorption?: boolean;
}

export interface DevelopingDpocPoint {
    time: number;
    price: number;
}

export interface DeltaProfileMeta {
    symbol: string;
    exchange: string;
    interval: string;
    scope?: string;
    tick_step: number;
    auto_tick_step?: number;
    source: string;
    candle_count: number;
    trade_count: number;
    poc_price: number;
    dpoc_price: number;
    vah_price?: number;
    val_price?: number;
    total_buy_vol: number;
    total_sell_vol: number;
    net_delta: number;
    top_delta?: number;
    bottom_delta?: number;
    delta_skew?: 'bullish_top' | 'bearish_bottom' | 'balanced';
    absorption_levels?: number[];
    extreme_levels?: number[];
    developing_dpoc?: DevelopingDpocPoint[];
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    supported: boolean;
    reason: string | null;
    live_ticks_merged?: number;
}

export interface DeltaFlipEvent {
    symbol: string;
    price: number;
    prevSign: number;
    newSign: number;
    delta: number;
}

export interface UseDeltaProfileOptions {
    scope?: DeltaProfileScope;
    tickMult?: number;
    visibleRange?: { from: number; to: number } | null;
    proUnlocked?: boolean;
    onDeltaFlipAlert?: (ev: DeltaFlipEvent) => void;
}

const summarizeRows = (
    rowsMap: Map<number, DeltaProfileRow>,
    baseMeta: DeltaProfileMeta | null,
    tickStep: number,
    liveTicksMerged: number
): { rows: DeltaProfileRow[]; meta: DeltaProfileMeta | null } => {
    const rows = Array.from(rowsMap.values()).sort((a, b) => a.price - b.price);
    let totalBuy = 0;
    let totalSell = 0;
    let pocPrice = 0;
    let maxTotal = -1;
    let dpocPrice = 0;
    let maxAbsDelta = -1;

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const tv = r.buy_vol + r.sell_vol;
        r.total_vol = tv;
        r.delta = r.buy_vol - r.sell_vol;
        r.delta_pct = tv > 0 ? r.delta / tv : 0;
        r.is_poc = false;
        r.is_dpoc = false;
        r.is_extreme = false;
        r.is_absorption = false;
        totalBuy += r.buy_vol;
        totalSell += r.sell_vol;
        if (tv > maxTotal) {
            maxTotal = tv;
            pocPrice = r.price;
        }
        if (Math.abs(r.delta) > maxAbsDelta) {
            maxAbsDelta = Math.abs(r.delta);
            dpocPrice = r.price;
        }
    }

    const totalVol = totalBuy + totalSell;
    const avgVol = rows.length > 0 ? totalVol / rows.length : 0;
    const va = computeVpvrValueArea(
        rows.map((r) => ({ price: r.price, volume: r.total_vol || 0 })),
        0.7
    );

    let topDelta = 0;
    let bottomDelta = 0;
    const absorptionPairs: Array<[number, number]> = [];
    const extremePairs: Array<[number, number]> = [];

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const tv = r.total_vol || 0;
        const dpct = r.delta_pct || 0;
        if (r.price === pocPrice) r.is_poc = true;
        else if (r.price > pocPrice) topDelta += r.delta;
        else bottomDelta += r.delta;

        if (r.price === dpocPrice) r.is_dpoc = true;

        if (avgVol > 0 && tv >= avgVol * 0.75 && Math.abs(dpct) >= 0.65) {
            r.is_extreme = true;
            extremePairs.push([Math.abs(r.delta), r.price]);
        }
        if (rows.length >= 4 && avgVol > 0 && tv >= avgVol * 2.1 && Math.abs(dpct) <= 0.25) {
            r.is_absorption = true;
            absorptionPairs.push([tv, r.price]);
        }
    }

    absorptionPairs.sort((a, b) => b[0] - a[0]);
    extremePairs.sort((a, b) => b[0] - a[0]);

    const netDelta = totalBuy - totalSell;
    const skewThreshold = Math.max(Math.abs(netDelta) * 0.15, totalVol * 0.02, 1e-9);
    const deltaSkew: 'bullish_top' | 'bearish_bottom' | 'balanced' =
        topDelta - bottomDelta > skewThreshold
            ? 'bullish_top'
            : bottomDelta - topDelta > skewThreshold
              ? 'bearish_bottom'
              : 'balanced';

    const meta: DeltaProfileMeta | null = baseMeta
        ? {
              ...baseMeta,
              tick_step: tickStep || baseMeta.tick_step,
              poc_price: pocPrice || baseMeta.poc_price,
              dpoc_price: dpocPrice || baseMeta.dpoc_price,
              vah_price: va.vahPrice || baseMeta.vah_price,
              val_price: va.valPrice || baseMeta.val_price,
              total_buy_vol: totalBuy,
              total_sell_vol: totalSell,
              net_delta: netDelta,
              top_delta: topDelta,
              bottom_delta: bottomDelta,
              delta_skew: deltaSkew,
              absorption_levels: absorptionPairs.slice(0, 3).map((p) => p[1]),
              extreme_levels: extremePairs.slice(0, 3).map((p) => p[1]),
              live_ticks_merged: liveTicksMerged,
          }
        : null;

    return { rows, meta };
};

export const useDeltaProfile = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    candles: number = 120,
    options?: UseDeltaProfileOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const rawScope = options?.scope || 'rolling';
    const rawTickMult = Number(options?.tickMult || 0);
    const scope: DeltaProfileScope = proUnlocked ? rawScope : 'rolling';
    const tickMult = proUnlocked ? rawTickMult : 0;
    const visibleFrom = scope === 'visible' ? (options?.visibleRange?.from ?? null) : null;
    const visibleTo = scope === 'visible' ? (options?.visibleRange?.to ?? null) : null;
    const onDeltaFlipRef = useRef(options?.onDeltaFlipAlert);
    onDeltaFlipRef.current = options?.onDeltaFlipAlert;

    const [rows, setRows] = useState<DeltaProfileRow[]>([]);
    const [meta, setMeta] = useState<DeltaProfileMeta | null>(null);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [watchedFlipPrices, setWatchedFlipPrices] = useState<number[]>([]);

    const rowsMapRef = useRef<Map<number, DeltaProfileRow>>(new Map());
    const baseMetaRef = useRef<DeltaProfileMeta | null>(null);
    const tickStepRef = useRef<number>(0);
    const liveTicksCountRef = useRef<number>(0);
    const seenTradeIdsRef = useRef<Set<string>>(new Set());
    const lastFetchedWallMsRef = useRef<number>(0);
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const watchedFlipRef = useRef<Map<number, number>>(new Map()); // price -> initialSign (+1 or -1)

    const armDeltaFlipAlert = useCallback((price: number) => {
        if (!Number.isFinite(price) || price <= 0) return;
        const row = rowsMapRef.current.get(price);
        const curDelta = row ? row.delta : 0;
        const sign = curDelta >= 0 ? 1 : -1;
        if (watchedFlipRef.current.has(price)) {
            watchedFlipRef.current.delete(price);
        } else {
            watchedFlipRef.current.set(price, sign);
        }
        setWatchedFlipPrices(Array.from(watchedFlipRef.current.keys()));
    }, []);

    const clearDeltaFlipAlerts = useCallback(() => {
        watchedFlipRef.current.clear();
        setWatchedFlipPrices([]);
    }, []);

    useEffect(() => {
        watchedFlipRef.current.clear();
        setWatchedFlipPrices([]);
    }, [symbol, exchange]);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            rowsMapRef.current.clear();
            baseMetaRef.current = null;
            tickStepRef.current = 0;
            liveTicksCountRef.current = 0;
            seenTradeIdsRef.current.clear();
            setRows([]);
            setMeta(null);
            setLoading(false);
            setError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        rowsMapRef.current.clear();
        baseMetaRef.current = null;
        tickStepRef.current = 0;
        liveTicksCountRef.current = 0;
        seenTradeIdsRef.current.clear();
        setRows([]);
        setMeta(null);
        setError(null);
        setLoading(true);

        const fetchProfile = async (isBackgroundRefresh: boolean) => {
            if (!isBackgroundRefresh) setLoading(true);
            try {
                const params: Record<string, any> = {
                    symbol,
                    exchange,
                    interval: interval || '5m',
                    candles,
                    limit: 1000,
                    scope,
                    tick_mult: tickMult > 0 ? tickMult : 0,
                };
                if (scope === 'visible' && visibleFrom && visibleTo && visibleTo > visibleFrom) {
                    params.from_ts = Math.floor(visibleFrom);
                    params.until_ts = Math.ceil(visibleTo);
                }

                const res = await api.get('/advanced-metrics/delta-profile', {
                    params,
                    signal: controller.signal,
                });
                if (!isMounted) return;

                if (res.data?.status === 'success' && Array.isArray(res.data.data)) {
                    const incomingRows: DeltaProfileRow[] = res.data.data;
                    const incomingMeta: DeltaProfileMeta | null = res.data.meta || null;

                    if (flushTimerRef.current !== null) {
                        clearTimeout(flushTimerRef.current);
                        flushTimerRef.current = null;
                    }

                    const nextMap = new Map<number, DeltaProfileRow>();
                    for (let i = 0; i < incomingRows.length; i++) {
                        const r = incomingRows[i];
                        const price = Number(r.price);
                        const buyVol = Math.max(0, Number(r.buy_vol || 0));
                        const sellVol = Math.max(0, Number(r.sell_vol || 0));
                        if (!Number.isFinite(price) || price <= 0) continue;
                        const tv = buyVol + sellVol;
                        const delta = buyVol - sellVol;
                        nextMap.set(price, {
                            price,
                            buy_vol: buyVol,
                            sell_vol: sellVol,
                            delta,
                            total_vol: tv,
                            delta_pct: tv > 0 ? delta / tv : 0,
                            is_poc: r.is_poc,
                            is_dpoc: r.is_dpoc,
                            is_extreme: r.is_extreme,
                            is_absorption: r.is_absorption,
                        });
                    }

                    rowsMapRef.current = nextMap;
                    baseMetaRef.current = incomingMeta;
                    tickStepRef.current = Number(incomingMeta?.tick_step || 0);
                    liveTicksCountRef.current = 0;
                    seenTradeIdsRef.current.clear();
                    lastFetchedWallMsRef.current = Date.now();

                    // Reconcile any armed Delta Flip watches against refreshed server state
                    if (watchedFlipRef.current.size > 0) {
                        let flipTriggered = false;
                        for (const [wPrice, wSign] of Array.from(watchedFlipRef.current.entries())) {
                            const r = nextMap.get(wPrice);
                            if (r && r.delta !== 0) {
                                const newSign = r.delta > 0 ? 1 : -1;
                                if (newSign !== wSign) {
                                    watchedFlipRef.current.delete(wPrice);
                                    flipTriggered = true;
                                    onDeltaFlipRef.current?.({
                                        symbol,
                                        price: wPrice,
                                        prevSign: wSign,
                                        newSign,
                                        delta: r.delta,
                                    });
                                }
                            }
                        }
                        if (flipTriggered) {
                            setWatchedFlipPrices(Array.from(watchedFlipRef.current.keys()));
                        }
                    }

                    const summarized = summarizeRows(
                        nextMap,
                        incomingMeta,
                        tickStepRef.current,
                        0
                    );
                    setRows(summarized.rows);
                    setMeta(summarized.meta);
                    setError(null);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                setError(err?.response?.data?.detail || err?.message || 'Failed to load Delta Profile');
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        fetchProfile(false);

        const flushDelayMs = isThermalGuardActive() ? 500 : 250;
        const scheduleLiveFlush = () => {
            if (flushTimerRef.current !== null) return;
            flushTimerRef.current = setTimeout(() => {
                flushTimerRef.current = null;
                if (!isMounted) return;
                const summarized = summarizeRows(
                    rowsMapRef.current,
                    baseMetaRef.current,
                    tickStepRef.current,
                    liveTicksCountRef.current
                );
                setRows(summarized.rows);
                if (summarized.meta) setMeta(summarized.meta);
            }, flushDelayMs);
        };

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (batch: TradeTickEvent[]) => {
            if (!isMounted || !batch || batch.length === 0) return;
            if (baseMetaRef.current && baseMetaRef.current.supported === false) return;
            // For scrolled-back historical visible windows (where range ends >5m in the past), don't pollute with live ticks
            if (scope === 'visible' && visibleTo && visibleTo < Math.floor(Date.now() / 1000) - 300) {
                return;
            }

            let step = tickStepRef.current;
            if (!step || step <= 0) {
                const samplePx = Number(batch[batch.length - 1]?.price || 0);
                if (samplePx > 0) {
                    const auto = computeAdaptivePriceStep(samplePx, 0.0004);
                    step = tickMult > 0 ? auto * tickMult : auto;
                    tickStepRef.current = step;
                }
            }
            if (!step || step <= 0) return;

            let mutated = false;
            const arrivalWallMs = Date.now();
            const fetchWallMs = lastFetchedWallMsRef.current;
            if (fetchWallMs > 0 && arrivalWallMs < fetchWallMs) return;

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

                const side = tick.side || (tick.isBuyerMaker ? 'sell' : 'buy');
                const snapped = snapPriceToStep(px, step, 'floor');
                const existing = rowsMapRef.current.get(snapped);
                if (existing) {
                    if (side === 'buy') existing.buy_vol += qty;
                    else existing.sell_vol += qty;
                    existing.delta = existing.buy_vol - existing.sell_vol;
                    existing.total_vol = existing.buy_vol + existing.sell_vol;
                    existing.delta_pct = existing.total_vol > 0 ? existing.delta / existing.total_vol : 0;

                    // Check armed Delta Flip Alert on this price level
                    const watchedSign = watchedFlipRef.current.get(snapped);
                    if (watchedSign !== undefined && existing.delta !== 0) {
                        const newSign = existing.delta > 0 ? 1 : -1;
                        if (newSign !== watchedSign) {
                            watchedFlipRef.current.delete(snapped);
                            setWatchedFlipPrices(Array.from(watchedFlipRef.current.keys()));
                            onDeltaFlipRef.current?.({
                                symbol,
                                price: snapped,
                                prevSign: watchedSign,
                                newSign,
                                delta: existing.delta,
                            });
                        }
                    }
                } else {
                    const buyVol = side === 'buy' ? qty : 0;
                    const sellVol = side === 'sell' ? qty : 0;
                    rowsMapRef.current.set(snapped, {
                        price: snapped,
                        buy_vol: buyVol,
                        sell_vol: sellVol,
                        delta: buyVol - sellVol,
                        total_vol: qty,
                        delta_pct: side === 'buy' ? 1 : -1,
                    });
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
                        scope,
                        tick_step: step,
                        source: 'live_stream',
                        candle_count: 0,
                        trade_count: liveTicksCountRef.current,
                        poc_price: 0,
                        dpoc_price: 0,
                        total_buy_vol: 0,
                        total_sell_vol: 0,
                        net_delta: 0,
                        supported: true,
                        reason: null,
                    };
                }
                scheduleLiveFlush();
            }
        });

        const refreshInterval = setInterval(() => {
            fetchProfile(true);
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
    }, [symbol, exchange, interval, enabled, candles, scope, tickMult, visibleFrom, visibleTo, proUnlocked]);

    return {
        deltaProfile: rows,
        deltaProfileMeta: meta,
        deltaProfileLoading: loading,
        deltaProfileError: error,
        watchedFlipPrices,
        armDeltaFlipAlert,
        clearDeltaFlipAlerts,
    };
};
