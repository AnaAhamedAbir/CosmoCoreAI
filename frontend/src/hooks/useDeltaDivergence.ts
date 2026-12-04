import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { DeltaDivMode } from './useAdvancedMetricsSettings';

export interface DeltaDivergenceRow {
    time: number;
    price: number;
    type: 'bullish' | 'bearish';
    kind?: 'regular_bullish' | 'regular_bearish' | 'hidden_bullish' | 'hidden_bearish' | 'candle_bullish' | 'candle_bearish' | string;
    label?: string;
    message: string;
    strength?: number;
    candle_delta?: number;
    cvd?: number;
    pivot1_time?: number;
    pivot1_price?: number;
    pivot1_cvd?: number;
    pivot2_time?: number;
    pivot2_price?: number;
    pivot2_cvd?: number;
}

export interface DeltaDivergenceMeta {
    symbol: string;
    exchange: string;
    interval: string;
    mode: DeltaDivMode | string;
    pivot_len: number;
    include_hidden: boolean;
    min_strength: number;
    source: string;
    is_true_delta: boolean;
    candle_count: number;
    total_signals: number;
    bullish_count: number;
    bearish_count: number;
    current_cvd: number;
    latest_signal?: DeltaDivergenceRow | null;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    supported: boolean;
    reason: string | null;
    live_ticks_merged?: number;
}

export interface UseDeltaDivergenceOptions {
    mode?: DeltaDivMode;
    pivotLen?: number;
    includeHidden?: boolean;
    minStrength?: number;
    candles?: number;
    proUnlocked?: boolean;
}

const sanitizeDivergenceRows = (rawRows: any[]): DeltaDivergenceRow[] => {
    const dedup = new Map<string, DeltaDivergenceRow>();
    for (let i = 0; i < rawRows.length; i++) {
        const r = rawRows[i];
        if (!r) continue;
        const rawT = Number(r.time || 0);
        const tSec = rawT > 1e11 ? Math.floor(rawT / 1000) : Math.floor(rawT);
        const px = Number(r.price || 0);
        const type = r.type === 'bullish' ? 'bullish' : r.type === 'bearish' ? 'bearish' : null;
        if (!Number.isFinite(tSec) || tSec <= 0 || !Number.isFinite(px) || px <= 0 || !type) continue;

        const key = `${tSec}:${type}`;
        dedup.set(key, {
            time: tSec,
            price: px,
            type,
            kind: typeof r.kind === 'string' ? r.kind : undefined,
            label: typeof r.label === 'string' ? r.label : type === 'bullish' ? 'BULL DIV' : 'BEAR DIV',
            message: typeof r.message === 'string' ? r.message : '',
            strength: Number.isFinite(Number(r.strength)) ? Number(r.strength) : 60,
            candle_delta: Number.isFinite(Number(r.candle_delta)) ? Number(r.candle_delta) : undefined,
            cvd: Number.isFinite(Number(r.cvd)) ? Number(r.cvd) : undefined,
            pivot1_time: Number.isFinite(Number(r.pivot1_time))
                ? (Number(r.pivot1_time) > 1e11 ? Math.floor(Number(r.pivot1_time) / 1000) : Math.floor(Number(r.pivot1_time)))
                : undefined,
            pivot1_price: Number.isFinite(Number(r.pivot1_price)) ? Number(r.pivot1_price) : undefined,
            pivot1_cvd: Number.isFinite(Number(r.pivot1_cvd)) ? Number(r.pivot1_cvd) : undefined,
            pivot2_time: Number.isFinite(Number(r.pivot2_time))
                ? (Number(r.pivot2_time) > 1e11 ? Math.floor(Number(r.pivot2_time) / 1000) : Math.floor(Number(r.pivot2_time)))
                : undefined,
            pivot2_price: Number.isFinite(Number(r.pivot2_price)) ? Number(r.pivot2_price) : undefined,
            pivot2_cvd: Number.isFinite(Number(r.pivot2_cvd)) ? Number(r.pivot2_cvd) : undefined,
        });
    }
    return Array.from(dedup.values()).sort((a, b) => a.time - b.time);
};

export const useDeltaDivergence = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    options?: UseDeltaDivergenceOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const mode: DeltaDivMode = proUnlocked ? options?.mode || 'both' : 'swing';
    const pivotLen = proUnlocked ? Math.max(2, Math.min(12, Number(options?.pivotLen || 5))) : 5;
    const includeHidden = proUnlocked ? options?.includeHidden !== false : false;
    const minStrength = proUnlocked ? Math.max(0, Math.min(95, Number(options?.minStrength || 0))) : 0;
    const candles = proUnlocked ? Math.max(20, Math.min(500, Number(options?.candles || 160))) : 120;

    const [divergenceData, setDivergenceData] = useState<DeltaDivergenceRow[]>([]);
    const [divergenceMeta, setDivergenceMeta] = useState<DeltaDivergenceMeta | null>(null);
    const [divergenceLoading, setDivergenceLoading] = useState<boolean>(false);
    const [divergenceError, setDivergenceError] = useState<string | null>(null);

    const metaRef = useRef<DeltaDivergenceMeta | null>(null);
    const liveDeltaRef = useRef<number>(0);
    const liveTicksRef = useRef<number>(0);
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            metaRef.current = null;
            liveDeltaRef.current = 0;
            liveTicksRef.current = 0;
            setDivergenceData([]);
            setDivergenceMeta(null);
            setDivergenceLoading(false);
            setDivergenceError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        const fetchDivergences = async (isInitial: boolean) => {
            if (isInitial) {
                setDivergenceLoading(true);
                setDivergenceError(null);
            }
            try {
                const res = await api.get('/advanced-metrics/delta-divergence', {
                    params: {
                        symbol,
                        exchange,
                        interval: interval || '5m',
                        candles,
                        mode,
                        pivot_len: pivotLen,
                        include_hidden: includeHidden,
                        min_strength: minStrength,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;

                if (res.data?.status === 'success') {
                    const cleanRows = sanitizeDivergenceRows(Array.isArray(res.data?.data) ? res.data.data : []);
                    const nextMeta: DeltaDivergenceMeta | null = res.data?.meta
                        ? { ...res.data.meta, live_ticks_merged: 0 }
                        : null;
                    metaRef.current = nextMeta;
                    liveDeltaRef.current = 0;
                    liveTicksRef.current = 0;
                    setDivergenceData(cleanRows);
                    setDivergenceMeta(nextMeta);
                    setDivergenceError(null);
                } else {
                    setDivergenceError('Unexpected Delta Divergence response.');
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                const detail = err?.response?.data?.detail || err?.message || 'Failed to load Delta Divergence';
                setDivergenceError(String(detail));
            } finally {
                if (isMounted && isInitial) {
                    setDivergenceLoading(false);
                }
            }
        };

        fetchDivergences(true);

        const refreshMs = isThermalGuardActive() ? 35000 : 20000;
        const timerId = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchDivergences(false);
        }, refreshMs);

        const flushLiveCvd = () => {
            flushTimerRef.current = null;
            if (!isMounted || !metaRef.current) return;
            const nextMeta: DeltaDivergenceMeta = {
                ...metaRef.current,
                current_cvd: (metaRef.current.current_cvd || 0) + liveDeltaRef.current,
                live_ticks_merged: liveTicksRef.current,
            };
            liveDeltaRef.current = 0;
            metaRef.current = nextMeta;
            setDivergenceMeta(nextMeta);
        };

        const unsubTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks: TradeTickEvent[]) => {
            if (!metaRef.current || !ticks || ticks.length === 0) return;
            for (let i = 0; i < ticks.length; i++) {
                const t = ticks[i];
                const qty = Math.max(0, Number(t.volume || t.quantity || 0));
                if (qty <= 0) continue;
                const isSell = t.side === 'sell' || t.isBuyerMaker === true;
                liveDeltaRef.current += isSell ? -qty : qty;
                liveTicksRef.current += 1;
            }
            if (flushTimerRef.current === null) {
                const delay = isThermalGuardActive() ? 600 : 300;
                flushTimerRef.current = setTimeout(flushLiveCvd, delay);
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
    }, [symbol, exchange, interval, enabled, mode, pivotLen, includeHidden, minStrength, candles, proUnlocked]);

    return { divergenceData, divergenceMeta, divergenceLoading, divergenceError };
};
