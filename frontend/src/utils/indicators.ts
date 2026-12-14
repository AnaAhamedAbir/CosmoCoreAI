// Barrel re-export for modular technical indicator engines (100% backward compatible)
export * from './indicatorEngines/types';
export * from './indicatorEngines/movingAverages';
export * from './indicatorEngines/volatilityAndMomentum';
export * from './indicatorEngines/ichimokuAndUtBot';
export * from './indicatorEngines/sessions';
export * from './indicatorEngines/oscillatorsAndTrend';
export * from './indicatorEngines/structureAndSr';
export * from './indicatorEngines/vwapSd';

// --- Adaptive Trend Finder Pro (re-exported from modular engine) ---
export {
    TREND_CONFIDENCE_LEVELS,
    isTrendConfidenceMet,
    getTrendConfidence,
    calculateAdaptiveTrendPro as calculateAdaptiveTrendFinder,
    calculateAdaptiveTrendPro,
    evaluateMtfTrendConfluence,
    getDefaultMtfTimeframe,
} from './adaptiveTrendPro';
export type {
    TrendFinderMode,
    TrendFinderCandle,
    TrendFinderDataPoint,
    TrendPeriodCandidate,
    TrendSignalKind,
    TrendSignalGrade,
    TrendSignalEvent,
    TrendBacktestStats,
    TrendMtfConfluence,
    TrendFinderResult,
} from './adaptiveTrendPro';

