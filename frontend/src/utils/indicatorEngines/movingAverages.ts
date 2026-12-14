import type { IndicatorDataPoint } from './types';

export const calculateSMA = (data: { time: any; close: number }[], period: number = 20): IndicatorDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 20));
    if (!Array.isArray(data) || data.length < p) return [];

    const result: IndicatorDataPoint[] = [];
    for (let i = p - 1; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        let sum = 0;
        let valid = true;
        for (let j = 0; j < p; j++) {
            const item = data[i - j];
            if (!item || typeof item.close !== 'number' || isNaN(item.close)) {
                valid = false;
                break;
            }
            sum += item.close;
        }
        if (valid) {
            result.push({ time: data[i].time, value: sum / p });
        }
    }
    return result;
};

// Exponential Moving Average
export const calculateEMA = (data: { time: any; close: number }[], period: number = 20): IndicatorDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 20));
    if (!Array.isArray(data) || data.length < p || !data[p - 1]) return [];

    const result: IndicatorDataPoint[] = [];
    const multiplier = 2 / (p + 1);

    // First EMA is SMA
    let sum = 0;
    for (let i = 0; i < p; i++) {
        if (!data[i]) return [];
        sum += data[i].close || 0;
    }
    let prevEMA = sum / p;

    if (data[p - 1]?.time !== undefined) {
        result.push({ time: data[p - 1].time, value: prevEMA });
    }

    for (let i = p; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const ema = ((data[i].close || 0) - prevEMA) * multiplier + prevEMA;
        result.push({ time: data[i].time, value: ema });
        prevEMA = ema;
    }

    return result;
};

// ── Multi-Timeframe (MTF) EMA Configurations & Calculation ──
export interface EmaTimeframeStyle {
    timeframe: string;
    label: string;
    color: string;
    lineWidth: number;
}

export const DEFAULT_EMA_TIMEFRAMES: Record<string, EmaTimeframeStyle> = {
    '1m':  { timeframe: '1m',  label: '1m',  color: '#f59e0b', lineWidth: 1 }, // Amber
    '3m':  { timeframe: '3m',  label: '3m',  color: '#06b6d4', lineWidth: 1 }, // Cyan
    '5m':  { timeframe: '5m',  label: '5m',  color: '#10b981', lineWidth: 1 }, // Emerald
    '15m': { timeframe: '15m', label: '15m', color: '#3b82f6', lineWidth: 1 }, // Blue
    '30m': { timeframe: '30m', label: '30m', color: '#8b5cf6', lineWidth: 1 }, // Violet
    '1h':  { timeframe: '1h',  label: '1h',  color: '#ec4899', lineWidth: 1 }, // Pink
    '4h':  { timeframe: '4h',  label: '4h',  color: '#f97316', lineWidth: 1 }, // Orange
    '1d':  { timeframe: '1d',  label: '1D',  color: '#ef4444', lineWidth: 1 }, // Red
};

export const intervalToSeconds = (interval: string): number => {
    if (!interval) return 60;
    const raw = interval.trim();
    const val = parseInt(raw, 10) || 1;
    if (raw.endsWith('M')) return val * 86400 * 30;
    const str = raw.toLowerCase();
    if (str.endsWith('s')) return val;
    if (str.endsWith('m')) return val * 60;
    if (str.endsWith('h')) return val * 3600;
    if (str.endsWith('d')) return val * 86400;
    if (str.endsWith('w')) return val * 86400 * 7;
    return val * 60;
};

export const normalizeTimeSec = (time: any): number => {
    const n = Number(time);
    if (isNaN(n) || n <= 0) return 0;
    return n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
};

export const resampleCandles = (
    candles: { time: any; open: number; high: number; low: number; close: number; volume?: number }[],
    targetIntervalSec: number
): { time: number; open: number; high: number; low: number; close: number; volume: number }[] => {
    if (!candles || candles.length === 0 || targetIntervalSec <= 0) return [];
    const buckets = new Map<number, { time: number; open: number; high: number; low: number; close: number; volume: number }>();

    for (const c of candles) {
        const tSec = normalizeTimeSec(c.time);
        if (!tSec) continue;
        const bucketTime = Math.floor(tSec / targetIntervalSec) * targetIntervalSec;
        const existing = buckets.get(bucketTime);
        if (!existing) {
            buckets.set(bucketTime, {
                time: bucketTime,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
                volume: c.volume || 0
            });
        } else {
            existing.high = Math.max(existing.high, c.high);
            existing.low = Math.min(existing.low, c.low);
            existing.close = c.close;
            existing.volume += (c.volume || 0);
        }
    }
    return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
};

/**
 * Reconciles cached HTF candles against the latest LTF chart candles without
 * mutating the cached array in-place, rolling forward into new HTF buckets
 * whenever live candles cross a target timeframe boundary.
 */
export const reconcileHtfCandlesWithLive = (
    htfCandles: { time: any; open: number; high: number; low: number; close: number; volume?: number }[],
    chartCandles: { time: any; open?: number; high?: number; low?: number; close: number; volume?: number }[],
    targetTf: string
): { time: number; open: number; high: number; low: number; close: number; volume: number }[] => {
    if (!htfCandles || htfCandles.length === 0) return [];
    const secTarget = intervalToSeconds(targetTf);
    if (secTarget <= 0) return htfCandles as any;

    const out = htfCandles.map(c => ({
        time: normalizeTimeSec(c.time),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume || 0,
    }));

    if (!chartCandles || chartCandles.length === 0) return out;

    const lastHtfTime = out[out.length - 1].time;
    for (let i = 0; i < chartCandles.length; i++) {
        const c = chartCandles[i];
        const tSec = normalizeTimeSec(c.time);
        if (!tSec) continue;
        const bucketTime = Math.floor(tSec / secTarget) * secTarget;
        if (bucketTime < lastHtfTime) continue;

        const cHigh = Number.isFinite(Number(c.high)) ? Number(c.high) : c.close;
        const cLow = Number.isFinite(Number(c.low)) ? Number(c.low) : c.close;
        const cOpen = Number.isFinite(Number(c.open)) ? Number(c.open) : c.close;

        const tail = out[out.length - 1];
        if (bucketTime === tail.time) {
            tail.high = Math.max(tail.high, cHigh);
            tail.low = Math.min(tail.low, cLow);
            tail.close = c.close;
        } else if (bucketTime > tail.time) {
            out.push({
                time: bucketTime,
                open: cOpen,
                high: cHigh,
                low: cLow,
                close: c.close,
                volume: c.volume || 0,
            });
        }
    }

    return out;
};

export const calculateMTFEMA = (
    chartCandles: { time: any; open?: number; high?: number; low?: number; close: number }[],
    chartInterval: string,
    targetTf: string,
    period: number = 7,
    mode: 'smooth' | 'stepped' = 'smooth',
    htfCandles?: { time: any; open: number; high: number; low: number; close: number }[] | null
): IndicatorDataPoint[] => {
    if (!chartCandles || chartCandles.length === 0) return [];
    const p = Math.max(1, Math.floor(Number(period) || 7));
    const secChart = intervalToSeconds(chartInterval);
    const secTarget = intervalToSeconds(targetTf);

    if (secTarget === secChart && (!htfCandles || htfCandles.length === 0)) {
        return calculateEMA(chartCandles, p);
    }

    // Determine the source candles for the target timeframe
    let baseCandles = (htfCandles && htfCandles.length >= p) ? htfCandles : null;
    if (!baseCandles) {
        if (secTarget > secChart) {
            // Resample from chart candles to higher timeframe
            baseCandles = resampleCandles(chartCandles as any, secTarget);
        } else {
            // Target is lower timeframe, but no lower candles provided yet
            return [];
        }
    }

    if (!baseCandles || baseCandles.length < p) return [];

    const tfEma = calculateEMA(baseCandles, p);
    if (tfEma.length === 0) return [];

    // Map the target timeframe EMA to the chart candles timestamps
    const result: IndicatorDataPoint[] = [];
    let tfIdx = 0;
    const firstTfTime = normalizeTimeSec(tfEma[0].time);
    const lastTfEmaVal = tfEma[tfEma.length - 1].value;
    const lastChartIdx = chartCandles.length - 1;
    const lastChartTime = normalizeTimeSec(chartCandles[lastChartIdx].time);

    for (let i = 0; i < chartCandles.length; i++) {
        const cTime = normalizeTimeSec(chartCandles[i].time);
        if (!cTime) continue;

        if (i === lastChartIdx) {
            result.push({ time: chartCandles[i].time, value: lastTfEmaVal });
            continue;
        }

        if (secTarget <= secChart) {
            // Target is lower or equal timeframe (e.g. 1m target on 15m chart)
            const nextCandleTime = (i + 1 < chartCandles.length)
                ? normalizeTimeSec(chartCandles[i + 1].time)
                : (cTime + secChart);
            const targetCutoff = nextCandleTime > cTime ? nextCandleTime - 1 : cTime;

            if (targetCutoff < firstTfTime) continue;

            while (tfIdx < tfEma.length - 1 && normalizeTimeSec(tfEma[tfIdx + 1].time) <= targetCutoff) {
                tfIdx++;
            }

            const curr = tfEma[tfIdx];
            if (!curr) continue;

            result.push({ time: chartCandles[i].time, value: curr.value });
        } else {
            // Target is higher timeframe (e.g. 1h target on 15m chart)
            if (cTime < firstTfTime) continue;

            while (tfIdx < tfEma.length - 1 && normalizeTimeSec(tfEma[tfIdx + 1].time) <= cTime) {
                tfIdx++;
            }

            const curr = tfEma[tfIdx];
            if (!curr) continue;

            if (mode === 'stepped') {
                result.push({ time: chartCandles[i].time, value: curr.value });
            } else {
                const currTime = normalizeTimeSec(curr.time);
                const next = tfIdx < tfEma.length - 1 ? tfEma[tfIdx + 1] : null;
                if (next) {
                    const nextTime = normalizeTimeSec(next.time);
                    const span = nextTime - currTime;
                    const progress = span > 0 ? Math.max(0, Math.min(1, (cTime - currTime) / span)) : 0;
                    const interpolated = curr.value + progress * (next.value - curr.value);
                    result.push({ time: chartCandles[i].time, value: interpolated });
                } else {
                    // Forming HTF bar: smoothly bridge from previous HTF EMA across the active bucket
                    const prev = tfIdx > 0 ? tfEma[tfIdx - 1] : null;
                    if (prev && lastChartTime > currTime) {
                        const span = lastChartTime - currTime;
                        const progress = Math.max(0, Math.min(1, (cTime - currTime) / span));
                        const interpolated = prev.value + progress * (curr.value - prev.value);
                        result.push({ time: chartCandles[i].time, value: interpolated });
                    } else {
                        result.push({ time: chartCandles[i].time, value: curr.value });
                    }
                }
            }
        }
    }
    return result;
};

// Bollinger Bands
// Returns { time, upper, middle, lower }
