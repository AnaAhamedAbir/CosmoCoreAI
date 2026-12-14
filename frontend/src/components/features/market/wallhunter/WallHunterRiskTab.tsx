import React from 'react';
import { Target } from 'lucide-react';
import { AdvancedRiskManager } from '../AdvancedRiskManager';
import { DualInput } from './WallHunterInputs';

export interface WallHunterRiskTabProps {
    form: any;
    setForm: React.Dispatch<React.SetStateAction<any>>;
    handleFormChange: (field: string, value: any) => void;
    exchange: string;
    tradingMode: 'spot' | 'futures';
    tradeDirection: string;
    currentPrice: number;
    displayDigits: number;
    cleanQuoteAsset: string;
}

export const WallHunterRiskTab: React.FC<WallHunterRiskTabProps> = ({
    form,
    setForm,
    handleFormChange,
    exchange,
    tradingMode,
    tradeDirection,
    currentPrice,
    displayDigits,
    cleanQuoteAsset,
}) => {
    return (
                        <div className="animate-fadeIn space-y-2.5">

                            {form.mlExecutionMode === 'advanced' && (
                                <div className="bg-purple-500/10 border border-purple-500/30 rounded-lg p-3 flex flex-col items-center justify-center text-center space-y-1.5 mb-1 shadow-[0_0_20px_rgba(168,85,247,0.1)]">
                                    <div className="text-2xl animate-bounce">🤖</div>
                                    <h3 className="text-purple-400 font-black tracking-widest uppercase text-[13px]">AI Auto-Pilot Active</h3>
                                    <p className="text-[11px] text-gray-400 max-w-sm leading-relaxed">
                                        The <b>Advanced ML Engine</b> is controlling your Initial SL and Final TP based on L2 order flow. Conflicting manual options below are disabled.
                                    </p>
                                </div>
                            )}
                            
                            {/* ADVANCED RISK MANAGER (AUTO-STOP LIMITS) */}
                            <AdvancedRiskManager form={form} setForm={setForm} quoteAsset={cleanQuoteAsset} />

                            {/* --- RISK SL ORDER TYPE --- */}
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 flex gap-2 items-center shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                <div className="flex-1 space-y-0.5 min-w-0">
                                    <label className="text-[10px] text-gray-400 font-bold uppercase block">Risk Exit Execution Type (SL, TSL, Breakeven)</label>
                                    <p className="text-[9px] text-gray-500 leading-tight">How should stop losses execute? Note: Market is safest.</p>
                                </div>
                                <select
                                    className="w-[155px] shrink-0 bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-brand-primary text-[12px] font-bold"
                                    value={form.slOrderType}
                                    onChange={(e) => handleFormChange('slOrderType', e.target.value)}
                                >
                                    <option className="bg-[#070b14]" value="market">Market (Safest)</option>
                                    <option className="bg-[#070b14]" value="stop_limit">Stop-Limit (Slippage Bound)</option>
                                    <option className="bg-[#070b14]" value="soft_limit">Soft Limit (Maker Try)</option>
                                    <option className="bg-[#070b14]" value="limit">Limit (Strict Maker)</option>
                                    <option className="bg-[#070b14]" value="smart_chase">Smart Chase Limit</option>
                                </select>
                            </div>

                            {/* --- SMART CHASE OPTIONS --- */}
                            {form.slOrderType === 'smart_chase' && (
                                <div className="bg-brand-primary/5 border border-brand-primary/20 rounded-lg p-2.5 flex gap-2 items-center animate-fadeIn shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                    <div className="flex-1 space-y-0.5 min-w-0">
                                        <div className="flex justify-between items-end mb-0.5">
                                            <label className="text-[10px] text-brand-primary font-bold uppercase">Max Chase Deviation (%)</label>
                                            <span className="text-[12px] font-mono font-bold text-brand-primary">{form.smartChaseDeviationPct}%</span>
                                        </div>
                                        <input type="range" min="0.1" max="5.0" step="0.1" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-brand-primary bg-white/10" value={form.smartChaseDeviationPct} onChange={(e) => handleFormChange('smartChaseDeviationPct', parseFloat(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">Circuit breaker limit.</p>
                                    </div>
                                    <div className="w-[60px] space-y-0.5 shrink-0">
                                        <label className="text-[10px] text-brand-primary font-bold uppercase block text-center" title="Max number of retries before forcing a market sweep. Set to 0 for infinite retries.">Retries</label>
                                        <input type="number" step="1" min="0" max="999" className="w-full bg-black/40 border border-brand-primary/30 rounded-lg p-1.5 text-brand-primary text-center outline-none focus:border-brand-primary text-[13px] font-mono" value={form.smartChaseMaxAttempts} onChange={(e) => handleFormChange('smartChaseMaxAttempts', parseInt(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 text-center">0 = Inf</p>
                                    </div>
                                    <div className="w-[68px] space-y-0.5 shrink-0">
                                        <label className="text-[10px] text-brand-primary font-bold uppercase block text-center">Delay (ms)</label>
                                        <input type="number" step="100" min="200" max="2000" className="w-full bg-black/40 border border-brand-primary/30 rounded-lg p-1.5 text-brand-primary text-center outline-none focus:border-brand-primary text-[13px] font-mono" value={form.smartChaseDelayMs} onChange={(e) => handleFormChange('smartChaseDelayMs', parseInt(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 text-center">Throttle</p>
                                    </div>
                                </div>
                            )}

                            {/* --- FUTURES SPECIFIC RISK SETTINGS --- */}
                            {tradingMode === 'futures' && (
                                <div className="bg-orange-500/10 border border-orange-500/20 rounded-lg p-2.5 space-y-2.5">
                                    <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('reduceOnly', !form.reduceOnly)}>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.reduceOnly ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform duration-200 ${form.reduceOnly ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                            </div>
                                            <div>
                                                <span className="text-[12px] font-black text-orange-400 uppercase block">Reduce-Only Orders</span>
                                                <span className="text-[9.5px] text-gray-400">Prevents SL/TP from opening reverse positions</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-end mb-1">
                                            <label className="text-[10px] font-bold text-orange-400/80 uppercase">Liquidation Distance Safety (%)</label>
                                            <span className="text-[12px] font-mono font-bold text-orange-400">{form.liquidationSafetyPct}%</span>
                                        </div>
                                        <input type="range" min="1.0" max="20.0" step="0.5" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-orange-500 bg-white/10" value={form.liquidationSafetyPct} onChange={(e) => handleFormChange('liquidationSafetyPct', parseFloat(e.target.value))} />
                                        <p className="text-[9.5px] text-gray-500 mt-1">Bot will not enter if liquidation price is closer than this percentage.</p>
                                    </div>
                                </div>
                            )}

                            {/* --- NATIVE BINANCE OTO/OTOCO TOGGLE (SPOT ONLY) --- */}
                            {tradingMode === 'spot' && (form.exchange === 'binance' || exchange === 'binance') && (
                                <div className={`flex justify-between items-center bg-brand-primary/10 p-2 rounded-lg border border-brand-primary/30 transition-all ${
                                    (form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl)
                                        ? 'opacity-40 pointer-events-none'
                                        : ''
                                }`}>
                                    <div className="flex flex-col pr-2">
                                        <div className="flex items-center gap-1 flex-wrap">
                                            <span className="text-[12px] font-bold text-brand-primary flex items-center gap-1">
                                                ⚡ Use Native Binance OTO/OTOCO (Spot)
                                            </span>
                                            {form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) && (
                                                <span className="text-[9px] font-mono px-1 py-0.2 bg-brand-primary/20 text-brand-primary rounded border border-brand-primary/40">
                                                    EXCHANGE ATOMIC
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[10px] text-gray-400 mt-0.5 leading-tight">
                                            {(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl)
                                                ? '⚠️ Auto-disabled: Trailing SL / ATR SL is active (Binance requires fixed TP/SL targets)'
                                                : 'Places atomic bracket directly on Binance matching engine. 100% server-crash proof.'}
                                        </span>
                                    </div>
                                    <div
                                        className={`relative w-8 h-4 rounded-full transition-colors cursor-pointer flex-shrink-0 ${form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) ? 'bg-brand-primary' : 'bg-gray-700'}`}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleFormChange('useNativeOtoco', !form.useNativeOtoco);
                                        }}
                                    >
                                        <div
                                            className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform ${form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) ? 'translate-x-4' : 'translate-x-0'}`}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                                <div className={`bg-white/5 border border-white/10 rounded-lg p-2 flex flex-col justify-center shadow-[0_4px_20px_rgba(0,0,0,0.1)] ${form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale' : ''}`}>
                                    <div className="flex items-center justify-between mb-1.5 cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableRiskSl', !form.enableRiskSl); }}>
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Initial Stop-Loss</label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableRiskSl ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableRiskSl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableRiskSl ? (
                                        <div className="-mx-2 -mb-2 pt-1">
                                            <DualInput
                                                label="Risk Distance"
                                                valuePct={form.risk}
                                                onChangePct={(v: number) => handleFormChange('risk', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="stop_loss"
                                                precision={displayDigits}
                                            />
                                            {form.risk === 0 && (
                                                <div className="mx-2 mt-2 mb-2 p-2 bg-red-500/10 border border-red-500/30 rounded-lg">
                                                    <div className="flex items-center justify-between cursor-pointer gap-1" onClick={(e) => { e.stopPropagation(); handleFormChange('enableZeroTolerance', !form.enableZeroTolerance); }}>
                                                        <div>
                                                            <p className="text-[10px] font-bold text-red-400 uppercase flex items-center gap-1">
                                                                Zero Tolerance Breakeven
                                                            </p>
                                                            <p className="text-[9px] text-gray-400 leading-tight mt-0.5">Cancel TP & exit instantly at breakeven if price rejects.</p>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableZeroTolerance ? 'bg-red-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableZeroTolerance ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    {form.enableZeroTolerance && (
                                                        <div className="mt-1.5 pt-1.5 border-t border-red-500/20">
                                                            <div className="flex justify-between items-end mb-1">
                                                                <label className="text-[9px] text-gray-400">Tolerance Buffer (Ticks)</label>
                                                                <span className="text-[10px] font-mono text-red-400">{form.zeroToleranceTicks}</span>
                                                            </div>
                                                            <input type="range" min="0" max="20" step="1" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-red-500 bg-white/10" value={form.zeroToleranceTicks} onChange={(e) => handleFormChange('zeroToleranceTicks', parseInt(e.target.value) || 0)} />
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-[11px] text-gray-500 text-center py-2 font-mono">Disabled</div>
                                    )}
                                </div>

                                <div className="bg-white/5 border border-white/10 rounded-lg p-2 flex flex-col justify-center shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Trailing SL</label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center cursor-pointer shrink-0 ${form.enableTsl ? 'bg-brand-primary' : 'bg-gray-700'}`}
                                            onClick={(e) => { e.stopPropagation(); handleFormChange('enableTsl', !form.enableTsl); }}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableTsl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableTsl ? (
                                        <div className="space-y-2">
                                            <div>
                                                <label className="text-[9.5px] text-gray-500 uppercase tracking-tighter mb-0.5 block">Trail Step Distance (%)</label>
                                                <input type="number" step="0.1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.tsl} onChange={(e) => handleFormChange('tsl', parseFloat(e.target.value))} />
                                            </div>
                                            <DualInput
                                                label="Start At Profit"
                                                valuePct={form.tslActivationPct}
                                                onChangePct={(v: number) => handleFormChange('tslActivationPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                    ) : (
                                        <div className="text-[11px] text-gray-500 text-center py-2 font-mono">Disabled</div>
                                    )}
                                </div>
                            </div>

                            {/* --- NEW: AUTO-FIBO TARGET TP --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableAutoFiboTp ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-white/5 border-white/10 hover:border-white/30'} ${form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale' : ''}`} onClick={() => handleFormChange('enableAutoFiboTp', !form.enableAutoFiboTp)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.enableAutoFiboTp ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableAutoFiboTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableAutoFiboTp ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Auto-Fibo Max TP</h4>
                                                <p className="text-[10px] text-gray-400 leading-tight">Dynamically scale Stop-Loss & calculate Final Target based on Fibonacci Extensions.</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                {form.enableAutoFiboTp && (
                                    <div onClick={(e) => e.stopPropagation()} className="mt-2 pt-2 border-t border-indigo-500/20 grid grid-cols-3 gap-2">
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Timeframe</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px]"
                                                value={form.autoFiboTimeframe}
                                                onChange={(e) => handleFormChange('autoFiboTimeframe', e.target.value)}
                                            >
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                                <option value="4h">4h</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Lookback</label>
                                            <input
                                                type="number"
                                                min="10"
                                                max="150"
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px] text-center"
                                                value={form.autoFiboLookback}
                                                onChange={(e) => handleFormChange('autoFiboLookback', parseInt(e.target.value) || 30)}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Extension Level</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px]"
                                                value={form.autoFiboTargetLevel}
                                                onChange={(e) => handleFormChange('autoFiboTargetLevel', parseFloat(e.target.value))}
                                            >
                                                {/* Retracement / Pullback Targets */}
                                                <option value={0.236}>0.236x (Shallow Pullback)</option>
                                                <option value={0.382}>0.382x (Healthy Pullback)</option>
                                                <option value={0.500}>0.500x (Fair Value / 50%)</option>
                                                <option value={0.618}>0.618x (Golden Pocket Zone)</option>
                                                <option value={0.786}>0.786x (Deep Reversal Zone)</option>

                                                {/* Extension Targets */}
                                                <option value={1.000}>1.000x (Measured Move / High)</option>
                                                <option value={1.272}>1.272x (Conservative Extension)</option>
                                                <option value={1.618}>1.618x (Golden Extension)</option>
                                                <option value={2.000}>2.000x (Double Swing)</option>
                                                <option value={2.618}>2.618x (Aggressive Blow-off)</option>
                                                <option value={3.618}>3.618x (Extreme Trend)</option>
                                                <option value={4.236}>4.236x (Maximum Target)</option>
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-brand-primary/30 transition-colors">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enablePartialTp', !form.enablePartialTp); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enablePartialTp ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enablePartialTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase block">Scale-Out (Partial TP)</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enablePartialTp && (
                                    <div className="mt-2 flex gap-2 items-stretch animate-fadeIn p-2 bg-black/20 rounded-lg border border-white/5">
                                        <div className="flex-[1.5]">
                                            <DualInput
                                                label="Scale-Out Trigger"
                                                valuePct={form.partialTpTriggerPct}
                                                onChangePct={(v: number) => handleFormChange('partialTpTriggerPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                        <div className="w-[115px] flex flex-col justify-center bg-white/5 border border-white/10 rounded-lg p-2 shadow-[0_4px_20px_rgba(0,0,0,0.1)] shrink-0">
                                            <label className="text-[10px] font-bold text-gray-500 uppercase mb-1 block">Sell Amount (%)</label>
                                            <input type="number" step="1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px] transition-all" value={form.partialTp} onChange={(e) => handleFormChange('partialTp', parseFloat(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- NEW: BREAKEVEN SL SECTION --- */}
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-emerald-500/30 transition-colors">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableBreakevenSl', !form.enableBreakevenSl); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableBreakevenSl ? 'bg-emerald-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableBreakevenSl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase block">Risk-Free (SL to Breakeven)</span>
                                            <span className="text-[9.5px] text-gray-500 uppercase block">Moves Stop-Loss based on Profit Target</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enableBreakevenSl && (
                                    <>
                                        <div className="mt-2 grid grid-cols-2 gap-2 items-center animate-fadeIn p-2 bg-black/20 rounded-lg border border-white/5">
                                            <DualInput
                                                label="Breakeven Trigger"
                                                valuePct={form.breakevenTriggerPct}
                                                onChangePct={(v: number) => handleFormChange('breakevenTriggerPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                            <DualInput
                                                label="Breakeven Target SL"
                                                valuePct={form.breakevenTargetPct}
                                                onChangePct={(v: number) => handleFormChange('breakevenTargetPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
    );
};
