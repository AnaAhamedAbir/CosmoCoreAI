import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  TrendingUp,
  TrendingDown,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldAlert,
  Zap,
  AlertTriangle,
  Maximize2,
  GripVertical,
  Target,
  MoveVertical,
  Magnet,
  Cpu,
  Square,
  Flame,
  Layers,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Wallet,
  Pin,
  Anchor,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { RiskSizingSubBar } from '../RiskSizeAndPnlControls';
import { HudLivePositionPnlChip, HudLiveAiMicroGauge, HudCompactPnlStrip } from '../HudQuantControls';
import { HudWallMagnetBar } from '../LiquidityWallMagnetControls';
import { ForceExecutionPanel } from '../ManualTradeTerminalPanels';
import type { ManualTradeController } from './useManualTradeModal';

interface ManualTradeMinimizedHudProps {
  ctx: ManualTradeController;
  isGhostMode?: boolean;
  onToggleGhostMode?: () => void;
}

const NO_SPINNER_INPUT =
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

export const ManualTradeMinimizedHud: React.FC<ManualTradeMinimizedHudProps> = ({
  ctx,
  isGhostMode = false,
  onToggleGhostMode,
}) => {
  const {
    activeBrackets,
    activePair,
    activeSymbol,
    aiRejectNotice,
    availablePairs,
    balanceData,
    baseCurrency,
    cancellingOrderId,
    didOrderDragRef,
    effectiveCurrentPrice,
    effectiveOrderPrice,
    effectiveWalls,
    emergencyMode,
    emergencySubmittingSide,
    fetchActiveBrackets,
    fetchBalance,
    fetchMlModels,
    fetchNearestWalls,
    forceOrderTargets,
    formatDisplayPrice,
    getModelOptimalThresholds,
    handleCancelAllOrders,
    handleCancelOrder,
    handleClearPinnedPrice,
    handleClosePosition,
    handleCyclePegStrategy,
    handleEmergencyForceTrade,
    handleMoveToBreakeven,
    handleOrderPointerDown,
    handlePercentSliderChange,
    handleSelectPair,
    handleSideChange,
    handleSnapLimitToWall,
    handleStartDrag,
    handleStopSmartChase,
    handleStopSmartPeg,
    handleTrade,
    hasManualMlOverrideRef,
    hudDrawer,
    isAutoLimit,
    isCancellingAll,
    isClosingPosition,
    isEmergencySubmitting,
    isFetchingWalls,
    isFutures,
    isInverseFutures,
    isLatencyGuarded,
    isLatencyWarning,
    isLoadingMlModels,
    isMovingBreakeven,
    isRefreshing,
    isStoppingChase,
    isStoppingPeg,
    isSubmitting,
    isThermalGuardActive,
    latencyReasons,
    latencySeverity,
    leverage,
    limitPrice,
    mlFilterConfig,
    mlLivePreview,
    mlModels,
    onClose,
    openLimitOrders,
    orderType,
    positionData,
    quoteCurrency,
    riskAmountInput,
    riskSizing,
    selectedForceOrderId,
    selectedForceTarget,
    selectedPercent,
    setActiveTerminalTab,
    setAiRejectNotice,
    setEmergencyMode,
    setHudDrawer,
    setIsAutoLimit,
    setIsMinimized,
    setIsOpen,
    setLimitPrice,
    setMlFilterConfig,
    setOrderType,
    setRiskAmountInput,
    setSelectedForceOrderId,
    setSelectedPercent,
    setSize,
    setSizeMode,
    setSizingMode,
    setUseNativeTpSl,
    size,
    sizeMode,
    sizingMode,
    slConfig,
    sliderPercentValue,
    smartPegAnchorPrice,
    smartPegAntiSpoof,
    smartPegFrontRunTicks,
    smartPegStrategy,
    startLineDrag,
    tpConfig,
    tradePnlPreview,
    tradeSide,
    userChoseAllForceRef,
    wallMagnetEnabled,
    wallTargets,
  } = ctx;

  // Subtle institutional price-tick flash without layout shift
  const prevPriceRef = useRef<number>(effectiveCurrentPrice);
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (effectiveCurrentPrice <= 0) return;
    const prev = prevPriceRef.current;
    prevPriceRef.current = effectiveCurrentPrice;
    if (!prev || prev === effectiveCurrentPrice || isThermalGuardActive) return;
    setPriceFlash(effectiveCurrentPrice > prev ? 'up' : 'down');
    const t = window.setTimeout(() => setPriceFlash(null), 320);
    return () => window.clearTimeout(t);
  }, [effectiveCurrentPrice, isThermalGuardActive]);

  // Press Escape to collapse an open tactical drawer cleanly
  useEffect(() => {
    if (hudDrawer === 'none' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHudDrawer('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hudDrawer, setHudDrawer]);

  const hudActivePeg = activeBrackets.find((b) => b.status === 'pegging');
  const hudActiveChase = activeBrackets.find((b) => b.status === 'chasing');
  const antiWickHoldBr = activeBrackets.find(
    (b) => b?.anti_wick_state === 'holding_dwell' || b?.anti_wick_state === 'holding_candle'
  );
  const hudHasFuturesPos = Boolean(
    isFutures && positionData && positionData.amount > 0 && positionData.side !== 'none'
  );
  const activePinnedPrice =
    orderType === 'Limit' && !isAutoLimit && Number(limitPrice) > 0
      ? Number(limitPrice)
      : orderType === 'SmartPeg' && Number(smartPegAnchorPrice) > 0
        ? Number(smartPegAnchorPrice)
        : 0;
  const isBuyArmed = tradeSide === 'Buy';
  const hasLiveExecutionState = Boolean(hudActivePeg || hudActiveChase || antiWickHoldBr);
  const showTelemetryBar = Boolean(
    hudHasFuturesPos ||
      hudActivePeg ||
      hudActiveChase ||
      antiWickHoldBr ||
      openLimitOrders.length > 0 ||
      activePinnedPrice > 0
  );

  // Dynamic semantic horizon line: Amber when execution bot active, Emerald for Long, Rose for Short
  const topHorizonGradient = hasLiveExecutionState
    ? 'from-transparent via-amber-400 to-transparent animate-pulse'
    : isBuyArmed
      ? 'from-transparent via-emerald-400/85 to-transparent'
      : 'from-transparent via-rose-400/85 to-transparent';

  const notionalPreview =
    size && Number(size) > 0 && effectiveOrderPrice > 0
      ? sizeMode === 'quote'
        ? Number(size)
        : Number(size) * effectiveOrderPrice
      : sizingMode !== 'standard' && riskSizing.quoteNotional > 0
        ? riskSizing.quoteNotional
        : 0;

  const drawerMotionProps = isThermalGuardActive
    ? {}
    : {
        initial: { opacity: 0, y: -4 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -4 },
        transition: { duration: 0.16, ease: 'easeOut' as const },
      };

  return (
    /* INSTITUTIONAL PRO EXECUTION HUD */
    <div
      key="minimized-hud"
      onMouseDown={handleStartDrag}
      onTouchStart={handleStartDrag}
      style={{ touchAction: 'none' }}
      className="animate-modal-simple-switch relative select-none overflow-hidden"
    >
      {/* Dynamic Semantic Top Hairline Accent */}
      <div className={`h-[1.5px] w-full bg-gradient-to-r transition-colors duration-300 ${topHorizonGradient}`} />

      <div className="px-3 py-2 space-y-2 relative z-10">
        {/* ROW 1: Strictly Single-Line Precision Header (Zero Wrapping / Zero Overflow) */}
        <div
          style={{ touchAction: 'none' }}
          onDoubleClick={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('button') || target.closest('select')) return;
            setIsMinimized(false);
          }}
          className="flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none min-h-[26px]"
          title="Drag to move HUD · Double-click to expand"
        >
          {/* Left Identity + Live Price */}
          <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
            <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                hasLiveExecutionState
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-emerald-400'
              }`}
            />

            {availablePairs && availablePairs.length > 1 ? (
              <div
                className="relative pointer-events-auto shrink-0"
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <select
                  value={activePair?.id || availablePairs[0]?.id || ''}
                  onChange={(e) => {
                    const selected = availablePairs.find((p) => p.id === e.target.value);
                    if (selected) handleSelectPair(selected);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="appearance-none bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] hover:border-white/20 rounded-md pl-1.5 pr-4 py-0.5 text-slate-100 font-mono font-bold text-[11px] tracking-tight max-w-[100px] truncate focus:outline-none focus:border-slate-400/50 cursor-pointer transition-colors"
                  title="Switch target chart pair"
                >
                  {availablePairs.map((p, idx) => (
                    <option key={p.id} value={p.id} className="bg-[#090d16] text-white">
                      {p.symbol}
                      {p.isMain ? ' (Main)' : ` (#${idx + 1})`}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-2.5 h-2.5 text-slate-400 pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
              </div>
            ) : (
              <span className="font-bold text-slate-100 text-[12px] tracking-tight truncate max-w-[96px]">
                {activeSymbol}
              </span>
            )}

            <span
              className={`text-[9.5px] uppercase px-1.5 py-[2px] rounded-md font-mono font-semibold border leading-none shrink-0 ${
                isFutures
                  ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  : 'bg-white/[0.05] border-white/[0.1] text-slate-300'
              }`}
            >
              {isFutures ? `${leverage}x` : 'SPOT'}
            </span>

            {effectiveCurrentPrice > 0 && (
              <span
                className={`font-mono tabular-nums text-[12px] font-semibold tracking-tight truncate transition-colors duration-200 ${
                  priceFlash === 'up'
                    ? 'text-emerald-300'
                    : priceFlash === 'down'
                      ? 'text-rose-300'
                      : 'text-slate-100'
                }`}
              >
                <span className="text-slate-500 font-normal">$</span>
                {formatDisplayPrice(effectiveCurrentPrice)}
              </span>
            )}
          </div>

          {/* Right: Order Mode Pill + Window Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const nextType: 'Limit' | 'Market' | 'SmartPeg' =
                  orderType === 'Limit' ? 'Market' : orderType === 'Market' ? 'SmartPeg' : 'Limit';
                setOrderType(nextType);
                toast(`Order Mode: ${nextType === 'SmartPeg' ? 'Smart Peg' : nextType}`, {
                  duration: 1600,
                });
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={`inline-flex items-center gap-1 text-[9.5px] px-1.5 py-[3px] rounded-md font-mono font-bold uppercase leading-none shrink-0 pointer-events-auto cursor-pointer transition-all active:scale-95 border ${
                orderType === 'SmartPeg'
                  ? 'bg-amber-500/15 border-amber-400/45 text-amber-200 hover:bg-amber-500/25'
                  : orderType === 'Market'
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-200 hover:bg-sky-500/25'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.1] text-slate-200'
              }`}
              title="Click to cycle Order Type: Limit -> Market -> Smart Peg"
            >
              {orderType === 'SmartPeg' ? (
                smartPegStrategy === 'wall_aware' ? (
                  <Layers className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                ) : (
                  <Zap className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                )
              ) : orderType === 'Market' ? (
                <Zap className="w-2.5 h-2.5 text-sky-300 shrink-0" />
              ) : (
                <SlidersHorizontal className="w-2.5 h-2.5 text-slate-400 shrink-0" />
              )}
              <span>{orderType === 'SmartPeg' ? 'PEG' : orderType === 'Market' ? 'MKT' : 'LMT'}</span>
            </button>

            <div className="h-3.5 w-[1px] bg-white/[0.08] mx-0.5 shrink-0" />

            {onToggleGhostMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleGhostMode();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className={`p-1 rounded-md border transition-colors cursor-pointer ${
                  isGhostMode
                    ? 'bg-white/[0.1] border-white/25 text-slate-100'
                    : 'bg-transparent hover:bg-white/[0.06] border-transparent text-slate-400 hover:text-slate-200'
                }`}
                title={
                  isGhostMode
                    ? 'Ghost Fade ON (Auto-dims when idle) — Click to keep solid'
                    : 'Enable Ghost Fade (Auto-dim HUD when mouse leaves)'
                }
              >
                {isGhostMode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fetchBalance(false, true);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={`p-1 rounded-md bg-transparent hover:bg-white/[0.06] border border-transparent text-slate-400 hover:text-slate-100 transition-colors cursor-pointer ${
                isRefreshing ? 'text-slate-200' : ''
              }`}
              title="Refresh Balance & Positions"
            >
              <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized(false);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-slate-200 hover:text-white transition-colors cursor-pointer"
              title="Expand Full Trade Terminal"
            >
              <Maximize2 className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsOpen(false);
                setIsMinimized(true);
                onClose?.();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1 rounded-md bg-transparent hover:bg-rose-500/20 border border-transparent hover:border-rose-500/35 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
              title="Close HUD"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* DEDICATED LIVE TELEMETRY BAR (Only visible when Position / Active Peg / Chase / Anti-Wick / Open Orders exist) */}
        {showTelemetryBar && (
          <div
            data-no-drag="true"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.07] flex-wrap"
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              {hudHasFuturesPos && positionData && (
                <HudLivePositionPnlChip
                  positionData={positionData}
                  effectiveCurrentPrice={effectiveCurrentPrice}
                  hasActiveSoftwareSl={activeBrackets.some((b) => b?.status === 'monitoring')}
                  isBreakevenActivated={activeBrackets.some(
                    (b) => b?.status === 'monitoring' && Boolean(b?.breakeven_activated)
                  )}
                  isMovingBe={isMovingBreakeven}
                  onMoveToBreakeven={handleMoveToBreakeven}
                />
              )}

              {antiWickHoldBr && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-[2px] rounded-md bg-amber-500/20 border border-amber-400/45 text-amber-200 font-mono tabular-nums font-semibold leading-none animate-pulse shrink-0"
                  title={
                    antiWickHoldBr.anti_wick_reason ||
                    'Anti-Wick Stop Guard actively holding against wick'
                  }
                >
                  <Flame className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                  <span>{Number(antiWickHoldBr.anti_wick_remaining_sec || 0).toFixed(1)}s</span>
                </span>
              )}

              {openLimitOrders.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTerminalTab('orders');
                    setIsMinimized(false);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="text-[10px] px-1.5 py-[2px] rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-mono tabular-nums font-semibold leading-none cursor-pointer transition-colors shrink-0"
                  title={`${openLimitOrders.length} open limit orders active. Click to manage.`}
                >
                  {openLimitOrders.length} OPEN
                </button>
              )}

              {activePinnedPrice > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearPinnedPrice();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-[2px] rounded-md bg-sky-500/15 hover:bg-rose-500/20 border border-sky-400/35 hover:border-rose-400/45 text-sky-200 hover:text-rose-200 font-mono tabular-nums font-semibold leading-none cursor-pointer transition-colors shrink-0"
                  title={
                    orderType === 'SmartPeg'
                      ? 'Pinned SmartPeg Wall Anchor — Click to clear'
                      : 'Pinned Manual Limit Price — Click to reset to Auto BBO'
                  }
                >
                  {orderType === 'SmartPeg' ? (
                    <Anchor className="w-2.5 h-2.5 shrink-0" />
                  ) : (
                    <Pin className="w-2.5 h-2.5 shrink-0" />
                  )}
                  <span>${formatDisplayPrice(activePinnedPrice)}</span>
                  <X className="w-2.5 h-2.5 shrink-0 opacity-75" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0 ml-auto">
              {hudActivePeg && (
                <button
                  type="button"
                  disabled={isStoppingPeg}
                  onClick={() => handleStopSmartPeg(hudActivePeg)}
                  className="inline-flex items-center gap-1 px-2 py-[3px] rounded-md bg-rose-600 hover:bg-rose-500 text-white font-mono text-[9.5px] font-bold uppercase leading-none cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{isStoppingPeg ? 'Stopping' : 'Stop Peg'}</span>
                </button>
              )}

              {!hudActivePeg && hudActiveChase && (
                <button
                  type="button"
                  disabled={isStoppingChase}
                  onClick={() => handleStopSmartChase(hudActiveChase)}
                  className="inline-flex items-center gap-1 px-2 py-[3px] rounded-md bg-rose-600 hover:bg-rose-500 text-white font-mono text-[9.5px] font-bold uppercase leading-none cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{isStoppingChase ? 'Stopping' : 'Stop Chase'}</span>
                </button>
              )}

              {hudHasFuturesPos && !hudActivePeg && !hudActiveChase && (
                <button
                  type="button"
                  disabled={isClosingPosition}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClosePosition();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-md bg-rose-500/15 hover:bg-rose-600 border border-rose-500/35 hover:border-rose-400 text-rose-200 hover:text-white font-mono text-[9.5px] font-bold uppercase leading-none cursor-pointer transition-colors disabled:opacity-50"
                  title="Close active futures position at market"
                >
                  {isClosingPosition ? (
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <span>Close</span>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ROW 2: Intelligent Size & Risk Surface */}
        <div
          data-no-drag="true"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="rounded-xl bg-[#050810]/85 border border-white/[0.07] px-2.5 py-2 space-y-2 shadow-[inset_0_1px_4px_rgba(0,0,0,0.45)]"
        >
          <div className="flex items-center gap-1.5">
            {/* Segmented Unit / Sizing Mode Switch */}
            <div className="flex items-center bg-black/50 rounded-lg p-0.5 border border-white/[0.07] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSizingMode('standard');
                  setSizeMode('base');
                  if (!selectedPercent) setSize('');
                }}
                className={`px-1.5 py-[3px] rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer leading-none max-w-[46px] truncate ${
                  sizingMode === 'standard' && sizeMode === 'base'
                    ? 'bg-slate-200 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
                title={baseCurrency}
              >
                {baseCurrency}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSizingMode('standard');
                  setSizeMode('quote');
                  if (!selectedPercent) setSize('');
                }}
                className={`px-1.5 py-[3px] rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer leading-none ${
                  sizingMode === 'standard' && sizeMode === 'quote'
                    ? 'bg-slate-200 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {quoteCurrency}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSizingMode('risk_usd');
                  setSelectedPercent(null);
                  if (!riskAmountInput || Number(riskAmountInput) <= 0) setRiskAmountInput('10');
                }}
                className={`px-1.5 py-[3px] rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer leading-none ${
                  sizingMode === 'risk_usd'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-emerald-300'
                }`}
                title="Risk-Based Auto Position Sizing ($ Max Loss)"
              >
                R$
              </button>
              <button
                type="button"
                onClick={() => {
                  setSizingMode('risk_pct');
                  setSelectedPercent(null);
                  if (
                    !riskAmountInput ||
                    Number(riskAmountInput) <= 0 ||
                    Number(riskAmountInput) > 25
                  ) {
                    setRiskAmountInput('1');
                  }
                }}
                className={`px-1.5 py-[3px] rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer leading-none ${
                  sizingMode === 'risk_pct'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-emerald-300'
                }`}
                title="Risk-Based Auto Position Sizing (% of Balance)"
              >
                R%
              </button>
            </div>

            {/* Clean Spinner-Free Numeric Input */}
            {sizingMode === 'standard' ? (
              <input
                type="number"
                value={size}
                onChange={(e) => {
                  setSize(e.target.value);
                  setSelectedPercent(null);
                }}
                placeholder="0.00"
                className={`${NO_SPINNER_INPUT} flex-1 min-w-[70px] bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.09] focus:border-slate-300/60 rounded-lg py-1 px-2 text-slate-100 font-mono tabular-nums text-[11.5px] font-semibold focus:outline-none transition-colors`}
              />
            ) : (
              <div className="relative flex-1 min-w-[74px]">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={riskAmountInput}
                  onChange={(e) => setRiskAmountInput(e.target.value)}
                  placeholder={sizingMode === 'risk_usd' ? '10' : '1'}
                  className={`${NO_SPINNER_INPUT} w-full bg-emerald-950/25 border border-emerald-500/35 focus:border-emerald-400 rounded-lg py-1 pl-2 pr-6 text-emerald-200 font-mono tabular-nums text-[11.5px] font-semibold focus:outline-none transition-colors`}
                  title={
                    sizingMode === 'risk_usd'
                      ? 'Max USD Loss if SL hits'
                      : 'Max % Wallet Balance Risk if SL hits'
                  }
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono font-bold text-emerald-400/80">
                  {sizingMode === 'risk_usd' ? '$' : '%'}
                </span>
              </div>
            )}

            {/* Context-Aware Quick Picks: Standard % vs Risk Presets */}
            {sizingMode === 'standard' ? (
              <div className="flex items-center gap-1 shrink-0">
                {[25, 50, 75, 100].map((pt) => {
                  const isSelected = sliderPercentValue === pt;
                  return (
                    <button
                      key={pt}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePercentSliderChange(pt);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`px-1.5 py-1 rounded-md font-mono tabular-nums text-[10px] font-semibold border transition-all cursor-pointer active:scale-95 leading-none ${
                        isSelected
                          ? isBuyArmed
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                            : 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                          : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {pt}%
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="text-[10px] font-mono text-emerald-300/80 shrink-0 px-1">
                Auto-Size
              </span>
            )}
          </div>

          {/* Standard Mode: Directional Precision Slider + Inline % Readout */}
          {sizingMode === 'standard' ? (
            <div className="flex items-center gap-2">
              <div className="relative h-3.5 flex-1 flex items-center select-none px-1">
                <div className="hud-slider-track w-full h-1 rounded-full bg-white/[0.1] relative overflow-visible">
                  <div
                    style={{ width: `${sliderPercentValue}%` }}
                    className={`h-full rounded-full transition-all duration-75 ${
                      isBuyArmed
                        ? 'bg-gradient-to-r from-emerald-600 to-emerald-400'
                        : 'bg-gradient-to-r from-rose-600 to-rose-400'
                    }`}
                  />
                  {[0, 25, 50, 75, 100].map((pt) => {
                    const isReached =
                      sliderPercentValue >= pt && (pt > 0 || sliderPercentValue > 0);
                    return (
                      <div
                        key={pt}
                        style={{ left: `${pt}%` }}
                        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full border transition-colors duration-150 ${
                          isReached
                            ? isBuyArmed
                              ? 'bg-emerald-300 border-emerald-100'
                              : 'bg-rose-300 border-rose-100'
                            : 'hud-slider-dot-idle bg-[#121826] border-white/25'
                        }`}
                      />
                    );
                  })}
                </div>
                <div
                  style={{ left: `calc(${sliderPercentValue}% - 6px)` }}
                  className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border-2 shadow-md transition-all duration-75 ${
                    isBuyArmed ? 'border-emerald-400' : 'border-rose-400'
                  }`}
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={sliderPercentValue}
                  onChange={(e) => handlePercentSliderChange(Number(e.target.value))}
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                  title={`Order Size: ${sliderPercentValue}%`}
                />
              </div>
              <span className="font-mono tabular-nums text-[10px] font-semibold text-slate-300 w-[32px] text-right shrink-0">
                {sliderPercentValue}%
              </span>
            </div>
          ) : (
            <RiskSizingSubBar
              sizeMode={sizingMode}
              riskInput={riskAmountInput}
              onSelectRiskPreset={setRiskAmountInput}
              riskCalc={riskSizing}
              baseCurrency={baseCurrency}
              quoteCurrency={quoteCurrency}
              formatDisplayPrice={formatDisplayPrice}
              compact
            />
          )}
        </div>

        {/* ROW 3: Institutional Execution Dock + Drag-to-Chart TP/SL */}
        <div
          data-no-drag="true"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="flex items-center gap-1.5"
        >
          {/* Side Selector (Click to Arm, or Drag onto Chart) */}
          <div className="flex items-center bg-[#050810] rounded-xl p-0.5 border border-white/[0.08] shrink-0">
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                handleOrderPointerDown(e, 'Buy');
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (didOrderDragRef.current) {
                  didOrderDragRef.current = false;
                  return;
                }
                handleSideChange('Buy');
              }}
              style={{ touchAction: 'none' }}
              className={`px-2 py-1.5 rounded-[9px] font-mono text-[10px] font-bold uppercase tracking-wide transition-all cursor-pointer active:scale-95 leading-none select-none ${
                isBuyArmed
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
              }`}
              title="Click to arm BUY, or drag onto chart to place at exact price"
            >
              {isFutures ? 'LONG' : 'BUY'}
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                handleOrderPointerDown(e, 'Sell');
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (didOrderDragRef.current) {
                  didOrderDragRef.current = false;
                  return;
                }
                handleSideChange('Sell');
              }}
              style={{ touchAction: 'none' }}
              className={`px-2 py-1.5 rounded-[9px] font-mono text-[10px] font-bold uppercase tracking-wide transition-all cursor-pointer active:scale-95 leading-none select-none ${
                !isBuyArmed
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
              }`}
              title="Click to arm SELL, or drag onto chart to place at exact price"
            >
              {isFutures ? 'SHORT' : 'SELL'}
            </button>
          </div>

          {/* Primary Solid High-Confidence Execute / Drag CTA */}
          <button
            type="button"
            disabled={isSubmitting}
            onPointerDown={(e) => {
              e.stopPropagation();
              handleOrderPointerDown(e, tradeSide);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (didOrderDragRef.current) {
                didOrderDragRef.current = false;
                return;
              }
              handleTrade(tradeSide);
            }}
            style={{ touchAction: 'none' }}
            className={`relative flex-1 min-w-0 h-8 px-2.5 rounded-xl font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-50 select-none cursor-pointer group border shadow-md ${
              isBuyArmed
                ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50 text-white shadow-emerald-950/50'
                : 'bg-rose-600 hover:bg-rose-500 border-rose-400/50 text-white shadow-rose-950/50'
            }`}
            title={`Click for instant ${orderType} ${tradeSide}, or drag directly onto chart to place at price`}
          >
            {isSubmitting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : orderType === 'SmartPeg' ? (
              <Zap className="w-3.5 h-3.5 text-amber-200 fill-amber-200 shrink-0" />
            ) : isBuyArmed ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-100 shrink-0" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-rose-100 shrink-0" />
            )}

            <span className="text-[11px] uppercase tracking-wider font-bold leading-none truncate">
              {isSubmitting
                ? 'Sending...'
                : orderType === 'SmartPeg'
                  ? `PEG ${isBuyArmed ? (isFutures ? 'LONG' : 'BUY') : isFutures ? 'SHORT' : 'SELL'}`
                  : orderType === 'Market'
                    ? `MKT ${isBuyArmed ? (isFutures ? 'LONG' : 'BUY') : isFutures ? 'SHORT' : 'SELL'}`
                    : `LMT ${isBuyArmed ? (isFutures ? 'LONG' : 'BUY') : isFutures ? 'SHORT' : 'SELL'}`}
            </span>

            {notionalPreview > 0 && (
              <span className="hud-cta-chip hidden min-[390px]:inline text-[10px] font-mono tabular-nums text-white/90 font-semibold shrink-0 px-1 py-[1px] rounded bg-black/20">
                ${notionalPreview >= 1000 ? `${(notionalPreview / 1000).toFixed(1)}k` : notionalPreview.toFixed(0)}
              </span>
            )}

            <MoveVertical className="w-3 h-3 opacity-55 group-hover:opacity-100 shrink-0 ml-auto" />
          </button>

          {/* Drag-to-Chart TP & SL Handles with Armed Status Dots */}
          <div
            data-no-drag="true"
            onPointerDown={(e) => {
              e.stopPropagation();
              startLineDrag(e, 'tp');
            }}
            style={{ touchAction: 'none' }}
            className={`relative h-8 px-2 rounded-xl border flex items-center gap-1 font-mono text-[10px] font-bold select-none transition-all cursor-grab active:cursor-grabbing shrink-0 ${
              tpConfig.enabled
                ? 'border-emerald-400/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                : 'border-white/[0.1] hover:border-emerald-400/45 bg-white/[0.03] hover:bg-emerald-500/15 text-slate-300 hover:text-emerald-200'
            }`}
            title={`Drag onto chart to place Take Profit (${tpConfig.orderType})`}
          >
            <Target className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>TP</span>
            {tpConfig.enabled && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            )}
          </div>

          <div
            data-no-drag="true"
            onPointerDown={(e) => {
              e.stopPropagation();
              startLineDrag(e, 'sl');
            }}
            style={{ touchAction: 'none' }}
            className={`relative h-8 px-2 rounded-xl border flex items-center gap-1 font-mono text-[10px] font-bold select-none transition-all cursor-grab active:cursor-grabbing shrink-0 ${
              slConfig.enabled
                ? 'border-rose-400/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                : 'border-white/[0.1] hover:border-rose-400/45 bg-white/[0.03] hover:bg-rose-500/15 text-slate-300 hover:text-rose-200'
            }`}
            title={`Drag onto chart to place Stop Loss (${
              slConfig.type === 'smart_chase' ? 'Smart Chase' : slConfig.type
            })`}
          >
            <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
            <span>SL</span>
            {slConfig.enabled && (
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
            )}
          </div>
        </div>

        {/* Compact Estimated PnL / R:R Strip */}
        <HudCompactPnlStrip preview={tradePnlPreview} />

        {/* Latency Warning Banner */}
        {isLatencyWarning && (
          <div
            data-no-drag="true"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="px-2.5 py-1.5 rounded-xl bg-rose-950/50 border border-rose-500/35 flex items-center justify-between gap-2 text-[10px] font-mono text-rose-200"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
              <strong className="text-rose-300 shrink-0">
                Latency {latencySeverity.toUpperCase()}:
              </strong>
              <span className="truncate">{latencyReasons[0] || 'High network delay'}</span>
            </span>
            {isLatencyGuarded && (
              <span className="px-1.5 py-[2px] rounded bg-rose-600 text-white text-[9px] font-bold shrink-0">
                GUARDED
              </span>
            )}
          </div>
        )}

        {/* AI Shield Rejection Notice */}
        {aiRejectNotice && (
          <div
            data-no-drag="true"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="px-2.5 py-1.5 rounded-xl bg-amber-950/45 border border-amber-500/35 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-amber-200"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <ShieldAlert className="w-3 h-3 text-amber-400 shrink-0" />
              <strong className="text-amber-300 shrink-0">{aiRejectNotice.side} Blocked:</strong>
              <span className="truncate">
                {aiRejectNotice.calibratedProb.toFixed(0)}% &lt;{' '}
                {aiRejectNotice.threshold.toFixed(0)}% · {aiRejectNotice.reason}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setAiRejectNotice(null)}
              className="text-amber-300 hover:text-white shrink-0 cursor-pointer"
              title="Dismiss"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* ROW 4: Clean Tactical Drawer Dock */}
        <div
          data-no-drag="true"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-white/[0.06]"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setHudDrawer((prev) => (prev === 'wall' ? 'none' : 'wall'));
                if (!wallMagnetEnabled && effectiveWalls.length === 0) {
                  fetchNearestWalls();
                }
              }}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1.5 leading-none ${
                hudDrawer === 'wall'
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : wallMagnetEnabled
                    ? 'bg-amber-500/10 border-amber-400/30 text-amber-200 hover:bg-amber-500/20'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-400 hover:text-slate-100'
              }`}
              title="Toggle Wall Magnet & Limit Price Quick Snap Drawer"
            >
              <Magnet className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Wall</span>
              {wallMagnetEnabled && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setHudDrawer((prev) => (prev === 'ai' ? 'none' : 'ai'))}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1.5 leading-none ${
                hudDrawer === 'ai'
                  ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                  : mlFilterConfig.enabled
                    ? 'bg-indigo-500/10 border-indigo-400/35 text-indigo-200 hover:bg-indigo-500/20'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-400 hover:text-slate-100'
              }`}
              title="Toggle AI Entry Shield & Live Confidence Gauge"
            >
              <Cpu className="w-3 h-3 text-indigo-400 shrink-0" />
              <span>AI</span>
              {mlFilterConfig.enabled && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setHudDrawer((prev) => (prev === 'force' ? 'none' : 'force'))}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer flex items-center gap-1.5 leading-none ${
                hudDrawer === 'force'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : forceOrderTargets.length > 0
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/20'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-400 hover:text-slate-100'
              }`}
              title="Toggle Emergency Force Buy/Sell (0% Maker / Market)"
            >
              <Zap className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Force</span>
              {forceOrderTargets.length > 0 && (
                <span className="px-1 py-[1px] rounded bg-amber-500/25 text-amber-200 text-[9px] tabular-nums font-bold">
                  {forceOrderTargets.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {balanceData && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-slate-400 max-w-[110px] truncate"
                title="Available free balance"
              >
                <Wallet className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                <span className="truncate text-slate-200 font-semibold">
                  {isInverseFutures
                    ? `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency}`
                    : sizeMode === 'quote' || isFutures || tradeSide === 'Buy'
                      ? `$${(balanceData.quote_free || 0).toFixed(1)}`
                      : `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency}`}
                </span>
              </span>
            )}
            {hudDrawer !== 'none' && (
              <button
                type="button"
                onClick={() => setHudDrawer('none')}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-400 hover:text-slate-100 text-[9.5px] font-mono cursor-pointer transition-colors"
                title="Collapse drawer (Esc)"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* EXPANDABLE TACTICAL DRAWERS */}
        <AnimatePresence mode="wait" initial={false}>
          {hudDrawer === 'wall' && (
            <motion.div
              key="drawer-wall"
              {...drawerMotionProps}
              data-no-drag="true"
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="space-y-1.5 pt-0.5"
            >
              {orderType === 'Limit' && (
                <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#050810]/90 border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      const nextAuto = !isAutoLimit;
                      setIsAutoLimit(nextAuto);
                      if (nextAuto && !isFutures) setUseNativeTpSl(false);
                      else if (
                        !nextAuto &&
                        (!limitPrice || Number(limitPrice) <= 0) &&
                        effectiveCurrentPrice > 0
                      ) {
                        setLimitPrice(effectiveCurrentPrice.toString());
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold border cursor-pointer shrink-0 transition-colors leading-none ${
                      isAutoLimit
                        ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.1] text-slate-300 hover:text-white'
                    }`}
                    title="Toggle Auto Best Limit (BBO Post-Only Maker)"
                  >
                    <Zap className="w-2.5 h-2.5 shrink-0" />
                    <span>{isAutoLimit ? 'BBO ON' : 'MANUAL PX'}</span>
                  </button>

                  {!isAutoLimit ? (
                    <div className="flex items-center gap-1 flex-1 min-w-0">
                      <input
                        type="number"
                        value={limitPrice}
                        onChange={(e) => setLimitPrice(e.target.value)}
                        placeholder="Limit Price"
                        className={`${NO_SPINNER_INPUT} flex-1 min-w-0 bg-white/[0.04] border border-white/[0.1] focus:border-slate-300/60 rounded-lg px-2 py-1 text-slate-100 font-mono tabular-nums text-[11px] font-semibold focus:outline-none`}
                      />
                      {effectiveCurrentPrice > 0 && (
                        <button
                          type="button"
                          onClick={() => setLimitPrice(effectiveCurrentPrice.toString())}
                          className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 font-mono text-[9.5px] font-semibold cursor-pointer shrink-0 transition-colors"
                        >
                          Live
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[10px] font-mono text-slate-400 truncate">
                      Best Bid/Ask Post-Only (0% Maker)
                    </span>
                  )}
                </div>
              )}

              <HudWallMagnetBar
                wallTargets={wallTargets}
                frontRunTicks={smartPegFrontRunTicks}
                orderType={orderType}
                isAutoLimit={isAutoLimit}
                limitPrice={limitPrice}
                smartPegAnchorPrice={smartPegAnchorPrice}
                smartPegStrategy={smartPegStrategy}
                smartPegAntiSpoof={smartPegAntiSpoof}
                isFetchingWalls={isFetchingWalls}
                formatDisplayPrice={formatDisplayPrice}
                onSnapLimitToWall={handleSnapLimitToWall}
                onClearPinnedPrice={handleClearPinnedPrice}
                onCyclePegStrategy={handleCyclePegStrategy}
                onRefreshWalls={fetchNearestWalls}
              />
            </motion.div>
          )}

          {hudDrawer === 'ai' && (
            <motion.div
              key="drawer-ai"
              {...drawerMotionProps}
              data-no-drag="true"
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="space-y-1.5 pt-0.5"
            >
              <div
                className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border transition-colors ${
                  mlFilterConfig.enabled
                    ? 'bg-indigo-950/35 border-indigo-400/35'
                    : 'bg-[#050810]/90 border-white/[0.08]'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hasManualMlOverrideRef.current = true;
                    setMlFilterConfig((prev) => ({
                      ...prev,
                      enabled: !prev.enabled,
                      modelId:
                        !prev.enabled && !prev.modelId && mlModels.length > 0
                          ? mlModels[0].id
                          : prev.modelId,
                    }));
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase tracking-wide border transition-colors cursor-pointer shrink-0 leading-none ${
                    mlFilterConfig.enabled
                      ? 'bg-indigo-500/25 border-indigo-400/60 text-indigo-100'
                      : 'bg-white/[0.04] border-white/[0.1] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Cpu className="w-2.5 h-2.5 shrink-0" />
                  <span>{mlFilterConfig.enabled ? 'ON' : 'OFF'}</span>
                </button>

                <div className="relative flex-1 min-w-0">
                  <select
                    value={mlFilterConfig.modelId}
                    onChange={(e) => {
                      e.stopPropagation();
                      hasManualMlOverrideRef.current = true;
                      const val = e.target.value;
                      const opt = getModelOptimalThresholds(val);
                      setMlFilterConfig((prev) => ({
                        ...prev,
                        modelId: val,
                        enabled: Boolean(val) ? true : prev.enabled,
                        bullishThreshold: prev.autoThreshold ? opt.bullish : prev.bullishThreshold,
                        bearishThreshold: prev.autoThreshold ? opt.bearish : prev.bearishThreshold,
                      }));
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="w-full appearance-none bg-white/[0.04] hover:bg-white/[0.07] text-slate-100 font-mono text-[10.5px] font-semibold rounded-lg border border-white/[0.1] pl-2 pr-5 py-1 truncate cursor-pointer focus:outline-none focus:border-indigo-400/50 transition-colors"
                  >
                    <option value="" className="bg-[#090d16] text-slate-400">
                      {mlModels.length === 0 ? 'No ML Registry Models' : 'Select ML Model'}
                    </option>
                    {mlModels.map((m) => (
                      <option key={m.id} value={m.id} className="bg-[#090d16] text-white font-mono">
                        {`${m.name} (${m.modelType})`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                </div>

                {mlFilterConfig.enabled && (
                  <span className="text-[9.5px] font-mono tabular-nums font-semibold px-1.5 py-1 rounded-lg bg-black/40 border border-indigo-400/25 text-indigo-200 shrink-0 leading-none">
                    B:{(mlFilterConfig.bullishThreshold * 100).toFixed(0)}% S:
                    {(mlFilterConfig.bearishThreshold * 100).toFixed(0)}%
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fetchMlModels();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="p-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-400 hover:text-indigo-300 cursor-pointer shrink-0 transition-colors"
                  title="Refresh ML Models"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isLoadingMlModels ? 'animate-spin text-indigo-400' : ''}`}
                  />
                </button>
              </div>

              {mlFilterConfig.enabled && mlLivePreview && (
                <HudLiveAiMicroGauge
                  preview={mlLivePreview}
                  tradeSide={tradeSide}
                  bullishThreshold={mlFilterConfig.bullishThreshold}
                  bearishThreshold={mlFilterConfig.bearishThreshold}
                  compact
                />
              )}
            </motion.div>
          )}

          {hudDrawer === 'force' && (
            <motion.div key="drawer-force" {...drawerMotionProps} className="pt-0.5">
              <ForceExecutionPanel
                forceOrderTargets={forceOrderTargets}
                selectedForceOrderId={selectedForceOrderId}
                onSelectForceOrderId={(id, choseAll) => {
                  userChoseAllForceRef.current = choseAll;
                  setSelectedForceOrderId(id);
                }}
                selectedForceTarget={selectedForceTarget}
                emergencyMode={emergencyMode}
                onChangeEmergencyMode={setEmergencyMode}
                isEmergencySubmitting={isEmergencySubmitting}
                emergencySubmittingSide={emergencySubmittingSide}
                cancellingOrderId={cancellingOrderId}
                isCancellingAll={isCancellingAll}
                isClosingPosition={isClosingPosition}
                isStoppingPeg={isStoppingPeg}
                isStoppingChase={isStoppingChase}
                hasActiveFuturesPos={hudHasFuturesPos}
                positionSide={positionData?.side}
                positionAmount={positionData?.amount}
                activePeg={hudActivePeg}
                activeChase={hudActiveChase}
                baseCurrency={baseCurrency}
                effectiveCurrentPrice={effectiveCurrentPrice}
                sliderPercentValue={sliderPercentValue}
                onRefreshOrders={() => fetchActiveBrackets(true)}
                onCancelOrder={handleCancelOrder}
                onCancelAllOrders={handleCancelAllOrders}
                onClosePosition={handleClosePosition}
                onStopSmartPeg={handleStopSmartPeg}
                onStopSmartChase={handleStopSmartChase}
                onForceTrade={handleEmergencyForceTrade}
                compact
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
