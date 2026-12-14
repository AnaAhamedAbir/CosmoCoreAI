import React, { useEffect, useRef, useState } from 'react';
import { subscribeLiveTradeBatch, type TradeTickEvent } from '@/services/liveMarketHub';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import {
    createLiveOrderFlowForceEngine,
    type LiveForceOrderBookLevel,
    type LiveForceTradeSample,
    type LiveOrderFlowForceSnapshot,
    type LiveZoneContextInput,
} from '@/utils/liveOrderFlowForce';

export interface UseLiveOrderFlowForceParams {
    enabled: boolean;
    symbol: string;
    exchange: string;
    liveOrderbookRef: React.MutableRefObject<{ bids: any[]; asks: any[]; walls?: any[] }>;
    currentPriceRef: React.MutableRefObject<number>;
    atrRef?: React.MutableRefObject<number>;
    zoneContextRef?: React.MutableRefObject<LiveZoneContextInput | null>;
    liveCandleRef?: React.MutableRefObject<{ open?: number; high?: number; low?: number; close?: number } | null>;
    onCanvasUpdate?: () => void;
}

export interface UseLiveOrderFlowForceResult {
    liveForceRef: React.MutableRefObject<LiveOrderFlowForceSnapshot | null>;
    liveForceSnapshot: LiveOrderFlowForceSnapshot | null;
}

function normalizeBookLevels(raw: any[] | undefined): LiveForceOrderBookLevel[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const out: LiveForceOrderBookLevel[] = [];
    const limit = Math.min(raw.length, 120);
    for (let i = 0; i < limit; i++) {
        const row = raw[i];
        if (!row) continue;
        let price: number;
        let size: number;
        if (Array.isArray(row)) {
            price = Number(row[0]);
            size = Number(row[1]);
        } else {
            price = Number(row.price);
            size = Number(row.size ?? row.amount ?? row.qty ?? 0);
        }
        if (Number.isFinite(price) && price > 0 && Number.isFinite(size) && size > 0) {
            out.push({ price, size });
        }
    }
    return out;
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

/**
 * Real-Time Limit (L2 Depth) + Aggressive (@aggTrade) Trader Dominance Force Hook
 * - Evaluates at 4Hz (250ms PC / 500ms thermal guard) into `liveForceRef` + triggers canvas redraw with zero React re-renders.
 * - Throttles React HUD state updates to ~500ms (900ms thermal guard) and only emits on material score/regime shifts.
 */
export function useLiveOrderFlowForce({
    enabled,
    symbol,
    exchange,
    liveOrderbookRef,
    currentPriceRef,
    atrRef,
    zoneContextRef,
    liveCandleRef,
    onCanvasUpdate,
}: UseLiveOrderFlowForceParams): UseLiveOrderFlowForceResult {
    const liveForceRef = useRef<LiveOrderFlowForceSnapshot | null>(null);
    const [liveForceSnapshot, setLiveForceSnapshot] = useState<LiveOrderFlowForceSnapshot | null>(null);

    const onCanvasUpdateRef = useRef(onCanvasUpdate);
    onCanvasUpdateRef.current = onCanvasUpdate;

    const lastEmittedSnapshotRef = useRef<LiveOrderFlowForceSnapshot | null>(null);
    const lastReactEmitAtRef = useRef<number>(0);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            liveForceRef.current = null;
            lastEmittedSnapshotRef.current = null;
            lastReactEmitAtRef.current = 0;
            setLiveForceSnapshot(null);
            onCanvasUpdateRef.current?.();
            return;
        }

        const engine = createLiveOrderFlowForceEngine();
        liveForceRef.current = null;
        lastEmittedSnapshotRef.current = null;
        lastReactEmitAtRef.current = 0;
        setLiveForceSnapshot(null);

        let isCancelled = false;

        const unsubscribeTrades = subscribeLiveTradeBatch(symbol, exchange, (ticks) => {
            if (isCancelled) return;
            const nowMs = Date.now();
            const samples = mapTradeBatch(ticks, nowMs);
            if (samples.length > 0) {
                engine.pushTrades(samples, nowMs);
            }
        });

        const evaluateTick = () => {
            if (isCancelled) return;
            if (typeof document !== 'undefined' && document.hidden) return;

            const nowMs = Date.now();
            const ob = liveOrderbookRef.current;
            const bids = normalizeBookLevels(ob?.bids);
            const asks = normalizeBookLevels(ob?.asks);

            const liveCandle = liveCandleRef?.current;
            const liveCandleClose = Number(liveCandle?.close || 0);
            let refPrice = Number.isFinite(liveCandleClose) && liveCandleClose > 0
                ? liveCandleClose
                : Number(currentPriceRef.current || 0);
            if (!Number.isFinite(refPrice) || refPrice <= 0) {
                if (bids.length > 0 && asks.length > 0) {
                    refPrice = (bids[0].price + asks[0].price) / 2;
                } else if (bids.length > 0) {
                    refPrice = bids[0].price;
                } else if (asks.length > 0) {
                    refPrice = asks[0].price;
                }
            }

            if (!Number.isFinite(refPrice) || refPrice <= 0) return;

            const atrVal = atrRef?.current;
            const baseZoneCtx = zoneContextRef?.current ?? null;
            const freshZoneCtx: LiveZoneContextInput | null = baseZoneCtx
                ? {
                    ...baseZoneCtx,
                    candleOpen: Number.isFinite(Number(liveCandle?.open)) && Number(liveCandle?.open) > 0
                        ? Number(liveCandle?.open)
                        : baseZoneCtx.candleOpen,
                    candleHigh: Number.isFinite(Number(liveCandle?.high)) && Number(liveCandle?.high) > 0
                        ? Number(liveCandle?.high)
                        : baseZoneCtx.candleHigh,
                    candleLow: Number.isFinite(Number(liveCandle?.low)) && Number(liveCandle?.low) > 0
                        ? Number(liveCandle?.low)
                        : baseZoneCtx.candleLow,
                }
                : null;
            const snapshot = engine.evaluate({
                currentPrice: refPrice,
                bids,
                asks,
                atr: Number.isFinite(atrVal) && (atrVal as number) > 0 ? atrVal : undefined,
                nowMs,
                zoneContext: freshZoneCtx,
            });

            liveForceRef.current = snapshot;
            onCanvasUpdateRef.current?.();

            const reactMinGapMs = isThermalGuardActive() ? 900 : 500;
            const prev = lastEmittedSnapshotRef.current;
            const timeElapsed = nowMs - lastReactEmitAtRef.current;

            const isMaterialChange =
                !prev ||
                snapshot.regime !== prev.regime ||
                snapshot.sourceStatus !== prev.sourceStatus ||
                snapshot.psychology?.psychologyState !== prev.psychology?.psychologyState ||
                snapshot.psychology?.wallAction !== prev.psychology?.wallAction ||
                Math.abs((snapshot.psychology?.breakoutUpProb ?? 50) - (prev.psychology?.breakoutUpProb ?? 50)) >= 3 ||
                Math.abs(snapshot.netScore - prev.netScore) >= 2 ||
                Math.abs(snapshot.aggressiveScore - prev.aggressiveScore) >= 3 ||
                Math.abs(snapshot.limitScore - prev.limitScore) >= 3;

            if (isMaterialChange && (timeElapsed >= reactMinGapMs || !prev)) {
                lastEmittedSnapshotRef.current = snapshot;
                lastReactEmitAtRef.current = nowMs;
                setLiveForceSnapshot(snapshot);
            }
        };

        // Immediate initial evaluation so LMT depth shows without 250ms delay
        evaluateTick();

        const intervalMs = isThermalGuardActive() ? 500 : 250;
        const timerId = setInterval(evaluateTick, intervalMs);

        return () => {
            isCancelled = true;
            clearInterval(timerId);
            unsubscribeTrades();
            engine.reset();
            liveForceRef.current = null;
        };
    }, [enabled, symbol, exchange, liveOrderbookRef, currentPriceRef, atrRef, zoneContextRef, liveCandleRef]);

    return { liveForceRef, liveForceSnapshot };
}
