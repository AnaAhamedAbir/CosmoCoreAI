import type { BollingerBandsDataPoint, IndicatorDataPoint } from './types';

export const calculateBollingerBands = (data: { time: any; close: number }[], period: number = 20, stdDev: number = 2): BollingerBandsDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 20));
    const sdMult = Number.isFinite(Number(stdDev)) && Number(stdDev) > 0 ? Number(stdDev) : 2;
    if (!Array.isArray(data) || data.length === 0) return [];

    const result: BollingerBandsDataPoint[] = [];
    for (let i = 0; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const count = Math.min(i + 1, p);
        let sum = 0;
        let valid = true;
        for (let j = 0; j < count; j++) {
            const item = data[i - j];
            if (!item || typeof item.close !== 'number' || isNaN(item.close)) {
                valid = false;
                break;
            }
            sum += item.close;
        }
        if (!valid) continue;

        const middle = sum / count;

        let varianceSum = 0;
        for (let j = 0; j < count; j++) {
            varianceSum += Math.pow((data[i - j].close || 0) - middle, 2);
        }
        const variance = varianceSum / count;
        const sd = Math.sqrt(variance);

        result.push({
            time: data[i].time,
            upper: middle + sdMult * sd,
            middle: middle,
            lower: middle - sdMult * sd
        });
    }
    return result;
};

// Relative Strength Index
export const calculateRSI = (data: { time: any; close: number }[], period: number = 14): IndicatorDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 14));
    if (!Array.isArray(data) || data.length <= p || !data[p]) return [];

    const result: IndicatorDataPoint[] = [];
    let upSum = 0;
    let downSum = 0;

    // Calculate initial average gain/loss
    for (let i = 1; i <= p; i++) {
        if (!data[i] || !data[i - 1]) return [];
        const diff = (data[i].close || 0) - (data[i - 1].close || 0);
        if (diff > 0) {
            upSum += diff;
        } else {
            downSum -= diff;
        }
    }

    let avgUp = upSum / p;
    let avgDown = downSum / p;

    if (data[p]?.time !== undefined) {
        result.push({
            time: data[p].time,
            value: avgDown === 0 ? 100 : 100 - (100 / (1 + avgUp / avgDown))
        });
    }

    // Wilder's Smoothing
    for (let i = p + 1; i < data.length; i++) {
        if (!data[i] || !data[i - 1] || data[i].time === undefined) continue;
        const diff = (data[i].close || 0) - (data[i - 1].close || 0);
        let up = 0;
        let down = 0;

        if (diff > 0) {
            up = diff;
        } else {
            down = -diff;
        }

        avgUp = (avgUp * (p - 1) + up) / p;
        avgDown = (avgDown * (p - 1) + down) / p;

        let rsi = 100;
        if (avgDown > 0) {
            rsi = 100 - (100 / (1 + avgUp / avgDown));
        }

        result.push({ time: data[i].time, value: rsi });
    }

    return result;
};

// --- Incremental Updates for Real-time Performance ---

/**
 * Updates EMA for the latest data point without recalculating history
 * @param data The candle data including the latest point
 * @param prevEMA The EMA value of the previous candle
 * @param period EMA period
 */
export const updateEMA = (data: { time: any; close: number }, prevEMA: number, period: number = 20): IndicatorDataPoint => {
    if (!data || data.time === undefined) return { time: 0, value: prevEMA || 0 };
    const p = Math.max(1, Math.floor(Number(period) || 20));
    const multiplier = 2 / (p + 1);
    const ema = ((data.close || 0) - (prevEMA || 0)) * multiplier + (prevEMA || 0);
    return { time: data.time, value: ema };
};

/**
 * Updates Bollinger Bands for the latest data point
 * Note: BB needs some history to calculate standard deviation accurately.
 * For efficiency, we only use the last 'period' candles.
 */
export const updateBollingerBands = (dataSlice: { time: any; close: number }[], period: number = 20, stdDev: number = 2): BollingerBandsDataPoint => {
    if (!Array.isArray(dataSlice) || dataSlice.length === 0) {
        return { time: 0, upper: 0, middle: 0, lower: 0 };
    }
    const lastPoint = dataSlice[dataSlice.length - 1];
    if (!lastPoint || lastPoint.time === undefined) {
        return { time: 0, upper: 0, middle: 0, lower: 0 };
    }
    const sdMult = Number.isFinite(Number(stdDev)) && Number(stdDev) > 0 ? Number(stdDev) : 2;
    let sum = 0;
    for (let i = 0; i < dataSlice.length; i++) {
        sum += dataSlice[i]?.close || 0;
    }
    const middle = sum / dataSlice.length;

    let varianceSum = 0;
    for (let i = 0; i < dataSlice.length; i++) {
        varianceSum += Math.pow((dataSlice[i]?.close || 0) - middle, 2);
    }
    const variance = varianceSum / dataSlice.length;
    const sd = Math.sqrt(variance);

    return {
        time: lastPoint.time,
        upper: middle + sdMult * sd,
        middle: middle,
        lower: middle - sdMult * sd
    };
};

/**
 * Updates RSI for the latest data point using Wilder's Smoothing
 */
export const updateRSI = (data: { close: number; time: any }, prevClose: number, prevAvgUp: number, prevAvgDown: number, period: number = 14): { rsi: IndicatorDataPoint, avgUp: number, avgDown: number } => {
    if (!data || data.time === undefined) {
        return { rsi: { time: 0, value: 50 }, avgUp: prevAvgUp || 0, avgDown: prevAvgDown || 0 };
    }
    const p = Math.max(1, Math.floor(Number(period) || 14));
    const diff = (data.close || 0) - (prevClose || 0);
    let up = 0;
    let down = 0;

    if (diff > 0) {
        up = diff;
    } else {
        down = -diff;
    }

    const safePrevAvgUp = Number.isFinite(prevAvgUp) ? prevAvgUp : 0;
    const safePrevAvgDown = Number.isFinite(prevAvgDown) ? prevAvgDown : 0;

    const avgUp = (safePrevAvgUp * (p - 1) + up) / p;
    const avgDown = (safePrevAvgDown * (p - 1) + down) / p;

    let rsiValue = 100;
    if (avgDown > 0) {
        rsiValue = 100 - (100 / (1 + avgUp / avgDown));
    }

    return {
        rsi: { time: data.time, value: rsiValue },
        avgUp,
        avgDown
    };
};

/**
 * Calculates Average True Range (ATR)
 * @param data OHLCV data
 * @param period ATR period
 */
export const calculateATR = (data: { time: any; high: number; low: number; close: number }[], period: number = 14): IndicatorDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 14));
    if (!Array.isArray(data) || data.length <= p) return [];

    const trs: number[] = [];
    for (let i = 1; i < data.length; i++) {
        if (!data[i] || !data[i - 1]) continue;
        const h = data[i].high;
        const l = data[i].low;
        const pc = data[i - 1].close;
        const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
        trs.push(tr);
    }

    if (trs.length < p) return [];

    const result: IndicatorDataPoint[] = [];
    // First ATR is SMA of TRs
    let trSum = 0;
    for (let i = 0; i < p; i++) {
        trSum += trs[i];
    }
    let prevATR = trSum / p;
    if (data[p]?.time !== undefined) {
        result.push({ time: data[p].time, value: prevATR });
    }

    // Subsequent ATRs use smoothing
    for (let i = p; i < trs.length; i++) {
        const nextCandle = data[i + 1];
        if (!nextCandle || nextCandle.time === undefined) continue;
        const atr = (prevATR * (p - 1) + trs[i]) / p;
        result.push({ time: nextCandle.time, value: atr });
        prevATR = atr;
    }

    return result;
};

// --- Ichimoku Cloud ---
