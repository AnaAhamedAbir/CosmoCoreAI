import React from 'react';
import { Lock } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import type { IndicatorSectionBaseProps } from './TrendAndMaSection';
import { BufferedNumberInput } from './BufferedNumberInput';

export interface TrendAndZoneProSectionProps extends IndicatorSectionBaseProps {
    lookbackLocal: string;
    setLookbackLocal: React.Dispatch<React.SetStateAction<string>>;
    devLocal: string;
    setDevLocal: React.Dispatch<React.SetStateAction<string>>;
    multiplierLocal: string;
    setMultiplierLocal: React.Dispatch<React.SetStateAction<string>>;
    isProUser?: boolean;
}

export const TrendAndZoneProSection = React.memo<TrendAndZoneProSectionProps>(({
    settings,
    onSettingsChange,
    toggleIndicator,
    updateSetting,
    lookbackLocal,
    setLookbackLocal,
    devLocal,
    setDevLocal,
    multiplierLocal,
    setMultiplierLocal,
    isProUser: isProUserProp,
}) => {
    const { userProfile } = useSettings();
    const isProUser = isProUserProp ?? Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );
    const isMinimalVisual = (settings.tradingZoneVisualStyle || 'pro') === 'minimal';
    return (
    <>
                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showTrendFinder}
                                    onChange={() => toggleIndicator('showTrendFinder')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <div className="ml-3 flex items-center gap-1.5">
                                    <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Adaptive Trend Finder</span>
                                    <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25">PRO</span>
                                </div>
                            </label>
                           </div>
                           {settings.showTrendFinder && (
                               <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                   {/* Mode Switch: Auto Multi-Period Adaptive vs Fixed Lookback */}
                                   <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10 mt-1">
                                       <button
                                           type="button"
                                           onClick={() => onSettingsChange({ ...settings, trendFinderMode: 'auto' })}
                                           className={`py-1 px-2 rounded-md text-[10px] font-bold transition-all cursor-pointer ${(settings.trendFinderMode || 'auto') === 'auto' ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                                       >
                                           ⚡ Auto Adaptive
                                       </button>
                                       <button
                                           type="button"
                                           onClick={() => onSettingsChange({ ...settings, trendFinderMode: 'fixed' })}
                                           className={`py-1 px-2 rounded-md text-[10px] font-bold transition-all cursor-pointer ${settings.trendFinderMode === 'fixed' ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                                       >
                                           📏 Fixed Period
                                       </button>
                                   </div>

                                   <div className="flex items-center gap-2">
                                       <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent flex-1 justify-between">
                                           <span className="text-gray-600 dark:text-gray-400 text-[10px] font-medium">
                                               {(settings.trendFinderMode || 'auto') === 'auto' ? 'Max Lookback:' : 'Lookback:'}
                                           </span>
                                           <input
                                               type="text"
                                               inputMode="numeric"
                                               value={lookbackLocal}
                                               onChange={(e) => {
                                                   const val = e.target.value;
                                                   if (val === '' || /^\d+$/.test(val)) {
                                                       setLookbackLocal(val);
                                                       const num = parseInt(val, 10);
                                                       if (Number.isFinite(num) && num >= 20 && num <= 2000) {
                                                           onSettingsChange({ ...settings, trendFinderLookback: num });
                                                       }
                                                   }
                                               }}
                                               onBlur={() => {
                                                   const parsed = parseInt(lookbackLocal, 10);
                                                   const clamped = Number.isFinite(parsed)
                                                       ? Math.min(2000, Math.max(20, parsed))
                                                       : (settings.trendFinderLookback || 200);
                                                   setLookbackLocal(String(clamped));
                                                   if (clamped !== settings.trendFinderLookback) {
                                                       onSettingsChange({ ...settings, trendFinderLookback: clamped });
                                                   }
                                               }}
                                               className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] font-bold text-right font-mono"
                                               placeholder="200"
                                           />
                                       </div>
                                       <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                           <span className="text-gray-600 dark:text-gray-400 text-[10px] font-medium">Dev σ:</span>
                                           <input
                                               type="text"
                                               inputMode="decimal"
                                               value={devLocal}
                                               onChange={(e) => {
                                                   const val = e.target.value;
                                                   if (val === '' || /^\d*\.?\d*$/.test(val)) {
                                                       setDevLocal(val);
                                                       const num = parseFloat(val);
                                                       if (Number.isFinite(num) && num >= 0.1 && num <= 5.0) {
                                                           onSettingsChange({ ...settings, trendFinderDev: num });
                                                       }
                                                   }
                                               }}
                                               onBlur={() => {
                                                   const parsed = parseFloat(devLocal);
                                                   const clamped = Number.isFinite(parsed)
                                                       ? Math.min(5.0, Math.max(0.1, Math.round(parsed * 10) / 10))
                                                       : (settings.trendFinderDev || 2.0);
                                                   setDevLocal(String(clamped));
                                                   if (clamped !== settings.trendFinderDev) {
                                                       onSettingsChange({ ...settings, trendFinderDev: clamped });
                                                   }
                                               }}
                                               className="w-9 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] font-bold text-right font-mono"
                                               placeholder="2.0"
                                           />
                                       </div>
                                  </div>
                                  <div className="flex flex-col gap-1 mt-0.5">
                                       <label className="text-gray-600 dark:text-gray-400 text-[10px] font-bold uppercase">Min. Confidence:</label>
                                       <select 
                                           className="w-full bg-gray-100 dark:bg-white/10 border border-gray-200 dark:border-white/5 rounded p-1 text-gray-800 dark:text-gray-200 text-[10px] focus:outline-none focus:border-brand-primary font-medium"
                                           value={settings.trendFinderThreshold || 'Strong'}
                                           onChange={(e) => onSettingsChange({ ...settings, trendFinderThreshold: e.target.value })}
                                       >
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Moderate">Moderate (0.7+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Moderately Strong">Moderately Strong (0.8+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Mostly Strong">Mostly Strong (0.9+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Strong">Strong (0.92+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Very Strong">Very Strong (0.94+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Exceptionally Strong">Exceptionally Strong (0.96+)</option>
                                           <option className="bg-white dark:bg-[#0c0e14] text-gray-900 dark:text-gray-100" value="Ultra Strong">Ultra Strong (0.98+)</option>
                                       </select>
                                  </div>

                                  {/* Pro Features Grid */}
                                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={settings.trendFinderShowSignals !== false}
                                               onChange={() => onSettingsChange({ ...settings, trendFinderShowSignals: settings.trendFinderShowSignals === false })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                           />
                                           <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Signals & SL/TP</span>
                                       </label>
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={settings.trendFinderShowHud !== false}
                                               onChange={() => onSettingsChange({ ...settings, trendFinderShowHud: settings.trendFinderShowHud === false })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                           />
                                           <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Quant HUD</span>
                                       </label>
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={settings.trendFinderShowMtf !== false}
                                               onChange={() => onSettingsChange({ ...settings, trendFinderShowMtf: settings.trendFinderShowMtf === false })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                           />
                                           <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">MTF Confluence</span>
                                       </label>
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.trendFinderEnableAlerts)}
                                               onChange={() => onSettingsChange({ ...settings, trendFinderEnableAlerts: !settings.trendFinderEnableAlerts })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                           />
                                           <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Sound Alerts</span>
                                       </label>
                                  </div>

                                  {settings.trendFinderShowMtf !== false && (
                                       <div className="flex items-center justify-between bg-gray-100 dark:bg-white/5 px-2 py-1 rounded border border-gray-200 dark:border-white/5">
                                           <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold uppercase">HTF Bias TF:</span>
                                           <select
                                               className="bg-transparent text-gray-800 dark:text-gray-200 text-[10px] font-bold focus:outline-none cursor-pointer"
                                               value={settings.trendFinderMtfTimeframe || 'auto'}
                                               onChange={(e) => onSettingsChange({ ...settings, trendFinderMtfTimeframe: e.target.value })}
                                           >
                                               <option className="bg-white dark:bg-[#0c0e14]" value="auto">Auto (Smart HTF)</option>
                                               <option className="bg-white dark:bg-[#0c0e14]" value="5m">5m</option>
                                               <option className="bg-white dark:bg-[#0c0e14]" value="15m">15m</option>
                                               <option className="bg-white dark:bg-[#0c0e14]" value="1h">1h</option>
                                               <option className="bg-white dark:bg-[#0c0e14]" value="4h">4h</option>
                                               <option className="bg-white dark:bg-[#0c0e14]" value="1d">1d</option>
                                           </select>
                                       </div>
                                  )}

                                  <div className="flex flex-col gap-1 mt-0.5">
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={settings.hideLowConfidenceTrend}
                                               onChange={() => onSettingsChange({ ...settings, hideLowConfidenceTrend: !settings.hideLowConfidenceTrend })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                           />
                                           <span className="ml-2 text-[10px] font-bold text-gray-600 dark:text-gray-400 uppercase group-hover:text-brand-primary transition-colors italic">Hide Below Min. Conf.</span>
                                       </label>
                                  </div>
                                  <div className="flex flex-col gap-2 mt-1 pt-2 border-t border-gray-200/80 dark:border-white/5">
                                       <label className="flex items-center cursor-pointer group">
                                           <input
                                               type="checkbox"
                                               checked={settings.enableTrendFinderVolumeFilter}
                                               onChange={() => onSettingsChange({ ...settings, enableTrendFinderVolumeFilter: !settings.enableTrendFinderVolumeFilter })}
                                               className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                           />
                                           <span className="ml-2 text-[10px] font-bold text-gray-600 dark:text-gray-400 uppercase group-hover:text-brand-primary transition-colors italic">Volume Filter (Confirmation)</span>
                                       </label>
                                       {settings.enableTrendFinderVolumeFilter && (
                                           <div className="flex items-center justify-between bg-gray-100 dark:bg-white/5 p-1.5 rounded border border-gray-200 dark:border-transparent animate-fadeIn">
                                               <span className="text-[10px] text-gray-600 dark:text-gray-400 font-medium">Multiplier:</span>
                                               <input
                                                   type="text"
                                                   inputMode="decimal"
                                                   value={multiplierLocal}
                                                   onChange={(e) => {
                                                       const val = e.target.value;
                                                       if (val === '' || /^\d*\.?\d*$/.test(val)) {
                                                           setMultiplierLocal(val);
                                                           const num = parseFloat(val);
                                                           if (Number.isFinite(num) && num >= 0.1 && num <= 10.0) {
                                                               onSettingsChange({ ...settings, trendFinderVolumeMultiplier: num });
                                                           }
                                                       }
                                                   }}
                                                   onBlur={() => {
                                                       const parsed = parseFloat(multiplierLocal);
                                                       const clamped = Number.isFinite(parsed)
                                                           ? Math.min(10.0, Math.max(0.1, Math.round(parsed * 10) / 10))
                                                           : (settings.trendFinderVolumeMultiplier || 1.5);
                                                       setMultiplierLocal(String(clamped));
                                                       if (clamped !== settings.trendFinderVolumeMultiplier) {
                                                           onSettingsChange({ ...settings, trendFinderVolumeMultiplier: clamped });
                                                       }
                                                   }}
                                                   className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none text-[10px] text-right font-mono font-bold"
                                                   placeholder="1.5"
                                               />
                                           </div>
                                       )}
                                  </div>
                               </div>
                           )}
                         </div>

                         {/* Auto Trading Zone & Breakout/Breakdown Pro */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(settings.showTradingZone)}
                                        onChange={() => onSettingsChange({ ...settings, showTradingZone: !settings.showTradingZone })}
                                        className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <div className="ml-3 flex items-center gap-1.5">
                                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Auto Trading Zone & Breakout</span>
                                        <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">PRO</span>
                                    </div>
                                </label>
                            </div>
                            {settings.showTradingZone && (
                                <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                    <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-snug">
                                        Auto-detects active consolidation zone (POC/VA), Volatility Squeeze, Breakout &amp; Breakdown corridors, and Fakeout Trap sweeps.
                                    </p>

                                    {/* Sensitivity Preset Switch */}
                                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10">
                                        {(['tight', 'balanced', 'wide'] as const).map((sens) => (
                                            <button
                                                key={sens}
                                                type="button"
                                                onClick={() => onSettingsChange({ ...settings, tradingZoneSensitivity: sens })}
                                                className={`py-1 px-1.5 rounded-md text-[10px] font-bold capitalize transition-all cursor-pointer ${
                                                    (settings.tradingZoneSensitivity || 'balanced') === sens
                                                        ? 'bg-indigo-600 text-white shadow-sm'
                                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                                                }`}
                                            >
                                                {sens}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Visual Style Density Switch */}
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold uppercase shrink-0">Visual:</span>
                                        <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10 flex-1">
                                            {(['minimal', 'clean', 'pro'] as const).map((style) => (
                                                <button
                                                    key={style}
                                                    type="button"
                                                    onClick={() => onSettingsChange({ ...settings, tradingZoneVisualStyle: style })}
                                                    title={
                                                        style === 'minimal'
                                                            ? 'Clutter-free zone box & triggers only'
                                                            : style === 'clean'
                                                                ? 'Zone + corridors + R:R targets without histogram'
                                                                : 'Full institutional view: Mini Volume Profile + glow brackets + R:R ribbons + HTF guides'
                                                    }
                                                    className={`py-0.5 px-1.5 rounded text-[9.5px] font-bold capitalize transition-all cursor-pointer ${
                                                        (settings.tradingZoneVisualStyle || 'pro') === style
                                                            ? 'bg-emerald-600 text-white shadow-sm'
                                                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                                                    }`}
                                                >
                                                    {style}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Lookback & ATR Multiplier */}
                                    <div className="flex items-center gap-2">
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent flex-1 justify-between">
                                            <span className="text-gray-600 dark:text-gray-400 text-[10px] font-medium">Lookback:</span>
                                            <BufferedNumberInput
                                                value={settings.tradingZoneLookback ?? 80}
                                                min={20}
                                                max={500}
                                                integer
                                                step={10}
                                                onChange={(val) => onSettingsChange({ ...settings, tradingZoneLookback: val })}
                                                className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] font-bold text-right font-mono"
                                                placeholder="80"
                                            />
                                        </div>
                                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-1 rounded border border-gray-200 dark:border-transparent">
                                            <span className="text-gray-600 dark:text-gray-400 text-[10px] font-medium">ATR×:</span>
                                            <BufferedNumberInput
                                                value={settings.tradingZoneAtrMult ?? 0.45}
                                                min={0.15}
                                                max={2.0}
                                                step={0.05}
                                                onChange={(val) => onSettingsChange({ ...settings, tradingZoneAtrMult: Math.round(val * 100) / 100 })}
                                                className="w-10 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] font-bold text-right font-mono"
                                                placeholder="0.45"
                                            />
                                        </div>
                                    </div>

                                    {/* Pro Feature Toggles */}
                                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                        <label
                                            className="flex items-center cursor-pointer group col-span-2"
                                            title="Evaluate confirmed breakout/breakdown/fakeout signals on closed candles to prevent intra-bar repainting"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={settings.tradingZoneConfirmOnClose !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneConfirmOnClose: settings.tradingZoneConfirmOnClose === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Confirm on Candle Close</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">NO-REPAINT</span>
                                        </label>
                                        <label
                                            className={`flex items-center group ${isMinimalVisual ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={isMinimalVisual ? 'Disabled in Minimal visual mode (switch to Clean or Pro to show TP1/TP2 targets)' : 'Show measured-move TP1/TP2 target projections'}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={isMinimalVisual}
                                                checked={!isMinimalVisual && settings.tradingZoneShowTargets !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowTargets: settings.tradingZoneShowTargets === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">
                                                TP1 / TP2{isMinimalVisual ? ' (N/A)' : ' Targets'}
                                            </span>
                                        </label>
                                        <label className="flex items-center cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                checked={settings.tradingZoneShowFakeouts !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowFakeouts: settings.tradingZoneShowFakeouts === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Fakeout Traps</span>
                                        </label>
                                        <label className="flex items-center cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                checked={settings.tradingZoneShowHud !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowHud: settings.tradingZoneShowHud === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Quant HUD</span>
                                        </label>
                                        <label className="flex items-center cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                checked={settings.tradingZoneEnableAlerts !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneEnableAlerts: settings.tradingZoneEnableAlerts === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Breakout Alerts</span>
                                        </label>
                                        <label
                                            className={`flex items-center group ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={isProUser ? 'Pro plan: L2 Orderbook wall pressure confluence' : 'Upgrade to Pro to unlock L2 Orderbook wall confluence'}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneL2Confluence !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneL2Confluence: settings.tradingZoneL2Confluence === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">L2 Wall Boost</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={isProUser ? 'Pro plan: Confirms breakouts with live True CVD delta & warns on CVD divergence' : 'Upgrade to Pro to unlock True CVD Fusion'}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneCvdFusion !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneCvdFusion: settings.tradingZoneCvdFusion === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">True CVD Fusion</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                !isProUser
                                                    ? 'Upgrade to Pro to unlock Liquidation Pool Magnet fusion'
                                                    : !settings.showLiquidationHeatmap
                                                        ? 'Requires Liquidation Heatmap indicator to be enabled on this chart'
                                                        : 'Pro plan: Detects Liquidation Pool Magnets & Sweep Trap Risk'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneLiqFusion !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneLiqFusion: settings.tradingZoneLiqFusion === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Liq Pool Magnet</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label className="flex items-center cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.tradingZoneShowHistorical)}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowHistorical: !settings.tradingZoneShowHistorical })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Historical Zones</span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                isProUser
                                                    ? 'Pro plan: Continuous real-time Limit (L2 Depth) + Aggressive (@aggTrade) trader dominance arrow on chart & HUD meter'
                                                    : 'Upgrade to Pro to unlock Live Flow Arrow (LMT+AGG)'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneLiveForceArrow !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneLiveForceArrow: settings.tradingZoneLiveForceArrow === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Live Flow Arrow (LMT+AGG)</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">LIVE</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${
                                                !isProUser || settings.tradingZoneLiveForceArrow === false
                                                    ? 'opacity-55 cursor-not-allowed'
                                                    : 'cursor-pointer'
                                            }`}
                                            title={
                                                !isProUser
                                                    ? 'Upgrade to Pro to unlock Pre-Breakout Probability & Candle Psychology'
                                                    : settings.tradingZoneLiveForceArrow === false
                                                        ? 'Requires Live Flow Arrow (LMT+AGG) to be enabled'
                                                        : 'Pro v2: Real-time Candle Psychology (Ignition / Trapped / Absorption), Wall Pulling/Reloading & Pre-Breakout Probability Gauge'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser || settings.tradingZoneLiveForceArrow === false}
                                                checked={isProUser && settings.tradingZoneLiveForceArrow !== false && settings.tradingZoneShowPreBreakout !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowPreBreakout: settings.tradingZoneShowPreBreakout === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">
                                                Pre-Breakout &amp; Psychology{isProUser && settings.tradingZoneLiveForceArrow === false ? ' (Off)' : ''}
                                            </span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">V2</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                isProUser
                                                    ? 'Pro plan: Dual-side Estimated Stop-Loss Cluster bands (Short SL above / Long SL below), live +$XXk tape build-up & instant SL Swept markers'
                                                    : 'Upgrade to Pro to unlock Estimated Stop-Loss Clusters (Est. SL)'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneShowSlClusters !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowSlClusters: settings.tradingZoneShowSlClusters === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Est. Stop-Loss Clusters</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300">EST. SL</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                isProUser
                                                    ? 'Pro plan: Live 3-bar tick-cluster Footprint X-Ray (300% Stacked Imbalance, Trapped POC & Delta Bleed Trap Veto) — works even with Footprint overlay OFF'
                                                    : 'Upgrade to Pro to unlock Footprint X-Ray Confirm'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneFootprintConfirm !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneFootprintConfirm: settings.tradingZoneFootprintConfirm === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Footprint X-Ray Confirm</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-violet-500/15 text-violet-600 dark:text-violet-300">FP</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={isProUser ? 'Pro plan: Higher-timeframe zone alignment & ceiling/floor block detection' : 'Upgrade to Pro to unlock MTF Zone Confluence'}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneShowMtf !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneShowMtf: settings.tradingZoneShowMtf === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">MTF Zone Confluence</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                isProUser
                                                    ? 'Pro plan: Detects thin L2 Air-Pockets, Liq/SL Cascade Magnets, Wall Pulling & Live Flash-Shocks to mark No-Trade Spike Risk Zones'
                                                    : 'Upgrade to Pro to unlock Spike Hazard Shield'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneSpikeShield !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneSpikeShield: settings.tradingZoneSpikeShield === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">Spike Hazard Shield</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300">SHIELD</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                        <label
                                            className={`flex items-center group col-span-2 ${!isProUser ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}
                                            title={
                                                isProUser
                                                    ? 'Pro plan: Exness-style News & Macro Event markers on abnormal spike/dump candles + pre-news blackout shield'
                                                    : 'Upgrade to Pro to unlock News Spike Candle Markers'
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!isProUser}
                                                checked={isProUser && settings.tradingZoneSpikeNewsMarkers !== false}
                                                onChange={() => onSettingsChange({ ...settings, tradingZoneSpikeNewsMarkers: settings.tradingZoneSpikeNewsMarkers === false })}
                                                className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="ml-1.5 text-[10px] font-bold text-gray-600 dark:text-gray-400 group-hover:text-brand-primary">News Spike Markers</span>
                                            <span className="ml-1 text-[8px] px-1 rounded font-bold bg-sky-500/15 text-sky-600 dark:text-sky-300">NEWS</span>
                                            <span className="ml-1 inline-flex items-center gap-0.5 text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                                {!isProUser && <Lock className="w-2 h-2" />}PRO
                                            </span>
                                        </label>
                                    </div>

                                    {isProUser && settings.tradingZoneLiqFusion !== false && !settings.showLiquidationHeatmap && (
                                        <div className="text-[9px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-1 leading-snug">
                                            Liq Pool Magnet &amp; ΔOI SL Fusion auto-connect on Futures pairs (enable <strong>Liquidation Heatmap</strong> for visual overlay).
                                        </div>
                                    )}

                                    {!isProUser && (
                                        <div className="text-[9px] text-slate-500 dark:text-gray-400 bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded px-2 py-1 flex items-center gap-1">
                                            <Lock className="w-2.5 h-2.5 shrink-0 text-emerald-500" />
                                            <span>Pro plan unlocks Live Flow Arrow, Est. SL Clusters, Footprint X-Ray, L2 Wall Boost, CVD Fusion, Liq Pool Magnet &amp; MTF Confluence.</span>
                                        </div>
                                    )}

                                    {isProUser && settings.tradingZoneShowMtf !== false && (
                                        <div className="flex items-center justify-between bg-gray-100 dark:bg-white/5 px-2 py-1 rounded border border-gray-200 dark:border-white/5">
                                            <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold uppercase">HTF Zone TF:</span>
                                            <select
                                                className="bg-transparent text-gray-800 dark:text-gray-200 text-[10px] font-bold focus:outline-none cursor-pointer"
                                                value={settings.tradingZoneMtfTimeframe || 'auto'}
                                                onChange={(e) => onSettingsChange({ ...settings, tradingZoneMtfTimeframe: e.target.value })}
                                            >
                                                <option className="bg-white dark:bg-[#0c0e14]" value="auto">Auto (Smart HTF)</option>
                                                <option className="bg-white dark:bg-[#0c0e14]" value="15m">15m</option>
                                                <option className="bg-white dark:bg-[#0c0e14]" value="1h">1h</option>
                                                <option className="bg-white dark:bg-[#0c0e14]" value="4h">4h</option>
                                                <option className="bg-white dark:bg-[#0c0e14]" value="1d">1d</option>
                                            </select>
                                        </div>
                                    )}
                                </div>
                            )}
                         </div>
    </>
    );
});
