/**
 * Auto Trading Zone & Breakout/Breakdown Pro Engine
 * =================================================
 * Universal institutional-grade quant engine (OHLCV core + optional L2 Orderbook confluence):
 * - Auto-detects the active Current Trading Zone (Consolidation / Accumulation / Distribution)
 *   using pivot clustering, body-anchored percentiles, and OHLCV Volume Profile (VAH / POC / VAL).
 * - Anchors pre-breakout consolidation boxes for up to 16 bars on confirmed closed-bar breaks so
 *   active breakouts are not erased or repainted on bar 5.
 * - Supports closed-candle confirmation (`confirmOnClose`) with live forming-bar preview state.
 * - Measures Volatility Compression / Squeeze (BB vs KC + ATR contraction) for Pre-Breakout Coiling warnings.
 * - Projects ATR-buffered Breakout Zone (above) & Breakdown Zone (below) with Measured Move TP1/TP2 targets.
 * - Classifies Real Breakouts/Breakdowns vs. Fakeout Liquidity Sweep Traps with 0-100% Confirmation Score.
 * - Extracts up to 3 prior broken Historical Zones and supports Multi-Timeframe (MTF) Zone Confluence.
 */

import type { OrderFlowFusionSummary } from './tradingZoneOrderFlowFusion';
import type { SpikeHazardResult } from './spikeHazardEngine';

export type TradingZoneSensitivity = 'tight' | 'balanced' | 'wide';

export type TradingZoneState =
    | 'CONSOLIDATING'
    | 'COILING'
    | 'TESTING_UPPER'
    | 'TESTING_LOWER'
    | 'BREAKOUT_CONFIRMED'
    | 'BREAKDOWN_CONFIRMED'
    | 'FAKEOUT_BULL_TRAP'
    | 'FAKEOUT_BEAR_TRAP'
    | 'TRENDING_EXPANSION';

export type TradingZoneEventKind =
    | 'BREAKOUT'
    | 'BREAKDOWN'
    | 'FAKEOUT_BULL_TRAP'
    | 'FAKEOUT_BEAR_TRAP'
    | 'COILING';

export interface TradingZoneCandle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface TradingZoneOrderbookInput {
    bids?: Array<{ price?: number; size?: number } | [number, number]>;
    asks?: Array<{ price?: number; size?: number } | [number, number]>;
    walls?: Array<{ price?: number; type?: string; side?: string; size?: number; notional_usd?: number }>;
}

export interface TradingZoneBand {
    top: number;
    bottom: number;
    triggerPrice: number;
}

export interface TradingZoneTargets {
    tp1: number;
    tp2: number;
    invalidation: number;
    rrTp1: number;
    rrTp2: number;
}

export interface TradingZoneEvent {
    time: number;
    barIndex: number;
    kind: TradingZoneEventKind;
    side: 'bull' | 'bear' | 'neutral';
    price: number;
    confidence: number;
    volumeRatio: number;
    label: string;
    reason: string;
}

export interface TradingZoneBox {
    startIndex: number;
    endIndex: number;
    startTime: number;
    endTime: number;
    durationBars: number;
    top: number;
    bottom: number;
    upperBandBottom: number;
    lowerBandTop: number;
    equilibrium: number;
    poc: number;
    vah: number;
    val: number;
    volumeProfileBins?: number[];
    widthPct: number;
    upperTouches: number;
    lowerTouches: number;
    containmentPct: number;
    qualityScore: number;
    resolution?: 'BREAKOUT' | 'BREAKDOWN' | 'ACTIVE';
}

export interface TradingZoneL2Confluence {
    active: boolean;
    bidWallUsd: number;
    askWallUsd: number;
    imbalancePct: number; // -100 (heavy sell wall resistance) to +100 (heavy buy wall support)
    biasLabel: 'BULLISH_WALLS' | 'BEARISH_WALLS' | 'BALANCED' | 'OFFLINE';
}

export interface TradingZoneMtfConfluence {
    timeframe: string;
    state: TradingZoneState;
    zoneTop: number;
    zoneBottom: number;
    poc: number;
    biasPct: number;
    alignment: 'ALIGNED_BULL' | 'ALIGNED_BEAR' | 'HTF_BLOCKED' | 'NEUTRAL';
    summary: string;
}

export interface TradingZoneResult {
    state: TradingZoneState;
    stateLabel: string;
    currentPrice: number;
    atr: number;
    efficiencyRatio: number;
    squeezeScore: number; // 0-100 volatility compression
    isSqueezing: boolean;
    biasPct: number; // 0-100 (>55 bull, <45 bear)
    biasDirection: 'bullish' | 'bearish' | 'neutral';
    confirmationScore: number; // 0-100 breakout/breakdown quality score
    volumeRatio: number;
    pricePositionPct: number; // 0 = zoneBottom, 100 = zoneTop (can exceed <0 or >100 on breakout)
    activeZone: TradingZoneBox;
    breakoutZone: TradingZoneBand;
    breakdownZone: TradingZoneBand;
    breakoutTargets: TradingZoneTargets;
    breakdownTargets: TradingZoneTargets;
    l2Confluence: TradingZoneL2Confluence;
    events: TradingZoneEvent[];
    latestEvent: TradingZoneEvent | null;
    historicalZones: TradingZoneBox[];
    calculatedAtBar: number;
    isConfirmedOnClose?: boolean;
    evaluatedBarTime?: number;
    livePreviewState?: TradingZoneState | null;
    orderFlowFusion?: OrderFlowFusionSummary;
    spikeHazard?: SpikeHazardResult | null;
}

export type TradingZoneProResult = TradingZoneResult;

export interface TradingZoneOptions {
    lookback?: number;
    sensitivity?: TradingZoneSensitivity;
    atrMultiplier?: number;
    includeHistorical?: boolean;
    confirmOnClose?: boolean;
    orderbook?: TradingZoneOrderbookInput | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const relEps = (refPrice: number): number => Math.max(1e-18, Math.abs(refPrice) * 1e-9);

const percentile = (sorted: number[], p: number): number => {
    if (sorted.length === 0) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = clamp(p, 0, 1) * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    const w = idx - lo;
    return sorted[lo] * (1 - w) + sorted[hi] * w;
};

function normalizeCandles(raw: any[]): TradingZoneCandle[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const out: TradingZoneCandle[] = [];
    let isSorted = true;
    let hasDupes = false;
    let prevTime = -Infinity;

    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (!c) continue;
        const tRaw = Number(c.time);
        const time = tRaw > 10_000_000_000 ? Math.floor(tRaw / 1000) : tRaw;
        const close = Number(c.close);
        const open = Number(c.open ?? close);
        const rawHigh = Number(c.high ?? Math.max(open, close));
        const rawLow = Number(c.low ?? Math.min(open, close));
        const volume = Number(c.volume ?? 0);
        if (
            Number.isFinite(time) &&
            Number.isFinite(open) &&
            Number.isFinite(rawHigh) &&
            Number.isFinite(rawLow) &&
            Number.isFinite(close) &&
            open > 0 &&
            rawHigh > 0 &&
            rawLow > 0 &&
            close > 0 &&
            rawHigh >= rawLow
        ) {
            const high = Math.max(rawHigh, open, close);
            const low = Math.min(rawLow, open, close);
            if (time < prevTime) isSorted = false;
            else if (time === prevTime) hasDupes = true;
            prevTime = time;
            out.push({
                time,
                open,
                high,
                low,
                close,
                volume: Number.isFinite(volume) && volume > 0 ? volume : 0,
            });
        }
    }

    if (out.length <= 1) return out;
    if (!isSorted) {
        out.sort((a, b) => a.time - b.time);
        hasDupes = true;
    }
    if (hasDupes) {
        const deduped: TradingZoneCandle[] = [];
        for (let i = 0; i < out.length; i++) {
            const cur = out[i];
            if (deduped.length > 0 && deduped[deduped.length - 1].time === cur.time) {
                deduped[deduped.length - 1] = cur;
            } else {
                deduped.push(cur);
            }
        }
        return deduped;
    }
    return out;
}

function computeRmaAtr(candles: TradingZoneCandle[], period: number = 14): number[] {
    const n = candles.length;
    const atr = new Array<number>(n).fill(0);
    if (n === 0) return atr;

    const tr = new Array<number>(n).fill(0);
    tr[0] = candles[0].high - candles[0].low;
    for (let i = 1; i < n; i++) {
        const h = candles[i].high;
        const l = candles[i].low;
        const pc = candles[i - 1].close;
        tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    }

    const p = Math.min(period, n);
    let sum = 0;
    for (let i = 0; i < p; i++) {
        sum += tr[i];
        atr[i] = sum / (i + 1);
    }
    const alpha = 1 / period;
    for (let i = p; i < n; i++) {
        atr[i] = alpha * tr[i] + (1 - alpha) * atr[i - 1];
    }
    return atr;
}

function computeVolumeProfile(
    slice: TradingZoneCandle[],
    lowBound: number,
    highBound: number,
    bins: number = 24
): { poc: number; vah: number; val: number; binsNormalized: number[] } {
    const span = highBound - lowBound;
    const eps = relEps((highBound + lowBound) * 0.5);
    if (!Number.isFinite(span) || span <= eps || slice.length === 0) {
        const mid = (highBound + lowBound) / 2;
        return { poc: mid, vah: highBound, val: lowBound, binsNormalized: [] };
    }

    const step = span / bins;
    const profile = new Array<number>(bins).fill(0);
    let totalVol = 0;

    // Only use equal-weight TPO (vol = 1) when the entire slice lacks real volume data;
    // never let zero-volume bars outweigh fractional-unit bars (e.g. 0.05 BTC on 1m charts).
    let hasRealVolume = false;
    for (let i = 0; i < slice.length; i++) {
        if ((slice[i].volume || 0) > 0) {
            hasRealVolume = true;
            break;
        }
    }

    for (let i = 0; i < slice.length; i++) {
        const c = slice[i];
        // Skip candles completely outside the zone bounds so outlier bars don't skew edge bins
        if (c.high < lowBound || c.low > highBound) continue;
        const rawVol = hasRealVolume ? (c.volume && c.volume > 0 ? c.volume : 0) : 1;
        if (rawVol <= 0) continue;

        const lo = clamp(c.low, lowBound, highBound);
        const hi = clamp(c.high, lowBound, highBound);
        // Scale partially overlapping candles by the fraction of their range inside the zone
        const fullRange = c.high - c.low;
        const overlapFrac = fullRange > eps ? clamp((hi - lo) / fullRange, 0, 1) : 1;
        const vol = rawVol * overlapFrac;
        if (vol <= 0) continue;

        const startBin = clamp(Math.floor((lo - lowBound) / step), 0, bins - 1);
        const endBin = clamp(Math.floor((hi - lowBound) / step), 0, bins - 1);
        const count = endBin - startBin + 1;
        const perBin = vol / count;
        for (let b = startBin; b <= endBin; b++) {
            profile[b] += perBin;
        }
        totalVol += vol;
    }

    if (totalVol <= 0) {
        const mid = (highBound + lowBound) / 2;
        return { poc: mid, vah: highBound, val: lowBound, binsNormalized: [] };
    }

    let pocBin = 0;
    for (let b = 1; b < bins; b++) {
        if (profile[b] > profile[pocBin]) pocBin = b;
    }

    // Expand value area around POC until >= 70% of volume is captured
    const targetVol = totalVol * 0.7;
    let accVol = profile[pocBin];
    let loBin = pocBin;
    let hiBin = pocBin;
    while (accVol < targetVol && (loBin > 0 || hiBin < bins - 1)) {
        const leftVol = loBin > 0 ? profile[loBin - 1] : -1;
        const rightVol = hiBin < bins - 1 ? profile[hiBin + 1] : -1;
        if (rightVol >= leftVol) {
            hiBin++;
            accVol += profile[hiBin];
        } else {
            loBin--;
            accVol += profile[loBin];
        }
    }

    const maxBinVol = profile[pocBin] > 0 ? profile[pocBin] : 1;
    const binsNormalized = profile.map((v) => Number(clamp(v / maxBinVol, 0, 1).toFixed(3)));

    return {
        poc: lowBound + (pocBin + 0.5) * step,
        vah: lowBound + (hiBin + 1) * step,
        val: lowBound + loBin * step,
        binsNormalized,
    };
}

function attachVolumeProfile(box: TradingZoneBox, candles: TradingZoneCandle[]): TradingZoneBox {
    const slice = candles.slice(box.startIndex, box.endIndex + 1);
    const vp = computeVolumeProfile(slice, box.bottom, box.top, 24);
    return {
        ...box,
        poc: vp.poc,
        vah: vp.vah,
        val: vp.val,
        volumeProfileBins: vp.binsNormalized,
    };
}

function computeSqueezeMetrics(
    candles: TradingZoneCandle[],
    atrArr: number[],
    endIdx: number
): { squeezeScore: number; isSqueezing: boolean } {
    const count = endIdx + 1;
    const len = Math.min(20, count);
    if (len < 10) return { squeezeScore: 0, isSqueezing: false };

    let sum = 0;
    for (let i = count - len; i < count; i++) sum += candles[i].close;
    const mean = sum / len;

    let varSum = 0;
    for (let i = count - len; i < count; i++) {
        const d = candles[i].close - mean;
        varSum += d * d;
    }
    const stdDev = Math.sqrt(varSum / len);
    const curAtr = atrArr[endIdx] || 0;
    const eps = relEps(mean);
    if (curAtr <= eps) return { squeezeScore: 0, isSqueezing: false };

    // BB(20, 2.0) width vs KC(14, 1.5) width
    const bbHalf = 2.0 * stdDev;
    const kcHalf = 1.5 * curAtr;
    const bbKcRatio = bbHalf / Math.max(kcHalf, eps);

    // Recent ATR contraction relative to 55-bar baseline ATR
    const baseStart = Math.max(0, count - 55);
    let baseAtrSum = 0;
    let baseCount = 0;
    for (let i = baseStart; i < count; i++) {
        if (atrArr[i] > 0) {
            baseAtrSum += atrArr[i];
            baseCount++;
        }
    }
    const baseAtr = baseCount > 0 ? baseAtrSum / baseCount : curAtr;
    const atrRatio = curAtr / Math.max(baseAtr, eps);

    // Lower ratios mean tighter compression -> higher squeeze score (0-100)
    const bbScore = clamp(((1.25 - bbKcRatio) / 0.75) * 100, 0, 100);
    const atrScore = clamp(((1.12 - atrRatio) / 0.58) * 100, 0, 100);
    const squeezeScore = Math.round(clamp(bbScore * 0.55 + atrScore * 0.45, 0, 100));

    return {
        squeezeScore,
        isSqueezing: (bbKcRatio <= 0.95 && atrRatio <= 0.90) || squeezeScore >= 72,
    };
}

function computeEfficiencyRatio(slice: TradingZoneCandle[]): number {
    if (slice.length < 3) return 0;
    const netChange = Math.abs(slice[slice.length - 1].close - slice[0].close);
    let pathLen = 0;
    for (let i = 1; i < slice.length; i++) {
        pathLen += Math.abs(slice[i].close - slice[i - 1].close);
    }
    const eps = relEps(slice[slice.length - 1].close);
    if (pathLen <= eps) return 0;
    return clamp(netChange / pathLen, 0, 1);
}

function evaluateCandidateBox(
    candles: TradingZoneCandle[],
    startIdx: number,
    endIdx: number,
    atr: number,
    atrMult: number,
    computeVp: boolean = false
): TradingZoneBox | null {
    if (endIdx <= startIdx + 6 || atr <= 0) return null;
    const slice = candles.slice(startIdx, endIdx + 1);
    const len = slice.length;

    const highs = slice.map((c) => c.high).sort((a, b) => a - b);
    const lows = slice.map((c) => c.low).sort((a, b) => a - b);
    const bodyTops = slice.map((c) => Math.max(c.open, c.close)).sort((a, b) => a - b);
    const bodyBots = slice.map((c) => Math.min(c.open, c.close)).sort((a, b) => a - b);

    // Blend upper/lower quantiles with body boundaries so a single outlier spike wick doesn't distort the zone
    const pHigh = percentile(highs, 0.94);
    const pBodyHigh = percentile(bodyTops, 0.97);
    const pLow = percentile(lows, 0.06);
    const pBodyLow = percentile(bodyBots, 0.03);

    let top = Math.max(pHigh, pBodyHigh);
    let bottom = Math.min(pLow, pBodyLow);

    // Snap boundaries toward clustered swing pivots if 2+ pivots align near the boundary
    const swingHighs: number[] = [];
    const swingLows: number[] = [];
    for (let i = 1; i < len - 1; i++) {
        if (slice[i].high >= slice[i - 1].high && slice[i].high >= slice[i + 1].high) {
            swingHighs.push(slice[i].high);
        }
        if (slice[i].low <= slice[i - 1].low && slice[i].low <= slice[i + 1].low) {
            swingLows.push(slice[i].low);
        }
    }

    const snapTol = atr * 0.55;
    const nearTopPivots = swingHighs.filter((px) => Math.abs(px - top) <= snapTol);
    if (nearTopPivots.length >= 2) {
        top = nearTopPivots.reduce((a, b) => a + b, 0) / nearTopPivots.length;
    }
    const nearBotPivots = swingLows.filter((px) => Math.abs(px - bottom) <= snapTol);
    if (nearBotPivots.length >= 2) {
        bottom = nearBotPivots.reduce((a, b) => a + b, 0) / nearBotPivots.length;
    }

    const rangeHeight = top - bottom;
    if (!Number.isFinite(rangeHeight) || rangeHeight <= atr * 0.55) return null;

    const bandThickness = clamp(atr * atrMult * 0.65, rangeHeight * 0.04, rangeHeight * 0.22);
    const upperBandBottom = top - bandThickness;
    const lowerBandTop = bottom + bandThickness;

    // Distinct visits to upper & lower boundaries (min 2-bar separation)
    let upperTouches = 0;
    let lowerTouches = 0;
    let lastUpIdx = -10;
    let lastLowIdx = -10;
    let insideCount = 0;
    const containTol = atr * 0.2;

    for (let i = 0; i < len; i++) {
        const c = slice[i];
        if (c.close <= top + containTol && c.close >= bottom - containTol) {
            insideCount++;
        }
        if (c.high >= upperBandBottom && c.close <= top + bandThickness * 0.6) {
            if (i - lastUpIdx >= 2) {
                upperTouches++;
                lastUpIdx = i;
            }
        }
        if (c.low <= lowerBandTop && c.close >= bottom - bandThickness * 0.6) {
            if (i - lastLowIdx >= 2) {
                lowerTouches++;
                lastLowIdx = i;
            }
        }
    }

    const containmentPct = Math.round((insideCount / len) * 100);
    const er = computeEfficiencyRatio(slice);

    // Measure horizontal flatness: compare early mean vs late mean relative to box height
    const seg = Math.max(3, Math.floor(len / 3));
    let earlyMean = 0;
    let lateMean = 0;
    for (let i = 0; i < seg; i++) earlyMean += slice[i].close;
    for (let i = len - seg; i < len; i++) lateMean += slice[i].close;
    earlyMean /= seg;
    lateMean /= seg;
    const eps = relEps((top + bottom) * 0.5);
    const driftRatio = Math.abs(lateMean - earlyMean) / Math.max(rangeHeight, eps);

    // Reasonable height relative to ATR (sweet spot ~ 1.8x to 7.5x ATR)
    const atrSpan = rangeHeight / atr;
    const spanFitness =
        atrSpan >= 1.4 && atrSpan <= 8.5
            ? 1.0
            : atrSpan < 1.4
                ? clamp(atrSpan / 1.4, 0.2, 1)
                : clamp(1 - (atrSpan - 8.5) / 10, 0.25, 1);

    const touchScore = clamp(((Math.min(upperTouches, 5) + Math.min(lowerTouches, 5)) / 7) * 100, 0, 100);
    const balanceBonus = upperTouches >= 2 && lowerTouches >= 2 ? 14 : upperTouches >= 1 && lowerTouches >= 1 ? 6 : -10;
    const flatnessScore = clamp((1 - driftRatio * 1.15) * 100, 0, 100);
    const erScore = clamp((1 - er * 1.35) * 100, 0, 100);
    const durationBonus = clamp((len / 48) * 10, 2, 12);

    const qualityScore = Math.round(
        clamp(
            containmentPct * 0.30 +
                touchScore * 0.28 +
                flatnessScore * 0.20 +
                erScore * 0.14 +
                spanFitness * 8 +
                balanceBonus +
                durationBonus -
                12,
            0,
            100
        )
    );

    const equilibrium = (top + bottom) / 2;
    const widthPct = bottom > 0 ? (rangeHeight / bottom) * 100 : 0;

    let poc = equilibrium;
    let vah = top;
    let val = bottom;
    let volumeProfileBins: number[] | undefined = undefined;
    if (computeVp) {
        const vp = computeVolumeProfile(slice, bottom, top, 24);
        poc = vp.poc;
        vah = vp.vah;
        val = vp.val;
        volumeProfileBins = vp.binsNormalized;
    }

    return {
        startIndex: startIdx,
        endIndex: endIdx,
        startTime: slice[0].time,
        endTime: slice[slice.length - 1].time,
        durationBars: len,
        top,
        bottom,
        upperBandBottom,
        lowerBandTop,
        equilibrium,
        poc,
        vah,
        val,
        volumeProfileBins,
        widthPct,
        upperTouches,
        lowerTouches,
        containmentPct,
        qualityScore,
        resolution: 'ACTIVE',
    };
}

function evaluateL2OrderbookConfluence(
    orderbook: TradingZoneOrderbookInput | null | undefined,
    zone: TradingZoneBox,
    breakoutZone: TradingZoneBand,
    breakdownZone: TradingZoneBand,
    currentPrice: number
): TradingZoneL2Confluence {
    if (!orderbook) {
        return { active: false, bidWallUsd: 0, askWallUsd: 0, imbalancePct: 0, biasLabel: 'OFFLINE' };
    }

    const lowerMin = breakdownZone.bottom;
    const lowerMax = zone.lowerBandTop;
    const upperMin = zone.upperBandBottom;
    const upperMax = breakoutZone.top;

    const parseLevel = (row: any): { px: number; notional: number } | null => {
        if (!row) return null;
        if (Array.isArray(row)) {
            const px = Number(row[0]);
            const sz = Number(row[1]);
            if (Number.isFinite(px) && Number.isFinite(sz) && px > 0 && sz > 0) {
                return { px, notional: px * sz };
            }
            return null;
        }
        const px = Number(row.price);
        const notional = Number(row.notional_usd) > 0
            ? Number(row.notional_usd)
            : Number(row.size) > 0
                ? px * Number(row.size)
                : 0;
        if (Number.isFinite(px) && Number.isFinite(notional) && px > 0 && notional > 0) {
            return { px, notional };
        }
        return null;
    };

    const bids = Array.isArray(orderbook.bids) ? orderbook.bids : [];
    const asks = Array.isArray(orderbook.asks) ? orderbook.asks : [];
    const walls = Array.isArray(orderbook.walls) ? orderbook.walls : [];

    const parsedBids: Array<{ px: number; notional: number }> = [];
    const parsedAsks: Array<{ px: number; notional: number }> = [];
    let minBidPx = Infinity;
    let maxAskPx = -Infinity;

    let bidWallUsd = 0;
    let askWallUsd = 0;
    const isAboveTop = currentPrice > zone.top;
    const isBelowBottom = currentPrice < zone.bottom;

    for (const row of bids) {
        const parsed = parseLevel(row);
        if (!parsed) continue;
        parsedBids.push(parsed);
        if (parsed.px < minBidPx) minBidPx = parsed.px;
        // Include resting buy floor AND flipped support bids holding a live breakout above zone top
        const inLower = parsed.px >= lowerMin && parsed.px <= lowerMax;
        const inFlippedSupport = isAboveTop && parsed.px >= upperMin && parsed.px <= upperMax;
        if (inLower || inFlippedSupport) {
            bidWallUsd += parsed.notional;
        }
    }

    for (const row of asks) {
        const parsed = parseLevel(row);
        if (!parsed) continue;
        parsedAsks.push(parsed);
        if (parsed.px > maxAskPx) maxAskPx = parsed.px;
        // Include resting sell ceiling AND flipped resistance asks capping a live breakdown below zone bottom
        const inUpper = parsed.px >= upperMin && parsed.px <= upperMax;
        const inFlippedResist = isBelowBottom && parsed.px >= lowerMin && parsed.px <= lowerMax;
        if (inUpper || inFlippedResist) {
            askWallUsd += parsed.notional;
        }
    }

    // Per-side walls fallback whenever either side lacks raw L2 coverage (supports both buy/sell & bid/ask)
    if ((bidWallUsd === 0 || askWallUsd === 0) && walls.length > 0) {
        const needBidFallback = bidWallUsd === 0;
        const needAskFallback = askWallUsd === 0;
        for (const w of walls) {
            const parsed = parseLevel(w);
            if (!parsed) continue;
            const t = String(w.type || w.side || '').toLowerCase();
            const isBuyWall = t === 'buy' || t === 'bid';
            const isSellWall = t === 'sell' || t === 'ask';
            if (needBidFallback && isBuyWall) {
                const inLower = parsed.px >= lowerMin && parsed.px <= lowerMax;
                const inFlippedSupport = isAboveTop && parsed.px >= upperMin && parsed.px <= upperMax;
                if (inLower || inFlippedSupport) {
                    bidWallUsd += parsed.notional;
                }
            } else if (needAskFallback && isSellWall) {
                const inUpper = parsed.px >= upperMin && parsed.px <= upperMax;
                const inFlippedResist = isBelowBottom && parsed.px >= lowerMin && parsed.px <= lowerMax;
                if (inUpper || inFlippedResist) {
                    askWallUsd += parsed.notional;
                }
            }
        }
    }

    // Asymmetric depth-truncation protection:
    // If L2 depth only reaches one boundary (e.g. price sits near box top while L2 snapshot stops well above box bottom),
    // avoid falsely reporting -100% / +100% by falling back to symmetric near-price liquidity around currentPrice.
    const bidBandReached = bidWallUsd > 0 || (Number.isFinite(minBidPx) && minBidPx <= lowerMax);
    const askBandReached = askWallUsd > 0 || (Number.isFinite(maxAskPx) && maxAskPx >= upperMin);

    if (bidBandReached !== askBandReached && parsedBids.length > 0 && parsedAsks.length > 0 && currentPrice > 0) {
        const maxSymmetricHalf = Math.min(
            Math.max(0, currentPrice - minBidPx),
            Math.max(0, maxAskPx - currentPrice)
        );
        const desiredHalf = Math.max(upperMax - upperMin, (zone.top - zone.bottom) * 0.35);
        const symHalf = Math.min(desiredHalf, maxSymmetricHalf);
        if (symHalf > relEps(currentPrice)) {
            let symBid = 0;
            let symAsk = 0;
            for (const b of parsedBids) {
                if (b.px >= currentPrice - symHalf && b.px <= currentPrice) symBid += b.notional;
            }
            for (const a of parsedAsks) {
                if (a.px >= currentPrice && a.px <= currentPrice + symHalf) symAsk += a.notional;
            }
            if (symBid + symAsk >= 1) {
                bidWallUsd = symBid;
                askWallUsd = symAsk;
            }
        }
    }

    const total = bidWallUsd + askWallUsd;
    if (!Number.isFinite(total) || total < 1) {
        return { active: false, bidWallUsd: 0, askWallUsd: 0, imbalancePct: 0, biasLabel: 'OFFLINE' };
    }

    // Positive imbalance = heavier buy wall floor relative to sell wall ceiling -> favors upside breakout
    const imbalancePct = Math.round(clamp(((bidWallUsd - askWallUsd) / total) * 100, -100, 100));
    const biasLabel: TradingZoneL2Confluence['biasLabel'] =
        imbalancePct >= 18 ? 'BULLISH_WALLS' : imbalancePct <= -18 ? 'BEARISH_WALLS' : 'BALANCED';

    return {
        active: true,
        bidWallUsd: Math.round(bidWallUsd),
        askWallUsd: Math.round(askWallUsd),
        imbalancePct,
        biasLabel,
    };
}

function getStateDisplayLabel(state: TradingZoneState): string {
    switch (state) {
        case 'CONSOLIDATING':
            return 'ACTIVE RANGE';
        case 'COILING':
            return 'COILING · SQUEEZE';
        case 'TESTING_UPPER':
            return 'TESTING BREAKOUT';
        case 'TESTING_LOWER':
            return 'TESTING BREAKDOWN';
        case 'BREAKOUT_CONFIRMED':
            return 'BREAKOUT CONFIRMED';
        case 'BREAKDOWN_CONFIRMED':
            return 'BREAKDOWN CONFIRMED';
        case 'FAKEOUT_BULL_TRAP':
            return 'BULL TRAP (FAKEOUT)';
        case 'FAKEOUT_BEAR_TRAP':
            return 'BEAR TRAP (FAKEOUT)';
        case 'TRENDING_EXPANSION':
            return 'TREND EXPANSION';
    }
}

function buildCandidateWindows(sensitivity: TradingZoneSensitivity, lookback: number, maxAllowed: number): number[] {
    const baseWindows =
        sensitivity === 'tight'
            ? [14, 20, 28, 38, 50]
            : sensitivity === 'wide'
                ? [32, 48, 72, 100, 140, 180]
                : [20, 30, 44, 64, 88, 120];

    const extended = baseWindows.slice();
    let tail = extended[extended.length - 1];
    while (tail < lookback) {
        const next = Math.round(tail * 1.45);
        if (next >= lookback) {
            if (lookback - tail >= Math.max(8, Math.round(tail * 0.15))) {
                extended.push(lookback);
            }
            break;
        }
        extended.push(next);
        tail = next;
    }

    const windows = extended.filter((w) => w <= lookback && w <= maxAllowed);
    if (windows.length === 0) {
        windows.push(Math.max(12, Math.min(lookback, maxAllowed)));
    }
    return windows;
}

function priceRangeOverlapRatio(a: { bottom: number; top: number }, b: { bottom: number; top: number }): number {
    const inter = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
    if (inter <= 0) return 0;
    const minSpan = Math.min(a.top - a.bottom, b.top - b.bottom);
    if (minSpan <= 0) return 0;
    return inter / minSpan;
}

export function calculateTradingZonePro(
    rawCandles: any[],
    options: TradingZoneOptions = {}
): TradingZoneResult | null {
    const candles = normalizeCandles(rawCandles);
    const n = candles.length;
    const confirmOnClose = Boolean(options.confirmOnClose);
    if (n < (confirmOnClose ? 21 : 20)) return null;

    const evalIdx = confirmOnClose ? n - 2 : n - 1;
    const evalCount = evalIdx + 1;

    const sensitivity: TradingZoneSensitivity = options.sensitivity || 'balanced';
    const lookback = clamp(Math.floor(Number(options.lookback) || 80), 20, Math.min(500, evalCount));
    const atrMult = clamp(Number(options.atrMultiplier) || 0.45, 0.15, 2.0);
    const includeHistorical = Boolean(options.includeHistorical);

    const atrArr = computeRmaAtr(candles, 14);
    const curAtr = atrArr[evalIdx];
    const liveBar = candles[n - 1];
    const evalBar = candles[evalIdx];
    const prevBar = candles[evalIdx - 1];
    const eps = relEps(evalBar.close);

    if (!Number.isFinite(curAtr) || curAtr <= eps) return null;

    const windows = buildCandidateWindows(sensitivity, lookback, evalCount - 2);

    // Anchored pre-breakout search:
    // Check offset 0 (active consolidation ending at evalIdx) AND anchored pre-breakout offsets up to 16 bars back
    // so clean breakouts preserve their parent box without jittering on normal 94th-percentile range wicks.
    const endOffsets = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16];
    let bestBox: TradingZoneBox | null = null;
    let bestScore = -1e9;

    for (const offset of endOffsets) {
        const endIdx = evalIdx - offset;
        if (endIdx < 14) continue;
        const localAtr = atrArr[endIdx] > eps ? atrArr[endIdx] : curAtr;
        const candTrigOffset = localAtr * Math.max(0.16, atrMult * 0.42);

        for (const win of windows) {
            const startIdx = endIdx - win + 1;
            if (startIdx < 0) continue;
            // Skip Volume Profile inside the search loop; compute once for the winning box
            const candidate = evaluateCandidateBox(candles, startIdx, endIdx, localAtr, atrMult, false);
            if (!candidate) continue;

            let offsetAdjust = 0;
            if (offset > 0) {
                if (candidate.qualityScore < 46 || candidate.containmentPct < 62) {
                    offsetAdjust = -20 - offset * 2;
                } else {
                    const postSlice = candles.slice(endIdx + 1, evalIdx + 1);
                    const firstPost = postSlice[0];
                    const boxH = Math.max(candidate.top - candidate.bottom, localAtr * 0.5);
                    const evalClose = evalBar.close;

                    const closedBreakUp =
                        postSlice.some((b) => b.close > candidate.top) &&
                        Boolean(firstPost && (firstPost.close > candidate.top || firstPost.high >= candidate.top + candTrigOffset));
                    const closedBreakDown =
                        postSlice.some((b) => b.close < candidate.bottom) &&
                        Boolean(firstPost && (firstPost.close < candidate.bottom || firstPost.low <= candidate.bottom - candTrigOffset));

                    const freshSweepTrap =
                        offset <= 2 &&
                        postSlice.some(
                            (b) =>
                                b.high >= candidate.top + candTrigOffset ||
                                b.low <= candidate.bottom - candTrigOffset
                        );

                    const validBullRun =
                        closedBreakUp &&
                        evalClose > candidate.top &&
                        evalClose <= candidate.top + boxH * 2.5 &&
                        !postSlice.some((b) => b.close < candidate.equilibrium);
                    const validBearRun =
                        closedBreakDown &&
                        evalClose < candidate.bottom &&
                        evalClose >= candidate.bottom - boxH * 2.5 &&
                        !postSlice.some((b) => b.close > candidate.equilibrium);

                    const validFreshReversalTrap =
                        offset <= 2 &&
                        ((closedBreakUp && evalClose <= candidate.top && evalClose >= candidate.bottom) ||
                            (closedBreakDown && evalClose >= candidate.bottom && evalClose <= candidate.top));

                    if (validBullRun || validBearRun) {
                        offsetAdjust = 6 - offset * 0.25;
                    } else if (validFreshReversalTrap || freshSweepTrap) {
                        offsetAdjust = 3 - offset * 0.5;
                    } else {
                        offsetAdjust = -15 - offset * 2;
                    }
                }
            }

            const totalScore = candidate.qualityScore + offsetAdjust;
            if (totalScore > bestScore) {
                bestScore = totalScore;
                bestBox = candidate;
            }
        }
    }

    // Fallback box if market has extreme volatility/trend
    if (!bestBox) {
        const fallbackWin = Math.min(lookback, Math.max(16, evalCount - 1));
        const startIdx = Math.max(0, evalCount - fallbackWin);
        const slice = candles.slice(startIdx, evalIdx + 1);
        let top = -Infinity;
        let bottom = Infinity;
        for (let i = 0; i < slice.length; i++) {
            if (slice[i].high > top) top = slice[i].high;
            if (slice[i].low < bottom) bottom = slice[i].low;
        }
        if (!Number.isFinite(top) || !Number.isFinite(bottom) || top <= bottom) return null;
        const h = top - bottom;
        const bt = clamp(curAtr * atrMult * 0.65, h * 0.04, h * 0.22);
        bestBox = {
            startIndex: startIdx,
            endIndex: evalIdx,
            startTime: slice[0].time,
            endTime: slice[slice.length - 1].time,
            durationBars: slice.length,
            top,
            bottom,
            upperBandBottom: top - bt,
            lowerBandTop: bottom + bt,
            equilibrium: (top + bottom) / 2,
            poc: (top + bottom) / 2,
            vah: top,
            val: bottom,
            widthPct: bottom > 0 ? (h / bottom) * 100 : 0,
            upperTouches: 1,
            lowerTouches: 1,
            containmentPct: 80,
            qualityScore: 45,
            resolution: 'ACTIVE',
        };
    }

    // Compute Volume Profile ONCE on the winning parent box
    const bestBoxWithVp = attachVolumeProfile(bestBox, candles);

    // Extend active box visual right-edge to the latest candle
    const activeZone: TradingZoneBox = {
        ...bestBoxWithVp,
        endIndex: n - 1,
        endTime: liveBar.time,
        durationBars: n - bestBoxWithVp.startIndex,
    };

    const rangeHeight = Math.max(activeZone.top - activeZone.bottom, curAtr * 0.5);
    const corridorDepth = Math.max(curAtr * atrMult * 1.35, rangeHeight * 0.16);
    const triggerOffset = curAtr * Math.max(0.16, atrMult * 0.42);

    const breakoutZone: TradingZoneBand = {
        bottom: activeZone.top,
        top: activeZone.top + corridorDepth,
        triggerPrice: activeZone.top + triggerOffset,
    };

    const breakdownZone: TradingZoneBand = {
        top: activeZone.bottom,
        bottom: Math.max(0, activeZone.bottom - corridorDepth),
        triggerPrice: Math.max(0, activeZone.bottom - triggerOffset),
    };

    // Measured move targets (at least 0.618x/1.0x range AND guaranteed >= 0.75R / +0.5R beyond entry)
    const brkEntry = breakoutZone.triggerPrice;
    const brkInvalid = Math.min(activeZone.poc, activeZone.equilibrium);
    const brkRisk = Math.max(brkEntry - brkInvalid, curAtr * 0.5);
    const brkTp1 = Math.max(activeZone.top + rangeHeight * 0.618, brkEntry + brkRisk * 0.75);
    const brkTp2 = Math.max(activeZone.top + rangeHeight * 1.0, brkTp1 + brkRisk * 0.5);
    const brkRr1 = brkRisk > eps ? Math.max(0, (brkTp1 - brkEntry) / brkRisk) : 0;
    const brkRr2 = brkRisk > eps ? Math.max(0, (brkTp2 - brkEntry) / brkRisk) : 0;

    const breakoutTargets: TradingZoneTargets = {
        tp1: brkTp1,
        tp2: brkTp2,
        invalidation: brkInvalid,
        rrTp1: Number(brkRr1.toFixed(2)),
        rrTp2: Number(brkRr2.toFixed(2)),
    };

    const bkdEntry = breakdownZone.triggerPrice;
    const bkdInvalid = Math.max(activeZone.poc, activeZone.equilibrium);
    const bkdRisk = Math.max(bkdInvalid - bkdEntry, curAtr * 0.5);
    const bkdTp1 = Math.max(0, Math.min(activeZone.bottom - rangeHeight * 0.618, bkdEntry - bkdRisk * 0.75));
    const bkdTp2 = Math.max(0, Math.min(activeZone.bottom - rangeHeight * 1.0, bkdTp1 - bkdRisk * 0.5));
    const bkdRr1 = bkdRisk > eps ? Math.max(0, (bkdEntry - bkdTp1) / bkdRisk) : 0;
    const bkdRr2 = bkdRisk > eps ? Math.max(0, (bkdEntry - bkdTp2) / bkdRisk) : 0;

    const breakdownTargets: TradingZoneTargets = {
        tp1: bkdTp1,
        tp2: bkdTp2,
        invalidation: bkdInvalid,
        rrTp1: Number(bkdRr1.toFixed(2)),
        rrTp2: Number(bkdRr2.toFixed(2)),
    };

    // Squeeze, Efficiency Ratio, Volume Ratio (anchored at evalIdx)
    const { squeezeScore, isSqueezing } = computeSqueezeMetrics(candles, atrArr, evalIdx);
    const recentSlice = candles.slice(Math.max(0, activeZone.startIndex), evalIdx + 1);
    const efficiencyRatio = computeEfficiencyRatio(recentSlice);

    const volWinStart = Math.max(0, evalIdx - 20);
    let volSum = 0;
    let volCount = 0;
    for (let i = volWinStart; i < evalIdx; i++) {
        if ((candles[i].volume || 0) > 0) {
            volSum += candles[i].volume || 0;
            volCount++;
        }
    }
    const avgVol = volCount > 0 ? volSum / volCount : 0;
    const rawVolRatio = avgVol > 0 && (evalBar.volume || 0) > 0 ? (evalBar.volume || 0) / avgVol : 1.0;
    const prevVolRatio = avgVol > 0 && prevBar && (prevBar.volume || 0) > 0 ? (prevBar.volume || 0) / avgVol : 1.0;
    // In live-tick mode (`confirmOnClose = false`), prevent fresh open-of-bar partial volume from collapsing volumeRatio
    const volumeRatio =
        !confirmOnClose && rawVolRatio < 0.5
            ? Math.max(rawVolRatio, Math.min(0.85, prevVolRatio * 0.75))
            : rawVolRatio;

    const currentPrice = liveBar.close;
    const evalPrice = evalBar.close;

    // L2 Orderbook Confluence
    const l2Confluence = evaluateL2OrderbookConfluence(
        options.orderbook,
        activeZone,
        breakoutZone,
        breakdownZone,
        currentPrice
    );

    // Detect Breakout / Breakdown / Fakeout Trap events inside active zone lifespan (no lookahead into live data)
    const events: TradingZoneEvent[] = [];
    const scanStart = Math.max(activeZone.startIndex + 4, evalIdx - Math.min(evalIdx - activeZone.startIndex + 1, 40) + 1);

    for (let i = scanStart; i <= evalIdx; i++) {
        const bar = candles[i];
        const prev = candles[i - 1];
        const prev2 = i >= 2 ? candles[i - 2] : undefined;
        const barEps = relEps(bar.close);
        const barRange = Math.max(bar.high - bar.low, barEps);
        const bodySize = Math.abs(bar.close - bar.open);
        const upperWick = Math.max(0, bar.high - Math.max(bar.open, bar.close));
        const lowerWick = Math.max(0, Math.min(bar.open, bar.close) - bar.low);
        const localAtr = atrArr[i] > barEps ? atrArr[i] : curAtr;
        const isCurrentEvalBar = i === evalIdx;

        // Preceding 20-bar local volume average
        let locVolSum = 0;
        let locVolCount = 0;
        for (let j = Math.max(0, i - 20); j < i; j++) {
            const v = candles[j].volume || 0;
            if (v > 0) {
                locVolSum += v;
                locVolCount++;
            }
        }
        const locAvgVol = locVolCount > 0 ? locVolSum / locVolCount : avgVol;
        let barVolRatio = locAvgVol > 0 && (bar.volume || 0) > 0 ? (bar.volume || 0) / locAvgVol : 1.0;
        if (isCurrentEvalBar && !confirmOnClose && barVolRatio < 0.5) {
            barVolRatio = Math.max(barVolRatio, Math.min(0.85, prevVolRatio * 0.75));
        }

        const isBullFakeout =
            bar.high >= breakoutZone.triggerPrice &&
            bar.close <= activeZone.top &&
            upperWick / barRange >= 0.38;

        const isBearFakeout =
            bar.low <= breakdownZone.triggerPrice &&
            bar.close >= activeZone.bottom &&
            lowerWick / barRange >= 0.38;

        const isTwoBarBullTrap =
            Boolean(prev) &&
            prev.close > activeZone.top &&
            prev.high >= breakoutZone.triggerPrice &&
            bar.close < activeZone.upperBandBottom &&
            bar.close >= breakdownZone.triggerPrice &&
            bar.close < bar.open;

        const isTwoBarBearTrap =
            Boolean(prev) &&
            prev.close < activeZone.bottom &&
            prev.low <= breakdownZone.triggerPrice &&
            bar.close > activeZone.lowerBandTop &&
            bar.close <= breakoutZone.triggerPrice &&
            bar.close > bar.open;

        const isTriggerBreakout =
            bar.close > breakoutZone.triggerPrice &&
            (!prev || prev.close <= breakoutZone.triggerPrice) &&
            (bar.close > bar.open || (Boolean(prev) && bar.open > breakoutZone.triggerPrice));

        const isTwoBarBreakout =
            bar.close > activeZone.top &&
            Boolean(prev) &&
            prev.close > activeZone.top &&
            prev.close <= breakoutZone.triggerPrice &&
            (!prev2 || prev2.close <= activeZone.top) &&
            bar.close >= bar.open;

        const isTriggerBreakdown =
            bar.close < breakdownZone.triggerPrice &&
            (!prev || prev.close >= breakdownZone.triggerPrice) &&
            (bar.close < bar.open || (Boolean(prev) && bar.open < breakdownZone.triggerPrice));

        const isTwoBarBreakdown =
            bar.close < activeZone.bottom &&
            Boolean(prev) &&
            prev.close < activeZone.bottom &&
            prev.close >= breakdownZone.triggerPrice &&
            (!prev2 || prev2.close >= activeZone.bottom) &&
            bar.close <= bar.open;

        const isBreakout = isTriggerBreakout || isTwoBarBreakout;
        const isBreakdown = isTriggerBreakdown || isTwoBarBreakdown;

        const bullTrapCand = isBullFakeout || isTwoBarBullTrap;
        const bearTrapCand = isBearFakeout || isTwoBarBearTrap;

        // Real trigger breakouts/breakdowns outrank opposite two-bar traps on violent reversal bars
        if (isBreakout && !isBullFakeout) {
            const bodyDom = clamp(bodySize / barRange, 0, 1);
            const extAtr = clamp((bar.close - activeZone.top) / Math.max(localAtr, barEps), 0, 2);
            const volScore = clamp((barVolRatio / 1.8) * 100, 15, 100);
            // Apply live L2 & squeeze ONLY on the current evaluated bar to eliminate historical lookahead
            const l2Boost =
                isCurrentEvalBar && l2Confluence.active
                    ? clamp(50 + l2Confluence.imbalancePct * 0.5, 0, 100)
                    : volScore;
            const sqzBonus = isCurrentEvalBar && isSqueezing ? 8 : 0;
            const conf = Math.round(
                clamp(
                    (extAtr / 1.2) * 28 +
                        bodyDom * 26 +
                        volScore * 0.28 +
                        l2Boost * 0.18 +
                        sqzBonus,
                    30,
                    99
                )
            );
            events.push({
                time: bar.time,
                barIndex: i,
                kind: 'BREAKOUT',
                side: 'bull',
                price: bar.close,
                confidence: conf,
                volumeRatio: Number(barVolRatio.toFixed(2)),
                label: 'BRK ▲',
                reason: `${confirmOnClose ? 'Closed' : 'Live'} breakout above resistance (${barVolRatio.toFixed(1)}x vol)`,
            });
        } else if (isBreakdown && !isBearFakeout) {
            const bodyDom = clamp(bodySize / barRange, 0, 1);
            const extAtr = clamp((activeZone.bottom - bar.close) / Math.max(localAtr, barEps), 0, 2);
            const volScore = clamp((barVolRatio / 1.8) * 100, 15, 100);
            const l2Boost =
                isCurrentEvalBar && l2Confluence.active
                    ? clamp(50 - l2Confluence.imbalancePct * 0.5, 0, 100)
                    : volScore;
            const sqzBonus = isCurrentEvalBar && isSqueezing ? 8 : 0;
            const conf = Math.round(
                clamp(
                    (extAtr / 1.2) * 28 +
                        bodyDom * 26 +
                        volScore * 0.28 +
                        l2Boost * 0.18 +
                        sqzBonus,
                    30,
                    99
                )
            );
            events.push({
                time: bar.time,
                barIndex: i,
                kind: 'BREAKDOWN',
                side: 'bear',
                price: bar.close,
                confidence: conf,
                volumeRatio: Number(barVolRatio.toFixed(2)),
                label: 'BKD ▼',
                reason: `${confirmOnClose ? 'Closed' : 'Live'} breakdown below support (${barVolRatio.toFixed(1)}x vol)`,
            });
        } else if (bullTrapCand || bearTrapCand) {
            // Resolve simultaneous two-sided outside-bar sweep by candle close direction & dominant wick
            let pickBullTrap = bullTrapCand;
            if (bullTrapCand && bearTrapCand) {
                if (bar.close < bar.open) pickBullTrap = true;
                else if (bar.close > bar.open) pickBullTrap = false;
                else pickBullTrap = upperWick >= lowerWick;
            }

            if (pickBullTrap) {
                const trapPrice =
                    isTwoBarBullTrap && !isBullFakeout && prev ? Math.max(bar.high, prev.high) : bar.high;
                const rejStrength = clamp(
                    isTwoBarBullTrap && !isBullFakeout && prev
                        ? Math.max(upperWick / barRange, bodySize / barRange)
                        : upperWick / barRange,
                    0,
                    1
                );
                const conf = Math.round(clamp(58 + rejStrength * 28 + Math.min(barVolRatio, 2.5) * 6, 45, 96));
                events.push({
                    time: bar.time,
                    barIndex: i,
                    kind: 'FAKEOUT_BULL_TRAP',
                    side: 'bear',
                    price: trapPrice,
                    confidence: conf,
                    volumeRatio: Number(barVolRatio.toFixed(2)),
                    label: 'BULL TRAP',
                    reason: 'Liquidity sweep above breakout zone rejected back inside range',
                });
            } else {
                const trapPrice =
                    isTwoBarBearTrap && !isBearFakeout && prev ? Math.min(bar.low, prev.low) : bar.low;
                const rejStrength = clamp(
                    isTwoBarBearTrap && !isBearFakeout && prev
                        ? Math.max(lowerWick / barRange, bodySize / barRange)
                        : lowerWick / barRange,
                    0,
                    1
                );
                const conf = Math.round(clamp(58 + rejStrength * 28 + Math.min(barVolRatio, 2.5) * 6, 45, 96));
                events.push({
                    time: bar.time,
                    barIndex: i,
                    kind: 'FAKEOUT_BEAR_TRAP',
                    side: 'bull',
                    price: trapPrice,
                    confidence: conf,
                    volumeRatio: Number(barVolRatio.toFixed(2)),
                    label: 'BEAR TRAP',
                    reason: 'Liquidity sweep below breakdown zone reclaimed back inside range',
                });
            }
        }
    }

    // Determine Current State & Confirmation Score (anchored at evalIdx)
    const pricePositionPct = ((currentPrice - activeZone.bottom) / rangeHeight) * 100;
    const evalPositionPct = ((evalPrice - activeZone.bottom) / rangeHeight) * 100;
    const latestEvent = events.length > 0 ? events[events.length - 1] : null;
    const isFreshEvent = latestEvent ? evalIdx - latestEvent.barIndex <= 2 : false;

    // Count consecutive closed bars outside the box ending at evalIdx
    let bullBreakAge = 0;
    for (let i = evalIdx; i >= activeZone.startIndex && candles[i].close > activeZone.top; i--) {
        bullBreakAge++;
    }
    let bearBreakAge = 0;
    for (let i = evalIdx; i >= activeZone.startIndex && candles[i].close < activeZone.bottom; i--) {
        bearBreakAge++;
    }

    const isSustainedExpansion =
        (bullBreakAge >= 2 && evalPrice > activeZone.top + rangeHeight * 0.72) ||
        (bearBreakAge >= 2 && evalPrice < activeZone.bottom - rangeHeight * 0.72);

    let state: TradingZoneState = 'CONSOLIDATING';
    let confirmationScore = Math.round(activeZone.qualityScore * 0.7 + squeezeScore * 0.3);

    if (isSustainedExpansion) {
        state = 'TRENDING_EXPANSION';
        confirmationScore = Math.round(clamp(65 + Math.min(volumeRatio, 2.5) * 12, 50, 98));
    } else if (
        evalPrice > breakoutZone.triggerPrice ||
        (evalPrice > activeZone.top && prevBar && prevBar.close > activeZone.top)
    ) {
        state = 'BREAKOUT_CONFIRMED';
        const bodyRatio = clamp(Math.abs(evalBar.close - evalBar.open) / Math.max(evalBar.high - evalBar.low, eps), 0, 1);
        const l2Adj = l2Confluence.active ? l2Confluence.imbalancePct * 0.15 : 0;
        confirmationScore = Math.round(
            clamp(
                42 +
                    clamp((evalPrice - activeZone.top) / curAtr, 0, 1.5) * 18 +
                    clamp(volumeRatio, 0.5, 2.5) * 12 +
                    bodyRatio * 15 +
                    l2Adj +
                    (isSqueezing ? 5 : 0),
                35,
                99
            )
        );
        if (latestEvent && latestEvent.barIndex === evalIdx && latestEvent.kind === 'BREAKOUT') {
            latestEvent.confidence = confirmationScore;
        }
    } else if (
        evalPrice < breakdownZone.triggerPrice ||
        (evalPrice < activeZone.bottom && prevBar && prevBar.close < activeZone.bottom)
    ) {
        state = 'BREAKDOWN_CONFIRMED';
        const bodyRatio = clamp(Math.abs(evalBar.close - evalBar.open) / Math.max(evalBar.high - evalBar.low, eps), 0, 1);
        const l2Adj = l2Confluence.active ? -l2Confluence.imbalancePct * 0.15 : 0;
        confirmationScore = Math.round(
            clamp(
                42 +
                    clamp((activeZone.bottom - evalPrice) / curAtr, 0, 1.5) * 18 +
                    clamp(volumeRatio, 0.5, 2.5) * 12 +
                    bodyRatio * 15 +
                    l2Adj +
                    (isSqueezing ? 5 : 0),
                35,
                99
            )
        );
        if (latestEvent && latestEvent.barIndex === evalIdx && latestEvent.kind === 'BREAKDOWN') {
            latestEvent.confidence = confirmationScore;
        }
    } else if (isFreshEvent && latestEvent?.kind === 'FAKEOUT_BULL_TRAP' && evalPrice > activeZone.lowerBandTop) {
        state = 'FAKEOUT_BULL_TRAP';
        confirmationScore = latestEvent.confidence;
    } else if (isFreshEvent && latestEvent?.kind === 'FAKEOUT_BEAR_TRAP' && evalPrice < activeZone.upperBandBottom) {
        state = 'FAKEOUT_BEAR_TRAP';
        confirmationScore = latestEvent.confidence;
    } else if (efficiencyRatio > 0.72 && activeZone.qualityScore < 42) {
        state = 'TRENDING_EXPANSION';
        confirmationScore = Math.round(efficiencyRatio * 100);
    } else if (evalPrice >= activeZone.upperBandBottom) {
        state = 'TESTING_UPPER';
        confirmationScore = Math.round(clamp(50 + squeezeScore * 0.25 + (volumeRatio > 1.2 ? 12 : 0), 35, 92));
    } else if (evalPrice <= activeZone.lowerBandTop) {
        state = 'TESTING_LOWER';
        confirmationScore = Math.round(clamp(50 + squeezeScore * 0.25 + (volumeRatio > 1.2 ? 12 : 0), 35, 92));
    } else if (isSqueezing) {
        state = 'COILING';
        confirmationScore = squeezeScore;
    }

    // Live forming-bar preview when confirmOnClose is enabled
    let livePreviewState: TradingZoneState | null = null;
    if (confirmOnClose) {
        const liveEps = relEps(liveBar.close);
        const liveRange = Math.max(liveBar.high - liveBar.low, liveEps);
        const liveUpWick = Math.max(0, liveBar.high - Math.max(liveBar.open, liveBar.close));
        const liveLoWick = Math.max(0, Math.min(liveBar.open, liveBar.close) - liveBar.low);
        if (liveBar.close > breakoutZone.triggerPrice) {
            livePreviewState = 'BREAKOUT_CONFIRMED';
        } else if (liveBar.close < breakdownZone.triggerPrice) {
            livePreviewState = 'BREAKDOWN_CONFIRMED';
        } else if (
            liveBar.high >= breakoutZone.triggerPrice &&
            liveBar.close <= activeZone.top &&
            liveUpWick / liveRange >= 0.38
        ) {
            livePreviewState = 'FAKEOUT_BULL_TRAP';
        } else if (
            liveBar.low <= breakdownZone.triggerPrice &&
            liveBar.close >= activeZone.bottom &&
            liveLoWick / liveRange >= 0.38
        ) {
            livePreviewState = 'FAKEOUT_BEAR_TRAP';
        }
    }

    // Directional Breakout Bias (0-100, >55 Bullish, <45 Bearish)
    let upVol = 0;
    let downVol = 0;
    const pressureSlice = candles.slice(Math.max(activeZone.startIndex, evalIdx - 13), evalIdx + 1);
    const hasPressureVol = pressureSlice.some((b) => (b.volume || 0) > 0);
    for (const bar of pressureSlice) {
        const volW = hasPressureVol ? (bar.volume || 0) : 1;
        if (volW <= 0) continue;
        const bEps = relEps(bar.close);
        const w = volW * (clamp(Math.abs(bar.close - bar.open) / Math.max(bar.high - bar.low, bEps), 0, 1) + 0.25);
        if (bar.close > bar.open) upVol += w;
        else if (bar.close < bar.open) downVol += w;
        else {
            upVol += w * 0.5;
            downVol += w * 0.5;
        }
    }
    const volPressurePct = upVol + downVol > 0 ? (upVol / (upVol + downVol)) * 100 : 50;
    const posScore = clamp(evalPositionPct, 0, 100);
    const pocScore = evalPrice >= activeZone.poc ? 62 : 38;
    const l2Score = l2Confluence.active ? clamp(50 + l2Confluence.imbalancePct * 0.5, 0, 100) : volPressurePct;

    let rawBias = posScore * 0.35 + volPressurePct * 0.30 + pocScore * 0.15 + l2Score * 0.20;
    if (state === 'FAKEOUT_BULL_TRAP') rawBias = Math.min(rawBias, 36);
    if (state === 'FAKEOUT_BEAR_TRAP') rawBias = Math.max(rawBias, 64);

    const biasPct = Math.round(clamp(rawBias, 5, 95));
    const biasDirection: 'bullish' | 'bearish' | 'neutral' =
        biasPct >= 56 ? 'bullish' : biasPct <= 44 ? 'bearish' : 'neutral';

    // Optional Historical Broken Zones (up to 3 prior distinct broken zones before activeZone.startIndex)
    const historicalZones: TradingZoneBox[] = [];
    if (includeHistorical && activeZone.startIndex >= 24) {
        const histWin =
            sensitivity === 'tight'
                ? clamp(Math.floor(lookback * 0.35), 14, 28)
                : sensitivity === 'wide'
                    ? clamp(Math.floor(lookback * 0.5), 24, 60)
                    : clamp(Math.floor(lookback * 0.45), 18, 40);
        let cursorEnd = activeZone.startIndex - 3;
        while (cursorEnd >= histWin + 4 && historicalZones.length < 3) {
            const localAtr = atrArr[cursorEnd] > eps ? atrArr[cursorEnd] : curAtr;
            const cand = evaluateCandidateBox(candles, cursorEnd - histWin + 1, cursorEnd, localAtr, atrMult, false);
            if (cand && cand.qualityScore >= 46) {
                // Require an actual post-box close beyond top or bottom within 10 bars
                let resolution: 'BREAKOUT' | 'BREAKDOWN' | null = null;
                const postLimit = Math.min(evalIdx, cursorEnd + 10);
                for (let k = cursorEnd + 1; k <= postLimit; k++) {
                    if (candles[k].close > cand.top) {
                        resolution = 'BREAKOUT';
                        break;
                    }
                    if (candles[k].close < cand.bottom) {
                        resolution = 'BREAKDOWN';
                        break;
                    }
                }

                // Prevent chopping a single prolonged consolidation into duplicate overlapping price slices
                const adjacentZone = historicalZones.length > 0 ? historicalZones[historicalZones.length - 1] : activeZone;
                const isAdjacentDuplicate =
                    adjacentZone.startIndex - cursorEnd <= 12 &&
                    priceRangeOverlapRatio(cand, adjacentZone) >= 0.75;

                if (resolution && !isAdjacentDuplicate) {
                    const candWithVp = attachVolumeProfile(cand, candles);
                    historicalZones.push({ ...candWithVp, resolution });
                    cursorEnd = cand.startIndex - 5;
                } else {
                    cursorEnd -= Math.max(8, Math.floor(histWin * 0.5));
                }
            } else {
                cursorEnd -= Math.max(8, Math.floor(histWin * 0.5));
            }
        }
        historicalZones.reverse();
    }

    return {
        state,
        stateLabel: getStateDisplayLabel(state),
        currentPrice,
        atr: curAtr,
        efficiencyRatio: Number(efficiencyRatio.toFixed(2)),
        squeezeScore,
        isSqueezing,
        biasPct,
        biasDirection,
        confirmationScore,
        volumeRatio: Number(volumeRatio.toFixed(2)),
        pricePositionPct: Number(pricePositionPct.toFixed(1)),
        activeZone,
        breakoutZone,
        breakdownZone,
        breakoutTargets,
        breakdownTargets,
        l2Confluence,
        events: events.slice(-8),
        latestEvent,
        historicalZones,
        calculatedAtBar: evalIdx,
        isConfirmedOnClose: confirmOnClose,
        evaluatedBarTime: evalBar.time,
        livePreviewState,
    };
}

export function evaluateMtfTradingZoneFromResult(
    ltfResult: TradingZoneResult,
    htfResult: TradingZoneResult | null,
    htfTimeframe: string
): TradingZoneMtfConfluence | null {
    if (!htfResult) return null;

    let ltfBull = false;
    let ltfBear = false;
    if (
        ltfResult.state === 'BREAKOUT_CONFIRMED' ||
        ltfResult.state === 'TESTING_UPPER' ||
        ltfResult.state === 'FAKEOUT_BEAR_TRAP'
    ) {
        ltfBull = true;
    } else if (
        ltfResult.state === 'BREAKDOWN_CONFIRMED' ||
        ltfResult.state === 'TESTING_LOWER' ||
        ltfResult.state === 'FAKEOUT_BULL_TRAP'
    ) {
        ltfBear = true;
    } else {
        ltfBull = ltfResult.biasDirection === 'bullish';
        ltfBear = ltfResult.biasDirection === 'bearish';
    }

    const cur = ltfResult.currentPrice;
    const nearHtfCeiling = cur >= htfResult.activeZone.upperBandBottom && cur <= htfResult.breakoutZone.triggerPrice;
    const nearHtfFloor = cur <= htfResult.activeZone.lowerBandTop && cur >= htfResult.breakdownZone.triggerPrice;

    const tfLabel = htfTimeframe.toUpperCase();
    let alignment: TradingZoneMtfConfluence['alignment'] = 'NEUTRAL';
    let summary = `${tfLabel} ${htfResult.stateLabel}`;

    const htfStrongBear =
        htfResult.state === 'BREAKDOWN_CONFIRMED' ||
        htfResult.state === 'FAKEOUT_BULL_TRAP' ||
        (htfResult.biasDirection === 'bearish' && htfResult.biasPct <= 40);
    const htfStrongBull =
        htfResult.state === 'BREAKOUT_CONFIRMED' ||
        htfResult.state === 'FAKEOUT_BEAR_TRAP' ||
        (htfResult.biasDirection === 'bullish' && htfResult.biasPct >= 60);

    if (ltfBull && nearHtfCeiling && htfResult.state !== 'BREAKOUT_CONFIRMED') {
        alignment = 'HTF_BLOCKED';
        summary = `${tfLabel} ceiling overhead`;
    } else if (ltfBear && nearHtfFloor && htfResult.state !== 'BREAKDOWN_CONFIRMED') {
        alignment = 'HTF_BLOCKED';
        summary = `${tfLabel} floor below`;
    } else if (ltfBull && htfStrongBear) {
        alignment = 'HTF_BLOCKED';
        summary = `${tfLabel} bearish opposition`;
    } else if (ltfBear && htfStrongBull) {
        alignment = 'HTF_BLOCKED';
        summary = `${tfLabel} bullish opposition`;
    } else if (ltfBull && (htfResult.biasDirection === 'bullish' || htfResult.state === 'BREAKOUT_CONFIRMED')) {
        alignment = 'ALIGNED_BULL';
        summary = `${tfLabel} bullish alignment`;
    } else if (ltfBear && (htfResult.biasDirection === 'bearish' || htfResult.state === 'BREAKDOWN_CONFIRMED')) {
        alignment = 'ALIGNED_BEAR';
        summary = `${tfLabel} bearish alignment`;
    }

    return {
        timeframe: htfTimeframe,
        state: htfResult.state,
        zoneTop: htfResult.activeZone.top,
        zoneBottom: htfResult.activeZone.bottom,
        poc: htfResult.activeZone.poc,
        biasPct: htfResult.biasPct,
        alignment,
        summary,
    };
}

export function evaluateMtfTradingZone(
    ltfResult: TradingZoneResult,
    htfRawCandles: any[],
    htfTimeframe: string,
    lookback: number = 80,
    sensitivity: TradingZoneSensitivity = 'balanced',
    atrMultiplier: number = 0.45,
    confirmOnClose: boolean = false
): TradingZoneMtfConfluence | null {
    if (!Array.isArray(htfRawCandles) || htfRawCandles.length < 20) return null;

    // Reconcile the cached HTF last bar with live LTF currentPrice so HTF state isn't stale
    const livePx = ltfResult.currentPrice;
    let sourceCandles = htfRawCandles;
    if (Number.isFinite(livePx) && livePx > 0) {
        const lastRaw = htfRawCandles[htfRawCandles.length - 1];
        if (lastRaw) {
            sourceCandles = htfRawCandles.slice();
            const lastHigh = Number(lastRaw.high ?? livePx);
            const lastLow = Number(lastRaw.low ?? livePx);
            sourceCandles[sourceCandles.length - 1] = {
                ...lastRaw,
                high: Number.isFinite(lastHigh) ? Math.max(lastHigh, livePx) : livePx,
                low: Number.isFinite(lastLow) ? Math.min(lastLow, livePx) : livePx,
                close: livePx,
            };
        }
    }

    const htf = calculateTradingZonePro(sourceCandles, {
        lookback: Math.min(lookback, 120),
        sensitivity,
        atrMultiplier,
        includeHistorical: false,
        confirmOnClose,
    });
    return evaluateMtfTradingZoneFromResult(ltfResult, htf, htfTimeframe);
}
