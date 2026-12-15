import React, { useEffect, useRef, useState } from 'react';
import { subscribeLiveTradeBatch, type TradeTickEvent } from '@/services/liveMarketHub';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { LiveForceTradeSample, LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';
import {
    createStopLossClusterEngine,
    type StopLossClusterMap,
} from '@/utils/stopLossClusterModel';

export interface UseStopLossClustersParams {
    enabled: boolean;
    symbol: string;
    exchange: string;
    candlesRef: React.MutableRefObject<any[]>;
    liveCandleRef: React.MutableRefObject<any>;
    currentPriceRef: React.MutableRefObject<number>;
    atrRef: React.MutableRefObject<number>;
    activeZoneRef: React.MutableRefObject<{
        top: number;
        bottom: number;
        equilibrium?: number;
        poc?: number;
    } | null>;
    liquidationPoolsRef: React.MutableRefObject<any[] | null>;
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null>;
    onCanvasUpdate?: () => void;
}

export interface UseStopLossClustersResult {
    slClustersRef: React.MutableRefObject<StopLossClusterMap | null>;
    slClusterMap: StopLossClusterMap | null;
}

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

function isMaterialClusterShift(prev: StopLossClusterMap | null, next: StopLossClusterMap): boolean {
    if (!prev) return true;
    if (prev.magnetDirection !== next.magnetDirection) return true;
    if (prev.hasLiquidationFusion !== next.hasLiquidationFusion) return true;
    if (prev.latestSweep?.id !== next.latestSweep?.id) return true;
    if (prev.latestSweep?.classification !== next.latestSweep?.classification) return true;
    if ((prev.nearestAbove?.price ?? 0) !== (next.nearestAbove?.price ?? 0)) return true;
    if ((prev.nearestBelow?.price ?? 0) !== (next.nearestBelow?.price ?? 0)) return true;

    const aboveDiff = Math.abs(next.totalAboveUsd - prev.totalAboveUsd) / Math.max(prev.totalAboveUsd, 1000);
    if (aboveDiff >= 0.05) return true;
    const belowDiff = Math.abs(next.totalBelowUsd - prev.totalBelowUsd) / Math.max(prev.totalBelowUsd, 1000);
    if (belowDiff >= 0.05) return true;

    const buildupAboveDiff = Math.abs(next.liveBuildupAboveUsd - prev.liveBuildupAboveUsd) / Math.max(prev.liveBuildupAboveUsd, 1000);
    if (buildupAboveDiff >= 0.15) return true;
    const buildupBelowDiff = Math.abs(next.liveBuildupBelowUsd - prev.liveBuildupBelowUsd) / Math.max(prev.liveBuildupBelowUsd, 1000);
    if (buildupBelowDiff >= 0.15) return true;

    return false;
}

/**
 * Real-Time Hybrid Stop-Loss Cluster Hook (Structural + Zone + Live Tape Build-Up + Liquidation Pools)
 * - Ingests live `@aggTrade` batches immediately into opposite-side build-up bins.
 * - Evaluates at 500ms (900ms thermal guard) into `slClustersRef` + triggers canvas redraw with zero React re-renders.
 * - Throttles React HUD state updates to >= 1000ms on material shifts only.
 */
export function useStopLossClusters({
    enabled,
    symbol,
    exchange,
    candlesRef,
    liveCandleRef,
    currentPriceRef,
    atrRef,
    activeZoneRef,
    liquidationPoolsRef,
    liveForceRef,
    onCanvasUpdate,
}: UseStopLossClustersParams): UseStopLossClustersResult {
    const slClustersRef = useRef<StopLossClusterMap | null>(null);
    const [slClusterMap, setSlClusterMap] = useState<StopLossClusterMap | null>(null);

    const onCanvasUpdateRef = useRef(onCanvasUpdate);
    onCanvasUpdateRef.current = onCanvasUpdate;

    const lastEmittedRef = useRef<StopLossClusterMap | null>(null);
    const lastReactEmitAtRef = useRef<number>(0);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            slClustersRef.current = null;
            lastEmittedRef.current = null;
            lastReactEmitAtRef.current = 0;
            setSlClusterMap(null);
            onCanvasUpdateRef.current?.();
            return;
        }

        const engine = createStopLossClusterEngine();
        slClustersRef.current = null;
        lastEmittedRef.current = null;
        lastReactEmitAtRef.current = 0;
        setSlClusterMap(null);

        let isCancelled = false;

        const resolvePrice = (): number => {
            const p = Number(currentPriceRef.current || 0);
            if (Number.isFinite(p) && p > 0) return p;
            const lc = Number(liveCandleRef.current?.close || 0);
            if (Number.isFinite(lc) && lc > 0) return lc;
            const arr = candlesRef.current;
            if (Array.isArray(arr) && arr.length > 0) {
                const lastC = Number(arr[arr.length - 1]?.close || 0);
                if (Number.isFinite(lastC) && lastC > 0) return lastC;
            }
            return 0;
        };

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks) => {
            if (isCancelled) return;
            const refPrice = resolvePrice();
            if (refPrice <= 0) return;
            const nowMs = Date.now();
            const samples = mapTradeBatch(ticks, nowMs);
            if (samples.length > 0) {
                const atr = Number(atrRef.current || 0);
                engine.ingestTrades(samples, refPrice, Number.isFinite(atr) && atr > 0 ? atr : 0, nowMs);
            }
        });

        const evaluateTick = () => {
            if (isCancelled) return;
            if (typeof document !== 'undefined' && document.hidden) return;

            const refPrice = resolvePrice();
            if (refPrice <= 0) return;

            const candles = Array.isArray(candlesRef.current) ? candlesRef.current : [];
            if (candles.length < 5) return;

            const nowMs = Date.now();
            const atr = Number(atrRef.current || 0);
            const map = engine.evaluate({
                candles,
                currentPrice: refPrice,
                atr: Number.isFinite(atr) && atr > 0 ? atr : 0,
                activeZone: activeZoneRef.current,
                liquidationPools: liquidationPoolsRef.current,
                liveForce: liveForceRef.current,
                nowMs,
            });

            slClustersRef.current = map;
            onCanvasUpdateRef.current?.();

            const reactMinGapMs = isThermalGuardActive() ? 1500 : 1000;
            const elapsed = nowMs - lastReactEmitAtRef.current;
            const prev = lastEmittedRef.current;

            if ((!prev || elapsed >= reactMinGapMs) && isMaterialClusterShift(prev, map)) {
                lastEmittedRef.current = map;
                lastReactEmitAtRef.current = nowMs;
                setSlClusterMap(map);
            }
        };

        evaluateTick();

        const intervalMs = isThermalGuardActive() ? 900 : 500;
        const timerId = setInterval(evaluateTick, intervalMs);

        return () => {
            isCancelled = true;
            clearInterval(timerId);
            unsubscribeTrades();
            engine.reset();
            slClustersRef.current = null;
        };
    }, [
        enabled,
        symbol,
        exchange,
        candlesRef,
        liveCandleRef,
        currentPriceRef,
        atrRef,
        activeZoneRef,
        liquidationPoolsRef,
        liveForceRef,
    ]);

    return { slClustersRef, slClusterMap };
}
