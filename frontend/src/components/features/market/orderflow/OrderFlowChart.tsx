import React, { Suspense, lazy, useEffect, useRef, useMemo, useState, useCallback } from 'react';
import { createChart, ISeriesApi, CandlestickData, CandlestickSeries, LineSeries, HistogramSeries, createSeriesMarkers, LineStyle, LineType } from 'lightweight-charts';
import { WickSRRenderer, WickSrBotSyncAction } from '@/components/features/market/WickSRRenderer';
import { useSmartSR } from '@/hooks/useSmartSR';
import { LiquiditySweepAbsorptionRenderer } from '@/components/features/market/LiquiditySweepAbsorptionRenderer';
import { useLiquiditySweepAbsorption } from '@/hooks/useLiquiditySweepAbsorption';
import { subscribeLiveTradeTicks, getLatestLiveTick } from '@/hooks/useLevel2MarketData';
import { SpreadCorridorPrimitive } from '@/components/features/market/SpreadCorridorPrimitive';
import { LiveFeedHealthBadge } from '@/components/features/market/LiveFeedHealthBadge';
import { SweepMomentumTracker } from '@/utils/sweepMomentumTracker';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useOrderFlowData } from '@/hooks/useOrderFlowData';
import { useHeatmapData } from '@/hooks/useHeatmapData';
import { useIcebergEvents } from '@/hooks/useIcebergEvents.tsx';
import { useMLSetupEvents } from '@/hooks/useMLSetupEvents';
import { marketDepthService } from '@/services/marketDepthService';
import { CrosshairDeltaOverlay } from '@/components/features/market/CrosshairDeltaOverlay';
import { LiquidityHeatmapRenderer } from '@/components/features/market/LiquidityHeatmapRenderer';
import { ChartWatermark } from '@/components/features/market/ChartWatermark';
import { VolumeProfileWidget } from '@/components/features/market/VolumeProfileWidget';
import { CVDChart } from '@/components/features/market/CVDChart';
import { FootprintRenderer, FootprintCandleData } from '@/components/features/market/FootprintRenderer';
import { OrderFlowControlsBar } from '@/components/features/market/OrderFlowControlsBar';
import { CandleFlowDominanceRenderer } from '@/components/features/market/CandleFlowDominanceRenderer';
import { FootprintInspectorCard } from '@/components/features/market/FootprintInspectorCard';
import { FootprintSummaryMatrix } from '@/components/features/market/FootprintSummaryMatrix';
import { OrderFlowViewConfig, loadOrderFlowViewConfig, saveOrderFlowViewConfig } from '@/types/orderflow';
import { LiquidationRenderer } from '@/components/features/market/LiquidationRenderer';
import { SmartMoneyHUD } from '@/components/features/market/SmartMoneyHUD';
import { useGodModeData } from '@/hooks/useGodModeData';
import { FibonacciCloudRenderer, FibonacciData } from '@/components/features/market/FibonacciCloudRenderer';
import { AutoFiboHUD } from '@/components/features/market/AutoFiboHUD';
import { EmaCloudRenderer } from '@/components/features/market/EmaCloudRenderer';
import { EmaProHUD } from '@/components/features/market/EmaProHUD';
import { applySlopeColors, buildAtrBands, buildRibbonCloud, calculateFlexibleMA, calculateMTFFlexibleMA, calculateWilderATR, computeSlopeState, detectRibbonCrossovers, EmaCloudData, EmaCrossSignal, EmaHudTelemetry, EmaTelemetryLine, findEmaWallConfluence, RIBBON_DEFAULT_COLORS } from '@/utils/emaPro';
import { IchimokuRenderer } from '@/components/features/market/IchimokuRenderer';
import { IchimokuHUD } from '@/components/features/market/IchimokuHUD';
import type { IchimokuProResult } from '@/utils/ichimokuPro';
import { QuantumAiResult } from '@/utils/quantumAi';
import { calculateGodModeSignal } from '@/utils/godModeSignal';
import { safeRemoveChart } from '@/utils/chartLifecycle';
import { IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { MACDRenderer } from '@/components/features/market/MACDRenderer';
import { calculateBollingerBands, BollingerBandsDataPoint, calculateRSI, TrendFinderResult, UTBotDataPoint, calculateSessions, SessionData, SupertrendDataPoint, MsbObResult, VWAPSDDataPoint, reconcileHtfCandlesWithLive, DEFAULT_EMA_TIMEFRAMES, intervalToSeconds } from '@/utils/indicators';
import { TrendFinderRenderer } from '@/components/features/market/TrendFinderRenderer';
import { TrendFinderHUD } from '@/components/features/market/TrendFinderHUD';
import { TrendMtfConfluence } from '@/utils/adaptiveTrendPro';
import { TradingZoneRenderer } from '@/components/features/market/TradingZoneRenderer';
import { TradingZoneHUD, TradingZoneBotSyncPayload } from '@/components/features/market/TradingZoneHUD';
import { TradingZoneMtfConfluence, TradingZoneResult } from '@/utils/tradingZonePro';
import { SessionsRenderer } from '@/components/features/market/SessionsRenderer';
import { SupertrendRenderer } from '@/components/features/market/SupertrendRenderer';
import { UTBotPrimitive } from '@/components/features/market/UTBotPrimitive';
import { UTBotHUD, playUTBotSignalSound } from '@/components/features/market/UTBotHUD';
import { calculateUTBotPro, UTBotProResult } from '@/utils/utBotPro';
import { MsbObRenderer } from '@/components/features/market/MsbObRenderer';
import { SMCRenderer } from '@/components/features/market/SMCRenderer';
import { SmcProHUD } from '@/components/features/market/SmcProHUD';
import { SMCResult } from '@/utils/smartMoneyConcepts';
import { SmcProOverlayData } from '@/utils/smcPro';
import { ICTResult } from '@/utils/ictKillzones';
import { ICTKillzonesRenderer } from '@/components/features/market/ICTKillzonesRenderer';
import { LuxIctResult } from '@/utils/luxIctConcepts';
import { LuxIctRenderer } from '@/components/features/market/LuxIctRenderer';
import { BollingerBandsRenderer } from '@/components/features/market/BollingerBandsRenderer';
import { ICTPO3Renderer, ICTPO3Data } from '@/components/features/market/ICTPO3Renderer';
import { SessionsDashboard, SessionStatus } from '@/components/features/market/SessionsDashboard';
import { useTheme } from '@/context/ThemeContext';
import { ManualTradeModal } from '@/components/features/market/ManualTradeModal';
import { snapPriceToWallMagnet, formatWallSizeCompact, OrderbookWall } from '@/utils/liquidityWallMagnet';
import { AetherFlowRenderer } from '@/components/features/market/AetherFlowRenderer';
import { useAetherFlowData } from '@/hooks/useAetherFlowData';
import { PredictionResult } from '@/components/features/market/ModelPredictorModal';
import { MLPredictionRenderer } from '@/components/features/market/MLPredictionRenderer';
import { DeltaProfileRenderer, DeltaProfileBotSyncAction } from '@/components/features/market/AdvancedMetrics/DeltaProfileRenderer';
import { FootprintImbalanceRenderer, FootprintBotSyncAction } from '@/components/features/market/AdvancedMetrics/FootprintImbalanceRenderer';
import { TradeBubbleChartRenderer, TradeBubbleBotSyncAction } from '@/components/features/market/AdvancedMetrics/TradeBubbleChartRenderer';
import { SpoofingDetectionRenderer, SpoofingBotSyncAction } from '@/components/features/market/AdvancedMetrics/SpoofingDetectionRenderer';
import { AnchoredVWAPRenderer, AnchoredVwapBotSyncAction } from '@/components/features/market/AdvancedMetrics/AnchoredVWAPRenderer';
import { VWAPSDRenderer } from '@/components/features/market/AdvancedMetrics/VWAPSDRenderer';
import { OIBOscillatorRenderer, OibBotSyncAction } from '@/components/features/market/AdvancedMetrics/OIBOscillatorRenderer';
import { TPOProfileRenderer, TpoBotSyncAction } from '@/components/features/market/AdvancedMetrics/TPOProfileRenderer';
import { DeltaDivergenceRenderer, DeltaDivBotSyncAction } from '@/components/features/market/AdvancedMetrics/DeltaDivergenceRenderer';
import { MLPredictionCloudRenderer } from '@/components/features/market/AdvancedMetrics/MLPredictionCloudRenderer';
import { manualTradeService, FastPositionResponse } from '@/services/manualTradeService';
import { toast } from 'react-hot-toast';
import { OpenLimitOrder } from '@/hooks/useOpenOrders';
import { TradePositionOverlay } from '@/components/features/market/TradePositionOverlay';
import { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { CandlestickTooltip, TooltipCandleData } from '@/components/features/market/CandlestickTooltip';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { alignCandleBucketSec, alignCandleBucketMs, getNextCandleCloseMs, sanitizeAndSortCandles } from '@/utils/candleTime';
import { CandleCountdown } from './CandleCountdown';
import { parseIntervalToMs, formatDisplayPrice, startStaggeredInterval, ChartDragBracketEntry, chartDragBracketRegistry } from './orderFlowHelpers';

import { useChartStructureIndicators } from './hooks/useChartStructureIndicators';
import { useChartProOverlayIndicators } from './hooks/useChartProOverlayIndicators';
import { useWallAndBotLines } from './hooks/useWallAndBotLines';
import { useChartOrderDrag } from './hooks/useChartOrderDrag';
import { useLiveMarketLines } from './hooks/useLiveMarketLines';
import { QuantumAiHud } from './QuantumAiHud';
import { OrderDragConfirmModal } from './OrderDragConfirmModal';

const DualEngineDashboard = lazy(() =>
    import('@/components/features/market/DualEngineDashboard').then(m => ({ default: m.DualEngineDashboard }))
);
const WatchlistScanner = lazy(() =>
    import('@/components/features/market/WatchlistScanner').then(m => ({ default: m.WatchlistScanner }))
);

export const OrderFlowChart = React.memo<{ chartId?: string; exchange: string; symbol: string; interval: string; walls: { price: number, type: 'buy' | 'sell', size?: number }[]; bids?: any[]; asks?: any[]; heatmapLevels?: any[]; heatmapBucketSize?: number; currentPrice: number; showFootprint: boolean; showCVD: boolean; showHeatmap: boolean; showVPVR: boolean; indicatorSettings: IndicatorSettings; tradeEvent: any; botStatus: any; openOrders: OpenLimitOrder[]; activePosition?: FastPositionResponse | null; advancedMetrics: AdvancedMetricsSettings; advancedMetricsData: any; selectedApiKeyId: string | null; predictionResult: PredictionResult | null; activeMLModelId: string | null; onAIPredictClick?: (price: number) => void; onChartBackgroundClick?: (price: number) => void; showCrosshairAIPredict?: boolean; bestBid?: number; bestAsk?: number; showLastPriceLine?: boolean; showBidAsk?: boolean; showMarkPrice?: boolean; showCrosshairDelta?: boolean; isActiveChart?: boolean; totalChartsCount?: number; chartSlotIndex?: number; isProUser?: boolean; onVisibleTimeRangeChange?: (range: { from: number; to: number } | null) => void; onSyncDeltaProfileToBot?: (action: DeltaProfileBotSyncAction) => void; onSyncFootprintToBot?: (action: FootprintBotSyncAction) => void; onSyncTradeBubbleToBot?: (action: TradeBubbleBotSyncAction) => void; onSyncSpoofingToBot?: (action: SpoofingBotSyncAction) => void; onSyncAnchoredVwapToBot?: (action: AnchoredVwapBotSyncAction) => void; onSyncOibToBot?: (action: OibBotSyncAction) => void; onSyncTpoToBot?: (action: TpoBotSyncAction) => void; onSyncDeltaDivToBot?: (action: DeltaDivBotSyncAction) => void; onSyncWickSrToBot?: (action: WickSrBotSyncAction) => void; onPickAnchoredVwapTime?: (anchorTimeSec: number) => void; onCreateDeltaPriceAlert?: (price: number, levelLabel: string) => void; onToggleDeltaFlipWatch?: (price: number) => void; onToggleUTBotAlerts?: () => void; onSyncUTBotToBot?: () => void; onToggleTrendFinderAlerts?: () => void; onSyncTrendFinderToBot?: (detectedPeriod?: number) => void; onToggleAutoFiboAlerts?: () => void; onSyncAutoFiboToBot?: (targetLevel: number) => void; onToggleEmaAlerts?: () => void; onSyncEmaToBot?: () => void; onToggleIchimokuAlerts?: () => void; onToggleSmcAlerts?: () => void; onSyncSmcToBot?: (ctx?: { swingBias: 'bullish' | 'bearish' | 'neutral'; internalBias: 'bullish' | 'bearish' | 'neutral' }) => void; onToggleTradingZoneAlerts?: () => void; onSyncTradingZoneToBot?: (payload: TradingZoneBotSyncPayload) => void }>(({ chartId = 'main', exchange, symbol, interval, walls, bids = [], asks = [], heatmapLevels, heatmapBucketSize: liveHeatmapBucketSize, currentPrice, showFootprint, showCVD, showHeatmap, showVPVR, indicatorSettings, tradeEvent, botStatus, openOrders, activePosition = null, advancedMetrics, advancedMetricsData, selectedApiKeyId, predictionResult, activeMLModelId, onAIPredictClick, onChartBackgroundClick, showCrosshairAIPredict = false, bestBid = 0, bestAsk = 0, showLastPriceLine = true, showBidAsk = false, showMarkPrice = true, showCrosshairDelta = true, isActiveChart = true, totalChartsCount = 1, chartSlotIndex = 0, isProUser = false, onVisibleTimeRangeChange, onSyncDeltaProfileToBot, onSyncFootprintToBot, onSyncTradeBubbleToBot, onSyncSpoofingToBot, onSyncAnchoredVwapToBot, onSyncOibToBot, onSyncTpoToBot, onSyncDeltaDivToBot, onSyncWickSrToBot, onPickAnchoredVwapTime, onCreateDeltaPriceAlert, onToggleDeltaFlipWatch, onToggleUTBotAlerts, onSyncUTBotToBot, onToggleTrendFinderAlerts, onSyncTrendFinderToBot, onToggleAutoFiboAlerts, onSyncAutoFiboToBot, onToggleEmaAlerts, onSyncEmaToBot, onToggleIchimokuAlerts, onToggleSmcAlerts, onSyncSmcToBot, onToggleTradingZoneAlerts, onSyncTradingZoneToBot }) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<any>(null);
    const candlestickSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const quickTradeGhostLineRef = useRef<any>(null);
    const chartBracketGhostLineRef = useRef<any>(null);
    const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const emaSeriesMapRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
    const htfCandlesCacheRef = useRef<Record<string, { candles: any[]; lastFetch: number }>>({});
    const htfEmaInFlightRef = useRef<Set<string>>(new Set());
    const [mtfEmaValues, setMtfEmaValues] = useState<Record<string, number>>({});
    const [emaCloudData, setEmaCloudData] = useState<EmaCloudData | null>(null);
    const lastEmaHudSigRef = useRef<string>('');
    const emaMarkersRef = useRef<any[]>([]);
    const emaAlertCooldownRef = useRef<Map<string, number>>(new Map());
    const prevEmaAlertPriceRef = useRef<number>(0);
    const lastAlertedEmaCrossRef = useRef<string>('');
    const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const bbMiddleSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const utBotPrimitiveRef = useRef<UTBotPrimitive | null>(null);
    const prevUTBotStateRef = useRef<boolean>(false);
    const utBotMarkersRef = useRef<any[]>([]);
    const lastAlertedUtBotSigRef = useRef<string>('');
    const lastUtBotHudSigRef = useRef<string>('');
    const lastUtBotCandleCountRef = useRef<number>(0);
    const [utBotHudData, setUtBotHudData] = useState<Pick<UTBotProResult, 'marketBias' | 'backtest' | 'activeSetup' | 'latestAdx' | 'latestRsi'> | null>(null);
    const syncUTBotOverlayRef = useRef<(candles: any[], settings: IndicatorSettings, liveLastOnly?: boolean, isInitialLoad?: boolean) => void>(() => {});
    const mlPredictionMarkersRef = useRef<any[]>([]);
    const quantumAiMarkersRef = useRef<any[]>([]);
    const botTradeMarkersRef = useRef<any[]>([]);
    const patternMarkersRef = useRef<any[]>([]);
    const aetherMarkersRef = useRef<any[]>([]);
    const godModeMarkersRef = useRef<any[]>([]);
    const botStatusIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const wallLinesRef = useRef<Map<string, any>>(new Map());
    const currentPriceLineRef = useRef<any>(null);
    const liquidationLineRef = useRef<any>(null);
    const bidLineRef = useRef<any>(null);
    const askLineRef = useRef<any>(null);
    const markLineRef = useRef<any>(null);
    const spreadCorridorPrimitiveRef = useRef<SpreadCorridorPrimitive | null>(null);
    const lastPriceLineRenderedRef = useRef<{ price: number; side: 'buy' | 'sell' | null; title: string; lineWidth: number }>({
        price: 0,
        side: null,
        title: '',
        lineWidth: 1,
    });
    const lastBidPriceRenderedRef = useRef<number>(0);
    const lastAskPriceRenderedRef = useRef<number>(0);
    const lastMarkPriceRenderedRef = useRef<number>(0);
    const lastBidLabelVisibleRef = useRef<boolean>(true);
    const lastAskLabelVisibleRef = useRef<boolean>(true);
    const lastMarkLabelVisibleRef = useRef<boolean>(true);
    const hasLiveBboRef = useRef<boolean>(false);
    const showLastPriceLineRef = useRef<boolean>(showLastPriceLine);
    showLastPriceLineRef.current = showLastPriceLine;
    const showBidAskRef = useRef<boolean>(showBidAsk);
    showBidAskRef.current = showBidAsk;
    const bestBidPropRef = useRef<number>(bestBid);
    const bestAskPropRef = useRef<number>(bestAsk);
    bestBidPropRef.current = bestBid;
    bestAskPropRef.current = bestAsk;
    const sweepTrackerRef = useRef<SweepMomentumTracker>(new SweepMomentumTracker());
    const sweepDecayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const reconcileAxisLabelCollisionsRef = useRef<() => void>(() => {});
    const mlEntryLineRef = useRef<any>(null);
    const mlSlLineRef = useRef<any>(null);
    const mlTpLineRef = useRef<any>(null);
    const aiClickPriceLineRef = useRef<any>(null);
    const showCrosshairAIPredictRef = useRef<boolean>(showCrosshairAIPredict);
    const crosshairBtnRef = useRef<HTMLButtonElement>(null);
    const crosshairPriceRef = useRef<number | null>(null);
    const lastCandleRef = useRef<CandlestickData | null>(null);
    const historyLoadedRef = useRef<boolean>(false);
    const allCandlesRef = useRef<any[]>([]);
    const candlesVersionRef = useRef<number>(0);
    const [candlesReadyTick, setCandlesReadyTick] = useState(0);
    const lastTooltipUpdateAtRef = useRef<number>(0);
    const lastTooltipTimeRef = useRef<number | string | null>(null);
    const lastTradeEventRef = useRef<any>(null);
    const lastProcessedPriceRef = useRef<number>(0);
    const prevPositionRef = useRef<boolean>(false);
    const markersPluginRef = useRef<any>(null);
    const deviceProfile = useDeviceProfile();
    const isThermalGuard = deviceProfile.isThermalGuardActive;
    // Scale & stagger indicator recalculation intervals under mobile/tablet thermal guard
    // when multiple charts (2-4) are open so Samsung A34 / Redmi Pad 2 Pro avoid CPU spikes.
    const thermalIntervalScale = useMemo(() => {
        if (!isThermalGuard || totalChartsCount <= 1) return 1;
        if (isActiveChart) return totalChartsCount >= 3 ? 1.25 : 1;
        return totalChartsCount >= 3 ? 2.0 : 1.5;
    }, [isThermalGuard, totalChartsCount, isActiveChart]);
    const staggerDelayMs = (isThermalGuard && totalChartsCount > 1) ? chartSlotIndex * 350 : 0;
    const indicatorIntervalMs = Math.round(deviceProfile.timings.indicatorIntervalMs * thermalIntervalScale);
    const [fiboData, setFiboData] = useState<FibonacciData | null>(null);
    const [ichimokuData, setIchimokuData] = useState<IchimokuProResult | null>(null);
    const ichimokuDataRef = useRef<IchimokuProResult | null>(null);
    ichimokuDataRef.current = ichimokuData;
    const [trendFinderData, setTrendFinderData] = useState<TrendFinderResult | null>(null);
    const [trendFinderMtfData, setTrendFinderMtfData] = useState<TrendMtfConfluence | null>(null);
    const lastAlertedTrendSigRef = useRef<string>('');
    const trendFinderInitedRef = useRef<boolean>(false);
    const indicatorSettingsRef = useRef(indicatorSettings);
    indicatorSettingsRef.current = indicatorSettings;
    const [orderFlowConfig, setOrderFlowConfig] = useState<OrderFlowViewConfig>(() => loadOrderFlowViewConfig());
    const orderFlowConfigRef = useRef<OrderFlowViewConfig>(orderFlowConfig);
    orderFlowConfigRef.current = orderFlowConfig;
    const showFootprintRef = useRef<boolean>(showFootprint);
    showFootprintRef.current = showFootprint;
    const [inspectedCandle, setInspectedCandle] = useState<FootprintCandleData | null>(null);
    const updateOrderFlowConfig = useCallback((patch: Partial<OrderFlowViewConfig>) => {
        setOrderFlowConfig((prev) => {
            const next = { ...prev, ...patch };
            saveOrderFlowViewConfig(next);
            return next;
        });
    }, []);
    const isOrderFlowOverlayActive = Boolean(
        showVPVR ||
            showCVD ||
            showFootprint ||
            ((showHeatmap || indicatorSettings.showHeatmap) && orderFlowConfig.showCandleBias) ||
            indicatorSettings.showQuantumAI ||
            (indicatorSettings.showUTBot && indicatorSettings.utBotOrderFlowConfirm) ||
            (isProUser && indicatorSettings.showTradingZone && indicatorSettings.tradingZoneCvdFusion !== false)
    );
    const { vpvrData, cvdData, cvdMeta, footprintData, loading: orderFlowLoading } = useOrderFlowData(
        symbol,
        exchange,
        interval,
        isOrderFlowOverlayActive,
        showFootprint,
        orderFlowConfig.tickStep,
        orderFlowConfig.imbalanceRatio,
        orderFlowConfig.stackedCount
    );
    const chartSplitContainerRef = useRef<HTMLDivElement>(null);
    const [cvdPaneHeightPct, setCvdPaneHeightPct] = useState<number>(() => {
        try {
            const raw = localStorage.getItem('cosmo_cvd_pane_height_pct');
            const parsed = raw ? Number(raw) : NaN;
            if (Number.isFinite(parsed) && parsed >= 14 && parsed <= 48) return parsed;
        } catch {}
        return 24;
    });
    const [isResizingCvdPane, setIsResizingCvdPane] = useState<boolean>(false);
    const cvdSplitterCleanupRef = useRef<(() => void) | null>(null);
    useEffect(() => {
        return () => {
            cvdSplitterCleanupRef.current?.();
        };
    }, []);
    const handleCvdSplitterPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        const container = chartSplitContainerRef.current;
        if (!container) return;
        cvdSplitterCleanupRef.current?.();
        setIsResizingCvdPane(true);
        let latestPct = cvdPaneHeightPct;

        const onMove = (moveEvent: PointerEvent) => {
            const rect = container.getBoundingClientRect();
            if (rect.height <= 0) return;
            const rawPct = ((rect.bottom - moveEvent.clientY) / rect.height) * 100;
            latestPct = Math.max(14, Math.min(48, Math.round(rawPct * 10) / 10));
            setCvdPaneHeightPct(latestPct);
        };
        const cleanup = () => {
            setIsResizingCvdPane(false);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            cvdSplitterCleanupRef.current = null;
        };
        const onUp = () => {
            cleanup();
            try {
                localStorage.setItem('cosmo_cvd_pane_height_pct', String(latestPct));
            } catch {}
        };
        cvdSplitterCleanupRef.current = cleanup;
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }, [cvdPaneHeightPct]);
    const handleCvdSplitterDoubleClick = useCallback(() => {
        setCvdPaneHeightPct(24);
        try {
            localStorage.setItem('cosmo_cvd_pane_height_pct', '24');
        } catch {}
    }, []);
    const wallsRef = useRef(walls);
    wallsRef.current = walls;
    const footprintDataRef = useRef(footprintData);
    footprintDataRef.current = footprintData;
    const cvdDataRef = useRef(cvdData);
    cvdDataRef.current = cvdData;
    const cvdMetaRef = useRef(cvdMeta);
    cvdMetaRef.current = cvdMeta;
    const showHeatmapOverlay = Boolean(showHeatmap || indicatorSettings.showHeatmap);
    const { heatmapData: realHeatmapData, bucketSize: heatmapBucketSize } = useHeatmapData(
        symbol,
        exchange,
        showHeatmapOverlay,
        interval,
        bids,
        asks,
        heatmapLevels,
        liveHeatmapBucketSize
    );
    useIcebergEvents(symbol);
    const mlSetup = useMLSetupEvents(symbol);
    const showGodMode = Boolean(indicatorSettings.showLiquidationHeatmap);
    const godModeData = useGodModeData(
        symbol,
        showGodMode,
        exchange,
        indicatorSettings.liquidationPoolHorizon || '24h'
    );
    const [sessionsData, setSessionsData] = useState<{ a: SessionData[]; b: SessionData[]; c: SessionData[]; d: SessionData[]; }>({
        a: [], b: [], c: [], d: []
    });
    const [sessionStatuses, setSessionStatuses] = useState<SessionStatus[]>([]);
    const [smcData, setSmcData] = useState<SMCResult | null>(null);
    const [smcProData, setSmcProData] = useState<SmcProOverlayData | null>(null);
    const smcAlertCooldownRef = useRef<Map<string, number>>(new Map());
    const prevSmcAlertPriceRef = useRef<number>(0);
    const lastAlertedSmcStructRef = useRef<string>('');
    const smcHtfInFlightRef = useRef<Set<string>>(new Set());
    const [ictData, setIctData] = useState<ICTResult | null>(null);
    const [ictPO3Data, setIctPO3Data] = useState<ICTPO3Data | null>(null);
    const [luxIctData, setLuxIctData] = useState<LuxIctResult | null>(null);
    const [quantumAiData, setQuantumAiData] = useState<QuantumAiResult[]>([]);
    const [supertrendData, setSupertrendData] = useState<SupertrendDataPoint[]>([]);
    const [msbObData, setMsbObData] = useState<MsbObResult | null>(null);
    const [patternData, setPatternData] = useState<any[]>([]); // Added for patterns
    const {
        smartSrData: wickSRData,
        smartSrMeta: wickSRMeta,
        smartSrLoading: wickSRLoading,
        smartSrError: wickSRError,
    } = useSmartSR(symbol, exchange, Boolean(indicatorSettings.showWickSR), {
        timeframe: indicatorSettings.wickSRTimeframe || '15m',
        lookback: indicatorSettings.wickSRLookback,
        minTouches: indicatorSettings.wickSRMinTouches,
        atrPeriod: indicatorSettings.wickSRAtrPeriod,
        atrMultiplier: indicatorSettings.wickSRAtrMultiplier,
        mtfTimeframes: indicatorSettings.wickSRMtfTimeframes,
        includeOrderbook: indicatorSettings.wickSROrderbookConfluence !== false,
        includeFlipped: indicatorSettings.wickSRShowFlipped !== false,
        proUnlocked: isProUser,
    });
    const [bbData, setBbData] = useState<BollingerBandsDataPoint[]>([]);
    const [vwapSDData, setVwapSDData] = useState<VWAPSDDataPoint[]>([]);
    const [tradingZoneData, setTradingZoneData] = useState<TradingZoneResult | null>(null);
    const [tradingZoneMtfData, setTradingZoneMtfData] = useState<TradingZoneMtfConfluence | null>(null);
    const tradingZoneInitedRef = useRef<boolean>(false);
    const tradingZoneContextKeyRef = useRef<string>('');
    const lastAlertedTradingZoneRef = useRef<string>('');
    const tradingZoneHtfInFlightRef = useRef<Set<string>>(new Set());
    const latestTradingZoneResultRef = useRef<TradingZoneResult | null>(null);
    const liveOrderbookRef = useRef<{ bids: any[]; asks: any[]; walls: any[] }>({ bids: [], asks: [], walls: [] });
    liveOrderbookRef.current = { bids, asks, walls };
    const [tooltipData, setTooltipData] = useState<TooltipCandleData | null>(null);
    const [tooltipPos, setTooltipPos] = useState<{ x: number, y: number } | null>(null);

    const { data: aetherFlowData } = useAetherFlowData(symbol, exchange, interval, indicatorSettings.showAetherFlow);
    const { zones: liquidityAbsorptionZones } = useLiquiditySweepAbsorption(
        symbol,
        exchange,
        interval,
        indicatorSettings,
        Boolean(indicatorSettings.showLiquiditySweepAbsorption),
        currentPrice
    );

    // Default to the right side (rough estimate, can be adjusted by screen size)
    const [quantumAiHudPos, setQuantumAiHudPos] = useState(() => {
        const savedPos = localStorage.getItem('quantumAiHudPos');
        if (savedPos) {
            try {
                return JSON.parse(savedPos);
            } catch (e) {
                return { x: window.innerWidth - 320, y: 150 };
            }
        }
        return { x: window.innerWidth - 320, y: 150 };
    });

    const [isDraggingQuantumAi, setIsDraggingQuantumAi] = useState(false);
    const dragStartRef = useRef({ x: 0, y: 0 });
    const quantumAiHudPosRef = useRef(quantumAiHudPos);
    quantumAiHudPosRef.current = quantumAiHudPos;

    // Live identity refs for async stale-response guards (syncMtfEma, tab-resume backfill, scrollback)
    const activeSymbolRef = useRef(symbol);
    activeSymbolRef.current = symbol;
    const activeExchangeRef = useRef(exchange);
    activeExchangeRef.current = exchange;
    const activeIntervalRef = useRef(interval);
    activeIntervalRef.current = interval;

    // Order Flow Pro View Helpers (Fit Zoom, Hollow/Dim Candles, Inspector Cleanup) + dynamic axis widths
    const handleFitFootprintZoom = useCallback(() => {
        const ts = chartRef.current?.timeScale?.();
        if (!ts) return;
        const isAtas = orderFlowConfigRef.current.footprintLayout === 'atas';
        const count = allCandlesRef.current.length;
        if (count > 0) {
            ts.setVisibleLogicalRange({
                from: Math.max(0, count - (isAtas ? 12 : 18)),
                to: count + 2,
            });
        } else {
            ts.applyOptions({ barSpacing: isAtas ? 64 : 44 });
        }
    }, []);

    useEffect(() => {
        if (!showFootprint || !orderFlowConfig.showInspectorCard) {
            setInspectedCandle(null);
        }
    }, [showFootprint, orderFlowConfig.showInspectorCard]);

    // Visible-Range Delta Profile (VRDP) debounced viewport sync (only active when Visible scope is enabled)
    useEffect(() => {
        const chart = chartRef.current;
        if (
            !chart ||
            !advancedMetrics.showDeltaProfile ||
            advancedMetrics.deltaProfileScope !== 'visible' ||
            !onVisibleTimeRangeChange
        ) {
            onVisibleTimeRangeChange?.(null);
            return;
        }
        let timer: ReturnType<typeof setTimeout> | null = null;
        const emitRange = () => {
            try {
                const vr = chart.timeScale()?.getVisibleRange?.();
                if (vr && typeof vr.from === 'number' && typeof vr.to === 'number' && vr.to > vr.from) {
                    onVisibleTimeRangeChange({ from: Math.floor(vr.from), to: Math.ceil(vr.to) });
                }
            } catch {}
        };
        const scheduleEmit = () => {
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(emitRange, 450);
        };
        emitRange();
        const ts = chart.timeScale();
        ts.subscribeVisibleTimeRangeChange(scheduleEmit);
        return () => {
            if (timer !== null) clearTimeout(timer);
            try {
                ts.unsubscribeVisibleTimeRangeChange(scheduleEmit);
            } catch {}
        };
    }, [advancedMetrics.showDeltaProfile, advancedMetrics.deltaProfileScope, candlesReadyTick, onVisibleTimeRangeChange]);

    useEffect(() => {
        const series = candlestickSeriesRef.current;
        if (!series) return;
        const isAtas = Boolean(showFootprint && orderFlowConfig.footprintLayout === 'atas');
        const dim = Boolean(showFootprint && orderFlowConfig.dimCandles);
        series.applyOptions(
            isAtas
                ? {
                      upColor: 'rgba(0, 0, 0, 0)',
                      downColor: 'rgba(0, 0, 0, 0)',
                      borderVisible: false,
                      wickUpColor: 'rgba(0, 0, 0, 0)',
                      wickDownColor: 'rgba(0, 0, 0, 0)',
                  }
                : dim
                  ? {
                        upColor: 'rgba(34, 197, 94, 0.14)',
                        downColor: 'rgba(239, 68, 68, 0.14)',
                        borderVisible: true,
                        borderUpColor: 'rgba(34, 197, 94, 0.55)',
                        borderDownColor: 'rgba(239, 68, 68, 0.55)',
                        wickUpColor: 'rgba(34, 197, 94, 0.6)',
                        wickDownColor: 'rgba(239, 68, 68, 0.6)',
                    }
                  : {
                        upColor: '#22c55e',
                        downColor: '#ef4444',
                        borderVisible: false,
                        wickUpColor: '#22c55e',
                        wickDownColor: '#ef4444',
                    }
        );
    }, [showFootprint, orderFlowConfig.dimCandles, orderFlowConfig.footprintLayout]);

    const [axisOffsets, setAxisOffsets] = useState<{ left: number; right: number }>({ left: 0, right: 64 });
    const measureAxisOffsetsRef = useRef<() => void>(() => {});
    const showHeatmapOverlayRef = useRef<boolean>(showHeatmapOverlay);
    showHeatmapOverlayRef.current = showHeatmapOverlay;

    // Keep global quick-trade drag handlers bound to whichever split chart is currently active
    useEffect(() => {
        if (!isActiveChart) return;
        const quickDragKey = chartId || 'main';
        const handlerSet = (window as any)._quickTradeDragHandlers?.[quickDragKey];
        if (handlerSet) {
            (window as any)._handleQuickTradeDragStart = handlerSet.start;
            (window as any)._handleQuickTradeDragMove = handlerSet.move;
            (window as any)._handleQuickTradeDragEnd = handlerSet.end;
        }
    }, [isActiveChart, chartId]);

    // Handle window resize to keep HUD in view if needed
    useEffect(() => {
        const handleResize = () => {
            setQuantumAiHudPos(prev => ({
                ...prev,
                x: Math.min(prev.x, window.innerWidth - 280)
            }));
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // ── Quantum AI HUD Draggable Logic (only attaches listeners while dragging; persists on drop) ──
    const handleHudMouseDown = (e: React.MouseEvent) => {
        setIsDraggingQuantumAi(true);
        dragStartRef.current = {
            x: e.clientX - quantumAiHudPosRef.current.x,
            y: e.clientY - quantumAiHudPosRef.current.y
        };
    };

    useEffect(() => {
        if (!isDraggingQuantumAi) return;
        const handleMouseMove = (e: MouseEvent) => {
            const newPos = {
                x: e.clientX - dragStartRef.current.x,
                y: e.clientY - dragStartRef.current.y
            };
            quantumAiHudPosRef.current = newPos;
            setQuantumAiHudPos(newPos);
        };

        const handleMouseUp = () => {
            setIsDraggingQuantumAi(false);
            try {
                localStorage.setItem('quantumAiHudPos', JSON.stringify(quantumAiHudPosRef.current));
            } catch {}
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDraggingQuantumAi]);

    // Throttling State
    const marketDataBufferRef = useRef<{ price: number; trade: any } | null>(null);
    const lastIndicatorStateRef = useRef<{
        prevEMA: number;
        prevRSI: { avgUp: number; avgDown: number; prevClose: number };
    } | null>(null);

    useEffect(() => {
        if (!chartContainerRef.current) return;

        const isTouchScreen = typeof window !== 'undefined' && ('ontouchstart' in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0));

        const chart = createChart(chartContainerRef.current, {
            layout: {
                // Keep transparent so Binance-style CosmoQuant watermark (z-[1]) and L2 Heatmap (z-[2]) render strictly behind candles
                background: {
                    type: 'solid',
                    color: 'transparent',
                } as any,
                textColor: isDark ? '#94a3b8' : '#334155',
                fontSize: 14, // larger price-scale tags (live price tag etc.)
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.06)' },
                horzLines: { color: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.06)' },
            },
            timeScale: {
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
                timeVisible: true,
                secondsVisible: interval.endsWith('s'),
            },
            rightPriceScale: {
                visible: true,
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
                scaleMargins: { top: 0.1, bottom: 0.2 }, // Leave bottom 20% for RSI
            },
            leftPriceScale: {
                visible: false,
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
                scaleMargins: { top: 0.8, bottom: 0 }, // RSI takes bottom 20%
            },
            handleScroll: {
                mouseWheel: true,
                pressedMouseMove: true,
                horzTouchDrag: true,
                // MUST be true in Lightweight Charts v5 so 1-finger vertical touch drag on the right price axis stretches/compresses candles!
                vertTouchDrag: true,
            },
            handleScale: {
                axisPressedMouseMove: { time: true, price: true },
                axisDoubleClickReset: { time: true, price: true },
                mouseWheel: true,
                pinch: true,
            },
            kineticScroll: {
                touch: isTouchScreen,
                mouse: false,
            },
        });

        const initialAtas = Boolean(showFootprintRef.current && orderFlowConfigRef.current.footprintLayout === 'atas');
        const initialDim = Boolean(showFootprintRef.current && orderFlowConfigRef.current.dimCandles);
        const candlestickSeries = chart.addSeries(CandlestickSeries, {
            upColor: initialAtas ? 'rgba(0, 0, 0, 0)' : initialDim ? 'rgba(34, 197, 94, 0.14)' : '#22c55e',
            downColor: initialAtas ? 'rgba(0, 0, 0, 0)' : initialDim ? 'rgba(239, 68, 68, 0.14)' : '#ef4444',
            borderVisible: initialAtas ? false : initialDim,
            borderUpColor: 'rgba(34, 197, 94, 0.55)',
            borderDownColor: 'rgba(239, 68, 68, 0.55)',
            wickUpColor: initialAtas ? 'rgba(0, 0, 0, 0)' : initialDim ? 'rgba(34, 197, 94, 0.6)' : '#22c55e',
            wickDownColor: initialAtas ? 'rgba(0, 0, 0, 0)' : initialDim ? 'rgba(239, 68, 68, 0.6)' : '#ef4444',
            priceScaleId: 'right',
            lastValueVisible: false,
            priceLineVisible: false,
            priceFormat: {
                type: 'custom',
                minMove: 0.0000000001,
                formatter: (price: number) => {
                    const abs = Math.abs(price);
                    if (abs === 0) return '0.00';
                    if (abs < 0.000001) return price.toFixed(12);
                    if (abs < 0.00001) return price.toFixed(10);
                    if (abs < 0.0001) return price.toFixed(8);
                    if (abs < 0.001) return price.toFixed(7);
                    if (abs < 1) return price.toFixed(5);
                    if (abs < 10) return price.toFixed(4);
                    return price.toFixed(2);
                }
            }
        });

        const emaSeries = chart.addSeries(LineSeries, { color: '#f59e0b', lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceScaleId: 'right', visible: false });
        const bbUpperSeries = chart.addSeries(LineSeries, { color: isDark ? '#22c55e' : '#16a34a', lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceLineVisible: false, priceScaleId: 'right', visible: indicatorSettings.showBB });
        const bbMiddleSeries = chart.addSeries(LineSeries, { color: isDark ? '#3b82f6' : '#2563eb', lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceLineVisible: false, priceScaleId: 'right', visible: indicatorSettings.showBB });
        const bbLowerSeries = chart.addSeries(LineSeries, { color: isDark ? '#ef4444' : '#dc2626', lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceLineVisible: false, priceScaleId: 'right', visible: indicatorSettings.showBB });
        const rsiSeries = chart.addSeries(LineSeries, { color: '#db2777', lineWidth: 2, priceScaleId: 'left', crosshairMarkerVisible: false, lastValueVisible: false, visible: indicatorSettings.showRSI });

        const volumeSeries = chart.addSeries(HistogramSeries, {
            color: '#26a69a',
            priceFormat: {
                type: 'volume',
            },
            priceScaleId: 'volume', // Give it a separate scale
            visible: indicatorSettings.showVolume,
        });

        // Configure the volume price scale
        chart.priceScale('volume').applyOptions({
            scaleMargins: {
                top: 0.8, // dock to bottom 20%
                bottom: 0,
            },
            visible: false, // Don't show volume numbers on the axis to reduce clutter
        });

        chartRef.current = chart;
        candlestickSeriesRef.current = candlestickSeries;
        setCandlesReadyTick(t => t + 1);
        
        chart.subscribeCrosshairMove((param) => {
            if (crosshairBtnRef.current && crosshairBtnRef.current.matches(':hover')) {
                // If the user is hovering the button, freeze its position so they can click it
                if (!showCrosshairAIPredictRef.current) {
                    crosshairBtnRef.current.style.display = 'none';
                    crosshairPriceRef.current = null;
                }
                return;
            }
            
            // Tooltip Modal Logic
            if (!param.point || !param.time || param.point.x < 0 || param.point.x > (chartContainerRef.current?.clientWidth || 0) || param.point.y < 0 || param.point.y > (chartContainerRef.current?.clientHeight || 0)) {
                if (lastTooltipTimeRef.current !== null) {
                    lastTooltipTimeRef.current = null;
                    setTooltipData(null);
                    setTooltipPos(null);
                }
            } else {
                const nowMs = Date.now();
                const tooltipThrottleMs = isThermalGuardActive() ? 90 : 0;
                const timeChanged = lastTooltipTimeRef.current !== (param.time as any);
                if (tooltipThrottleMs > 0 && !timeChanged && nowMs - lastTooltipUpdateAtRef.current < tooltipThrottleMs) {
                    // Skip rapid touch-pan React state updates on same bar
                } else {
                    let candleData = null;
                    
                    // 1. Primary method: Get exact internal data point used by TradingView chart
                    if (candlestickSeriesRef.current && param.seriesData) {
                        const cData = param.seriesData.get(candlestickSeriesRef.current) as any;
                        const vData = volumeSeriesRef.current ? param.seriesData.get(volumeSeriesRef.current) as any : null;
                        if (cData && cData.open !== undefined) {
                            candleData = {
                                time: cData.time as number,
                                open: cData.open,
                                high: cData.high,
                                low: cData.low,
                                close: cData.close,
                                volume: vData?.value || 0
                            };
                        }
                    }
                    
                    // 2. Fallback method: Search raw CCXT data (accounting for JS string/number mismatches)
                    if (!candleData) {
                        const fallbackCandle = allCandlesRef.current.find(c => {
                            return c.time === param.time || String(c.time) === String(param.time) || Number(c.time) === Number(param.time);
                        });
                        if (fallbackCandle) {
                            candleData = {
                                time: fallbackCandle.time,
                                open: fallbackCandle.open,
                                high: fallbackCandle.high,
                                low: fallbackCandle.low,
                                close: fallbackCandle.close,
                                volume: fallbackCandle.volume || 0
                            };
                        }
                    }

                    if (candleData) {
                        // Enrich tooltip with per-bar Order Flow metrics (Delta, Buy%, POC) when available
                        const tNum = Number(candleData.time);
                        const fpMatch = footprintDataRef.current.find((f) => Number(f.time) === tNum);
                        const cvdMatch = cvdDataRef.current.find((c) => Number(c.time) === tNum);
                        const enrichedTooltip: TooltipCandleData = { ...candleData };
                        if (cvdMatch && cvdMatch.delta !== undefined) {
                            enrichedTooltip.delta = cvdMatch.delta;
                            const b = cvdMatch.buyVolume || 0;
                            const s = cvdMatch.sellVolume || 0;
                            if (b + s > 0) enrichedTooltip.buyPct = (b / (b + s)) * 100;
                        } else if (fpMatch && fpMatch.totalDelta !== undefined) {
                            enrichedTooltip.delta = fpMatch.totalDelta;
                        }
                        if (fpMatch && fpMatch.pocPrice && fpMatch.pocPrice > 0) {
                            enrichedTooltip.pocPrice = fpMatch.pocPrice;
                        }
                        const ichiRes = ichimokuDataRef.current;
                        if (indicatorSettingsRef.current.showIchimoku && ichiRes && ichiRes.points.length > 0) {
                            const ichiIdx = ichiRes.points.findIndex((p) => Number(p.time) === tNum);
                            if (ichiIdx >= 0) {
                                const ipt = ichiRes.points[ichiIdx];
                                const cloudSrcIdx = ichiIdx - ichiRes.displacement;
                                const cloudPt = cloudSrcIdx >= 0 ? ichiRes.points[cloudSrcIdx] : null;
                                const cTop = cloudPt && cloudPt.senkouA !== null && cloudPt.senkouB !== null
                                    ? Math.max(cloudPt.senkouA, cloudPt.senkouB)
                                    : null;
                                const cBot = cloudPt && cloudPt.senkouA !== null && cloudPt.senkouB !== null
                                    ? Math.min(cloudPt.senkouA, cloudPt.senkouB)
                                    : null;
                                enrichedTooltip.ichimoku = {
                                    tenkan: ipt.tenkan,
                                    kijun: ipt.kijun,
                                    cloudTop: cTop,
                                    cloudBottom: cBot,
                                };
                            }
                        }
                        lastTooltipUpdateAtRef.current = nowMs;
                        lastTooltipTimeRef.current = candleData.time as any;
                        setTooltipData(enrichedTooltip);
                        setTooltipPos({ x: param.point.x, y: param.point.y });
                    } else if (lastTooltipTimeRef.current !== null) {
                        lastTooltipTimeRef.current = null;
                        setTooltipData(null);
                        setTooltipPos(null);
                    }
                }
            }

            // Quick Trade / AI Predict Button Logic
            if (showCrosshairAIPredictRef.current && param.point && param.point.y !== undefined && candlestickSeriesRef.current && crosshairBtnRef.current) {
                const price = candlestickSeriesRef.current.coordinateToPrice(param.point.y as any);
                if (price !== null) {
                    crosshairPriceRef.current = price as number;
                    crosshairBtnRef.current.style.display = 'flex';
                    crosshairBtnRef.current.style.left = `auto`;
                    crosshairBtnRef.current.style.right = `65px`; // Place it firmly near the price axis
                    crosshairBtnRef.current.style.top = `${param.point.y}px`; // Centered vertically on the crosshair line
                }
            } else if (crosshairBtnRef.current) {
                crosshairBtnRef.current.style.display = 'none';
                crosshairPriceRef.current = null;
            }
        });
        chart.subscribeClick((param: any) => {
            if (!showFootprintRef.current || !orderFlowConfigRef.current.showInspectorCard) return;
            let targetTime: number | null = param?.time !== undefined && param?.time !== null ? Number(param.time) : null;
            if ((targetTime === null || !Number.isFinite(targetTime)) && param?.point?.x !== undefined) {
                const logical = chart.timeScale().coordinateToLogical(param.point.x);
                if (logical !== null) {
                    const idx = Math.round(logical);
                    const c = allCandlesRef.current[idx];
                    if (c && c.time !== undefined) targetTime = Number(c.time);
                }
            }
            if (targetTime !== null && Number.isFinite(targetTime)) {
                const match = footprintDataRef.current.find((f) => Number(f.time) === targetTime) || null;
                setInspectedCandle((prev) =>
                    prev && match && Number(prev.time) === Number(match.time) ? null : match
                );
            }
        });
        markersPluginRef.current = createSeriesMarkers(candlestickSeries, []);
        const utBotPrimitive = new UTBotPrimitive(indicatorSettingsRef.current.showUTBot);
        candlestickSeries.attachPrimitive(utBotPrimitive);
        utBotPrimitiveRef.current = utBotPrimitive;
        const spreadCorridorPrimitive = new SpreadCorridorPrimitive(showBidAskRef.current);
        candlestickSeries.attachPrimitive(spreadCorridorPrimitive);
        spreadCorridorPrimitiveRef.current = spreadCorridorPrimitive;
        const handleScaleCollisionCheck = () => {
            reconcileAxisLabelCollisionsRef.current();
        };
        const handlePriceAxisGesture = () => {
            requestAnimationFrame(() => reconcileAxisLabelCollisionsRef.current());
        };
        const containerEl = chartContainerRef.current;
        chart.timeScale().subscribeVisibleLogicalRangeChange(handleScaleCollisionCheck);
        chart.timeScale().subscribeSizeChange(handleScaleCollisionCheck);
        containerEl?.addEventListener('wheel', handlePriceAxisGesture, { passive: true });
        containerEl?.addEventListener('pointerup', handlePriceAxisGesture, { passive: true });
        containerEl?.addEventListener('touchmove', handlePriceAxisGesture, { passive: true });
        containerEl?.addEventListener('touchend', handlePriceAxisGesture, { passive: true });
        emaSeriesRef.current = emaSeries;
        bbUpperSeriesRef.current = bbUpperSeries;
        bbMiddleSeriesRef.current = bbMiddleSeries;
        bbLowerSeriesRef.current = bbLowerSeries;
        rsiSeriesRef.current = rsiSeries;
        volumeSeriesRef.current = volumeSeries;

        // Fetch real historical data
        let isMounted = true;
        historyLoadedRef.current = false;
        const fetchKlines = async () => {
            try {
                const data = await marketDepthService.getOHLCV(
                    symbol.toUpperCase(),
                    exchange,
                    interval,
                    1000
                );

                if (!isMounted) return;

                const candles = sanitizeAndSortCandles(Array.isArray(data) ? data : []);
                if (candlestickSeriesRef.current && isMounted) {
                    candlestickSeriesRef.current.setData(candles as any);
                    allCandlesRef.current = candles;
                    candlesVersionRef.current += 1;
                    if (candles.length > 0) {
                        lastCandleRef.current = { ...candles[candles.length - 1] } as any;
                        // Reconcile stale REST history against the freshest live WS trade tick immediately
                        // so initial load / timeframe switch never snaps the last candle or price line backwards.
                        const liveTick = getLatestLiveTick(symbol, exchange);
                        if (liveTick && liveTick.price > 0) {
                            const lastC = lastCandleRef.current as any;
                            let candleTimeMs = Number(lastC.time);
                            const isSec = candleTimeMs < 10000000000;
                            if (isSec) candleTimeMs *= 1000;
                            const rawTs = liveTick.timestamp || Date.now();
                            const tickMs = rawTs < 10000000000 ? rawTs * 1000 : rawTs;
                            const intervalMs = parseIntervalToMs(interval);
                            if (tickMs >= candleTimeMs) {
                                const side: 'buy' | 'sell' = liveTick.side || (liveTick.isBuyerMaker ? 'sell' : 'buy');
                                lastTradeSideRef.current = side;
                                lastTickPriceRef.current = liveTick.price;
                                let reconciled: any;
                                const nextBoundaryMs = getNextCandleCloseMs(candleTimeMs, interval, candleTimeMs);
                                if (tickMs >= nextBoundaryMs) {
                                    const nextMs = alignCandleBucketMs(tickMs, interval);
                                    const nextTime = isSec ? Math.floor(nextMs / 1000) : nextMs;
                                    reconciled = {
                                        time: nextTime,
                                        open: lastC.close,
                                        high: Math.max(lastC.close, liveTick.price, liveTick.high ?? liveTick.price),
                                        low: Math.min(lastC.close, liveTick.price, liveTick.low ?? liveTick.price),
                                        close: liveTick.price,
                                        volume: liveTick.volume || 0,
                                    };
                                    allCandlesRef.current.push(reconciled);
                                    candlesVersionRef.current += 1;
                                } else {
                                    reconciled = {
                                        ...lastC,
                                        close: liveTick.price,
                                        high: Math.max(lastC.high, liveTick.price, liveTick.high ?? liveTick.price),
                                        low: Math.min(lastC.low, liveTick.price, liveTick.low ?? liveTick.price),
                                    };
                                    allCandlesRef.current[allCandlesRef.current.length - 1] = reconciled;
                                    candlesVersionRef.current += 1;
                                }
                                candlestickSeriesRef.current.update(reconciled);
                                lastCandleRef.current = reconciled;
                                syncCurrentPriceLineRef.current(reconciled.close, side);
                                lastDirectTickTimestampRef.current = Math.max(lastDirectTickTimestampRef.current, tickMs);
                                hasDirectTicksRef.current = true;
                                lastDirectTickAtRef.current = Date.now();
                            }
                        }
                    } else {
                        // Empty historical array (e.g. quiet sub-minute pair): seed immediately if a live tick already exists
                        const liveTick = getLatestLiveTick(symbol, exchange);
                        if (liveTick && liveTick.price > 0) {
                            const rawTs = liveTick.timestamp || Date.now();
                            const tickMs = rawTs < 10000000000 ? rawTs * 1000 : rawTs;
                            const bucketSec = alignCandleBucketSec(Math.floor(tickMs / 1000), interval);
                            const seeded: any = {
                                time: bucketSec,
                                open: liveTick.price,
                                high: Math.max(liveTick.price, liveTick.high ?? liveTick.price),
                                low: Math.min(liveTick.price, liveTick.low ?? liveTick.price),
                                close: liveTick.price,
                                volume: liveTick.volume || 0,
                            };
                            candlestickSeriesRef.current.setData([seeded]);
                            allCandlesRef.current = [seeded];
                            candlesVersionRef.current += 1;
                            lastCandleRef.current = seeded;
                            const side: 'buy' | 'sell' = liveTick.side || (liveTick.isBuyerMaker ? 'sell' : 'buy');
                            syncCurrentPriceLineRef.current(seeded.close, side);
                        }
                    }

                    // Format and set volume data
                    if (volumeSeriesRef.current && isMounted) {
                        const volumeData = allCandlesRef.current.map((k: any) => ({
                            time: k.time,
                            value: k.volume,
                            color: k.close >= k.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)'
                        }));
                        volumeSeriesRef.current.setData(volumeData);
                    }

                    if (allCandlesRef.current.length > 200) {
                        chart.timeScale().setVisibleLogicalRange({
                            from: allCandlesRef.current.length - 200,
                            to: allCandlesRef.current.length - 1,
                        });
                    } else {
                        chart.timeScale().fitContent();
                    }

                    // Initialize Indicators immediately after fetching history
                    if (allCandlesRef.current.length > 0) {
                        const readyCandles = allCandlesRef.current;
                        setCandlesReadyTick(t => t + 1);
                        const curInd = indicatorSettingsRef.current;
                        const bbP = Math.max(1, Math.floor(Number(curInd.bbPeriod) || 20));
                        const bbDev = Number.isFinite(Number(curInd.bbStdDev)) && Number(curInd.bbStdDev) > 0 ? Number(curInd.bbStdDev) : 2;
                        const rsiP = Math.max(1, Math.floor(Number(curInd.rsiPeriod) || 14));

                        syncMtfEma(readyCandles);
                        if (curInd.showBB && bbUpperSeriesRef.current && bbMiddleSeriesRef.current && bbLowerSeriesRef.current) {
                            const bbResult = calculateBollingerBands(readyCandles, bbP, bbDev);
                            bbUpperSeriesRef.current.setData(bbResult.map((d: any) => ({ time: d.time, value: d.upper })) as any);
                            bbMiddleSeriesRef.current.setData(bbResult.map((d: any) => ({ time: d.time, value: d.middle })) as any);
                            bbLowerSeriesRef.current.setData(bbResult.map((d: any) => ({ time: d.time, value: d.lower })) as any);
                            setBbData(bbResult);
                        }
                        if (curInd.showRSI && rsiSeriesRef.current) {
                            rsiSeriesRef.current.setData(calculateRSI(readyCandles, rsiP) as any);
                        }
                        if (curInd.showUTBot && utBotPrimitiveRef.current) {
                            syncUTBotOverlayRef.current(readyCandles, curInd, false, true);
                        }
                    }
                }
            } catch (err: any) {
                if (isMounted) {
                    console.error("Failed to fetch klines for heatmap:", err);
                    const detail = err?.response?.data?.detail || err?.message || 'Failed to load candles';
                    toast.error(`${exchange.toUpperCase()} ${symbol} (${interval}): ${detail}`, {
                        id: `ohlcv-err-${chartId}`,
                        duration: 3500,
                    });
                }
            } finally {
                if (isMounted) {
                    historyLoadedRef.current = true;
                    requestAnimationFrame(measureAxisOffsets);
                }
            }
        };

        const handleQuickTradeDragStart = (side: 'Buy' | 'Sell') => {
            // we don't strictly need state for this, ghost line creation happens on move
        };

        const handleQuickTradeDragMove = (y: number) => {
            if (!candlestickSeriesRef.current || !chartContainerRef.current) return;
            const rect = chartContainerRef.current.getBoundingClientRect();
            // y is clientY. Get chart-relative coordinate
            const coordinate = y - rect.top;
            
            // If mouse is outside chart vertically, remove line
            if (coordinate < 0 || coordinate > rect.height) {
                if (quickTradeGhostLineRef.current && candlestickSeriesRef.current) {
                    try { candlestickSeriesRef.current.removePriceLine(quickTradeGhostLineRef.current); } catch {}
                    quickTradeGhostLineRef.current = null;
                }
                return;
            }

            const rawPrice = candlestickSeriesRef.current.coordinateToPrice(coordinate as any);
            const price = typeof rawPrice === 'number' ? rawPrice : parseFloat(rawPrice as any);
            if (isNaN(price)) return;

            if (!quickTradeGhostLineRef.current) {
                quickTradeGhostLineRef.current = candlestickSeriesRef.current.createPriceLine({
                    price: price,
                    color: '#6366f1', // Indigo color for drag
                    lineWidth: 1,
                    lineStyle: LineStyle.Solid,
                    axisLabelVisible: true,
                    title: 'DROP TO LIMIT',
                });
            } else {
                quickTradeGhostLineRef.current.applyOptions({ price: price, lineWidth: 1, lineStyle: LineStyle.Solid });
            }
        };

        const handleQuickTradeDragEnd = async (side: 'Buy' | 'Sell', y: number, size: string, apiId: string) => {
            if (quickTradeGhostLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(quickTradeGhostLineRef.current); } catch {}
                quickTradeGhostLineRef.current = null;
            }

            if (!candlestickSeriesRef.current || !chartContainerRef.current) return;
            if (Number(size) <= 0) {
                toast.error("Size must be greater than 0");
                return;
            }

            const rect = chartContainerRef.current.getBoundingClientRect();
            const coordinate = y - rect.top;
            if (coordinate < 0 || coordinate > rect.height) {
                // dropped outside chart
                return;
            }

            const rawPrice = candlestickSeriesRef.current.coordinateToPrice(coordinate as any);
            let dropPrice = typeof rawPrice === 'number' ? rawPrice : parseFloat(rawPrice as any);
            if (isNaN(dropPrice)) return;

            // Cap/Floor for PostOnly logic
            // We calculate 1 tick = smallest price unit to ensure we stay maker side
            // Use smcDataRef to avoid stale closure (always has the latest live price)
            const currentMarketPrice = smcDataRef.current.currentPrice || currentPrice || dropPrice;
            let priceWasCapped = false;

            if (side === 'Buy' && dropPrice >= currentMarketPrice) {
                // BUY above or at market price → snap to just below current price (Best Bid)
                const tick = currentMarketPrice >= 1 ? 0.0001 : 0.00001;
                dropPrice = currentMarketPrice - tick;
                priceWasCapped = true;
            } else if (side === 'Sell' && dropPrice <= currentMarketPrice) {
                // SELL below or at market price → snap to just above current price (Best Ask)
                const tick = currentMarketPrice >= 1 ? 0.0001 : 0.00001;
                dropPrice = currentMarketPrice + tick;
                priceWasCapped = true;
            }

            if (priceWasCapped) {
                toast(`⚠️ Price capped for PostOnly — placing at ${dropPrice.toFixed(5)}`, {
                    icon: '🔒',
                    duration: 2000,
                    style: { background: '#1e293b', color: '#fbbf24', border: '1px solid #f59e0b' }
                });
            }

            toast.loading(`Placing ${side} Limit at ${dropPrice.toFixed(5)}...`, { id: 'quick-trade' });
            const quickOptId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            window.dispatchEvent(
                new CustomEvent('optimisticAddOpenOrder', {
                    detail: {
                        apiKeyId: Number(apiId),
                        symbol: symbol,
                        order: {
                            id: quickOptId,
                            side: side.toLowerCase() as 'buy' | 'sell',
                            price: Number(dropPrice),
                            amount: Number(size),
                            filled: 0,
                            remaining: Number(size),
                            isSoftwareSL: false,
                            mode: 'LIMIT',
                        },
                    },
                })
            );

            try {
                // Place Order
                const quickRes = await manualTradeService.placeOrder({
                    symbol: symbol,
                    side: side,
                    type: 'Limit',
                    amount: Number(size),
                    price: dropPrice,
                    exchange_id: exchange,
                    api_key_id: Number(apiId),
                    params: { timeInForce: 'PostOnly' } as any,
                    client_timestamp: Date.now()
                });

                if (quickRes?.id) {
                    window.dispatchEvent(
                        new CustomEvent('optimisticAddOpenOrder', {
                            detail: {
                                apiKeyId: Number(apiId),
                                symbol: symbol,
                                replaceId: quickOptId,
                                order: {
                                    id: String(quickRes.id),
                                    side: side.toLowerCase() as 'buy' | 'sell',
                                    price: Number(quickRes.price || dropPrice),
                                    amount: Number(quickRes.amount || size),
                                    filled: 0,
                                    remaining: Number(quickRes.amount || size),
                                    isSoftwareSL: false,
                                    mode: 'LIMIT',
                                },
                            },
                        })
                    );
                }
                window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
                toast.success(`✅ Quick ${side} Limit Placed at ${dropPrice.toFixed(4)}`, { id: 'quick-trade' });
            } catch (error: any) {
                window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: quickOptId, apiKeyId: Number(apiId) } }));
                toast.error(`❌ Order Failed: ${error.message || 'Unknown Error'}`, { id: 'quick-trade' });
            }
        };

        // Attach handlers to window for access inside QuickTradeToolbar and ManualTradeModal (scoped per chartId + active chart)
        const quickDragKey = chartId || 'main';
        if (!(window as any)._quickTradeDragHandlers) {
            (window as any)._quickTradeDragHandlers = {};
        }
        (window as any)._quickTradeDragHandlers[quickDragKey] = {
            start: handleQuickTradeDragStart,
            move: handleQuickTradeDragMove,
            end: handleQuickTradeDragEnd,
        };
        if (isActiveChart || quickDragKey === 'main') {
            (window as any)._handleQuickTradeDragStart = handleQuickTradeDragStart;
            (window as any)._handleQuickTradeDragMove = handleQuickTradeDragMove;
            (window as any)._handleQuickTradeDragEnd = handleQuickTradeDragEnd;
        }

        const clearChartBracketGhostLine = () => {
            if (typeof window !== 'undefined') {
                (window as any)._cosmoLastMagnetSnap = null;
            }
            if (chartBracketGhostLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(chartBracketGhostLineRef.current); } catch {}
                chartBracketGhostLineRef.current = null;
            }
        };

        const containsChartBracketPoint = (clientX: number, clientY: number): boolean => {
            if (!candlestickSeriesRef.current || !chartContainerRef.current) return false;
            const rect = chartContainerRef.current.getBoundingClientRect();
            return (
                rect.width > 0 &&
                rect.height > 0 &&
                clientX >= rect.left &&
                clientX <= rect.right &&
                clientY >= rect.top &&
                clientY <= rect.bottom
            );
        };

        const handleChartDragBracketStart = (type: any) => {
            clearChartBracketGhostLine();
        };

        const resolveChartBracketPrice = (clientX: number, clientY: number): { inChart: boolean; price: number | null } => {
            if (!candlestickSeriesRef.current || !chartContainerRef.current) return { inChart: false, price: null };
            const rect = chartContainerRef.current.getBoundingClientRect();
            const coordinate = clientY - rect.top;

            if (coordinate < 0 || coordinate > rect.height || clientX < rect.left || clientX > rect.right) {
                return { inChart: false, price: null };
            }

            let rawPrice = candlestickSeriesRef.current.coordinateToPrice(coordinate as any);
            if (rawPrice === null || rawPrice === undefined) {
                const timeScaleHeight = chartRef.current?.timeScale?.().height?.() || 0;
                const effectiveTimeScaleHeight = Math.max(timeScaleHeight, 28);
                if (coordinate > rect.height - effectiveTimeScaleHeight - 2) {
                    const clampedCoordinate = Math.max(0, rect.height - effectiveTimeScaleHeight - 2);
                    rawPrice = candlestickSeriesRef.current.coordinateToPrice(clampedCoordinate as any);
                }
            }
            const price = typeof rawPrice === 'number' ? rawPrice : parseFloat(rawPrice as any);
            if (!Number.isFinite(price) || price <= 0) return { inChart: false, price: null };

            return { inChart: true, price };
        };

        const resolveMagnetPrice = (type: any, rawPrice: number): { price: number; snappedWall: OrderbookWall | null } => {
            const magnetCfg = typeof window !== 'undefined' ? (window as any)._cosmoWallMagnetConfig : null;
            if (!magnetCfg?.active) {
                return { price: rawPrice, snappedWall: null };
            }
            const liveRef = smcDataRef.current?.currentPrice || currentPrice || 0;
            const liveWalls = smcDataRef.current?.walls || [];
            const snapped = snapPriceToWallMagnet(
                rawPrice,
                type,
                liveWalls,
                liveRef,
                Number(magnetCfg.frontRunTicks || 1),
                0.75
            );
            return { price: snapped.price, snappedWall: snapped.snappedWall };
        };

        const handleChartDragBracketMove = (type: any, clientX: number, clientY: number): number | null => {
            const { inChart, price: rawPrice } = resolveChartBracketPrice(clientX, clientY);
            if (!inChart || rawPrice === null) {
                clearChartBracketGhostLine();
                return null;
            }

            const { price, snappedWall } = resolveMagnetPrice(type, rawPrice);
            if (typeof window !== 'undefined') {
                (window as any)._cosmoLastMagnetSnap = snappedWall ? { price, wall: snappedWall } : null;
            }
            const formattedPrice = price < 1 ? price.toFixed(6) : price.toFixed(4);
            const liveRefPrice = smcDataRef.current?.currentPrice || currentPrice || 0;

            let color = '#22c55e';
            let title = '';

            if (snappedWall) {
                const szLbl = formatWallSizeCompact(snappedWall.size);
                color = type === 'sl' ? '#ef4444' : snappedWall.type === 'buy' ? '#10b981' : '#f59e0b';
                title = `🧲 WALL FRONT-RUN ${String(type).toUpperCase()} (${formattedPrice})${szLbl ? ` • Wall ${szLbl}` : ''}`;
            } else if (type === 'tp') {
                color = '#22c55e';
                const isDipBuyTP = liveRefPrice > 0 && price < liveRefPrice;
                title = isDipBuyTP ? `🎯 DROP TO SET DIP BUY-BACK TP (${formattedPrice})` : `🎯 DROP TO SET TP (${formattedPrice})`;
            } else if (type === 'sl') {
                color = '#ef4444';
                const isBuyBackSL = liveRefPrice > 0 && price > liveRefPrice;
                title = isBuyBackSL ? `🛡️ DROP TO SET BUY-BACK SL (${formattedPrice})` : `🛡️ DROP TO SET SL (${formattedPrice})`;
            } else if (type === 'peg_buy') {
                color = '#06b6d4';
                title = `⚡ DROP TO ANCHOR SMART PEG BUY (${formattedPrice})`;
            } else if (type === 'peg_sell') {
                color = '#f59e0b';
                title = `⚡ DROP TO ANCHOR SMART PEG SELL (${formattedPrice})`;
            } else if (type === 'buy') {
                color = '#10b981';
                const isStop = liveRefPrice > 0 && price > liveRefPrice;
                title = isStop ? `🟢 DROP TO PLACE BUY STOP (${formattedPrice})` : `🟢 DROP TO PLACE BUY LIMIT (${formattedPrice})`;
            } else if (type === 'sell') {
                color = '#f43f5e';
                const isStop = liveRefPrice > 0 && price < liveRefPrice;
                title = isStop ? `🔴 DROP TO PLACE SELL STOP (${formattedPrice})` : `🔴 DROP TO PLACE SELL LIMIT (${formattedPrice})`;
            } else {
                color = '#38bdf8';
                title = `DROP ORDER (${formattedPrice})`;
            }

            const lineWidth = snappedWall ? 2 : 1;
            const lineStyle = snappedWall ? LineStyle.Dashed : LineStyle.Solid;

            if (!chartBracketGhostLineRef.current) {
                chartBracketGhostLineRef.current = candlestickSeriesRef.current?.createPriceLine({
                    price: price,
                    color: color,
                    lineWidth,
                    lineStyle,
                    axisLabelVisible: true,
                    title: title,
                });
            } else {
                chartBracketGhostLineRef.current.applyOptions({
                    price: price,
                    color: color,
                    title: title,
                    lineWidth,
                    lineStyle,
                });
            }
            return price;
        };

        const handleChartDragBracketEnd = (type: any, clientX: number, clientY: number): { inChart: boolean; price: number | null } => {
            clearChartBracketGhostLine();

            const raw = resolveChartBracketPrice(clientX, clientY);
            if (!raw.inChart || raw.price === null) return raw;
            const { price } = resolveMagnetPrice(type, raw.price);
            return { inChart: true, price };
        };

        const registryKey = chartId || 'main';
        const registryEntry: ChartDragBracketEntry = {
            chartId: registryKey,
            symbol,
            start: handleChartDragBracketStart,
            move: handleChartDragBracketMove,
            end: handleChartDragBracketEnd,
            clearGhost: clearChartBracketGhostLine,
            containsPoint: containsChartBracketPoint,
        };
        chartDragBracketRegistry.set(registryKey, registryEntry);

        fetchKlines();

        const measureAxisOffsets = () => {
            try {
                const leftW = Math.round(chart.priceScale('left')?.width?.() || 0);
                const rightW = Math.max(54, Math.round(chart.priceScale('right')?.width?.() || 64));
                setAxisOffsets((prev) =>
                    prev.left === leftW && prev.right === rightW ? prev : { left: leftW, right: rightW }
                );
            } catch {}
        };
        measureAxisOffsetsRef.current = measureAxisOffsets;

        // Re-measure axis widths whenever Lightweight Charts resizes timeScale (e.g. price digit width or left scale toggle)
        chart.timeScale().subscribeSizeChange(measureAxisOffsets);

        // Left-Edge Historical Scrollback Pagination (leaner 1800-bar RAM cap on mobile/tablet Chrome, 3500 on PC)
        const maxScrollbackBars = isThermalGuardActive() ? 1800 : 3500;
        let isLoadingOlderHistory = false;
        let olderHistoryExhausted = false;
        const handleHistoricalScrollback = (logicalRange: any) => {
            if (
                !isMounted ||
                !historyLoadedRef.current ||
                isLoadingOlderHistory ||
                olderHistoryExhausted ||
                !logicalRange ||
                typeof logicalRange.from !== 'number' ||
                logicalRange.from > 12 ||
                allCandlesRef.current.length === 0 ||
                allCandlesRef.current.length >= maxScrollbackBars
            ) {
                return;
            }
            const oldestSec = Number(allCandlesRef.current[0]?.time || 0);
            if (!Number.isFinite(oldestSec) || oldestSec <= 0) return;

            isLoadingOlderHistory = true;
            marketDepthService
                .getOHLCV(symbol.toUpperCase(), exchange, interval, 500, oldestSec)
                .then((olderRaw) => {
                    if (!isMounted || !candlestickSeriesRef.current) return;
                    const olderSanitized = sanitizeAndSortCandles(Array.isArray(olderRaw) ? olderRaw : []).filter(
                        (c) => Number(c.time) < oldestSec
                    );
                    if (olderSanitized.length === 0) {
                        olderHistoryExhausted = true;
                        return;
                    }
                    const currentRange = chart.timeScale().getVisibleLogicalRange();
                    const prevCount = allCandlesRef.current.length;
                    const merged = sanitizeAndSortCandles([...olderSanitized, ...allCandlesRef.current]).slice(-maxScrollbackBars);
                    const addedCount = merged.length - prevCount;
                    if (addedCount <= 0) {
                        olderHistoryExhausted = true;
                        return;
                    }
                    allCandlesRef.current = merged;
                    candlesVersionRef.current += 1;
                    candlestickSeriesRef.current.setData(merged as any);
                    if (volumeSeriesRef.current) {
                        volumeSeriesRef.current.setData(
                            merged.map((k: any) => ({
                                time: k.time,
                                value: k.volume,
                                color: k.close >= k.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)',
                            })) as any
                        );
                    }
                    // Preserve user's exact viewport position cleanly across prepended bars
                    if (currentRange && typeof currentRange.from === 'number' && typeof currentRange.to === 'number') {
                        chart.timeScale().setVisibleLogicalRange({
                            from: currentRange.from + addedCount,
                            to: currentRange.to + addedCount,
                        });
                    }
                    setCandlesReadyTick((t) => t + 1);
                    requestAnimationFrame(measureAxisOffsets);
                })
                .catch(() => {})
                .finally(() => {
                    isLoadingOlderHistory = false;
                });
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(handleHistoricalScrollback);

        const resizeObserver = new ResizeObserver(entries => {
            if (entries.length === 0 || entries[0].target !== chartContainerRef.current) { return; }
            const newRect = entries[0].contentRect;
            chart.applyOptions({ height: newRect.height, width: newRect.width });
            measureAxisOffsets();
        });

        if (chartContainerRef.current) {
            resizeObserver.observe(chartContainerRef.current);
        }
        const axisInitTimer = setTimeout(measureAxisOffsets, 120);

        // Automatic Tab-Resume Gap Backfill: when user returns after tab suspension, backfill any missed candles seamlessly
        let hiddenAtMs = 0;
        let isBackfilling = false;
        const handleVisibilityBackfill = async () => {
            if (typeof document === 'undefined') return;
            if (document.hidden) {
                hiddenAtMs = Date.now();
                return;
            }
            const awayMs = hiddenAtMs > 0 ? Date.now() - hiddenAtMs : 0;
            hiddenAtMs = 0;
            const thresholdMs = Math.max(parseIntervalToMs(interval), 15000);
            if (awayMs < thresholdMs || isBackfilling || !isMounted || !candlestickSeriesRef.current) return;
            isBackfilling = true;
            try {
                const missedBars = Math.min(500, Math.max(60, Math.ceil(awayMs / Math.max(1000, parseIntervalToMs(interval))) + 20));
                const fresh = await marketDepthService.getOHLCV(symbol.toUpperCase(), exchange, interval, missedBars);
                if (!isMounted || !candlestickSeriesRef.current || !Array.isArray(fresh) || fresh.length === 0) return;
                const sanitized = sanitizeAndSortCandles(fresh);
                if (sanitized.length === 0) return;
                const mergedMap = new Map<number, any>();
                for (let i = 0; i < allCandlesRef.current.length; i++) {
                    mergedMap.set(Number(allCandlesRef.current[i].time), allCandlesRef.current[i]);
                }
                for (let i = 0; i < sanitized.length; i++) {
                    mergedMap.set(Number(sanitized[i].time), sanitized[i]);
                }
                const merged = Array.from(mergedMap.values())
                    .sort((a, b) => Number(a.time) - Number(b.time))
                    .slice(-2000);
                allCandlesRef.current = merged;
                candlesVersionRef.current += 1;
                candlestickSeriesRef.current.setData(merged as any);
                if (volumeSeriesRef.current) {
                    volumeSeriesRef.current.setData(
                        merged.map((k: any) => ({
                            time: k.time,
                            value: k.volume,
                            color: k.close >= k.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)',
                        })) as any
                    );
                }
                lastCandleRef.current = { ...merged[merged.length - 1] };
                setCandlesReadyTick((t) => t + 1);
            } catch {
                // ignore transient network failure on resume
            } finally {
                isBackfilling = false;
            }
        };
        const handleOnlineBackfill = () => {
            hiddenAtMs = Date.now() - Math.max(parseIntervalToMs(interval) * 3, 20000);
            handleVisibilityBackfill();
        };
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityBackfill);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnlineBackfill);
        }

        return () => {
            isMounted = false;
            clearTimeout(axisInitTimer);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityBackfill);
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', handleOnlineBackfill);
            }
            if ((window as any)._quickTradeDragHandlers?.[quickDragKey]?.start === handleQuickTradeDragStart) {
                delete (window as any)._quickTradeDragHandlers[quickDragKey];
            }
            if ((window as any)._handleQuickTradeDragStart === handleQuickTradeDragStart) {
                (window as any)._handleQuickTradeDragStart = undefined;
                (window as any)._handleQuickTradeDragMove = undefined;
                (window as any)._handleQuickTradeDragEnd = undefined;
            }
            clearChartBracketGhostLine();
            if (chartDragBracketRegistry.get(registryKey) === registryEntry) {
                chartDragBracketRegistry.delete(registryKey);
            }
            resizeObserver.disconnect();
            containerEl?.removeEventListener('wheel', handlePriceAxisGesture);
            containerEl?.removeEventListener('pointerup', handlePriceAxisGesture);
            containerEl?.removeEventListener('touchmove', handlePriceAxisGesture);
            containerEl?.removeEventListener('touchend', handlePriceAxisGesture);
            try {
                chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleScaleCollisionCheck);
                chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleHistoricalScrollback);
                chart.timeScale().unsubscribeSizeChange(handleScaleCollisionCheck);
                chart.timeScale().unsubscribeSizeChange(measureAxisOffsets);
            } catch {}
            measureAxisOffsetsRef.current = () => {};
            if (sweepDecayTimerRef.current) {
                clearTimeout(sweepDecayTimerRef.current);
                sweepDecayTimerRef.current = null;
            }
            sweepTrackerRef.current.reset();
            if (utBotPrimitiveRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.detachPrimitive(utBotPrimitiveRef.current); } catch {}
            }
            if (spreadCorridorPrimitiveRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.detachPrimitive(spreadCorridorPrimitiveRef.current); } catch {}
            }
            emaSeriesMapRef.current.forEach((s) => {
                try { chart.removeSeries(s); } catch {}
            });
            emaSeriesMapRef.current.clear();
            safeRemoveChart(chart);

            // Cleanup refs so they respawn cleanly on the newly created chart instance
            chartRef.current = null;
            candlestickSeriesRef.current = null;
            markersPluginRef.current = null;
            currentPriceLineRef.current = null;
            liquidationLineRef.current = null;
            bidLineRef.current = null;
            askLineRef.current = null;
            markLineRef.current = null;
            spreadCorridorPrimitiveRef.current = null;
            lastPriceLineRenderedRef.current = { price: 0, side: null, title: '', lineWidth: 1 };
            lastBidPriceRenderedRef.current = 0;
            lastAskPriceRenderedRef.current = 0;
            lastMarkPriceRenderedRef.current = 0;
            lastBidLabelVisibleRef.current = true;
            lastAskLabelVisibleRef.current = true;
            lastMarkLabelVisibleRef.current = true;
            hasLiveBboRef.current = false;
            mlEntryLineRef.current = null;
            mlSlLineRef.current = null;
            mlTpLineRef.current = null;
            wallLinesRef.current.clear();
            lastCandleRef.current = null;
            historyLoadedRef.current = false;
            allCandlesRef.current = [];
            emaSeriesRef.current = null;
            htfCandlesCacheRef.current = {};
            emaMarkersRef.current = [];
            setEmaCloudData(null);
            setIchimokuData(null);
            bbUpperSeriesRef.current = null;
            bbMiddleSeriesRef.current = null;
            bbLowerSeriesRef.current = null;
            utBotPrimitiveRef.current = null;
            prevUTBotStateRef.current = false;
            utBotMarkersRef.current = [];
            lastAlertedUtBotSigRef.current = '';
            lastUtBotHudSigRef.current = '';
            lastUtBotCandleCountRef.current = 0;
            setUtBotHudData(null);
            rsiSeriesRef.current = null;
            volumeSeriesRef.current = null;
        };
    }, [symbol, interval, exchange, chartId]);

    // Dynamically apply theme changes while preserving transparent canvas background for CosmoQuant watermark + L2 Heatmap
    useEffect(() => {
        if (!chartRef.current) return;
        chartRef.current.applyOptions({
            layout: {
                background: {
                    type: 'solid',
                    color: 'transparent',
                } as any,
                textColor: isDark ? '#94a3b8' : '#334155',
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.06)' },
                horzLines: { color: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.06)' },
            },
            timeScale: {
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
            },
            rightPriceScale: {
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
            },
            leftPriceScale: {
                borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.15)',
            },
        });
        if (bbUpperSeriesRef.current) bbUpperSeriesRef.current.applyOptions({ color: isDark ? '#22c55e' : '#16a34a' });
        if (bbMiddleSeriesRef.current) bbMiddleSeriesRef.current.applyOptions({ color: isDark ? '#3b82f6' : '#2563eb' });
        if (bbLowerSeriesRef.current) bbLowerSeriesRef.current.applyOptions({ color: isDark ? '#ef4444' : '#dc2626' });
    }, [isDark, showHeatmapOverlay]);

    // Keep showCrosshairAIPredictRef in sync and cleanup crosshair button / line when toggled off
    useEffect(() => {
        showCrosshairAIPredictRef.current = showCrosshairAIPredict;
        if (!showCrosshairAIPredict) {
            if (crosshairBtnRef.current) {
                crosshairBtnRef.current.style.display = 'none';
            }
            crosshairPriceRef.current = null;
            if (aiClickPriceLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(aiClickPriceLineRef.current); } catch {}
                aiClickPriceLineRef.current = null;
            }
        }
    }, [showCrosshairAIPredict]);

    // Shared MTF EMA Cache Refresher (used by both syncMtfEma and live runFastIndicators)
    const refreshMtfEmaCache = useCallback((tf: string, currentSymbol: string, currentExchange: string, currentInterval: string) => {
        const cacheKey = `${currentExchange}:${currentSymbol}:${tf}`;
        if (htfEmaInFlightRef.current.has(cacheKey)) return;
        htfEmaInFlightRef.current.add(cacheKey);
        const fetchLimit = intervalToSeconds(tf) < intervalToSeconds(currentInterval) ? 1000 : 500;
        marketDepthService.getOHLCV(currentSymbol, currentExchange, tf, fetchLimit)
            .then((fetched) => {
                if (
                    activeSymbolRef.current.toUpperCase() !== currentSymbol ||
                    activeExchangeRef.current !== currentExchange ||
                    activeIntervalRef.current !== currentInterval
                ) return;
                if (Array.isArray(fetched) && fetched.length > 0) {
                    const formatted = sanitizeAndSortCandles(fetched);
                    htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                    const liveSettings = indicatorSettingsRef.current;
                    if (liveSettings.showEMA && allCandlesRef.current.length > 0) {
                        syncEmaProRef.current(allCandlesRef.current, liveSettings, true);
                    }
                }
            })
            .catch(() => {})
            .finally(() => {
                htfEmaInFlightRef.current.delete(cacheKey);
            });
    }, []);
    const refreshMtfEmaCacheRef = useRef(refreshMtfEmaCache);
    refreshMtfEmaCacheRef.current = refreshMtfEmaCache;

    // Unified EMA Pro Engine (MTF Stack + 4x Ribbon + Cloud + Slope + ATR Stretch + Cross Signals + L2 Confluence)
    const syncEmaPro = useCallback((candles: any[], settings: IndicatorSettings, isLiveTick: boolean = false) => {
        if (!chartRef.current) return;
        const chart = chartRef.current;

        if (!settings.showEMA) {
            emaSeriesMapRef.current.forEach((series) => {
                try { series.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
            });
            if (emaSeriesRef.current) {
                try { emaSeriesRef.current.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
            }
            if (emaMarkersRef.current.length > 0) {
                emaMarkersRef.current = [];
                safeSetMarkersRef.current();
            }
            lastEmaHudSigRef.current = '';
            setEmaCloudData(null);
            setIchimokuData(null);
            setMtfEmaValues({});
            return;
        }

        if (!candles || candles.length === 0) return;

        if (emaSeriesRef.current) {
            try { emaSeriesRef.current.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
        }

        const emaMode = settings.emaMode || 'mtf';
        const maType = settings.emaType || 'EMA';
        const maSource = settings.emaSource || 'close';
        const renderMode = settings.emaRenderMode || 'smooth';
        const lineWidth = ([1, 2, 3].includes(Number(settings.emaLineWidth)) ? Number(settings.emaLineWidth) : 1) as 1 | 2 | 3;
        const emaLineType = (emaMode === 'mtf' && renderMode === 'stepped') ? LineType.WithSteps : LineType.Curved;
        const showPriceLabels = settings.emaShowPriceLabels !== false;
        const slopeColoring = Boolean(settings.emaSlopeColoring);
        const showCloud = settings.emaShowCloud !== false;
        const showAtrBand = Boolean(settings.emaShowAtrBand);
        const atrMult = settings.emaAtrMult ?? 2.0;
        const showSignals = settings.emaShowSignals !== false;
        const showConfluence = settings.emaShowConfluence !== false;

        const atrSeries = calculateWilderATR(candles, 14);
        const latestAtr = atrSeries[atrSeries.length - 1] || 0;
        const { walls: liveWalls, godModeData: liveGodMode, currentPrice: livePx } = autoFiboLiveRef.current;
        const curPx = livePx > 0 ? livePx : Number(candles[candles.length - 1]?.close || 0);
        const nowMs = Date.now();
        const curSym = symbol.toUpperCase();
        const curEx = exchange;
        const curInt = interval;

        const activeSpecs: { key: string; label: string; period: number; color: string; pts: { time: any; value: number }[] }[] = [];

        if (emaMode === 'ribbon') {
            const periods = Array.isArray(settings.emaRibbonPeriods) && settings.emaRibbonPeriods.length === 4
                ? settings.emaRibbonPeriods
                : [9, 21, 50, 200];
            periods.forEach((p, idx) => {
                const key = `ribbon_${idx}`;
                const color = (settings.emaCustomColors && settings.emaCustomColors[key]) || RIBBON_DEFAULT_COLORS[idx];
                const pts = calculateFlexibleMA(candles, p, maType, maSource);
                activeSpecs.push({ key, label: `${p}`, period: p, color, pts });
            });
        } else {
            const activeTfs = settings.emaTimeframes && settings.emaTimeframes.length > 0 ? settings.emaTimeframes : ['1m'];
            const period = Math.max(1, Math.floor(Number(settings.emaPeriod) || 7));
            activeTfs.forEach((tf) => {
                const tfStyle = DEFAULT_EMA_TIMEFRAMES[tf] || { timeframe: tf, label: tf, color: '#f59e0b', lineWidth: 1 };
                const color = (settings.emaCustomColors && settings.emaCustomColors[tf]) || tfStyle.color;
                let pts: { time: any; value: number }[] = [];
                if (tf === curInt) {
                    pts = calculateFlexibleMA(candles, period, maType, maSource);
                } else {
                    const cacheKey = `${curEx}:${curSym}:${tf}`;
                    const cached = htfCandlesCacheRef.current[cacheKey];
                    const hasFreshCache = Boolean(cached && nowMs - cached.lastFetch < 30000 && cached.candles.length >= period);
                    if (!hasFreshCache) {
                        refreshMtfEmaCacheRef.current(tf, curSym, curEx, curInt);
                    }
                    const cachedCandles = (cached && cached.candles.length >= period) ? cached.candles : null;
                    const reconciled = cachedCandles ? reconcileHtfCandlesWithLive(cachedCandles, candles, tf) : null;
                    pts = calculateMTFFlexibleMA(candles, curInt, tf, period, renderMode, reconciled, maType, maSource);
                }
                activeSpecs.push({ key: tf, label: tfStyle.label, period, color, pts });
            });
        }

        const activeKeySet = new Set(activeSpecs.map(s => s.key));
        emaSeriesMapRef.current.forEach((series, key) => {
            if (!activeKeySet.has(key)) {
                try { chart.removeSeries(series); } catch {}
                emaSeriesMapRef.current.delete(key);
            }
        });

        const newLatestValues: Record<string, number> = {};
        const telemetryLines: EmaTelemetryLine[] = [];

        activeSpecs.forEach((spec) => {
            let series = emaSeriesMapRef.current.get(spec.key);
            const title = showPriceLabels
                ? (emaMode === 'ribbon' ? `${maType} ${spec.period}` : `${maType} ${spec.period} (${spec.key})`)
                : '';

            if (!series) {
                series = chart.addSeries(LineSeries, {
                    color: spec.color,
                    lineWidth,
                    lineType: emaLineType,
                    priceScaleId: 'right',
                    title,
                    lastValueVisible: showPriceLabels,
                    priceLineVisible: false,
                    crosshairMarkerVisible: true,
                    visible: true,
                    priceFormat: {
                        type: 'custom',
                        minMove: 0.0000000001,
                        formatter: formatDisplayPrice,
                    },
                });
                emaSeriesMapRef.current.set(spec.key, series);
            } else {
                series.applyOptions({
                    color: spec.color,
                    lineWidth,
                    lineType: emaLineType,
                    title,
                    visible: true,
                    lastValueVisible: showPriceLabels,
                    priceLineVisible: false,
                });
            }

            if (spec.pts.length > 0) {
                const coloredPts = applySlopeColors(spec.pts, latestAtr, slopeColoring, spec.color);
                series.setData(coloredPts as any);
                const lastVal = spec.pts[spec.pts.length - 1].value;
                newLatestValues[spec.key] = lastVal;

                const pctDist = curPx > 0 ? ((curPx - lastVal) / lastVal) * 100 : 0;
                const atrDist = latestAtr > 0 ? (curPx - lastVal) / latestAtr : 0;
                const tolerance = Math.min(lastVal * 0.0025, latestAtr > 0 ? latestAtr * 0.5 : lastVal * 0.0025);
                const confluence = showConfluence
                    ? findEmaWallConfluence(lastVal, tolerance, liveWalls, liveGodMode?.magnet_zones || [])
                    : undefined;

                telemetryLines.push({
                    key: spec.key,
                    label: spec.label,
                    period: spec.period,
                    value: lastVal,
                    color: spec.color,
                    pctDist,
                    atrDist,
                    position: curPx >= lastVal ? 'ABOVE' : 'BELOW',
                    slope: computeSlopeState(spec.pts, latestAtr),
                    confluence,
                });
            } else {
                try {
                    series.setData([]);
                    series.applyOptions({ visible: false, lastValueVisible: false, title: '' });
                } catch {}
            }
        });

        // Order specs fastest-to-slowest regardless of pill click order or custom ribbon values
        const orderedSpecs = [...activeSpecs].sort((a, b) =>
            emaMode === 'ribbon'
                ? a.period - b.period
                : intervalToSeconds(a.key) - intervalToSeconds(b.key)
        );
        const fastSpec = orderedSpecs[0];
        const midSpec = orderedSpecs[1];
        const slowSpec = emaMode === 'ribbon' ? orderedSpecs[2] : orderedSpecs[orderedSpecs.length - 1];

        const fastPts = fastSpec?.pts || [];
        const midPts = midSpec?.pts || [];
        const slowPts = slowSpec?.pts || [];

        const cloudPoints = showCloud && orderedSpecs.length >= 2 && fastPts.length > 0 && slowPts.length > 0
            ? buildRibbonCloud(fastPts, slowPts)
            : [];
        const atrBands = showAtrBand && fastPts.length > 0
            ? buildAtrBands(candles, fastPts, atrSeries, atrMult)
            : [];
        const crossSignals: EmaCrossSignal[] = orderedSpecs.length >= 2 && fastPts.length > 0 && midPts.length > 0
            ? detectRibbonCrossovers(
                fastPts,
                midPts,
                emaMode === 'ribbon' ? fastSpec.period : fastSpec.label,
                emaMode === 'ribbon' ? midSpec.period : midSpec.label
              )
            : [];

        if (showSignals && crossSignals.length > 0) {
            const nextMarkers = crossSignals.map(sig => ({
                time: sig.time,
                position: sig.type === 'golden' ? 'belowBar' : 'aboveBar',
                color: sig.type === 'golden' ? '#10b981' : '#f43f5e',
                shape: sig.type === 'golden' ? 'arrowUp' : 'arrowDown',
                text: sig.label,
            }));
            emaMarkersRef.current = nextMarkers;
            safeSetMarkersRef.current();
        } else if (emaMarkersRef.current.length > 0) {
            emaMarkersRef.current = [];
            safeSetMarkersRef.current();
        }

        // Stack Alignment & Stretch Gauge
        const orderedTelemetry = [...telemetryLines].sort((a, b) =>
            emaMode === 'ribbon'
                ? a.period - b.period
                : intervalToSeconds(a.key) - intervalToSeconds(b.key)
        );
        const aboveCount = orderedTelemetry.filter(l => l.position === 'ABOVE').length;
        const belowCount = orderedTelemetry.length - aboveCount;
        const stackTotal = orderedTelemetry.length;
        const stackScore = Math.max(aboveCount, belowCount);
        const stackBias: EmaHudTelemetry['stackBias'] =
            stackTotal > 0 && aboveCount === stackTotal
                ? 'BULL STACK'
                : stackTotal > 0 && belowCount === stackTotal
                    ? 'BEAR STACK'
                    : 'CONFLICT';

        const primaryLine = orderedTelemetry[0];
        const stretchAtr = primaryLine ? primaryLine.atrDist : 0;
        const stretchPct = primaryLine ? primaryLine.pctDist : 0;
        const stretchState: EmaHudTelemetry['stretchState'] =
            stretchAtr >= 2.2
                ? 'EXTENDED BULL'
                : stretchAtr <= -2.2
                    ? 'EXTENDED BEAR'
                    : Math.abs(stretchAtr) <= 0.6
                        ? 'EQUILIBRIUM'
                        : 'PULLBACK';

        const lastCross = crossSignals.length > 0 ? crossSignals[crossSignals.length - 1] : null;
        const telemetry: EmaHudTelemetry | null = orderedTelemetry.length > 0
            ? {
                mode: emaMode,
                maType,
                source: maSource,
                stackScore,
                stackTotal,
                stackBias,
                stretchAtr,
                stretchPct,
                stretchState,
                currentPrice: curPx,
                atr: latestAtr,
                lines: orderedTelemetry,
                lastCross,
            }
            : null;

        const hudSig = [
            emaMode, maType, maSource, showCloud ? 1 : 0, showAtrBand ? atrMult : 0, isDark ? 1 : 0,
            Math.round(curPx * 10000),
            orderedTelemetry.map(l => `${l.key}:${l.value.toFixed(5)}:${l.slope}:${l.confluence?.badgeText || ''}`).join(','),
            lastCross ? `${lastCross.time}:${lastCross.type}` : '',
        ].join('|');

        if (!isLiveTick || hudSig !== lastEmaHudSigRef.current) {
            lastEmaHudSigRef.current = hudSig;
            setEmaCloudData({
                cloudPoints,
                atrBands,
                telemetry,
                showCloud,
                showAtrBand,
                isDark,
            });
        }

        if (Object.keys(newLatestValues).length > 0) {
            setMtfEmaValues(prev => {
                const next: Record<string, number> = {};
                let changed = false;
                activeSpecs.forEach(s => {
                    if (newLatestValues[s.key] !== undefined) {
                        next[s.key] = newLatestValues[s.key];
                    } else if (prev[s.key] !== undefined) {
                        next[s.key] = prev[s.key];
                    }
                    if (next[s.key] !== prev[s.key]) changed = true;
                });
                if (!changed && Object.keys(next).length === Object.keys(prev).length) return prev;
                return next;
            });
        }
    }, [interval, symbol, exchange, isDark]);

    const syncEmaProRef = useRef(syncEmaPro);
    syncEmaProRef.current = syncEmaPro;

    // ── Multi-Timeframe & Ribbon EMA Synchronizer ──
    const syncMtfEma = useCallback(async (customCandles?: any[]) => {
        const candles = customCandles || allCandlesRef.current;
        syncEmaPro(candles, indicatorSettings, false);
    }, [syncEmaPro, indicatorSettings]);

    // Update Indicators
    useEffect(() => {
        if (!emaSeriesRef.current || !bbUpperSeriesRef.current || !bbMiddleSeriesRef.current || !bbLowerSeriesRef.current || !rsiSeriesRef.current) return;

        const data = allCandlesRef.current;

        syncMtfEma(data);
        const showBB = indicatorSettings.showBB;
        bbUpperSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        bbMiddleSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        bbLowerSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        rsiSeriesRef.current.applyOptions({ visible: indicatorSettings.showRSI, priceLineVisible: false, lastValueVisible: false });
        if (utBotPrimitiveRef.current) utBotPrimitiveRef.current.setVisible(indicatorSettings.showUTBot);

        if (chartRef.current) {
            chartRef.current.priceScale('left').applyOptions({ visible: indicatorSettings.showRSI || indicatorSettings.showMACD });
            requestAnimationFrame(() => measureAxisOffsetsRef.current());
        }

        if (volumeSeriesRef.current) {
            volumeSeriesRef.current.applyOptions({ visible: indicatorSettings.showVolume });
        }

        if (data.length === 0) return;

        const bbP = Math.max(1, Math.floor(Number(indicatorSettings.bbPeriod) || 20));
        const bbDev = Number.isFinite(Number(indicatorSettings.bbStdDev)) && Number(indicatorSettings.bbStdDev) > 0 ? Number(indicatorSettings.bbStdDev) : 2;
        const rsiP = Math.max(1, Math.floor(Number(indicatorSettings.rsiPeriod) || 14));

        if (showBB && bbUpperSeriesRef.current && bbMiddleSeriesRef.current && bbLowerSeriesRef.current) {
            const bbResult = calculateBollingerBands(data, bbP, bbDev);
            bbUpperSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.upper })) as any);
            bbMiddleSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.middle })) as any);
            bbLowerSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.lower })) as any);
            setBbData(bbResult);
        } else if (!showBB && bbData.length > 0) {
            setBbData([]);
        }
        if (indicatorSettings.showRSI && rsiSeriesRef.current) {
            rsiSeriesRef.current.setData(calculateRSI(data, rsiP) as any);
        }

        syncUTBotOverlayRef.current(data, indicatorSettings, false);

    }, [
        syncMtfEma,
        indicatorSettings.showBB,
        indicatorSettings.bbPeriod,
        indicatorSettings.bbStdDev,
        indicatorSettings.showRSI,
        indicatorSettings.rsiPeriod,
        indicatorSettings.showUTBot,
        indicatorSettings.utBotSensitivity,
        indicatorSettings.utBotAtrPeriod,
        indicatorSettings.utBotUseHeikinAshi,
        indicatorSettings.utBotTrendFilter,
        indicatorSettings.utBotEmaPeriod,
        indicatorSettings.utBotChopFilter,
        indicatorSettings.utBotAdxThreshold,
        indicatorSettings.utBotCandleClose,
        indicatorSettings.utBotCooldownBars,
        indicatorSettings.utBotOrderFlowConfirm,
        indicatorSettings.utBotHideWeakSignals,
        indicatorSettings.utBotShowSLTP,
        indicatorSettings.utBotTp1RR,
        indicatorSettings.utBotTp2RR,
        indicatorSettings.utBotRetestSniper,
        indicatorSettings.utBotDualMode,
        indicatorSettings.utBotSlowSensitivity,
        indicatorSettings.utBotSlowAtrPeriod,
        indicatorSettings.utBotClimaxGuard,
        indicatorSettings.utBotMaxExtensionAtr,
        indicatorSettings.utBotPullbackEntry,
        indicatorSettings.utBotFakeoutReversal,
        indicatorSettings.utBotShowHud,
        indicatorSettings.utBotEnableAlerts,
        indicatorSettings.showVolume,
        indicatorSettings.showMACD,
        indicatorSettings.showEMA,
        indicatorSettings.emaPeriod,
        indicatorSettings.emaTimeframes,
        indicatorSettings.emaRenderMode,
        indicatorSettings.emaShowPriceLabels,
        indicatorSettings.emaCustomColors,
        indicatorSettings.emaMode,
        indicatorSettings.emaType,
        indicatorSettings.emaSource,
        indicatorSettings.emaRibbonPeriods,
        indicatorSettings.emaShowCloud,
        indicatorSettings.emaSlopeColoring,
        indicatorSettings.emaShowAtrBand,
        indicatorSettings.emaAtrMult,
        indicatorSettings.emaLineWidth,
        indicatorSettings.emaShowHud,
        indicatorSettings.emaShowConfluence,
        indicatorSettings.emaShowSignals,
        candlesReadyTick
    ]);

    // ML Prediction Lines handled by MLPredictionRenderer component in JSX

    // Reference live order flow data to avoid React dependency array thrashing
    const smcDataRef = useRef({ walls, cvdData, footprintData, currentPrice });
    smcDataRef.current = { walls, cvdData, footprintData, currentPrice };

    // Shared AutoFibo refs (read by EMA Pro, SMC, AutoFibo, and symbol reset)
    const lastFiboSigRef = useRef<string>('');
    const autoFiboLiveRef = useRef({ walls, godModeData, currentPrice });
    autoFiboLiveRef.current = { walls, godModeData, currentPrice };
    const fiboAlertCooldownRef = useRef<Map<number, number>>(new Map());
    const prevFiboAlertPriceRef = useRef<number>(0);

    useChartStructureIndicators({
        symbol,
        exchange,
        interval,
        indicatorSettings,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs,
        candlesReadyTick,
        vpvrData,
        godModeData,
        allCandlesRef,
        candlesVersionRef,
        activeSymbolRef,
        activeExchangeRef,
        htfCandlesCacheRef,
        smcHtfInFlightRef,
        smcDataRef,
        autoFiboLiveRef,
        setSmcData,
        setSmcProData,
        setIctData,
        setLuxIctData,
        setIctPO3Data,
        setSupertrendData,
        setMsbObData,
        setQuantumAiData,
        setVwapSDData,
    });


    // ── Safe Marker Setter Utility ──
    const safeSetMarkers = () => {
        if (!markersPluginRef.current) return;
        const allMarkers = [
            ...botTradeMarkersRef.current,
            ...utBotMarkersRef.current,
            ...quantumAiMarkersRef.current,
            ...patternMarkersRef.current,
            ...aetherMarkersRef.current,
            ...mlPredictionMarkersRef.current,
            ...godModeMarkersRef.current,
            ...emaMarkersRef.current,
        ];

        const grouped = allMarkers.reduce((acc, curr) => {
            if (!acc[curr.time]) acc[curr.time] = [];
            acc[curr.time].push(curr);
            return acc;
        }, {} as Record<string, any[]>);

        const deduplicatedMarkers = Object.keys(grouped).map(timeStr => {
            const items = grouped[timeStr];
            const bullItems = items.filter(i => i.position === 'belowBar');
            const bearItems = items.filter(i => i.position === 'aboveBar');
            const inItems = items.filter(i => i.position === 'inBar');

            const final = [];
            if (bullItems.length > 0) final.push({ ...bullItems[0], text: Array.from(new Set(bullItems.map(i => i.text))).filter(t => t).join(', ') });
            if (bearItems.length > 0) final.push({ ...bearItems[0], text: Array.from(new Set(bearItems.map(i => i.text))).filter(t => t).join(', ') });
            if (inItems.length > 0) final.push({ ...inItems[0], text: Array.from(new Set(inItems.map(i => i.text))).filter(t => t).join(', ') });
            return final;
        }).flat().sort((a, b) => a.time - b.time);

        try {
            markersPluginRef.current.setMarkers(deduplicatedMarkers);
        } catch (err) {
            console.error('Failed to set markers:', err);
        }
    };

    // Unified UT Bot Pro overlay updater used by initial history load, setting toggles, and live ticks
    syncUTBotOverlayRef.current = (
        candles: any[],
        settings: IndicatorSettings,
        liveLastOnly: boolean = false,
        isInitialLoad: boolean = false
    ) => {
        if (!candlestickSeriesRef.current || !utBotPrimitiveRef.current) return;

        if (!settings.showUTBot) {
            utBotPrimitiveRef.current.setPayload({
                fastPoints: [],
                slowPoints: [],
                activeSetup: null,
                showSLTP: false,
                tp1RR: settings.utBotTp1RR || 1.5,
                tp2RR: settings.utBotTp2RR || 2.5,
                visible: false,
            });
            if (lastUtBotHudSigRef.current !== '') {
                lastUtBotHudSigRef.current = '';
                setUtBotHudData(null);
            }
            lastAlertedUtBotSigRef.current = '';

            if (prevUTBotStateRef.current) {
                prevUTBotStateRef.current = false;
                if (candles.length > 0) {
                    const cleanedCandles = candles.map(c => ({ ...c, color: undefined, wickColor: undefined }));
                    candlestickSeriesRef.current.setData(cleanedCandles);
                    allCandlesRef.current = cleanedCandles;
                }
                if (lastCandleRef.current) {
                    const { color: _c, wickColor: _wc, ...rest } = lastCandleRef.current as any;
                    lastCandleRef.current = rest;
                }
                if (utBotMarkersRef.current.length > 0) {
                    utBotMarkersRef.current = [];
                    safeSetMarkers();
                }
            }
            return;
        }

        prevUTBotStateRef.current = true;
        const pro = calculateUTBotPro({
            candles,
            sensitivity: settings.utBotSensitivity,
            atrPeriod: settings.utBotAtrPeriod,
            useHeikinAshi: settings.utBotUseHeikinAshi,
            trendFilter: settings.utBotTrendFilter,
            emaPeriod: settings.utBotEmaPeriod,
            chopFilter: settings.utBotChopFilter,
            adxThreshold: settings.utBotAdxThreshold,
            candleClose: settings.utBotCandleClose,
            cooldownBars: settings.utBotCooldownBars,
            orderFlowConfirm: settings.utBotOrderFlowConfirm,
            hideWeakSignals: settings.utBotHideWeakSignals,
            tp1RR: settings.utBotTp1RR,
            tp2RR: settings.utBotTp2RR,
            retestSniper: settings.utBotRetestSniper,
            dualMode: settings.utBotDualMode,
            slowSensitivity: settings.utBotSlowSensitivity,
            slowAtrPeriod: settings.utBotSlowAtrPeriod,
            climaxGuard: settings.utBotClimaxGuard !== false,
            maxExtensionAtr: settings.utBotMaxExtensionAtr || 1.6,
            pullbackEntry: settings.utBotPullbackEntry !== false,
            fakeoutReversal: settings.utBotFakeoutReversal !== false,
            walls: wallsRef.current,
            footprintData: footprintDataRef.current,
        });

        utBotPrimitiveRef.current.setPayload({
            fastPoints: pro.fastPoints,
            slowPoints: pro.slowPoints,
            activeSetup: pro.activeSetup,
            showSLTP: Boolean(settings.utBotShowSLTP),
            tp1RR: settings.utBotTp1RR || 1.5,
            tp2RR: settings.utBotTp2RR || 2.5,
            visible: true,
        });

        // Update HUD state only when meaningful metrics change to prevent 200ms tick re-render churn
        const hudSig = `${pro.marketBias}|${pro.backtest.wins}/${pro.backtest.losses}/${pro.backtest.netR}|${pro.latestAdx}|${pro.latestRsi}|${pro.activeSetup?.time}:${pro.activeSetup?.kind}:${pro.activeSetup?.grade}:${pro.activeSetup?.sl}:${pro.activeSetup?.isInvalidated}`;
        if (settings.utBotShowHud !== false) {
            if (hudSig !== lastUtBotHudSigRef.current) {
                lastUtBotHudSigRef.current = hudSig;
                setUtBotHudData({
                    marketBias: pro.marketBias,
                    backtest: pro.backtest,
                    activeSetup: pro.activeSetup,
                    latestAdx: pro.latestAdx,
                    latestRsi: pro.latestRsi,
                });
            }
        } else if (lastUtBotHudSigRef.current !== '') {
            lastUtBotHudSigRef.current = '';
            setUtBotHudData(null);
        }

        const nextMarkers = pro.signals.map(s => {
            if (!s.isConfirmed) {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: '#f59e0b',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy' ? 'PRE BUY' : 'PRE SELL',
                };
            }
            if (s.kind === 'SWEEP_BUY' || s.kind === 'SWEEP_SELL') {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#a855f7' : '#ec4899',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `SWEEP L ${s.grade}` : 'SWEEP L')
                        : (settings.utBotOrderFlowConfirm ? `SWEEP S ${s.grade}` : 'SWEEP S'),
                };
            }
            if (s.kind === 'DIP_BUY' || s.kind === 'DIP_SELL') {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#06b6d4' : '#f43f5e',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `DIP BUY ${s.grade}` : 'DIP BUY')
                        : (settings.utBotOrderFlowConfirm ? `DIP SELL ${s.grade}` : 'DIP SELL'),
                };
            }
            if (s.isSnipe) {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#10b981' : '#f97316',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `SNIPE L ${s.grade}` : 'SNIPE L')
                        : (settings.utBotOrderFlowConfirm ? `SNIPE S ${s.grade}` : 'SNIPE S'),
                };
            }
            return {
                time: s.time,
                position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                color: s.side === 'buy' ? '#22c55e' : '#ef4444',
                shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                text: s.side === 'buy'
                    ? (settings.utBotOrderFlowConfirm ? `BUY ${s.grade}` : 'BUY')
                    : (settings.utBotOrderFlowConfirm ? `SELL ${s.grade}` : 'SELL'),
            };
        });

        const prevMarkers = utBotMarkersRef.current;
        const markersChanged =
            prevMarkers.length !== nextMarkers.length ||
            nextMarkers.some((m, idx) => prevMarkers[idx]?.time !== m.time || prevMarkers[idx]?.text !== m.text);
        if (markersChanged) {
            utBotMarkersRef.current = nextMarkers;
            safeSetMarkers();
        }

        // Fire real-time sound + toast alert once per newly confirmed live signal
        if (settings.utBotEnableAlerts && candles.length > 0 && pro.signals.length > 0) {
            const latestConfirmed = [...pro.signals].reverse().find(s => s.isConfirmed);
            const liveThresholdIdx = settings.utBotCandleClose ? candles.length - 2 : candles.length - 1;
            if (latestConfirmed && latestConfirmed.barIndex >= liveThresholdIdx) {
                const alertKey = `${latestConfirmed.time}:${latestConfirmed.kind}`;
                if (isInitialLoad) {
                    // Seed without firing historical sound on initial page load
                    lastAlertedUtBotSigRef.current = alertKey;
                } else if (lastAlertedUtBotSigRef.current !== alertKey) {
                    lastAlertedUtBotSigRef.current = alertKey;
                    playUTBotSignalSound(latestConfirmed.side, latestConfirmed.grade);
                    const label = latestConfirmed.kind.replace('_', ' ');
                    const msg = `${symbol.toUpperCase()} (${interval}) · UT Bot ${label} [${latestConfirmed.grade}] @ ${formatDisplayPrice(latestConfirmed.price)}`;
                    if (latestConfirmed.side === 'buy') {
                        toast.success(msg, { duration: 4000 });
                    } else {
                        toast.error(msg, { duration: 4000 });
                    }
                }
            }
        }

        const utData = pro.fastPoints;
        if (candles.length === 0) return;

        // Only call full setData when a new bar closed AND its final trend color actually changed (prevents 1,000-bar flash on every close!)
        const barCountChanged = candles.length !== lastUtBotCandleCountRef.current;
        lastUtBotCandleCountRef.current = candles.length;

        const prevClosedColorUnchanged = (() => {
            if (!liveLastOnly || !barCountChanged || candles.length < 2 || utData.length < 2) return false;
            const prevBar = candles[candles.length - 2];
            const prevUt = utData[utData.length - 2];
            if (!prevBar || !prevUt || prevBar.time !== prevUt.time) return false;
            const expectedColor = prevUt.color === 'green' ? '#22c55e' : prevUt.color === 'red' ? '#ef4444' : '#3b82f6';
            return prevBar.color === expectedColor;
        })();

        if (liveLastOnly && (!barCountChanged || prevClosedColorUnchanged)) {
            if (utData.length === 0) return;
            const lastUT = utData[utData.length - 1];
            const lastIdx = candles.length - 1;
            const baseCandle = candles[lastIdx];
            if (baseCandle && baseCandle.time === lastUT.time) {
                const candleColor = lastUT.color === 'green' ? '#22c55e' : lastUT.color === 'red' ? '#ef4444' : '#3b82f6';
                const coloredBar = { ...baseCandle, color: candleColor, wickColor: candleColor };
                allCandlesRef.current[lastIdx] = coloredBar;
                if (lastCandleRef.current && lastCandleRef.current.time === coloredBar.time) {
                    lastCandleRef.current = { ...lastCandleRef.current, color: candleColor, wickColor: candleColor };
                }
                candlestickSeriesRef.current.update(coloredBar);
            }
            return;
        }

        const utMap = new Map<any, UTBotDataPoint>();
        for (let i = 0; i < utData.length; i++) utMap.set(utData[i].time, utData[i]);

        const newCandles = candles.map(c => {
            const utPoint = utMap.get(c.time);
            if (utPoint) {
                const color = utPoint.color === 'green' ? '#22c55e' : utPoint.color === 'red' ? '#ef4444' : '#3b82f6';
                return { ...c, color, wickColor: color };
            }
            return { ...c, color: undefined, wickColor: undefined };
        });
        candlestickSeriesRef.current.setData(newCandles);
        allCandlesRef.current = newCandles;
        if (newCandles.length > 0) {
            const lastColored = newCandles[newCandles.length - 1];
            lastCandleRef.current = lastCandleRef.current && lastCandleRef.current.time === lastColored.time
                ? { ...lastCandleRef.current, color: lastColored.color, wickColor: lastColored.wickColor }
                : { ...lastColored };
        }
    };

        const safeSetMarkersRef = useRef(safeSetMarkers);
    safeSetMarkersRef.current = safeSetMarkers;

    // ── Quantum AI Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showQuantumAI || quantumAiData.length === 0) {
            quantumAiMarkersRef.current = [];
        } else {
            quantumAiMarkersRef.current = quantumAiData
                .filter(d => d.bullEntry || d.bearEntry)
                .map(d => ({
                    time: d.time,
                    position: d.bullEntry ? 'belowBar' : 'aboveBar',
                    color: d.bullEntry ? '#a855f7' : '#ec4899', // purple for bull, pink for bear
                    shape: d.bullEntry ? 'arrowUp' : 'arrowDown',
                    text: d.bullEntry
                        ? `⚡ ${Math.round(d.bullConfidence)}%`
                        : `⚡ ${Math.round(d.bearConfidence)}%`,
                }));
        }
        safeSetMarkers();
    }, [quantumAiData, indicatorSettings.showQuantumAI]);

    // ── God Mode Signal Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current || !lastCandleRef.current) return;
        if (!indicatorSettings.showLiquidationHeatmap || !indicatorSettings.liquidationShowSignalArrow || !godModeData) {
            godModeMarkersRef.current = [];
        } else {
            const result = calculateGodModeSignal(godModeData as any);
            if (result.signal !== 'NEUTRAL') {
                const isBuy = result.signal === 'BUY';
                godModeMarkersRef.current = [{
                    time: lastCandleRef.current.time,
                    position: isBuy ? 'belowBar' : 'aboveBar',
                    color: isBuy ? '#10b981' : '#ef4444',
                    shape: isBuy ? 'arrowUp' : 'arrowDown',
                    text: `GM ${result.signal} (${result.score})`
                }];
            } else {
                godModeMarkersRef.current = [];
            }
        }
        safeSetMarkers();
    }, [godModeData, indicatorSettings.showLiquidationHeatmap, indicatorSettings.liquidationShowSignalArrow, candlesReadyTick]);

    // ── SMC Flow / Aether Flow Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showAetherFlow || !aetherFlowData) {
            aetherMarkersRef.current = [];
        } else {
            let markers: any[] = [];
            if (indicatorSettings.aetherUtBot && aetherFlowData.ut_bot?.length > 0) {
                aetherFlowData.ut_bot.forEach(d => {
                    const isBuy = indicatorSettings.aetherSupertrend ? d.filtered_buy : d.buy_signal;
                    const isSell = indicatorSettings.aetherSupertrend ? d.filtered_sell : d.sell_signal;
                    if (isBuy) markers.push({ time: d.time, position: 'belowBar', color: '#22c55e', shape: 'arrowUp', text: 'BUY' });
                    if (isSell) markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: 'SELL' });
                });
            }
            if (indicatorSettings.aetherSmc && aetherFlowData.smc) {
                aetherFlowData.smc.swing_highs?.forEach((d: any) => {
                    markers.push({ time: d.time, position: 'aboveBar', color: '#f59e0b', shape: 'circle', text: 'HH' });
                });
                aetherFlowData.smc.swing_lows?.forEach((d: any) => {
                    markers.push({ time: d.time, position: 'belowBar', color: '#3b82f6', shape: 'circle', text: 'LL' });
                });
            }
            if (indicatorSettings.aether3BarReversal && aetherFlowData.three_bar_reversal) {
                aetherFlowData.three_bar_reversal.forEach((d: any) => {
                    if (d.type === 'bullish') markers.push({ time: d.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: '3BR Bull' });
                    if (d.type === 'bearish') markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: '3BR Bear' });
                });
            }
            if (indicatorSettings.aetherSupertrend && aetherFlowData.supertrend && aetherFlowData.supertrend.length > 0) {
                let lastTrend = aetherFlowData.supertrend[0].trend;
                for (let i = 1; i < aetherFlowData.supertrend.length; i++) {
                    const d = aetherFlowData.supertrend[i];
                    if (d.trend !== lastTrend) {
                        if (d.trend === 'bullish') markers.push({ time: d.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: 'ST Buy' });
                        if (d.trend === 'bearish') markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: 'ST Sell' });
                        lastTrend = d.trend;
                    }
                }
            }
            aetherMarkersRef.current = markers;
        }
        safeSetMarkers();
    }, [aetherFlowData, indicatorSettings.showAetherFlow, indicatorSettings.aetherUtBot, indicatorSettings.aetherSupertrend, indicatorSettings.aetherSmc, indicatorSettings.aether3BarReversal]);

    // ── Candlestick Pattern Interval & Marker Data ──
    useEffect(() => {
        if (!indicatorSettings.showCandlestickPatterns) {
            setPatternData([]);
            return;
        }

        let lastVersion = -1;
        const runPatternExtraction = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (candles.length === 0) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            const markers: any[] = [];
            candles.forEach(c => {
                if (c.patterns && c.patterns.length > 0) {
                    c.patterns.forEach((p: any) => {
                        const isBullish = p.direction === 'bullish';
                        markers.push({
                            time: c.time,
                            position: isBullish ? 'belowBar' : 'aboveBar',
                            color: isBullish ? '#22c55e' : '#ef4444',
                            shape: isBullish ? 'arrowUp' : 'arrowDown',
                            text: p.name
                        });
                    });
                }
            });
            setPatternData(markers);
        };

        return startStaggeredInterval(
            runPatternExtraction,
            Math.round((isThermalGuard ? 7500 : 5000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [indicatorSettings.showCandlestickPatterns, isThermalGuard, thermalIntervalScale, staggerDelayMs]);

    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showCandlestickPatterns) {
            patternMarkersRef.current = [];
        } else {
            patternMarkersRef.current = patternData;
        }
        safeSetMarkers();
    }, [patternData, indicatorSettings.showCandlestickPatterns]);

    // Refs to track last applied events to avoid redundant calculations
    const lastAppliedTradeRef = useRef<any>(null);
    const lastAppliedPriceRef = useRef<number>(0);
    const hasDirectTicksRef = useRef<boolean>(false);
    const lastDirectTickAtRef = useRef<number>(0);
    const lastDirectTickTimestampRef = useRef<number>(0);
    const lastProcessedCandleKeyRef = useRef<string>('');
    const lastSessionsKeyRef = useRef<string>('');
    // Aggressor side of the last trade ('buy' = green ▲, 'sell' = red ▼)
    const lastTradeSideRef = useRef<'buy' | 'sell'>('buy');
    const lastTickPriceRef = useRef<number>(0);

    // Smart Y-axis collision helper: ALWAYS keeps right-axis price pills visible (axisLabelVisible: true)
    // on BID, ASK, and MARK lines, while compacting the inline title text ('BID'->'B', 'ASK'->'A', 'MARK'->'M')
    // when lines sit close together on zoomed-out / tight-spread charts so nothing looks cluttered.
    const reconcileAxisLabelCollisions = useCallback(() => {
        const series = candlestickSeriesRef.current;
        if (!series) return;

        const lastPrice = lastPriceLineRenderedRef.current.price;
        const bidPrice = lastBidPriceRenderedRef.current;
        const askPrice = lastAskPriceRenderedRef.current;
        const markPrice = lastMarkPriceRenderedRef.current;

        const yLast = lastPrice > 0 ? series.priceToCoordinate(lastPrice) : null;
        const yBid = bidPrice > 0 && bidLineRef.current ? series.priceToCoordinate(bidPrice) : null;
        const yAsk = askPrice > 0 && askLineRef.current ? series.priceToCoordinate(askPrice) : null;
        const yMark = markPrice > 0 && markLineRef.current ? series.priceToCoordinate(markPrice) : null;

        const MIN_LABEL_GAP_PX = 16;
        const MIN_SPREAD_GAP_PX = 18;

        const spreadTooTight = yBid !== null && yAsk !== null && Math.abs(yBid - yAsk) < MIN_SPREAD_GAP_PX;
        const bidHitsLast = yBid !== null && yLast !== null && Math.abs(yBid - yLast) < MIN_LABEL_GAP_PX;
        const askHitsLast = yAsk !== null && yLast !== null && Math.abs(yAsk - yLast) < MIN_LABEL_GAP_PX;

        const useFullBidTitle = !(bidHitsLast || spreadTooTight);
        const useFullAskTitle = !(askHitsLast || spreadTooTight);

        if (bidLineRef.current && lastBidLabelVisibleRef.current !== useFullBidTitle) {
            try {
                bidLineRef.current.applyOptions({
                    axisLabelVisible: true,
                    title: useFullBidTitle ? 'BID' : 'B',
                });
                lastBidLabelVisibleRef.current = useFullBidTitle;
            } catch {}
        }

        if (askLineRef.current && lastAskLabelVisibleRef.current !== useFullAskTitle) {
            try {
                askLineRef.current.applyOptions({
                    axisLabelVisible: true,
                    title: useFullAskTitle ? 'ASK' : 'A',
                });
                lastAskLabelVisibleRef.current = useFullAskTitle;
            } catch {}
        }

        if (markLineRef.current && yMark !== null) {
            const markHitsLast = yLast !== null && Math.abs(yMark - yLast) < MIN_LABEL_GAP_PX;
            const markHitsBid = yBid !== null && Math.abs(yMark - yBid) < MIN_LABEL_GAP_PX;
            const markHitsAsk = yAsk !== null && Math.abs(yMark - yAsk) < MIN_LABEL_GAP_PX;
            const useFullMarkTitle = !(markHitsLast || markHitsBid || markHitsAsk);
            if (lastMarkLabelVisibleRef.current !== useFullMarkTitle) {
                try {
                    markLineRef.current.applyOptions({
                        axisLabelVisible: true,
                        title: useFullMarkTitle ? 'MARK' : 'M',
                    });
                    lastMarkLabelVisibleRef.current = useFullMarkTitle;
                } catch {}
            }
        }
    }, []);
    reconcileAxisLabelCollisionsRef.current = reconcileAxisLabelCollisions;

    const syncCurrentPriceLineRef = useRef<(price: number, side: 'buy' | 'sell', sweepLabel?: string, isSweep?: boolean) => void>(() => {});
    const syncCurrentPriceLine = useCallback((
        price: number,
        side: 'buy' | 'sell',
        sweepLabel?: string,
        isSweep: boolean = false
    ) => {
        const series = candlestickSeriesRef.current;
        if (!series) return;

        if (!showLastPriceLineRef.current) {
            if (currentPriceLineRef.current) {
                try { series.removePriceLine(currentPriceLineRef.current); } catch {}
                currentPriceLineRef.current = null;
                lastPriceLineRenderedRef.current = { price: 0, side: null, title: '', lineWidth: 1 };
                reconcileAxisLabelCollisions();
            }
            return;
        }

        if (!Number.isFinite(price) || price <= 0) return;

        const isBuy = side === 'buy';
        const lineColor = isBuy ? '#16a34a' : '#dc2626';
        const title = isSweep && sweepLabel ? sweepLabel : (isBuy ? '▲' : '▼');
        const lineWidth = isSweep ? 2 : 1;

        const prev = lastPriceLineRenderedRef.current;
        if (
            currentPriceLineRef.current &&
            prev.price === price &&
            prev.side === side &&
            prev.title === title &&
            prev.lineWidth === lineWidth
        ) {
            return;
        }

        try {
            if (!currentPriceLineRef.current) {
                currentPriceLineRef.current = series.createPriceLine({
                    price,
                    color: lineColor,
                    lineWidth: lineWidth as any,
                    lineStyle: 1, // Dotted
                    axisLabelVisible: true,
                    title,
                    axisLabelColor: lineColor,
                    axisLabelTextColor: '#ffffff',
                });
            } else {
                currentPriceLineRef.current.applyOptions({
                    price,
                    color: lineColor,
                    lineWidth: lineWidth as any,
                    axisLabelColor: lineColor,
                    title,
                });
            }
            lastPriceLineRenderedRef.current = { price, side, title, lineWidth };
            reconcileAxisLabelCollisions();
        } catch {
            currentPriceLineRef.current = null;
            lastPriceLineRenderedRef.current = { price: 0, side: null, title: '', lineWidth: 1 };
        }
    }, [reconcileAxisLabelCollisions]);
    syncCurrentPriceLineRef.current = syncCurrentPriceLine;

    // Light-Speed Realtime Candle & Price Line Update (Synchronous 0ms execution)
    const applyLivePriceTick = useCallback((
        livePrice: number,
        trade?: { price: number; high?: number; low?: number; volume?: number; timestamp?: number; side?: 'buy' | 'sell' | null } | null
    ) => {
        if (!candlestickSeriesRef.current || !livePrice || livePrice <= 0 || isNaN(livePrice)) return;

        // Resolve last trade side: exchange-provided side first, else tick rule (uptick = buy, downtick = sell)
        if (trade?.side === 'buy' || trade?.side === 'sell') {
            lastTradeSideRef.current = trade.side;
        } else if (lastTickPriceRef.current > 0 && livePrice !== lastTickPriceRef.current) {
            lastTradeSideRef.current = livePrice > lastTickPriceRef.current ? 'buy' : 'sell';
        }
        lastTickPriceRef.current = livePrice;

        // Detect aggressive market sweep bursts on real trades and schedule smooth decay back to 1px line
        const tradeVolRaw = trade?.volume || 0;
        const activePulse = tradeVolRaw > 0
            ? sweepTrackerRef.current.record(livePrice, tradeVolRaw, lastTradeSideRef.current)
            : sweepTrackerRef.current.getActive();

        const isSweepActive = Boolean(activePulse?.active);
        const displaySide = isSweepActive && activePulse ? activePulse.side : lastTradeSideRef.current;
        const sweepLabel = isSweepActive && activePulse ? activePulse.label : undefined;

        if (isSweepActive && activePulse) {
            if (sweepDecayTimerRef.current) {
                clearTimeout(sweepDecayTimerRef.current);
            }
            const decayDelay = Math.max(120, activePulse.expiresAt - Date.now() + 25);
            sweepDecayTimerRef.current = setTimeout(() => {
                sweepDecayTimerRef.current = null;
                const latestPx = lastCandleRef.current?.close || lastTickPriceRef.current;
                if (latestPx > 0) {
                    syncCurrentPriceLineRef.current(latestPx, lastTradeSideRef.current, undefined, false);
                }
            }, decayDelay);
        }

        // Even while REST klines are still loading, keep the horizontal price line live and in lockstep with BBO.
        // Once REST history finishes empty (e.g. quiet sub-minute pair or OANDA 1s), seed the first live candle directly from ticks!
        if (!lastCandleRef.current) {
            if (historyLoadedRef.current) {
                const rawTsSeed = (trade && trade.timestamp) ? trade.timestamp : Date.now();
                const eventTsSeed = rawTsSeed < 10000000000 ? rawTsSeed * 1000 : rawTsSeed;
                const bucketSec = alignCandleBucketSec(Math.floor(eventTsSeed / 1000), interval);
                const tradeHighSeed = trade?.high !== undefined ? trade.high : livePrice;
                const tradeLowSeed = trade?.low !== undefined ? trade.low : livePrice;
                const seededCandle: any = {
                    time: bucketSec,
                    open: livePrice,
                    high: Math.max(livePrice, tradeHighSeed),
                    low: Math.min(livePrice, tradeLowSeed),
                    close: livePrice,
                    volume: tradeVolRaw,
                };
                try {
                    candlestickSeriesRef.current.update(seededCandle);
                    lastCandleRef.current = seededCandle;
                    allCandlesRef.current = [seededCandle];
                    candlesVersionRef.current += 1;
                    if (volumeSeriesRef.current) {
                        volumeSeriesRef.current.update({
                            time: seededCandle.time,
                            value: seededCandle.volume,
                            color: 'rgba(34, 197, 94, 0.5)',
                        });
                    }
                    setCandlesReadyTick(t => t + 1);
                } catch {}
            }
            syncCurrentPriceLine(livePrice, displaySide, sweepLabel, isSweepActive);
            return;
        }

        const lastCandle = lastCandleRef.current as any;
        let candleTimeMs = Number(lastCandle.time);
        const isSeconds = candleTimeMs < 10000000000;
        if (isSeconds) candleTimeMs *= 1000;

        const tradeHigh = trade?.high !== undefined ? trade.high : livePrice;
        const tradeLow = trade?.low !== undefined ? trade.low : livePrice;
        const tradeVol = tradeVolRaw;
        const rawTimestamp = (trade && trade.timestamp) ? trade.timestamp : Date.now();
        const eventTimestamp = rawTimestamp < 10000000000 ? rawTimestamp * 1000 : rawTimestamp;

        // Guard against out-of-order older candles arriving after newer candles
        if (eventTimestamp < candleTimeMs) {
            return;
        }

        let updatedCandle: any;
        let isNewCandle = false;
        const nextBoundaryMs = getNextCandleCloseMs(candleTimeMs, interval, candleTimeMs);

        if (eventTimestamp >= nextBoundaryMs) {
            // Crossed calendar-aware timeframe boundary (handles 1w Monday & 1M 1st-of-month cleanly)
            const nextCandleTimeMs = alignCandleBucketMs(eventTimestamp, interval);
            const nextCandleTime = isSeconds ? Math.floor(nextCandleTimeMs / 1000) : nextCandleTimeMs;

            if (nextCandleTime > (isSeconds ? Math.floor(candleTimeMs / 1000) : candleTimeMs)) {
                const startPrice = lastCandle.close;
                updatedCandle = {
                    time: nextCandleTime,
                    open: startPrice,
                    high: Math.max(startPrice, livePrice, tradeHigh),
                    low: Math.min(startPrice, livePrice, tradeLow),
                    close: livePrice,
                    volume: tradeVol,
                };
                if (lastCandle.color) updatedCandle.color = lastCandle.color;
                if (lastCandle.wickColor) updatedCandle.wickColor = lastCandle.wickColor;
                isNewCandle = true;
            } else {
                updatedCandle = {
                    ...lastCandle,
                    close: livePrice,
                    high: Math.max(lastCandle.high, livePrice, tradeHigh),
                    low: Math.min(lastCandle.low, livePrice, tradeLow),
                    volume: (lastCandle.volume || 0) + tradeVol,
                };
            }
        } else {
            // Live candle tick: dynamically update body & wicks with exact live price
            updatedCandle = {
                ...lastCandle,
                close: livePrice,
                high: Math.max(lastCandle.high, livePrice, tradeHigh),
                low: Math.min(lastCandle.low, livePrice, tradeLow),
                volume: (lastCandle.volume || 0) + tradeVol,
            };
        }

        try {
            candlestickSeriesRef.current.update(updatedCandle);
            lastCandleRef.current = updatedCandle;

            if (volumeSeriesRef.current) {
                volumeSeriesRef.current.update({
                    time: updatedCandle.time,
                    value: updatedCandle.volume,
                    color: updatedCandle.close >= updatedCandle.open ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)'
                });
            }

            const len = allCandlesRef.current.length;
            const MAX_CANDLES = 2000;

            if (isNewCandle) {
                allCandlesRef.current.push(updatedCandle);
                if (allCandlesRef.current.length > MAX_CANDLES) {
                    allCandlesRef.current = allCandlesRef.current.slice(-MAX_CANDLES);
                }
                candlesVersionRef.current += 1;
            } else if (len > 0 && allCandlesRef.current[len - 1].time === updatedCandle.time) {
                allCandlesRef.current[len - 1] = updatedCandle;
                candlesVersionRef.current += 1;
            }

            // Sync (or create on-the-fly) horizontal live price line with exact candle close at zero lag
            syncCurrentPriceLine(updatedCandle.close, displaySide, sweepLabel, isSweepActive);
        } catch {
            // Safe guard against unmount
        }
    }, [interval, syncCurrentPriceLine]);

    // Reset tracker refs when symbol or interval changes
    useEffect(() => {
        lastAppliedTradeRef.current = null;
        lastAppliedPriceRef.current = 0;
        hasDirectTicksRef.current = false;
        lastDirectTickAtRef.current = 0;
        lastDirectTickTimestampRef.current = 0;
        lastProcessedCandleKeyRef.current = '';
        lastSessionsKeyRef.current = '';
        lastFiboSigRef.current = '';
        fiboAlertCooldownRef.current.clear();
        prevFiboAlertPriceRef.current = 0;
        setFiboData(null);
        setIchimokuData(null);
        setSmcData(null);
        setSmcProData(null);
        smcAlertCooldownRef.current.clear();
        prevSmcAlertPriceRef.current = 0;
        lastAlertedSmcStructRef.current = '';
        smcHtfInFlightRef.current.clear();
        setMtfEmaValues({});
        setEmaCloudData(null);
        lastEmaHudSigRef.current = '';
        emaAlertCooldownRef.current.clear();
        prevEmaAlertPriceRef.current = 0;
        lastAlertedEmaCrossRef.current = '';
        htfEmaInFlightRef.current.clear();
        setTrendFinderData(null);
        setTrendFinderMtfData(null);
        lastAlertedTrendSigRef.current = '';
        trendFinderInitedRef.current = false;
        sweepTrackerRef.current.reset();
        if (sweepDecayTimerRef.current) {
            clearTimeout(sweepDecayTimerRef.current);
            sweepDecayTimerRef.current = null;
        }
    }, [symbol, interval, exchange]);

    // Direct canvas live trade tick subscription (synced frame cadence with BBO on mobile/tablet, 0ms on PC)
    // bypasses full React page re-renders for smooth live candlestick & price line updates.
    useEffect(() => {
        if (!symbol || !exchange) return;
        const unsubscribe = subscribeLiveTradeTicks(symbol, exchange, (tick) => {
            if (!tick || !tick.price || tick.price <= 0 || Number.isNaN(tick.price)) return;
            const rawTs = tick.timestamp || Date.now();
            const ts = rawTs < 10000000000 ? rawTs * 1000 : rawTs;
            const now = Date.now();
            const streamSilent = lastDirectTickAtRef.current > 0 && (now - lastDirectTickAtRef.current) > 2500;
            if (!streamSilent && ts < lastDirectTickTimestampRef.current) return;
            hasDirectTicksRef.current = true;
            lastDirectTickAtRef.current = now;
            lastDirectTickTimestampRef.current = ts;
            applyLivePriceTick(tick.price, {
                price: tick.price,
                high: tick.high,
                low: tick.low,
                volume: tick.quantity ?? tick.volume,
                timestamp: ts,
                side: tick.side || (tick.isBuyerMaker ? 'sell' : 'buy'),
            });
        });
        return () => {
            unsubscribe();
        };
    }, [symbol, exchange, applyLivePriceTick]);

    // Fallback reaction on React tradeEvent/currentPrice ONLY before direct live ticks are active
    // or if the live trade channel has been silent > 2.5s (e.g. illiquid pair with only OB snapshots).
    useEffect(() => {
        const directStreamActive = hasDirectTicksRef.current && (Date.now() - lastDirectTickAtRef.current) < 2500;
        if (directStreamActive) return;

        if (tradeEvent && tradeEvent.price > 0 && !isNaN(tradeEvent.price) && tradeEvent !== lastAppliedTradeRef.current) {
            const rawTs = tradeEvent.timestamp || 0;
            const ts = rawTs > 0 && rawTs < 10000000000 ? rawTs * 1000 : rawTs;
            if (ts > 0 && ts <= lastDirectTickTimestampRef.current) return;
            lastAppliedTradeRef.current = tradeEvent;
            lastAppliedPriceRef.current = tradeEvent.price;
            applyLivePriceTick(tradeEvent.price, tradeEvent);
        } else if (!hasDirectTicksRef.current && currentPrice && currentPrice > 0 && !isNaN(currentPrice) && currentPrice !== lastAppliedPriceRef.current) {
            lastAppliedPriceRef.current = currentPrice;
            applyLivePriceTick(currentPrice, null);
        }
    }, [tradeEvent, currentPrice, applyLivePriceTick]);

    // Throttled Technical Indicator Engine (200ms PC / 500ms mobile thermal guard, skips unchanged candles & hidden tabs)
    useEffect(() => {
        const anyFastIndicatorActive = Boolean(
            indicatorSettings.showEMA ||
            indicatorSettings.showBB ||
            indicatorSettings.showRSI ||
            indicatorSettings.showUTBot ||
            indicatorSettings.showSessions
        );
        if (!anyFastIndicatorActive) return;

        const runFastIndicators = () => {
            if (document.hidden) return;
            if (!candlestickSeriesRef.current || !lastCandleRef.current || allCandlesRef.current.length === 0) return;

            try {
                const curData = allCandlesRef.current;
                const lastCandle = lastCandleRef.current as any;
                const currentSettings = indicatorSettingsRef.current;
                if (curData && curData.length > 0) {
                    const emaTfsKey = (currentSettings.emaTimeframes || ['1m']).join(',');
                    const emaRibbonKey = (currentSettings.emaRibbonPeriods || [9, 21, 50, 200]).join(',');
                    const { walls: liveWallsForSig, godModeData: liveGodModeForSig } = autoFiboLiveRef.current;
                    const emaConfluenceSig = currentSettings.emaShowConfluence !== false
                        ? `${liveWallsForSig.length}:${liveWallsForSig[0]?.price || 0}:${liveGodModeForSig?.magnet_zones?.length || 0}`
                        : '0';
                    const emaProSig = `${currentSettings.showEMA ? 1 : 0}:${currentSettings.emaMode || 'mtf'}:${currentSettings.emaType || 'EMA'}:${currentSettings.emaSource || 'close'}:${currentSettings.emaPeriod}:${currentSettings.emaRenderMode}:${emaTfsKey}:${emaRibbonKey}:${currentSettings.emaSlopeColoring ? 1 : 0}:${currentSettings.emaShowCloud !== false ? 1 : 0}:${currentSettings.emaShowAtrBand ? currentSettings.emaAtrMult : 0}:${currentSettings.emaLineWidth || 1}:${currentSettings.emaShowSignals !== false ? 1 : 0}:${currentSettings.emaShowPriceLabels !== false ? 1 : 0}:${emaConfluenceSig}`;
                    const utSig = `${currentSettings.showUTBot ? 1 : 0}:${currentSettings.utBotSensitivity}:${currentSettings.utBotAtrPeriod}:${currentSettings.utBotUseHeikinAshi ? 1 : 0}:${currentSettings.utBotTrendFilter ? 1 : 0}:${currentSettings.utBotEmaPeriod}:${currentSettings.utBotChopFilter ? 1 : 0}:${currentSettings.utBotAdxThreshold}:${currentSettings.utBotCandleClose ? 1 : 0}:${currentSettings.utBotCooldownBars}:${currentSettings.utBotOrderFlowConfirm ? 1 : 0}:${currentSettings.utBotHideWeakSignals ? 1 : 0}:${currentSettings.utBotShowSLTP ? 1 : 0}:${currentSettings.utBotTp1RR}:${currentSettings.utBotTp2RR}:${currentSettings.utBotRetestSniper ? 1 : 0}:${currentSettings.utBotDualMode ? 1 : 0}:${currentSettings.utBotSlowSensitivity}:${currentSettings.utBotSlowAtrPeriod}:${currentSettings.utBotClimaxGuard !== false ? 1 : 0}:${currentSettings.utBotMaxExtensionAtr}:${currentSettings.utBotPullbackEntry !== false ? 1 : 0}:${currentSettings.utBotFakeoutReversal !== false ? 1 : 0}:${currentSettings.utBotShowHud ? 1 : 0}:${currentSettings.utBotEnableAlerts ? 1 : 0}`;
                    const toggleSig = `${emaProSig}|${currentSettings.showBB ? 1 : 0}:${currentSettings.bbPeriod}:${currentSettings.bbStdDev}|${currentSettings.showRSI ? 1 : 0}:${currentSettings.rsiPeriod}|${utSig}|${currentSettings.showSessions ? 1 : 0}:${currentSettings.timezoneOffset || 0}:${currentSettings.sessionA?.session}:${currentSettings.sessionB?.session}:${currentSettings.sessionC?.session}:${currentSettings.sessionD?.session}`;
                    const candleKey = `${curData.length}:${lastCandle?.time}:${lastCandle?.high}:${lastCandle?.low}:${lastCandle?.close}:${lastCandle?.volume}|${toggleSig}`;
                    if (candleKey === lastProcessedCandleKeyRef.current) return;
                    lastProcessedCandleKeyRef.current = candleKey;

                    const bbP = Math.max(1, Math.floor(Number(currentSettings.bbPeriod) || 20));
                    const bbDev = Number.isFinite(Number(currentSettings.bbStdDev)) && Number(currentSettings.bbStdDev) > 0 ? Number(currentSettings.bbStdDev) : 2;
                    const rsiP = Math.max(1, Math.floor(Number(currentSettings.rsiPeriod) || 14));

                    if (currentSettings.showEMA) {
                        syncEmaProRef.current(curData, currentSettings, true);
                    }
                    if (currentSettings.showBB && bbUpperSeriesRef.current && bbMiddleSeriesRef.current && bbLowerSeriesRef.current && curData.length >= bbP) {
                        const recentSlice = curData.slice(-bbP);
                        let sum = 0;
                        for (let i = 0; i < bbP; i++) sum += recentSlice[i].close;
                        const middle = sum / bbP;
                        let varSum = 0;
                        for (let i = 0; i < bbP; i++) varSum += Math.pow(recentSlice[i].close - middle, 2);
                        const sd = Math.sqrt(varSum / bbP);
                        const upper = middle + bbDev * sd;
                        const lower = middle - bbDev * sd;
                        const lastTime = recentSlice[recentSlice.length - 1].time;
                        bbUpperSeriesRef.current.update({ time: lastTime, value: upper } as any);
                        bbMiddleSeriesRef.current.update({ time: lastTime, value: middle } as any);
                        bbLowerSeriesRef.current.update({ time: lastTime, value: lower } as any);
                    }
                    if (currentSettings.showRSI && rsiSeriesRef.current) {
                        const rsiInput = isThermalGuard && curData.length > Math.max(200, rsiP * 8)
                            ? curData.slice(-Math.max(200, rsiP * 8))
                            : curData;
                        const rsiData = calculateRSI(rsiInput, rsiP);
                        if (rsiData.length > 0) rsiSeriesRef.current.update(rsiData[rsiData.length - 1] as any);
                    }
                    if (currentSettings.showUTBot && utBotPrimitiveRef.current) {
                        syncUTBotOverlayRef.current(curData, currentSettings, true);
                    }

                    // --- SESSIONS CALCULATION (Only recalculates when candle count or minute bucket changes) ---
                    if (currentSettings.showSessions) {
                        const tz = currentSettings.timezoneOffset || 0;
                        let rawTime = Number(lastCandle?.time || 0);
                        if (rawTime > 0 && rawTime < 10000000000) rawTime *= 1000;
                        const minuteBucket = Math.floor((rawTime || Date.now()) / 60000);
                        const sessionsKey = `${curData.length}:${minuteBucket}:${tz}:${currentSettings.sessionA.session}:${currentSettings.sessionB.session}:${currentSettings.sessionC.session}:${currentSettings.sessionD.session}:${currentSettings.sessionA.name}:${currentSettings.sessionB.name}:${currentSettings.sessionC.name}:${currentSettings.sessionD.name}`;

                        if (sessionsKey !== lastSessionsKeyRef.current) {
                            lastSessionsKeyRef.current = sessionsKey;
                            const sessData = allCandlesRef.current;

                            const sa = calculateSessions(sessData, currentSettings.sessionA.session, tz);
                            const sb = calculateSessions(sessData, currentSettings.sessionB.session, tz);
                            const sc = calculateSessions(sessData, currentSettings.sessionC.session, tz);
                            const sd = calculateSessions(sessData, currentSettings.sessionD.session, tz);

                            setSessionsData({ a: sa, b: sb, c: sc, d: sd });

                            const lastA = sa[sa.length - 1];
                            const lastB = sb[sb.length - 1];
                            const lastC = sc[sc.length - 1];
                            const lastD = sd[sd.length - 1];

                            setSessionStatuses([
                                { name: currentSettings.sessionA.name, isActive: lastA?.isSession || false, color: currentSettings.sessionA.color, r2: lastA?.linReg?.r2 || null, stdev: lastA?.linReg?.stdev || null, volume: null },
                                { name: currentSettings.sessionB.name, isActive: lastB?.isSession || false, color: currentSettings.sessionB.color, r2: lastB?.linReg?.r2 || null, stdev: lastB?.linReg?.stdev || null, volume: null },
                                { name: currentSettings.sessionC.name, isActive: lastC?.isSession || false, color: currentSettings.sessionC.color, r2: lastC?.linReg?.r2 || null, stdev: lastC?.linReg?.stdev || null, volume: null },
                                { name: currentSettings.sessionD.name, isActive: lastD?.isSession || false, color: currentSettings.sessionD.color, r2: lastD?.linReg?.r2 || null, stdev: lastD?.linReg?.stdev || null, volume: null },
                            ]);
                        }
                    }
                }
            } catch (e) {
                console.error("Failed to update indicators", e);
            }
        };

        return startStaggeredInterval(runFastIndicators, indicatorIntervalMs, staggerDelayMs);
    }, [
        indicatorIntervalMs,
        staggerDelayMs,
        isThermalGuard,
        interval,
        exchange,
        symbol,
        indicatorSettings.showEMA,
        indicatorSettings.showBB,
        indicatorSettings.showRSI,
        indicatorSettings.showUTBot,
        indicatorSettings.showSessions
    ]);

    useChartProOverlayIndicators({
        symbol,
        exchange,
        interval,
        currentPrice,
        isDark,
        isProUser,
        indicatorSettings,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs,
        candlesReadyTick,
        emaCloudData,
        fiboData,
        smcData,
        smcProData,
        allCandlesRef,
        candlesVersionRef,
        activeSymbolRef,
        activeExchangeRef,
        activeIntervalRef,
        htfCandlesCacheRef,
        lastFiboSigRef,
        autoFiboLiveRef,
        fiboAlertCooldownRef,
        prevFiboAlertPriceRef,
        emaAlertCooldownRef,
        prevEmaAlertPriceRef,
        lastAlertedEmaCrossRef,
        smcAlertCooldownRef,
        prevSmcAlertPriceRef,
        lastAlertedSmcStructRef,
        trendFinderInitedRef,
        lastAlertedTrendSigRef,
        tradingZoneInitedRef,
        lastAlertedTradingZoneRef,
        tradingZoneHtfInFlightRef,
        tradingZoneContextKeyRef,
        latestTradingZoneResultRef,
        liveOrderbookRef,
        cvdDataRef,
        cvdMetaRef,
        setFiboData,
        setIchimokuData,
        setTrendFinderData,
        setTrendFinderMtfData,
        setTradingZoneData,
        setTradingZoneMtfData,
    });

    useWallAndBotLines({
        chartRef,
        candlestickSeriesRef,
        wallLinesRef,
        mlSlLineRef,
        mlTpLineRef,
        walls,
        botStatus,
        mlSetup,
        symbol,
        isThermalGuard,
    });

    const {
        pendingModification,
        isModifyingOrder,
        setIsModifyingOrder,
        dontAskDragConfirm,
        setDontAskDragConfirm,
        dontAskDragConfirmRef,
        unlockedOrderId,
        setUnlockedOrderId,
        cancellingChartOrderId,
        isMovingBreakeven,
        optimisticModOverlay,
        chartTpSlPrefs,
        handleUpdateChartTpSlPrefs,
        wallsLiveRef,
        dragPreviewRef,
        entryBracketDragPreviewRef,
        dragOverlaySyncRef,
        startPillDragRef,
        executeOrderModification,
        cancelOrderModification,
        handleInlinePriceEdit,
        handleCancelChartOrder,
        handleMoveChartSlToBreakeven,
        handleStartEntryBracketDrag,
    } = useChartOrderDrag({
        symbol,
        exchange,
        walls,
        currentPrice,
        openOrders,
        activePosition,
        selectedApiKeyId,
        candlesReadyTick,
        chartRef,
        chartContainerRef,
        candlestickSeriesRef,
        wallLinesRef,
        allCandlesRef,
        smcDataRef,
    });

    useLiveMarketLines({
        symbol,
        exchange,
        interval,
        currentPrice,
        bestBid,
        bestAsk,
        showLastPriceLine,
        showBidAsk,
        showMarkPrice,
        activePosition,
        botStatus,
        candlesReadyTick,
        candlestickSeriesRef,
        liquidationLineRef,
        currentPriceLineRef,
        bidLineRef,
        askLineRef,
        markLineRef,
        spreadCorridorPrimitiveRef,
        sweepDecayTimerRef,
        bestBidPropRef,
        bestAskPropRef,
        hasLiveBboRef,
        hasDirectTicksRef,
        lastDirectTickAtRef,
        lastCandleRef,
        lastTradeSideRef,
        lastPriceLineRenderedRef,
        lastBidPriceRenderedRef,
        lastAskPriceRenderedRef,
        lastMarkPriceRenderedRef,
        lastBidLabelVisibleRef,
        lastAskLabelVisibleRef,
        lastMarkLabelVisibleRef,
        botTradeMarkersRef,
        prevPositionRef,
        syncCurrentPriceLine,
        applyLivePriceTick,
        reconcileAxisLabelCollisions,
        safeSetMarkers,
    });

    return (
        <div ref={chartSplitContainerRef} className="w-full h-full flex flex-col absolute inset-0 bg-white dark:bg-[#000000]">
            <div className="flex-1 min-h-0 relative bg-white dark:bg-[#000000]">
                {/* Binance-style bottom-left CosmoQuantAI watermark strictly behind Heatmap & Candlesticks */}
                <ChartWatermark
                    leftAxisOffset={axisOffsets.left}
                    rightAxisOffset={axisOffsets.right}
                    compact={deviceProfile.isPhoneMobileUI}
                />
                {/* Bookmap-style L2 Heatmap Layer rendered strictly BEHIND transparent-background Candlesticks */}
                {showHeatmapOverlay && (
                    <LiquidityHeatmapRenderer
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        data={realHeatmapData}
                        bucketSize={heatmapBucketSize}
                        palette={orderFlowConfig.heatmapPalette}
                        leftAxisOffset={axisOffsets.left}
                        liveLevels={heatmapLevels}
                        mode={orderFlowConfig.heatmapMode}
                        renderEngine={orderFlowConfig.heatmapRenderEngine}
                        historyMode={orderFlowConfig.heatmapHistoryMode}
                        minIntensityPct={orderFlowConfig.heatmapMinIntensityPct}
                        opacity={orderFlowConfig.heatmapOpacity}
                        showPulledWalls={orderFlowConfig.heatmapShowPulledWalls}
                        livePulse={orderFlowConfig.heatmapLivePulse}
                        depthCurve={orderFlowConfig.heatmapDepthCurve}
                        whaleRays={orderFlowConfig.heatmapWhaleRays}
                        domGauge={orderFlowConfig.heatmapDomGauge}
                        miniRibbon={orderFlowConfig.heatmapMiniRibbon}
                        absorptionHalo={orderFlowConfig.heatmapAbsorptionHalo}
                        showVolumeDots={orderFlowConfig.showVolumeDots}
                        minDotNotionalUsd={orderFlowConfig.minDotNotionalUsd}
                        symbol={symbol}
                        exchange={exchange}
                        interval={interval}
                    />
                )}
                {showHeatmapOverlay && orderFlowConfig.showCandleBias && (
                    <CandleFlowDominanceRenderer
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        visible={showHeatmapOverlay && orderFlowConfig.showCandleBias}
                        candlesRef={allCandlesRef}
                        cvdData={cvdData}
                        footprintData={footprintData}
                        liveLevels={heatmapLevels}
                        lookbackCount={orderFlowConfig.candleBiasLookback}
                        hasFootprintOverlay={showFootprint}
                    />
                )}
                <div
                    ref={chartContainerRef}
                    className="w-full h-full absolute inset-0 z-[5] touch-none select-none bg-transparent"
                />
                <CandlestickTooltip
                    candle={tooltipData}
                    position={tooltipPos}
                    chartContainerRef={chartContainerRef}
                    leftAxisOffset={axisOffsets.left}
                    rightAxisOffset={axisOffsets.right}
                />
                <OrderFlowControlsBar
                    showHeatmap={showHeatmapOverlay}
                    showFootprint={showFootprint}
                    currentPrice={currentPrice}
                    config={orderFlowConfig}
                    onUpdateConfig={updateOrderFlowConfig}
                    onFitFootprintZoom={handleFitFootprintZoom}
                    topOffset={indicatorSettings.showBB && bbData.length > 0 ? 78 : 8}
                    leftOffset={axisOffsets.left + 8}
                    compact={deviceProfile.isPhoneMobileUI}
                />
                {showFootprint && orderFlowConfig.showInspectorCard && inspectedCandle && (
                    <FootprintInspectorCard
                        candle={inspectedCandle}
                        onClose={() => setInspectedCandle(null)}
                        compact={deviceProfile.isPhoneMobileUI}
                    />
                )}
                {showCrosshairAIPredict && (
                    <button
                        ref={crosshairBtnRef}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (crosshairPriceRef.current !== null && onAIPredictClick) {
                                onAIPredictClick(crosshairPriceRef.current);
                                if (aiClickPriceLineRef.current && candlestickSeriesRef.current) {
                                    try { candlestickSeriesRef.current.removePriceLine(aiClickPriceLineRef.current); } catch {}
                                    aiClickPriceLineRef.current = null;
                                }
                                if (candlestickSeriesRef.current) {
                                    aiClickPriceLineRef.current = candlestickSeriesRef.current.createPriceLine({
                                        price: crosshairPriceRef.current,
                                        color: '#c084fc',
                                        lineWidth: 2,
                                        lineStyle: 3,
                                        axisLabelVisible: true,
                                        title: '🤖 Algo Target',
                                    });
                                }
                            }
                        }}
                        className={`absolute hidden z-50 px-3 h-7 rounded-full bg-gradient-to-br from-purple-600/95 to-indigo-600/95 hover:from-purple-500 hover:to-indigo-500 text-white shadow-[0_0_15px_rgba(168,85,247,0.8)] flex items-center justify-center gap-1.5 ${isThermalGuard ? '' : 'backdrop-blur-md'} border border-white/20 cursor-pointer pointer-events-auto`}
                        title="Predict with AI at this price"
                        style={{ transform: 'translateY(-50%)', transition: 'none' }} // NO CSS transition so it tracks instantly
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                        <span className="text-[10px] font-bold tracking-wider uppercase whitespace-nowrap">AI Predict</span>
                    </button>
                )}
                <CrosshairDeltaOverlay
                    chart={chartRef.current}
                    series={candlestickSeriesRef.current}
                    containerRef={chartContainerRef}
                    symbol={symbol}
                    exchange={exchange}
                    interval={interval}
                    currentPrice={currentPrice > 0 ? currentPrice : Number(lastCandleRef.current?.close || 0)}
                    candlesReadyTick={candlesReadyTick}
                    rightAxisWidth={axisOffsets.right}
                    showAIPredictButton={showCrosshairAIPredict}
                    enabled={showCrosshairDelta}
                    isDark={isDark}
                    isThermalGuard={isThermalGuard}
                />
                <div className="absolute inset-0 z-20 pointer-events-none overflow-hidden" style={{ bottom: 26 }}>
                    <TradePositionOverlay
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        symbol={symbol}
                        exchange={exchange}
                        currentPrice={currentPrice}
                        activePosition={activePosition}
                        openOrders={openOrders}
                        candlesReadyTick={candlesReadyTick}
                        isDark={isDark}
                        pendingModification={pendingModification}
                        optimisticModification={optimisticModOverlay}
                        dragPreviewRef={dragPreviewRef}
                        registerDragSyncRef={dragOverlaySyncRef}
                        formatPrice={formatDisplayPrice}
                        prefs={chartTpSlPrefs}
                        onUpdatePrefs={handleUpdateChartTpSlPrefs}
                        unlockedOrderId={unlockedOrderId}
                        onUnlockedOrderChange={setUnlockedOrderId}
                        onStartPillDrag={(order, cx, cy, isTouch) => startPillDragRef.current?.(order, cx, cy, isTouch)}
                        onInlinePriceEdit={handleInlinePriceEdit}
                        onCancelOrder={handleCancelChartOrder}
                        onMoveSlToBreakeven={handleMoveChartSlToBreakeven}
                        isMovingBreakeven={isMovingBreakeven}
                        cancellingOrderId={cancellingChartOrderId}
                        onStartEntryBracketDrag={handleStartEntryBracketDrag}
                        entryBracketDragPreviewRef={entryBracketDragPreviewRef}
                        wallsRef={wallsLiveRef}
                        candlesRef={allCandlesRef}
                    />
                    </div>
                <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden" style={{ right: axisOffsets.right, bottom: 26 }}>
                    {indicatorSettings.showDualEngine && (<Suspense fallback={null}><DualEngineDashboard settings={indicatorSettings} candles={allCandlesRef.current} currentPrice={currentPrice} /></Suspense>)}
                    {indicatorSettings.showWatchlistScanner && (<Suspense fallback={null}><WatchlistScanner settings={indicatorSettings} exchange={exchange} interval={interval} /></Suspense>)}
                    {/* ── Advanced Metrics ── */}
                    {activeMLModelId && (
                        <MLPredictionCloudRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            modelId={activeMLModelId}
                            exchange={exchange}
                            symbol={symbol}
                            currentPrice={currentPrice}
                        />
                    )}
                    {advancedMetrics.showDeltaProfile && (
                        <DeltaProfileRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showDeltaProfile}
                            data={advancedMetricsData?.deltaProfile}
                            meta={advancedMetricsData?.deltaProfileMeta}
                            loading={advancedMetricsData?.deltaProfileLoading}
                            error={advancedMetricsData?.deltaProfileError}
                            leftAxisOffset={axisOffsets.left}
                            mode={advancedMetrics.deltaProfileMode || 'both'}
                            dock={advancedMetrics.deltaProfileDock || 'right'}
                            showPocAndVa={advancedMetrics.deltaProfileShowPoc !== false}
                            showDevelopingDpoc={advancedMetrics.deltaProfileShowDevDpoc !== false}
                            showExtremes={advancedMetrics.deltaProfileShowExtremes !== false}
                            isProUser={isProUser}
                            watchedFlipPrices={advancedMetricsData?.watchedFlipPrices || []}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncDeltaProfileToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                            onToggleFlipWatch={onToggleDeltaFlipWatch}
                        />
                    )}
                    {advancedMetrics.showFootprintImbalance && (
                        <FootprintImbalanceRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showFootprintImbalance}
                            data={advancedMetricsData?.footprintData}
                            stackedZones={advancedMetricsData?.footprintStackedZones}
                            meta={advancedMetricsData?.footprintMeta}
                            loading={advancedMetricsData?.footprintLoading}
                            error={advancedMetricsData?.footprintError}
                            leftAxisOffset={axisOffsets.left}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            showZones={isProUser && advancedMetrics.footprintShowZones !== false}
                            showMitigated={advancedMetrics.footprintShowMitigated !== false}
                            isProUser={isProUser}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncFootprintToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showTradeBubbles && (
                        <TradeBubbleChartRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showTradeBubbles}
                            data={advancedMetricsData?.tradeBubbles}
                            meta={advancedMetricsData?.tradeBubblesMeta}
                            loading={advancedMetricsData?.tradeBubblesLoading}
                            error={advancedMetricsData?.tradeBubblesError}
                            leftAxisOffset={axisOffsets.left}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            footprintVisible={Boolean(advancedMetrics.showFootprintImbalance)}
                            bubbleScale={advancedMetrics.tradeBubbleScale || 1}
                            showLabels={advancedMetrics.tradeBubbleShowLabels !== false}
                            isProUser={isProUser}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncTradeBubbleToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showSpoofingDetection && (
                        <SpoofingDetectionRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showSpoofingDetection}
                            data={advancedMetricsData?.spoofingData}
                            meta={advancedMetricsData?.spoofingMeta}
                            loading={advancedMetricsData?.spoofingLoading}
                            error={advancedMetricsData?.spoofingError}
                            leftAxisOffset={axisOffsets.left}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            heatmapVisible={Boolean(showHeatmapOverlay)}
                            showHistoryMarkers={advancedMetrics.spoofShowHistoryMarkers !== false}
                            isProUser={isProUser}
                            candlesReadyTick={candlesReadyTick}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncSpoofingToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showAnchoredVWAP && (
                        <AnchoredVWAPRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showAnchoredVWAP}
                            data={advancedMetricsData?.vwapData}
                            meta={advancedMetricsData?.vwapMeta}
                            loading={advancedMetricsData?.vwapLoading}
                            error={advancedMetricsData?.vwapError}
                            showBands={advancedMetrics.anchoredVwapShowBands !== false}
                            isProUser={isProUser}
                            leftAxisOffset={axisOffsets.left}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            footprintVisible={Boolean(advancedMetrics.showFootprintImbalance)}
                            tradeBubblesVisible={Boolean(advancedMetrics.showTradeBubbles)}
                            pickTrigger={advancedMetrics.anchoredVwapPickNonce || 0}
                            candlesReadyTick={candlesReadyTick}
                            formatPrice={formatDisplayPrice}
                            onPickAnchorTime={onPickAnchoredVwapTime}
                            onSyncToBot={onSyncAnchoredVwapToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showOIBOscillator && (
                        <OIBOscillatorRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showOIBOscillator}
                            data={advancedMetricsData?.oibData}
                            meta={advancedMetricsData?.oibMeta}
                            loading={advancedMetricsData?.oibLoading}
                            error={advancedMetricsData?.oibError}
                            showEma={advancedMetrics.oibShowEma !== false}
                            threshold={advancedMetrics.oibThreshold || 0.4}
                            isProUser={isProUser}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            liquidationHeatmapVisible={Boolean(indicatorSettings.showLiquidationHeatmap)}
                            onSyncToBot={onSyncOibToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showTPOProfile && (
                        <TPOProfileRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showTPOProfile}
                            data={advancedMetricsData?.tpoData}
                            meta={advancedMetricsData?.tpoMeta}
                            loading={advancedMetricsData?.tpoLoading}
                            error={advancedMetricsData?.tpoError}
                            leftAxisOffset={axisOffsets.left}
                            vpvrVisible={Boolean(showVPVR)}
                            deltaProfileDockedLeft={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'left'
                            )}
                            displayMode={advancedMetrics.tpoDisplayMode || 'composite'}
                            visualStyle={advancedMetrics.tpoVisualStyle || 'bars'}
                            showValueArea={advancedMetrics.tpoShowValueArea !== false}
                            showIB={advancedMetrics.tpoShowIB !== false}
                            showNakedPoc={advancedMetrics.tpoShowNakedPoc !== false}
                            showSinglePrints={advancedMetrics.tpoShowSinglePrints !== false}
                            isProUser={isProUser}
                            candlesReadyTick={candlesReadyTick}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncTpoToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {advancedMetrics.showDeltaDivergence && (
                        <DeltaDivergenceRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            visible={advancedMetrics.showDeltaDivergence}
                            data={advancedMetricsData?.divergenceData}
                            meta={advancedMetricsData?.divergenceMeta}
                            loading={advancedMetricsData?.divergenceLoading}
                            error={advancedMetricsData?.divergenceError}
                            leftAxisOffset={axisOffsets.left}
                            showTrendlines={advancedMetrics.deltaDivShowTrendlines !== false}
                            isProUser={isProUser}
                            deltaProfileDockedRight={Boolean(
                                advancedMetrics.showDeltaProfile && (advancedMetrics.deltaProfileDock || 'right') === 'right'
                            )}
                            footprintVisible={Boolean(advancedMetrics.showFootprintImbalance)}
                            tradeBubblesVisible={Boolean(advancedMetrics.showTradeBubbles)}
                            anchoredVwapVisible={Boolean(advancedMetrics.showAnchoredVWAP)}
                            candlesReadyTick={candlesReadyTick}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncDeltaDivToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}
                    {indicatorSettings.showAetherFlow && <AetherFlowRenderer chart={chartRef.current} series={candlestickSeriesRef.current!} data={aetherFlowData} settings={indicatorSettings} />}

                    {indicatorSettings.showEMA && (
                        <EmaCloudRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={emaCloudData}
                        />
                    )}
                    {indicatorSettings.showAutoFibo && (
                        <FibonacciCloudRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={fiboData}
                            isDark={isDark}
                            formatPrice={formatDisplayPrice}
                        />
                    )}
                    {indicatorSettings.showBB && <BollingerBandsRenderer chart={chartRef.current} series={candlestickSeriesRef.current} data={bbData} visible={indicatorSettings.showBB} />}
                    {indicatorSettings.showMACD && (
                        <MACDRenderer
                            chart={chartRef.current}
                            data={allCandlesRef.current}
                            visible={indicatorSettings.showMACD}
                            fast={indicatorSettings.macdFast}
                            slow={indicatorSettings.macdSlow}
                            signal={indicatorSettings.macdSignal}
                        />
                    )}
                    {indicatorSettings.showIchimoku && (
                        <IchimokuRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={ichimokuData}
                            showTenkan={indicatorSettings.ichimokuShowTenkan !== false}
                            showKijun={indicatorSettings.ichimokuShowKijun !== false}
                            showChikou={indicatorSettings.ichimokuShowChikou !== false}
                            showCloud={indicatorSettings.ichimokuShowCloud !== false}
                            cloudOpacity={indicatorSettings.ichimokuCloudOpacity ?? 0.18}
                            showSignals={indicatorSettings.ichimokuShowSignals !== false}
                            showTwists={indicatorSettings.ichimokuShowTwists !== false}
                            showPriceTags={indicatorSettings.ichimokuShowPriceTags !== false}
                            isThermalGuard={isThermalGuard}
                            formatPrice={formatDisplayPrice}
                        />
                    )}
                    {indicatorSettings.showTrendFinder && (
                        <TrendFinderRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={trendFinderData}
                            candles={allCandlesRef.current}
                            visible={indicatorSettings.showTrendFinder}
                            threshold={indicatorSettings.trendFinderThreshold}
                            hideLowConfidenceTrend={indicatorSettings.hideLowConfidenceTrend}
                            showSignals={indicatorSettings.trendFinderShowSignals !== false}
                            showHud={indicatorSettings.trendFinderShowHud !== false}
                            topOffset={(indicatorSettings.showBB && bbData.length > 0 ? 78 : 8) + (showHeatmapOverlay || showFootprint ? 38 : 0)}
                        />
                    )}
                    {indicatorSettings.showTradingZone && (
                        <TradingZoneRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={tradingZoneData}
                            mtfConfluence={isProUser && indicatorSettings.tradingZoneShowMtf !== false ? tradingZoneMtfData : null}
                            visible={Boolean(indicatorSettings.showTradingZone)}
                            showTargets={indicatorSettings.tradingZoneShowTargets !== false}
                            showFakeouts={indicatorSettings.tradingZoneShowFakeouts !== false}
                            showHistorical={Boolean(indicatorSettings.tradingZoneShowHistorical)}
                            showHud={isActiveChart && indicatorSettings.tradingZoneShowHud !== false}
                            visualStyle={indicatorSettings.tradingZoneVisualStyle || 'pro'}
                            isThermalGuard={isThermalGuard}
                            topOffset={(indicatorSettings.showBB && bbData.length > 0 ? 78 : 8) + (showHeatmapOverlay || showFootprint ? 38 : 0)}
                            formatPrice={formatDisplayPrice}
                        />
                    )}
                    {showFootprint && (
                        <FootprintRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={footprintData}
                            visible={showFootprint}
                            mode={orderFlowConfig.footprintMode}
                            viewMode={orderFlowConfig.footprintViewMode}
                            layoutStyle={orderFlowConfig.footprintLayout}
                            showHistogramBars={orderFlowConfig.showHistogramBars}
                            showSignalCallouts={orderFlowConfig.showSignalCallouts}
                            leftAxisOffset={axisOffsets.left}
                        />
                    )}
                    {indicatorSettings.showLiquidationHeatmap && (
                        <LiquidationRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={godModeData}
                            symbol={symbol}
                            showBubbles={indicatorSettings.liquidationShowBubbles}
                            intensityScale={indicatorSettings.liquidationHeatmapIntensity}
                            useTrailingLiquidity={indicatorSettings.liquidationShowTrailingCloud}
                            showTrueCVD={indicatorSettings.liquidationShowTrueCVD}
                            showBiasTag={indicatorSettings.liquidationShowBiasTag !== false}
                            showDeltaStrip={indicatorSettings.liquidationShowDeltaStrip !== false}
                            showSpoofing={indicatorSettings.liquidationShowSpoofing}
                            showGEX={indicatorSettings.liquidationShowGEX}
                            showBookmap={indicatorSettings.liquidationShowBookmap}
                            bookmapIntensity={indicatorSettings.liquidationBookmapIntensity}
                            bookmapHistoryMinutes={indicatorSettings.liquidationBookmapHistoryMin || 120}
                            spoofingThreshold={indicatorSettings.liquidationSpoofingThreshold}
                            smartMoneyBias={indicatorSettings.liquidationSmartMoneyBias}
                            showMagnetZones={indicatorSettings.liquidationShowMagnetZones !== false}
                            showDeepWalls={indicatorSettings.liquidationShowDeepWalls !== false}
                            deepRangePct={indicatorSettings.liquidationDeepRangePct || 10}
                            showLeveragePools={indicatorSettings.liquidationShowLeveragePools !== false}
                            showTrajectory={indicatorSettings.liquidationShowTrajectory !== false}
                            isDark={isDark}
                            onZoneClick={onChartBackgroundClick}
                            candlesRef={allCandlesRef}
                        />
                    )}
                    {indicatorSettings.showLiquidationHeatmap && isActiveChart && indicatorSettings.liquidationShowSmartMoneyHUD !== false && godModeData && (godModeData.smart_trajectory || godModeData.pain_threshold) && (
                        <SmartMoneyHUD
                            symbol={symbol}
                            data={godModeData.smart_trajectory as any}
                            godModeData={godModeData}
                            currentPrice={godModeData.current_price}
                            icebergEvents={godModeData.iceberg_events}
                            magnetZones={godModeData.magnet_zones}
                            deepRangePct={indicatorSettings.liquidationDeepRangePct || 10}
                            visible={true}
                        />
                    )}
                    {indicatorSettings.showSessions && (
                        <SessionsRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            sessionsData={sessionsData}
                            settings={indicatorSettings}
                        />
                    )}
                    <SMCRenderer
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        data={smcData}
                        proData={smcProData}
                        settings={{
                            mode: indicatorSettings.smcMode,
                            style: indicatorSettings.smcStyle,
                            showInternals: indicatorSettings.smcShowInternals,
                            internalBullFilter: indicatorSettings.smcInternalBullFilter,
                            internalBearFilter: indicatorSettings.smcInternalBearFilter,
                            confluenceFilter: indicatorSettings.smcConfluenceFilter,
                            showSwing: indicatorSettings.smcShowSwing,
                            swingBullFilter: indicatorSettings.smcSwingBullFilter,
                            swingBearFilter: indicatorSettings.smcSwingBearFilter,
                            showSwingPoints: false,
                            swingLength: indicatorSettings.smcSwingLength,
                            showStrongWeakHL: indicatorSettings.smcShowStrongWeakHL,
                            showInternalOB: indicatorSettings.smcShowInternalOB,
                            internalOBCount: indicatorSettings.smcInternalOBCount,
                            showSwingOB: indicatorSettings.smcShowSwingOB,
                            swingOBCount: indicatorSettings.smcSwingOBCount,
                            obFilter: indicatorSettings.smcOBFilter,
                            obMitigation: indicatorSettings.smcOBMitigation,
                            showEqualHL: indicatorSettings.smcShowEqualHL,
                            equalHLLength: indicatorSettings.smcEqualHLLength,
                            equalHLThreshold: indicatorSettings.smcEqualHLThreshold,
                            showFVG: indicatorSettings.smcShowFVG,
                            fvgAutoThreshold: indicatorSettings.smcFVGAutoThreshold,
                            fvgExtendBars: indicatorSettings.smcFVGExtendBars,
                            showPDZones: indicatorSettings.smcShowPDZones,
                            smcL2Validation: indicatorSettings.smcL2Validation,
                            smcCVDTrap: indicatorSettings.smcCVDTrap,
                            smcMicroFVG: indicatorSettings.smcMicroFVG,
                            smcSweepDetection: indicatorSettings.smcSweepDetection,
                            smcShowSwingPatterns: indicatorSettings.smcShowSwingPatterns,
                        }}
                        visible={indicatorSettings.showSMC}
                    />
                    {(indicatorSettings.showICTKillzones || indicatorSettings.luxShowKillzones) && (
                        <ICTKillzonesRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={ictData}
                            visible={indicatorSettings.showICTKillzones || indicatorSettings.luxShowIndicator}
                            settings={indicatorSettings}
                        />
                    )}
                    <ICTPO3Renderer
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        data={ictPO3Data}
                        visible={indicatorSettings.showICTPO3}
                    />
                    <LuxIctRenderer
                        chart={chartRef.current}
                        series={candlestickSeriesRef.current}
                        luxIctData={luxIctData}
                        configs={{
                            mode: indicatorSettings.luxMode,
                            showMS: indicatorSettings.luxShowMS,
                            swingLength: indicatorSettings.luxSwingLength,
                            showMSS: indicatorSettings.luxShowMSS,
                            showBOS: indicatorSettings.luxShowBOS,
                            showDisplacement: indicatorSettings.luxShowDisplacement,
                            percBody: indicatorSettings.luxPercBody,
                            showVIMB: indicatorSettings.luxShowVIMB,
                            vimbThreshold: indicatorSettings.luxVIMBThreshold,
                            showOB: indicatorSettings.luxShowOB,
                            obLookback: indicatorSettings.luxOBLookback,
                            showBullOB: indicatorSettings.luxShowBullOB,
                            showBearOB: indicatorSettings.luxShowBearOB,
                            showOBLabels: indicatorSettings.luxShowOBLabels,
                            showLiq: indicatorSettings.luxShowLiq,
                            liqMargin: indicatorSettings.luxLiqMargin,
                            liqVisibleCount: indicatorSettings.luxLiqVisibleCount,
                            showFVG: indicatorSettings.luxShowFVG,
                            bpr: indicatorSettings.luxBPR,
                            fvgType: indicatorSettings.luxFVGType,
                            fvgVisibleCount: indicatorSettings.luxFVGVisibleCount,
                            showNWOG: indicatorSettings.luxShowNWOG,
                            nwogMax: indicatorSettings.luxNWOGMax,
                            showNDOG: indicatorSettings.luxShowNDOG,
                            ndogMax: indicatorSettings.luxNDOGMax,
                            fibMode: indicatorSettings.luxFibMode,
                            fibExtend: indicatorSettings.luxFibExtend,
                            showKillzones: indicatorSettings.luxShowKillzones,
                            luxShowIndicator: indicatorSettings.luxShowIndicator,
                        } as any}
                        visibleLogicalRange={chartRef.current?.timeScale().getVisibleLogicalRange()}
                    />
                    {indicatorSettings.showBB && bbData.length > 0 && (() => {
                        const last = bbData[bbData.length - 1];
                        const isCompactPhone = deviceProfile.isPhoneMobileUI;
                        return (
                            <div className={`absolute top-2 left-2 z-[10] flex flex-col ${isCompactPhone ? 'gap-0.5' : 'gap-1'} pointer-events-none select-none`}>
                                <div className={`flex items-center ${isCompactPhone ? 'gap-1 px-1.5 py-0.5' : 'gap-2 px-2 py-1'} ${isThermalGuard ? 'bg-white/95 dark:bg-black/85' : 'bg-white/90 dark:bg-black/60 backdrop-blur-md'} rounded border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-none`}>
                                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#22c55e]" />
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-bold text-slate-600 dark:text-gray-400`}>BB UPPER:</span>
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-mono font-bold text-emerald-600 dark:text-[#22c55e]`}>{last.upper.toFixed(5)}</span>
                                    </div>
                                <div className={`flex items-center ${isCompactPhone ? 'gap-1 px-1.5 py-0.5' : 'gap-2 px-2 py-1'} ${isThermalGuard ? 'bg-white/95 dark:bg-black/85' : 'bg-white/90 dark:bg-black/60 backdrop-blur-md'} rounded border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-none`}>
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 dark:bg-[#3b82f6]" />
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-bold text-slate-600 dark:text-gray-400`}>BB MIDDLE:</span>
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-mono font-bold text-blue-600 dark:text-[#3b82f6]`}>{last.middle.toFixed(5)}</span>
                                    </div>
                                <div className={`flex items-center ${isCompactPhone ? 'gap-1 px-1.5 py-0.5' : 'gap-2 px-2 py-1'} ${isThermalGuard ? 'bg-white/95 dark:bg-black/85' : 'bg-white/90 dark:bg-black/60 backdrop-blur-md'} rounded border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-none`}>
                                    <div className="w-1.5 h-1.5 rounded-full bg-rose-500 dark:bg-[#ef4444]" />
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-bold text-slate-600 dark:text-gray-400`}>BB LOWER:</span>
                                    <span className={`${isCompactPhone ? 'text-[8.5px]' : 'text-[10px]'} font-mono font-bold text-rose-600 dark:text-[#ef4444]`}>{last.lower.toFixed(5)}</span>
                                    </div>
                                </div>
                        );
                    })()}
                    {/* ── Multi-Timeframe / Ribbon EMA HUD Overlay ── */}
                    {indicatorSettings.showEMA && Object.keys(mtfEmaValues).length > 0 && (
                        <div className={`absolute ${deviceProfile.isPhoneMobileUI ? 'bottom-8 left-2 max-w-[60%] flex-wrap gap-1 px-1.5 py-0.5' : 'top-2 right-14 gap-2 px-2.5 py-1'} z-[10] flex items-center ${isThermalGuard ? 'bg-white/95 dark:bg-black/85' : 'bg-white/90 dark:bg-black/75 backdrop-blur-md'} rounded-lg border border-slate-200 dark:border-white/10 select-none shadow-md dark:shadow-lg`}>
                            <span className={`${deviceProfile.isPhoneMobileUI ? 'text-[8.5px]' : 'text-[10px]'} font-bold text-slate-700 dark:text-gray-400 uppercase tracking-wider flex items-center gap-1`}>
                                <span className={`w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400 ${isThermalGuard ? '' : 'animate-pulse'}`} />
                                {(indicatorSettings.emaMode || 'mtf') === 'ribbon'
                                    ? `${indicatorSettings.emaType || 'EMA'} RIBBON:`
                                    : `${indicatorSettings.emaType || 'EMA'} ${indicatorSettings.emaPeriod}:`}
                            </span>
                            <div className={`flex items-center flex-wrap ${deviceProfile.isPhoneMobileUI ? 'gap-1.5 text-[8.5px]' : 'gap-2 text-[10px]'} font-mono font-bold`}>
                                {(indicatorSettings.emaMode || 'mtf') === 'ribbon'
                                    ? (indicatorSettings.emaRibbonPeriods || [9, 21, 50, 200]).map((p, idx) => {
                                        const key = `ribbon_${idx}`;
                                        const val = mtfEmaValues[key];
                                        if (val === undefined) return null;
                                        const color = (indicatorSettings.emaCustomColors && indicatorSettings.emaCustomColors[key]) || RIBBON_DEFAULT_COLORS[idx];
                                        return (
                                            <div key={key} className="flex items-center gap-1">
                                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                                <span className="text-slate-500 dark:text-gray-400 font-normal">{p}:</span>
                                                <span style={{ color }}>{formatDisplayPrice(val)}</span>
                                            </div>
                                        );
                                    })
                                    : (indicatorSettings.emaTimeframes && indicatorSettings.emaTimeframes.length > 0 ? indicatorSettings.emaTimeframes : ['1m']).map((tf) => {
                                        const val = mtfEmaValues[tf];
                                        if (val === undefined) return null;
                                        const tfStyle = DEFAULT_EMA_TIMEFRAMES[tf] || { color: '#f59e0b', label: tf, timeframe: tf, lineWidth: 1 };
                                        const color = (indicatorSettings.emaCustomColors && indicatorSettings.emaCustomColors[tf]) || tfStyle.color;
                                        return (
                                            <div key={tf} className="flex items-center gap-1">
                                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                                <span className="text-slate-500 dark:text-gray-400 font-normal">{tfStyle.label}:</span>
                                                <span style={{ color }}>{formatDisplayPrice(val)}</span>
                                            </div>
                                        );
                                    })}
                            </div>
                        </div>
                    )}
                    {indicatorSettings.showSupertrend && (
                        <SupertrendRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={supertrendData}
                            ohlcData={allCandlesRef.current}
                            showSignals={indicatorSettings.supertrendShowSignals}
                            highlighter={indicatorSettings.supertrendHighlighting}
                        />
                    )}
                    {indicatorSettings.showMsbOb && msbObData && (
                        <MsbObRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={msbObData}
                            ohlcData={allCandlesRef.current}
                            showZigzag={indicatorSettings.msbObShowZigzag}
                        />
                    )}
                    {/* Wick Rejection Support & Resistance */}
                    {indicatorSettings.showWickSR && (
                        <WickSRRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={wickSRData}
                            meta={wickSRMeta}
                            loading={wickSRLoading}
                            error={wickSRError}
                            showZones={indicatorSettings.wickSRShowZones}
                            showLabels={indicatorSettings.wickSRShowLabels}
                            showFlipped={indicatorSettings.wickSRShowFlipped !== false}
                            showHud={indicatorSettings.wickSRShowHud !== false}
                            visible={indicatorSettings.showWickSR}
                            isProUser={isProUser}
                            leftAxisOffset={axisOffsets.left}
                            currentPrice={currentPrice}
                            timeframe={indicatorSettings.wickSRTimeframe || '15m'}
                            lookback={indicatorSettings.wickSRLookback}
                            minTouches={indicatorSettings.wickSRMinTouches}
                            atrPeriod={indicatorSettings.wickSRAtrPeriod}
                            atrMultiplier={indicatorSettings.wickSRAtrMultiplier}
                            formatPrice={formatDisplayPrice}
                            onSyncToBot={onSyncWickSrToBot}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                        />
                    )}

                    {/* VWAP Standard Deviation Bands */}
                    {indicatorSettings.showVWAPSD && (
                        <VWAPSDRenderer
                            chart={chartRef.current}
                            visible={indicatorSettings.showVWAPSD}
                            data={vwapSDData}
                        />
                    )}

                    {/* Liquidity Sweep, Swap & Iceberg Absorption */}
                    {indicatorSettings.showLiquiditySweepAbsorption && (
                        <LiquiditySweepAbsorptionRenderer
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            zones={liquidityAbsorptionZones}
                            candlesRef={allCandlesRef}
                            visible={Boolean(indicatorSettings.showLiquiditySweepAbsorption)}
                            showIcebergMarkers={indicatorSettings.lsaShowIcebergMarkers !== false}
                            showLiquiditySwap={indicatorSettings.lsaShowLiquiditySwap !== false}
                            showHudSummary={indicatorSettings.lsaShowHudSummary !== false}
                            currentPrice={currentPrice}
                        />
                    )}
                    {indicatorSettings.showUTBot && indicatorSettings.utBotShowHud !== false && utBotHudData && (
                        <UTBotHUD
                            visible={true}
                            marketBias={utBotHudData.marketBias}
                            backtest={utBotHudData.backtest}
                            activeSetup={utBotHudData.activeSetup}
                            latestAdx={utBotHudData.latestAdx}
                            latestRsi={utBotHudData.latestRsi}
                            alertsEnabled={Boolean(indicatorSettings.utBotEnableAlerts)}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleUTBotAlerts?.()}
                            onSyncToBot={() => onSyncUTBotToBot?.()}
                        />
                    )}
                    {indicatorSettings.showTrendFinder && indicatorSettings.trendFinderShowHud !== false && trendFinderData && (
                        <TrendFinderHUD
                            chartId={chartId}
                            visible={true}
                            data={trendFinderData}
                            mtfConfluence={trendFinderMtfData}
                            threshold={indicatorSettings.trendFinderThreshold}
                            devMultiplier={indicatorSettings.trendFinderDev}
                            hideLowConfidenceTrend={indicatorSettings.hideLowConfidenceTrend}
                            showSignals={indicatorSettings.trendFinderShowSignals !== false}
                            showMtf={indicatorSettings.trendFinderShowMtf !== false}
                            alertsEnabled={Boolean(indicatorSettings.trendFinderEnableAlerts)}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            topOffset={indicatorSettings.showEMA && Object.keys(mtfEmaValues).length > 0 && !deviceProfile.isPhoneMobileUI ? 38 : 8}
                            rightOffset={indicatorSettings.showSessions ? 228 : 8}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleTrendFinderAlerts?.()}
                            onSyncToBot={() => onSyncTrendFinderToBot?.(trendFinderData.period)}
                        />
                    )}
                    {indicatorSettings.showTradingZone && isActiveChart && indicatorSettings.tradingZoneShowHud !== false && tradingZoneData && (
                        <TradingZoneHUD
                            chartId={chartId}
                            symbol={symbol}
                            interval={interval}
                            visible={true}
                            data={tradingZoneData}
                            mtfConfluence={tradingZoneMtfData}
                            showMtf={isProUser && indicatorSettings.tradingZoneShowMtf !== false}
                            isProUser={isProUser}
                            alertsEnabled={indicatorSettings.tradingZoneEnableAlerts !== false}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            topOffset={indicatorSettings.showEMA && Object.keys(mtfEmaValues).length > 0 && !deviceProfile.isPhoneMobileUI ? 38 : 8}
                            rightOffset={indicatorSettings.showSessions ? 228 : 8}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleTradingZoneAlerts?.()}
                            onCreatePriceAlert={onCreateDeltaPriceAlert}
                            onSnapPrice={(px, label) => {
                                onChartBackgroundClick?.(px);
                                toast.success(`🎯 Snapped ${label} @ ${formatDisplayPrice(px)} to Manual Trade`);
                            }}
                            onSyncToBot={(payload) => onSyncTradingZoneToBot?.(payload)}
                        />
                    )}
                    {indicatorSettings.showEMA && isActiveChart && indicatorSettings.emaShowHud !== false && emaCloudData?.telemetry && (
                        <EmaProHUD
                            chartId={chartId}
                            visible={true}
                            telemetry={emaCloudData.telemetry}
                            alertsEnabled={Boolean(indicatorSettings.emaEnableAlerts)}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleEmaAlerts?.()}
                            onSnapPrice={(px, label) => {
                                onChartBackgroundClick?.(px);
                                toast.success(`📈 Snapped ${label} @ $${formatDisplayPrice(px)} to Manual Trade`);
                            }}
                            onSyncToBot={() => onSyncEmaToBot?.()}
                        />
                    )}
                    {indicatorSettings.showIchimoku && isActiveChart && indicatorSettings.ichimokuShowHud !== false && ichimokuData?.telemetry && (
                        <IchimokuHUD
                            chartId={chartId}
                            visible={true}
                            telemetry={ichimokuData.telemetry}
                            alertsEnabled={Boolean(indicatorSettings.ichimokuEnableAlerts)}
                            isProUser={isProUser}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleIchimokuAlerts?.()}
                            onSnapPrice={(px, label) => {
                                onChartBackgroundClick?.(px);
                                toast.success(`☁️ Snapped ${label} @ $${formatDisplayPrice(px)} to Manual Trade`);
                            }}
                        />
                    )}
                    {indicatorSettings.showAutoFibo && indicatorSettings.autoFiboShowHud !== false && fiboData && (
                        <AutoFiboHUD
                            chartId={chartId}
                            visible={true}
                            data={fiboData}
                            alertsEnabled={Boolean(indicatorSettings.autoFiboEnableAlerts)}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleAutoFiboAlerts?.()}
                            onSnapPrice={(px, label) => {
                                onChartBackgroundClick?.(px);
                                toast.success(`📐 Snapped Fibo ${label} @ $${formatDisplayPrice(px)} to Manual Trade`);
                            }}
                            onSyncToBot={(targetLvl) => onSyncAutoFiboToBot?.(targetLvl)}
                        />
                    )}
                    {indicatorSettings.showSMC && isActiveChart && indicatorSettings.smcShowHud !== false && smcProData?.telemetry && (
                        <SmcProHUD
                            chartId={chartId}
                            visible={true}
                            telemetry={smcProData.telemetry}
                            alertsEnabled={Boolean(indicatorSettings.smcEnableAlerts)}
                            isThermalGuard={isThermalGuard}
                            isCompactPhone={deviceProfile.isPhoneMobileUI}
                            formatPrice={formatDisplayPrice}
                            onToggleAlerts={() => onToggleSmcAlerts?.()}
                            onSnapPrice={(px, label) => {
                                onChartBackgroundClick?.(px);
                                toast.success(`🏛️ Snapped SMC ${label} @ $${formatDisplayPrice(px)} to Manual Trade`);
                            }}
                            onSyncToBot={() => onSyncSmcToBot?.({
                                swingBias: smcProData.telemetry.swingBias,
                                internalBias: smcProData.telemetry.internalBias,
                            })}
                        />
                    )}
                </div>
                {indicatorSettings.showSessions && <SessionsDashboard settings={indicatorSettings} statuses={sessionStatuses} />}
                {showVPVR && (
                    <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden" style={{ right: axisOffsets.right, bottom: 26 }}>
                        <VolumeProfileWidget
                            chart={chartRef.current}
                            series={candlestickSeriesRef.current}
                            data={vpvrData}
                            leftAxisOffset={axisOffsets.left}
                        />
                        </div>
                )}

                {indicatorSettings.showQuantumAI && quantumAiData.length > 0 && (
                    <QuantumAiHud
                        symbol={symbol}
                        quantumAiData={quantumAiData}
                        quantumAiHudPos={quantumAiHudPos}
                        isDraggingQuantumAi={isDraggingQuantumAi}
                        handleHudMouseDown={handleHudMouseDown}
                        isThermalGuard={isThermalGuard}
                    />
                )}

                <div className={`absolute ${deviceProfile.isPhoneMobileUI ? 'bottom-[30px] right-[62px] gap-1' : 'bottom-[40px] right-[75px] gap-2'} z-20 pointer-events-none flex flex-col items-end`}>
                    {dontAskDragConfirm && (
                        <button
                            onClick={() => {
                                setDontAskDragConfirm(false);
                                dontAskDragConfirmRef.current = false;
                                try {
                                    localStorage.setItem('dontAskDragConfirm', 'false');
                                } catch (e) {}
                                toast('Drag & Drop confirmation popup re-enabled', { icon: '🛡️' });
                            }}
                            className={`${deviceProfile.isPhoneMobileUI ? 'px-1.5 py-0.5 text-[9px]' : 'px-2.5 py-1 text-[10px]'} rounded-lg font-mono font-semibold bg-white/95 dark:bg-black/85 hover:bg-white dark:hover:bg-black/90 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 hover:border-cyan-400 transition-all cursor-pointer pointer-events-auto shadow-md ${isThermalGuard ? '' : 'backdrop-blur-md'} flex items-center gap-1.5 group`}
                            title="Click to require confirmation popup on drag & drop again"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" />
                            <span>⚡ Instant Drag: ON</span>
                            {!deviceProfile.isPhoneMobileUI && (
                                <span className="text-[9px] text-gray-500 dark:text-gray-400 group-hover:text-gray-900 dark:group-hover:text-white underline">Re-enable popup</span>
                            )}
                        </button>
                    )}
                    {botStatus && botStatus.status === 'active' && botStatus.decision_reason && (
                        <div
                            className={`${isThermalGuard ? 'bg-black/85' : 'bg-black/65 backdrop-blur-md'} border ${
                                botStatus.decision_state === 'in_position'
                                    ? 'border-cyan-500/40 text-cyan-300'
                                    : botStatus.decision_state === 'blocked' || botStatus.decision_state === 'cooldown'
                                        ? 'border-amber-500/40 text-amber-300'
                                        : botStatus.decision_state === 'booting'
                                            ? 'border-indigo-500/40 text-indigo-300'
                                            : 'border-emerald-500/35 text-emerald-300'
                            } ${deviceProfile.isPhoneMobileUI ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'} rounded-lg font-mono font-semibold shadow-md flex items-center gap-1.5 max-w-[300px]`}
                            title={`Bot Decision: ${botStatus.decision_reason}`}
                        >
                            <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    botStatus.decision_state === 'in_position'
                                        ? 'bg-cyan-400 animate-pulse'
                                        : botStatus.decision_state === 'blocked' || botStatus.decision_state === 'cooldown'
                                            ? 'bg-amber-400'
                                            : botStatus.decision_state === 'booting'
                                                ? 'bg-indigo-400 animate-pulse'
                                                : 'bg-emerald-400 animate-pulse'
                                }`}
                            />
                            <span className="truncate">{botStatus.decision_reason}</span>
                        </div>
                    )}
                    {botStatus && botStatus.is_absorbing && (
                        <div className="bg-orange-600 border border-orange-400 text-white text-[16px] font-bold px-3 py-1.5 rounded animate-pulse shadow-lg">
                            🧬 ABSORPTION DETECTED
                            </div>
                    )}
                    {botStatus && botStatus.absorption_delta !== undefined && (
                        <div className={`${isThermalGuard ? 'bg-black/85' : 'bg-black/60 backdrop-blur-md'} border border-white/10 text-[14px] font-mono px-3 py-1.5 rounded`}>
                            <span className="text-gray-400 mr-2 text-[11px] uppercase tracking-tighter">Backend CVD</span>
                            <span className={botStatus.absorption_delta >= 0 ? 'text-green-400' : 'text-red-400'}>
                                {botStatus.absorption_delta > 0 ? '+' : ''}{typeof botStatus.absorption_delta === 'number'
                                    ? botStatus.absorption_delta.toLocaleString(undefined, { maximumFractionDigits: 0 })
                                    : botStatus.absorption_delta}
                            </span>
                            </div>
                    )}
                    <LiveFeedHealthBadge
                        symbol={symbol}
                        exchange={exchange}
                        showBidAsk={showBidAsk}
                        showMarkPrice={showMarkPrice}
                        compact={deviceProfile.isPhoneMobileUI}
                        isThermalGuard={isThermalGuard}
                    />
                    <CandleCountdown interval={interval} lastCandleRef={lastCandleRef} compact={deviceProfile.isPhoneMobileUI} />
                    </div>
            </div>
            {showFootprint && orderFlowConfig.showBottomMatrix && (
                <FootprintSummaryMatrix
                    chart={chartRef.current}
                    series={candlestickSeriesRef.current}
                    data={footprintData}
                    visible={showFootprint && orderFlowConfig.showBottomMatrix}
                    leftAxisOffset={axisOffsets.left}
                    rightAxisOffset={axisOffsets.right}
                />
            )}
            {showCVD && (
                <>
                    {/* Draggable Institutional Pane Splitter (double-click to reset height) */}
                    <div
                        role="separator"
                        aria-orientation="horizontal"
                        onPointerDown={handleCvdSplitterPointerDown}
                        onDoubleClick={handleCvdSplitterDoubleClick}
                        title="Drag to resize CVD pane (double-click to reset)"
                        className={`group relative h-2 shrink-0 cursor-row-resize select-none touch-none flex items-center justify-center border-t border-b transition-colors z-20 ${
                            isResizingCvdPane
                                ? 'bg-cyan-500/20 border-cyan-500/50'
                                : 'bg-slate-100/80 dark:bg-[#0a0f1c] border-slate-200 dark:border-white/10 hover:bg-cyan-500/15 hover:border-cyan-500/40'
                        }`}
                    >
                        <span
                            className={`w-10 h-0.5 rounded-full transition-colors ${
                                isResizingCvdPane
                                    ? 'bg-cyan-400'
                                    : 'bg-slate-400/60 dark:bg-white/25 group-hover:bg-cyan-400'
                            }`}
                        />
                        </div>
                    <div
                        style={{ height: `${cvdPaneHeightPct}%` }}
                        className="shrink-0 relative z-0 bg-white dark:bg-[#000000]"
                    >
                        <CVDChart
                            mainChart={chartRef.current}
                            mainSeries={candlestickSeriesRef.current}
                            data={cvdData}
                            meta={cvdMeta}
                            loading={orderFlowLoading}
                            interval={interval}
                        />
                        </div>
                </>
            )}
            <OrderDragConfirmModal
                pendingModification={pendingModification}
                isModifyingOrder={isModifyingOrder}
                setIsModifyingOrder={setIsModifyingOrder}
                dontAskDragConfirm={dontAskDragConfirm}
                setDontAskDragConfirm={setDontAskDragConfirm}
                dontAskDragConfirmRef={dontAskDragConfirmRef}
                cancelOrderModification={cancelOrderModification}
                executeOrderModification={executeOrderModification}
                selectedApiKeyId={selectedApiKeyId}
                activePosition={activePosition}
                openOrders={openOrders}
                symbol={symbol}
                candlestickSeriesRef={candlestickSeriesRef}
                wallLinesRef={wallLinesRef}
            />

            <MLPredictionRenderer 
                series={candlestickSeriesRef.current} 
                predictionResult={predictionResult} 
                currentCandleTime={lastCandleRef.current?.time as any}
                onSetMarker={(marker) => {
                    mlPredictionMarkersRef.current = marker ? [marker] : [];
                    safeSetMarkers();
                }}
            />
        </div>
    );
});
