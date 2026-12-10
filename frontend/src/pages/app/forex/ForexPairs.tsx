import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CalendarOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  KeyRound,
  Layers,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  ZoomIn,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { TradingViewWidget } from '@/components/features/market/TradingViewWidget';
import { ForexBrokerModal } from '@/components/features/forex/ForexBrokerModal';
import { ForexSymbolSelector } from '@/components/features/forex/ForexSymbolSelector';
import { ForexTimeframeSelector } from '@/components/features/forex/ForexTimeframeSelector';
import { ForexIndicatorsDropdown } from '@/components/features/forex/ForexIndicatorsDropdown';
import { ForexChartCanvas, ForexChartStyle } from '@/components/features/forex/ForexChartCanvas';
import { ForexFootprintDisplayMode } from '@/components/features/forex/ForexFootprintPrimitive';
import { ForexQuantFootprintBar } from '@/components/features/forex/ForexQuantFootprintBar';
import {
  ForexCurrencyStrengthBar,
  ForexExecutionOverlayBar,
  ForexExecutionReplayBar,
  ForexHawkesBar,
  ForexLiquidityHeatmapBar,
  ForexRegimeBar,
  ForexSessionVwapBar,
  ForexToxicityBar,
} from '@/components/features/forex/quant';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexManualTradeModal } from '@/components/features/forex/ForexManualTradeModal';
import { ForexDeployBotModal } from '@/components/features/forex/ForexDeployBotModal';
import { ForexFloatingTools } from '@/components/features/forex/ForexFloatingTools';
import { ForexPositionsPanel } from '@/components/features/forex/ForexPositionsPanel';
import { ForexWatchlistPanel } from '@/components/features/forex/ForexWatchlistPanel';
import {
  ForexAccountSnapshot,
  ForexBotRecord,
  ForexBrokerAccount,
  ForexCandleItem,
  ForexCrossPairSmtResponse,
  ForexExecutionAnalyticsResponse,
  ForexExecutionOverlayResponse,
  ForexFootprintResponse,
  ForexFootprintSummary,
  ForexHawkesIcebergResponse,
  ForexHawkesSensitivity,
  ForexHawkesSummary,
  ForexHeatmapIntensity,
  ForexLiquidityHeatmapResponse,
  ForexLiveTick,
  ForexPendingOrderItem,
  ForexPositionItem,
  ForexRegimeConeResponse,
  ForexSessionVwapResponse,
  ForexToxicitySummary,
  ForexToxicityVpinResponse,
  ForexTradeRecord,
  ForexVwapAnchorMode,
  HmrPeriodItem,
  forexService,
} from '@/services/forexService';

const CORE_WATCHLIST_PAIRS = [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD',
  'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD',
  'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'BTC/USD',
];

const TV_EXCHANGE_MAP: Record<string, string> = {
  oanda: 'OANDA',
  exness: 'FX_IDC',
};

const CHART_STYLE_OPTIONS: [ForexChartStyle, string][] = [
  ['candles', 'Candles'],
  ['footprint', 'Footprint'],
  ['heikin_ashi', 'Heikin Ashi'],
  ['bars', 'Bars'],
  ['line', 'Line'],
];

const ForexPairs: React.FC = () => {
  const { theme } = useTheme();
  const { isThermalGuardActive } = useDeviceProfile();
  const [broker, setBroker] = useState<string>('exness');
  const [symbol, setSymbol] = useState<string>('EUR/USD');
  const [timeframe, setTimeframe] = useState<string>('15m');
  const [chartStyle, setChartStyle] = useState<ForexChartStyle>('candles');
  const [isTradingViewMode, setIsTradingViewMode] = useState<boolean>(false);
  const [showWatchlist, setShowWatchlist] = useState<boolean>(false);
  const [showChartOptions, setShowChartOptions] = useState<boolean>(true);
  const [showPositions, setShowPositions] = useState<boolean>(true);
  const [isChartFullscreen, setIsChartFullscreen] = useState<boolean>(false);

  // Chart Overlays & Indicators
  const [showVolume, setShowVolume] = useState<boolean>(true);
  const [showEma, setShowEma] = useState<boolean>(true);
  const [showBidAskLines, setShowBidAskLines] = useState<boolean>(true);
  const [showSessions, setShowSessions] = useState<boolean>(true);
  const [showOffDayGaps, setShowOffDayGaps] = useState<boolean>(true);

  // Quantitative Tick-Footprint State (ATAS / Quantower L1 Standard)
  const [showFootprint, setShowFootprint] = useState<boolean>(false);
  const [footprintData, setFootprintData] = useState<ForexFootprintResponse | null>(null);
  const [liveFootprintSummary, setLiveFootprintSummary] = useState<ForexFootprintSummary | null>(null);
  const [loadingFootprint, setLoadingFootprint] = useState<boolean>(false);
  const [footprintDisplayMode, setFootprintDisplayMode] = useState<ForexFootprintDisplayMode>('bid_ask');
  const [footprintStepMult, setFootprintStepMult] = useState<number>(1);
  const [footprintImbRatio, setFootprintImbRatio] = useState<number>(3);
  const [showFpSessionProfile, setShowFpSessionProfile] = useState<boolean>(true);
  const [showFpStackedZones, setShowFpStackedZones] = useState<boolean>(true);
  const [showFpNakedPocs, setShowFpNakedPocs] = useState<boolean>(true);
  const [showFpDivergence, setShowFpDivergence] = useState<boolean>(true);
  const [showFpAbsorption, setShowFpAbsorption] = useState<boolean>(true);
  const [showFpInspector, setShowFpInspector] = useState<boolean>(true);
  const [showFpDeltaStrip, setShowFpDeltaStrip] = useState<boolean>(true);
  const [zoomClusterSignal, setZoomClusterSignal] = useState<number>(0);

  // Modular Quant: Institutional Multi-Session VWAP, IB & Liquidity Sweep State
  const [showSessionVwap, setShowSessionVwap] = useState<boolean>(false);
  const [sessionVwapData, setSessionVwapData] = useState<ForexSessionVwapResponse | null>(null);
  const [loadingSessionVwap, setLoadingSessionVwap] = useState<boolean>(false);
  const [sessionVwapAnchor, setSessionVwapAnchor] = useState<ForexVwapAnchorMode>('session');
  const [showSvBands, setShowSvBands] = useState<boolean>(true);
  const [showSvSessionBoxes, setShowSvSessionBoxes] = useState<boolean>(true);
  const [showSvIbBoxes, setShowSvIbBoxes] = useState<boolean>(true);
  const [showSvLiqRails, setShowSvLiqRails] = useState<boolean>(true);

  // Modular Quant: Exness HMR, Macro News Shock & Rollover/Swap Guard State (Module #2)
  const [showExecutionOverlay, setShowExecutionOverlay] = useState<boolean>(false);
  const [executionOverlayData, setExecutionOverlayData] = useState<ForexExecutionOverlayResponse | null>(null);
  const [loadingExecutionOverlay, setLoadingExecutionOverlay] = useState<boolean>(false);
  const [showExecHmrZones, setShowExecHmrZones] = useState<boolean>(true);
  const [showExecNewsMarkers, setShowExecNewsMarkers] = useState<boolean>(true);
  const [showExecRolloverZones, setShowExecRolloverZones] = useState<boolean>(true);

  // Modular Quant: Volatility Regime, Yang-Zhang Expected Move Cone & ADR State (Module #3)
  const [showRegimeCone, setShowRegimeCone] = useState<boolean>(false);
  const [regimeConeData, setRegimeConeData] = useState<ForexRegimeConeResponse | null>(null);
  const [loadingRegimeCone, setLoadingRegimeCone] = useState<boolean>(false);
  const [regimeHorizonBars, setRegimeHorizonBars] = useState<number>(16);
  const [showRegConeEnvelope, setShowRegConeEnvelope] = useState<boolean>(true);
  const [showRegAdrRails, setShowRegAdrRails] = useState<boolean>(true);

  // Modular Quant: Spread-Toxicity, VPIN & LP Quote-Skew Radar State (Module #4)
  const [showToxicityVpin, setShowToxicityVpin] = useState<boolean>(false);
  const [toxicityVpinData, setToxicityVpinData] = useState<ForexToxicityVpinResponse | null>(null);
  const [liveToxicitySummary, setLiveToxicitySummary] = useState<ForexToxicitySummary | null>(null);
  const [loadingToxicityVpin, setLoadingToxicityVpin] = useState<boolean>(false);
  const [toxicityBucketSize, setToxicityBucketSize] = useState<number>(50);
  const [showToxVacuumZones, setShowToxVacuumZones] = useState<boolean>(true);
  const [showToxThermalStrip, setShowToxThermalStrip] = useState<boolean>(true);
  const [showToxSkewPulse, setShowToxSkewPulse] = useState<boolean>(true);

  // Modular Quant: Hawkes Tick-Intensity & Hidden Iceberg Detector State (Module #5)
  const [showHawkesIceberg, setShowHawkesIceberg] = useState<boolean>(false);
  const [hawkesIcebergData, setHawkesIcebergData] = useState<ForexHawkesIcebergResponse | null>(null);
  const [liveHawkesSummary, setLiveHawkesSummary] = useState<ForexHawkesSummary | null>(null);
  const [loadingHawkesIceberg, setLoadingHawkesIceberg] = useState<boolean>(false);
  const [hawkesSensitivity, setHawkesSensitivity] = useState<ForexHawkesSensitivity>('balanced');
  const [showHawkesMarkers, setShowHawkesMarkers] = useState<boolean>(true);
  const [showHawkesIntensityStrip, setShowHawkesIntensityStrip] = useState<boolean>(true);
  const [showHawkesLivePill, setShowHawkesLivePill] = useState<boolean>(true);

  // Modular Quant: Auto SMT Divergence, Synthetic Fair-Value & 8-Currency Matrix State (Module #6)
  const [showCrossPairSmt, setShowCrossPairSmt] = useState<boolean>(false);
  const [crossPairSmtData, setCrossPairSmtData] = useState<ForexCrossPairSmtResponse | null>(null);
  const [loadingCrossPairSmt, setLoadingCrossPairSmt] = useState<boolean>(false);
  const [smtPivotLen, setSmtPivotLen] = useState<number>(3);
  const [showSmtLines, setShowSmtLines] = useState<boolean>(true);
  const [showSmtSyntheticCurve, setShowSmtSyntheticCurve] = useState<boolean>(true);

  // Modular Quant: Bookmap-Style Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Module #7)
  const [showLiquidityHeatmap, setShowLiquidityHeatmap] = useState<boolean>(false);
  const [liquidityHeatmapData, setLiquidityHeatmapData] = useState<ForexLiquidityHeatmapResponse | null>(null);
  const [loadingLiquidityHeatmap, setLoadingLiquidityHeatmap] = useState<boolean>(false);
  const [heatmapIntensity, setHeatmapIntensity] = useState<ForexHeatmapIntensity>('medium');
  const [showHeatmapThermal, setShowHeatmapThermal] = useState<boolean>(true);
  const [showHeatmapDepth, setShowHeatmapDepth] = useState<boolean>(true);
  const [showHeatmapPools, setShowHeatmapPools] = useState<boolean>(true);
  const [showHeatmapFvgs, setShowHeatmapFvgs] = useState<boolean>(true);

  // Modular Quant: Live Account Execution Overlay — MFE/MAE & Slippage Quant Analyzer (Module #8)
  const [showExecutionReplay, setShowExecutionReplay] = useState<boolean>(false);
  const [executionAnalyticsData, setExecutionAnalyticsData] = useState<ForexExecutionAnalyticsResponse | null>(null);
  const [loadingExecutionAnalytics, setLoadingExecutionAnalytics] = useState<boolean>(false);
  const [showReplayMfeMae, setShowReplayMfeMae] = useState<boolean>(true);
  const [showReplaySltp, setShowReplaySltp] = useState<boolean>(true);
  const [replayIncludePaper, setReplayIncludePaper] = useState<boolean>(true);
  const [replayRefreshNonce, setReplayRefreshNonce] = useState<number>(0);
  const replayForceRefreshRef = useRef<boolean>(false);

  // Modals
  const [isBrokerModalOpen, setIsBrokerModalOpen] = useState<boolean>(false);
  const [isManualTradeOpen, setIsManualTradeOpen] = useState<boolean>(false);
  const [isDeployBotOpen, setIsDeployBotOpen] = useState<boolean>(false);

  // Data State
  const [brokerAccounts, setBrokerAccounts] = useState<ForexBrokerAccount[]>([]);
  const [brokersLoaded, setBrokersLoaded] = useState<boolean>(false);
  const [instruments, setInstruments] = useState<string[]>(CORE_WATCHLIST_PAIRS);
  const [candleState, setCandleState] = useState<{ key: string; items: ForexCandleItem[]; isSimulated: boolean }>({
    key: '',
    items: [],
    isSimulated: true,
  });
  const [isSimulatedFeed, setIsSimulatedFeed] = useState<boolean>(true);
  const [ticksBySymbol, setTicksBySymbol] = useState<Record<string, ForexLiveTick>>({});
  const [accountSnap, setAccountSnap] = useState<ForexAccountSnapshot | null>(null);
  const [positions, setPositions] = useState<ForexPositionItem[]>([]);
  const [pendingOrders, setPendingOrders] = useState<ForexPendingOrderItem[]>([]);
  const [hmrPeriods, setHmrPeriods] = useState<HmrPeriodItem[]>([]);
  const [hmrEventSeq, setHmrEventSeq] = useState<number>(0);
  const [bots, setBots] = useState<ForexBotRecord[]>([]);
  const [tradeHistory, setTradeHistory] = useState<ForexTradeRecord[]>([]);
  const [loadingChart, setLoadingChart] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const rawChartTickHandlerRef = useRef<((tick: ForexLiveTick) => void) | null>(null);
  const activeSymbolRef = useRef<string>(symbol);
  activeSymbolRef.current = symbol;
  const isThermalGuardRef = useRef<boolean>(isThermalGuardActive);
  isThermalGuardRef.current = isThermalGuardActive;
  const loadingOlderRef = useRef<boolean>(false);
  const exhaustedHistoryKeyRef = useRef<string>('');
  const terminalLoadSeqRef = useRef<number>(0);
  const loadStateRef = useRef<() => Promise<void>>(async () => {});

  const activeBrokerAccount =
    brokerAccounts.find((a) => a.broker.toLowerCase() === broker.toLowerCase() && a.is_default) ||
    brokerAccounts.find((a) => a.broker.toLowerCase() === broker.toLowerCase()) ||
    null;

  const loadBrokerAndTerminalState = useCallback(async () => {
    const seq = ++terminalLoadSeqRef.current;
    try {
      const [accts, botList, trades] = await Promise.all([
        forexService.listBrokers().catch(() => []),
        forexService.listBots().catch(() => []),
        forexService.listTrades(40).catch(() => []),
      ]);
      if (seq !== terminalLoadSeqRef.current) return;

      const resolvedAccount =
        accts.find((a) => a.broker.toLowerCase() === broker.toLowerCase() && a.is_default) ||
        accts.find((a) => a.broker.toLowerCase() === broker.toLowerCase()) ||
        null;

      setBrokerAccounts(accts);
      setBrokersLoaded(true);
      setBots(botList);
      setTradeHistory(trades);

      const snap = await forexService.getSnapshot(broker, resolvedAccount?.id).catch(() => null);
      if (seq !== terminalLoadSeqRef.current) return;
      if (snap) {
        setAccountSnap(snap.account);
        setPositions(snap.positions || []);
        setPendingOrders(snap.orders || []);
        setHmrPeriods(snap.hmr_periods || []);
      }
    } catch (err) {
      console.error('Failed to load Forex terminal state', err);
    }
  }, [broker]);

  useEffect(() => {
    loadStateRef.current = loadBrokerAndTerminalState;
  }, [loadBrokerAndTerminalState]);

  useEffect(() => {
    loadBrokerAndTerminalState();
    const snapshotPollMs = isThermalGuardActive ? 25000 : 15000;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        loadBrokerAndTerminalState();
      }
    }, snapshotPollMs);
    const onVisChange = () => {
      if (!document.hidden) {
        loadBrokerAndTerminalState();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [loadBrokerAndTerminalState, isThermalGuardActive]);

  // Fetch broker instruments
  useEffect(() => {
    if (!brokersLoaded) return;
    forexService
      .getInstruments(broker, activeBrokerAccount?.id)
      .then((list) => {
        if (Array.isArray(list)) {
          const cleaned = list
            .map((s) => String(s || '').trim())
            .filter(Boolean);
          if (cleaned.length > 0) {
            setInstruments(cleaned);
          }
        }
      })
      .catch(() => {});
  }, [brokersLoaded, broker, activeBrokerAccount?.id]);

  const activeCandleKey = `${broker.toLowerCase()}|${symbol.toUpperCase()}|${timeframe}`;
  // Synchronously empty whenever broker/symbol/timeframe changes so stale candles from
  // a previous pair (e.g. EUR/USD @ 1.08) can NEVER render or merge with a new pair's live tick (e.g. XAU/USD @ 3810).
  const candles = candleState.key === activeCandleKey ? candleState.items : [];

  // Fetch OHLC candles for Lightweight Charts v5 (span >= 1 full FX week on intraday timeframes so off-day gaps show immediately)
  useEffect(() => {
    if (!brokersLoaded) return;
    let cancelled = false;
    const reqKey = activeCandleKey;
    if (exhaustedHistoryKeyRef.current === reqKey) {
      exhaustedHistoryKeyRef.current = '';
    }
    setCandleState((prev) => (prev.key === reqKey ? prev : { key: reqKey, items: [], isSimulated: true }));
    setLoadingChart(true);
    const initialLimit = ['1m', '5m', '15m'].includes(timeframe) ? 550 : 300;
    forexService
      .getCandles({
        broker,
        symbol,
        timeframe,
        limit: initialLimit,
        broker_account_id: activeBrokerAccount?.id,
      })
      .then((res) => {
        if (cancelled) return;
        setCandleState({ key: reqKey, items: res.candles, isSimulated: res.is_simulated });
        setIsSimulatedFeed(res.is_simulated);
      })
      .catch((err) => console.error('Candle fetch failed', err))
      .finally(() => {
        if (!cancelled) setLoadingChart(false);
      });

    // Silent authoritative candle re-sync every 60s (keeps closed bars' OHLC & volume accurate without resetting zoom/pan)
    const resyncRecentCandles = () => {
      if (cancelled || document.hidden) return;
      forexService
        .getCandles({
          broker,
          symbol,
          timeframe,
          limit: 25,
          broker_account_id: activeBrokerAccount?.id,
        })
        .then((res) => {
          if (cancelled || !res.candles.length) return;
          setIsSimulatedFeed(res.is_simulated);
          setCandleState((prev) => {
            if (prev.key !== reqKey) return prev;
            const merged = new Map<number, ForexCandleItem>();
            for (const c of prev.items) merged.set(c.time, c);
            for (const c of res.candles) merged.set(c.time, c);
            const sorted = Array.from(merged.values()).sort((a, b) => a.time - b.time);
            return { key: reqKey, items: sorted, isSimulated: res.is_simulated };
          });
        })
        .catch(() => {});
    };

    const resyncMs = isThermalGuardActive ? 90000 : 60000;
    const resyncTimer = window.setInterval(resyncRecentCandles, resyncMs);
    return () => {
      cancelled = true;
      window.clearInterval(resyncTimer);
    };
  }, [brokersLoaded, broker, symbol, timeframe, activeBrokerAccount?.id, activeCandleKey, isThermalGuardActive]);

  const isFootprintActive = !isTradingViewMode && (showFootprint || chartStyle === 'footprint');
  const activeFootprintData =
    footprintData &&
    footprintData.broker.toLowerCase() === broker.toLowerCase() &&
    footprintData.symbol.toUpperCase() === symbol.toUpperCase() &&
    footprintData.timeframe === timeframe
      ? footprintData
      : null;

  // Clear stale Quant snapshots when switching broker, symbol, or timeframe
  useEffect(() => {
    setFootprintData(null);
    setLiveFootprintSummary(null);
    setSessionVwapData(null);
    setExecutionOverlayData(null);
    setRegimeConeData(null);
    setToxicityVpinData(null);
    setLiveToxicitySummary(null);
    setHawkesIcebergData(null);
    setLiveHawkesSummary(null);
    setCrossPairSmtData(null);
    setLiquidityHeatmapData(null);
    setExecutionAnalyticsData(null);
  }, [broker, symbol, timeframe]);

  const isExecutionReplayActive = !isTradingViewMode && showExecutionReplay;
  const activeExecutionAnalyticsData =
    executionAnalyticsData &&
    executionAnalyticsData.broker.toLowerCase() === broker.toLowerCase() &&
    executionAnalyticsData.symbol.toUpperCase() === symbol.toUpperCase() &&
    executionAnalyticsData.timeframe === timeframe
      ? executionAnalyticsData
      : null;

  // Fetch Live Account Execution Overlay (MFE/MAE & Slippage Quant Analyzer — Module #8)
  useEffect(() => {
    if (!brokersLoaded || !isExecutionReplayActive) return;
    let cancelled = false;

    const fetchExecutionReplay = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingExecutionAnalytics(true);
      const shouldForce = replayForceRefreshRef.current;
      replayForceRefreshRef.current = false;
      try {
        const res = await forexService.getExecutionAnalytics({
          broker,
          symbol,
          timeframe,
          limit: 300,
          lookback_days: 30,
          include_paper: replayIncludePaper,
          force_refresh: shouldForce,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setExecutionAnalyticsData(res);
        }
      } catch (err) {
        console.error('Execution analytics fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingExecutionAnalytics(false);
      }
    };

    fetchExecutionReplay(true);
    const pollMs = isThermalGuardActive ? 60000 : 30000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchExecutionReplay(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchExecutionReplay(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isExecutionReplayActive,
    broker,
    symbol,
    timeframe,
    replayIncludePaper,
    activeBrokerAccount?.id,
    replayRefreshNonce,
    isThermalGuardActive,
  ]);

  const isLiquidityHeatmapActive = !isTradingViewMode && showLiquidityHeatmap;
  const activeLiquidityHeatmapData =
    liquidityHeatmapData &&
    liquidityHeatmapData.broker.toLowerCase() === broker.toLowerCase() &&
    liquidityHeatmapData.symbol.toUpperCase() === symbol.toUpperCase() &&
    liquidityHeatmapData.timeframe === timeframe
      ? liquidityHeatmapData
      : null;

  // Fetch Bookmap-Style Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Module #7)
  useEffect(() => {
    if (!brokersLoaded || !isLiquidityHeatmapActive) return;
    let cancelled = false;

    const fetchHeatmap = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingLiquidityHeatmap(true);
      try {
        const res = await forexService.getLiquidityHeatmap({
          broker,
          symbol,
          timeframe,
          limit: 300,
          num_bands: 56,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setLiquidityHeatmapData(res);
        }
      } catch (err) {
        console.error('Liquidity heatmap fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingLiquidityHeatmap(false);
      }
    };

    fetchHeatmap(true);
    const pollMs = isThermalGuardActive ? 45000 : 25000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchHeatmap(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchHeatmap(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isLiquidityHeatmapActive,
    broker,
    symbol,
    timeframe,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const isCrossPairSmtActive = !isTradingViewMode && showCrossPairSmt;
  const activeCrossPairSmtData =
    crossPairSmtData &&
    crossPairSmtData.broker.toLowerCase() === broker.toLowerCase() &&
    crossPairSmtData.symbol.toUpperCase() === symbol.toUpperCase() &&
    crossPairSmtData.timeframe === timeframe
      ? crossPairSmtData
      : null;

  // Fetch Auto SMT Divergence, Synthetic Fair-Value & 8-Currency Strength Matrix (Module #6)
  useEffect(() => {
    if (!brokersLoaded || !isCrossPairSmtActive) return;
    let cancelled = false;

    const fetchCrossPairSmt = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingCrossPairSmt(true);
      try {
        const res = await forexService.getCrossPairSmt({
          broker,
          symbol,
          timeframe,
          limit: 180,
          pivot_len: smtPivotLen,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setCrossPairSmtData(res);
        }
      } catch (err) {
        console.error('Cross-pair SMT fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingCrossPairSmt(false);
      }
    };

    fetchCrossPairSmt(true);
    const pollMs = isThermalGuardActive ? 45000 : 25000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchCrossPairSmt(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchCrossPairSmt(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isCrossPairSmtActive,
    broker,
    symbol,
    timeframe,
    smtPivotLen,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const isHawkesIcebergActive = !isTradingViewMode && showHawkesIceberg;
  const activeHawkesIcebergData =
    hawkesIcebergData &&
    hawkesIcebergData.broker.toLowerCase() === broker.toLowerCase() &&
    hawkesIcebergData.symbol.toUpperCase() === symbol.toUpperCase() &&
    hawkesIcebergData.timeframe === timeframe
      ? hawkesIcebergData
      : null;

  // Fetch Hawkes Tick-Intensity & Hidden Iceberg snapshot (Module #5 — L1 arrivals + cached candles)
  useEffect(() => {
    if (!brokersLoaded || !isHawkesIcebergActive) return;
    let cancelled = false;

    const fetchHawkes = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingHawkesIceberg(true);
      try {
        const res = await forexService.getHawkesIceberg({
          broker,
          symbol,
          timeframe,
          limit: 250,
          sensitivity: hawkesSensitivity,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setHawkesIcebergData(res);
          setLiveHawkesSummary(res.summary);
        }
      } catch (err) {
        console.error('Hawkes iceberg fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingHawkesIceberg(false);
      }
    };

    fetchHawkes(true);
    const pollMs = isThermalGuardActive ? 15000 : 6000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchHawkes(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchHawkes(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isHawkesIcebergActive,
    broker,
    symbol,
    timeframe,
    hawkesSensitivity,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const isToxicityVpinActive = !isTradingViewMode && showToxicityVpin;
  const activeToxicityVpinData =
    toxicityVpinData &&
    toxicityVpinData.broker.toLowerCase() === broker.toLowerCase() &&
    toxicityVpinData.symbol.toUpperCase() === symbol.toUpperCase() &&
    toxicityVpinData.timeframe === timeframe
      ? toxicityVpinData
      : null;

  // Fetch Spread-Toxicity, VPIN & LP Quote-Skew Radar snapshot (Module #4 — L1 tick store + cached candles)
  useEffect(() => {
    if (!brokersLoaded || !isToxicityVpinActive) return;
    let cancelled = false;

    const fetchToxicityVpin = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingToxicityVpin(true);
      try {
        const res = await forexService.getToxicityVpin({
          broker,
          symbol,
          timeframe,
          limit: 250,
          bucket_size: toxicityBucketSize,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setToxicityVpinData(res);
          setLiveToxicitySummary(res.summary);
        }
      } catch (err) {
        console.error('Toxicity VPIN fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingToxicityVpin(false);
      }
    };

    fetchToxicityVpin(true);
    const pollMs = isThermalGuardActive ? 15000 : 6000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchToxicityVpin(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchToxicityVpin(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isToxicityVpinActive,
    broker,
    symbol,
    timeframe,
    toxicityBucketSize,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const isRegimeConeActive = !isTradingViewMode && showRegimeCone;
  const activeRegimeConeData =
    regimeConeData &&
    regimeConeData.broker.toLowerCase() === broker.toLowerCase() &&
    regimeConeData.symbol.toUpperCase() === symbol.toUpperCase() &&
    regimeConeData.timeframe === timeframe
      ? regimeConeData
      : null;

  // Fetch Volatility Regime, Yang-Zhang Cone & ADR snapshot (Module #3, reuses cached candles)
  useEffect(() => {
    if (!brokersLoaded || !isRegimeConeActive) return;
    let cancelled = false;

    const fetchRegimeCone = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingRegimeCone(true);
      try {
        const res = await forexService.getRegimeCone({
          broker,
          symbol,
          timeframe,
          limit: 450,
          horizon_bars: regimeHorizonBars,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setRegimeConeData(res);
        }
      } catch (err) {
        console.error('Regime cone fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingRegimeCone(false);
      }
    };

    fetchRegimeCone(true);
    const pollMs = isThermalGuardActive ? 60000 : 35000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchRegimeCone(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchRegimeCone(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isRegimeConeActive,
    broker,
    symbol,
    timeframe,
    regimeHorizonBars,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const isExecutionOverlayActive = !isTradingViewMode && showExecutionOverlay;
  const activeExecutionOverlayData =
    executionOverlayData &&
    executionOverlayData.broker.toLowerCase() === broker.toLowerCase() &&
    executionOverlayData.symbol.toUpperCase() === symbol.toUpperCase() &&
    executionOverlayData.timeframe === timeframe
      ? executionOverlayData
      : null;

  // Fetch Exness HMR, Macro News Shock & Rollover/Swap Overlay (Module #2)
  useEffect(() => {
    if (!brokersLoaded || !isExecutionOverlayActive) return;
    let cancelled = false;

    const fetchExecOverlay = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingExecutionOverlay(true);
      try {
        const res = await forexService.getExecutionOverlay({
          broker,
          symbol,
          timeframe,
          limit: 300,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setExecutionOverlayData(res);
        }
      } catch (err) {
        console.error('Execution overlay fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingExecutionOverlay(false);
      }
    };

    fetchExecOverlay(true);
    const pollMs = isThermalGuardActive ? 90000 : 60000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchExecOverlay(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchExecOverlay(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isExecutionOverlayActive,
    broker,
    symbol,
    timeframe,
    activeBrokerAccount?.id,
    isThermalGuardActive,
    hmrPeriods.length,
    hmrEventSeq,
  ]);

  const isSessionVwapActive = !isTradingViewMode && showSessionVwap;
  const activeSessionVwapData =
    sessionVwapData &&
    sessionVwapData.broker.toLowerCase() === broker.toLowerCase() &&
    sessionVwapData.symbol.toUpperCase() === symbol.toUpperCase() &&
    sessionVwapData.timeframe === timeframe
      ? sessionVwapData
      : null;

  // Fetch Institutional Multi-Session VWAP & Liquidity Sweep snapshot (reuses backend candle cache)
  useEffect(() => {
    if (!brokersLoaded || !isSessionVwapActive) return;
    let cancelled = false;

    const fetchSessionVwap = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingSessionVwap(true);
      try {
        const res = await forexService.getSessionVwap({
          broker,
          symbol,
          timeframe,
          limit: 450,
          anchor_mode: sessionVwapAnchor,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setSessionVwapData(res);
        }
      } catch (err) {
        console.error('Session VWAP fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingSessionVwap(false);
      }
    };

    fetchSessionVwap(true);
    const pollMs = isThermalGuardActive ? 45000 : 30000;
    const interval = window.setInterval(() => {
      if (!document.hidden) fetchSessionVwap(false);
    }, pollMs);
    const onVis = () => {
      if (!document.hidden) fetchSessionVwap(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isSessionVwapActive,
    broker,
    symbol,
    timeframe,
    sessionVwapAnchor,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  // Fetch Quantitative FX Tick-Footprint snapshot when Footprint mode/overlay is active
  useEffect(() => {
    if (!brokersLoaded || !isFootprintActive) return;
    let cancelled = false;

    const fetchFootprint = async (showSpinner: boolean) => {
      if (showSpinner) setLoadingFootprint(true);
      try {
        const res = await forexService.getFootprint({
          broker,
          symbol,
          timeframe,
          limit: 200,
          step_multiplier: footprintStepMult,
          imbalance_ratio: footprintImbRatio,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (!cancelled) {
          setFootprintData(res);
          setLiveFootprintSummary(res.summary);
        }
      } catch (err) {
        console.error('Footprint fetch failed', err);
      } finally {
        if (!cancelled && showSpinner) setLoadingFootprint(false);
      }
    };

    fetchFootprint(true);
    const fpPollMs = isThermalGuardActive ? 40000 : 25000;
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        fetchFootprint(false);
      }
    }, fpPollMs);

    const onVis = () => {
      if (!document.hidden) fetchFootprint(false);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    brokersLoaded,
    isFootprintActive,
    broker,
    symbol,
    timeframe,
    footprintStepMult,
    footprintImbRatio,
    activeBrokerAccount?.id,
    isThermalGuardActive,
  ]);

  const handleLoadOlderCandles = useCallback(
    async (oldestTimeSec: number) => {
      const reqKey = activeCandleKey;
      if (loadingOlderRef.current || exhaustedHistoryKeyRef.current === reqKey) return;
      loadingOlderRef.current = true;
      try {
        const res = await forexService.getCandles({
          broker,
          symbol,
          timeframe,
          limit: 200,
          before: oldestTimeSec,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (res.candles.length > 0) {
          setCandleState((prev) => {
            if (prev.key !== reqKey) return prev;
            const existing = new Set(prev.items.map((c) => c.time));
            const older = res.candles.filter((c) => !existing.has(c.time));
            if (older.length === 0) {
              exhaustedHistoryKeyRef.current = reqKey;
              return prev;
            }
            return { key: reqKey, items: [...older, ...prev.items], isSimulated: prev.isSimulated };
          });
        } else {
          exhaustedHistoryKeyRef.current = reqKey;
        }
      } catch {
      } finally {
        loadingOlderRef.current = false;
      }
    },
    [broker, symbol, timeframe, activeBrokerAccount?.id, activeCandleKey]
  );

  // Authenticated Forex WebSocket stream (batched & visibility-aware for low mobile/tablet CPU & heat)
  useEffect(() => {
    if (!brokersLoaded) return;
    let disposed = false;
    const pendingTicks: Record<string, ForexLiveTick> = {};
    let pendingSimFlag: boolean | null = null;
    let flushTimer: number | null = null;
    const isTouchOrCompact =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 1280);
    const getFlushIntervalMs = () => (isThermalGuardRef.current ? 600 : isTouchOrCompact ? 450 : 250);

    const flushPendingTicks = () => {
      flushTimer = null;
      if (disposed || document.hidden) return;
      const keys = Object.keys(pendingTicks);
      if (keys.length === 0) return;
      const batch = { ...pendingTicks };
      for (const k of keys) delete pendingTicks[k];
      if (pendingSimFlag !== null) {
        setIsSimulatedFeed(pendingSimFlag);
        pendingSimFlag = null;
      }
      const skipFlash = isThermalGuardRef.current;
      setTicksBySymbol((prev) => {
        const next = { ...prev };
        for (const symKey of Object.keys(batch)) {
          const item = batch[symKey];
          const existing = prev[symKey];
          // Never overwrite a genuine live broker quote with a delayed Yahoo/public fallback quote
          if (item.is_fallback && existing && !existing.is_fallback) {
            continue;
          }
          const prevBid = existing ? parseFloat(existing.bid) : parseFloat(item.bid);
          const curBid = parseFloat(item.bid);
          next[symKey] = {
            ...item,
            flashClass: skipFlash
              ? ''
              : curBid > prevBid
                ? 'bg-emerald-500/15'
                : curBid < prevBid
                  ? 'bg-rose-500/15'
                  : '',
          };
        }
        return next;
      });
    };

    const scheduleFlush = () => {
      if (flushTimer !== null || document.hidden) return;
      flushTimer = window.setTimeout(flushPendingTicks, getFlushIntervalMs());
    };

    const onVisibility = () => {
      if (!document.hidden && Object.keys(pendingTicks).length > 0) {
        flushPendingTicks();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const closeSocketSafely = (sock: WebSocket | null) => {
      if (!sock) return;
      sock.onmessage = null;
      if (sock.readyState === WebSocket.CONNECTING) {
        sock.onopen = () => sock.close();
      } else if (sock.readyState === WebSocket.OPEN) {
        sock.close();
      }
    };

    closeSocketSafely(wsRef.current);
    wsRef.current = null;

    forexService
      .buildMarketWsUrl(broker, symbol, activeBrokerAccount?.id)
      .then((wsUrl) => {
        if (disposed || !wsUrl) return;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        ws.onmessage = (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            if (payload.type === 'tick_update' && Array.isArray(payload.data)) {
              const batchIsSim = Boolean(payload.is_simulated);
              const targetSym = activeSymbolRef.current.toUpperCase();
              const rawHandler = rawChartTickHandlerRef.current;
              let touchedTargetSym = false;
              for (const item of payload.data as ForexLiveTick[]) {
                const existingPending = pendingTicks[item.symbol];
                if (!(item.is_fallback && existingPending && !existingPending.is_fallback)) {
                  pendingTicks[item.symbol] = item;
                }
                if (String(item.symbol || '').toUpperCase() === targetSym) {
                  touchedTargetSym = true;
                  // Forward every active-symbol tick directly to chart/footprint canvas (zero dropped ticks, zero React re-renders)
                  if (rawHandler && !document.hidden) {
                    rawHandler(item);
                  }
                }
              }
              // Only flip simulated flag from non-fallback live batches or batches affecting the active symbol
              if (!batchIsSim || touchedTargetSym) {
                pendingSimFlag = batchIsSim;
              }
              scheduleFlush();
            } else if (payload.type === 'broker_event') {
              const evType = payload.event?.event_type;
              if (evType === 'hmr_snapshot' && Array.isArray(payload.event?.periods)) {
                setHmrPeriods(payload.event.periods);
                setHmrEventSeq((n) => n + 1);
              } else if (evType === 'hmr_update') {
                setHmrEventSeq((n) => n + 1);
              } else if (evType === 'transaction_event') {
                loadStateRef.current();
              }
            }
          } catch {}
        };
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      closeSocketSafely(wsRef.current);
      wsRef.current = null;
    };
  }, [brokersLoaded, broker, symbol, activeBrokerAccount?.id]);

  const handleEmergencyStop = useCallback(async () => {
    if (!window.confirm('Halt all active Forex bots immediately?')) return;
    await forexService.emergencyStopAll();
    loadStateRef.current();
  }, []);

  const handleOpenManualTrade = useCallback(() => setIsManualTradeOpen(true), []);
  const handleOpenDeployBot = useCallback(() => setIsDeployBotOpen(true), []);
  const handleToggleVolume = useCallback(() => setShowVolume((v) => !v), []);
  const handleToggleEma = useCallback(() => setShowEma((v) => !v), []);
  const handleToggleBidAskLines = useCallback(() => setShowBidAskLines((v) => !v), []);
  const handleToggleSessions = useCallback(() => setShowSessions((v) => !v), []);
  const handleToggleOffDayGaps = useCallback(() => setShowOffDayGaps((v) => !v), []);
  const handleToggleFootprint = useCallback(() => {
    const currentlyActive = showFootprint || chartStyle === 'footprint';
    if (currentlyActive) {
      setShowFootprint(false);
      if (chartStyle === 'footprint') {
        setChartStyle('candles');
      }
    } else {
      setShowFootprint(true);
    }
  }, [showFootprint, chartStyle]);

  const handleCloseFootprint = useCallback(() => {
    setShowFootprint(false);
    setChartStyle((prev) => (prev === 'footprint' ? 'candles' : prev));
  }, []);

  const handleSelectChartStyle = useCallback(
    (nextStyle: ForexChartStyle) => {
      if (nextStyle === 'footprint') {
        if (chartStyle === 'footprint') {
          setChartStyle('candles');
          setShowFootprint(false);
        } else {
          setChartStyle('footprint');
          setShowFootprint(true);
          setZoomClusterSignal((n) => n + 1);
        }
        return;
      }
      if (chartStyle === 'footprint') {
        setShowFootprint(false);
      }
      setChartStyle(nextStyle);
    },
    [chartStyle]
  );
  const handleToggleFpSessionProfile = useCallback(() => setShowFpSessionProfile((v) => !v), []);
  const handleToggleFpStackedZones = useCallback(() => setShowFpStackedZones((v) => !v), []);
  const handleToggleFpNakedPocs = useCallback(() => setShowFpNakedPocs((v) => !v), []);
  const handleToggleFpDivergence = useCallback(() => setShowFpDivergence((v) => !v), []);
  const handleToggleFpAbsorption = useCallback(() => setShowFpAbsorption((v) => !v), []);
  const handleToggleFpInspector = useCallback(() => setShowFpInspector((v) => !v), []);
  const handleToggleFpDeltaStrip = useCallback(() => setShowFpDeltaStrip((v) => !v), []);
  const handleToggleSessionVwap = useCallback(() => setShowSessionVwap((v) => !v), []);
  const handleCloseSessionVwap = useCallback(() => setShowSessionVwap(false), []);
  const handleToggleSvBands = useCallback(() => setShowSvBands((v) => !v), []);
  const handleToggleSvSessionBoxes = useCallback(() => setShowSvSessionBoxes((v) => !v), []);
  const handleToggleSvIbBoxes = useCallback(() => setShowSvIbBoxes((v) => !v), []);
  const handleToggleSvLiqRails = useCallback(() => setShowSvLiqRails((v) => !v), []);
  const handleToggleExecutionOverlay = useCallback(() => setShowExecutionOverlay((v) => !v), []);
  const handleCloseExecutionOverlay = useCallback(() => setShowExecutionOverlay(false), []);
  const handleToggleExecHmrZones = useCallback(() => setShowExecHmrZones((v) => !v), []);
  const handleToggleExecNewsMarkers = useCallback(() => setShowExecNewsMarkers((v) => !v), []);
  const handleToggleExecRolloverZones = useCallback(() => setShowExecRolloverZones((v) => !v), []);
  const handleToggleRegimeCone = useCallback(() => setShowRegimeCone((v) => !v), []);
  const handleCloseRegimeCone = useCallback(() => setShowRegimeCone(false), []);
  const handleToggleRegConeEnvelope = useCallback(() => setShowRegConeEnvelope((v) => !v), []);
  const handleToggleRegAdrRails = useCallback(() => setShowRegAdrRails((v) => !v), []);
  const handleToggleToxicityVpin = useCallback(() => setShowToxicityVpin((v) => !v), []);
  const handleCloseToxicityVpin = useCallback(() => setShowToxicityVpin(false), []);
  const handleToggleToxVacuumZones = useCallback(() => setShowToxVacuumZones((v) => !v), []);
  const handleToggleToxThermalStrip = useCallback(() => setShowToxThermalStrip((v) => !v), []);
  const handleToggleToxSkewPulse = useCallback(() => setShowToxSkewPulse((v) => !v), []);
  const handleToggleHawkesIceberg = useCallback(() => setShowHawkesIceberg((v) => !v), []);
  const handleCloseHawkesIceberg = useCallback(() => setShowHawkesIceberg(false), []);
  const handleToggleHawkesMarkers = useCallback(() => setShowHawkesMarkers((v) => !v), []);
  const handleToggleHawkesIntensityStrip = useCallback(() => setShowHawkesIntensityStrip((v) => !v), []);
  const handleToggleHawkesLivePill = useCallback(() => setShowHawkesLivePill((v) => !v), []);
  const handleToggleCrossPairSmt = useCallback(() => setShowCrossPairSmt((v) => !v), []);
  const handleCloseCrossPairSmt = useCallback(() => setShowCrossPairSmt(false), []);
  const handleToggleSmtLines = useCallback(() => setShowSmtLines((v) => !v), []);
  const handleToggleSmtSyntheticCurve = useCallback(() => setShowSmtSyntheticCurve((v) => !v), []);
  const handleToggleLiquidityHeatmap = useCallback(() => setShowLiquidityHeatmap((v) => !v), []);
  const handleCloseLiquidityHeatmap = useCallback(() => setShowLiquidityHeatmap(false), []);
  const handleToggleHeatmapThermal = useCallback(() => setShowHeatmapThermal((v) => !v), []);
  const handleToggleHeatmapDepth = useCallback(() => setShowHeatmapDepth((v) => !v), []);
  const handleToggleHeatmapPools = useCallback(() => setShowHeatmapPools((v) => !v), []);
  const handleToggleHeatmapFvgs = useCallback(() => setShowHeatmapFvgs((v) => !v), []);
  const handleToggleExecutionReplay = useCallback(() => setShowExecutionReplay((v) => !v), []);
  const handleCloseExecutionReplay = useCallback(() => setShowExecutionReplay(false), []);
  const handleToggleReplayMfeMae = useCallback(() => setShowReplayMfeMae((v) => !v), []);
  const handleToggleReplaySltp = useCallback(() => setShowReplaySltp((v) => !v), []);
  const handleToggleReplayIncludePaper = useCallback(() => setReplayIncludePaper((v) => !v), []);
  const handleRefreshExecutionReplay = useCallback(() => {
    replayForceRefreshRef.current = true;
    setReplayRefreshNonce((n) => n + 1);
  }, []);
  const handleZoomClusterView = useCallback(() => setZoomClusterSignal((n) => n + 1), []);
  const handleLiveFootprintSummary = useCallback((nextSum: ForexFootprintSummary) => {
    setLiveFootprintSummary(nextSum);
  }, []);
  const handleLiveToxicitySummary = useCallback((nextSum: ForexToxicitySummary) => {
    setLiveToxicitySummary(nextSum);
  }, []);
  const handleLiveHawkesSummary = useCallback((nextSum: ForexHawkesSummary) => {
    setLiveHawkesSummary(nextSum);
  }, []);
  const handleRegisterRawTickHandler = useCallback((handler: ((tick: ForexLiveTick) => void) | null) => {
    rawChartTickHandlerRef.current = handler;
  }, []);
  const handleToggleChartFullscreen = useCallback(() => setIsChartFullscreen((v) => !v), []);
  const handleToggleWatchlist = useCallback(() => setShowWatchlist((v) => !v), []);
  const handleToggleChartOptions = useCallback(() => setShowChartOptions((v) => !v), []);
  const handleTogglePositions = useCallback(() => setShowPositions((v) => !v), []);
  const handleBrokerChange = useCallback((nextBroker: string) => {
    setTicksBySymbol({});
    setBroker(nextBroker);
  }, []);

  // Allow exiting Chart Fullscreen via Escape key
  useEffect(() => {
    if (!isChartFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsChartFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isChartFullscreen]);

  const isLiveBrokerCandles = candleState.key === activeCandleKey && !candleState.isSimulated;
  const rawTick = ticksBySymbol[symbol] || null;
  const currentTick =
    rawTick &&
    String(rawTick.symbol || '').toUpperCase() === symbol.toUpperCase() &&
    !(isLiveBrokerCandles && rawTick.is_fallback)
      ? rawTick
      : null;
  const floatingPnl = useMemo(
    () => positions.reduce((acc, pos) => acc + (pos.unrealized_pnl || 0), 0),
    [positions]
  );

  const isSimMode = Boolean(accountSnap?.is_simulated || isSimulatedFeed);

  return (
    <div className="flex flex-col gap-2.5 lg:gap-3 h-auto lg:h-full lg:min-h-[calc(100vh-110px)] pb-6 lg:pb-0">
      {/* SaaS Pro Terminal Top Header */}
      <header className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)] overflow-hidden">
        {!showChartOptions ? (
          <div className="flex items-center justify-between gap-2 px-3 py-1">
            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">
              {broker} · {symbol} · {timeframe}
            </span>
            <button
              type="button"
              onClick={handleToggleChartOptions}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] text-[10px] font-mono font-bold cursor-pointer transition-colors shrink-0"
              title="Show Chart Options"
              aria-label="Show Chart Options"
              aria-expanded={false}
            >
              <span>Options</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
        {/* Primary Row: Symbol, Live Quote, Account Telemetry & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={handleToggleWatchlist}
              className="hidden lg:inline-flex items-center gap-1 px-2 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] hover:border-amber-500/40 dark:hover:border-[#D4AF37]/40 cursor-pointer transition-colors"
              title={showWatchlist ? 'Hide Watchlist' : 'Show Watchlist'}
            >
              {showWatchlist ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              {!showWatchlist && <span className="text-[10px] font-mono font-bold">Watchlist</span>}
            </button>

            <ForexSymbolSelector
              broker={broker}
              symbol={symbol}
              instruments={instruments}
              ticksBySymbol={ticksBySymbol}
              onBrokerChange={handleBrokerChange}
              onSymbolChange={setSymbol}
            />

            <ForexTimeframeSelector
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
            />

            <ForexIndicatorsDropdown
              showVolume={showVolume}
              onToggleVolume={handleToggleVolume}
              showEma={showEma}
              onToggleEma={handleToggleEma}
              showFootprint={isFootprintActive}
              onToggleFootprint={handleToggleFootprint}
              showSessionVwap={isSessionVwapActive}
              onToggleSessionVwap={handleToggleSessionVwap}
              showExecutionOverlay={isExecutionOverlayActive}
              onToggleExecutionOverlay={handleToggleExecutionOverlay}
              showRegimeCone={isRegimeConeActive}
              onToggleRegimeCone={handleToggleRegimeCone}
              showToxicityVpin={isToxicityVpinActive}
              onToggleToxicityVpin={handleToggleToxicityVpin}
              showHawkesIceberg={isHawkesIcebergActive}
              onToggleHawkesIceberg={handleToggleHawkesIceberg}
              showCrossPairSmt={isCrossPairSmtActive}
              onToggleCrossPairSmt={handleToggleCrossPairSmt}
              showLiquidityHeatmap={isLiquidityHeatmapActive}
              onToggleLiquidityHeatmap={handleToggleLiquidityHeatmap}
              showExecutionReplay={isExecutionReplayActive}
              onToggleExecutionReplay={handleToggleExecutionReplay}
            />

            {/* Live Bid/Ask Quick Quote Pill */}
            {currentTick && (
              <button
                type="button"
                onClick={handleOpenManualTrade}
                title="Open Manual Trade Ticket"
                className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10 hover:border-amber-500/50 dark:hover:border-[#D4AF37]/40 text-[11px] font-mono tabular-nums cursor-pointer transition-colors"
              >
                <span className="text-slate-500 text-[9px] uppercase">Bid</span>
                <span className="text-rose-600 dark:text-rose-400 font-bold">{formatExnessPrice(currentTick.bid, symbol)}</span>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <span className="text-slate-500 text-[9px] uppercase">Ask</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">{formatExnessPrice(currentTick.ask, symbol)}</span>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-700 dark:text-[#D4AF37] text-[9px] font-bold">
                  {currentTick.spread}p
                </span>
              </button>
            )}
          </div>

          {/* Right: Account Telemetry + Broker Vault + Quick Execution */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {accountSnap && (
              <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-[11px] font-mono tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">
                  Bal <b className="text-slate-900 dark:text-white">${accountSnap.balance.toFixed(2)}</b>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Eq <b className="text-emerald-600 dark:text-emerald-400">${accountSnap.equity.toFixed(2)}</b>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  PnL{' '}
                  <b className={floatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {floatingPnl >= 0 ? '+' : ''}${floatingPnl.toFixed(2)}
                  </b>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                    isSimMode
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  {accountSnap.is_simulated ? 'PAPER / SIM' : `${accountSnap.broker.toUpperCase()} LIVE`}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenManualTrade}
              className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 text-white text-[11px] font-mono font-bold shadow-sm cursor-pointer transition-all"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Trade</span>
            </button>

            <button
              type="button"
              onClick={handleOpenDeployBot}
              className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#e2be4a] text-slate-950 text-[11px] font-mono font-bold cursor-pointer transition-colors"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>FX Bot</span>
            </button>

            <button
              type="button"
              onClick={() => setIsBrokerModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-500/15 dark:bg-[#D4AF37]/15 hover:bg-amber-500/25 dark:hover:bg-[#D4AF37]/25 border border-amber-500/40 dark:border-[#D4AF37]/40 text-amber-800 dark:text-[#D4AF37] text-[11px] font-mono font-bold cursor-pointer transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="max-w-[115px] sm:max-w-none truncate">
                {activeBrokerAccount
                  ? `${activeBrokerAccount.broker.toUpperCase()} (${activeBrokerAccount.environment})`
                  : 'Broker'}
              </span>
            </button>

            <button
              type="button"
              onClick={loadBrokerAndTerminalState}
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white cursor-pointer"
              title="Refresh Terminal State"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleToggleChartOptions}
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-[#D4AF37] cursor-pointer transition-colors"
              title={showChartOptions ? 'Hide Chart Options' : 'Show Chart Options'}
              aria-label={showChartOptions ? 'Hide Chart Options' : 'Show Chart Options'}
              aria-expanded={showChartOptions}
            >
              {showChartOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={handleToggleChartFullscreen}
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-[#D4AF37] cursor-pointer"
              title={isChartFullscreen ? 'Exit Chart Fullscreen (Esc)' : 'Fullscreen Candle Chart'}
            >
              {isChartFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Mobile Compact Live Bid / Ask / Account Strip (< sm) */}
        <div className="flex sm:hidden items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30 text-[10px] font-mono tabular-nums">
          <button
            type="button"
            onClick={handleOpenManualTrade}
            className="flex items-center gap-2 cursor-pointer"
            title="Tap to open Manual Trade Ticket"
          >
            <span className="text-rose-600 dark:text-rose-400 font-bold">
              B {currentTick ? formatExnessPrice(currentTick.bid, symbol) : '—'}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              A {currentTick ? formatExnessPrice(currentTick.ask, symbol) : '—'}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-700 dark:text-[#D4AF37] font-bold">
              {currentTick ? `${currentTick.spread}p` : '—'}
            </span>
          </button>
          {accountSnap && (
            <div className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                Eq <b className="text-emerald-600 dark:text-emerald-400">${accountSnap.equity.toFixed(0)}</b>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                  isSimMode ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {accountSnap.is_simulated ? 'SIM' : 'LIVE'}
              </span>
            </div>
          )}
        </div>

        {/* Secondary Chart Toolbar: Horizontally scrollable single line on mobile */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-200 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.015] overflow-x-auto hide-scrollbar">
          <div className="flex items-center gap-2 shrink-0">
            {/* Chart Engine Switch */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/70 dark:bg-black/45 border border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => setIsTradingViewMode(false)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  !isTradingViewMode
                    ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                Pro FX
              </button>
              <button
                type="button"
                onClick={() => setIsTradingViewMode(true)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  isTradingViewMode
                    ? 'bg-cyan-600 dark:bg-cyan-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                TradingView
              </button>
            </div>

            {/* Chart Style */}
            {!isTradingViewMode && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/70 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                {CHART_STYLE_OPTIONS.map(([styleId, label]) => (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => handleSelectChartStyle(styleId)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                      chartStyle === styleId
                        ? 'bg-amber-500/20 dark:bg-[#D4AF37]/25 text-amber-800 dark:text-[#D4AF37] border border-amber-500/45 dark:border-[#D4AF37]/40'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Inline Overlay Toggles */}
          {!isTradingViewMode && (
            <div className="flex items-center gap-1 shrink-0 pl-2 border-l border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={handleToggleBidAskLines}
                title="Toggle Live Bid/Ask Lines"
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  showBidAskLines
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-400'
                    : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>B/A</span>
              </button>

              <button
                type="button"
                onClick={handleToggleSessions}
                title="Toggle Session Killzone"
                className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  showSessions
                    ? 'bg-sky-500/15 border-sky-500/45 text-sky-700 dark:text-sky-300'
                    : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                KZ
              </button>

              <button
                type="button"
                onClick={handleToggleOffDayGaps}
                title="Toggle Weekend / Off-Day Dividers"
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  showOffDayGaps
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300'
                    : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <CalendarOff className="w-3 h-3" />
                <span className="hidden sm:inline">Off-Day</span>
              </button>
            </div>
          )}
        </div>
          </>
        )}
      </header>

      {/* SaaS Quant FX Tick-Footprint Intelligence & Controls Ribbon (visible when Footprint active and Chart Options visible) */}
      {showChartOptions && isFootprintActive && (
        <ForexQuantFootprintBar
          symbol={symbol}
          footprint={
            activeFootprintData
              ? { ...activeFootprintData, summary: liveFootprintSummary || activeFootprintData.summary }
              : null
          }
          loading={loadingFootprint}
          displayMode={footprintDisplayMode}
          stepMultiplier={footprintStepMult}
          imbalanceRatio={footprintImbRatio}
          showSessionProfile={showFpSessionProfile}
          showStackedZones={showFpStackedZones}
          showNakedPocs={showFpNakedPocs}
          showDivergence={showFpDivergence}
          showAbsorption={showFpAbsorption}
          showInspector={showFpInspector}
          showDeltaStrip={showFpDeltaStrip}
          onDisplayModeChange={setFootprintDisplayMode}
          onStepMultiplierChange={setFootprintStepMult}
          onImbalanceRatioChange={setFootprintImbRatio}
          onToggleSessionProfile={handleToggleFpSessionProfile}
          onToggleStackedZones={handleToggleFpStackedZones}
          onToggleNakedPocs={handleToggleFpNakedPocs}
          onToggleDivergence={handleToggleFpDivergence}
          onToggleAbsorption={handleToggleFpAbsorption}
          onToggleInspector={handleToggleFpInspector}
          onToggleDeltaStrip={handleToggleFpDeltaStrip}
          onZoomClusterView={handleZoomClusterView}
          onClose={handleCloseFootprint}
        />
      )}

      {/* Modular Quant: Institutional Multi-Session VWAP & Liquidity Sweep Ribbon */}
      {showChartOptions && isSessionVwapActive && (
        <ForexSessionVwapBar
          symbol={symbol}
          data={activeSessionVwapData}
          loading={loadingSessionVwap}
          anchorMode={sessionVwapAnchor}
          showBands={showSvBands}
          showSessionBoxes={showSvSessionBoxes}
          showIbBoxes={showSvIbBoxes}
          showLiquidityRails={showSvLiqRails}
          onAnchorModeChange={setSessionVwapAnchor}
          onToggleBands={handleToggleSvBands}
          onToggleSessionBoxes={handleToggleSvSessionBoxes}
          onToggleIbBoxes={handleToggleSvIbBoxes}
          onToggleLiquidityRails={handleToggleSvLiqRails}
          onClose={handleCloseSessionVwap}
        />
      )}

      {/* Modular Quant: Exness HMR, Macro News Shock & Rollover/Swap Guard Ribbon */}
      {showChartOptions && isExecutionOverlayActive && (
        <ForexExecutionOverlayBar
          data={activeExecutionOverlayData}
          loading={loadingExecutionOverlay}
          showHmrZones={showExecHmrZones}
          showNewsMarkers={showExecNewsMarkers}
          showRolloverZones={showExecRolloverZones}
          onToggleHmrZones={handleToggleExecHmrZones}
          onToggleNewsMarkers={handleToggleExecNewsMarkers}
          onToggleRolloverZones={handleToggleExecRolloverZones}
          onClose={handleCloseExecutionOverlay}
        />
      )}

      {/* Modular Quant: Volatility Regime, Yang-Zhang Cone & ADR Exhaustion Ribbon (Module #3) */}
      {showChartOptions && isRegimeConeActive && (
        <ForexRegimeBar
          data={activeRegimeConeData}
          loading={loadingRegimeCone}
          horizonBars={regimeHorizonBars}
          showCone={showRegConeEnvelope}
          showAdrRails={showRegAdrRails}
          onHorizonChange={setRegimeHorizonBars}
          onToggleCone={handleToggleRegConeEnvelope}
          onToggleAdrRails={handleToggleRegAdrRails}
          onClose={handleCloseRegimeCone}
        />
      )}

      {/* Modular Quant: Spread-Toxicity, VPIN & LP Quote-Skew Radar Ribbon (Module #4) */}
      {showChartOptions && isToxicityVpinActive && (
        <ForexToxicityBar
          data={
            activeToxicityVpinData
              ? { ...activeToxicityVpinData, summary: liveToxicitySummary || activeToxicityVpinData.summary }
              : null
          }
          loading={loadingToxicityVpin}
          bucketSize={toxicityBucketSize}
          showVacuumZones={showToxVacuumZones}
          showThermalStrip={showToxThermalStrip}
          showSkewPulse={showToxSkewPulse}
          onBucketSizeChange={setToxicityBucketSize}
          onToggleVacuumZones={handleToggleToxVacuumZones}
          onToggleThermalStrip={handleToggleToxThermalStrip}
          onToggleSkewPulse={handleToggleToxSkewPulse}
          onClose={handleCloseToxicityVpin}
        />
      )}

      {/* Modular Quant: Hawkes Tick-Intensity & Hidden Iceberg Detector Ribbon (Module #5) */}
      {showChartOptions && isHawkesIcebergActive && (
        <ForexHawkesBar
          data={
            activeHawkesIcebergData
              ? { ...activeHawkesIcebergData, summary: liveHawkesSummary || activeHawkesIcebergData.summary }
              : null
          }
          loading={loadingHawkesIceberg}
          sensitivity={hawkesSensitivity}
          showMarkers={showHawkesMarkers}
          showIntensityStrip={showHawkesIntensityStrip}
          showLivePill={showHawkesLivePill}
          onSensitivityChange={setHawkesSensitivity}
          onToggleMarkers={handleToggleHawkesMarkers}
          onToggleIntensityStrip={handleToggleHawkesIntensityStrip}
          onToggleLivePill={handleToggleHawkesLivePill}
          onClose={handleCloseHawkesIceberg}
        />
      )}

      {/* Modular Quant: Auto SMT Divergence, Synthetic Fair-Value & 8-Currency Strength Matrix (Module #6) */}
      {showChartOptions && isCrossPairSmtActive && (
        <ForexCurrencyStrengthBar
          data={activeCrossPairSmtData}
          loading={loadingCrossPairSmt}
          pivotLen={smtPivotLen}
          showSmtLines={showSmtLines}
          showSyntheticCurve={showSmtSyntheticCurve}
          onPivotLenChange={setSmtPivotLen}
          onToggleSmtLines={handleToggleSmtLines}
          onToggleSyntheticCurve={handleToggleSmtSyntheticCurve}
          onSelectSymbol={setSymbol}
          onClose={handleCloseCrossPairSmt}
        />
      )}

      {/* Modular Quant: Bookmap-Style Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap (Module #7) */}
      {showChartOptions && isLiquidityHeatmapActive && (
        <ForexLiquidityHeatmapBar
          data={activeLiquidityHeatmapData}
          liveSpotPrice={currentTick?.mid ?? null}
          loading={loadingLiquidityHeatmap}
          intensity={heatmapIntensity}
          showHeatmap={showHeatmapThermal}
          showDepthProfile={showHeatmapDepth}
          showPools={showHeatmapPools}
          showFvgs={showHeatmapFvgs}
          onIntensityChange={setHeatmapIntensity}
          onToggleHeatmap={handleToggleHeatmapThermal}
          onToggleDepthProfile={handleToggleHeatmapDepth}
          onTogglePools={handleToggleHeatmapPools}
          onToggleFvgs={handleToggleHeatmapFvgs}
          onClose={handleCloseLiquidityHeatmap}
        />
      )}

      {/* Modular Quant: Live Account Execution Overlay — MFE/MAE & Slippage Quant Analyzer (Module #8) */}
      {showChartOptions && isExecutionReplayActive && (
        <ForexExecutionReplayBar
          data={activeExecutionAnalyticsData}
          loading={loadingExecutionAnalytics}
          showMfeMae={showReplayMfeMae}
          onToggleMfeMae={handleToggleReplayMfeMae}
          showSltp={showReplaySltp}
          onToggleSltp={handleToggleReplaySltp}
          includePaper={replayIncludePaper}
          onToggleIncludePaper={handleToggleReplayIncludePaper}
          onRefresh={handleRefreshExecutionReplay}
          onClose={handleCloseExecutionReplay}
        />
      )}

      {/* Main Responsive Terminal Workspace:
          - Mobile/Tablet (< lg): Chart ON TOP -> Quick Trade Bar -> Watchlist (Arrow Collapsible) -> Positions Dock
          - Desktop (lg+): Left Watchlist Rail (Arrow Collapsible) + Right Chart Stage + Bottom Positions Dock */}
      <div
        className={`flex-1 min-h-0 flex flex-col gap-3 ${
          showWatchlist
            ? 'lg:grid lg:grid-cols-[288px_minmax(0,1fr)] xl:grid-cols-[308px_minmax(0,1fr)] lg:grid-rows-[minmax(360px,1fr)_auto]'
            : 'lg:flex lg:flex-col'
        }`}
      >
        {/* 1. Primary Chart Stage (Supports true Chart-Only Fullscreen Mode!) */}
        <section
          className={
            isChartFullscreen
              ? 'fixed inset-0 z-[9500] h-[100dvh] w-screen bg-white dark:bg-[#050811] flex flex-col overflow-hidden'
              : `h-[380px] sm:h-[450px] lg:h-auto lg:min-h-[380px] xl:min-h-[460px] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden relative bg-white dark:bg-[#050811] shadow-sm dark:shadow-[0_18px_42px_-20px_rgba(0,0,0,0.9)] ${
                  showWatchlist ? 'lg:col-start-2 lg:row-start-1' : 'lg:flex-1'
                }`
          }
        >
          {/* Dedicated Slim Fullscreen Chart Control Bar */}
          {isChartFullscreen && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#070b14] overflow-x-auto hide-scrollbar">
              <div className="flex items-center gap-2 shrink-0">
                <ForexSymbolSelector
                  broker={broker}
                  symbol={symbol}
                  instruments={instruments}
                  ticksBySymbol={ticksBySymbol}
                  onBrokerChange={handleBrokerChange}
                  onSymbolChange={setSymbol}
                />

                <ForexTimeframeSelector
                  timeframe={timeframe}
                  onTimeframeChange={setTimeframe}
                />

                <ForexIndicatorsDropdown
                  showVolume={showVolume}
                  onToggleVolume={handleToggleVolume}
                  showEma={showEma}
                  onToggleEma={handleToggleEma}
                  showFootprint={isFootprintActive}
                  onToggleFootprint={handleToggleFootprint}
                  showSessionVwap={isSessionVwapActive}
                  onToggleSessionVwap={handleToggleSessionVwap}
                  showExecutionOverlay={isExecutionOverlayActive}
                  onToggleExecutionOverlay={handleToggleExecutionOverlay}
                  showRegimeCone={isRegimeConeActive}
                  onToggleRegimeCone={handleToggleRegimeCone}
                  showToxicityVpin={isToxicityVpinActive}
                  onToggleToxicityVpin={handleToggleToxicityVpin}
                  showHawkesIceberg={isHawkesIcebergActive}
                  onToggleHawkesIceberg={handleToggleHawkesIceberg}
                  showCrossPairSmt={isCrossPairSmtActive}
                  onToggleCrossPairSmt={handleToggleCrossPairSmt}
                  showLiquidityHeatmap={isLiquidityHeatmapActive}
                  onToggleLiquidityHeatmap={handleToggleLiquidityHeatmap}
                  showExecutionReplay={isExecutionReplayActive}
                  onToggleExecutionReplay={handleToggleExecutionReplay}
                />

                {!isTradingViewMode && (
                  <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                    {CHART_STYLE_OPTIONS.map(([styleId, label]) => (
                      <button
                        key={styleId}
                        type="button"
                        onClick={() => handleSelectChartStyle(styleId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer ${
                          chartStyle === styleId
                            ? 'bg-amber-500/20 dark:bg-[#D4AF37]/25 text-amber-800 dark:text-[#D4AF37] border border-amber-500/45 dark:border-[#D4AF37]/40'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white border border-transparent'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {isFootprintActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {(
                        [
                          ['bid_ask', 'B×A'],
                          ['delta', 'Δ'],
                          ['profile', 'VP'],
                        ] as [ForexFootprintDisplayMode, string][]
                      ).map(([mId, mLabel]) => (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => setFootprintDisplayMode(mId)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            footprintDisplayMode === mId
                              ? 'bg-amber-500 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {mLabel}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleFpNakedPocs}
                      title="Toggle Naked POC Rays"
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showFpNakedPocs
                          ? 'bg-amber-500/15 dark:bg-[#D4AF37]/20 border-amber-500/45 dark:border-[#D4AF37]/45 text-amber-800 dark:text-[#D4AF37]'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      nPOC
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleFpDivergence}
                      title="Toggle Delta Divergence Arrows"
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showFpDivergence
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Div
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleFpInspector}
                      title="Toggle Draggable Candle Inspector HUD"
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showFpInspector
                          ? 'bg-violet-500/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={handleZoomClusterView}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-gradient-to-r from-[#D4AF37] to-amber-500 text-slate-950 text-[10px] font-mono font-black whitespace-nowrap cursor-pointer"
                    >
                      <ZoomIn className="w-3 h-3" />
                      <span>Zoom</span>
                    </button>
                  </>
                )}

                {isSessionVwapActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {(
                        [
                          ['session', 'Sess'],
                          ['daily', 'Day'],
                          ['weekly', 'Wk'],
                        ] as [ForexVwapAnchorMode, string][]
                      ).map(([aId, aLabel]) => (
                        <button
                          key={aId}
                          type="button"
                          onClick={() => setSessionVwapAnchor(aId)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            sessionVwapAnchor === aId
                              ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {aLabel}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleSvBands}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showSvBands
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-[#F5D061]'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      ±2σ
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleSvIbBoxes}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showSvIbBoxes
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      IB
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleSvLiqRails}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showSvLiqRails
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Liq
                    </button>
                  </>
                )}

                {isExecutionOverlayActive && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleExecHmrZones}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showExecHmrZones
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      HMR
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleExecNewsMarkers}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showExecNewsMarkers
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      News
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleExecRolloverZones}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showExecRolloverZones
                          ? 'bg-violet-500/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Swap
                    </button>
                  </>
                )}

                {isRegimeConeActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {[8, 16, 24].map((hb) => (
                        <button
                          key={hb}
                          type="button"
                          onClick={() => setRegimeHorizonBars(hb)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            regimeHorizonBars === hb
                              ? 'bg-violet-600 dark:bg-violet-500 text-white'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {hb}b
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleRegAdrRails}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showRegAdrRails
                          ? 'bg-violet-500/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      ADR
                    </button>
                  </>
                )}

                {isToxicityVpinActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {[25, 50, 100].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setToxicityBucketSize(sz)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            toxicityBucketSize === sz
                              ? 'bg-rose-600 dark:bg-rose-500 text-white'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {sz}t
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleToxVacuumZones}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showToxVacuumZones
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Vacuum
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleToxThermalStrip}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showToxThermalStrip
                          ? 'bg-orange-500/15 border-orange-500/45 text-orange-700 dark:text-orange-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Strip
                    </button>
                  </>
                )}

                {isHawkesIcebergActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {(
                        [
                          ['fast', 'Fast'],
                          ['balanced', 'Bal'],
                          ['smooth', 'Smth'],
                        ] as [ForexHawkesSensitivity, string][]
                      ).map(([sId, sLabel]) => (
                        <button
                          key={sId}
                          type="button"
                          onClick={() => setHawkesSensitivity(sId)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            hawkesSensitivity === sId
                              ? 'bg-cyan-600 dark:bg-cyan-500 text-white dark:text-slate-950'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {sLabel}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleHawkesMarkers}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showHawkesMarkers
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Iceberg
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleHawkesIntensityStrip}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showHawkesIntensityStrip
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      λ Strip
                    </button>
                  </>
                )}

                {isCrossPairSmtActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {[2, 3, 5].map((pl) => (
                        <button
                          key={pl}
                          type="button"
                          onClick={() => setSmtPivotLen(pl)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            smtPivotLen === pl
                              ? 'bg-indigo-600 dark:bg-indigo-500 text-white'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          P{pl}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleSmtLines}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showSmtLines
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      SMT
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleSmtSyntheticCurve}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showSmtSyntheticCurve
                          ? 'bg-indigo-500/15 border-indigo-500/45 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      FV
                    </button>
                  </>
                )}

                {isLiquidityHeatmapActive && (
                  <>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10">
                      {(
                        [
                          ['subtle', 'Low'],
                          ['medium', 'Med'],
                          ['vivid', 'Viv'],
                        ] as [ForexHeatmapIntensity, string][]
                      ).map(([hId, hLabel]) => (
                        <button
                          key={hId}
                          type="button"
                          onClick={() => setHeatmapIntensity(hId)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            heatmapIntensity === hId
                              ? 'bg-amber-600 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {hLabel}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleHeatmapPools}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showHeatmapPools
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Pools
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleHeatmapFvgs}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showHeatmapFvgs
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      FVG
                    </button>
                  </>
                )}

                {isExecutionReplayActive && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleReplayMfeMae}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showReplayMfeMae
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      MFE/MAE
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleReplaySltp}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                        showReplaySltp
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-[#D4AF37]'
                          : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      SL/TP
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenManualTrade}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-[10px] font-mono font-bold cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Trade</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleChartFullscreen}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[10px] font-mono font-bold cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Exit Fullscreen</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 relative flex flex-col">
            {loadingChart && !isTradingViewMode && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-white/95 dark:bg-black/80 border border-slate-200 dark:border-white/15 text-[10px] font-mono text-amber-700 dark:text-[#D4AF37] shadow-sm">
                Loading {broker.toUpperCase()} {symbol} candles...
              </div>
            )}
            {isTradingViewMode ? (
              <TradingViewWidget
                symbol={symbol.replace('/', '')}
                interval={timeframe}
                exchange={
                  symbol.startsWith('BTC/') || symbol.startsWith('ETH/')
                    ? 'COINBASE'
                    : TV_EXCHANGE_MAP[broker.toLowerCase()] || 'FX_IDC'
                }
                theme={theme}
              />
            ) : (
              <ForexChartCanvas
                broker={broker}
                symbol={symbol}
                timeframe={timeframe}
                chartStyle={chartStyle}
                candles={candles}
                isLiveBrokerCandles={isLiveBrokerCandles}
                liveTick={currentTick}
                openPositions={positions}
                showVolume={showVolume}
                showEma={showEma}
                showBidAskLines={showBidAskLines}
                showSessions={showSessions}
                showOffDayGaps={showOffDayGaps}
                showFootprint={isFootprintActive}
                footprintData={activeFootprintData}
                footprintDisplayMode={footprintDisplayMode}
                footprintImbalanceRatio={footprintImbRatio}
                showFootprintSessionProfile={showFpSessionProfile}
                showFootprintStackedZones={showFpStackedZones}
                showFootprintNakedPocs={showFpNakedPocs}
                showFootprintDivergence={showFpDivergence}
                showFootprintAbsorption={showFpAbsorption}
                showFootprintInspector={showFpInspector}
                showFootprintDeltaStrip={showFpDeltaStrip}
                showSessionVwap={isSessionVwapActive}
                sessionVwapData={activeSessionVwapData}
                showSessionVwapBands={showSvBands}
                showSessionVwapBoxes={showSvSessionBoxes}
                showSessionVwapIb={showSvIbBoxes}
                showSessionVwapRails={showSvLiqRails}
                showExecutionOverlay={isExecutionOverlayActive}
                executionOverlayData={activeExecutionOverlayData}
                showExecHmrZones={showExecHmrZones}
                showExecNewsMarkers={showExecNewsMarkers}
                showExecRolloverZones={showExecRolloverZones}
                showRegimeCone={isRegimeConeActive}
                regimeConeData={activeRegimeConeData}
                showRegimeConeEnvelope={showRegConeEnvelope}
                showRegimeAdrRails={showRegAdrRails}
                showToxicityVpin={isToxicityVpinActive}
                toxicityVpinData={activeToxicityVpinData}
                showToxVacuumZones={showToxVacuumZones}
                showToxThermalStrip={showToxThermalStrip}
                showToxSkewPulse={showToxSkewPulse}
                showHawkesIceberg={isHawkesIcebergActive}
                hawkesIcebergData={activeHawkesIcebergData}
                hawkesSensitivity={hawkesSensitivity}
                showHawkesMarkers={showHawkesMarkers}
                showHawkesIntensityStrip={showHawkesIntensityStrip}
                showHawkesLivePill={showHawkesLivePill}
                showCrossPairSmt={isCrossPairSmtActive}
                crossPairSmtData={activeCrossPairSmtData}
                showSmtLines={showSmtLines}
                showSmtSyntheticCurve={showSmtSyntheticCurve}
                showLiquidityHeatmap={isLiquidityHeatmapActive}
                liquidityHeatmapData={activeLiquidityHeatmapData}
                heatmapIntensity={heatmapIntensity}
                showHeatmapThermal={showHeatmapThermal}
                showHeatmapDepth={showHeatmapDepth}
                showHeatmapPools={showHeatmapPools}
                showHeatmapFvgs={showHeatmapFvgs}
                showExecutionReplay={isExecutionReplayActive}
                executionAnalyticsData={activeExecutionAnalyticsData}
                showReplayMfeMae={showReplayMfeMae}
                showReplaySltp={showReplaySltp}
                zoomClusterSignal={zoomClusterSignal}
                isChartFullscreen={isChartFullscreen}
                onToggleChartFullscreen={handleToggleChartFullscreen}
                onLiveFootprintSummary={handleLiveFootprintSummary}
                onLiveToxicitySummary={handleLiveToxicitySummary}
                onLiveHawkesSummary={handleLiveHawkesSummary}
                onLoadOlderCandles={handleLoadOlderCandles}
                onRegisterRawTickHandler={handleRegisterRawTickHandler}
              />
            )}
          </div>
        </section>

        {/* Mobile/Tablet Quick Execution & Account Action Bar (< lg, right under Chart) */}
        <section className="lg:hidden rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-2.5 flex flex-col gap-2 shadow-sm dark:shadow-none">
          {accountSnap && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.07] text-[10px] sm:text-[11px] font-mono tabular-nums">
              <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
                <span className="text-slate-500 dark:text-slate-400">
                  Bal <b className="text-slate-900 dark:text-white">${accountSnap.balance.toFixed(2)}</b>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Eq <b className="text-emerald-600 dark:text-emerald-400">${accountSnap.equity.toFixed(2)}</b>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  PnL{' '}
                  <b className={floatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {floatingPnl >= 0 ? '+' : ''}${floatingPnl.toFixed(2)}
                  </b>
                </span>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                  isSimMode
                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {accountSnap.is_simulated ? 'PAPER / SIM' : `${accountSnap.broker.toUpperCase()} LIVE`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleOpenManualTrade}
              className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-mono font-bold cursor-pointer active:scale-[0.98]"
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span>Trade</span>
            </button>
            <button
              type="button"
              onClick={handleOpenDeployBot}
              className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#D4AF37] text-slate-950 text-xs font-mono font-bold cursor-pointer active:scale-[0.98]"
            >
              <Bot className="w-3.5 h-3.5 shrink-0" />
              <span>FX Bot</span>
            </button>
            <button
              type="button"
              onClick={handleEmergencyStop}
              className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-mono font-bold cursor-pointer active:scale-[0.98]"
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>Halt Bots</span>
            </button>
          </div>
        </section>

        {/* 2. Watchlist Panel:
            - Mobile/Tablet (< lg): Always accessible; collapses to slim 1-line bar via small arrow button
            - Desktop (lg+): Shown as left rail when showWatchlist=true, hidden cleanly when collapsed */}
        <ForexWatchlistPanel
          broker={broker}
          symbol={symbol}
          instruments={instruments}
          corePairs={CORE_WATCHLIST_PAIRS}
          ticksBySymbol={ticksBySymbol}
          currentTick={currentTick}
          hmrPeriods={hmrPeriods}
          isSimulatedFeed={isSimulatedFeed}
          isCollapsed={!showWatchlist}
          onToggleCollapse={handleToggleWatchlist}
          onSelectSymbol={setSymbol}
          className={
            showWatchlist
              ? 'lg:col-start-1 lg:row-start-1 lg:row-span-2'
              : 'lg:hidden'
          }
        />

        {/* 3. Positions, Orders, Bots, Journal & HMR Dock */}
        <section className={showWatchlist ? 'lg:col-start-2 lg:row-start-2 min-w-0' : 'min-w-0'}>
          <ForexPositionsPanel
            broker={broker}
            brokerAccountId={activeBrokerAccount?.id}
            positions={positions}
            pendingOrders={pendingOrders}
            bots={bots}
            tradeHistory={tradeHistory}
            hmrPeriods={hmrPeriods}
            isCollapsed={!showPositions}
            onToggleCollapse={handleTogglePositions}
            onRefresh={() => {
              loadBrokerAndTerminalState();
              handleRefreshExecutionReplay();
            }}
          />
        </section>
      </div>

      {/* Desktop Floating Dock (hidden on mobile/tablet where inline action bar + toolbar are active) */}
      <div className="hidden lg:block">
        <ForexFloatingTools
          onOpenManualTrade={handleOpenManualTrade}
          onOpenDeployBot={handleOpenDeployBot}
          onEmergencyStop={handleEmergencyStop}
          showFootprint={isFootprintActive}
          onToggleFootprint={handleToggleFootprint}
          showSessionVwap={isSessionVwapActive}
          onToggleSessionVwap={handleToggleSessionVwap}
          showExecutionOverlay={isExecutionOverlayActive}
          onToggleExecutionOverlay={handleToggleExecutionOverlay}
          showRegimeCone={isRegimeConeActive}
          onToggleRegimeCone={handleToggleRegimeCone}
          showToxicityVpin={isToxicityVpinActive}
          onToggleToxicityVpin={handleToggleToxicityVpin}
          showHawkesIceberg={isHawkesIcebergActive}
          onToggleHawkesIceberg={handleToggleHawkesIceberg}
          showCrossPairSmt={isCrossPairSmtActive}
          onToggleCrossPairSmt={handleToggleCrossPairSmt}
          showLiquidityHeatmap={isLiquidityHeatmapActive}
          onToggleLiquidityHeatmap={handleToggleLiquidityHeatmap}
          showExecutionReplay={isExecutionReplayActive}
          onToggleExecutionReplay={handleToggleExecutionReplay}
          showEma={showEma}
          onToggleEma={handleToggleEma}
          showBidAskLines={showBidAskLines}
          onToggleBidAskLines={handleToggleBidAskLines}
          showSessions={showSessions}
          onToggleSessions={handleToggleSessions}
          showOffDayGaps={showOffDayGaps}
          onToggleOffDayGaps={handleToggleOffDayGaps}
        />
      </div>

      <ForexManualTradeModal
        isOpen={isManualTradeOpen}
        onClose={() => setIsManualTradeOpen(false)}
        broker={broker}
        symbol={symbol}
        liveTick={currentTick}
        toxicitySummary={isToxicityVpinActive ? liveToxicitySummary || activeToxicityVpinData?.summary || null : null}
        hawkesSummary={isHawkesIcebergActive ? liveHawkesSummary || activeHawkesIcebergData?.summary || null : null}
        smtSummary={isCrossPairSmtActive ? activeCrossPairSmtData?.summary || null : null}
        heatmapSummary={isLiquidityHeatmapActive ? activeLiquidityHeatmapData?.summary || null : null}
        executionAnalyticsSummary={isExecutionReplayActive ? activeExecutionAnalyticsData?.summary || null : null}
        accountBalance={accountSnap?.balance ?? 10000}
        brokerAccounts={brokerAccounts}
        selectedBrokerAccountId={activeBrokerAccount?.id}
        onOrderExecuted={() => {
          loadBrokerAndTerminalState();
          handleRefreshExecutionReplay();
        }}
      />

      <ForexDeployBotModal
        isOpen={isDeployBotOpen}
        onClose={() => setIsDeployBotOpen(false)}
        broker={broker}
        symbol={symbol}
        timeframe={timeframe}
        brokerAccounts={brokerAccounts}
        onDeploySuccess={() => loadBrokerAndTerminalState()}
      />

      <ForexBrokerModal
        isOpen={isBrokerModalOpen}
        onClose={() => setIsBrokerModalOpen(false)}
        accounts={brokerAccounts}
        onRefresh={loadBrokerAndTerminalState}
      />
    </div>
  );
};

export default ForexPairs;
