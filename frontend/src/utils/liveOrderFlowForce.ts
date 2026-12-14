/**
 * Real-Time Limit + Aggressive Trader Dominance Force Engine
 * ==========================================================
 * Pure, zero-dependency quantitative engine combining:
 * 1. Aggressive Taker Flow (`A`, -100..+100): rolling 20s exponentially time-decayed live trades
 *    with small-sample damping so 1-2 prints cannot spike to +/-100.
 * 2. Passive Limit Orderbook Pressure (`L`, -100..+100): adaptive ATR-scaled distance-weighted L2 depth.
 * 3. Normalized Combined Net Force (`netScore`, -100..+100) with EMA smoothing and institutional
 *    regime classification (Strong Buyers/Sellers, Buy/Sell Absorption Traps, and Orderflow Fight).
 *
 * Designed for 100% mathematical parity with `backend/app/services/live_orderflow_force_service.py`.
 */

import {
    computeLiveFlowPsychology,
    type CandlePsychologyState,
    type WallActionState,
    type LiveZoneContextInput,
    type DepthHistorySample,
    type LiveFlowPsychologyTelemetry,
} from './preBreakoutPsychology';

export {
    computeLiveFlowPsychology,
    type CandlePsychologyState,
    type WallActionState,
    type LiveZoneContextInput,
    type DepthHistorySample,
    type LiveFlowPsychologyTelemetry,
};

export type LiveForceRegime =
    | 'STRONG_BUYERS'
    | 'BUYERS'
    | 'STRONG_SELLERS'
    | 'SELLERS'
    | 'ABSORPTION_BULL'
    | 'ABSORPTION_BEAR'
    | 'CONFLICT'
    | 'NEUTRAL';

export type LiveForceSourceStatus = 'FULL' | 'AGG_ONLY' | 'LMT_ONLY' | 'OFFLINE';

export interface LiveForceTradeSample {
    price: number;
    qty: number;
    side: 'buy' | 'sell';
    timestampMs: number;
}

export interface LiveForceOrderBookLevel {
    price: number;
    size: number;
}

export interface LiveOrderFlowForceSnapshot {
    aggressiveScore: number;
    limitScore: number;
    netScore: number;
    rawAggressiveScore: number;
    rawLimitScore: number;
    aggBuyPct: number;
    aggSellPct: number;
    limitBidPct: number;
    limitAskPct: number;
    aggBuyUsd: number;
    aggSellUsd: number;
    limitBidUsd: number;
    limitAskUsd: number;
    tradeCount: number;
    regime: LiveForceRegime;
    dominanceSide: 'buyers' | 'sellers' | 'neutral';
    strength: 'strong' | 'moderate' | 'weak';
    isAbsorption: boolean;
    isConflict: boolean;
    arrowGlyph: '▲▲' | '▲' | '▼▼' | '▼' | '◆';
    badgeLabel: string;
    subLabel: string;
    sourceStatus: LiveForceSourceStatus;
    updatedAt: number;
    psychology?: LiveFlowPsychologyTelemetry | null;
}

export interface LiveOrderFlowForceEngine {
    pushTrades(trades: LiveForceTradeSample[], nowMs?: number): void;
    evaluate(params: {
        currentPrice: number;
        bids: LiveForceOrderBookLevel[];
        asks: LiveForceOrderBookLevel[];
        atr?: number;
        nowMs?: number;
        zoneContext?: LiveZoneContextInput | null;
    }): LiveOrderFlowForceSnapshot;
    reset(): void;
}

const DEFAULT_WINDOW_SEC = 20;
const DEFAULT_DECAY_TAU_SEC = 12;
const DEFAULT_AGG_WEIGHT = 0.60;
const DEFAULT_LIMIT_WEIGHT = 0.40;
const DEFAULT_EMA_ALPHA = 0.28;
const MAX_RING_TRADES = 2500;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const round1 = (v: number): number => Math.round(v * 10) / 10;

const normTimestampMs = (ts: number, fallbackMs: number): number => {
    if (!Number.isFinite(ts) || ts <= 0) return fallbackMs;
    return ts < 10_000_000_000 ? ts * 1000 : ts;
};

const fmtSigned = (v: number): string => {
    const r = Math.round(v);
    return r > 0 ? `+${r}` : `${r}`;
};

const parseObLevel = (lvl: any): { price: number; size: number } | null => {
    if (!lvl) return null;
    if (Array.isArray(lvl)) {
        const price = Number(lvl[0]);
        const size = Number(lvl[1]);
        if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
            return { price, size };
        }
        return null;
    }
    const price = Number(lvl.price);
    const size = Number(lvl.size ?? lvl.qty ?? lvl.amount);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
        return { price, size };
    }
    return null;
};

export function computeLiveOrderFlowForce(params: {
    trades: LiveForceTradeSample[];
    currentPrice: number;
    bids: LiveForceOrderBookLevel[];
    asks: LiveForceOrderBookLevel[];
    atr?: number;
    nowMs?: number;
    windowSec?: number;
    aggWeight?: number;
    limitWeight?: number;
    prevSnapshot?: LiveOrderFlowForceSnapshot | null;
    emaAlpha?: number;
    depthHistory?: DepthHistorySample[];
    zoneContext?: LiveZoneContextInput | null;
}): LiveOrderFlowForceSnapshot {
    const now = Number.isFinite(params.nowMs) && (params.nowMs as number) > 0 ? (params.nowMs as number) : Date.now();
    const windowSec = clamp(Number(params.windowSec) || DEFAULT_WINDOW_SEC, 5, 120);
    const windowMs = windowSec * 1000;
    const aggWeight = clamp(Number.isFinite(params.aggWeight) ? (params.aggWeight as number) : DEFAULT_AGG_WEIGHT, 0, 1);
    const limitWeight = clamp(
        Number.isFinite(params.limitWeight) ? (params.limitWeight as number) : DEFAULT_LIMIT_WEIGHT,
        0,
        1
    );
    const weightSum = aggWeight + limitWeight;
    const normAggW = weightSum > 0 ? aggWeight / weightSum : DEFAULT_AGG_WEIGHT;
    const normLmtW = weightSum > 0 ? limitWeight / weightSum : DEFAULT_LIMIT_WEIGHT;
    const alpha = clamp(Number.isFinite(params.emaAlpha) ? (params.emaAlpha as number) : DEFAULT_EMA_ALPHA, 0.05, 1);
    const prev = params.prevSnapshot || null;

    // 1. Aggressive Force (A, -100..+100) from rolling exponentially time-decayed live trades
    let weightedBuy = 0;
    let weightedSell = 0;
    let aggBuyUsd = 0;
    let aggSellUsd = 0;
    let tradeCount = 0;

    const trades = Array.isArray(params.trades) ? params.trades : [];
    const cutoffMs = now - windowMs;
    for (let i = 0; i < trades.length; i++) {
        const t = trades[i];
        if (!t) continue;
        const px = Number(t.price);
        const qty = Number(t.qty);
        if (!Number.isFinite(px) || !Number.isFinite(qty) || px <= 0 || qty <= 0) continue;
        const tsMs = normTimestampMs(Number(t.timestampMs), now);
        if (tsMs < cutoffMs) continue;

        const ageSec = Math.max(0, (now - tsMs) / 1000);
        const decay = Math.exp(-ageSec / DEFAULT_DECAY_TAU_SEC);
        const notional = px * qty;
        const weighted = notional * decay;

        if (t.side === 'buy') {
            weightedBuy += weighted;
            aggBuyUsd += notional;
            tradeCount++;
        } else if (t.side === 'sell') {
            weightedSell += weighted;
            aggSellUsd += notional;
            tradeCount++;
        }
    }

    const totalWeightedAgg = weightedBuy + weightedSell;
    const hasAgg = tradeCount > 0 && totalWeightedAgg > 0;
    const sampleDamp = tradeCount / (tradeCount + 4);
    const rawAggressiveScore = hasAgg
        ? clamp(((weightedBuy - weightedSell) / totalWeightedAgg) * 100 * sampleDamp, -100, 100)
        : 0;

    // 2. Limit Force (L, -100..+100) from adaptive proximity distance-weighted L2 orderbook depth
    const curPx = Number(params.currentPrice);
    const atr = Number(params.atr);
    const bandPct =
        Number.isFinite(atr) && atr > 0 && Number.isFinite(curPx) && curPx > 0
            ? clamp((atr / curPx) * 2.5, 0.0025, 0.015)
            : 0.005;
    const maxDistPct = bandPct * 2.5;
    const decayScale = bandPct * 0.35;

    let weightedBid = 0;
    let weightedAsk = 0;
    let limitBidUsd = 0;
    let limitAskUsd = 0;

    if (Number.isFinite(curPx) && curPx > 0) {
        const bids = Array.isArray(params.bids) ? params.bids : [];
        const asks = Array.isArray(params.asks) ? params.asks : [];
        const bidUpperBound = curPx * 1.0005;
        const askLowerBound = curPx * 0.9995;

        for (let i = 0; i < bids.length; i++) {
            const lvl = parseObLevel(bids[i]);
            if (!lvl || lvl.price > bidUpperBound) continue;
            const distPct = Math.abs(lvl.price - curPx) / curPx;
            if (distPct > maxDistPct) continue;
            const notional = lvl.price * lvl.size;
            const w = 1 / (1 + Math.pow(distPct / decayScale, 2));
            weightedBid += notional * w;
            if (distPct <= bandPct) {
                limitBidUsd += notional;
            }
        }

        for (let i = 0; i < asks.length; i++) {
            const lvl = parseObLevel(asks[i]);
            if (!lvl || lvl.price < askLowerBound) continue;
            const distPct = Math.abs(lvl.price - curPx) / curPx;
            if (distPct > maxDistPct) continue;
            const notional = lvl.price * lvl.size;
            const w = 1 / (1 + Math.pow(distPct / decayScale, 2));
            weightedAsk += notional * w;
            if (distPct <= bandPct) {
                limitAskUsd += notional;
            }
        }
    }

    const totalWeightedLmt = weightedBid + weightedAsk;
    const hasLmt = totalWeightedLmt > 0;
    const rawLimitScore = hasLmt
        ? clamp(((weightedBid - weightedAsk) / totalWeightedLmt) * 100, -100, 100)
        : 0;

    // 3. Combined Force & EMA Smoothing
    const sourceStatus: LiveForceSourceStatus =
        hasAgg && hasLmt
            ? 'FULL'
            : hasAgg
                ? 'AGG_ONLY'
                : hasLmt
                    ? 'LMT_ONLY'
                    : 'OFFLINE';

    const rawNet =
        sourceStatus === 'FULL'
            ? normAggW * rawAggressiveScore + normLmtW * rawLimitScore
            : sourceStatus === 'AGG_ONLY'
                ? rawAggressiveScore * 0.78
                : sourceStatus === 'LMT_ONLY'
                    ? rawLimitScore * 0.72
                    : 0;

    const prevHasAgg = Boolean(prev && (prev.sourceStatus === 'FULL' || prev.sourceStatus === 'AGG_ONLY'));
    const prevHasLmt = Boolean(prev && (prev.sourceStatus === 'FULL' || prev.sourceStatus === 'LMT_ONLY'));
    const prevHasNet = Boolean(prev && prev.sourceStatus !== 'OFFLINE');

    const aggressiveScore = hasAgg
        ? clamp(prevHasAgg ? alpha * rawAggressiveScore + (1 - alpha) * prev!.aggressiveScore : rawAggressiveScore, -100, 100)
        : 0;
    const limitScore = hasLmt
        ? clamp(prevHasLmt ? alpha * rawLimitScore + (1 - alpha) * prev!.limitScore : rawLimitScore, -100, 100)
        : 0;
    const netScore =
        sourceStatus !== 'OFFLINE'
            ? clamp(prevHasNet ? alpha * rawNet + (1 - alpha) * prev!.netScore : rawNet, -100, 100)
            : 0;

    const aggBuyPct = hasAgg ? Math.round(clamp(50 + aggressiveScore / 2, 0, 100)) : 50;
    const aggSellPct = 100 - aggBuyPct;
    const limitBidPct = hasLmt ? Math.round(clamp(50 + limitScore / 2, 0, 100)) : 50;
    const limitAskPct = 100 - limitBidPct;

    // 4. Regime, Arrow & Absorption / Conflict Classification
    let regime: LiveForceRegime = 'NEUTRAL';
    let dominanceSide: 'buyers' | 'sellers' | 'neutral' = 'neutral';
    let strength: 'strong' | 'moderate' | 'weak' = 'weak';
    let isAbsorption = false;
    let isConflict = false;
    let arrowGlyph: '▲▲' | '▲' | '▼▼' | '▼' | '◆' = '◆';
    let badgeLabel = 'BALANCED';

    const directionalArrow: '▲' | '▼' | '◆' = netScore >= 10 ? '▲' : netScore <= -10 ? '▼' : '◆';

    if (sourceStatus === 'OFFLINE') {
        regime = 'NEUTRAL';
        dominanceSide = 'neutral';
        strength = 'weak';
        arrowGlyph = '◆';
        badgeLabel = 'OFFLINE';
    } else if (sourceStatus === 'FULL' && aggressiveScore <= -20 && limitScore >= 22) {
        regime = 'ABSORPTION_BULL';
        isAbsorption = true;
        isConflict = true;
        arrowGlyph = directionalArrow;
        dominanceSide =
            netScore >= 8
                ? 'buyers'
                : netScore <= -8
                    ? 'sellers'
                    : Math.abs(limitScore) >= Math.abs(aggressiveScore)
                        ? 'buyers'
                        : 'sellers';
        strength = Math.abs(limitScore - aggressiveScore) >= 65 ? 'strong' : 'moderate';
        badgeLabel = '⚡ BUY ABSORB';
    } else if (sourceStatus === 'FULL' && aggressiveScore >= 20 && limitScore <= -22) {
        regime = 'ABSORPTION_BEAR';
        isAbsorption = true;
        isConflict = true;
        arrowGlyph = directionalArrow;
        dominanceSide =
            netScore >= 8
                ? 'buyers'
                : netScore <= -8
                    ? 'sellers'
                    : Math.abs(limitScore) >= Math.abs(aggressiveScore)
                        ? 'sellers'
                        : 'buyers';
        strength = Math.abs(aggressiveScore - limitScore) >= 65 ? 'strong' : 'moderate';
        badgeLabel = '⚡ SELL ABSORB';
    } else if (sourceStatus === 'FULL' && aggressiveScore * limitScore < 0 && Math.abs(aggressiveScore - limitScore) >= 45) {
        regime = 'CONFLICT';
        isAbsorption = false;
        isConflict = true;
        arrowGlyph = directionalArrow;
        dominanceSide = netScore >= 8 ? 'buyers' : netScore <= -8 ? 'sellers' : 'neutral';
        strength = Math.abs(netScore) >= 20 ? 'moderate' : 'weak';
        badgeLabel = '⚡ FIGHT';
    } else if (netScore >= 30 && (sourceStatus !== 'FULL' || (aggressiveScore >= 10 && limitScore >= 10))) {
        regime = 'STRONG_BUYERS';
        arrowGlyph = '▲▲';
        dominanceSide = 'buyers';
        strength = 'strong';
        badgeLabel = `BUYERS +${Math.round(netScore)}%`;
    } else if (netScore >= 10) {
        regime = 'BUYERS';
        arrowGlyph = '▲';
        dominanceSide = 'buyers';
        strength = 'moderate';
        badgeLabel = `BUYERS +${Math.round(netScore)}%`;
    } else if (netScore <= -30 && (sourceStatus !== 'FULL' || (aggressiveScore <= -10 && limitScore <= -10))) {
        regime = 'STRONG_SELLERS';
        arrowGlyph = '▼▼';
        dominanceSide = 'sellers';
        strength = 'strong';
        badgeLabel = `SELLERS ${Math.round(netScore)}%`;
    } else if (netScore <= -10) {
        regime = 'SELLERS';
        arrowGlyph = '▼';
        dominanceSide = 'sellers';
        strength = 'moderate';
        badgeLabel = `SELLERS ${Math.round(netScore)}%`;
    } else {
        regime = 'NEUTRAL';
        arrowGlyph = '◆';
        dominanceSide = 'neutral';
        strength = 'weak';
        badgeLabel = 'BALANCED';
    }

    const subLabel =
        sourceStatus === 'FULL'
            ? `AGG ${fmtSigned(aggressiveScore)} · LMT ${fmtSigned(limitScore)}`
            : sourceStatus === 'AGG_ONLY'
                ? `AGG ${fmtSigned(aggressiveScore)} · LMT --`
                : sourceStatus === 'LMT_ONLY'
                    ? `AGG -- · LMT ${fmtSigned(limitScore)}`
                    : 'LIVE FLOW OFFLINE';

    const psychology: LiveFlowPsychologyTelemetry | null =
        sourceStatus !== 'OFFLINE'
            ? computeLiveFlowPsychology({
                  trades,
                  nowMs: now,
                  currentPrice: curPx,
                  aggressiveScore,
                  limitScore,
                  netScore,
                  regime,
                  sourceStatus,
                  limitBidUsd,
                  limitAskUsd,
                  depthHistory: Array.isArray(params.depthHistory) ? params.depthHistory : [],
                  zoneContext: params.zoneContext ?? null,
              })
            : null;

    return {
        aggressiveScore: round1(aggressiveScore),
        limitScore: round1(limitScore),
        netScore: round1(netScore),
        rawAggressiveScore: round1(rawAggressiveScore),
        rawLimitScore: round1(rawLimitScore),
        aggBuyPct,
        aggSellPct,
        limitBidPct,
        limitAskPct,
        aggBuyUsd: Math.round(aggBuyUsd),
        aggSellUsd: Math.round(aggSellUsd),
        limitBidUsd: Math.round(limitBidUsd),
        limitAskUsd: Math.round(limitAskUsd),
        tradeCount,
        regime,
        dominanceSide,
        strength,
        isAbsorption,
        isConflict,
        arrowGlyph,
        badgeLabel,
        subLabel,
        sourceStatus,
        updatedAt: now,
        psychology,
    };
}

const MAX_DEPTH_HISTORY_SAMPLES = 45;
const DEPTH_HISTORY_WINDOW_MS = 10_500;
const DEPTH_SAMPLE_MIN_INTERVAL_MS = 250;

export function createLiveOrderFlowForceEngine(options?: {
    windowSec?: number;
    aggWeight?: number;
    limitWeight?: number;
    emaAlpha?: number;
}): LiveOrderFlowForceEngine {
    const windowSec = clamp(Number(options?.windowSec) || DEFAULT_WINDOW_SEC, 5, 120);
    const windowMs = windowSec * 1000;
    const aggWeight = Number.isFinite(options?.aggWeight) ? (options!.aggWeight as number) : DEFAULT_AGG_WEIGHT;
    const limitWeight = Number.isFinite(options?.limitWeight) ? (options!.limitWeight as number) : DEFAULT_LIMIT_WEIGHT;
    const emaAlpha = Number.isFinite(options?.emaAlpha) ? (options!.emaAlpha as number) : DEFAULT_EMA_ALPHA;

    let buffer: LiveForceTradeSample[] = [];
    let depthHistory: DepthHistorySample[] = [];
    let prevSnapshot: LiveOrderFlowForceSnapshot | null = null;

    const pruneBuffer = (nowMs: number) => {
        if (buffer.length > 0) {
            const cutoff = nowMs - windowMs;
            let firstValid = 0;
            while (firstValid < buffer.length && buffer[firstValid].timestampMs < cutoff) {
                firstValid++;
            }
            if (firstValid > 0) {
                buffer = firstValid >= buffer.length ? [] : buffer.slice(firstValid);
            }
            if (buffer.length > MAX_RING_TRADES) {
                buffer = buffer.slice(buffer.length - MAX_RING_TRADES);
            }
        }
        if (depthHistory.length > 0) {
            const depthCutoff = nowMs - DEPTH_HISTORY_WINDOW_MS;
            let firstDepth = 0;
            while (firstDepth < depthHistory.length && depthHistory[firstDepth].timestampMs < depthCutoff) {
                firstDepth++;
            }
            if (firstDepth > 0) {
                depthHistory = firstDepth >= depthHistory.length ? [] : depthHistory.slice(firstDepth);
            }
            if (depthHistory.length > MAX_DEPTH_HISTORY_SAMPLES) {
                depthHistory = depthHistory.slice(depthHistory.length - MAX_DEPTH_HISTORY_SAMPLES);
            }
        }
    };

    return {
        pushTrades(trades: LiveForceTradeSample[], nowMs?: number) {
            if (!Array.isArray(trades) || trades.length === 0) return;
            const now = Number.isFinite(nowMs) && (nowMs as number) > 0 ? (nowMs as number) : Date.now();
            const cutoff = now - windowMs;

            for (let i = 0; i < trades.length; i++) {
                const t = trades[i];
                if (!t) continue;
                const price = Number(t.price);
                const qty = Number(t.qty);
                if (!Number.isFinite(price) || !Number.isFinite(qty) || price <= 0 || qty <= 0) continue;
                if (t.side !== 'buy' && t.side !== 'sell') continue;
                const timestampMs = normTimestampMs(Number(t.timestampMs), now);
                if (timestampMs < cutoff) continue;
                buffer.push({ price, qty, side: t.side, timestampMs });
            }

            pruneBuffer(now);
        },

        evaluate(params) {
            const now = Number.isFinite(params.nowMs) && (params.nowMs as number) > 0 ? (params.nowMs as number) : Date.now();
            pruneBuffer(now);

            const snap = computeLiveOrderFlowForce({
                trades: buffer,
                currentPrice: params.currentPrice,
                bids: params.bids,
                asks: params.asks,
                atr: params.atr,
                nowMs: now,
                windowSec,
                aggWeight,
                limitWeight,
                prevSnapshot,
                emaAlpha,
                depthHistory,
                zoneContext: params.zoneContext ?? null,
            });

            if (snap.sourceStatus !== 'OFFLINE') {
                const lastSample = depthHistory.length > 0 ? depthHistory[depthHistory.length - 1] : null;
                if (!lastSample || now - lastSample.timestampMs >= DEPTH_SAMPLE_MIN_INTERVAL_MS) {
                    depthHistory.push({
                        timestampMs: now,
                        limitBidUsd: snap.limitBidUsd,
                        limitAskUsd: snap.limitAskUsd,
                        currentPrice: Number(params.currentPrice) || 0,
                        netScore: snap.netScore,
                    });
                    if (depthHistory.length > MAX_DEPTH_HISTORY_SAMPLES) {
                        depthHistory = depthHistory.slice(depthHistory.length - MAX_DEPTH_HISTORY_SAMPLES);
                    }
                }
            }

            prevSnapshot = snap.sourceStatus === 'OFFLINE' ? null : snap;
            return snap;
        },

        reset() {
            buffer = [];
            depthHistory = [];
            prevSnapshot = null;
        },
    };
}
