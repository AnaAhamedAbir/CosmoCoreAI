import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Layers, AlertTriangle, Magnet } from 'lucide-react';
import { RiskSizingSubBar } from '../RiskSizeAndPnlControls';
import { HudLiveAiMicroGauge } from '../HudQuantControls';
import { FullModalLimitWallPanel, SmartPegWallStrategyPanel } from '../LiquidityWallMagnetControls';
import { QuickTpSlInlineStrip } from '../ManualTradeTerminalPanels';
import type { ManualTradeController } from './useManualTradeModal';

const MotionDiv = motion.div as any;

export const ManualTradeTradeTab: React.FC<{ ctx: ManualTradeController }> = ({ ctx }) => {
  const {
    balanceData,
    baseCurrency,
    calculateSize,
    contractSize,
    currentBaseAmount,
    currentPrice,
    effectiveCurrentPrice,
    effectiveIcebergQty,
    effectiveOrderPrice,
    fetchNearestWalls,
    formatDisplayPrice,
    getModelOptimalThresholds,
    handlePercentSliderChange,
    handleSideChange,
    handleSnapLimitToWall,
    handleSnapTpToWall,
    hasManualMlOverrideRef,
    icebergCustomQty,
    icebergMode,
    icebergPercent,
    isAutoLimit,
    isFetchingWalls,
    isFutures,
    isIceberg,
    isInverseFutures,
    isNativeExchangeSlLockedToFixed,
    leverage,
    limitPostOnly,
    limitPrice,
    marginMode,
    mlFilterConfig,
    mlLivePreview,
    mlModels,
    orderType,
    positionData,
    quoteCurrency,
    reduceOnly,
    riskAmountInput,
    riskSizing,
    selectedPercent,
    setActiveTerminalTab,
    setIcebergCustomQty,
    setIcebergMode,
    setIcebergPercent,
    setIsAutoLimit,
    setIsIceberg,
    setLeverage,
    setLimitPostOnly,
    setLimitPrice,
    setMarginMode,
    setMlFilterConfig,
    setOrderType,
    setReduceOnly,
    setRiskAmountInput,
    setSelectedPercent,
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
    setUseNativeTpSl,
    setWallMagnetEnabled,
    setWallMagnetPanelEnabled,
    size,
    sizeMode,
    sizingMode,
    slConfig,
    sliderPercentValue,
    smartPegAntiSpoof,
    smartPegFrontRunTicks,
    smartPegMaxDev,
    smartPegStrategy,
    smartPegWallMultiplier,
    tpConfig,
    tradeSide,
    wallMagnetEnabled,
    wallMagnetPanelEnabled,
    wallTargets,
  } = ctx;
  return (
                        <div className="space-y-2.5 animate-fadeIn">

                          {/* Direction & Execution Mode Segmented Switches */}
                          <div className="grid grid-cols-12 gap-1.5">
                            <div className="col-span-6 flex p-0.5 rounded-lg bg-[#0a101d] border border-white/10 gap-1">
                              <button
                                type="button"
                                onClick={() => handleSideChange('Buy')}
                                className={`flex-1 py-1.5 text-[12px] font-black rounded-md transition-all uppercase tracking-wider cursor-pointer ${tradeSide === 'Buy'
                                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/60 shadow-[0_0_12px_rgba(16,185,129,0.28)]'
                                  : 'text-gray-500 hover:text-white border border-transparent'
                                  }`}
                              >
                                {isFutures ? 'Long' : 'Buy'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSideChange('Sell')}
                                className={`flex-1 py-1.5 text-[12px] font-black rounded-md transition-all uppercase tracking-wider cursor-pointer ${tradeSide === 'Sell'
                                  ? 'bg-rose-500/25 text-rose-300 border border-rose-400/60 shadow-[0_0_12px_rgba(244,63,94,0.28)]'
                                  : 'text-gray-500 hover:text-white border border-transparent'
                                  }`}
                              >
                                {isFutures ? 'Short' : 'Sell'}
                              </button>
                            </div>

                            <div className="col-span-6 flex p-0.5 rounded-lg bg-[#0a101d] border border-white/10 gap-1">
                              {(['Market', 'Limit', 'SmartPeg'] as const).map((type) => (
                                <button
                                  key={type}
                                  type="button"
                                  onClick={() => setOrderType(type)}
                                  className={`flex-1 py-1.5 text-[10.5px] font-black rounded-md transition-all flex items-center justify-center gap-0.5 cursor-pointer ${orderType === type
                                    ? type === 'SmartPeg'
                                      ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.35)]'
                                      : 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                                    : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                                    }`}
                                >
                                  {type === 'SmartPeg' ? (
                                    <>
                                      <Zap className="w-3 h-3 fill-current" />
                                      <span>PEG</span>
                                    </>
                                  ) : (
                                    <span className="uppercase tracking-wide">{type === 'Market' ? 'MKT' : 'LMT'}</span>
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Smart Peg Entry Panel */}
                          <AnimatePresence>
                            {orderType === 'SmartPeg' && (
                              <MotionDiv
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="p-2.5 rounded-xl bg-gradient-to-r from-amber-950/40 via-red-950/20 to-[#04070e] border border-amber-500/35 text-[11px] space-y-2 overflow-hidden shadow-[0_0_15px_rgba(245,158,11,0.15)]"
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5 font-bold text-amber-300">
                                    <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                                    <span>⚡ Dynamic Maker Peg Entry</span>
                                  </div>
                                  <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-bold">
                                    Post-Only 0% Fee
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  <div className="flex justify-between items-center text-[10px] text-gray-400">
                                    <span>Max Chase Drift Guard</span>
                                    <span className="text-amber-400 font-bold font-mono">
                                      {smartPegMaxDev === 0 ? 'Unlimited (∞)' : `${smartPegMaxDev}%`}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min="0"
                                    max="5.0"
                                    step="0.1"
                                    value={smartPegMaxDev}
                                    onChange={(e) => setSmartPegMaxDev(parseFloat(e.target.value))}
                                    className="w-full accent-amber-500 h-1 bg-black/50 rounded appearance-none cursor-pointer"
                                  />
                                </div>
                                <SmartPegWallStrategyPanel
                                  pegStrategy={smartPegStrategy}
                                  setPegStrategy={setSmartPegStrategy}
                                  wallMultiplier={smartPegWallMultiplier}
                                  setWallMultiplier={setSmartPegWallMultiplier}
                                  frontRunTicks={smartPegFrontRunTicks}
                                  setFrontRunTicks={setSmartPegFrontRunTicks}
                                  antiSpoofGuard={smartPegAntiSpoof}
                                  setAntiSpoofGuard={setSmartPegAntiSpoof}
                                  wallTargets={wallTargets}
                                  tradeSide={tradeSide}
                                  formatDisplayPrice={formatDisplayPrice}
                                />
                              </MotionDiv>
                            )}
                          </AnimatePresence>

                          {/* Limit Price & Liquidity-Wall Magnet Card */}
                          <AnimatePresence>
                            {orderType === 'Limit' && (
                              <MotionDiv
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden space-y-2"
                              >
                                <div className="bg-[#04070e]/90 p-2 rounded-xl border border-cyan-500/20 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextAuto = !isAutoLimit;
                                        setIsAutoLimit(nextAuto);
                                        if (nextAuto && !isFutures) {
                                          setUseNativeTpSl(false);
                                        } else if (!nextAuto && (!limitPrice || Number(limitPrice) <= 0) && effectiveCurrentPrice > 0) {
                                          setLimitPrice(effectiveCurrentPrice.toString());
                                        }
                                      }}
                                      className="flex items-center gap-2 cursor-pointer text-left flex-1 min-w-0"
                                    >
                                      <div className={`relative w-7 h-3.5 rounded-full transition-colors shrink-0 ${isAutoLimit ? 'bg-cyan-500' : 'bg-gray-600'}`}>
                                        <MotionDiv
                                          className="absolute top-0.5 left-0.5 w-2.5 h-2.5 bg-white rounded-full"
                                          animate={{ x: isAutoLimit ? 14 : 0 }}
                                          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                        />
                                      </div>
                                      <div className="min-w-0">
                                        <span className="text-[11px] font-bold text-cyan-300 block leading-tight">
                                          Auto Best Limit (BBO Maker)
                                        </span>
                                        <span className="text-[9.5px] text-gray-400 block truncate">
                                          {isAutoLimit && !isFutures
                                            ? '0% Maker Fee (Turn OFF for Native OTO/OTOCO)'
                                            : 'Manual custom price / Wall-Magnet Limit'}
                                        </span>
                                      </div>
                                    </button>

                                    {!isAutoLimit && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        {(() => {
                                          const spotIcebergBlocksGtx = !isFutures && isIceberg && effectiveIcebergQty > 0;
                                          const effectivePostOnly = limitPostOnly && !spotIcebergBlocksGtx;
                                          return (
                                            <button
                                              type="button"
                                              disabled={spotIcebergBlocksGtx}
                                              onClick={() => {
                                                if (spotIcebergBlocksGtx) return;
                                                const next = !limitPostOnly;
                                                setLimitPostOnly(next);
                                                try {
                                                  localStorage.setItem('cosmo_manual_limit_post_only_v1', String(next));
                                                } catch { }
                                              }}
                                              className={`px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-black transition-colors ${
                                                spotIcebergBlocksGtx
                                                  ? 'bg-white/[0.03] border-white/10 text-gray-500 cursor-not-allowed'
                                                  : effectivePostOnly
                                                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 cursor-pointer'
                                                    : 'bg-white/[0.04] hover:bg-white/10 border-white/15 text-gray-400 hover:text-white cursor-pointer'
                                              }`}
                                              title={
                                                spotIcebergBlocksGtx
                                                  ? 'Binance Spot Iceberg requires LIMIT GTC (turn OFF Iceberg to use Post-Only LIMIT_MAKER).'
                                                  : effectivePostOnly
                                                    ? 'Post-Only (GTX) ON: Guarantees Maker fee (0ms overhead). Prevents accidental Taker cross.'
                                                    : 'Post-Only OFF: Standard GTC Limit (may cross book as Taker if price flashes).'
                                              }
                                            >
                                              {spotIcebergBlocksGtx
                                                ? 'GTC (Iceberg)'
                                                : effectivePostOnly
                                                  ? '🛡️ GTX Maker'
                                                  : 'GTC'}
                                            </button>
                                          );
                                        })()}
                                        {effectiveCurrentPrice > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => setLimitPrice(effectiveCurrentPrice.toString())}
                                            className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/35 text-cyan-300 font-mono text-[10px] font-bold cursor-pointer shrink-0"
                                            title="Snap Limit Price to current live price"
                                          >
                                            Live ${formatDisplayPrice(effectiveCurrentPrice)}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {!isAutoLimit && (
                                    <div className="relative">
                                      <input
                                        type="number"
                                        value={limitPrice}
                                        onChange={(e) => setLimitPrice(e.target.value)}
                                        placeholder="Enter Limit Price"
                                        className="w-full bg-[#0a101d] border border-white/15 focus:border-cyan-400/60 rounded-lg py-1.5 px-2.5 pl-6 text-white font-mono font-bold text-[13px] focus:outline-none transition-colors"
                                      />
                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-cyan-400/80 font-mono text-[12.5px]">$</span>
                                    </div>
                                  )}
                                </div>

                                <FullModalLimitWallPanel
                                  panelEnabled={wallMagnetPanelEnabled}
                                  onTogglePanelEnabled={() => {
                                    setWallMagnetPanelEnabled((prev) => {
                                      const next = !prev;
                                      if (!next) {
                                        setWallMagnetEnabled(false);
                                      }
                                      try {
                                        localStorage.setItem('cosmo_manual_wall_panel_enabled_v1', String(next));
                                      } catch { }
                                      return next;
                                    });
                                  }}
                                  wallTargets={wallTargets}
                                  frontRunTicks={smartPegFrontRunTicks}
                                  setFrontRunTicks={setSmartPegFrontRunTicks}
                                  wallMagnetEnabled={wallMagnetEnabled}
                                  setWallMagnetEnabled={setWallMagnetEnabled}
                                  isFetchingWalls={isFetchingWalls}
                                  currentPrice={effectiveCurrentPrice}
                                  formatDisplayPrice={formatDisplayPrice}
                                  onSnapLimitToWall={handleSnapLimitToWall}
                                  onRefreshWalls={fetchNearestWalls}
                                />
                              </MotionDiv>
                            )}
                          </AnimatePresence>

                          {/* Unified Order Size & 0-100% Interactive Slider Card */}
                          <div className="space-y-2 rounded-xl bg-[#04070e]/90 border border-cyan-500/20 p-2.5 shadow-[inset_0_1px_6px_rgba(0,0,0,0.65)]">
                            <div className="flex justify-between items-center gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <label className="text-[10.5px] font-mono uppercase tracking-wider text-gray-400 font-bold">
                                  Size
                                </label>
                                <div className="flex items-center gap-0.5 bg-[#0a101d] rounded p-0.5 border border-white/10">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSizingMode('standard');
                                      setSizeMode('base');
                                      if (!selectedPercent) setSize('');
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition-all cursor-pointer ${sizingMode === 'standard' && sizeMode === 'base'
                                      ? 'bg-cyan-500 text-slate-950 shadow'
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
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition-all cursor-pointer ${sizingMode === 'standard' && sizeMode === 'quote'
                                      ? 'bg-amber-400 text-slate-950 shadow'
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
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition-all cursor-pointer ${sizingMode === 'risk_usd'
                                      ? 'bg-emerald-400 text-slate-950 shadow'
                                      : 'text-gray-400 hover:text-emerald-300'
                                      }`}
                                    title="Auto-compute Position Size from max USD ($) risk to SL"
                                  >
                                    RISK $
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSizingMode('risk_pct');
                                      setSelectedPercent(null);
                                      if (!riskAmountInput || Number(riskAmountInput) <= 0 || Number(riskAmountInput) > 25) setRiskAmountInput('1');
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition-all cursor-pointer ${sizingMode === 'risk_pct'
                                      ? 'bg-emerald-400 text-slate-950 shadow'
                                      : 'text-gray-400 hover:text-emerald-300'
                                      }`}
                                    title="Auto-compute Position Size from % wallet balance risk to SL"
                                  >
                                    RISK %
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                {sizingMode === 'standard' && size && Number(size) > 0 && effectiveOrderPrice > 0 && (
                                  <span className="text-[10.5px] font-mono text-amber-300 font-semibold">
                                    ≈ {sizeMode === 'quote'
                                      ? `${(Number(size) / effectiveOrderPrice).toLocaleString(undefined, { maximumFractionDigits: 4 })} ${baseCurrency}`
                                      : `$${(Number(size) * effectiveOrderPrice).toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 font-mono text-[10px] font-black min-w-[36px] text-center">
                                  {sliderPercentValue}%
                                </span>
                              </div>
                            </div>

                            {/* Order Amount Input */}
                            <div className="relative">
                              {sizingMode === 'standard' ? (
                                <>
                                  <input
                                    type="number"
                                    value={size}
                                    onChange={(e) => {
                                      setSize(e.target.value);
                                      setSelectedPercent(null);
                                    }}
                                    placeholder={isInverseFutures ? `Min 1 Cont ($${contractSize})` : "0.00"}
                                    className={`w-full bg-[#0a101d]/90 border border-white/10 focus:border-cyan-400/60 rounded-lg py-1.5 px-3 ${sizeMode === 'quote' ? 'pl-7' : 'pl-12'} text-white font-mono font-bold text-[13px] focus:outline-none transition-colors`}
                                  />
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11.5px] font-mono font-bold text-cyan-400/80 pointer-events-none">
                                    {sizeMode === 'quote' ? '$' : baseCurrency.slice(0, 4)}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={riskAmountInput}
                                    onChange={(e) => setRiskAmountInput(e.target.value)}
                                    placeholder={sizingMode === 'risk_usd' ? 'Max Loss in $ (e.g. 10)' : 'Max Risk % (e.g. 1)'}
                                    className="w-full bg-[#0a101d]/90 border border-emerald-500/40 focus:border-emerald-400 rounded-lg py-1.5 px-3 pl-14 text-emerald-200 font-mono font-bold text-[13px] focus:outline-none transition-colors"
                                  />
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-bold text-emerald-400 pointer-events-none">
                                    {sizingMode === 'risk_usd' ? 'RISK$' : 'RISK%'}
                                  </span>
                                </>
                              )}
                            </div>

                            {sizingMode === 'standard' && size && Number(size) > 0 && effectiveOrderPrice > 0 && isInverseFutures && (
                              <div className="flex items-center gap-1.5 px-1 font-mono">
                                <span className="text-[10.5px] bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 px-1.5 py-0.2 rounded font-mono font-semibold">
                                  {Math.max(1, Math.round(((sizeMode === 'quote' ? Number(size) : Number(size) * effectiveOrderPrice)) / contractSize))} Cont (${contractSize}/Cont)
                                </span>
                              </div>
                            )}

                            {sizingMode !== 'standard' && (
                              <RiskSizingSubBar
                                sizeMode={sizingMode}
                                riskInput={riskAmountInput}
                                onSelectRiskPreset={setRiskAmountInput}
                                riskCalc={riskSizing}
                                baseCurrency={baseCurrency}
                                quoteCurrency={quoteCurrency}
                                formatDisplayPrice={formatDisplayPrice}
                              />
                            )}

                            {/* 0% to 100% Interactive Milestone Slide Bar */}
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
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                                title={`Order Size: ${sliderPercentValue}%`}
                              />
                            </div>

                            {/* % quick-fill buttons */}
                            <div className="flex justify-between gap-1.5">
                              {['25%', '50%', '75%', '100%'].map(pct => {
                                const isSelected = sizingMode === 'standard' && selectedPercent === pct;
                                return (
                                  <button
                                    key={pct}
                                    type="button"
                                    className={`flex-1 py-1 text-[10.5px] font-mono font-extrabold rounded border transition-all cursor-pointer active:scale-95 ${isSelected
                                      ? 'bg-gradient-to-r from-cyan-500/35 to-emerald-500/30 border-cyan-400 text-cyan-200 shadow-[0_0_8px_rgba(6,182,212,0.35)]'
                                      : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 hover:border-cyan-500/40 text-gray-400 hover:text-white'
                                      }`}
                                    onClick={() => {
                                      setSizingMode('standard');
                                      setSelectedPercent(pct);
                                      if (balanceData && effectiveOrderPrice > 0) {
                                        const newSize = calculateSize(
                                          pct,
                                          balanceData,
                                          effectiveOrderPrice,
                                          sizeMode,
                                          tradeSide,
                                          isFutures,
                                          leverage,
                                          reduceOnly,
                                          positionData
                                        );
                                        if (newSize) {
                                          setSize(newSize);
                                        }
                                      }
                                    }}
                                  >
                                    {pct}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Inline Quick TP & SL Brackets Strip */}
                          <QuickTpSlInlineStrip
                            tpEnabled={tpConfig.enabled}
                            tpMode={tpConfig.mode}
                            tpValue={tpConfig.value}
                            tpOrderType={tpConfig.orderType}
                            onToggleTp={() => setTpConfig(prev => ({ ...prev, enabled: !prev.enabled }))}
                            onChangeTpValue={(val) => setTpConfig(prev => ({ ...prev, value: val }))}
                            onChangeTpMode={(m) => setTpConfig(prev => ({ ...prev, mode: m }))}
                            onToggleTpOrderType={() => setTpConfig(prev => ({ ...prev, orderType: prev.orderType === 'Limit' ? 'Market' : 'Limit' }))}
                            slEnabled={slConfig.enabled}
                            slType={slConfig.type}
                            slMode={slConfig.mode}
                            slValue={slConfig.value}
                            onToggleSl={() => setSlConfig(prev => ({ ...prev, enabled: !prev.enabled }))}
                            onChangeSlValue={(val) => setSlConfig(prev => ({ ...prev, value: val }))}
                            onChangeSlMode={(m) => setSlConfig(prev => ({ ...prev, mode: m }))}
                            tradeSide={tradeSide}
                            wallTargets={wallTargets}
                            frontRunTicks={smartPegFrontRunTicks}
                            formatDisplayPrice={formatDisplayPrice}
                            onSnapTpToWall={handleSnapTpToWall}
                            onOpenBracketsTab={() => setActiveTerminalTab('brackets')}
                            isNativeExchangeSlLockedToFixed={isNativeExchangeSlLockedToFixed}
                          />

                          {/* Compact Inline AI Shield & Model Strip */}
                          <div className={`rounded-xl border p-2 transition-all space-y-1.5 ${mlFilterConfig.enabled ? 'bg-blue-500/10 border-blue-500/45' : 'bg-[#04070e]/85 border-white/10'}`}>
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  hasManualMlOverrideRef.current = true;
                                  setMlFilterConfig(prev => ({
                                    ...prev,
                                    enabled: !prev.enabled,
                                    modelId: !prev.enabled && !prev.modelId && mlModels.length > 0 ? mlModels[0].id : prev.modelId
                                  }));
                                }}
                                className="flex items-center gap-1.5 cursor-pointer shrink-0"
                              >
                                <div className={`relative w-7 h-3.5 rounded-full transition-colors ${mlFilterConfig.enabled ? 'bg-blue-500' : 'bg-gray-600'}`}>
                                  <MotionDiv
                                    className="absolute top-0.5 left-0.5 w-2.5 h-2.5 bg-white rounded-full"
                                    animate={{ x: mlFilterConfig.enabled ? 14 : 0 }}
                                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                  />
                                </div>
                                <span className="text-[11px] font-black uppercase tracking-wide text-blue-300">
                                  🤖 AI Shield
                                </span>
                              </button>

                              <select
                                className="flex-1 min-w-0 bg-black/60 border border-blue-500/30 rounded-md py-0.5 px-2 text-white outline-none focus:border-blue-400 text-[10.5px] font-bold cursor-pointer truncate"
                                value={mlFilterConfig.modelId}
                                onChange={(e) => {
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
                              >
                                <option value="">-- Select Model --</option>
                                {mlModels.map(m => (
                                  <option key={m.id} value={m.id}>
                                    {m.name} ({m.modelType})
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => setActiveTerminalTab('ai')}
                                className="px-1.5 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/30 border border-blue-400/35 text-blue-300 text-[9.5px] font-mono font-bold cursor-pointer shrink-0"
                                title="Open Full AI Shield Thresholds & Execution Mode"
                              >
                                ⚙ Tune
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

                          {/* Binance Native Iceberg Order Panel (Spot Limit Only) */}
                          {orderType === 'Limit' && !isFutures && (
                            <div className="space-y-2.5 bg-cyan-950/20 p-2.5 rounded-lg border border-cyan-500/20 transition-all">
                              <div
                                className="flex justify-between items-center cursor-pointer select-none"
                                onClick={() => setIsIceberg(!isIceberg)}
                              >
                                <div className="flex items-center gap-2">
                                  <div className="p-1 rounded bg-cyan-500/10 text-cyan-400">
                                    <Layers className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="flex flex-col text-left">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[12.5px] font-bold text-cyan-300">Binance Native Iceberg</span>
                                      <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-mono font-bold uppercase">Spot GTC</span>
                                    </div>
                                    <span className="text-[10.5px] text-gray-400">
                                      Splits limit order into smaller visible book slices
                                    </span>
                                  </div>
                                </div>
                                <div className={`relative w-8 h-4 rounded-full transition-colors ${isIceberg ? 'bg-cyan-500' : 'bg-gray-600'}`}>
                                  <MotionDiv
                                    className="absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full"
                                    animate={{ x: isIceberg ? 16 : 0 }}
                                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                  />
                                </div>
                              </div>

                              <AnimatePresence>
                                {isIceberg && (
                                  <MotionDiv
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    className="space-y-2.5 overflow-hidden pt-2 border-t border-cyan-500/20"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <label className="text-[11px] text-gray-400 font-medium">Visible Slice Size</label>
                                      <div className="flex bg-black/40 rounded border border-white/10 p-0.5">
                                        <button
                                          type="button"
                                          onClick={() => setIcebergMode('percent')}
                                          className={`px-2 py-0.5 text-[11px] rounded transition-colors ${icebergMode === 'percent' ? 'bg-cyan-600 text-white font-bold' : 'text-gray-400 hover:text-white'}`}
                                        >
                                          % of Total
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setIcebergMode('qty');
                                            if (!icebergCustomQty || icebergCustomQty === '0') {
                                              setIcebergCustomQty('250');
                                            }
                                          }}
                                          className={`px-2 py-0.5 text-[11px] rounded transition-colors ${icebergMode === 'qty' ? 'bg-cyan-600 text-white font-bold' : 'text-gray-400 hover:text-white'}`}
                                        >
                                          {baseCurrency}
                                        </button>
                                      </div>
                                    </div>

                                    {icebergMode === 'percent' && (
                                      <div className="grid grid-cols-4 gap-1.5">
                                        {['10', '20', '25', '50'].map((pct) => (
                                          <button
                                            key={pct}
                                            type="button"
                                            onClick={() => setIcebergPercent(pct)}
                                            className={`py-1 text-[11px] font-mono rounded border transition-all ${icebergPercent === pct
                                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold shadow-[0_0_8px_rgba(6,182,212,0.3)]'
                                              : 'bg-black/30 border-white/5 text-gray-400 hover:text-white hover:bg-white/5'
                                              }`}
                                          >
                                            {pct}%
                                          </button>
                                        ))}
                                      </div>
                                    )}

                                    {icebergMode === 'qty' && (
                                      <div className="grid grid-cols-4 gap-1.5">
                                        {['100', '250', '500', '1000'].map((q) => (
                                          <button
                                            key={q}
                                            type="button"
                                            onClick={() => setIcebergCustomQty(q)}
                                            className={`py-1 text-[11px] font-mono rounded border transition-all ${icebergCustomQty === q
                                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 font-bold shadow-[0_0_8px_rgba(6,182,212,0.3)]'
                                              : 'bg-black/30 border-white/5 text-gray-400 hover:text-white hover:bg-white/5'
                                              }`}
                                          >
                                            {q} {baseCurrency}
                                          </button>
                                        ))}
                                      </div>
                                    )}

                                    <div className="relative">
                                      <input
                                        type="number"
                                        step="any"
                                        value={icebergMode === 'percent' ? icebergPercent : icebergCustomQty}
                                        onChange={(e) => {
                                          if (icebergMode === 'percent') {
                                            setIcebergPercent(e.target.value);
                                          } else {
                                            setIcebergCustomQty(e.target.value);
                                          }
                                        }}
                                        placeholder={icebergMode === 'percent' ? 'e.g. 20' : '250'}
                                        className="w-full bg-black/40 border border-cyan-500/30 rounded py-1.5 px-3 pr-14 text-white text-[13px] font-mono focus:outline-none focus:border-cyan-400 transition-colors"
                                      />
                                      <span className="absolute right-3 top-1.5 text-[11px] text-cyan-400 font-bold font-mono">
                                        {icebergMode === 'percent' ? '% SLICE' : baseCurrency}
                                      </span>
                                    </div>

                                    {(() => {
                                      if (effectiveIcebergQty <= 0 || currentBaseAmount <= 0) return null;
                                      const refPrice = effectiveOrderPrice || effectiveCurrentPrice || 0;
                                      const sliceNotional = effectiveIcebergQty * refPrice;
                                      const minRequiredSlice = refPrice > 0 ? Math.ceil(5.05 / refPrice) : 65;

                                      if (effectiveIcebergQty >= currentBaseAmount) {
                                        return (
                                          <div className="p-2 rounded bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-300 flex items-center gap-1.5 font-mono">
                                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                            <span>Slice ({effectiveIcebergQty.toFixed(2)}) must be smaller than total order ({currentBaseAmount.toFixed(2)} {baseCurrency}).</span>
                                          </div>
                                        );
                                      }

                                      if (sliceNotional < 5.0) {
                                        return (
                                          <div className="p-2 rounded bg-red-950/50 border border-red-500/50 flex flex-col gap-1.5 text-[11px] animate-fadeIn">
                                            <div className="flex items-center justify-between text-red-300 font-bold">
                                              <span className="flex items-center gap-1">
                                                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                                Slice value (${sliceNotional.toFixed(2)}) is below Binance $5.00 Min Notional!
                                              </span>
                                            </div>
                                            <div className="flex items-center justify-between text-gray-300">
                                              <span className="text-[10px]">Binance requires each slice ≥ $5.00 (~{minRequiredSlice} {baseCurrency})</span>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setIcebergMode('qty');
                                                  setIcebergCustomQty(minRequiredSlice.toString());
                                                }}
                                                className="px-2 py-0.5 rounded bg-red-600/30 hover:bg-red-600/60 text-red-200 border border-red-500/50 font-bold uppercase tracking-wider text-[10px] transition-colors cursor-pointer"
                                              >
                                                Auto-Set Min ({minRequiredSlice} {baseCurrency})
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      }

                                      return (
                                        <div className="p-2 rounded bg-cyan-950/40 border border-cyan-500/30 flex items-center justify-between text-[11px] font-mono">
                                          <span className="text-gray-300">
                                            Order Book Shows: <strong className="text-cyan-300">{effectiveIcebergQty.toFixed(4)} {baseCurrency}</strong> (~${sliceNotional.toFixed(2)})
                                          </span>
                                          <span className="text-cyan-400 font-bold">
                                            ≈ {Math.max(1, Math.ceil(currentBaseAmount / effectiveIcebergQty))} Slices Total ✓
                                          </span>
                                        </div>
                                      );
                                    })()}
                                  </MotionDiv>
                                )}
                              </AnimatePresence>
                            </div>
                          )}

                          {/* Futures Margin, Leverage & Reduce-Only Card */}
                          {isFutures && (
                            <div className="space-y-2 bg-[#04070e]/90 p-2.5 rounded-xl border border-cyan-500/20">
                              <div className="flex justify-between items-center text-[12px] text-gray-400 font-medium">
                                <div className="flex bg-black/50 rounded p-0.5 border border-white/10">
                                  <button
                                    type="button"
                                    onClick={() => setMarginMode('cross')}
                                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold transition-colors cursor-pointer ${marginMode === 'cross' ? 'bg-cyan-500 text-slate-950' : 'hover:text-white'}`}
                                  >
                                    Cross
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setMarginMode('isolated')}
                                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold transition-colors cursor-pointer ${marginMode === 'isolated' ? 'bg-cyan-500 text-slate-950' : 'hover:text-white'}`}
                                  >
                                    Isolated
                                  </button>
                                </div>
                                <span className="text-[11px] bg-amber-500/20 text-amber-300 border border-amber-400/40 px-2 py-0.5 rounded font-mono font-black tracking-wider">
                                  {leverage}x LEVERAGE
                                </span>
                              </div>

                              <input
                                type="range"
                                min="1"
                                max="125"
                                value={leverage}
                                onChange={(e) => setLeverage(Number(e.target.value))}
                                className="w-full accent-cyan-400 h-1.5 bg-black/60 rounded-lg appearance-none cursor-pointer"
                              />

                              <label className="flex items-center space-x-2 cursor-pointer group w-max">
                                <input
                                  type="checkbox"
                                  checked={reduceOnly}
                                  onChange={(e) => setReduceOnly(e.target.checked)}
                                  className="form-checkbox bg-black/40 border-white/20 text-cyan-400 rounded focus:ring-0 focus:ring-offset-0 cursor-pointer w-3.5 h-3.5"
                                />
                                <span className="text-[11.5px] text-gray-400 group-hover:text-white transition-colors font-medium">Reduce Only (Close Position)</span>
                              </label>
                            </div>
                          )}
                        </div>
  );
};
