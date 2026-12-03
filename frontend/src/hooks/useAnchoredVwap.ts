import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import { alignCandleBucketSec } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { AnchoredVwapMode } from './useAdvancedMetricsSettings';

export interface AnchoredVwapRow {
    time: number;
    value: number;
    upper1?: number;
    lower1?: number;
    upper2?: number;
    lower2?: number;
    z_score?: number;
}

export interface AnchoredVwapMeta {
    symbol: string;
    exchange: string;
    interval: string;
    anchor_mode: AnchoredVwapMode | string;
    anchor_time: number;
    anchor_price: number;
    current_vwap: number;
    current_price: number;
    upper1: number;
    lower1: number;
    upper2: number;
    lower2: number;
    z_score: number;
    distance_pct: number;
    slope_bps: number;
    regime: 'overbought_2sd' | 'oversold_2sd' | 'bullish_above' | 'bearish_below' | 'at_vwap' | 'neutral' | string;
    bar_count: number;
    cum_volume?: number;
    cum_pv?: number;
    cum_p2v?: number;
    source: string;
    supported: boolean;
    reason: string | null;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
    live_ticks_merged?: number;
}

export interface UseAnchoredVwapOptions {
    anchorMode?: AnchoredVwapMode;
    customAnchorTime?: number | null;
    sdMult1?: number;
    sdMult2?: number;
    proUnlocked?: boolean;
}

const sanitizeVwapRows = (rawRows: any[]): AnchoredVwapRow[] => {
    const byTime = new Map<number, AnchoredVwapRow>();
    for (let i = 0; i < rawRows.length; i++) {
        const r = rawRows[i];
        if (!r) continue;
        const rawT = Number(r.time || 0);
        const tSec = rawT > 1e11 ? Math.floor(rawT / 1000) : Math.floor(rawT);
        const val = Number(r.value);
        if (!Number.isFinite(tSec) || tSec <= 0 || !Number.isFinite(val) || val <= 0) continue;

        const row: AnchoredVwapRow = {
            time: tSec,
            value: val,
            z_score: Number.isFinite(Number(r.z_score)) ? Number(r.z_score) : 0,
        };
        if (Number.isFinite(Number(r.upper1))) row.upper1 = Number(r.upper1);
        if (Number.isFinite(Number(r.lower1))) row.lower1 = Number(r.lower1);
        if (Number.isFinite(Number(r.upper2))) row.upper2 = Number(r.upper2);
        if (Number.isFinite(Number(r.lower2))) row.lower2 = Number(r.lower2);
        byTime.set(tSec, row);
    }
    return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
};

export const useAnchoredVwap = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    options?: UseAnchoredVwapOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const reqMode = options?.anchorMode || 'daily';
    const effMode: AnchoredVwapMode = proUnlocked ? reqMode : 'daily';
    const effCustomTime = proUnlocked && effMode === 'custom' && options?.customAnchorTime ? options.customAnchorTime : null;
    const effSd1 = proUnlocked ? Math.max(0.2, Math.min(4.0, Number(options?.sdMult1 || 1.0))) : 1.0;
    const effSd2 = proUnlocked ? Math.max(0.5, Math.min(6.0, Number(options?.sdMult2 || 2.0))) : 2.0;

    const [vwapData, setVwapData] = useState<AnchoredVwapRow[]>([]);
    const [vwapMeta, setVwapMeta] = useState<AnchoredVwapMeta | null>(null);
    const [vwapLoading, setVwapLoading] = useState<boolean>(false);
    const [vwapError, setVwapError] = useState<string | null>(null);

    const rowsRef = useRef<AnchoredVwapRow[]>([]);
    const metaRef = useRef<AnchoredVwapMeta | null>(null);
    const baseCumRef = useRef<{ cumVol: number; cumPv: number; cumP2v: number; fetchedAtMs: number; anchorTime: number }>({
        cumVol: 0,
        cumPv: 0,
        cumP2v: 0,
        fetchedAtMs: 0,
        anchorTime: 0,
    });
    const liveDeltaRef = useRef<{ vol: number; pv: number; p2v: number; ticks: number; lastPrice: number; lastBucket: number }>({
        vol: 0,
        pv: 0,
        p2v: 0,
        ticks: 0,
        lastPrice: 0,
        lastBucket: 0,
    });
    const lastEmitAtRef = useRef<number>(0);

    useEffect(() => {
        rowsRef.current = [];
        metaRef.current = null;
        baseCumRef.current = { cumVol: 0, cumPv: 0, cumP2v: 0, fetchedAtMs: 0, anchorTime: 0 };
        liveDeltaRef.current = { vol: 0, pv: 0, p2v: 0, ticks: 0, lastPrice: 0, lastBucket: 0 };
        lastEmitAtRef.current = 0;

        if (!enabled || !symbol || !exchange) {
            setVwapData([]);
            setVwapMeta(null);
            setVwapLoading(false);
            setVwapError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();
        const tf = interval || '5m';

        setVwapData([]);
        setVwapMeta(null);
        setVwapError(null);
        setVwapLoading(true);

        const fetchVwap = async (isInitial: boolean) => {
            const reqStartedMs = Date.now();
            const isLowTf = tf === '1m' || tf === '3m' || tf === '5m' || tf === '15m';
            const reqLimit =
                (effMode === 'daily' || effMode === 'weekly' || effMode === 'custom') && isLowTf ? 1500 : 400;
            try {
                const res = await api.get('/advanced-metrics/anchored-vwap', {
                    params: {
                        symbol,
                        exchange,
                        interval: tf,
                        limit: reqLimit,
                        anchor_mode: effMode,
                        anchor_time: effCustomTime ?? undefined,
                        sd_mult1: effSd1,
                        sd_mult2: effSd2,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;
                if (res.data?.status === 'success') {
                    const cleanRows = sanitizeVwapRows(Array.isArray(res.data.data) ? res.data.data : []);
                    const meta: AnchoredVwapMeta | null = res.data.meta || null;

                    rowsRef.current = cleanRows;
                    metaRef.current = meta;
                    baseCumRef.current = {
                        cumVol: Number(meta?.cum_volume || 0),
                        cumPv: Number(meta?.cum_pv || 0),
                        cumP2v: Number(meta?.cum_p2v || 0),
                        fetchedAtMs: reqStartedMs,
                        anchorTime: Number(meta?.anchor_time || 0),
                    };
                    liveDeltaRef.current = {
                        vol: 0,
                        pv: 0,
                        p2v: 0,
                        ticks: 0,
                        lastPrice: Number(meta?.current_price || 0),
                        lastBucket: cleanRows.length ? cleanRows[cleanRows.length - 1].time : 0,
                    };

                    setVwapData(cleanRows);
                    setVwapMeta(meta);
                    setVwapError(null);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                if (isInitial) {
                    setVwapError(err?.response?.data?.detail || 'Failed to load Anchored VWAP');
                }
            } finally {
                if (isMounted && isInitial) {
                    setVwapLoading(false);
                }
            }
        };

        fetchVwap(true);

        const emitThrottleMs = isThermalGuardActive() ? 550 : 300;
        const unsubTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks: TradeTickEvent[]) => {
            if (!isMounted || !ticks.length || !rowsRef.current.length || baseCumRef.current.cumVol <= 0) return;

            const base = baseCumRef.current;
            const delta = liveDeltaRef.current;
            let added = false;

            for (let i = 0; i < ticks.length; i++) {
                const t = ticks[i];
                const px = Number(t.price || 0);
                const qty = Number(t.quantity ?? t.volume ?? 0);
                const rawTs = Number(t.timestamp || Date.now());
                const tsMs = rawTs > 1e11 ? rawTs : rawTs * 1000;
                if (px <= 0 || qty <= 0 || tsMs < base.fetchedAtMs - 1000) continue;

                const bucketSec = alignCandleBucketSec(tsMs / 1000, tf);
                if (base.anchorTime > 0 && bucketSec < base.anchorTime) continue;

                delta.vol += qty;
                delta.pv += px * qty;
                delta.p2v += px * px * qty;
                delta.ticks += 1;
                delta.lastPrice = px;
                delta.lastBucket = Math.max(delta.lastBucket, bucketSec);
                added = true;
            }

            if (!added) return;
            const nowMs = Date.now();
            if (nowMs - lastEmitAtRef.current < emitThrottleMs) return;
            lastEmitAtRef.current = nowMs;

            const totVol = base.cumVol + delta.vol;
            if (totVol <= 0) return;
            const totPv = base.cumPv + delta.pv;
            const totP2v = base.cumP2v + delta.p2v;
            const vwap = totPv / totVol;
            const variance = Math.max(0, totP2v / totVol - vwap * vwap);
            const sd = Math.sqrt(variance);
            const currPx = delta.lastPrice;
            const zScore = sd > 1e-12 ? (currPx - vwap) / sd : 0;

            const livePoint: AnchoredVwapRow = {
                time: delta.lastBucket,
                value: vwap,
                z_score: Number(zScore.toFixed(3)),
            };
            if (proUnlocked) {
                livePoint.upper1 = vwap + sd * effSd1;
                livePoint.lower1 = vwap - sd * effSd1;
                livePoint.upper2 = vwap + sd * effSd2;
                livePoint.lower2 = vwap - sd * effSd2;
            }

            const nextRows = [...rowsRef.current];
            const lastIdx = nextRows.length - 1;
            if (lastIdx >= 0 && nextRows[lastIdx].time === delta.lastBucket) {
                nextRows[lastIdx] = livePoint;
            } else if (lastIdx >= 0 && delta.lastBucket > nextRows[lastIdx].time) {
                nextRows.push(livePoint);
            }
            rowsRef.current = nextRows;

            const prevMeta = metaRef.current;
            if (prevMeta) {
                const distPct = vwap > 0 ? ((currPx - vwap) / vwap) * 100 : 0;
                let regime: AnchoredVwapMeta['regime'] = 'at_vwap';
                if (zScore >= effSd2) regime = 'overbought_2sd';
                else if (zScore <= -effSd2) regime = 'oversold_2sd';
                else if (distPct > 0.05) regime = 'bullish_above';
                else if (distPct < -0.05) regime = 'bearish_below';

                const updatedMeta: AnchoredVwapMeta = {
                    ...prevMeta,
                    current_vwap: vwap,
                    current_price: currPx,
                    upper1: livePoint.upper1 ?? vwap,
                    lower1: livePoint.lower1 ?? vwap,
                    upper2: livePoint.upper2 ?? vwap,
                    lower2: livePoint.lower2 ?? vwap,
                    z_score: Number(zScore.toFixed(3)),
                    distance_pct: Number(distPct.toFixed(3)),
                    regime,
                    bar_count: nextRows.length,
                    live_ticks_merged: delta.ticks,
                };
                metaRef.current = updatedMeta;
                setVwapMeta(updatedMeta);
            }
            setVwapData(nextRows);
        });

        // Background reconciliation every 60s so candle boundaries stay aligned
        const syncInterval = setInterval(() => fetchVwap(false), 60_000);

        return () => {
            isMounted = false;
            controller.abort();
            clearInterval(syncInterval);
            unsubTrades();
        };
    }, [symbol, exchange, interval, enabled, effMode, effCustomTime, effSd1, effSd2, proUnlocked]);

    return {
        vwapData,
        vwapMeta,
        vwapLoading,
        vwapError,
    };
};
