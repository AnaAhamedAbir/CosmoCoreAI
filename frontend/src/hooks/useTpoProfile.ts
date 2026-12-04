import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { snapPriceToStep } from '@/utils/orderflowMath';
import { isThermalGuardActive } from '@/utils/deviceProfile';

import type { TpoDisplayMode, TpoScope, TpoSessionTz } from './useAdvancedMetricsSettings';

export interface TpoProfileRow {
    price: number;
    count: number;
    volume?: number;
    letters?: string;
    pct_of_max?: number;
    in_value_area?: boolean;
    is_poc?: boolean;
    is_single_print?: boolean;
}

export interface TpoSessionProfile {
    session_id: number;
    label: string;
    is_current: boolean;
    start_time: number;
    end_time: number;
    poc_price: number;
    vpoc_price?: number;
    vah_price: number;
    val_price: number;
    ibh_price?: number;
    ibl_price?: number;
    session_high: number;
    session_low: number;
    open_price: number;
    close_price: number;
    shape: string;
    poor_high?: boolean;
    poor_low?: boolean;
    single_print_count?: number;
    period_count?: number;
    is_naked_poc?: boolean;
    tpo: TpoProfileRow[];
}

export interface TpoNakedPoc {
    price: number;
    session_label: string;
    session_time: number;
    start_time?: number;
    end_time?: number;
    tested: boolean;
}

export interface TpoProfileMeta {
    symbol: string;
    exchange: string;
    interval: string;
    scope?: string;
    effective_scope?: string;
    mode?: TpoDisplayMode | string;
    session_tz?: TpoSessionTz | string;
    tick_size: number;
    decimals: number;
    poc_price: number;
    vpoc_price?: number;
    vah_price: number;
    val_price: number;
    ibh_price?: number;
    ibl_price?: number;
    session_high?: number;
    session_low?: number;
    open_price?: number;
    close_price?: number;
    shape?: 'D-Balanced' | 'P-Bullish' | 'b-Bearish' | 'Trend' | string;
    va_migration?: 'Higher' | 'Lower' | 'Overlapping' | 'Inside' | 'Outside' | 'Neutral' | string;
    opening_type?: 'Open-Drive' | 'Open-Test-Drive' | 'Open-Rejection-Reverse' | 'Open-Auction' | string;
    single_print_count?: number;
    poor_high?: boolean;
    poor_low?: boolean;
    total_tpo?: number;
    period_count?: number;
    period_sec?: number;
    candle_count?: number;
    session_count?: number;
    naked_pocs?: TpoNakedPoc[];
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    source?: string;
    supported: boolean;
    reason: string | null;
    live_ticks_merged?: number;
}

export interface TpoProfileData {
    tick_size: number;
    tpo: TpoProfileRow[];
    sessions?: TpoSessionProfile[];
}

export interface UseTpoProfileOptions {
    scope?: TpoScope;
    mode?: TpoDisplayMode;
    sessionTz?: TpoSessionTz;
    tickMult?: number;
    limit?: number;
    proUnlocked?: boolean;
}

const computeTpoValueArea = (
    sortedRows: TpoProfileRow[],
    pocIdx: number,
    totalTpo: number,
    pct: number = 0.70
): { vahPrice: number; valPrice: number; highIdx: number; lowIdx: number } => {
    const n = sortedRows.length;
    if (n === 0 || totalTpo <= 0 || pocIdx < 0 || pocIdx >= n) {
        return { vahPrice: 0, valPrice: 0, highIdx: 0, lowIdx: 0 };
    }
    const target = totalTpo * Math.max(0.1, Math.min(0.95, pct));
    let acc = sortedRows[pocIdx].count;
    let lowI = pocIdx;
    let highI = pocIdx;

    while (acc < target && (lowI > 0 || highI < n - 1)) {
        let upSteps = 0;
        let upSum = -1;
        if (highI + 1 < n) {
            upSum = sortedRows[highI + 1].count;
            upSteps = 1;
            if (highI + 2 < n) {
                upSum += sortedRows[highI + 2].count;
                upSteps = 2;
            }
        }
        let dnSteps = 0;
        let dnSum = -1;
        if (lowI - 1 >= 0) {
            dnSum = sortedRows[lowI - 1].count;
            dnSteps = 1;
            if (lowI - 2 >= 0) {
                dnSum += sortedRows[lowI - 2].count;
                dnSteps = 2;
            }
        }
        if (upSum >= dnSum && upSteps > 0) {
            for (let s = 0; s < upSteps; s++) {
                if (highI + 1 < n) {
                    highI += 1;
                    acc += sortedRows[highI].count;
                    if (acc >= target) break;
                }
            }
        } else if (dnSteps > 0) {
            for (let s = 0; s < dnSteps; s++) {
                if (lowI - 1 >= 0) {
                    lowI -= 1;
                    acc += sortedRows[lowI].count;
                    if (acc >= target) break;
                }
            }
        } else {
            break;
        }
    }

    return {
        vahPrice: sortedRows[highI].price,
        valPrice: sortedRows[lowI].price,
        highIdx: highI,
        lowIdx: lowI,
    };
};

const sanitizeAndSortTpoRows = (rawRows: any[]): TpoProfileRow[] => {
    const byPrice = new Map<number, TpoProfileRow>();
    for (let i = 0; i < rawRows.length; i++) {
        const r = rawRows[i];
        if (!r) continue;
        const px = Number(r.price);
        const cnt = Math.max(0, Math.round(Number(r.count || 0)));
        if (!Number.isFinite(px) || px <= 0 || cnt <= 0) continue;
        const prev = byPrice.get(px);
        if (prev) {
            prev.count += cnt;
            prev.volume = (prev.volume || 0) + Math.max(0, Number(r.volume || 0));
        } else {
            byPrice.set(px, {
                price: px,
                count: cnt,
                volume: Math.max(0, Number(r.volume || 0)),
                letters: typeof r.letters === 'string' ? r.letters : undefined,
                pct_of_max: Number.isFinite(Number(r.pct_of_max)) ? Number(r.pct_of_max) : undefined,
                in_value_area: Boolean(r.in_value_area),
                is_poc: Boolean(r.is_poc),
                is_single_print: Boolean(r.is_single_print),
            });
        }
    }
    return Array.from(byPrice.values()).sort((a, b) => a.price - b.price);
};

export const useTpoProfile = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    options?: UseTpoProfileOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const scope: TpoScope = proUnlocked ? options?.scope || 'rolling' : 'rolling';
    const mode: TpoDisplayMode = proUnlocked ? options?.mode || 'composite' : 'composite';
    const sessionTz: TpoSessionTz = proUnlocked ? options?.sessionTz || 'utc' : 'utc';
    const tickMult = proUnlocked ? Number(options?.tickMult || 0) : 0;
    const limit = Math.max(20, Math.min(1500, Number(options?.limit || 200)));

    const [tpoData, setTpoData] = useState<TpoProfileData | null>(null);
    const [tpoMeta, setTpoMeta] = useState<TpoProfileMeta | null>(null);
    const [tpoLoading, setTpoLoading] = useState<boolean>(false);
    const [tpoError, setTpoError] = useState<string | null>(null);

    const rowsMapRef = useRef<Map<number, TpoProfileRow>>(new Map());
    const metaRef = useRef<TpoProfileMeta | null>(null);
    const tickSizeRef = useRef<number>(0);
    const fetchedPeriodKeyRef = useRef<number>(0);
    const livePeriodTouchesRef = useRef<Set<string>>(new Set());
    const liveTicksCountRef = useRef<number>(0);
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            rowsMapRef.current.clear();
            metaRef.current = null;
            tickSizeRef.current = 0;
            livePeriodTouchesRef.current.clear();
            liveTicksCountRef.current = 0;
            setTpoData(null);
            setTpoMeta(null);
            setTpoLoading(false);
            setTpoError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        const fetchTpo = async (isInitial: boolean) => {
            if (isInitial) {
                setTpoLoading(true);
                setTpoError(null);
            }
            try {
                const res = await api.get('/advanced-metrics/tpo', {
                    params: {
                        symbol,
                        exchange,
                        interval: interval || '5m',
                        limit,
                        scope,
                        mode,
                        session_tz: sessionTz,
                        tick_mult: tickMult,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;

                if (res.data?.status === 'success') {
                    const payloadData = res.data?.data || {};
                    const rawTpo = Array.isArray(payloadData.tpo) ? payloadData.tpo : [];
                    const cleanRows = sanitizeAndSortTpoRows(rawTpo);
                    const rawSessions: TpoSessionProfile[] = Array.isArray(payloadData.sessions)
                        ? payloadData.sessions.map((s: any) => ({
                              ...s,
                              tpo: sanitizeAndSortTpoRows(Array.isArray(s?.tpo) ? s.tpo : []),
                          }))
                        : [];
                    const tickSize = Number(payloadData.tick_size || res.data?.meta?.tick_size || 0);
                    const nextMeta: TpoProfileMeta | null = res.data?.meta
                        ? { ...res.data.meta, live_ticks_merged: 0 }
                        : null;

                    const nextMap = new Map<number, TpoProfileRow>();
                    for (let i = 0; i < cleanRows.length; i++) {
                        nextMap.set(cleanRows[i].price, cleanRows[i]);
                    }
                    rowsMapRef.current = nextMap;
                    metaRef.current = nextMeta;
                    tickSizeRef.current = tickSize;
                    const periodSec = Math.max(30, Number(nextMeta?.period_sec || 1800));
                    fetchedPeriodKeyRef.current = Math.floor(Date.now() / 1000 / periodSec);
                    livePeriodTouchesRef.current.clear();
                    liveTicksCountRef.current = 0;

                    setTpoData({ tick_size: tickSize, tpo: cleanRows, sessions: rawSessions });
                    setTpoMeta(nextMeta);
                    setTpoError(null);
                } else {
                    setTpoError('Unexpected TPO response format.');
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                const detail = err?.response?.data?.detail || err?.message || 'Failed to load TPO Market Profile';
                setTpoError(String(detail));
            } finally {
                if (isMounted && isInitial) {
                    setTpoLoading(false);
                }
            }
        };

        fetchTpo(true);

        const refreshMs = isThermalGuardActive() ? 45000 : 30000;
        const timerId = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchTpo(false);
        }, refreshMs);

        // Live-tick incremental developing TPO touch updates for current period
        const flushLiveUpdates = () => {
            flushTimerRef.current = null;
            if (!isMounted || rowsMapRef.current.size === 0) return;

            const rows = Array.from(rowsMapRef.current.values()).sort((a, b) => a.price - b.price);
            let maxCount = 0;
            let totalTpo = 0;
            for (let i = 0; i < rows.length; i++) {
                if (rows[i].count > maxCount) maxCount = rows[i].count;
                totalTpo += rows[i].count;
            }
            const lowPx = rows[0].price;
            const highPx = rows[rows.length - 1].price;
            const midpoint = (lowPx + highPx) * 0.5;
            let pocIdx = 0;
            let bestDist = Infinity;
            for (let i = 0; i < rows.length; i++) {
                if (rows[i].count === maxCount) {
                    const dist = Math.abs(rows[i].price - midpoint);
                    if (dist < bestDist) {
                        bestDist = dist;
                        pocIdx = i;
                    }
                }
            }
            const pocPrice = rows[pocIdx].price;

            const va = computeTpoValueArea(rows, pocIdx, totalTpo, 0.70);
            let singlePrintCount = 0;
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                r.pct_of_max = maxCount > 0 ? r.count / maxCount : 0;
                r.is_poc = i === pocIdx;
                r.in_value_area = i >= va.lowIdx && i <= va.highIdx;
                const isSp = i > 0 && i < rows.length - 1 && r.count === 1;
                r.is_single_print = isSp;
                if (isSp) singlePrintCount += 1;
            }

            const poorHigh = rows[rows.length - 1].count >= 2;
            const poorLow = rows[0].count >= 2;
            const span = Math.max(highPx - lowPx, tickSizeRef.current || 1e-9, 1e-12);
            const vaRatio = va.vahPrice > va.valPrice ? (va.vahPrice - va.valPrice) / span : 1.0;
            const pocPos = (pocPrice - lowPx) / span;
            const periodCnt = Math.max(1, Number(metaRef.current?.period_count || 1));
            const shape =
                rows.length >= 12 && vaRatio < 0.38 && maxCount <= Math.max(3, Math.floor(periodCnt * 0.35))
                    ? 'Trend'
                    : pocPos >= 0.64
                      ? 'P-Bullish'
                      : pocPos <= 0.36
                        ? 'b-Bearish'
                        : 'D-Balanced';

            setTpoData((prev) => ({
                tick_size: tickSizeRef.current,
                tpo: rows,
                sessions: prev?.sessions,
            }));
            if (metaRef.current) {
                const updatedMeta: TpoProfileMeta = {
                    ...metaRef.current,
                    poc_price: pocPrice || metaRef.current.poc_price,
                    vah_price: va.vahPrice || metaRef.current.vah_price,
                    val_price: va.valPrice || metaRef.current.val_price,
                    session_high: Math.max(highPx, metaRef.current.session_high || 0),
                    session_low: metaRef.current.session_low ? Math.min(lowPx, metaRef.current.session_low) : lowPx,
                    poor_high: poorHigh,
                    poor_low: poorLow,
                    single_print_count: singlePrintCount,
                    shape,
                    total_tpo: totalTpo,
                    live_ticks_merged: liveTicksCountRef.current,
                };
                metaRef.current = updatedMeta;
                setTpoMeta(updatedMeta);
            }
        };

        const unsubTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks: TradeTickEvent[]) => {
            const step = tickSizeRef.current;
            if (!step || step <= 0 || rowsMapRef.current.size === 0 || !ticks || ticks.length === 0) return;

            const periodSec = Math.max(30, Number(metaRef.current?.period_sec || 1800));
            let changed = false;

            for (let i = 0; i < ticks.length; i++) {
                const t = ticks[i];
                const px = Number(t.price);
                if (!Number.isFinite(px) || px <= 0) continue;
                const rawTs = Number(t.timestamp || Date.now());
                const tsSec = rawTs > 1e11 ? Math.floor(rawTs / 1000) : Math.floor(rawTs);
                const periodKey = Math.floor(tsSec / periodSec);
                const bucketPx = snapPriceToStep(px, step, 'floor');
                const touchKey = `${periodKey}:${bucketPx}`;
                const row = rowsMapRef.current.get(bucketPx);

                if (!row) {
                    livePeriodTouchesRef.current.add(touchKey);
                    rowsMapRef.current.set(bucketPx, {
                        price: bucketPx,
                        count: 1,
                        volume: Math.max(0, Number(t.volume || t.quantity || 0)),
                    });
                    changed = true;
                } else if (!livePeriodTouchesRef.current.has(touchKey)) {
                    livePeriodTouchesRef.current.add(touchKey);
                    if (periodKey > fetchedPeriodKeyRef.current) {
                        row.count += 1;
                        row.volume = (row.volume || 0) + Math.max(0, Number(t.volume || t.quantity || 0));
                        changed = true;
                    }
                }
                liveTicksCountRef.current += 1;
            }

            if ((changed || liveTicksCountRef.current === 1) && flushTimerRef.current === null) {
                const delay = isThermalGuardActive() ? 550 : 250;
                flushTimerRef.current = setTimeout(flushLiveUpdates, delay);
            }
        });

        return () => {
            isMounted = false;
            controller.abort();
            clearInterval(timerId);
            unsubTrades();
            if (flushTimerRef.current !== null) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
            }
        };
    }, [symbol, exchange, interval, enabled, scope, mode, sessionTz, tickMult, limit, proUnlocked]);

    return { tpoData, tpoMeta, tpoLoading, tpoError };
};
