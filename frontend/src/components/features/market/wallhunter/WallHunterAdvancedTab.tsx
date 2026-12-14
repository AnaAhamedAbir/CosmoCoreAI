import React from 'react';
import { Target } from 'lucide-react';
import { InputField } from './WallHunterInputs';

export interface WallHunterAdvancedTabProps {
    form: any;
    setForm: React.Dispatch<React.SetStateAction<any>>;
    handleFormChange: (field: string, value: any) => void;
}

export const WallHunterAdvancedTab: React.FC<WallHunterAdvancedTabProps> = ({
    form,
    setForm,
    handleFormChange,
}) => {
    return (
                        <div className="animate-fadeIn space-y-2.5">
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-cyan-500/30 transition-colors shadow-[0_4px_20px_rgba(0,0,0,0.2)]">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableMicroScalp', !form.enableMicroScalp); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableMicroScalp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableMicroScalp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">Micro-Scalp / Quick Bounce</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enableMicroScalp && (
                                    <div className="mt-2 p-2 bg-black/20 rounded-lg border border-white/5 space-y-2">
                                        <div className="flex gap-2 items-center">
                                            <div className="flex-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Static Target (Ticks)</label>
                                                <input type="number" disabled={form.enableDynamicAtrScalp} className={`w-full border rounded-lg p-1.5 text-center text-[13px] font-mono transition-all outline-none ${form.enableDynamicAtrScalp ? 'bg-black/20 border-white/5 text-gray-600' : 'bg-black/40 border-white/10 text-white focus:border-cyan-500'}`} value={form.microScalpProfitTicks} onChange={(e) => handleFormChange('microScalpProfitTicks', parseInt(e.target.value))} />
                                            </div>
                                            <div className="flex-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Min Wall Size ($)</label>
                                                <input type="number" step="10000" min="10000" className="w-full border rounded-lg p-1.5 text-center text-[13px] font-mono transition-all outline-none bg-black/40 border-white/10 text-white focus:border-cyan-500" value={form.microScalpMinWall} onChange={(e) => handleFormChange('microScalpMinWall', parseInt(e.target.value))} />
                                            </div>
                                        </div>

                                        <div className={`p-2 rounded-lg border transition-all ${form.enableDynamicAtrScalp ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-black/40 border-white/5 hover:border-white/20'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableDynamicAtrScalp', !form.enableDynamicAtrScalp); }}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableDynamicAtrScalp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableDynamicAtrScalp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Dynamic ATR Targeting
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableDynamicAtrScalp && (
                                                <div className="mt-2 animate-fadeIn border-t border-white/5 pt-2 !cursor-auto" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Take-Profit Range (ATR Multiplier)</label>
                                                        <span className="text-[12px] font-mono font-bold text-cyan-400">{form.microScalpAtrMultiplier}x</span>
                                                    </div>
                                                    <input type="range" min="0.1" max="3.0" step="0.1" className="w-full h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.microScalpAtrMultiplier} onChange={(e) => handleFormChange('microScalpAtrMultiplier', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">
                                                        <strong className="text-cyan-500 drop-shadow-[0_0_5px_rgba(6,182,212,0.8)] uppercase">Overrides Ticks!</strong> Target profit dynamically expands or shrinks based on {form.microScalpAtrMultiplier}x of rolling market volatility.
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <InputField label="Spoof Detect Time (Seconds)" value={form.spoofTime} onChange={(v: number | '') => setForm({ ...form, spoofTime: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={0.5} />

                                {/* TA Snapshot Configuration */}
                                <div className="bg-black/20 border border-white/5 rounded-lg p-2">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1">
                                            <span className="text-blue-400">📸</span> TA Snapshot
                                        </label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 ${form.enableTaSnapshot ? 'bg-blue-500' : 'bg-gray-700'}`} onClick={() => setForm({ ...form, enableTaSnapshot: !form.enableTaSnapshot })}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTaSnapshot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableTaSnapshot && (
                                        <div className="animate-fadeIn">
                                            <label className="text-[10px] font-bold text-gray-500 uppercase mb-0.5 block">Chart Timeframe</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-[13px] focus:outline-none focus:border-blue-500/50"
                                                value={form.taSnapshotTimeframe}
                                                onChange={(e) => setForm({ ...form, taSnapshotTimeframe: e.target.value })}
                                            >
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                                <option value="4h">4h</option>
                                                <option value="1d">1d</option>
                                            </select>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* --- BTC CORRELATION FILTER SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableBtcCorrelation ? 'bg-orange-500/5 border-orange-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableBtcCorrelation', !form.enableBtcCorrelation)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableBtcCorrelation ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableBtcCorrelation ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">BTC Correlation Anti-Fakeout</span>
                                    </div>
                                </div>
                                {form.enableBtcCorrelation && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="col-span-2">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Correlation Threshold (Pearson)</label>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="1.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-orange-500" value={form.btcCorrelationThreshold} onChange={(e) => handleFormChange('btcCorrelationThreshold', parseFloat(e.target.value))} />
                                                <input type="number" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.btcCorrelationThreshold} onChange={(e) => handleFormChange('btcCorrelationThreshold', parseFloat(e.target.value))} />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Time Window (Mins)</label>
                                            <input type="number" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.btcTimeWindow} onChange={(e) => handleFormChange('btcTimeWindow', parseInt(e.target.value))} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Min BTC Move (%)</label>
                                            <input type="number" step="0.05" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.btcMinMovePct} onChange={(e) => handleFormChange('btcMinMovePct', parseFloat(e.target.value))} />
                                        </div>
                                        <p className="col-span-2 text-[9.5px] text-gray-500 italic">Only enter trades if BTC aligns with the target asset's direction and has moved the minimum %.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- ADAPTIVE TREND FILTER SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableTrendFilter ? 'bg-indigo-500/5 border-indigo-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableTrendFilter', !form.enableTrendFilter)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableTrendFilter ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTrendFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">Adaptive Trend Filter</span>
                                    </div>
                                </div>
                                {form.enableTrendFilter && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="col-span-2 grid grid-cols-2 gap-1.5 bg-black/40 p-1 rounded-lg border border-white/10">
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('trendFilterMode', 'auto')}
                                                className={`py-1 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${form.trendFilterMode === 'auto' ? 'bg-indigo-500 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                                            >
                                                ⚡ Auto Adaptive
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('trendFilterMode', 'fixed')}
                                                className={`py-1 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${form.trendFilterMode === 'fixed' ? 'bg-indigo-500 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                                            >
                                                📏 Fixed Period
                                            </button>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">
                                                {form.trendFilterMode === 'auto' ? 'Max Lookback' : 'Lookback Period'}
                                            </label>
                                            <input
                                                type="number"
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 text-[13px] font-bold text-center font-mono"
                                                value={form.trendFilterLookback}
                                                onChange={(e) => handleFormChange('trendFilterLookback', parseInt(e.target.value))}
                                                min={20}
                                                max={2000}
                                                step={10}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Min. Confidence</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 text-[13px] font-bold"
                                                value={form.trendFilterThreshold}
                                                onChange={(e) => handleFormChange('trendFilterThreshold', e.target.value)}
                                            >
                                                <option className="bg-[#070b14]" value="Moderate">Moderate (0.7+)</option>
                                                <option className="bg-[#070b14]" value="Moderately Strong">Moderately Strong (0.8+)</option>
                                                <option className="bg-[#070b14]" value="Mostly Strong">Mostly Strong (0.9+)</option>
                                                <option className="bg-[#070b14]" value="Strong">Strong (0.92+)</option>
                                                <option className="bg-[#070b14]" value="Very Strong">Very Strong (0.94+)</option>
                                                <option className="bg-[#070b14]" value="Exceptionally Strong">Exceptionally Strong (0.96+)</option>
                                                <option className="bg-[#070b14]" value="Ultra Strong">Ultra Strong (0.98+)</option>
                                            </select>
                                        </div>
                                        <div className="col-span-2">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Deviation Threshold</label>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="5.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-indigo-500" value={form.trendFilterDev} onChange={(e) => handleFormChange('trendFilterDev', parseFloat(e.target.value))} />
                                                <input type="number" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.trendFilterDev} onChange={(e) => handleFormChange('trendFilterDev', parseFloat(e.target.value))} />
                                            </div>
                                            <p className="text-[9px] text-gray-500 mt-0.5 italic">Maximum allowed deviation from the regression line. Higher values allow more volatility.</p>
                                        </div>

                                        <div className={`col-span-2 p-2 rounded-lg border transition-all cursor-pointer ${form.enableTrendVolume ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-black/40 border-white/5 hover:border-white/20'}`} onClick={(e) => { e.stopPropagation(); handleFormChange('enableTrendVolume', !form.enableTrendVolume); }}>
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableTrendVolume ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableTrendVolume ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Volume Confirmation
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableTrendVolume && (
                                                <div className="mt-2 animate-fadeIn border-t border-white/5 pt-2 !cursor-auto" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Volume Spike Multiplier</label>
                                                        <span className="text-[12px] font-mono font-bold text-indigo-400">{form.trendVolumeMultiplier}x</span>
                                                    </div>
                                                    <input type="range" min="1.0" max="5.0" step="0.1" className="w-full h-1.5 accent-indigo-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.trendVolumeMultiplier} onChange={(e) => handleFormChange('trendVolumeMultiplier', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">
                                                        Requires recent volume to be at least {form.trendVolumeMultiplier}x the average volume for the trend to be considered valid.
                                                    </p>
                                                </div>
                                            )}
                                        </div>

                                        <p className="col-span-2 text-[9.5px] text-gray-500 italic">Only enter trades if log-scaled linear regression trend supports the trade direction.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- VPVR SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.vpvrEnabled ? 'bg-yellow-500/5 border-yellow-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('vpvrEnabled', !form.vpvrEnabled)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.vpvrEnabled ? 'bg-yellow-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.vpvrEnabled ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">VPVR High Volume Node Confirmation</span>
                                    </div>
                                </div>
                                {form.vpvrEnabled && (
                                    <div className="mt-2 pl-0.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Value Area Tolerance (%)</label>
                                        <div className="flex gap-2 items-center">
                                            <input type="range" min="0.05" max="2.0" step="0.05" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-yellow-500" value={form.vpvrTolerance} onChange={(e) => handleFormChange('vpvrTolerance', parseFloat(e.target.value))} />
                                            <input type="number" step="0.05" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.vpvrTolerance} onChange={(e) => handleFormChange('vpvrTolerance', parseFloat(e.target.value))} />
                                        </div>
                                        <p className="text-[9.5px] text-gray-500 mt-1 italic">Only enter trades if price is within this % of the Volume Profile High Volume Node.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- ATR SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.atrEnabled ? 'bg-blue-500/5 border-blue-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('atrEnabled', !form.atrEnabled)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.atrEnabled ? 'bg-blue-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.atrEnabled ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">ATR Volatility Based Stops</span>
                                    </div>
                                </div>
                                {form.atrEnabled && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">ATR Period</label>
                                            <input type="number" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.atrPeriod} onChange={(e) => handleFormChange('atrPeriod', parseInt(e.target.value))} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Multiplier</label>
                                            <input type="number" step="0.1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.atrMultiplier} onChange={(e) => handleFormChange('atrMultiplier', parseFloat(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
    );
};
