import type { MsbObDataPoint, MsbObResult, MsbObZone } from './types';

export const calculateStructure = (data: { high: number; low: number }[], lookback: number = 5): { isBullStruct: boolean; isBearStruct: boolean } => {
    const lb = Math.max(1, Math.floor(Number(lookback) || 5));
    if (!Array.isArray(data) || data.length < lb * 2 + 1) return { isBullStruct: false, isBearStruct: false };

    let lastPh = 0, prevPh = 0;
    let lastPl = Infinity, prevPl = Infinity;

    for (let i = lookback; i < data.length - lookback; i++) {
        const h = data[i].high;
        const l = data[i].low;
        
        let isPh = true;
        let isPl = true;
        
        for (let j = 1; j <= lookback; j++) {
            if (data[i - j].high >= h || data[i + j].high > h) isPh = false;
            if (data[i - j].low <= l || data[i + j].low < l) isPl = false;
        }

        if (isPh) {
            prevPh = lastPh;
            lastPh = h;
        }
        if (isPl) {
            prevPl = lastPl;
            lastPl = l;
        }
    }

    const isBullStruct = lastPh > prevPh && lastPl > prevPl;
    const isBearStruct = lastPh < prevPh && lastPl < prevPl;

    return { isBullStruct, isBearStruct };
};

// --- Market Structure Break & Order Block (MSB-OB) ---
/**
 * Calculates MSB-OB exactly matching the provided Pine Script.
 */
export const calculateMsbOb = (
    data: { time: any; open: number; high: number; low: number; close: number }[],
    zigzagLen: number = 9,
    fibFactor: number = 0.33,
    deleteBroken: boolean = true
): MsbObResult => {
    const zl = Math.max(1, Math.floor(Number(zigzagLen) || 9));
    const points: MsbObDataPoint[] = [];
    const zones: MsbObZone[] = [];
    const zigzagPoints: { time: any; price: number; type: 'high' | 'low'; idx: number }[] = [];
    if (!Array.isArray(data) || data.length < zl * 2) return { points, zones, zigzagPoints };

    const highPointsArr: { val: number; idx: number }[] = [];
    const lowPointsArr: { val: number; idx: number }[] = [];

    let trend = 1; // 1: Up, -1: Down
    let market = 1; // 1: Bullish, -1: Bearish
    
    // For box searching
    let lastTrendChangeIdx = 0;

    for (let i = 0; i < data.length; i++) {
        const bar = data[i];
        
        // --- ZigZag Logic ---
        let highest = -Infinity;
        let lowest = Infinity;
        for (let j = Math.max(0, i - zl + 1); j <= i; j++) {
            if (data[j].high > highest) highest = data[j].high;
            if (data[j].low < lowest) lowest = data[j].low;
        }

        const toUp = bar.high >= highest;
        const toDown = bar.low <= lowest;

        const prevTrend = trend;
        if (trend === 1 && toDown) {
            trend = -1;
        } else if (trend === -1 && toUp) {
            trend = 1;
        }

        if (trend !== prevTrend) {
            if (trend === 1) {
                // Low point formed
                let lowestVal = Infinity;
                let lowestIdx = i;
                for (let j = lastTrendChangeIdx; j <= i; j++) {
                    if (data[j].low < lowestVal) {
                        lowestVal = data[j].low;
                        lowestIdx = j;
                    }
                }
                lowPointsArr.push({ val: lowestVal, idx: lowestIdx });
                zigzagPoints.push({
                    time: data[lowestIdx].time,
                    price: lowestVal,
                    type: 'low',
                    idx: lowestIdx
                });
            } else {
                // High point formed
                let highestVal = -Infinity;
                let highestIdx = i;
                for (let j = lastTrendChangeIdx; j <= i; j++) {
                    if (data[j].high > highestVal) {
                        highestVal = data[j].high;
                        highestIdx = j;
                    }
                }
                highPointsArr.push({ val: highestVal, idx: highestIdx });
                zigzagPoints.push({
                    time: data[highestIdx].time,
                    price: highestVal,
                    type: 'high',
                    idx: highestIdx
                });
            }
            lastTrendChangeIdx = i;
        }

        const h0 = highPointsArr.length > 0 ? highPointsArr[highPointsArr.length - 1] : null;
        const h1 = highPointsArr.length > 1 ? highPointsArr[highPointsArr.length - 2] : null;
        const l0 = lowPointsArr.length > 0 ? lowPointsArr[lowPointsArr.length - 1] : null;
        const l1 = lowPointsArr.length > 1 ? lowPointsArr[lowPointsArr.length - 2] : null;

        // --- MSB Logic ---
        let msbType: 'Bullish' | 'Bearish' | null = null;
        let msbPrice: number | null = null;
        let msbAvgIdx: number | null = null;

        if (h0 && h1 && l0 && l1) {
            const prevMarket = market;
            if (market === 1 && l0.val < l1.val && l0.val < l1.val - Math.abs(h0.val - l1.val) * fibFactor) {
                market = -1;
            } else if (market === -1 && h0.val > h1.val && h0.val > h1.val + Math.abs(h1.val - l0.val) * fibFactor) {
                market = 1;
            }

            if (market !== prevMarket) {
                if (market === 1) {
                    msbType = 'Bullish';
                    msbPrice = h1.val;
                    msbAvgIdx = Math.floor((h1.idx + l0.idx) / 2);

                    // Create Bu-OB: Last down candle (open > close) between h1 and l0
                    let buObIdx = -1;
                    for (let j = h1.idx; j <= l0.idx; j++) {
                        if (data[j].open > data[j].close) buObIdx = j;
                    }
                    if (buObIdx !== -1) {
                        zones.push({
                            type: 'Bu-OB',
                            top: data[buObIdx].high,
                            bottom: data[buObIdx].low,
                            startX: buObIdx,
                            endX: i + 10,
                            startTime: data[buObIdx].time,
                            endTime: null,
                            isBroken: false,
                            id: `bu-ob-${buObIdx}-${i}`
                        });
                    }

                    // Create Bu-BB: Last up candle between l1-zl and h1
                    let buBbIdx = -1;
                    for (let j = Math.max(0, l1.idx - zl); j <= h1.idx; j++) {
                        if (data[j].open < data[j].close) buBbIdx = j;
                    }
                    if (buBbIdx !== -1) {
                        zones.push({
                            type: l0.val < l1.val ? 'Bu-BB' : 'Bu-MB',
                            top: data[buBbIdx].high,
                            bottom: data[buBbIdx].low,
                            startX: buBbIdx,
                            endX: i + 10,
                            startTime: data[buBbIdx].time,
                            endTime: null,
                            isBroken: false,
                            id: `bu-bb-${buBbIdx}-${i}`
                        });
                    }
                } else {
                    msbType = 'Bearish';
                    msbPrice = l1.val;
                    msbAvgIdx = Math.floor((l1.idx + h0.idx) / 2);

                    // Create Be-OB: Last up candle (open < close) between l1 and h0
                    let beObIdx = -1;
                    for (let j = l1.idx; j <= h0.idx; j++) {
                        if (data[j].open < data[j].close) beObIdx = j;
                    }
                    if (beObIdx !== -1) {
                        zones.push({
                            type: 'Be-OB',
                            top: data[beObIdx].high,
                            bottom: data[beObIdx].low,
                            startX: beObIdx,
                            endX: i + 10,
                            startTime: data[beObIdx].time,
                            endTime: null,
                            isBroken: false,
                            id: `be-ob-${beObIdx}-${i}`
                        });
                    }

                    // Create Be-BB: Last down candle between h1-zl and l1
                    let beBbIdx = -1;
                    for (let j = Math.max(0, h1.idx - zl); j <= l1.idx; j++) {
                        if (data[j].open > data[j].close) beBbIdx = j;
                    }
                    if (beBbIdx !== -1) {
                        zones.push({
                            type: h0.val > h1.val ? 'Be-BB' : 'Be-MB',
                            top: data[beBbIdx].high,
                            bottom: data[beBbIdx].low,
                            startX: beBbIdx,
                            endX: i + 10,
                            startTime: data[beBbIdx].time,
                            endTime: null,
                            isBroken: false,
                            id: `be-bb-${beBbIdx}-${i}`
                        });
                    }
                }
            }
        }

        // --- Zone Life Extension & Breaking ---
        for (let k = zones.length - 1; k >= 0; k--) {
            const z = zones[k];
            if (z.isBroken) continue;
            
            z.endX = i + 10;
            
            if (z.type.startsWith('Bu')) {
                if (bar.close < z.bottom) {
                    z.isBroken = true;
                    z.endTime = bar.time;
                }
            } else {
                if (bar.close > z.top) {
                    z.isBroken = true;
                    z.endTime = bar.time;
                }
            }
            
            if (deleteBroken && z.isBroken) {
                zones.splice(k, 1);
            }
        }

        points.push({
            time: bar.time,
            high: bar.high,
            low: bar.low,
            isHigh: h0?.idx === i,
            isLow: l0?.idx === i,
            msbType,
            msbPrice,
            msbAvgIdx,
            zigzagPrice: trend === 1 ? l0?.val || null : h0?.val || null
        });
    }

    zigzagPoints.sort((a, b) => a.idx - b.idx);
    return { points, zones, zigzagPoints };
};

// ─────────────────────────────────────────────────────────────────────────────
// Wick Rejection Support / Resistance
// ─────────────────────────────────────────────────────────────────────────────

export interface SRLevel {
    price: number;               // cluster average price (the line)
    type: 'resistance' | 'support';
    originalType?: 'resistance' | 'support';
    polarityFlipped?: boolean;
    touchCount: number;          // distinct wick rejection visits in this zone
    rawTouches?: number;
    sweepCount?: number;
    strength: 'weak' | 'moderate' | 'strong' | 'ultra';
    confluenceScore?: number;
    volumeScore?: number;
    orderbookScore?: number;
    restingWallUsd?: number;
    timeframe?: string;
    mtfAligned?: boolean;
    mtfTimeframes?: string[];
    startTime: any;              // time of first wick touch
    endTime: any;                // time of last wick touch
    zone: { top: number; bottom: number }; // ATR-based zone band
    isBroken: boolean;           // price closed beyond this level after forming
}

export interface WickSRResult {
    levels: SRLevel[];
}

/**
 * Local fallback detector for Smart Support & Resistance levels by clustering candle wicks.
 * Uses sanitized ATR bounds and distinct rejection visit spacing (minVisitGap = 3 bars).
 */
export const calculateWickRejectionSR = (
    data: { time: any; open: number; high: number; low: number; close: number }[],
    lookback: number = 300,
    minTouches: number = 3,
    atrPeriod: number = 14,
    atrMultiplier: number = 0.5,
): WickSRResult => {
    const ap = Math.max(2, Math.floor(Number(atrPeriod) || 14));
    const lb = Math.max(ap + 4, Math.min(1500, Math.floor(Number(lookback) || 300)));
    const mt = Math.max(1, Math.floor(Number(minTouches) || 3));
    const mult = Math.max(0.05, Math.min(5.0, Number.isFinite(Number(atrMultiplier)) && Number(atrMultiplier) > 0 ? Number(atrMultiplier) : 0.5));
    const MIN_VISIT_GAP = 3;

    const result: WickSRResult = { levels: [] };
    if (!Array.isArray(data) || data.length < ap + 3) return result;

    // ── Step 1: Use sanitized lookback slice ────────────────────────────────
    const slice = data.slice(-Math.min(lb, data.length));

    // ── Step 2: Calculate Wilder's RMA ATR over the slice ───────────────────
    const trs: number[] = [];
    for (let i = 1; i < slice.length; i++) {
        const h = slice[i].high;
        const l = slice[i].low;
        const pc = slice[i - 1].close;
        trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }
    if (trs.length < ap) return result;
    let rma = trs.slice(0, ap).reduce((s, v) => s + v, 0) / ap;
    const alpha = 1 / ap;
    for (let i = ap; i < trs.length; i++) {
        rma = alpha * trs[i] + (1 - alpha) * rma;
    }
    const atr = Number.isFinite(rma) ? rma : 0;
    if (atr <= 0) return result;

    const tolerance = atr * mult;

    // ── Step 3: Extract Pivot Highs/Lows (Swing High/Low) ───────────────────
    const candidateRes: { price: number; time: any }[] = [];
    const candidateSup: { price: number; time: any }[] = [];

    for (let i = 1; i < slice.length - 1; i++) {
        const h = slice[i].high;
        if (h > slice[i - 1].high && h > slice[i + 1].high) {
            candidateRes.push({ price: h, time: slice[i].time });
        }

        const l = slice[i].low;
        if (l < slice[i - 1].low && l < slice[i + 1].low) {
            candidateSup.push({ price: l, time: slice[i].time });
        }
    }

    // ── Step 4: Cluster pivots and count distinct wick-rejection visits ─────
    type WickPoint = { price: number; time: any };

    const buildClusters = (pivots: WickPoint[], origType: 'resistance' | 'support'): SRLevel[] => {
        const sorted = [...pivots].sort((a, b) => a.price - b.price);
        const clusters: { prices: number[]; times: any[] }[] = [];

        for (const wick of sorted) {
            let placed = false;
            for (const cluster of clusters) {
                const clusterMid = cluster.prices.reduce((s, v) => s + v, 0) / cluster.prices.length;
                if (Math.abs(wick.price - clusterMid) <= tolerance) {
                    cluster.prices.push(wick.price);
                    cluster.times.push(wick.time);
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                clusters.push({ prices: [wick.price], times: [wick.time] });
            }
        }

        const levels: SRLevel[] = [];
        for (const cluster of clusters) {
            const avgPrice = cluster.prices.reduce((s, v) => s + v, 0) / cluster.prices.length;
            const topZone = avgPrice + tolerance;
            const bottomZone = avgPrice - tolerance;

            let distinctVisits = 0;
            let rawTouches = 0;
            let lastVisitIdx = -999;

            for (let idx = 0; idx < slice.length; idx++) {
                const bar = slice[idx];
                const body = Math.abs(bar.close - bar.open);
                if (origType === 'resistance') {
                    const upperWick = bar.high - Math.max(bar.open, bar.close);
                    const inZone = bar.high >= bottomZone && bar.close <= topZone + tolerance * 0.35;
                    const isRejection =
                        upperWick >= Math.max(body * 0.25, atr * 0.12) ||
                        (idx > 0 && bar.high >= slice[idx - 1].high && bar.close < bar.high - atr * 0.1);
                    if (inZone && isRejection) {
                        rawTouches++;
                        if (idx - lastVisitIdx >= MIN_VISIT_GAP) {
                            distinctVisits++;
                            lastVisitIdx = idx;
                        }
                    }
                } else {
                    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
                    const inZone = bar.low <= topZone && bar.close >= bottomZone - tolerance * 0.35;
                    const isRejection =
                        lowerWick >= Math.max(body * 0.25, atr * 0.12) ||
                        (idx > 0 && bar.low <= slice[idx - 1].low && bar.close > bar.low + atr * 0.1);
                    if (inZone && isRejection) {
                        rawTouches++;
                        if (idx - lastVisitIdx >= MIN_VISIT_GAP) {
                            distinctVisits++;
                            lastVisitIdx = idx;
                        }
                    }
                }
            }

            if (distinctVisits < mt) continue;

            const sortedTimes = [...cluster.times].sort((a, b) => Number(a) - Number(b));
            const startTime = sortedTimes[0];
            const endTime = sortedTimes[sortedTimes.length - 1];

            let strength: SRLevel['strength'] = 'weak';
            if (distinctVisits >= Math.max(Math.floor(mt * 2.5), mt + 4)) strength = 'ultra';
            else if (distinctVisits >= Math.max(Math.floor(mt * 1.7), mt + 2)) strength = 'strong';
            else if (distinctVisits >= mt + 1) strength = 'moderate';

            const lastBar = slice[slice.length - 1];
            let isBroken = false;
            let polarityFlipped = false;
            let activeType: 'resistance' | 'support' = origType;
            if (origType === 'resistance' && lastBar.close > topZone) {
                isBroken = true;
                polarityFlipped = true;
                activeType = 'support';
            }
            if (origType === 'support' && lastBar.close < bottomZone) {
                isBroken = true;
                polarityFlipped = true;
                activeType = 'resistance';
            }

            const confluenceScore = Math.min(100, Math.round((distinctVisits / Math.max(mt * 2.5, mt + 3)) * 100));

            levels.push({
                price: avgPrice,
                type: activeType,
                originalType: origType,
                polarityFlipped,
                touchCount: distinctVisits,
                rawTouches,
                strength,
                confluenceScore,
                startTime,
                endTime,
                zone: { top: topZone, bottom: bottomZone },
                isBroken,
            });
        }

        return levels.sort((a, b) => b.touchCount - a.touchCount).slice(0, 12);
    };

    // ── Step 5: Deduplicate overlapping resistance vs support ─────────────────
    const resistanceLevels = buildClusters(candidateRes, 'resistance');
    const supportLevels = buildClusters(candidateSup, 'support');

    const allLevels = [...resistanceLevels, ...supportLevels].sort((a, b) => b.touchCount - a.touchCount);
    const deduplicated: SRLevel[] = [];

    for (const level of allLevels) {
        const hasDuplicate = deduplicated.some(
            existing => Math.abs(existing.price - level.price) <= tolerance * 1.5
        );
        if (!hasDuplicate) {
            deduplicated.push(level);
        }
    }

    result.levels = deduplicated;
    return result;
};

// --- VWAP Standard Deviation (Mean Reversion) ---

