/**
 * Footprint X-Ray Breakout Confirmation & Trap Veto Engine
 * ========================================================
 * Lightweight, pure tick-cluster engine + breakout X-Ray evaluator:
 * - Maintains a compact 4-bar real tick-cluster Footprint buffer directly from live `@aggTrade`
 *   batches so Trading Zone Footprint X-Ray works even when the full Footprint chart overlay is OFF.
 * - Detects 300%+ diagonal stacked buy/sell imbalances, Trapped POC vs. Healthy Base/Top POC,
 *   Delta Finish % (vs. delta bleed), and Unfinished Auctions on candle extremes.
 * - Strictly refuses to score or veto estimated OHLCV footprints (`isRealCluster !== true`).
 * - Uses strictly BMP-safe canvas glyphs (`◆`, `⚠`, `◇`) — zero non-BMP emoji tofu boxes.
 *
 * Designed for 100% mathematical parity with `backend/app/services/footprint_breakout_service.py`.
 */

import type { FootprintCandleData, FootprintDataTick } from '@/components/features/market/FootprintRenderer';
import type { LiveForceTradeSample } from './liveOrderFlowForce';
import { computeAdaptivePriceStep, snapPriceToStep } from './orderflowMath';

export type FootprintBreakoutVerdictKind =
    | 'FP_VERIFIED_BULL'
    | 'FP_VERIFIED_BEAR'
    | 'FP_TRAP_BULL'
    | 'FP_TRAP_BEAR'
    | 'FP_WEAK'
    | 'FP_NEUTRAL';

export type FootprintPocPosition =
    | 'healthy_base'
    | 'healthy_top'
    | 'mid'
    | 'trapped_top'
    | 'trapped_bottom';

export interface FootprintBreakoutVerdict {
    isRealCluster: boolean;
    barTime: number;
    verdict: FootprintBreakoutVerdictKind;
    badgeLabel: string;
    shortCanvasLabel: string;
    tone: 'bull' | 'bear' | 'trap' | 'warn' | 'neutral';
    scoreAdj: number;
    biasAdj: number;
    vetoBreakout: boolean;
    vetoBreakdown: boolean;
    stackedBuyCount: number;
    stackedSellCount: number;
    pocPrice: number;
    pocPosition: FootprintPocPosition;
    totalDelta: number;
    maxDelta: number;
    minDelta: number;
    deltaFinishPct: number;
    hasUnfinishedHigh: boolean;
    hasUnfinishedLow: boolean;
    retestAnchorPrice: number | null;
    tradeCount: number;
    reasons: string[];
    updatedAt: number;
}

export interface LiveFootprintClusterEngine {
    ingestTrades(trades: LiveForceTradeSample[], barDurationSec: number): void;
    getRecentCandles(): FootprintCandleData[];
    reset(): void;
}

interface InternalBin {
    price: number;
    bidVolume: number;
    askVolume: number;
}

interface InternalBarBucket {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    tickStep: number;
    totalDelta: number;
    maxDelta: number;
    minDelta: number;
    totalVolume: number;
    tradeCount: number;
    bins: Map<number, InternalBin>;
}

interface AugmentedFootprintCandle extends FootprintCandleData {
    tradeCount?: number;
}

const IMBALANCE_RATIO = 3.0;
const MIN_IMBALANCE_ROW_SHARE = 0.015;
const UNFINISHED_POC_SHARE = 0.02;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const normSec = (t: number): number => (t > 10_000_000_000 ? Math.floor(t / 1000) : Math.floor(t));

const normMs = (t: number, fallbackMs: number): number => {
    if (!Number.isFinite(t) || t <= 0) return fallbackMs;
    return t < 10_000_000_000 ? t * 1000 : t;
};

function enrichTicks(rawTicks: FootprintDataTick[], totalVolume: number): {
    ticks: FootprintDataTick[];
    pocPrice: number;
    pocRowVol: number;
    stackedBuyCount: number;
    stackedSellCount: number;
    bestBuyRunMid: number | null;
    bestSellRunMid: number | null;
    hasUnfinishedHigh: boolean;
    hasUnfinishedLow: boolean;
} {
    const sorted = rawTicks
        .filter((t) => t && Number.isFinite(t.price) && t.price > 0)
        .map((t) => ({
            ...t,
            bidVolume: Number.isFinite(t.bidVolume) && t.bidVolume > 0 ? t.bidVolume : 0,
            askVolume: Number.isFinite(t.askVolume) && t.askVolume > 0 ? t.askVolume : 0,
            isImbalance: false,
            imbalanceType: undefined as 'bid' | 'ask' | undefined,
            isAskImbalance: false,
            isBidImbalance: false,
            isStackedImbalance: false,
            isUnfinishedAuction: false,
        }))
        .sort((a, b) => a.price - b.price);

    const len = sorted.length;
    if (len === 0) {
        return {
            ticks: [],
            pocPrice: 0,
            pocRowVol: 0,
            stackedBuyCount: 0,
            stackedSellCount: 0,
            bestBuyRunMid: null,
            bestSellRunMid: null,
            hasUnfinishedHigh: false,
            hasUnfinishedLow: false,
        };
    }

    let pocPrice = sorted[0].price;
    let pocRowVol = -1;
    let computedVol = 0;
    for (let i = 0; i < len; i++) {
        const rowVol = sorted[i].bidVolume + sorted[i].askVolume;
        computedVol += rowVol;
        if (rowVol > pocRowVol) {
            pocRowVol = rowVol;
            pocPrice = sorted[i].price;
        }
    }

    const effTotalVol = totalVolume > 0 ? totalVolume : computedVol;
    const minRowVol = effTotalVol * MIN_IMBALANCE_ROW_SHARE;

    // 300%+ diagonal imbalances:
    // - Ask (buy) imbalance: ticks[i].askVolume >= ticks[i - 1].bidVolume * 3.0
    // - Bid (sell) imbalance: ticks[i].bidVolume >= ticks[i + 1].askVolume * 3.0
    for (let i = 0; i < len; i++) {
        if (i >= 1) {
            const askV = sorted[i].askVolume;
            const diagBidV = sorted[i - 1].bidVolume;
            if (askV >= minRowVol && askV >= diagBidV * IMBALANCE_RATIO) {
                sorted[i].isAskImbalance = true;
                sorted[i].isImbalance = true;
                sorted[i].imbalanceType = 'ask';
            }
        }
        if (i < len - 1) {
            const bidV = sorted[i].bidVolume;
            const diagAskV = sorted[i + 1].askVolume;
            if (bidV >= minRowVol && bidV >= diagAskV * IMBALANCE_RATIO) {
                sorted[i].isBidImbalance = true;
                sorted[i].isImbalance = true;
                if (!sorted[i].imbalanceType) {
                    sorted[i].imbalanceType = 'bid';
                }
            }
        }
    }

    // Track longest contiguous stacked ask (buy) and bid (sell) imbalance runs
    let stackedBuyCount = 0;
    let bestBuyRunMid: number | null = null;
    let bestBuyRunVol = -1;

    let runStart = -1;
    for (let i = 0; i <= len; i++) {
        if (i < len && sorted[i].isAskImbalance) {
            if (runStart < 0) runStart = i;
        } else if (runStart >= 0) {
            const runLen = i - runStart;
            if (runLen >= 3) {
                for (let k = runStart; k < i; k++) sorted[k].isStackedImbalance = true;
            }
            if (runLen >= 2) {
                let runVol = 0;
                for (let k = runStart; k < i; k++) runVol += sorted[k].askVolume;
                if (runLen > stackedBuyCount || (runLen === stackedBuyCount && runVol > bestBuyRunVol)) {
                    bestBuyRunVol = runVol;
                    bestBuyRunMid = (sorted[runStart].price + sorted[i - 1].price) * 0.5;
                }
            }
            if (runLen > stackedBuyCount) stackedBuyCount = runLen;
            runStart = -1;
        }
    }

    let stackedSellCount = 0;
    let bestSellRunMid: number | null = null;
    let bestSellRunVol = -1;

    runStart = -1;
    for (let i = 0; i <= len; i++) {
        if (i < len && sorted[i].isBidImbalance) {
            if (runStart < 0) runStart = i;
        } else if (runStart >= 0) {
            const runLen = i - runStart;
            if (runLen >= 3) {
                for (let k = runStart; k < i; k++) sorted[k].isStackedImbalance = true;
            }
            if (runLen >= 2) {
                let runVol = 0;
                for (let k = runStart; k < i; k++) runVol += sorted[k].bidVolume;
                if (runLen > stackedSellCount || (runLen === stackedSellCount && runVol > bestSellRunVol)) {
                    bestSellRunVol = runVol;
                    bestSellRunMid = (sorted[runStart].price + sorted[i - 1].price) * 0.5;
                }
            }
            if (runLen > stackedSellCount) stackedSellCount = runLen;
            runStart = -1;
        }
    }

    // Unfinished auctions on candle high/low extremes (both bid & ask active >= 2% of POC row vol)
    const minUnfinishedVol = Math.max(0, pocRowVol * UNFINISHED_POC_SHARE);
    const lowTick = sorted[0];
    const highTick = sorted[len - 1];
    const hasUnfinishedLow =
        len >= 2 &&
        lowTick.bidVolume > 0 &&
        lowTick.askVolume > 0 &&
        Math.min(lowTick.bidVolume, lowTick.askVolume) >= minUnfinishedVol;
    const hasUnfinishedHigh =
        len >= 2 &&
        highTick.bidVolume > 0 &&
        highTick.askVolume > 0 &&
        Math.min(highTick.bidVolume, highTick.askVolume) >= minUnfinishedVol;

    if (hasUnfinishedLow) lowTick.isUnfinishedAuction = true;
    if (hasUnfinishedHigh) highTick.isUnfinishedAuction = true;

    return {
        ticks: sorted,
        pocPrice,
        pocRowVol,
        stackedBuyCount,
        stackedSellCount,
        bestBuyRunMid,
        bestSellRunMid,
        hasUnfinishedHigh,
        hasUnfinishedLow,
    };
}

export function createLiveFootprintClusterEngine(maxBars: number = 4): LiveFootprintClusterEngine {
    const cap = clamp(Math.floor(maxBars) || 4, 2, 12);
    const buckets = new Map<number, InternalBarBucket>();

    const pruneBuckets = () => {
        if (buckets.size <= cap) return;
        const times = Array.from(buckets.keys()).sort((a, b) => a - b);
        const removeCount = times.length - cap;
        for (let i = 0; i < removeCount; i++) {
            buckets.delete(times[i]);
        }
    };

    return {
        ingestTrades(trades, barDurationSec) {
            if (!Array.isArray(trades) || trades.length === 0) return;
            const barSec = Number.isFinite(barDurationSec) && barDurationSec >= 1 ? Math.floor(barDurationSec) : 60;
            const fallbackNow = Date.now();

            for (let i = 0; i < trades.length; i++) {
                const t = trades[i];
                if (!t) continue;
                const price = Number(t.price);
                const qty = Number(t.qty);
                if (!Number.isFinite(price) || !Number.isFinite(qty) || price <= 0 || qty <= 0) continue;
                if (t.side !== 'buy' && t.side !== 'sell') continue;

                const tsMs = normMs(Number(t.timestampMs), fallbackNow);
                const barTime = Math.floor(tsMs / 1000 / barSec) * barSec;

                let bucket = buckets.get(barTime);
                if (!bucket) {
                    const tickStep = computeAdaptivePriceStep(price, 0.0004);
                    bucket = {
                        time: barTime,
                        open: price,
                        high: price,
                        low: price,
                        close: price,
                        tickStep,
                        totalDelta: 0,
                        maxDelta: 0,
                        minDelta: 0,
                        totalVolume: 0,
                        tradeCount: 0,
                        bins: new Map<number, InternalBin>(),
                    };
                    buckets.set(barTime, bucket);
                } else {
                    if (price > bucket.high) bucket.high = price;
                    if (price < bucket.low) bucket.low = price;
                    bucket.close = price;
                }

                const snappedPrice = snapPriceToStep(price, bucket.tickStep, 'floor');
                let bin = bucket.bins.get(snappedPrice);
                if (!bin) {
                    bin = { price: snappedPrice, bidVolume: 0, askVolume: 0 };
                    bucket.bins.set(snappedPrice, bin);
                }

                if (t.side === 'buy') {
                    bin.askVolume += qty;
                    bucket.totalDelta += qty;
                } else {
                    bin.bidVolume += qty;
                    bucket.totalDelta -= qty;
                }

                if (bucket.totalDelta > bucket.maxDelta) bucket.maxDelta = bucket.totalDelta;
                if (bucket.totalDelta < bucket.minDelta) bucket.minDelta = bucket.totalDelta;
                bucket.totalVolume += qty;
                bucket.tradeCount++;
            }

            pruneBuckets();
        },

        getRecentCandles(): FootprintCandleData[] {
            if (buckets.size === 0) return [];
            const sortedTimes = Array.from(buckets.keys()).sort((a, b) => a - b);
            const result: AugmentedFootprintCandle[] = [];

            for (let i = 0; i < sortedTimes.length; i++) {
                const b = buckets.get(sortedTimes[i]);
                if (!b || b.bins.size === 0) continue;
                const rawTicks: FootprintDataTick[] = Array.from(b.bins.values()).map((bin) => ({
                    price: bin.price,
                    bidVolume: bin.bidVolume,
                    askVolume: bin.askVolume,
                }));
                const enriched = enrichTicks(rawTicks, b.totalVolume);
                result.push({
                    time: b.time,
                    open: b.open,
                    high: b.high,
                    low: b.low,
                    close: b.close,
                    pocPrice: enriched.pocPrice,
                    totalDelta: b.totalDelta,
                    maxDelta: b.maxDelta,
                    minDelta: b.minDelta,
                    totalVolume: b.totalVolume,
                    isRealCluster: b.tradeCount >= 6,
                    tickStep: b.tickStep,
                    ticks: enriched.ticks,
                    tradeCount: b.tradeCount,
                });
            }

            return result;
        },

        reset() {
            buckets.clear();
        },
    };
}

export function evaluateFootprintBreakout(params: {
    footprintCandles: FootprintCandleData[];
    zoneState: string;
    activeZone?: { top: number; bottom: number; equilibrium?: number } | null;
    evaluatedBarTime?: number;
    nowMs?: number;
}): FootprintBreakoutVerdict | null {
    const candles = Array.isArray(params.footprintCandles) ? params.footprintCandles : [];
    const now = Number.isFinite(params.nowMs) && (params.nowMs as number) > 0 ? (params.nowMs as number) : Date.now();

    // STRICT GUARD: Only evaluate candles with genuine tick-level clusters (`isRealCluster === true`)
    const realCandles = candles.filter(
        (c) => c && c.isRealCluster === true && Array.isArray(c.ticks) && c.ticks.length >= 2
    );
    if (realCandles.length === 0) return null;

    let target: AugmentedFootprintCandle | null = null;
    if (Number.isFinite(params.evaluatedBarTime) && (params.evaluatedBarTime as number) > 0) {
        const wantedSec = normSec(params.evaluatedBarTime as number);
        for (let i = realCandles.length - 1; i >= 0; i--) {
            if (normSec(Number(realCandles[i].time)) === wantedSec) {
                target = realCandles[i] as AugmentedFootprintCandle;
                break;
            }
        }
    }
    if (!target) {
        // Fallback to latest real cluster candle by timestamp
        target = realCandles.reduce((best, cur) =>
            normSec(Number(cur.time)) >= normSec(Number(best.time)) ? cur : best
        ) as AugmentedFootprintCandle;
    }

    let computedVol = 0;
    let computedDelta = 0;
    for (let i = 0; i < target.ticks.length; i++) {
        const tk = target.ticks[i];
        const bV = Number.isFinite(tk.bidVolume) && tk.bidVolume > 0 ? tk.bidVolume : 0;
        const aV = Number.isFinite(tk.askVolume) && tk.askVolume > 0 ? tk.askVolume : 0;
        computedVol += bV + aV;
        computedDelta += aV - bV;
    }

    const totalVolume =
        Number.isFinite(target.totalVolume) && (target.totalVolume as number) > 0
            ? (target.totalVolume as number)
            : computedVol;
    if (!Number.isFinite(totalVolume) || totalVolume <= 0) return null;

    const enriched = enrichTicks(target.ticks, totalVolume);
    if (enriched.ticks.length < 2) return null;

    const pocPrice =
        Number.isFinite(target.pocPrice) && (target.pocPrice as number) > 0
            ? (target.pocPrice as number)
            : enriched.pocPrice;

    const tickLow = enriched.ticks[0].price;
    const tickHigh = enriched.ticks[enriched.ticks.length - 1].price;
    const high = Number.isFinite(target.high) && target.high > 0 ? Math.max(target.high, tickHigh) : tickHigh;
    const low = Number.isFinite(target.low) && target.low > 0 ? Math.min(target.low, tickLow) : tickLow;
    const close =
        Number.isFinite(target.close) && (target.close as number) > 0
            ? (target.close as number)
            : (high + low) * 0.5;

    const totalDelta = Number.isFinite(target.totalDelta) ? (target.totalDelta as number) : computedDelta;
    const maxDelta = Number.isFinite(target.maxDelta)
        ? Math.max(target.maxDelta as number, totalDelta)
        : Math.max(0, totalDelta);
    const minDelta = Number.isFinite(target.minDelta)
        ? Math.min(target.minDelta as number, totalDelta)
        : Math.min(0, totalDelta);

    const { stackedBuyCount, stackedSellCount, bestBuyRunMid, bestSellRunMid, hasUnfinishedHigh, hasUnfinishedLow } =
        enriched;

    // 1. Determine directional context & Candle POC Position Psychology
    const eps = Math.max(1e-12, Math.abs(close) * 1e-9);
    const barSpan = Math.max(high - low, eps);
    const state = String(params.zoneState || 'CONSOLIDATING');
    const isBullContext =
        state === 'BREAKOUT_CONFIRMED' || state === 'TESTING_UPPER' || state === 'FAKEOUT_BEAR_TRAP';
    const isBearContext =
        state === 'BREAKDOWN_CONFIRMED' || state === 'TESTING_LOWER' || state === 'FAKEOUT_BULL_TRAP';

    const relPoc = clamp((pocPrice - low) / barSpan, 0, 1);

    let pocPosition: FootprintPocPosition = 'mid';
    if (relPoc >= 0.72 && close < pocPrice && (isBullContext || (!isBearContext && totalDelta >= 0))) {
        pocPosition = 'trapped_top';
    } else if (relPoc <= 0.28 && close > pocPrice && (isBearContext || (!isBullContext && totalDelta <= 0))) {
        pocPosition = 'trapped_bottom';
    } else if (relPoc <= 0.45 && close >= pocPrice) {
        pocPosition = 'healthy_base';
    } else if (relPoc >= 0.55 && close <= pocPrice) {
        pocPosition = 'healthy_top';
    }

    // 2. Delta Finish % (measure directional delta retention vs. delta bleed / sign flip)
    let deltaFinishPct = 0;
    if (isBullContext || (!isBearContext && totalDelta >= 0)) {
        deltaFinishPct = maxDelta > 0 && totalDelta > 0 ? clamp(Math.round((totalDelta / maxDelta) * 100), 0, 100) : 0;
    } else {
        deltaFinishPct =
            minDelta < 0 && totalDelta < 0 ? clamp(Math.round((-totalDelta / Math.abs(minDelta)) * 100), 0, 100) : 0;
    }

    // 3. Retest Anchor Price (strongest stacked imbalance zone midpoint, else POC)
    let retestAnchorPrice: number | null = pocPrice > 0 ? pocPrice : null;
    if (isBullContext && bestBuyRunMid !== null) {
        retestAnchorPrice = bestBuyRunMid;
    } else if (isBearContext && bestSellRunMid !== null) {
        retestAnchorPrice = bestSellRunMid;
    } else if (!isBullContext && !isBearContext) {
        if (stackedBuyCount >= stackedSellCount && bestBuyRunMid !== null) {
            retestAnchorPrice = bestBuyRunMid;
        } else if (bestSellRunMid !== null) {
            retestAnchorPrice = bestSellRunMid;
        }
    }

    // 4. Verdict Classification (strictly BMP-safe canvas labels)
    let verdict: FootprintBreakoutVerdictKind = 'FP_NEUTRAL';
    let badgeLabel = '◆ FP ACTIVE';
    let shortCanvasLabel = '◆ FP ACTIVE';
    let tone: 'bull' | 'bear' | 'trap' | 'warn' | 'neutral' = 'neutral';
    let scoreAdj = 0;
    let biasAdj = 0;
    let vetoBreakout = false;
    let vetoBreakdown = false;

    if (isBullContext) {
        if (
            (pocPosition === 'trapped_top' && deltaFinishPct < 55) ||
            (deltaFinishPct < 35 && maxDelta > 0 && stackedSellCount >= 2)
        ) {
            verdict = 'FP_TRAP_BULL';
            badgeLabel = '⚠ FP TRAP VETO';
            shortCanvasLabel = '⚠ TRAPPED POC';
            tone = 'trap';
            scoreAdj = -15;
            biasAdj = -8;
            vetoBreakout = true;
        } else if (
            (stackedBuyCount >= 3 && deltaFinishPct >= 70 && pocPosition !== 'trapped_top') ||
            (stackedBuyCount >= 2 && pocPosition === 'healthy_base' && deltaFinishPct >= 78)
        ) {
            verdict = 'FP_VERIFIED_BULL';
            badgeLabel = '◆ FP VERIFIED';
            shortCanvasLabel = '◆ FP VERIFIED';
            tone = 'bull';
            scoreAdj = stackedBuyCount >= 3 && deltaFinishPct >= 82 ? 15 : 12;
            biasAdj = 6;
        } else if (stackedBuyCount === 0 && deltaFinishPct < 55 && !hasUnfinishedHigh) {
            verdict = 'FP_WEAK';
            badgeLabel = '◇ FP WEAK';
            shortCanvasLabel = '◇ FP WEAK';
            tone = 'warn';
            scoreAdj = -5;
            biasAdj = -2;
        }
    } else if (isBearContext) {
        if (
            (pocPosition === 'trapped_bottom' && deltaFinishPct < 55) ||
            (deltaFinishPct < 35 && minDelta < 0 && stackedBuyCount >= 2)
        ) {
            verdict = 'FP_TRAP_BEAR';
            badgeLabel = '⚠ FP TRAP VETO';
            shortCanvasLabel = '⚠ TRAPPED POC';
            tone = 'trap';
            scoreAdj = -15;
            biasAdj = 8;
            vetoBreakdown = true;
        } else if (
            (stackedSellCount >= 3 && deltaFinishPct >= 70 && pocPosition !== 'trapped_bottom') ||
            (stackedSellCount >= 2 && pocPosition === 'healthy_top' && deltaFinishPct >= 78)
        ) {
            verdict = 'FP_VERIFIED_BEAR';
            badgeLabel = '◆ FP VERIFIED';
            shortCanvasLabel = '◆ FP VERIFIED';
            tone = 'bear';
            scoreAdj = stackedSellCount >= 3 && deltaFinishPct >= 82 ? 15 : 12;
            biasAdj = -6;
        } else if (stackedSellCount === 0 && deltaFinishPct < 55 && !hasUnfinishedLow) {
            verdict = 'FP_WEAK';
            badgeLabel = '◇ FP WEAK';
            shortCanvasLabel = '◇ FP WEAK';
            tone = 'warn';
            scoreAdj = -5;
            biasAdj = 2;
        }
    } else {
        // Consolidating / Neutral context
        if (stackedBuyCount >= 3 && deltaFinishPct >= 75 && totalDelta > 0) {
            verdict = 'FP_VERIFIED_BULL';
            badgeLabel = '◆ FP VERIFIED';
            shortCanvasLabel = '◆ FP VERIFIED';
            tone = 'bull';
            scoreAdj = 6;
            biasAdj = 4;
        } else if (stackedSellCount >= 3 && deltaFinishPct >= 75 && totalDelta < 0) {
            verdict = 'FP_VERIFIED_BEAR';
            badgeLabel = '◆ FP VERIFIED';
            shortCanvasLabel = '◆ FP VERIFIED';
            tone = 'bear';
            scoreAdj = 6;
            biasAdj = -4;
        }
    }

    // 5. Top 3 Concise Reasons
    const reasons: string[] = [];
    if (verdict === 'FP_TRAP_BULL' || verdict === 'FP_TRAP_BEAR') {
        if (pocPosition === 'trapped_top') reasons.push('Trapped Top POC');
        else if (pocPosition === 'trapped_bottom') reasons.push('Trapped Bottom POC');
        if (deltaFinishPct < 55) reasons.push(`Delta Bleed ${deltaFinishPct}%`);
        if (verdict === 'FP_TRAP_BULL' && stackedSellCount >= 2) reasons.push(`${stackedSellCount}x Stacked Sell`);
        if (verdict === 'FP_TRAP_BEAR' && stackedBuyCount >= 2) reasons.push(`${stackedBuyCount}x Stacked Buy`);
    } else {
        if (stackedBuyCount >= 2 && (isBullContext || stackedBuyCount >= stackedSellCount)) {
            reasons.push(`${stackedBuyCount}x Stacked Buy`);
        } else if (stackedSellCount >= 2) {
            reasons.push(`${stackedSellCount}x Stacked Sell`);
        }

        if (pocPosition === 'healthy_base') reasons.push('Healthy Base POC');
        else if (pocPosition === 'healthy_top') reasons.push('Healthy Top POC');
        else if (pocPosition === 'trapped_top') reasons.push('Trapped Top POC');
        else if (pocPosition === 'trapped_bottom') reasons.push('Trapped Bottom POC');

        if (deltaFinishPct >= 70) {
            reasons.push(`Delta Finish ${deltaFinishPct}%`);
        } else if (deltaFinishPct < 55) {
            reasons.push(`Delta Bleed ${deltaFinishPct}%`);
        }

        if (hasUnfinishedHigh && reasons.length < 3) reasons.push('Unfinished High');
        if (hasUnfinishedLow && reasons.length < 3) reasons.push('Unfinished Low');
    }

    const tradeCount =
        Number.isFinite(target.tradeCount) && (target.tradeCount as number) > 0
            ? (target.tradeCount as number)
            : enriched.ticks.length;

    return {
        isRealCluster: true,
        barTime: normSec(Number(target.time)),
        verdict,
        badgeLabel,
        shortCanvasLabel,
        tone,
        scoreAdj,
        biasAdj,
        vetoBreakout,
        vetoBreakdown,
        stackedBuyCount,
        stackedSellCount,
        pocPrice,
        pocPosition,
        totalDelta: Number(totalDelta.toFixed(4)),
        maxDelta: Number(maxDelta.toFixed(4)),
        minDelta: Number(minDelta.toFixed(4)),
        deltaFinishPct,
        hasUnfinishedHigh,
        hasUnfinishedLow,
        retestAnchorPrice,
        tradeCount,
        reasons: reasons.slice(0, 3),
        updatedAt: now,
    };
}
