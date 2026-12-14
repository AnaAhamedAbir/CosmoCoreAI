import React from 'react';
import type { IndicatorSectionBaseProps } from './TrendAndMaSection';
import { BufferedNumberInput } from './BufferedNumberInput';

export const StructureAndPriceActionSection = React.memo<IndicatorSectionBaseProps>(({
    settings,
    onSettingsChange,
    toggleIndicator,
    updateSetting,
}) => (
    <>
                        {/* Supertrend Indicator */}
                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showSupertrend}
                                    onChange={() => toggleIndicator('showSupertrend')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Supertrend</span>
                            </label>
                           </div>
                           {settings.showSupertrend && (
                               <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                   <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-medium">Period:</span>
                                            <input
                                                type="number"
                                                value={settings.supertrendAtrPeriod}
                                                onChange={(e) => updateSetting('supertrendAtrPeriod', Number(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-green-500 text-center font-bold"
                                                min={1} max={100}
                                            />
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-medium">Mult:</span>
                                            <input
                                                type="number"
                                                value={settings.supertrendMultiplier}
                                                onChange={(e) => updateSetting('supertrendMultiplier', Number(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-green-500 text-center font-bold"
                                                min={0.1} max={20} step={0.1}
                                            />
                                        </div>
                                   </div>
                                   <div className="flex flex-col gap-1.5">
                                       <label className="flex items-center gap-2 cursor-pointer">
                                           <input type="checkbox" checked={settings.supertrendChangeATR}
                                               onChange={() => onSettingsChange({...settings, supertrendChangeATR: !settings.supertrendChangeATR})}
                                               className="w-3 h-3 rounded text-green-500" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Standard ATR (RMA)</span>
                                       </label>
                                       <label className="flex items-center gap-2 cursor-pointer">
                                           <input type="checkbox" checked={settings.supertrendShowSignals}
                                               onChange={() => onSettingsChange({...settings, supertrendShowSignals: !settings.supertrendShowSignals})}
                                               className="w-3 h-3 rounded text-green-500" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show Buy/Sell Signals</span>
                                       </label>
                                       <label className="flex items-center gap-2 cursor-pointer">
                                           <input type="checkbox" checked={settings.supertrendHighlighting}
                                               onChange={() => onSettingsChange({...settings, supertrendHighlighting: !settings.supertrendHighlighting})}
                                               className="w-3 h-3 rounded text-green-500" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Enable Highlighter</span>
                                       </label>
                                   </div>
                               </div>
                           )}
                        </div>

                        {/* MSB-OB Indicator */}
                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showMsbOb}
                                    onChange={() => toggleIndicator('showMsbOb')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">MSB & Order Block</span>
                            </label>
                           </div>
                           {settings.showMsbOb && (
                               <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                   <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-medium">Len:</span>
                                            <input
                                                type="number"
                                                value={settings.msbObZigzagLen}
                                                onChange={(e) => updateSetting('msbObZigzagLen', Number(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-orange-500 text-center font-bold"
                                                min={2} max={100}
                                            />
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-medium">Fib:</span>
                                            <input
                                                type="number"
                                                value={settings.msbObFibFactor}
                                                onChange={(e) => updateSetting('msbObFibFactor', parseFloat(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-orange-500 text-center font-bold"
                                                min={0.01} max={1} step={0.01}
                                            />
                                        </div>
                                   </div>
                                   <div className="flex flex-col gap-1.5">
                                       <label className="flex items-center gap-2 cursor-pointer">
                                           <input type="checkbox" checked={settings.msbObShowZigzag}
                                               onChange={() => onSettingsChange({...settings, msbObShowZigzag: !settings.msbObShowZigzag})}
                                               className="w-3 h-3 rounded text-orange-500" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show ZigZag Lines</span>
                                       </label>
                                       <label className="flex items-center gap-2 cursor-pointer">
                                           <input type="checkbox" checked={settings.msbObDeleteBroken}
                                               onChange={() => onSettingsChange({...settings, msbObDeleteBroken: !settings.msbObDeleteBroken})}
                                               className="w-3 h-3 rounded text-orange-500" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Delete Broken Zones</span>
                                       </label>
                                   </div>
                               </div>
                           )}
                        </div>

                        {/* Candlestick Patterns Indicator */}
                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showCandlestickPatterns}
                                    onChange={() => toggleIndicator('showCandlestickPatterns')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Candlestick Patterns</span>
                            </label>
                           </div>
                        </div>
                        
                        {/* SMC Flow Indicator */}
                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showAetherFlow}
                                    onChange={() => toggleIndicator('showAetherFlow')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">SMC Flow</span>
                            </label>
                           </div>
                           {settings.showAetherFlow && (
                               <div className="flex flex-col gap-1.5 pl-7 animate-in slide-in-from-top-1 duration-200">
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherUtBot}
                                           onChange={() => onSettingsChange({...settings, aetherUtBot: !settings.aetherUtBot})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">UT Bot (Signals & Trailing Stop)</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherSupertrend}
                                           onChange={() => onSettingsChange({...settings, aetherSupertrend: !settings.aetherSupertrend})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">Supertrend Filter</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherSmc}
                                           onChange={() => onSettingsChange({...settings, aetherSmc: !settings.aetherSmc})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">SMC (Market Structure)</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherFvg}
                                           onChange={() => onSettingsChange({...settings, aetherFvg: !settings.aetherFvg})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">FVG (Fair Value Gaps)</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherOrderBlocks}
                                           onChange={() => onSettingsChange({...settings, aetherOrderBlocks: !settings.aetherOrderBlocks})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">LuxAlgo Order Blocks</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aether3BarReversal}
                                           onChange={() => onSettingsChange({...settings, aether3BarReversal: !settings.aether3BarReversal})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">3-Bar Reversal Pattern</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherHull}
                                           onChange={() => onSettingsChange({...settings, aetherHull: !settings.aetherHull})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">Hull Suite (HMA Band)</span>
                                   </label>
                                   <label className="flex items-center gap-2 cursor-pointer">
                                       <input type="checkbox" checked={settings.aetherAutoFibo}
                                           onChange={() => onSettingsChange({...settings, aetherAutoFibo: !settings.aetherAutoFibo})}
                                           className="w-3 h-3 rounded text-purple-500" />
                                       <span className="text-[10px] text-gray-600 dark:text-gray-400">Auto Fibo (SMC)</span>
                                   </label>
                               </div>
                           )}
                        </div>

                         {/* Wick Rejection Support & Resistance */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                             <label className="flex items-center cursor-pointer flex-1">
                                 <input
                                     type="checkbox"
                                     checked={settings.showWickSR}
                                     onChange={() => toggleIndicator('showWickSR')}
                                     className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                 />
                                 <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                     Smart Support & Resistance
                                 </span>
                             </label>
                             <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                 Zones + MTF
                             </span>
                            </div>
                            {settings.showWickSR && (
                                <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent col-span-2">
                                            <span className="text-gray-600 dark:text-gray-400 font-bold">Timeframe:</span>
                                            <select 
                                                value={settings.wickSRTimeframe || '15m'}
                                                onChange={(e) => onSettingsChange({ ...settings, wickSRTimeframe: e.target.value })}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center text-[10px] font-medium"
                                                title="Calculate Support/Resistance on a higher timeframe"
                                            >
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="1m">1 Minute</option>
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="5m">5 Minutes</option>
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="15m">15 Minutes (Recommended)</option>
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="1h">1 Hour (Strong)</option>
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="4h">4 Hours (Major)</option>
                                                <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="1d">1 Day (Macro)</option>
                                            </select>
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-bold">LB:</span>
                                            <input type="number" value={settings.wickSRLookback}
                                                onChange={(e) => {
                                                    const val = parseInt(e.target.value, 10);
                                                    if (!Number.isNaN(val)) updateSetting('wickSRLookback', Math.min(1000, Math.max(50, val)));
                                                }}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={50} max={1000} step={50} title="Lookback candles (50-1000)" />
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-bold">Min:</span>
                                            <input type="number" value={settings.wickSRMinTouches}
                                                onChange={(e) => {
                                                    const val = parseInt(e.target.value, 10);
                                                    if (!Number.isNaN(val)) updateSetting('wickSRMinTouches', Math.min(50, Math.max(2, val)));
                                                }}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={2} max={50} step={1} title="Min distinct wick rejections (2-50)" />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-bold">ATR P:</span>
                                            <input type="number" value={settings.wickSRAtrPeriod}
                                                onChange={(e) => {
                                                    const val = parseInt(e.target.value, 10);
                                                    if (!Number.isNaN(val)) updateSetting('wickSRAtrPeriod', Math.min(100, Math.max(2, val)));
                                                }}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={2} max={100} step={1} title="ATR period (2-100)" />
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 font-bold">ATRx:</span>
                                            <input type="number" value={settings.wickSRAtrMultiplier}
                                                onChange={(e) => {
                                                    const val = parseFloat(e.target.value);
                                                    if (!Number.isNaN(val)) updateSetting('wickSRAtrMultiplier', Math.min(3.0, Math.max(0.1, val)));
                                                }}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={0.1} max={3.0} step={0.1} title="ATR multiplier (0.1-3.0)" />
                                        </div>
                                    </div>

                                    {/* Pro MTF Confluence Overlay Chips */}
                                    <div className="p-1.5 rounded bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10">
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-[9px] font-bold uppercase text-gray-600 dark:text-gray-300">
                                                MTF Confluence Overlay
                                            </span>
                                            <span className="text-[8px] font-bold uppercase px-1 py-0.2 rounded bg-amber-500/15 text-amber-500">
                                                PRO
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            {['15m', '1h', '4h', '1d'].map((tf) => {
                                                const activeList = settings.wickSRMtfTimeframes || [];
                                                const isActive = activeList.includes(tf);
                                                return (
                                                    <button
                                                        key={tf}
                                                        type="button"
                                                        onClick={() => {
                                                            const next = isActive
                                                                ? activeList.filter((t) => t !== tf)
                                                                : [...activeList, tf].slice(0, 3);
                                                            onSettingsChange({ ...settings, wickSRMtfTimeframes: next });
                                                        }}
                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border transition-colors cursor-pointer ${
                                                            isActive
                                                                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-600 dark:text-emerald-300'
                                                                : 'bg-white dark:bg-black/30 border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400 hover:border-emerald-500/40'
                                                        }`}
                                                    >
                                                        {tf}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input type="checkbox" checked={settings.wickSRShowZones}
                                                onChange={() => onSettingsChange({ ...settings, wickSRShowZones: !settings.wickSRShowZones })}
                                                className="w-3 h-3 rounded text-cyan-400" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show Shaded Supply/Demand Bands</span>
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input type="checkbox" checked={settings.wickSRShowLabels}
                                                onChange={() => onSettingsChange({ ...settings, wickSRShowLabels: !settings.wickSRShowLabels })}
                                                className="w-3 h-3 rounded text-cyan-400" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show Right-Edge Pills & Scores</span>
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input type="checkbox" checked={settings.wickSRShowFlipped !== false}
                                                onChange={() => onSettingsChange({ ...settings, wickSRShowFlipped: settings.wickSRShowFlipped === false })}
                                                className="w-3 h-3 rounded text-cyan-400" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show Polarity Flips (R→S / S→R)</span>
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input type="checkbox" checked={settings.wickSROrderbookConfluence !== false}
                                                onChange={() => onSettingsChange({ ...settings, wickSROrderbookConfluence: settings.wickSROrderbookConfluence === false })}
                                                className="w-3 h-3 rounded text-cyan-400" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">L2 Orderbook Wall Confluence (Pro)</span>
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input type="checkbox" checked={settings.wickSRShowHud !== false}
                                                onChange={() => onSettingsChange({ ...settings, wickSRShowHud: settings.wickSRShowHud === false })}
                                                className="w-3 h-3 rounded text-cyan-400" />
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400">Show Nearest R/S & R:R HUD</span>
                                        </label>
                                    </div>
                                    <div className="bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/5 rounded p-1.5 text-[9px] text-gray-600 dark:text-gray-400 leading-relaxed">
                                        <span className="text-red-500 font-bold">R</span> Supply | <span className="text-emerald-500 font-bold">S</span> Demand | <span className="text-cyan-400 font-bold">R→S</span> Flipped<br/>
                                        Click any zone on chart for Bot Sync or Sentinel Alert
                                    </div>
                                </div>
                            )}
                         </div>

                         {/* VWAP Standard Deviation Bands */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                             <label className="flex items-center cursor-pointer flex-1">
                                 <input
                                     type="checkbox"
                                     checked={settings.showVWAPSD || false}
                                     onChange={() => toggleIndicator('showVWAPSD')}
                                     className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                 />
                                 <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                     VWAP SD Bands
                                 </span>
                             </label>
                            </div>
                            {settings.showVWAPSD && (
                                <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                        <span className="text-gray-600 dark:text-gray-400 font-bold text-[10px]">Anchor:</span>
                                        <select 
                                            value={settings.vwapAnchor || 'Daily'}
                                            onChange={(e) => onSettingsChange({ ...settings, vwapAnchor: e.target.value as any })}
                                            className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center text-[10px] font-medium"
                                        >
                                            <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Session">Session</option>
                                            <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Daily">Daily (00:00)</option>
                                            <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Weekly">Weekly</option>
                                        </select>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 text-[10px]">
                                        <div className="flex flex-col items-center gap-1 bg-gray-100 dark:bg-white/10 px-1 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-sky-600 dark:text-sky-400 font-bold">1st SD</span>
                                            <input type="number" value={settings.vwapSDMultiplier1 || 1.0}
                                                onChange={(e) => updateSetting('vwapSDMultiplier1', parseFloat(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={0.1} max={5.0} step={0.1} title="Band 1 Multiplier" />
                                        </div>
                                        <div className="flex flex-col items-center gap-1 bg-gray-100 dark:bg-white/10 px-1 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-purple-600 dark:text-purple-400 font-bold">2nd SD</span>
                                            <input type="number" value={settings.vwapSDMultiplier2 || 2.0}
                                                onChange={(e) => updateSetting('vwapSDMultiplier2', parseFloat(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={0.1} max={5.0} step={0.1} title="Band 2 Multiplier" />
                                        </div>
                                        <div className="flex flex-col items-center gap-1 bg-gray-100 dark:bg-white/10 px-1 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-red-600 dark:text-red-400 font-bold">3rd SD</span>
                                            <input type="number" value={settings.vwapSDMultiplier3 || 2.5}
                                                onChange={(e) => updateSetting('vwapSDMultiplier3', parseFloat(e.target.value))}
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-center font-bold"
                                                min={0.1} max={5.0} step={0.1} title="Band 3 Multiplier (Extreme)" />
                                        </div>
                                    </div>
                                </div>
                            )}
                         </div>
    </>
));
