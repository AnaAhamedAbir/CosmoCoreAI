import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw, Zap } from 'lucide-react';
import { HudLiveAiMicroGauge } from '../HudQuantControls';
import type { ManualTradeController } from './useManualTradeModal';

const MotionDiv = motion.div as any;

export const ManualTradeAiShieldTab: React.FC<{ ctx: ManualTradeController }> = ({ ctx }) => {
  const {
    fetchMlModels,
    getModelOptimalThresholds,
    hasManualMlOverrideRef,
    isLoadingMlModels,
    mlFilterConfig,
    mlLivePreview,
    mlModels,
    pinnedModelId,
    setMlFilterConfig,
    tradeSide,
  } = ctx;
  return (
                        <div className="space-y-2.5 animate-fadeIn">
                          {/* L2 / Training Studio Machine Learning Filter Panel */}
                          <div className={`space-y-2.5 p-3 rounded-lg border transition-all ${mlFilterConfig.enabled ? 'bg-blue-500/10 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.12)]' : 'bg-[#04070e]/85 border-blue-500/25'}`}>
                            <div
                              className="flex justify-between items-center cursor-pointer group"
                              onClick={() => {
                                hasManualMlOverrideRef.current = true;
                                setMlFilterConfig(prev => ({
                                  ...prev,
                                  enabled: !prev.enabled,
                                  modelId: !prev.enabled && !prev.modelId && mlModels.length > 0 ? mlModels[0].id : prev.modelId
                                }));
                              }}
                            >
                              <div className="flex items-center gap-2.5">
                                <div className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${mlFilterConfig.enabled ? 'bg-blue-500/25 text-blue-300 border border-blue-400/50' : 'bg-white/5 text-blue-400/70'}`}>
                                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
                                  </svg>
                                </div>
                                <div className="flex flex-col">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[13px] font-bold text-gray-200 group-hover:text-white transition-colors">
                                      L2 Machine Learning Filter
                                    </span>
                                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-bold uppercase ${mlFilterConfig.enabled ? 'bg-blue-500/30 text-blue-200 border border-blue-400/40' : 'bg-white/5 text-gray-400'}`}>
                                      {mlFilterConfig.enabled ? 'ACTIVE' : 'OFF'}
                                    </span>
                                    {pinnedModelId && mlFilterConfig.modelId === pinnedModelId && (
                                      <span className="text-[9.5px] px-1.5 py-0.2 rounded font-mono font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/35">
                                        PINNED
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-gray-400">
                                    🤖 Filter {tradeSide.toUpperCase()} entry using Training Studio / ML Registry model
                                  </span>
                                </div>
                              </div>
                              <div className={`relative w-8 h-4 rounded-full transition-colors ${mlFilterConfig.enabled ? 'bg-blue-500' : 'bg-gray-600'}`}>
                                <MotionDiv
                                  className="absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full"
                                  animate={{ x: mlFilterConfig.enabled ? 16 : 0 }}
                                  transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                />
                              </div>
                            </div>

                            {/* Always-Visible ML Registry Model Selector Dropdown */}
                            <div className="bg-black/45 p-2 rounded-lg border border-blue-500/25 space-y-1.5">
                              <div className="flex items-center justify-between">
                                <label className="text-[11px] font-bold text-blue-400 uppercase tracking-wider">
                                  Select Trained Model (ML Registry)
                                </label>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    fetchMlModels();
                                  }}
                                  className="p-1 rounded bg-white/5 hover:bg-blue-500/20 text-gray-400 hover:text-blue-300 transition-colors cursor-pointer flex items-center gap-1 text-[10px]"
                                  title="Refresh Models from ML Registry"
                                >
                                  <RefreshCw className={`w-3 h-3 ${isLoadingMlModels ? 'animate-spin text-blue-400' : ''}`} />
                                  <span>Refresh</span>
                                </button>
                              </div>

                              {mlModels.length === 0 ? (
                                <p className="text-[11px] text-amber-400/90 italic py-1">
                                  No models found in ML Registry. Train & save a model in Training Studio first.
                                </p>
                              ) : (
                                <select
                                  className="w-full bg-black border border-blue-500/30 rounded-lg py-1.5 px-2.5 text-white outline-none focus:border-blue-400 text-[13px] font-bold cursor-pointer"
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
                                  <option value="">-- Select a Model from ML Registry --</option>
                                  {mlModels.map(m => (
                                    <option key={m.id} value={m.id}>
                                      {m.name} ({m.modelType}) - v{m.versions?.find(v => v.id === m.activeVersionId)?.version || '1.0'}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>

                            {mlFilterConfig.enabled && mlLivePreview && (
                              <HudLiveAiMicroGauge
                                preview={mlLivePreview}
                                tradeSide={tradeSide}
                                bullishThreshold={mlFilterConfig.bullishThreshold}
                                bearishThreshold={mlFilterConfig.bearishThreshold}
                                compact={false}
                              />
                            )}

                            <AnimatePresence>
                              {mlFilterConfig.enabled && (
                                <MotionDiv
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  className="space-y-2.5 overflow-hidden pt-1 border-t border-white/5"
                                >
                                  {/* Execution Mode Selector (Signal Only vs Dynamic Setup, matching WallHunterModal) */}
                                  <div className="bg-black/40 p-2 rounded-lg border border-white/5 space-y-1.5">
                                    <label className="text-[11px] font-bold text-blue-400 uppercase tracking-wider block">
                                      Execution Mode
                                    </label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setMlFilterConfig(prev => ({ ...prev, executionMode: 'basic' }))}
                                        className={`py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all border cursor-pointer ${mlFilterConfig.executionMode === 'basic'
                                          ? 'bg-blue-600/25 border-blue-500 text-blue-300 shadow-[0_0_10px_rgba(59,130,246,0.2)]'
                                          : 'bg-black/40 border-white/10 text-gray-400 hover:bg-white/5'
                                          }`}
                                      >
                                        Signal Only (Filter Entry)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setMlFilterConfig(prev => ({ ...prev, executionMode: 'advanced' }))}
                                        className={`py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all border cursor-pointer ${mlFilterConfig.executionMode === 'advanced'
                                          ? 'bg-purple-600/25 border-purple-500 text-purple-300 shadow-[0_0_10px_rgba(168,85,247,0.2)]'
                                          : 'bg-black/40 border-white/10 text-gray-400 hover:bg-white/5'
                                          }`}
                                      >
                                        Dynamic Setup (AI TP/SL)
                                      </button>
                                    </div>
                                  </div>

                                  {/* Smart Auto-Align to Model Toggle */}
                                  {(() => {
                                    const opt = getModelOptimalThresholds(mlFilterConfig.modelId);
                                    return (
                                      <div className="flex items-center justify-between p-2 rounded-lg bg-black/45 border border-blue-500/25">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <Zap className={`w-3.5 h-3.5 shrink-0 ${mlFilterConfig.autoThreshold ? 'text-amber-400 fill-amber-400' : 'text-gray-500'}`} />
                                          <div className="flex flex-col min-w-0">
                                            <div className="flex items-center gap-1.5">
                                              <span className="text-[11px] font-bold text-gray-200">
                                                Smart Auto-Align to Model
                                              </span>
                                              <span className={`text-[9.5px] px-1.5 py-0.2 rounded font-mono font-bold uppercase border ${mlFilterConfig.autoThreshold ? 'bg-amber-500/20 text-amber-300 border-amber-500/35 shadow-[0_0_8px_rgba(245,158,11,0.2)]' : 'bg-white/5 text-gray-400 border-white/5'}`}>
                                                {mlFilterConfig.autoThreshold ? 'AUTO ON' : 'MANUAL'}
                                              </span>
                                            </div>
                                            <span className="text-[10px] text-gray-400 font-mono truncate">
                                              {opt.note}
                                            </span>
                                          </div>
                                        </div>
                                        <div
                                          className={`relative w-7 h-3.5 rounded-full transition-colors cursor-pointer shrink-0 ${mlFilterConfig.autoThreshold ? 'bg-amber-500' : 'bg-gray-700'}`}
                                          onClick={() => {
                                            const newAuto = !mlFilterConfig.autoThreshold;
                                            setMlFilterConfig(prev => ({
                                              ...prev,
                                              autoThreshold: newAuto,
                                              bullishThreshold: newAuto ? opt.bullish : prev.bullishThreshold,
                                              bearishThreshold: newAuto ? opt.bearish : prev.bearishThreshold
                                            }));
                                          }}
                                          title={mlFilterConfig.autoThreshold ? "Click to set custom manual thresholds" : "Click to auto-tune thresholds to model"}
                                        >
                                          <MotionDiv
                                            className="absolute top-0.5 left-0.5 w-2.5 h-2.5 bg-white rounded-full"
                                            animate={{ x: mlFilterConfig.autoThreshold ? 14 : 0 }}
                                            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                          />
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Bullish Threshold (Active for BUY orders) */}
                                  <div className={`p-2.5 rounded-lg border transition-colors ${tradeSide === 'Buy' ? 'bg-emerald-950/25 border-emerald-500/35' : 'bg-black/30 border-white/5 opacity-85'}`}>
                                    <div className="flex justify-between items-center mb-1">
                                      <label className="text-[11px] font-bold text-gray-300 uppercase flex items-center gap-1.5">
                                        <span className={`w-1.5 h-1.5 rounded-full ${tradeSide === 'Buy' ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'}`}></span>
                                        <span>BUY Filter: Bullish Threshold</span>
                                      </label>
                                      <span className="text-[13px] font-mono font-bold text-emerald-400">
                                        {(mlFilterConfig.bullishThreshold * 100).toFixed(0)}%
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min="0.1"
                                      max="0.9"
                                      step="0.01"
                                      value={mlFilterConfig.bullishThreshold}
                                      onChange={(e) => setMlFilterConfig(prev => ({ ...prev, autoThreshold: false, bullishThreshold: parseFloat(e.target.value) }))}
                                      className="w-full accent-emerald-500 h-1.5 bg-black/50 rounded-lg cursor-pointer"
                                    />
                                    <p className="text-[10px] text-gray-400 mt-1 leading-tight">
                                      For <span className="text-emerald-400 font-semibold">BUY</span> orders: AI must predict ≥{(mlFilterConfig.bullishThreshold * 100).toFixed(0)}% Bullish probability to permit entry, otherwise it denies the trade.
                                    </p>
                                  </div>

                                  {/* Bearish Threshold (Active for SELL orders — Spot Hold Currency Sell High & Futures Short) */}
                                  <div className={`p-2.5 rounded-lg border transition-colors ${tradeSide === 'Sell' ? 'bg-rose-950/25 border-rose-500/35' : 'bg-black/30 border-white/5 opacity-85'}`}>
                                    <div className="flex justify-between items-center mb-1">
                                      <label className="text-[11px] font-bold text-gray-300 uppercase flex items-center gap-1.5">
                                        <span className={`w-1.5 h-1.5 rounded-full ${tradeSide === 'Sell' ? 'bg-rose-400 animate-pulse' : 'bg-gray-500'}`}></span>
                                        <span>SELL Filter: Bearish Threshold</span>
                                      </label>
                                      <span className="text-[13px] font-mono font-bold text-rose-400">
                                        {(mlFilterConfig.bearishThreshold * 100).toFixed(0)}%
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min="0.1"
                                      max="0.9"
                                      step="0.01"
                                      value={mlFilterConfig.bearishThreshold}
                                      onChange={(e) => setMlFilterConfig(prev => ({ ...prev, autoThreshold: false, bearishThreshold: parseFloat(e.target.value) }))}
                                      className="w-full accent-rose-500 h-1.5 bg-black/50 rounded-lg cursor-pointer"
                                    />
                                    <p className="text-[10px] text-gray-400 mt-1 leading-tight">
                                      For <span className="text-rose-400 font-semibold">SELL</span> orders (Spot Hold Sell High → Low TP Buy Back, or Short): AI must predict ≥{(mlFilterConfig.bearishThreshold * 100).toFixed(0)}% Bearish probability to permit selling.
                                    </p>
                                  </div>
                                </MotionDiv>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
  );
};
