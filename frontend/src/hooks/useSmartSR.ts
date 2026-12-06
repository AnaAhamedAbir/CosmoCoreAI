import { useEffect, useState } from 'react';
import api from '@/services/api';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { SRLevel, WickSRResult } from '@/utils/indicators';

export interface SmartSRMeta {
    symbol: string;
    exchange: string;
    timeframe: string;
    mtf_timeframes: string[];
    lookback: number;
    min_touches: number;
    atr: number;
    tolerance: number;
    current_price: number;
    total_levels: number;
    active_count: number;
    flipped_count: number;
    nearest_resistance?: any;
    nearest_support?: any;
    rr_ratio?: number | null;
    orderbook_used?: boolean;
    plan_tier?: string;
    pro_unlocked?: boolean;
    entitlement_notice?: string;
}

export interface UseSmartSROptions {
    timeframe?: string;
    lookback?: number;
    minTouches?: number;
    atrPeriod?: number;
    atrMultiplier?: number;
    mtfTimeframes?: string[];
    includeOrderbook?: boolean;
    includeFlipped?: boolean;
    proUnlocked?: boolean;
}

const mapApiLevels = (rows: any[]): SRLevel[] => {
    if (!Array.isArray(rows)) return [];
    const mapped: SRLevel[] = [];
    for (const r of rows) {
        if (!r || !Number.isFinite(Number(r.price))) continue;
        mapped.push({
            price: Number(r.price),
            type: r.type === 'resistance' ? 'resistance' : 'support',
            originalType: r.original_type === 'resistance' ? 'resistance' : 'support',
            polarityFlipped: Boolean(r.polarity_flipped),
            touchCount: Number(r.touch_count || 0),
            rawTouches: Number(r.raw_touches || r.touch_count || 0),
            sweepCount: Number(r.sweep_count || 0),
            strength: (['weak', 'moderate', 'strong', 'ultra'].includes(String(r.strength))
                ? r.strength
                : 'moderate') as SRLevel['strength'],
            confluenceScore: Number(r.confluence_score || 0),
            volumeScore: Number(r.volume_score || 0),
            orderbookScore: Number(r.orderbook_score || 0),
            restingWallUsd: Number(r.resting_wall_usd || 0),
            timeframe: typeof r.timeframe === 'string' ? r.timeframe : undefined,
            mtfAligned: Boolean(r.mtf_aligned),
            mtfTimeframes: Array.isArray(r.mtf_timeframes) ? r.mtf_timeframes : undefined,
            startTime: r.start_time,
            endTime: r.end_time,
            zone: {
                top: Number(r.zone?.top ?? r.price),
                bottom: Number(r.zone?.bottom ?? r.price),
            },
            isBroken: Boolean(r.is_broken),
        });
    }
    return mapped;
};

export const useSmartSR = (
    symbol: string,
    exchange: string,
    enabled: boolean,
    options?: UseSmartSROptions,
) => {
    const proUnlocked = Boolean(options?.proUnlocked);
    const timeframe = proUnlocked ? (options?.timeframe || '15m') : '15m';
    const lookback = proUnlocked
        ? Math.max(50, Math.min(1000, Math.floor(Number(options?.lookback) || 300)))
        : Math.min(300, Math.max(50, Math.floor(Number(options?.lookback) || 300)));
    const minTouches = Math.max(2, Math.min(50, Math.floor(Number(options?.minTouches) || 3)));
    const atrPeriod = proUnlocked
        ? Math.max(2, Math.min(100, Math.floor(Number(options?.atrPeriod) || 14)))
        : 14;
    const atrMultiplier = proUnlocked
        ? Math.max(0.1, Math.min(3.0, Number(options?.atrMultiplier) || 0.5))
        : 0.5;
    const mtfKey = proUnlocked && Array.isArray(options?.mtfTimeframes)
        ? options!.mtfTimeframes.filter(Boolean).slice(0, 3).join(',')
        : '';
    const includeOrderbook = proUnlocked ? options?.includeOrderbook !== false : false;
    const includeFlipped = proUnlocked ? options?.includeFlipped !== false : false;

    const [smartSrData, setSmartSrData] = useState<WickSRResult | null>(null);
    const [smartSrMeta, setSmartSrMeta] = useState<SmartSRMeta | null>(null);
    const [smartSrLoading, setSmartSrLoading] = useState<boolean>(false);
    const [smartSrError, setSmartSrError] = useState<string | null>(null);

    useEffect(() => {
        if (!enabled || !symbol || !exchange) {
            setSmartSrData(null);
            setSmartSrMeta(null);
            setSmartSrLoading(false);
            setSmartSrError(null);
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        const fetchSmartSR = async (isInitial: boolean) => {
            if (isInitial) {
                setSmartSrLoading(true);
                setSmartSrError(null);
            }
            try {
                const res = await api.get('/advanced-metrics/smart-sr', {
                    params: {
                        symbol: symbol.toUpperCase(),
                        exchange,
                        timeframe,
                        lookback,
                        min_touches: minTouches,
                        atr_period: atrPeriod,
                        atr_multiplier: atrMultiplier,
                        ...(mtfKey ? { mtf_timeframes: mtfKey } : {}),
                        include_orderbook: includeOrderbook,
                        include_flipped: includeFlipped,
                    },
                    signal: controller.signal,
                });
                if (!isMounted) return;

                if (res.data?.status === 'success') {
                    setSmartSrData({ levels: mapApiLevels(res.data?.data || []) });
                    setSmartSrMeta(res.data?.meta || null);
                    setSmartSrError(null);
                } else {
                    setSmartSrError('Unexpected Smart S&R response.');
                }
            } catch (err: any) {
                if (!isMounted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                const detail = err?.response?.data?.detail || err?.message || 'Failed to load Smart S&R';
                setSmartSrError(String(detail));
            } finally {
                if (isMounted && isInitial) {
                    setSmartSrLoading(false);
                }
            }
        };

        void fetchSmartSR(true);

        const pollMs = isThermalGuardActive() ? 24000 : 14000;
        const timerId = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            void fetchSmartSR(false);
        }, pollMs);

        return () => {
            isMounted = false;
            controller.abort();
            clearInterval(timerId);
        };
    }, [
        enabled,
        symbol,
        exchange,
        timeframe,
        lookback,
        minTouches,
        atrPeriod,
        atrMultiplier,
        mtfKey,
        includeOrderbook,
        includeFlipped,
    ]);

    return { smartSrData, smartSrMeta, smartSrLoading, smartSrError };
};
