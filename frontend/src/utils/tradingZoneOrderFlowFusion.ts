/**
 * Modular Opportunistic Order-Flow & Liquidation Pool Fusion for Trading Zone Pro
 * ================================================================================
 * Strictly isolated pure post-processor:
 * - Zero network requests, zero side effects, zero coupling to Smart S&R or Adaptive Trend Finder.
 * - Consumes already-loaded CVD (`useOrderFlowData`) and Liquidation Pools (`useGodModeData`)
 *   ONLY when available in memory; gracefully becomes a no-op on Spot / Forex / Eco mode.
 */

import type { CVDDataPoint, CVDMeta } from '@/components/features/market/CVDChart';
import type { GodModeState } from '@/hooks/useGodModeData';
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
}

export interface TradingZoneOrderFlowInputs {
    cvdData?: CVDDataPoint[] | null;
    cvdMeta?: CVDMeta | null;
    godModeData?: GodModeState | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
};

export function applyTradingZoneOrderFlowFusion(
    base: TradingZoneResult | null,
    inputs: TradingZoneOrderFlowInputs
): TradingZoneResult | null {
    if (!base) return null;

    const cvdSeries = Array.isArray(inputs.cvdData) ? inputs.cvdData : [];
    const cvdMeta = inputs.cvdMeta || null;
    const gm = inputs.godModeData || null;

    let cvdActive = false;
    let isTrueDelta = Boolean(cvdMeta?.isTrueDelta);
    let cvdStatus: CvdFlowStatus = 'OFFLINE';
    let cvdLabel = '';
    let cvdScoreAdj = 0;
    let cvdBiasAdj = 0;

    // 1. Opportunistic CVD Flow Confirmation / Divergence
    if (cvdSeries.length >= 6) {
        cvdActive = true;
        const win = Math.min(8, cvdSeries.length);
        const recent = cvdSeries.slice(-win);
        const firstVal = Number(recent[0]?.value ?? 0);
        const lastVal = Number(recent[recent.length - 1]?.value ?? 0);
        const cvdSlope = lastVal - firstVal;

        const deltas = recent.map((p) => Math.abs(Number(p.delta ?? 0))).filter((d) => d > 0);
        const avgAbsDelta = deltas.length > 0 ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 1;
        const normSlope = cvdSlope / Math.max(avgAbsDelta, 1e-9);

        const isBullBreak =
            base.state === 'BREAKOUT_CONFIRMED' ||
            base.state === 'TESTING_UPPER' ||
            base.state === 'FAKEOUT_BEAR_TRAP';
        const isBearBreak =
            base.state === 'BREAKDOWN_CONFIRMED' ||
            base.state === 'TESTING_LOWER' ||
            base.state === 'FAKEOUT_BULL_TRAP';

        if (cvdMeta?.divergence === 'BEARISH' || (isBullBreak && normSlope <= -0.6)) {
            cvdStatus = 'BEAR_DIVERGENCE';
            cvdLabel = 'CVD BEAR DIV ⚠';
            // Bearish CVD divergence weakens bullish breakouts, but confirms bearish breakdowns / bull traps
            cvdScoreAdj = isBearBreak ? 5 : -10;
            cvdBiasAdj = -7;
        } else if (cvdMeta?.divergence === 'BULLISH' || (isBearBreak && normSlope >= 0.6)) {
            cvdStatus = 'BULL_DIVERGENCE';
            cvdLabel = 'CVD BULL DIV ⚠';
            // Bullish CVD divergence weakens bearish breakdowns, but confirms bullish breakouts / bear traps
            cvdScoreAdj = isBullBreak ? 5 : -10;
            cvdBiasAdj = 7;
        } else if (normSlope >= 0.45) {
            cvdStatus = 'ORGANIC_BULL';
            cvdLabel = isTrueDelta ? 'TRUE CVD +Δ ✓' : 'CVD +Δ ✓';
            cvdScoreAdj = isBullBreak ? 8 : 3;
            cvdBiasAdj = 6;
        } else if (normSlope <= -0.45) {
            cvdStatus = 'ORGANIC_BEAR';
            cvdLabel = isTrueDelta ? 'TRUE CVD -Δ ✓' : 'CVD -Δ ✓';
            cvdScoreAdj = isBearBreak ? 8 : 3;
            cvdBiasAdj = -6;
        } else {
            cvdStatus = 'NEUTRAL';
            cvdLabel = isTrueDelta ? 'TRUE CVD FLAT' : 'CVD FLAT';
        }
    } else if (gm?.candle_orderflow) {
        cvdActive = true;
        isTrueDelta = true;
        const cof = gm.candle_orderflow;
        const isBullBreak =
            base.state === 'BREAKOUT_CONFIRMED' ||
            base.state === 'TESTING_UPPER' ||
            base.state === 'FAKEOUT_BEAR_TRAP';
        const isBearBreak =
            base.state === 'BREAKDOWN_CONFIRMED' ||
            base.state === 'TESTING_LOWER' ||
            base.state === 'FAKEOUT_BULL_TRAP';
        if (cof.divergence === 'BEAR_DIV') {
            cvdStatus = 'BEAR_DIVERGENCE';
            cvdLabel = 'OF BEAR DIV ⚠';
            cvdScoreAdj = isBearBreak ? 4 : -8;
            cvdBiasAdj = -5;
        } else if (cof.divergence === 'BULL_DIV') {
            cvdStatus = 'BULL_DIVERGENCE';
            cvdLabel = 'OF BULL DIV ⚠';
            cvdScoreAdj = isBullBreak ? 4 : -8;
            cvdBiasAdj = 5;
        } else if (cof.close_bias === 'BULLISH') {
            cvdStatus = 'ORGANIC_BULL';
            cvdLabel = 'OF +Δ ✓';
            cvdBiasAdj = 4;
        } else if (cof.close_bias === 'BEARISH') {
            cvdStatus = 'ORGANIC_BEAR';
            cvdLabel = 'OF -Δ ✓';
            cvdBiasAdj = -4;
        } else {
            cvdStatus = 'NEUTRAL';
            cvdLabel = 'OF NEUTRAL';
        }
    }

    // 2. Opportunistic Liquidation Pool Magnet / Sweep Trap Risk (Futures only when GodMode active)
    let liqActive = false;
    let liqFlag: LiqClusterFlag = 'OFFLINE';
    let liqLabel = '';
    let aboveLiqUsd = 0;
    let belowLiqUsd = 0;
    let liqScoreAdj = 0;
    let liqBiasAdj = 0;

    const pools = Array.isArray(gm?.liquidation_pools) ? gm!.liquidation_pools! : [];
    const summary = gm?.liquidation_pool_summary || null;

    if (pools.length > 0 || summary) {
        liqActive = true;
        const upperLimit = Math.max(base.breakoutZone.top, base.breakoutTargets.tp1);
        const lowerLimit = Math.min(base.breakdownZone.bottom, base.breakdownTargets.tp1);

        for (const p of pools) {
            const px = Number(p?.price);
            const usd = Number(p?.estimated_usd || 0);
            if (!Number.isFinite(px) || usd <= 0) continue;
            if (p.side === 'SHORT_LIQ' && px >= base.activeZone.upperBandBottom && px <= upperLimit) {
                aboveLiqUsd += usd;
            } else if (p.side === 'LONG_LIQ' && px <= base.activeZone.lowerBandTop && px >= lowerLimit) {
                belowLiqUsd += usd;
            }
        }

        if (aboveLiqUsd === 0 && summary?.nearest_short_pool) {
            const sp = summary.nearest_short_pool;
            if (sp.price >= base.activeZone.upperBandBottom && sp.price <= upperLimit) {
                aboveLiqUsd = Number(sp.estimated_usd || 0);
            }
        }
        if (belowLiqUsd === 0 && summary?.nearest_long_pool) {
            const lp = summary.nearest_long_pool;
            if (lp.price <= base.activeZone.lowerBandTop && lp.price >= lowerLimit) {
                belowLiqUsd = Number(lp.estimated_usd || 0);
            }
        }

        const nearUpperSweepZone =
            (base.state === 'TESTING_UPPER' || base.state === 'BREAKOUT_CONFIRMED') &&
            aboveLiqUsd > 0 &&
            cvdStatus === 'BEAR_DIVERGENCE';
        const nearLowerSweepZone =
            (base.state === 'TESTING_LOWER' || base.state === 'BREAKDOWN_CONFIRMED') &&
            belowLiqUsd > 0 &&
            cvdStatus === 'BULL_DIVERGENCE';

        if (nearUpperSweepZone || nearLowerSweepZone) {
            liqFlag = 'LIQ_SWEEP_TRAP_RISK';
            liqLabel = `LIQ SWEEP RISK ⚠`;
            liqScoreAdj = -10;
        } else if (aboveLiqUsd > belowLiqUsd * 1.35 && aboveLiqUsd > 0) {
            liqFlag = 'SHORT_LIQ_MAGNET';
            liqLabel = `LIQ ▲ ${formatCompactUsd(aboveLiqUsd)}`;
            liqScoreAdj = base.biasDirection === 'bullish' ? 5 : 0;
            liqBiasAdj = 5;
        } else if (belowLiqUsd > aboveLiqUsd * 1.35 && belowLiqUsd > 0) {
            liqFlag = 'LONG_LIQ_MAGNET';
            liqLabel = `LIQ ▼ ${formatCompactUsd(belowLiqUsd)}`;
            liqScoreAdj = base.biasDirection === 'bearish' ? 5 : 0;
            liqBiasAdj = -5;
        } else {
            liqFlag = 'BALANCED';
            liqLabel = 'LIQ BALANCED';
        }
    }

    if (!cvdActive && !liqActive) {
        return base;
    }

    const totalScoreAdj = cvdScoreAdj + liqScoreAdj;
    const nextBiasPct = Math.round(clamp(base.biasPct + cvdBiasAdj + liqBiasAdj, 5, 95));
    const nextBiasDir: 'bullish' | 'bearish' | 'neutral' =
        nextBiasPct >= 56 ? 'bullish' : nextBiasPct <= 44 ? 'bearish' : 'neutral';
    const nextConf = Math.round(clamp(base.confirmationScore + totalScoreAdj, 25, 99));

    return {
        ...base,
        biasPct: nextBiasPct,
        biasDirection: nextBiasDir,
        confirmationScore: nextConf,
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
        },
    };
}
