import { useState, useEffect } from 'react';
import api from '../services/api';
import { AdvancedMetricsSettings } from './useAdvancedMetricsSettings';
import { useDeltaProfile, UseDeltaProfileOptions } from './useDeltaProfile';
import { useFootprintImbalances } from './useFootprintImbalances';
import { useTradeBubbles } from './useTradeBubbles';
import { useSpoofingDetection } from './useSpoofingDetection';
import { useAnchoredVwap } from './useAnchoredVwap';
import { useOibOscillator } from './useOibOscillator';

export const useAdvancedMetrics = (
    symbol: string,
    exchange: string,
    interval: string,
    settings: AdvancedMetricsSettings,
    deltaProfileOptions?: Omit<UseDeltaProfileOptions, 'scope' | 'tickMult'>
) => {
    const [tpoData, setTpoData] = useState<any>(null);
    const [divergenceData, setDivergenceData] = useState<any[]>([]);

    const {
        deltaProfile,
        deltaProfileMeta,
        deltaProfileLoading,
        deltaProfileError,
        watchedFlipPrices,
        armDeltaFlipAlert,
        clearDeltaFlipAlerts,
    } = useDeltaProfile(symbol, exchange, interval, Boolean(settings.showDeltaProfile), 120, {
        scope: settings.deltaProfileScope || 'rolling',
        tickMult: settings.deltaProfileTickMult || 0,
        visibleRange: deltaProfileOptions?.visibleRange,
        proUnlocked: deltaProfileOptions?.proUnlocked,
        onDeltaFlipAlert: deltaProfileOptions?.onDeltaFlipAlert,
    });

    const {
        footprintData,
        footprintStackedZones,
        footprintMeta,
        footprintLoading,
        footprintError,
    } = useFootprintImbalances(symbol, exchange, interval, Boolean(settings.showFootprintImbalance), 120, {
        imbalanceRatio: settings.footprintImbalanceRatio || 3.0,
        stackedCount: settings.footprintStackedCount || 3,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        tradeBubbles,
        tradeBubblesMeta,
        tradeBubblesLoading,
        tradeBubblesError,
    } = useTradeBubbles(symbol, exchange, interval, Boolean(settings.showTradeBubbles), 1000, {
        percentile: settings.tradeBubblePercentile || 95,
        minNotionalUsd: settings.tradeBubbleMinNotional || 0,
        clusterSweeps: settings.tradeBubbleClusterSweeps !== false,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        spoofingData,
        spoofingMeta,
        spoofingLoading,
        spoofingError,
    } = useSpoofingDetection(symbol, exchange, interval || '5m', Boolean(settings.showSpoofingDetection), {
        minNotionalUsd: settings.spoofMinNotional || 0,
        maxLifetimeSec: settings.spoofMaxLifetimeSec || 8,
        viewMode: settings.spoofViewMode || 'all',
        detectLayering: settings.spoofDetectLayering !== false,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        vwapData,
        vwapMeta,
        vwapLoading,
        vwapError,
    } = useAnchoredVwap(symbol, exchange, interval || '5m', Boolean(settings.showAnchoredVWAP), {
        anchorMode: settings.anchoredVwapAnchorMode || 'daily',
        customAnchorTime: settings.anchoredVwapCustomTime ?? null,
        sdMult1: settings.anchoredVwapBandMult1 || 1.0,
        sdMult2: settings.anchoredVwapBandMult2 || 2.0,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        oibData,
        oibMeta,
        oibLoading,
        oibError,
    } = useOibOscillator(symbol, exchange, Boolean(settings.showOIBOscillator), {
        depthBand: settings.oibDepthBand || 'top10',
        weighted: settings.oibWeighted !== false,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        showTPOProfile,
        showDeltaDivergence,
    } = settings;

    useEffect(() => {
        let isMounted = true;

        const fetchData = async () => {
            try {
                const promises: Promise<any>[] = [];
                const keys: string[] = [];

                if (showTPOProfile) {
                    promises.push(api.get('/advanced-metrics/tpo', { params: { symbol, exchange, interval: interval || '5m', limit: 200 } }));
                    keys.push('tpo');
                } else {
                    setTpoData(null);
                }

                if (showDeltaDivergence) {
                    promises.push(api.get('/advanced-metrics/delta-divergence', { params: { symbol, exchange, interval: interval || '5m' } }));
                    keys.push('divergence');
                } else {
                    setDivergenceData([]);
                }

                if (promises.length === 0) return;

                const results = await Promise.allSettled(promises);
                if (!isMounted) return;

                results.forEach((res, index) => {
                    const key = keys[index];
                    if (res.status === 'fulfilled' && res.value.data?.status === 'success') {
                        const data = res.value.data.data;
                        if (key === 'tpo') setTpoData(data);
                        if (key === 'divergence') setDivergenceData(data);
                    }
                });
            } catch (err) {
                console.warn('Error fetching Advanced Metrics:', err);
            }
        };

        fetchData();

        // Refresh every 60 seconds for dynamic metrics to avoid backend rate limiting
        const refreshInterval = setInterval(fetchData, 60000);

        return () => {
            isMounted = false;
            clearInterval(refreshInterval);
        };
    }, [
        symbol,
        exchange,
        interval,
        showTPOProfile,
        showDeltaDivergence,
    ]);

    return {
        tpoData,
        deltaProfile,
        deltaProfileMeta,
        deltaProfileLoading,
        deltaProfileError,
        watchedFlipPrices,
        armDeltaFlipAlert,
        clearDeltaFlipAlerts,
        tradeBubbles,
        tradeBubblesMeta,
        tradeBubblesLoading,
        tradeBubblesError,
        oibData,
        oibMeta,
        oibLoading,
        oibError,
        spoofingData,
        spoofingMeta,
        spoofingLoading,
        spoofingError,
        vwapData,
        vwapMeta,
        vwapLoading,
        vwapError,
        divergenceData,
        footprintData,
        footprintStackedZones,
        footprintMeta,
        footprintLoading,
        footprintError,
    };
};
