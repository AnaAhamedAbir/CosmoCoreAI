import type { IndicatorDataPoint, SupertrendDataPoint } from './types';
import { calculateEMA, calculateSMA } from './movingAverages';
import { calculateBollingerBands, calculateRSI } from './volatilityAndMomentum';

export interface MACDDataPoint {
    time: string | number;
    macd: number;
    signal: number;
    histogram: number;
}

export const calculateMACD = (
    data: { time: any; close: number }[],
    fastPeriod: number = 12,
    slowPeriod: number = 26,
    signalPeriod: number = 9
): MACDDataPoint[] => {
    const fast = Math.max(1, Math.floor(Number(fastPeriod) || 12));
    const slow = Math.max(1, Math.floor(Number(slowPeriod) || 26));
    const signal = Math.max(1, Math.floor(Number(signalPeriod) || 9));

    const result: MACDDataPoint[] = [];
    if (!Array.isArray(data) || data.length < slow) return result;

    const fastEMA = calculateEMA(data, fast);
    const slowEMA = calculateEMA(data, slow);

    const macdLineData: { time: any; close: number }[] = [];
    for (let i = slow - 1; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const time = data[i].time;
        const currentFast = fastEMA.find(e => e.time === time)?.value || 0;
        const currentSlow = slowEMA.find(e => e.time === time)?.value || 0;
        macdLineData.push({ time, close: currentFast - currentSlow });
    }

    const signalEMA = calculateEMA(macdLineData, signal);

    for (let i = 0; i < macdLineData.length; i++) {
        const time = macdLineData[i].time;
        const macdValue = macdLineData[i].close;
        const signalValue = signalEMA.find(e => e.time === time)?.value || 0;
        
        result.push({
            time,
            macd: macdValue,
            signal: signalValue,
            histogram: macdValue - signalValue
        });
    }

    return result;
};

// --- Supertrend [Custom Port] ---
/**
 * Calculates Supertrend exactly matching Pine Script logic.
 * @param data OHLCV data
 * @param period ATR period
 * @param multiplier ATR multiplier
 * @param changeATR If true, use standard ATR (RMA). If false, use SMA of TR.
 */
export const calculateSupertrend = (
    data: { time: any; high: number; low: number; close: number; open?: number }[],
    period: number = 10,
    multiplier: number = 3.0,
    changeATR: boolean = true
): SupertrendDataPoint[] => {
    const p = Math.max(1, Math.floor(Number(period) || 10));
    const mult = Number.isFinite(Number(multiplier)) && Number(multiplier) > 0 ? Number(multiplier) : 3.0;
    const result: SupertrendDataPoint[] = [];
    if (!Array.isArray(data) || data.length <= p) return result;

    const hl2 = data.map(d => (d.high + d.low) / 2);
    
    // 1. Calculate True Range
    const trs: number[] = [0];
    for (let i = 1; i < data.length; i++) {
        const h = data[i].high;
        const l = data[i].low;
        const pc = data[i - 1].close;
        trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }

    // 2. Calculate ATR
    const atrs: number[] = new Array(data.length).fill(0);
    if (changeATR) {
        // Pine's atr(period) is RMA (Relative Moving Average)
        // Pine seeds with SMA of first `p` TR values (indices 0 to p-1)
        let trSum = 0;
        for (let i = 0; i < p; i++) trSum += trs[i] || 0;
        atrs[p - 1] = trSum / p;
        const alpha = 1 / p;
        for (let i = p; i < data.length; i++) {
            atrs[i] = alpha * (trs[i] || 0) + (1 - alpha) * atrs[i - 1];
        }
    } else {
        // SMA of TR
        for (let i = p; i < data.length; i++) {
            let sum = 0;
            for (let j = 0; j < p; j++) sum += trs[i - j] || 0;
            atrs[i] = sum / p;
        }
    }

    // 3. Supertrend Logic
    let prevUp = 0;
    let prevDn = 0;
    let trend = 1; // 1 for Up, -1 for Down
    let prevTrend = 1;

    for (let i = 0; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const ohlc4 = (data[i].high + data[i].low + data[i].close + (data[i].open ?? data[i].close)) / 4;
        if (i < p) {
            result.push({ 
                time: data[i].time, 
                value: 0, 
                trend: 1, 
                isBuy: false, 
                isSell: false,
                upLine: null,
                dnLine: null,
                ohlc4,
                high: data[i].high,
                low: data[i].low
            });
            continue;
        }

        const src = hl2[i];
        const atr = atrs[i];
        
        // Initial Up/Dn levels
        let up = src - multiplier * atr;
        let dn = src + multiplier * atr;
        
        const prevClose = data[i - 1].close;

        // Pine Logic:
        // up := close[1] > up1 ? max(up, up1) : up
        // dn := close[1] < dn1 ? min(dn, dn1) : dn
        up = i > period ? (prevClose > prevUp ? Math.max(up, prevUp) : up) : up;
        dn = i > period ? (prevClose < prevDn ? Math.min(dn, prevDn) : dn) : dn;

        // Trend calculation:
        // trend := trend == -1 and close > dn1 ? 1 : trend == 1 and close < up1 ? -1 : trend
        let currentTrend = prevTrend;
        if (prevTrend === -1 && data[i].close > prevDn) {
            currentTrend = 1;
        } else if (prevTrend === 1 && data[i].close < prevUp) {
            currentTrend = -1;
        }

        const isBuy = currentTrend === 1 && prevTrend === -1;
        const isSell = currentTrend === -1 && prevTrend === 1;

        result.push({
            time: data[i].time,
            value: currentTrend === 1 ? up : dn,
            trend: currentTrend as 1 | -1,
            isBuy,
            isSell,
            upLine: currentTrend === 1 ? up : null,
            dnLine: currentTrend === -1 ? dn : null,
            ohlc4,
            high: data[i].high,
            low: data[i].low
        });

        prevUp = up;
        prevDn = dn;
        prevTrend = currentTrend;
    }

    return result;
};

// --- Squeeze Breakout ---
export interface SqueezeDataPoint {
    time: string | number;
    squeezeOn: boolean;
    squeezeOff: boolean;
}

export const calculateSqueeze = (
    data: { time: any; high: number; low: number; close: number }[],
    length: number = 20,
    bbMult: number = 2.0,
    kcMult: number = 1.5
): SqueezeDataPoint[] => {
    const len = Math.max(1, Math.floor(Number(length) || 20));
    const result: SqueezeDataPoint[] = [];
    if (!Array.isArray(data) || data.length < len) return result;

    const bbData = calculateBollingerBands(data, length, bbMult);
    const smaData = calculateSMA(data, length);
    
    // Fast TR array
    const trs: number[] = [0];
    for (let i = 1; i < data.length; i++) {
        const h = data[i].high;
        const l = data[i].low;
        const pc = data[i - 1].close;
        trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }
    
    for (let i = length - 1; i < data.length; i++) {
        let sum = 0;
        for (let j = 0; j < length; j++) {
            sum += trs[i - j];
        }
        const range = sum / length;
        
        const time = data[i].time;
        const bb = bbData.find(b => b.time === time);
        const sma = smaData.find(s => s.time === time)?.value || 0;
        
        if (!bb || !sma) continue;

        const kcUpper = sma + (kcMult * range);
        const kcLower = sma - (kcMult * range);

        const squeezeOn = (bb.upper < kcUpper) && (bb.lower > kcLower);
        
        result.push({
            time,
            squeezeOn,
            squeezeOff: !squeezeOn
        });
    }

    return result;
};

// On-Balance Volume (OBV)
export const calculateOBV = (data: { time: any; close: number; volume: number }[]): IndicatorDataPoint[] => {
    const result: IndicatorDataPoint[] = [];
    if (!Array.isArray(data) || data.length === 0) return result;

    let obv = 0;
    result.push({ time: data[0].time, value: obv });

    for (let i = 1; i < data.length; i++) {
        const prevClose = data[i - 1].close;
        const currentClose = data[i].close;
        const currentVolume = data[i].volume || 0;

        if (currentClose > prevClose) {
            obv += currentVolume;
        } else if (currentClose < prevClose) {
            obv -= currentVolume;
        }
        
        result.push({ time: data[i].time, value: obv });
    }
    return result;
};

// Stochastic RSI
export const calculateStochRSI = (data: { time: any; close: number }[], rsiPeriod: number = 14, stochPeriod: number = 14, kPeriod: number = 3): { time: any; k: number }[] => {
    const rp = Math.max(1, Math.floor(Number(rsiPeriod) || 14));
    const sp = Math.max(1, Math.floor(Number(stochPeriod) || 14));
    const kp = Math.max(1, Math.floor(Number(kPeriod) || 3));
    const result: { time: any; k: number }[] = [];
    if (!Array.isArray(data)) return result;
    const rsiData = calculateRSI(data, rp);
    if (rsiData.length < sp) return result;

    const stochRSI: { time: any; stoch: number }[] = [];
    for (let i = stochPeriod - 1; i < rsiData.length; i++) {
        const window = rsiData.slice(i - stochPeriod + 1, i + 1).map(r => r.value);
        const highestRSI = Math.max(...window);
        const lowestRSI = Math.min(...window);
        
        let stoch = 0;
        if (highestRSI !== lowestRSI) {
            stoch = 100 * ((rsiData[i].value - lowestRSI) / (highestRSI - lowestRSI));
        }
        stochRSI.push({ time: rsiData[i].time, stoch });
    }

    // Smooth %K
    for (let i = kPeriod - 1; i < stochRSI.length; i++) {
        let sum = 0;
        for (let j = 0; j < kPeriod; j++) {
            sum += stochRSI[i - j].stoch;
        }
        result.push({ time: stochRSI[i].time, k: sum / kPeriod });
    }

    return result;
};

// ADX (Average Directional Index)
export const calculateADX = (data: { time: any; high: number; low: number; close: number }[], period: number = 14): { time: any; adx: number; diPlus: number; diMinus: number }[] => {
    const p = Math.max(1, Math.floor(Number(period) || 14));
    const result: { time: any; adx: number; diPlus: number; diMinus: number }[] = [];
    if (!Array.isArray(data) || data.length < p + 1) return result;

    const tr: number[] = [];
    const plusDM: number[] = [];
    const minusDM: number[] = [];

    for (let i = 1; i < data.length; i++) {
        const high = data[i].high;
        const low = data[i].low;
        const prevHigh = data[i - 1].high;
        const prevLow = data[i - 1].low;
        const prevClose = data[i - 1].close;

        // True Range
        const tr1 = high - low;
        const tr2 = Math.abs(high - prevClose);
        const tr3 = Math.abs(low - prevClose);
        tr.push(Math.max(tr1, tr2, tr3));

        // Directional Movement
        const upMove = high - prevHigh;
        const downMove = prevLow - low;

        let pDM = 0;
        let mDM = 0;

        if (upMove > downMove && upMove > 0) pDM = upMove;
        if (downMove > upMove && downMove > 0) mDM = downMove;

        plusDM.push(pDM);
        minusDM.push(mDM);
    }

    // Wilder's Smoothing
    const smooth = (arr: number[], period: number) => {
        const smoothed = [];
        let currSum = arr.slice(0, period).reduce((a, b) => a + b, 0);
        smoothed.push(currSum);

        for (let i = period; i < arr.length; i++) {
            currSum = currSum - (currSum / period) + arr[i];
            smoothed.push(currSum);
        }
        return smoothed;
    };

    const str = smooth(tr, period);
    const spDM = smooth(plusDM, period);
    const smDM = smooth(minusDM, period);

    const dx: number[] = [];
    for (let i = 0; i < str.length; i++) {
        let diPlus = 0, diMinus = 0;
        if (str[i] > 0) {
            diPlus = 100 * (spDM[i] / str[i]);
            diMinus = 100 * (smDM[i] / str[i]);
        }
        let dxVal = 0;
        if (diPlus + diMinus > 0) {
            dxVal = 100 * (Math.abs(diPlus - diMinus) / (diPlus + diMinus));
        }
        dx.push(dxVal);
    }
    
    // Simpler ADX formulation for dashboard speed matching Wilder's logic
    let currAdx = dx.slice(0, period).reduce((a, b) => a + b, 0) / period;
    
    for (let i = period - 1; i < dx.length; i++) {
        if (i > period - 1) {
            currAdx = ((currAdx * (period - 1)) + dx[i]) / period;
        }
        const dataIndex = i + 1; // offset by 1 because TR starts at index 1
        
        let diPlus = 0, diMinus = 0;
        if (str[i] > 0) {
            diPlus = 100 * (spDM[i] / str[i]);
            diMinus = 100 * (smDM[i] / str[i]);
        }
        
        result.push({
            time: data[dataIndex].time,
            adx: currAdx,
            diPlus,
            diMinus
        });
    }

    return result;
};

// Calculate Pivots (Structure)
