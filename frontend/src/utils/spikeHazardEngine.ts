/**
 * Spike Hazard, No-Trade Danger Zone & Exness-Style News/Macro Spike Attribution Engine
 * ===================================================================================
 * 100% mathematical parity with `backend/app/services/spike_hazard_service.py`.
 *
 * Pure deterministic client-side engine consuming already-loaded OHLCV candles,
 * L2 Orderbook depth, Live Orderflow Force (with v2 Psychology), Est. SL Clusters,
 * Liquidation Pools, and cached Macro/News context from `/advanced-metrics/spike-news-context`.
 */

import type { GodModeState } from '@/hooks/useGodModeData';
import type { LiveOrderFlowForceSnapshot } from './liveOrderFlowForce';
import type { StopLossClusterMap } from './stopLossClusterModel';
import type { TradingZoneCandle, TradingZoneOrderbookInput } from './tradingZonePro';

export type SpikeHazardLevel = 'LOW' | 'CAUTION' | 'NO_TRADE';

export interface SpikeDangerBand {
    priceLow: number;
    priceHigh: number;
    centerPrice: number;
    side: 'ABOVE' | 'BELOW';
    kind: 'AIR_POCKET' | 'CASCADE_MAGNET' | 'MIXED';
    severity: 'CAUTION' | 'NO_TRADE';
    score: number;
    label: string;
    reason: string;
}

export interface SpikeNewsMarker {
    candleTime: number;
    price: number;
    direction: 'PUMP' | 'DUMP';
    moveAtrRatio: number;
    movePct: number;
    category: 'MACRO' | 'NEWS' | 'SHOCK';
    impact: string;
    title: string;
    source: string;
    sentiment: string;
    actual?: string | null;
    forecast?: string | null;
    url?: string | null;
    eventTime: number;
}

export interface UpcomingMacroWarning {
    title: string;
    impact: string;
    minutesAway: number;
    eventTime: number;
    forecast?: string | null;
    previous?: string | null;
    actual?: string | null;
}

export interface SpikeHazardResult {
    active: boolean;
    hazardScore: number; // 0..100
    hazardLevel: SpikeHazardLevel;
    shouldVeto: boolean;
    flashShockActive: boolean;
    flashShockDirection: 'UP' | 'DOWN' | null;
    flashShockAtrRatio: number;
    macroBlackoutActive: boolean;
    upcomingMacro: UpcomingMacroWarning | null;
    headline: string;
    reasons: string[];
    dangerZones: SpikeDangerBand[];
    newsSpikeMarkers: SpikeNewsMarker[];
}

export interface SpikeMacroEventInput {
    event?: string;
    impact?: string;
    date?: string;
    timestamp?: number;
    actual?: string | null;
    forecast?: string | null;
    previous?: string | null;
    status?: string;
    source?: string;
}

export interface SpikeNewsItemInput {
    id?: string;
    title?: string;
    source?: string;
    url?: string | null;
    sentiment?: string;
    timestamp?: number;
    published_at?: string;
    published_on?: number;
}

export interface SpikeNewsContextData {
    symbol: string;
    macroEvents: SpikeMacroEventInput[];
    newsItems: SpikeNewsItemInput[];
    fetchedAt: number;
}

export interface ComputeSpikeHazardInput {
    candles: TradingZoneCandle[];
    currentPrice: number;
    atr: number;
    squeezeScore?: number;
    isSqueezing?: boolean;
    orderbook?: TradingZoneOrderbookInput | null;
    liveForce?: LiveOrderFlowForceSnapshot | null;
    slClusterMap?: StopLossClusterMap | null;
    godModeData?: GodModeState | null;
    macroEvents?: SpikeMacroEventInput[] | null;
    newsItems?: SpikeNewsItemInput[] | null;
    enableNewsMarkers?: boolean;
    nowMs?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const normSec = (t: number): number => (t > 10_000_000_000 ? Math.floor(t / 1000) : Math.floor(t));

function parseUtcTimestampSec(raw: unknown): number | null {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || raw <= 0) return null;
        return raw > 1e11 ? Math.floor(raw / 1000) : Math.floor(raw);
    }
    const s = String(raw).trim();
    if (!s) return null;
    const asNum = Number(s);
    if (Number.isFinite(asNum) && asNum > 0) {
        return asNum > 1e11 ? Math.floor(asNum / 1000) : Math.floor(asNum);
    }
    // Handle "YYYY-MM-DD HH:MM UTC"
    const utcClean = s.endsWith(' UTC') ? s.slice(0, -4).replace(' ', 'T') + 'Z' : s;
    const parsed = Date.parse(utcClean);
    if (Number.isFinite(parsed) && parsed > 0) {
        return Math.floor(parsed / 1000);
    }
    return null;
}

function parseObLevels(rawLevels: unknown): Array<[number, number]> {
    if (!Array.isArray(rawLevels)) return [];
    const out: Array<[number, number]> = [];
    for (const row of rawLevels) {
        if (Array.isArray(row) && row.length >= 2) {
            const px = Number(row[0]);
            const sz = Number(row[1]);
            if (Number.isFinite(px) && Number.isFinite(sz) && px > 0 && sz > 0) {
                out.push([px, sz]);
            }
        } else if (row && typeof row === 'object') {
            const r = row as Record<string, unknown>;
            const px = Number(r.price ?? 0);
            const sz = Number(r.size ?? r.qty ?? r.amount ?? 0);
            if (Number.isFinite(px) && Number.isFinite(sz) && px > 0 && sz > 0) {
                out.push([px, sz]);
            }
        }
    }
    return out;
}

function detectAirPocketBands(
    orderbook: TradingZoneOrderbookInput | null | undefined,
    currentPrice: number,
    atr: number
): { bands: SpikeDangerBand[]; maxScore: number; reasons: string[] } {
    if (!orderbook || currentPrice <= 0 || atr <= 0) {
        return { bands: [], maxScore: 0, reasons: [] };
    }
    const bids = parseObLevels(orderbook.bids);
    const asks = parseObLevels(orderbook.asks);
    if (bids.length < 8 && asks.length < 8) {
        return { bands: [], maxScore: 0, reasons: [] };
    }

    const bucketSize = Math.max(atr * 0.45, currentPrice * 0.0012);
    const scanSpan = Math.max(atr * 4.5, currentPrice * 0.018);
    const numBuckets = Math.max(4, Math.min(10, Math.round(scanSpan / bucketSize)));

    const scanSide = (levels: Array<[number, number]>, side: 'ABOVE' | 'BELOW'): SpikeDangerBand | null => {
        if (levels.length < 6) return null;
        const bucketUsd = new Array<number>(numBuckets).fill(0);
        for (const [px, sz] of levels) {
            const dist = side === 'ABOVE' ? px - currentPrice : currentPrice - px;
            if (dist <= 0 || dist > numBuckets * bucketSize) continue;
            const idx = Math.min(numBuckets - 1, Math.floor(dist / bucketSize));
            bucketUsd[idx] += px * sz;
        }

        const nonZero = bucketUsd.filter((v) => v > 0).sort((a, b) => a - b);
        if (nonZero.length < 3) return null;
        const medianUsd = nonZero[Math.floor(nonZero.length / 2)];
        if (medianUsd <= 0) return null;

        const thinIndices: number[] = [];
        for (let i = 0; i < numBuckets; i++) {
            if (bucketUsd[i] < medianUsd * 0.28) {
                thinIndices.push(i);
            }
        }
        if (thinIndices.length === 0) return null;

        let bestRun: number[] = [];
        let curRun: number[] = [];
        for (const idx of thinIndices) {
            if (curRun.length === 0 || idx === curRun[curRun.length - 1] + 1) {
                curRun.push(idx);
            } else {
                if (curRun.length > bestRun.length) bestRun = curRun;
                curRun = [idx];
            }
        }
        if (curRun.length > bestRun.length) bestRun = curRun;
        if (bestRun.length < 2) return null;

        const startIdx = bestRun[0];
        const endIdx = bestRun[bestRun.length - 1];
        const pLow = side === 'ABOVE'
            ? currentPrice + startIdx * bucketSize
            : Math.max(0, currentPrice - (endIdx + 1) * bucketSize);
        const pHigh = side === 'ABOVE'
            ? currentPrice + (endIdx + 1) * bucketSize
            : currentPrice - startIdx * bucketSize;

        const avgRunUsd = bestRun.reduce((acc, idx) => acc + bucketUsd[idx], 0) / bestRun.length;
        const thinnessRatio = 1 - clamp(avgRunUsd / Math.max(1, medianUsd), 0, 1);
        const score = Math.round(clamp(45 + bestRun.length * 8 + thinnessRatio * 22, 45, 92));

        return {
            priceLow: pLow,
            priceHigh: pHigh,
            centerPrice: (pLow + pHigh) * 0.5,
            side,
            kind: 'AIR_POCKET',
            severity: score >= 72 ? 'NO_TRADE' : 'CAUTION',
            score,
            label: `AIR POCKET ${side === 'ABOVE' ? '▲' : '▼'}`,
            reason: `Thin ${side === 'ABOVE' ? 'Ask' : 'Bid'} depth (${Math.round((1 - thinnessRatio) * 100)}% of median) across ${bestRun.length} bands`,
        };
    };

    const bands: SpikeDangerBand[] = [];
    const reasons: string[] = [];
    let maxScore = 0;

    for (const [side, lvls] of [['ABOVE', asks], ['BELOW', bids]] as const) {
        const band = scanSide(lvls, side);
        if (band) {
            bands.push(band);
            reasons.push(band.reason);
            maxScore = Math.max(maxScore, band.score);
        }
    }

    return { bands, maxScore, reasons };
}

function detectCascadeBands(
    currentPrice: number,
    atr: number,
    slClusterMap: StopLossClusterMap | null | undefined,
    godModeData: GodModeState | null | undefined
): { bands: SpikeDangerBand[]; maxScore: number; reasons: string[] } {
    if (currentPrice <= 0 || atr <= 0) {
        return { bands: [], maxScore: 0, reasons: [] };
    }

    const maxDist = Math.max(atr * 4.0, currentPrice * 0.025);
    const bands: SpikeDangerBand[] = [];
    const reasons: string[] = [];
    let maxScore = 0;

    const aboveClusters = slClusterMap?.aboveClusters ?? [];
    const belowClusters = slClusterMap?.belowClusters ?? [];
    const gmPools = Array.isArray(godModeData?.liquidation_pools) ? godModeData!.liquidation_pools! : [];

    const evalSide = (
        clusters: Array<{ price: number; estimatedUsd: number }>,
        liqSide: 'SHORT_LIQ' | 'LONG_LIQ',
        side: 'ABOVE' | 'BELOW'
    ) => {
        let bestCluster: { price: number; estimatedUsd: number } | null = null;
        let bestUsd = 0;
        for (const c of clusters) {
            const px = Number(c.price || 0);
            const usd = Number(c.estimatedUsd || 0);
            if (!Number.isFinite(px) || !Number.isFinite(usd) || px <= 0 || usd <= 0) continue;
            if (Math.abs(px - currentPrice) > maxDist) continue;
            if (usd > bestUsd) {
                bestUsd = usd;
                bestCluster = c;
            }
        }

        let liqNearUsd = 0;
        for (const p of gmPools) {
            if (!p || p.is_sweeping) continue;
            const px = Number(p.price || 0);
            const usd = Number(p.estimated_usd || 0) - Number(p.depleted_usd || 0);
            if (!Number.isFinite(px) || !Number.isFinite(usd) || px <= 0 || usd <= 0) continue;
            if (p.side === liqSide && Math.abs(px - currentPrice) <= maxDist) {
                liqNearUsd += usd;
            }
        }

        const combinedUsd = bestUsd + liqNearUsd;
        if (combinedUsd < 150_000 && !bestCluster) return;

        const cPx = bestCluster
            ? Number(bestCluster.price)
            : currentPrice + (side === 'ABOVE' ? atr * 1.4 : -atr * 1.4);
        const proxAtr = Math.abs(cPx - currentPrice) / Math.max(1e-12, atr);
        if (proxAtr > 3.5) return;

        const halfW = Math.max(atr * 0.35, currentPrice * 0.0012);
        const score = Math.round(
            clamp(
                42 +
                (proxAtr <= 1.5 ? 18 : 8) +
                Math.min(25, Math.log10(Math.max(10_000, combinedUsd)) * 3.2),
                40,
                90
            )
        );
        if (score < 58) return;

        const fmtUsd = combinedUsd >= 1_000_000
            ? `$${(combinedUsd / 1_000_000).toFixed(1)}M`
            : `$${Math.round(combinedUsd / 1_000)}K`;
        const reason = `Cascade Magnet ${side === 'ABOVE' ? 'above' : 'below'} (${fmtUsd} SL/Liq @ ${proxAtr.toFixed(1)}×ATR)`;

        bands.push({
            priceLow: Math.max(0, cPx - halfW),
            priceHigh: cPx + halfW,
            centerPrice: cPx,
            side,
            kind: 'CASCADE_MAGNET',
            severity: score >= 72 ? 'NO_TRADE' : 'CAUTION',
            score,
            label: `CASCADE ${side === 'ABOVE' ? '▲' : '▼'} ${fmtUsd}`,
            reason,
        });
        reasons.push(reason);
        maxScore = Math.max(maxScore, score);
    };

    evalSide(aboveClusters, 'SHORT_LIQ', 'ABOVE');
    evalSide(belowClusters, 'LONG_LIQ', 'BELOW');
    return { bands, maxScore, reasons };
}

function correlateSpikeNewsCandles(
    candles: TradingZoneCandle[],
    atr: number,
    macroEvents: SpikeMacroEventInput[] | null | undefined,
    newsItems: SpikeNewsItemInput[] | null | undefined
): SpikeNewsMarker[] {
    const n = candles.length;
    if (n < 10 || atr <= 0) return [];

    const parsedMacros: Array<{ ts: number; ev: SpikeMacroEventInput }> = [];
    for (const ev of macroEvents ?? []) {
        const ts = parseUtcTimestampSec(ev.timestamp ?? ev.date);
        if (ts) parsedMacros.push({ ts, ev });
    }

    const parsedNews: Array<{ ts: number; item: SpikeNewsItemInput }> = [];
    for (const item of newsItems ?? []) {
        const ts = parseUtcTimestampSec(item.timestamp ?? item.published_at ?? item.published_on);
        if (ts) parsedNews.push({ ts, item });
    }

    let barStep = 900;
    if (n >= 2) {
        const t1 = normSec(Number(candles[n - 1].time));
        const t0 = normSec(Number(candles[n - 2].time));
        if (t1 > t0) barStep = Math.max(60, Math.min(86400, t1 - t0));
    }

    const trs: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
        const c = candles[i];
        const pc = i > 0 ? candles[i - 1].close : c.open;
        trs[i] = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }

    const scanStart = Math.max(14, n - 120);
    const markers: SpikeNewsMarker[] = [];

    for (let i = scanStart; i < n; i++) {
        const c = candles[i];
        if (c.open <= 0 || c.close <= 0) continue;

        let trSum = 0;
        const trStart = Math.max(0, i - 14);
        const trCount = Math.max(1, i - trStart);
        for (let j = trStart; j < i; j++) trSum += trs[j];
        const localAtr = trSum / trCount;
        const refAtr = Math.max(localAtr, atr * 0.5, c.open * 0.0008);

        const barRange = c.high - c.low;
        const bodyMove = Math.abs(c.close - c.open);
        const rangeRatio = barRange / refAtr;
        const bodyRatio = bodyMove / refAtr;

        let volSum = 0;
        const volStart = Math.max(0, i - 20);
        const volCount = Math.max(1, i - volStart);
        for (let j = volStart; j < i; j++) volSum += Number(candles[j].volume || 0);
        const avgVol = volSum / volCount;
        const volRatio = avgVol > 0 ? Number(c.volume || 0) / avgVol : 1;

        const isSpike = rangeRatio >= 2.1 || bodyRatio >= 1.65 || (rangeRatio >= 1.65 && volRatio >= 2.2);
        if (!isSpike) continue;

        const tSec = normSec(Number(c.time));
        const direction: 'PUMP' | 'DUMP' = c.close >= c.open ? 'PUMP' : 'DUMP';
        const movePct = ((c.close - c.open) / c.open) * 100;
        const markerPrice = direction === 'PUMP' ? c.high : c.low;
        const moveAtrRatio = Number(Math.max(rangeRatio, bodyRatio).toFixed(2));

        // 1) Macro Calendar match
        const macroWindow = Math.max(barStep, 900);
        let matchedMacro: { ts: number; ev: SpikeMacroEventInput } | null = null;
        let bestMacroDist = 1e9;
        for (const m of parsedMacros) {
            const diff = m.ts - tSec;
            if (diff >= -300 && diff <= macroWindow + 300) {
                const d = Math.abs(diff);
                if (d < bestMacroDist) {
                    bestMacroDist = d;
                    matchedMacro = m;
                }
            }
        }

        if (matchedMacro) {
            markers.push({
                candleTime: Number(c.time),
                price: markerPrice,
                direction,
                moveAtrRatio,
                movePct: Number(movePct.toFixed(2)),
                category: 'MACRO',
                impact: String(matchedMacro.ev.impact || 'High'),
                title: String(matchedMacro.ev.event || 'Macro Release'),
                source: String(matchedMacro.ev.source || 'Economic Calendar'),
                sentiment: 'Neutral',
                actual: matchedMacro.ev.actual ?? null,
                forecast: matchedMacro.ev.forecast ?? null,
                url: null,
                eventTime: matchedMacro.ts,
            });
            continue;
        }

        // 2) Timestamped Crypto News match
        const newsWindow = Math.max(1200, barStep);
        let matchedNews: { ts: number; item: SpikeNewsItemInput } | null = null;
        let bestNewsScore = -1;
        for (const nw of parsedNews) {
            const diff = Math.abs(nw.ts - tSec);
            if (diff <= newsWindow) {
                const closeness = 1 - diff / Math.max(1, newsWindow);
                const sent = String(nw.item.sentiment || 'Neutral').toLowerCase();
                const dirBonus =
                    (direction === 'PUMP' && sent.includes('pos')) ||
                    (direction === 'DUMP' && sent.includes('neg'))
                        ? 0.25
                        : 0;
                const sc = closeness + dirBonus;
                if (sc > bestNewsScore) {
                    bestNewsScore = sc;
                    matchedNews = nw;
                }
            }
        }

        if (matchedNews) {
            markers.push({
                candleTime: Number(c.time),
                price: markerPrice,
                direction,
                moveAtrRatio,
                movePct: Number(movePct.toFixed(2)),
                category: 'NEWS',
                impact: moveAtrRatio >= 2.6 ? 'High' : 'Medium',
                title: String(matchedNews.item.title || 'Market News').slice(0, 110),
                source: String(matchedNews.item.source || 'Live Wire'),
                sentiment: String(matchedNews.item.sentiment || 'Neutral'),
                actual: null,
                forecast: null,
                url: matchedNews.item.url ?? null,
                eventTime: matchedNews.ts,
            });
        } else if (moveAtrRatio >= 2.5) {
            markers.push({
                candleTime: Number(c.time),
                price: markerPrice,
                direction,
                moveAtrRatio,
                movePct: Number(movePct.toFixed(2)),
                category: 'SHOCK',
                impact: 'High',
                title: `Sudden ${direction === 'PUMP' ? 'Pump' : 'Dump'} Shock (${moveAtrRatio.toFixed(1)}×ATR)`,
                source: 'Orderflow Shock',
                sentiment: direction === 'PUMP' ? 'Positive' : 'Negative',
                actual: null,
                forecast: null,
                url: null,
                eventTime: tSec,
            });
        }
    }

    return markers.slice(-12);
}

export function computeSpikeHazard(input: ComputeSpikeHazardInput): SpikeHazardResult {
    const {
        candles,
        currentPrice,
        atr,
        squeezeScore = 0,
        isSqueezing = false,
        orderbook,
        liveForce,
        slClusterMap,
        godModeData,
        macroEvents,
        newsItems,
        enableNewsMarkers = true,
        nowMs = Date.now(),
    } = input;

    const nowSec = Math.floor(nowMs / 1000);
    const safeAtr = Math.max(Number(atr || 0), Number(currentPrice || 0) * 0.0008, 1e-12);

    const reasons: string[] = [];
    const dangerZones: SpikeDangerBand[] = [];

    // 1. Pre-Spike L2 Air-Pocket Bands
    const ap = detectAirPocketBands(orderbook, currentPrice, safeAtr);
    dangerZones.push(...ap.bands);
    reasons.push(...ap.reasons);

    // 2. Pre-Spike Cascade Magnet (SL + Liq Clusters)
    const cas = detectCascadeBands(currentPrice, safeAtr, slClusterMap, godModeData);
    dangerZones.push(...cas.bands);
    reasons.push(...cas.reasons);

    // 3. Coiled Squeeze + Live Flow Psychology Anomaly
    let psychScore = 0;
    const lfOnline = Boolean(liveForce && liveForce.sourceStatus !== 'OFFLINE');
    const psych = lfOnline ? liveForce?.psychology : null;

    if (isSqueezing && squeezeScore >= 60) {
        psychScore += 22;
        reasons.push(`Coiled Volatility Squeeze (${squeezeScore}%)`);
    }

    if (psych) {
        if (psych.wallAction === 'ASK_PULLING' || psych.wallAction === 'BID_PULLING') {
            psychScore += 24;
            reasons.push(`L2 ${psych.wallAction === 'ASK_PULLING' ? 'Ask' : 'Bid'} Wall Pulling (thinning defense)`);
        }
        if (psych.tapeSpeedRatio >= 2.2) {
            psychScore += 20;
            reasons.push(`5s Tape Velocity Surge (${psych.tapeSpeedRatio.toFixed(1)}×)`);
        }
        if ((psych.whaleBuyUsd + psych.whaleSellUsd) >= 150_000 && Math.abs(psych.whaleBias) >= 0.35) {
            psychScore += 18;
            reasons.push('Whale Market Sweep Surge active');
        }
        if (
            (psych.psychologyState === 'ABSORBING_BULL' ||
                psych.psychologyState === 'ABSORBING_BEAR' ||
                psych.psychologyState === 'TRAPPED_BUYERS' ||
                psych.psychologyState === 'TRAPPED_SELLERS') &&
            isSqueezing
        ) {
            psychScore += 12;
        }
    }

    if (lfOnline && liveForce?.isConflict) {
        psychScore += 12;
        reasons.push('Heavy Bid/Ask Orderflow Conflict');
    }

    // 4. Live Flash-Shock Shield
    let flashShockActive = false;
    let flashShockDirection: 'UP' | 'DOWN' | null = null;
    let flashShockAtrRatio = 0;

    if (candles.length > 0 && safeAtr > 0) {
        const lastBar = candles[candles.length - 1];
        const liveRangeAtr = (lastBar.high - lastBar.low) / safeAtr;
        const liveBodyAtr = Math.abs(lastBar.close - lastBar.open) / safeAtr;
        flashShockAtrRatio = Number(Math.max(liveRangeAtr, liveBodyAtr).toFixed(2));

        if (liveRangeAtr >= 2.25 || liveBodyAtr >= 1.75) {
            flashShockActive = true;
            flashShockDirection = lastBar.close >= lastBar.open ? 'UP' : 'DOWN';
            reasons.unshift(
                `FLASH SPIKE ${flashShockDirection} (${flashShockAtrRatio.toFixed(1)}×ATR live candle)`
            );
        }
    }

    // 5. Scheduled High-Impact Macro Blackout Window (+-15 min)
    let macroBlackoutActive = false;
    let upcomingMacro: UpcomingMacroWarning | null = null;
    let bestUpcomingDiff = 1e9;

    for (const ev of macroEvents ?? []) {
        if (String(ev.impact || '').toLowerCase() !== 'high') continue;
        const evTs = parseUtcTimestampSec(ev.timestamp ?? ev.date);
        if (!evTs) continue;
        const diffSec = evTs - nowSec;
        if (diffSec >= -900 && diffSec <= 900) {
            macroBlackoutActive = true;
            upcomingMacro = {
                title: String(ev.event || 'High-Impact Macro Event'),
                impact: 'High',
                minutesAway: Number((diffSec / 60).toFixed(1)),
                eventTime: evTs,
                forecast: ev.forecast ?? null,
                previous: ev.previous ?? null,
                actual: ev.actual ?? null,
            };
            const mins = Math.round(diffSec / 60);
            reasons.unshift(`Macro Blackout: ${upcomingMacro.title} (${mins >= 0 ? `+${mins}` : mins}m)`);
            break;
        } else if (diffSec > 900 && diffSec <= 2700 && diffSec < bestUpcomingDiff) {
            bestUpcomingDiff = diffSec;
            upcomingMacro = {
                title: String(ev.event || 'High-Impact Macro Event'),
                impact: 'High',
                minutesAway: Number((diffSec / 60).toFixed(1)),
                eventTime: evTs,
                forecast: ev.forecast ?? null,
                previous: ev.previous ?? null,
                actual: ev.actual ?? null,
            };
        }
    }

    let structuralScore = Math.max(ap.maxScore, cas.maxScore);
    if (ap.maxScore >= 55 && cas.maxScore >= 55) {
        structuralScore = Math.min(
            96,
            Math.round(Math.max(ap.maxScore, cas.maxScore) + Math.min(ap.maxScore, cas.maxScore) * 0.25)
        );
    }

    let combinedRaw = Math.max(structuralScore, Math.round(structuralScore * 0.62 + psychScore * 0.55));
    if (flashShockActive) combinedRaw = Math.max(combinedRaw, 90);
    if (macroBlackoutActive) combinedRaw = Math.max(combinedRaw, 85);
    else if (upcomingMacro !== null) combinedRaw = Math.max(combinedRaw, 55);

    const hazardScore = Math.round(clamp(combinedRaw, 0, 100));
    const hazardLevel: SpikeHazardLevel =
        flashShockActive || macroBlackoutActive || hazardScore >= 70
            ? 'NO_TRADE'
            : hazardScore >= 45
                ? 'CAUTION'
                : 'LOW';

    const shouldVeto = hazardLevel === 'NO_TRADE';

    let headline: string;
    if (flashShockActive) {
        headline = `⚡ FLASH SPIKE ${flashShockDirection} · FREEZE ENTRY`;
    } else if (macroBlackoutActive && upcomingMacro) {
        headline = `📅 MACRO WINDOW · ${upcomingMacro.title.slice(0, 28)}`;
    } else if (hazardLevel === 'NO_TRADE') {
        headline = `⛔ NO-TRADE ZONE · SPIKE RISK (${hazardScore}%)`;
    } else if (hazardLevel === 'CAUTION') {
        headline = `⚠️ ELEVATED SPIKE RISK (${hazardScore}%)`;
    } else {
        headline = `🛡️ SPIKE SHIELD CLEAR (${hazardScore}%)`;
    }

    const newsSpikeMarkers = enableNewsMarkers
        ? correlateSpikeNewsCandles(candles, safeAtr, macroEvents, newsItems)
        : [];

    dangerZones.sort((a, b) => b.score - a.score);

    return {
        active: true,
        hazardScore,
        hazardLevel,
        shouldVeto,
        flashShockActive,
        flashShockDirection,
        flashShockAtrRatio,
        macroBlackoutActive,
        upcomingMacro,
        headline,
        reasons: reasons.slice(0, 4),
        dangerZones: dangerZones.slice(0, 3),
        newsSpikeMarkers,
    };
}
