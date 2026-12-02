/**
 * Smart Money Concepts [LuxAlgo] — TypeScript Port
 * Original: © LuxAlgo (Attribution-NonCommercial-ShareAlike 4.0)
 * Ported to TypeScript for CosmoQuantAI by faithfully replicating
 * the Pine Script logic bar-by-bar.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SMCCandle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface SMCL2Wall {
    price: number;
    type: 'buy' | 'sell';
    size?: number;
}

export interface SMCCVDPoint {
    time: number;
    value: number;
}

export interface SMCFootprintTick {
    price: number;
    bid: number;
    ask: number;
    delta: number;
    volume: number;
}

export interface SMCFootprintCandle {
    time: number;
    ticks: SMCFootprintTick[];
}

/** A detected swing/internal pivot point */
export interface SMCPivot {
    currentLevel: number;
    lastLevel: number;
    crossed: boolean;
    barTime: number;
    barIndex: number;
}

/** BOS or CHoCH structure event */
export interface SMCStructureEvent {
    type: 'BOS' | 'CHoCH';
    bias: 'bullish' | 'bearish';
    level: number;
    fromTime: number;
    toTime: number;
    fromIndex: number;
    toIndex: number;
    isInternal: boolean;
    isTrap?: boolean;
}

/** An Order Block zone */
export interface SMCOrderBlock {
    barHigh: number;
    barLow: number;
    barTime: number;
    toTime: number; // extends to last bar
    bias: 'bullish' | 'bearish';
    isInternal: boolean;
    isValidated?: boolean;
}

/** A Fair Value Gap zone */
export interface SMCFairValueGap {
    top: number;
    bottom: number;
    midpoint: number;
    bias: 'bullish' | 'bearish';
    startTime: number;
    endTime: number;
    barIndex: number;
    microImbalances?: number[];
}

/** Equal High or Equal Low */
export interface SMCEqualHL {
    type: 'EQH' | 'EQL';
    level: number;
    fromTime: number;
    fromIndex: number;
    toTime: number;
    toIndex: number;
    isSweep?: boolean;
}

/** Trailing swing extremes for Strong/Weak H/L display */
export interface SMCTrailingExtreme {
    top: number;
    bottom: number;
    lastTopTime: number;
    lastBottomTime: number;
    lastTopIndex: number;
    lastBottomIndex: number;
    barTime: number;
    barIndex: number;
}

/** Premium / Discount / Equilibrium zones */
export interface SMCZones {
    top: number;
    bottom: number;
    equilibrium: number;
    /** Start of the current swing (for zone box left edge) */
    startTime: number;
}

/** A detected candlestick pattern at a swing point */
export interface SMCSwingPattern {
    time: number;
    level: number;
    type: 'bullish' | 'bearish' | 'neutral';
    patternName: string;
}

/** Full result of a single SMC calculation pass */
export interface SMCResult {
    structureEvents: SMCStructureEvent[];
    /** Full unfiltered structure timeline used by Pro analytics (Breakers, HUD, Alerts) */
    rawStructureEvents?: SMCStructureEvent[];
    internalOrderBlocks: SMCOrderBlock[];
    swingOrderBlocks: SMCOrderBlock[];
    fairValueGaps: SMCFairValueGap[];
    equalHighsLows: SMCEqualHL[];
    swingPatterns: SMCSwingPattern[];
    trailingExtreme: SMCTrailingExtreme | null;
    zones: SMCZones | null;
    /** Last swing trend bias */
    swingBias: 'bullish' | 'bearish' | 'neutral';
    /** Last internal trend bias */
    internalBias: 'bullish' | 'bearish' | 'neutral';
}

export interface SMCSettings {
    mode: 'Historical' | 'Present';
    style: 'Colored' | 'Monochrome';
    // Internal Structure
    showInternals: boolean;
    internalBullFilter: 'All' | 'BOS' | 'CHoCH';
    internalBearFilter: 'All' | 'BOS' | 'CHoCH';
    confluenceFilter: boolean;
    // Swing Structure
    showSwing: boolean;
    swingBullFilter: 'All' | 'BOS' | 'CHoCH';
    swingBearFilter: 'All' | 'BOS' | 'CHoCH';
    showSwingPoints: boolean;
    swingLength: number;
    showStrongWeakHL: boolean;
    // Order Blocks
    showInternalOB: boolean;
    internalOBCount: number;
    showSwingOB: boolean;
    swingOBCount: number;
    obFilter: 'Atr' | 'CumMeanRange';
    obMitigation: 'Close' | 'High/Low';
    // Equal Highs/Lows
    showEqualHL: boolean;
    equalHLLength: number;
    equalHLThreshold: number;
    // Fair Value Gaps
    showFVG: boolean;
    fvgAutoThreshold: boolean;
    fvgExtendBars: number;
    // Premium / Discount Zones
    showPDZones: boolean;
    
    // Order Flow / Secret Features
    smcL2Validation?: boolean;
    smcCVDTrap?: boolean;
    smcMicroFVG?: boolean;
    smcSweepDetection?: boolean;
    smcShowSwingPatterns?: boolean;
}

export const DEFAULT_SMC_SETTINGS: SMCSettings = {
    mode: 'Historical',
    style: 'Colored',
    showInternals: true,
    internalBullFilter: 'All',
    internalBearFilter: 'All',
    confluenceFilter: false,
    showSwing: true,
    swingBullFilter: 'All',
    swingBearFilter: 'All',
    showSwingPoints: false,
    swingLength: 50,
    showStrongWeakHL: true,
    showInternalOB: true,
    internalOBCount: 5,
    showSwingOB: false,
    swingOBCount: 5,
    obFilter: 'Atr',
    obMitigation: 'High/Low',
    showEqualHL: true,
    equalHLLength: 3,
    equalHLThreshold: 0.1,
    showFVG: false,
    fvgAutoThreshold: true,
    fvgExtendBars: 1,
    showPDZones: false,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Normalize any epoch timestamp (ms or sec) to whole seconds */
function normalizeSec(t: number): number {
    if (!Number.isFinite(t) || t <= 0) return 0;
    return t >= 10_000_000_000 ? Math.floor(t / 1000) : Math.floor(t);
}

/** Wilder RMA (safe for arrays shorter than period) */
function rma(values: number[], period: number): number[] {
    const n = values.length;
    const result: number[] = new Array(n).fill(0);
    if (n === 0) return result;
    const effPeriod = Math.max(1, Math.min(period, n));
    let sum = 0;
    for (let i = 0; i < effPeriod; i++) {
        sum += values[i];
        result[i] = sum / (i + 1);
    }
    const alpha = 1 / effPeriod;
    for (let i = effPeriod; i < n; i++) {
        result[i] = alpha * values[i] + (1 - alpha) * result[i - 1];
    }
    return result;
}

/** ATR using Wilder's RMA (handles < 200 candle datasets gracefully) */
function calculateATR(candles: SMCCandle[], period: number = 200): number[] {
    if (candles.length === 0) return [];
    const trs: number[] = [Math.max(0, candles[0].high - candles[0].low)];
    for (let i = 1; i < candles.length; i++) {
        const h = candles[i].high;
        const l = candles[i].low;
        const pc = candles[i - 1].close;
        trs.push(Math.max(0, h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }
    return rma(trs, period);
}

/**
 * Updates the current "leg" value at candle index `i` using `size` lookback.
 * Mirrors Pine's persistent `var leg`: returns 1 (BULLISH_LEG) on new pivot low,
 * 0 (BEARISH_LEG) on new pivot high, or preserves `currentLeg` otherwise.
 */
function nextLeg(candles: SMCCandle[], i: number, size: number, currentLeg: 0 | 1): 0 | 1 {
    if (i < size || size < 1) return currentLeg;
    const high_i = candles[i - size].high;
    const low_i = candles[i - size].low;

    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - size + 1; j <= i; j++) {
        if (candles[j].high > highest) highest = candles[j].high;
        if (candles[j].low < lowest) lowest = candles[j].low;
    }

    if (high_i > highest) return 0; // BEARISH_LEG (pivot high formed at i - size)
    if (low_i < lowest) return 1;   // BULLISH_LEG (pivot low formed at i - size)
    return currentLeg;
}

// ─── Main SMC Calculation ─────────────────────────────────────────────────────

/** Detects reversal candlestick pattern at index i */
function detectCandlePattern(candles: SMCCandle[], i: number): { type: 'bullish' | 'bearish' | 'neutral', name: string } | null {
    if (i < 2 || i >= candles.length) return null;
    
    const c0 = candles[i];
    const c1 = candles[i - 1];
    const c2 = candles[i - 2];

    const body0 = Math.abs(c0.close - c0.open);
    const range0 = c0.high - c0.low;
    
    const isBull0 = c0.close > c0.open;
    const isBear0 = c0.close < c0.open;
    const isBull1 = c1.close > c1.open;
    const isBear1 = c1.close < c1.open;

    // Doji
    if (body0 <= range0 * 0.25) return { type: 'neutral', name: 'Doji' };

    // Engulfing
    if (isBull0 && isBear1 && c0.close > c1.close && c0.open < c1.open) return { type: 'bullish', name: 'Engulfing' };
    if (isBear0 && isBull1 && c0.close < c1.close && c0.open > c1.open) return { type: 'bearish', name: 'Engulfing' };

    // Pin Bar / Hammer / Shooting Star
    const upperWick = c0.high - Math.max(c0.open, c0.close);
    const lowerWick = Math.min(c0.open, c0.close) - c0.low;
    if (lowerWick > body0 * 1.5 && upperWick < body0 * 1.5) return { type: 'bullish', name: 'Hammer' };
    if (upperWick > body0 * 1.5 && lowerWick < body0 * 1.5) return { type: 'bearish', name: 'Shooting Star' };

    // Harami (Inside Bar)
    if (isBull0 && isBear1 && c0.close < c1.open && c0.open > c1.close) return { type: 'bullish', name: 'Harami' };
    if (isBear0 && isBull1 && c0.close > c1.open && c0.open < c1.close) return { type: 'bearish', name: 'Harami' };

    // Morning/Evening Star (3-bar)
    const isBull2 = c2.close > c2.open;
    const isBear2 = c2.close < c2.open;
    if (isBull0 && isBear2 && Math.abs(c1.close - c1.open) < (c2.high - c2.low) * 0.3 && c0.close > c2.open - (c2.open - c2.close) * 0.5) {
        return { type: 'bullish', name: 'Morning Star' };
    }
    if (isBear0 && isBull2 && Math.abs(c1.close - c1.open) < (c2.high - c2.low) * 0.3 && c0.close < c2.open + (c2.close - c2.open) * 0.5) {
        return { type: 'bearish', name: 'Evening Star' };
    }

    return null;
}

/**
 * Main entry point — calculates all SMC data from OHLCV candles.
 * This is a faithful port of the LuxAlgo Pine Script logic.
 */
export function calculateSMC(
    candles: SMCCandle[], 
    settings: SMCSettings,
    walls?: SMCL2Wall[],
    cvdData?: SMCCVDPoint[],
    footprintData?: SMCFootprintCandle[],
    currentPrice?: number
): SMCResult {
    if (candles.length < 10) {
        return {
            structureEvents: [],
            internalOrderBlocks: [],
            swingOrderBlocks: [],
            fairValueGaps: [],
            equalHighsLows: [],
            swingPatterns: [],
            trailingExtreme: null,
            zones: null,
            swingBias: 'neutral',
            internalBias: 'neutral',
        };
    }

    const n = candles.length;
    const swingLength = Math.max(2, Math.min(200, Math.floor(Number(settings.swingLength) || 50)));
    const equalHLLength = Math.max(1, Math.min(50, Math.floor(Number(settings.equalHLLength) || 3)));
    const equalHLThreshold = Number.isFinite(Number(settings.equalHLThreshold))
        ? Math.max(0, Math.min(2.0, Number(settings.equalHLThreshold)))
        : 0.1;
    const internalOBCount = Math.max(1, Math.min(50, Math.floor(Number(settings.internalOBCount) || 5)));
    const swingOBCount = Math.max(1, Math.min(50, Math.floor(Number(settings.swingOBCount) || 5)));

    const ATR_PERIOD = 200;
    const atrArr = calculateATR(candles, ATR_PERIOD);

    // Pre-index CVD & Footprint by normalized seconds for O(1) lookup (ms/sec safe)
    const cvdBySec = new Map<number, number>();
    if (cvdData && cvdData.length > 0) {
        for (let i = 0; i < cvdData.length; i++) {
            cvdBySec.set(normalizeSec(cvdData[i].time), cvdData[i].value);
        }
    }
    const fpBySec = new Map<number, SMCFootprintCandle>();
    if (footprintData && footprintData.length > 0) {
        for (let i = 0; i < footprintData.length; i++) {
            fpBySec.set(normalizeSec(footprintData[i].time), footprintData[i]);
        }
    }

    // Cumulative mean range (alternative to ATR for OB filtering)
    let cumTR = Math.max(0, candles[0].high - candles[0].low);
    const cumMeanRange: number[] = new Array(n).fill(cumTR);
    for (let i = 1; i < n; i++) {
        const tr = Math.max(
            0,
            candles[i].high - candles[i].low,
            Math.abs(candles[i].high - candles[i - 1].close),
            Math.abs(candles[i].low - candles[i - 1].close)
        );
        cumTR += tr;
        cumMeanRange[i] = cumTR / (i + 1);
    }

    // Volatility measure per bar
    const volatility: number[] = candles.map((_, i) => {
        const v = settings.obFilter === 'Atr' ? atrArr[i] : cumMeanRange[i];
        return v > 0 ? v : (cumMeanRange[i] || 1e-8);
    });

    // "parsed" highs/lows (high-vol bars get swapped)
    const parsedHighs: number[] = candles.map((c, i) => {
        const isHighVol = (c.high - c.low) >= 2 * (volatility[i] || 1e-8);
        return isHighVol ? c.low : c.high;
    });
    const parsedLows: number[] = candles.map((c, i) => {
        const isHighVol = (c.high - c.low) >= 2 * (volatility[i] || 1e-8);
        return isHighVol ? c.high : c.low;
    });

    // ── State machines ─────────────────────────────────────
    const initPivot = (): SMCPivot => ({
        currentLevel: NaN,
        lastLevel: NaN,
        crossed: false,
        barTime: 0,
        barIndex: 0,
    });

    let swingHigh = initPivot();
    let swingLow = initPivot();
    let internalHigh = initPivot();
    let internalLow = initPivot();
    let equalHigh = initPivot();
    let equalLow = initPivot();
    let swingBias: 'bullish' | 'bearish' | 'neutral' = 'neutral';
    let internalBias: 'bullish' | 'bearish' | 'neutral' = 'neutral';

    let trailing: SMCTrailingExtreme = {
        top: -Infinity,
        bottom: Infinity,
        lastTopTime: candles[0].time,
        lastBottomTime: candles[0].time,
        lastTopIndex: 0,
        lastBottomIndex: 0,
        barTime: candles[0].time,
        barIndex: 0,
    };

    // Output arrays
    const structureEvents: SMCStructureEvent[] = [];
    const rawStructureEvents: SMCStructureEvent[] = [];
    const internalOrderBlocks: SMCOrderBlock[] = [];
    const swingOrderBlocks: SMCOrderBlock[] = [];
    const fairValueGaps: SMCFairValueGap[] = [];
    const equalHighsLows: SMCEqualHL[] = [];
    const swingPatterns: SMCSwingPattern[] = [];

    // For tracking legs (need previous leg to detect change)
    let prevSwingLeg: 0 | 1 = 0;
    let prevInternalLeg: 0 | 1 = 0;
    let prevEqualLeg: 0 | 1 = 0;

    // Cumulative FVG bar delta tracking for realistic auto-thresholding
    let cumFvgDelta = 0;
    let fvgSampleCount = 0;

    // Helper: process pivot detection for a given size
    const processLeg = (
        i: number,
        size: number,
        isInternal: boolean,
        isEqualHL: boolean,
    ) => {
        const currentPrev = isInternal ? prevInternalLeg : isEqualHL ? prevEqualLeg : prevSwingLeg;
        const currentLeg = nextLeg(candles, i, size, currentPrev);
        if (currentLeg === currentPrev) return;

        if (isInternal) prevInternalLeg = currentLeg;
        else if (isEqualHL) prevEqualLeg = currentLeg;
        else prevSwingLeg = currentLeg;

        const pivotLow = currentLeg === 1;
        const pivotHigh_ = currentLeg === 0;
        const atr = atrArr[i] || cumMeanRange[i] || 0;
        const pivotIdx = i - size;
        const pivotCandle = candles[pivotIdx];
        if (!pivotCandle) return;

        if (pivotLow) {
            const pivotRef = isEqualHL ? equalLow : isInternal ? internalLow : swingLow;
            const pivotLevel = pivotCandle.low;

            // Check for equal lows
            if (isEqualHL && !isNaN(pivotRef.currentLevel) && atr > 0 && Math.abs(pivotRef.currentLevel - pivotLevel) < equalHLThreshold * atr) {
                equalHighsLows.push({
                    type: 'EQL',
                    level: pivotLevel,
                    fromTime: pivotRef.barTime,
                    fromIndex: pivotRef.barIndex,
                    toTime: pivotCandle.time,
                    toIndex: pivotIdx,
                });
            }

            pivotRef.lastLevel = pivotRef.currentLevel;
            pivotRef.currentLevel = pivotLevel;
            pivotRef.crossed = false;
            pivotRef.barTime = pivotCandle.time;
            pivotRef.barIndex = pivotIdx;

            if (!isEqualHL && !isInternal) {
                // Reset active dealing-range low to the new swing low pivot (Pine trailing.bottom := low[size])
                trailing.bottom = pivotLevel;
                trailing.lastBottomTime = pivotCandle.time;
                trailing.lastBottomIndex = pivotIdx;
                trailing.barTime = pivotCandle.time;
                trailing.barIndex = pivotIdx;
            }
        } else if (pivotHigh_) {
            const pivotRef = isEqualHL ? equalHigh : isInternal ? internalHigh : swingHigh;
            const pivotLevel = pivotCandle.high;

            // Check for equal highs
            if (isEqualHL && !isNaN(pivotRef.currentLevel) && atr > 0 && Math.abs(pivotRef.currentLevel - pivotLevel) < equalHLThreshold * atr) {
                equalHighsLows.push({
                    type: 'EQH',
                    level: pivotLevel,
                    fromTime: pivotRef.barTime,
                    fromIndex: pivotRef.barIndex,
                    toTime: pivotCandle.time,
                    toIndex: pivotIdx,
                });
            }

            pivotRef.lastLevel = pivotRef.currentLevel;
            pivotRef.currentLevel = pivotLevel;
            pivotRef.crossed = false;
            pivotRef.barTime = pivotCandle.time;
            pivotRef.barIndex = pivotIdx;

            if (!isEqualHL && !isInternal) {
                // Reset active dealing-range high to the new swing high pivot (Pine trailing.top := high[size])
                trailing.top = pivotLevel;
                trailing.lastTopTime = pivotCandle.time;
                trailing.lastTopIndex = pivotIdx;
                trailing.barTime = pivotCandle.time;
                trailing.barIndex = pivotIdx;
            }
        }

        if (!isEqualHL && settings.smcShowSwingPatterns) {
            let pat = detectCandlePattern(candles, pivotIdx);
            if (!pat && pivotIdx + 1 < candles.length) pat = detectCandlePattern(candles, pivotIdx + 1);
            if (!pat && pivotIdx + 2 < candles.length) pat = detectCandlePattern(candles, pivotIdx + 2);

            if (pat) {
                if (pivotLow && pat.type !== 'bearish') {
                    swingPatterns.push({
                        time: pivotCandle.time,
                        level: pivotCandle.low,
                        type: pat.type,
                        patternName: pat.name
                    });
                } else if (pivotHigh_ && pat.type !== 'bullish') {
                    swingPatterns.push({
                        time: pivotCandle.time,
                        level: pivotCandle.high,
                        type: pat.type,
                        patternName: pat.name
                    });
                }
            }
        }
    };

    // Helper: detect BOS/CHoCH and order blocks
    const processStructure = (i: number, isInternal: boolean) => {
        const c = candles[i];

        // Confluence filter: reject weak breakouts dominated by opposing rejection wicks
        let bullishBarOk = true;
        let bearishBarOk = true;
        if (settings.confluenceFilter && isInternal) {
            const upperWick = c.high - Math.max(c.close, c.open);
            const lowerWick = Math.min(c.close, c.open) - c.low;
            const body = Math.abs(c.close - c.open);
            bullishBarOk = c.close >= c.open && upperWick <= Math.max(lowerWick, body * 0.75);
            bearishBarOk = c.close <= c.open && lowerWick <= Math.max(upperWick, body * 0.75);
        }

        const highPivot = isInternal ? internalHigh : swingHigh;
        const lowPivot = isInternal ? internalLow : swingLow;

        // Extra condition: internal structure shouldn't duplicate exact swing structure
        const extraBullOk = isInternal
            ? (internalHigh.currentLevel !== swingHigh.currentLevel && bullishBarOk)
            : true;
        const extraBearOk = isInternal
            ? (internalLow.currentLevel !== swingLow.currentLevel && bearishBarOk)
            : true;

        // Bullish cross (breakout above pivot high)
        if (
            !isNaN(highPivot.currentLevel) &&
            !highPivot.crossed &&
            extraBullOk &&
            c.close > highPivot.currentLevel &&
            (i === 0 || candles[i - 1].close <= highPivot.currentLevel)
        ) {
            const tag: 'BOS' | 'CHoCH' = (isInternal ? internalBias : swingBias) === 'bearish' ? 'CHoCH' : 'BOS';

            let isTrap = false;
            if (settings.smcCVDTrap && cvdBySec.size > 0) {
                const prevCVD = cvdBySec.get(normalizeSec(highPivot.barTime));
                const curCVD = cvdBySec.get(normalizeSec(c.time));
                if (prevCVD !== undefined && curCVD !== undefined && curCVD < prevCVD) {
                    isTrap = true;
                }
            }

            const bullEv: SMCStructureEvent = {
                type: tag,
                bias: 'bullish',
                level: highPivot.currentLevel,
                fromTime: highPivot.barTime,
                toTime: c.time,
                fromIndex: highPivot.barIndex,
                toIndex: i,
                isInternal,
                isTrap,
            };
            rawStructureEvents.push(bullEv);

            const filter = isInternal ? settings.internalBullFilter : settings.swingBullFilter;
            const showStruct = isInternal ? settings.showInternals : settings.showSwing;
            if (showStruct && (filter === 'All' || filter === tag)) {
                structureEvents.push(bullEv);
            }

            highPivot.crossed = true;
            if (isInternal) internalBias = 'bullish';
            else swingBias = 'bullish';

            if ((isInternal && settings.showInternalOB) || (!isInternal && settings.showSwingOB)) {
                storeOrderBlock(highPivot.barIndex, i, 'bullish', isInternal);
            }
        }

        // Bearish cross (breakdown below pivot low)
        if (
            !isNaN(lowPivot.currentLevel) &&
            !lowPivot.crossed &&
            extraBearOk &&
            c.close < lowPivot.currentLevel &&
            (i === 0 || candles[i - 1].close >= lowPivot.currentLevel)
        ) {
            const tag: 'BOS' | 'CHoCH' = (isInternal ? internalBias : swingBias) === 'bullish' ? 'CHoCH' : 'BOS';

            let isTrap = false;
            if (settings.smcCVDTrap && cvdBySec.size > 0) {
                const prevCVD = cvdBySec.get(normalizeSec(lowPivot.barTime));
                const curCVD = cvdBySec.get(normalizeSec(c.time));
                if (prevCVD !== undefined && curCVD !== undefined && curCVD > prevCVD) {
                    isTrap = true;
                }
            }

            const bearEv: SMCStructureEvent = {
                type: tag,
                bias: 'bearish',
                level: lowPivot.currentLevel,
                fromTime: lowPivot.barTime,
                toTime: c.time,
                fromIndex: lowPivot.barIndex,
                toIndex: i,
                isInternal,
                isTrap,
            };
            rawStructureEvents.push(bearEv);

            const filter = isInternal ? settings.internalBearFilter : settings.swingBearFilter;
            const showStruct = isInternal ? settings.showInternals : settings.showSwing;
            if (showStruct && (filter === 'All' || filter === tag)) {
                structureEvents.push(bearEv);
            }

            lowPivot.crossed = true;
            if (isInternal) internalBias = 'bearish';
            else swingBias = 'bearish';

            if ((isInternal && settings.showInternalOB) || (!isInternal && settings.showSwingOB)) {
                storeOrderBlock(lowPivot.barIndex, i, 'bearish', isInternal);
            }
        }
    };

    // Store order block: find the best candle between pivotIdx and breakoutIdx
    const storeOrderBlock = (
        pivotIdx: number,
        breakIdx: number,
        bias: 'bullish' | 'bearish',
        isInternal: boolean,
    ) => {
        if (pivotIdx < 0 || pivotIdx >= breakIdx) return;

        let obIdx = pivotIdx;
        if (bias === 'bearish') {
            let bestHigh = -Infinity;
            for (let k = pivotIdx; k < breakIdx; k++) {
                if (parsedHighs[k] > bestHigh) {
                    bestHigh = parsedHighs[k];
                    obIdx = k;
                }
            }
        } else {
            let bestLow = Infinity;
            for (let k = pivotIdx; k < breakIdx; k++) {
                if (parsedLows[k] < bestLow) {
                    bestLow = parsedLows[k];
                    obIdx = k;
                }
            }
        }

        if (obIdx < 0 || obIdx >= candles.length) return;

        let isValidated: boolean | undefined = undefined;
        if (settings.smcL2Validation && walls && walls.length > 0) {
            const obHigh = candles[obIdx].high;
            const obLow = candles[obIdx].low;
            isValidated = walls.some(w => {
                const typeMatch = bias === 'bullish' ? w.type === 'buy' : w.type === 'sell';
                const priceMatch = w.price >= obLow && w.price <= obHigh;
                return typeMatch && priceMatch;
            });
        }

        const ob: SMCOrderBlock = {
            barHigh: candles[obIdx].high,
            barLow: candles[obIdx].low,
            barTime: candles[obIdx].time,
            toTime: candles[candles.length - 1].time,
            bias,
            isInternal,
            isValidated,
        };

        if (isInternal) {
            internalOrderBlocks.unshift(ob);
        } else {
            swingOrderBlocks.unshift(ob);
        }
    };

    // ── FVG Detection ─────────────────────────────────────────────────────────
    const detectFVG = (i: number) => {
        if (i < 2) return;

        const c0 = candles[i];     // Current bar
        const c1 = candles[i - 1]; // Middle displacement bar
        const c2 = candles[i - 2]; // Two bars ago

        const barDeltaPct = (c1.close - c1.open) / (c1.open || 1);
        const absDelta = Math.abs(barDeltaPct);
        cumFvgDelta += absDelta;
        fvgSampleCount += 1;

        // Auto-threshold compares displacement bar strength against cumulative mean delta
        const threshold = settings.fvgAutoThreshold && fvgSampleCount >= 5
            ? (cumFvgDelta / fvgSampleCount) * 1.35
            : 0;

        // Bullish FVG: gap between c2 high and c0 low
        if (c0.low > c2.high && c1.close > c2.high && barDeltaPct > threshold) {
            let microImbalances: number[] = [];
            if (settings.smcMicroFVG && fpBySec.size > 0) {
                const fp = fpBySec.get(normalizeSec(c1.time));
                if (fp) {
                    fp.ticks.forEach(t => {
                        if (t.price >= c2.high && t.price <= c0.low && t.ask > t.bid * 2) {
                            microImbalances.push(t.price);
                        }
                    });
                }
            }

            fairValueGaps.push({
                bias: 'bullish',
                top: c0.low,
                bottom: c2.high,
                midpoint: (c0.low + c2.high) / 2,
                startTime: c1.time,
                endTime: c0.time,
                barIndex: i,
                microImbalances,
            });
        }

        // Bearish FVG: gap between c0 high and c2 low
        if (c0.high < c2.low && c1.close < c2.low && -barDeltaPct > threshold) {
            let microImbalances: number[] = [];
            if (settings.smcMicroFVG && fpBySec.size > 0) {
                const fp = fpBySec.get(normalizeSec(c1.time));
                if (fp) {
                    fp.ticks.forEach(t => {
                        if (t.price >= c0.high && t.price <= c2.low && t.bid > t.ask * 2) {
                            microImbalances.push(t.price);
                        }
                    });
                }
            }

            fairValueGaps.push({
                bias: 'bearish',
                top: c2.low,
                bottom: c0.high,
                midpoint: (c2.low + c0.high) / 2,
                startTime: c1.time,
                endTime: c0.time,
                barIndex: i,
                microImbalances,
            });
        }
    };

    // ── Mitigate (remove) Order Blocks ────────────────────────────────────────
    const mitigateOrderBlocks = (
        i: number,
        blocks: SMCOrderBlock[],
        toRemove: Set<number>
    ) => {
        const c = candles[i];
        const mitigSource_bear = settings.obMitigation === 'Close' ? c.close : c.high;
        const mitigSource_bull = settings.obMitigation === 'Close' ? c.close : c.low;

        blocks.forEach((ob, idx) => {
            if (ob.bias === 'bearish' && mitigSource_bear > ob.barHigh) {
                toRemove.add(idx);
            } else if (ob.bias === 'bullish' && mitigSource_bull < ob.barLow) {
                toRemove.add(idx);
            }
        });
    };

    // ── Mitigate FVGs ─────────────────────────────────────────────────────────
    const mitigateFVGs = (i: number, fvgs: SMCFairValueGap[], toRemove: Set<number>) => {
        const c = candles[i];
        fvgs.forEach((fvg, idx) => {
            if (fvg.barIndex >= i) return;
            if (fvg.bias === 'bullish' && c.low < fvg.bottom) {
                toRemove.add(idx);
            } else if (fvg.bias === 'bearish' && c.high > fvg.top) {
                toRemove.add(idx);
            }
        });
    };

    // ── MAIN LOOP ─────────────────────────────────────────────────────────────
    for (let i = 0; i < n; i++) {
        // 1. Mitigate existing Order Blocks & FVGs BEFORE minting new ones on this bar
        const intToRemove = new Set<number>();
        const swgToRemove = new Set<number>();
        const fvgToRemove = new Set<number>();

        mitigateOrderBlocks(i, internalOrderBlocks, intToRemove);
        mitigateOrderBlocks(i, swingOrderBlocks, swgToRemove);
        if (settings.showFVG) mitigateFVGs(i, fairValueGaps, fvgToRemove);

        [...intToRemove].sort((a, b) => b - a).forEach(idx => internalOrderBlocks.splice(idx, 1));
        [...swgToRemove].sort((a, b) => b - a).forEach(idx => swingOrderBlocks.splice(idx, 1));
        [...fvgToRemove].sort((a, b) => b - a).forEach(idx => fairValueGaps.splice(idx, 1));

        // 2. Detect swing pivots (size = swingLength)
        processLeg(i, swingLength, false, false);

        // 3. Detect internal pivots (size = 5, hardcoded in Pine)
        processLeg(i, 5, true, false);

        // 4. Detect equal highs/lows (size = equalHLLength)
        if (settings.showEqualHL) {
            processLeg(i, equalHLLength, false, true);
        }

        // 5. Update active trailing extremes (keeps Strong/Weak H/L & PD Zones current)
        if (settings.showStrongWeakHL || settings.showPDZones) {
            if (candles[i].high > trailing.top) {
                trailing.top = candles[i].high;
                trailing.lastTopTime = candles[i].time;
                trailing.lastTopIndex = i;
            }
            if (candles[i].low < trailing.bottom) {
                trailing.bottom = candles[i].low;
                trailing.lastBottomTime = candles[i].time;
                trailing.lastBottomIndex = i;
            }
        }

        // 6. Detect internal structure (BOS/CHoCH) and order blocks
        if (settings.showInternals || settings.showInternalOB) {
            processStructure(i, true);
        }

        // 7. Detect swing structure (BOS/CHoCH) and order blocks
        if (settings.showSwing || settings.showSwingOB || settings.showStrongWeakHL) {
            processStructure(i, false);
        }

        // 8. FVG detection
        if (settings.showFVG) {
            detectFVG(i);
        }
    }

    // ── Sweep Detection at Equal H/L (Wick Sweep + Footprint Absorption) ───────
    if (settings.smcSweepDetection && equalHighsLows.length > 0) {
        const recentStart = Math.max(0, n - 40);
        const lastFp = footprintData && footprintData.length > 0 ? footprintData[footprintData.length - 1] : null;
        const fpVol = lastFp ? lastFp.ticks.reduce((sum, t) => sum + t.volume, 0) : 0;
        const fpDelta = lastFp ? lastFp.ticks.reduce((sum, t) => sum + t.delta, 0) : 0;
        const recentVols = candles.slice(Math.max(0, n - 20)).map(c => Number(c.volume) || 0);
        const avgCandleVol = recentVols.length > 0 ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length : 0;
        const atrLast = atrArr[n - 1] || cumMeanRange[n - 1] || 0;
        const eqRange = equalHLThreshold * atrLast;

        equalHighsLows.forEach(eq => {
            // 1) Historical/recent wick sweep & close back inside range
            const scanFrom = Math.max(eq.toIndex + 1, recentStart);
            for (let k = scanFrom; k < n; k++) {
                const c = candles[k];
                if (eq.type === 'EQH' && c.high > eq.level && c.close < eq.level) {
                    eq.isSweep = true;
                    break;
                }
                if (eq.type === 'EQL' && c.low < eq.level && c.close > eq.level) {
                    eq.isSweep = true;
                    break;
                }
            }

            // 2) Live footprint absorption sweep (coin-agnostic volume/delta check)
            if (!eq.isSweep && currentPrice && lastFp && fpVol > 0 && Math.abs(currentPrice - eq.level) <= eqRange) {
                const hasRelativeVolSpike = avgCandleVol <= 0 || fpVol >= avgCandleVol * 1.1;
                const absorbed = eq.type === 'EQH'
                    ? (fpDelta <= 0 || Math.abs(fpDelta) < fpVol * 0.25)
                    : (fpDelta >= 0 || Math.abs(fpDelta) < fpVol * 0.25);
                if (hasRelativeVolSpike && absorbed) {
                    eq.isSweep = true;
                }
            }
        });
    }

    // ── Mode Filtering ('Present' keeps chart uncluttered with recent structure) ─
    let visibleStructure = structureEvents;
    let visibleEq = equalHighsLows;
    let visibleFvg = fairValueGaps.slice(-30);
    if (settings.mode === 'Present') {
        const lastSwing = [...structureEvents].reverse().find(e => !e.isInternal);
        const recentInternals = structureEvents.filter(e => e.isInternal).slice(-3);
        visibleStructure = lastSwing ? [...recentInternals, lastSwing].sort((a, b) => a.toIndex - b.toIndex) : recentInternals;
        visibleEq = equalHighsLows.slice(-4);
        visibleFvg = fairValueGaps.slice(-10);
    }

    // ── Trim Order Blocks to user-specified count ─────────────────────────────
    const trimmedInternalOB = internalOrderBlocks.slice(0, internalOBCount);
    const trimmedSwingOB = swingOrderBlocks.slice(0, swingOBCount);

    // Update toTime on all surviving OBs to last candle time
    const lastBarTime = candles[n - 1].time;
    trimmedInternalOB.forEach(ob => { ob.toTime = lastBarTime; });
    trimmedSwingOB.forEach(ob => { ob.toTime = lastBarTime; });

    // ── Premium / Discount Zones ──────────────────────────────────────────────
    let zones: SMCZones | null = null;
    if (settings.showPDZones && trailing.top !== -Infinity && trailing.bottom !== Infinity && trailing.top > trailing.bottom) {
        zones = {
            top: trailing.top,
            bottom: trailing.bottom,
            equilibrium: (trailing.top + trailing.bottom) / 2,
            startTime: Math.min(trailing.lastTopTime, trailing.lastBottomTime) || trailing.barTime,
        };
    }

    return {
        structureEvents: visibleStructure,
        rawStructureEvents,
        internalOrderBlocks: trimmedInternalOB,
        swingOrderBlocks: trimmedSwingOB,
        fairValueGaps: visibleFvg,
        equalHighsLows: visibleEq,
        swingPatterns,
        trailingExtreme: (settings.showStrongWeakHL || settings.showPDZones)
            ? { ...trailing }
            : null,
        zones,
        swingBias,
        internalBias,
    };
}
