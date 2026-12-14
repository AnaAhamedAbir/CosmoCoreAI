export interface SessionData {
    time: number;
    isSession: boolean;
    high: number;
    low: number;
    avg: number;
    vwap: number;
    linReg: { y1: number; y2: number; stdev: number; r2: number } | null;
    startIdx: number;
}

/**
 * Checks if a time falls within a session string (e.g. "1300-2200")
 * @param timestamp Unix timestamp (can be seconds or ms)
 * @param sessionStr Session string in "HHMM-HHMM" format
 * @param timezoneOffset Minutes offset from UTC (e.g. +330 for IST)
 */
export const isTimeInSession = (timestamp: number, sessionStr: string, timezoneOffset: number = 0): boolean => {
    // Normalize to ms
    const ms = timestamp < 10000000000 ? timestamp * 1000 : timestamp;
    const date = new Date(ms + timezoneOffset * 60 * 1000);
    const hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const timeNum = hours * 100 + minutes;

    const [start, end] = sessionStr.split('-').map(s => parseInt(s));
    
    if (start < end) {
        return timeNum >= start && timeNum < end;
    } else {
        // Overnights (e.g. "2200-0500")
        return timeNum >= start || timeNum < end;
    }
};

/**
 * Calculates Sessions metrics (Min/Max, Mean, VWAP, LinReg) per bar
 */
export const calculateSessions = (
    data: { time: any; open: number; high: number; low: number; close: number; volume: number }[],
    sessionStr: string,
    timezoneOffset: number = 0
): SessionData[] => {
    const result: SessionData[] = [];
    if (!Array.isArray(data) || data.length === 0 || !sessionStr) return result;
    
    let currentHigh = -Infinity;
    let currentLow = Infinity;
    let sumClose = 0;
    let count = 0;
    let sumPV = 0;
    let sumV = 0;
    
    // For LinReg
    let sumX = 0;
    let sumXX = 0;
    let sumYX = 0;
    let sumY = 0;
    let sumY2 = 0;
    let cwma = 0;

    let inSession = false;
    let sessionStartIdx = -1;

    for (let i = 0; i < data.length; i++) {
        const bar = data[i];
        if (!bar || bar.time === undefined) continue;
        const timeMs = (typeof bar.time === 'number' && bar.time < 10000000000) ? bar.time * 1000 : bar.time;
        const nowInSession = isTimeInSession(timeMs, sessionStr, timezoneOffset);
        
        // Reset on session start
        if (nowInSession && !inSession) {
            currentHigh = bar.high;
            currentLow = bar.low;
            sumClose = bar.close;
            count = 1;
            sumPV = bar.close * bar.volume;
            sumV = bar.volume;
            sessionStartIdx = i;
            
            // LinReg reset
            sumX = 1;
            sumXX = 1;
            sumYX = bar.close;
            sumY = bar.close;
            sumY2 = bar.close * bar.close;
            cwma = bar.close;
            
        } else if (nowInSession && inSession) {
            currentHigh = Math.max(currentHigh, bar.high);
            currentLow = Math.min(currentLow, bar.low);
            sumClose += bar.close;
            count += 1;
            sumPV += bar.close * bar.volume;
            sumV += bar.volume;
            
            // LinReg update
            sumX += count;
            sumXX += count * count;
            sumYX += bar.close * count;
            sumY += bar.close;
            sumY2 += bar.close * bar.close;
            cwma += bar.close * count;
        }

        inSession = nowInSession;
        
        let linReg = null;
        if (nowInSession && count >= 2) {
            const denominator = (count * sumXX - sumX * sumX);
            const slope = denominator === 0 ? 0 : (count * sumYX - sumX * sumY) / denominator;
            const average = sumY / count;
            // Intercept at bar 1 of session (from Pine: 4*sma - 3*wma)
            
            const wma = cwma / (count * (count + 1) / 2);
            const sma = average;
            
            const cov = (wma - sma) * (count + 1) / 2;
            const variance = (sumY2 / count) - (sma * sma);
            const stdev = Math.sqrt(Math.max(0, variance));
            
            // Pearson R logic from Pine
            const r = stdev === 0 ? 0 : cov / (stdev * (Math.sqrt(count * count - 1) / (2 * Math.sqrt(3))));
            
            linReg = {
                y1: 4 * sma - 3 * wma, // Start price of LR line
                y2: 3 * wma - 2 * sma, // End price of LR line (at current bar)
                stdev,
                r2: r // This is R in Pine calculation but often used as trend strength
            };
        }

        result.push({
            time: bar.time,
            isSession: nowInSession,
            high: nowInSession ? currentHigh : 0,
            low: nowInSession ? currentLow : 0,
            avg: nowInSession ? sumClose / count : 0,
            vwap: (nowInSession && sumV > 0) ? sumPV / sumV : 0,
            linReg,
            startIdx: sessionStartIdx
        });
    }

    return result;
};

// --- MACD ---
