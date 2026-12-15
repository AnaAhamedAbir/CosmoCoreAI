import React, { useEffect, useRef, useState } from 'react';
import { subscribeLiveTradeBatch, type TradeTickEvent } from '@/services/liveMarketHub';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { LiveForceTradeSample } from '@/utils/liveOrderFlowForce';
import type { FootprintCandleData } from '@/components/features/market/FootprintRenderer';
import type { TradingZoneResult } from '@/utils/tradingZonePro';
import {
    createLiveFootprintClusterEngine,
    evaluateFootprintBreakout,
    type FootprintBreakoutVerdict,
} from '@/utils/footprintBreakoutEngine';

export interface UseFootprintBreakoutConfirmParams {
    enabled: boolean;
    symbol: string;
    exchange: string;
    interval: string;
    existingFootprintEnabled?: boolean;
    existingFootprintDataRef?: React.MutableRefObject<FootprintCandleData[]>;
    tradingZoneRef: React.MutableRefObject<TradingZoneResult | null>;
}

export interface UseFootprintBreakoutConfirmResult {
    footprintVerdictRef: React.MutableRefObject<FootprintBreakoutVerdict | null>;
    footprintVerdict: FootprintBreakoutVerdict | null;
}

const INTERVAL_SECONDS_MAP: Record<string, number> = {
    '1s': 1,
    '5s': 5,
    '15s': 15,
    '30s': 30,
    '1m': 60,
    '3m': 180,
    '5m': 300,
    '15m': 900,
    '30m': 1800,
    '45m': 2700,
    '1h': 3600,
    '2h': 7200,
    '4h': 14400,
    '6h': 21600,
    '12h': 43200,
    '1d': 86400,
    '1w': 604800,
};

export function intervalToSeconds(interval: string): number {
    if (!interval) return 60;
    const direct = INTERVAL_SECONDS_MAP[interval] ?? INTERVAL_SECONDS_MAP[interval.toLowerCase()];
    if (direct) return direct;
    const match = /^(\d+)([smhdwM])$/.exec(interval.trim());
    if (!match) return 60;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return 60;
    const unit = match[2];
    if (unit === 's') return value;
    if (unit === 'm') return value * 60;
    if (unit === 'h') return value * 3600;
    if (unit === 'd') return value * 86400;
    if (unit === 'w') return value * 604800;
    if (unit === 'M') return value * 2592000;
    return 60;
}

const normSec = (t: number): number => (t > 10_000_000_000 ? Math.floor(t / 1000) : Math.floor(t));

function mapTradeBatch(ticks: TradeTickEvent[], fallbackNowMs: number): LiveForceTradeSample[] {
    if (!Array.isArray(ticks) || ticks.length === 0) return [];
    const out: LiveForceTradeSample[] = [];
    for (let i = 0; i < ticks.length; i++) {
        const t = ticks[i];
        if (!t) continue;
        const price = Number(t.price);
        const qty = Number(t.quantity ?? t.volume ?? 0);
        if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
        const side: 'buy' | 'sell' =
            t.side === 'buy' || t.side === 'sell'
                ? t.side
                : t.isBuyerMaker
                    ? 'sell'
                    : 'buy';
        const rawTs = Number(t.timestamp || 0);
        const timestampMs =
            Number.isFinite(rawTs) && rawTs > 0
                ? rawTs < 10_000_000_000
                    ? rawTs * 1000
                    : rawTs
                : fallbackNowMs;
        out.push({ price, qty, side, timestampMs });
    }
    return out;
}

function mergeRealFootprintCandles(
    liveBars: FootprintCandleData[],
    existingBars: FootprintCandleData[] | undefined,
    referencePrice?: number
): FootprintCandleData[] {
    const byTime = new Map<number, FootprintCandleData>();
    const hasRefPrice = Number.isFinite(referencePrice) && (referencePrice as number) > 0;

    if (Array.isArray(existingBars) && existingBars.length > 0) {
        const startIdx = Math.max(0, existingBars.length - 6);
        for (let i = startIdx; i < existingBars.length; i++) {
            const bar = existingBars[i];
            if (!bar || bar.isRealCluster !== true || !Array.isArray(bar.ticks) || bar.ticks.length < 2) continue;
            if (hasRefPrice) {
                const barPx = Number(bar.close || bar.pocPrice || 0);
                if (!Number.isFinite(barPx) || barPx <= 0 || Math.abs(barPx - (referencePrice as number)) / (referencePrice as number) > 0.35) {
                    continue;
                }
            }
            const sec = normSec(Number(bar.time));
            if (Number.isFinite(sec) && sec > 0) {
                byTime.set(sec, bar.time === sec ? bar : { ...bar, time: sec });
            }
        }
    }

    if (Array.isArray(liveBars) && liveBars.length > 0) {
        for (let i = 0; i < liveBars.length; i++) {
            const bar = liveBars[i];
            if (!bar || bar.isRealCluster !== true || !Array.isArray(bar.ticks) || bar.ticks.length < 2) continue;
            const sec = normSec(Number(bar.time));
            if (!Number.isFinite(sec) || sec <= 0) continue;
            const prev = byTime.get(sec);
            // Prefer whichever real cluster has higher accumulated volume for the same candle bucket
            if (!prev || Number(bar.totalVolume || 0) >= Number(prev.totalVolume || 0)) {
                byTime.set(sec, bar.time === sec ? bar : { ...bar, time: sec });
            }
        }
    }

    if (byTime.size === 0) return [];
    const sorted = Array.from(byTime.values()).sort((a, b) => Number(a.time) - Number(b.time));
    return sorted.length > 6 ? sorted.slice(-6) : sorted;
}

function isMaterialVerdictShift(
    prev: FootprintBreakoutVerdict | null,
    next: FootprintBreakoutVerdict | null
): boolean {
    if (prev === null && next === null) return false;
    if (prev === null || next === null) return true;
    if (prev.verdict !== next.verdict) return true;
    if (prev.pocPosition !== next.pocPosition) return true;
    if (prev.stackedBuyCount !== next.stackedBuyCount) return true;
    if (prev.stackedSellCount !== next.stackedSellCount) return true;
    if (Math.abs(next.deltaFinishPct - prev.deltaFinishPct) >= 5) return true;
    if ((prev.retestAnchorPrice ?? 0) !== (next.retestAnchorPrice ?? 0)) return true;
    if (prev.hasUnfinishedHigh !== next.hasUnfinishedHigh) return true;
    if (prev.hasUnfinishedLow !== next.hasUnfinishedLow) return true;
    if (prev.vetoBreakout !== next.vetoBreakout || prev.vetoBreakdown !== next.vetoBreakdown) return true;
    return false;
}

/**
 * Lightweight 3-Bar Live Footprint X-Ray Breakout Confirmation Hook
 * - Zero overhead / zero subscriptions when disabled.
 * - Subscribes to live `@aggTrade` batches to maintain real 3-bar tick clusters even when Footprint overlay is OFF.
 * - Opportunistically merges any real recorded bars from `existingFootprintDataRef` when Footprint overlay is ON.
 * - Evaluates at 750ms (1200ms thermal guard) and only emits React state on material verdict changes.
 */
export function useFootprintBreakoutConfirm({
    enabled,
    symbol,
    exchange,
    interval,
    existingFootprintEnabled = true,
    existingFootprintDataRef,
    tradingZoneRef,
}: UseFootprintBreakoutConfirmParams): UseFootprintBreakoutConfirmResult {
    const footprintVerdictRef = useRef<FootprintBreakoutVerdict | null>(null);
    const [footprintVerdict, setFootprintVerdict] = useState<FootprintBreakoutVerdict | null>(null);
    const lastEmittedRef = useRef<FootprintBreakoutVerdict | null>(null);
    const existingFpEnabledRef = useRef<boolean>(existingFootprintEnabled);
    existingFpEnabledRef.current = existingFootprintEnabled;

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            footprintVerdictRef.current = null;
            lastEmittedRef.current = null;
            setFootprintVerdict(null);
            return;
        }

        const barDurationSec = intervalToSeconds(interval);
        const engine = createLiveFootprintClusterEngine(3);
        footprintVerdictRef.current = null;
        lastEmittedRef.current = null;
        setFootprintVerdict(null);

        let isCancelled = false;

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks) => {
            if (isCancelled) return;
            const samples = mapTradeBatch(ticks, Date.now());
            if (samples.length > 0) {
                engine.ingestTrades(samples, barDurationSec);
            }
        });

        const evaluateTick = () => {
            if (isCancelled) return;
            if (typeof document !== 'undefined' && document.hidden) return;

            const tz = tradingZoneRef.current;
            const mergedCandles = mergeRealFootprintCandles(
                engine.getRecentCandles(),
                existingFpEnabledRef.current ? existingFootprintDataRef?.current : undefined,
                tz?.currentPrice
            );
            const verdict =
                mergedCandles.length > 0
                    ? evaluateFootprintBreakout({
                        footprintCandles: mergedCandles,
                        zoneState: tz?.state || 'CONSOLIDATING',
                        activeZone: tz?.activeZone || null,
                        evaluatedBarTime: tz?.evaluatedBarTime,
                        nowMs: Date.now(),
                    })
                    : null;

            footprintVerdictRef.current = verdict;

            if (isMaterialVerdictShift(lastEmittedRef.current, verdict)) {
                lastEmittedRef.current = verdict;
                setFootprintVerdict(verdict);
            }
        };

        evaluateTick();

        const intervalMs = isThermalGuardActive() ? 1200 : 750;
        const timerId = setInterval(evaluateTick, intervalMs);

        return () => {
            isCancelled = true;
            clearInterval(timerId);
            unsubscribeTrades();
            engine.reset();
            footprintVerdictRef.current = null;
            lastEmittedRef.current = null;
        };
    }, [
        enabled,
        symbol,
        exchange,
        interval,
        existingFootprintDataRef,
        tradingZoneRef,
    ]);

    return { footprintVerdictRef, footprintVerdict };
}
