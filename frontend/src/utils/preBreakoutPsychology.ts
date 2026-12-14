/**
 * Live Flow v2: Candle Psychology, Wall Pulling/Reloading & Pre-Breakout Probability Engine
 * =========================================================================================
 * Pure, zero-dependency quantitative module computing:
 * 1. Wall Pulling vs. Reloading from a rolling 10s L2 depth history.
 * 2. Adaptive Whale Surge & 5s Tape Velocity / Force Acceleration.
 * 3. Effort-vs-Result Candle Psychology (Ignition, Trapped Traders, Absorption, Fading).
 * 4. 5-Factor Pre-Breakout Probability Gauge (15..85%) with ranked human-readable reasons.
 *
 * Designed for 100% mathematical parity with `backend/app/services/pre_breakout_psychology_service.py`.
 */

import type {
    LiveForceRegime,
    LiveForceSourceStatus,
    LiveForceTradeSample,
} from './liveOrderFlowForce';

export type CandlePsychologyState =
    | 'IGNITION_BULL'
    | 'IGNITION_BEAR'
    | 'TRAPPED_SELLERS'
    | 'TRAPPED_BUYERS'
    | 'ABSORBING_BULL'
    | 'ABSORBING_BEAR'
    | 'FADING_BULL'
    | 'FADING_BEAR'
    | 'BALANCED';

export type WallActionState =
    | 'ASK_PULLING'
    | 'BID_PULLING'
    | 'ASK_RELOADING'
    | 'BID_RELOADING'
    | 'BALANCED';

export interface LiveZoneContextInput {
    top: number;
    bottom: number;
    equilibrium?: number;
    state?: string;
    isSqueezing?: boolean;
    squeezeScore?: number;
    htfBias?: 'bullish' | 'bearish' | 'neutral' | null;
    candleOpen?: number;
    candleHigh?: number;
    candleLow?: number;
}

export interface DepthHistorySample {
    timestampMs: number;
    limitBidUsd: number;
    limitAskUsd: number;
    currentPrice: number;
    netScore: number;
}

export interface LiveFlowPsychologyTelemetry {
    askWallDeltaPct: number;
    bidWallDeltaPct: number;
    wallAction: WallActionState;
    wallActionLabel: string;
    forceAccel: number;
    tapeSpeedRatio: number;
    whaleBuyUsd: number;
    whaleSellUsd: number;
    whaleBias: number;
    psychologyState: CandlePsychologyState;
    psychologyGlyph: string;
    psychologyLabel: string;
    psychologyTone: 'bull' | 'bear' | 'warn' | 'neutral';
    breakoutUpProb: number;
    breakdownDownProb: number;
    preBreakoutDirection: 'up' | 'down' | 'neutral';
    preBreakoutLabel: string;
    preBreakoutConfidence: number;
    reasons: string[];
    earlyIgnitionReady: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const round1 = (v: number): number => Math.round(v * 10) / 10;

const round2 = (v: number): number => Math.round(v * 100) / 100;

const normTimestampMs = (ts: number, fallbackMs: number): number => {
    if (!Number.isFinite(ts) || ts <= 0) return fallbackMs;
    return ts < 10_000_000_000 ? ts * 1000 : ts;
};

const fmtSigned = (v: number): string => {
    const r = Math.round(v);
    return r > 0 ? `+${r}` : `${r}`;
};

export function computeLiveFlowPsychology(params: {
    trades: LiveForceTradeSample[];
    nowMs: number;
    currentPrice: number;
    aggressiveScore: number;
    limitScore: number;
    netScore: number;
    regime: LiveForceRegime;
    sourceStatus: LiveForceSourceStatus;
    limitBidUsd: number;
    limitAskUsd: number;
    depthHistory: DepthHistorySample[];
    zoneContext?: LiveZoneContextInput | null;
}): LiveFlowPsychologyTelemetry {
    const now = Number.isFinite(params.nowMs) && params.nowMs > 0 ? params.nowMs : Date.now();
    const currentPrice = Number(params.currentPrice) || 0;
    const aggressiveScore = Number.isFinite(params.aggressiveScore) ? params.aggressiveScore : 0;
    const limitScore = Number.isFinite(params.limitScore) ? params.limitScore : 0;
    const netScore = Number.isFinite(params.netScore) ? params.netScore : 0;
    const limitBidUsd = Number.isFinite(params.limitBidUsd) && params.limitBidUsd > 0 ? params.limitBidUsd : 0;
    const limitAskUsd = Number.isFinite(params.limitAskUsd) && params.limitAskUsd > 0 ? params.limitAskUsd : 0;
    const zc = params.zoneContext || null;

    // 1. Wall Pulling vs. Reloading (compare current near-price L2 depth vs 4s..10s baseline)
    const history = Array.isArray(params.depthHistory) ? params.depthHistory : [];
    const windowSamples: DepthHistorySample[] = [];
    let oldestFallback: DepthHistorySample | null = null;
    let oldestAge = -1;

    for (let i = 0; i < history.length; i++) {
        const s = history[i];
        if (!s || !Number.isFinite(s.timestampMs)) continue;
        const ageMs = now - s.timestampMs;
        if (ageMs >= 4000 && ageMs <= 10000) {
            windowSamples.push(s);
        }
        if (ageMs >= 2000 && ageMs <= 12000 && ageMs > oldestAge) {
            oldestAge = ageMs;
            oldestFallback = s;
        }
    }

    let baseBid = 0;
    let baseAsk = 0;
    if (windowSamples.length > 0) {
        for (let i = 0; i < windowSamples.length; i++) {
            baseBid += Math.max(0, Number(windowSamples[i].limitBidUsd) || 0);
            baseAsk += Math.max(0, Number(windowSamples[i].limitAskUsd) || 0);
        }
        baseBid /= windowSamples.length;
        baseAsk /= windowSamples.length;
    } else if (oldestFallback) {
        baseBid = Math.max(0, Number(oldestFallback.limitBidUsd) || 0);
        baseAsk = Math.max(0, Number(oldestFallback.limitAskUsd) || 0);
    }

    const askWallDeltaPct =
        baseAsk > 0 ? clamp(((limitAskUsd - baseAsk) / Math.max(baseAsk, 1)) * 100, -95, 200) : 0;
    const bidWallDeltaPct =
        baseBid > 0 ? clamp(((limitBidUsd - baseBid) / Math.max(baseBid, 1)) * 100, -95, 200) : 0;

    let wallAction: WallActionState = 'BALANCED';
    let wallActionLabel = 'Walls Steady';

    if (askWallDeltaPct <= -22 && askWallDeltaPct < bidWallDeltaPct - 10) {
        wallAction = 'ASK_PULLING';
        wallActionLabel = `Ask Pulling ${Math.round(askWallDeltaPct)}%`;
    } else if (bidWallDeltaPct <= -22 && bidWallDeltaPct < askWallDeltaPct - 10) {
        wallAction = 'BID_PULLING';
        wallActionLabel = `Bid Pulling ${Math.round(bidWallDeltaPct)}%`;
    } else if (askWallDeltaPct >= 22 && aggressiveScore >= 12) {
        wallAction = 'ASK_RELOADING';
        wallActionLabel = `Ask Reload +${Math.round(askWallDeltaPct)}%`;
    } else if (bidWallDeltaPct >= 22 && aggressiveScore <= -12) {
        wallAction = 'BID_RELOADING';
        wallActionLabel = `Bid Reload +${Math.round(bidWallDeltaPct)}%`;
    }

    // 2. Whale Surge & 5s Velocity / Force Acceleration
    const trades = Array.isArray(params.trades) ? params.trades : [];
    const valid20s: Array<{ notional: number; side: 'buy' | 'sell' }> = [];
    let total20sUsd = 0;
    let fastBuyUsd = 0;
    let fastSellUsd = 0;
    let fastCount = 0;

    for (let i = 0; i < trades.length; i++) {
        const t = trades[i];
        if (!t) continue;
        const px = Number(t.price);
        const qty = Number(t.qty);
        if (!Number.isFinite(px) || !Number.isFinite(qty) || px <= 0 || qty <= 0) continue;
        if (t.side !== 'buy' && t.side !== 'sell') continue;
        const tsMs = normTimestampMs(Number(t.timestampMs), now);
        const ageMs = now - tsMs;
        if (ageMs > 20000) continue;

        const notional = px * qty;
        total20sUsd += notional;
        valid20s.push({ notional, side: t.side });

        if (ageMs <= 5000) {
            if (t.side === 'buy') fastBuyUsd += notional;
            else fastSellUsd += notional;
            fastCount++;
        }
    }

    const count20s = valid20s.length;
    const avgTradeUsd = total20sUsd / Math.max(1, count20s);
    const whaleThresh = clamp(avgTradeUsd * 4.0, 2500, 35000);

    let whaleBuyUsd = 0;
    let whaleSellUsd = 0;
    let whaleCount = 0;
    for (let i = 0; i < count20s; i++) {
        const item = valid20s[i];
        if (item.notional >= whaleThresh) {
            if (item.side === 'buy') whaleBuyUsd += item.notional;
            else whaleSellUsd += item.notional;
            whaleCount++;
        }
    }

    const whaleTotal = whaleBuyUsd + whaleSellUsd;
    const whaleBias =
        whaleTotal > 0
            ? clamp(((whaleBuyUsd - whaleSellUsd) / whaleTotal) * 100 * (whaleCount / (whaleCount + 1)), -100, 100)
            : 0;

    const fast5sUsd = fastBuyUsd + fastSellUsd;
    const fastAggScore =
        fast5sUsd > 0
            ? clamp(((fastBuyUsd - fastSellUsd) / fast5sUsd) * 100 * (fastCount / (fastCount + 2)), -100, 100)
            : 0;
    const forceAccel = count20s >= 4 ? clamp(fastAggScore - aggressiveScore, -100, 100) : 0;
    const tapeSpeedRatio =
        total20sUsd > 0 ? clamp((fast5sUsd / 5) / Math.max(total20sUsd / 20, 1), 0, 10) : 0;

    // 3. Candle Psychology (Effort vs. Result)
    const candleOpen = zc && Number.isFinite(zc.candleOpen) && (zc.candleOpen as number) > 0 ? (zc.candleOpen as number) : 0;
    const candleHigh = zc && Number.isFinite(zc.candleHigh) && (zc.candleHigh as number) > 0 ? (zc.candleHigh as number) : 0;
    const candleLow = zc && Number.isFinite(zc.candleLow) && (zc.candleLow as number) > 0 ? (zc.candleLow as number) : 0;
    const cRange = candleHigh > 0 && candleLow > 0 && candleHigh > candleLow ? candleHigh - candleLow : 0;

    let psychologyState: CandlePsychologyState = 'BALANCED';
    let psychologyGlyph = '◆';
    let psychologyLabel = 'BALANCED';
    let psychologyTone: 'bull' | 'bear' | 'warn' | 'neutral' = 'neutral';

    if (
        netScore >= 26 &&
        aggressiveScore >= 22 &&
        (wallAction === 'ASK_PULLING' || forceAccel >= 10 || tapeSpeedRatio >= 1.45 || whaleBias >= 30) &&
        (!candleOpen || currentPrice >= candleOpen - cRange * 0.15)
    ) {
        psychologyState = 'IGNITION_BULL';
        psychologyGlyph = '🔥';
        psychologyLabel = 'IGNITION UP';
        psychologyTone = 'bull';
    } else if (
        netScore <= -26 &&
        aggressiveScore <= -22 &&
        (wallAction === 'BID_PULLING' || forceAccel <= -10 || tapeSpeedRatio >= 1.45 || whaleBias <= -30) &&
        (!candleOpen || currentPrice <= candleOpen + cRange * 0.15)
    ) {
        psychologyState = 'IGNITION_BEAR';
        psychologyGlyph = '🔥';
        psychologyLabel = 'IGNITION DN';
        psychologyTone = 'bear';
    } else if (
        aggressiveScore <= -22 &&
        limitScore >= 20 &&
        (wallAction === 'BID_RELOADING' || (candleOpen ? currentPrice >= candleOpen - cRange * 0.25 : true))
    ) {
        psychologyState = 'TRAPPED_SELLERS';
        psychologyGlyph = '🪤';
        psychologyLabel = 'TRAPPED SELL';
        psychologyTone = 'bull';
    } else if (
        aggressiveScore >= 22 &&
        limitScore <= -20 &&
        (wallAction === 'ASK_RELOADING' || (candleOpen ? currentPrice <= candleOpen + cRange * 0.25 : true))
    ) {
        psychologyState = 'TRAPPED_BUYERS';
        psychologyGlyph = '🪤';
        psychologyLabel = 'TRAPPED BUY';
        psychologyTone = 'bear';
    } else if (params.regime === 'ABSORPTION_BULL' || wallAction === 'BID_RELOADING') {
        psychologyState = 'ABSORBING_BULL';
        psychologyGlyph = '🧲';
        psychologyLabel = 'BUY ABSORB';
        psychologyTone = 'bull';
    } else if (params.regime === 'ABSORPTION_BEAR' || wallAction === 'ASK_RELOADING') {
        psychologyState = 'ABSORBING_BEAR';
        psychologyGlyph = '🧲';
        psychologyLabel = 'SELL ABSORB';
        psychologyTone = 'bear';
    } else if (aggressiveScore >= 18 && forceAccel <= -22 && tapeSpeedRatio < 0.8) {
        psychologyState = 'FADING_BULL';
        psychologyGlyph = '💨';
        psychologyLabel = 'FADING UP';
        psychologyTone = 'warn';
    } else if (aggressiveScore <= -18 && forceAccel >= 22 && tapeSpeedRatio < 0.8) {
        psychologyState = 'FADING_BEAR';
        psychologyGlyph = '💨';
        psychologyLabel = 'FADING DN';
        psychologyTone = 'warn';
    }

    // 4. 5-Factor Pre-Breakout Probability Gauge (15..85%)
    const forcePts = clamp(netScore * 0.12 + forceAccel * 0.06, -16, 16);
    const wallPts = clamp((bidWallDeltaPct - askWallDeltaPct) * 0.14, -9, 9);

    let hugPts = 0;
    if (
        zc &&
        Number.isFinite(zc.top) &&
        Number.isFinite(zc.bottom) &&
        zc.top > zc.bottom &&
        currentPrice > 0
    ) {
        const pos = clamp((currentPrice - zc.bottom) / (zc.top - zc.bottom), -0.2, 1.2);
        hugPts = clamp((pos - 0.5) * 16, -8, 8);
        if (psychologyState === 'ABSORBING_BEAR' && pos > 0.5) {
            hugPts *= 0.25;
        } else if (psychologyState === 'ABSORBING_BULL' && pos < 0.5) {
            hugPts *= 0.25;
        }
    }

    const whalePts = clamp(whaleBias * 0.07 * (tapeSpeedRatio >= 1.5 ? 1.2 : 1.0), -7, 7);

    const isSqueezing = Boolean(zc?.isSqueezing || (Number.isFinite(zc?.squeezeScore) && (zc!.squeezeScore as number) >= 70));
    const htfPts =
        zc?.htfBias === 'bullish'
            ? isSqueezing
                ? 5
                : 3
            : zc?.htfBias === 'bearish'
                ? isSqueezing
                    ? -5
                    : -3
                : 0;

    const breakoutUpProb = Math.round(clamp(50 + forcePts + wallPts + hugPts + whalePts + htfPts, 15, 85));
    const breakdownDownProb = 100 - breakoutUpProb;
    const preBreakoutDirection: 'up' | 'down' | 'neutral' =
        breakoutUpProb >= 60 ? 'up' : breakdownDownProb >= 60 ? 'down' : 'neutral';
    const preBreakoutConfidence = Math.round(clamp(Math.abs(breakoutUpProb - 50) * 2.85, 0, 100));
    const preBreakoutLabel =
        preBreakoutDirection === 'up'
            ? `⚡ PRE-BRK UP ${breakoutUpProb}%`
            : preBreakoutDirection === 'down'
                ? `⚡ PRE-BKD DN ${breakdownDownProb}%`
                : `COILING ${breakoutUpProb}/${breakdownDownProb}%`;

    const earlyIgnitionReady =
        (breakoutUpProb >= 72 && (psychologyState === 'IGNITION_BULL' || psychologyState === 'TRAPPED_SELLERS')) ||
        (breakdownDownProb >= 72 && (psychologyState === 'IGNITION_BEAR' || psychologyState === 'TRAPPED_BUYERS'));

    // 5. Ranked Top 3 Concise Reasons ordered by factor magnitude
    const reasonCandidates: Array<{ mag: number; text: string }> = [];

    if (wallAction !== 'BALANCED') {
        reasonCandidates.push({ mag: Math.abs(wallPts) + 3, text: wallActionLabel });
    } else if (Math.abs(wallPts) >= 3) {
        reasonCandidates.push({
            mag: Math.abs(wallPts),
            text: wallPts > 0 ? 'Bid Depth Building' : 'Ask Depth Building',
        });
    }

    if (psychologyState === 'TRAPPED_SELLERS') {
        reasonCandidates.push({ mag: 10, text: 'Trapped Sellers' });
    } else if (psychologyState === 'TRAPPED_BUYERS') {
        reasonCandidates.push({ mag: 10, text: 'Trapped Buyers' });
    } else if (psychologyState === 'FADING_BULL') {
        reasonCandidates.push({ mag: 8, text: 'Buying Fading' });
    } else if (psychologyState === 'FADING_BEAR') {
        reasonCandidates.push({ mag: 8, text: 'Selling Fading' });
    }

    if (Math.abs(whalePts) >= 1.8) {
        const speedTag = tapeSpeedRatio >= 1.25 ? ` ${tapeSpeedRatio.toFixed(1)}x` : '';
        reasonCandidates.push({
            mag: Math.abs(whalePts) + 1.5,
            text: `${whaleBias > 0 ? 'Whale Buy' : 'Whale Sell'}${speedTag}`,
        });
    }

    if (Math.abs(forcePts) >= 3.5) {
        const accelTag = Math.abs(forceAccel) >= 10 ? ` ${fmtSigned(forceAccel)}` : '';
        reasonCandidates.push({
            mag: Math.abs(forcePts),
            text: `${forcePts > 0 ? 'Buyer Surge' : 'Seller Surge'}${accelTag}`,
        });
    }

    if (Math.abs(hugPts) >= 2.5) {
        reasonCandidates.push({
            mag: Math.abs(hugPts),
            text: hugPts > 0 ? 'Upper Hug' : 'Lower Hug',
        });
    }

    if (Math.abs(htfPts) >= 3) {
        reasonCandidates.push({
            mag: Math.abs(htfPts),
            text: `${isSqueezing ? 'Squeeze + ' : ''}HTF ${htfPts > 0 ? 'Bull' : 'Bear'}`,
        });
    }

    reasonCandidates.sort((a, b) => b.mag - a.mag);
    const reasons: string[] = [];
    for (let i = 0; i < reasonCandidates.length && reasons.length < 3; i++) {
        if (!reasons.includes(reasonCandidates[i].text)) {
            reasons.push(reasonCandidates[i].text);
        }
    }

    return {
        askWallDeltaPct: round1(askWallDeltaPct),
        bidWallDeltaPct: round1(bidWallDeltaPct),
        wallAction,
        wallActionLabel,
        forceAccel: round1(forceAccel),
        tapeSpeedRatio: round2(tapeSpeedRatio),
        whaleBuyUsd: Math.round(whaleBuyUsd),
        whaleSellUsd: Math.round(whaleSellUsd),
        whaleBias: round1(whaleBias),
        psychologyState,
        psychologyGlyph,
        psychologyLabel,
        psychologyTone,
        breakoutUpProb,
        breakdownDownProb,
        preBreakoutDirection,
        preBreakoutLabel,
        preBreakoutConfidence,
        reasons,
        earlyIgnitionReady,
    };
}
