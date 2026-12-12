/**
 * Modular Visual Premium Helpers for L2 Liquidity Heatmap
 * =======================================================
 * Pure, zero-DOM utilities powering:
 *   1. Live Order Pulse & Ghost Trail (+Added glow / -Pulled fade)
 *   2. Bid/Ask Dominance Gauge & Spread Equilibrium
 *   3. Top Whale Wall Laser Rays with % Distance
 *   4. Smart Absorption Halo Collision Detection (Trades x Resting Walls)
 */

import type { HeatmapLevel } from '../components/features/market/LiquidityHeatmapRenderer';

export interface LadderPulseEvent {
    price: number;
    type: 'bid' | 'ask';
    kind: 'added' | 'pulled';
    deltaUsd: number;
    notional: number;
    tsMs: number;
}

export interface ActiveLadderPulse extends LadderPulseEvent {
    ageFrac: number; // 0.0 (fresh) -> 1.0 (expiring)
}

export interface WhaleRayTarget {
    price: number;
    type: 'bid' | 'ask';
    notional: number;
    intensity: number;
    distPct: number;
}

export interface BidAskDominanceStats {
    bidUsd: number;
    askUsd: number;
    bidPct: number;
    askPct: number;
    bestBid: number;
    bestAsk: number;
}

export interface AbsorptionHaloEvent {
    price: number;
    notional: number;
    isBuy: boolean;
    ageFrac: number;
}

export const PULSE_TTL_MS = 2400;

export class LadderPulseTracker {
    private prevLevels = new Map<string, { price: number; type: 'bid' | 'ask'; notional: number }>();
    private activePulses = new Map<string, LadderPulseEvent>();
    private initialized = false;

    reset(): void {
        this.prevLevels.clear();
        this.activePulses.clear();
        this.initialized = false;
    }

    ingest(levels: HeatmapLevel[], bucketSize: number, nowMs: number): boolean {
        if (!levels || levels.length === 0) return false;
        const step = bucketSize > 0 ? bucketSize : Math.max(levels[0].price * 0.0008, 1e-8);
        const curMap = new Map<string, { price: number; type: 'bid' | 'ask'; notional: number }>();

        for (let i = 0; i < levels.length; i++) {
            const lv = levels[i];
            if (!lv || lv.volume <= 0 || lv.price <= 0) continue;
            const snapped = Math.round(lv.price / step) * step;
            const key = `${lv.type}:${snapped.toFixed(6)}`;
            const notUsd = lv.notional || lv.price * lv.volume;
            const ex = curMap.get(key);
            if (ex) {
                ex.notional += notUsd;
            } else {
                curMap.set(key, { price: snapped, type: lv.type, notional: notUsd });
            }
        }

        if (!this.initialized) {
            this.prevLevels = curMap;
            this.initialized = true;
            return false;
        }

        // Dynamic significance floor based on P40 level notional so whale additions/pulls stand out cleanly
        const notionals = Array.from(curMap.values())
            .map((v) => v.notional)
            .sort((a, b) => a - b);
        const p40Usd = notionals.length > 0 ? notionals[Math.floor((notionals.length - 1) * 0.4)] : 10000;
        const minSignificantDelta = Math.max(15000, p40Usd * 1.6);
        let addedAny = false;

        curMap.forEach((cur, key) => {
            const prev = this.prevLevels.get(key);
            const prevUsd = prev ? prev.notional : 0;
            const delta = cur.notional - prevUsd;
            if (delta >= minSignificantDelta && (!prev || delta >= prevUsd * 0.35)) {
                this.activePulses.set(key, {
                    price: cur.price,
                    type: cur.type,
                    kind: 'added',
                    deltaUsd: delta,
                    notional: cur.notional,
                    tsMs: nowMs,
                });
                addedAny = true;
            }
        });

        this.prevLevels.forEach((prev, key) => {
            const cur = curMap.get(key);
            const curUsd = cur ? cur.notional : 0;
            const delta = curUsd - prev.notional;
            if (delta <= -minSignificantDelta && delta <= -prev.notional * 0.45) {
                this.activePulses.set(key, {
                    price: prev.price,
                    type: prev.type,
                    kind: 'pulled',
                    deltaUsd: delta,
                    notional: prev.notional,
                    tsMs: nowMs,
                });
                addedAny = true;
            }
        });

        this.prevLevels = curMap;

        // Prune expired pulses
        this.activePulses.forEach((ev, k) => {
            if (nowMs - ev.tsMs > PULSE_TTL_MS) {
                this.activePulses.delete(k);
            }
        });

        return addedAny;
    }

    getActivePulses(nowMs: number): ActiveLadderPulse[] {
        const out: ActiveLadderPulse[] = [];
        this.activePulses.forEach((ev, k) => {
            const age = nowMs - ev.tsMs;
            if (age > PULSE_TTL_MS || age < 0) {
                this.activePulses.delete(k);
                return;
            }
            out.push({
                ...ev,
                ageFrac: Math.min(1, age / PULSE_TTL_MS),
            });
        });
        out.sort((a, b) => Math.abs(b.deltaUsd) - Math.abs(a.deltaUsd));
        return out.slice(0, 14);
    }
}

export function computeBidAskDominance(levels: HeatmapLevel[]): BidAskDominanceStats | null {
    if (!levels || levels.length === 0) return null;
    let bidUsd = 0;
    let askUsd = 0;
    let bestBid = 0;
    let bestAsk = Infinity;

    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i];
        if (!lv || lv.volume <= 0 || lv.price <= 0) continue;
        const notUsd = lv.notional || lv.price * lv.volume;
        if (lv.type === 'bid') {
            bidUsd += notUsd;
            if (lv.price > bestBid) bestBid = lv.price;
        } else {
            askUsd += notUsd;
            if (lv.price < bestAsk) bestAsk = lv.price;
        }
    }

    const total = bidUsd + askUsd;
    if (total <= 0) return null;
    const bidPct = Math.round((bidUsd / total) * 100);
    return {
        bidUsd,
        askUsd,
        bidPct,
        askPct: 100 - bidPct,
        bestBid,
        bestAsk: Number.isFinite(bestAsk) ? bestAsk : 0,
    };
}

export function selectTopWhaleRays(
    levels: HeatmapLevel[],
    effNormCap: number,
    refMidPrice: number
): WhaleRayTarget[] {
    if (!levels || levels.length === 0 || effNormCap <= 0) return [];
    const bids: WhaleRayTarget[] = [];
    const asks: WhaleRayTarget[] = [];

    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i];
        if (!lv || lv.volume <= 0 || lv.price <= 0) continue;
        const intensity = Math.min(1, lv.volume / effNormCap);
        if (intensity < 0.52) continue;
        const notional = lv.notional || lv.price * lv.volume;
        const distPct = refMidPrice > 0 ? ((lv.price - refMidPrice) / refMidPrice) * 100 : 0;
        const item: WhaleRayTarget = {
            price: lv.price,
            type: lv.type,
            notional,
            intensity,
            distPct,
        };
        if (lv.type === 'bid') bids.push(item);
        else asks.push(item);
    }

    bids.sort((a, b) => b.notional - a.notional);
    asks.sort((a, b) => b.notional - a.notional);
    return [...asks.slice(0, 2), ...bids.slice(0, 2)];
}

export function findAbsorptionCollisions(
    bubbles: Array<{ tsMs: number; price: number; notional: number; isBuy: boolean }>,
    ladderLevels: HeatmapLevel[],
    effNormCap: number,
    bucketSize: number,
    nowMs: number
): AbsorptionHaloEvent[] {
    if (!bubbles || bubbles.length === 0 || !ladderLevels || ladderLevels.length === 0 || effNormCap <= 0) {
        return [];
    }
    const tol = Math.max(bucketSize * 2.2, ladderLevels[0].price * 0.0018);
    const strongWalls: HeatmapLevel[] = [];
    for (let i = 0; i < ladderLevels.length; i++) {
        const lv = ladderLevels[i];
        if (lv.volume / effNormCap >= 0.48) strongWalls.push(lv);
    }
    if (strongWalls.length === 0) return [];

    const out: AbsorptionHaloEvent[] = [];
    const windowMs = 12000;
    for (let b = bubbles.length - 1; b >= 0 && out.length < 3; b--) {
        const bub = bubbles[b];
        const age = nowMs - bub.tsMs;
        if (age < 0 || age > windowMs) continue;
        if (bub.notional < 20000) continue;

        const targetSide = bub.isBuy ? 'ask' : 'bid';
        const hit = strongWalls.some(
            (w) => w.type === targetSide && Math.abs(w.price - bub.price) <= tol
        );
        if (hit && !out.some((o) => Math.abs(o.price - bub.price) <= tol)) {
            out.push({
                price: bub.price,
                notional: bub.notional,
                isBuy: bub.isBuy,
                ageFrac: Math.min(1, age / windowMs),
            });
        }
    }
    return out;
}
