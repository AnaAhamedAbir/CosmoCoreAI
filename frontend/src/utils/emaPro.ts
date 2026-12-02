import {
    IndicatorDataPoint,
    intervalToSeconds,
    normalizeTimeSec,
    resampleCandles,
} from './indicators';
import { formatCompactUsd } from './autoFibo';

export type EmaSystemMode = 'mtf' | 'ribbon';
export type MaAlgorithmType = 'EMA' | 'SMA' | 'DEMA' | 'HMA';
export type MaPriceSource = 'close' | 'hl2' | 'hlc3' | 'ohlc4';

export interface EmaCandle {
    time: any;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface EmaWallInput {
    price: number;
    type: 'buy' | 'sell';
    size?: number;
}

export interface EmaMagnetInput {
    price: number;
    intensity?: number;
    weight?: number;
}

export interface EmaConfluenceInfo {
    wallUsd: number;
    wallSide: 'buy' | 'sell';
    magnetScore: number;
    badgeText: string;
}

export interface EmaColoredPoint {
    time: any;
    value: number;
    color?: string;
}

export interface EmaCloudPoint {
    time: any;
    upper: number;
    lower: number;
    isBullish: boolean;
}

export interface EmaAtrBandPoint {
    time: any;
    upper: number;
    lower: number;
    middle: number;
}

export interface EmaCrossSignal {
    time: any;
    price: number;
    type: 'golden' | 'death';
    label: string;
}

export interface EmaTelemetryLine {
    key: string;
    label: string;
    period: number;
    value: number;
    color: string;
    pctDist: number;
    atrDist: number;
    position: 'ABOVE' | 'BELOW';
    slope: 'UP' | 'FLAT' | 'DOWN';
    confluence?: EmaConfluenceInfo;
}

export interface EmaHudTelemetry {
    mode: EmaSystemMode;
    maType: MaAlgorithmType;
    source: MaPriceSource;
    stackScore: number;
    stackTotal: number;
    stackBias: 'BULL STACK' | 'BEAR STACK' | 'CONFLICT';
    stretchAtr: number;
    stretchPct: number;
    stretchState: 'EXTENDED BULL' | 'EXTENDED BEAR' | 'EQUILIBRIUM' | 'PULLBACK';
    currentPrice: number;
    atr: number;
    lines: EmaTelemetryLine[];
    lastCross: EmaCrossSignal | null;
}

export interface EmaCloudData {
    cloudPoints: EmaCloudPoint[];
    atrBands: EmaAtrBandPoint[];
    telemetry: EmaHudTelemetry | null;
    showCloud: boolean;
    showAtrBand: boolean;
    isDark: boolean;
}

export interface EmaAlertEvent {
    kind: 'cross' | 'reclaim' | 'reject';
    label: string;
    price: number;
    direction: 'up' | 'down';
}

export const RIBBON_DEFAULT_COLORS = ['#22d3ee', '#10b981', '#f59e0b', '#ec4899'];

export function extractSourcePrice(c: EmaCandle, source: MaPriceSource): number {
    const close = Number(c.close) || 0;
    if (source === 'close') return close;
    const high = Number.isFinite(Number(c.high)) ? Number(c.high) : close;
    const low = Number.isFinite(Number(c.low)) ? Number(c.low) : close;
    if (source === 'hl2') return (high + low) / 2;
    if (source === 'hlc3') return (high + low + close) / 3;
    const open = Number.isFinite(Number(c.open)) ? Number(c.open) : close;
    return (open + high + low + close) / 4;
}

function calculateEmaFromValues(times: any[], values: number[], period: number): IndicatorDataPoint[] {
    const p = Math.max(1, Math.floor(period));
    if (values.length < p) return [];
    const k = 2 / (p + 1);
    let sum = 0;
    for (let i = 0; i < p; i++) sum += values[i];
    let prev = sum / p;
    const out: IndicatorDataPoint[] = [{ time: times[p - 1], value: prev }];
    for (let i = p; i < values.length; i++) {
        prev = (values[i] - prev) * k + prev;
        out.push({ time: times[i], value: prev });
    }
    return out;
}

function calculateWmaFromValues(values: number[], period: number): (number | null)[] {
    const p = Math.max(1, Math.floor(period));
    const denom = (p * (p + 1)) / 2;
    const out: (number | null)[] = new Array(values.length).fill(null);
    if (values.length < p) return out;
    for (let i = p - 1; i < values.length; i++) {
        let weighted = 0;
        for (let j = 0; j < p; j++) {
            weighted += values[i - p + 1 + j] * (j + 1);
        }
        out[i] = weighted / denom;
    }
    return out;
}

export function calculateFlexibleMA(
    candles: EmaCandle[],
    period: number,
    maType: MaAlgorithmType = 'EMA',
    source: MaPriceSource = 'close'
): IndicatorDataPoint[] {
    const p = Math.max(1, Math.floor(Number(period) || 7));
    if (!Array.isArray(candles) || candles.length < p) return [];

    const times: any[] = [];
    const vals: number[] = [];
    for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        if (!c || c.time === undefined) continue;
        const px = extractSourcePrice(c, source);
        if (!Number.isFinite(px)) continue;
        times.push(c.time);
        vals.push(px);
    }
    if (vals.length < p) return [];

    if (maType === 'SMA') {
        const out: IndicatorDataPoint[] = [];
        let rollingSum = 0;
        for (let i = 0; i < vals.length; i++) {
            rollingSum += vals[i];
            if (i >= p) rollingSum -= vals[i - p];
            if (i >= p - 1) {
                out.push({ time: times[i], value: rollingSum / p });
            }
        }
        return out;
    }

    if (maType === 'DEMA') {
        const ema1 = calculateEmaFromValues(times, vals, p);
        if (ema1.length < p) return ema1;
        const ema1Times = ema1.map(d => d.time);
        const ema1Vals = ema1.map(d => d.value);
        const ema2 = calculateEmaFromValues(ema1Times, ema1Vals, p);
        const offset = ema1.length - ema2.length;
        return ema2.map((pt, idx) => ({
            time: pt.time,
            value: 2 * ema1[idx + offset].value - pt.value,
        }));
    }

    if (maType === 'HMA') {
        const halfP = Math.max(1, Math.floor(p / 2));
        const sqrtP = Math.max(1, Math.round(Math.sqrt(p)));
        const wmaHalf = calculateWmaFromValues(vals, halfP);
        const wmaFull = calculateWmaFromValues(vals, p);
        const diffSeries: number[] = [];
        const diffTimes: any[] = [];
        for (let i = 0; i < vals.length; i++) {
            const h = wmaHalf[i];
            const f = wmaFull[i];
            if (h !== null && f !== null) {
                diffSeries.push(2 * h - f);
                diffTimes.push(times[i]);
            }
        }
        if (diffSeries.length < sqrtP) return calculateEmaFromValues(times, vals, p);
        const hmaRaw = calculateWmaFromValues(diffSeries, sqrtP);
        const out: IndicatorDataPoint[] = [];
        for (let i = 0; i < hmaRaw.length; i++) {
            const v = hmaRaw[i];
            if (v !== null && Number.isFinite(v)) {
                out.push({ time: diffTimes[i], value: v });
            }
        }
        return out;
    }

    return calculateEmaFromValues(times, vals, p);
}

export function calculateMTFFlexibleMA(
    chartCandles: EmaCandle[],
    chartInterval: string,
    targetTf: string,
    period: number,
    mode: 'smooth' | 'stepped',
    htfCandles: EmaCandle[] | null | undefined,
    maType: MaAlgorithmType = 'EMA',
    source: MaPriceSource = 'close'
): IndicatorDataPoint[] {
    if (!chartCandles || chartCandles.length === 0) return [];
    const p = Math.max(1, Math.floor(Number(period) || 7));
    const secChart = intervalToSeconds(chartInterval);
    const secTarget = intervalToSeconds(targetTf);

    if (secTarget === secChart && (!htfCandles || htfCandles.length === 0)) {
        return calculateFlexibleMA(chartCandles, p, maType, source);
    }

    let baseCandles = (htfCandles && htfCandles.length >= p) ? htfCandles : null;
    if (!baseCandles) {
        if (secTarget > secChart) {
            baseCandles = resampleCandles(chartCandles as any, secTarget);
        } else {
            return [];
        }
    }
    if (!baseCandles || baseCandles.length < p) return [];

    const tfMa = calculateFlexibleMA(baseCandles, p, maType, source);
    if (tfMa.length === 0) return [];

    const result: IndicatorDataPoint[] = [];
    let tfIdx = 0;
    const firstTfTime = normalizeTimeSec(tfMa[0].time);
    const lastTfVal = tfMa[tfMa.length - 1].value;
    const lastChartIdx = chartCandles.length - 1;
    const lastChartTime = normalizeTimeSec(chartCandles[lastChartIdx].time);

    for (let i = 0; i < chartCandles.length; i++) {
        const cTime = normalizeTimeSec(chartCandles[i].time);
        if (!cTime) continue;

        if (i === lastChartIdx) {
            result.push({ time: chartCandles[i].time, value: lastTfVal });
            continue;
        }

        if (secTarget <= secChart) {
            const nextCandleTime = (i + 1 < chartCandles.length)
                ? normalizeTimeSec(chartCandles[i + 1].time)
                : (cTime + secChart);
            const targetCutoff = nextCandleTime > cTime ? nextCandleTime - 1 : cTime;
            if (targetCutoff < firstTfTime) continue;
            while (tfIdx < tfMa.length - 1 && normalizeTimeSec(tfMa[tfIdx + 1].time) <= targetCutoff) {
                tfIdx++;
            }
            const curr = tfMa[tfIdx];
            if (curr) result.push({ time: chartCandles[i].time, value: curr.value });
        } else {
            if (cTime < firstTfTime) continue;
            while (tfIdx < tfMa.length - 1 && normalizeTimeSec(tfMa[tfIdx + 1].time) <= cTime) {
                tfIdx++;
            }
            const curr = tfMa[tfIdx];
            if (!curr) continue;

            if (mode === 'stepped') {
                result.push({ time: chartCandles[i].time, value: curr.value });
            } else {
                const currTime = normalizeTimeSec(curr.time);
                const next = tfIdx < tfMa.length - 1 ? tfMa[tfIdx + 1] : null;
                if (next) {
                    const nextTime = normalizeTimeSec(next.time);
                    const span = nextTime - currTime;
                    const progress = span > 0 ? Math.max(0, Math.min(1, (cTime - currTime) / span)) : 0;
                    result.push({ time: chartCandles[i].time, value: curr.value + progress * (next.value - curr.value) });
                } else {
                    const prev = tfIdx > 0 ? tfMa[tfIdx - 1] : null;
                    if (prev && lastChartTime > currTime) {
                        const span = lastChartTime - currTime;
                        const progress = Math.max(0, Math.min(1, (cTime - currTime) / span));
                        result.push({ time: chartCandles[i].time, value: prev.value + progress * (curr.value - prev.value) });
                    } else {
                        result.push({ time: chartCandles[i].time, value: curr.value });
                    }
                }
            }
        }
    }

    return result;
}

export function calculateWilderATR(candles: EmaCandle[], period: number = 14): number[] {
    if (!candles || candles.length < 2) return [];
    const p = Math.max(2, Math.floor(period));
    const trs: number[] = [];
    for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        if (i === 0) {
            trs.push(Math.max(0, c.high - c.low));
        } else {
            const prevClose = candles[i - 1].close;
            const tr = Math.max(
                c.high - c.low,
                Math.abs(c.high - prevClose),
                Math.abs(c.low - prevClose)
            );
            trs.push(Math.max(0, tr));
        }
    }

    const atrs: number[] = new Array(candles.length).fill(0);
    if (trs.length < p) {
        const avg = trs.reduce((a, b) => a + b, 0) / trs.length;
        return atrs.map(() => avg);
    }
    let atr = trs.slice(0, p).reduce((a, b) => a + b, 0) / p;
    for (let i = 0; i < p; i++) atrs[i] = atr;
    for (let i = p; i < trs.length; i++) {
        atr = (atr * (p - 1) + trs[i]) / p;
        atrs[i] = atr;
    }
    return atrs;
}

export function applySlopeColors(
    points: IndicatorDataPoint[],
    atrVal: number,
    enabled: boolean,
    fallbackColor: string
): EmaColoredPoint[] {
    if (!enabled || points.length < 2) {
        return points.map(pt => ({ time: pt.time, value: pt.value }));
    }
    const flatEps = atrVal > 0 ? atrVal * 0.012 : (points[points.length - 1]?.value || 1) * 0.00008;
    return points.map((pt, idx) => {
        if (idx === 0) return { time: pt.time, value: pt.value, color: fallbackColor };
        const diff = pt.value - points[idx - 1].value;
        const color = diff > flatEps ? '#10b981' : diff < -flatEps ? '#f43f5e' : '#f59e0b';
        return { time: pt.time, value: pt.value, color };
    });
}

export function buildRibbonCloud(
    fastPts: IndicatorDataPoint[],
    slowPts: IndicatorDataPoint[]
): EmaCloudPoint[] {
    if (!fastPts.length || !slowPts.length) return [];
    const slowMap = new Map<number, number>();
    for (let i = 0; i < slowPts.length; i++) {
        slowMap.set(normalizeTimeSec(slowPts[i].time), slowPts[i].value);
    }
    const out: EmaCloudPoint[] = [];
    for (let i = 0; i < fastPts.length; i++) {
        const tSec = normalizeTimeSec(fastPts[i].time);
        const slowVal = slowMap.get(tSec);
        if (slowVal === undefined) continue;
        const fastVal = fastPts[i].value;
        out.push({
            time: fastPts[i].time,
            upper: Math.max(fastVal, slowVal),
            lower: Math.min(fastVal, slowVal),
            isBullish: fastVal >= slowVal,
        });
    }
    return out;
}

export function buildAtrBands(
    candles: EmaCandle[],
    anchorPts: IndicatorDataPoint[],
    atrSeries: number[],
    mult: number
): EmaAtrBandPoint[] {
    if (!candles.length || !anchorPts.length || !atrSeries.length) return [];
    const atrByTime = new Map<number, number>();
    for (let i = 0; i < candles.length; i++) {
        atrByTime.set(normalizeTimeSec(candles[i].time), atrSeries[i] || 0);
    }
    const m = Math.max(0.5, Math.min(5.0, Number(mult) || 2.0));
    const out: EmaAtrBandPoint[] = [];
    for (let i = 0; i < anchorPts.length; i++) {
        const pt = anchorPts[i];
        const atr = atrByTime.get(normalizeTimeSec(pt.time));
        if (!atr || atr <= 0) continue;
        out.push({
            time: pt.time,
            middle: pt.value,
            upper: pt.value + atr * m,
            lower: Math.max(0.00000001, pt.value - atr * m),
        });
    }
    return out;
}

export function detectRibbonCrossovers(
    fastPts: IndicatorDataPoint[],
    slowPts: IndicatorDataPoint[],
    fastLabel: string | number,
    slowLabel: string | number
): EmaCrossSignal[] {
    if (fastPts.length < 2 || slowPts.length < 2) return [];
    const slowMap = new Map<number, number>();
    for (let i = 0; i < slowPts.length; i++) {
        slowMap.set(normalizeTimeSec(slowPts[i].time), slowPts[i].value);
    }

    const signals: EmaCrossSignal[] = [];
    let prevDiff: number | null = null;

    for (let i = 0; i < fastPts.length; i++) {
        const sVal = slowMap.get(normalizeTimeSec(fastPts[i].time));
        if (sVal === undefined) continue;
        const diff = fastPts[i].value - sVal;
        if (prevDiff !== null) {
            if (prevDiff <= 0 && diff > 0) {
                signals.push({
                    time: fastPts[i].time,
                    price: fastPts[i].value,
                    type: 'golden',
                    label: `${fastLabel}/${slowLabel} GC`,
                });
            } else if (prevDiff >= 0 && diff < 0) {
                signals.push({
                    time: fastPts[i].time,
                    price: fastPts[i].value,
                    type: 'death',
                    label: `${fastLabel}/${slowLabel} DC`,
                });
            }
        }
        prevDiff = diff;
    }

    return signals.slice(-8);
}

export function findEmaWallConfluence(
    maPrice: number,
    tolerance: number,
    walls: EmaWallInput[],
    magnetZones: EmaMagnetInput[]
): EmaConfluenceInfo | undefined {
    let bestWallUsd = 0;
    let bestWallSide: 'buy' | 'sell' = 'buy';

    for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (!w || !Number.isFinite(w.price) || w.price <= 0) continue;
        if (Math.abs(w.price - maPrice) <= tolerance) {
            const usd = (w.size || 0) * w.price;
            if (usd > bestWallUsd) {
                bestWallUsd = usd;
                bestWallSide = w.type;
            }
        }
    }

    let bestMagnet = 0;
    for (let i = 0; i < magnetZones.length; i++) {
        const m = magnetZones[i];
        if (!m || !Number.isFinite(m.price) || m.price <= 0) continue;
        if (Math.abs(m.price - maPrice) <= tolerance) {
            const score = m.intensity ?? m.weight ?? 0;
            if (score > bestMagnet) bestMagnet = score;
        }
    }

    if (bestWallUsd <= 0 && bestMagnet <= 0) return undefined;

    const parts: string[] = [];
    if (bestWallUsd > 0) {
        parts.push(`${bestWallSide === 'buy' ? 'BID' : 'ASK'} ${formatCompactUsd(bestWallUsd)}`);
    }
    if (bestMagnet > 0) parts.push('LIQ');

    return {
        wallUsd: bestWallUsd,
        wallSide: bestWallSide,
        magnetScore: bestMagnet,
        badgeText: parts.join(' · '),
    };
}

export function computeSlopeState(
    pts: IndicatorDataPoint[],
    atrVal: number
): 'UP' | 'FLAT' | 'DOWN' {
    if (pts.length < 2) return 'FLAT';
    const curr = pts[pts.length - 1].value;
    const prev = pts[pts.length - 2].value;
    const flatEps = atrVal > 0 ? atrVal * 0.012 : curr * 0.00008;
    const diff = curr - prev;
    if (diff > flatEps) return 'UP';
    if (diff < -flatEps) return 'DOWN';
    return 'FLAT';
}

export function detectEmaPriceCrossAlert(
    prevPrice: number,
    currPrice: number,
    lines: EmaTelemetryLine[],
    cooldownMap: Map<string, number>,
    nowMs: number,
    cooldownMs: number = 60000
): EmaAlertEvent | null {
    if (!Number.isFinite(prevPrice) || !Number.isFinite(currPrice) || prevPrice <= 0 || currPrice <= 0) return null;
    if (prevPrice === currPrice || lines.length === 0) return null;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const crossedUp = prevPrice < line.value && currPrice >= line.value;
        const crossedDown = prevPrice > line.value && currPrice <= line.value;
        if (!crossedUp && !crossedDown) continue;

        const key = `price:${line.key}`;
        const lastAt = cooldownMap.get(key) || 0;
        if (nowMs - lastAt < cooldownMs) continue;

        cooldownMap.set(key, nowMs);
        return {
            kind: crossedUp ? 'reclaim' : 'reject',
            label: `${line.label} (${line.period})`,
            price: line.value,
            direction: crossedUp ? 'up' : 'down',
        };
    }
    return null;
}

export const playEmaProAlertSound = (direction: 'up' | 'down', isCross: boolean = false): void => {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const freqs = isCross
            ? (direction === 'up' ? [523.25, 659.25, 987.77] : [659.25, 493.88, 329.63])
            : (direction === 'up' ? [587.33, 783.99] : [493.88, 369.99]);

        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.075);
            gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
            gain.gain.exponentialRampToValueAtTime(0.065, now + idx * 0.075 + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.15);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.075);
            osc.stop(now + idx * 0.075 + 0.17);
        });
        setTimeout(() => {
            try { ctx.close(); } catch {}
        }, 480);
    } catch {
        // Ignore audio context errors
    }
};
