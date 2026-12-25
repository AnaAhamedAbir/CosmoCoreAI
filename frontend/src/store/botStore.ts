import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { IndicatorSettings } from '@/components/features/market/IndicatorSelector';

export interface UTBotSyncPayload {
    symbol: string;
    timeframe: string;
    sensitivity: number;
    atrPeriod: number;
    useHeikinAshi: boolean;
    candleClose: boolean;
    retestSnipe: boolean;
    timestamp: number;
}

export interface TrendFinderSyncPayload {
    symbol: string;
    timeframe: string;
    mode: 'auto' | 'fixed';
    lookback: number;
    dev: number;
    threshold: string;
    enableVolumeFilter: boolean;
    volumeMultiplier: number;
    timestamp: number;
}

export interface AutoFiboSyncPayload {
    symbol: string;
    timeframe: string;
    lookback: number;
    targetLevel: number;
    timestamp: number;
}

export interface EmaSyncPayload {
    symbol: string;
    timeframe: string;
    mode: 'mtf' | 'ribbon';
    period: number;
    ribbonPeriods: [number, number, number, number];
    timestamp: number;
}

export interface SmcSyncPayload {
    symbol: string;
    timeframe: string;
    swingBias: 'bullish' | 'bearish' | 'neutral';
    internalBias: 'bullish' | 'bearish' | 'neutral';
    swingLength: number;
    enableSweepAbsorption: boolean;
    timestamp: number;
}

export interface DeltaProfileSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    dpocPrice: number;
    pocPrice: number;
    netDelta: number;
    bias: 'long' | 'short' | 'auto';
    enableAbsorption: boolean;
    levelType: 'dpoc' | 'poc' | 'absorption' | 'extreme' | 'level';
    timestamp: number;
}

export interface FootprintImbalanceSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    side: 'buy' | 'sell';
    ratio: number;
    stackedCount: number;
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface TradeBubbleSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    side: 'buy' | 'sell';
    notionalUsd: number;
    printCount: number;
    tier: string;
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface SpoofingSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    side: 'buy' | 'sell';
    notionalUsd: number;
    lifetimeSec: number;
    confidence: number;
    pattern: string;
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface AnchoredVwapSyncPayload {
    symbol: string;
    timeframe: string;
    anchor: 'Session' | 'Daily' | 'Weekly';
    multiplier: number;
    vwapPrice: number;
    zScore: number;
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface OibSyncPayload {
    symbol: string;
    timeframe: string;
    minOibThreshold: number;
    oibValue: number;
    bidDominance: number;
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface TpoSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    pocPrice: number;
    vahPrice: number;
    valPrice: number;
    shape: string;
    vaMigration: string;
    levelType: 'poc' | 'vah' | 'val' | 'npoc' | 'single_print' | 'level';
    bias: 'long' | 'short' | 'auto';
    timestamp: number;
}

export interface DeltaDivergenceSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    kind: string;
    strength: number;
    pivotLen: number;
    currentCvd: number;
    timestamp: number;
}

export interface WickSrSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    levelType: 'resistance' | 'support';
    polarityFlipped: boolean;
    lookback: number;
    minTouches: number;
    atrPeriod: number;
    atrMultiplier: number;
    confluenceScore: number;
    enableOibConfluence: boolean;
    timestamp: number;
}

export interface TradingZoneSyncPayload {
    symbol: string;
    timeframe: string;
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    lookback: number;
    sensitivity: 'tight' | 'balanced' | 'wide';
    atrMultiplier: number;
    minConfidence: number;
    enableFakeout: boolean;
    timestamp: number;
}

interface BotState {
    activeWallHunterId: number | null;
    setActiveWallHunterId: (id: number | null) => void;
    activeBotsByChartId: Record<string, number>;
    setBotForChart: (chartId: string, id: number) => void;
    removeBotForChart: (chartId: string) => void;
    pendingUtBotSync: UTBotSyncPayload | null;
    setPendingUtBotSync: (payload: UTBotSyncPayload | null) => void;
    pendingTrendFinderSync: TrendFinderSyncPayload | null;
    setPendingTrendFinderSync: (payload: TrendFinderSyncPayload | null) => void;
    pendingAutoFiboSync: AutoFiboSyncPayload | null;
    setPendingAutoFiboSync: (payload: AutoFiboSyncPayload | null) => void;
    pendingEmaSync: EmaSyncPayload | null;
    setPendingEmaSync: (payload: EmaSyncPayload | null) => void;
    pendingSmcSync: SmcSyncPayload | null;
    setPendingSmcSync: (payload: SmcSyncPayload | null) => void;
    pendingDeltaProfileSync: DeltaProfileSyncPayload | null;
    setPendingDeltaProfileSync: (payload: DeltaProfileSyncPayload | null) => void;
    pendingFootprintSync: FootprintImbalanceSyncPayload | null;
    setPendingFootprintSync: (payload: FootprintImbalanceSyncPayload | null) => void;
    pendingTradeBubbleSync: TradeBubbleSyncPayload | null;
    setPendingTradeBubbleSync: (payload: TradeBubbleSyncPayload | null) => void;
    pendingSpoofingSync: SpoofingSyncPayload | null;
    setPendingSpoofingSync: (payload: SpoofingSyncPayload | null) => void;
    pendingAnchoredVwapSync: AnchoredVwapSyncPayload | null;
    setPendingAnchoredVwapSync: (payload: AnchoredVwapSyncPayload | null) => void;
    pendingOibSync: OibSyncPayload | null;
    setPendingOibSync: (payload: OibSyncPayload | null) => void;
    pendingTpoSync: TpoSyncPayload | null;
    setPendingTpoSync: (payload: TpoSyncPayload | null) => void;
    pendingDeltaDivergenceSync: DeltaDivergenceSyncPayload | null;
    setPendingDeltaDivergenceSync: (payload: DeltaDivergenceSyncPayload | null) => void;
    pendingWickSrSync: WickSrSyncPayload | null;
    setPendingWickSrSync: (payload: WickSrSyncPayload | null) => void;
    pendingTradingZoneSync: TradingZoneSyncPayload | null;
    setPendingTradingZoneSync: (payload: TradingZoneSyncPayload | null) => void;
    indicatorSettings: IndicatorSettings;
    setIndicatorSettings: (settings: Partial<IndicatorSettings>) => void;
    indicatorSettingsByChartId: Record<string, IndicatorSettings>;
    setChartIndicatorSettings: (chartId: string, settings: Partial<IndicatorSettings>) => void;
    resetChartIndicatorSettings: (chartId: string) => void;
}

export const sanitizeIndicatorSettings = (settings: IndicatorSettings): IndicatorSettings => {
    if (!settings) return settings;
    return {
        ...settings,
        emaPeriod: Math.max(1, Math.floor(Number(settings.emaPeriod) || 7)),
        emaTimeframes: Array.isArray(settings.emaTimeframes) && settings.emaTimeframes.length > 0
            ? settings.emaTimeframes
            : ['1m', '5m', '15m'],
        emaRenderMode: (settings.emaRenderMode === 'stepped' ? 'stepped' : 'smooth') as 'smooth' | 'stepped',
        emaCustomColors: settings.emaCustomColors || {},
        emaShowPriceLabels: settings.emaShowPriceLabels !== false,
        emaMode: (settings.emaMode === 'ribbon' ? 'ribbon' : 'mtf') as 'mtf' | 'ribbon',
        emaType: (['EMA', 'SMA', 'DEMA', 'HMA'].includes(String(settings.emaType)) ? settings.emaType : 'EMA') as 'EMA' | 'SMA' | 'DEMA' | 'HMA',
        emaSource: (['close', 'hl2', 'hlc3', 'ohlc4'].includes(String(settings.emaSource)) ? settings.emaSource : 'close') as 'close' | 'hl2' | 'hlc3' | 'ohlc4',
        emaRibbonPeriods: (() => {
            if (Array.isArray(settings.emaRibbonPeriods) && settings.emaRibbonPeriods.length === 4) {
                const p0 = Math.min(500, Math.max(1, Math.floor(Number(settings.emaRibbonPeriods[0]) || 9)));
                const p1 = Math.min(500, Math.max(1, Math.floor(Number(settings.emaRibbonPeriods[1]) || 21)));
                const p2 = Math.min(500, Math.max(1, Math.floor(Number(settings.emaRibbonPeriods[2]) || 50)));
                const p3 = Math.min(500, Math.max(1, Math.floor(Number(settings.emaRibbonPeriods[3]) || 200)));
                if (
                    settings.emaRibbonPeriods[0] === p0 &&
                    settings.emaRibbonPeriods[1] === p1 &&
                    settings.emaRibbonPeriods[2] === p2 &&
                    settings.emaRibbonPeriods[3] === p3
                ) {
                    return settings.emaRibbonPeriods;
                }
                return [p0, p1, p2, p3] as [number, number, number, number];
            }
            return [9, 21, 50, 200] as [number, number, number, number];
        })(),
        emaShowCloud: settings.emaShowCloud !== false,
        emaSlopeColoring: Boolean(settings.emaSlopeColoring),
        emaShowAtrBand: Boolean(settings.emaShowAtrBand),
        emaAtrMult: Number.isFinite(Number(settings.emaAtrMult)) && Number(settings.emaAtrMult) >= 0.5
            ? Math.min(5.0, Number(settings.emaAtrMult))
            : 2.0,
        emaLineWidth: ([1, 2, 3].includes(Number(settings.emaLineWidth)) ? Number(settings.emaLineWidth) : 1) as 1 | 2 | 3,
        emaShowHud: settings.emaShowHud !== false,
        emaShowConfluence: settings.emaShowConfluence !== false,
        emaEnableAlerts: Boolean(settings.emaEnableAlerts),
        emaShowSignals: settings.emaShowSignals !== false,
        bbPeriod: Math.max(1, Math.floor(Number(settings.bbPeriod) || 20)),
        bbStdDev: Number.isFinite(Number(settings.bbStdDev)) && Number(settings.bbStdDev) > 0 ? Number(settings.bbStdDev) : 2,
        rsiPeriod: Math.max(1, Math.floor(Number(settings.rsiPeriod) || 14)),
        macdFast: Math.max(1, Math.floor(Number(settings.macdFast) || 12)),
        macdSlow: Math.max(1, Math.floor(Number(settings.macdSlow) || 26)),
        macdSignal: Math.max(1, Math.floor(Number(settings.macdSignal) || 9)),
        autoFiboLookback: Math.min(1000, Math.max(10, Math.floor(Number(settings.autoFiboLookback) || 50))),
        autoFiboAnchorMode: (settings.autoFiboAnchorMode === 'rolling' ? 'rolling' : 'pivot') as 'pivot' | 'rolling',
        autoFiboPivotDepth: Math.min(20, Math.max(2, Math.floor(Number(settings.autoFiboPivotDepth) || 5))),
        autoFiboTimeframe: ['chart', '5m', '15m', '1h', '4h', '1d'].includes(String(settings.autoFiboTimeframe))
            ? String(settings.autoFiboTimeframe)
            : 'chart',
        autoFiboPreset: (['all', 'core', 'ote'].includes(String(settings.autoFiboPreset)) ? settings.autoFiboPreset : 'all') as 'all' | 'core' | 'ote',
        autoFiboShowRetracements: settings.autoFiboShowRetracements !== false,
        autoFiboShowExtensions: settings.autoFiboShowExtensions !== false,
        autoFiboShowCloud: settings.autoFiboShowCloud !== false,
        autoFiboCloudOpacity: Number.isFinite(Number(settings.autoFiboCloudOpacity))
            ? Math.min(0.45, Math.max(0.03, Number(settings.autoFiboCloudOpacity)))
            : 0.15,
        autoFiboShowGoldenPocket: settings.autoFiboShowGoldenPocket !== false,
        autoFiboShowOteZone: Boolean(settings.autoFiboShowOteZone),
        autoFiboLabelAlign: (settings.autoFiboLabelAlign === 'right' ? 'right' : 'left') as 'left' | 'right',
        autoFiboShowPctDistance: settings.autoFiboShowPctDistance !== false,
        autoFiboCompactLabels: Boolean(settings.autoFiboCompactLabels),
        autoFiboShowHud: settings.autoFiboShowHud !== false,
        autoFiboShowConfluence: settings.autoFiboShowConfluence !== false,
        autoFiboEnableAlerts: Boolean(settings.autoFiboEnableAlerts),
        tenkanPeriod: Math.min(100, Math.max(1, Math.floor(Number(settings.tenkanPeriod) || 9))),
        kijunPeriod: Math.min(200, Math.max(1, Math.floor(Number(settings.kijunPeriod) || 26))),
        senkouBPeriod: Math.min(400, Math.max(1, Math.floor(Number(settings.senkouBPeriod) || 52))),
        displacement: Math.min(100, Math.max(1, Math.floor(Number(settings.displacement) || 26))),
        ichimokuPreset: (['classic', 'crypto', 'double_crypto', 'scalp', 'custom'].includes(String(settings.ichimokuPreset))
            ? settings.ichimokuPreset
            : 'classic') as 'classic' | 'crypto' | 'double_crypto' | 'scalp' | 'custom',
        ichimokuShowTenkan: settings.ichimokuShowTenkan !== false,
        ichimokuShowKijun: settings.ichimokuShowKijun !== false,
        ichimokuShowChikou: settings.ichimokuShowChikou !== false,
        ichimokuShowCloud: settings.ichimokuShowCloud !== false,
        ichimokuCloudOpacity: Number.isFinite(Number(settings.ichimokuCloudOpacity))
            ? Math.min(0.45, Math.max(0.05, Number(settings.ichimokuCloudOpacity)))
            : 0.18,
        ichimokuShowSignals: settings.ichimokuShowSignals !== false,
        ichimokuShowTwists: settings.ichimokuShowTwists !== false,
        ichimokuShowPriceTags: settings.ichimokuShowPriceTags !== false,
        ichimokuShowConfluence: settings.ichimokuShowConfluence !== false,
        ichimokuShowHud: settings.ichimokuShowHud !== false,
        ichimokuEnableAlerts: Boolean(settings.ichimokuEnableAlerts),
        showTrendFinder: Boolean(settings.showTrendFinder),
        trendFinderMode: (settings.trendFinderMode === 'fixed' ? 'fixed' : 'auto') as 'auto' | 'fixed',
        trendFinderLookback: Math.min(2000, Math.max(20, Math.floor(Number(settings.trendFinderLookback) || 200))),
        trendFinderDev: Number.isFinite(Number(settings.trendFinderDev)) && Number(settings.trendFinderDev) > 0
            ? Math.min(5.0, Math.max(0.1, Number(settings.trendFinderDev)))
            : 2.0,
        trendFinderThreshold: [
            'Moderate',
            'Moderately Strong',
            'Mostly Strong',
            'Strong',
            'Very Strong',
            'Exceptionally Strong',
            'Ultra Strong',
        ].includes(String(settings.trendFinderThreshold))
            ? String(settings.trendFinderThreshold)
            : 'Strong',
        enableTrendFinderVolumeFilter: Boolean(settings.enableTrendFinderVolumeFilter),
        trendFinderVolumeMultiplier: Number.isFinite(Number(settings.trendFinderVolumeMultiplier)) && Number(settings.trendFinderVolumeMultiplier) > 0
            ? Math.min(10.0, Math.max(0.1, Number(settings.trendFinderVolumeMultiplier)))
            : 1.5,
        hideLowConfidenceTrend: Boolean(settings.hideLowConfidenceTrend),
        trendFinderShowSignals: settings.trendFinderShowSignals !== false,
        trendFinderShowMtf: settings.trendFinderShowMtf !== false,
        trendFinderMtfTimeframe: typeof settings.trendFinderMtfTimeframe === 'string' && settings.trendFinderMtfTimeframe
            ? settings.trendFinderMtfTimeframe
            : 'auto',
        trendFinderShowHud: settings.trendFinderShowHud !== false,
        trendFinderEnableAlerts: Boolean(settings.trendFinderEnableAlerts),
        utBotSensitivity: Number.isFinite(Number(settings.utBotSensitivity)) && Number(settings.utBotSensitivity) > 0
            ? Math.min(100, Math.max(0.1, Number(settings.utBotSensitivity)))
            : 1.5,
        utBotAtrPeriod: Math.min(200, Math.max(1, Math.floor(Number(settings.utBotAtrPeriod) || 14))),
        utBotUseHeikinAshi: Boolean(settings.utBotUseHeikinAshi),
        utBotTrendFilter: Boolean(settings.utBotTrendFilter),
        utBotEmaPeriod: Math.min(500, Math.max(5, Math.floor(Number(settings.utBotEmaPeriod) || 50))),
        utBotChopFilter: Boolean(settings.utBotChopFilter),
        utBotAdxThreshold: Math.min(60, Math.max(5, Math.floor(Number(settings.utBotAdxThreshold) || 22))),
        utBotCandleClose: Boolean(settings.utBotCandleClose),
        utBotCooldownBars: Math.min(20, Math.max(0, Number.isFinite(Number(settings.utBotCooldownBars)) ? Math.floor(Number(settings.utBotCooldownBars)) : 0)),
        utBotOrderFlowConfirm: Boolean(settings.utBotOrderFlowConfirm),
        utBotHideWeakSignals: Boolean(settings.utBotHideWeakSignals),
        utBotShowSLTP: Boolean(settings.utBotShowSLTP),
        utBotTp1RR: Number.isFinite(Number(settings.utBotTp1RR)) && Number(settings.utBotTp1RR) > 0
            ? Math.min(10, Math.max(0.5, Number(settings.utBotTp1RR)))
            : 1.5,
        utBotTp2RR: Number.isFinite(Number(settings.utBotTp2RR)) && Number(settings.utBotTp2RR) > 0
            ? Math.min(15, Math.max(1.0, Number(settings.utBotTp2RR)))
            : 2.5,
        utBotRetestSniper: Boolean(settings.utBotRetestSniper),
        utBotDualMode: Boolean(settings.utBotDualMode),
        utBotSlowSensitivity: Number.isFinite(Number(settings.utBotSlowSensitivity)) && Number(settings.utBotSlowSensitivity) > 0
            ? Math.min(100, Math.max(0.5, Number(settings.utBotSlowSensitivity)))
            : 3,
        utBotSlowAtrPeriod: Math.min(200, Math.max(2, Math.floor(Number(settings.utBotSlowAtrPeriod) || 20))),
        utBotClimaxGuard: settings.utBotClimaxGuard !== false,
        utBotMaxExtensionAtr: Number.isFinite(Number(settings.utBotMaxExtensionAtr)) && Number(settings.utBotMaxExtensionAtr) > 0
            ? Math.min(5, Math.max(0.8, Number(settings.utBotMaxExtensionAtr)))
            : 1.6,
        utBotPullbackEntry: settings.utBotPullbackEntry !== false,
        utBotFakeoutReversal: settings.utBotFakeoutReversal !== false,
        utBotPresetVersion: Number(settings.utBotPresetVersion) || 2,
        utBotShowHud: settings.utBotShowHud !== false,
        utBotEnableAlerts: Boolean(settings.utBotEnableAlerts),
        supertrendAtrPeriod: Math.max(1, Math.floor(Number(settings.supertrendAtrPeriod) || 10)),
        supertrendMultiplier: Number.isFinite(Number(settings.supertrendMultiplier)) && Number(settings.supertrendMultiplier) > 0 ? Number(settings.supertrendMultiplier) : 3,
        msbObZigzagLen: Math.max(1, Math.floor(Number(settings.msbObZigzagLen) || 9)),
        msbObFibFactor: Number.isFinite(Number(settings.msbObFibFactor)) ? Number(settings.msbObFibFactor) : 0.33,
        wickSRLookback: Math.min(1000, Math.max(50, Math.floor(Number(settings.wickSRLookback) || 300))),
        wickSRMinTouches: Math.min(50, Math.max(2, Math.floor(Number(settings.wickSRMinTouches) || 3))),
        wickSRAtrPeriod: Math.min(100, Math.max(2, Math.floor(Number(settings.wickSRAtrPeriod) || 14))),
        wickSRAtrMultiplier: Number.isFinite(Number(settings.wickSRAtrMultiplier)) && Number(settings.wickSRAtrMultiplier) > 0
            ? Math.min(3.0, Math.max(0.1, Number(settings.wickSRAtrMultiplier)))
            : 0.5,
        vwapSDMultiplier1: Number.isFinite(Number(settings.vwapSDMultiplier1)) ? Number(settings.vwapSDMultiplier1) : 1.0,
        vwapSDMultiplier2: Number.isFinite(Number(settings.vwapSDMultiplier2)) ? Number(settings.vwapSDMultiplier2) : 2.0,
        vwapSDMultiplier3: Number.isFinite(Number(settings.vwapSDMultiplier3)) ? Number(settings.vwapSDMultiplier3) : 2.5,
        showLiquiditySweepAbsorption: Boolean(settings.showLiquiditySweepAbsorption),
        lsaSweepLookback: Math.max(5, Math.min(100, Math.floor(Number(settings.lsaSweepLookback) || 20))),
        lsaMinAbsorbedUsd: Math.max(1000, Number(settings.lsaMinAbsorbedUsd) || 50000),
        lsaAbsorptionWindowSec: Math.max(5, Math.min(120, Math.floor(Number(settings.lsaAbsorptionWindowSec) || 20))),
        lsaMinReloads: Math.max(0, Math.min(20, Number.isFinite(Number(settings.lsaMinReloads)) ? Math.floor(Number(settings.lsaMinReloads)) : 1)),
        lsaMaxZones: Math.max(5, Math.min(50, Math.floor(Number(settings.lsaMaxZones) || 20))),
        lsaSignalFilter: (['All', 'Reversal', 'Breakdown', 'Iceberg'].includes(String(settings.lsaSignalFilter)) ? settings.lsaSignalFilter : 'All') as 'All' | 'Reversal' | 'Breakdown' | 'Iceberg',
        lsaShowIcebergMarkers: settings.lsaShowIcebergMarkers !== false,
        lsaShowLiquiditySwap: settings.lsaShowLiquiditySwap !== false,
        lsaShowBreakdownZones: settings.lsaShowBreakdownZones !== false,
        lsaShowHistoricalZones: settings.lsaShowHistoricalZones !== false,
        lsaShowHudSummary: settings.lsaShowHudSummary !== false,
        lsaEnableAlerts: Boolean(settings.lsaEnableAlerts),
        showSMC: Boolean(settings.showSMC),
        smcStyle: (settings.smcStyle === 'Monochrome' ? 'Monochrome' : 'Colored') as 'Colored' | 'Monochrome',
        smcMode: (settings.smcMode === 'Present' ? 'Present' : 'Historical') as 'Historical' | 'Present',
        smcShowInternals: settings.smcShowInternals !== false,
        smcInternalBullFilter: (['All', 'BOS', 'CHoCH'].includes(String(settings.smcInternalBullFilter)) ? settings.smcInternalBullFilter : 'All') as 'All' | 'BOS' | 'CHoCH',
        smcInternalBearFilter: (['All', 'BOS', 'CHoCH'].includes(String(settings.smcInternalBearFilter)) ? settings.smcInternalBearFilter : 'All') as 'All' | 'BOS' | 'CHoCH',
        smcConfluenceFilter: Boolean(settings.smcConfluenceFilter),
        smcShowSwing: settings.smcShowSwing !== false,
        smcSwingBullFilter: (['All', 'BOS', 'CHoCH'].includes(String(settings.smcSwingBullFilter)) ? settings.smcSwingBullFilter : 'All') as 'All' | 'BOS' | 'CHoCH',
        smcSwingBearFilter: (['All', 'BOS', 'CHoCH'].includes(String(settings.smcSwingBearFilter)) ? settings.smcSwingBearFilter : 'All') as 'All' | 'BOS' | 'CHoCH',
        smcSwingLength: Math.min(200, Math.max(2, Math.floor(Number(settings.smcSwingLength) || 50))),
        smcShowStrongWeakHL: settings.smcShowStrongWeakHL !== false,
        smcShowInternalOB: settings.smcShowInternalOB !== false,
        smcInternalOBCount: Math.min(25, Math.max(1, Math.floor(Number(settings.smcInternalOBCount) || 5))),
        smcShowSwingOB: Boolean(settings.smcShowSwingOB),
        smcSwingOBCount: Math.min(25, Math.max(1, Math.floor(Number(settings.smcSwingOBCount) || 5))),
        smcOBFilter: (settings.smcOBFilter === 'CumMeanRange' ? 'CumMeanRange' : 'Atr') as 'Atr' | 'CumMeanRange',
        smcOBMitigation: (settings.smcOBMitigation === 'Close' ? 'Close' : 'High/Low') as 'High/Low' | 'Close',
        smcShowEqualHL: settings.smcShowEqualHL !== false,
        smcEqualHLLength: Math.min(20, Math.max(2, Math.floor(Number(settings.smcEqualHLLength) || 3))),
        smcEqualHLThreshold: Number.isFinite(Number(settings.smcEqualHLThreshold))
            ? Math.min(1.0, Math.max(0, Number(settings.smcEqualHLThreshold)))
            : 0.1,
        smcShowFVG: Boolean(settings.smcShowFVG),
        smcFVGAutoThreshold: settings.smcFVGAutoThreshold !== false,
        smcFVGExtendBars: Math.min(50, Math.max(0, Number.isFinite(Number(settings.smcFVGExtendBars)) ? Math.floor(Number(settings.smcFVGExtendBars)) : 1)),
        smcShowPDZones: Boolean(settings.smcShowPDZones),
        smcL2Validation: settings.smcL2Validation !== false,
        smcCVDTrap: settings.smcCVDTrap !== false,
        smcMicroFVG: settings.smcMicroFVG !== false,
        smcSweepDetection: settings.smcSweepDetection !== false,
        smcShowSwingPatterns: settings.smcShowSwingPatterns !== false,
        smcShowBreakers: settings.smcShowBreakers !== false,
        smcShowOte: settings.smcShowOte !== false,
        smcShowMtfPoi: Boolean(settings.smcShowMtfPoi),
        smcMtfTimeframe: ['auto', '15m', '1h', '4h', '1d', '1w'].includes(String(settings.smcMtfTimeframe))
            ? String(settings.smcMtfTimeframe)
            : 'auto',
        smcShowHud: settings.smcShowHud !== false,
        smcEnableAlerts: Boolean(settings.smcEnableAlerts),
        liquidationHeatmapIntensity:
            Number.isFinite(Number(settings.liquidationHeatmapIntensity)) && Number(settings.liquidationHeatmapIntensity) >= 10
                ? Math.min(100, Number(settings.liquidationHeatmapIntensity))
                : 75,
        liquidationBookmapIntensity:
            Number.isFinite(Number(settings.liquidationBookmapIntensity)) && Number(settings.liquidationBookmapIntensity) >= 10
                ? Math.min(100, Number(settings.liquidationBookmapIntensity))
                : 50,
        liquidationBookmapHistoryMin: ([15, 60, 120].includes(Number(settings.liquidationBookmapHistoryMin))
            ? Number(settings.liquidationBookmapHistoryMin)
            : 120) as 15 | 60 | 120,
        liquidationSpoofingThreshold:
            Number.isFinite(Number(settings.liquidationSpoofingThreshold)) && Number(settings.liquidationSpoofingThreshold) >= 100000
                ? Number(settings.liquidationSpoofingThreshold)
                : 500000,
        liquidationPoolHorizon: (['24h', '3d', '7d'].includes(String(settings.liquidationPoolHorizon))
            ? settings.liquidationPoolHorizon
            : '24h') as '24h' | '3d' | '7d',
        liquidationShowDeepWalls: settings.liquidationShowDeepWalls !== false,
        liquidationDeepRangePct: (Number(settings.liquidationDeepRangePct) === 5 ? 5 : 10) as 5 | 10,
        wickSRMtfTimeframes: Array.isArray(settings.wickSRMtfTimeframes)
            ? settings.wickSRMtfTimeframes.filter((t): t is string => ['1m', '5m', '15m', '1h', '4h', '1d'].includes(String(t))).slice(0, 3)
            : [],
        wickSRShowFlipped: settings.wickSRShowFlipped !== false,
        wickSRShowHud: settings.wickSRShowHud !== false,
        wickSROrderbookConfluence: settings.wickSROrderbookConfluence !== false,
        showTradingZone: Boolean(settings.showTradingZone),
        tradingZoneLookback: Math.min(500, Math.max(20, Math.floor(Number(settings.tradingZoneLookback) || 80))),
        tradingZoneSensitivity: (['tight', 'balanced', 'wide'].includes(String(settings.tradingZoneSensitivity))
            ? settings.tradingZoneSensitivity
            : 'balanced') as 'tight' | 'balanced' | 'wide',
        tradingZoneAtrMult: Number.isFinite(Number(settings.tradingZoneAtrMult)) && Number(settings.tradingZoneAtrMult) > 0
            ? Math.min(2.0, Math.max(0.15, Number(settings.tradingZoneAtrMult)))
            : 0.45,
        tradingZoneConfirmOnClose: typeof settings.tradingZoneConfirmOnClose === 'boolean'
            ? settings.tradingZoneConfirmOnClose
            : true,
        tradingZoneShowTargets: settings.tradingZoneShowTargets !== false,
        tradingZoneShowFakeouts: settings.tradingZoneShowFakeouts !== false,
        tradingZoneShowHistorical: Boolean(settings.tradingZoneShowHistorical),
        tradingZoneShowMtf: settings.tradingZoneShowMtf !== false,
        tradingZoneMtfTimeframe: ['auto', '15m', '1h', '4h', '1d'].includes(String(settings.tradingZoneMtfTimeframe))
            ? String(settings.tradingZoneMtfTimeframe)
            : 'auto',
        tradingZoneL2Confluence: settings.tradingZoneL2Confluence !== false,
        tradingZoneCvdFusion: settings.tradingZoneCvdFusion !== false,
        tradingZoneLiqFusion: settings.tradingZoneLiqFusion !== false,
        tradingZoneLiveForceArrow: typeof settings.tradingZoneLiveForceArrow === 'boolean'
            ? settings.tradingZoneLiveForceArrow
            : true,
        tradingZoneShowPreBreakout: typeof settings.tradingZoneShowPreBreakout === 'boolean'
            ? settings.tradingZoneShowPreBreakout
            : true,
        tradingZoneShowSlClusters: typeof settings.tradingZoneShowSlClusters === 'boolean'
            ? settings.tradingZoneShowSlClusters
            : true,
        tradingZoneFootprintConfirm: typeof settings.tradingZoneFootprintConfirm === 'boolean'
            ? settings.tradingZoneFootprintConfirm
            : true,
        tradingZoneSpikeShield: typeof settings.tradingZoneSpikeShield === 'boolean'
            ? settings.tradingZoneSpikeShield
            : true,
        tradingZoneSpikeNewsMarkers: typeof settings.tradingZoneSpikeNewsMarkers === 'boolean'
            ? settings.tradingZoneSpikeNewsMarkers
            : true,
        tradingZoneShowHud: settings.tradingZoneShowHud !== false,
        tradingZoneEnableAlerts: settings.tradingZoneEnableAlerts !== false,
        tradingZoneVisualStyle: (['minimal', 'clean', 'pro'].includes(String(settings.tradingZoneVisualStyle))
            ? settings.tradingZoneVisualStyle
            : 'pro') as 'minimal' | 'clean' | 'pro',
    };
};

export const PRO_UT_BOT_DEFAULTS = {
    utBotSensitivity: 1.5,
    utBotAtrPeriod: 14,
    utBotUseHeikinAshi: true,
    utBotTrendFilter: false,
    utBotEmaPeriod: 50,
    utBotChopFilter: true,
    utBotAdxThreshold: 22,
    utBotCandleClose: false,
    utBotCooldownBars: 2,
    utBotOrderFlowConfirm: true,
    utBotHideWeakSignals: false,
    utBotShowSLTP: true,
    utBotTp1RR: 1.5,
    utBotTp2RR: 2.5,
    utBotRetestSniper: true,
    utBotDualMode: true,
    utBotSlowSensitivity: 3,
    utBotSlowAtrPeriod: 20,
    utBotClimaxGuard: true,
    utBotMaxExtensionAtr: 1.6,
    utBotPullbackEntry: true,
    utBotFakeoutReversal: true,
    utBotPresetVersion: 2,
    utBotShowHud: true,
    utBotEnableAlerts: false,
};
export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
        showEMA: false,
        showBB: true,
        showRSI: false,
        showMACD: false,
        showVolume: false,
        showAutoFibo: false,
        showIchimoku: false,
        showTrendFinder: false,
        showUTBot: false,
        showSessions: false,
        aetherHull: false,
        aetherOrderBlocks: false,
        aether3BarReversal: false,
        aetherAutoFibo: false,
        emaPeriod: 7,
        emaTimeframes: ['1m', '5m', '15m'],
        emaRenderMode: 'smooth',
        emaCustomColors: {},
        emaShowPriceLabels: true,
        emaMode: 'mtf',
        emaType: 'EMA',
        emaSource: 'close',
        emaRibbonPeriods: [9, 21, 50, 200],
        emaShowCloud: true,
        emaSlopeColoring: false,
        emaShowAtrBand: false,
        emaAtrMult: 2.0,
        emaLineWidth: 1,
        emaShowHud: true,
        emaShowConfluence: true,
        emaEnableAlerts: false,
        emaShowSignals: true,
        bbPeriod: 20,
        bbStdDev: 2,
        rsiPeriod: 14,
        macdFast: 12,
        macdSlow: 26,
        macdSignal: 9,
        autoFiboLookback: 50,
        autoFiboAnchorMode: 'pivot',
        autoFiboPivotDepth: 5,
        autoFiboTimeframe: 'chart',
        autoFiboPreset: 'all',
        autoFiboShowRetracements: true,
        autoFiboShowExtensions: true,
        autoFiboShowCloud: true,
        autoFiboCloudOpacity: 0.15,
        autoFiboShowGoldenPocket: true,
        autoFiboShowOteZone: false,
        autoFiboLabelAlign: 'left',
        autoFiboShowPctDistance: true,
        autoFiboCompactLabels: false,
        autoFiboShowHud: true,
        autoFiboShowConfluence: true,
        autoFiboEnableAlerts: false,
        tenkanPeriod: 9,
        kijunPeriod: 26,
        senkouBPeriod: 52,
        displacement: 26,
        ichimokuPreset: 'classic',
        ichimokuShowTenkan: true,
        ichimokuShowKijun: true,
        ichimokuShowChikou: true,
        ichimokuShowCloud: true,
        ichimokuCloudOpacity: 0.18,
        ichimokuShowSignals: true,
        ichimokuShowTwists: true,
        ichimokuShowPriceTags: true,
        ichimokuShowConfluence: true,
        ichimokuShowHud: true,
        ichimokuEnableAlerts: false,
        trendFinderMode: 'auto',
        trendFinderLookback: 200,
        trendFinderDev: 2.0,
        trendFinderThreshold: 'Strong',
        enableTrendFinderVolumeFilter: false,
        trendFinderVolumeMultiplier: 1.5,
        hideLowConfidenceTrend: false,
        trendFinderShowSignals: true,
        trendFinderShowMtf: true,
        trendFinderMtfTimeframe: 'auto',
        trendFinderShowHud: true,
        trendFinderEnableAlerts: false,
        ...PRO_UT_BOT_DEFAULTS,
        sessionA: { show: true, name: 'New York', session: '1300-2200', color: '#ff5d00', showRange: true, showTrendline: false, showMean: false, showVWAP: false, showMaxMin: false },
        sessionB: { show: true, name: 'London', session: '0700-1600', color: '#2157f3', showRange: true, showTrendline: false, showMean: false, showVWAP: false, showMaxMin: false },
        sessionC: { show: true, name: 'Tokyo', session: '0000-0900', color: '#e91e63', showRange: true, showTrendline: false, showMean: false, showVWAP: false, showMaxMin: false },
        sessionD: { show: true, name: 'Sydney', session: '2100-0600', color: '#ffeb3b', showRange: true, showTrendline: false, showMean: false, showVWAP: false, showMaxMin: false },
        timezoneOffset: 0,
        rangeTransparency: 10,
        showOutline: true,
        showSessionLabel: true,
        showSessionDashboard: true,
        advancedDashboard: false,
        // Smart Money Concepts defaults
        showSMC: false,
        smcStyle: 'Colored',
        smcMode: 'Historical',
        smcShowInternals: true,
        smcInternalBullFilter: 'All',
        smcInternalBearFilter: 'All',
        smcConfluenceFilter: false,
        smcShowSwing: true,
        smcSwingBullFilter: 'All',
        smcSwingBearFilter: 'All',
        smcSwingLength: 50,
        smcShowStrongWeakHL: true,
        smcShowInternalOB: true,
        smcInternalOBCount: 5,
        smcShowSwingOB: false,
        smcSwingOBCount: 5,
        smcOBFilter: 'Atr',
        smcOBMitigation: 'High/Low',
        smcShowEqualHL: true,
        smcEqualHLLength: 3,
        smcEqualHLThreshold: 0.1,
        smcShowFVG: false,
        smcFVGAutoThreshold: true,
        smcFVGExtendBars: 1,
        smcShowPDZones: false,
        smcL2Validation: true,
        smcCVDTrap: true,
        smcMicroFVG: true,
        smcSweepDetection: true,
        smcShowSwingPatterns: true,
        smcShowBreakers: true,
        smcShowOte: true,
        smcShowMtfPoi: false,
        smcMtfTimeframe: 'auto',
        smcShowHud: true,
        smcEnableAlerts: false,
        // ── Order Flow Visual Overlays ──
        showHeatmap: false,
        showVPVR: false,
        showCVD: false,
        showFootprint: false,
        // Dual Engine Defaults
        showDualEngine: false,
        dualEngineEmaPeriod: 50,
        dualEngineRsiPeriod: 14,
        dualEngineRsiOB: 70,
        dualEngineRsiOS: 30,
        dualEngineMacdFast: 12,
        dualEngineMacdSlow: 26,
        dualEngineMacdSignal: 9,
        dualEngineSqueezeLength: 20,
        dualEngineSqueezeBB: 2.0,
        dualEngineSqueezeKC: 1.5,
        dualEngineMode: 'Hybrid', // 'Hybrid' | 'Legacy'
        dualEngineAdxLength: 14,
        dualEngineAdxThreshold: 25,
        fredApiKey: '',
        showWatchlistScanner: false,
        // ── ICT Killzones & Pivots [TFO] ──
        showICTKillzones: false,
        ictShowPivots: true,
        ictPivotsExtend: 'Until Mitigated',
        ictShowDWM: true,
        ictShowDailyOpen: true,
        ictShowWeeklyOpen: false,
        ictShowMonthlyOpen: false,
        ictShowMidnightOpen: true,
        ictShowOpeningPrices: false,
        ictShowTimestamps: false,
        ictAsiaSession: '2000-0000',
        ictLondonSession: '0200-0500',
        ictNyAmSession: '0930-1100',
        ictNyLunchSession: '1200-1300',
        ictNyPmSession: '1330-1600',
        ictShowSilverBullet: false,
        ictShowConfluence: false,
        ictShowAMD: false,
        ictShowGaps: false,
        ictShowVolatility: false,
        ictShowEquilibrium: false,
        showICTPO3: false,

        luxShowIndicator: false,
        luxMode: 'Present',
        luxShowMS: true,
        luxSwingLength: 5,
        luxShowMSS: true,
        luxShowBOS: true,
        luxShowDisplacement: false,
        luxPercBody: 0.36,
        luxShowVIMB: true,
        luxVIMBThreshold: 2,
        luxShowOB: true,
        luxOBLookback: 10,
        luxShowBullOB: 1,
        luxShowBearOB: 1,
        luxShowOBLabels: false,
        luxShowLiq: true,
        luxLiqMargin: 2.5, // 10/4
        luxLiqVisibleCount: 2,
        luxShowFVG: true,
        luxBPR: false,
        luxFVGType: 'FVG',
        luxFVGVisibleCount: 2,
        luxShowNWOG: true,
        luxNWOGMax: 3,
        luxShowNDOG: false,
        luxNDOGMax: 1,
        luxFibMode: 'NONE',
        luxFibExtend: false,
        luxShowKillzones: false,
        // ── Quantum AI v8 ──
        showQuantumAI: false,
        quantumMinConf: 70,
        quantumVolatilityFilter: true,
        quantumVolThreshold: 0.2,
        showLiquidationHeatmap: false,
        liquidationHeatmapIntensity: 75,
        liquidationShowBubbles: true,
        liquidationShowSignalArrow: true,
        liquidationSmartMoneyBias: true,
        liquidationShowSmartMoneyHUD: true,
        liquidationShowTrailingCloud: true,
        liquidationShowTrueCVD: false,
        liquidationShowBiasTag: true,
        liquidationShowDeltaStrip: true,
        liquidationShowSpoofing: true,
        liquidationShowGEX: true,
        liquidationShowBookmap: true,
        liquidationBookmapIntensity: 50,
        liquidationBookmapHistoryMin: 120,
        liquidationSpoofingThreshold: 500000,
        liquidationShowMagnetZones: true,
        liquidationShowDeepWalls: true,
        liquidationDeepRangePct: 10,
        liquidationShowLeveragePools: true,
        liquidationPoolHorizon: '24h',
        liquidationShowTrajectory: true,
        // Supertrend Defaults
        showSupertrend: true,
        supertrendAtrPeriod: 10,
        supertrendMultiplier: 3.0,
        supertrendChangeATR: true,
        supertrendShowSignals: true,
        supertrendHighlighting: true,
        // MSB-OB Defaults
        showMsbOb: false,
        msbObZigzagLen: 9,
        msbObFibFactor: 0.33,
        msbObShowZigzag: true,
        msbObDeleteBroken: true,
        showCandlestickPatterns: false,
        // ── Wick Rejection S/R Defaults ──
        showWickSR: false,
        wickSRTimeframe: '15m',
        wickSRLookback: 300,
        wickSRMinTouches: 3,
        wickSRAtrPeriod: 14,
        wickSRAtrMultiplier: 0.5,
        wickSRShowZones: true,
        wickSRShowLabels: true,
        wickSRMtfTimeframes: [],
        wickSRShowFlipped: true,
        wickSRShowHud: true,
        wickSROrderbookConfluence: true,
        wickSRPresetVersion: 2,
        showVWAPSD: false,
        vwapSDMultiplier1: 1.0,
        vwapSDMultiplier2: 2.0,
        vwapSDMultiplier3: 2.5,
        vwapAnchor: 'Session',
        // ── Aether Flow System ──
        showAetherFlow: false,
        aetherUtBot: true,
        aetherSupertrend: true,
        aetherSmc: true,
        aetherFvg: true,
        // ── Liquidity Sweep, Swap & Iceberg Absorption ──
        showLiquiditySweepAbsorption: false,
        lsaSweepLookback: 20,
        lsaMinAbsorbedUsd: 50000,
        lsaAbsorptionWindowSec: 20,
        lsaMinReloads: 1,
        lsaMaxZones: 20,
        lsaSignalFilter: 'All',
        lsaShowIcebergMarkers: true,
        lsaShowLiquiditySwap: true,
        lsaShowBreakdownZones: true,
        lsaShowHistoricalZones: true,
        lsaShowHudSummary: true,
        lsaEnableAlerts: false,
        // ── Auto Trading Zone & Breakout/Breakdown Pro ──
        showTradingZone: false,
        tradingZoneLookback: 80,
        tradingZoneSensitivity: 'balanced',
        tradingZoneAtrMult: 0.45,
        tradingZoneConfirmOnClose: true,
        tradingZoneShowTargets: true,
        tradingZoneShowFakeouts: true,
        tradingZoneShowHistorical: false,
        tradingZoneShowMtf: true,
        tradingZoneMtfTimeframe: 'auto',
        tradingZoneL2Confluence: true,
        tradingZoneCvdFusion: true,
        tradingZoneLiqFusion: true,
        tradingZoneLiveForceArrow: true,
        tradingZoneShowPreBreakout: true,
        tradingZoneShowSlClusters: true,
        tradingZoneFootprintConfirm: true,
        tradingZoneSpikeShield: true,
        tradingZoneSpikeNewsMarkers: true,
        tradingZoneShowHud: true,
        tradingZoneEnableAlerts: true,
        tradingZoneVisualStyle: 'pro',
    };

/**
 * Clean indicator preset with all visual overlays & heavy indicators turned OFF.
 * Used as the initial state for newly added extra charts (+ Add Chart) so opening
 * up to 4 charts does not multiply CPU/GPU thermal load unnecessarily.
 */
export const CLEAN_INDICATOR_SETTINGS: IndicatorSettings = sanitizeIndicatorSettings({
    ...DEFAULT_INDICATOR_SETTINGS,
    showEMA: false,
    showBB: false,
    showRSI: false,
    showMACD: false,
    showVolume: false,
    showAutoFibo: false,
    showIchimoku: false,
    showTrendFinder: false,
    showUTBot: false,
    showSessions: false,
    showQuantumAI: false,
    showLiquidationHeatmap: false,
    showSMC: false,
    showHeatmap: false,
    showVPVR: false,
    showCVD: false,
    showFootprint: false,
    showDualEngine: false,
    showWatchlistScanner: false,
    showICTKillzones: false,
    showICTPO3: false,
    luxShowIndicator: false,
    showSupertrend: false,
    showMsbOb: false,
    showCandlestickPatterns: false,
    showWickSR: false,
    showVWAPSD: false,
    showAetherFlow: false,
    showLiquiditySweepAbsorption: false,
    showTradingZone: false,
    tradingZoneConfirmOnClose: true,
    tradingZoneLiveForceArrow: true,
    tradingZoneShowPreBreakout: true,
    tradingZoneShowSlClusters: true,
    tradingZoneFootprintConfirm: true,
    tradingZoneSpikeShield: true,
    tradingZoneSpikeNewsMarkers: true,
});

export const useBotStore = create<BotState>()(
    persist(
        (set) => ({
            activeWallHunterId: null,
            setActiveWallHunterId: (id) => set({ activeWallHunterId: id }),
            activeBotsByChartId: {},
            setBotForChart: (chartId, id) => set((state) => ({ activeBotsByChartId: { ...state.activeBotsByChartId, [chartId]: id } })),
            removeBotForChart: (chartId) => set((state) => {
                const newBots = { ...state.activeBotsByChartId };
                delete newBots[chartId];
                return { activeBotsByChartId: newBots };
            }),
            pendingUtBotSync: null,
            setPendingUtBotSync: (payload) => set({ pendingUtBotSync: payload }),
            pendingTrendFinderSync: null,
            setPendingTrendFinderSync: (payload) => set({ pendingTrendFinderSync: payload }),
            pendingAutoFiboSync: null,
            setPendingAutoFiboSync: (payload) => set({ pendingAutoFiboSync: payload }),
            pendingEmaSync: null,
            setPendingEmaSync: (payload) => set({ pendingEmaSync: payload }),
            pendingSmcSync: null,
            setPendingSmcSync: (payload) => set({ pendingSmcSync: payload }),
            pendingDeltaProfileSync: null,
            setPendingDeltaProfileSync: (payload) => set({ pendingDeltaProfileSync: payload }),
            pendingFootprintSync: null,
            setPendingFootprintSync: (payload) => set({ pendingFootprintSync: payload }),
            pendingTradeBubbleSync: null,
            setPendingTradeBubbleSync: (payload) => set({ pendingTradeBubbleSync: payload }),
            pendingSpoofingSync: null,
            setPendingSpoofingSync: (payload) => set({ pendingSpoofingSync: payload }),
            pendingAnchoredVwapSync: null,
            setPendingAnchoredVwapSync: (payload) => set({ pendingAnchoredVwapSync: payload }),
            pendingOibSync: null,
            setPendingOibSync: (payload) => set({ pendingOibSync: payload }),
            pendingTpoSync: null,
            setPendingTpoSync: (payload) => set({ pendingTpoSync: payload }),
            pendingDeltaDivergenceSync: null,
            setPendingDeltaDivergenceSync: (payload) => set({ pendingDeltaDivergenceSync: payload }),
            pendingWickSrSync: null,
            setPendingWickSrSync: (payload) => set({ pendingWickSrSync: payload }),
            pendingTradingZoneSync: null,
            setPendingTradingZoneSync: (payload) => set({ pendingTradingZoneSync: payload }),
            indicatorSettings: DEFAULT_INDICATOR_SETTINGS,
            indicatorSettingsByChartId: {
                main: DEFAULT_INDICATOR_SETTINGS,
            },
            setIndicatorSettings: (settings) => set((state) => {
                const nextMain = sanitizeIndicatorSettings({ ...state.indicatorSettings, ...settings });
                return {
                    indicatorSettings: nextMain,
                    indicatorSettingsByChartId: {
                        ...state.indicatorSettingsByChartId,
                        main: nextMain,
                    },
                };
            }),
            setChartIndicatorSettings: (chartId, settings) => set((state) => {
                const base = chartId === 'main'
                    ? (state.indicatorSettingsByChartId?.main || state.indicatorSettings || DEFAULT_INDICATOR_SETTINGS)
                    : (state.indicatorSettingsByChartId?.[chartId] || CLEAN_INDICATOR_SETTINGS);
                const next = sanitizeIndicatorSettings({ ...base, ...settings });
                if (chartId === 'main') {
                    return {
                        indicatorSettings: next,
                        indicatorSettingsByChartId: {
                            ...state.indicatorSettingsByChartId,
                            main: next,
                        },
                    };
                }
                return {
                    indicatorSettingsByChartId: {
                        ...state.indicatorSettingsByChartId,
                        [chartId]: next,
                    },
                };
            }),
            resetChartIndicatorSettings: (chartId) => set((state) => {
                const clean = { ...CLEAN_INDICATOR_SETTINGS };
                if (chartId === 'main') {
                    return {
                        indicatorSettings: clean,
                        indicatorSettingsByChartId: {
                            ...state.indicatorSettingsByChartId,
                            main: clean,
                        },
                    };
                }
                return {
                    indicatorSettingsByChartId: {
                        ...state.indicatorSettingsByChartId,
                        [chartId]: clean,
                    },
                };
            }),
        }),
        {
            name: 'bot-store-storage',
            onRehydrateStorage: () => (state) => {
                if (!state) return;
                state.pendingUtBotSync = null;
                state.pendingTrendFinderSync = null;
                state.pendingAutoFiboSync = null;
                state.pendingEmaSync = null;
                state.pendingSmcSync = null;
                state.pendingWickSrSync = null;
                state.pendingTradingZoneSync = null;
                const migrateUtBotPreset = (cfg: IndicatorSettings): IndicatorSettings => {
                    let next = cfg;
                    if (!next.utBotPresetVersion || next.utBotPresetVersion < 2) {
                        next = { ...next, ...PRO_UT_BOT_DEFAULTS };
                    }
                    if (!next.wickSRPresetVersion || next.wickSRPresetVersion < 2) {
                        next = {
                            ...next,
                            wickSRMinTouches: next.wickSRMinTouches === 25 ? 3 : next.wickSRMinTouches,
                            wickSRPresetVersion: 2,
                        };
                    }
                    return next;
                };
                if (state.indicatorSettings) {
                    state.indicatorSettings = sanitizeIndicatorSettings(
                        migrateUtBotPreset({
                            ...DEFAULT_INDICATOR_SETTINGS,
                            ...state.indicatorSettings,
                        })
                    );
                }
                const sanitizedMap: Record<string, IndicatorSettings> = {};
                const existingMap = state.indicatorSettingsByChartId || {};
                for (const [chartId, cfg] of Object.entries(existingMap)) {
                    if (cfg) {
                        sanitizedMap[chartId] = sanitizeIndicatorSettings(
                            migrateUtBotPreset({
                                ...CLEAN_INDICATOR_SETTINGS,
                                ...cfg,
                            })
                        );
                    }
                }
                // Keep 'main' synced with indicatorSettings for backward compatibility
                sanitizedMap.main = state.indicatorSettings || sanitizedMap.main || DEFAULT_INDICATOR_SETTINGS;
                state.indicatorSettingsByChartId = sanitizedMap;
            },
        }
    )
);
