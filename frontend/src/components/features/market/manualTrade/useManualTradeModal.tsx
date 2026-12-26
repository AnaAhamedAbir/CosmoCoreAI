import React, { useState } from 'react';
import { X, ShieldAlert, Magnet } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { manualTradeService, ApiKey, FastBalanceResponse, FastPositionResponse, MlLivePreviewResponse } from '@/services/manualTradeService';
import { notificationService } from '@/services/notification';
import { mlModelsService } from '@/services/mlModelsService';
import { trainingStudioToolsService } from '@/services/trainingStudioToolsService';
import { CustomMLModel } from '@/types';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useLatencyGuard } from '@/context/LatencyGuardContext';
import { beginFloatingModalDrag, endFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { findBestWallsForTrade, OrderbookWall } from '@/utils/liquidityWallMagnet';
import { calculateRiskBasedPositionSize, calculateTradePnlAndRRPreview } from '@/utils/riskAndPnlCalculator';
import { calculateTradeFeeBreakdown } from '@/utils/tradeFeeCalculator';
import { useTradingFeeProfile } from '@/hooks/useTradingFeeProfile';
import { DEFAULT_TP_LADDER, TpLadderTier, resolveLadderTierPrice } from '../MultiTpLadderPanel';
import { publishDraftBracketState, subscribeDraftBracketChartPatch, normalizeDraftSymbol } from '@/utils/draftBracketBus';
import type { ManualTradeModalProps, AvailablePair } from './types';

export const useManualTradeModal = ({
  symbol,
  currentPrice,
  activePairId,
  availablePairs,
  orderbookWalls,
  onSelectPair,
  onApiKeyChange,
  clickedPrice,
  openTrigger,
  closeTrigger,
  buttonSize = 'md',
  onClose,
  onOpenChange,
  onChartDragBracketStart,
  onChartDragBracketMove,
  onChartDragBracketEnd
}: ManualTradeModalProps) => {
  const { isThermalGuardActive, timings } = useDeviceProfile();
  const {
    shouldWarn: isLatencyWarning,
    shouldProtect: isLatencyGuarded,
    severity: latencySeverity,
    reasons: latencyReasons,
    confirmIfHighLatency,
  } = useLatencyGuard();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(true);
  const [feeEstimatorEnabled, setFeeEstimatorEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_fee_estimator_enabled_v1');
      if (saved !== null) return saved === 'true';
    } catch { }
    return true;
  });
  const [wallMagnetPanelEnabled, setWallMagnetPanelEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_panel_enabled_v1');
      if (saved !== null) return saved === 'true';
    } catch { }
    return false;
  });
  const [hudDrawer, setHudDrawer] = useState<'none' | 'force' | 'ai' | 'wall' | 'leverage' | 'brackets' | 'prefs'>('none');
  const [showFuturesPopover, setShowFuturesPopover] = useState(false);
  const [activeTerminalTab, setActiveTerminalTab] = useState<'order' | 'brackets' | 'ai' | 'orders'>('order');
  const [submittingSide, setSubmittingSide] = useState<'Buy' | 'Sell' | null>(null);
  const [activeSymbol, setActiveSymbol] = useState<string>(symbol);
  const [selectedPairId, setSelectedPairId] = useState<string>(activePairId || '');

  React.useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  // Floating Modal Drag Position State (Zero-React-Re-render Direct GPU Transform Pattern)
  // Dedicated independent positions for Minimized Quick-Trade Cyber-HUD and Full Terminal Modal
  const [hudPos, setHudPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('cosmo_manual_trade_hud_pos_v2');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') return parsed;
        }
      } catch { }
    }
    const winH = typeof window !== 'undefined' ? window.innerHeight : 1080;
    return { x: 20, y: Math.max(8, winH - 104 - 180) };
  });

  const [modalPos, setModalPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('cosmo_manual_trade_full_pos_v2');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') return parsed;
        }
      } catch { }
    }
    const winH = typeof window !== 'undefined' ? window.innerHeight : 1080;
    return { x: 20, y: Math.max(16, winH - 104 - 778) };
  });

  const hasUserDraggedHudRef = React.useRef<boolean>(
    typeof window !== 'undefined' ? Boolean(localStorage.getItem('cosmo_manual_trade_hud_pos_v2')) : false
  );

  const hasUserDraggedModalRef = React.useRef<boolean>(
    typeof window !== 'undefined' ? Boolean(localStorage.getItem('cosmo_manual_trade_full_pos_v2')) : false
  );

  const dragRef = React.useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    currentX: 0,
    currentY: 0,
    minX: 6,
    maxX: 1500,
    minY: 4,
    maxY: 1000
  });
  const modalContainerRef = React.useRef<HTMLDivElement>(null);

  // Interactive Drag-to-Chart TP / SL / Order State (for Touch & Mouse)
  const [activeDragLine, setActiveDragLine] = useState<{
    type: 'tp' | 'sl' | 'buy' | 'sell' | 'peg_buy' | 'peg_sell';
    currentPrice: number;
    pointerPos: { x: number; y: number };
  } | null>(null);

  const activeDragLineRef = React.useRef<{
    type: 'tp' | 'sl' | 'buy' | 'sell' | 'peg_buy' | 'peg_sell';
    pointerId: number;
    isDragging: boolean;
  } | null>(null);
  const activeDragCleanupRef = React.useRef<(() => void) | null>(null);

  // Sync internal activeSymbol and selectedPairId whenever parent props update
  React.useEffect(() => {
    if (symbol) {
      setActiveSymbol(symbol);
    }
  }, [symbol]);

  React.useEffect(() => {
    if (activePairId) {
      setSelectedPairId(activePairId);
    }
  }, [activePairId]);

  const activePair =
    (selectedPairId ? availablePairs?.find(p => p.id === selectedPairId) : undefined) ||
    availablePairs?.find(p => p.symbol === activeSymbol);
  const effectiveCurrentPrice = (activePair?.price && activePair.price > 0)
    ? activePair.price
    : (activeSymbol === symbol ? currentPrice : (activePair?.price || currentPrice || 0));

  const handleSelectPair = (pair: AvailablePair) => {
    setSelectedPairId(pair.id);
    setActiveSymbol(pair.symbol);
    if (pair.price && pair.price > 0) {
      setLimitPrice(pair.price.toString());
    }
    onSelectPair?.(pair);
  };

  const formatDisplayPrice = (val: number | undefined | null) => {
    if (!val || val <= 0) return '';
    if (val >= 1000) return val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (val >= 1) return val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    if (val >= 0.0001) return val.toFixed(4);
    return val.toFixed(6);
  };

  const [orderType, setOrderType] = useState<'Market' | 'Limit' | 'SmartPeg'>('Limit');
  const [smartPegMaxDev, setSmartPegMaxDev] = useState<number>(5.0);
  const [smartPegAnchorPrice, setSmartPegAnchorPrice] = useState<string>('');
  const [smartPegStrategy, setSmartPegStrategy] = useState<'bbo' | 'inside_spread' | 'wall_aware'>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_magnet_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (p?.pegStrategy === 'bbo' || p?.pegStrategy === 'inside_spread' || p?.pegStrategy === 'wall_aware') {
          return p.pegStrategy;
        }
      }
    } catch { }
    return 'bbo';
  });
  const [smartPegWallMultiplier, setSmartPegWallMultiplier] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_magnet_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p?.wallMultiplier === 'number' && p.wallMultiplier >= 1.1) return p.wallMultiplier;
      }
    } catch { }
    return 2.5;
  });
  const [smartPegFrontRunTicks, setSmartPegFrontRunTicks] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_magnet_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p?.frontRunTicks === 'number' && p.frontRunTicks >= 1) return p.frontRunTicks;
      }
    } catch { }
    return 1;
  });
  const [smartPegAntiSpoof, setSmartPegAntiSpoof] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_magnet_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p?.antiSpoof === 'boolean') return p.antiSpoof;
      }
    } catch { }
    return true;
  });
  const [wallMagnetEnabled, setWallMagnetEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_wall_magnet_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p?.wallMagnetEnabled === 'boolean') return p.wallMagnetEnabled;
      }
    } catch { }
    return false;
  });
  const [fetchedWalls, setFetchedWalls] = useState<OrderbookWall[]>([]);
  const [isFetchingWalls, setIsFetchingWalls] = useState<boolean>(false);
  const [isShiftPressed, setIsShiftPressed] = useState<boolean>(false);
  const [size, setSize] = useState<string>('');
  const [selectedPercent, setSelectedPercent] = useState<string | null>('100%');
  const [leverage, setLeverage] = useState<number>(25);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedApi, setSelectedApi] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const savedId = localStorage.getItem('cosmo_manual_selected_api_v1');
      if (savedId) return savedId;
      const cachedKeys = localStorage.getItem('cosmo_manual_api_keys_cache_v1');
      if (cachedKeys) {
        const parsed = JSON.parse(cachedKeys);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.id !== undefined) {
          return String(parsed[0].id);
        }
      }
    } catch { }
    return '';
  });
  const [apiKeys, setApiKeys] = useState<ApiKey[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const cachedKeys = localStorage.getItem('cosmo_manual_api_keys_cache_v1');
      if (cachedKeys) {
        const parsed = JSON.parse(cachedKeys);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });
  const readCachedBalance = React.useCallback((apiId: string, sym: string): FastBalanceResponse | null => {
    if (!apiId || !sym || typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('cosmo_manual_balance_cache_v1');
      if (!raw) return null;
      const map = JSON.parse(raw);
      return (map && map[`${apiId}:${sym}`]) || null;
    } catch {
      return null;
    }
  }, []);
  const writeCachedBalance = React.useCallback((apiId: string, sym: string, data: FastBalanceResponse) => {
    if (!apiId || !sym || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('cosmo_manual_balance_cache_v1');
      const map = raw ? JSON.parse(raw) : {};
      const keys = Object.keys(map);
      if (keys.length >= 25) {
        delete map[keys[0]];
      }
      map[`${apiId}:${sym}`] = data;
      localStorage.setItem('cosmo_manual_balance_cache_v1', JSON.stringify(map));
    } catch { }
  }, []);
  const [balanceData, setBalanceData] = useState<FastBalanceResponse | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const savedId = localStorage.getItem('cosmo_manual_selected_api_v1') || (() => {
        const ck = localStorage.getItem('cosmo_manual_api_keys_cache_v1');
        const p = ck ? JSON.parse(ck) : null;
        return Array.isArray(p) && p[0]?.id !== undefined ? String(p[0].id) : '';
      })();
      if (!savedId) return null;
      const raw = localStorage.getItem('cosmo_manual_balance_cache_v1');
      const map = raw ? JSON.parse(raw) : null;
      return (map && map[`${savedId}:${symbol}`]) || null;
    } catch {
      return null;
    }
  });
  const [isLoadingBalance, setIsLoadingBalance] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tradeSide, setTradeSide] = useState<'Buy' | 'Sell'>('Sell');
  const [marginMode, setMarginMode] = useState<'cross' | 'isolated'>('isolated');
  const [reduceOnly, setReduceOnly] = useState<boolean>(false);
  const [isAutoLimit, setIsAutoLimit] = useState<boolean>(true);
  const [limitPostOnly, setLimitPostOnly] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_limit_post_only_v1');
      if (saved !== null) return saved === 'true';
    } catch { }
    return true;
  });
  const [positionData, setPositionData] = useState<FastPositionResponse | null>(null);
  const [isLoadingPosition, setIsLoadingPosition] = useState(false);
  const [tpConfig, setTpConfig] = useState({
    enabled: true,
    mode: 'price' as 'percentage' | 'price' | 'absolute' | 'atr',
    value: '15',
    orderType: 'Limit' as 'Limit' | 'Market',
    timeoutMins: 0
  });
  const [multiTpEnabled, setMultiTpEnabled] = useState<boolean>(false);
  const [tpLadder, setTpLadder] = useState<TpLadderTier[]>(() =>
    DEFAULT_TP_LADDER.map((t) => ({ ...t }))
  );
  const [isDeployingLadder, setIsDeployingLadder] = useState<boolean>(false);
  const [draftPreviewArmed, setDraftPreviewArmed] = useState<boolean>(true);
  const [slConfig, setSlConfig] = useState({
    enabled: false,
    type: 'smart_chase' as 'fixed' | 'trailing' | 'smart_chase' | 'trailing_chase',
    mode: 'price' as 'percentage' | 'price' | 'absolute' | 'atr',
    value: '0.0002',
    atrPeriod: 10,
    atrMultiplier: 2.0,
    atrTimeframe: '15m',
    timeoutMins: 0,
    smartChaseDeviationPct: 5.0,
    smartChaseDelayMs: 1500,
    smartChaseMaxAttempts: 10000,
    smartChaseMode: 'dynamic_bbo' as 'dynamic_bbo' | 'interval',
    smartChaseTriggerSource: 'bid_ask' as 'last' | 'bid_ask',
    smartChasePegStrategy: 'bbo' as 'bbo' | 'inside_spread' | 'wall_aware',
    smartChaseWallMultiplier: 2.5,
    autoBreakevenEnabled: false,
    autoBreakevenTriggerPct: 1.0,
    autoBreakevenBufferPct: 0.05,
    antiWickMode: 'instant' as 'instant' | 'dwell' | 'candle_close',
    antiWickDwellSeconds: 3,
    antiWickTimeframe: '1m' as '1m' | '3m' | '5m' | '15m',
    antiWickDisasterPct: 2.0,
  });
  const [sizingMode, setSizingMode] = useState<'standard' | 'risk_usd' | 'risk_pct'>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_risk_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (p?.sizingMode === 'standard' || p?.sizingMode === 'risk_usd' || p?.sizingMode === 'risk_pct') {
          return p.sizingMode;
        }
      }
    } catch { }
    return 'standard';
  });
  const [riskAmountInput, setRiskAmountInput] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('cosmo_manual_risk_cfg_v1');
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p?.riskAmountInput === 'string' && p.riskAmountInput) return p.riskAmountInput;
      }
    } catch { }
    return '10';
  });
  const [mlLivePreview, setMlLivePreview] = useState<MlLivePreviewResponse | null>(null);
  const [isMovingBreakeven, setIsMovingBreakeven] = useState<boolean>(false);
  const [useNativeTpSl, setUseNativeTpSl] = useState<boolean>(false);
  const [activeBrackets, setActiveBrackets] = useState<any[]>([]);
  const [openLimitOrders, setOpenLimitOrders] = useState<any[]>([]);
  const [selectedForceOrderId, setSelectedForceOrderId] = useState<string>('all');
  const userChoseAllForceRef = React.useRef<boolean>(false);
  const openOrdersPollTickRef = React.useRef<number>(0);
  const [isStoppingChase, setIsStoppingChase] = useState(false);
  const [isStoppingPeg, setIsStoppingPeg] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [isCancellingAll, setIsCancellingAll] = useState(false);
  const [isClosingPosition, setIsClosingPosition] = useState(false);
  const [emergencyMode, setEmergencyMode] = useState<'limit_maker' | 'market'>('limit_maker');
  const [isEmergencySubmitting, setIsEmergencySubmitting] = useState(false);
  const [emergencySubmittingSide, setEmergencySubmittingSide] = useState<'Buy' | 'Sell' | null>(null);
  const [isTelegramConnected, setIsTelegramConnected] = useState<boolean | null>(null);

  React.useEffect(() => {
    notificationService.getSettings()
      .then(s => {
        const active = Boolean(s && s.is_enabled && s.alert_manual_trade !== false && s.telegram_chat_id && (s.use_master_bot || s.telegram_bot_token));
        setIsTelegramConnected(active);
      })
      .catch(() => setIsTelegramConnected(false));
  }, []);

  // Binance Native Iceberg state (Spot Limit only)
  const [isIceberg, setIsIceberg] = useState<boolean>(true);
  const [icebergMode, setIcebergMode] = useState<'percent' | 'qty'>('qty');
  const [icebergPercent, setIcebergPercent] = useState<string>('20');
  const [icebergCustomQty, setIcebergCustomQty] = useState<string>('250');

  // L2 Machine Learning Filter state (from ML Registry)
  const [mlModels, setMlModels] = useState<CustomMLModel[]>([]);
  const [isLoadingMlModels, setIsLoadingMlModels] = useState<boolean>(false);
  const [pinnedModelId, setPinnedModelId] = useState<string | null>(null);
  const hasManualMlOverrideRef = React.useRef<boolean>(false);
  const [mlFilterConfig, setMlFilterConfig] = useState({
    enabled: false,
    modelId: '',
    executionMode: 'basic' as 'basic' | 'advanced',
    bullishThreshold: 0.50,
    bearishThreshold: 0.50,
    autoThreshold: true
  });
  const [aiRejectNotice, setAiRejectNotice] = useState<{
    side: string;
    symbol: string;
    modelName: string;
    directionLabel: string;
    calibratedProb: number;
    rawProb?: number | null;
    threshold: number;
    oppositeLabel: string;
    oppositeProb: number;
    flowLabel?: string | null;
    flowPct?: number | null;
    l2Label?: string | null;
    l2Pct?: number | null;
    tpHitEst?: number | null;
    reason: string;
    summary: string;
    timestamp: string;
  } | null>(null);

  const triggerAiShieldRejection = React.useCallback((rawObjOrMsg: any, fallbackSide: string = 'BUY') => {
    let notice: NonNullable<typeof aiRejectNotice>;
    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    if (rawObjOrMsg && typeof rawObjOrMsg === 'object' && (rawObjOrMsg.rejected_by_ai || rawObjOrMsg.status === 'rejected_by_ai')) {
      const sideStr = String(rawObjOrMsg.side || fallbackSide).toUpperCase();
      notice = {
        side: sideStr,
        symbol: String(rawObjOrMsg.symbol || activeSymbol),
        modelName: String(rawObjOrMsg.model_name || 'AI Filter Model'),
        directionLabel: String(rawObjOrMsg.direction_label || (sideStr === 'BUY' ? 'Bullish' : 'Bearish')),
        calibratedProb: Number(rawObjOrMsg.calibrated_prob ?? 0),
        rawProb: rawObjOrMsg.raw_prob !== undefined && rawObjOrMsg.raw_prob !== null ? Number(rawObjOrMsg.raw_prob) : null,
        threshold: Number(rawObjOrMsg.threshold ?? 50),
        oppositeLabel: String(rawObjOrMsg.opposite_label || (sideStr === 'BUY' ? 'Bearish' : 'Bullish')),
        oppositeProb: Number(rawObjOrMsg.opposite_prob ?? 0),
        flowLabel: rawObjOrMsg.flow_label || null,
        flowPct: rawObjOrMsg.flow_pct !== undefined && rawObjOrMsg.flow_pct !== null ? Number(rawObjOrMsg.flow_pct) : null,
        l2Label: rawObjOrMsg.l2_label || null,
        l2Pct: rawObjOrMsg.l2_pct !== undefined && rawObjOrMsg.l2_pct !== null ? Number(rawObjOrMsg.l2_pct) : null,
        tpHitEst: rawObjOrMsg.tp_hit_est !== undefined && rawObjOrMsg.tp_hit_est !== null ? Number(rawObjOrMsg.tp_hit_est) : null,
        reason: String(rawObjOrMsg.reason || 'Unfavorable market microstructure detected'),
        summary: String(rawObjOrMsg.summary || rawObjOrMsg.message || ''),
        timestamp: nowStr
      };
    } else {
      const msg = String(rawObjOrMsg || '');
      const sideMatch = msg.match(/Denied\s+(BUY|SELL)/i);
      const sideStr = sideMatch ? sideMatch[1].toUpperCase() : fallbackSide.toUpperCase();
      const modelMatch = msg.match(/'([^']+)'/);
      const calMatch = msg.match(/(?:Calibrated\s+)?(Bullish|Bearish|Score):\s*([\d.]+)%/i);
      const rawMatch = msg.match(/Raw(?:\s+Uncalibrated)?:\s*([\d.]+)%/i);
      const threshMatch = msg.match(/Threshold\s*([\d.]+)%/i);
      const oppMatch = msg.match(/\[(Bullish|Bearish):\s*([\d.]+)%/i);
      const flowMatch = msg.match(/(Flow\s+(?:Bull|Bear)):\s*([\d.]+)%/i);
      const l2Match = msg.match(/(L2\s+(?:Bid|Ask)):\s*([\d.]+)%/i);
      const tpHitMatch = msg.match(/TP\s+Hit\s+Est:\s*([\d.]+)%/i);
      const reasonParts = msg.split('|').map(s => s.trim());
      const lastReason = reasonParts.length > 1 ? reasonParts[reasonParts.length - 1].replace(/\)\.?$/, '').replace(/\]\.?$/, '') : msg;

      const calVal = calMatch ? parseFloat(calMatch[2]) : 0;
      const oppVal = oppMatch ? parseFloat(oppMatch[2]) : Math.max(0, Number((100 - calVal).toFixed(1)));

      notice = {
        side: sideStr,
        symbol: activeSymbol,
        modelName: modelMatch ? modelMatch[1] : 'AI Filter Model',
        directionLabel: calMatch ? calMatch[1] : (sideStr === 'BUY' ? 'Bullish' : 'Bearish'),
        calibratedProb: calVal,
        rawProb: rawMatch ? parseFloat(rawMatch[1]) : null,
        threshold: threshMatch ? parseFloat(threshMatch[1]) : 50,
        oppositeLabel: oppMatch ? oppMatch[1] : (sideStr === 'BUY' ? 'Bearish' : 'Bullish'),
        oppositeProb: oppVal,
        flowLabel: flowMatch ? flowMatch[1] : null,
        flowPct: flowMatch ? parseFloat(flowMatch[2]) : null,
        l2Label: l2Match ? l2Match[1] : null,
        l2Pct: l2Match ? parseFloat(l2Match[2]) : null,
        tpHitEst: tpHitMatch ? parseFloat(tpHitMatch[1]) : null,
        reason: lastReason,
        summary: msg,
        timestamp: nowStr
      };
    }

    setAiRejectNotice(notice);

    toast.custom(
      (t) => (
        <div
          className={`${t.visible ? 'animate-enter' : 'animate-leave'
            } max-w-[390px] w-full ${isThermalGuardActive ? 'bg-[#0B0E14]/95' : 'bg-[#0b101b]/95 backdrop-blur-xl'} border border-amber-500/45 rounded-xl shadow-[0_14px_45px_rgba(0,0,0,0.85),0_0_25px_rgba(245,158,11,0.18)] p-3.5 text-white pointer-events-auto`}
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/10">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                    AI Trade Shield
                  </span>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold uppercase border ${notice.side === 'BUY'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      }`}
                  >
                    {notice.side} Blocked
                  </span>
                </div>
                <p className="text-[10px] text-gray-400 font-mono truncate max-w-[240px]">
                  {notice.symbol} • {notice.modelName}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toast.dismiss(t.id)}
              className="text-gray-500 hover:text-white p-1 rounded hover:bg-white/5 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-2.5 space-y-2">
            {/* Probability vs Threshold Bar */}
            <div className="bg-black/50 p-2 rounded-lg border border-white/5 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-gray-300">
                  Calibrated {notice.directionLabel}:{' '}
                  <strong className="text-amber-300">{notice.calibratedProb.toFixed(1)}%</strong>
                  {notice.rawProb !== null && notice.rawProb !== undefined && Math.abs(notice.rawProb - notice.calibratedProb) > 3 && (
                    <span className="text-[9px] text-gray-500 ml-1">(Raw: {notice.rawProb.toFixed(1)}%)</span>
                  )}
                </span>
                <span className="text-cyan-300 font-bold">
                  Req: ≥{notice.threshold.toFixed(0)}%
                </span>
              </div>

              <div className="relative h-2 w-full bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${notice.side === 'BUY'
                    ? 'bg-gradient-to-r from-emerald-600 to-amber-400'
                    : 'bg-gradient-to-r from-rose-600 to-amber-400'
                    }`}
                  style={{ width: `${Math.min(100, Math.max(4, notice.calibratedProb))}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-cyan-300 shadow-[0_0_6px_#22d3ee]"
                  style={{ left: `${Math.min(98, Math.max(2, notice.threshold))}%` }}
                  title={`Required Threshold: ${notice.threshold}%`}
                />
              </div>

              <div className="flex items-center justify-between text-[9.5px] font-mono text-gray-400">
                <span>
                  Opposite ({notice.oppositeLabel}):{' '}
                  <strong className="text-white">{notice.oppositeProb.toFixed(1)}%</strong>
                </span>
                {notice.tpHitEst !== null && notice.tpHitEst !== undefined && (
                  <span>
                    TP Hit Est: <strong className="text-amber-300">{notice.tpHitEst.toFixed(0)}%</strong>
                  </span>
                )}
              </div>
            </div>

            {/* Microstructure Telemetry Badges */}
            {(notice.flowPct !== null || notice.l2Pct !== null) && (
              <div className="grid grid-cols-2 gap-1.5 text-[9.5px] font-mono">
                {notice.flowPct !== null && notice.flowPct !== undefined && (
                  <div className="bg-white/5 px-2 py-1 rounded border border-white/5 flex items-center justify-between">
                    <span className="text-gray-400">{notice.flowLabel || 'Tick Flow'}:</span>
                    <span className="text-white font-bold">{notice.flowPct.toFixed(0)}%</span>
                  </div>
                )}
                {notice.l2Pct !== null && notice.l2Pct !== undefined && (
                  <div className="bg-white/5 px-2 py-1 rounded border border-white/5 flex items-center justify-between">
                    <span className="text-gray-400">{notice.l2Label || 'L2 Book'}:</span>
                    <span className="text-white font-bold">{notice.l2Pct.toFixed(0)}%</span>
                  </div>
                )}
              </div>
            )}

            {/* Protection Reason */}
            <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 text-[10px] text-amber-200/95 leading-snug flex items-start gap-1.5">
              <span className="text-amber-400 shrink-0 mt-0.5">⚡</span>
              <span>{notice.reason}</span>
            </div>
          </div>
        </div>
      ),
      { id: 'ai-trade-shield-toast', duration: 6500 }
    );
  }, [activeSymbol]);

  const mlModelsRef = React.useRef(mlModels);
  mlModelsRef.current = mlModels;

  const getModelOptimalThresholds = React.useCallback((modelId: string, customModels?: any[]) => {
    const list = customModels || mlModelsRef.current;
    const model = list.find(m => m.id === modelId);
    if (!model || !model.versions || model.versions.length === 0) {
      return { bullish: 0.50, bearish: 0.50, isImbalanced: false, note: 'Balanced 50/50' };
    }
    const activeVer = model.versions.find(v => v.id === model.activeVersionId) || model.versions[0];
    const cm = activeVer?.explainability?.confusionMatrix;
    if (cm && Array.isArray(cm.matrix) && cm.matrix.length === 2) {
      const r0 = (Number(cm.matrix[0][0]) || 0) + (Number(cm.matrix[0][1]) || 0);
      const r1 = (Number(cm.matrix[1][0]) || 0) + (Number(cm.matrix[1][1]) || 0);
      const tot = r0 + r1;
      if (tot > 0) {
        const p0 = r0 / tot;
        const p1 = r1 / tot;
        if (p0 >= 0.70) {
          // Class 0 majority (e.g. 90% Class 0 down/flat, 10% Class 1 pump)
          return {
            bullish: 0.42,
            bearish: 0.48,
            isImbalanced: true,
            note: `Auto-Aligned: BUY ≥ 42% | SELL ≥ 48% (${Math.round(p0 * 100)}% base)`
          };
        } else if (p1 >= 0.70) {
          return {
            bullish: 0.48,
            bearish: 0.42,
            isImbalanced: true,
            note: `Auto-Aligned: BUY ≥ 48% | SELL ≥ 42% (${Math.round(p1 * 100)}% base)`
          };
        }
      }
    }
    return { bullish: 0.50, bearish: 0.50, isImbalanced: false, note: 'Balanced 50/50' };
  }, []);

  const fetchMlModels = React.useCallback(async () => {
    setIsLoadingMlModels(true);
    try {
      const [models, pinned] = await Promise.all([
        mlModelsService.getModels(),
        trainingStudioToolsService.getPinnedManualTradeModel().catch(() => null),
      ]);
      const list = models || [];
      setMlModels(list);
      const validPinned = pinned && list.some(m => m.id === pinned.model_id) ? pinned : null;
      setPinnedModelId(validPinned ? validPinned.model_id : null);
      if (list.length > 0) {
        setMlFilterConfig(prev => {
          const shouldApplyPin = Boolean(validPinned && (!prev.modelId || !hasManualMlOverrideRef.current));
          const chosenId = shouldApplyPin && validPinned
            ? validPinned.model_id
            : (prev.modelId && list.some(m => m.id === prev.modelId) ? prev.modelId : list[0].id);
          const opt = getModelOptimalThresholds(chosenId, list);
          return {
            ...prev,
            modelId: chosenId,
            enabled: shouldApplyPin && validPinned ? validPinned.enabled : prev.enabled,
            bullishThreshold: prev.autoThreshold ? opt.bullish : prev.bullishThreshold,
            bearishThreshold: prev.autoThreshold ? opt.bearish : prev.bearishThreshold
          };
        });
      }
    } catch {
      // ignore silently
    } finally {
      setIsLoadingMlModels(false);
    }
  }, [getModelOptimalThresholds]);

  React.useEffect(() => {
    if (isOpen) {
      fetchMlModels();
      setIcebergMode('qty');
      setIcebergCustomQty((prev) => (!prev || prev === '0' ? '250' : prev));
    } else {
      hasManualMlOverrideRef.current = false;
    }
  }, [isOpen]);

  // Pre-warm ML model + live features in backend RAM and refresh Pre-Trade AI Micro-Gauge
  React.useEffect(() => {
    if (!isOpen || !mlFilterConfig.modelId || !activeSymbol) {
      setMlLivePreview(null);
      return;
    }
    const refreshMlPreview = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (mlFilterConfig.enabled) {
        // Live preview reuses and warms the exact same RAM feature cache without gc.collect() spikes
        manualTradeService
          .getMlFilterLivePreview(
            activeSymbol,
            mlFilterConfig.modelId,
            mlFilterConfig.bullishThreshold,
            mlFilterConfig.bearishThreshold,
            activePair?.exchange || 'binance'
          )
          .then((res) => {
            if (res && res.status === 'ok') setMlLivePreview(res);
          });
      } else {
        manualTradeService.warmupMlFilter(activeSymbol, mlFilterConfig.modelId);
      }
    };
    refreshMlPreview();
    if (!mlFilterConfig.enabled) {
      setMlLivePreview(null);
      return;
    }
    const warmupInterval = setInterval(refreshMlPreview, timings.mlWarmupMs);
    return () => clearInterval(warmupInterval);
  }, [
    isOpen,
    mlFilterConfig.enabled,
    mlFilterConfig.modelId,
    mlFilterConfig.bullishThreshold,
    mlFilterConfig.bearishThreshold,
    activeSymbol,
    activePair?.exchange,
    timings.mlWarmupMs
  ]);

  // Poll active software brackets and open exchange orders
  const lastOpenOrdersFetchRef = React.useRef<number>(0);
  const isOpenRef = React.useRef(isOpen);
  isOpenRef.current = isOpen;

  const isActivelyChasingOrPegging = React.useMemo(
    () =>
      isSubmitting ||
      isEmergencySubmitting ||
      activeBrackets.some((b) => b?.status === 'chasing' || b?.status === 'pegging'),
    [isSubmitting, isEmergencySubmitting, activeBrackets]
  );

  const bracketThermalRef = React.useRef({
    isThermalGuardActive,
    openOrdersPollMs: timings.openOrdersPollMs,
    isActivelyChasingOrPegging,
  });
  bracketThermalRef.current = {
    isThermalGuardActive,
    openOrdersPollMs: timings.openOrdersPollMs,
    isActivelyChasingOrPegging,
  };

  const openOrdersErrStreakRef = React.useRef<number>(0);
  const bracketsErrStreakRef = React.useRef<number>(0);
  const lastOrderScopeRef = React.useRef<string>('');

  const fetchActiveBrackets = React.useCallback(async (forceOpenOrders = false) => {
    if (!selectedApi) return;
    if (!forceOpenOrders && typeof document !== 'undefined' && document.hidden) return;
    const scope = `${selectedApi}:${String(activeSymbol || '').trim().toUpperCase()}`;
    if (lastOrderScopeRef.current !== scope) {
      lastOrderScopeRef.current = scope;
      openOrdersErrStreakRef.current = 0;
      bracketsErrStreakRef.current = 0;
      setOpenLimitOrders([]);
      setActiveBrackets([]);
    }
    try {
      const now = Date.now();
      const isVisible = typeof document === 'undefined' || (!document.hidden && document.visibilityState === 'visible');
      const timeSinceLast = now - lastOpenOrdersFetchRef.current;
      const { isThermalGuardActive: guardActive, openOrdersPollMs, isActivelyChasingOrPegging: isActive } = bracketThermalRef.current;
      const openOrdersMinGapMs = guardActive && !isActive ? Math.max(2500, openOrdersPollMs) : 2500;
      // Only query exchange open orders if forced, or if enough time has elapsed and modal is open & tab visible
      const shouldFetchOpenOrders =
        forceOpenOrders || (isOpenRef.current && isVisible && timeSinceLast >= openOrdersMinGapMs);

      if (shouldFetchOpenOrders) {
        lastOpenOrdersFetchRef.current = now;
        if (forceOpenOrders) {
          manualTradeService.invalidatePollCache(Number(selectedApi));
        }
        let bracketsFailed = false;
        let openOrdersFailed = false;
        const [bracketsRes, openOrdersRes] = await Promise.all([
          manualTradeService.getActiveSoftwareBrackets(Number(selectedApi), activeSymbol, forceOpenOrders).catch(() => {
            bracketsFailed = true;
            return null;
          }),
          manualTradeService.getOpenLimitOrders(Number(selectedApi), activeSymbol, forceOpenOrders).catch(() => {
            openOrdersFailed = true;
            return null;
          })
        ]);
        if (lastOrderScopeRef.current !== scope) return;
        if (!bracketsFailed) {
          bracketsErrStreakRef.current = 0;
          setActiveBrackets(bracketsRes || []);
        } else {
          bracketsErrStreakRef.current += 1;
          if (bracketsErrStreakRef.current > 2) {
            setActiveBrackets([]);
          }
        }
        if (!openOrdersFailed) {
          openOrdersErrStreakRef.current = 0;
          const ordersList = Array.isArray(openOrdersRes) ? openOrdersRes : (openOrdersRes?.orders || []);
          setOpenLimitOrders(ordersList);
        } else {
          openOrdersErrStreakRef.current += 1;
          if (openOrdersErrStreakRef.current > 2) {
            setOpenLimitOrders([]);
          }
        }
      } else {
        const data = await manualTradeService.getActiveSoftwareBrackets(Number(selectedApi), activeSymbol);
        if (lastOrderScopeRef.current === scope) {
          bracketsErrStreakRef.current = 0;
          setActiveBrackets(data || []);
        }
      }
    } catch (err) {
      // silent background check
    }
  }, [selectedApi, activeSymbol]);

  const lastBracketImmediateFetchScopeRef = React.useRef<string>('');
  React.useEffect(() => {
    if (!selectedApi) return;
    const scopeKey = `${selectedApi}:${activeSymbol}:${isOpen ? '1' : '0'}`;
    if (lastBracketImmediateFetchScopeRef.current !== scopeKey) {
      lastBracketImmediateFetchScopeRef.current = scopeKey;
      if (typeof document === 'undefined' || !document.hidden) {
        fetchActiveBrackets(true);
      }
    }
    const pollInterval = isActivelyChasingOrPegging
      ? timings.bracketActivePollMs
      : isOpen
        ? timings.bracketOpenPollMs
        : timings.bracketClosedPollMs;
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || (!document.hidden && document.visibilityState === 'visible')) {
        fetchActiveBrackets(false);
      }
    }, pollInterval);
    return () => clearInterval(interval);
  }, [
    selectedApi,
    activeSymbol,
    isOpen,
    isActivelyChasingOrPegging,
    timings.bracketActivePollMs,
    timings.bracketOpenPollMs,
    timings.bracketClosedPollMs,
    fetchActiveBrackets
  ]);

  // Unified list of selectable open orders & software brackets for Emergency Force Buy/Sell
  const forceOrderTargets = React.useMemo(() => {
    const items: Array<{
      id: string;
      side: 'buy' | 'sell';
      amount: number;
      price: number;
      mode: string;
      label: string;
      isSoftwareSL?: boolean;
    }> = [];
    const mergedBracketIds = new Set<string>();
    const seenOrderIds = new Set<string>();

    // 1. Exchange open limit / TP / STOP orders (correlating linked software SL brackets if present)
    for (const ord of openLimitOrders) {
      if (!ord || !ord.id) continue;
      const oid = String(ord.id);
      if (seenOrderIds.has(oid)) continue;
      seenOrderIds.add(oid);

      const sideLower = String(ord.side || 'sell').toLowerCase() === 'buy' ? 'buy' : 'sell';
      const sideLabel = sideLower.toUpperCase();
      const rawRem = Number(ord.remaining);
      const amt = rawRem > 0 ? rawRem : Number(ord.amount || 0);
      const price = Number(ord.price || 0);
      const mode = String(ord.mode || 'LIMIT').toUpperCase();

      const linkedSl = activeBrackets.find(
        (b) =>
          b &&
          b.id &&
          (String(b.tp_order_id || '') === oid || String(b.entry_order_id || '') === oid)
      );

      if (linkedSl) {
        mergedBracketIds.add(String(linkedSl.id));
        const slPrice = Number(linkedSl.trigger_price || linkedSl.price || 0);
        const effAmt = amt || Number(linkedSl.amount || 0);
        const isLinkedTp = String(linkedSl.tp_order_id || '') === oid || mode === 'TP';
        const resolvedMode = isLinkedTp ? 'TP' : mode;
        const tagPrefix = isLinkedTp ? '🎯 [TP+SL]' : '📌 [ENTRY+SL]';
        items.push({
          id: oid,
          side: sideLower,
          amount: effAmt,
          price,
          mode: resolvedMode,
          isSoftwareSL: !isLinkedTp && Boolean(ord.isSoftwareSL || mode === 'STOP'),
          label: `${tagPrefix} ${sideLabel} ${Number(effAmt.toFixed(4))} @ $${formatDisplayPrice(price)}${slPrice > 0 ? ` / SL $${formatDisplayPrice(slPrice)}` : ''
            }`
        });
      } else {
        const icon = mode === 'TP' ? '🎯' : mode === 'STOP' ? '🛑' : '📌';
        items.push({
          id: oid,
          side: sideLower,
          amount: amt,
          price,
          mode,
          isSoftwareSL: Boolean(ord.isSoftwareSL || mode === 'STOP'),
          label: `${icon} [${mode}] ${sideLabel} ${Number(amt.toFixed(4))} @ $${formatDisplayPrice(price)}`
        });
      }
    }

    // 2. Remaining active software brackets / Smart Pegs / Smart Chases
    for (const b of activeBrackets) {
      if (!b || !b.id) continue;
      const bid = String(b.id);
      if (mergedBracketIds.has(bid) || seenOrderIds.has(bid)) continue;
      seenOrderIds.add(bid);

      const sideLower = String(b.side || 'sell').toLowerCase() === 'buy' ? 'buy' : 'sell';
      const sideLabel = sideLower.toUpperCase();
      const totalAmt = Number(b.amount || 0);
      const filledAmt = Number(b.filled_amount || 0);
      const remAmt =
        b.status === 'pegging' && filledAmt > 0 && totalAmt > filledAmt
          ? totalAmt - filledAmt
          : totalAmt;
      const price = Number(b.current_maker_price || b.trigger_price || b.price || 0);
      const mode = String(b.mode || b.type || 'SMART_CHASE').toUpperCase();
      const isPegEntry = b.status === 'pegging' || String(b.type || '').toLowerCase() === 'smart_peg';
      const tag =
        b.status === 'pegging'
          ? '⚡ [PEG]'
          : b.status === 'chasing'
            ? '🔥 [CHASE]'
            : mode === 'TRAILING'
              ? '📈 [TRAIL]'
              : '🛡️ [SL]';

      items.push({
        id: bid,
        side: sideLower,
        amount: remAmt,
        price,
        mode,
        isSoftwareSL: !isPegEntry,
        label: `${tag} ${sideLabel} ${Number(remAmt.toFixed(4))} @ $${formatDisplayPrice(price)}`
      });
    }

    return items;
  }, [openLimitOrders, activeBrackets]);

  // Keep selectedForceOrderId synchronized with live open orders/brackets
  React.useEffect(() => {
    if (forceOrderTargets.length === 0) {
      userChoseAllForceRef.current = false;
      if (selectedForceOrderId !== 'all') {
        setSelectedForceOrderId('all');
      }
      return;
    }
    const stillExists = forceOrderTargets.some((t) => t.id === selectedForceOrderId);
    if (selectedForceOrderId !== 'all' && !stillExists) {
      setSelectedForceOrderId(forceOrderTargets[0].id);
    } else if (selectedForceOrderId === 'all' && !userChoseAllForceRef.current) {
      setSelectedForceOrderId(forceOrderTargets[0].id);
    }
  }, [forceOrderTargets, selectedForceOrderId]);

  const selectedForceTarget = React.useMemo(
    () => (selectedForceOrderId !== 'all' ? forceOrderTargets.find((t) => t.id === selectedForceOrderId) : undefined),
    [forceOrderTargets, selectedForceOrderId]
  );

  // Sync modal-local openLimitOrders / activeBrackets immediately on live Binance WS order_sync events
  React.useEffect(() => {
    const handleOrderSync = (e: Event) => {
      const detail = (e as CustomEvent<any>).detail;
      if (!detail || !selectedApi) return;
      if (detail.api_key_id !== undefined && String(detail.api_key_id) !== String(selectedApi)) return;
      if (detail.event === 'order_removed') {
        const ids = new Set<string>();
        if (detail.order_id) ids.add(String(detail.order_id));
        if (Array.isArray(detail.order_ids)) {
          for (const x of detail.order_ids) if (x) ids.add(String(x));
        }
        if (ids.size > 0) {
          setOpenLimitOrders((prev) => prev.filter((o) => !ids.has(String(o.id))));
          setActiveBrackets((prev) =>
            prev.filter((b) => {
              const bIds = [b?.id, b?.tp_order_id, b?.entry_order_id, b?.disaster_sl_order_id, b?.sl_order_id].filter(Boolean).map(String);
              return !bIds.some((id) => ids.has(id));
            })
          );
        }
        fetchActiveBrackets(true);
      } else if (detail.event === 'orders_cleared') {
        setOpenLimitOrders([]);
        setActiveBrackets([]);
        fetchActiveBrackets(true);
      } else if (detail.event === 'order_added') {
        fetchActiveBrackets(true);
      }
    };
    window.addEventListener('orderSyncEvent', handleOrderSync);
    return () => window.removeEventListener('orderSyncEvent', handleOrderSync);
  }, [selectedApi, fetchActiveBrackets]);

  const collectLinkedOrderIds = (orderId: string, bracketHint?: any): string[] => {
    const oid = String(orderId || '').trim();
    const ids = new Set<string>(oid ? [oid] : []);
    const inspectBracket = (b: any) => {
      if (!b) return;
      const fields = [b.id, b.tp_order_id, b.entry_order_id, b.disaster_sl_order_id, b.sl_order_id].filter(Boolean).map(String);
      if (!oid || fields.includes(oid) || b === bracketHint) {
        fields.forEach((f) => ids.add(f));
      }
    };
    if (bracketHint) inspectBracket(bracketHint);
    for (const b of activeBrackets) inspectBracket(b);
    return Array.from(ids);
  };

  const handleStopSmartChase = async (targetChase?: any) => {
    if (!selectedApi) return;
    const removedIds = targetChase?.id ? collectLinkedOrderIds(String(targetChase.id), targetChase) : [];
    const removedSet = new Set(removedIds);
    // 0ms optimistic removal before awaiting backend/exchange round-trip
    if (removedSet.size > 0) {
      setActiveBrackets((prev) => prev.filter((b) => !removedSet.has(String(b.id))));
      setOpenLimitOrders((prev) => prev.filter((o) => !removedSet.has(String(o.id))));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderIds: removedIds, apiKeyId: selectedApi } }));
      }
    }
    setIsStoppingChase(true);
    try {
      const res = await manualTradeService.stopSmartChase({
        apiKeyId: Number(selectedApi),
        symbol: activeSymbol,
        slId: targetChase?.id
      });
      toast.success(res.message || '🛑 Smart Chase SL stopped.');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      fetchActiveBrackets(true);
      fetchBalance(true);
    } catch (err: any) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rollbackRemoveOpenOrder', { detail: { orderIds: removedIds } }));
      }
      fetchActiveBrackets(true);
      toast.error(err?.response?.data?.detail || err?.message || 'Failed to stop Smart Chase');
    } finally {
      setIsStoppingChase(false);
    }
  };

  const handleStopSmartPeg = async (targetPeg?: any) => {
    if (!selectedApi) return;
    const removedIds = targetPeg?.id ? collectLinkedOrderIds(String(targetPeg.id), targetPeg) : [];
    const removedSet = new Set(removedIds);
    // 0ms optimistic removal before awaiting backend/exchange round-trip
    if (removedSet.size > 0) {
      setActiveBrackets((prev) => prev.filter((b) => !removedSet.has(String(b.id))));
      setOpenLimitOrders((prev) => prev.filter((o) => !removedSet.has(String(o.id))));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderIds: removedIds, apiKeyId: selectedApi } }));
      }
    }
    setIsStoppingPeg(true);
    try {
      const res = await manualTradeService.stopSmartPeg({
        apiKeyId: Number(selectedApi),
        symbol: activeSymbol,
        pegId: targetPeg?.id
      });
      toast.success(res.message || '🛑 Smart Peg Entry cancelled.');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      fetchActiveBrackets(true);
      fetchBalance(true);
    } catch (err: any) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rollbackRemoveOpenOrder', { detail: { orderIds: removedIds } }));
      }
      fetchActiveBrackets(true);
      toast.error(err?.response?.data?.detail || err?.message || 'Failed to stop Smart Peg Entry');
    } finally {
      setIsStoppingPeg(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!selectedApi) return;
    const oid = String(orderId);
    const removedIds = collectLinkedOrderIds(oid);
    const removedSet = new Set(removedIds);

    // 0ms optimistic removal on chart & modal BEFORE backend/Binance REST round-trip
    setActiveBrackets((prev) =>
      prev.filter((b) => {
        const fields = [b?.id, b?.tp_order_id, b?.entry_order_id, b?.disaster_sl_order_id, b?.sl_order_id].filter(Boolean).map(String);
        return !fields.some((f) => removedSet.has(f));
      })
    );
    setOpenLimitOrders((prev) => prev.filter((o) => !removedSet.has(String(o.id))));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderIds: removedIds, apiKeyId: selectedApi } }));
    }

    setCancellingOrderId(orderId);
    try {
      const res = await manualTradeService.cancelOrder(Number(selectedApi), orderId, activeSymbol);
      toast.success(res?.message || `🛑 Order #${orderId} cancelled.`);
      if (Array.isArray(res?.cancelled_ids) && res.cancelled_ids.length > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderIds: res.cancelled_ids, apiKeyId: selectedApi } })
        );
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      fetchActiveBrackets(true);
      fetchBalance(true);
    } catch (err: any) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rollbackRemoveOpenOrder', { detail: { orderIds: removedIds } }));
      }
      fetchActiveBrackets(true);
      toast.error(err?.response?.data?.detail || err?.message || 'Failed to cancel order');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleCancelAllOrders = async () => {
    if (!selectedApi) return;
    // 0ms optimistic clear BEFORE backend/Binance REST round-trip
    setOpenLimitOrders([]);
    setActiveBrackets([]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('optimisticClearOpenOrders', { detail: { apiKeyId: selectedApi } }));
    }
    setIsCancellingAll(true);
    try {
      const res = await manualTradeService.cancelAllOrders(Number(selectedApi), activeSymbol);
      toast.success(res?.message || `🛑 All open orders on ${activeSymbol} cancelled.`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      fetchActiveBrackets(true);
      fetchBalance(true);
    } catch (err: any) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rollbackRemoveOpenOrder'));
      }
      fetchActiveBrackets(true);
      toast.error(err?.response?.data?.detail || err?.message || 'Failed to cancel all orders');
    } finally {
      setIsCancellingAll(false);
    }
  };

  const handleClosePosition = async () => {
    if (!selectedApi) return;
    // 0ms optimistic clear of attached SL/TP lines before Market Flatten returns
    setOpenLimitOrders([]);
    setActiveBrackets([]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('optimisticClearOpenOrders', { detail: { apiKeyId: selectedApi } }));
    }
    setIsClosingPosition(true);
    try {
      const res = await manualTradeService.closePosition(Number(selectedApi), activeSymbol);
      toast.success(res?.message || `🚨 Position closed successfully at Market price.`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      fetchActiveBrackets(true);
      fetchBalance(true);
    } catch (err: any) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rollbackRemoveOpenOrder'));
      }
      fetchActiveBrackets(true);
      toast.error(err?.response?.data?.detail || err?.message || 'Failed to close position');
    } finally {
      setIsClosingPosition(false);
    }
  };

  const handleEmergencyForceTrade = async (side: 'Buy' | 'Sell') => {
    if (!selectedApi) {
      toast.error('Please select an API Key first.');
      setIsMinimized(false);
      return;
    }
    setIsEmergencySubmitting(true);
    setEmergencySubmittingSide(side);
    try {
      const targetObj =
        selectedForceOrderId !== 'all'
          ? forceOrderTargets.find((t) => t.id === selectedForceOrderId)
          : undefined;

      if (targetObj) {
        if (targetObj.side === 'buy' && side === 'Sell') {
          toast.error('Cannot Force Sell a pending BUY order. Wait for fill or cancel order.');
          return;
        }
        if (targetObj.side === 'sell' && side === 'Buy') {
          toast.error('Cannot Force Buy a pending SELL / Exit order.');
          return;
        }
      }

      const isRiskSizedCustom = !targetObj && sizingMode !== 'standard';
      if (isRiskSizedCustom && riskSizing.baseAmount <= 0) {
        toast.error(riskSizing.warning || 'Please set a valid Stop-Loss and Risk amount.');
        return;
      }

      const hasCustomTypedSize = !targetObj && (isRiskSizedCustom || (!selectedPercent && Boolean(size) && Number(size) > 0));
      // When a specific open order / bracket is targeted, the button displays and force-executes
      // 100% of that cancelled order rather than scaling it by the HUD entry-size percentage.
      const effectivePct = targetObj
        ? 100
        : hasCustomTypedSize
          ? 0
          : selectedPercent
            ? Math.max(1, Math.min(100, Number(selectedPercent.replace('%', '')) || 100))
            : 100;
      const refOrderPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;
      const forceRiskCalc = isRiskSizedCustom
        ? calculateRiskBasedPositionSize({
          riskValue: parseFloat(riskAmountInput) || 0,
          riskMode: sizingMode === 'risk_pct' ? 'risk_pct' : 'risk_usd',
          entryPrice: refOrderPrice,
          side,
          slConfig,
          balance: balanceData,
          isFutures,
          leverage,
          reduceOnly,
          positionData,
          isInverseFutures,
          contractSize,
        })
        : null;
      if (forceRiskCalc && forceRiskCalc.baseAmount <= 0) {
        toast.error(forceRiskCalc.warning || 'Please set a valid Stop-Loss and Risk amount.');
        return;
      }
      const customBaseAmt = hasCustomTypedSize
        ? (forceRiskCalc
          ? (isInverseFutures && contractSize > 0
            ? Math.max(1, Math.round((forceRiskCalc.baseAmount * refOrderPrice) / contractSize))
            : forceRiskCalc.baseAmount)
          : (isInverseFutures && contractSize > 0
            ? (sizeMode === 'quote'
              ? Math.max(1, Math.floor(Number(size) / contractSize))
              : Math.max(1, Math.round((Number(size) * refOrderPrice) / contractSize)))
            : (sizeMode === 'quote' && refOrderPrice > 0 ? Number(size) / refOrderPrice : Number(size))))
        : undefined;

      const forceMultiTargets = multiTpEnabled
        ? tpLadder
            .map((t) => ({
              mode: t.mode,
              value: Number(t.value),
              pct_share: Number(t.pctShare),
              order_type: tpConfig.orderType,
            }))
            .filter((t) => Number.isFinite(t.value) && t.value > 0 && Number.isFinite(t.pct_share) && t.pct_share > 0)
        : [];

      const attachedTpPayload =
        forceMultiTargets.length >= 2
          ? {
            enabled: true,
            mode: forceMultiTargets[0].mode as 'percentage' | 'price' | 'absolute',
            value: forceMultiTargets[0].value,
            order_type: tpConfig.orderType,
            timeout_mins: tpConfig.timeoutMins,
            strict_maker: tpConfig.orderType === 'Limit',
            targets: forceMultiTargets,
          }
          : tpConfig.enabled && tpConfig.value && Number(tpConfig.value) > 0
            ? {
              enabled: true,
              mode: tpConfig.mode as 'percentage' | 'price' | 'absolute',
              value: Number(tpConfig.value),
              order_type: tpConfig.orderType,
              timeout_mins: tpConfig.timeoutMins
            }
            : undefined;

      const attachedSlPayload =
        slConfig.enabled && (slConfig.mode === 'atr' || (slConfig.value && Number(slConfig.value) > 0))
          ? buildAttachedSlPayload()
          : undefined;

      const res = await manualTradeService.emergencyForceOrder({
        apiKeyId: Number(selectedApi),
        symbol: activeSymbol,
        side,
        executionMode: emergencyMode,
        sizePct: effectivePct,
        customAmount: customBaseAmt,
        targetOrderId: targetObj ? targetObj.id : 'all',
        targetOrderAmount: targetObj ? targetObj.amount : undefined,
        targetOrderMode: targetObj ? targetObj.mode : undefined,
        leverage: isFutures ? leverage : undefined,
        marginMode: isFutures ? marginMode : undefined,
        reduceOnly: isFutures ? reduceOnly : false,
        attached_tp: attachedTpPayload,
        attached_sl: attachedSlPayload,
        enable_ml_filter: Boolean(mlFilterConfig.enabled && mlFilterConfig.modelId && !(isFutures && reduceOnly)),
        ml_model_id: mlFilterConfig.enabled ? mlFilterConfig.modelId : undefined,
        ml_execution_mode: mlFilterConfig.executionMode,
        ml_bullish_threshold: mlFilterConfig.bullishThreshold,
        ml_bearish_threshold: mlFilterConfig.bearishThreshold
      });

      if (res?.rejected_by_ai || res?.status === 'rejected_by_ai') {
        triggerAiShieldRejection(res, side);
        return;
      }
      setAiRejectNotice(null);
      setDraftPreviewArmed(false);
      publishDraftBracketState(null);

      toast.success(
        res.message ||
        (emergencyMode === 'limit_maker'
          ? `⚡ Emergency Force ${side} (0% Fee Maker Peg) active for ${activeSymbol}!`
          : `🚨 Emergency Force ${side} (Market) executed for ${activeSymbol}!`)
      );
      fetchActiveBrackets(true);
      fetchBalance(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      setTimeout(() => {
        fetchActiveBrackets(true);
        fetchBalance(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        }
      }, 450);
      setTimeout(() => {
        fetchActiveBrackets(true);
        fetchBalance(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        }
      }, 1500);
    } catch (err: any) {
      const errMsg = err?.response?.data?.detail || err?.message || 'Emergency Force Order failed';
      if (typeof errMsg === 'string' && errMsg.includes('AI Filter Denied')) {
        triggerAiShieldRejection(errMsg, side);
      } else {
        toast.error(`❌ ${errMsg}`);
      }
    } finally {
      setIsEmergencySubmitting(false);
      setEmergencySubmittingSide(null);
    }
  };

  // Fetch API Keys on component mount (hydrated immediately from localStorage cache)
  React.useEffect(() => {
    if (selectedApi) {
      onApiKeyChange?.(selectedApi);
    }
    const fetchKeys = async () => {
      try {
        const keys = await manualTradeService.getApiKeys();
        setApiKeys(keys);
        try {
          localStorage.setItem('cosmo_manual_api_keys_cache_v1', JSON.stringify(keys));
        } catch { }
        if (keys.length > 0) {
          const validSaved = selectedApi && keys.some(k => String(k.id) === String(selectedApi));
          const resolvedId = validSaved ? String(selectedApi) : keys[0].id.toString();
          if (resolvedId !== selectedApi) {
            setSelectedApi(resolvedId);
            onApiKeyChange?.(resolvedId);
          }
          try {
            localStorage.setItem('cosmo_manual_selected_api_v1', resolvedId);
          } catch { }
        }
      } catch (e) {
        console.error("Failed to load APIs", e);
      }
    };
    fetchKeys();
  }, [onApiKeyChange]);

  // BUG-12 fix: Reset size and mode when symbol changes; restore cached balance immediately (0ms) while live sync refreshes
  React.useEffect(() => {
    setSize('');
    setSizeMode('base');
    setSmartPegAnchorPrice('');
    setFetchedWalls([]);
    setBalanceData(readCachedBalance(selectedApi, activeSymbol));
    setIcebergCustomQty('250');
  }, [activeSymbol, selectedApi, readCachedBalance]);

  const isFetchingBalanceRef = React.useRef(false);

  // Fetch balance and position (supports silent background polling and explicit refresh)
  const fetchBalance = React.useCallback(async (isSilent = false, forceRefresh = false) => {
    if (!selectedApi || !isOpen) return;
    if (isFetchingBalanceRef.current) return; // Prevent concurrent/overlapping requests
    isFetchingBalanceRef.current = true;

    if (!isSilent) {
      setIsLoadingBalance(true);
      setIsLoadingPosition(true);
    }
    setIsRefreshing(true);
    try {
      const balancePromise = manualTradeService.getFastBalance(Number(selectedApi), activeSymbol, forceRefresh);
      const positionPromise = activeSymbol.includes(':')
        ? manualTradeService.getActivePosition(Number(selectedApi), activeSymbol).catch(() => null)
        : Promise.resolve(null);

      const [data, pos] = await Promise.all([balancePromise, positionPromise]);
      setBalanceData(data);
      writeCachedBalance(selectedApi, activeSymbol, data);
      if (activeSymbol.includes(':')) {
        setPositionData(pos);
      } else {
        setPositionData(null);
      }
    } catch (e) {
      if (!isSilent && !readCachedBalance(selectedApi, activeSymbol)) {
        setBalanceData(null);
        setPositionData(null);
      }
    } finally {
      isFetchingBalanceRef.current = false;
      setIsLoadingBalance(false);
      setIsLoadingPosition(false);
      setIsRefreshing(false);
    }
  }, [selectedApi, activeSymbol, isOpen, writeCachedBalance, readCachedBalance]);

  // Live background auto-refresh (5.5s desktop / 9.5s mobile thermal guard) while modal is open
  React.useEffect(() => {
    if (!isOpen || !selectedApi) return;

    // Immediate initial fetch
    fetchBalance(false);

    // Periodic live sync (adaptive per device thermal profile)
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden && document.visibilityState === 'visible') {
        fetchBalance(true);
      }
    }, timings.balancePollMs);

    // Immediate refresh on tab focus / visibility restore
    const handleVisibilityChange = () => {
      if (!document.hidden && document.visibilityState === 'visible') {
        fetchBalance(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isOpen, selectedApi, activeSymbol, fetchBalance, timings.balancePollMs]);

  // Trigger immediate orderbook/chart/balance sync when an active software bracket stops (e.g. TP filled)
  const prevActiveBracketScopeRef = React.useRef<string>('');
  const prevActiveBracketIdsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    const scopeKey = `${selectedApi || ''}:${activeSymbol || ''}`;
    const nextIds = new Set(activeBrackets.map((b: any) => String(b.id)));
    if (prevActiveBracketScopeRef.current !== scopeKey) {
      prevActiveBracketScopeRef.current = scopeKey;
      prevActiveBracketIdsRef.current = nextIds;
      return;
    }

    let closedAny = false;
    prevActiveBracketIdsRef.current.forEach((id) => {
      if (!nextIds.has(id)) closedAny = true;
    });
    prevActiveBracketIdsRef.current = nextIds;

    if (closedAny) {
      window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      fetchActiveBrackets(true);
      if (isOpenRef.current) {
        fetchBalance(true);
      }
    }
  }, [activeBrackets, selectedApi, activeSymbol, fetchActiveBrackets, fetchBalance]);

  // Dynamic left position so modal opens cleanly docked to the left of the workspace (clearing sidebar)
  const [modalLeft, setModalLeft] = useState<number>(() => {
    if (typeof document !== 'undefined') {
      const aside = document.querySelector('aside');
      if (aside) {
        return Math.max(20, Math.round(aside.getBoundingClientRect().right) + 20);
      }
    }
    return 100;
  });

  // Re-calculate left docking position whenever modal opens or window resizes
  React.useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const updatePosition = () => {
      const aside = document.querySelector('aside');
      let targetLeft = 20;
      if (aside && aside.offsetWidth > 60) {
        const rightEdge = Math.round(aside.getBoundingClientRect().right);
        targetLeft = Math.max(20, rightEdge + 20);
        setModalLeft(targetLeft);
      } else {
        setModalLeft(20);
      }

      const winH = typeof window !== 'undefined' ? window.innerHeight : 1080;
      if (!hasUserDraggedModalRef.current) {
        setModalPos(prev => ({
          x: targetLeft,
          y: Math.max(16, winH - 104 - 778)
        }));
      }
      if (!hasUserDraggedHudRef.current) {
        setHudPos(prev => ({
          x: targetLeft,
          y: Math.max(8, winH - 104 - 180)
        }));
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen]);

  // Clamp screen position using actual rendered dimensions so modal/HUD never breaches screen bounds
  const clampPos = React.useCallback((
    rawX: number,
    rawY: number,
    isMin: boolean,
    elOverride?: HTMLElement | null
  ) => {
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1920;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 1080;
    const modalEl = elOverride || modalContainerRef.current;
    const modalW = modalEl?.offsetWidth || (isMin ? 456 : 620);
    const modalH = modalEl?.offsetHeight || (isMin ? 216 : 778);

    const leftMargin = 6;
    const rightMargin = 6;
    // Minimized HUD can sit right against the top screen border (top >= 4px)
    const topMargin = isMin ? 4 : 12;
    const bottomMargin = isMin ? 8 : 16;

    const minX = leftMargin;
    const maxX = Math.max(minX, winW - modalW - rightMargin);

    const isPhoneUI = typeof document !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui');
    const minY = topMargin;
    const maxY = isPhoneUI && !isMin
      ? Math.max(minY, winH - 110)
      : Math.max(minY, winH - modalH - bottomMargin);

    return {
      x: Math.max(minX, Math.min(maxX, Math.round(rawX))),
      y: Math.max(minY, Math.min(maxY, Math.round(rawY)))
    };
  }, []);

  // Synchronize modal position and observe live DOM dimension changes (e.g., when orders appear or accordions toggle)
  React.useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const modalEl = modalContainerRef.current;
    if (!modalEl) return;

    const currentPos = isMinimized ? hudPos : modalPos;
    const clamped = clampPos(currentPos.x, currentPos.y, isMinimized, modalEl);

    // Apply clamped transform directly
    modalEl.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
    dragRef.current.currentX = clamped.x;
    dragRef.current.currentY = clamped.y;

    if (clamped.x !== currentPos.x || clamped.y !== currentPos.y) {
      if (isMinimized) {
        setHudPos(clamped);
      } else {
        setModalPos(clamped);
      }
    }

    // Dynamic ResizeObserver ensures that when order option detects active order or height increases,
    // top position remains stable and never exceeds boundary!
    const resizeObserver = new ResizeObserver((entries) => {
      if (dragRef.current.isDragging) return;
      for (const entry of entries) {
        const targetEl = entry.target as HTMLElement;
        const active = isMinimized ? hudPos : modalPos;
        const nextClamped = clampPos(active.x, active.y, isMinimized, targetEl);
        if (nextClamped.x !== active.x || nextClamped.y !== active.y) {
          targetEl.style.transform = `translate3d(${nextClamped.x}px, ${nextClamped.y}px, 0)`;
          dragRef.current.currentX = nextClamped.x;
          dragRef.current.currentY = nextClamped.y;
          if (isMinimized) {
            setHudPos(nextClamped);
          } else {
            setModalPos(nextClamped);
          }
        }
      }
    });

    resizeObserver.observe(modalEl);

    const onWindowResize = () => {
      if (dragRef.current.isDragging) return;
      const active = isMinimized ? hudPos : modalPos;
      const nextClamped = clampPos(active.x, active.y, isMinimized, modalContainerRef.current);
      if (modalContainerRef.current) {
        modalContainerRef.current.style.transform = `translate3d(${nextClamped.x}px, ${nextClamped.y}px, 0)`;
      }
      dragRef.current.currentX = nextClamped.x;
      dragRef.current.currentY = nextClamped.y;
      if (nextClamped.x !== active.x || nextClamped.y !== active.y) {
        if (isMinimized) {
          setHudPos(nextClamped);
        } else {
          setModalPos(nextClamped);
        }
      }
    };

    window.addEventListener('resize', onWindowResize);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', onWindowResize);
    };
  }, [isOpen, isMinimized, clampPos]);

  // Ultra-Smooth 120fps GPU Mouse & Touch Drag Handler (Zero React re-renders & zero layout thrashing during drag)
  const handleStartDrag = React.useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const isTouch = 'touches' in e;

    // For mouse events, only allow primary mouse button (left-click)
    if (!isTouch && (e as React.MouseEvent).button !== 0) return;

    // Do not initiate drag if clicking/tapping on interactive controls (buttons, inputs, select, slider)
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('select') || target.closest('[data-no-drag="true"]')) {
      return;
    }

    const startClientX = isTouch ? e.touches[0]?.clientX : (e as React.MouseEvent).clientX;
    const startClientY = isTouch ? e.touches[0]?.clientY : (e as React.MouseEvent).clientY;
    if (startClientX === undefined || startClientY === undefined) return;

    if (!isTouch && e.cancelable) {
      e.preventDefault();
    }
    e.stopPropagation();

    const modalEl = modalContainerRef.current;
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1920;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 1080;
    const modalW = modalEl?.offsetWidth || (isMinimized ? 456 : 620);
    const modalH = modalEl?.offsetHeight || (isMinimized ? 216 : 778);
    const topMargin = isMinimized ? 4 : 12;
    const bottomMargin = isMinimized ? 8 : 16;

    const currentPos = isMinimized ? hudPos : modalPos;
    const drag = dragRef.current;
    drag.isDragging = true;
    drag.startX = startClientX;
    drag.startY = startClientY;
    drag.originX = currentPos.x;
    drag.originY = currentPos.y;
    drag.currentX = currentPos.x;
    drag.currentY = currentPos.y;
    const isPhoneUI = typeof document !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui');
    drag.minX = 6;
    drag.maxX = Math.max(drag.minX, winW - modalW - 6);
    drag.minY = topMargin;
    drag.maxY = isPhoneUI && !isMinimized
      ? Math.max(drag.minY, winH - 110)
      : Math.max(drag.minY, winH - modalH - bottomMargin);

    beginFloatingModalDrag(modalEl);

    const applyMove = (clientX: number, clientY: number) => {
      if (!drag.isDragging) return;
      const rawX = drag.originX + (clientX - drag.startX);
      const rawY = drag.originY + (clientY - drag.startY);

      const clampedX = Math.round(Math.max(drag.minX, Math.min(drag.maxX, rawX)));
      const clampedY = Math.round(Math.max(drag.minY, Math.min(drag.maxY, rawY)));
      if (clampedX === drag.currentX && clampedY === drag.currentY) return;

      drag.currentX = clampedX;
      drag.currentY = clampedY;

      if (modalContainerRef.current) {
        modalContainerRef.current.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;
      }
    };

    const onMouseMove = (mv: MouseEvent) => {
      applyMove(mv.clientX, mv.clientY);
    };

    const onTouchMove = (tv: TouchEvent) => {
      if (!drag.isDragging) return;
      if (tv.cancelable) tv.preventDefault();
      const touch = tv.touches[0];
      if (!touch) return;
      applyMove(touch.clientX, touch.clientY);
    };

    let cleanedUp = false;
    const cleanupDrag = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      drag.isDragging = false;
      endFloatingModalDrag(modalContainerRef.current);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
      window.removeEventListener('blur', onUp);
    };

    const onUp = () => {
      if (!drag.isDragging) {
        cleanupDrag();
        return;
      }
      const finalPos = { x: drag.currentX, y: drag.currentY };
      cleanupDrag();

      if (isMinimized) {
        hasUserDraggedHudRef.current = true;
        setHudPos(finalPos);
        try {
          localStorage.setItem('cosmo_manual_trade_hud_pos_v2', JSON.stringify(finalPos));
        } catch { }
      } else {
        hasUserDraggedModalRef.current = true;
        setModalPos(finalPos);
        try {
          localStorage.setItem('cosmo_manual_trade_full_pos_v2', JSON.stringify(finalPos));
        } catch { }
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
    window.addEventListener('blur', onUp);
  }, [hudPos, modalPos, isMinimized]);

  // Safety cleanup: ensure body styles are always restored if modal closes or unmounts mid-drag
  React.useEffect(() => {
    if (!isOpen && dragRef.current.isDragging) {
      dragRef.current.isDragging = false;
      endFloatingModalDrag(modalContainerRef.current);
    }
    return () => {
      if (dragRef.current.isDragging) {
        dragRef.current.isDragging = false;
        endFloatingModalDrag(modalContainerRef.current);
      }
    };
  }, [isOpen]);

  // Size mode: 'base' = in token (DOGE), 'quote' = in USD (USDC/USDT)
  const [sizeMode, setSizeMode] = useState<'base' | 'quote'>('base');

  // Derive base and quote currency from symbol (e.g. DOGE/USDC or DOGE/USD:DOGE)
  const baseCurrency = activeSymbol.split('/')[0] || 'BASE';
  const quoteCurrency = (activeSymbol.split('/')[1] || 'QUOTE').split(':')[0];

  // Determine if it is a futures pair (CCXT futures symbols usually contain a colon, e.g. BTC/USDT:USDT or DOGE/USD:DOGE)
  const isFutures = activeSymbol.includes(':');

  // Settle currency (e.g. DOGE for DOGE/USD:DOGE, USDT for DOGE/USDT:USDT)
  const settleCurrency = isFutures
    ? (activeSymbol.split(':')[1] || '').split('-')[0]
    : quoteCurrency;

  // Determine if it is a Coin-Margined Inverse Futures contract (collateralized in baseCurrency, e.g. DOGE)
  const isInverseFutures = isFutures && (
    Boolean(balanceData?.is_inverse) ||
    settleCurrency.toUpperCase() === baseCurrency.toUpperCase()
  );

  // Contract size in USD (e.g. $10 for DOGE/USD:DOGE, $100 for BTC/USD:BTC)
  const contractSize = balanceData?.contract_size || (
    isInverseFutures ? (baseCurrency.toUpperCase() === 'BTC' ? 100 : 10) : 1
  );

  // For Limit orders
  const [limitPrice, setLimitPrice] = useState<string>(effectiveCurrentPrice ? effectiveCurrentPrice.toString() : '');

  // Effective reference price for sizing and TP/SL estimation: uses custom Limit price when in manual Limit mode
  const effectiveOrderPrice = React.useMemo(() => {
    if (orderType === 'Limit' && !isAutoLimit && limitPrice && Number(limitPrice) > 0) {
      return Number(limitPrice);
    }
    return effectiveCurrentPrice;
  }, [orderType, isAutoLimit, limitPrice, effectiveCurrentPrice]);

  // Liquidity-Wall Magnet & Front-Run Live Sync
  const activeExchangeId = React.useMemo(() => {
    const keyEx = apiKeys.find(k => k.id.toString() === selectedApi)?.exchange;
    return activePair?.exchange || keyEx || 'binance';
  }, [apiKeys, selectedApi, activePair?.exchange]);

  const fetchNearestWalls = React.useCallback(async () => {
    if (!activeSymbol) return;
    setIsFetchingWalls(true);
    try {
      const res = await manualTradeService.getNearestWalls(
        activeSymbol,
        activeExchangeId,
        smartPegWallMultiplier,
        smartPegFrontRunTicks,
        selectedApi ? Number(selectedApi) : undefined
      );
      if (res) {
        const merged: OrderbookWall[] = [
          ...(Array.isArray(res.buy_walls) ? res.buy_walls : []),
          ...(Array.isArray(res.sell_walls) ? res.sell_walls : []),
        ];
        setFetchedWalls(merged);
      }
    } catch {
      // ignore silently
    } finally {
      setIsFetchingWalls(false);
    }
  }, [activeSymbol, activeExchangeId, smartPegWallMultiplier, smartPegFrontRunTicks, selectedApi]);

  // Auto-fetch walls only when a wall-dependent feature is actually active
  const isWallLookupNeeded = Boolean(
    wallMagnetPanelEnabled || wallMagnetEnabled || hudDrawer === 'wall' || tpConfig.enabled
  );
  React.useEffect(() => {
    if (!isOpen || !isWallLookupNeeded) return;
    const hasBuy = Boolean(orderbookWalls?.some((w) => w.type === 'buy'));
    const hasSell = Boolean(orderbookWalls?.some((w) => w.type === 'sell'));
    if (hasBuy && hasSell) return;
    fetchNearestWalls();
    const tId = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        fetchNearestWalls();
      }
    }, 3500);
    return () => clearInterval(tId);
  }, [isOpen, isWallLookupNeeded, orderbookWalls, fetchNearestWalls]);

  // Persist Wall Magnet & SmartPeg strategy preferences across reloads
  React.useEffect(() => {
    try {
      localStorage.setItem(
        'cosmo_manual_wall_magnet_cfg_v1',
        JSON.stringify({
          wallMagnetEnabled,
          pegStrategy: smartPegStrategy,
          wallMultiplier: smartPegWallMultiplier,
          frontRunTicks: smartPegFrontRunTicks,
          antiSpoof: smartPegAntiSpoof,
        })
      );
    } catch { }
  }, [wallMagnetEnabled, smartPegStrategy, smartPegWallMultiplier, smartPegFrontRunTicks, smartPegAntiSpoof]);

  // Persist Risk Sizing preference across reloads
  React.useEffect(() => {
    try {
      localStorage.setItem(
        'cosmo_manual_risk_cfg_v1',
        JSON.stringify({
          sizingMode,
          riskAmountInput,
        })
      );
    } catch { }
  }, [sizingMode, riskAmountInput]);

  const effectiveWalls = React.useMemo<OrderbookWall[]>(() => {
    const parentWalls = orderbookWalls || [];
    if (parentWalls.length === 0) return fetchedWalls;
    const hasBuy = parentWalls.some((w) => w.type === 'buy');
    const hasSell = parentWalls.some((w) => w.type === 'sell');
    if (hasBuy && hasSell) return parentWalls;
    const supplemented = [...parentWalls];
    for (const fw of fetchedWalls) {
      if ((fw.type === 'buy' && !hasBuy) || (fw.type === 'sell' && !hasSell)) {
        supplemented.push(fw);
      }
    }
    return supplemented;
  }, [orderbookWalls, fetchedWalls]);

  const wallTargets = React.useMemo(
    () => findBestWallsForTrade(effectiveWalls, effectiveCurrentPrice, smartPegFrontRunTicks),
    [effectiveWalls, effectiveCurrentPrice, smartPegFrontRunTicks]
  );

  // Track Shift key during drag for temporary Wall Magnet override
  React.useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setIsShiftPressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setIsShiftPressed(false);
    };
    const onBlur = () => setIsShiftPressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isOpen]);

  // Sync Drag-to-Chart Wall Magnet config for OrderFlowChart ghost lines
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isOpen) {
      delete (window as any)._cosmoWallMagnetConfig;
      return;
    }
    (window as any)._cosmoWallMagnetConfig = {
      active: Boolean(wallMagnetEnabled || isShiftPressed),
      frontRunTicks: smartPegFrontRunTicks,
    };
    return () => {
      delete (window as any)._cosmoWallMagnetConfig;
    };
  }, [isOpen, wallMagnetEnabled, isShiftPressed, smartPegFrontRunTicks]);

  // Smart default value calculator when user switches TP/SL mode (% <-> $ <-> Absolute)
  const getSmartGapValue = React.useCallback((
    targetMode: 'percentage' | 'price' | 'absolute',
    isTp: boolean,
    side: 'Buy' | 'Sell' = tradeSide
  ): string => {
    const defaultPct = isTp ? 1.5 : 1.0;
    if (targetMode === 'percentage') {
      return defaultPct.toString();
    }
    const refPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;
    if (refPrice <= 0) {
      return isTp ? '0.0003' : '0.0001';
    }
    const decimals = refPrice >= 1000 ? 2 : refPrice >= 1 ? 4 : refPrice >= 0.001 ? 5 : 7;
    if (targetMode === 'price') {
      const rawGap = refPrice * (defaultPct / 100);
      const minTick = Math.pow(10, -decimals);
      const clampedGap = Math.max(minTick, Number(rawGap.toFixed(decimals)));
      return clampedGap.toString();
    }
    // targetMode === 'absolute'
    const dir = isTp
      ? (side === 'Buy' ? 1 : -1)
      : (side === 'Buy' ? -1 : 1);
    const absTarget = refPrice * (1 + dir * (defaultPct / 100));
    return Math.max(Math.pow(10, -decimals), Number(absTarget.toFixed(decimals))).toString();
  }, [effectiveOrderPrice, effectiveCurrentPrice, tradeSide]);

  // Unified eligibility check for Native Binance Spot OTO/OTOCO (supports both Full 3-Leg OTOCO and Hybrid 2-Leg OTO + Smart Chase SL)
  const canConfigureNativeTpSl = React.useMemo(() => {
    if (isFutures) return false;
    if (orderType !== 'Limit') return false;
    if (!tpConfig.enabled && !slConfig.enabled) return false;
    const hasNativeTpLeg = tpConfig.enabled && tpConfig.orderType !== 'Market';
    const isSmartChaseSl = slConfig.enabled && (slConfig.type === 'smart_chase' || slConfig.type === 'trailing_chase');
    const isExchangeNativeSl = slConfig.enabled && (slConfig.type === 'fixed' || slConfig.type === 'trailing');
    // Note: Exchange Native Trailing / ATR / Auto-BE automatically snap to Fixed Stop once Native OTO/OTOCO is active
    if (hasNativeTpLeg && (!slConfig.enabled || isSmartChaseSl || isExchangeNativeSl)) {
      return true;
    }
    if (!tpConfig.enabled && isExchangeNativeSl) {
      return true;
    }
    return false;
  }, [isFutures, orderType, tpConfig.enabled, tpConfig.orderType, slConfig.enabled, slConfig.type]);

  const isNativeTpSlSupported = React.useMemo(() => {
    return canConfigureNativeTpSl && !isAutoLimit;
  }, [canConfigureNativeTpSl, isAutoLimit]);

  const isNativeExchangeSlLockedToFixed = Boolean(!isFutures && orderType === 'Limit' && useNativeTpSl && !isAutoLimit);

  // When Native Binance OTO/OTOCO is active and Exchange Native SL is selected, keep only Fixed Stop active (auto-snap from Trailing/ATR/Auto-BE)
  React.useEffect(() => {
    if (!isNativeExchangeSlLockedToFixed || !slConfig.enabled) return;
    if (
      slConfig.type === 'trailing' ||
      (slConfig.type === 'fixed' &&
        (slConfig.mode === 'atr' || slConfig.autoBreakevenEnabled))
    ) {
      setSlConfig(prev => ({
        ...prev,
        type: 'fixed',
        mode: prev.mode === 'atr' ? 'percentage' : prev.mode,
        value: prev.mode === 'atr' ? getSmartGapValue('percentage', false) : prev.value,
        autoBreakevenEnabled: false,
      }));
    }
  }, [
    isNativeExchangeSlLockedToFixed,
    slConfig.enabled,
    slConfig.type,
    slConfig.mode,
    slConfig.autoBreakevenEnabled,
    getSmartGapValue
  ]);

  const buildAttachedSlPayload = React.useCallback((overrideValue?: number) => ({
    ...slConfig,
    enabled: true,
    type: slConfig.type,
    mode: slConfig.mode,
    value: overrideValue !== undefined ? overrideValue : Number(slConfig.value || 0),
    atr_period: slConfig.atrPeriod,
    atr_multiplier: slConfig.atrMultiplier,
    atr_timeframe: slConfig.atrTimeframe,
    timeout_mins: slConfig.timeoutMins,
    smart_chase_deviation_pct: slConfig.smartChaseDeviationPct ?? 5.0,
    smartChaseDeviationPct: slConfig.smartChaseDeviationPct ?? 5.0,
    smart_chase_delay_ms: slConfig.smartChaseDelayMs ?? 1500,
    smartChaseDelayMs: slConfig.smartChaseDelayMs ?? 1500,
    smart_chase_max_attempts: slConfig.smartChaseMaxAttempts !== undefined && slConfig.smartChaseMaxAttempts !== null ? slConfig.smartChaseMaxAttempts : 10000,
    smartChaseMaxAttempts: slConfig.smartChaseMaxAttempts !== undefined && slConfig.smartChaseMaxAttempts !== null ? slConfig.smartChaseMaxAttempts : 10000,
    smart_chase_mode: slConfig.smartChaseMode || 'dynamic_bbo',
    smartChaseMode: slConfig.smartChaseMode || 'dynamic_bbo',
    smart_chase_trigger_source: slConfig.smartChaseTriggerSource || 'bid_ask',
    smartChaseTriggerSource: slConfig.smartChaseTriggerSource || 'bid_ask',
    smart_chase_peg_strategy: slConfig.smartChasePegStrategy || 'bbo',
    smartChasePegStrategy: slConfig.smartChasePegStrategy || 'bbo',
    smart_chase_wall_multiplier: slConfig.smartChaseWallMultiplier ?? 2.5,
    smartChaseWallMultiplier: slConfig.smartChaseWallMultiplier ?? 2.5,
    auto_breakeven_enabled: slConfig.autoBreakevenEnabled,
    autoBreakevenEnabled: slConfig.autoBreakevenEnabled,
    auto_breakeven_trigger_pct: slConfig.autoBreakevenTriggerPct ?? 1.0,
    autoBreakevenTriggerPct: slConfig.autoBreakevenTriggerPct ?? 1.0,
    auto_breakeven_buffer_pct: slConfig.autoBreakevenBufferPct ?? 0.05,
    autoBreakevenBufferPct: slConfig.autoBreakevenBufferPct ?? 0.05,
    anti_wick_mode: slConfig.antiWickMode || 'instant',
    antiWickMode: slConfig.antiWickMode || 'instant',
    anti_wick_dwell_seconds: slConfig.antiWickDwellSeconds ?? 3,
    antiWickDwellSeconds: slConfig.antiWickDwellSeconds ?? 3,
    anti_wick_timeframe: slConfig.antiWickTimeframe || '1m',
    antiWickTimeframe: slConfig.antiWickTimeframe || '1m',
    anti_wick_disaster_pct: slConfig.antiWickDisasterPct ?? 2.0,
    antiWickDisasterPct: slConfig.antiWickDisasterPct ?? 2.0,
  }), [slConfig]);

  const handleMoveToBreakeven = React.useCallback(async () => {
    if (!selectedApi || !activeSymbol) return;
    setIsMovingBreakeven(true);
    try {
      const res = await manualTradeService.moveSlToBreakeven(
        Number(selectedApi),
        activeSymbol,
        slConfig.autoBreakevenBufferPct ?? 0.05,
        Number(positionData?.entry_price || 0)
      );
      toast.success(res?.message || `🛡️ SL moved to Breakeven!`);
      fetchActiveBrackets(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || err?.message || 'Could not move SL to Breakeven');
    } finally {
      setIsMovingBreakeven(false);
    }
  }, [selectedApi, activeSymbol, slConfig.autoBreakevenBufferPct, positionData?.entry_price, fetchActiveBrackets]);

  const riskSizing = React.useMemo(() => {
    const mode = sizingMode === 'risk_pct' ? 'risk_pct' : 'risk_usd';
    const refPx = effectiveOrderPrice || effectiveCurrentPrice || Number(limitPrice) || 0;
    return calculateRiskBasedPositionSize({
      riskValue: parseFloat(riskAmountInput) || 0,
      riskMode: mode,
      entryPrice: refPx,
      side: tradeSide,
      slConfig,
      balance: balanceData,
      isFutures,
      leverage,
      reduceOnly,
      positionData,
      isInverseFutures,
      contractSize,
    });
  }, [
    sizingMode,
    riskAmountInput,
    effectiveOrderPrice,
    effectiveCurrentPrice,
    limitPrice,
    tradeSide,
    slConfig,
    balanceData,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    isInverseFutures,
    contractSize,
  ]);

  // Keep `size` synced in Base units whenever Risk Sizing mode is active
  React.useEffect(() => {
    if (sizingMode === 'standard') return;
    if (sizeMode !== 'base') {
      setSizeMode('base');
    }
    if (riskSizing.baseAmount > 0) {
      const dec = riskSizing.baseAmount < 1 ? 6 : 4;
      const nextStr = Number(riskSizing.baseAmount.toFixed(dec)).toString();
      setSize(nextStr);
      setSelectedPercent(null);
    } else {
      setSize('');
      setSelectedPercent(null);
    }
  }, [sizingMode, riskSizing.baseAmount, sizeMode]);

  // Derived total base amount currently configured (falls back to selected % balance if size input is empty)
  const currentBaseAmount = React.useMemo(() => {
    if (sizingMode !== 'standard') {
      return riskSizing.baseAmount;
    }
    const p = effectiveOrderPrice || effectiveCurrentPrice || Number(limitPrice) || 0;
    const raw = parseFloat(size);
    if (!isNaN(raw) && raw > 0) {
      return sizeMode === 'quote' ? (p > 0 ? raw / p : 0) : raw;
    }
    if (balanceData && p > 0) {
      const pctNum = parseFloat((selectedPercent || '100%').replace('%', '')) / 100;
      const pctFactor = !isNaN(pctNum) && pctNum > 0 ? pctNum : 1;
      if (!isFutures) {
        return tradeSide === 'Buy'
          ? ((balanceData.quote_free || 0) * pctFactor) / p
          : (balanceData.base_free || 0) * pctFactor;
      }
      const effLev = Math.max(1, Number(leverage) || 1);
      if (reduceOnly && positionData && positionData.amount > 0) {
        return positionData.amount * pctFactor;
      }
      if (isInverseFutures) {
        return (balanceData.base_free || 0) * 0.99 * effLev * pctFactor;
      }
      return ((balanceData.quote_free || 0) * 0.985 * effLev * pctFactor) / p;
    }
    return 0;
  }, [
    sizingMode,
    riskSizing.baseAmount,
    size,
    sizeMode,
    effectiveOrderPrice,
    effectiveCurrentPrice,
    limitPrice,
    balanceData,
    selectedPercent,
    isFutures,
    isInverseFutures,
    leverage,
    reduceOnly,
    positionData,
    tradeSide,
  ]);

  const {
    feeProfile,
    isLoadingFees,
    bnbDiscountEnabled,
    setBnbDiscountEnabled,
    refreshFees,
  } = useTradingFeeProfile({
    apiKeyId: selectedApi,
    symbol: activeSymbol,
    exchangeId: activeExchangeId,
    isFutures,
    isInverse: isInverseFutures,
    enabled: isOpen && feeEstimatorEnabled,
  });

  const tradePnlPreview = React.useMemo(() => {
    const refPx = effectiveOrderPrice || effectiveCurrentPrice || Number(limitPrice) || 0;
    return calculateTradePnlAndRRPreview({
      baseAmount: currentBaseAmount,
      entryPrice: refPx,
      side: tradeSide,
      tpConfig,
      slConfig,
      orderType,
      isFutures,
    });
  }, [currentBaseAmount, effectiveOrderPrice, effectiveCurrentPrice, limitPrice, tradeSide, tpConfig, slConfig, orderType, isFutures]);

  const tradeFeeBreakdown = React.useMemo(() => {
    const refPx = effectiveOrderPrice || effectiveCurrentPrice || Number(limitPrice) || 0;
    return calculateTradeFeeBreakdown({
      symbol: activeSymbol,
      exchangeId: activeExchangeId,
      feeProfile,
      bnbDiscountEnabled,
      isFutures,
      isInverse: isInverseFutures,
      leverage,
      baseAmount: currentBaseAmount,
      entryPrice: refPx,
      tpPrice: tradePnlPreview.tpPrice,
      slPrice: tradePnlPreview.slPrice,
      side: tradeSide,
      orderType,
      tpConfig,
      slConfig,
    });
  }, [
    activeSymbol,
    activeExchangeId,
    feeProfile,
    bnbDiscountEnabled,
    isFutures,
    isInverseFutures,
    leverage,
    currentBaseAmount,
    effectiveOrderPrice,
    effectiveCurrentPrice,
    limitPrice,
    tradePnlPreview.tpPrice,
    tradePnlPreview.slPrice,
    tradeSide,
    orderType,
    tpConfig,
    slConfig,
  ]);

  // Automatically disarm Multi-TP Ladder whenever Take-Profit is toggled OFF
  React.useEffect(() => {
    if (!tpConfig.enabled && multiTpEnabled) {
      setMultiTpEnabled(false);
    }
  }, [tpConfig.enabled, multiTpEnabled]);

  // Re-arm Draft Preview ONLY when the user intentionally turns TP/SL ON or edits values/side/symbol for a new setup
  // (Never re-arm just because they turned a leg OFF after firing a trade!)
  const prevDraftIntentRef = React.useRef<{
    tpEnabled: boolean;
    slEnabled: boolean;
    multiTpEnabled: boolean;
    sig: string;
  } | null>(null);
  React.useEffect(() => {
    const sig = JSON.stringify([
      activeSymbol,
      tradeSide,
      tpConfig.mode,
      tpConfig.value,
      slConfig.mode,
      slConfig.value,
      tpLadder,
    ]);
    const prev = prevDraftIntentRef.current;
    if (prev) {
      const turnedOnLeg =
        (!prev.tpEnabled && tpConfig.enabled) ||
        (!prev.slEnabled && slConfig.enabled) ||
        (!prev.multiTpEnabled && multiTpEnabled);
      const editedParams = prev.sig !== sig;
      if (turnedOnLeg || editedParams) {
        setDraftPreviewArmed(true);
      }
    }
    prevDraftIntentRef.current = {
      tpEnabled: tpConfig.enabled,
      slEnabled: slConfig.enabled,
      multiTpEnabled,
      sig,
    };
  }, [
    activeSymbol,
    tradeSide,
    tpConfig.enabled,
    tpConfig.mode,
    tpConfig.value,
    slConfig.enabled,
    slConfig.mode,
    slConfig.value,
    multiTpEnabled,
    tpLadder,
  ]);

  // Phase 2 & 3: Publish Live Pre-Trade Draft Preview Lines (Entry, TP / Multi-TP Ladder, SL) to Chart
  // Automatically hides as soon as TP & SL are turned OFF or after a real trade is fired!
  React.useEffect(() => {
    const refPx = effectiveOrderPrice || effectiveCurrentPrice || Number(limitPrice) || 0;
    const hasBracketPreview = tpConfig.enabled || slConfig.enabled;
    const hasPreview = Boolean(
      isOpen &&
      draftPreviewArmed &&
      refPx > 0 &&
      hasBracketPreview
    );

    if (!hasPreview) {
      publishDraftBracketState(null);
      return;
    }

    const activeMultiTp = Boolean(tpConfig.enabled && multiTpEnabled);
    const ladderPreview = activeMultiTp
      ? tpLadder
          .map((t) => ({
            id: t.id,
            label: t.label,
            price: resolveLadderTierPrice(t, refPx, tradeSide),
            pctShare: t.pctShare,
          }))
          .filter((t) => t.price > 0 && t.pctShare > 0)
      : undefined;

    publishDraftBracketState({
      active: true,
      symbol: activeSymbol,
      side: tradeSide,
      orderType,
      entryPrice: refPx,
      baseAmount: currentBaseAmount,
      leverage: isFutures ? leverage : 1,
      tpEnabled: tpConfig.enabled,
      tpPrice: tpConfig.enabled ? (tradePnlPreview.tpPrice ?? null) : null,
      slEnabled: slConfig.enabled,
      slPrice: slConfig.enabled ? (tradePnlPreview.slPrice ?? null) : null,
      multiTpEnabled: activeMultiTp,
      tpLadder: ladderPreview,
      makerFeeRate: feeProfile?.maker_rate,
      takerFeeRate: feeProfile?.taker_rate,
    });
  }, [
    isOpen,
    draftPreviewArmed,
    activeSymbol,
    tradeSide,
    orderType,
    effectiveOrderPrice,
    effectiveCurrentPrice,
    limitPrice,
    currentBaseAmount,
    isFutures,
    leverage,
    tpConfig.enabled,
    slConfig.enabled,
    tradePnlPreview.tpPrice,
    tradePnlPreview.slPrice,
    multiTpEnabled,
    tpLadder,
    feeProfile?.maker_rate,
    feeProfile?.taker_rate,
  ]);

  React.useEffect(() => {
    return () => {
      publishDraftBracketState(null);
    };
  }, []);

  // Two-Way Sync: When user drags Draft Entry / TP / SL / TP-Ladder pills on the chart, update modal inputs live!
  React.useEffect(() => {
    return subscribeDraftBracketChartPatch((patch) => {
      if (normalizeDraftSymbol(patch.symbol) !== normalizeDraftSymbol(activeSymbol)) return;
      if (patch.entryPrice && patch.entryPrice > 0) {
        setIsAutoLimit(false);
        setLimitPrice(String(patch.entryPrice));
      }
      if (patch.tpPrice && patch.tpPrice > 0) {
        setTpConfig((prev) => ({
          ...prev,
          enabled: true,
          mode: 'absolute',
          value: String(patch.tpPrice),
        }));
      }
      if (patch.slPrice && patch.slPrice > 0) {
        setSlConfig((prev) => ({
          ...prev,
          enabled: true,
          mode: 'absolute',
          value: String(patch.slPrice),
        }));
      }
      if (patch.tpLadderId && patch.tpLadderPrice && patch.tpLadderPrice > 0) {
        setTpLadder((prev) =>
          prev.map((tier) =>
            tier.id === patch.tpLadderId
              ? { ...tier, mode: 'absolute', value: String(patch.tpLadderPrice) }
              : tier
          )
        );
      }
    });
  }, [activeSymbol]);

  const buildMultiTpTargetsPayload = React.useCallback(() => {
    if (!multiTpEnabled) return undefined;
    const valid = tpLadder
      .map((t) => ({
        mode: t.mode,
        value: Number(t.value),
        pct_share: Number(t.pctShare),
        order_type: tpConfig.orderType,
      }))
      .filter((t) => Number.isFinite(t.value) && t.value > 0 && Number.isFinite(t.pct_share) && t.pct_share > 0);
    return valid.length >= 2 ? valid : undefined;
  }, [multiTpEnabled, tpLadder, tpConfig.orderType]);

  const handleDeployTpLadderToPosition = React.useCallback(async () => {
    if (!selectedApi || isDeployingLadder) return;
    const totalShare = tpLadder.reduce((a, t) => a + (Number(t.pctShare) || 0), 0);
    if (Math.abs(totalShare - 100) > 0.5) {
      toast.error(`Multi-TP split must total 100% (currently ${totalShare}%)`);
      return;
    }

    const hasPos = Boolean(isFutures && positionData && positionData.amount > 0);
    const totalQty = hasPos
      ? (isInverseFutures && positionData?.contracts && positionData.contracts > 0
          ? positionData.contracts
          : Number(positionData?.amount || 0))
      : Number(balanceData?.base_free || 0);

    if (!Number.isFinite(totalQty) || totalQty <= 0) {
      toast.error('No active position or Spot balance available to deploy TP Ladder');
      return;
    }

    const posSide: 'Buy' | 'Sell' = hasPos
      ? (String(positionData?.side || 'long').toLowerCase() === 'short' ? 'Sell' : 'Buy')
      : 'Buy';
    const refEntry = Number(positionData?.entry_price || effectiveCurrentPrice || 0);
    if (refEntry <= 0) {
      toast.error('Unable to resolve reference entry price');
      return;
    }

    const legs = tpLadder
      .map((t) => ({
        label: t.label,
        price: resolveLadderTierPrice(t, refEntry, posSide),
        qty: totalQty * (t.pctShare / 100),
      }))
      .filter((l) => l.price > 0 && l.qty > 0);

    if (legs.length === 0) {
      toast.error('Please configure valid TP ladder targets');
      return;
    }

    setIsDeployingLadder(true);
    const toastId = toast.loading(`Deploying ${legs.length}-Step TP Ladder (${legs.map(l => l.label).join('/')})...`);
    let placed = 0;
    let lastErr = '';
    try {
      for (const leg of legs) {
        try {
          await manualTradeService.placeDragBracket({
            apiKeyId: Number(selectedApi),
            symbol: activeSymbol,
            bracketType: 'tp',
            price: leg.price,
            amount: leg.qty,
            isFutures,
            side: posSide.toLowerCase(),
            tpConfig,
            entryPrice: refEntry,
          });
          placed += 1;
        } catch (err: any) {
          lastErr = err?.response?.data?.detail || err?.message || 'Placement failed';
        }
      }
      if (placed === legs.length) {
        setDraftPreviewArmed(false);
        publishDraftBracketState(null);
        toast.success(`🎯 Deployed ${placed}-Step TP Ladder on ${activeSymbol}!`, { id: toastId });
      } else if (placed > 0) {
        setDraftPreviewArmed(false);
        publishDraftBracketState(null);
        toast.success(`🎯 Placed ${placed}/${legs.length} TP legs (${lastErr})`, { id: toastId });
      } else {
        toast.error(`TP Ladder failed: ${lastErr}`, { id: toastId });
      }
      fetchBalance(true);
      fetchActiveBrackets(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
    } finally {
      setIsDeployingLadder(false);
    }
  }, [
    selectedApi,
    isDeployingLadder,
    tpLadder,
    isFutures,
    isInverseFutures,
    positionData,
    balanceData,
    effectiveCurrentPrice,
    activeSymbol,
    tpConfig,
    fetchBalance,
    fetchActiveBrackets,
  ]);

  // Derived effective iceberg visible quantity in base asset
  const effectiveIcebergQty = React.useMemo(() => {
    if (!isIceberg || currentBaseAmount <= 0) return 0;
    if (icebergMode === 'percent') {
      const pct = parseFloat(icebergPercent);
      return !isNaN(pct) && pct > 0 && pct < 100 ? (currentBaseAmount * pct) / 100 : 0;
    } else {
      const qty = parseFloat(icebergCustomQty);
      return !isNaN(qty) && qty > 0 ? qty : 0;
    }
  }, [isIceberg, icebergMode, icebergPercent, icebergCustomQty, currentBaseAmount]);

  const calculateSize = React.useCallback((
    pctStr: string,
    balance: FastBalanceResponse | null,
    price: number,
    mode: 'base' | 'quote',
    side: 'Buy' | 'Sell',
    futures: boolean,
    lev: number,
    redOnly: boolean,
    pos: FastPositionResponse | null
  ) => {
    if (!balance || price <= 0) return '';
    const percentage = Number(pctStr.replace('%', '')) / 100;
    if (isNaN(percentage) || percentage <= 0) return '';

    // Support Coin-Margined Inverse Futures (e.g. DOGE/USD:DOGE)
    if (isInverseFutures) {
      const formatInverseSize = (targetCont: number) => {
        if (mode === 'quote') {
          return (targetCont * contractSize).toString();
        }
        const baseAmt = (targetCont * contractSize) / price;
        return baseAmt < 1
          ? Number(baseAmt.toFixed(6)).toString()
          : Number(baseAmt.toFixed(4)).toString();
      };
      if (redOnly && pos && ((pos.contracts && pos.contracts > 0) || pos.amount > 0)) {
        const totalCont = (pos.contracts && pos.contracts > 0)
          ? pos.contracts
          : Math.max(1, Math.round((pos.amount * price) / contractSize));
        const targetCont = Math.max(1, Math.floor(totalCont * percentage));
        return formatInverseSize(targetCont);
      }
      const totalNotionalUSD = (balance.base_free || 0) * 0.99 * price * lev;
      const targetCont = Math.floor((totalNotionalUSD * percentage) / contractSize);
      if (targetCont <= 0) return '';
      return formatInverseSize(targetCont);
    }

    let maxValue = 0;
    if (mode === 'quote') {
      if (futures) {
        if (redOnly && pos && pos.amount > 0) {
          maxValue = pos.amount * price;
        } else {
          maxValue = (balance.quote_free || 0) * lev;
        }
      } else if (side === 'Buy') {
        maxValue = balance.quote_free || 0;
      } else {
        maxValue = (balance.base_free || 0) * price;
      }
    } else {
      if (futures) {
        if (redOnly && pos && pos.amount > 0) {
          maxValue = pos.amount;
        } else {
          maxValue = ((balance.quote_free || 0) * lev) / price;
        }
      } else if (side === 'Buy') {
        maxValue = (balance.quote_free || 0) / price;
      } else {
        maxValue = balance.base_free || 0;
      }
    }

    // Apply a 1.5% safety cushion at 100% on Futures opening orders so Binance's
    // initial-margin + assumed open-loss/taker-fee reserve never rejects with -2019.
    const effectivePct = (futures && !redOnly) ? Math.min(percentage, 0.985) : percentage;
    const val = maxValue * effectivePct;
    const decimals = mode === 'quote' ? 2 : 6;
    const rounded = Math.floor(val * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return rounded > 0 ? rounded.toString() : '';
  }, [isInverseFutures, contractSize]);

  // Automatically recalculate size when selectedPercent is active and balance/price/settings change
  React.useEffect(() => {
    if (selectedPercent && balanceData && effectiveOrderPrice > 0) {
      const calculated = calculateSize(
        selectedPercent,
        balanceData,
        effectiveOrderPrice,
        sizeMode,
        tradeSide,
        isFutures,
        leverage,
        reduceOnly,
        positionData
      );
      if (calculated) {
        setSize(calculated);
      }
    }
  }, [
    selectedPercent,
    balanceData,
    effectiveOrderPrice,
    sizeMode,
    tradeSide,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    calculateSize
  ]);

  const sliderPercentValue = React.useMemo(() => {
    if (selectedPercent) {
      const parsed = Number(selectedPercent.replace('%', ''));
      if (!isNaN(parsed)) return Math.max(0, Math.min(100, Math.round(parsed)));
    }
    if (!size || Number(size) <= 0 || !balanceData || effectiveOrderPrice <= 0) return 0;
    const maxStr = calculateSize(
      '100%',
      balanceData,
      effectiveOrderPrice,
      sizeMode,
      tradeSide,
      isFutures,
      leverage,
      reduceOnly,
      positionData
    );
    const maxVal = Number(maxStr);
    if (!maxVal || maxVal <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((Number(size) / maxVal) * 100)));
  }, [
    selectedPercent,
    size,
    balanceData,
    effectiveOrderPrice,
    sizeMode,
    tradeSide,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    calculateSize
  ]);

  const handlePercentSliderChange = React.useCallback((pctNum: number) => {
    setSizingMode('standard');
    const clamped = Math.max(0, Math.min(100, Math.round(pctNum)));
    if (clamped === 0) {
      setSelectedPercent(null);
      setSize('');
      return;
    }
    const pctStr = `${clamped}%`;
    setSelectedPercent(pctStr);
    if (balanceData && effectiveOrderPrice > 0) {
      let newSize = calculateSize(
        pctStr,
        balanceData,
        effectiveOrderPrice,
        sizeMode,
        tradeSide,
        isFutures,
        leverage,
        reduceOnly,
        positionData
      );
      if (!newSize && !isFutures) {
        const altSide: 'Buy' | 'Sell' = tradeSide === 'Buy' ? 'Sell' : 'Buy';
        const altSize = calculateSize(
          pctStr,
          balanceData,
          effectiveOrderPrice,
          sizeMode,
          altSide,
          isFutures,
          leverage,
          reduceOnly,
          positionData
        );
        if (altSize) {
          setTradeSide(altSide);
          newSize = altSize;
        }
      }
      if (newSize) {
        setSize(newSize);
      }
    }
  }, [
    balanceData,
    effectiveOrderPrice,
    sizeMode,
    tradeSide,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    calculateSize
  ]);

  // Synchronized Side Switch Handler (Keeps Full Modal and Minimized HUD 100% aligned)
  const handleSideChange = React.useCallback((newSide: 'Buy' | 'Sell') => {
    if (newSide === tradeSide) return;
    setTradeSide(newSide);

    if (selectedPercent && balanceData && effectiveOrderPrice > 0) {
      const recalculated = calculateSize(
        selectedPercent,
        balanceData,
        effectiveOrderPrice,
        sizeMode,
        newSide,
        isFutures,
        leverage,
        reduceOnly,
        positionData
      );
      if (recalculated && Number(recalculated) > 0) {
        setSize(recalculated);
      }
    }

    if (tpConfig.enabled && tpConfig.mode === 'absolute') {
      setTpConfig(prev => ({
        ...prev,
        value: getSmartGapValue('absolute', true, newSide)
      }));
    }

    if (slConfig.enabled && slConfig.mode === 'absolute') {
      setSlConfig(prev => ({
        ...prev,
        value: getSmartGapValue('absolute', false, newSide)
      }));
    }
  }, [
    tradeSide,
    selectedPercent,
    balanceData,
    effectiveOrderPrice,
    sizeMode,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    calculateSize,
    tpConfig.enabled,
    tpConfig.mode,
    slConfig.enabled,
    slConfig.mode,
    getSmartGapValue
  ]);

  const handleSnapLimitToWall = React.useCallback((wall: OrderbookWall, frontRunPrice: number, side: 'Buy' | 'Sell') => {
    handleSideChange(side);
    if (orderType === 'SmartPeg') {
      setSmartPegStrategy('wall_aware');
      setSmartPegAnchorPrice(frontRunPrice.toString());
      toast.success(
        `⚓ SmartPeg Wall-Aware capped at ${wall.type.toUpperCase()} Wall Front-Run @ $${formatDisplayPrice(frontRunPrice)}`,
        { duration: 2200 }
      );
    } else {
      setOrderType('Limit');
      setIsAutoLimit(false);
      setLimitPrice(frontRunPrice.toString());
      toast.success(
        `🧲 Snapped ${side} Limit front-running ${wall.type.toUpperCase()} Wall @ $${formatDisplayPrice(frontRunPrice)}`,
        { duration: 2200 }
      );
    }
  }, [handleSideChange, orderType]);

  const handleClearPinnedPrice = React.useCallback(() => {
    if (orderType === 'SmartPeg') {
      setSmartPegAnchorPrice('');
      toast('SmartPeg Wall Anchor cleared (Free BBO/Wall Chase)', { icon: '⚓', duration: 1800 });
    } else {
      setIsAutoLimit(true);
      toast('Reset to Auto Best Limit (BBO)', { icon: '⚡', duration: 1800 });
    }
  }, [orderType]);

  const handleSnapTpToWall = React.useCallback((frontRunPrice: number, wall: OrderbookWall) => {
    setTpConfig(prev => ({
      ...prev,
      enabled: true,
      mode: 'absolute',
      value: frontRunPrice.toString(),
    }));
    toast.success(
      `🎯 TP snapped before ${wall.type.toUpperCase()} Wall @ $${formatDisplayPrice(frontRunPrice)}`,
      { duration: 2200 }
    );
  }, []);

  const handleCyclePegStrategy = React.useCallback(() => {
    setSmartPegStrategy(prev => {
      const next: 'bbo' | 'inside_spread' | 'wall_aware' =
        prev === 'bbo' ? 'inside_spread' : prev === 'inside_spread' ? 'wall_aware' : 'bbo';
      toast(
        `Smart Peg Strategy: ${next === 'wall_aware' ? '🧱 Wall-Aware' : next === 'inside_spread' ? '🎯 Inside-Spread' : '⚡ Top BBO'}`,
        { duration: 1800 }
      );
      return next;
    });
  }, []);

  const lastTriggerRef = React.useRef<number>(0);

  // Update limit price when clickedPrice from chart changes via an explicit trigger, or open modal directly when openTrigger fires
  React.useEffect(() => {
    // Only auto-open if a new valid trigger has been dispatched after mounting
    if (openTrigger && openTrigger > 0 && openTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = openTrigger;
      if (clickedPrice && clickedPrice > 0) {
        setOrderType('Limit');
        setIsAutoLimit(false); // Disable auto best limit since user manually picked a price
        setLimitPrice(clickedPrice.toString());
        const inferredSide: 'Buy' | 'Sell' = (effectiveCurrentPrice && clickedPrice < effectiveCurrentPrice) ? 'Buy' : 'Sell';
        handleSideChange(inferredSide);
      }
      setIsOpen(true); // Auto-open minimized Quick-Trade HUD first when Manual Trade is triggered
      setIsMinimized(true);
    } else if (!openTrigger || openTrigger === 0) {
      lastTriggerRef.current = 0;
    }
  }, [clickedPrice, openTrigger]);

  const lastCloseTriggerRef = React.useRef<number>(0);

  React.useEffect(() => {
    if (closeTrigger && closeTrigger > 0 && closeTrigger !== lastCloseTriggerRef.current) {
      lastCloseTriggerRef.current = closeTrigger;
      setIsOpen(false);
      setIsMinimized(true);
      onClose?.();
    } else if (!closeTrigger || closeTrigger === 0) {
      lastCloseTriggerRef.current = 0;
    }
  }, [closeTrigger, onClose]);

  // Update limit price placeholder when currentPrice changes if user hasn't typed
  React.useEffect(() => {
    if (orderType === 'Limit' && !limitPrice && effectiveCurrentPrice) {
      setLimitPrice(effectiveCurrentPrice.toString());
    }
  }, [effectiveCurrentPrice, orderType, limitPrice]);

  // Check if there is any live pending order (limit order, smart bracket) or active futures position to protect
  const hasLivePendingOrPosition = React.useMemo(() => {
    if (openLimitOrders.length > 0 || forceOrderTargets.length > 0 || activeBrackets.length > 0) {
      return true;
    }
    if (isFutures) {
      return Boolean(positionData && positionData.amount > 0 && positionData.side !== 'none');
    }
    return false;
  }, [openLimitOrders.length, forceOrderTargets.length, activeBrackets.length, isFutures, positionData]);

  // Handle Dragging TP / SL Line from Minimized HUD onto the Chart
  const startLineDrag = React.useCallback((e: React.PointerEvent, type: 'tp' | 'sl') => {
    e.preventDefault();
    e.stopPropagation();

    activeDragCleanupRef.current?.();

    if (!selectedApi) {
      toast.error('Please select an API Key first.');
      return;
    }

    const pointerId = e.pointerId;
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(pointerId);
    } catch { }

    activeDragLineRef.current = {
      type,
      pointerId,
      isDragging: true
    };

    const startFn = onChartDragBracketStart || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketStart : null);
    startFn?.(type);

    setActiveDragLine({
      type,
      currentPrice: effectiveCurrentPrice || 0,
      pointerPos: { x: e.clientX, y: e.clientY }
    });

    const onPointerMove = (ev: PointerEvent) => {
      if (!activeDragLineRef.current?.isDragging) return;
      const moveFn = onChartDragBracketMove || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketMove : null);
      const livePrice = moveFn ? moveFn(type, ev.clientX, ev.clientY) : null;

      setActiveDragLine({
        type,
        currentPrice: livePrice !== null && livePrice > 0 ? livePrice : (effectiveCurrentPrice || 0),
        pointerPos: { x: ev.clientX, y: ev.clientY }
      });
    };

    const cleanupDrag = (clearGhostLine: boolean) => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onDragAbort);
      window.removeEventListener('blur', onDragAbort);
      activeDragCleanupRef.current = null;

      try {
        targetEl.releasePointerCapture(pointerId);
      } catch { }

      if (clearGhostLine) {
        activeDragLineRef.current = null;
        setActiveDragLine(null);
        const endFn = onChartDragBracketEnd || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketEnd : null);
        endFn?.(type, -1, -1);
      }
    };

    const onDragAbort = () => {
      cleanupDrag(true);
    };

    const onPointerUp = async (ev: PointerEvent) => {
      cleanupDrag(false);

      const wasDragging = activeDragLineRef.current?.isDragging;
      activeDragLineRef.current = null;
      setActiveDragLine(null);

      if (!wasDragging) return;

      const endFn = onChartDragBracketEnd || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketEnd : null);
      const result = endFn ? endFn(type, ev.clientX, ev.clientY) : { inChart: false, price: null };

      if (!result.inChart || !result.price || result.price <= 0) {
        toast('Drag cancelled (released outside chart)', { icon: '↩️' });
        return;
      }

      const dropPrice = result.price;
      const buyBackSuffix = (type === 'sl' && dropPrice > (effectiveCurrentPrice || 0)) ? ' (BUY-BACK)' : (type === 'tp' && dropPrice < (effectiveCurrentPrice || 0) ? ' (DIP BUY-BACK)' : '');
      const toastId = toast.loading(`Placing ${type.toUpperCase()}${buyBackSuffix} at ${dropPrice < 1 ? dropPrice.toFixed(6) : dropPrice.toFixed(4)}...`);
      let optHudBracketId = '';

      try {
        let targetAmount: number | undefined = undefined;
        let targetSide: string | undefined = undefined;
        let targetOrderId: string | undefined = undefined;

        const resolveTargetFromForceOrder = (target: (typeof forceOrderTargets)[number]) => {
          const isExitOrder = Boolean(target.isSoftwareSL || target.mode === 'TP');
          let resolvedSide: 'buy' | 'sell' = isExitOrder
            ? (target.side === 'buy' ? 'sell' : 'buy')
            : (target.side === 'buy' ? 'buy' : 'sell');

          // Spot / Cash Swing & Chart Geometry Alignment:
          // SL above market -> Buy-Back SL (exit is Buy, so swing entry_side is 'sell').
          // SL below market -> Long SL (exit is Sell, so swing entry_side is 'buy').
          // TP above market -> Long TP (exit is Sell, so swing entry_side is 'buy').
          // TP below market -> Dip Buy-Back TP (exit is Buy, so swing entry_side is 'sell').
          const currentPx = effectiveCurrentPrice || 0;
          if (currentPx > 0 && dropPrice > 0) {
            if (type === 'sl') {
              resolvedSide = dropPrice > currentPx ? 'sell' : 'buy';
            } else if (type === 'tp') {
              resolvedSide = dropPrice > currentPx ? 'buy' : 'sell';
            }
          }

          let resolvedAmount = target.amount;
          if (
            isInverseFutures &&
            positionData &&
            positionData.contracts &&
            positionData.contracts > 0 &&
            positionData.amount > 0 &&
            Math.abs(target.amount - positionData.amount) <= Math.max(1e-8, positionData.amount * 0.02) &&
            Math.abs(target.amount - positionData.contracts) > Math.max(1e-8, positionData.contracts * 0.02)
          ) {
            resolvedAmount = positionData.contracts;
          }
          return {
            amount: resolvedAmount,
            orderId: target.id,
            side: resolvedSide
          };
        };

        // 1. If user has a specific order selected in the HUD dropdown (Row 4), use that order's exact target!
        if (selectedForceTarget && selectedForceTarget.amount > 0) {
          const resolved = resolveTargetFromForceOrder(selectedForceTarget);
          targetAmount = resolved.amount;
          targetOrderId = resolved.orderId;
          targetSide = resolved.side;
        } else if (isFutures && positionData && positionData.amount > 0) {
          // 2. When 'all' is selected in Futures with an active position, target the position directly before any open order fallback
          targetAmount = (isInverseFutures && positionData.contracts && positionData.contracts > 0)
            ? positionData.contracts
            : positionData.amount;
          targetSide = positionData.side.toLowerCase() === 'long' ? 'buy' : 'sell';
          targetOrderId = undefined;
        } else if (forceOrderTargets.length > 0 && selectedForceOrderId === 'all' && forceOrderTargets[0].amount > 0) {
          // 3. Fallback to first active open order/bracket when no futures position is active
          const resolved = resolveTargetFromForceOrder(forceOrderTargets[0]);
          targetAmount = resolved.amount;
          targetOrderId = resolved.orderId;
          targetSide = resolved.side;
        } else {
          // Spot or no active futures position: infer side from chart drop price
          const currentPx = effectiveCurrentPrice || 0;
          if (type === 'tp') {
            targetSide = dropPrice > currentPx ? 'buy' : 'sell';
          } else {
            targetSide = dropPrice < currentPx ? 'buy' : 'sell';
          }

          if (size && Number(size) > 0) {
            targetAmount = sizeMode === 'quote' && dropPrice > 0 ? Number(size) / dropPrice : Number(size);
          } else if (balanceData) {
            const effectiveQuote = (balanceData.quote_free || 0) > 0
              ? (balanceData.quote_free || 0)
              : ((balanceData.quote_total || 0) > 0 ? (balanceData.quote_total || 0) : 0);
            const effectiveBase = (balanceData.base_free || 0) > 0
              ? (balanceData.base_free || 0)
              : ((balanceData.base_total || 0) > 0 ? (balanceData.base_total || 0) : 0);

            if (targetSide === 'sell') {
              if (effectiveQuote > 0 && dropPrice > 0) {
                targetAmount = effectiveQuote / dropPrice;
              } else if (effectiveBase > 0) {
                targetAmount = effectiveBase;
              }
            } else {
              if (effectiveBase > 0) {
                targetAmount = effectiveBase;
              } else if (effectiveQuote > 0 && dropPrice > 0) {
                targetAmount = effectiveQuote / dropPrice;
              }
            }
          }
        }

        const attachedSlPayload = buildAttachedSlPayload(dropPrice);

        // 0ms Optimistic Chart Line before API round-trip
        const exitSideOptimistic: 'buy' | 'sell' = targetSide === 'sell' ? 'buy' : 'sell';
        optHudBracketId = `opt_hud_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        if (typeof window !== 'undefined' && dropPrice > 0) {
          window.dispatchEvent(new CustomEvent('optimisticAddOpenOrder', {
            detail: {
              apiKeyId: Number(selectedApi),
              symbol: activeSymbol,
              order: {
                id: optHudBracketId,
                side: exitSideOptimistic,
                price: dropPrice,
                amount: Number(targetAmount || 0),
                filled: 0,
                remaining: Number(targetAmount || 0),
                isSoftwareSL: type === 'sl',
                mode: type === 'tp' ? 'TP' : (slConfig.type?.toUpperCase() || 'SMART_CHASE'),
                type: type === 'sl' ? (slConfig.type || 'smart_chase') : 'limit',
                entryPrice: Number(positionData?.entry_price || effectiveCurrentPrice || 0) || undefined,
              },
            },
          }));
        }

        const res = await manualTradeService.placeDragBracket({
          apiKeyId: Number(selectedApi),
          symbol: activeSymbol,
          bracketType: type,
          price: dropPrice,
          amount: targetAmount,
          isFutures: isFutures,
          side: targetSide,
          tpConfig: tpConfig,
          slConfig: attachedSlPayload,
          targetOrderId: targetOrderId,
          entryPrice: Number(positionData?.entry_price || 0) || undefined,
        });

        const speedTxt = res?.execution_speed_ms ? ` (${res.execution_speed_ms}ms ⚡)` : '';
        toast.success((res.message || `✅ ${type.toUpperCase()}${buyBackSuffix} placed at ${dropPrice < 1 ? dropPrice.toFixed(6) : dropPrice.toFixed(4)}`) + speedTxt, { id: toastId });

        if (typeof window !== 'undefined') {
          const resolvedPx = Number(res?.price || dropPrice);
          const serverId = String(res?.sl_id || res?.order_id || res?.id || '');
          if (serverId) {
            window.dispatchEvent(new CustomEvent('optimisticAddOpenOrder', {
              detail: {
                apiKeyId: Number(selectedApi),
                symbol: activeSymbol,
                replaceId: optHudBracketId,
                order: {
                  id: serverId,
                  side: exitSideOptimistic,
                  price: resolvedPx,
                  amount: Number(res?.amount || targetAmount || 0),
                  filled: 0,
                  remaining: Number(res?.amount || targetAmount || 0),
                  isSoftwareSL: type === 'sl',
                  mode: type === 'tp' ? 'TP' : (slConfig.type?.toUpperCase() || 'SMART_CHASE'),
                  type: type === 'sl' ? (slConfig.type || 'smart_chase') : 'limit',
                  entryPrice: Number(positionData?.entry_price || effectiveCurrentPrice || 0) || undefined,
                },
              },
            }));
          }
          if (res?.sl_id && Number(res?.price) > 0) {
            window.dispatchEvent(new CustomEvent('optimisticSwapOpenOrder', {
              detail: {
                oldOrderId: String(res.sl_id),
                newOrderId: String(res.sl_id),
                oldPrice: Number(res.old_price) > 0 ? Number(res.old_price) : undefined,
                newPrice: Number(res.price),
                apiKeyId: selectedApi,
                symbol: activeSymbol,
              },
            }));
          }
          if (Array.isArray(res?.replaced_order_ids) && res.replaced_order_ids.length > 0) {
            window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', {
              detail: { orderIds: res.replaced_order_ids, apiKeyId: selectedApi },
            }));
          }
        }
        fetchBalance(true);
        fetchActiveBrackets(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        }
      } catch (err: any) {
        if (typeof window !== 'undefined' && optHudBracketId) {
          window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', {
            detail: { orderId: optHudBracketId, apiKeyId: selectedApi },
          }));
        }
        toast.error(err?.response?.data?.detail || err?.message || `Failed to place ${type.toUpperCase()}`, { id: toastId });
      }
    };

    activeDragCleanupRef.current = () => cleanupDrag(true);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onDragAbort);
    window.addEventListener('blur', onDragAbort);
  }, [selectedApi, onChartDragBracketStart, onChartDragBracketMove, onChartDragBracketEnd, effectiveCurrentPrice, isFutures, isInverseFutures, positionData, balanceData, size, sizeMode, effectiveOrderPrice, tradeSide, activeSymbol, tpConfig, slConfig, fetchBalance, fetchActiveBrackets, hasLivePendingOrPosition, selectedForceTarget, forceOrderTargets, selectedForceOrderId]);

  React.useEffect(() => {
    if (!isOpen) {
      activeDragCleanupRef.current?.();
      activeOrderDragCleanupRef.current?.();
    }
  }, [isOpen]);

  React.useEffect(() => () => {
    activeDragCleanupRef.current?.();
    activeOrderDragCleanupRef.current?.();
  }, []);

  // Dedicated Drag-to-Chart Order Placement (Limit & SmartPeg Anchor)
  const didOrderDragRef = React.useRef<boolean>(false);
  const activeOrderDragCleanupRef = React.useRef<(() => void) | null>(null);

  const handleDragOrderExecute = React.useCallback(async (side: 'Buy' | 'Sell', dropPrice: number) => {
    if (!selectedApi) {
      toast.error('Please select an API Key first.');
      setIsMinimized(false);
      return;
    }

    // 1. Resolve size (Risk Sizing computes exact qty for dropPrice & side; standard mode uses typed/slider qty)
    let resolvedSizeStr = size;
    let riskOverrideBaseAmt: number | null = null;
    if (sizingMode !== 'standard') {
      const dragRisk = calculateRiskBasedPositionSize({
        riskValue: parseFloat(riskAmountInput) || 0,
        riskMode: sizingMode === 'risk_pct' ? 'risk_pct' : 'risk_usd',
        entryPrice: dropPrice,
        side,
        slConfig,
        balance: balanceData,
        isFutures,
        leverage,
        reduceOnly,
        positionData,
        isInverseFutures,
        contractSize,
      });
      if (dragRisk.baseAmount <= 0) {
        toast.error(dragRisk.warning || 'Please set a valid Stop-Loss and Risk amount.');
        return;
      }
      riskOverrideBaseAmt = dragRisk.baseAmount;
      const dec = dragRisk.baseAmount < 1 ? 6 : 4;
      resolvedSizeStr = Number(dragRisk.baseAmount.toFixed(dec)).toString();
    } else if (!resolvedSizeStr || Number(resolvedSizeStr) <= 0) {
      if (selectedPercent && balanceData && dropPrice > 0) {
        const recalculated = calculateSize(
          selectedPercent,
          balanceData,
          dropPrice,
          sizeMode,
          side,
          isFutures,
          leverage,
          reduceOnly,
          positionData
        );
        if (recalculated && Number(recalculated) > 0) {
          resolvedSizeStr = recalculated;
          setSize(recalculated);
        }
      }
    }

    if (!resolvedSizeStr || isNaN(Number(resolvedSizeStr)) || Number(resolvedSizeStr) <= 0) {
      toast.error('Please set an order size in HUD before placing drag order.');
      return;
    }

    // 2. ML Filter check
    if (mlFilterConfig.enabled && !(isFutures && reduceOnly)) {
      if (!mlFilterConfig.modelId) {
        toast.error('🤖 Please select a trained ML Model for the AI Filter, or turn it off.');
        return;
      }
    }

    // 3. Convert quote/base amount
    let baseAmount = riskOverrideBaseAmt !== null ? riskOverrideBaseAmt : Number(resolvedSizeStr);
    let contractsCount: number | undefined = undefined;

    if (isInverseFutures) {
      const usdVal = riskOverrideBaseAmt !== null
        ? riskOverrideBaseAmt * dropPrice
        : (sizeMode === 'quote' ? Number(resolvedSizeStr) : Number(resolvedSizeStr) * dropPrice);
      contractsCount = Math.max(1, Math.round(usdVal / contractSize));
      if (usdVal < (contractSize * 0.9)) {
        toast.error(`❌ Minimum order size is 1 contract ($${contractSize} USD).`);
        return;
      }
      baseAmount = (contractsCount * contractSize) / dropPrice;
    } else if (riskOverrideBaseAmt === null && sizeMode === 'quote') {
      baseAmount = Number(resolvedSizeStr) / dropPrice;
    }

    // 4. Calculate Attached TP / SL Brackets based on dropPrice
    const dragMultiTargets = buildMultiTpTargetsPayload();
    let attachedTpPayload: any = undefined;
    if (dragMultiTargets && dragMultiTargets.length >= 2) {
      attachedTpPayload = {
        enabled: true,
        mode: dragMultiTargets[0].mode,
        value: dragMultiTargets[0].value,
        order_type: tpConfig.orderType,
        timeout_mins: tpConfig.timeoutMins,
        strict_maker: tpConfig.orderType === 'Limit',
        targets: dragMultiTargets,
      };
    } else if (tpConfig.enabled && tpConfig.value && Number(tpConfig.value) > 0) {
      let tpVal = Number(tpConfig.value);
      if (tpConfig.mode === 'absolute') {
        if (side === 'Buy' && tpVal <= dropPrice) {
          tpVal = Number((dropPrice * 1.015).toFixed(4));
        } else if (side === 'Sell' && tpVal >= dropPrice) {
          tpVal = Number((dropPrice * 0.985).toFixed(4));
        }
      }
      attachedTpPayload = {
        enabled: true,
        mode: tpConfig.mode,
        value: tpVal,
        order_type: tpConfig.orderType,
        timeout_mins: tpConfig.timeoutMins
      };
    }

    let attachedSlPayload: any = undefined;
    if (slConfig.enabled) {
      let slVal = Number(slConfig.value || 0);
      if (slConfig.mode === 'absolute') {
        if (side === 'Buy' && slVal >= dropPrice) {
          slVal = Number((dropPrice * 0.99).toFixed(4));
        } else if (side === 'Sell' && slVal <= dropPrice) {
          slVal = Number((dropPrice * 1.01).toFixed(4));
        }
      }
      attachedSlPayload = buildAttachedSlPayload(slVal);
    }

    const isSmartPeg = orderType === 'SmartPeg';
    let dragIcebergQty: number | undefined = undefined;
    if (!isSmartPeg && !isFutures && isIceberg) {
      const rawSlice = icebergMode === 'percent'
        ? (baseAmount * (parseFloat(icebergPercent) || 0)) / 100
        : (parseFloat(icebergCustomQty) || 0);
      if (rawSlice <= 0) {
        toast.error('Please enter a valid visible Iceberg slice quantity.');
        return;
      }
      if (rawSlice >= baseAmount) {
        toast.error(`Iceberg slice (${rawSlice.toFixed(2)}) must be smaller than total order quantity (${baseAmount.toFixed(2)} ${baseCurrency}).`);
        return;
      }
      const sliceNotional = rawSlice * dropPrice;
      if (sliceNotional < 5.0) {
        const minQty = dropPrice > 0 ? Math.ceil(5.05 / dropPrice) : 65;
        toast.error(`❌ Iceberg slice value (~$${sliceNotional.toFixed(2)}) is below Binance minimum $5 notional! Minimum slice is ~${minQty} ${baseCurrency}.`, { duration: 6000 });
        return;
      }
      dragIcebergQty = rawSlice;
    }

    const isExitOrReduceDrag =
      (isFutures && reduceOnly) ||
      (!isFutures && side === 'Sell' && !attachedTpPayload && !attachedSlPayload);
    const dragLatGate = await confirmIfHighLatency({
      actionLabel: `Drag ${side} ${isSmartPeg ? 'SmartPeg' : 'Limit'} (${activeSymbol})`,
      details: `Entry ~$${formatDisplayPrice(dropPrice)} • Qty ${((isInverseFutures && contractsCount) ? contractsCount : baseAmount).toFixed(4)} ${baseCurrency}`,
      isExitOrReduce: isExitOrReduceDrag,
    });
    if (!dragLatGate.proceed) {
      return;
    }

    const toastId = toast.loading(
      isSmartPeg
        ? `⚡ Placing Smart Peg ${side} anchored at $${formatDisplayPrice(dropPrice)}...`
        : `🟢 Placing ${side} Limit Order at $${formatDisplayPrice(dropPrice)}...`
    );

    setIsSubmitting(true);
    setSubmittingSide(side);
    const optAmt = (isInverseFutures && contractsCount) ? contractsCount : baseAmount;
    const optTempId = (typeof window !== 'undefined' && dropPrice > 0) ? `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` : '';
    if (optTempId) {
      window.dispatchEvent(
        new CustomEvent('optimisticAddOpenOrder', {
          detail: {
            apiKeyId: selectedApi ? Number(selectedApi) : undefined,
            symbol: activeSymbol,
            order: {
              id: optTempId,
              side: side.toLowerCase(),
              price: Number(dropPrice),
              amount: Number(optAmt),
              filled: 0,
              remaining: Number(optAmt),
              isSoftwareSL: false,
              mode: 'LIMIT',
              isIceberg: Boolean(dragIcebergQty && dragIcebergQty > 0),
              icebergQty: dragIcebergQty,
            },
          },
        })
      );
    }

    try {
      const paramsPayload: any = isFutures ? { leverage, marginMode, reduceOnly } : {};
      if (isInverseFutures && contractsCount) {
        paramsPayload.contracts = contractsCount;
      }
      if (isSmartPeg) {
        paramsPayload.maxChaseDeviationPct = smartPegMaxDev;
        paramsPayload.pegAnchorPrice = dropPrice;
        paramsPayload.pegStrategy = smartPegStrategy;
        paramsPayload.wallMultiplier = smartPegWallMultiplier;
        paramsPayload.wallFrontRunTicks = smartPegFrontRunTicks;
        paramsPayload.antiSpoofGuard = smartPegAntiSpoof;
      } else {
        paramsPayload.autoBestLimit = false;
        const isSpotIcebergActive = !isFutures && Boolean(dragIcebergQty && dragIcebergQty > 0);
        if (limitPostOnly && !isSpotIcebergActive) {
          paramsPayload.timeInForce = 'postOnly';
        }
      }

      const resolvedExchange = apiKeys.find(k => k.id.toString() === selectedApi)?.exchange || 'binance';

      const payload: any = {
        symbol: activeSymbol,
        side,
        type: isSmartPeg ? 'SmartPeg' : 'Limit',
        amount: optAmt,
        price: dropPrice,
        exchange_id: resolvedExchange,
        api_key_id: selectedApi ? Number(selectedApi) : undefined,
        params: Object.keys(paramsPayload).length > 0 ? paramsPayload : undefined,
        client_timestamp: Date.now(),
        use_native_tp_sl: (!isSmartPeg && canConfigureNativeTpSl && !dragMultiTargets) ? Boolean(useNativeTpSl) : false,
        iceberg_qty: dragIcebergQty,
        attached_tp: attachedTpPayload,
        attached_sl: attachedSlPayload,
        ...(dragLatGate.overriddenHighLatency ? { confirm_high_latency: true } : {}),
      };

      if (mlFilterConfig.enabled && mlFilterConfig.modelId && !(isFutures && reduceOnly)) {
        payload.enable_ml_filter = true;
        payload.ml_model_id = mlFilterConfig.modelId;
        payload.ml_execution_mode = mlFilterConfig.executionMode;
        payload.ml_bullish_threshold = mlFilterConfig.bullishThreshold;
        payload.ml_bearish_threshold = mlFilterConfig.bearishThreshold;
      }

      const orderRes = await manualTradeService.placeOrder(payload);

      if (orderRes?.rejected_by_ai || orderRes?.status === 'rejected_by_ai') {
        if (optTempId) {
          window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: optTempId, apiKeyId: selectedApi } }));
        }
        triggerAiShieldRejection(orderRes, side);
        toast.dismiss(toastId);
        return;
      }
      setAiRejectNotice(null);
      setDraftPreviewArmed(false);
      publishDraftBracketState(null);
      toast.dismiss(toastId);

      const createdOrderId = orderRes?.id;
      const resStatus = String(orderRes?.status || '').toLowerCase();
      if (typeof window !== 'undefined') {
        if (resStatus === 'closed' || resStatus === 'filled') {
          if (optTempId) {
            window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: optTempId, apiKeyId: selectedApi } }));
          }
        } else if (createdOrderId) {
          window.dispatchEvent(
            new CustomEvent('optimisticAddOpenOrder', {
              detail: {
                apiKeyId: selectedApi ? Number(selectedApi) : undefined,
                symbol: activeSymbol,
                replaceId: optTempId || undefined,
                order: {
                  id: String(createdOrderId),
                  side: side.toLowerCase(),
                  price: Number(orderRes?.price || dropPrice),
                  amount: Number(orderRes?.amount || optAmt),
                  filled: 0,
                  remaining: Number(orderRes?.amount || optAmt),
                  isSoftwareSL: false,
                  mode: 'LIMIT',
                  isIceberg: Boolean(dragIcebergQty && dragIcebergQty > 0),
                  icebergQty: dragIcebergQty,
                },
              },
            })
          );
        }
      }
      const aiNote = orderRes?.ai_filter_info ? ` [🤖 ${orderRes.ai_filter_info}]` : '';

      toast.custom(
        (t) => (
          <div
            className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border font-mono shadow-2xl backdrop-blur-xl ${side === 'Buy'
              ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200'
              : 'bg-rose-950/95 border-rose-500/60 text-rose-200'
              }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-base shrink-0">{isSmartPeg ? '⚡' : '✅'}</span>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold truncate">
                  {side} {isSmartPeg ? 'Smart Peg' : 'Limit'} Placed {aiNote}
                </span>
                <span className="text-[10px] text-gray-400 font-mono truncate">
                  {activeSymbol} @ ${formatDisplayPrice(dropPrice)} {createdOrderId ? `• #${createdOrderId}` : ''}
                </span>
              </div>
            </div>
          </div>
        ),
        { duration: 4500 }
      );

      fetchBalance(true);
      fetchActiveBrackets(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
    } catch (err: any) {
      if (optTempId) {
        window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: optTempId, apiKeyId: selectedApi } }));
      }
      const errMsg = err?.response?.data?.detail || err?.message || 'Failed to place order';
      toast.error(`❌ Order Failed: ${errMsg}`, { id: toastId, duration: 5000 });
    } finally {
      setIsSubmitting(false);
      setSubmittingSide(null);
    }
  }, [
    selectedApi,
    sizingMode,
    riskAmountInput,
    size,
    selectedPercent,
    balanceData,
    sizeMode,
    isFutures,
    leverage,
    reduceOnly,
    positionData,
    calculateSize,
    mlFilterConfig,
    isInverseFutures,
    contractSize,
    tpConfig,
    slConfig,
    orderType,
    smartPegMaxDev,
    smartPegStrategy,
    smartPegWallMultiplier,
    smartPegFrontRunTicks,
    smartPegAntiSpoof,
    isNativeTpSlSupported,
    useNativeTpSl,
    apiKeys,
    activeSymbol,
    triggerAiShieldRejection,
    fetchBalance,
    fetchActiveBrackets
  ]);

  const handleOrderPointerDown = React.useCallback((e: React.PointerEvent, side: 'Buy' | 'Sell') => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    const targetEl = e.currentTarget as HTMLElement;

    didOrderDragRef.current = false;
    activeOrderDragCleanupRef.current?.();

    const isSmartPeg = orderType === 'SmartPeg';
    const dragType = isSmartPeg ? (side === 'Buy' ? 'peg_buy' : 'peg_sell') : (side === 'Buy' ? 'buy' : 'sell');

    let hasStartedChartDrag = false;

    const onPointerMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!hasStartedChartDrag && dist > 7) {
        hasStartedChartDrag = true;
        didOrderDragRef.current = true;

        try {
          targetEl.setPointerCapture(pointerId);
        } catch { }

        const startFn = onChartDragBracketStart || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketStart : null);
        startFn?.(dragType);

        setActiveDragLine({
          type: dragType as any,
          currentPrice: effectiveCurrentPrice || 0,
          pointerPos: { x: ev.clientX, y: ev.clientY }
        });
      }

      if (hasStartedChartDrag) {
        const moveFn = onChartDragBracketMove || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketMove : null);
        const livePrice = moveFn ? moveFn(dragType, ev.clientX, ev.clientY) : null;

        setActiveDragLine({
          type: dragType as any,
          currentPrice: livePrice !== null && livePrice > 0 ? livePrice : (effectiveCurrentPrice || 0),
          pointerPos: { x: ev.clientX, y: ev.clientY }
        });
      }
    };

    const cleanup = (abortGhost: boolean) => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerAbort);
      window.removeEventListener('blur', onPointerAbort);
      activeOrderDragCleanupRef.current = null;

      try {
        targetEl.releasePointerCapture(pointerId);
      } catch { }

      if (abortGhost && hasStartedChartDrag) {
        setActiveDragLine(null);
        const endFn = onChartDragBracketEnd || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketEnd : null);
        endFn?.(dragType, -1, -1);
      }
    };

    const onPointerAbort = () => {
      cleanup(true);
    };

    const onPointerUp = async (ev: PointerEvent) => {
      cleanup(false);

      if (hasStartedChartDrag) {
        setActiveDragLine(null);
        const endFn = onChartDragBracketEnd || (typeof window !== 'undefined' ? (window as any)._handleChartDragBracketEnd : null);
        const result = endFn ? endFn(dragType, ev.clientX, ev.clientY) : { inChart: false, price: null };

        if (!result.inChart || !result.price || result.price <= 0) {
          toast('Order drag cancelled (released outside chart)', { icon: '↩️' });
          return;
        }

        await handleDragOrderExecute(side, result.price);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { once: true });
    window.addEventListener('pointercancel', onPointerAbort, { once: true });
    window.addEventListener('blur', onPointerAbort, { once: true });

    activeOrderDragCleanupRef.current = () => cleanup(true);
  }, [
    orderType,
    effectiveCurrentPrice,
    onChartDragBracketStart,
    onChartDragBracketMove,
    onChartDragBracketEnd,
    handleDragOrderExecute
  ]);

  const handleTrade = async (side: 'Buy' | 'Sell') => {
    if (!selectedApi) {
      toast.error('Please select an API Key to execute the trade.');
      setIsMinimized(false);
      return;
    }

    // Sync tradeSide and recalculate percentage/risk-based size when clicking Buy/Sell for the opposite side
    let resolvedSizeStr = size;
    let tradeRiskOverrideBaseAmt: number | null = null;
    if (sizingMode !== 'standard') {
      if (side !== tradeSide) setTradeSide(side);
      const tradeRefPx = effectiveOrderPrice || effectiveCurrentPrice || 0;
      const tradeRisk = calculateRiskBasedPositionSize({
        riskValue: parseFloat(riskAmountInput) || 0,
        riskMode: sizingMode === 'risk_pct' ? 'risk_pct' : 'risk_usd',
        entryPrice: tradeRefPx,
        side,
        slConfig,
        balance: balanceData,
        isFutures,
        leverage,
        reduceOnly,
        positionData,
        isInverseFutures,
        contractSize,
      });
      if (tradeRisk.baseAmount <= 0) {
        toast.error(tradeRisk.warning || 'Please set a valid Stop-Loss and Risk amount.');
        return;
      }
      tradeRiskOverrideBaseAmt = tradeRisk.baseAmount;
      const dec = tradeRisk.baseAmount < 1 ? 6 : 4;
      resolvedSizeStr = Number(tradeRisk.baseAmount.toFixed(dec)).toString();
      setSize(resolvedSizeStr);
    } else if (side !== tradeSide || ((!resolvedSizeStr || Number(resolvedSizeStr) <= 0) && selectedPercent)) {
      if (side !== tradeSide) setTradeSide(side);
      if (selectedPercent && balanceData && effectiveOrderPrice > 0) {
        const recalculated = calculateSize(
          selectedPercent,
          balanceData,
          effectiveOrderPrice,
          sizeMode,
          side,
          isFutures,
          leverage,
          reduceOnly,
          positionData
        );
        if (recalculated && Number(recalculated) > 0) {
          resolvedSizeStr = recalculated;
          setSize(recalculated);
        } else if (!isFutures) {
          toast.error(`Insufficient ${side === 'Buy' ? quoteCurrency : baseCurrency} balance for ${side} order.`);
          return;
        }
      }
    }

    if (!resolvedSizeStr || isNaN(Number(resolvedSizeStr)) || Number(resolvedSizeStr) <= 0) {
      toast.error('Please enter a valid size');
      setIsMinimized(false);
      return;
    }

    if (mlFilterConfig.enabled && !(isFutures && reduceOnly)) {
      if (!mlFilterConfig.modelId) {
        toast.error('🤖 Please select a trained ML Model from Registry for the L2 ML Filter, or turn off the filter.');
        return;
      }
    }

    const refEntryPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;

    if (tpConfig.enabled) {
      const tpVal = Number(tpConfig.value);
      if (!tpConfig.value || isNaN(tpVal) || tpVal <= 0) {
        toast.error('Please enter a valid target gap for the Attached TP.');
        return;
      }
      if (refEntryPrice > 0) {
        let estTp = 0;
        if (tpConfig.mode === 'percentage') {
          estTp = side === 'Buy' ? refEntryPrice * (1 + tpVal / 100) : refEntryPrice * (1 - tpVal / 100);
        } else if (tpConfig.mode === 'price') {
          estTp = side === 'Buy' ? refEntryPrice + tpVal : refEntryPrice - tpVal;
        } else if (tpConfig.mode === 'absolute') {
          estTp = tpVal;
        }
        if (estTp <= 0) {
          toast.error(`❌ Invalid TP price: computed TP (${estTp.toFixed(6)}) must be greater than 0.`);
          return;
        }
        if (side === 'Buy' && estTp <= refEntryPrice) {
          toast.error(`❌ For a BUY order, Take-Profit (${formatDisplayPrice(estTp)}) must be ABOVE entry price (${formatDisplayPrice(refEntryPrice)}).`);
          return;
        }
        if (side === 'Sell' && estTp >= refEntryPrice) {
          toast.error(`❌ For a SELL order, Take-Profit (${formatDisplayPrice(estTp)}) must be BELOW entry price (${formatDisplayPrice(refEntryPrice)}).`);
          return;
        }
        if (Math.abs(estTp - refEntryPrice) / refEntryPrice < 0.00001) {
          toast.error(`❌ TP gap (${tpConfig.value}) is too small for ${activeSymbol} at $${formatDisplayPrice(refEntryPrice)} and would round to entry price.`);
          return;
        }
      }
    }

    if (slConfig.enabled) {
      if (slConfig.mode !== 'atr' && (!slConfig.value || isNaN(Number(slConfig.value)) || Number(slConfig.value) <= 0)) {
        toast.error('Please enter a valid gap for the Attached Stop-Loss.');
        return;
      }
      if (slConfig.mode === 'atr' && (slConfig.atrPeriod <= 0 || slConfig.atrMultiplier <= 0)) {
        toast.error('Please enter a valid ATR Period and Multiplier.');
        return;
      }
      if ((slConfig.type === 'smart_chase' || slConfig.type === 'trailing_chase') && (!slConfig.smartChaseDeviationPct || slConfig.smartChaseDeviationPct <= 0)) {
        toast.error('Please enter a valid Max Deviation (%) for Smart Chase.');
        return;
      }
      if (slConfig.autoBreakevenEnabled && (!slConfig.autoBreakevenTriggerPct || slConfig.autoBreakevenTriggerPct <= 0)) {
        toast.error('Please enter a valid trigger profit % for Auto-Breakeven.');
        return;
      }
      if (slConfig.mode !== 'atr' && refEntryPrice > 0) {
        const slVal = Number(slConfig.value);
        let estSl = 0;
        if (slConfig.mode === 'percentage') {
          estSl = side === 'Buy' ? refEntryPrice * (1 - slVal / 100) : refEntryPrice * (1 + slVal / 100);
        } else if (slConfig.mode === 'price') {
          estSl = side === 'Buy' ? refEntryPrice - slVal : refEntryPrice + slVal;
        } else if (slConfig.mode === 'absolute') {
          estSl = slVal;
        }
        if (estSl <= 0) {
          toast.error(`❌ Invalid SL price: computed SL (${estSl.toFixed(6)}) must be greater than 0.`);
          return;
        }
        if (side === 'Buy' && estSl >= refEntryPrice) {
          toast.error(`❌ For a BUY order, Stop-Loss (${formatDisplayPrice(estSl)}) must be BELOW entry price (${formatDisplayPrice(refEntryPrice)}).`);
          return;
        }
        if (side === 'Sell' && estSl <= refEntryPrice) {
          toast.error(`❌ For a SELL order, Stop-Loss (${formatDisplayPrice(estSl)}) must be ABOVE entry price (${formatDisplayPrice(refEntryPrice)}).`);
          return;
        }
        if (Math.abs(estSl - refEntryPrice) / refEntryPrice < 0.00001) {
          toast.error(`❌ SL gap (${slConfig.value}) is too small for ${activeSymbol} at $${formatDisplayPrice(refEntryPrice)} and would round to entry price.`);
          return;
        }
      }
    }

    // Convert quote amount → base amount / contracts if needed
    let baseAmount = tradeRiskOverrideBaseAmt !== null ? tradeRiskOverrideBaseAmt : Number(resolvedSizeStr);
    let contractsCount: number | undefined = undefined;
    const convPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;

    if (isInverseFutures) {
      if (convPrice <= 0) {
        toast.error('Cannot execute COIN-M trade: reference price is unavailable.');
        return;
      }
      const usdVal = tradeRiskOverrideBaseAmt !== null
        ? tradeRiskOverrideBaseAmt * convPrice
        : (sizeMode === 'quote' ? Number(resolvedSizeStr) : Number(resolvedSizeStr) * convPrice);
      contractsCount = Math.max(1, Math.round(usdVal / contractSize));
      if (usdVal < (contractSize * 0.9)) {
        toast.error(`❌ Minimum order size for ${activeSymbol} is 1 contract ($${contractSize} USD). Current order value is ~$${usdVal.toFixed(2)} USD.`);
        return;
      }
      baseAmount = (contractsCount * contractSize) / convPrice;
    } else if (tradeRiskOverrideBaseAmt === null && sizeMode === 'quote') {
      if (convPrice <= 0) {
        toast.error('Cannot convert: reference price is unavailable.');
        return;
      }
      baseAmount = Number(resolvedSizeStr) / convPrice;
    }

    const isExitOrReduceForm =
      (isFutures && reduceOnly) ||
      (!isFutures && side === 'Sell' && !tpConfig.enabled && !slConfig.enabled);
    const formLatGate = await confirmIfHighLatency({
      actionLabel: `${side} ${orderType} (${activeSymbol})`,
      details: `Qty ${baseAmount.toFixed(4)} ${baseCurrency}`,
      isExitOrReduce: isExitOrReduceForm,
    });
    if (!formLatGate.proceed) {
      return;
    }

    setIsSubmitting(true);
    setSubmittingSide(side);
    let formOptTempId = '';
    try {
      if (orderType === 'Limit' && !isAutoLimit && (!limitPrice || Number(limitPrice) <= 0)) {
        toast.error('Please enter a valid limit price or enable Auto Limit.');
        return; // finally block handles setIsSubmitting(false)
      }

      // Validate Iceberg (Spot Limit only) — compute directly from baseAmount so even empty size input (100% fallback) works
      let resolvedIcebergQty: number | undefined = undefined;
      if (orderType === 'Limit' && !isFutures && isIceberg) {
        const rawSlice = icebergMode === 'percent'
          ? (baseAmount * (parseFloat(icebergPercent) || 0)) / 100
          : (parseFloat(icebergCustomQty) || 0);
        if (rawSlice <= 0) {
          toast.error('Please enter a valid visible Iceberg slice quantity.');
          return;
        }
        if (rawSlice >= baseAmount) {
          toast.error(`Iceberg slice (${rawSlice.toFixed(2)}) must be smaller than total order quantity (${baseAmount.toFixed(2)} ${baseCurrency}).`);
          return;
        }
        const refPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;
        const sliceNotional = rawSlice * refPrice;
        if (sliceNotional < 5.0) {
          const minQty = refPrice > 0 ? Math.ceil(5.05 / refPrice) : 65;
          toast.error(`❌ Iceberg slice value (~$${sliceNotional.toFixed(2)}) is below Binance minimum $5 notional! Minimum slice is ~${minQty} ${baseCurrency}.`, { duration: 6000 });
          return;
        }
        resolvedIcebergQty = rawSlice;
      }

      const paramsPayload: any = isFutures ? { leverage, marginMode, reduceOnly } : {};
      if (isInverseFutures && contractsCount) {
        paramsPayload.contracts = contractsCount;
      }
      const isSpotIcebergActive = !isFutures && Boolean(resolvedIcebergQty && resolvedIcebergQty > 0);
      if (orderType === 'Limit' && isAutoLimit) {
        paramsPayload.autoBestLimit = true;
      } else if (orderType === 'Limit' && !isAutoLimit && limitPostOnly && !isSpotIcebergActive) {
        paramsPayload.timeInForce = 'postOnly';
      }
      if (orderType === 'SmartPeg') {
        paramsPayload.maxChaseDeviationPct = smartPegMaxDev;
        paramsPayload.pegStrategy = smartPegStrategy;
        paramsPayload.wallMultiplier = smartPegWallMultiplier;
        paramsPayload.wallFrontRunTicks = smartPegFrontRunTicks;
        paramsPayload.antiSpoofGuard = smartPegAntiSpoof;
        if (smartPegAnchorPrice && Number(smartPegAnchorPrice) > 0) {
          paramsPayload.pegAnchorPrice = Number(smartPegAnchorPrice);
        }
      }

      // BUG-09 fix: Use the actual selected API key's exchange instead of hardcoded 'binance'
      const resolvedExchange = apiKeys.find(k => k.id.toString() === selectedApi)?.exchange || 'binance';

      const multiTargets = buildMultiTpTargetsPayload();
      const payload: any = {
        symbol: activeSymbol,
        side,
        type: orderType,
        amount: (isInverseFutures && contractsCount) ? contractsCount : baseAmount,
        price: orderType === 'Limit' ? (isAutoLimit ? 0 : Number(limitPrice)) : undefined,
        exchange_id: resolvedExchange,
        api_key_id: selectedApi ? Number(selectedApi) : undefined,
        params: Object.keys(paramsPayload).length > 0 ? paramsPayload : undefined,
        client_timestamp: Date.now(),
        use_native_tp_sl: (isNativeTpSlSupported && !multiTargets) ? Boolean(useNativeTpSl) : false,
        iceberg_qty: resolvedIcebergQty,
        ...(formLatGate.overriddenHighLatency ? { confirm_high_latency: true } : {}),
      };

      if (multiTargets && multiTargets.length >= 2) {
        payload.attached_tp = {
          enabled: true,
          mode: multiTargets[0].mode,
          value: multiTargets[0].value,
          order_type: tpConfig.orderType,
          timeout_mins: tpConfig.timeoutMins,
          strict_maker: tpConfig.orderType === 'Limit',
          targets: multiTargets,
        };
      } else if (tpConfig.enabled && tpConfig.value && Number(tpConfig.value) > 0) {
        payload.attached_tp = {
          enabled: true,
          mode: tpConfig.mode,
          value: Number(tpConfig.value),
          order_type: tpConfig.orderType,
          timeout_mins: tpConfig.timeoutMins,
          strict_maker: tpConfig.orderType === 'Limit',
        };
      }

      if (slConfig.enabled) {
        if (slConfig.mode === 'atr' || (slConfig.value && Number(slConfig.value) > 0)) {
          payload.attached_sl = buildAttachedSlPayload();
        }
      }

      if (mlFilterConfig.enabled && mlFilterConfig.modelId && !(isFutures && reduceOnly)) {
        payload.enable_ml_filter = true;
        payload.ml_model_id = mlFilterConfig.modelId;
        payload.ml_execution_mode = mlFilterConfig.executionMode;
        payload.ml_bullish_threshold = mlFilterConfig.bullishThreshold;
        payload.ml_bearish_threshold = mlFilterConfig.bearishThreshold;
      }

      const formAmt = (isInverseFutures && contractsCount) ? contractsCount : baseAmount;
      const formPreviewPrice =
        orderType === 'Limit' && !isAutoLimit
          ? Number(limitPrice)
          : (effectiveOrderPrice || convPrice || 0);
      if (typeof window !== 'undefined' && orderType !== 'Market' && formPreviewPrice > 0) {
        formOptTempId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        window.dispatchEvent(
          new CustomEvent('optimisticAddOpenOrder', {
            detail: {
              apiKeyId: selectedApi ? Number(selectedApi) : undefined,
              symbol: activeSymbol,
              order: {
                id: formOptTempId,
                side: side.toLowerCase(),
                price: Number(formPreviewPrice),
                amount: Number(formAmt),
                filled: 0,
                remaining: Number(formAmt),
                isSoftwareSL: false,
                mode: 'LIMIT',
                isIceberg: Boolean(resolvedIcebergQty && resolvedIcebergQty > 0),
                icebergQty: resolvedIcebergQty,
              },
            },
          })
        );
      }

      const orderRes = await manualTradeService.placeOrder(payload);
      if (orderRes?.rejected_by_ai || orderRes?.status === 'rejected_by_ai') {
        if (formOptTempId) {
          window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: formOptTempId, apiKeyId: selectedApi } }));
        }
        triggerAiShieldRejection(orderRes, side);
        return;
      }
      setAiRejectNotice(null);
      setDraftPreviewArmed(false);
      publishDraftBracketState(null);

      const createdOrderId = orderRes?.id;
      const resStatus = String(orderRes?.status || '').toLowerCase();
      if (typeof window !== 'undefined') {
        if (orderType === 'Market' || resStatus === 'closed' || resStatus === 'filled') {
          if (formOptTempId) {
            window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: formOptTempId, apiKeyId: selectedApi } }));
          }
        } else if (createdOrderId) {
          const confirmedPx = Number(orderRes?.price || formPreviewPrice || 0);
          if (confirmedPx > 0) {
            window.dispatchEvent(
              new CustomEvent('optimisticAddOpenOrder', {
                detail: {
                  apiKeyId: selectedApi ? Number(selectedApi) : undefined,
                  symbol: activeSymbol,
                  replaceId: formOptTempId || undefined,
                  order: {
                    id: String(createdOrderId),
                    side: side.toLowerCase(),
                    price: confirmedPx,
                    amount: Number(orderRes?.amount || formAmt),
                    filled: 0,
                    remaining: Number(orderRes?.amount || formAmt),
                    isSoftwareSL: false,
                    mode: 'LIMIT',
                    isIceberg: Boolean(resolvedIcebergQty && resolvedIcebergQty > 0),
                    icebergQty: resolvedIcebergQty,
                  },
                },
              })
            );
          }
        }
      }
      const aiNote = orderRes?.ai_filter_info ? ` [🤖 ${orderRes.ai_filter_info}]` : '';

      toast.custom(
        (t) => (
          <div
            className={`${t.visible ? 'animate-enter' : 'animate-leave'
              } max-w-sm w-full ${isThermalGuardActive ? 'bg-[#0B0E14]/95' : 'bg-[#070b14]/95 backdrop-blur-xl'} border border-cyan-500/40 rounded-xl shadow-[0_10px_35px_rgba(0,0,0,0.85)] p-3 text-white pointer-events-auto flex items-center justify-between gap-3`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-base shrink-0">{orderType === 'SmartPeg' ? '⚡' : '✅'}</span>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold truncate">
                  {side} {orderType} Placed {aiNote}
                </span>
                <span className="text-[10px] text-gray-400 font-mono truncate">
                  {activeSymbol} {createdOrderId ? `• #${createdOrderId}` : ''}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {createdOrderId && orderType !== 'Market' && (
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss(t.id);
                    handleCancelOrder(String(createdOrderId));
                  }}
                  className="px-2 py-1 rounded bg-rose-500/25 hover:bg-rose-500 border border-rose-500/40 text-rose-200 hover:text-white text-[10px] font-mono font-bold uppercase transition-all cursor-pointer active:scale-95"
                  title="Immediately cancel this order"
                >
                  ✕ Cancel
                </button>
              )}
              {orderType === 'Market' && isFutures && (
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss(t.id);
                    handleClosePosition();
                  }}
                  className="px-2 py-1 rounded bg-rose-500/25 hover:bg-rose-500 border border-rose-500/40 text-rose-200 hover:text-white text-[10px] font-mono font-bold uppercase transition-all cursor-pointer active:scale-95"
                  title="Immediately close this position at Market"
                >
                  ⚡ Close
                </button>
              )}
              <button
                type="button"
                onClick={() => toast.dismiss(t.id)}
                className="p-1 text-gray-400 hover:text-white rounded hover:bg-white/10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ),
        { duration: 6000 }
      );

      // Auto-refresh balance & open orders immediately after order placement, followed by staggered syncs
      fetchActiveBrackets(true);
      fetchBalance(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
      }
      setTimeout(() => {
        fetchActiveBrackets(true);
        fetchBalance(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        }
      }, 450);
      setTimeout(() => {
        fetchActiveBrackets(true);
        fetchBalance(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        }
      }, 1500);
    } catch (error: any) {
      if (formOptTempId) {
        window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', { detail: { orderId: formOptTempId, apiKeyId: selectedApi } }));
      }
      // BUG-02 fix: Read FastAPI detail message if available
      const errMsg = error?.response?.data?.detail || error?.message || 'Unknown error occurred';
      if (typeof errMsg === 'string' && errMsg.includes('AI Filter Denied')) {
        triggerAiShieldRejection(errMsg, side);
      } else if (typeof errMsg === 'string' && errMsg.includes('AI Filter')) {
        toast.error(errMsg, { duration: 5000 });
      } else {
        toast.error(`❌ Order failed: ${errMsg}`);
      }
    } finally {
      // BUG-02 fix: Always reset submitting state regardless of outcome
      setIsSubmitting(false);
      setSubmittingSide(null);
    }
  };


  return {
    activeBrackets,
    activeDragLine,
    activePair,
    activeSymbol,
    activeTerminalTab,
    aiRejectNotice,
    apiKeys,
    availablePairs,
    balanceData,
    baseCurrency,
    bnbDiscountEnabled,
    buttonSize,
    calculateSize,
    canConfigureNativeTpSl,
    cancellingOrderId,
    contractSize,
    currentBaseAmount,
    currentPrice,
    didOrderDragRef,
    effectiveCurrentPrice,
    effectiveIcebergQty,
    effectiveOrderPrice,
    effectiveWalls,
    emergencyMode,
    emergencySubmittingSide,
    feeEstimatorEnabled,
    feeProfile,
    fetchActiveBrackets,
    fetchBalance,
    fetchMlModels,
    fetchNearestWalls,
    forceOrderTargets,
    formatDisplayPrice,
    getModelOptimalThresholds,
    getSmartGapValue,
    handleCancelAllOrders,
    handleCancelOrder,
    handleClearPinnedPrice,
    handleClosePosition,
    handleCyclePegStrategy,
    handleDeployTpLadderToPosition,
    handleEmergencyForceTrade,
    handleMoveToBreakeven,
    handleOrderPointerDown,
    handlePercentSliderChange,
    handleSelectPair,
    handleSideChange,
    handleSnapLimitToWall,
    handleSnapTpToWall,
    handleStartDrag,
    handleStopSmartChase,
    handleStopSmartPeg,
    handleTrade,
    hasManualMlOverrideRef,
    hudDrawer,
    hudPos,
    icebergCustomQty,
    icebergMode,
    icebergPercent,
    isAutoLimit,
    isCancellingAll,
    isClosingPosition,
    isDeployingLadder,
    isEmergencySubmitting,
    isFetchingWalls,
    isFutures,
    isIceberg,
    isInverseFutures,
    isLatencyGuarded,
    isLatencyWarning,
    isLoadingBalance,
    isLoadingFees,
    isLoadingMlModels,
    isLoadingPosition,
    isMinimized,
    isMovingBreakeven,
    isNativeExchangeSlLockedToFixed,
    isNativeTpSlSupported,
    isOpen,
    isRefreshing,
    isStoppingChase,
    isStoppingPeg,
    isSubmitting,
    isTelegramConnected,
    isThermalGuardActive,
    latencyReasons,
    latencySeverity,
    leverage,
    limitPostOnly,
    limitPrice,
    marginMode,
    mlFilterConfig,
    mlLivePreview,
    mlModels,
    modalContainerRef,
    modalPos,
    multiTpEnabled,
    onApiKeyChange,
    onClose,
    openLimitOrders,
    orderType,
    pinnedModelId,
    positionData,
    quoteCurrency,
    reduceOnly,
    refreshFees,
    riskAmountInput,
    riskSizing,
    selectedApi,
    selectedForceOrderId,
    selectedForceTarget,
    selectedPercent,
    setActiveTerminalTab,
    setAiRejectNotice,
    setBnbDiscountEnabled,
    setEmergencyMode,
    setFeeEstimatorEnabled,
    setHudDrawer,
    setIcebergCustomQty,
    setIcebergMode,
    setIcebergPercent,
    setIsAutoLimit,
    setIsIceberg,
    setIsMinimized,
    setIsOpen,
    setLeverage,
    setLimitPostOnly,
    setLimitPrice,
    setMarginMode,
    setMlFilterConfig,
    setMultiTpEnabled,
    setOrderType,
    setReduceOnly,
    setRiskAmountInput,
    setSelectedApi,
    setSelectedForceOrderId,
    setSelectedPercent,
    setShowFuturesPopover,
    setSize,
    setSizeMode,
    setSizingMode,
    setSlConfig,
    setSmartPegAntiSpoof,
    setSmartPegFrontRunTicks,
    setSmartPegMaxDev,
    setSmartPegStrategy,
    setSmartPegWallMultiplier,
    setTpConfig,
    setTpLadder,
    setUseNativeTpSl,
    setWallMagnetEnabled,
    setWallMagnetPanelEnabled,
    showFuturesPopover,
    size,
    sizeMode,
    sizingMode,
    slConfig,
    sliderPercentValue,
    smartPegAnchorPrice,
    smartPegAntiSpoof,
    smartPegFrontRunTicks,
    smartPegMaxDev,
    smartPegStrategy,
    smartPegWallMultiplier,
    startLineDrag,
    symbol,
    timings,
    tpConfig,
    tpLadder,
    tradeFeeBreakdown,
    tradePnlPreview,
    tradeSide,
    useNativeTpSl,
    userChoseAllForceRef,
    wallMagnetEnabled,
    wallMagnetPanelEnabled,
    wallTargets,
  };
};

export type ManualTradeController = ReturnType<typeof useManualTradeModal>;
