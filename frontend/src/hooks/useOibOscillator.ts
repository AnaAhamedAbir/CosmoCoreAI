import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { acquireMarketStream, MarketDepthData } from '@/services/liveMarketHub';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { OibDepthBand } from './useAdvancedMetricsSettings';

export interface OibHistoryPoint {
    timestamp: number;
    oib: number;
    oib_top10?: number;
    oib_weighted?: number;
    ema: number;
    mid_price?: number;
}

export interface OibData {
    oib: number;
    oib_top10: number;
    oib_weighted: number;
    oib_full: number;
    oib_ema: number;
    oib_delta: number;
    bid_dominance: number;
    total_bid_vol: number;
    total_ask_vol: number;
    total_bid_usd: number;
    total_ask_usd: number;
    mid_price: number;
    timestamp: number;
    divergence?: 'bullish_div' | 'bearish_div' | 'none';
    history: OibHistoryPoint[];
}

export interface OibMeta {
    symbol: string;
    exchange: string;
    depth_band: OibDepthBand | string;
    weighted: boolean;
    source: string;
    supported: boolean;
    reason: string | null;
    levels_scanned: number;
    mid_price: number;
    regime: 'strong_buy' | 'buy_bias' | 'neutral' | 'sell_bias' | 'strong_sell' | string;
    timestamp: number;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
}

export interface UseOibOscillatorOptions {
    depthBand?: OibDepthBand;
    weighted?: boolean;
    proUnlocked?: boolean;
}

const calcBandMetrics = (
    bids: Array<[number, number]>,
    asks: Array<[number, number]>,
    midPrice: number,
    expWeight: boolean
): { ratio: number; bidVol: number; askVol: number; bidUsd: number; askUsd: number } => {
    let bidVol = 0;
    let askVol = 0;
    let bidUsd = 0;
    let askUsd = 0;

    for (let i = 0; i < bids.length; i++) {
        const [px, sz] = bids[i];
        const w =
            expWeight && midPrice > 0
                ? Math.exp(-Math.max(0, ((midPrice - px) / midPrice) * 10_000) / 25.0)
                : 1.0;
        bidVol += sz * w;
        bidUsd += px * sz * w;
    }
    for (let i = 0; i < asks.length; i++) {
        const [px, sz] = asks[i];
        const w =
            expWeight && midPrice > 0
                ? Math.exp(-Math.max(0, ((px - midPrice) / midPrice) * 10_000) / 25.0)
                : 1.0;
        askVol += sz * w;
        askUsd += px * sz * w;
    }
    const denom = bidUsd + askUsd;
    const ratio = denom > 0 ? (bidUsd - askUsd) / denom : 0;
    return { ratio, bidVol, askVol, bidUsd, askUsd };
};

export const useOibOscillator = (
    symbol: string,
    exchange: string,
    enabled: boolean,
    options?: UseOibOscillatorOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const reqBand = options?.depthBand || 'top10';
    const effBand: OibDepthBand = proUnlocked ? reqBand : 'top25';
    const effWeighted = proUnlocked ? options?.weighted !== false : false;
    const maxHistoryPts = proUnlocked ? 150 : 40;

    const [oibData, setOibData] = useState<OibData | null>(null);
    const [oibMeta, setOibMeta] = useState<OibMeta | null>(null);
    const [oibLoading, setOibLoading] = useState<boolean>(false);
    const [oibError, setOibError] = useState<string | null>(null);

    const historyRef = useRef<OibHistoryPoint[]>([]);
    const hasLiveWsRef = useRef<boolean>(false);
    const lastEmitAtRef = useRef<number>(0);

    useEffect(() => {
        historyRef.current = [];
        hasLiveWsRef.current = false;
        lastEmitAtRef.current = 0;

        if (!enabled || !symbol || !exchange) {
            setOibData(null);
            setOibMeta(null);
            setOibLoading(false);
            setOibError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();
        const normEx = String(exchange || '').trim().toLowerCase();
        const isUnsupported = normEx === 'oanda' || normEx === 'cme';

        setOibData(null);
        setOibMeta(null);
        setOibError(null);
        setOibLoading(!isUnsupported);

        const fetchBackendSnapshot = async (isInitial: boolean) => {
            try {
                const res = await api.get('/advanced-metrics/oib-oscillator', {
                    params: {
                        symbol,
                        exchange,
                        depth_band: effBand,
                        weighted: effWeighted,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;
                if (res.data?.status === 'success') {
                    const payload: OibData | null = res.data.data || null;
                    const meta: OibMeta | null = res.data.meta || null;

                    if (payload && Array.isArray(payload.history) && !historyRef.current.length) {
                        historyRef.current = payload.history.slice(-maxHistoryPts);
                    }
                    if (!hasLiveWsRef.current || (meta && meta.supported === false)) {
                        setOibData(payload);
                        setOibMeta(meta);
                    }
                    setOibError(null);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                if (isInitial && !hasLiveWsRef.current) {
                    setOibError(err?.response?.data?.detail || 'Failed to load OIB Oscillator');
                }
            } finally {
                if (isMounted && isInitial) {
                    setOibLoading(false);
                }
            }
        };

        fetchBackendSnapshot(true);

        if (isUnsupported) {
            return () => {
                isMounted = false;
                controller.abort();
            };
        }

        const emitThrottleMs = isThermalGuardActive() ? 450 : 250;
        const releaseStream = acquireMarketStream(symbol, exchange, (depth: MarketDepthData) => {
            if (!isMounted) return;
            const bids = depth.bids || [];
            const asks = depth.asks || [];
            if (!bids.length || !asks.length) return;

            const nowMs = Date.now();
            if (nowMs - lastEmitAtRef.current < emitThrottleMs) return;

            const validBids: Array<[number, number]> = [];
            const validAsks: Array<[number, number]> = [];
            for (let i = 0; i < bids.length; i++) {
                const px = Number(bids[i]?.price || 0);
                const sz = Number(bids[i]?.size || 0);
                if (px > 0 && sz > 0) validBids.push([px, sz]);
            }
            for (let i = 0; i < asks.length; i++) {
                const px = Number(asks[i]?.price || 0);
                const sz = Number(asks[i]?.size || 0);
                if (px > 0 && sz > 0) validAsks.push([px, sz]);
            }
            if (!validBids.length || !validAsks.length) return;

            validBids.sort((a, b) => b[0] - a[0]);
            validAsks.sort((a, b) => a[0] - b[0]);

            const midPrice = (validBids[0][0] + validAsks[0][0]) / 2;
            if (!Number.isFinite(midPrice) || midPrice <= 0) return;

            hasLiveWsRef.current = true;
            lastEmitAtRef.current = nowMs;

            const top10 = calcBandMetrics(validBids.slice(0, 10), validAsks.slice(0, 10), midPrice, false);
            const weighted50 = calcBandMetrics(validBids.slice(0, 50), validAsks.slice(0, 50), midPrice, true);
            const full = calcBandMetrics(validBids, validAsks, midPrice, false);

            const selB = effBand === 'top10' ? validBids.slice(0, 10) : effBand === 'top25' ? validBids.slice(0, 25) : validBids;
            const selA = effBand === 'top10' ? validAsks.slice(0, 10) : effBand === 'top25' ? validAsks.slice(0, 25) : validAsks;
            const active = calcBandMetrics(selB, selA, midPrice, effWeighted);
            const bidDominance = active.bidUsd + active.askUsd > 0 ? active.bidUsd / (active.bidUsd + active.askUsd) : 0.5;

            const hist = historyRef.current;
            const prevEma = hist.length ? hist[hist.length - 1].ema : active.ratio;
            const alpha = 2 / (9 + 1);
            const ema = alpha * active.ratio + (1 - alpha) * prevEma;
            const oibDelta = hist.length ? active.ratio - hist[hist.length - 1].oib : 0;

            hist.push({
                timestamp: nowMs,
                oib: Number(active.ratio.toFixed(4)),
                oib_top10: Number(top10.ratio.toFixed(4)),
                oib_weighted: Number(weighted50.ratio.toFixed(4)),
                ema: Number(ema.toFixed(4)),
                mid_price: midPrice,
            });
            if (hist.length > maxHistoryPts) {
                historyRef.current = hist.slice(-maxHistoryPts);
            }

            let divergence: OibData['divergence'] = 'none';
            if (historyRef.current.length >= 12) {
                const old = historyRef.current[historyRef.current.length - 12];
                const oldPx = Number(old.mid_price || 0);
                if (oldPx > 0) {
                    const pxChg = (midPrice - oldPx) / oldPx;
                    const oibChg = active.ratio - old.oib;
                    if (pxChg < -0.0004 && oibChg > 0.18 && active.ratio > 0.15) divergence = 'bullish_div';
                    else if (pxChg > 0.0004 && oibChg < -0.18 && active.ratio < -0.15) divergence = 'bearish_div';
                }
            }

            let regime: OibMeta['regime'] = 'neutral';
            if (active.ratio >= 0.4) regime = 'strong_buy';
            else if (active.ratio >= 0.15) regime = 'buy_bias';
            else if (active.ratio <= -0.4) regime = 'strong_sell';
            else if (active.ratio <= -0.15) regime = 'sell_bias';

            setOibData({
                oib: Number(active.ratio.toFixed(4)),
                oib_top10: Number(top10.ratio.toFixed(4)),
                oib_weighted: Number(weighted50.ratio.toFixed(4)),
                oib_full: Number(full.ratio.toFixed(4)),
                oib_ema: Number(ema.toFixed(4)),
                oib_delta: Number(oibDelta.toFixed(4)),
                bid_dominance: Number(bidDominance.toFixed(4)),
                total_bid_vol: active.bidVol,
                total_ask_vol: active.askVol,
                total_bid_usd: Math.round(active.bidUsd),
                total_ask_usd: Math.round(active.askUsd),
                mid_price: midPrice,
                timestamp: nowMs,
                divergence,
                history: [...historyRef.current],
            });
            setOibMeta({
                symbol: symbol.toUpperCase(),
                exchange: normEx,
                depth_band: effBand,
                weighted: effWeighted,
                source: 'live_ws',
                supported: true,
                reason: null,
                levels_scanned: validBids.length + validAsks.length,
                mid_price: midPrice,
                regime,
                timestamp: nowMs,
                pro_unlocked: proUnlocked,
            });
            setOibLoading(false);
            setOibError(null);
        });

        const fallbackTimer = setInterval(() => {
            if (!hasLiveWsRef.current) {
                fetchBackendSnapshot(false);
            }
        }, 12_000);

        return () => {
            isMounted = false;
            controller.abort();
            clearInterval(fallbackTimer);
            releaseStream();
        };
    }, [symbol, exchange, enabled, effBand, effWeighted, maxHistoryPts, proUnlocked]);

    return {
        oibData,
        oibMeta,
        oibLoading,
        oibError,
    };
};
