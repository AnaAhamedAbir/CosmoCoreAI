/**
 * Modular Opportunistic Order-Flow, Liquidation Pool & Live Force Fusion for Trading Zone Pro
 * ===========================================================================================
 * Strictly isolated pure post-processor:
 * - Zero network requests, zero side effects, zero coupling to Smart S&R or Adaptive Trend Finder.
 * - Consumes already-loaded CVD (`useOrderFlowData`), Liquidation Pools (`useGodModeData`), and
 *   Real-Time Limit+Aggressive Flow Force (`useLiveOrderFlowForce`) ONLY when explicitly enabled
 *   and available in memory; gracefully becomes a no-op on Spot / Forex / Eco mode.
 */

import type { CVDDataPoint, CVDMeta } from '@/components/features/market/CVDChart';
import type { GodModeState } from '@/hooks/useGodModeData';
import type { FootprintBreakoutVerdict, FootprintBreakoutVerdictKind } from './footprintBreakoutEngine';
import type { LiveOrderFlowForceSnapshot } from './liveOrderFlowForce';
import type { StopLossClusterMap } from './stopLossClusterModel';
import type { TradingZoneResult } from './tradingZonePro';

export type CvdFlowStatus =
    | 'ORGANIC_BULL'
    | 'ORGANIC_BEAR'
    | 'BEAR_DIVERGENCE'
    | 'BULL_DIVERGENCE'
    | 'NEUTRAL'
    | 'OFFLINE';

export type LiqClusterFlag =
    | 'SHORT_LIQ_MAGNET'
    | 'LONG_LIQ_MAGNET'
    | 'LIQ_SWEEP_TRAP_RISK'
    | 'BALANCED'
    | 'OFFLINE';

export interface OrderFlowFusionSummary {
    active: boolean;
    cvdActive: boolean;
    isTrueDelta: boolean;
    cvdStatus: CvdFlowStatus;
    cvdLabel: string;
    liqActive: boolean;
    liqFlag: LiqClusterFlag;
    liqLabel: string;
    aboveLiqUsd: number;
    belowLiqUsd: number;
    scoreAdjustment: number;
    liveForceActive?: boolean;
    liveForceFlag?: string;
    liveForceLabel?: string;
    liveForceScoreAdj?: number;
    liveForceSnapshot?: LiveOrderFlowForceSnapshot | null;
    psychologyLabel?: string;
    preBreakoutLabel?: string;
    breakoutUpProb?: number;
    slClustersActive?: boolean;
    slMagnetDirection?: 'ABOVE' | 'BELOW' | 'BALANCED';
    slMagnetLabel?: string;
    slScoreAdj?: number;
    latestSlSweepLabel?: string | null;
    fpActive?: boolean;
    fpVerdict?: FootprintBreakoutVerdictKind;
    fpLabel?: string;
    fpShortCanvasLabel?: string;
    fpScoreAdj?: number;
    fpVetoBreakout?: boolean;
    fpVetoBreakdown?: boolean;
    fpRetestAnchor?: number | null;
    fpVerdictDetail?: FootprintBreakoutVerdict | null;
}

export type TradingZoneOrderFlowFusionMeta = OrderFlowFusionSummary;

export interface TradingZoneOrderFlowInputs {
    cvdData?: CVDDataPoint[] | null;
    cvdMeta?: CVDMeta | null;
    godModeData?: GodModeState | null;
    enableCvd?: boolean;
    enableLiq?: boolean;
    enableLiveForce?: boolean;
    liveForce?: LiveOrderFlowForceSnapshot | null;
    enableSlClusters?: boolean;
    slClusterMap?: StopLossClusterMap | null;
    enableFootprintConfirm?: boolean;
    footprintVerdict?: FootprintBreakoutVerdict | null;
    candles?: Array<{ time: number; close: number }> | null;
    timeframe?: string;
}

const MIN_LIQ_POOL_USD = 25_000;
const LTF_GODMODE_TIMEFRAMES = new Set(['1m', '3m', '5m']);

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const normSec = (t: number): number => (t > 10_000_000_000 ? Math.floor(t / 1000) : Math.floor(t));

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
};

function isGodModePriceConsistent(gm: GodModeState | null, basePrice: number): boolean {
    if (!gm) return false;
    const gmPx = Number(gm.current_price);
    if (!Number.isFinite(gmPx) || gmPx <= 0 || !Number.isFinite(basePrice) || basePrice <= 0) {
        return true;
    }
    return Math.abs(gmPx - basePrice) / basePrice <= 0.05;
}

function isCvdSeriesFresh(
    cvdSeries: CVDDataPoint[],
    base: TradingZoneResult,
    candles: Array<{ time: number; close: number }> | null | undefined
): boolean {
    if (cvdSeries.length === 0) return false;
    const lastCvdTimeRaw = Number(cvdSeries[cvdSeries.length - 1]?.time);
    const refTimeRaw = Number(base.evaluatedBarTime ?? base.activeZone.endTime);
    if (!Number.isFinite(lastCvdTimeRaw) || !Number.isFinite(refTimeRaw)) return true;

    const lastCvdTime = normSec(lastCvdTimeRaw);
    const refTime = normSec(refTimeRaw);

    let barStepSec = 60;
    if (Array.isArray(candles) && candles.length >= 2) {
        const t1 = normSec(Number(candles[candles.length - 1]?.time));
        const t0 = normSec(Number(candles[candles.length - 2]?.time));
        if (Number.isFinite(t1) && Number.isFinite(t0) && t1 > t0) {
            barStepSec = Math.max(60, t1 - t0);
        }
    }
    return Math.abs(refTime - lastCvdTime) <= barStepSec * 5;
}

function computeWindowPriceMoveAtr(
    recentCvd: CVDDataPoint[],
    candles: Array<{ time: number; close: number }> | null | undefined,
    atr: number
): number {
    if (!Number.isFinite(atr) || atr <= 0 || recentCvd.length < 2) return 0;

    // Prefer chart candles aligned to the same window size when provided
    if (Array.isArray(candles) && candles.length >= recentCvd.length) {
        const slice = candles.slice(-recentCvd.length);
        const startClose = Number(slice[0]?.close);
        const endClose = Number(slice[slice.length - 1]?.close);
        if (Number.isFinite(startClose) && Number.isFinite(endClose) && startClose > 0 && endClose > 0) {
            return (endClose - startClose) / atr;
        }
    }

    // Fallback to close prices embedded in CVDDataPoint
    const firstClose = Number(recentCvd[0]?.close);
    const lastClose = Number(recentCvd[recentCvd.length - 1]?.close);
    if (Number.isFinite(firstClose) && Number.isFinite(lastClose) && firstClose > 0 && lastClose > 0) {
        return (lastClose - firstClose) / atr;
    }

    return 0;
}

export function applyTradingZoneOrderFlowFusion(
    base: TradingZoneResult | null,
    inputs: TradingZoneOrderFlowInputs
): TradingZoneResult | null {
    if (!base) return null;

    const cvdAllowed = inputs.enableCvd !== false;
    const liqAllowed = inputs.enableLiq !== false;
    const liveForceAllowed = inputs.enableLiveForce !== false;
    const slAllowed = inputs.enableSlClusters !== false;
    const fpAllowed = inputs.enableFootprintConfirm !== false;
    if (!cvdAllowed && !liqAllowed && !liveForceAllowed && !slAllowed && !fpAllowed) return base;

    const cvdSeries = Array.isArray(inputs.cvdData) ? inputs.cvdData : [];
    const cvdMeta = inputs.cvdMeta || null;
    const rawGm = inputs.godModeData || null;
    const gm = isGodModePriceConsistent(rawGm, base.currentPrice) ? rawGm : null;
    const liveForce = inputs.liveForce || null;
    const slClusterMap = inputs.slClusterMap || null;
    const footprintVerdict = inputs.footprintVerdict || null;

    const isBullBreak =
        base.state === 'BREAKOUT_CONFIRMED' ||
        base.state === 'TESTING_UPPER' ||
        base.state === 'FAKEOUT_BEAR_TRAP';
    const isBearBreak =
        base.state === 'BREAKDOWN_CONFIRMED' ||
        base.state === 'TESTING_LOWER' ||
        base.state === 'FAKEOUT_BULL_TRAP';

    let cvdActive = false;
    let isTrueDelta = Boolean(cvdMeta?.isTrueDelta);
    let cvdStatus: CvdFlowStatus = 'OFFLINE';
    let cvdLabel = '';
    let cvdScoreAdj = 0;
    let cvdBiasAdj = 0;

    // 1. Opportunistic CVD Flow Confirmation / Live Divergence (strictly gated by enableCvd)
    if (cvdAllowed) {
        if (cvdSeries.length >= 6 && isCvdSeriesFresh(cvdSeries, base, inputs.candles)) {
            const win = Math.min(8, cvdSeries.length);
            const recent = cvdSeries.slice(-win);
            const firstVal = Number(recent[0]?.value);
            const lastVal = Number(recent[recent.length - 1]?.value);

            if (Number.isFinite(firstVal) && Number.isFinite(lastVal)) {
                cvdActive = true;
                const cvdSlope = lastVal - firstVal;

                // Normalize multi-bar net CVD slope by sum of absolute bar-to-bar steps -> directional ratio in [-1, +1].
                // Uses consecutive `value` diffs first so missing/zero optional `delta` never falls back to raw unscaled units.
                let sumAbsStep = 0;
                for (let i = 1; i < recent.length; i++) {
                    const prevV = Number(recent[i - 1]?.value);
                    const currV = Number(recent[i]?.value);
                    const valDiff = Number.isFinite(prevV) && Number.isFinite(currV) ? Math.abs(currV - prevV) : NaN;
                    const rawDelta = Math.abs(Number(recent[i]?.delta ?? NaN));
                    const absStep =
                        Number.isFinite(valDiff) && valDiff > 0
                            ? valDiff
                            : Number.isFinite(rawDelta) && rawDelta > 0
                                ? rawDelta
                                : 0;
                    sumAbsStep += absStep;
                }

                const normSlope = sumAbsStep > 1e-12 ? clamp(cvdSlope / sumAbsStep, -1, 1) : 0;
                const priceMoveAtr = computeWindowPriceMoveAtr(recent, inputs.candles, base.atr);

                // Compute live divergence directly from recent price action + live CVD slope (never stale cvdMeta.divergence)
                const liveBearDiv =
                    (isBullBreak && normSlope <= -0.30) ||
                    (priceMoveAtr >= 0.40 && normSlope <= -0.32);
                const liveBullDiv =
                    (isBearBreak && normSlope >= 0.30) ||
                    (priceMoveAtr <= -0.40 && normSlope >= 0.32);

                if (liveBearDiv) {
                    cvdStatus = 'BEAR_DIVERGENCE';
                    cvdLabel = 'CVD BEAR DIV ⚠';
                    // Bearish CVD divergence weakens bullish breakouts, confirms bearish breakdowns / bull traps
                    cvdScoreAdj = isBearBreak ? 5 : isBullBreak ? -10 : -5;
                    cvdBiasAdj = -7;
                } else if (liveBullDiv) {
                    cvdStatus = 'BULL_DIVERGENCE';
                    cvdLabel = 'CVD BULL DIV ⚠';
                    // Bullish CVD divergence weakens bearish breakdowns, confirms bullish breakouts / bear traps
                    cvdScoreAdj = isBullBreak ? 5 : isBearBreak ? -10 : -5;
                    cvdBiasAdj = 7;
                } else if (normSlope >= 0.35) {
                    cvdStatus = 'ORGANIC_BULL';
                    cvdLabel = isTrueDelta ? 'TRUE CVD +Δ ✓' : 'CVD +Δ ✓';
                    // Never reward opposing bearish states with positive confirmation score
                    cvdScoreAdj = isBullBreak ? 8 : isBearBreak ? -5 : 3;
                    cvdBiasAdj = 6;
                } else if (normSlope <= -0.35) {
                    cvdStatus = 'ORGANIC_BEAR';
                    cvdLabel = isTrueDelta ? 'TRUE CVD -Δ ✓' : 'CVD -Δ ✓';
                    // Never reward opposing bullish states with positive confirmation score
                    cvdScoreAdj = isBearBreak ? 8 : isBullBreak ? -5 : 3;
                    cvdBiasAdj = -6;
                } else {
                    cvdStatus = 'NEUTRAL';
                    cvdLabel = isTrueDelta ? 'TRUE CVD FLAT' : 'CVD FLAT';
                }
            }
        } else if (gm?.candle_orderflow) {
            // Restrict 1m GodMode candle_orderflow fallback to LTF (1m/3m/5m) and non-EARLY bar phase
            const tf = String(inputs.timeframe || '').toLowerCase();
            const isLtf = LTF_GODMODE_TIMEFRAMES.has(tf);
            const cof = gm.candle_orderflow;
            if (isLtf && cof.phase !== 'EARLY') {
                cvdActive = true;
                isTrueDelta = true;
                if (cof.divergence === 'BEAR_DIV') {
                    cvdStatus = 'BEAR_DIVERGENCE';
                    cvdLabel = 'OF BEAR DIV ⚠';
                    cvdScoreAdj = isBearBreak ? 4 : isBullBreak ? -8 : -4;
                    cvdBiasAdj = -5;
                } else if (cof.divergence === 'BULL_DIV') {
                    cvdStatus = 'BULL_DIVERGENCE';
                    cvdLabel = 'OF BULL DIV ⚠';
                    cvdScoreAdj = isBullBreak ? 4 : isBearBreak ? -8 : -4;
                    cvdBiasAdj = 5;
                } else if (cof.close_bias === 'BULLISH') {
                    cvdStatus = 'ORGANIC_BULL';
                    cvdLabel = 'OF +Δ ✓';
                    cvdScoreAdj = isBullBreak ? 5 : isBearBreak ? -4 : 2;
                    cvdBiasAdj = 4;
                } else if (cof.close_bias === 'BEARISH') {
                    cvdStatus = 'ORGANIC_BEAR';
                    cvdLabel = 'OF -Δ ✓';
                    cvdScoreAdj = isBearBreak ? 5 : isBullBreak ? -4 : 2;
                    cvdBiasAdj = -4;
                } else {
                    cvdStatus = 'NEUTRAL';
                    cvdLabel = 'OF NEUTRAL';
                }
            }
        }
    }

    // 2. Opportunistic Liquidation Pool Magnet / Sweep Trap Risk (strictly gated by enableLiq)
    let liqActive = false;
    let liqFlag: LiqClusterFlag = 'OFFLINE';
    let liqLabel = '';
    let aboveLiqUsd = 0;
    let belowLiqUsd = 0;
    let liqScoreAdj = 0;
    let liqBiasAdj = 0;

    if (liqAllowed && gm) {
        const pools = Array.isArray(gm.liquidation_pools) ? gm.liquidation_pools : [];
        const summary = gm.liquidation_pool_summary || null;

        if (pools.length > 0 || summary) {
            const upperLimit = Math.max(base.breakoutZone.top, base.breakoutTargets.tp1);
            const lowerLimit = Math.min(base.breakdownZone.bottom, base.breakdownTargets.tp1);

            for (const p of pools) {
                if (!p || p.is_sweeping) continue;
                const px = Number(p.price);
                const rawUsd = Number(p.estimated_usd);
                const depletedUsd = Number(p.depleted_usd || 0);
                const remainingUsd = Number.isFinite(rawUsd)
                    ? rawUsd - (Number.isFinite(depletedUsd) && depletedUsd > 0 ? depletedUsd : 0)
                    : 0;
                if (!Number.isFinite(px) || !Number.isFinite(remainingUsd) || remainingUsd <= 0) continue;

                if (p.side === 'SHORT_LIQ' && px >= base.activeZone.upperBandBottom && px <= upperLimit) {
                    aboveLiqUsd += remainingUsd;
                } else if (p.side === 'LONG_LIQ' && px <= base.activeZone.lowerBandTop && px >= lowerLimit) {
                    belowLiqUsd += remainingUsd;
                }
            }

            if (aboveLiqUsd === 0 && summary?.nearest_short_pool) {
                const sp = summary.nearest_short_pool;
                const spPx = Number(sp.price);
                const spUsd = Number(sp.estimated_usd);
                if (
                    Number.isFinite(spPx) &&
                    Number.isFinite(spUsd) &&
                    spUsd > 0 &&
                    spPx >= base.activeZone.upperBandBottom &&
                    spPx <= upperLimit
                ) {
                    aboveLiqUsd = spUsd;
                }
            }
            if (belowLiqUsd === 0 && summary?.nearest_long_pool) {
                const lp = summary.nearest_long_pool;
                const lpPx = Number(lp.price);
                const lpUsd = Number(lp.estimated_usd);
                if (
                    Number.isFinite(lpPx) &&
                    Number.isFinite(lpUsd) &&
                    lpUsd > 0 &&
                    lpPx <= base.activeZone.lowerBandTop &&
                    lpPx >= lowerLimit
                ) {
                    belowLiqUsd = lpUsd;
                }
            }

            // Only activate liquidation fusion when meaningful pools (>= $25K) actually sit in the zone corridors
            if (aboveLiqUsd >= MIN_LIQ_POOL_USD || belowLiqUsd >= MIN_LIQ_POOL_USD) {
                liqActive = true;

                const nearUpperSweepZone =
                    (base.state === 'TESTING_UPPER' || base.state === 'BREAKOUT_CONFIRMED') &&
                    aboveLiqUsd >= MIN_LIQ_POOL_USD &&
                    cvdStatus === 'BEAR_DIVERGENCE';
                const nearLowerSweepZone =
                    (base.state === 'TESTING_LOWER' || base.state === 'BREAKDOWN_CONFIRMED') &&
                    belowLiqUsd >= MIN_LIQ_POOL_USD &&
                    cvdStatus === 'BULL_DIVERGENCE';

                if (nearUpperSweepZone || nearLowerSweepZone) {
                    liqFlag = 'LIQ_SWEEP_TRAP_RISK';
                    liqLabel = 'LIQ SWEEP RISK ⚠';
                    liqScoreAdj = -10;
                    liqBiasAdj = nearUpperSweepZone ? -4 : 4;
                } else if (aboveLiqUsd >= MIN_LIQ_POOL_USD && aboveLiqUsd > belowLiqUsd * 1.35) {
                    liqFlag = 'SHORT_LIQ_MAGNET';
                    liqLabel = `LIQ ▲ ${formatCompactUsd(aboveLiqUsd)}`;
                    liqScoreAdj = isBullBreak || base.biasDirection === 'bullish' ? 5 : isBearBreak ? -4 : 0;
                    liqBiasAdj = 5;
                } else if (belowLiqUsd >= MIN_LIQ_POOL_USD && belowLiqUsd > aboveLiqUsd * 1.35) {
                    liqFlag = 'LONG_LIQ_MAGNET';
                    liqLabel = `LIQ ▼ ${formatCompactUsd(belowLiqUsd)}`;
                    liqScoreAdj = isBearBreak || base.biasDirection === 'bearish' ? 5 : isBullBreak ? -4 : 0;
                    liqBiasAdj = -5;
                } else {
                    liqFlag = 'BALANCED';
                    liqLabel = 'LIQ BALANCED';
                }
            } else {
                // Zero meaningful pools inside zone corridors -> stay OFFLINE rather than misleadingly reporting BALANCED
                aboveLiqUsd = 0;
                belowLiqUsd = 0;
            }
        }
    }

    // 3. Real-Time Limit + Aggressive Trader Dominance Force Fusion (strictly gated by enableLiveForce)
    let liveForceActive = false;
    let liveForceFlag = 'OFFLINE';
    let liveForceLabel = '';
    let liveForceScoreAdj = 0;
    let liveForceBiasAdj = 0;
    let psychologyLabel: string | undefined = undefined;
    let preBreakoutLabel: string | undefined = undefined;
    let breakoutUpProb: number | undefined = undefined;

    if (liveForceAllowed && liveForce && liveForce.sourceStatus !== 'OFFLINE') {
        liveForceActive = true;
        liveForceFlag = liveForce.regime;
        liveForceLabel = liveForce.badgeLabel;

        const isBullState = base.state === 'BREAKOUT_CONFIRMED' || base.state === 'TESTING_UPPER';
        const isBearState = base.state === 'BREAKDOWN_CONFIRMED' || base.state === 'TESTING_LOWER';

        if (isBullState) {
            switch (liveForce.regime) {
                case 'STRONG_BUYERS':
                    liveForceScoreAdj = 8;
                    liveForceBiasAdj = 6;
                    liveForceLabel = 'FLOW ▲▲ BUYERS';
                    break;
                case 'BUYERS':
                    liveForceScoreAdj = 4;
                    liveForceBiasAdj = 3;
                    liveForceLabel = 'FLOW ▲ BUYERS';
                    break;
                case 'ABSORPTION_BEAR':
                    liveForceScoreAdj = -12;
                    liveForceBiasAdj = -6;
                    liveForceLabel = '⚡ SELL ABSORB TRAP';
                    break;
                case 'STRONG_SELLERS':
                    liveForceScoreAdj = -10;
                    liveForceBiasAdj = -6;
                    liveForceLabel = 'FLOW ▼▼ OPPOSED';
                    break;
                case 'SELLERS':
                    liveForceScoreAdj = -6;
                    liveForceBiasAdj = -3;
                    liveForceLabel = 'FLOW ▼ OPPOSED';
                    break;
                case 'CONFLICT':
                    liveForceScoreAdj = -4;
                    liveForceBiasAdj = 0;
                    liveForceLabel = '⚡ FLOW FIGHT';
                    break;
                default:
                    break;
            }
        } else if (isBearState) {
            switch (liveForce.regime) {
                case 'STRONG_SELLERS':
                    liveForceScoreAdj = 8;
                    liveForceBiasAdj = -6;
                    liveForceLabel = 'FLOW ▼▼ SELLERS';
                    break;
                case 'SELLERS':
                    liveForceScoreAdj = 4;
                    liveForceBiasAdj = -3;
                    liveForceLabel = 'FLOW ▼ SELLERS';
                    break;
                case 'ABSORPTION_BULL':
                    liveForceScoreAdj = -12;
                    liveForceBiasAdj = 6;
                    liveForceLabel = '⚡ BUY ABSORB TRAP';
                    break;
                case 'STRONG_BUYERS':
                    liveForceScoreAdj = -10;
                    liveForceBiasAdj = 6;
                    liveForceLabel = 'FLOW ▲▲ OPPOSED';
                    break;
                case 'BUYERS':
                    liveForceScoreAdj = -6;
                    liveForceBiasAdj = 3;
                    liveForceLabel = 'FLOW ▲ OPPOSED';
                    break;
                case 'CONFLICT':
                    liveForceScoreAdj = -4;
                    liveForceBiasAdj = 0;
                    liveForceLabel = '⚡ FLOW FIGHT';
                    break;
                default:
                    break;
            }
        } else if (base.state === 'FAKEOUT_BULL_TRAP') {
            if (liveForce.regime === 'STRONG_SELLERS' || liveForce.regime === 'ABSORPTION_BEAR') {
                liveForceScoreAdj = 6;
                liveForceBiasAdj = -4;
                liveForceLabel =
                    liveForce.regime === 'ABSORPTION_BEAR' ? '⚡ SELL ABSORB ✓' : 'FLOW ▼▼ CONFIRMS';
            } else if (liveForce.regime === 'STRONG_BUYERS') {
                liveForceScoreAdj = -6;
                liveForceBiasAdj = 0;
                liveForceLabel = 'FLOW ▲▲ OPPOSED';
            }
        } else if (base.state === 'FAKEOUT_BEAR_TRAP') {
            if (liveForce.regime === 'STRONG_BUYERS' || liveForce.regime === 'ABSORPTION_BULL') {
                liveForceScoreAdj = 6;
                liveForceBiasAdj = 4;
                liveForceLabel =
                    liveForce.regime === 'ABSORPTION_BULL' ? '⚡ BUY ABSORB ✓' : 'FLOW ▲▲ CONFIRMS';
            } else if (liveForce.regime === 'STRONG_SELLERS') {
                liveForceScoreAdj = -6;
                liveForceBiasAdj = 0;
                liveForceLabel = 'FLOW ▼▼ OPPOSED';
            }
        } else {
            // Neutral / consolidating / coiling / trending states: subtle directional bias nudge
            liveForceScoreAdj = 0;
            liveForceBiasAdj = clamp(Math.round(liveForce.netScore * 0.06), -5, 5);
        }

        // Subtle v2 Candle Psychology adjustment (matches backend live_orderflow_force_service.py)
        const psych = liveForce.psychology || null;
        if (psych) {
            psychologyLabel = `${psych.psychologyGlyph} ${psych.psychologyLabel}`;
            preBreakoutLabel = psych.preBreakoutLabel;
            breakoutUpProb = psych.breakoutUpProb;

            if (isBullState) {
                if (psych.psychologyState === 'IGNITION_BULL' || psych.psychologyState === 'TRAPPED_SELLERS') {
                    liveForceScoreAdj += 3;
                    liveForceBiasAdj += 2;
                } else if (psych.psychologyState === 'FADING_BULL') {
                    liveForceScoreAdj -= 4;
                    liveForceBiasAdj -= 2;
                }
            } else if (isBearState) {
                if (psych.psychologyState === 'IGNITION_BEAR' || psych.psychologyState === 'TRAPPED_BUYERS') {
                    liveForceScoreAdj += 3;
                    liveForceBiasAdj -= 2;
                } else if (psych.psychologyState === 'FADING_BEAR') {
                    liveForceScoreAdj -= 4;
                    liveForceBiasAdj += 2;
                }
            }
        }
    }

    // 4. Hybrid Estimated Stop-Loss Clusters & Sweep Detection Fusion (strictly gated by enableSlClusters)
    let slClustersActive = false;
    let slMagnetDirection: 'ABOVE' | 'BELOW' | 'BALANCED' = 'BALANCED';
    let slMagnetLabel = '';
    let slScoreAdj = 0;
    let slBiasAdj = 0;
    let latestSlSweepLabel: string | null = null;

    if (
        slAllowed &&
        slClusterMap &&
        (slClusterMap.totalAboveUsd > 0 || slClusterMap.totalBelowUsd > 0 || Boolean(slClusterMap.latestSweep))
    ) {
        slClustersActive = true;
        slMagnetDirection = slClusterMap.magnetDirection;
        slMagnetLabel = slClusterMap.magnetLabel;
        latestSlSweepLabel = slClusterMap.latestSweep ? slClusterMap.latestSweep.label : null;

        const isBullState = base.state === 'BREAKOUT_CONFIRMED' || base.state === 'TESTING_UPPER';
        const isBearState = base.state === 'BREAKDOWN_CONFIRMED' || base.state === 'TESTING_LOWER';
        const maxFuelDist = Math.max(base.atr * 2.5, base.currentPrice * 0.004);

        if (isBullState) {
            if (
                slClusterMap.magnetDirection === 'ABOVE' &&
                slClusterMap.nearestAbove &&
                slClusterMap.nearestAbove.price - base.currentPrice <= maxFuelDist
            ) {
                slScoreAdj += 5;
                slBiasAdj += 4;
                slMagnetLabel = 'Est. Short SL Fuel';
            }
            if (
                slClusterMap.latestSweep?.side === 'short_sl' &&
                slClusterMap.latestSweep.classification === 'STOP_HUNT_TRAP'
            ) {
                slScoreAdj -= 8;
                slBiasAdj -= 4;
                latestSlSweepLabel = '⚠ Stop-Hunt Trap';
            }
        } else if (isBearState) {
            if (
                slClusterMap.magnetDirection === 'BELOW' &&
                slClusterMap.nearestBelow &&
                base.currentPrice - slClusterMap.nearestBelow.price <= maxFuelDist
            ) {
                slScoreAdj += 5;
                slBiasAdj -= 4;
                slMagnetLabel = 'Est. Long SL Fuel';
            }
            if (
                slClusterMap.latestSweep?.side === 'long_sl' &&
                slClusterMap.latestSweep.classification === 'STOP_HUNT_TRAP'
            ) {
                slScoreAdj -= 8;
                slBiasAdj += 4;
                latestSlSweepLabel = '⚠ Stop-Hunt Trap';
            }
        }
    }

    // 5. Footprint X-Ray Breakout Confirmation & Trap Veto (strictly gated by enableFootprintConfirm & isRealCluster)
    let fpActive = false;
    let fpVerdict: FootprintBreakoutVerdictKind | undefined = undefined;
    let fpLabel: string | undefined = undefined;
    let fpShortCanvasLabel: string | undefined = undefined;
    let fpScoreAdj = 0;
    let fpBiasAdj = 0;
    let fpVetoBreakout = false;
    let fpVetoBreakdown = false;
    let fpRetestAnchor: number | null = null;
    let fpVerdictDetail: FootprintBreakoutVerdict | null = null;

    if (fpAllowed && footprintVerdict && footprintVerdict.isRealCluster) {
        fpActive = true;
        fpVerdict = footprintVerdict.verdict;
        fpLabel = footprintVerdict.badgeLabel;
        fpShortCanvasLabel = footprintVerdict.shortCanvasLabel;
        fpScoreAdj = Number.isFinite(footprintVerdict.scoreAdj) ? footprintVerdict.scoreAdj : 0;
        fpBiasAdj = Number.isFinite(footprintVerdict.biasAdj) ? footprintVerdict.biasAdj : 0;
        fpVetoBreakout = Boolean(footprintVerdict.vetoBreakout);
        fpVetoBreakdown = Boolean(footprintVerdict.vetoBreakdown);
        fpRetestAnchor = footprintVerdict.retestAnchorPrice ?? null;
        fpVerdictDetail = footprintVerdict;
    }

    if (!cvdActive && !liqActive && !liveForceActive && !slClustersActive && !fpActive) {
        return base;
    }

    const totalScoreAdj = cvdScoreAdj + liqScoreAdj + liveForceScoreAdj + slScoreAdj + fpScoreAdj;
    const nextBiasPct = Math.round(
        clamp(base.biasPct + cvdBiasAdj + liqBiasAdj + liveForceBiasAdj + slBiasAdj + fpBiasAdj, 5, 95)
    );
    const nextBiasDir: 'bullish' | 'bearish' | 'neutral' =
        nextBiasPct >= 56 ? 'bullish' : nextBiasPct <= 44 ? 'bearish' : 'neutral';

    // Preserve base scores < 25 when totalScoreAdj === 0 instead of artificially inflating to 25
    const nextConf =
        totalScoreAdj === 0
            ? base.confirmationScore
            : Math.round(clamp(base.confirmationScore + totalScoreAdj, Math.min(25, base.confirmationScore), 99));

    // Keep fresh latestEvent confidence synchronized with OrderFlow fusion score adjustments
    let nextEvents = base.events;
    let nextLatestEvent = base.latestEvent;
    if (
        totalScoreAdj !== 0 &&
        base.latestEvent &&
        (base.latestEvent.time === base.evaluatedBarTime || base.latestEvent.barIndex >= base.calculatedAtBar - 1)
    ) {
        const adjustedEventConf = Math.round(
            clamp(base.latestEvent.confidence + totalScoreAdj, Math.min(25, base.latestEvent.confidence), 99)
        );
        nextLatestEvent = { ...base.latestEvent, confidence: adjustedEventConf };
        nextEvents = base.events.map((ev, idx) =>
            idx === base.events.length - 1 ? nextLatestEvent! : ev
        );
    }

    return {
        ...base,
        biasPct: nextBiasPct,
        biasDirection: nextBiasDir,
        confirmationScore: nextConf,
        events: nextEvents,
        latestEvent: nextLatestEvent,
        orderFlowFusion: {
            active: true,
            cvdActive,
            isTrueDelta,
            cvdStatus,
            cvdLabel,
            liqActive,
            liqFlag,
            liqLabel,
            aboveLiqUsd: Math.round(aboveLiqUsd),
            belowLiqUsd: Math.round(belowLiqUsd),
            scoreAdjustment: totalScoreAdj,
            liveForceActive,
            liveForceFlag,
            liveForceLabel,
            liveForceScoreAdj,
            liveForceSnapshot: liveForceActive ? liveForce : null,
            psychologyLabel,
            preBreakoutLabel,
            breakoutUpProb,
            slClustersActive,
            slMagnetDirection,
            slMagnetLabel,
            slScoreAdj,
            latestSlSweepLabel,
            fpActive,
            fpVerdict,
            fpLabel,
            fpShortCanvasLabel,
            fpScoreAdj,
            fpVetoBreakout,
            fpVetoBreakdown,
            fpRetestAnchor,
            fpVerdictDetail,
        },
    };
}
