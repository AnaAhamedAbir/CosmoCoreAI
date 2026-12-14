import React from 'react';
import { X, TrendingUp, TrendingDown, ChevronDown, RefreshCw, ShieldAlert, Zap, AlertTriangle, Maximize2, GripVertical, Target, MoveVertical, Magnet } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { RiskSizingSubBar } from '../RiskSizeAndPnlControls';
import { HudLivePositionPnlChip, HudLiveAiMicroGauge, HudCompactPnlStrip } from '../HudQuantControls';
import { HudWallMagnetBar } from '../LiquidityWallMagnetControls';
import { ForceExecutionPanel } from '../ManualTradeTerminalPanels';
import type { ManualTradeController } from './useManualTradeModal';

export const ManualTradeMinimizedHud: React.FC<{ ctx: ManualTradeController }> = ({ ctx }) => {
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
    symbol,
    tpConfig,
    tradePnlPreview,
    tradeSide,
    userChoseAllForceRef,
    wallMagnetEnabled,
    wallTargets,
  } = ctx;
                const hudActivePeg = activeBrackets.find(b => b.status === 'pegging');
                const hudActiveChase = activeBrackets.find(b => b.status === 'chasing');
                const hudHasFuturesPos = Boolean(isFutures && positionData && positionData.amount > 0 && positionData.side !== 'none');
                return (
                /* ULTRA-SLIM SAAS 2-TIER MINIMIZED QUICK TRADE CYBER-HUD */
                <div
                  key="minimized-hud"
                  onMouseDown={handleStartDrag}
                  onTouchStart={handleStartDrag}
                  style={{ touchAction: 'none' }}
                  className="animate-modal-simple-switch relative select-none overflow-hidden"
                >
                  {/* Top Neon Horizon Accent Line */}
                  <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-emerald-400 opacity-85" />

                  <div className="px-2.5 py-1.5 space-y-1.5 relative z-10">
                    {/* Row 1: Single-Line Ultra-Slim Drag Handle & Header */}
                    <div
                      style={{ touchAction: 'none' }}
                      className="flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing select-none"
                      title="Drag to move HUD"
                    >
                      <div className="flex items-center gap-1 min-w-0 pointer-events-none flex-wrap">
                        <GripVertical className="w-3 h-3 text-cyan-400/80 shrink-0" />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)] animate-pulse shrink-0" />
                        {availablePairs && availablePairs.length > 1 ? (
                          <select
                            value={activePair?.id || availablePairs[0]?.id || ''}
                            onChange={(e) => {
                              const selected = availablePairs.find(p => p.id === e.target.value);
                              if (selected) {
                                handleSelectPair(selected);
                              }
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="pointer-events-auto bg-[#0a101d] border border-cyan-500/40 hover:border-cyan-400 rounded px-1 py-0.5 text-white font-mono font-black text-[11px] tracking-tight max-w-[100px] truncate focus:outline-none cursor-pointer shrink-0"
                            title="Switch target chart pair"
                          >
                            {availablePairs.map((p, idx) => (
                              <option key={p.id} value={p.id} className="bg-[#070b14] text-white">
                                {p.symbol}{p.isMain ? ' (Main)' : ` (#${idx + 1})`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-black text-white text-[12px] tracking-tight truncate max-w-[85px]">{activeSymbol}</span>
                        )}
                        <span
                          className={`text-[9px] uppercase px-1 py-0.2 rounded font-mono font-extrabold border leading-tight shrink-0 ${isFutures
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                            : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-300'
                            }`}
                        >
                          {isFutures ? `${leverage}x` : 'SPOT'}
                        </span>
                        {effectiveCurrentPrice > 0 && (
                          <span className="text-emerald-400 font-mono text-[11px] font-bold tracking-tight shrink-0">
                            ${formatDisplayPrice(effectiveCurrentPrice)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextType: 'Limit' | 'Market' | 'SmartPeg' =
                              orderType === 'Limit' ? 'Market' : orderType === 'Market' ? 'SmartPeg' : 'Limit';
                            setOrderType(nextType);
                            toast(`Order Mode: ${nextType === 'SmartPeg' ? '⚡ Smart Peg' : nextType}`, {
                              icon: nextType === 'SmartPeg' ? '⚡' : nextType === 'Market' ? '🚀' : '📝',
                              duration: 1800
                            });
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-black uppercase leading-tight shrink-0 pointer-events-auto cursor-pointer transition-all active:scale-95 border ${orderType === 'SmartPeg'
                            ? 'bg-amber-500/25 border-amber-400/60 text-amber-300 hover:bg-amber-500/40'
                            : orderType === 'Market'
                              ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/35'
                              : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 hover:border-cyan-400/40 text-gray-300 hover:text-white'
                            }`}
                          title="Click to switch Order Type: Limit ➔ Market ➔ Smart Peg"
                        >
                          {orderType === 'SmartPeg' ? (smartPegStrategy === 'wall_aware' ? '🧱PEG' : '⚡PEG') : orderType === 'Market' ? 'MKT' : 'LMT'}
                        </button>
                        {(tpConfig.enabled || slConfig.enabled) && (
                          <span className="text-[8.5px] px-1 py-0.2 rounded bg-white/[0.06] border border-white/15 text-gray-300 font-mono font-bold leading-tight shrink-0">
                            {[tpConfig.enabled && 'TP', slConfig.enabled && 'SL'].filter(Boolean).join('+')}
                          </span>
                        )}
                        {(() => {
                          const holdBr = activeBrackets.find(
                            (b) => b?.anti_wick_state === 'holding_dwell' || b?.anti_wick_state === 'holding_candle'
                          );
                          if (!holdBr) return null;
                          return (
                            <span
                              className="text-[9px] px-1 py-0.2 rounded bg-amber-500/30 border border-amber-400/60 text-amber-200 font-mono font-black leading-tight animate-pulse shrink-0"
                              title={holdBr.anti_wick_reason || 'Anti-Wick Stop Guard actively holding against wick'}
                            >
                              🕯️ {Number(holdBr.anti_wick_remaining_sec || 0).toFixed(1)}s
                            </span>
                          );
                        })()}
                        {openLimitOrders.length > 0 && (
                          <span
                            className="text-[9px] px-1 py-0.2 rounded bg-amber-500/25 border border-amber-500/50 text-amber-300 font-mono font-black leading-tight cursor-pointer hover:bg-amber-500/35 shrink-0 pointer-events-auto"
                            title={`${openLimitOrders.length} open limit orders active. Click to view.`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTerminalTab('orders');
                              setIsMinimized(false);
                            }}
                          >
                            {openLimitOrders.length} OPEN
                          </span>
                        )}
                        {hudHasFuturesPos && positionData && (
                          <div
                            className="pointer-events-auto shrink-0"
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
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
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {balanceData && (
                          <span
                            className="text-[9px] font-mono text-gray-400 hidden sm:inline max-w-[78px] truncate"
                            title="Available free balance"
                          >
                            {isInverseFutures
                              ? `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency}`
                              : sizeMode === 'quote' || isFutures || tradeSide === 'Buy'
                                ? `$${(balanceData.quote_free || 0).toFixed(1)}`
                                : `${(balanceData.base_free || 0).toFixed(2)} ${baseCurrency}`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            fetchBalance(false, true);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={`p-1 rounded bg-white/[0.04] hover:bg-white/10 border border-white/[0.07] text-gray-400 hover:text-cyan-300 transition-all cursor-pointer ${isRefreshing ? 'text-cyan-400' : ''}`}
                          title="Refresh Balance"
                        >
                          <RefreshCw className={`w-2.5 h-2.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsMinimized(false);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className="p-1 rounded bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 hover:text-white transition-all cursor-pointer"
                          title="Expand Full Trade Terminal"
                        >
                          <Maximize2 className="w-2.5 h-2.5" />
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
                          className="p-1 rounded bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.07] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 transition-all cursor-pointer"
                          title="Close"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>

                    {/* Row 2: Compact Order Size + 25/50/75/100% + 0-100% Slide Bar */}
                    <div
                      data-no-drag="true"
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className="rounded-lg bg-slate-50 dark:bg-[#04070e]/90 border border-slate-200 dark:border-white/[0.08] px-2 py-1 space-y-1 shadow-inner dark:shadow-[inset_0_1px_6px_rgba(0,0,0,0.65)]"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center bg-[#0a101d] rounded p-0.5 border border-white/10 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSizingMode('standard');
                              setSizeMode('base');
                              if (!selectedPercent) setSize('');
                            }}
                            className={`px-1 py-0.2 rounded text-[9px] font-extrabold transition-all cursor-pointer leading-tight ${sizingMode === 'standard' && sizeMode === 'base'
                              ? 'bg-cyan-500 text-slate-950'
                              : 'text-gray-400 hover:text-white'
                              }`}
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
                            className={`px-1 py-0.2 rounded text-[9px] font-extrabold transition-all cursor-pointer leading-tight ${sizingMode === 'standard' && sizeMode === 'quote'
                              ? 'bg-amber-400 text-slate-950'
                              : 'text-gray-400 hover:text-white'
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
                            className={`px-1 py-0.2 rounded text-[9px] font-extrabold transition-all cursor-pointer leading-tight ${sizingMode === 'risk_usd'
                              ? 'bg-emerald-400 text-slate-950'
                              : 'text-gray-400 hover:text-emerald-300'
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
                              if (!riskAmountInput || Number(riskAmountInput) <= 0 || Number(riskAmountInput) > 25) setRiskAmountInput('1');
                            }}
                            className={`px-1 py-0.2 rounded text-[9px] font-extrabold transition-all cursor-pointer leading-tight ${sizingMode === 'risk_pct'
                              ? 'bg-emerald-400 text-slate-950'
                              : 'text-gray-400 hover:text-emerald-300'
                              }`}
                            title="Risk-Based Auto Position Sizing (% of Balance)"
                          >
                            R%
                          </button>
                        </div>

                        {sizingMode === 'standard' ? (
                          <input
                            type="number"
                            value={size}
                            onChange={(e) => {
                              setSize(e.target.value);
                              setSelectedPercent(null);
                            }}
                            placeholder="0.00"
                            className="w-[72px] bg-[#0a101d]/90 border border-white/10 focus:border-cyan-400/60 rounded py-0.5 px-1.5 text-white font-mono text-[11px] font-bold focus:outline-none transition-colors"
                          />
                        ) : (
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={riskAmountInput}
                            onChange={(e) => setRiskAmountInput(e.target.value)}
                            placeholder={sizingMode === 'risk_usd' ? '$10' : '1%'}
                            className="w-[62px] bg-[#0a101d]/90 border border-emerald-500/40 focus:border-emerald-400 rounded py-0.5 px-1.5 text-emerald-200 font-mono text-[11px] font-bold focus:outline-none transition-colors"
                            title={sizingMode === 'risk_usd' ? 'Max USD Loss if SL hits' : 'Max % Wallet Balance Risk if SL hits'}
                          />
                        )}

                        <div className="flex items-center gap-1 flex-1 justify-end">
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
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold border transition-all cursor-pointer active:scale-95 leading-tight ${isSelected
                                  ? 'bg-gradient-to-r from-cyan-500/35 to-emerald-500/30 border-cyan-400 text-cyan-200 shadow-[0_0_8px_rgba(6,182,212,0.35)]'
                                  : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 hover:border-cyan-500/40 text-gray-400 hover:text-white'
                                  }`}
                              >
                                {pt}%
                              </button>
                            );
                          })}
                        </div>

                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 font-mono text-[10px] font-black shrink-0 min-w-[34px] text-center leading-tight">
                          {sliderPercentValue}%
                        </span>
                      </div>

                      {/* 0% to 100% Interactive Slide Bar */}
                      <div className="relative h-3 flex items-center select-none px-1">
                        <div className="w-full h-1 rounded-full bg-slate-200 dark:bg-[#0c1424] border border-slate-300 dark:border-white/10 relative overflow-visible">
                          <div
                            style={{ width: `${sliderPercentValue}%` }}
                            className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-400 to-emerald-400 shadow-[0_0_8px_rgba(6,182,212,0.65)] transition-all duration-75"
                          />
                          {[0, 25, 50, 75, 100].map((pt) => {
                            const isReached = sliderPercentValue >= pt && (pt > 0 || sliderPercentValue > 0);
                            return (
                              <div
                                key={pt}
                                style={{ left: `${pt}%` }}
                                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full border transition-all duration-150 ${isReached
                                  ? 'bg-cyan-300 border-white shadow-[0_0_5px_rgba(34,211,238,0.9)]'
                                  : 'bg-[#152036] border-white/25'
                                  }`}
                              />
                            );
                          })}
                        </div>
                        <div
                          style={{ left: `calc(${sliderPercentValue}% - 6px)` }}
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border-2 border-cyan-400 shadow-[0_0_10px_rgba(6,182,212,1)] transition-all duration-75"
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

                      {sizingMode !== 'standard' && (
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

                    {/* Row 3: Unified Execution + Drag-to-Chart TP/SL Bar */}
                    <div
                      data-no-drag="true"
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className="flex items-center gap-1"
                    >
                      <div className="flex items-center bg-[#050811] rounded-lg p-0.5 border border-white/10 shrink-0 shadow-inner">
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
                          className={`px-2 py-1.5 rounded-md font-mono text-[10px] font-black uppercase tracking-wider transition-all cursor-grab active:cursor-grabbing leading-none select-none ${tradeSide === 'Buy'
                            ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-[0_0_10px_rgba(16,185,129,0.5)] border border-emerald-400/50'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                            }`}
                          title="Click to select BUY, or Touch/Drag onto chart to place BUY at price level"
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
                          className={`px-2 py-1.5 rounded-md font-mono text-[10px] font-black uppercase tracking-wider transition-all cursor-grab active:cursor-grabbing leading-none select-none ${tradeSide === 'Sell'
                            ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-[0_0_10px_rgba(244,63,94,0.5)] border border-rose-400/50'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                            }`}
                          title="Click to select SELL, or Touch/Drag onto chart to place SELL at price level"
                        >
                          {isFutures ? 'SHORT' : 'SELL'}
                        </button>
                      </div>

                      {/* Primary Execute / Drag Order CTA */}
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
                        className={`relative flex-1 min-w-0 overflow-hidden py-1.5 px-2 rounded-lg font-bold flex items-center justify-center gap-1 transition-all active:scale-95 disabled:opacity-50 select-none cursor-grab active:cursor-grabbing group shadow-sm ${tradeSide === 'Buy'
                          ? orderType === 'SmartPeg'
                            ? 'bg-gradient-to-r from-amber-600/35 via-emerald-600/35 to-green-700/40 hover:from-amber-600 hover:to-green-600 text-emerald-300 hover:text-white border border-emerald-400/60'
                            : 'bg-emerald-500/15 dark:bg-gradient-to-b dark:from-emerald-500/30 dark:via-emerald-600/25 dark:to-green-900/40 hover:bg-emerald-500 dark:hover:from-emerald-500 dark:hover:to-green-700 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/40 dark:border-emerald-400/50'
                          : orderType === 'SmartPeg'
                            ? 'bg-gradient-to-r from-amber-600/35 via-rose-600/35 to-red-700/40 hover:from-amber-600 hover:to-red-600 text-rose-300 hover:text-white border border-rose-400/60'
                            : 'bg-rose-500/15 dark:bg-gradient-to-b dark:from-rose-500/30 dark:via-rose-600/25 dark:to-red-900/40 hover:bg-rose-500 dark:hover:from-rose-500 dark:hover:to-red-700 text-rose-700 dark:text-rose-300 hover:text-white border border-rose-500/40 dark:border-rose-400/50'
                          }`}
                        title={`Click for instant ${orderType} ${tradeSide}, or Touch/Drag onto chart to place at price level`}
                      >
                        {isSubmitting ? (
                          <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                        ) : orderType === 'SmartPeg' ? (
                          <Zap className="w-3 h-3 text-amber-300 fill-amber-300 shrink-0" />
                        ) : tradeSide === 'Buy' ? (
                          <TrendingUp className="w-3 h-3 text-emerald-600 dark:text-emerald-400 group-hover:text-white shrink-0" />
                        ) : (
                          <TrendingDown className="w-3 h-3 text-rose-600 dark:text-rose-400 group-hover:text-white shrink-0" />
                        )}

                        <span className="text-[11px] uppercase tracking-wider font-black leading-none truncate">
                          {isSubmitting
                            ? '...'
                            : orderType === 'SmartPeg'
                              ? `PEG ${tradeSide === 'Buy' ? (isFutures ? 'LONG' : 'BUY') : (isFutures ? 'SHORT' : 'SELL')}`
                              : orderType === 'Market'
                                ? `MKT ${tradeSide === 'Buy' ? (isFutures ? 'LONG' : 'BUY') : (isFutures ? 'SHORT' : 'SELL')}`
                                : `LMT ${tradeSide === 'Buy' ? (isFutures ? 'LONG' : 'BUY') : (isFutures ? 'SHORT' : 'SELL')}`}
                        </span>

                        {size && Number(size) > 0 && effectiveOrderPrice > 0 && (
                          <span className="text-[9.5px] font-mono text-white/90 group-hover:text-white font-semibold truncate shrink-0">
                            • ${sizeMode === 'quote' ? Number(size).toFixed(0) : (Number(size) * effectiveOrderPrice).toFixed(0)}
                          </span>
                        )}
                        <MoveVertical className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100 shrink-0" />
                      </button>

                      {/* Inline Drag-to-Chart TP & SL Handles */}
                      <div
                        data-no-drag="true"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          startLineDrag(e, 'tp');
                        }}
                        style={{ touchAction: 'none' }}
                        className="py-1.5 px-2 rounded-lg border border-emerald-400/45 hover:border-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/25 text-emerald-300 flex items-center gap-1 font-mono text-[9.5px] font-black select-none transition-all cursor-grab active:cursor-grabbing shrink-0"
                        title={`Drag onto chart to place Take Profit (${tpConfig.orderType})`}
                      >
                        <Target className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span>TP</span>
                      </div>
                      <div
                        data-no-drag="true"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          startLineDrag(e, 'sl');
                        }}
                        style={{ touchAction: 'none' }}
                        className="py-1.5 px-2 rounded-lg border border-rose-400/45 hover:border-rose-300 bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 flex items-center gap-1 font-mono text-[9.5px] font-black select-none transition-all cursor-grab active:cursor-grabbing shrink-0"
                        title={`Drag onto chart to place Stop Loss (${slConfig.type === 'smart_chase' ? 'Smart Chase' : slConfig.type})`}
                      >
                        <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
                        <span>SL</span>
                      </div>
                    </div>

                    <HudCompactPnlStrip preview={tradePnlPreview} />

                    {isLatencyWarning && (
                      <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="px-2 py-1 rounded-lg bg-rose-950/60 border border-rose-500/45 flex items-center justify-between gap-2 text-[9.5px] font-mono text-rose-200"
                      >
                        <span className="flex items-center gap-1 min-w-0 truncate">
                          <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                          <strong className="text-rose-300 shrink-0">Latency {latencySeverity.toUpperCase()}:</strong>
                          <span className="truncate">{latencyReasons[0] || 'High network delay'}</span>
                        </span>
                        {isLatencyGuarded && (
                          <span className="px-1 py-0.5 rounded bg-rose-600/80 text-white text-[8px] font-black shrink-0">
                            GUARDED
                          </span>
                        )}
                      </div>
                    )}

                    {/* Compact AI Shield Rejection Notice (Visible in Minimized HUD) */}
                    {aiRejectNotice && (
                      <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="px-2 py-1 rounded-lg bg-amber-950/60 border border-amber-500/45 flex items-center justify-between gap-2 text-[9.5px] font-mono text-amber-200"
                      >
                        <span className="flex items-center gap-1 min-w-0 truncate">
                          <ShieldAlert className="w-3 h-3 text-amber-400 shrink-0" />
                          <strong className="text-amber-300 shrink-0">{aiRejectNotice.side} Blocked:</strong>
                          <span className="truncate">{aiRejectNotice.calibratedProb.toFixed(0)}% &lt; {aiRejectNotice.threshold.toFixed(0)}% • {aiRejectNotice.reason}</span>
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

                    {/* Row 4: Ultra-Slim Tactical Drawer Switcher (Keeps HUD ~145px until expanded) */}
                    <div
                      data-no-drag="true"
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className="flex items-center justify-between gap-1 pt-0.5 border-t border-white/[0.06]"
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
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                            hudDrawer === 'wall' || wallMagnetEnabled
                              ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                              : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 text-gray-400 hover:text-white'
                          }`}
                          title="Toggle Wall Magnet & Limit Price Quick Snap Drawer"
                        >
                          <Magnet className="w-2.5 h-2.5" />
                          <span>Wall</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setHudDrawer((prev) => (prev === 'ai' ? 'none' : 'ai'))}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                            hudDrawer === 'ai' || mlFilterConfig.enabled
                              ? 'bg-blue-500/25 border-blue-400/60 text-blue-200'
                              : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 text-gray-400 hover:text-white'
                          }`}
                          title="Toggle AI Entry Filter & Live Gauge"
                        >
                          <span>🤖 AI {mlFilterConfig.enabled ? 'ON' : ''}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setHudDrawer((prev) => (prev === 'force' ? 'none' : 'force'))}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                            hudDrawer === 'force'
                              ? 'bg-rose-500/25 border-rose-400/60 text-rose-200'
                              : forceOrderTargets.length > 0
                                ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                                : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 text-gray-400 hover:text-white'
                          }`}
                          title="Toggle Emergency Force Buy/Sell (0% Maker / Market)"
                        >
                          <Zap className="w-2.5 h-2.5 text-amber-400" />
                          <span>Force{forceOrderTargets.length > 0 ? ` (${forceOrderTargets.length})` : ''}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        {hudActivePeg && (
                          <button
                            type="button"
                            disabled={isStoppingPeg}
                            onClick={() => handleStopSmartPeg(hudActivePeg)}
                            className="px-1.5 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-mono text-[8.5px] font-black uppercase cursor-pointer"
                          >
                            ⏹ Stop Peg
                          </button>
                        )}
                        {!hudActivePeg && hudActiveChase && (
                          <button
                            type="button"
                            disabled={isStoppingChase}
                            onClick={() => handleStopSmartChase(hudActiveChase)}
                            className="px-1.5 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-mono text-[8.5px] font-black uppercase cursor-pointer"
                          >
                            ⏹ Stop Chase
                          </button>
                        )}
                        {hudDrawer !== 'none' && (
                          <button
                            type="button"
                            onClick={() => setHudDrawer('none')}
                            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white text-[9px] font-mono cursor-pointer"
                            title="Collapse drawer"
                          >
                            ▲
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Expandable Tactical Drawers inside Minimized HUD */}
                    {hudDrawer === 'wall' && (
                      <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="space-y-1.5"
                      >
                        {orderType === 'Limit' && (
                          <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[#04070e]/90 border border-cyan-500/25">
                            <button
                              type="button"
                              onClick={() => {
                                const nextAuto = !isAutoLimit;
                                setIsAutoLimit(nextAuto);
                                if (nextAuto && !isFutures) setUseNativeTpSl(false);
                                else if (!nextAuto && (!limitPrice || Number(limitPrice) <= 0) && effectiveCurrentPrice > 0) {
                                  setLimitPrice(effectiveCurrentPrice.toString());
                                }
                              }}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black border cursor-pointer shrink-0 ${isAutoLimit
                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                : 'bg-white/5 border-white/15 text-gray-400 hover:text-white'
                                }`}
                              title="Toggle Auto Best Limit (BBO Post-Only Maker)"
                            >
                              {isAutoLimit ? '⚡ BBO ON' : 'MANUAL PX'}
                            </button>
                            {!isAutoLimit ? (
                              <div className="flex items-center gap-1 flex-1 min-w-0">
                                <input
                                  type="number"
                                  value={limitPrice}
                                  onChange={(e) => setLimitPrice(e.target.value)}
                                  placeholder="Limit Price"
                                  className="flex-1 min-w-0 bg-[#0a101d] border border-white/15 focus:border-cyan-400 rounded px-1.5 py-0.5 text-white font-mono text-[10.5px] font-bold focus:outline-none"
                                />
                                {effectiveCurrentPrice > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setLimitPrice(effectiveCurrentPrice.toString())}
                                    className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/35 text-cyan-300 font-mono text-[9px] font-bold cursor-pointer shrink-0"
                                  >
                                    Live
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[9.5px] font-mono text-gray-400 truncate">
                                Snipes Best Bid/Ask at 0% Maker Fee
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
                      </div>
                    )}

                    {hudDrawer === 'ai' && (
                      <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="space-y-1.5"
                      >
                        <div
                          className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border transition-all ${mlFilterConfig.enabled
                            ? 'bg-blue-950/40 border-blue-500/45'
                            : 'bg-white/[0.02] border-white/10'
                            }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              hasManualMlOverrideRef.current = true;
                              setMlFilterConfig(prev => ({
                                ...prev,
                                enabled: !prev.enabled,
                                modelId: !prev.enabled && !prev.modelId && mlModels.length > 0 ? mlModels[0].id : prev.modelId
                              }));
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-extrabold uppercase tracking-wider border transition-all cursor-pointer shrink-0 ${mlFilterConfig.enabled
                              ? 'bg-blue-600/30 border-blue-400 text-blue-200'
                              : 'bg-black/40 border-white/15 text-gray-400 hover:text-white'
                              }`}
                          >
                            🤖 AI {mlFilterConfig.enabled ? 'ON' : 'OFF'}
                          </button>

                          <div className="relative flex-1 min-w-0">
                            <select
                              value={mlFilterConfig.modelId}
                              onChange={(e) => {
                                e.stopPropagation();
                                hasManualMlOverrideRef.current = true;
                                const val = e.target.value;
                                const opt = getModelOptimalThresholds(val);
                                setMlFilterConfig(prev => ({
                                  ...prev,
                                  modelId: val,
                                  enabled: Boolean(val) ? true : prev.enabled,
                                  bullishThreshold: prev.autoThreshold ? opt.bullish : prev.bullishThreshold,
                                  bearishThreshold: prev.autoThreshold ? opt.bearish : prev.bearishThreshold
                                }));
                              }}
                              onMouseDown={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              className="w-full appearance-none bg-[#050811]/95 text-blue-200 font-mono text-[10px] font-bold rounded border border-blue-500/30 pl-1.5 pr-4 py-0.5 truncate cursor-pointer focus:outline-none"
                            >
                              <option value="" className="bg-[#070b14] text-gray-400">
                                {mlModels.length === 0 ? 'No ML Registry Models' : '-- Select ML Model --'}
                              </option>
                              {mlModels.map((m) => (
                                <option key={m.id} value={m.id} className="bg-[#070b14] text-white font-mono">
                                  {`${m.name} (${m.modelType})`}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-2.5 h-2.5 text-blue-400 pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
                          </div>

                          {mlFilterConfig.enabled && (
                            <span className="text-[9px] font-mono font-bold px-1 py-0.5 rounded bg-black/50 border border-blue-500/30 text-blue-300 shrink-0">
                              B:{(mlFilterConfig.bullishThreshold * 100).toFixed(0)}% S:{(mlFilterConfig.bearishThreshold * 100).toFixed(0)}%
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              fetchMlModels();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="p-0.5 rounded bg-white/[0.04] hover:bg-white/10 border border-white/10 text-gray-400 hover:text-blue-300 cursor-pointer shrink-0"
                            title="Refresh ML Models"
                          >
                            <RefreshCw className={`w-2.5 h-2.5 ${isLoadingMlModels ? 'animate-spin text-blue-400' : ''}`} />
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
                      </div>
                    )}

                    {hudDrawer === 'force' && (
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
                    )}
                  </div>
                </div>
                );
};
