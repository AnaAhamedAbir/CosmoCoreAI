/**
 * Hybrid Full Model: Real-Time Estimated Stop-Loss Clusters (`Est. SL`) & Sweep Engine
 * ====================================================================================
 * Pure, zero-dependency 4-layer quantitative liquidity cluster estimator:
 * - Layer A: Untapped 2-bar structural Swing Highs (short_sl) & Swing Lows (long_sl).
 * - Layer B: Active Trading Zone boundaries (`top + 0.20*ATR`, `bottom - 0.20*ATR`).
 * - Layer C: Live `@aggTrade` opposite-side real-time build-up (`+$XXk ↑`) with 180s half-life decay.
 * - Layer D: Futures `LiquidationPoolEngine` untapped pool fusion (`netUsd >= $15k`).
 * - Instant live sweep pruning & classification (`SQUEEZE_FUEL`, `STOP_HUNT_TRAP`, `SWEEP`).
 *
 * Designed for 100% mathematical parity with `backend/app/services/stop_loss_cluster_service.py`.
 */

import type { LiveForceTradeSample, LiveOrderFlowForceSnapshot } from './liveOrderFlowForce';

export type StopLossClusterSide = 'short_sl' | 'long_sl';

export type StopLossClusterSource = 'structural' | 'zone' | 'live_tape' | 'liquidation' | 'hybrid';

export interface StopLossClusterLevel {
    id: string;
    side: StopLossClusterSide;
    price: number;
    bandTop: number;
    bandBottom: number;
    estimatedUsd: number;
    liveBuildupUsd: number;
    intensity: number;
    distPct: number;
    sources: StopLossClusterSource[];
    label: string;
    buildupLabel?: string;
    tier?: 'tactical' | 'macro';
    isApproaching?: boolean;
    isSwept?: boolean;
    sweptAtMs?: number;
}

export interface SweptStopLossEvent {
    id: string;
    side: StopLossClusterSide;
    price: number;
    estimatedUsd: number;
    sweptAtMs: number;
    sweptPrice: number;
    classification: 'SQUEEZE_FUEL' | 'STOP_HUNT_TRAP' | 'SWEEP';
    label: string;
}

export interface StopLossClusterMap {
    currentPrice: number;
    aboveClusters: StopLossClusterLevel[];
    belowClusters: StopLossClusterLevel[];
    nearestAbove: StopLossClusterLevel | null;
    nearestBelow: StopLossClusterLevel | null;
    totalAboveUsd: number;
    totalBelowUsd: number;
    liveBuildupAboveUsd: number;
    liveBuildupBelowUsd: number;
    imbalanceRatio: number;
    magnetDirection: 'ABOVE' | 'BELOW' | 'BALANCED';
    magnetLabel: string;
    recentSweeps: SweptStopLossEvent[];
    latestSweep: SweptStopLossEvent | null;
    hasLiquidationFusion: boolean;
    updatedAt: number;
}

export interface StopLossClusterEngine {
    ingestTrades(trades: LiveForceTradeSample[], currentPrice: number, atr: number, nowMs?: number): void;
    evaluate(params: {
        candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number }>;
        currentPrice: number;
        atr: number;
        activeZone?: { top: number; bottom: number; equilibrium?: number; poc?: number } | null;
        liquidationPools?: Array<{
            price: number;
            side?: string;
            type?: string;
            estimated_usd?: number;
            depleted_usd?: number;
            is_sweeping?: boolean;
        }> | null;
        liveForce?: LiveOrderFlowForceSnapshot | null;
        nowMs?: number;
    }): StopLossClusterMap;
    reset(): void;
}

interface LiveBuildupBin {
    side: StopLossClusterSide;
    price: number;
    usd: number;
    updatedAtMs: number;
}

interface MergedBin {
    side: StopLossClusterSide;
    weightedPriceSum: number;
    totalUsd: number;
    liveBuildupUsd: number;
    sources: Set<StopLossClusterSource>;
}

const BUILDUP_HALF_LIFE_SEC = 180;
const BUILDUP_MAX_AGE_MS = 600_000;
const BUILDUP_MIN_USD = 100;
const BUILDUP_MAX_BINS = 160;
const SWEEP_RETENTION_MS = 120_000;
const SWEEP_MAX_EVENTS = 6;
const SWEEP_DEDUP_MS = 15_000;
const MIN_LIQ_POOL_NET_USD = 15_000;

const LIVE_SL_ATR_MULTS = [0.75, 1.35, 2.2] as const;
const LIVE_SL_WEIGHTS = [0.45, 0.35, 0.20] as const;
const LIVE_SL_FACTOR = 0.38;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(val >= 100_000 ? 0 : 0)}k`;
    return `$${val.toFixed(0)}`;
};

function computeAdaptiveBinning(currentPrice: number, atr: number): {
    effAtr: number;
    binSize: number;
    maxRangePct: number;
} {
    const safePx = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : 1;
    const effAtr = Number.isFinite(atr) && atr > 0 ? atr : safePx * 0.004;
    const binSize = clamp(
        Math.max(safePx * 0.0012, effAtr * 0.25),
        safePx * 0.0006,
        safePx * 0.008
    );
    const maxRangePct = clamp(Math.max(0.045, (effAtr / safePx) * 6.0), 0.045, 0.12);
    return { effAtr, binSize, maxRangePct };
}

function classifySweep(
    side: StopLossClusterSide,
    liveForce: LiveOrderFlowForceSnapshot | null | undefined
): 'SQUEEZE_FUEL' | 'STOP_HUNT_TRAP' | 'SWEEP' {
    if (!liveForce || liveForce.sourceStatus === 'OFFLINE') return 'SWEEP';
    const regime = liveForce.regime;
    const psych = liveForce.psychology?.psychologyState;

    if (side === 'short_sl') {
        if (regime === 'STRONG_BUYERS' || psych === 'IGNITION_BULL') {
            return 'SQUEEZE_FUEL';
        }
        if (
            regime === 'ABSORPTION_BEAR' ||
            regime === 'SELLERS' ||
            regime === 'STRONG_SELLERS' ||
            psych === 'FADING_BULL' ||
            psych === 'ABSORBING_BEAR' ||
            psych === 'TRAPPED_BUYERS'
        ) {
            return 'STOP_HUNT_TRAP';
        }
        return 'SWEEP';
    } else {
        if (regime === 'STRONG_SELLERS' || psych === 'IGNITION_BEAR') {
            return 'SQUEEZE_FUEL';
        }
        if (
            regime === 'ABSORPTION_BULL' ||
            regime === 'BUYERS' ||
            regime === 'STRONG_BUYERS' ||
            psych === 'FADING_BEAR' ||
            psych === 'ABSORBING_BULL' ||
            psych === 'TRAPPED_SELLERS'
        ) {
            return 'STOP_HUNT_TRAP';
        }
        return 'SWEEP';
    }
}

function formatSweepLabel(
    side: StopLossClusterSide,
    estimatedUsd: number,
    classification: 'SQUEEZE_FUEL' | 'STOP_HUNT_TRAP' | 'SWEEP'
): string {
    const sideStr = side === 'short_sl' ? 'SHORT SL' : 'LONG SL';
    const usdStr = formatCompactUsd(estimatedUsd);
    if (classification === 'SQUEEZE_FUEL') {
        return `💥 ${sideStr} SWEPT · ${usdStr} · SQUEEZE`;
    }
    if (classification === 'STOP_HUNT_TRAP') {
        return `💥 ${sideStr} SWEPT · ${usdStr} · STOP-HUNT`;
    }
    return `💥 ${sideStr} SWEPT · ${usdStr}`;
}

export function createStopLossClusterEngine(): StopLossClusterEngine {
    const buildupBins = new Map<string, LiveBuildupBin>();
    let prevAboveClusters: StopLossClusterLevel[] = [];
    let prevBelowClusters: StopLossClusterLevel[] = [];
    let recentSweeps: SweptStopLossEvent[] = [];

    const decayAndPruneBuildup = (nowMs: number) => {
        if (buildupBins.size === 0) return;
        for (const [key, bin] of buildupBins.entries()) {
            const ageMs = Math.max(0, nowMs - bin.updatedAtMs);
            if (ageMs > BUILDUP_MAX_AGE_MS) {
                buildupBins.delete(key);
                continue;
            }
            if (ageMs > 0) {
                const factor = Math.pow(0.5, ageMs / 1000 / BUILDUP_HALF_LIFE_SEC);
                bin.usd *= factor;
                bin.updatedAtMs = nowMs;
            }
            if (!Number.isFinite(bin.usd) || bin.usd < BUILDUP_MIN_USD) {
                buildupBins.delete(key);
            }
        }

        // Enforce O(1) bounded memory cap
        if (buildupBins.size > BUILDUP_MAX_BINS) {
            const entries = Array.from(buildupBins.entries()).sort((a, b) => b[1].usd - a[1].usd);
            buildupBins.clear();
            for (let i = 0; i < BUILDUP_MAX_BINS; i++) {
                buildupBins.set(entries[i][0], entries[i][1]);
            }
        }
    };

    const recordSweepIfNew = (
        side: StopLossClusterSide,
        price: number,
        estimatedUsd: number,
        sweptPrice: number,
        binSize: number,
        liveForce: LiveOrderFlowForceSnapshot | null | undefined,
        nowMs: number
    ) => {
        const isDuplicate = recentSweeps.some(
            (ev) =>
                ev.side === side &&
                nowMs - ev.sweptAtMs <= SWEEP_DEDUP_MS &&
                Math.abs(ev.price - price) <= binSize * 1.5
        );
        if (isDuplicate) return;

        const classification = classifySweep(side, liveForce);
        const evt: SweptStopLossEvent = {
            id: `${side}:${Math.round(price / Math.max(binSize, 1e-18))}:${nowMs}`,
            side,
            price,
            estimatedUsd: Math.round(estimatedUsd),
            sweptAtMs: nowMs,
            sweptPrice,
            classification,
            label: formatSweepLabel(side, estimatedUsd, classification),
        };
        recentSweeps.push(evt);
        if (recentSweeps.length > SWEEP_MAX_EVENTS) {
            recentSweeps = recentSweeps.slice(recentSweeps.length - SWEEP_MAX_EVENTS);
        }
    };

    return {
        ingestTrades(trades, currentPrice, atr, nowMs) {
            if (!Array.isArray(trades) || trades.length === 0) return;
            if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;

            const now = Number.isFinite(nowMs) && (nowMs as number) > 0 ? (nowMs as number) : Date.now();
            const { effAtr, binSize } = computeAdaptiveBinning(currentPrice, atr);
            if (binSize <= 0) return;

            for (let i = 0; i < trades.length; i++) {
                const t = trades[i];
                if (!t) continue;
                const px = Number(t.price);
                const qty = Number(t.qty);
                if (!Number.isFinite(px) || !Number.isFinite(qty) || px <= 0 || qty <= 0) continue;
                if (t.side !== 'buy' && t.side !== 'sell') continue;

                const notional = px * qty;
                const targetSide: StopLossClusterSide = t.side === 'buy' ? 'long_sl' : 'short_sl';
                const dir = t.side === 'buy' ? -1 : 1;

                for (let k = 0; k < LIVE_SL_ATR_MULTS.length; k++) {
                    const slPx = px + dir * LIVE_SL_ATR_MULTS[k] * effAtr;
                    if (slPx <= 0) continue;
                    const addUsd = notional * LIVE_SL_WEIGHTS[k] * LIVE_SL_FACTOR;
                    if (addUsd <= 0) continue;

                    const binIdx = Math.round(slPx / binSize);
                    const key = `${targetSide}:${binIdx}`;
                    const existing = buildupBins.get(key);
                    if (existing) {
                        const ageSec = Math.max(0, (now - existing.updatedAtMs) / 1000);
                        const decayedUsd = existing.usd * Math.pow(0.5, ageSec / BUILDUP_HALF_LIFE_SEC);
                        const nextUsd = decayedUsd + addUsd;
                        existing.price =
                            nextUsd > 0 ? (existing.price * decayedUsd + slPx * addUsd) / nextUsd : slPx;
                        existing.usd = nextUsd;
                        existing.updatedAtMs = now;
                    } else {
                        buildupBins.set(key, {
                            side: targetSide,
                            price: slPx,
                            usd: addUsd,
                            updatedAtMs: now,
                        });
                    }
                }
            }

            decayAndPruneBuildup(now);
        },

        evaluate(params) {
            const now = Number.isFinite(params.nowMs) && (params.nowMs as number) > 0 ? (params.nowMs as number) : Date.now();
            const currentPrice = Number(params.currentPrice);
            if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
                return {
                    currentPrice: 0,
                    aboveClusters: [],
                    belowClusters: [],
                    nearestAbove: null,
                    nearestBelow: null,
                    totalAboveUsd: 0,
                    totalBelowUsd: 0,
                    liveBuildupAboveUsd: 0,
                    liveBuildupBelowUsd: 0,
                    imbalanceRatio: 1,
                    magnetDirection: 'BALANCED',
                    magnetLabel: '🧲 Est. SL: BALANCED',
                    recentSweeps: [],
                    latestSweep: null,
                    hasLiquidationFusion: false,
                    updatedAt: now,
                };
            }

            const { effAtr, binSize, maxRangePct } = computeAdaptiveBinning(currentPrice, params.atr);
            const candles = Array.isArray(params.candles) ? params.candles : [];
            const slice = candles.length > 120 ? candles.slice(-120) : candles;

            // Compute 20-bar average bar quote volume (USD) for structural & zone weighting
            let quoteVolSum = 0;
            let quoteVolCount = 0;
            const volStart = Math.max(0, slice.length - 20);
            for (let i = volStart; i < slice.length; i++) {
                const c = slice[i];
                const v = Number(c?.volume || 0);
                const cl = Number(c?.close || 0);
                if (Number.isFinite(v) && Number.isFinite(cl) && v > 0 && cl > 0) {
                    quoteVolSum += v * cl;
                    quoteVolCount++;
                }
            }
            const avgBarQuoteUsd = quoteVolCount > 0 ? quoteVolSum / quoteVolCount : 100_000;
            const minSweepUsd = Math.max(2_500, Math.min(25_000, avgBarQuoteUsd * 0.05));

            // 1. Instant Live Sweep Pruning & Event Classification
            decayAndPruneBuildup(now);
            recentSweeps = recentSweeps.filter((ev) => now - ev.sweptAtMs <= SWEEP_RETENTION_MS);

            // Detect sweeps on previously visible clusters FIRST so the blast displays the EXACT
            // full hybrid USD the user was watching on the chart pill (not just the live buildup slice)
            for (let i = 0; i < prevAboveClusters.length; i++) {
                const c = prevAboveClusters[i];
                if (currentPrice >= c.price && c.estimatedUsd >= minSweepUsd) {
                    recordSweepIfNew(
                        'short_sl',
                        c.price,
                        c.estimatedUsd,
                        currentPrice,
                        binSize,
                        params.liveForce,
                        now
                    );
                }
            }
            for (let i = 0; i < prevBelowClusters.length; i++) {
                const c = prevBelowClusters[i];
                if (currentPrice <= c.price && c.estimatedUsd >= minSweepUsd) {
                    recordSweepIfNew(
                        'long_sl',
                        c.price,
                        c.estimatedUsd,
                        currentPrice,
                        binSize,
                        params.liveForce,
                        now
                    );
                }
            }

            // Prune live buildup bins breached by currentPrice; deduplication keeps the full
            // hybrid sweep above and only adds unranked mega-spikes (>= 2.5x minSweepUsd)
            for (const [key, bin] of buildupBins.entries()) {
                const breached =
                    (bin.side === 'short_sl' && currentPrice >= bin.price) ||
                    (bin.side === 'long_sl' && currentPrice <= bin.price);
                if (breached) {
                    const prevList = bin.side === 'short_sl' ? prevAboveClusters : prevBelowClusters;
                    const wasVisible = prevList.some((c) => Math.abs(c.price - bin.price) <= binSize * 1.6);
                    if ((wasVisible && bin.usd >= minSweepUsd) || bin.usd >= minSweepUsd * 2.5) {
                        recordSweepIfNew(
                            bin.side,
                            bin.price,
                            bin.usd,
                            currentPrice,
                            binSize,
                            params.liveForce,
                            now
                        );
                    }
                    buildupBins.delete(key);
                }
            }

            // 2. Accumulate all 4 layers into adaptive bins
            const merged = new Map<string, MergedBin>();
            const addToBin = (
                side: StopLossClusterSide,
                price: number,
                usd: number,
                source: StopLossClusterSource,
                isLiveBuildup: boolean = false
            ) => {
                if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(usd) || usd <= 0) return;
                if (side === 'short_sl' && price <= currentPrice) return;
                if (side === 'long_sl' && price >= currentPrice) return;
                const distPct = Math.abs(price - currentPrice) / currentPrice;
                if (distPct > maxRangePct) return;

                const binIdx = Math.round(price / binSize);
                const key = `${side}:${binIdx}`;
                const existing = merged.get(key);
                if (existing) {
                    existing.weightedPriceSum += price * usd;
                    existing.totalUsd += usd;
                    if (isLiveBuildup) existing.liveBuildupUsd += usd;
                    existing.sources.add(source);
                } else {
                    const sources = new Set<StopLossClusterSource>();
                    sources.add(source);
                    merged.set(key, {
                        side,
                        weightedPriceSum: price * usd,
                        totalUsd: usd,
                        liveBuildupUsd: isLiveBuildup ? usd : 0,
                        sources,
                    });
                }
            };

            // Layer A: Untapped 2-bar structural Swing Highs & Swing Lows (O(N) suffix scan)
            const len = slice.length;
            if (len >= 5) {
                const suffixMaxHigh = new Array<number>(len).fill(-Infinity);
                const suffixMinLow = new Array<number>(len).fill(Infinity);
                for (let i = len - 2; i >= 0; i--) {
                    suffixMaxHigh[i] = Math.max(suffixMaxHigh[i + 1], Number(slice[i + 1]?.high ?? -Infinity));
                    suffixMinLow[i] = Math.min(suffixMinLow[i + 1], Number(slice[i + 1]?.low ?? Infinity));
                }

                for (let i = 2; i < len - 2; i++) {
                    const c = slice[i];
                    if (!c) continue;
                    const h = Number(c.high);
                    const l = Number(c.low);
                    const cl = Number(c.close);
                    if (!Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(cl)) continue;
                    const v = Number(c.volume || 0);
                    const pivotQuoteUsd = Number.isFinite(v) && v > 0 && cl > 0 ? v * cl : avgBarQuoteUsd;

                    // 2-bar pivot high strictly above currentPrice and never pierced afterward
                    if (
                        h > currentPrice &&
                        h >= Number(slice[i - 2].high) &&
                        h >= Number(slice[i - 1].high) &&
                        h >= Number(slice[i + 1].high) &&
                        h >= Number(slice[i + 2].high) &&
                        (h > Number(slice[i - 1].high) || h > Number(slice[i + 1].high)) &&
                        suffixMaxHigh[i] < h
                    ) {
                        addToBin('short_sl', h + 0.18 * effAtr, pivotQuoteUsd * 0.35, 'structural');
                    }

                    // 2-bar pivot low strictly below currentPrice and never pierced afterward
                    if (
                        l < currentPrice &&
                        l <= Number(slice[i - 2].low) &&
                        l <= Number(slice[i - 1].low) &&
                        l <= Number(slice[i + 1].low) &&
                        l <= Number(slice[i + 2].low) &&
                        (l < Number(slice[i - 1].low) || l < Number(slice[i + 1].low)) &&
                        suffixMinLow[i] > l
                    ) {
                        const slPx = l - 0.18 * effAtr;
                        if (slPx > 0) {
                            addToBin('long_sl', slPx, pivotQuoteUsd * 0.35, 'structural');
                        }
                    }
                }
            }

            // Layer B: Active Trading Zone Bounds
            const az = params.activeZone || null;
            if (az) {
                const top = Number(az.top);
                const bottom = Number(az.bottom);
                if (Number.isFinite(top) && top > currentPrice) {
                    addToBin('short_sl', top + 0.20 * effAtr, avgBarQuoteUsd * 0.65, 'zone');
                }
                if (Number.isFinite(bottom) && bottom > 0 && bottom < currentPrice) {
                    const slPx = bottom - 0.20 * effAtr;
                    if (slPx > 0) {
                        addToBin('long_sl', slPx, avgBarQuoteUsd * 0.65, 'zone');
                    }
                }
            }

            // Layer C: Live @aggTrade Opposite-Side Real-Time Build-Up
            for (const bin of buildupBins.values()) {
                addToBin(bin.side, bin.price, bin.usd, 'live_tape', true);
            }

            // Layer D: Futures LiquidationPoolEngine Untapped Pool Fusion
            let hasLiquidationFusion = false;
            const pools = Array.isArray(params.liquidationPools) ? params.liquidationPools : [];
            for (let i = 0; i < pools.length; i++) {
                const p = pools[i];
                if (!p || p.is_sweeping) continue;
                const px = Number(p.price);
                const estUsd = Number(p.estimated_usd || 0);
                const depUsd = Math.max(0, Number(p.depleted_usd || 0));
                const netUsd = Math.max(0, estUsd - depUsd);
                if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(netUsd) || netUsd < MIN_LIQ_POOL_NET_USD) {
                    continue;
                }

                const rawSide = String(p.side || p.type || '').toLowerCase();
                if (
                    px > currentPrice &&
                    (rawSide === '' || rawSide.includes('short') || rawSide.includes('above') || rawSide.includes('ask'))
                ) {
                    addToBin('short_sl', px, netUsd * 0.85, 'liquidation');
                    hasLiquidationFusion = true;
                } else if (
                    px < currentPrice &&
                    (rawSide === '' || rawSide.includes('long') || rawSide.includes('below') || rawSide.includes('bid'))
                ) {
                    addToBin('long_sl', px, netUsd * 0.85, 'liquidation');
                    hasLiquidationFusion = true;
                }
            }

            // 3. Dual-Tier Selection (SaaS Pro Visibility):
            //    - Up to 3 NEAREST actionable tactical clusters inside the active chart viewport (`<= 3.5*ATR` or `1.5%`)
            //      so nearby live buildup / zone pockets are ALWAYS visible BEFORE price hunts them.
            //    - Plus up to 2 largest MACRO / ΔOI liquidity magnet clusters further out.
            const nearRadiusPx = Math.max(effAtr * 3.5, currentPrice * 0.015);
            const approachingRadiusPx = Math.max(effAtr * 0.45, currentPrice * 0.0018);

            const selectTieredClusters = (rawList: MergedBin[]): Array<{ bin: MergedBin; tier: 'tactical' | 'macro' }> => {
                const nearBins: MergedBin[] = [];
                const farBins: MergedBin[] = [];
                for (let i = 0; i < rawList.length; i++) {
                    const b = rawList[i];
                    const px = b.weightedPriceSum / Math.max(b.totalUsd, 1e-12);
                    if (Math.abs(px - currentPrice) <= nearRadiusPx) {
                        nearBins.push(b);
                    } else {
                        farBins.push(b);
                    }
                }

                // Rank near-price tactical pockets by proximity-weighted liquidity + live build-up priority
                const tacticalScore = (b: MergedBin): number => {
                    const px = b.weightedPriceSum / Math.max(b.totalUsd, 1e-12);
                    const distAtr = Math.abs(px - currentPrice) / Math.max(effAtr, 1e-12);
                    const liveBoost = b.liveBuildupUsd >= 1000 ? 1.35 : 1.0;
                    const zoneBoost = b.sources.has('zone') ? 1.2 : 1.0;
                    return (b.totalUsd * liveBoost * zoneBoost) / (1 + distAtr * 0.75);
                };

                nearBins.sort((a, b) => tacticalScore(b) - tacticalScore(a));
                const pickedTactical = nearBins.slice(0, 3);
                const leftoverNear = nearBins.slice(3);

                const macroPool = [...farBins, ...leftoverNear];
                macroPool.sort((a, b) => b.totalUsd - a.totalUsd);
                const pickedMacro = macroPool.slice(0, 2);

                return [
                    ...pickedTactical.map((bin) => ({ bin, tier: 'tactical' as const })),
                    ...pickedMacro.map((bin) => ({ bin, tier: 'macro' as const })),
                ];
            };

            const rawAbove: MergedBin[] = [];
            const rawBelow: MergedBin[] = [];
            for (const b of merged.values()) {
                if (b.side === 'short_sl') rawAbove.push(b);
                else rawBelow.push(b);
            }

            const topAbove = selectTieredClusters(rawAbove);
            const topBelow = selectTieredClusters(rawBelow);

            // Normalize intensity per tier so near-price tactical pockets remain crisp even when huge 24h pools exist
            let maxTacticalUsd = 1;
            let maxMacroUsd = 1;
            for (const item of [...topAbove, ...topBelow]) {
                if (item.tier === 'tactical') {
                    if (item.bin.totalUsd > maxTacticalUsd) maxTacticalUsd = item.bin.totalUsd;
                } else if (item.bin.totalUsd > maxMacroUsd) {
                    maxMacroUsd = item.bin.totalUsd;
                }
            }

            const toClusterLevel = (item: { bin: MergedBin; tier: 'tactical' | 'macro' }): StopLossClusterLevel => {
                const { bin: b, tier } = item;
                const price = b.weightedPriceSum / Math.max(b.totalUsd, 1e-12);
                const distPx = Math.abs(price - currentPrice);
                const distPct = (distPx / currentPrice) * 100;
                const tierMax = tier === 'tactical' ? maxTacticalUsd : maxMacroUsd;
                const intensity = Math.round(
                    clamp(
                        (tier === 'tactical' ? 32 : 20) + (b.totalUsd / Math.max(tierMax, 1)) * (tier === 'tactical' ? 68 : 80),
                        20,
                        100
                    )
                );
                const sourceList = Array.from(b.sources);
                if (sourceList.length > 1) {
                    sourceList.push('hybrid');
                }
                const estUsd = Math.round(b.totalUsd);
                const liveUsd = Math.round(b.liveBuildupUsd);
                const sideTitle = b.side === 'short_sl' ? 'Est. SHORT SL' : 'Est. LONG SL';
                return {
                    id: `${b.side}:${Math.round(price / binSize)}`,
                    side: b.side,
                    price,
                    bandTop: price + binSize * 0.5,
                    bandBottom: Math.max(0, price - binSize * 0.5),
                    estimatedUsd: estUsd,
                    liveBuildupUsd: liveUsd,
                    intensity,
                    distPct: Number(distPct.toFixed(2)),
                    sources: sourceList,
                    label: `${sideTitle} · ${formatCompactUsd(estUsd)}`,
                    buildupLabel: liveUsd >= 1000 ? `+${formatCompactUsd(liveUsd)} ↑` : undefined,
                    tier,
                    isApproaching: distPx <= approachingRadiusPx,
                };
            };

            const aboveClusters = topAbove.map(toClusterLevel).sort((a, b) => a.distPct - b.distPct);
            const belowClusters = topBelow.map(toClusterLevel).sort((a, b) => a.distPct - b.distPct);

            let totalAboveUsd = 0;
            let liveBuildupAboveUsd = 0;
            for (const c of aboveClusters) {
                totalAboveUsd += c.estimatedUsd;
                liveBuildupAboveUsd += c.liveBuildupUsd;
            }

            let totalBelowUsd = 0;
            let liveBuildupBelowUsd = 0;
            for (const c of belowClusters) {
                totalBelowUsd += c.estimatedUsd;
                liveBuildupBelowUsd += c.liveBuildupUsd;
            }

            const rawRatio =
                totalAboveUsd > 0 && totalBelowUsd > 0
                    ? clamp(totalAboveUsd / Math.max(totalBelowUsd, 1), 0.05, 20)
                    : 1;
            const imbalanceRatio = Number(rawRatio.toFixed(2));
            const magnetDirection: 'ABOVE' | 'BELOW' | 'BALANCED' =
                imbalanceRatio >= 1.25 ? 'ABOVE' : imbalanceRatio <= 0.80 ? 'BELOW' : 'BALANCED';
            const magnetLabel =
                magnetDirection === 'ABOVE'
                    ? `🧲 Est. SL Pull: UP (${imbalanceRatio.toFixed(2)}x)`
                    : magnetDirection === 'BELOW'
                        ? `🧲 Est. SL Pull: DN (${(1 / Math.max(imbalanceRatio, 0.01)).toFixed(2)}x)`
                        : '🧲 Est. SL: BALANCED';

            prevAboveClusters = aboveClusters;
            prevBelowClusters = belowClusters;

            const sweepsCopy = recentSweeps.slice();
            return {
                currentPrice,
                aboveClusters,
                belowClusters,
                nearestAbove: aboveClusters.length > 0 ? aboveClusters[0] : null,
                nearestBelow: belowClusters.length > 0 ? belowClusters[0] : null,
                totalAboveUsd: Math.round(totalAboveUsd),
                totalBelowUsd: Math.round(totalBelowUsd),
                liveBuildupAboveUsd: Math.round(liveBuildupAboveUsd),
                liveBuildupBelowUsd: Math.round(liveBuildupBelowUsd),
                imbalanceRatio,
                magnetDirection,
                magnetLabel,
                recentSweeps: sweepsCopy,
                latestSweep: sweepsCopy.length > 0 ? sweepsCopy[sweepsCopy.length - 1] : null,
                hasLiquidationFusion,
                updatedAt: now,
            };
        },

        reset() {
            buildupBins.clear();
            prevAboveClusters = [];
            prevBelowClusters = [];
            recentSweeps = [];
        },
    };
}
