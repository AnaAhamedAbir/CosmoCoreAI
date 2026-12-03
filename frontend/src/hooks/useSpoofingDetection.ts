import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import {
    acquireMarketStream,
    MarketDepthData,
    subscribeLiveTradeBatch,
    TradeTickEvent,
} from '@/services/liveMarketHub';
import { alignCandleBucketSec } from '@/utils/candleTime';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { SpoofViewMode } from './useAdvancedMetricsSettings';

export interface SpoofingRow {
    price: number;
    size: number;
    notional_usd?: number;
    side: 'buy' | 'sell' | string;
    status?: 'pulled' | 'active_suspect' | string;
    pattern?: 'single_wall' | 'pulled_wall' | 'layering' | 'layering_pulled' | string;
    layer_count?: number;
    confidence?: number;
    lifetime_sec?: number;
    executed_ratio?: number;
    ratio_to_median?: number;
    price_reaction_bps?: number;
    timestamp?: number;
    candle_time?: number;
}

export interface SpoofingMeta {
    symbol: string;
    exchange: string;
    source: string;
    supported: boolean;
    reason: string | null;
    levels_scanned: number;
    active_suspect_count: number;
    pulled_count: number;
    layering_count?: number;
    bid_pulled_usd?: number;
    ask_pulled_usd?: number;
    net_spoof_bias?: 'bullish_trap' | 'bearish_trap' | 'neutral' | string;
    min_notional_usd: number;
    max_lifetime_sec?: number;
    mid_price: number;
    timestamp: number;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
}

export interface UseSpoofingDetectionOptions {
    minNotionalUsd?: number;
    maxLifetimeSec?: number;
    viewMode?: SpoofViewMode;
    detectLayering?: boolean;
    proUnlocked?: boolean;
}

interface TrackedWall {
    side: 'buy' | 'sell';
    price: number;
    firstSeenMs: number;
    lastSeenMs: number;
    peakSize: number;
    peakUsd: number;
    currentSize: number;
    currentUsd: number;
    ratio: number;
    midAtPeak: number;
    pattern: 'single_wall' | 'layering';
    layerCount: number;
}

interface RecentTradeSample {
    price: number;
    qty: number;
    tsMs: number;
}

const medianPositive = (vals: number[]): number => {
    if (!vals.length) return 0;
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const useSpoofingDetection = (
    symbol: string,
    exchange: string,
    interval: string,
    enabled: boolean,
    options?: UseSpoofingDetectionOptions
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const effMinNotional = proUnlocked ? Math.max(0, Number(options?.minNotionalUsd || 0)) : 0;
    const effMaxLifetimeSec = proUnlocked ? Math.max(1, Math.min(60, Number(options?.maxLifetimeSec || 8))) : 8;
    const effViewMode: SpoofViewMode =
        proUnlocked && (options?.viewMode === 'pulled' || options?.viewMode === 'active')
            ? options.viewMode
            : 'all';
    const effDetectLayering = proUnlocked ? options?.detectLayering !== false : false;
    const effMaxRows = proUnlocked ? 35 : 8;

    const [spoofingData, setSpoofingData] = useState<SpoofingRow[]>([]);
    const [spoofingMeta, setSpoofingMeta] = useState<SpoofingMeta | null>(null);
    const [spoofingLoading, setSpoofingLoading] = useState<boolean>(false);
    const [spoofingError, setSpoofingError] = useState<string | null>(null);

    const activeWallsRef = useRef<Map<string, TrackedWall>>(new Map());
    const pulledEventsRef = useRef<SpoofingRow[]>([]);
    const backendSeedRef = useRef<SpoofingRow[]>([]);
    const recentTradesRef = useRef<RecentTradeSample[]>([]);
    const backendMetaRef = useRef<SpoofingMeta | null>(null);
    const lastEmitAtRef = useRef<number>(0);
    const hasLiveWsBookRef = useRef<boolean>(false);
    const prevBookSpanRef = useRef<{ bestBid: number; bestAsk: number; minBid: number; maxAsk: number }>({
        bestBid: 0,
        bestAsk: 0,
        minBid: 0,
        maxAsk: Infinity,
    });

    useEffect(() => {
        activeWallsRef.current.clear();
        pulledEventsRef.current = [];
        backendSeedRef.current = [];
        recentTradesRef.current = [];
        backendMetaRef.current = null;
        hasLiveWsBookRef.current = false;
        lastEmitAtRef.current = 0;
        prevBookSpanRef.current = { bestBid: 0, bestAsk: 0, minBid: 0, maxAsk: Infinity };

        if (!enabled || !symbol || !exchange) {
            setSpoofingData([]);
            setSpoofingMeta(null);
            setSpoofingLoading(false);
            setSpoofingError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();
        const normEx = String(exchange || '').trim().toLowerCase();
        const isUnsupportedEx = normEx === 'oanda' || normEx === 'cme';
        const tf = interval || '5m';

        setSpoofingData([]);
        setSpoofingMeta(null);
        setSpoofingError(null);
        setSpoofingLoading(!isUnsupportedEx);

        const fetchBackendSnapshot = async (isInitial: boolean) => {
            try {
                const res = await api.get('/advanced-metrics/spoofing', {
                    params: {
                        symbol,
                        exchange,
                        min_notional_usd: effMinNotional,
                        max_lifetime_sec: effMaxLifetimeSec,
                        detect_layering: effDetectLayering,
                        mode: effViewMode,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;
                if (res.data?.status === 'success') {
                    const rawRows: SpoofingRow[] = Array.isArray(res.data.data) ? res.data.data : [];
                    const rows = rawRows.map((r) => ({
                        ...r,
                        candle_time:
                            r.candle_time ||
                            (r.timestamp ? alignCandleBucketSec(Number(r.timestamp) / 1000, tf) : undefined),
                    }));
                    const meta: SpoofingMeta | null = res.data.meta || null;
                    backendMetaRef.current = meta;
                    backendSeedRef.current = rows;

                    const backendPulled = rows.filter((r) => r.status === 'pulled');
                    if (backendPulled.length > 0) {
                        const nowSeedMs = Date.now();
                        const existing = pulledEventsRef.current;
                        for (let i = 0; i < backendPulled.length; i++) {
                            const bp = backendPulled[i];
                            const dup = existing.some(
                                (e) =>
                                    e.side === bp.side &&
                                    Math.abs(e.price - bp.price) <= bp.price * 0.0002 &&
                                    Math.abs(Number(e.timestamp || 0) - Number(bp.timestamp || 0)) < 5000
                            );
                            if (!dup && nowSeedMs - Number(bp.timestamp || 0) <= 180_000) {
                                existing.push(bp);
                            }
                        }
                        pulledEventsRef.current = existing
                            .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
                            .slice(0, 25);
                    }

                    if (!hasLiveWsBookRef.current || (meta && meta.supported === false)) {
                        setSpoofingData(rows.slice(0, effMaxRows));
                        setSpoofingMeta(meta);
                    }
                    setSpoofingError(null);
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                if (isInitial && !hasLiveWsBookRef.current) {
                    setSpoofingError(err?.response?.data?.detail || 'Failed to fetch L2 spoofing snapshot');
                }
            } finally {
                if (isMounted && isInitial) {
                    setSpoofingLoading(false);
                }
            }
        };

        fetchBackendSnapshot(true);

        if (isUnsupportedEx) {
            return () => {
                isMounted = false;
                controller.abort();
            };
        }

        const unsubTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks: TradeTickEvent[]) => {
            if (!isMounted || !ticks.length) return;
            const nowMs = Date.now();
            const buf = recentTradesRef.current;
            for (let i = 0; i < ticks.length; i++) {
                const t = ticks[i];
                const px = Number(t.price || 0);
                const qty = Number(t.quantity ?? t.volume ?? 0);
                const tsMs = Number(t.timestamp || nowMs);
                if (px > 0 && qty > 0) {
                    buf.push({ price: px, qty, tsMs: tsMs > 1e11 ? tsMs : tsMs * 1000 });
                }
            }
            const cutoff = nowMs - 45_000;
            if (buf.length > 300) {
                recentTradesRef.current = buf.filter((x) => x.tsMs >= cutoff).slice(-600);
            }
        });

        const emitThrottleMs = isThermalGuardActive() ? 450 : 250;
        const releaseStream = acquireMarketStream(symbol, exchange, (depth: MarketDepthData) => {
            if (!isMounted) return;
            const bids = depth.bids || [];
            const asks = depth.asks || [];
            if (!bids.length || !asks.length) return;

            const nowMs = Date.now();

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

            hasLiveWsBookRef.current = true;

            let bestBid = 0;
            let minBid = Infinity;
            for (let i = 0; i < validBids.length; i++) {
                const px = validBids[i][0];
                if (px > bestBid) bestBid = px;
                if (px < minBid) minBid = px;
            }
            let bestAsk = Infinity;
            let maxAsk = 0;
            for (let i = 0; i < validAsks.length; i++) {
                const px = validAsks[i][0];
                if (px < bestAsk) bestAsk = px;
                if (px > maxAsk) maxAsk = px;
            }
            const midPrice = (bestBid + bestAsk) / 2;
            if (!Number.isFinite(midPrice) || midPrice <= 0) return;

            const bidNotionals = validBids.map(([px, sz]) => px * sz);
            const askNotionals = validAsks.map(([px, sz]) => px * sz);
            const medBidUsd = Math.max(1, medianPositive(bidNotionals));
            const medAskUsd = Math.max(1, medianPositive(askNotionals));
            const globalMedUsd = Math.max(1, medianPositive([...bidNotionals, ...askNotionals]));
            const minUsdFloor = effMinNotional > 0 ? effMinNotional : Math.max(15_000, globalMedUsd * 8.0);

            type LevelInfo = { side: 'buy' | 'sell'; price: number; size: number; usd: number; ratio: number };
            const currentLevels = new Map<string, LevelInfo>();
            const bidLevelArr: LevelInfo[] = [];
            const askLevelArr: LevelInfo[] = [];

            for (let i = 0; i < validBids.length; i++) {
                const [px, sz] = validBids[i];
                const usd = px * sz;
                const info: LevelInfo = { side: 'buy', price: px, size: sz, usd, ratio: usd / medBidUsd };
                currentLevels.set(`buy:${px}`, info);
                bidLevelArr.push(info);
            }
            for (let i = 0; i < validAsks.length; i++) {
                const [px, sz] = validAsks[i];
                const usd = px * sz;
                const info: LevelInfo = { side: 'sell', price: px, size: sz, usd, ratio: usd / medAskUsd };
                currentLevels.set(`sell:${px}`, info);
                askLevelArr.push(info);
            }

            const activeMap = activeWallsRef.current;
            currentLevels.forEach((lvl, key) => {
                const distPct = Math.abs(lvl.price - midPrice) / midPrice;
                if (distPct <= 0.05 && lvl.usd >= minUsdFloor && lvl.ratio >= 6.0) {
                    const existing = activeMap.get(key);
                    if (existing) {
                        existing.lastSeenMs = nowMs;
                        existing.currentSize = lvl.size;
                        existing.currentUsd = lvl.usd;
                        existing.ratio = Math.max(existing.ratio, lvl.ratio);
                        if (lvl.usd > existing.peakUsd) {
                            existing.peakUsd = lvl.usd;
                            existing.peakSize = lvl.size;
                            existing.midAtPeak = midPrice;
                        }
                    } else {
                        activeMap.set(key, {
                            side: lvl.side,
                            price: lvl.price,
                            firstSeenMs: nowMs,
                            lastSeenMs: nowMs,
                            peakSize: lvl.size,
                            peakUsd: lvl.usd,
                            currentSize: lvl.size,
                            currentUsd: lvl.usd,
                            ratio: lvl.ratio,
                            midAtPeak: midPrice,
                            pattern: 'single_wall',
                            layerCount: 1,
                        });
                    }
                }
            });

            // Staircase Layering Detection (Pro feature): 3+ elevated levels within 0.35% band
            let layeringCount = 0;
            if (effDetectLayering) {
                const scanLayerSide = (sortedLvls: LevelInfo[], sideName: 'buy' | 'sell') => {
                    const elevated = sortedLvls.filter(
                        (lv) => Math.abs(lv.price - midPrice) / midPrice <= 0.04 && lv.ratio >= 3.2
                    );
                    if (elevated.length < 3) return;
                    let cluster: LevelInfo[] = [];
                    const commitCluster = () => {
                        if (cluster.length < 3) return;
                        const totalUsd = cluster.reduce((s, c) => s + c.usd, 0);
                        if (totalUsd < minUsdFloor * 1.4) return;
                        layeringCount += 1;
                        let anchor = cluster[0];
                        for (let k = 1; k < cluster.length; k++) {
                            if (cluster[k].usd > anchor.usd) anchor = cluster[k];
                        }
                        const lKey = `${sideName}:${anchor.price}`;
                        if (!activeMap.has(lKey)) {
                            const totalSize = cluster.reduce((s, c) => s + c.size, 0);
                            const maxRatio = Math.max(...cluster.map((c) => c.ratio));
                            activeMap.set(lKey, {
                                side: sideName,
                                price: anchor.price,
                                firstSeenMs: nowMs,
                                lastSeenMs: nowMs,
                                peakSize: totalSize,
                                peakUsd: totalUsd,
                                currentSize: totalSize,
                                currentUsd: totalUsd,
                                ratio: maxRatio,
                                midAtPeak: midPrice,
                                pattern: 'layering',
                                layerCount: cluster.length,
                            });
                        }
                    };
                    for (let i = 0; i < elevated.length; i++) {
                        const lv = elevated[i];
                        if (!cluster.length || Math.abs(lv.price - cluster[0].price) / midPrice <= 0.0035) {
                            cluster.push(lv);
                        } else {
                            commitCluster();
                            cluster = [lv];
                        }
                    }
                    commitCluster();
                };

                scanLayerSide(
                    [...bidLevelArr].sort((a, b) => b.price - a.price),
                    'buy'
                );
                scanLayerSide(
                    [...askLevelArr].sort((a, b) => a.price - b.price),
                    'sell'
                );
            }

            // Check walls that vanished or dropped >= 75% within book scope
            const trades = recentTradesRef.current;
            const prevSpan = prevBookSpanRef.current;
            activeMap.forEach((tracked, key) => {
                const distPct = Math.abs(tracked.price - midPrice) / midPrice;
                if (distPct > 0.06) {
                    activeMap.delete(key);
                    return;
                }
                const bidScrolledOff =
                    tracked.side === 'buy' &&
                    validBids.length >= 20 &&
                    tracked.price < minBid &&
                    prevSpan.minBid > 0 &&
                    tracked.price <= prevSpan.minBid * 1.0005 &&
                    bestBid > prevSpan.bestBid;
                const askScrolledOff =
                    tracked.side === 'sell' &&
                    validAsks.length >= 20 &&
                    tracked.price > maxAsk &&
                    Number.isFinite(prevSpan.maxAsk) &&
                    tracked.price >= prevSpan.maxAsk * 0.9995 &&
                    bestAsk < prevSpan.bestAsk;
                if (bidScrolledOff || askScrolledOff) {
                    activeMap.delete(key);
                    return;
                }

                const cur = currentLevels.get(key);
                const curUsd = cur ? cur.usd : 0;
                if (curUsd < tracked.peakUsd * 0.25) {
                    activeMap.delete(key);
                    const elapsedSec = Math.max(0.1, (nowMs - tracked.firstSeenMs) / 1000);
                    const tolPx = tracked.price * 0.0008;
                    let executedVol = 0;
                    for (let i = 0; i < trades.length; i++) {
                        const tr = trades[i];
                        if (
                            Math.abs(tr.price - tracked.price) <= tolPx &&
                            tr.tsMs >= tracked.firstSeenMs - 1500 &&
                            tr.tsMs <= nowMs + 500
                        ) {
                            executedVol += tr.qty;
                        }
                    }
                    const execRatio = Math.min(1, executedVol / Math.max(tracked.peakSize, 1e-9));
                    if (execRatio < 0.35 && elapsedSec <= Math.max(effMaxLifetimeSec * 3.0, 20.0)) {
                        const speedScore = Math.max(0, 40 * (1 - Math.min(elapsedSec, 15) / 15));
                        const sizeScore = Math.min(35, (tracked.ratio / 15) * 35);
                        const cancelScore = (1 - execRatio) * 25;
                        const confidence = Math.round(Math.min(99, Math.max(35, speedScore + sizeScore + cancelScore)));
                        const reactionBps =
                            tracked.midAtPeak > 0
                                ? Number((((midPrice - tracked.midAtPeak) / tracked.midAtPeak) * 10_000).toFixed(1))
                                : 0;

                        pulledEventsRef.current.unshift({
                            price: tracked.price,
                            size: tracked.peakSize,
                            notional_usd: Math.round(tracked.peakUsd),
                            side: tracked.side,
                            status: 'pulled',
                            pattern: tracked.pattern === 'layering' ? 'layering_pulled' : 'pulled_wall',
                            layer_count: tracked.layerCount,
                            confidence,
                            lifetime_sec: Number(elapsedSec.toFixed(2)),
                            executed_ratio: Number(execRatio.toFixed(3)),
                            ratio_to_median: Number(tracked.ratio.toFixed(2)),
                            price_reaction_bps: reactionBps,
                            timestamp: nowMs,
                            candle_time: alignCandleBucketSec(nowMs / 1000, tf),
                        });
                    }
                }
            });

            prevBookSpanRef.current = { bestBid, bestAsk, minBid, maxAsk };

            if (nowMs - lastEmitAtRef.current < emitThrottleMs) return;
            lastEmitAtRef.current = nowMs;

            pulledEventsRef.current = pulledEventsRef.current
                .filter((ev) => nowMs - Number(ev.timestamp || 0) <= 180_000)
                .slice(0, 25);

            const bidPulledUsd = pulledEventsRef.current
                .filter((e) => e.side === 'buy')
                .reduce((s, e) => s + Number(e.notional_usd || 0), 0);
            const askPulledUsd = pulledEventsRef.current
                .filter((e) => e.side === 'sell')
                .reduce((s, e) => s + Number(e.notional_usd || 0), 0);

            let netSpoofBias: 'bullish_trap' | 'bearish_trap' | 'neutral' = 'neutral';
            if (askPulledUsd > bidPulledUsd * 1.4 && askPulledUsd >= minUsdFloor) {
                netSpoofBias = 'bearish_trap';
            } else if (bidPulledUsd > askPulledUsd * 1.4 && bidPulledUsd >= minUsdFloor) {
                netSpoofBias = 'bullish_trap';
            }

            const activeSuspects: SpoofingRow[] = [];
            activeMap.forEach((tracked) => {
                const distPct = Math.abs(tracked.price - midPrice) / midPrice;
                if (distPct <= 0.03) {
                    const lifeSec = Math.max(0, (nowMs - tracked.firstSeenMs) / 1000);
                    const conf = Math.round(
                        Math.min(
                            85,
                            30 + minScore(35, (tracked.ratio / 15) * 35) + (lifeSec < effMaxLifetimeSec ? 15 : 5)
                        )
                    );
                    activeSuspects.push({
                        price: tracked.price,
                        size: tracked.currentSize,
                        notional_usd: Math.round(tracked.currentUsd),
                        side: tracked.side,
                        status: 'active_suspect',
                        pattern: tracked.pattern,
                        layer_count: tracked.layerCount,
                        confidence: conf,
                        lifetime_sec: Number(lifeSec.toFixed(2)),
                        executed_ratio: 0,
                        ratio_to_median: Number(tracked.ratio.toFixed(2)),
                        price_reaction_bps: 0,
                        timestamp: nowMs,
                        candle_time: alignCandleBucketSec(nowMs / 1000, tf),
                    });
                }
            });
            activeSuspects.sort((a, b) => (b.notional_usd || 0) - (a.notional_usd || 0));

            const outRows: SpoofingRow[] = [];
            if (effViewMode === 'all' || effViewMode === 'pulled') {
                outRows.push(...pulledEventsRef.current);
            }
            if (effViewMode === 'all' || effViewMode === 'active') {
                outRows.push(...activeSuspects.slice(0, 15));
            }

            setSpoofingData(outRows.slice(0, effMaxRows));
            setSpoofingMeta({
                symbol: symbol.toUpperCase(),
                exchange: normEx,
                source: 'live_ws',
                supported: true,
                reason: null,
                levels_scanned: validBids.length + validAsks.length,
                active_suspect_count: activeSuspects.length,
                pulled_count: pulledEventsRef.current.length,
                layering_count: layeringCount,
                bid_pulled_usd: Math.round(bidPulledUsd),
                ask_pulled_usd: Math.round(askPulledUsd),
                net_spoof_bias: netSpoofBias,
                min_notional_usd: Math.round(minUsdFloor),
                max_lifetime_sec: effMaxLifetimeSec,
                mid_price: midPrice,
                timestamp: nowMs,
                pro_unlocked: proUnlocked,
            });
            setSpoofingLoading(false);
            setSpoofingError(null);
        });

        const fallbackTimer = setInterval(() => {
            if (!hasLiveWsBookRef.current) {
                fetchBackendSnapshot(false);
            }
        }, 15_000);

        return () => {
            isMounted = false;
            controller.abort();
            clearInterval(fallbackTimer);
            unsubTrades();
            releaseStream();
        };
    }, [
        symbol,
        exchange,
        interval,
        enabled,
        effMinNotional,
        effMaxLifetimeSec,
        effViewMode,
        effDetectLayering,
        effMaxRows,
        proUnlocked,
    ]);

    return {
        spoofingData,
        spoofingMeta,
        spoofingLoading,
        spoofingError,
    };
};

function minScore(cap: number, val: number): number {
    return Math.min(cap, Math.max(0, val));
}
