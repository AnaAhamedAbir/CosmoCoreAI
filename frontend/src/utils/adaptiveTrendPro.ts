export type TrendFinderMode = 'auto' | 'fixed';
export type TrendSignalKind = 'REV_LONG' | 'REV_SHORT' | 'PB_LONG' | 'PB_SHORT' | 'BRK_LONG' | 'BRK_SHORT';
export type TrendSignalGrade = 'A+' | 'B' | 'C';

export interface TrendFinderCandle {
    time: any;
    open?: number;
    high?: number;
    low?: number;
    close: number;
    volume?: number;
}

export interface TrendFinderDataPoint {
    time: any;
    value: number; // Midline fair-value
    upper: number;
    lower: number;
    innerUpper: number; // +1 sigma reference
    innerLower: number; // -1 sigma reference
}

export interface TrendPeriodCandidate {
    period: number;
    pearsonR: number;
    direction: 'bullish' | 'bearish' | 'neutral';
}

export interface TrendSignalEvent {
    time: any;
    barIndex: number;
    side: 'buy' | 'sell';
    kind: TrendSignalKind;
    grade: TrendSignalGrade;
    score: number;
    entry: number;
    sl: number;
    tp1: number;
    tp2: number;
    rr: number;
    zScore: number;
    reasons: string[];
    confirmed: boolean;
}

export interface TrendBacktestStats {
    totalTrades: number;
    wins: number;
    losses: number;
    winRate: number;
    netR: number;
}

export interface TrendMtfConfluence {
    timeframe: string;
    direction: 'bullish' | 'bearish' | 'neutral';
    confidence: string;
    pearsonR: number;
    zScore: number;
    period: number;
    alignment: 'ALIGNED_BULL' | 'ALIGNED_BEAR' | 'CONFLICT' | 'NEUTRAL';
}

export interface TrendFinderResult {
    mode: TrendFinderMode;
    period: number;
    requestedPeriod: number;
    stdDev: number;
    pearsonR: number;
    rSquared: number;
    slope: number;
    slopePctPerBar: number;
    intercept: number;
    zScore: number;
    channelPositionPct: number;
    confidence: string;
    regime: 'STRONG UPTREND' | 'WEAK UPTREND' | 'STRONG DOWNTREND' | 'WEAK DOWNTREND' | 'RANGE / CHOP';
    isThresholdMet: boolean;
    points: TrendFinderDataPoint[];
    trendDirection: 'bullish' | 'bearish' | 'neutral';
    volumeFilterEnabled: boolean;
    volumeConfirmed: boolean;
    currentVolume: number;
    requiredVolume: number;
    topPeriods: TrendPeriodCandidate[];
    signals: TrendSignalEvent[];
    activeSetup: TrendSignalEvent | null;
    backtest: TrendBacktestStats;
}

export const TREND_CONFIDENCE_LEVELS: Record<string, number> = {
    'Extremely Weak': 0.0,
    'Very Weak': 0.2,
    'Weak': 0.3,
    'Mostly Weak': 0.4,
    'Somewhat Weak': 0.5,
    'Moderately Weak': 0.6,
    'Moderate': 0.7,
    'Moderately Strong': 0.8,
    'Mostly Strong': 0.9,
    'Strong': 0.92,
    'Very Strong': 0.94,
    'Exceptionally Strong': 0.96,
    'Ultra Strong': 0.98,
};

const CANDIDATE_PERIOD_LADDER = [20, 30, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];

export const isTrendConfidenceMet = (confidence: string, threshold: string = 'Strong'): boolean => {
    const currentScore = TREND_CONFIDENCE_LEVELS[confidence] ?? 0.0;
    const targetScore = TREND_CONFIDENCE_LEVELS[threshold] ?? 0.92;
    return currentScore >= targetScore;
};

export const getTrendConfidence = (pearsonR: number): string => {
    const p = Math.abs(pearsonR);
    if (p < 0.2) return 'Extremely Weak';
    if (p < 0.3) return 'Very Weak';
    if (p < 0.4) return 'Weak';
    if (p < 0.5) return 'Mostly Weak';
    if (p < 0.6) return 'Somewhat Weak';
    if (p < 0.7) return 'Moderately Weak';
    if (p < 0.8) return 'Moderate';
    if (p < 0.9) return 'Moderately Strong';
    if (p < 0.92) return 'Mostly Strong';
    if (p < 0.94) return 'Strong';
    if (p < 0.96) return 'Very Strong';
    if (p < 0.98) return 'Exceptionally Strong';
    return 'Ultra Strong';
};

export const getDefaultMtfTimeframe = (chartInterval: string): string => {
    const map: Record<string, string> = {
        '1m': '15m',
        '3m': '15m',
        '5m': '1h',
        '15m': '4h',
        '30m': '4h',
        '1h': '4h',
        '2h': '1d',
        '4h': '1d',
        '6h': '1d',
        '12h': '1d',
        '1d': '1w',
    };
    return map[chartInterval] || '1h';
};

export const getCandidatePeriods = (maxLookback: number, mode: TrendFinderMode): number[] => {
    if (mode === 'fixed' || maxLookback <= 20) {
        return [maxLookback];
    }
    const candidates = CANDIDATE_PERIOD_LADDER.filter((p) => p < maxLookback);
    candidates.push(maxLookback);
    return candidates;
};

interface RegressionFit {
    period: number;
    pearsonR: number;
    absR: number;
    stdDev: number;
    slope: number;
    intercept: number;
    direction: 'bullish' | 'bearish' | 'neutral';
}

const fitLogRegressionForLength = (logCloses: Float64Array, length: number): RegressionFit | null => {
    if (length < 2 || logCloses.length < length) return null;

    let sumX = 0;
    let sumXX = 0;
    let sumYX = 0;
    let sumY = 0;

    for (let i = 1; i <= length; i++) {
        const idx = logCloses.length - i;
        const lSrc = logCloses[idx];
        sumX += i;
        sumXX += i * i;
        sumYX += i * lSrc;
        sumY += lSrc;
    }

    const denominator = length * sumXX - sumX * sumX;
    const rawSlope = denominator === 0 ? 0 : (length * sumYX - sumX * sumY) / denominator;
    const slope = Math.abs(rawSlope) < 1e-12 ? 0 : rawSlope;
    const average = sumY / length;
    const intercept = average - (slope * sumX) / length + slope;

    const periodMinus1 = length - 1;
    const regres = intercept + slope * periodMinus1 * 0.5;
    let sumSlp = intercept;

    let sumDxx = 0;
    let sumDyy = 0;
    let sumDyx = 0;
    let sumDev = 0;

    for (let i = 0; i <= periodMinus1; i++) {
        const idx = logCloses.length - 1 - i;
        let lSrc = logCloses[idx];
        const dxt = lSrc - average;
        const dyt = sumSlp - regres;

        lSrc = lSrc - sumSlp;
        sumSlp += slope;

        sumDxx += dxt * dxt;
        sumDyy += dyt * dyt;
        sumDyx += dxt * dyt;
        sumDev += lSrc * lSrc;
    }

    const rawStdDev = periodMinus1 > 0 ? Math.sqrt(Math.max(0, sumDev) / periodMinus1) : 0;
    const stdDev = rawStdDev < 1e-12 ? 0 : rawStdDev;
    const divisor = sumDxx * sumDyy;
    const pearsonR = divisor <= 1e-24 ? 0 : Math.max(-1, Math.min(1, sumDyx / Math.sqrt(divisor)));

    return {
        period: length,
        pearsonR,
        absR: Math.abs(pearsonR),
        stdDev,
        slope,
        intercept,
        direction: slope > 0 ? 'bearish' : slope < 0 ? 'bullish' : 'neutral',
    };
};

const evaluateChannelSignals = (
    candles: TrendFinderCandle[],
    points: TrendFinderDataPoint[],
    direction: 'bullish' | 'bearish' | 'neutral',
    absR: number,
    stdDev: number,
    isThresholdMet: boolean,
    volumeFilterEnabled: boolean,
    volumeConfirmed: boolean,
    volumeMultiplier: number
): { signals: TrendSignalEvent[]; activeSetup: TrendSignalEvent | null; backtest: TrendBacktestStats } => {
    const signals: TrendSignalEvent[] = [];
    if (points.length < 5 || candles.length < points.length || stdDev <= 0) {
        return {
            signals,
            activeSetup: null,
            backtest: { totalTrades: 0, wins: 0, losses: 0, winRate: 0, netR: 0 },
        };
    }

    const offset = candles.length - points.length;
    let lastSignalIdx = -999;

    for (let i = 1; i < points.length; i++) {
        const pt = points[i];
        const prevPt = points[i - 1];
        const bar = candles[offset + i];
        const prevBar = candles[offset + i - 1];
        if (!bar || !prevBar) continue;

        const open = Number.isFinite(bar.open) ? Number(bar.open) : bar.close;
        const high = Number.isFinite(bar.high) ? Number(bar.high) : bar.close;
        const low = Number.isFinite(bar.low) ? Number(bar.low) : bar.close;
        const close = bar.close;
        const isBullBar = close > open;
        const isBearBar = close < open;
        const isLastBar = i === points.length - 1;

        if (i - lastSignalIdx < 3) continue;

        const zBar = stdDev > 0 ? Math.log(close / pt.value) / stdDev : 0;
        let candidate: TrendSignalEvent | null = null;

        // 1. Mean-Reversion Band Rejection (within valid directional trend)
        if (direction === 'bullish' && absR >= 0.7 && low <= pt.lower * 1.0005 && close > pt.lower && isBullBar) {
            const sl = Math.min(low, pt.lower) * 0.9985;
            const risk = Math.max(close - sl, (pt.value - pt.lower) * 0.45);
            const tp1 = Math.max(pt.value, close + risk * 1.4);
            const tp2 = Math.max(pt.upper, close + risk * 2.4);
            const reasons = ['Lower Band Rejection', `R=${absR.toFixed(2)}`];
            if (isThresholdMet) reasons.push('Conf Met');
            const score = Math.min(100, Math.round(62 + absR * 28 + (isThresholdMet ? 8 : 0)));
            candidate = {
                time: pt.time,
                barIndex: i,
                side: 'buy',
                kind: 'REV_LONG',
                grade: score >= 88 ? 'A+' : score >= 76 ? 'B' : 'C',
                score,
                entry: close,
                sl: close - risk,
                tp1,
                tp2,
                rr: Number(((tp1 - close) / risk).toFixed(2)),
                zScore: zBar,
                reasons,
                confirmed: !isLastBar,
            };
        } else if (direction === 'bearish' && absR >= 0.7 && high >= pt.upper * 0.9995 && close < pt.upper && isBearBar) {
            const sl = Math.max(high, pt.upper) * 1.0015;
            const risk = Math.max(sl - close, (pt.upper - pt.value) * 0.45);
            const tp1 = Math.min(pt.value, close - risk * 1.4);
            const tp2 = Math.min(pt.lower, close - risk * 2.4);
            const reasons = ['Upper Band Rejection', `R=${absR.toFixed(2)}`];
            if (isThresholdMet) reasons.push('Conf Met');
            const score = Math.min(100, Math.round(62 + absR * 28 + (isThresholdMet ? 8 : 0)));
            candidate = {
                time: pt.time,
                barIndex: i,
                side: 'sell',
                kind: 'REV_SHORT',
                grade: score >= 88 ? 'A+' : score >= 76 ? 'B' : 'C',
                score,
                entry: close,
                sl: close + risk,
                tp1,
                tp2,
                rr: Number(((close - tp1) / risk).toFixed(2)),
                zScore: zBar,
                reasons,
                confirmed: !isLastBar,
            };
        }

        // 2. Midline Fair-Value Pullback (Strong trend continuation)
        if (!candidate && isThresholdMet) {
            if (direction === 'bullish' && low <= pt.value && close > pt.value && isBullBar && prevBar.close > prevPt.lower) {
                const risk = Math.max((pt.value - pt.lower) * 0.7, close - low);
                const tp1 = Math.max(pt.upper, close + risk * 1.5);
                const tp2 = close + risk * 2.5;
                const score = Math.min(100, Math.round(65 + absR * 30));
                candidate = {
                    time: pt.time,
                    barIndex: i,
                    side: 'buy',
                    kind: 'PB_LONG',
                    grade: score >= 88 ? 'A+' : score >= 76 ? 'B' : 'C',
                    score,
                    entry: close,
                    sl: close - risk,
                    tp1,
                    tp2,
                    rr: Number(((tp1 - close) / risk).toFixed(2)),
                    zScore: zBar,
                    reasons: ['Midline Pullback', `R=${absR.toFixed(2)}`],
                    confirmed: !isLastBar,
                };
            } else if (direction === 'bearish' && high >= pt.value && close < pt.value && isBearBar && prevBar.close < prevPt.upper) {
                const risk = Math.max((pt.upper - pt.value) * 0.7, high - close);
                const tp1 = Math.min(pt.lower, close - risk * 1.5);
                const tp2 = close - risk * 2.5;
                const score = Math.min(100, Math.round(65 + absR * 30));
                candidate = {
                    time: pt.time,
                    barIndex: i,
                    side: 'sell',
                    kind: 'PB_SHORT',
                    grade: score >= 88 ? 'A+' : score >= 76 ? 'B' : 'C',
                    score,
                    entry: close,
                    sl: close + risk,
                    tp1,
                    tp2,
                    rr: Number(((close - tp1) / risk).toFixed(2)),
                    zScore: zBar,
                    reasons: ['Midline Pullback', `R=${absR.toFixed(2)}`],
                    confirmed: !isLastBar,
                };
            }
        }

        // 3. Channel Breakout / Acceleration
        if (!candidate) {
            let volPass = true;
            if (volumeFilterEnabled) {
                if (isLastBar) {
                    volPass = volumeConfirmed;
                } else {
                    const barIdx = offset + i;
                    const winStart = Math.max(0, barIdx - Math.min(points.length, 30));
                    const prevBars = candles.slice(winStart, barIdx);
                    const avgPrev = prevBars.length > 0
                        ? prevBars.reduce((s, c) => s + (Number.isFinite(Number(c.volume)) ? Number(c.volume) : 0), 0) / prevBars.length
                        : 0;
                    const barVol = Number.isFinite(Number(bar.volume)) ? Number(bar.volume) : 0;
                    volPass = avgPrev <= 0 || barVol >= avgPrev * volumeMultiplier;
                }
            }
            if (close > pt.upper && prevBar.close <= prevPt.upper && isBullBar && volPass) {
                const risk = Math.max(close - pt.value, (pt.upper - pt.value) * 0.8);
                const tp1 = close + risk * 1.5;
                const tp2 = close + risk * 2.5;
                const score = Math.min(100, Math.round(60 + absR * 25 + (volumeFilterEnabled && volumeConfirmed ? 10 : 0)));
                candidate = {
                    time: pt.time,
                    barIndex: i,
                    side: 'buy',
                    kind: 'BRK_LONG',
                    grade: score >= 85 ? 'A+' : score >= 74 ? 'B' : 'C',
                    score,
                    entry: close,
                    sl: close - risk,
                    tp1,
                    tp2,
                    rr: 1.5,
                    zScore: zBar,
                    reasons: ['Upper Band Breakout', volumeFilterEnabled ? 'Vol Confirmed' : `Z=${zBar.toFixed(2)}σ`],
                    confirmed: !isLastBar,
                };
            } else if (close < pt.lower && prevBar.close >= prevPt.lower && isBearBar && volPass) {
                const risk = Math.max(pt.value - close, (pt.value - pt.lower) * 0.8);
                const tp1 = close - risk * 1.5;
                const tp2 = close - risk * 2.5;
                const score = Math.min(100, Math.round(60 + absR * 25 + (volumeFilterEnabled && volumeConfirmed ? 10 : 0)));
                candidate = {
                    time: pt.time,
                    barIndex: i,
                    side: 'sell',
                    kind: 'BRK_SHORT',
                    grade: score >= 85 ? 'A+' : score >= 74 ? 'B' : 'C',
                    score,
                    entry: close,
                    sl: close + risk,
                    tp1,
                    tp2,
                    rr: 1.5,
                    zScore: zBar,
                    reasons: ['Lower Band Breakdown', volumeFilterEnabled ? 'Vol Confirmed' : `Z=${zBar.toFixed(2)}σ`],
                    confirmed: !isLastBar,
                };
            }
        }

        if (candidate) {
            signals.push(candidate);
            lastSignalIdx = i;
        }
    }

    // Rolling zero-lookahead backtest across closed signals
    let wins = 0;
    let losses = 0;
    let netR = 0;

    for (const sig of signals) {
        if (!sig.confirmed) continue;
        let resolved = false;
        for (let j = sig.barIndex + 1; j < points.length; j++) {
            const b = candles[offset + j];
            if (!b) continue;
            const hi = Number.isFinite(b.high) ? Number(b.high) : b.close;
            const lo = Number.isFinite(b.low) ? Number(b.low) : b.close;

            if (sig.side === 'buy') {
                if (lo <= sig.sl) {
                    losses += 1;
                    netR -= 1;
                    resolved = true;
                    break;
                }
                if (hi >= sig.tp1) {
                    wins += 1;
                    netR += sig.rr;
                    resolved = true;
                    break;
                }
            } else {
                if (hi >= sig.sl) {
                    losses += 1;
                    netR -= 1;
                    resolved = true;
                    break;
                }
                if (lo <= sig.tp1) {
                    wins += 1;
                    netR += sig.rr;
                    resolved = true;
                    break;
                }
            }
        }
        if (!resolved) continue;
    }

    const totalTrades = wins + losses;
    const winRate = totalTrades > 0 ? Math.round((wins / totalTrades) * 100) : 0;
    const latestSig = signals.length > 0 ? signals[signals.length - 1] : null;
    const activeSetup = latestSig && points.length - 1 - latestSig.barIndex <= 5 ? latestSig : null;

    return {
        signals,
        activeSetup,
        backtest: {
            totalTrades,
            wins,
            losses,
            winRate,
            netR: Number(netR.toFixed(2)),
        },
    };
};

export const calculateAdaptiveTrendPro = (
    data: TrendFinderCandle[],
    lookback: number = 200,
    devMultiplier: number = 2.0,
    threshold: string = 'Strong',
    enableVolumeFilter: boolean = false,
    volumeMultiplier: number = 1.5,
    mode: TrendFinderMode = 'auto'
): TrendFinderResult | null => {
    if (!Array.isArray(data) || data.length < 2) return null;

    const requestedPeriod = Math.min(2000, Math.max(2, Math.floor(Number.isFinite(Number(lookback)) && Number(lookback) > 0 ? Number(lookback) : 200)));
    const safeDevMult = Number.isFinite(Number(devMultiplier)) && Number(devMultiplier) > 0 ? Math.min(10, Number(devMultiplier)) : 2.0;
    const safeVolMult = Number.isFinite(Number(volumeMultiplier)) && Number(volumeMultiplier) > 0 ? Math.min(20, Number(volumeMultiplier)) : 1.5;

    const validData = data.filter(
        (d) => d && d.time !== undefined && d.time !== null && Number.isFinite(d.close) && d.close > 0
    );
    if (validData.length < 2) return null;

    const effectiveMaxLookback = Math.min(requestedPeriod, validData.length);
    const candidatePeriods = getCandidatePeriods(effectiveMaxLookback, mode);

    const logCloses = new Float64Array(validData.length);
    for (let i = 0; i < validData.length; i++) {
        logCloses[i] = Math.log(validData[i].close);
    }

    const fits: RegressionFit[] = [];
    for (const length of candidatePeriods) {
        const fit = fitLogRegressionForLength(logCloses, length);
        if (fit) fits.push(fit);
    }
    if (fits.length === 0) return null;

    // Pick candidate with highest |pearsonR| (if virtually tied within 1e-6, prefer longer statistical sample)
    fits.sort((a, b) => (Math.abs(b.absR - a.absR) > 1e-6 ? b.absR - a.absR : b.period - a.period));
    const best = fits[0];

    const points: TrendFinderDataPoint[] = [];
    const pointsLength = Math.min(best.period, validData.length);
    const bandFactor = Math.exp(safeDevMult * best.stdDev);
    const innerFactor = Math.exp(best.stdDev);

    for (let i = 0; i < pointsLength; i++) {
        const idx = validData.length - 1 - i;
        const midLog = best.intercept + best.slope * i;
        const midVal = Math.exp(midLog);
        if (!Number.isFinite(midVal)) continue;

        points.push({
            time: validData[idx].time,
            value: midVal,
            upper: midVal * bandFactor,
            lower: midVal / bandFactor,
            innerUpper: midVal * innerFactor,
            innerLower: midVal / innerFactor,
        });
    }

    if (points.length === 0) return null;
    points.reverse();

    // Volume Confirmation
    const latestCandle = validData[validData.length - 1];
    const latestVol = Number(latestCandle?.volume);
    const currentVol = Number.isFinite(latestVol) && latestVol >= 0 ? latestVol : 0;
    let avgVol = 0;
    let requiredVolume = 0;
    let volumeConfirmed = true;

    if (enableVolumeFilter && validData.length >= 2) {
        const baselineSlice = validData.slice(-best.period - 1, -1);
        const volSamples = baselineSlice.length > 0 ? baselineSlice : validData.slice(-best.period);
        const totalVol = volSamples.reduce((sum, p) => {
            const v = Number(p.volume);
            return sum + (Number.isFinite(v) && v >= 0 ? v : 0);
        }, 0);
        avgVol = volSamples.length > 0 ? totalVol / volSamples.length : 0;
        requiredVolume = avgVol * safeVolMult;
        volumeConfirmed = currentVol >= requiredVolume;
    }

    const confidence = getTrendConfidence(best.absR);
    const isThresholdMet = isTrendConfidenceMet(confidence, threshold);
    const latestPt = points[points.length - 1];
    const zScore = best.stdDev > 0 ? Math.log(latestCandle.close / latestPt.value) / best.stdDev : 0;
    const bandSpan = latestPt.upper - latestPt.lower;
    const channelPositionPct = bandSpan > 0 ? ((latestCandle.close - latestPt.lower) / bandSpan) * 100 : 50;
    const slopePctPerBar = (Math.exp(-best.slope) - 1) * 100;
    const rSquared = best.pearsonR * best.pearsonR;

    let regime: TrendFinderResult['regime'] = 'RANGE / CHOP';
    if (best.direction === 'bullish') {
        regime = best.absR >= 0.85 ? 'STRONG UPTREND' : best.absR >= 0.65 ? 'WEAK UPTREND' : 'RANGE / CHOP';
    } else if (best.direction === 'bearish') {
        regime = best.absR >= 0.85 ? 'STRONG DOWNTREND' : best.absR >= 0.65 ? 'WEAK DOWNTREND' : 'RANGE / CHOP';
    }

    const { signals, activeSetup, backtest } = evaluateChannelSignals(
        validData,
        points,
        best.direction,
        best.absR,
        best.stdDev,
        isThresholdMet,
        Boolean(enableVolumeFilter),
        volumeConfirmed,
        safeVolMult
    );

    return {
        mode,
        period: best.period,
        requestedPeriod,
        stdDev: best.stdDev,
        pearsonR: best.pearsonR,
        rSquared,
        slope: best.slope,
        slopePctPerBar,
        intercept: best.intercept,
        zScore,
        channelPositionPct,
        confidence,
        regime,
        isThresholdMet,
        points,
        trendDirection: best.direction,
        volumeFilterEnabled: Boolean(enableVolumeFilter),
        volumeConfirmed,
        currentVolume: currentVol,
        requiredVolume,
        topPeriods: fits.slice(0, 3).map((f) => ({
            period: f.period,
            pearsonR: f.pearsonR,
            direction: f.direction,
        })),
        signals,
        activeSetup,
        backtest,
    };
};

export const evaluateMtfTrendConfluence = (
    ltfDirection: 'bullish' | 'bearish' | 'neutral',
    htfCandles: TrendFinderCandle[],
    htfTimeframe: string,
    lookback: number,
    devMultiplier: number,
    threshold: string,
    mode: TrendFinderMode
): TrendMtfConfluence | null => {
    if (!Array.isArray(htfCandles) || htfCandles.length < 20) return null;
    const htfResult = calculateAdaptiveTrendPro(htfCandles, lookback, devMultiplier, threshold, false, 1.5, mode);
    if (!htfResult) return null;

    let alignment: TrendMtfConfluence['alignment'] = 'NEUTRAL';
    if (htfResult.trendDirection === 'bullish' && ltfDirection === 'bullish') {
        alignment = 'ALIGNED_BULL';
    } else if (htfResult.trendDirection === 'bearish' && ltfDirection === 'bearish') {
        alignment = 'ALIGNED_BEAR';
    } else if (
        (htfResult.trendDirection === 'bullish' && ltfDirection === 'bearish') ||
        (htfResult.trendDirection === 'bearish' && ltfDirection === 'bullish')
    ) {
        alignment = 'CONFLICT';
    }

    return {
        timeframe: htfTimeframe,
        direction: htfResult.trendDirection,
        confidence: htfResult.confidence,
        pearsonR: htfResult.pearsonR,
        zScore: htfResult.zScore,
        period: htfResult.period,
        alignment,
    };
};

export const playTrendSignalSound = (side: 'buy' | 'sell', grade: TrendSignalGrade): void => {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const freqs = side === 'buy'
            ? (grade === 'A+' ? [587.33, 880, 1174.66] : [523.25, 659.25])
            : (grade === 'A+' ? [523.25, 392, 293.66] : [440, 329.63]);

        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.08);
            gain.gain.setValueAtTime(0.001, now + idx * 0.08);
            gain.gain.exponentialRampToValueAtTime(0.07, now + idx * 0.08 + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.18);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.08);
            osc.stop(now + idx * 0.08 + 0.19);
        });

        setTimeout(() => {
            try { ctx.close(); } catch {}
        }, 550);
    } catch {
        // Ignore browser autoplay restrictions
    }
};
