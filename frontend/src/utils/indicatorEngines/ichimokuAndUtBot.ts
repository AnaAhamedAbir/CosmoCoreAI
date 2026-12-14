export interface IchimokuDataPoint {
    time: string | number;
    tenkan: number | null;
    kijun: number | null;
    senkouA: number | null;
    senkouB: number | null;
    chikou: number | null;
}

export const calculateIchimoku = (
    data: { time: any; high: number; low: number; close: number }[],
    tenkanPeriod: number = 9,
    kijunPeriod: number = 26,
    senkouBPeriod: number = 52,
    displacement: number = 26
): IchimokuDataPoint[] => {
    const tp = Math.max(1, Math.floor(Number(tenkanPeriod) || 9));
    const kp = Math.max(1, Math.floor(Number(kijunPeriod) || 26));
    const sbp = Math.max(1, Math.floor(Number(senkouBPeriod) || 52));
    const disp = Math.max(1, Math.floor(Number(displacement) || 26));

    const result: IchimokuDataPoint[] = [];
    if (!Array.isArray(data) || data.length < Math.min(tp, kp, sbp)) return result;

    const getExtremesRange = (arr: { high: number; low: number }[], start: number, end: number): number | null => {
        let h = -Infinity;
        let l = Infinity;
        let hasValid = false;
        for (let k = start; k <= end; k++) {
            const p = arr[k];
            if (!p) continue;
            const hi = Number(p.high);
            const lo = Number(p.low);
            if (Number.isFinite(hi) && hi > h) {
                h = hi;
                hasValid = true;
            }
            if (Number.isFinite(lo) && lo < l) {
                l = lo;
                hasValid = true;
            }
        }
        if (!hasValid || !Number.isFinite(h) || !Number.isFinite(l)) return null;
        return (h + l) / 2;
    };

    for (let i = 0; i < data.length; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const tenkan = i >= tp - 1 ? getExtremesRange(data, i - tp + 1, i) : null;
        const kijun = i >= kp - 1 ? getExtremesRange(data, i - kp + 1, i) : null;
        const senkouB = i >= sbp - 1 ? getExtremesRange(data, i - sbp + 1, i) : null;

        let senkouA: number | null = null;
        if (tenkan !== null && kijun !== null) {
            senkouA = (tenkan + kijun) / 2;
        }

        let chikou: number | null = null;
        if (i + disp < data.length && data[i + disp]) {
            const futureClose = Number(data[i + disp].close);
            if (Number.isFinite(futureClose)) {
                chikou = futureClose;
            }
        }

        result.push({
            time: data[i].time,
            tenkan,
            kijun,
            senkouA,
            senkouB,
            chikou
        });
    }

    return result;
};


// --- UT Bot Alerts ---
export interface UTBotDataPoint {
    time: string | number;
    trailingStop: number;
    direction: 1 | -1 | 0;
    isBuy: boolean;
    isSell: boolean;
    color: 'green' | 'red' | 'blue';
}

/**
 * Calculates UT Bot Alerts matching Pine Script logic, with clean ATR warmup
 * (no zero-ATR distortion before `atrPeriod`) and NaN guards.
 * Uses RMA (Rolling Moving Average) for ATR to match TradingView's `atr()`.
 */
export const calculateUTBotAlerts = (
    data: { time: any; open: number; high: number; low: number; close: number }[],
    a: number = 1,
    c: number = 10,
    h: boolean = false
): UTBotDataPoint[] => {
    const result: UTBotDataPoint[] = [];
    const sens = Number.isFinite(Number(a)) && Number(a) > 0 ? Number(a) : 1;
    const atrPeriod = Math.max(1, Math.floor(Number(c) || 10));
    if (!Array.isArray(data) || data.length <= atrPeriod) return result;

    // Validate & sanitize OHLC values so a single malformed bar never poisons ATR with NaN
    const n = data.length;
    const opens = new Array<number>(n);
    const highs = new Array<number>(n);
    const lows = new Array<number>(n);
    const closes = new Array<number>(n);

    let lastValidClose = Number.isFinite(data[0]?.close) ? data[0].close : 0;
    for (let i = 0; i < n; i++) {
        const bar = data[i];
        const closeVal = bar && Number.isFinite(bar.close) ? bar.close : lastValidClose;
        const openVal = bar && Number.isFinite(bar.open) ? bar.open : closeVal;
        const highVal = bar && Number.isFinite(bar.high) ? bar.high : Math.max(openVal, closeVal);
        const lowVal = bar && Number.isFinite(bar.low) ? bar.low : Math.min(openVal, closeVal);
        opens[i] = openVal;
        highs[i] = highVal;
        lows[i] = lowVal;
        closes[i] = closeVal;
        lastValidClose = closeVal;
    }

    // Calculate True Range and RMA (TradingView ATR)
    const trs = new Array<number>(n);
    trs[0] = Math.max(0, highs[0] - lows[0]);
    for (let i = 1; i < n; i++) {
        const pc = closes[i - 1];
        trs[i] = Math.max(highs[i] - lows[i], Math.abs(highs[i] - pc), Math.abs(lows[i] - pc));
    }

    const atrs = new Array<number>(n).fill(0);
    let trSum = 0;
    for (let i = 1; i <= atrPeriod; i++) {
        trSum += trs[i];
    }
    atrs[atrPeriod] = trSum / atrPeriod;

    const alpha = 1 / atrPeriod;
    for (let i = atrPeriod + 1; i < n; i++) {
        atrs[i] = alpha * trs[i] + (1 - alpha) * atrs[i - 1];
    }

    // Source series: Heikin Ashi close = (O + H + L + C) / 4, or standard close
    const srcSeries = new Array<number>(n);
    for (let i = 0; i < n; i++) {
        srcSeries[i] = h ? (opens[i] + highs[i] + lows[i] + closes[i]) / 4 : closes[i];
    }

    // Seed trailing stop cleanly once ATR is warmed up at `atrPeriod` (avoid nLoss=0 warmup zigzags)
    const initLoss = sens * atrs[atrPeriod];
    let xATRTrailingStop = srcSeries[atrPeriod] - initLoss;
    let pos: 1 | -1 | 0 = 1;

    if (data[atrPeriod] && data[atrPeriod].time !== undefined) {
        const seedSrc = srcSeries[atrPeriod];
        const barbuy = seedSrc > xATRTrailingStop;
        const barsell = seedSrc < xATRTrailingStop;
        result.push({
            time: data[atrPeriod].time,
            trailingStop: xATRTrailingStop,
            direction: pos,
            isBuy: false,
            isSell: false,
            color: barbuy ? 'green' : barsell ? 'red' : 'blue'
        });
    }

    for (let i = atrPeriod + 1; i < n; i++) {
        if (!data[i] || data[i].time === undefined) continue;
        const src = srcSeries[i];
        const src1 = srcSeries[i - 1];
        const nLoss = sens * atrs[i];

        let newXATRTrailingStop = xATRTrailingStop;

        if (src > xATRTrailingStop && src1 > xATRTrailingStop) {
            newXATRTrailingStop = Math.max(xATRTrailingStop, src - nLoss);
        } else if (src < xATRTrailingStop && src1 < xATRTrailingStop) {
            newXATRTrailingStop = Math.min(xATRTrailingStop, src + nLoss);
        } else if (src > xATRTrailingStop) {
            newXATRTrailingStop = src - nLoss;
        } else {
            newXATRTrailingStop = src + nLoss;
        }

        let newPos: 1 | -1 | 0 = pos;
        if (src1 < xATRTrailingStop && src > xATRTrailingStop) {
            newPos = 1;
        } else if (src1 > xATRTrailingStop && src < xATRTrailingStop) {
            newPos = -1;
        } else if (src > newXATRTrailingStop) {
            newPos = 1;
        } else if (src < newXATRTrailingStop) {
            newPos = -1;
        }

        const above = src > newXATRTrailingStop && src1 <= xATRTrailingStop;
        const below = src < newXATRTrailingStop && src1 >= xATRTrailingStop;

        const buy = src > newXATRTrailingStop && above;
        const sell = src < newXATRTrailingStop && below;
        const barbuy = src > newXATRTrailingStop;
        const barsell = src < newXATRTrailingStop;

        result.push({
            time: data[i].time,
            trailingStop: newXATRTrailingStop,
            direction: newPos,
            isBuy: buy,
            isSell: sell,
            color: barbuy ? 'green' : barsell ? 'red' : 'blue'
        });

        xATRTrailingStop = newXATRTrailingStop;
        pos = newPos;
    }

    return result;
};
// --- Session Indicators ---

