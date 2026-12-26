import React, { Suspense, lazy, useEffect, useMemo, useState, useCallback } from 'react';
import { WickSrBotSyncAction } from '@/components/features/market/WickSRRenderer';
import { useLevel2MarketData } from '@/hooks/useLevel2MarketData';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { HeatmapSymbolSelector } from '@/components/features/market/HeatmapSymbolSelector';
import { TimeframeSelector } from '@/components/features/market/TimeframeSelector';
import { IndicatorSelector, IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { playTrendSignalSound } from '@/utils/adaptiveTrendPro';
import type { BotLiveStateSnapshot } from '@/services/botService';
import { OrderbookWall } from '@/utils/liquidityWallMagnet';
import { DeltaProfileBotSyncAction } from '@/components/features/market/AdvancedMetrics/DeltaProfileRenderer';
import type { DeltaFlipEvent } from '@/hooks/useDeltaProfile';
import { useSettings } from '@/context/SettingsContext';
import { sentinelService } from '@/services/sentinelService';
import { FootprintBotSyncAction } from '@/components/features/market/AdvancedMetrics/FootprintImbalanceRenderer';
import { TradeBubbleBotSyncAction } from '@/components/features/market/AdvancedMetrics/TradeBubbleChartRenderer';
import { SpoofingBotSyncAction } from '@/components/features/market/AdvancedMetrics/SpoofingDetectionRenderer';
import { AnchoredVwapBotSyncAction } from '@/components/features/market/AdvancedMetrics/AnchoredVWAPRenderer';
import { OibBotSyncAction } from '@/components/features/market/AdvancedMetrics/OIBOscillatorRenderer';
import { TpoBotSyncAction } from '@/components/features/market/AdvancedMetrics/TPOProfileRenderer';
import { DeltaDivBotSyncAction } from '@/components/features/market/AdvancedMetrics/DeltaDivergenceRenderer';
import { botService } from '@/services/botService';
import { FastPositionResponse } from '@/services/manualTradeService';
import { useWallHunterStatus } from '@/hooks/useWallHunterStatus';
import { toast } from 'react-hot-toast';
import { useBotStore } from '@/store/botStore';
import { useOpenOrders, OpenLimitOrder } from '@/hooks/useOpenOrders';
import { useActivePosition } from '@/hooks/useActivePosition';
import { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { useAdvancedMetrics } from '@/hooks/useAdvancedMetrics';
import { Activity, CandlestickChart, Eye, EyeOff, Layers, Maximize2, Minimize2, Zap, X } from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { OrderFlowChart } from './OrderFlowChart';
import { ChartConfig, formatDisplayPrice } from './orderFlowHelpers';

const WallHunterModal = lazy(() =>
    import('@/components/features/market/WallHunterModal').then(m => ({ default: m.WallHunterModal }))
);
const SmartStopBotModal = lazy(() => import('@/components/features/bots/SmartStopBotModal'));
const TradingViewWidget = lazy(() =>
    import('@/components/features/market/TradingViewWidget').then(m => ({ default: m.TradingViewWidget }))
);

export const OrderFlowChartPanel = React.memo<{
    config: ChartConfig;
    isMain: boolean;
    isActive?: boolean;
    chartLabel?: string;
    chartSlotIndex?: number;
    onSelectActive?: (id: string) => void;
    onPriceChange?: (id: string, price: number) => void;
    allChartsCount?: number;
    onUpdate: (id: string, updates: Partial<ChartConfig>) => void;
    onRemove: (id: string) => void;
    showFootprint: boolean;
    showCVD: boolean;
    showHeatmap: boolean;
    showVPVR: boolean;
    indicatorSettings: IndicatorSettings;
    onIndicatorSettingsChange: (id: string, settings: IndicatorSettings) => void;
    onResetIndicators?: (id: string) => void;
    advancedMetrics: any;
    onAdvancedMetricsChange?: (settings: Partial<AdvancedMetricsSettings>) => void;
    selectedApiKeyId: string | null;
    predictionResult: any;
    activeMLModelId: string | null;
    setExternalAIPrice: (price: number) => void;
    setExternalAIOpenTrigger: (trigger: number) => void;
    onManualTradeClick: (id: string, symbol: string, price: number) => void;
    setManualTradeTrigger: (trigger: number) => void;
    volumeThreshold: number;
    volumeMode: string;
    parentL2Data?: any;
    parentBotId?: number | null;
    parentBotStatus?: any;
    parentSymbol?: string;
    parentOpenOrders?: OpenLimitOrder[];
    parentPosition?: FastPositionResponse | null;
    showCrosshairAIPredict?: boolean;
    showLastPriceLine?: boolean;
    showBidAsk?: boolean;
    showMarkPrice?: boolean;
    showCrosshairDelta?: boolean;
    hidePriceScale?: boolean;
    onToggleHidePriceScale?: () => void;
    hidePanelBarOnPhone?: boolean;
    isTradingViewModeOverride?: boolean;
    onTradingViewModeChange?: (isTv: boolean) => void;
    externalFullscreenRequest?: number;
    renderFloatingTools?: React.ReactNode;
    onFullscreenChange?: (isFullscreen: boolean) => void;
    onWallsChange?: (chartId: string, walls: OrderbookWall[]) => void;
    onWallHunterOpenChange?: (chartId: string, isOpen: boolean) => void;
    externalCloseWallHunterTrigger?: number;
}>(({ 
    config, 
    isMain, 
    isActive = false,
    chartLabel,
    chartSlotIndex = 0,
    onSelectActive, 
    onPriceChange, 
    allChartsCount = 1, 
    onUpdate, 
    onRemove, 
    showFootprint, 
    showCVD, 
    showHeatmap,
    showVPVR, 
    indicatorSettings,
    onIndicatorSettingsChange,
    onResetIndicators,
    advancedMetrics, 
    onAdvancedMetricsChange,
    selectedApiKeyId, 
    predictionResult, 
    activeMLModelId, 
    setExternalAIPrice, 
    setExternalAIOpenTrigger, 
    onManualTradeClick, 
    setManualTradeTrigger, 
    volumeThreshold, 
    volumeMode, 
    parentL2Data,
    parentBotId,
    parentBotStatus,
    parentSymbol,
    parentOpenOrders,
    parentPosition,
    showCrosshairAIPredict = false,
    showLastPriceLine = true,
    showBidAsk = false,
    showMarkPrice = true,
    showCrosshairDelta = true,
    hidePriceScale = false,
    onToggleHidePriceScale,
    hidePanelBarOnPhone = false,
    isTradingViewModeOverride,
    onTradingViewModeChange,
    externalFullscreenRequest = 0,
    renderFloatingTools,
    onFullscreenChange,
    onWallsChange,
    onWallHunterOpenChange,
    externalCloseWallHunterTrigger = 0
}) => {
    const [isFullscreen, setIsFullscreen] = useState(false);

    const handleToggleFullscreen = useCallback((e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setIsFullscreen(prev => {
            const next = !prev;
            onFullscreenChange?.(next);
            return next;
        });
    }, [onFullscreenChange]);

    const prevFsReqRef = React.useRef<number>(externalFullscreenRequest);
    useEffect(() => {
        if (externalFullscreenRequest > 0 && externalFullscreenRequest !== prevFsReqRef.current) {
            prevFsReqRef.current = externalFullscreenRequest;
            handleToggleFullscreen();
        }
    }, [externalFullscreenRequest, handleToggleFullscreen]);

    useEffect(() => {
        if (!isFullscreen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsFullscreen(false);
                onFullscreenChange?.(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isFullscreen, onFullscreenChange]);
    const [internalTradingViewMode, setInternalTradingViewMode] = useState(false);
    const isTradingViewMode = isTradingViewModeOverride !== undefined ? isTradingViewModeOverride : internalTradingViewMode;
    const setIsTradingViewMode = useCallback((next: boolean) => {
        setInternalTradingViewMode(next);
        onTradingViewModeChange?.(next);
    }, [onTradingViewModeChange]);
    const [isWallHunterOpen, setIsWallHunterOpen] = useState(false);

    useEffect(() => {
        onWallHunterOpenChange?.(config.id, isWallHunterOpen);
    }, [config.id, isWallHunterOpen, onWallHunterOpenChange]);

    useEffect(() => {
        return () => {
            onWallHunterOpenChange?.(config.id, false);
        };
    }, [config.id, onWallHunterOpenChange]);

    const prevCloseWhTriggerRef = React.useRef<number>(externalCloseWallHunterTrigger);
    useEffect(() => {
        if (externalCloseWallHunterTrigger > 0 && externalCloseWallHunterTrigger !== prevCloseWhTriggerRef.current) {
            prevCloseWhTriggerRef.current = externalCloseWallHunterTrigger;
            setIsWallHunterOpen(false);
        }
    }, [externalCloseWallHunterTrigger]);
    const [panelSmartStop, setPanelSmartStop] = useState<{ botId: number; liveState: BotLiveStateSnapshot } | null>(null);
    const [isPanelSmartStopping, setIsPanelSmartStopping] = useState(false);
    const activeWallHunterId = useBotStore(state => state.activeWallHunterId);
    const setActiveWallHunterId = useBotStore(state => state.setActiveWallHunterId);
    const setBotForChart = useBotStore(state => state.setBotForChart);
    const removeBotForChart = useBotStore(state => state.removeBotForChart);
    const activeBotsByChartId = useBotStore(state => state.activeBotsByChartId);
    const setPendingUtBotSync = useBotStore(state => state.setPendingUtBotSync);
    const setPendingTrendFinderSync = useBotStore(state => state.setPendingTrendFinderSync);
    const setPendingAutoFiboSync = useBotStore(state => state.setPendingAutoFiboSync);
    const setPendingEmaSync = useBotStore(state => state.setPendingEmaSync);
    const setPendingSmcSync = useBotStore(state => state.setPendingSmcSync);
    const setPendingDeltaProfileSync = useBotStore(state => state.setPendingDeltaProfileSync);
    const setPendingFootprintSync = useBotStore(state => state.setPendingFootprintSync);
    const setPendingTradeBubbleSync = useBotStore(state => state.setPendingTradeBubbleSync);
    const setPendingSpoofingSync = useBotStore(state => state.setPendingSpoofingSync);
    const setPendingAnchoredVwapSync = useBotStore(state => state.setPendingAnchoredVwapSync);
    const setPendingOibSync = useBotStore(state => state.setPendingOibSync);
    const setPendingTpoSync = useBotStore(state => state.setPendingTpoSync);
    const setPendingDeltaDivSync = useBotStore(state => state.setPendingDeltaDivergenceSync);
    const setPendingWickSrSync = useBotStore(state => state.setPendingWickSrSync);
    const setPendingTradingZoneSync = useBotStore(state => state.setPendingTradingZoneSync);
    const { userProfile } = useSettings();
    const isProUser = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );
    const [visibleTimeRange, setVisibleTimeRange] = useState<{ from: number; to: number } | null>(null);
    useEffect(() => {
        setVisibleTimeRange(null);
    }, [config.symbol, config.exchange, config.interval]);
    const handleDeltaFlipAlert = useCallback((ev: DeltaFlipEvent) => {
        const dir = ev.newSign > 0 ? 'Bullish (+Δ)' : 'Bearish (-Δ)';
        playTrendSignalSound(ev.newSign > 0 ? 'buy' : 'sell', 'A+');
        toast.success(`🔄 Delta Flip (${dir}) at ${formatDisplayPrice(ev.price)} on ${ev.symbol}`);
    }, []);

    const panelDeviceProfile = useDeviceProfile();
    const chartBotId = activeBotsByChartId[config.id] || null;
    const usingParentBotStatus = Boolean(chartBotId && parentBotId && chartBotId === parentBotId && parentBotStatus !== undefined);
    const { statusData: ownBotStatus } = useWallHunterStatus(chartBotId, !usingParentBotStatus);
    const botStatus = usingParentBotStatus ? parentBotStatus : ownBotStatus;
    
    const isShared = isMain && !!parentL2Data;
    const fallbackL2 = useLevel2MarketData(isShared ? '' : config.symbol, isShared ? '' : config.exchange);
    const { bids, asks, walls, currentPrice, bestBid: liveBestBid, bestAsk: liveBestAsk, tradeEvent, heatmapLevels, heatmapBucketSize } = isShared ? parentL2Data : fallbackL2;
    const bestBid = useMemo(() => {
        if (panelDeviceProfile.isThermalGuardActive && !showBidAsk) return 0;
        if (liveBestBid && liveBestBid > 0) return liveBestBid;
        return bids && bids.length ? Math.max(...bids.map((b: any) => b.price)) : 0;
    }, [liveBestBid, bids, panelDeviceProfile.isThermalGuardActive, showBidAsk]);
    const bestAsk = useMemo(() => {
        if (panelDeviceProfile.isThermalGuardActive && !showBidAsk) return 0;
        if (liveBestAsk && liveBestAsk > 0) return liveBestAsk;
        return asks && asks.length ? Math.min(...asks.map((a: any) => a.price)) : 0;
    }, [liveBestAsk, asks, panelDeviceProfile.isThermalGuardActive, showBidAsk]);
    const advancedMetricsData = useAdvancedMetrics(config.symbol, config.exchange, config.interval, advancedMetrics, {
        visibleRange: visibleTimeRange,
        proUnlocked: isProUser,
        onDeltaFlipAlert: handleDeltaFlipAlert,
    });
    const handleSyncDeltaProfileToBot = useCallback((action: DeltaProfileBotSyncAction) => {
        if (!isProUser) {
            toast.error('Delta Profile Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingDeltaProfileSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            dpocPrice: action.dpocPrice,
            pocPrice: action.pocPrice,
            netDelta: action.netDelta,
            bias: action.bias,
            enableAbsorption: action.enableAbsorption,
            levelType: action.levelType,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`⚡ Synced ${action.levelType.toUpperCase()} (${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingDeltaProfileSync]);

    const handleSyncFootprintToBot = useCallback((action: FootprintBotSyncAction) => {
        if (!isProUser) {
            toast.error('Footprint Imbalance Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingFootprintSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            side: action.side,
            ratio: action.ratio,
            stackedCount: action.stackedCount,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`👣 Synced ${action.side.toUpperCase()} Imbalance (${action.ratio.toFixed(1)}x @ ${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingFootprintSync]);

    const handleSyncTradeBubbleToBot = useCallback((action: TradeBubbleBotSyncAction) => {
        if (!isProUser) {
            toast.error('Trade Bubbles Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingTradeBubbleSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            side: action.side,
            notionalUsd: action.notionalUsd,
            printCount: action.printCount,
            tier: action.tier,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`🫧 Synced ${action.side.toUpperCase()} Whale Block ($${Math.round(action.notionalUsd).toLocaleString()}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingTradeBubbleSync]);

    const handleSyncSpoofingToBot = useCallback((action: SpoofingBotSyncAction) => {
        if (!isProUser) {
            toast.error('Spoofing Anti-Trap Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingSpoofingSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            side: action.side,
            notionalUsd: action.notionalUsd,
            lifetimeSec: action.lifetimeSec,
            confidence: action.confidence,
            pattern: action.pattern,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        const guardSec = Math.min(30, Math.max(3, Number((action.lifetimeSec + 1.5).toFixed(1))));
        toast.success(`🚨 Synced Anti-Spoof Guard (${guardSec}s wall min @ ${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingSpoofingSync]);

    const handleSyncAnchoredVwapToBot = useCallback((action: AnchoredVwapBotSyncAction) => {
        if (!isProUser) {
            toast.error('Anchored VWAP Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingAnchoredVwapSync({
            symbol: config.symbol,
            timeframe: config.interval,
            anchor: action.anchor,
            multiplier: action.multiplier,
            vwapPrice: action.vwapPrice,
            zScore: action.zScore,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`⚓ Synced ${action.anchor} VWAP SD (${action.multiplier}σ @ ${formatDisplayPrice(action.vwapPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingAnchoredVwapSync]);

    const handlePickAnchoredVwapTime = useCallback((anchorTimeSec: number) => {
        onAdvancedMetricsChange?.({
            anchoredVwapAnchorMode: 'custom',
            anchoredVwapCustomTime: anchorTimeSec,
        });
    }, [onAdvancedMetricsChange]);

    const handleSyncOibToBot = useCallback((action: OibBotSyncAction) => {
        if (!isProUser) {
            toast.error('OIB Oscillator Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingOibSync({
            symbol: config.symbol,
            timeframe: config.interval,
            minOibThreshold: action.minOibThreshold,
            oibValue: action.oibValue,
            bidDominance: action.bidDominance,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`🌊 Synced OIB Dominance (${Math.round(action.minOibThreshold * 100)}%) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingOibSync]);

    const handleSyncTpoToBot = useCallback((action: TpoBotSyncAction) => {
        if (!isProUser) {
            toast.error('TPO Market Profile Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingTpoSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            pocPrice: action.pocPrice,
            vahPrice: action.vahPrice,
            valPrice: action.valPrice,
            shape: action.shape,
            vaMigration: action.vaMigration,
            levelType: action.levelType,
            bias: action.bias,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`⏳ Synced TPO ${action.levelType.toUpperCase()} (${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingTpoSync]);

    const handleSyncDeltaDivToBot = useCallback((action: DeltaDivBotSyncAction) => {
        if (!isProUser) {
            toast.error('Delta Divergence Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingDeltaDivSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: action.targetPrice,
            bias: action.bias,
            kind: action.kind,
            strength: action.strength,
            pivotLen: action.pivotLen,
            currentCvd: action.currentCvd,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`⚠️ Synced ${action.kind.replace('_', ' ').toUpperCase()} (${action.strength}% @ ${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingDeltaDivSync]);

    const handleSyncWickSrToBot = useCallback((action: WickSrBotSyncAction) => {
        if (!isProUser) {
            toast.error('Smart S&R Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        setPendingWickSrSync({
            symbol: config.symbol,
            timeframe: action.timeframe || config.interval,
            targetPrice: action.targetPrice,
            bias: action.bias,
            levelType: action.levelType,
            polarityFlipped: action.polarityFlipped,
            lookback: action.lookback,
            minTouches: action.minTouches,
            atrPeriod: action.atrPeriod,
            atrMultiplier: action.atrMultiplier,
            confluenceScore: action.confluenceScore,
            enableOibConfluence: action.enableOibConfluence,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`🔥 Synced Smart ${action.levelType.toUpperCase()} (${action.timeframe} @ ${formatDisplayPrice(action.targetPrice)}) to WallHunter`);
    }, [isProUser, config.symbol, config.interval, setPendingWickSrSync]);

    const handleCreateDeltaPriceAlert = useCallback(async (price: number, levelLabel: string) => {
        try {
            const rawSym = config.symbol.split(':')[0].replace('/', '').toUpperCase();
            const isFutures = config.symbol.includes(':');
            const triggerType = currentPrice > 0 && price < currentPrice ? 'price_below' : 'price_above';
            await sentinelService.createAlert({
                symbol: rawSym,
                market: isFutures ? 'futures' : 'spot',
                exchange: config.exchange.toLowerCase(),
                trigger_type: triggerType,
                params: { threshold: price },
                frequency: 'once',
                cooldown_minutes: 15,
                channels: ['in_app'],
                note:
                    levelLabel.toLowerCase().includes('trading zone')
                        ? `${levelLabel} (${config.interval})`
                        : levelLabel.toLowerCase().includes('imbalance') ||
                          levelLabel.toLowerCase().includes('stacked') ||
                          levelLabel.toLowerCase().includes('whale') ||
                          levelLabel.toLowerCase().includes('spoof') ||
                          levelLabel.toLowerCase().includes('layering') ||
                          levelLabel.toLowerCase().includes('vwap') ||
                          levelLabel.toLowerCase().includes('tpo') ||
                          levelLabel.toLowerCase().includes('div') ||
                          levelLabel.toLowerCase().includes('bull') ||
                          levelLabel.toLowerCase().includes('bear')
                            ? `OrderFlow ${levelLabel} (${config.interval})`
                            : `Delta Profile ${levelLabel} (${config.interval})`,
            });
            toast.success(`🔔 Sentinel Alert armed at ${formatDisplayPrice(price)} (${levelLabel})`);
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Sign in or upgrade plan to arm Sentinel alerts');
        }
    }, [config.symbol, config.exchange, config.interval, currentPrice]);
    const usingParentOpenOrders = Boolean(parentOpenOrders && parentSymbol && config.symbol === parentSymbol);
    const ownOpenOrders = useOpenOrders(selectedApiKeyId, config.symbol, panelDeviceProfile.timings.openOrdersPollMs, !usingParentOpenOrders);
    const openOrders = usingParentOpenOrders ? parentOpenOrders! : ownOpenOrders;
    const usingParentPosition = Boolean(parentPosition !== undefined && parentSymbol && config.symbol === parentSymbol);
    const ownActivePosition = useActivePosition(selectedApiKeyId, config.symbol, panelDeviceProfile.timings.openOrdersPollMs, !usingParentPosition);
    const activePosition = usingParentPosition ? (parentPosition ?? null) : ownActivePosition;

    // Report live currentPrice back up to parent ONLY for secondary split charts (!isMain)
    // so main chart ticks never trigger a duplicate setChartPrices re-render in parent.
    useEffect(() => {
        if (!isMain && currentPrice && currentPrice > 0 && onPriceChange) {
            onPriceChange(config.id, currentPrice);
        }
    }, [isMain, config.id, currentPrice, onPriceChange]);

    const filteredWalls = useMemo(() => {
        if (volumeThreshold <= 0) return walls;
        const newWalls: { price: number; type: 'buy' | 'sell'; size: number }[] = [];
        asks.forEach(ask => {
            const comparisonValue = volumeMode === 'quote' ? ask.size * ask.price : ask.size;
            if (comparisonValue >= volumeThreshold) {
                newWalls.push({ price: ask.price, type: 'sell', size: ask.size });
            }
        });
        bids.forEach(bid => {
            const comparisonValue = volumeMode === 'quote' ? bid.size * bid.price : bid.size;
            if (comparisonValue >= volumeThreshold) {
                newWalls.push({ price: bid.price, type: 'buy', size: bid.size });
            }
        });
        return newWalls;
    }, [walls, bids, asks, volumeThreshold, volumeMode]);

    useEffect(() => {
        onWallsChange?.(config.id, filteredWalls);
    }, [config.id, filteredWalls, onWallsChange]);

    const handlePanelIndicatorChange = useCallback((nextSettings: IndicatorSettings) => {
        onIndicatorSettingsChange(config.id, nextSettings);
    }, [onIndicatorSettingsChange, config.id]);

    const handlePanelResetIndicators = useCallback(() => {
        onResetIndicators?.(config.id);
    }, [onResetIndicators, config.id]);

    const handleAIPredictClick = useCallback((price: number) => {
        setExternalAIPrice(price);
        setExternalAIOpenTrigger(Date.now());
    }, [setExternalAIPrice, setExternalAIOpenTrigger]);

    const handleChartBackgroundClick = useCallback((price: number) => {
        onManualTradeClick(config.id, config.symbol, price);
        setManualTradeTrigger(Date.now());
    }, [onManualTradeClick, config.id, config.symbol, setManualTradeTrigger]);

    const handleToggleTradingZoneAlerts = useCallback(() => {
        handlePanelIndicatorChange({
            ...indicatorSettings,
            tradingZoneEnableAlerts: indicatorSettings.tradingZoneEnableAlerts === false,
        });
    }, [handlePanelIndicatorChange, indicatorSettings]);

    const handleSyncTradingZoneToBot = useCallback((payload: {
        targetPrice: number;
        bias: 'long' | 'short' | 'auto';
        levelType: 'resistance' | 'support';
        confluenceScore: number;
        stateLabel: string;
    }) => {
        if (!isProUser) {
            toast.error('Trading Zone Bot Sync requires a Pro or Enterprise plan.');
            return;
        }
        const isFutures = config.symbol.includes(':');
        const effectiveBias: 'long' | 'short' | 'auto' = isFutures ? payload.bias : 'long';
        const calibratedMinConf = Math.max(55, Math.min(75, Math.round((payload.confluenceScore || 72) * 0.85)));
        setPendingTradingZoneSync({
            symbol: config.symbol,
            timeframe: config.interval,
            targetPrice: payload.targetPrice,
            bias: effectiveBias,
            lookback: indicatorSettings.tradingZoneLookback ?? 80,
            sensitivity: indicatorSettings.tradingZoneSensitivity || 'balanced',
            atrMultiplier: indicatorSettings.tradingZoneAtrMult ?? 0.45,
            minConfidence: calibratedMinConf,
            enableFakeout: indicatorSettings.tradingZoneShowFakeouts !== false,
            timestamp: Date.now(),
        });
        setIsWallHunterOpen(true);
        toast.success(`🎯 Synced Auto Trading Zone (${payload.stateLabel} · ${effectiveBias.toUpperCase()} · ${config.interval}) to WallHunter`);
    }, [
        isProUser,
        config.symbol,
        config.interval,
        indicatorSettings.tradingZoneLookback,
        indicatorSettings.tradingZoneSensitivity,
        indicatorSettings.tradingZoneAtrMult,
        indicatorSettings.tradingZoneShowFakeouts,
        setPendingTradingZoneSync,
    ]);

    const panelContent = (
        <div 
            className={isFullscreen 
                ? 'fixed inset-0 z-[99999] flex flex-col bg-white dark:bg-[#050810] p-2 md:p-3 overflow-hidden w-screen h-[var(--app-height,100dvh)] max-h-[var(--app-height,100dvh)]' 
                : `h-full w-full bg-white dark:bg-[#090D16] ${panelDeviceProfile.isPhoneMobileUI ? 'rounded-none border-0 shadow-none min-h-0' : 'rounded-xl border shadow-sm dark:shadow-[0_8px_28px_rgba(0,0,0,0.45)] min-h-[240px]'} ${panelDeviceProfile.isThermalGuardActive ? '' : 'transition-colors duration-150'} overflow-hidden flex flex-col ${
                    isActive && allChartsCount > 1 
                        ? 'border-slate-400/70 dark:border-white/25 ring-1 ring-slate-400/50 dark:ring-white/25' 
                        : 'border-slate-200 dark:border-white/[0.08]'
                }`
            }
        >
            {(!hidePanelBarOnPhone || !panelDeviceProfile.isPhoneMobileUI || isFullscreen || allChartsCount > 1) && (
            <div className={`cosmo-heatmap-panel-bar ${panelDeviceProfile.isPhoneMobileUI ? 'px-1.5 py-[2px] gap-1 min-h-[28px]' : 'px-2.5 py-1 gap-2 min-h-[34px]'} border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] flex flex-nowrap justify-between items-center`}>
                <div className="flex flex-nowrap overflow-x-auto hide-scrollbar gap-1.5 items-center min-w-0 flex-1">
                    {allChartsCount > 1 && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSelectActive?.(config.id);
                            }}
                            className={`px-2 py-[3px] text-[10px] font-mono tabular-nums font-semibold uppercase tracking-wide rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                                isActive 
                                    ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 border border-transparent' 
                                    : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-white/[0.08]'
                            }`}
                            title={isActive ? 'Active Trading Chart' : 'Click to select as Active Trading Chart'}
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white dark:bg-slate-950' : 'bg-slate-400 dark:bg-slate-500'}`} />
                            <span>{chartLabel || (isMain ? 'Main' : 'Select')}</span>
                        </button>
                    )}
                    {!isMain && (
                        <>
                            <HeatmapSymbolSelector compact symbol={config.symbol} exchange={config.exchange} onSymbolChange={(s) => onUpdate(config.id, { symbol: s })} onExchangeChange={(e) => onUpdate(config.id, { exchange: e })} />
                            <TimeframeSelector compact interval={config.interval} onIntervalChange={(i) => onUpdate(config.id, { interval: i })} />
                        </>
                    )}

                    {(!isMain || allChartsCount > 1 || isFullscreen) && (
                        <IndicatorSelector
                            compact
                            usePortal
                            chartLabel={chartLabel || (isMain ? 'Main' : 'Chart')}
                            settings={indicatorSettings}
                            onSettingsChange={handlePanelIndicatorChange}
                            onResetAll={onResetIndicators ? handlePanelResetIndicators : undefined}
                        />
                    )}
                    
                    <div className="flex items-center shrink-0 bg-slate-200/70 dark:bg-[#090D16] p-[2px] rounded-lg border border-slate-200 dark:border-white/[0.08]">
                        <button 
                            type="button"
                            onClick={() => setIsTradingViewMode(false)} 
                            className={`${panelDeviceProfile.isPhoneMobileUI ? 'px-1.5 py-[2px] text-[9.5px]' : 'px-2 py-[3px] text-[10px]'} font-mono font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${!isTradingViewMode ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`}
                        >
                            <Activity className="w-3 h-3 shrink-0" />
                            <span>L2 OrderFlow</span>
                        </button>
                        <button 
                            type="button"
                            onClick={() => setIsTradingViewMode(true)} 
                            className={`${panelDeviceProfile.isPhoneMobileUI ? 'px-1.5 py-[2px] text-[9.5px]' : 'px-2 py-[3px] text-[10px]'} font-mono font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${isTradingViewMode ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'}`}
                        >
                            <CandlestickChart className="w-3 h-3 shrink-0" />
                            <span>TradingView</span>
                        </button>
                    </div>

                    <span className="hidden sm:inline-flex items-center justify-center gap-1.5 px-2 py-[3px] min-w-[104px] rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-mono tabular-nums font-semibold shrink-0 whitespace-nowrap">
                        <Layers className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{filteredWalls.length} Whale {filteredWalls.length === 1 ? 'Wall' : 'Walls'}</span>
                    </span>
                    
                    {chartBotId ? (
                        <>
                        <button 
                            type="button"
                            onClick={async () => {
                                try {
                                    const liveState = await botService.getBotLiveState(chartBotId);
                                    if (liveState?.has_open_position) {
                                        setPanelSmartStop({ botId: chartBotId, liveState });
                                        return;
                                    }
                                } catch {
                                    // Fall through to fast stop if live-state check fails
                                }
                                try {
                                    await botService.controlBot(chartBotId, 'stop');
                                    removeBotForChart(config.id);
                                    if (activeWallHunterId === chartBotId) {
                                        setActiveWallHunterId(null);
                                    }
                                } catch (err) {
                                    console.error("Failed to stop bot from chart panel", err);
                                }
                            }}
                            className="shrink-0 whitespace-nowrap px-2 py-[3px] text-[10px] font-mono tabular-nums font-semibold rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white border border-rose-500/25 flex items-center gap-1 transition-colors cursor-pointer"
                            title="Stop WallHunter Bot"
                        >
                            <X className="w-3 h-3 shrink-0" />
                            <span>Stop Bot #{chartBotId}</span>
                        </button>
                        {panelSmartStop && (<Suspense fallback={null}>
                        <SmartStopBotModal
                            isOpen={Boolean(panelSmartStop)}
                            botName={`WallHunter Bot #${panelSmartStop?.botId ?? ''}`}
                            symbol={panelSmartStop?.liveState.symbol || config.symbol}
                            isPaperTrading={panelSmartStop?.liveState.is_paper_trading}
                            tradingMode={panelSmartStop?.liveState.trading_mode}
                            position={panelSmartStop?.liveState.position}
                            isSubmitting={isPanelSmartStopping}
                            onClose={() => !isPanelSmartStopping && setPanelSmartStop(null)}
                            onConfirmKeepPosition={async () => {
                                if (!panelSmartStop) return;
                                setIsPanelSmartStopping(true);
                                try {
                                    await botService.controlBot(panelSmartStop.botId, 'stop', {
                                        liquidatePositions: false,
                                        cancelExchangeOrders: false,
                                    });
                                    removeBotForChart(config.id);
                                    if (activeWallHunterId === panelSmartStop.botId) {
                                        setActiveWallHunterId(null);
                                    }
                                    setPanelSmartStop(null);
                                } catch (err) {
                                    console.error("Failed to stop bot from chart panel (keep position)", err);
                                } finally {
                                    setIsPanelSmartStopping(false);
                                }
                            }}
                            onConfirmClosePosition={async () => {
                                if (!panelSmartStop) return;
                                setIsPanelSmartStopping(true);
                                try {
                                    await botService.controlBot(panelSmartStop.botId, 'stop', {
                                        liquidatePositions: true,
                                        cancelExchangeOrders: true,
                                    });
                                    removeBotForChart(config.id);
                                    if (activeWallHunterId === panelSmartStop.botId) {
                                        setActiveWallHunterId(null);
                                    }
                                    setPanelSmartStop(null);
                                } catch (err) {
                                    console.error("Failed to stop bot from chart panel (close position)", err);
                                } finally {
                                    setIsPanelSmartStopping(false);
                                }
                            }}
                        />
                        </Suspense>)}
                        </>
                    ) : (
                        <div className="flex gap-1 shrink-0">
                            <button 
                                type="button"
                                onClick={() => setIsWallHunterOpen(true)}
                                className={`shrink-0 whitespace-nowrap ${panelDeviceProfile.isPhoneMobileUI ? 'px-1.5 py-[2px] text-[9.5px]' : 'px-2 py-[3px] text-[10px]'} font-mono font-semibold rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-slate-950 border border-amber-500/30 flex items-center gap-1 transition-colors cursor-pointer`}
                                title="Deploy L2 WallHunter Bot for this pair"
                            >
                                <Zap className="w-3 h-3 shrink-0" />
                                <span>Deploy WallBot</span>
                            </button>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    {panelDeviceProfile.isPhoneMobileUI && isFullscreen && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onManualTradeClick(config.id, config.symbol, currentPrice || 0);
                                setManualTradeTrigger(Date.now());
                            }}
                            className="px-2 py-[3px] rounded-md text-[10px] font-mono font-bold bg-emerald-600 text-white border border-emerald-500/40 flex items-center gap-1 cursor-pointer active:scale-95"
                            title="Open Manual Trade"
                        >
                            <Zap className="w-3 h-3 shrink-0" />
                            <span>Trade</span>
                        </button>
                    )}
                    {panelDeviceProfile.isPhoneMobileUI && onToggleHidePriceScale && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onToggleHidePriceScale();
                            }}
                            className={`px-2 py-[3px] rounded-md text-[10px] font-mono font-semibold transition-colors flex items-center gap-1 cursor-pointer border ${
                                hidePriceScale
                                    ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/35'
                                    : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08]'
                            }`}
                            title={hidePriceScale ? 'Show Price Axis Column' : 'Hide Price Axis Column'}
                        >
                            {hidePriceScale ? <Eye className="w-3 h-3 shrink-0" /> : <EyeOff className="w-3 h-3 shrink-0" />}
                            <span>{hidePriceScale ? 'Show $' : 'Hide $'}</span>
                        </button>
                    )}
                    <button 
                        type="button"
                        onClick={handleToggleFullscreen}
                        className={`px-2 py-[3px] rounded-md text-[10px] font-mono font-semibold transition-colors flex items-center gap-1 cursor-pointer border ${isFullscreen ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950 border-transparent' : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-white/[0.08]'}`}
                        title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Chart"}
                    >
                        {isFullscreen ? (
                            <>
                                <Minimize2 className="w-3 h-3 shrink-0" />
                                <span className="hidden sm:inline">Exit</span>
                            </>
                        ) : (
                            <>
                                <Maximize2 className="w-3 h-3 shrink-0" />
                                <span className="hidden sm:inline">Expand</span>
                            </>
                        )}
                    </button>
                    {!isMain && (
                        <button type="button" onClick={() => onRemove(config.id)} className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer" title="Close Split Chart">
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            </div>
            )}
            <div className="flex-1 relative min-h-0 bg-white dark:bg-[#000000]">
                {isTradingViewMode ? (
                    <Suspense fallback={<div className="w-full h-full flex items-center justify-center text-xs font-mono text-slate-400">Loading TradingView...</div>}><TradingViewWidget symbol={config.symbol} interval={config.interval} exchange={config.exchange} /></Suspense>
                ) : (
                    <OrderFlowChart 
                        chartId={config.id}
                        exchange={config.exchange} symbol={config.symbol} interval={config.interval} walls={filteredWalls} bids={bids} asks={asks} heatmapLevels={heatmapLevels} heatmapBucketSize={heatmapBucketSize} currentPrice={currentPrice} showFootprint={showFootprint} showCVD={showCVD} showHeatmap={showHeatmap} showVPVR={showVPVR} indicatorSettings={indicatorSettings} tradeEvent={tradeEvent} botStatus={botStatus} openOrders={openOrders} activePosition={activePosition} advancedMetrics={advancedMetrics} advancedMetricsData={advancedMetricsData} selectedApiKeyId={selectedApiKeyId} predictionResult={predictionResult} activeMLModelId={activeMLModelId} showCrosshairAIPredict={showCrosshairAIPredict} bestBid={bestBid} bestAsk={bestAsk} showLastPriceLine={showLastPriceLine} showBidAsk={showBidAsk} showMarkPrice={showMarkPrice} showCrosshairDelta={showCrosshairDelta} hidePriceScale={hidePriceScale} onToggleHidePriceScale={onToggleHidePriceScale}
                        isActiveChart={isActive || allChartsCount === 1}
                        totalChartsCount={allChartsCount}
                        chartSlotIndex={chartSlotIndex}
                        isProUser={isProUser}
                        onVisibleTimeRangeChange={setVisibleTimeRange}
                        onSyncDeltaProfileToBot={handleSyncDeltaProfileToBot}
                        onSyncFootprintToBot={handleSyncFootprintToBot}
                        onSyncTradeBubbleToBot={handleSyncTradeBubbleToBot}
                        onSyncSpoofingToBot={handleSyncSpoofingToBot}
                        onSyncAnchoredVwapToBot={handleSyncAnchoredVwapToBot}
                        onSyncOibToBot={handleSyncOibToBot}
                        onSyncTpoToBot={handleSyncTpoToBot}
                        onSyncDeltaDivToBot={handleSyncDeltaDivToBot}
                        onSyncWickSrToBot={handleSyncWickSrToBot}
                        onPickAnchoredVwapTime={handlePickAnchoredVwapTime}
                        onCreateDeltaPriceAlert={handleCreateDeltaPriceAlert}
                        onToggleDeltaFlipWatch={advancedMetricsData.armDeltaFlipAlert}
                        onAIPredictClick={handleAIPredictClick}
                        onChartBackgroundClick={handleChartBackgroundClick}
                        onToggleUTBotAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, utBotEnableAlerts: !indicatorSettings.utBotEnableAlerts })}
                        onSyncUTBotToBot={() => {
                            setPendingUtBotSync({
                                symbol: config.symbol,
                                timeframe: config.interval,
                                sensitivity: indicatorSettings.utBotSensitivity,
                                atrPeriod: indicatorSettings.utBotAtrPeriod,
                                useHeikinAshi: indicatorSettings.utBotUseHeikinAshi,
                                candleClose: indicatorSettings.utBotCandleClose,
                                retestSnipe: indicatorSettings.utBotRetestSniper,
                                timestamp: Date.now(),
                            });
                            setIsWallHunterOpen(true);
                            toast.success(`Synced UT Bot (${indicatorSettings.utBotSensitivity}, ATR ${indicatorSettings.utBotAtrPeriod}) to WallHunter`);
                        }}
                        onToggleTrendFinderAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, trendFinderEnableAlerts: !indicatorSettings.trendFinderEnableAlerts })}
                        onToggleTradingZoneAlerts={handleToggleTradingZoneAlerts}
                        onSyncTradingZoneToBot={handleSyncTradingZoneToBot}
                        onSyncTrendFinderToBot={(detectedPeriod) => {
                            const mode = indicatorSettings.trendFinderMode || 'auto';
                            const syncLookback = mode === 'fixed'
                                ? indicatorSettings.trendFinderLookback
                                : (detectedPeriod || indicatorSettings.trendFinderLookback);
                            setPendingTrendFinderSync({
                                symbol: config.symbol,
                                timeframe: config.interval,
                                mode,
                                lookback: syncLookback,
                                dev: indicatorSettings.trendFinderDev,
                                threshold: indicatorSettings.trendFinderThreshold,
                                enableVolumeFilter: indicatorSettings.enableTrendFinderVolumeFilter,
                                volumeMultiplier: indicatorSettings.trendFinderVolumeMultiplier,
                                timestamp: Date.now(),
                            });
                            setIsWallHunterOpen(true);
                            toast.success(`Synced Adaptive Trend (${mode.toUpperCase()} ${syncLookback}p, ${indicatorSettings.trendFinderThreshold}) to WallHunter`);
                        }}
                        onToggleAutoFiboAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, autoFiboEnableAlerts: !indicatorSettings.autoFiboEnableAlerts })}
                        onSyncAutoFiboToBot={(targetLevel) => {
                            const fibTf = indicatorSettings.autoFiboTimeframe && indicatorSettings.autoFiboTimeframe !== 'chart'
                                ? indicatorSettings.autoFiboTimeframe
                                : config.interval;
                            setPendingAutoFiboSync({
                                symbol: config.symbol,
                                timeframe: fibTf,
                                lookback: indicatorSettings.autoFiboLookback,
                                targetLevel,
                                timestamp: Date.now(),
                            });
                            setIsWallHunterOpen(true);
                            toast.success(`📐 Synced Auto-Fibo (${fibTf}, LB ${indicatorSettings.autoFiboLookback}, ${targetLevel}x TP) to WallHunter`);
                        }}
                        onToggleEmaAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, emaEnableAlerts: !indicatorSettings.emaEnableAlerts })}
                        onToggleIchimokuAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, ichimokuEnableAlerts: !indicatorSettings.ichimokuEnableAlerts })}
                        onSyncEmaToBot={() => {
                            const mode = indicatorSettings.emaMode || 'mtf';
                            const ribbonPeriods = indicatorSettings.emaRibbonPeriods || [9, 21, 50, 200];
                            setPendingEmaSync({
                                symbol: config.symbol,
                                timeframe: config.interval,
                                mode,
                                period: indicatorSettings.emaPeriod,
                                ribbonPeriods,
                                timestamp: Date.now(),
                            });
                            setIsWallHunterOpen(true);
                            toast.success(`📈 Synced ${indicatorSettings.emaType || 'EMA'} (${mode === 'ribbon' ? ribbonPeriods.slice(0, 3).join('/') : `${indicatorSettings.emaPeriod}p`}) to WallHunter`);
                        }}
                        onToggleSmcAlerts={() => handlePanelIndicatorChange({ ...indicatorSettings, smcEnableAlerts: !indicatorSettings.smcEnableAlerts })}
                        onSyncSmcToBot={(ctx) => {
                            const smcTf = indicatorSettings.smcShowMtfPoi && indicatorSettings.smcMtfTimeframe && indicatorSettings.smcMtfTimeframe !== 'auto'
                                ? indicatorSettings.smcMtfTimeframe
                                : config.interval;
                            const swingBias = ctx?.swingBias || 'neutral';
                            const internalBias = ctx?.internalBias || 'neutral';
                            setPendingSmcSync({
                                symbol: config.symbol,
                                timeframe: smcTf,
                                swingBias,
                                internalBias,
                                swingLength: indicatorSettings.smcSwingLength,
                                enableSweepAbsorption: Boolean(indicatorSettings.smcSweepDetection || indicatorSettings.smcCVDTrap),
                                timestamp: Date.now(),
                            });
                            setIsWallHunterOpen(true);
                            toast.success(`🏛️ Synced SMC (${swingBias.toUpperCase()} · Swg ${indicatorSettings.smcSwingLength}) to WallHunter`);
                        }}
                    />
                )}
            </div>

            {isWallHunterOpen && (
                <Suspense fallback={null}>
                <WallHunterModal
                    isOpen={isWallHunterOpen}
                    onClose={() => setIsWallHunterOpen(false)}
                    symbol={config.symbol}
                    exchange={config.exchange}
                    bids={bids}
                    asks={asks}
                    onDeploySuccess={(botId) => {
                        setActiveWallHunterId(Number(botId));
                        setBotForChart(config.id, Number(botId));
                        setIsWallHunterOpen(false);
                    }}
                />
                </Suspense>
            )}
            {isFullscreen && renderFloatingTools}
        </div>
    );

    // Keep panel mounted in-tree (CSS fixed inset-0 handles Fullscreen cleanly without destroying canvas & WS state!)
    return panelContent;
});
