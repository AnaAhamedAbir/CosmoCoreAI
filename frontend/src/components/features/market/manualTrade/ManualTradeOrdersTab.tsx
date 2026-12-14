import React from 'react';
import { X, RefreshCw, Square, ShieldAlert, Zap, Layers, Trash2, Target } from 'lucide-react';
import { ForceExecutionPanel } from '../ManualTradeTerminalPanels';
import type { ManualTradeController } from './useManualTradeModal';

export interface ManualTradeOrdersTabProps {
  ctx: ManualTradeController;
  activePeg: any;
  activeChase: any;
  activeSoftwareSls: any[];
  hasActiveFuturesPos: boolean;
  ordersBadgeCount: number;
}

export const ManualTradeOrdersTab: React.FC<ManualTradeOrdersTabProps> = ({ ctx, activePeg, activeChase, activeSoftwareSls, hasActiveFuturesPos, ordersBadgeCount }) => {
  const {
    activeSymbol,
    baseCurrency,
    cancellingOrderId,
    effectiveCurrentPrice,
    emergencyMode,
    emergencySubmittingSide,
    fetchActiveBrackets,
    fetchBalance,
    forceOrderTargets,
    formatDisplayPrice,
    handleCancelAllOrders,
    handleCancelOrder,
    handleClosePosition,
    handleEmergencyForceTrade,
    handleStopSmartChase,
    handleStopSmartPeg,
    isCancellingAll,
    isClosingPosition,
    isEmergencySubmitting,
    isIceberg,
    isInverseFutures,
    isStoppingChase,
    isStoppingPeg,
    openLimitOrders,
    positionData,
    selectedForceOrderId,
    selectedForceTarget,
    setEmergencyMode,
    setSelectedForceOrderId,
    size,
    sliderPercentValue,
    symbol,
    userChoseAllForceRef,
  } = ctx;
  return (
                        <div className="space-y-2.5 animate-fadeIn">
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
                            hasActiveFuturesPos={hasActiveFuturesPos}
                            positionSide={positionData?.side}
                            positionAmount={positionData?.amount}
                            activePeg={activePeg}
                            activeChase={activeChase}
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
                          />

                          {activePeg && (
                            <div className="p-2.5 rounded-xl bg-gradient-to-br from-amber-950/90 via-black to-amber-950/40 border border-amber-500/50 shadow-[0_0_16px_rgba(245,158,11,0.2)] flex flex-col gap-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                                  </span>
                                  <span className="text-[12px] font-black tracking-wide text-amber-200 uppercase flex items-center gap-1">
                                    <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                                    Smart Peg Entry Active
                                  </span>
                                  {activePeg.peg_strategy === 'wall_aware' && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-orange-500/25 text-orange-200 border border-orange-400/45 font-bold">
                                      🧱 Wall Front-Run
                                    </span>
                                  )}
                                  {activePeg.peg_strategy === 'inside_spread' && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 font-bold">
                                      🎯 Inside-Spread
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                                  Attempt {activePeg.current_attempt || 1}/{activePeg.max_attempts ? activePeg.max_attempts : '∞'}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-black/60 p-2 rounded-lg border border-white/5 font-mono">
                                <div className="text-left">
                                  <span className="text-gray-400 block text-[9.5px] uppercase">Side</span>
                                  <span className={`font-bold ${activePeg.side?.toLowerCase() === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                                    {activePeg.side?.toUpperCase()} (Maker)
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="text-gray-400 block text-[9.5px] uppercase">Best Maker Price</span>
                                  <span className="text-amber-300 font-bold">{activePeg.current_maker_price || 'Active'}</span>
                                </div>
                                <div className="text-left col-span-2 pt-1 border-t border-white/5 flex justify-between text-[10px]">
                                  <span className="text-gray-400">Target Size / Filled:</span>
                                  <span className="text-gray-200 font-semibold">{activePeg.filled_amount || 0} / {activePeg.amount}</span>
                                </div>
                                {activePeg.tracked_wall?.price && (
                                  <div className="text-left col-span-2 pt-1 border-t border-white/5 flex justify-between text-[10px]">
                                    <span className="text-amber-300/90">🧱 Shadowing Whale Wall:</span>
                                    <span className="text-amber-200 font-bold">
                                      ${formatDisplayPrice(activePeg.tracked_wall.price)} ({Number(activePeg.tracked_wall.size || 0).toLocaleString()})
                                    </span>
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                disabled={isStoppingPeg}
                                onClick={() => handleStopSmartPeg(activePeg)}
                                className="w-full py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-black text-[12px] uppercase tracking-wider shadow-[0_0_12px_rgba(239,68,68,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                <Square className="w-3 h-3 fill-white" />
                                {isStoppingPeg ? 'Stopping Peg...' : 'Stop Smart Peg Entry'}
                              </button>
                            </div>
                          )}

                          {activeChase && (
                            <div className="p-2.5 rounded-xl bg-gradient-to-br from-red-950/90 via-amber-950/70 to-black border border-red-500/50 shadow-[0_0_16px_rgba(239,68,68,0.2)] flex flex-col gap-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                                  </span>
                                  <span className="text-[12px] font-black tracking-wide text-red-200 uppercase flex items-center gap-1">
                                    <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                                    {activeChase.chase_mode === 'dynamic_bbo' ? 'Dynamic BBO Peg Chasing' : 'Smart Chase SL Chasing'}
                                  </span>
                                </div>
                                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                                  Attempt {activeChase.current_attempt || 1}/{activeChase.max_attempts ? activeChase.max_attempts : '∞'}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-black/60 p-2 rounded-lg border border-white/5 font-mono">
                                <div className="text-left">
                                  <span className="text-gray-400 block text-[9.5px] uppercase">SL Trigger</span>
                                  <span className="text-white font-bold">
                                    {activeChase.trigger_price || '—'}
                                    {activeChase.trigger_source && (
                                      <span className="text-[9.5px] text-cyan-300 font-normal ml-1">
                                        ({activeChase.trigger_source === 'bid_ask' ? '⚡ Bid/Ask' : '📊 Last'})
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="text-gray-400 block text-[9.5px] uppercase">Maker Price</span>
                                  <span className="text-amber-300 font-bold">{activeChase.current_maker_price || 'Active'}</span>
                                </div>
                                <div className="text-left col-span-2 pt-1 border-t border-white/5 flex justify-between text-[10px]">
                                  <span className="text-gray-400">Position Remaining:</span>
                                  <span className="text-gray-200 font-semibold">{activeChase.amount} ({activeChase.side?.toUpperCase()})</span>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={isStoppingChase}
                                onClick={() => handleStopSmartChase(activeChase)}
                                className="w-full py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-black text-[12px] uppercase tracking-wider shadow-[0_0_12px_rgba(239,68,68,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                <Square className="w-3 h-3 fill-white" />
                                {isStoppingChase ? 'Stopping Chase...' : 'Stop Smart Chase SL'}
                              </button>
                            </div>
                          )}

                          {activeSoftwareSls.length > 0 && (
                            <div className="flex flex-col gap-1.5">
                              {activeSoftwareSls.map((activeSoftwareSl, idx) => {
                                const isChase = activeSoftwareSl.type === 'smart_chase';
                                const isTrailChase = activeSoftwareSl.type === 'trailing_chase';
                                const baseLabel = isTrailChase
                                  ? '⚡ Trailing Chase Armed'
                                  : (isChase ? '⚡ Smart Chase Armed' : (activeSoftwareSl.type === 'trailing' ? '⚡ Trailing SL Armed' : '🛡️ Stop-Loss Armed'));
                                const titleLabel = activeSoftwareSls.length > 1 ? `${baseLabel} #${idx + 1}` : baseLabel;

                                return (
                                  <div key={activeSoftwareSl.id || idx} className="p-2.5 rounded-xl bg-blue-950/60 border border-cyan-500/40 shadow-sm flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <ShieldAlert className="w-4 h-4 text-cyan-400 shrink-0" />
                                      <div className="flex flex-col text-left">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="text-[11.5px] font-bold text-cyan-300 uppercase leading-tight">{titleLabel}</span>
                                          {activeSoftwareSl.peg_strategy === 'wall_aware' && (
                                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                              🧱 Wall-Aware
                                            </span>
                                          )}
                                          {activeSoftwareSl.peg_strategy === 'inside_spread' && (
                                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30">
                                              🎯 Inside-Spread
                                            </span>
                                          )}
                                          {activeSoftwareSl.auto_breakeven_enabled && (
                                            <span className={`text-[9px] font-mono px-1 py-0.2 rounded font-bold border ${activeSoftwareSl.breakeven_activated ? 'bg-emerald-500/30 text-emerald-300 border-emerald-500/40' : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'}`}>
                                              {activeSoftwareSl.breakeven_activated ? '🛡️ BE Active' : '🛡️ Auto-BE'}
                                            </span>
                                          )}
                                          {activeSoftwareSl.anti_wick_mode && activeSoftwareSl.anti_wick_mode !== 'instant' && (
                                            <span className={`text-[9px] font-mono px-1 py-0.2 rounded font-bold border ${activeSoftwareSl.anti_wick_state === 'holding_dwell' || activeSoftwareSl.anti_wick_state === 'holding_candle'
                                                ? 'bg-amber-500/30 text-amber-200 border-amber-400/60 animate-pulse'
                                                : 'bg-indigo-500/20 text-indigo-300 border-indigo-400/35'
                                              }`}>
                                              {activeSoftwareSl.anti_wick_state === 'holding_dwell' || activeSoftwareSl.anti_wick_state === 'holding_candle'
                                                ? `🕯️ Hold ${Number(activeSoftwareSl.anti_wick_remaining_sec || 0).toFixed(1)}s`
                                                : activeSoftwareSl.anti_wick_mode === 'dwell'
                                                  ? `⏱️ ${activeSoftwareSl.anti_wick_dwell_seconds || 3}s Guard`
                                                  : `🕯️ ${activeSoftwareSl.anti_wick_timeframe || '1m'} Close`}
                                            </span>
                                          )}
                                        </div>
                                        <span className="text-[11px] text-gray-300 font-mono">
                                          SL @ {activeSoftwareSl.trigger_price || activeSoftwareSl.price} ({activeSoftwareSl.amount})
                                          {activeSoftwareSl.trigger_source === 'bid_ask' ? ' • ⚡ Bid/Ask' : ' • 📊 Last'}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={isStoppingChase}
                                      onClick={() => handleStopSmartChase(activeSoftwareSl)}
                                      className="py-1 px-2 rounded-md bg-white/5 hover:bg-red-950/80 hover:text-red-300 hover:border-red-500/50 border border-white/10 text-gray-300 text-[10.5px] font-bold tracking-wider transition-all cursor-pointer disabled:opacity-50 shrink-0"
                                    >
                                      {isStoppingChase ? 'Cancelling...' : 'Cancel SL'}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {hasActiveFuturesPos && positionData && (
                            <div className="p-2.5 rounded-xl bg-gradient-to-r from-[#170a14] via-[#0e101d] to-[#0a1518] border border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.15)] flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${positionData.side.toLowerCase() === 'long' ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)]'} animate-pulse`} />
                                <div className="flex flex-col text-left min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[11px] font-extrabold text-white uppercase tracking-tight">Active Position:</span>
                                    <span className={`text-[10px] font-mono font-black px-1.5 py-0.2 rounded border ${positionData.side.toLowerCase() === 'long' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-rose-500/20 text-rose-300 border-rose-500/40'}`}>
                                      {positionData.side.toUpperCase()}
                                    </span>
                                    <span className="text-[11px] font-mono font-bold text-gray-200">
                                      {isInverseFutures && positionData.contracts ? `${positionData.contracts} Cont (~${positionData.amount.toFixed(2)} ${baseCurrency})` : `${positionData.amount} ${baseCurrency}`}
                                    </span>
                                    {Number(positionData.liquidation_price || 0) > 0 && (
                                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40">
                                        Liq: ${formatDisplayPrice(Number(positionData.liquidation_price))}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[9.5px] text-gray-400 font-mono">
                                    Instant Market Exit / Flatten
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={isClosingPosition}
                                onClick={handleClosePosition}
                                className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-mono text-[11px] font-black uppercase tracking-wider shadow-[0_0_12px_rgba(244,63,94,0.35)] transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50 active:scale-95 shrink-0"
                                title="Close active position immediately at Market price"
                              >
                                {isClosingPosition ? (
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Zap className="w-3 h-3 fill-current" />
                                )}
                                <span>{isClosingPosition ? 'Closing...' : 'Close Pos'}</span>
                              </button>
                            </div>
                          )}

                          {openLimitOrders && openLimitOrders.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-[#04070e]/90 border border-cyan-500/25 shadow-sm flex flex-col gap-2">
                              <div className="flex items-center justify-between pb-1 border-b border-white/10">
                                <div className="flex items-center gap-1.5">
                                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                                  <span className="text-[11.5px] font-bold text-cyan-200 uppercase tracking-wide font-mono">
                                    Open Orders ({openLimitOrders.length})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={isCancellingAll}
                                  onClick={handleCancelAllOrders}
                                  className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[10.5px] font-mono font-bold tracking-wider transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Cancel all open orders on this symbol"
                                >
                                  {isCancellingAll ? <RefreshCw className="w-2.5 h-2.5 animate-spin" /> : <Trash2 className="w-2.5 h-2.5" />}
                                  <span>{isCancellingAll ? 'Cancelling...' : 'Cancel All'}</span>
                                </button>
                              </div>

                              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-white/10">
                                {openLimitOrders.map((ord: any) => {
                                  const isBuy = String(ord.side).toLowerCase() === 'buy';
                                  const mode = ord.mode || 'LIMIT';
                                  const isCancelling = cancellingOrderId === String(ord.id);
                                  return (
                                    <div
                                      key={ord.id}
                                      className="p-1.5 rounded-lg bg-black/50 border border-white/10 flex items-center justify-between text-[11px] font-mono"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase ${isBuy
                                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                            }`}
                                        >
                                          {isBuy ? 'BUY' : 'SELL'}
                                        </span>
                                        <span className="text-[9px] text-cyan-300/80 uppercase font-bold">[{mode}]</span>
                                        {ord.isIceberg && ord.icebergQty && (
                                          <span className="text-[8.5px] px-1 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                            🧊{ord.icebergQty}
                                          </span>
                                        )}
                                        <span className="text-gray-200 truncate">
                                          {Number(ord.amount || ord.remaining || 0).toFixed(2)} @{' '}
                                          <strong className="text-white">${formatDisplayPrice(ord.price)}</strong>
                                        </span>
                                      </div>

                                      <button
                                        type="button"
                                        disabled={isCancelling}
                                        onClick={() => handleCancelOrder(String(ord.id))}
                                        className="p-1 rounded hover:bg-rose-500/20 text-gray-400 hover:text-rose-300 border border-transparent hover:border-rose-500/30 transition-all cursor-pointer disabled:opacity-50 shrink-0 ml-1"
                                        title={`Cancel Order #${ord.id}`}
                                      >
                                        {isCancelling ? (
                                          <RefreshCw className="w-3 h-3 animate-spin text-rose-400" />
                                        ) : (
                                          <X className="w-3 h-3" />
                                        )}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {ordersBadgeCount === 0 && (
                            <div className="px-3 py-2 rounded-xl bg-[#04070e]/75 border border-cyan-500/15 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono text-gray-400">
                                No active orders, Smart Pegs, or positions on <strong className="text-gray-200">{activeSymbol}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => fetchBalance(false, true)}
                                className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[10px] font-mono font-bold uppercase cursor-pointer shrink-0"
                              >
                                Sync Exchange
                              </button>
                            </div>
                          )}
                        </div>
  );
};
