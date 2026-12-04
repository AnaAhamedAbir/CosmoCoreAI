import { AdvancedMetricsSettings } from './useAdvancedMetricsSettings';
import { useDeltaProfile, UseDeltaProfileOptions } from './useDeltaProfile';
import { useFootprintImbalances } from './useFootprintImbalances';
import { useTradeBubbles } from './useTradeBubbles';
import { useSpoofingDetection } from './useSpoofingDetection';
import { useAnchoredVwap } from './useAnchoredVwap';
import { useOibOscillator } from './useOibOscillator';
import { useTpoProfile } from './useTpoProfile';
import { useDeltaDivergence } from './useDeltaDivergence';

export const useAdvancedMetrics = (
    symbol: string,
    exchange: string,
    interval: string,
    settings: AdvancedMetricsSettings,
    deltaProfileOptions?: Omit<UseDeltaProfileOptions, 'scope' | 'tickMult'>
) => {
    const {
        tpoData,
        tpoMeta,
        tpoLoading,
        tpoError,
    } = useTpoProfile(symbol, exchange, interval || '5m', Boolean(settings.showTPOProfile), {
        scope: settings.tpoScope || 'rolling',
        mode: settings.tpoDisplayMode || 'composite',
        sessionTz: settings.tpoSessionTz || 'utc',
        tickMult: settings.tpoTickMult || 0,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

    const {
        divergenceData,
        divergenceMeta,
        divergenceLoading,
        divergenceError,
    } = useDeltaDivergence(symbol, exchange, interval || '5m', Boolean(settings.showDeltaDivergence), {
        mode: settings.deltaDivMode || 'both',
        pivotLen: settings.deltaDivPivotLen || 5,
        includeHidden: settings.deltaDivShowHidden !== false,
        minStrength: settings.deltaDivMinStrength || 0,
        proUnlocked: deltaProfileOptions?.proUnlocked,
    });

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

    return {
        tpoData,
        tpoMeta,
        tpoLoading,
        tpoError,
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
        divergenceMeta,
        divergenceLoading,
        divergenceError,
        footprintData,
        footprintStackedZones,
        footprintMeta,
        footprintLoading,
        footprintError,
    };
};
