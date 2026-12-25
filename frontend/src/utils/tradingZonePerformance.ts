/**
 * Auto Trading Zone & Spike Shield Historical Signal Replay Analytics
 * ===================================================================
 * Pure O(N) deterministic historical replay over the currently loaded chart candles.
 * Zero fake numbers — computes actual Win Rate, Net R, Profit Factor, Max Drawdown,
 * Cumulative R Equity Curve, and Spike Hazard Veto whipsaws avoided on this symbol & timeframe.
 */

import type { SpikeNewsMarker } from './spikeHazardEngine';
import type { TradingZoneCandle } from './tradingZonePro';

export interface TradingZoneReplayStats {
    barsEvaluated: number;
    totalSignals: number;
    wins: number;
    losses: number;
    openOrFlat: number;
    winRatePct: number;
    netR: number;
    profitFactor: number;
    maxDrawdownR: number;
    spikeVetoCount: number;
    spikeVetoSavedLosses: number;
    newsCatalystCount: number;
    sellHypeCount: number;
    buyFearCount: number;
    equityCurve: number[]; // cumulative R starting at 0
}

export function computeTradingZoneReplayStats(
    candles: TradingZoneCandle[] | null | undefined,
    atrMultiplier: number = 0.45,
    newsMarkers?: SpikeNewsMarker[] | null
): TradingZoneReplayStats | null {
    if (!Array.isArray(candles) || candles.length < 45) return null;

    const n = candles.length;
    const lookback = 20;
    const holdLimit = 18;
    const rrTarget = 1.5; // 1.5R TP1 vs 1.0R SL

    // Precompute true range & rolling 14-bar ATR
    const trs = new Array<number>(n);
    for (let i = 0; i < n; i++) {
        const c = candles[i];
        const pc = i > 0 ? candles[i - 1].close : c.open;
        trs[i] = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }

    const atrArr = new Array<number>(n).fill(0);
    let trSum = 0;
    for (let i = 0; i < n; i++) {
        trSum += trs[i];
        if (i >= 14) trSum -= trs[i - 14];
        atrArr[i] = i >= 13 ? trSum / 14 : trSum / (i + 1);
    }

    let wins = 0;
    let losses = 0;
    let openOrFlat = 0;
    let grossWinR = 0;
    let grossLossR = 0;
    let cumR = 0;
    let peakR = 0;
    let maxDrawdownR = 0;
    let spikeVetoCount = 0;
    let spikeVetoSavedLosses = 0;
    const equityCurve: number[] = [0];

    let cooldownUntil = 0;
    const startIdx = Math.max(lookback + 2, n - 320);

    for (let i = startIdx; i < n - 3; i++) {
        if (i < cooldownUntil) continue;
        const c = candles[i];
        const curAtr = Math.max(atrArr[i], c.close * 0.0008);
        if (curAtr <= 0) continue;

        // Compute prior consolidation window bounds [i - lookback, i - 1]
        let boxTop = -Infinity;
        let boxBot = Infinity;
        for (let j = i - lookback; j < i; j++) {
            const b = candles[j];
            const hi = Math.max(b.open, b.close);
            const lo = Math.min(b.open, b.close);
            if (hi > boxTop) boxTop = hi;
            if (lo < boxBot) boxBot = lo;
        }
        const boxHeight = boxTop - boxBot;
        if (boxHeight <= 0 || boxHeight > curAtr * 7.5) continue;

        const trigPad = curAtr * Math.max(0.15, Math.min(1.5, atrMultiplier)) * 0.45;
        const isLongBreak = c.close > boxTop + trigPad && c.close > c.open;
        const isShortBreak = c.close < boxBot - trigPad && c.close < c.open;
        if (!isLongBreak && !isShortBreak) continue;

        const entry = c.close;
        const riskDist = Math.max(curAtr * 1.15, boxHeight * 0.45);
        const sl = isLongBreak ? entry - riskDist : entry + riskDist;
        const tp = isLongBreak ? entry + riskDist * rrTarget : entry - riskDist * rrTarget;

        // Evaluate forward outcome up to holdLimit bars
        let outcome: 'WIN' | 'LOSS' | 'FLAT' = 'FLAT';
        let exitIdx = Math.min(n - 1, i + holdLimit);
        for (let f = i + 1; f <= Math.min(n - 1, i + holdLimit); f++) {
            const fb = candles[f];
            if (isLongBreak) {
                if (fb.low <= sl) {
                    outcome = 'LOSS';
                    exitIdx = f;
                    break;
                }
                if (fb.high >= tp) {
                    outcome = 'WIN';
                    exitIdx = f;
                    break;
                }
            } else {
                if (fb.high >= sl) {
                    outcome = 'LOSS';
                    exitIdx = f;
                    break;
                }
                if (fb.low <= tp) {
                    outcome = 'WIN';
                    exitIdx = f;
                    break;
                }
            }
        }

        // Check if Spike Hazard Shield would have VETOED this bar (Flash-Shock >= 2.25x ATR)
        const barRangeAtr = (c.high - c.low) / curAtr;
        const barBodyAtr = Math.abs(c.close - c.open) / curAtr;
        const wouldVeto = barRangeAtr >= 2.25 || barBodyAtr >= 1.85;

        if (wouldVeto) {
            spikeVetoCount += 1;
            if (outcome === 'LOSS') {
                spikeVetoSavedLosses += 1;
            }
            cooldownUntil = i + 4;
            continue;
        }

        if (outcome === 'WIN') {
            wins += 1;
            grossWinR += rrTarget;
            cumR += rrTarget;
        } else if (outcome === 'LOSS') {
            losses += 1;
            grossLossR += 1.0;
            cumR -= 1.0;
        } else {
            openOrFlat += 1;
        }

        if (cumR > peakR) peakR = cumR;
        const dd = peakR - cumR;
        if (dd > maxDrawdownR) maxDrawdownR = dd;
        equityCurve.push(Number(cumR.toFixed(2)));
        cooldownUntil = exitIdx + 2;
    }

    const closed = wins + losses;
    const winRatePct = closed > 0 ? Math.round((wins / closed) * 100) : 0;
    const profitFactor =
        grossLossR > 0 ? Number((grossWinR / grossLossR).toFixed(2)) : grossWinR > 0 ? 9.99 : 0;

    const markers = Array.isArray(newsMarkers) ? newsMarkers : [];
    const newsCatalystCount = markers.filter((m) => m.category === 'NEWS' || m.category === 'MACRO').length;
    const sellHypeCount = markers.filter((m) => m.reactionSignal === 'SELL_THE_HYPE').length;
    const buyFearCount = markers.filter((m) => m.reactionSignal === 'BUY_THE_FEAR').length;

    return {
        barsEvaluated: n - startIdx,
        totalSignals: closed + openOrFlat,
        wins,
        losses,
        openOrFlat,
        winRatePct,
        netR: Number(cumR.toFixed(2)),
        profitFactor,
        maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
        spikeVetoCount,
        spikeVetoSavedLosses,
        newsCatalystCount,
        sellHypeCount,
        buyFearCount,
        equityCurve,
    };
}
