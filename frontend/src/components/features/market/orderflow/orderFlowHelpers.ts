import { intervalToMs } from '@/utils/candleTime';

/** Convert chart interval string (e.g. "1m", "15m", "1h") into milliseconds. */
export const parseIntervalToMs = (interval: string): number => intervalToMs(interval);

/** Format a numeric market price with adaptive decimal precision. */
export const formatDisplayPrice = (price: number | undefined | null): string => {
    if (price === undefined || price === null || !Number.isFinite(price)) return '---';
    const abs = Math.abs(price);
    if (abs === 0) return '0.00';
    if (abs < 0.000001) return price.toFixed(12);
    if (abs < 0.00001) return price.toFixed(10);
    if (abs < 0.0001) return price.toFixed(8);
    if (abs < 0.001) return price.toFixed(7);
    if (abs < 1) return price.toFixed(5);
    if (abs < 10) return price.toFixed(4);
    return price.toFixed(2);
};

/** Schedule a staggered polling interval so multiple split charts do not spike simultaneously. */
export const startStaggeredInterval = (fn: () => void, intervalMs: number, staggerMs: number): (() => void) => {
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const startTimer = setTimeout(() => {
        fn();
        intervalId = setInterval(fn, intervalMs);
    }, Math.max(0, staggerMs));
    return () => {
        clearTimeout(startTimer);
        if (intervalId) clearInterval(intervalId);
    };
};

/** Compute adaptive price grouping buckets for L2 OrderBook based on reference price scale. */
export const getAdaptiveBuckets = (refPrice: number): number[] => {
    if (!Number.isFinite(refPrice) || refPrice <= 0) return [0, 10, 25, 50, 100, 500];
    if (refPrice >= 10000) return [0, 5, 10, 25, 50, 100];
    if (refPrice >= 500) return [0, 0.5, 1, 2.5, 5, 10];
    if (refPrice >= 10) return [0, 0.05, 0.1, 0.25, 0.5, 1];
    if (refPrice >= 1) return [0, 0.001, 0.005, 0.01, 0.05, 0.1];
    if (refPrice >= 0.01) return [0, 0.0001, 0.0005, 0.001, 0.005, 0.01];
    return [0, 0.0000001, 0.0000005, 0.000001, 0.000005];
};

export interface ChartDragBracketEntry {
    chartId: string;
    symbol: string;
    start: (type: any) => void;
    move: (type: any, clientX: number, clientY: number) => number | null;
    end: (type: any, clientX: number, clientY: number) => { inChart: boolean; price: number | null };
    clearGhost: () => void;
    containsPoint: (clientX: number, clientY: number) => boolean;
}

/**
 * Shared singleton registry mapping active split chart IDs to their imperative
 * bracket-drag handlers (preserves zero-lag pointer dragging from ManualTradeModal).
 */
export const chartDragBracketRegistry = new Map<string, ChartDragBracketEntry>();

export interface ChartConfig {
    id: string;
    symbol: string;
    exchange: string;
    interval: string;
}

export const EXTRA_CHART_SLOTS = ['chart-2', 'chart-3', 'chart-4'] as const;
