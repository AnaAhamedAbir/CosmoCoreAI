import { useState, useEffect, useRef } from 'react';
import { marketDepthService } from '../services/marketDepthService';
import { VPVRData } from '../components/features/market/VolumeProfileWidget';
import { CVDDataPoint, CVDMeta } from '../components/features/market/CVDChart';
import { FootprintCandleData, FootprintDataTick } from '../components/features/market/FootprintRenderer';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { subscribeLiveTradeBatch, TradeTickEvent } from '@/services/liveMarketHub';
import {
    computeAdaptivePriceStep,
    snapPriceToStep,
    enrichFootprintCandleClient,
    reclusterFootprintCandle,
} from '../utils/orderflowMath';
import { alignCandleBucketSec, toUnixSec } from '../utils/candleTime';

interface OrderFlowData {
    vpvrData: VPVRData[];
    cvdData: CVDDataPoint[];
    cvdMeta: CVDMeta | null;
    footprintData: FootprintCandleData[];
    loading: boolean;
    error: string | null;
}

export const useOrderFlowData = (
    symbol: string,
    exchange: string = 'binance',
    interval: string = '1m',
    enabled: boolean = true,
    includeFootprint: boolean = true,
    tickStep: number = 0,
    imbalanceRatio: number = 3.0,
    stackedCount: number = 3,
    enableVpvr: boolean = true,
    backgroundCvdOnly: boolean = false
): OrderFlowData => {
    const [vpvrData, setVpvrData] = useState<VPVRData[]>([]);
    const [cvdData, setCvdData] = useState<CVDDataPoint[]>([]);
    const [cvdMeta, setCvdMeta] = useState<CVDMeta | null>(null);
    const [footprintData, setFootprintData] = useState<FootprintCandleData[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const includeFootprintRef = useRef<boolean>(includeFootprint);
    includeFootprintRef.current = includeFootprint;
    const enableVpvrRef = useRef<boolean>(enableVpvr);
    enableVpvrRef.current = enableVpvr;
    const backgroundCvdOnlyRef = useRef<boolean>(backgroundCvdOnly);
    backgroundCvdOnlyRef.current = backgroundCvdOnly;
    const tickStepRef = useRef<number>(tickStep);
    tickStepRef.current = tickStep;
    const imbalanceRatioRef = useRef<number>(imbalanceRatio);
    imbalanceRatioRef.current = imbalanceRatio;
    const stackedCountRef = useRef<number>(stackedCount);
    stackedCountRef.current = stackedCount;
    // Shared refs so toggling Footprint ON later hydrates server clusters into live state permanently
    const activeFootprintsRef = useRef<FootprintCandleData[]>([]);
    const activeTickStepRef = useRef<number>(0);

    useEffect(() => {
        activeFootprintsRef.current = [];
        activeTickStepRef.current = 0;

        if (!enabled || !symbol || !exchange || !interval) {
            setVpvrData([]);
            setCvdData([]);
            setCvdMeta(null);
            setFootprintData([]);
            setLoading(false);
            setError(null);
            return;
        }

        // Immediately reset prior symbol/interval state to prevent cross-symbol bleed during async fetch
        setVpvrData([]);
        setCvdData([]);
        setCvdMeta(null);
        setFootprintData([]);

        let isMounted = true;
        let cvdHistoryResolved = false;
        const fetchStartedAtMs = Date.now();

        // Per-candle lossless delta buffer (prevents cross-candle bleed and zero-delta volume drops)
        const pendingCvdByBar = new Map<number, { delta: number; buy: number; sell: number }>();
        const preResolveBuffer: TradeTickEvent[] = [];
        const seenTradeIds = new Set<string>();
        let lastAppliedTradeTsMs = 0;
        let hiddenAtMs = 0;
        let backfillInFlight = false;
        let hasPendingFootprint = false;
        let orderFlowThrottleTimer: ReturnType<typeof setTimeout> | null = null;

        const cloneFootprintsForState = (bars: FootprintCandleData[]): FootprintCandleData[] =>
            bars.slice(isThermalGuardActive() ? -80 : -200).map((c) => ({
                ...c,
                ticks: c.ticks.map((t) => ({ ...t })),
            }));

        const flushOrderFlow = () => {
            if (!isMounted) {
                orderFlowThrottleTimer = null;
                return;
            }
            if (isThermalGuardActive() && typeof document !== 'undefined' && document.hidden) {
                orderFlowThrottleTimer = null;
                return;
            }
            if (pendingCvdByBar.size > 0 && cvdHistoryResolved) {
                const entries = Array.from(pendingCvdByBar.entries()).sort((a, b) => a[0] - b[0]);
                pendingCvdByBar.clear();

                setCvdData((prev) => {
                    const updated = [...prev];
                    for (let i = 0; i < entries.length; i++) {
                        const [cTime, { delta, buy, sell }] = entries[i];
                        if (buy + sell <= 0 && delta === 0) continue;
                        if (updated.length === 0) {
                            updated.push({ time: cTime, value: delta, delta, buyVolume: buy, sellVolume: sell });
                            continue;
                        }
                        const lastPoint = updated[updated.length - 1];
                        if (cTime < lastPoint.time) continue;
                        if (lastPoint.time === cTime) {
                            updated[updated.length - 1] = {
                                ...lastPoint,
                                value: lastPoint.value + delta,
                                delta: (lastPoint.delta ?? 0) + delta,
                                buyVolume: (lastPoint.buyVolume ?? 0) + buy,
                                sellVolume: (lastPoint.sellVolume ?? 0) + sell,
                            };
                        } else {
                            updated.push({
                                time: cTime,
                                value: lastPoint.value + delta,
                                delta,
                                buyVolume: buy,
                                sellVolume: sell,
                            });
                        }
                    }
                    return updated.length > 1000 ? updated.slice(-1000) : updated;
                });
            }
            if (hasPendingFootprint) {
                hasPendingFootprint = false;
                if (includeFootprintRef.current) {
                    setFootprintData(cloneFootprintsForState(activeFootprintsRef.current));
                }
            }
            orderFlowThrottleTimer = null;
        };

        const scheduleOrderFlowFlush = () => {
            if (!orderFlowThrottleTimer) {
                const flushDelayMs = isThermalGuardActive()
                    ? 2000
                    : backgroundCvdOnlyRef.current
                        ? 1000
                        : 220;
                orderFlowThrottleTimer = setTimeout(flushOrderFlow, flushDelayMs);
            }
        };

        const applyLiveTickToState = (tick: TradeTickEvent) => {
            const price = Number(tick.price);
            const amount = Number(tick.quantity ?? tick.volume ?? 0);
            if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amount) || amount <= 0) return;

            // Deduplicate replayed backfill ticks by trade ID (bounded ring set <= 2000 IDs)
            if (tick.id) {
                if (seenTradeIds.has(tick.id)) return;
                seenTradeIds.add(tick.id);
                if (seenTradeIds.size > 2000) {
                    const firstId = seenTradeIds.values().next().value;
                    if (firstId !== undefined) seenTradeIds.delete(firstId);
                }
            }

            const isBuy = tick.side ? tick.side === 'buy' : !tick.isBuyerMaker;
            const rawTs = tick.timestamp || Date.now();
            const tsMs = rawTs < 10000000000 ? rawTs * 1000 : rawTs;
            if (tsMs > lastAppliedTradeTsMs) {
                lastAppliedTradeTsMs = tsMs;
            }
            const tsSec = toUnixSec(tsMs);
            const currentCandleTime = alignCandleBucketSec(tsSec, interval);

            const cvdDelta = isBuy ? amount : -amount;

            const prevBarDelta = pendingCvdByBar.get(currentCandleTime);
            if (prevBarDelta) {
                prevBarDelta.delta += cvdDelta;
                if (isBuy) prevBarDelta.buy += amount;
                else prevBarDelta.sell += amount;
            } else {
                pendingCvdByBar.set(currentCandleTime, {
                    delta: cvdDelta,
                    buy: isBuy ? amount : 0,
                    sell: isBuy ? 0 : amount,
                });
            }

            // Skip footprint cluster building & 4.5Hz array cloning when Footprint / Candle-Bias is OFF
            if (!includeFootprintRef.current) {
                return undefined;
            }

            const activeFootprints = activeFootprintsRef.current;
            if (activeFootprints.length > 0 && currentCandleTime < Number(activeFootprints[activeFootprints.length - 1].time)) {
                return undefined;
            }

            if (!activeTickStepRef.current || activeTickStepRef.current <= 0) {
                activeTickStepRef.current =
                    tickStepRef.current > 0
                        ? tickStepRef.current
                        : computeAdaptivePriceStep(price, 0.0004);
            }
            const activeTickStep = tickStepRef.current > 0 ? tickStepRef.current : activeTickStepRef.current;

            if (
                activeFootprints.length === 0 ||
                activeFootprints[activeFootprints.length - 1].time !== currentCandleTime
            ) {
                activeFootprints.push({
                    time: currentCandleTime,
                    open: price,
                    close: price,
                    high: price,
                    low: price,
                    pocPrice: price,
                    totalDelta: 0,
                    totalVolume: 0,
                    hasDeltaDivergence: false,
                    isRealCluster: true,
                    tickStep: activeTickStep,
                    ticks: [],
                });
            } else if (!activeFootprints[activeFootprints.length - 1].isRealCluster) {
                const existing = activeFootprints[activeFootprints.length - 1];
                existing.isRealCluster = true;
                existing.ticks = [];
            }

            const currentCandle = activeFootprints[activeFootprints.length - 1];
            currentCandle.close = price;
            if (price > currentCandle.high) currentCandle.high = price;
            if (price < currentCandle.low) currentCandle.low = price;

            const bucketPrice = snapPriceToStep(price, activeTickStep, 'floor');
            let fpTick = currentCandle.ticks.find((t) => t.price === bucketPrice);
            if (!fpTick) {
                fpTick = { price: bucketPrice, bidVolume: 0, askVolume: 0 };
                currentCandle.ticks.push(fpTick);
            }
            if (isBuy) fpTick.askVolume += amount;
            else fpTick.bidVolume += amount;

            hasPendingFootprint = true;
            return currentCandle;
        };

        const fetchOrderFlowData = async () => {
            if (!symbol || !exchange || !interval || !enabled) return;

            setLoading(true);
            setError(null);

            try {
                const upperSym = symbol.toUpperCase();

                // Parallel fetch of modular backend endpoints:
                // 1) True-CVD (Binance taker_buy_volume + per-candle delta + divergence)
                // 2) Real trade-clustered Footprint history (recorded by FootprintRecorder)
                // 3) OHLCV (for VPVR + baseline context)
                const needsKlines = enableVpvrRef.current || includeFootprintRef.current;
                const [cvdRes, fpRes, klinesRes] = await Promise.all([
                    marketDepthService.getOrderflowCVD(upperSym, exchange, interval, 1000).catch(() => null),
                    includeFootprintRef.current
                        ? marketDepthService
                              .getOrderflowFootprint(upperSym, exchange, interval, 120, {
                                  tickStep: tickStepRef.current,
                                  imbalanceRatio: imbalanceRatioRef.current,
                                  stackedCount: stackedCountRef.current,
                              })
                              .catch(() => null)
                        : Promise.resolve(null),
                    needsKlines
                        ? marketDepthService.getOHLCV(upperSym, exchange, interval, 1000).catch(() => [])
                        : Promise.resolve([]),
                ]);

                if (!isMounted) return;

                // ── 1. Institutional True-CVD Series ──
                if (cvdRes && Array.isArray(cvdRes.points) && cvdRes.points.length > 0) {
                    const parsedCvd: CVDDataPoint[] = cvdRes.points.map((p: any) => ({
                        time: Number(p.time),
                        value: Number(p.value),
                        delta: Number(p.delta || 0),
                        buyVolume: Number(p.buyVolume || 0),
                        sellVolume: Number(p.sellVolume || 0),
                        close: Number.isFinite(Number(p.close)) ? Number(p.close) : undefined,
                    }));
                    setCvdData(parsedCvd);
                    setCvdMeta({
                        isTrueDelta: Boolean(cvdRes.is_true_delta),
                        buyPct: Number(cvdRes.summary?.buy_pct ?? 50),
                        sellPct: Number(cvdRes.summary?.sell_pct ?? 50),
                        divergence: cvdRes.summary?.divergence || null,
                    });
                    // Clear pre-history scalar deltas; genuine post-fetch ticks replay cleanly below
                    pendingCvdByBar.clear();
                    cvdHistoryResolved = true;
                } else {
                    setCvdData([]);
                    setCvdMeta(null);
                    cvdHistoryResolved = true;
                }

                // ── 2. VPVR from real OHLCV (using true buy/sell ratio when available) ──
                const rawKlines = Array.isArray(klinesRes) ? klinesRes : [];
                const cvdByTime = new Map<number, { buy: number; sell: number }>();
                if (cvdRes && Array.isArray(cvdRes.points)) {
                    for (let i = 0; i < cvdRes.points.length; i++) {
                        const p = cvdRes.points[i];
                        cvdByTime.set(Number(p.time), {
                            buy: Number(p.buyVolume || 0),
                            sell: Number(p.sellVolume || 0),
                        });
                    }
                }

                if (rawKlines.length > 0 && (enableVpvrRef.current || includeFootprintRef.current)) {
                    const parsedKlines = rawKlines.map((k: any) => ({
                        time: Number(k.time),
                        open: parseFloat(k.open),
                        high: parseFloat(k.high),
                        low: parseFloat(k.low),
                        close: parseFloat(k.close),
                        volume: parseFloat(k.volume || 0),
                    }));

                    if (enableVpvrRef.current) {
                    const minPrice = Math.min(...parsedKlines.map((c) => c.low));
                    const maxPrice = Math.max(...parsedKlines.map((c) => c.high));
                    const step = (maxPrice - minPrice) / 60 || computeAdaptivePriceStep(parsedKlines[parsedKlines.length - 1].close);

                    const priceBuckets = new Map<number, { vol: number; buy: number; sell: number }>();
                    for (let i = 0; i < parsedKlines.length; i++) {
                        const c = parsedKlines[i];
                        if (!Number.isFinite(c.low) || !Number.isFinite(c.high) || c.volume <= 0) continue;
                        const trueSplit = cvdByTime.get(c.time);
                        let buyVol: number;
                        let sellVol: number;
                        if (trueSplit && (trueSplit.buy + trueSplit.sell) > 0) {
                            buyVol = trueSplit.buy;
                            sellVol = trueSplit.sell;
                        } else {
                            const range = c.high - c.low;
                            const buyRatio = range > 0 ? Math.max(0, Math.min(1, (c.close - c.low) / range)) : (c.close >= c.open ? 0.55 : 0.45);
                            buyVol = c.volume * buyRatio;
                            sellVol = c.volume - buyVol;
                        }
                        // Distribute candle volume proportionally across [low, high] buckets (weighted toward body midpoint)
                        const lowIdx = Math.floor(c.low / step);
                        const highIdx = Math.max(lowIdx, Math.floor(c.high / step));
                        const spanCount = Math.min(24, highIdx - lowIdx + 1);
                        const bodyMid = (c.open + c.close) / 2;
                        const rangeHalf = Math.max((c.high - c.low) * 0.5, step);
                        let wSum = 0;
                        const bucketWeights: Array<{ bp: number; w: number }> = [];
                        for (let b = 0; b < spanCount; b++) {
                            const idx = lowIdx + Math.round((b * (highIdx - lowIdx)) / Math.max(1, spanCount - 1));
                            const bp = idx * step;
                            const dist = Math.abs(bp + step * 0.5 - bodyMid) / rangeHalf;
                            const w = Math.exp(-dist * dist * 0.9);
                            bucketWeights.push({ bp, w });
                            wSum += w;
                        }
                        for (let b = 0; b < bucketWeights.length; b++) {
                            const { bp, w } = bucketWeights[b];
                            const share = wSum > 0 ? w / wSum : 1 / bucketWeights.length;
                            const existing = priceBuckets.get(bp) || { vol: 0, buy: 0, sell: 0 };
                            priceBuckets.set(bp, {
                                vol: existing.vol + c.volume * share,
                                buy: existing.buy + buyVol * share,
                                sell: existing.sell + sellVol * share,
                            });
                        }
                    }

                    const vpvr: VPVRData[] = Array.from(priceBuckets.entries()).map(([price, data]) => ({
                        price,
                        volume: data.vol,
                        buyVolume: data.buy,
                        sellVolume: data.sell,
                    }));
                    setVpvrData(vpvr);
                    } else {
                        setVpvrData([]);
                    }

                    if (!includeFootprintRef.current) {
                        activeFootprintsRef.current = [];
                        if (preResolveBuffer.length > 0) {
                            for (let i = 0; i < preResolveBuffer.length; i++) {
                                const buffered = preResolveBuffer[i];
                                if ((buffered.timestamp || 0) >= fetchStartedAtMs) {
                                    applyLiveTickToState(buffered);
                                }
                            }
                            preResolveBuffer.length = 0;
                        }
                        if (pendingCvdByBar.size > 0) {
                            scheduleOrderFlowFlush();
                        }
                    } else {
                    // ── 3. Real Recorded Footprint Clusters + True-Delta Historical Context ──
                    const realFpMap = new Map<number, FootprintCandleData>();
                    if (fpRes && Array.isArray(fpRes.candles)) {
                        if (Number(fpRes.tick_step) > 0) {
                            activeTickStepRef.current = Number(fpRes.tick_step);
                        }
                        for (let i = 0; i < fpRes.candles.length; i++) {
                            const rc = fpRes.candles[i];
                            if (rc && Number.isFinite(Number(rc.time)) && Array.isArray(rc.ticks) && rc.ticks.length > 0) {
                                realFpMap.set(Number(rc.time), {
                                    time: Number(rc.time),
                                    open: Number(rc.open),
                                    high: Number(rc.high),
                                    low: Number(rc.low),
                                    close: Number(rc.close),
                                    pocPrice: Number(rc.pocPrice),
                                    totalDelta: Number(rc.totalDelta),
                                    totalVolume: Number(rc.totalVolume),
                                    hasDeltaDivergence: Boolean(rc.hasDeltaDivergence),
                                    divergenceType: rc.divergenceType || undefined,
                                    isRealCluster: true,
                                    tickStep: Number(rc.tickStep || activeTickStepRef.current || 0),
                                    ticks: rc.ticks.map((t: any) => ({
                                        price: Number(t.price),
                                        bidVolume: Number(t.bidVolume || 0),
                                        askVolume: Number(t.askVolume || 0),
                                        isImbalance: Boolean(t.isImbalance),
                                        imbalanceType: t.imbalanceType || undefined,
                                        isAskImbalance: Boolean(t.isAskImbalance || (t.isImbalance && t.imbalanceType === 'ask')),
                                        isBidImbalance: Boolean(t.isBidImbalance || (t.isImbalance && t.imbalanceType === 'bid')),
                                        isStackedImbalance: Boolean(t.isStackedImbalance),
                                        isUnfinishedAuction: Boolean(t.isUnfinishedAuction),
                                        isAbsorption: Boolean(t.isAbsorption),
                                    })),
                                });
                            }
                        }
                    }

                    const lastClose = parsedKlines[parsedKlines.length - 1].close;
                    if (!activeTickStepRef.current || activeTickStepRef.current <= 0) {
                        activeTickStepRef.current = computeAdaptivePriceStep(lastClose, 0.0004);
                    }
                    const activeTickStep = activeTickStepRef.current;

                    // Use REAL trade clusters wherever recorded; for older unrecorded bars, build clean
                    // body-weighted profile using TRUE taker buy/sell volumes (no fake equal-split bars).
                    const mergedFootprints: FootprintCandleData[] = [];
                    const recentKlines = parsedKlines.slice(-150);

                    for (let i = 0; i < recentKlines.length; i++) {
                        const c = recentKlines[i];
                        const realCluster = realFpMap.get(c.time);
                        if (realCluster) {
                            mergedFootprints.push(realCluster);
                            continue;
                        }

                        const trueSplit = cvdByTime.get(c.time);
                        const range = Math.max(c.high - c.low, activeTickStep);
                        let buyVol: number;
                        let sellVol: number;
                        if (trueSplit && (trueSplit.buy + trueSplit.sell) > 0) {
                            buyVol = trueSplit.buy;
                            sellVol = trueSplit.sell;
                        } else {
                            const buyRatio = Math.max(0.05, Math.min(0.95, (c.close - c.low) / range));
                            buyVol = c.volume * buyRatio;
                            sellVol = c.volume - buyVol;
                        }

                        // Bell-curve concentration around candle body midpoint (more realistic than flat split)
                        const rowsCount = Math.min(10, Math.max(3, Math.round(range / activeTickStep)));
                        const rowStep = range / rowsCount;
                        const bodyMid = (c.open + c.close) / 2;
                        const rawWeights: { price: number; w: number; bias: number }[] = [];
                        let weightSum = 0;
                        const seenPx = new Set<number>();

                        for (let r = 0; r < rowsCount; r++) {
                            const rawP = c.low + (r + 0.5) * rowStep;
                            const snapped = snapPriceToStep(rawP, activeTickStep, 'floor');
                            if (seenPx.has(snapped)) continue;
                            seenPx.add(snapped);
                            const dist = Math.abs(rawP - bodyMid) / (range * 0.5 + 1e-9);
                            const w = Math.exp(-dist * dist * 1.4);
                            // Higher prices skew slightly toward asks, lower prices toward bids
                            const posNorm = (rawP - c.low) / (range + 1e-9);
                            rawWeights.push({ price: snapped, w, bias: posNorm });
                            weightSum += w;
                        }

                        const ticks: FootprintDataTick[] = rawWeights.map(({ price, w, bias }) => {
                            const share = weightSum > 0 ? w / weightSum : 1 / Math.max(1, rawWeights.length);
                            const askFactor = 0.7 + bias * 0.6;
                            const bidFactor = 1.3 - bias * 0.6;
                            return {
                                price,
                                bidVolume: sellVol * share * bidFactor,
                                askVolume: buyVol * share * askFactor,
                            };
                        });

                        const enriched = enrichFootprintCandleClient(
                            {
                                time: c.time,
                                open: c.open,
                                high: c.high,
                                low: c.low,
                                close: c.close,
                                isRealCluster: false,
                                tickStep: activeTickStep,
                                ticks,
                            },
                            {
                                imbalanceRatio: imbalanceRatioRef.current,
                                stackedCount: stackedCountRef.current,
                            }
                        );
                        mergedFootprints.push(enriched);
                    }

                    activeFootprintsRef.current = mergedFootprints;
                    // Replay any live trades that arrived after fetchStartedAtMs while REST was in flight
                    if (preResolveBuffer.length > 0) {
                        const dirtyBars = new Set<FootprintCandleData>();
                        for (let i = 0; i < preResolveBuffer.length; i++) {
                            const buffered = preResolveBuffer[i];
                            if ((buffered.timestamp || 0) >= fetchStartedAtMs) {
                                const touched = applyLiveTickToState(buffered);
                                if (touched) dirtyBars.add(touched);
                            }
                        }
                        dirtyBars.forEach((bar) =>
                            enrichFootprintCandleClient(bar, {
                                imbalanceRatio: imbalanceRatioRef.current,
                                stackedCount: stackedCountRef.current,
                            })
                        );
                        preResolveBuffer.length = 0;
                    }
                    setFootprintData(cloneFootprintsForState(activeFootprintsRef.current));
                    if (pendingCvdByBar.size > 0) {
                        scheduleOrderFlowFlush();
                    }
                    }
                } else {
                    setVpvrData([]);
                    activeFootprintsRef.current = [];
                    if (preResolveBuffer.length > 0) {
                        const dirtyBars = new Set<FootprintCandleData>();
                        for (let i = 0; i < preResolveBuffer.length; i++) {
                            const touched = applyLiveTickToState(preResolveBuffer[i]);
                            if (touched) dirtyBars.add(touched);
                        }
                        dirtyBars.forEach((bar) =>
                            enrichFootprintCandleClient(bar, {
                                imbalanceRatio: imbalanceRatioRef.current,
                                stackedCount: stackedCountRef.current,
                            })
                        );
                        preResolveBuffer.length = 0;
                    }
                    if (includeFootprintRef.current) {
                        setFootprintData(cloneFootprintsForState(activeFootprintsRef.current));
                    }
                    if (pendingCvdByBar.size > 0) {
                        scheduleOrderFlowFlush();
                    }
                }
            } catch (err) {
                console.error('Failed to fetch order flow data:', err);
                if (isMounted) setError('Failed to load order flow data.');
            } finally {
                cvdHistoryResolved = true;
                if (isMounted) setLoading(false);
            }
        };

        fetchOrderFlowData();

        const backfillMissedTrades = async () => {
            if (!isMounted || !cvdHistoryResolved || backfillInFlight) return;
            if (!symbol || !exchange || exchange.toLowerCase() === 'oanda') return;
            const sinceMs = lastAppliedTradeTsMs || hiddenAtMs;
            if (!sinceMs || Date.now() - sinceMs < 2500) return;

            backfillInFlight = true;
            try {
                const res = await marketDepthService.getOrderflowRecentTrades(
                    symbol.toUpperCase(),
                    exchange,
                    sinceMs,
                    1000
                );
                if (!isMounted || !res || !Array.isArray(res.trades) || res.trades.length === 0) return;

                const dirtyBars = new Set<FootprintCandleData>();
                for (let i = 0; i < res.trades.length; i++) {
                    const tr = res.trades[i];
                    const touched = applyLiveTickToState({
                        id: tr.id ? String(tr.id) : undefined,
                        price: Number(tr.price),
                        quantity: Number(tr.quantity ?? tr.volume ?? 0),
                        volume: Number(tr.volume ?? tr.quantity ?? 0),
                        side: tr.side === 'sell' ? 'sell' : 'buy',
                        isBuyerMaker: Boolean(tr.isBuyerMaker),
                        timestamp: Number(tr.timestamp || 0),
                    });
                    if (touched) dirtyBars.add(touched);
                }
                dirtyBars.forEach((bar) =>
                    enrichFootprintCandleClient(bar, {
                        imbalanceRatio: imbalanceRatioRef.current,
                        stackedCount: stackedCountRef.current,
                    })
                );
                if (isMounted && (pendingCvdByBar.size > 0 || hasPendingFootprint)) {
                    flushOrderFlow();
                }
            } catch (bfErr) {
                console.debug('Order flow gap backfill skipped:', bfErr);
            } finally {
                backfillInFlight = false;
            }
        };

        const handleVisibilityChange = () => {
            if (typeof document === 'undefined') return;
            if (document.hidden) {
                hiddenAtMs = Date.now();
                return;
            }
            if (!isMounted) return;
            const hiddenDurationMs = hiddenAtMs > 0 ? Date.now() - hiddenAtMs : 0;
            hiddenAtMs = 0;
            if (pendingCvdByBar.size > 0 || hasPendingFootprint) {
                flushOrderFlow();
            }
            // Smart Android/Mobile wake-up recovery (Galaxy A34 / Redmi Pad 2 Pro):
            // - Short sleep (2.5s..3m): lightweight lossless @aggTrade gap replay
            // - Long sleep (>= 3m): full server re-hydrate (saves mobile CPU & avoids 1000-trade cap gaps)
            if (hiddenDurationMs >= 180000) {
                void fetchOrderFlowData();
            } else if (hiddenDurationMs >= 2500) {
                void backfillMissedTrades();
            }
        };

        const handleOnline = () => {
            if (isMounted) {
                void backfillMissedTrades();
            }
        };

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnline);
        }

        let unsubscribeLiveBatch: (() => void) | null = null;
        if (symbol && exchange) {
            unsubscribeLiveBatch = subscribeLiveTradeBatch(symbol, exchange, (ticks) => {
                try {
                    if (!cvdHistoryResolved) {
                        for (let i = 0; i < ticks.length && preResolveBuffer.length < 1000; i++) {
                            preResolveBuffer.push(ticks[i]);
                        }
                        return;
                    }
                    const dirtyBars = new Set<FootprintCandleData>();
                    for (let i = 0; i < ticks.length; i++) {
                        const touched = applyLiveTickToState(ticks[i]);
                        if (touched) dirtyBars.add(touched);
                    }
                    // Enrich once per dirty candle per batch instead of per individual trade
                    dirtyBars.forEach((bar) =>
                    enrichFootprintCandleClient(bar, {
                        imbalanceRatio: imbalanceRatioRef.current,
                        stackedCount: stackedCountRef.current,
                    })
                );
                    if (isMounted && (pendingCvdByBar.size > 0 || hasPendingFootprint)) {
                        scheduleOrderFlowFlush();
                    }
                } catch (e) {
                    console.error('Order flow live trade batch error', e);
                }
            });
        }

        return () => {
            isMounted = false;
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', handleOnline);
            }
            if (orderFlowThrottleTimer) {
                clearTimeout(orderFlowThrottleTimer);
                orderFlowThrottleTimer = null;
            }
            if (unsubscribeLiveBatch) {
                unsubscribeLiveBatch();
                unsubscribeLiveBatch = null;
            }
        };
    }, [symbol, exchange, interval, enabled, enableVpvr]);

    // When Footprint is toggled ON OR user adjusts Tick Grouping / Imbalance / Stacked Count,
    // hydrate server real clusters cleanly WITHOUT wiping CVD or VPVR.
    useEffect(() => {
        if (!enabled || !includeFootprint || !symbol || !exchange || !interval) return;
        let active = true;
        activeTickStepRef.current = tickStep > 0 ? tickStep : 0;

        // Immediately preview re-enriched/re-clustered bars client-side without overwriting finer stored ticks
        if (activeFootprintsRef.current.length > 0) {
            const preview = activeFootprintsRef.current.slice(-200).map((bar) =>
                reclusterFootprintCandle(bar, tickStep > 0 ? tickStep : (bar.tickStep || 0), {
                    imbalanceRatio,
                    stackedCount,
                })
            );
            setFootprintData(
                preview.map((c) => ({
                    ...c,
                    ticks: c.ticks.map((t) => ({ ...t })),
                }))
            );
        }

        marketDepthService
            .getOrderflowFootprint(symbol.toUpperCase(), exchange, interval, 120, {
                tickStep,
                imbalanceRatio,
                stackedCount,
            })
            .then((fpRes) => {
                if (!active || !fpRes || !Array.isArray(fpRes.candles) || fpRes.candles.length === 0) return;
                const realMap = new Map<number, FootprintCandleData>();
                const step = Number(fpRes.tick_step || 0);
                for (let i = 0; i < fpRes.candles.length; i++) {
                    const rc = fpRes.candles[i];
                    if (!rc || !Number.isFinite(Number(rc.time)) || !Array.isArray(rc.ticks) || rc.ticks.length === 0) continue;
                    const totD = Number(rc.totalDelta || 0);
                    realMap.set(Number(rc.time), {
                        time: Number(rc.time),
                        open: Number(rc.open),
                        high: Number(rc.high),
                        low: Number(rc.low),
                        close: Number(rc.close),
                        pocPrice: Number(rc.pocPrice),
                        totalDelta: totD,
                        maxDelta: rc.maxDelta !== undefined ? Number(rc.maxDelta) : totD,
                        minDelta: rc.minDelta !== undefined ? Number(rc.minDelta) : totD,
                        totalVolume: Number(rc.totalVolume),
                        hasDeltaDivergence: Boolean(rc.hasDeltaDivergence),
                        divergenceType: rc.divergenceType || undefined,
                        isRealCluster: true,
                        tickStep: Number(rc.tickStep || step || 0),
                        ticks: rc.ticks.map((t: any) => ({
                            price: Number(t.price),
                            bidVolume: Number(t.bidVolume || 0),
                            askVolume: Number(t.askVolume || 0),
                            isImbalance: Boolean(t.isImbalance),
                            imbalanceType: t.imbalanceType || undefined,
                            isAskImbalance: Boolean(t.isAskImbalance || (t.isImbalance && t.imbalanceType === 'ask')),
                            isBidImbalance: Boolean(t.isBidImbalance || (t.isImbalance && t.imbalanceType === 'bid')),
                            isStackedImbalance: Boolean(t.isStackedImbalance),
                            isUnfinishedAuction: Boolean(t.isUnfinishedAuction),
                            isAbsorption: Boolean(t.isAbsorption),
                        })),
                    });
                }
                if (realMap.size === 0) return;
                if (step > 0 && (tickStep > 0 || activeTickStepRef.current <= 0)) {
                    activeTickStepRef.current = step;
                }
                // Merge directly into live activeFootprintsRef so subsequent live trade flushes NEVER overwrite hydrated clusters
                const curBars = activeFootprintsRef.current;
                let mergedBars: FootprintCandleData[];
                if (curBars.length === 0) {
                    mergedBars = Array.from(realMap.values()).sort((a, b) => a.time - b.time);
                } else {
                    const latestTime = curBars[curBars.length - 1].time;
                    mergedBars = curBars.map((bar) => {
                        if (bar.time === latestTime && bar.isRealCluster) {
                            return reclusterFootprintCandle(bar, tickStep > 0 ? tickStep : (step || bar.tickStep || 0), {
                                imbalanceRatio,
                                stackedCount,
                            });
                        }
                        return (
                            realMap.get(bar.time) ||
                            reclusterFootprintCandle(bar, tickStep > 0 ? tickStep : (step || bar.tickStep || 0), {
                                imbalanceRatio,
                                stackedCount,
                            })
                        );
                    });
                }
                activeFootprintsRef.current = mergedBars;
                setFootprintData(
                    mergedBars.slice(-200).map((c) => ({
                        ...c,
                        ticks: c.ticks.map((t) => ({ ...t })),
                    }))
                );
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [enabled, includeFootprint, symbol, exchange, interval, tickStep, imbalanceRatio, stackedCount]);

    return { vpvrData, cvdData, cvdMeta, footprintData, loading, error };
};
