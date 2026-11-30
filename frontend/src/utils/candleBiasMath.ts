import type { FootprintCandleData } from '../components/features/market/FootprintRenderer';
import type { CVDDataPoint } from '../components/features/market/CVDChart';
import type { HeatmapLevel } from '../components/features/market/LiquidityHeatmapRenderer';

export interface OhlcBarLike {
    time: number | string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface CandleDominanceBar {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    buyVol: number;
    sellVol: number;
    netDelta: number;
    totalVol: number;
    buyUsd: number;
    sellUsd: number;
    netDeltaUsd: number;
    buyPct: number;
    sellPct: number;
    winner: 'buy' | 'sell' | 'flat';
}

export type NextCandleBiasSignal =
    | 'BUY'
    | 'SELL'
    | 'BUY_ABSORBED'
    | 'SELL_ABSORBED'
    | 'NEUTRAL';

export interface NextCandleFlowSummary {
    lookbackCount: number;
    sampleCount: number;
    latestTime: number;
    latestClose: number;
    latestHigh: number;
    latestLow: number;
    sumBuyVol: number;
    sumSellVol: number;
    sumBuyUsd: number;
    sumSellUsd: number;
    netDeltaUsd: number;
    buyPct: number;
    sellPct: number;
    priceChangePct: number;
    signal: NextCandleBiasSignal;
    label: string;
    confidencePct: number;
    nearbyWallNote?: string;
}

export interface CandleFlowAnalysis {
    bars: CandleDominanceBar[];
    nextForecast: NextCandleFlowSummary | null;
}

/**
 * Computes genuine aggressive Buy vs Sell dominance per candle (last N bars)
 * and synthesizes a Next-Candle Flow Bias combining cumulative Flow Sum (`ΣBuy vs ΣSell`),
 * Price Response (catching Absorption Traps), and nearby L2 Resting Liquidity Walls.
 */
export function analyzeCandleFlowDominance(params: {
    candles: OhlcBarLike[];
    cvdData: CVDDataPoint[];
    footprintData: FootprintCandleData[];
    liveLevels?: HeatmapLevel[];
    lookbackCount: number;
}): CandleFlowAnalysis {
    const { candles, cvdData, footprintData, liveLevels, lookbackCount } = params;
    const clampedN = Math.max(3, Math.min(100, Math.round(lookbackCount || 10)));

    if (!candles || candles.length === 0) {
        return { bars: [], nextForecast: null };
    }

    // Build lookup map by Unix seconds time: Footprint clusters (highest fidelity) + CVD taker flow
    const flowMap = new Map<number, { buyVol: number; sellVol: number }>();

    if (cvdData && cvdData.length > 0) {
        for (let i = 0; i < cvdData.length; i++) {
            const pt = cvdData[i];
            const t = Number(pt.time);
            if (!Number.isFinite(t) || t <= 0) continue;
            let b = Number(pt.buyVolume || 0);
            let s = Number(pt.sellVolume || 0);
            if (b <= 0 && s <= 0 && pt.delta !== undefined && Number.isFinite(pt.delta)) {
                if (pt.delta >= 0) b = pt.delta;
                else s = Math.abs(pt.delta);
            }
            if (b > 0 || s > 0) {
                flowMap.set(t, { buyVol: b, sellVol: s });
            }
        }
    }

    if (footprintData && footprintData.length > 0) {
        for (let i = 0; i < footprintData.length; i++) {
            const fp = footprintData[i];
            const t = Number(fp.time);
            if (!Number.isFinite(t) || t <= 0 || !fp.ticks || fp.ticks.length === 0) continue;
            let askSum = 0;
            let bidSum = 0;
            for (let j = 0; j < fp.ticks.length; j++) {
                askSum += Number(fp.ticks[j].askVolume || 0);
                bidSum += Number(fp.ticks[j].bidVolume || 0);
            }
            if (askSum > 0 || bidSum > 0) {
                flowMap.set(t, { buyVol: askSum, sellVol: bidSum });
            }
        }
    }

    // Extract last N candles that have valid OHLC & flow data
    const tail = candles.slice(-Math.min(candles.length, clampedN + 60));
    const dominated: CandleDominanceBar[] = [];

    for (let i = 0; i < tail.length; i++) {
        const c = tail[i];
        const t = Number(c.time);
        if (!Number.isFinite(t) || !Number.isFinite(c.high) || !Number.isFinite(c.close)) continue;
        const flow = flowMap.get(t);
        if (!flow) continue;
        const totalVol = flow.buyVol + flow.sellVol;
        if (totalVol <= 0) continue;

        const netDelta = flow.buyVol - flow.sellVol;
        const px = c.close > 0 ? c.close : c.open;
        const buyUsd = flow.buyVol * px;
        const sellUsd = flow.sellVol * px;
        const netDeltaUsd = netDelta * px;
        const buyPct = (flow.buyVol / totalVol) * 100;
        const sellPct = 100 - buyPct;

        let winner: 'buy' | 'sell' | 'flat' = 'flat';
        if (buyPct >= 52) winner = 'buy';
        else if (sellPct >= 52) winner = 'sell';

        dominated.push({
            time: t,
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            buyVol: flow.buyVol,
            sellVol: flow.sellVol,
            netDelta,
            totalVol,
            buyUsd,
            sellUsd,
            netDeltaUsd,
            buyPct,
            sellPct,
            winner,
        });
    }

    const bars = dominated.slice(-clampedN);
    if (bars.length === 0) {
        return { bars: [], nextForecast: null };
    }

    let sumBuyVol = 0;
    let sumSellVol = 0;
    let sumBuyUsd = 0;
    let sumSellUsd = 0;
    for (let i = 0; i < bars.length; i++) {
        sumBuyVol += bars[i].buyVol;
        sumSellVol += bars[i].sellVol;
        sumBuyUsd += bars[i].buyUsd;
        sumSellUsd += bars[i].sellUsd;
    }

    const totalSumVol = sumBuyVol + sumSellVol;
    if (totalSumVol <= 0) {
        return { bars, nextForecast: null };
    }

    const firstOpen = bars[0].open > 0 ? bars[0].open : bars[0].close;
    const latest = bars[bars.length - 1];
    const priceChangePct = firstOpen > 0 ? ((latest.close - firstOpen) / firstOpen) * 100 : 0;
    const buyPct = (sumBuyVol / totalSumVol) * 100;
    const sellPct = 100 - buyPct;
    const netDeltaUsd = sumBuyUsd - sumSellUsd;

    let signal: NextCandleBiasSignal = 'NEUTRAL';
    let label = 'NEUTRAL / CHOP';
    let confidencePct = Math.round(Math.max(buyPct, sellPct));

    if (buyPct >= 54) {
        if (priceChangePct >= -0.02) {
            signal = 'BUY';
            label = 'NEXT: BUY BIAS';
        } else {
            // Aggressive buyers spent heavy volume over N bars, yet price dropped -> passive Limit Sellers absorbed it!
            signal = 'BUY_ABSORBED';
            label = 'ABSORB → SELL?';
        }
    } else if (sellPct >= 54) {
        if (priceChangePct <= 0.02) {
            signal = 'SELL';
            label = 'NEXT: SELL BIAS';
        } else {
            // Aggressive sellers dumped over N bars, yet price rose -> passive Limit Buyers absorbed it!
            signal = 'SELL_ABSORBED';
            label = 'ABSORB → BUY?';
        }
    }

    // Check nearby strong L2 resting wall within 0.35% of current price as extra context
    let nearbyWallNote: string | undefined;
    if (liveLevels && liveLevels.length > 0 && latest.close > 0) {
        let bestBidVol = 0;
        let bestAskVol = 0;
        let bestBidPx = 0;
        let bestAskPx = 0;
        for (let i = 0; i < liveLevels.length; i++) {
            const lv = liveLevels[i];
            const distPct = Math.abs(lv.price - latest.close) / latest.close;
            if (distPct > 0.0035) continue;
            if (lv.type === 'bid' && lv.volume > bestBidVol) {
                bestBidVol = lv.volume;
                bestBidPx = lv.price;
            } else if (lv.type === 'ask' && lv.volume > bestAskVol) {
                bestAskVol = lv.volume;
                bestAskPx = lv.price;
            }
        }
        if ((signal === 'BUY' || signal === 'SELL_ABSORBED') && bestAskVol > bestBidVol * 1.4 && bestAskPx > 0) {
            nearbyWallNote = `Ask Wall @ ${bestAskPx.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
        } else if ((signal === 'SELL' || signal === 'BUY_ABSORBED') && bestBidVol > bestAskVol * 1.4 && bestBidPx > 0) {
            nearbyWallNote = `Bid Wall @ ${bestBidPx.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
        }
    }

    return {
        bars,
        nextForecast: {
            lookbackCount: clampedN,
            sampleCount: bars.length,
            latestTime: latest.time,
            latestClose: latest.close,
            latestHigh: latest.high,
            latestLow: latest.low,
            sumBuyVol,
            sumSellVol,
            sumBuyUsd,
            sumSellUsd,
            netDeltaUsd,
            buyPct,
            sellPct,
            priceChangePct,
            signal,
            label,
            confidencePct,
            nearbyWallNote,
        },
    };
}
