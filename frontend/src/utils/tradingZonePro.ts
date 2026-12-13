/**
 * Auto Trading Zone & Breakout/Breakdown Pro Engine
 * =================================================
 * Universal institutional-grade quant engine (OHLCV core + optional L2 Orderbook confluence):
 * - Auto-detects the active Current Trading Zone (Consolidation / Accumulation / Distribution)
 *   using pivot clustering, body-anchored percentiles, and OHLCV Volume Profile (VAH / POC / VAL).
 * - Measures Volatility Compression / Squeeze (BB vs KC + ATR contraction) for Pre-Breakout Coiling warnings.
 * - Projects ATR-buffered Breakout Zone (above) & Breakdown Zone (below) with Measured Move TP1/TP2 targets.
 * - Classifies Real Breakouts/Breakdowns vs. Fakeout Liquidity Sweep Traps with 0-100% Confirmation Score.
 * - Extracts up to 3 prior broken Historical Zones and supports Multi-Timeframe (MTF) Zone Confluence.
 */

import type { OrderFlowFusionSummary } from './tradingZoneOrderFlowFusion';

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
    walls?: Array<{ price?: number; type?: string; size?: number; notional_usd?: number }>;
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
    orderFlowFusion?: OrderFlowFusionSummary;
}

export interface TradingZoneOptions {
    lookback?: number;
    sensitivity?: TradingZoneSensitivity;
    atrMultiplier?: number;
    includeHistorical?: boolean;
    orderbook?: TradingZoneOrderbookInput | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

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
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (!c) continue;
        const tRaw = Number(c.time);
        const time = tRaw > 10_000_000_000 ? Math.floor(tRaw / 1000) : tRaw;
        const open = Number(c.open ?? c.close);
        const high = Number(c.high ?? Math.max(open, Number(c.close)));
        const low = Number(c.low ?? Math.min(open, Number(c.close)));
        const close = Number(c.close);
        const volume = Number(c.volume ?? 0);
        if (
            Number.isFinite(time) &&
            Number.isFinite(open) &&
            Number.isFinite(high) &&
            Number.isFinite(low) &&
            Number.isFinite(close) &&
            high >= low &&
            close > 0
        ) {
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
    if (!Number.isFinite(span) || span <= 0 || slice.length === 0) {
        const mid = (highBound + lowBound) / 2;
        return { poc: mid, vah: highBound, val: lowBound, binsNormalized: [] };
    }

    const step = span / bins;
    const profile = new Array<number>(bins).fill(0);
    let totalVol = 0;

    for (let i = 0; i < slice.length; i++) {
        const c = slice[i];
        // Skip candles completely outside the zone bounds so outlier bars don't skew edge bins
        if (c.high < lowBound || c.low > highBound) continue;
        const vol = c.volume && c.volume > 0 ? c.volume : 1;
        const lo = clamp(c.low, lowBound, highBound);
        const hi = clamp(c.high, lowBound, highBound);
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

function computeSqueezeMetrics(
    candles: TradingZoneCandle[],
    atrArr: number[]
): { squeezeScore: number; isSqueezing: boolean } {
    const n = candles.length;
    const len = Math.min(20, n);
    if (len < 10) return { squeezeScore: 0, isSqueezing: false };

    let sum = 0;
    for (let i = n - len; i < n; i++) sum += candles[i].close;
    const mean = sum / len;

    let varSum = 0;
    for (let i = n - len; i < n; i++) {
        const d = candles[i].close - mean;
        varSum += d * d;
    }
    const stdDev = Math.sqrt(varSum / len);
    const curAtr = atrArr[n - 1] || 0;
    if (curAtr <= 0) return { squeezeScore: 0, isSqueezing: false };

    // BB(20, 2.0) width vs KC(20, 1.5) width
    const bbHalf = 2.0 * stdDev;
    const kcHalf = 1.5 * curAtr;
    const bbKcRatio = bbHalf / Math.max(kcHalf, 1e-12);

    // Recent ATR contraction relative to 50-bar baseline ATR
    const baseStart = Math.max(0, n - 55);
    let baseAtrSum = 0;
    let baseCount = 0;
    for (let i = baseStart; i < n; i++) {
        if (atrArr[i] > 0) {
            baseAtrSum += atrArr[i];
            baseCount++;
        }
    }
    const baseAtr = baseCount > 0 ? baseAtrSum / baseCount : curAtr;
    const atrRatio = curAtr / Math.max(baseAtr, 1e-12);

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
    if (pathLen <= 1e-12) return 0;
    return clamp(netChange / pathLen, 0, 1);
}

function evaluateCandidateBox(
    candles: TradingZoneCandle[],
    startIdx: number,
    endIdx: number,
    atr: number,
    atrMult: number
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
    const driftRatio = Math.abs(lateMean - earlyMean) / Math.max(rangeHeight, 1e-12);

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

    const vp = computeVolumeProfile(slice, bottom, top, 24);
    const equilibrium = (top + bottom) / 2;
    const widthPct = bottom > 0 ? (rangeHeight / bottom) * 100 : 0;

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
        poc: vp.poc,
        vah: vp.vah,
        val: vp.val,
        volumeProfileBins: vp.binsNormalized,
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
    breakdownZone: TradingZoneBand
): TradingZoneL2Confluence {
    if (!orderbook) {
        return { active: false, bidWallUsd: 0, askWallUsd: 0, imbalancePct: 0, biasLabel: 'OFFLINE' };
    }

    let bidWallUsd = 0;
    let askWallUsd = 0;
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

    for (const row of bids) {
        const parsed = parseLevel(row);
        if (parsed && parsed.px >= lowerMin && parsed.px <= lowerMax) {
            bidWallUsd += parsed.notional;
        }
    }
    for (const row of asks) {
        const parsed = parseLevel(row);
        if (parsed && parsed.px >= upperMin && parsed.px <= upperMax) {
            askWallUsd += parsed.notional;
        }
    }

    // Fallback to detected walls array if raw bids/asks didn't cover the zone
    if (bidWallUsd === 0 && askWallUsd === 0 && walls.length > 0) {
        for (const w of walls) {
            const parsed = parseLevel(w);
            if (!parsed) continue;
            const t = String(w.type || '').toLowerCase();
            if (t === 'buy' && parsed.px >= lowerMin && parsed.px <= lowerMax) {
                bidWallUsd += parsed.notional;
            } else if (t === 'sell' && parsed.px >= upperMin && parsed.px <= upperMax) {
                askWallUsd += parsed.notional;
            }
        }
    }

    const total = bidWallUsd + askWallUsd;
    if (total <= 0) {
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

export function calculateTradingZonePro(
    rawCandles: any[],
    options: TradingZoneOptions = {}
): TradingZoneResult | null {
    const candles = normalizeCandles(rawCandles);
    const n = candles.length;
    if (n < 20) return null;

    const sensitivity: TradingZoneSensitivity = options.sensitivity || 'balanced';
    const lookback = clamp(Math.floor(Number(options.lookback) || 80), 20, Math.min(500, n));
    const atrMult = clamp(Number(options.atrMultiplier) || 0.45, 0.15, 2.0);
    const includeHistorical = Boolean(options.includeHistorical);

    const atrArr = computeRmaAtr(candles, 14);
    const curAtr = atrArr[n - 1];
    if (!Number.isFinite(curAtr) || curAtr <= 0) return null;

    // Candidate consolidation windows scaled by sensitivity
    const baseWindows =
        sensitivity === 'tight'
            ? [14, 20, 28, 38, 50]
            : sensitivity === 'wide'
                ? [32, 48, 72, 100, 140, 180]
                : [20, 30, 44, 64, 88, 120];
    const windows = baseWindows.filter((w) => w <= lookback && w < n - 2);
    if (windows.length === 0) {
        windows.push(Math.max(12, Math.min(lookback, n - 1)));
    }

    // Check windows ending at live bar AND 1..4 bars ago so a fresh breakout/fakeout preserves the parent box
    const endOffsets = [0, 1, 2, 3, 4];
    let bestBox: TradingZoneBox | null = null;
    let bestScore = -1e9;

    for (const offset of endOffsets) {
        const endIdx = n - 1 - offset;
        if (endIdx < 14) continue;
        const localAtr = atrArr[endIdx] || curAtr;

        for (const win of windows) {
            const startIdx = endIdx - win + 1;
            if (startIdx < 0) continue;
            const candidate = evaluateCandidateBox(candles, startIdx, endIdx, localAtr, atrMult);
            if (!candidate) continue;

            // If we stepped back `offset` bars, only prefer it if recent bars are actively breaking/sweeping this box
            let offsetAdjust = 0;
            if (offset > 0) {
                const postSlice = candles.slice(endIdx + 1);
                const brokeUp = postSlice.some((b) => b.high > candidate.top);
                const brokeDown = postSlice.some((b) => b.low < candidate.bottom);
                const lastClose = candles[n - 1].close;
                const distFromBox = lastClose > candidate.top
                    ? lastClose - candidate.top
                    : lastClose < candidate.bottom
                        ? candidate.bottom - lastClose
                        : 0;
                const boxH = candidate.top - candidate.bottom;
                if ((brokeUp || brokeDown) && distFromBox <= boxH * 1.85) {
                    offsetAdjust = 4 - offset * 0.5;
                } else {
                    offsetAdjust = -12 - offset * 2;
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
        const fallbackWin = Math.min(lookback, Math.max(16, n - 1));
        const startIdx = Math.max(0, n - fallbackWin);
        const slice = candles.slice(startIdx);
        const top = Math.max(...slice.map((c) => c.high));
        const bottom = Math.min(...slice.map((c) => c.low));
        if (top <= bottom) return null;
        const vp = computeVolumeProfile(slice, bottom, top, 24);
        const h = top - bottom;
        const bt = clamp(curAtr * atrMult * 0.65, h * 0.04, h * 0.22);
        bestBox = {
            startIndex: startIdx,
            endIndex: n - 1,
            startTime: slice[0].time,
            endTime: slice[slice.length - 1].time,
            durationBars: slice.length,
            top,
            bottom,
            upperBandBottom: top - bt,
            lowerBandTop: bottom + bt,
            equilibrium: (top + bottom) / 2,
            poc: vp.poc,
            vah: vp.vah,
            val: vp.val,
            volumeProfileBins: vp.binsNormalized,
            widthPct: bottom > 0 ? (h / bottom) * 100 : 0,
            upperTouches: 1,
            lowerTouches: 1,
            containmentPct: 80,
            qualityScore: 45,
            resolution: 'ACTIVE',
        };
    }

    // Extend active box visual right-edge to the latest candle
    const activeZone: TradingZoneBox = {
        ...bestBox,
        endIndex: n - 1,
        endTime: candles[n - 1].time,
        durationBars: n - bestBox.startIndex,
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

    // Measured move targets (0.618x and 1.0x range projection)
    const brkEntry = breakoutZone.triggerPrice;
    const brkInvalid = Math.min(activeZone.poc, activeZone.equilibrium);
    const brkRisk = Math.max(brkEntry - brkInvalid, curAtr * 0.5);
    const brkTp1 = activeZone.top + rangeHeight * 0.618;
    const brkTp2 = activeZone.top + rangeHeight * 1.0;

    const breakoutTargets: TradingZoneTargets = {
        tp1: brkTp1,
        tp2: brkTp2,
        invalidation: brkInvalid,
        rrTp1: Number(Math.max(0.1, (brkTp1 - brkEntry) / brkRisk).toFixed(2)),
        rrTp2: Number(Math.max(0.2, (brkTp2 - brkEntry) / brkRisk).toFixed(2)),
    };

    const bkdEntry = breakdownZone.triggerPrice;
    const bkdInvalid = Math.max(activeZone.poc, activeZone.equilibrium);
    const bkdRisk = Math.max(bkdInvalid - bkdEntry, curAtr * 0.5);
    const bkdTp1 = Math.max(0, activeZone.bottom - rangeHeight * 0.618);
    const bkdTp2 = Math.max(0, activeZone.bottom - rangeHeight * 1.0);

    const breakdownTargets: TradingZoneTargets = {
        tp1: bkdTp1,
        tp2: bkdTp2,
        invalidation: bkdInvalid,
        rrTp1: Number(Math.max(0.1, (bkdEntry - bkdTp1) / bkdRisk).toFixed(2)),
        rrTp2: Number(Math.max(0.2, (bkdEntry - bkdTp2) / bkdRisk).toFixed(2)),
    };

    // Squeeze, Efficiency Ratio, Volume Ratio
    const { squeezeScore, isSqueezing } = computeSqueezeMetrics(candles, atrArr);
    const recentSlice = candles.slice(Math.max(0, activeZone.startIndex));
    const efficiencyRatio = computeEfficiencyRatio(recentSlice);

    const volWinStart = Math.max(0, n - 21);
    let volSum = 0;
    let volCount = 0;
    for (let i = volWinStart; i < n - 1; i++) {
        if ((candles[i].volume || 0) > 0) {
            volSum += candles[i].volume || 0;
            volCount++;
        }
    }
    const avgVol = volCount > 0 ? volSum / volCount : 0;
    const lastBar = candles[n - 1];
    const prevBar = candles[n - 2];
    const volumeRatio = avgVol > 0 && (lastBar.volume || 0) > 0 ? (lastBar.volume || 0) / avgVol : 1.0;

    // L2 Orderbook Confluence
    const l2Confluence = evaluateL2OrderbookConfluence(
        options.orderbook,
        activeZone,
        breakoutZone,
        breakdownZone
    );

    // Detect Breakout / Breakdown / Fakeout Trap events inside active zone lifespan
    const events: TradingZoneEvent[] = [];
    const scanStart = Math.max(activeZone.startIndex + 4, n - Math.min(activeZone.durationBars, 40));

    for (let i = scanStart; i < n; i++) {
        const bar = candles[i];
        const prev = candles[i - 1];
        const barRange = Math.max(bar.high - bar.low, 1e-12);
        const bodySize = Math.abs(bar.close - bar.open);
        const upperWick = bar.high - Math.max(bar.open, bar.close);
        const lowerWick = Math.min(bar.open, bar.close) - bar.low;
        // Use local preceding 20-bar volume average so historical events aren't distorted by later volume spikes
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
        const barVolRatio = locAvgVol > 0 && (bar.volume || 0) > 0 ? (bar.volume || 0) / locAvgVol : 1.0;

        const isBullFakeout =
            bar.high >= breakoutZone.triggerPrice &&
            bar.close <= activeZone.top &&
            upperWick / barRange >= 0.38;

        const isBearFakeout =
            bar.low <= breakdownZone.triggerPrice &&
            bar.close >= activeZone.bottom &&
            lowerWick / barRange >= 0.38;

        const isTwoBarBullTrap =
            prev &&
            prev.close > activeZone.top &&
            prev.high >= breakoutZone.triggerPrice &&
            bar.close < activeZone.upperBandBottom &&
            bar.close < bar.open;

        const isTwoBarBearTrap =
            prev &&
            prev.close < activeZone.bottom &&
            prev.low <= breakdownZone.triggerPrice &&
            bar.close > activeZone.lowerBandTop &&
            bar.close > bar.open;

        const isBreakout =
            bar.close > breakoutZone.triggerPrice &&
            (!prev || prev.close <= breakoutZone.triggerPrice) &&
            bar.close > bar.open;

        const isBreakdown =
            bar.close < breakdownZone.triggerPrice &&
            (!prev || prev.close >= breakdownZone.triggerPrice) &&
            bar.close < bar.open;

        if (isBullFakeout || isTwoBarBullTrap) {
            const trapPrice =
                isTwoBarBullTrap && !isBullFakeout && prev ? Math.max(bar.high, prev.high) : bar.high;
            const rejStrength =
                isTwoBarBullTrap && !isBullFakeout && prev
                    ? Math.max(upperWick / barRange, bodySize / barRange)
                    : upperWick / barRange;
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
        } else if (isBearFakeout || isTwoBarBearTrap) {
            const trapPrice =
                isTwoBarBearTrap && !isBearFakeout && prev ? Math.min(bar.low, prev.low) : bar.low;
            const rejStrength =
                isTwoBarBearTrap && !isBearFakeout && prev
                    ? Math.max(lowerWick / barRange, bodySize / barRange)
                    : lowerWick / barRange;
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
        } else if (isBreakout) {
            const bodyDom = bodySize / barRange;
            const extAtr = clamp((bar.close - activeZone.top) / Math.max(curAtr, 1e-12), 0, 2);
            const volScore = clamp((barVolRatio / 1.8) * 100, 15, 100);
            const l2Boost = l2Confluence.active ? clamp(50 + l2Confluence.imbalancePct * 0.5, 0, 100) : volScore;
            const conf = Math.round(
                clamp(
                    (extAtr / 1.2) * 28 +
                        bodyDom * 26 +
                        volScore * 0.28 +
                        l2Boost * 0.18 +
                        (isSqueezing ? 8 : 0),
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
                reason: `Confirmed close above breakout trigger (${barVolRatio.toFixed(1)}x vol)`,
            });
        } else if (isBreakdown) {
            const bodyDom = bodySize / barRange;
            const extAtr = clamp((activeZone.bottom - bar.close) / Math.max(curAtr, 1e-12), 0, 2);
            const volScore = clamp((barVolRatio / 1.8) * 100, 15, 100);
            const l2Boost = l2Confluence.active ? clamp(50 - l2Confluence.imbalancePct * 0.5, 0, 100) : volScore;
            const conf = Math.round(
                clamp(
                    (extAtr / 1.2) * 28 +
                        bodyDom * 26 +
                        volScore * 0.28 +
                        l2Boost * 0.18 +
                        (isSqueezing ? 8 : 0),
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
                reason: `Confirmed close below breakdown trigger (${barVolRatio.toFixed(1)}x vol)`,
            });
        }
    }

    // Determine Current State & Confirmation Score
    const currentPrice = lastBar.close;
    const pricePositionPct = ((currentPrice - activeZone.bottom) / rangeHeight) * 100;
    const latestEvent = events.length > 0 ? events[events.length - 1] : null;
    const isFreshEvent = latestEvent ? n - 1 - latestEvent.barIndex <= 2 : false;

    let state: TradingZoneState = 'CONSOLIDATING';
    let confirmationScore = Math.round(activeZone.qualityScore * 0.7 + squeezeScore * 0.3);

    if (currentPrice > activeZone.top + rangeHeight * 0.72 || currentPrice < activeZone.bottom - rangeHeight * 0.72) {
        state = 'TRENDING_EXPANSION';
        confirmationScore = Math.round(clamp(65 + Math.min(volumeRatio, 2.5) * 12, 50, 98));
    } else if (
        currentPrice > breakoutZone.triggerPrice ||
        (currentPrice > activeZone.top && prevBar && prevBar.close > activeZone.top)
    ) {
        state = 'BREAKOUT_CONFIRMED';
        const bodyRatio = Math.abs(lastBar.close - lastBar.open) / Math.max(lastBar.high - lastBar.low, 1e-12);
        const l2Adj = l2Confluence.active ? l2Confluence.imbalancePct * 0.15 : 0;
        confirmationScore = Math.round(
            clamp(
                42 +
                    clamp((currentPrice - activeZone.top) / curAtr, 0, 1.5) * 18 +
                    clamp(volumeRatio, 0.5, 2.5) * 12 +
                    bodyRatio * 15 +
                    l2Adj,
                35,
                99
            )
        );
    } else if (
        currentPrice < breakdownZone.triggerPrice ||
        (currentPrice < activeZone.bottom && prevBar && prevBar.close < activeZone.bottom)
    ) {
        state = 'BREAKDOWN_CONFIRMED';
        const bodyRatio = Math.abs(lastBar.close - lastBar.open) / Math.max(lastBar.high - lastBar.low, 1e-12);
        const l2Adj = l2Confluence.active ? -l2Confluence.imbalancePct * 0.15 : 0;
        confirmationScore = Math.round(
            clamp(
                42 +
                    clamp((activeZone.bottom - currentPrice) / curAtr, 0, 1.5) * 18 +
                    clamp(volumeRatio, 0.5, 2.5) * 12 +
                    bodyRatio * 15 +
                    l2Adj,
                35,
                99
            )
        );
    } else if (isFreshEvent && latestEvent?.kind === 'FAKEOUT_BULL_TRAP') {
        state = 'FAKEOUT_BULL_TRAP';
        confirmationScore = latestEvent.confidence;
    } else if (isFreshEvent && latestEvent?.kind === 'FAKEOUT_BEAR_TRAP') {
        state = 'FAKEOUT_BEAR_TRAP';
        confirmationScore = latestEvent.confidence;
    } else if (currentPrice >= activeZone.upperBandBottom) {
        state = 'TESTING_UPPER';
        confirmationScore = Math.round(clamp(50 + squeezeScore * 0.25 + (volumeRatio > 1.2 ? 12 : 0), 35, 92));
    } else if (currentPrice <= activeZone.lowerBandTop) {
        state = 'TESTING_LOWER';
        confirmationScore = Math.round(clamp(50 + squeezeScore * 0.25 + (volumeRatio > 1.2 ? 12 : 0), 35, 92));
    } else if (isSqueezing) {
        state = 'COILING';
        confirmationScore = squeezeScore;
    } else if (efficiencyRatio > 0.72 && activeZone.qualityScore < 42) {
        state = 'TRENDING_EXPANSION';
        confirmationScore = Math.round(efficiencyRatio * 100);
    }

    // Directional Breakout Bias (0-100, >55 Bullish, <45 Bearish)
    let upVol = 0;
    let downVol = 0;
    const pressureSlice = candles.slice(Math.max(activeZone.startIndex, n - 14));
    for (const bar of pressureSlice) {
        const w = (bar.volume || 1) * (Math.abs(bar.close - bar.open) / Math.max(bar.high - bar.low, 1e-12) + 0.25);
        if (bar.close >= bar.open) upVol += w;
        else downVol += w;
    }
    const volPressurePct = upVol + downVol > 0 ? (upVol / (upVol + downVol)) * 100 : 50;
    const posScore = clamp(pricePositionPct, 0, 100);
    const pocScore = currentPrice >= activeZone.poc ? 62 : 38;
    const l2Score = l2Confluence.active ? clamp(50 + l2Confluence.imbalancePct * 0.5, 0, 100) : volPressurePct;

    let rawBias = posScore * 0.35 + volPressurePct * 0.30 + pocScore * 0.15 + l2Score * 0.20;
    if (state === 'FAKEOUT_BULL_TRAP') rawBias = Math.min(rawBias, 36);
    if (state === 'FAKEOUT_BEAR_TRAP') rawBias = Math.max(rawBias, 64);

    const biasPct = Math.round(clamp(rawBias, 5, 95));
    const biasDirection: 'bullish' | 'bearish' | 'neutral' =
        biasPct >= 56 ? 'bullish' : biasPct <= 44 ? 'bearish' : 'neutral';

    // Optional Historical Broken Zones (up to 3 prior non-overlapping zones before activeZone.startIndex)
    const historicalZones: TradingZoneBox[] = [];
    if (includeHistorical && activeZone.startIndex >= 28) {
        const histWin = Math.max(16, Math.min(40, Math.floor(lookback * 0.45)));
        let cursorEnd = activeZone.startIndex - 3;
        while (cursorEnd >= histWin + 4 && historicalZones.length < 3) {
            const localAtr = atrArr[cursorEnd] || curAtr;
            const cand = evaluateCandidateBox(candles, cursorEnd - histWin + 1, cursorEnd, localAtr, atrMult);
            if (cand && cand.qualityScore >= 46) {
                // Determine how it resolved
                const nextBar = candles[Math.min(n - 1, cursorEnd + 3)];
                const resolution: 'BREAKOUT' | 'BREAKDOWN' =
                    nextBar && nextBar.close >= cand.equilibrium ? 'BREAKOUT' : 'BREAKDOWN';
                historicalZones.push({ ...cand, resolution });
                cursorEnd = cand.startIndex - 5;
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
        calculatedAtBar: n - 1,
    };
}

export function evaluateMtfTradingZone(
    ltfResult: TradingZoneResult,
    htfRawCandles: any[],
    htfTimeframe: string,
    lookback: number = 80,
    sensitivity: TradingZoneSensitivity = 'balanced',
    atrMultiplier: number = 0.45
): TradingZoneMtfConfluence | null {
    const htf = calculateTradingZonePro(htfRawCandles, {
        lookback: Math.min(lookback, 120),
        sensitivity,
        atrMultiplier,
        includeHistorical: false,
    });
    if (!htf) return null;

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
    const nearHtfCeiling = cur >= htf.activeZone.upperBandBottom && cur <= htf.breakoutZone.triggerPrice;
    const nearHtfFloor = cur <= htf.activeZone.lowerBandTop && cur >= htf.breakdownZone.triggerPrice;

    let alignment: TradingZoneMtfConfluence['alignment'] = 'NEUTRAL';
    let summary = `${htfTimeframe.toUpperCase()} ${htf.stateLabel}`;

    if (ltfBull && nearHtfCeiling && htf.state !== 'BREAKOUT_CONFIRMED') {
        alignment = 'HTF_BLOCKED';
        summary = `${htfTimeframe.toUpperCase()} ceiling overhead`;
    } else if (ltfBear && nearHtfFloor && htf.state !== 'BREAKDOWN_CONFIRMED') {
        alignment = 'HTF_BLOCKED';
        summary = `${htfTimeframe.toUpperCase()} floor below`;
    } else if (ltfBull && (htf.biasDirection === 'bullish' || htf.state === 'BREAKOUT_CONFIRMED')) {
        alignment = 'ALIGNED_BULL';
        summary = `${htfTimeframe.toUpperCase()} bullish alignment`;
    } else if (ltfBear && (htf.biasDirection === 'bearish' || htf.state === 'BREAKDOWN_CONFIRMED')) {
        alignment = 'ALIGNED_BEAR';
        summary = `${htfTimeframe.toUpperCase()} bearish alignment`;
    }

    return {
        timeframe: htfTimeframe,
        state: htf.state,
        zoneTop: htf.activeZone.top,
        zoneBottom: htf.activeZone.bottom,
        poc: htf.activeZone.poc,
        biasPct: htf.biasPct,
        alignment,
        summary,
    };
}
