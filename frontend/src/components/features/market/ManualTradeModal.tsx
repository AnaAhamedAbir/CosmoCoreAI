import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  TrendingUp,
  TrendingDown,
  DollarSign,
  ChevronDown,
  RefreshCw,
  Square,
  ShieldAlert,
  Zap,
  Minus,
  GripVertical,
  Target,
  KeyRound,
  Flame,
  Cpu,
  ClipboardList,
  AlertTriangle,
  Magnet,
} from 'lucide-react';
import { calculateDragLineDeltaUsd } from '@/utils/riskAndPnlCalculator';
import { HudLivePositionPnlChip } from './HudQuantControls';
import { BracketTpSlTabPanel } from './BracketTpSlTabPanel';
import { useManualTradeModal } from './manualTrade/useManualTradeModal';
import { ManualTradeMinimizedHud } from './manualTrade/ManualTradeMinimizedHud';
import { ManualTradeOrdersTab } from './manualTrade/ManualTradeOrdersTab';
import { ManualTradeTradeTab } from './manualTrade/ManualTradeTradeTab';
import { ManualTradeAiShieldTab } from './manualTrade/ManualTradeAiShieldTab';
import { ManualTradeFooter } from './manualTrade/ManualTradeFooter';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import type { AvailablePair, ManualTradeModalProps } from './manualTrade/types';

export type { AvailablePair };

const MotionButton = motion.button as any;

const ManualTradeModalBase: React.FC<ManualTradeModalProps> = (props) => {
  const { isPhoneMobileUI } = useDeviceProfile();
  const ctx = useManualTradeModal(props);
  const [isHudConfirmPending, setIsHudConfirmPending] = React.useState(false);
  const [isHudGhostMode, setIsHudGhostMode] = React.useState<boolean>(() => {
    try {
      return localStorage.getItem('cosmo_manual_hud_ghost_mode_v1') === '1';
    } catch {
      return false;
    }
  });
  const toggleHudGhostMode = React.useCallback(() => {
    setIsHudGhostMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cosmo_manual_hud_ghost_mode_v1', next ? '1' : '0');
      } catch { }
      return next;
    });
  }, []);
  const {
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
    canConfigureNativeTpSl,
    currentBaseAmount,
    currentPrice,
    effectiveCurrentPrice,
    effectiveOrderPrice,
    feeEstimatorEnabled,
    feeProfile,
    fetchBalance,
    formatDisplayPrice,
    getSmartGapValue,
    handleClosePosition,
    handleDeployTpLadderToPosition,
    handleMoveToBreakeven,
    handleSelectPair,
    handleSnapTpToWall,
    handleStartDrag,
    handleStopSmartChase,
    handleStopSmartPeg,
    hudDrawer,
    hudPos,
    isAutoLimit,
    isClosingPosition,
    isDeployingLadder,
    isFutures,
    isIceberg,
    isInverseFutures,
    isLatencyWarning,
    isLoadingBalance,
    isLoadingFees,
    isLoadingPosition,
    isMinimized,
    isMovingBreakeven,
    isNativeExchangeSlLockedToFixed,
    isNativeTpSlSupported,
    isOpen,
    isRefreshing,
    isStoppingChase,
    isStoppingPeg,
    isThermalGuardActive,
    leverage,
    limitPrice,
    marginMode,
    mlFilterConfig,
    modalContainerRef,
    modalPos,
    multiTpEnabled,
    onApiKeyChange,
    onClose,
    openLimitOrders,
    orderType,
    positionData,
    quoteCurrency,
    reduceOnly,
    refreshFees,
    selectedApi,
    selectedPercent,
    setActiveTerminalTab,
    setBnbDiscountEnabled,
    setFeeEstimatorEnabled,
    setIsAutoLimit,
    setIsMinimized,
    setIsOpen,
    setLeverage,
    setLimitPrice,
    setMarginMode,
    setMultiTpEnabled,
    setReduceOnly,
    setSelectedApi,
    setShowFuturesPopover,
    setSlConfig,
    setTpConfig,
    setTpLadder,
    setUseNativeTpSl,
    showFuturesPopover,
    sizeMode,
    sizingMode,
    slConfig,
    smartPegFrontRunTicks,
    symbol,
    timings,
    tpConfig,
    tpLadder,
    tradeFeeBreakdown,
    tradePnlPreview,
    tradeSide,
    useNativeTpSl,
    wallTargets,
  } = ctx;

  return (
    <>
      {/* Floating Action Button */}
      <AnimatePresence>
        {!isOpen && (
          <MotionButton
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(true);
            }}
            className={`absolute inset-0 w-full h-full rounded-full flex items-center justify-center border text-white ${isThermalGuardActive ? '' : 'backdrop-blur-md'} z-[999] transition-all focus:outline-none group cursor-pointer ${activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging')
              ? 'bg-gradient-to-r from-red-600 via-amber-600 to-amber-500 border-amber-400 animate-pulse shadow-md dark:shadow-[0_0_20px_rgba(245,158,11,0.7)]'
              : `bg-brand-primary hover:bg-blue-600 border-slate-900/15 dark:border-blue-400/30 shadow-md ${buttonSize === 'sm' ? 'dark:shadow-[0_0_12px_rgba(59,130,246,0.4)]' : 'dark:shadow-[0_0_20px_rgba(59,130,246,0.4)]'}`
              }`}
            title={
              activeBrackets.some(b => b.status === 'pegging')
                ? "Smart Peg Entry Active — Click to manage"
                : (activeBrackets.some(b => b.status === 'chasing') ? "Smart Chase SL Chasing — Click to manage" : "Manual Trade")
            }
          >
            {activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging') ? (
              <Zap className={`${buttonSize === 'sm' ? 'w-5 h-5' : 'w-7 h-7'} text-amber-300 fill-amber-300 animate-bounce-subtle`} />
            ) : (
              <DollarSign className={`${buttonSize === 'sm' ? 'w-5 h-5' : 'w-8 h-8'} group-hover:scale-110 transition-transform`} />
            )}
            {activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging') && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500 border border-white"></span>
              </span>
            )}
            {!activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging') && openLimitOrders.length > 0 && (
              <span
                className="absolute -top-1 -right-1 flex h-4 min-w-4 px-1 rounded-full bg-amber-500 text-[9px] font-bold font-mono tabular-nums text-slate-950 items-center justify-center border border-white shadow-md"
                title={`${openLimitOrders.length} Open Orders active`}
              >
                {openLimitOrders.length}
              </span>
            )}
          </MotionButton>
        )}
      </AnimatePresence>

      {/* Floating Emergency Stop Banner when modal is closed */}
      {typeof document !== 'undefined' && !isOpen && activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging') && createPortal(
        (() => {
          const activePeg = activeBrackets.find(b => b.status === 'pegging');
          const activeChase = activeBrackets.find(b => b.status === 'chasing');
          return (
            <div className={`cosmo-theme-modal fixed ${isPhoneMobileUI ? 'bottom-[64px] inset-x-2 justify-between gap-2 px-3 py-2' : 'bottom-[104px] right-24 gap-3 px-3.5 py-2'} z-[99998] flex items-center rounded-2xl ${isThermalGuardActive ? 'bg-[#090d16]/95 border-amber-500/45 shadow-[0_14px_36px_rgba(0,0,0,0.92)]' : 'bg-[#080c15]/95 bg-gradient-to-b from-[#111827]/90 via-[#0a0f1a]/[0.97] to-[#060911]/[0.99] border-amber-500/45 shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'} border animate-fade-in select-none`}>
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
              </span>
              <div className="flex flex-col text-left">
                <span className="text-[11px] font-bold text-amber-200 uppercase tracking-wide flex items-center gap-1">
                  <Zap className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                  <span>{activePeg ? `Entry Pegging · ${activeSymbol} (${activePeg.side?.toUpperCase()})` : `SL Chasing · ${activeSymbol}`}</span>
                </span>
                <span className="text-[10px] text-amber-300/90 font-mono tabular-nums">
                  {activePeg
                    ? `Attempt ${activePeg.current_attempt || 1}/${activePeg.max_attempts ? activePeg.max_attempts : '∞'} · Maker: ${activePeg.current_maker_price || 'Active'}`
                    : `Attempt ${activeChase?.current_attempt || 1}/${activeChase?.max_attempts ? activeChase.max_attempts : '∞'}`
                  }
                </span>
              </div>
              {activePeg ? (
                <button
                  type="button"
                  disabled={isStoppingPeg}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStopSmartPeg(activePeg);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-semibold font-mono text-[10.5px] uppercase tracking-wider shadow-md transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Stop Smart Peg Entry Immediately"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{isStoppingPeg ? 'Stopping...' : 'Stop Peg'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isStoppingChase}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStopSmartChase(activeChase);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-semibold font-mono text-[10.5px] uppercase tracking-wider shadow-md transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Stop Smart Chase Immediately"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{isStoppingChase ? 'Stopping...' : 'Stop SL'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsOpen(true);
                  setIsMinimized(false);
                }}
                className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-slate-200 hover:text-white text-[10px] font-mono font-semibold uppercase transition-colors cursor-pointer"
              >
                Open
              </button>
            </div>
          );
        })(),
        document.body
      )}

      {/* Glassmorphism Modal (Bottom Sheet on Phones when expanded; Draggable Window on Desktop/Tablet) */}
      {typeof document !== 'undefined' && createPortal(
        <>
        {isOpen && isPhoneMobileUI && !isMinimized && (
          <div
            className="fixed inset-0 bg-slate-950/60 z-[99998]"
            onClick={() => {
              setIsOpen(false);
              props.onClose?.();
            }}
            aria-hidden="true"
          />
        )}
        <AnimatePresence>
          {isOpen && (
            <div
              ref={modalContainerRef}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) {
                  (e.currentTarget as HTMLElement).style.animation = 'none';
                  (e.currentTarget as HTMLElement).style.willChange = 'transform';
                }
              }}
              style={
                isPhoneMobileUI && !isMinimized
                  ? {
                      left: 0,
                      right: 0,
                      bottom: 0,
                      top: 'auto',
                      transform: 'none',
                      maxHeight: '88dvh',
                      contain: 'layout paint style',
                      backfaceVisibility: 'hidden',
                    }
                  : {
                      left: 0,
                      top: 0,
                      transform: `translate3d(${isMinimized ? hudPos.x : modalPos.x}px, ${isMinimized ? hudPos.y : modalPos.y}px, 0)`,
                      maxHeight: isMinimized
                        ? undefined
                        : typeof window !== 'undefined'
                          ? (() => {
                            const vh = window.visualViewport?.height || window.innerHeight;
                            const vw = window.visualViewport?.width || window.innerWidth;
                            const isSmall = vh < 920 || vw < 1200;
                            const cap = isSmall ? 720 : 778;
                            return `${Math.max(300, Math.min(cap, Math.round(vh - (isSmall ? 14 : 28))))}px`;
                          })()
                          : '778px',
                      willChange: 'transform',
                      contain: 'layout paint style',
                      backfaceVisibility: 'hidden',
                    }
              }
              className={`cosmo-theme-modal fixed ${
                isPhoneMobileUI && !isMinimized ? 'rounded-t-3xl rounded-b-none' : 'rounded-2xl'
              } animate-cosmo-modal-fast ${isMinimized
                  ? `${isHudGhostMode && !isHudConfirmPending && hudDrawer === 'none' && !isLatencyWarning && !aiRejectNotice && !activeBrackets.some(b => b.status === 'chasing' || b.status === 'pegging' || b?.anti_wick_state === 'holding_dwell' || b?.anti_wick_state === 'holding_candle') ? 'opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200' : ''} ${isThermalGuardActive
                    ? 'w-[456px] max-w-[calc(100vw-12px)] bg-[#090d16]/95 border-white/[0.12] shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
                    : 'w-[456px] max-w-[calc(100vw-12px)] bg-[#080c15]/95 bg-gradient-to-b from-[#111827]/90 via-[#0a0f1a]/[0.97] to-[#060911]/[0.99] border-white/[0.11] shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'}`
                  : isPhoneMobileUI
                    ? 'w-full max-w-full flex flex-col bg-[#090d16]/98 border-t border-x-0 border-b-0 border-white/[0.12] shadow-[0_-16px_44px_rgba(0,0,0,0.85)]'
                  : isThermalGuardActive
                    ? 'w-[580px] max-w-[calc(100vw-12px)] flex flex-col bg-[#090d16]/95 border-white/[0.12] shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
                    : 'w-[580px] max-w-[calc(100vw-12px)] flex flex-col bg-[#080c15]/95 bg-gradient-to-b from-[#111827]/90 via-[#0a0f1a]/[0.97] to-[#060911]/[0.99] border-white/[0.11] shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'
                } ${isPhoneMobileUI && !isMinimized ? '' : 'border'} z-[99999] overflow-hidden select-none`}
            >
              {isPhoneMobileUI && !isMinimized && (
                <div className="pt-2 pb-1 flex justify-center shrink-0">
                  <span className="w-10 h-1 rounded-full bg-white/20" />
                </div>
              )}
              {isMinimized ? (
                <ManualTradeMinimizedHud
                  ctx={ctx}
                  isGhostMode={isHudGhostMode}
                  onToggleGhostMode={toggleHudGhostMode}
                  onConfirmPendingChange={setIsHudConfirmPending}
                />
              ) : (() => {
                const activePeg = activeBrackets.find(b => b.status === 'pegging');
                const activeChase = activeBrackets.find(b => b.status === 'chasing');
                const antiWickHoldBr = activeBrackets.find(
                  (b) => b?.anti_wick_state === 'holding_dwell' || b?.anti_wick_state === 'holding_candle'
                );
                const activeSoftwareSls = activeBrackets.filter(b => b.status === 'monitoring' && (b.type === 'smart_chase' || b.type === 'trailing_chase' || b.type === 'trailing' || b.auto_breakeven_enabled));
                const hasActiveFuturesPos = Boolean(isFutures && positionData && positionData.amount > 0 && positionData.side !== 'none');
                const ordersBadgeCount = openLimitOrders.length + activeSoftwareSls.length + (activePeg ? 1 : 0) + (activeChase ? 1 : 0) + (hasActiveFuturesPos ? 1 : 0);
                const hasLiveExecutionState = Boolean(activePeg || activeChase || antiWickHoldBr);
                const isBuyArmed = tradeSide === 'Buy';
                const topHorizonGradient = hasLiveExecutionState
                  ? 'from-transparent via-amber-400 to-transparent animate-pulse'
                  : isBuyArmed
                    ? 'from-transparent via-emerald-400/85 to-transparent'
                    : 'from-transparent via-rose-400/85 to-transparent';

                return (
                  <div key="full-terminal" className="animate-modal-simple-switch flex flex-col flex-1 min-h-0 overflow-hidden">
                    {/* Dynamic Semantic Top Hairline Accent (matching ManualTradeMinimizedHud) */}
                    <div className={`h-[1.5px] w-full bg-gradient-to-r transition-colors duration-300 shrink-0 ${topHorizonGradient}`} />

                    {/* Unified SaaS Command Header (Draggable Handle on Desktop/Tablet; fixed header in Phone Bottom Sheet) */}
                    <div
                      onMouseDown={isPhoneMobileUI ? undefined : handleStartDrag}
                      onTouchStart={isPhoneMobileUI ? undefined : handleStartDrag}
                      style={{ touchAction: isPhoneMobileUI ? 'auto' : 'none' }}
                      className={`flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-white/[0.02] ${isPhoneMobileUI ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0 gap-2`}
                      title={isPhoneMobileUI ? undefined : 'Drag to move terminal'}
                    >
                      <div className="flex items-center gap-1.5 pointer-events-none min-w-0 flex-1 overflow-hidden">
                        <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${hasLiveExecutionState ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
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
                                const selected = availablePairs.find(p => p.id === e.target.value);
                                if (selected) handleSelectPair(selected);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="appearance-none bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] hover:border-white/20 rounded-md py-0.5 pl-2 pr-5 text-slate-100 font-mono font-bold text-[12.5px] tracking-tight max-w-[140px] truncate focus:outline-none focus:border-slate-400/50 cursor-pointer transition-colors"
                              title="Switch active chart symbol"
                            >
                              {availablePairs.map((p, idx) => {
                                const duplicateCount = availablePairs.filter(item => item.symbol === p.symbol).length;
                                const chartSuffix = p.isMain ? ' (Main)' : duplicateCount > 1 ? ` (#${idx + 1})` : '';
                                return (
                                  <option key={p.id} value={p.id} className="bg-[#090d16] text-white">
                                    {p.symbol}{chartSuffix}
                                  </option>
                                );
                              })}
                            </select>
                            <ChevronDown className="w-2.5 h-2.5 text-slate-400 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                          </div>
                        ) : (
                          <span className="font-bold text-slate-100 text-[13.5px] tracking-tight truncate max-w-[125px]">
                            {activeSymbol}
                          </span>
                        )}

                        {isFutures ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowFuturesPopover(prev => !prev);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`pointer-events-auto text-[9.5px] uppercase px-1.5 py-[2px] rounded-md font-mono tabular-nums font-bold border leading-none shrink-0 cursor-pointer transition-colors flex items-center gap-1 ${showFuturesPopover
                              ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                              : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/35 text-amber-300'
                              }`}
                            title="Click to configure Margin Mode, Leverage & Reduce-Only"
                          >
                            <span>{leverage}x {marginMode === 'cross' ? 'CROSS' : 'ISO'}</span>
                            <ChevronDown className={`w-2.5 h-2.5 transition-transform ${showFuturesPopover ? 'rotate-180' : ''}`} />
                          </button>
                        ) : (
                          <span className="text-[9.5px] uppercase px-1.5 py-[2px] rounded-md font-mono font-semibold border leading-none shrink-0 bg-white/[0.05] border-white/[0.1] text-slate-300">
                            SPOT
                          </span>
                        )}

                        {effectiveCurrentPrice > 0 && (
                          <span className="text-slate-100 font-mono tabular-nums text-[12px] font-semibold tracking-tight shrink-0">
                            <span className="text-slate-500 font-normal">$</span>
                            {formatDisplayPrice(effectiveCurrentPrice)}
                          </span>
                        )}

                        {antiWickHoldBr && (
                          <span
                            className="inline-flex items-center gap-1 text-[9.5px] px-1.5 py-[2px] rounded-md bg-amber-500/20 border border-amber-400/45 text-amber-200 font-mono tabular-nums font-semibold leading-none animate-pulse shrink-0"
                            title={antiWickHoldBr.anti_wick_reason || 'Anti-Wick Stop Guard holding against wick'}
                          >
                            <Flame className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                            <span>{Number(antiWickHoldBr.anti_wick_remaining_sec || 0).toFixed(1)}s</span>
                          </span>
                        )}

                        {hasActiveFuturesPos && positionData && (
                          <div className="pointer-events-auto shrink-0" onPointerDown={(e) => e.stopPropagation()}>
                            <HudLivePositionPnlChip
                              positionData={positionData}
                              effectiveCurrentPrice={effectiveCurrentPrice}
                              hasActiveSoftwareSl={activeBrackets.some((b) => b?.status === 'monitoring')}
                              isBreakevenActivated={activeBrackets.some((b) => b?.status === 'monitoring' && Boolean(b?.breakeven_activated))}
                              isMovingBe={isMovingBreakeven}
                              onMoveToBreakeven={handleMoveToBreakeven}
                            />
                          </div>
                        )}

                        {ordersBadgeCount > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTerminalTab('orders');
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="text-[9px] px-1.5 py-[2px] rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-mono tabular-nums font-semibold leading-none cursor-pointer transition-colors shrink-0 pointer-events-auto"
                            title="Jump to Orders & Force Execution"
                          >
                            {ordersBadgeCount} LIVE
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            fetchBalance(false, true);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={`p-1 rounded-md bg-transparent hover:bg-white/[0.06] border border-transparent text-slate-400 hover:text-slate-100 transition-colors cursor-pointer ${isRefreshing ? 'text-slate-200' : ''}`}
                          title="Refresh Balance, Orders & Position"
                        >
                          <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsMinimized(true);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className="px-1.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-slate-200 hover:text-white transition-colors cursor-pointer flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase"
                          title="Minimize to Compact Quick-Trade HUD"
                        >
                          <Minus className="w-3 h-3" />
                          <span>HUD</span>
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
                          title="Close"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick Collapsible Futures Leverage & Margin Bar (Toggled from Header Badge) */}
                    {isFutures && showFuturesPopover && (
                      <div className="px-3 py-2 bg-[#050810]/90 border-b border-white/[0.08] space-y-2 shrink-0 animate-fadeIn">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex bg-black/50 rounded-lg p-0.5 border border-white/[0.08]">
                            <button
                              type="button"
                              onClick={() => setMarginMode('cross')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-colors cursor-pointer ${marginMode === 'cross' ? 'bg-slate-200 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-slate-100'}`}
                            >
                              CROSS
                            </button>
                            <button
                              type="button"
                              onClick={() => setMarginMode('isolated')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-colors cursor-pointer ${marginMode === 'isolated' ? 'bg-slate-200 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-slate-100'}`}
                            >
                              ISOLATED
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="flex items-center space-x-1.5 cursor-pointer group">
                              <input
                                type="checkbox"
                                checked={reduceOnly}
                                onChange={(e) => setReduceOnly(e.target.checked)}
                                className="form-checkbox bg-black/40 border-white/20 text-amber-400 accent-amber-400 rounded focus:ring-0 focus:ring-offset-0 cursor-pointer w-3.5 h-3.5"
                              />
                              <span className="text-[10.5px] font-mono text-slate-300 group-hover:text-white">Reduce-Only</span>
                            </label>
                            <span className="text-[11px] bg-amber-500/15 text-amber-300 border border-amber-400/35 px-2 py-[2px] rounded-md font-mono tabular-nums font-bold">
                              {leverage}x
                            </span>
                          </div>
                        </div>

                        <input
                          type="range"
                          min="1"
                          max="125"
                          value={leverage}
                          onChange={(e) => setLeverage(Number(e.target.value))}
                          className="w-full accent-amber-400 h-1.5 bg-white/[0.1] rounded-lg appearance-none cursor-pointer"
                        />
                      </div>
                    )}

                    {/* Slim Account & Live Balance Telemetry Bar */}
                    <div className="px-3 py-1.5 bg-[#050810]/90 border-b border-white/[0.08] shrink-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {/* Compact API Key Selector */}
                        <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-[235px]">
                          <KeyRound className="w-3 h-3 text-slate-400 shrink-0" />
                          <div className="relative flex-1 min-w-0">
                            <select
                              value={selectedApi}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                setSelectedApi(nextId);
                                onApiKeyChange?.(nextId);
                                try {
                                  localStorage.setItem('cosmo_manual_selected_api_v1', nextId);
                                } catch { }
                              }}
                              className="w-full bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.09] hover:border-white/20 rounded-md py-0.5 pl-2 pr-6 text-slate-100 text-[11px] font-mono font-semibold focus:outline-none focus:border-slate-400/50 transition-colors appearance-none cursor-pointer truncate"
                              title="Active Execution API Account"
                            >
                              {apiKeys.map(k => (
                                <option key={k.id} value={k.id} className="bg-[#090d16] text-white">
                                  {k.name || k.label || k.key_name || `${k.exchange?.toUpperCase()} — Key #${k.id}`}
                                </option>
                              ))}
                              {apiKeys.length === 0 && <option value="" disabled>No API Keys found</option>}
                            </select>
                            <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                          </div>
                        </div>

                        {/* Live Free / Locked / Position Telemetry */}
                        <div className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums ml-auto flex-wrap justify-end">
                          <span className="flex items-center gap-1 text-slate-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title={`Live Auto-Sync Active (${(timings.balancePollMs / 1000).toFixed(1)}s)`} />
                            <span>Bal:</span>
                            <strong className="text-slate-100 font-semibold">
                              {isLoadingBalance && !balanceData ? "..." : balanceData ? (
                                isInverseFutures
                                  ? sizeMode === 'quote'
                                    ? `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency} (~$${(((balanceData.base_free || 0) * (effectiveOrderPrice || effectiveCurrentPrice || 0))).toFixed(2)})`
                                    : `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency}`
                                  : sizeMode === 'quote'
                                    ? `${(balanceData.quote_free || 0).toFixed(2)} ${quoteCurrency}`
                                    : isFutures
                                      ? `${(balanceData.quote_free || 0).toFixed(2)} ${quoteCurrency}`
                                      : tradeSide === 'Buy'
                                        ? `${(balanceData.quote_free || 0).toFixed(2)} ${quoteCurrency}`
                                        : `${(balanceData.base_free || 0).toFixed(4)} ${baseCurrency}`
                              ) : "N/A"}
                            </strong>
                          </span>

                          {balanceData && (() => {
                            const isQuoteTarget = !isInverseFutures && (sizeMode === 'quote' || (isFutures ? true : tradeSide === 'Buy'));
                            const lockedAmount = isQuoteTarget ? (balanceData.quote_used || 0) : (balanceData.base_used || 0);
                            const curr = isQuoteTarget ? quoteCurrency : baseCurrency;
                            if (lockedAmount <= 0) return null;
                            return (
                              <span className="text-amber-300">
                                Lock: <strong className="font-semibold">{isQuoteTarget ? lockedAmount.toFixed(2) : lockedAmount.toFixed(4)} {curr}</strong>
                              </span>
                            );
                          })()}

                          {isFutures && reduceOnly && (
                            <span className="text-slate-200">
                              Pos: {isLoadingPosition ? "..." : (positionData && positionData.amount > 0 ? (
                                isInverseFutures && positionData.contracts
                                  ? `${positionData.contracts} Cont`
                                  : `${positionData.amount} (${positionData.side.toUpperCase()})`
                              ) : "0")}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* COIN-M Wallet Diagnostic Alerts */}
                      {isInverseFutures && (balanceData?.base_free || 0) === 0 && Boolean(balanceData?.usds_futures_free && balanceData.usds_futures_free > 0) && (
                        <div className="text-[10px] text-amber-300 font-mono tabular-nums flex items-center gap-1.5 bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/25">
                          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>{balanceData?.usds_futures_free?.toFixed(2)} in USDⓈ-M — Transfer to COIN-M</span>
                        </div>
                      )}
                      {isInverseFutures && (balanceData?.base_free || 0) === 0 && Boolean(balanceData?.spot_free && balanceData.spot_free > 0) && (
                        <div className="text-[10px] text-amber-300 font-mono tabular-nums flex items-center gap-1.5 bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/25">
                          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>{balanceData?.spot_free?.toFixed(2)} in Spot — Transfer to COIN-M</span>
                        </div>
                      )}

                      {/* Active Peg / Chase / Position Quick Banner */}
                      {(activePeg || activeChase || hasActiveFuturesPos) && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.08] text-[10px] font-mono tabular-nums">
                          {activePeg ? (
                            <>
                              <span className="text-amber-300 font-semibold flex items-center gap-1.5 truncate">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping shrink-0" />
                                <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                                <span className="truncate">Peg #{activePeg.current_attempt || 1} @ {activePeg.current_maker_price || 'Book'}</span>
                              </span>
                              <button
                                type="button"
                                disabled={isStoppingPeg}
                                onClick={() => handleStopSmartPeg(activePeg)}
                                className="px-2 py-[3px] rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase text-[9px] leading-none cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                              >
                                {isStoppingPeg ? 'Stopping...' : 'Stop Peg'}
                              </button>
                            </>
                          ) : activeChase ? (
                            <>
                              <span className="text-rose-300 font-semibold flex items-center gap-1.5 truncate">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping shrink-0" />
                                <Zap className="w-3 h-3 text-rose-400 shrink-0" />
                                <span className="truncate">Chase SL #{activeChase.current_attempt || 1} ({activeChase.amount})</span>
                              </span>
                              <button
                                type="button"
                                disabled={isStoppingChase}
                                onClick={() => handleStopSmartChase(activeChase)}
                                className="px-2 py-[3px] rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase text-[9px] leading-none cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                              >
                                {isStoppingChase ? 'Stopping...' : 'Stop Chase'}
                              </button>
                            </>
                          ) : hasActiveFuturesPos && positionData ? (
                            <>
                              <span className="text-slate-200 font-semibold flex items-center gap-1.5 truncate">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${positionData.side.toLowerCase() === 'long' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                <span className="truncate">POS {positionData.side.toUpperCase()}: {positionData.amount} {baseCurrency}</span>
                              </span>
                              <button
                                type="button"
                                disabled={isClosingPosition}
                                onClick={handleClosePosition}
                                className="px-2 py-[3px] rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase text-[9px] leading-none cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                              >
                                {isClosingPosition ? 'Closing...' : 'Close Pos'}
                              </button>
                            </>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* 4-Tab SaaS Navigation Bar */}
                    <div className="flex gap-1 px-3 py-1.5 border-b border-white/[0.08] bg-[#050810]/90 shrink-0 overflow-x-auto hide-scrollbar">
                      <button
                        type="button"
                        onClick={() => setActiveTerminalTab('order')}
                        className={`flex-1 px-2 py-1 text-[10px] tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${activeTerminalTab === 'order'
                          ? 'bg-slate-200 text-slate-950 border border-white/25 font-bold shadow-sm'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent font-semibold'
                          }`}
                      >
                        <Zap className="w-3 h-3 shrink-0" />
                        <span>Trade</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTerminalTab('brackets')}
                        className={`flex-1 px-2 py-1 text-[10px] tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${activeTerminalTab === 'brackets'
                          ? 'bg-slate-200 text-slate-950 border border-white/25 font-bold shadow-sm'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent font-semibold'
                          }`}
                      >
                        <Target className="w-3 h-3 shrink-0" />
                        <span>TP / SL</span>
                        {(tpConfig.enabled || slConfig.enabled) && (
                          <span className="flex items-center gap-0.5">
                            {tpConfig.enabled && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                            {slConfig.enabled && <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTerminalTab('ai')}
                        className={`flex-1 px-2 py-1 text-[10px] tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${activeTerminalTab === 'ai'
                          ? 'bg-slate-200 text-slate-950 border border-white/25 font-bold shadow-sm'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent font-semibold'
                          }`}
                      >
                        <Cpu className="w-3 h-3 shrink-0" />
                        <span>AI Shield</span>
                        {mlFilterConfig.enabled && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTerminalTab('orders')}
                        className={`flex-1 px-2 py-1 text-[10px] tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${activeTerminalTab === 'orders'
                          ? 'bg-slate-200 text-slate-950 border border-white/25 font-bold shadow-sm'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent font-semibold'
                          }`}
                      >
                        <ClipboardList className="w-3 h-3 shrink-0" />
                        <span>Orders & Force</span>
                        {ordersBadgeCount > 0 && (
                          <span className={`px-1 py-[2px] rounded font-mono tabular-nums text-[9px] font-semibold leading-none ${activeTerminalTab === 'orders'
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-amber-500/20 text-amber-300'
                            }`}>
                            {ordersBadgeCount}
                          </span>
                        )}
                      </button>
                    </div>

                    {/* Scrollable Tab Workspace */}
                    <div
                      style={{ touchAction: 'pan-y' }}
                      className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2.5 cursor-default custom-scrollbar"
                    >
                      {/* TAB 4: ORDERS, ACTIVE BRACKETS, POSITION & FORCE EXECUTION */}
                      {activeTerminalTab === 'orders' && (
                        <ManualTradeOrdersTab
                          ctx={ctx}
                          activePeg={activePeg}
                          activeChase={activeChase}
                          activeSoftwareSls={activeSoftwareSls}
                          hasActiveFuturesPos={hasActiveFuturesPos}
                          ordersBadgeCount={ordersBadgeCount}
                        />
                      )}

                      {activeTerminalTab === 'order' && (
                        <ManualTradeTradeTab ctx={ctx} />
                      )}

                      {activeTerminalTab === 'ai' && (
                        <ManualTradeAiShieldTab ctx={ctx} />
                      )}

                      {/* TAB 2: BRACKETS (TP / SL / NATIVE OTO-OTOCO) */}
                      {activeTerminalTab === 'brackets' && (
                        <div className="animate-fadeIn">
                          <BracketTpSlTabPanel
                            tradeSide={tradeSide}
                            orderType={orderType}
                            isFutures={isFutures}
                            isAutoLimit={isAutoLimit}
                            isIceberg={isIceberg}
                            leverage={leverage}
                            marginMode={marginMode}
                            effectiveOrderPrice={effectiveOrderPrice}
                            effectiveCurrentPrice={effectiveCurrentPrice}
                            limitPrice={limitPrice}
                            tpConfig={tpConfig}
                            setTpConfig={setTpConfig}
                            slConfig={slConfig}
                            setSlConfig={setSlConfig}
                            useNativeTpSl={useNativeTpSl}
                            canConfigureNativeTpSl={canConfigureNativeTpSl}
                            isNativeTpSlSupported={isNativeTpSlSupported}
                            isNativeExchangeSlLockedToFixed={isNativeExchangeSlLockedToFixed}
                            onToggleNativeTpSl={() => {
                              if (!canConfigureNativeTpSl) return;
                              if (isAutoLimit) {
                                setIsAutoLimit(false);
                                if ((!limitPrice || Number(limitPrice) <= 0) && effectiveCurrentPrice > 0) {
                                  setLimitPrice(effectiveCurrentPrice.toString());
                                }
                                setUseNativeTpSl(true);
                              } else {
                                setUseNativeTpSl(!useNativeTpSl);
                              }
                            }}
                            onSwitchToManualLimit={() => {
                              setIsAutoLimit(false);
                              if ((!limitPrice || Number(limitPrice) <= 0) && effectiveCurrentPrice > 0) {
                                setLimitPrice(effectiveCurrentPrice.toString());
                              }
                              setUseNativeTpSl(true);
                            }}
                            getSmartGapValue={getSmartGapValue}
                            wallTargets={wallTargets}
                            frontRunTicks={smartPegFrontRunTicks}
                            formatDisplayPrice={formatDisplayPrice}
                            onSnapTpToWall={handleSnapTpToWall}
                            tradePnlPreview={tradePnlPreview}
                            feeEstimatorEnabled={feeEstimatorEnabled}
                            onToggleFeeEstimator={() => {
                              setFeeEstimatorEnabled((prev) => {
                                const next = !prev;
                                try {
                                  localStorage.setItem('cosmo_manual_fee_estimator_enabled_v1', String(next));
                                } catch { }
                                return next;
                              });
                            }}
                            feeBreakdown={tradeFeeBreakdown}
                            feeProfile={feeProfile}
                            bnbDiscountEnabled={bnbDiscountEnabled}
                            onToggleBnbDiscount={() => setBnbDiscountEnabled((prev) => !prev)}
                            onRefreshFees={refreshFees}
                            isLoadingFees={isLoadingFees}
                            onChangeLeverage={setLeverage}
                            scalesNotionalWithLeverage={sizingMode === 'standard' && Boolean(selectedPercent)}
                            isThermalGuardActive={isThermalGuardActive}
                            multiTpEnabled={multiTpEnabled}
                            onToggleMultiTp={() => {
                              setMultiTpEnabled((prev) => {
                                const next = !prev;
                                if (next) {
                                  setTpConfig((t) => ({ ...t, enabled: true }));
                                }
                                return next;
                              });
                            }}
                            tpLadder={tpLadder}
                            onChangeTpLadder={setTpLadder}
                            baseAmount={currentBaseAmount}
                            canDeployLadderToPosition={Boolean(
                              (isFutures && positionData && positionData.amount > 0) ||
                              (!isFutures && balanceData && (balanceData.base_free || 0) > 0)
                            )}
                            isDeployingLadder={isDeployingLadder}
                            onDeployLadderToPosition={handleDeployTpLadderToPosition}
                          />
                        </div>
                      )}

                    </div> {/* End Scrollable Tab Workspace */}


                    <ManualTradeFooter ctx={ctx} />
                  </div>
                );
              })()}
            </div>
          )}
        </AnimatePresence>
        </>,
        document.body
      )}

      {/* Floating Drag-to-Chart Price Badge (follows finger/mouse over chart) */}
      {activeDragLine && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            left: Math.min((typeof window !== 'undefined' ? window.innerWidth : 1000) - 210, Math.max(10, activeDragLine.pointerPos.x + 16)),
            top: Math.max(10, activeDragLine.pointerPos.y - 42),
            pointerEvents: 'none',
            zIndex: 999999,
          }}
          className={`px-2.5 py-1 rounded-xl border font-mono tabular-nums text-[12px] font-bold shadow-2xl ${isThermalGuardActive ? '' : 'backdrop-blur-md'} flex items-center gap-2 select-none animate-fadeIn ${activeDragLine.type === 'peg_buy' || activeDragLine.type === 'peg_sell'
            ? 'bg-[#090d16]/95 border-amber-400/70 text-amber-200'
            : activeDragLine.type === 'buy' || activeDragLine.type === 'tp'
              ? 'bg-[#090d16]/95 border-emerald-400/70 text-emerald-300'
              : 'bg-[#090d16]/95 border-rose-400/70 text-rose-300'
            }`}
        >
          {activeDragLine.type === 'peg_buy' || activeDragLine.type === 'peg_sell' ? (
            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
          ) : activeDragLine.type === 'buy' ? (
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : activeDragLine.type === 'sell' ? (
            <TrendingDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          ) : activeDragLine.type === 'tp' ? (
            <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          )}
          <span>
            {activeDragLine.type === 'peg_buy'
              ? 'PEG BUY'
              : activeDragLine.type === 'peg_sell'
                ? 'PEG SELL'
                : activeDragLine.type === 'buy'
                  ? 'BUY LMT'
                  : activeDragLine.type === 'sell'
                    ? 'SELL LMT'
                    : activeDragLine.type === 'tp'
                      ? 'TP'
                      : 'SL'}{' '}
            @ ${formatDisplayPrice(activeDragLine.currentPrice)}
          </span>
          {effectiveCurrentPrice > 0 && activeDragLine.currentPrice > 0 && (() => {
            const dragPct = ((activeDragLine.currentPrice - effectiveCurrentPrice) / effectiveCurrentPrice) * 100;
            const refEntry = Number(positionData?.entry_price || effectiveOrderPrice || effectiveCurrentPrice || 0);
            const dragAmt = positionData && positionData.amount > 0 ? positionData.amount : currentBaseAmount;
            const dragUsd = calculateDragLineDeltaUsd({
              dragType: activeDragLine.type,
              dropPrice: activeDragLine.currentPrice,
              refEntryPrice: refEntry,
              baseAmount: dragAmt,
              tradeSide,
            });
            return (
              <span
                className={`text-[10px] font-semibold ${activeDragLine.currentPrice >= effectiveCurrentPrice ? 'text-emerald-400' : 'text-rose-400'}`}
              >
                ({dragPct >= 0 ? '+' : ''}
                {dragPct.toFixed(2)}%
                {dragUsd ? ` · ${dragUsd.isProfit ? '+' : '-'}$${dragUsd.usd.toFixed(2)}` : ''})
              </span>
            );
          })()}
          {typeof window !== 'undefined' && (window as any)._cosmoLastMagnetSnap?.wall && (
            <span className="inline-flex items-center gap-1 text-[9.5px] px-1.5 py-[2px] rounded bg-amber-500/25 border border-amber-300/50 text-amber-200 font-bold uppercase leading-none">
              <Magnet className="w-2.5 h-2.5 text-amber-300 shrink-0" />
              <span>WALL</span>
            </span>
          )}
        </div>,
        document.body
      )}
    </>
  );
};

export const ManualTradeModal = React.memo(ManualTradeModalBase);
