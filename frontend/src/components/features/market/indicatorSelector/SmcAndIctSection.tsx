import React from 'react';
import type { IndicatorSettings } from '@/types/indicatorSettings';
import type { IndicatorSectionBaseProps } from './TrendAndMaSection';
import { BufferedNumberInput } from './BufferedNumberInput';

export const SmcAndIctSection = React.memo<IndicatorSectionBaseProps>(({
    settings,
    onSettingsChange,
    toggleIndicator,
    updateSetting,
}) => (
    <>
                         {/* ── God Mode Liquidation Heatmap ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-100 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showLiquidationHeatmap}
                                        onChange={() => toggleIndicator('showLiquidationHeatmap')}
                                        className="w-4 h-4 text-brand-primary bg-gray-100 border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                        🔥 Liquidation Heatmap [God Mode]
                                    </span>
                                </label>
                                {settings.showLiquidationHeatmap && (
                                     <button
                                         onClick={(e) => { 
                                             e.stopPropagation(); 
                                             const content = e.currentTarget.parentElement?.nextElementSibling as HTMLElement;
                                             if (content) content.classList.toggle('hidden');
                                         }}
                                         className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500"
                                     >
                                         <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                                     </button>
                                )}
                            </div>

                            {settings.showLiquidationHeatmap && (
                                <div className="pl-7 pr-2 py-2 flex flex-col gap-3 animate-fadeIn text-[10px]">
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold group-hover:text-gray-900 dark:group-hover:text-white transition-colors">L2 Magnet Zones 🧲</span>
                                            <input type="checkbox" checked={settings.liquidationShowMagnetZones !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowMagnetZones: settings.liquidationShowMagnetZones === false ? true : false })} className="w-3 h-3 rounded" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-sky-600 dark:text-sky-400 font-semibold group-hover:text-sky-700 dark:group-hover:text-sky-300 transition-colors">Global Deep Walls (4-Ex) 🌐</span>
                                            <input type="checkbox" checked={settings.liquidationShowDeepWalls !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowDeepWalls: settings.liquidationShowDeepWalls === false ? true : false })} className="w-3 h-3 rounded text-sky-500 focus:ring-sky-500" />
                                        </label>
                                        {settings.liquidationShowDeepWalls !== false && (
                                            <div className="flex items-center justify-between gap-2 mt-1 ml-2 px-2 py-1.5 bg-gray-50 dark:bg-white/5 rounded-lg border border-sky-500/20">
                                                <span className="text-[9.5px] text-gray-600 dark:text-gray-400 font-semibold uppercase tracking-wide">
                                                    Depth Range
                                                </span>
                                                <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px]">
                                                    {([5, 10] as const).map((pct) => {
                                                        const active = (settings.liquidationDeepRangePct || 10) === pct;
                                                        return (
                                                            <button
                                                                key={pct}
                                                                type="button"
                                                                onClick={() => onSettingsChange({ ...settings, liquidationDeepRangePct: pct })}
                                                                className={`px-2 py-0.5 font-mono font-bold transition-all ${
                                                                    active
                                                                        ? 'bg-sky-500 text-white shadow-sm'
                                                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'
                                                                }`}
                                                            >
                                                                ±{pct}%
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-amber-600 dark:text-amber-400 font-semibold group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">Leverage Liq Pools (5x-100x) ⚡</span>
                                            <input type="checkbox" checked={settings.liquidationShowLeveragePools !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowLeveragePools: settings.liquidationShowLeveragePools === false ? true : false })} className="w-3 h-3 rounded text-amber-500 focus:ring-amber-500" />
                                        </label>
                                        {settings.liquidationShowLeveragePools !== false && (
                                            <div className="flex items-center justify-between gap-2 mt-1 ml-2 px-2 py-1.5 bg-gray-50 dark:bg-white/5 rounded-lg border border-amber-500/20">
                                                <span className="text-[9.5px] text-gray-600 dark:text-gray-400 font-semibold uppercase tracking-wide">
                                                    Pool Horizon (OI-Δ)
                                                </span>
                                                <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px]">
                                                    {(['24h', '3d', '7d'] as const).map((h) => {
                                                        const active = (settings.liquidationPoolHorizon || '24h') === h;
                                                        return (
                                                            <button
                                                                key={h}
                                                                type="button"
                                                                onClick={() => onSettingsChange({ ...settings, liquidationPoolHorizon: h })}
                                                                className={`px-2 py-0.5 font-mono font-bold uppercase transition-all ${
                                                                    active
                                                                        ? 'bg-amber-500 text-white shadow-sm'
                                                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'
                                                                }`}
                                                            >
                                                                {h}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold group-hover:text-gray-900 dark:group-hover:text-white transition-colors">AI Trajectory Target 🎯</span>
                                            <input type="checkbox" checked={settings.liquidationShowTrajectory !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowTrajectory: settings.liquidationShowTrajectory === false ? true : false })} className="w-3 h-3 rounded" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold group-hover:text-gray-900 dark:group-hover:text-white transition-colors">Show Live Bubbles</span>
                                            <input type="checkbox" checked={settings.liquidationShowBubbles as boolean} onChange={() => onSettingsChange({ ...settings, liquidationShowBubbles: !settings.liquidationShowBubbles })} className="w-3 h-3 rounded" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold group-hover:text-gray-900 dark:group-hover:text-white transition-colors">Show Live Signal Arrow</span>
                                            <input type="checkbox" checked={settings.liquidationShowSignalArrow !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowSignalArrow: settings.liquidationShowSignalArrow === false ? true : false })} className="w-3 h-3 rounded" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-blue-600 dark:text-blue-400 font-semibold group-hover:text-blue-700 dark:group-hover:text-blue-300">Enable Smart Money AI Bias 🧠</span>
                                            <input type="checkbox" checked={settings.liquidationSmartMoneyBias !== false} onChange={() => onSettingsChange({ ...settings, liquidationSmartMoneyBias: settings.liquidationSmartMoneyBias === false ? true : false })} className="w-3 h-3 rounded text-blue-500 focus:ring-blue-500" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-teal-600 dark:text-teal-400 font-semibold group-hover:text-teal-700 dark:group-hover:text-teal-300">Show Smart Money HUD 🖥️</span>
                                            <input type="checkbox" checked={settings.liquidationShowSmartMoneyHUD !== false} onChange={() => onSettingsChange({ ...settings, liquidationShowSmartMoneyHUD: settings.liquidationShowSmartMoneyHUD === false ? true : false })} className="w-3 h-3 rounded text-teal-500 focus:ring-teal-500" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-purple-600 dark:text-purple-400 font-semibold group-hover:text-purple-700 dark:group-hover:text-purple-300">Show True CVD & Iceberg 🛡️</span>
                                            <input type="checkbox" checked={settings.liquidationShowTrueCVD as boolean} onChange={() => onSettingsChange({ ...settings, liquidationShowTrueCVD: !settings.liquidationShowTrueCVD })} className="w-3 h-3 rounded text-purple-500 focus:ring-purple-500" />
                                        </label>
                                        {settings.liquidationShowTrueCVD && (
                                            <div className="flex flex-col gap-1.5 mt-1 ml-2 p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-purple-500/20">
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[10px] text-gray-600 dark:text-gray-300 font-semibold">Live 1M Close-Bias Tag</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={settings.liquidationShowBiasTag ?? true}
                                                        onChange={() => onSettingsChange({ ...settings, liquidationShowBiasTag: !(settings.liquidationShowBiasTag ?? true) })}
                                                        className="w-3 h-3 rounded text-purple-500 focus:ring-purple-500"
                                                    />
                                                </label>
                                                <label className="flex items-center justify-between cursor-pointer">
                                                    <span className="text-[10px] text-gray-600 dark:text-gray-300 font-semibold">1M Bar Delta Strip (Bottom)</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={settings.liquidationShowDeltaStrip ?? true}
                                                        onChange={() => onSettingsChange({ ...settings, liquidationShowDeltaStrip: !(settings.liquidationShowDeltaStrip ?? true) })}
                                                        className="w-3 h-3 rounded text-purple-500 focus:ring-purple-500"
                                                    />
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold group-hover:text-gray-900 dark:group-hover:text-white transition-colors">Raw Heatmap Mode</span>
                                            <input type="checkbox" checked={!settings.liquidationShowTrailingCloud} onChange={() => onSettingsChange({ ...settings, liquidationShowTrailingCloud: false })} className="w-3 h-3 rounded" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-brand-primary font-semibold group-hover:text-brand-primary/80">Dynamic Trailing Clouds (DTLC)</span>
                                            <input type="checkbox" checked={settings.liquidationShowTrailingCloud as boolean} onChange={() => onSettingsChange({ ...settings, liquidationShowTrailingCloud: !settings.liquidationShowTrailingCloud })} className="w-3 h-3 rounded text-brand-primary focus:ring-brand-primary" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2 border-t border-gray-100 dark:border-white/10 pt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-purple-600 dark:text-purple-400 font-semibold group-hover:text-purple-700 dark:group-hover:text-purple-300">Anti-Spoofing Visualizer 👻</span>
                                            <input type="checkbox" checked={settings.liquidationShowSpoofing ?? true} onChange={() => onSettingsChange({ ...settings, liquidationShowSpoofing: !(settings.liquidationShowSpoofing ?? true) })} className="w-3 h-3 rounded text-purple-500 focus:ring-purple-500" />
                                        </label>
                                        
                                        {(settings.liquidationShowSpoofing ?? true) && (
                                            <div className="flex flex-col gap-1.5 mt-2 ml-2 p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-purple-500/20">
                                                <div className="flex justify-between items-center">
                                                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Volume Threshold</span>
                                                    <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold">${((settings.liquidationSpoofingThreshold || 500000) / 1000).toFixed(0)}k</span>
                                                </div>
                                                <input 
                                                    type="range" 
                                                    min="100000" 
                                                    max="2000000" 
                                                    step="100000"
                                                    value={settings.liquidationSpoofingThreshold || 500000} 
                                                    onChange={(e) => updateSetting('liquidationSpoofingThreshold', Number(e.target.value))}
                                                    className="w-full accent-purple-500 h-1 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                                />
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2 border-t border-gray-100 dark:border-white/10 pt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-blue-600 dark:text-blue-400 font-semibold group-hover:text-blue-700 dark:group-hover:text-blue-300">GEX & Options Walls 🧲</span>
                                            <input type="checkbox" checked={settings.liquidationShowGEX ?? true} onChange={() => onSettingsChange({ ...settings, liquidationShowGEX: !(settings.liquidationShowGEX ?? true) })} className="w-3 h-3 rounded text-blue-500 focus:ring-blue-500" />
                                        </label>
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-2 border-t border-gray-100 dark:border-white/10 pt-2">
                                        <label className="flex items-center justify-between cursor-pointer group">
                                            <span className="text-orange-600 dark:text-orange-400 font-semibold group-hover:text-orange-700 dark:group-hover:text-orange-300">Bookmap Heatmap 🗺️</span>
                                            <input type="checkbox" checked={settings.liquidationShowBookmap ?? true} onChange={() => onSettingsChange({ ...settings, liquidationShowBookmap: !(settings.liquidationShowBookmap ?? true) })} className="w-3 h-3 rounded text-orange-500 focus:ring-orange-500" />
                                        </label>
                                        
                                        {(settings.liquidationShowBookmap ?? true) && (
                                            <div className="flex flex-col gap-2 mt-2 ml-2 p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-orange-500/20">
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Heatmap Intensity</span>
                                                        <span className="text-[10px] text-orange-600 dark:text-orange-400 font-semibold">{settings.liquidationBookmapIntensity || 50}%</span>
                                                    </div>
                                                    <input 
                                                        type="range" 
                                                        min="10" 
                                                        max="100" 
                                                        value={settings.liquidationBookmapIntensity || 50} 
                                                        onChange={(e) => updateSetting('liquidationBookmapIntensity', Number(e.target.value))}
                                                        className="w-full accent-orange-500 h-1 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                                    />
                                                </div>
                                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-200/70 dark:border-white/10">
                                                    <span className="text-[9.5px] text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wide">
                                                        History Buffer
                                                    </span>
                                                    <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px]">
                                                        {([
                                                            { v: 15 as const, label: '15M' },
                                                            { v: 60 as const, label: '1H' },
                                                            { v: 120 as const, label: '2H' },
                                                        ]).map((opt) => {
                                                            const active = (settings.liquidationBookmapHistoryMin || 120) === opt.v;
                                                            return (
                                                                <button
                                                                    key={opt.v}
                                                                    type="button"
                                                                    onClick={() => onSettingsChange({ ...settings, liquidationBookmapHistoryMin: opt.v })}
                                                                    className={`px-2 py-0.5 font-mono font-bold transition-all ${
                                                                        active
                                                                            ? 'bg-orange-500 text-white shadow-sm'
                                                                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'
                                                                    }`}
                                                                >
                                                                    {opt.label}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5 mt-1 border-t border-gray-100 dark:border-white/10 pt-2">
                                        <div className="flex justify-between items-center">
                                            <span className="text-gray-600 dark:text-gray-400 font-semibold">Heatmap Intensity</span>
                                            <span className="text-brand-primary font-semibold">{settings.liquidationHeatmapIntensity}%</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min="10" 
                                            max="100" 
                                            value={settings.liquidationHeatmapIntensity as number} 
                                            onChange={(e) => updateSetting('liquidationHeatmapIntensity' as any, Number(e.target.value))}
                                            className="w-full accent-orange-500"
                                        />
                                    </div>
                                </div>
                            )}
                         </div>

                         {/* ── ICT Killzones & Pivots [TFO] ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-100 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showICTKillzones}
                                        onChange={() => toggleIndicator('showICTKillzones')}
                                        className="w-4 h-4 text-brand-primary bg-gray-100 border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                        🏹 ICT Killzones & Pivots
                                    </span>
                                </label>
                            </div>

                            {settings.showICTKillzones && (
                                <div className="flex flex-col gap-2 mt-2 text-[10px]">
                                    <div className="grid grid-cols-2 gap-2">
                                        <label className="flex items-center gap-2 cursor-pointer group">
                                            <input type="checkbox" checked={settings.ictShowPivots}
                                                onChange={() => onSettingsChange({ ...settings, ictShowPivots: !settings.ictShowPivots })}
                                                className="w-3.5 h-3.5 rounded text-rose-500" />
                                            <span className="text-gray-700 dark:text-gray-300 group-hover:text-rose-500 dark:group-hover:text-rose-400 transition-colors uppercase font-semibold">Show Pivots</span>
                                        </label>
                                        <select 
                                            value={settings.ictPivotsExtend}
                                            onChange={(e) => onSettingsChange({ ...settings, ictPivotsExtend: e.target.value as any })}
                                            className="bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none"
                                        >
                                            <option value="Until Mitigated">Mitigated</option>
                                            <option value="Past Mitigation">Permanent</option>
                                        </select>
                                    </div>

                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5 text-[9px]">DWM & Open Lines</p>
                                        <div className="grid grid-cols-2 gap-y-1">
                                            {[
                                                { k: 'ictShowDWM', l: 'HTF High/Low' },
                                                { k: 'ictShowDailyOpen', l: 'Daily Open' },
                                                { k: 'ictShowWeeklyOpen', l: 'Weekly Open' },
                                                { k: 'ictShowMonthlyOpen', l: 'Monthly Open' },
                                                { k: 'ictShowOpeningPrices', l: 'Time Logs' },
                                                { k: 'ictShowTimestamps', l: 'Verticals' },
                                            ].map(item => (
                                                <label key={item.k} className="flex items-center gap-2 cursor-pointer group">
                                                    <input type="checkbox" checked={settings[item.k as keyof IndicatorSettings] as boolean}
                                                        onChange={() => onSettingsChange({ ...settings, [item.k]: !settings[item.k as keyof IndicatorSettings] })}
                                                        className="w-2.5 h-2.5 rounded text-brand-primary" />
                                                    <span className="text-[9px] text-gray-600 dark:text-gray-400 group-hover:text-brand-primary transition-colors uppercase font-medium">{item.l}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5 text-[9px]">Sessions (New York Time)</p>
                                        <div className="flex flex-col gap-1.5">
                                            {[
                                                { k: 'ictAsiaSession', l: 'Asia', c: 'text-blue-500 dark:text-blue-400' },
                                                { k: 'ictLondonSession', l: 'London', c: 'text-red-500 dark:text-red-400' },
                                                { k: 'ictNyAmSession', l: 'NY AM', c: 'text-emerald-500 dark:text-emerald-400' },
                                                { k: 'ictNyLunchSession', l: 'NY Lunch', c: 'text-yellow-600 dark:text-yellow-400' },
                                                { k: 'ictNyPmSession', l: 'NY PM', c: 'text-purple-500 dark:text-purple-400' },
                                            ].map(item => (
                                                <div key={item.k} className="flex items-center justify-between">
                                                    <span className={`font-bold ${item.c}`}>{item.l}:</span>
                                                    <input type="text" value={settings[item.k as keyof IndicatorSettings] as string}
                                                        onChange={(e) => onSettingsChange({ ...settings, [item.k]: e.target.value })}
                                                        className="w-20 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1.5 py-0.5 text-gray-800 dark:text-gray-200 text-right focus:outline-none focus:border-brand-primary" />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5 mt-2">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5 text-[9px]">Advanced ICT Suite</p>
                                        <div className="grid grid-cols-2 gap-y-1">
                                            {[
                                                { k: 'ictShowSilverBullet', l: 'Silver Bullet' },
                                                { k: 'ictShowEquilibrium', l: 'Equilibrium' },
                                                { k: 'ictShowConfluence', l: 'Confluence' },
                                                { k: 'ictShowAMD', l: 'Power of 3' },
                                                { k: 'ictShowGaps', l: 'Open Gaps' },
                                                { k: 'ictShowVolatility', l: 'Volatility' },
                                            ].map(item => (
                                                <label key={item.k} className="flex items-center gap-2 cursor-pointer group">
                                                    <input type="checkbox" checked={settings[item.k as keyof IndicatorSettings] as boolean}
                                                        onChange={() => onSettingsChange({ ...settings, [item.k]: !settings[item.k as keyof IndicatorSettings] })}
                                                        className="w-2.5 h-2.5 rounded text-brand-primary" />
                                                    <span className="text-[9px] text-gray-600 dark:text-gray-400 group-hover:text-brand-primary transition-colors uppercase font-medium">{item.l}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                         {/* ── LuxAlgo ICT Concepts ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-100 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.luxShowIndicator}
                                        onChange={() => toggleIndicator('luxShowIndicator')}
                                        className="w-4 h-4 text-brand-primary bg-gray-100 border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                        ICT Concepts [LuxAlgo]
                                    </span>
                                </label>
                                {settings.luxShowIndicator && (
                                     <button
                                         onClick={(e) => { 
                                             e.stopPropagation(); 
                                             // simple local toggle
                                             const content = e.currentTarget.parentElement?.nextElementSibling as HTMLElement;
                                             if (content) content.classList.toggle('hidden');
                                         }}
                                         className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500"
                                     >
                                         <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                                     </button>
                                )}
                            </div>

                            {settings.luxShowIndicator && (
                                <div className="pl-7 pr-2 py-2 flex flex-col gap-3 animate-fadeIn text-[10px]">
                                    
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                                        {/* Core Toggles */}
                                        <div className="flex flex-col gap-1.5">
                                            <p className="font-bold text-gray-700 dark:text-gray-300 mb-0.5">STRUCTURE</p>
                                            {[
                                                { k: 'luxShowMS', l: 'Market Structure' },
                                                { k: 'luxShowMSS', l: 'MSS' },
                                                { k: 'luxShowBOS', l: 'BOS' },
                                                { k: 'luxShowDisplacement', l: 'Displacement' },
                                            ].map((t) => (
                                                <label key={t.k} className="flex items-center justify-between cursor-pointer group">
                                                    <span className="text-gray-600 dark:text-gray-400 group-hover:text-gray-900 dark:group-hover:text-gray-200">{t.l}</span>
                                                    <input type="checkbox" checked={settings[t.k as keyof IndicatorSettings] as boolean} onChange={() => onSettingsChange({ ...settings, [t.k]: !settings[t.k as keyof IndicatorSettings] })} className="w-3 h-3 rounded" />
                                                </label>
                                            ))}
                                            <div className="flex justify-between items-center mt-1">
                                                <span className="text-gray-600 dark:text-gray-400">Swing Length</span>
                                                <input type="number" value={settings.luxSwingLength} onChange={(e) => onSettingsChange({ ...settings, luxSwingLength: parseInt(e.target.value)||5 })} className="w-12 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-right text-gray-800 dark:text-gray-200" />
                                            </div>
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            <p className="font-bold text-gray-700 dark:text-gray-300 mb-0.5">ZONES</p>
                                            {[
                                                { k: 'luxShowVIMB', l: 'Vol Imbalance' },
                                                { k: 'luxShowOB', l: 'Order Blocks' },
                                                { k: 'luxShowLiq', l: 'Liquidity' },
                                                { k: 'luxShowFVG', l: 'FVG / IFVG' },
                                                { k: 'luxShowNWOG', l: 'NWOG' },
                                                { k: 'luxShowKillzones', l: 'Killzones' },
                                            ].map((t) => (
                                                <label key={t.k} className="flex items-center justify-between cursor-pointer group">
                                                    <span className="text-gray-600 dark:text-gray-400 group-hover:text-gray-900 dark:group-hover:text-gray-200">{t.l}</span>
                                                    <input type="checkbox" checked={settings[t.k as keyof IndicatorSettings] as boolean} onChange={() => onSettingsChange({ ...settings, [t.k]: !settings[t.k as keyof IndicatorSettings] })} className="w-3 h-3 rounded" />
                                                </label>
                                            ))}
                                            <div className="flex justify-between items-center mt-1">
                                                <span className="text-gray-600 dark:text-gray-400">Fib Mode</span>
                                                <select value={settings.luxFibMode} onChange={(e) => onSettingsChange({ ...settings, luxFibMode: e.target.value as any })} className="w-16 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-right text-gray-800 dark:text-gray-200">
                                                    <option>NONE</option><option>FVG</option><option>BPR</option><option>OB</option><option>Liq</option><option>VI</option><option>NWOG</option>
                                                </select>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                         </div>

                         {/* ICT Power of Three (PO3) Indicator */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-100 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                             <label className="flex items-center cursor-pointer flex-1">
                                 <input
                                     type="checkbox"
                                     checked={settings.showICTPO3}
                                     onChange={() => toggleIndicator('showICTPO3')}
                                     className="w-4 h-4 text-brand-primary bg-gray-100 border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                                 />
                                 <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">ICT Power of Three (PO3)</span>
                             </label>
                            </div>
                         </div>

                         {/* ── Smart Money Concepts [LuxAlgo] Block ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-100 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showSMC}
                                        onChange={() => toggleIndicator('showSMC')}
                                        className="w-4 h-4 text-brand-primary bg-gray-100 border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                        Smart Money Concepts
                                    </span>
                                </label>
                                <div className="flex items-center gap-1">
                                    <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px]">
                                        {(['Historical', 'Present'] as const).map(m => (
                                            <button key={m}
                                                type="button"
                                                onClick={() => onSettingsChange({ ...settings, smcMode: m })}
                                                className={`px-1.5 py-0.5 font-bold transition-all ${
                                                    settings.smcMode === m
                                                        ? 'bg-emerald-600 text-white'
                                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'}`}>
                                                {m === 'Historical' ? 'Hist' : 'Pres'}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px]">
                                        {(['Colored', 'Monochrome'] as const).map(s => (
                                            <button key={s}
                                                type="button"
                                                onClick={() => onSettingsChange({ ...settings, smcStyle: s })}
                                                className={`px-1.5 py-0.5 font-bold transition-all ${
                                                    settings.smcStyle === s 
                                                        ? 'bg-amber-600 text-white' 
                                                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'}`}>
                                                {s.slice(0, 4)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {settings.showSMC && (
                                <div className="flex flex-col gap-2 mt-1 text-[10px]">

                                    {/* Internal Structure */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5">
                                        <label className="flex items-center gap-1.5 cursor-pointer mb-1.5">
                                            <input type="checkbox" checked={settings.smcShowInternals}
                                                onChange={() => onSettingsChange({ ...settings, smcShowInternals: !settings.smcShowInternals })}
                                                className="w-3 h-3 rounded text-amber-500" />
                                            <span className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Internal Structure</span>
                                        </label>
                                        <div className="grid grid-cols-2 gap-1">
                                            <div>
                                                <span className="text-gray-600 dark:text-gray-400 block mb-0.5">Bullish:</span>
                                                <select value={settings.smcInternalBullFilter}
                                                    onChange={e => onSettingsChange({ ...settings, smcInternalBullFilter: e.target.value as any })}
                                                    className="w-full bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                    <option value="All">All</option>
                                                    <option value="BOS">BOS Only</option>
                                                    <option value="CHoCH">CHoCH Only</option>
                                                </select>
                                            </div>
                                            <div>
                                                <span className="text-gray-600 dark:text-gray-400 block mb-0.5">Bearish:</span>
                                                <select value={settings.smcInternalBearFilter}
                                                    onChange={e => onSettingsChange({ ...settings, smcInternalBearFilter: e.target.value as any })}
                                                    className="w-full bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                    <option value="All">All</option>
                                                    <option value="BOS">BOS Only</option>
                                                    <option value="CHoCH">CHoCH Only</option>
                                                </select>
                                            </div>
                                        </div>
                                        <label className="flex items-center gap-1.5 cursor-pointer mt-1.5">
                                            <input type="checkbox" checked={settings.smcConfluenceFilter}
                                                onChange={() => onSettingsChange({ ...settings, smcConfluenceFilter: !settings.smcConfluenceFilter })}
                                                className="w-2.5 h-2.5 rounded text-amber-500" />
                                            <span className="text-gray-600 dark:text-gray-400 italic">Confluence Filter</span>
                                        </label>
                                    </div>

                                    {/* Swing Structure */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5">
                                        <label className="flex items-center gap-1.5 cursor-pointer mb-1.5">
                                            <input type="checkbox" checked={settings.smcShowSwing}
                                                onChange={() => onSettingsChange({ ...settings, smcShowSwing: !settings.smcShowSwing })}
                                                className="w-3 h-3 rounded text-amber-500" />
                                            <span className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">Swing Structure</span>
                                        </label>
                                        <div className="grid grid-cols-2 gap-1 mb-1.5">
                                            <div>
                                                <span className="text-gray-600 dark:text-gray-400 block mb-0.5">Bullish:</span>
                                                <select value={settings.smcSwingBullFilter}
                                                    onChange={e => onSettingsChange({ ...settings, smcSwingBullFilter: e.target.value as any })}
                                                    className="w-full bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                    <option value="All">All</option>
                                                    <option value="BOS">BOS Only</option>
                                                    <option value="CHoCH">CHoCH Only</option>
                                                </select>
                                            </div>
                                            <div>
                                                <span className="text-gray-600 dark:text-gray-400 block mb-0.5">Bearish:</span>
                                                <select value={settings.smcSwingBearFilter}
                                                    onChange={e => onSettingsChange({ ...settings, smcSwingBearFilter: e.target.value as any })}
                                                    className="w-full bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                    <option value="All">All</option>
                                                    <option value="BOS">BOS Only</option>
                                                    <option value="CHoCH">CHoCH Only</option>
                                                </select>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <span className="text-gray-600 dark:text-gray-400">Swing Length:</span>
                                            <BufferedNumberInput
                                                value={settings.smcSwingLength}
                                                min={5}
                                                max={200}
                                                integer
                                                step={5}
                                                onChange={(val) => onSettingsChange({ ...settings, smcSwingLength: val })}
                                                className="w-14 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1.5 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none"
                                                title="Swing structure lookback (5 - 200)"
                                            />
                                        </div>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input type="checkbox" checked={settings.smcShowStrongWeakHL}
                                                onChange={() => onSettingsChange({ ...settings, smcShowStrongWeakHL: !settings.smcShowStrongWeakHL })}
                                                className="w-2.5 h-2.5 rounded text-amber-500" />
                                            <span className="text-gray-600 dark:text-gray-400 italic">Show Strong/Weak H/L</span>
                                        </label>
                                    </div>

                                    {/* Order Blocks */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-100 dark:border-white/5">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5">Order Blocks</p>
                                        <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input type="checkbox" checked={settings.smcShowInternalOB}
                                                    onChange={() => onSettingsChange({ ...settings, smcShowInternalOB: !settings.smcShowInternalOB })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500" />
                                                <span className="text-gray-600 dark:text-gray-400">Internal OB</span>
                                            </label>
                                            <div className="flex items-center gap-1">
                                                <span className="text-gray-600 dark:text-gray-400">N:</span>
                                                <BufferedNumberInput
                                                    value={settings.smcInternalOBCount}
                                                    min={1}
                                                    max={25}
                                                    integer
                                                    step={1}
                                                    onChange={(val) => onSettingsChange({ ...settings, smcInternalOBCount: val })}
                                                    className="w-10 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none"
                                                />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input type="checkbox" checked={settings.smcShowSwingOB}
                                                    onChange={() => onSettingsChange({ ...settings, smcShowSwingOB: !settings.smcShowSwingOB })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500" />
                                                <span className="text-gray-600 dark:text-gray-400">Swing OB</span>
                                            </label>
                                            <div className="flex items-center gap-1">
                                                <span className="text-gray-600 dark:text-gray-400">N:</span>
                                                <BufferedNumberInput
                                                    value={settings.smcSwingOBCount}
                                                    min={1}
                                                    max={25}
                                                    integer
                                                    step={1}
                                                    onChange={(val) => onSettingsChange({ ...settings, smcSwingOBCount: val })}
                                                    className="w-10 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none"
                                                />
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-gray-600 dark:text-gray-400">OB Filter:</span>
                                            <select value={settings.smcOBFilter}
                                                onChange={e => onSettingsChange({ ...settings, smcOBFilter: e.target.value as any })}
                                                className="bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                <option value="Atr">ATR</option>
                                                <option value="CumMeanRange">Cum. Mean Range</option>
                                            </select>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-gray-600 dark:text-gray-400">OB Mitigation:</span>
                                            <select value={settings.smcOBMitigation}
                                                onChange={e => onSettingsChange({ ...settings, smcOBMitigation: e.target.value as any })}
                                                className="bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 focus:outline-none text-[9px]">
                                                <option value="High/Low">High/Low</option>
                                                <option value="Close">Close</option>
                                            </select>
                                        </div>
                                    </div>

                                    {/* Equal H/L + FVG + Premium/Discount */}
                                    <div className="flex flex-col gap-1.5">
                                        <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                            <input type="checkbox" checked={settings.smcShowEqualHL}
                                                onChange={() => onSettingsChange({ ...settings, smcShowEqualHL: !settings.smcShowEqualHL })}
                                                className="w-2.5 h-2.5 rounded text-amber-500" />
                                            <span className="text-gray-700 dark:text-gray-300 font-medium">Equal Highs/Lows</span>
                                            {settings.smcShowEqualHL && (
                                                <div className="ml-auto flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                    <span className="text-gray-600 dark:text-gray-400">Len:</span>
                                                    <BufferedNumberInput
                                                        value={settings.smcEqualHLLength}
                                                        min={2}
                                                        max={20}
                                                        integer
                                                        step={1}
                                                        onChange={(val) => onSettingsChange({ ...settings, smcEqualHLLength: val })}
                                                        className="w-8 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none text-[9px]"
                                                    />
                                                    <span className="text-gray-600 dark:text-gray-400">Thr:</span>
                                                    <BufferedNumberInput
                                                        value={settings.smcEqualHLThreshold}
                                                        min={0}
                                                        max={1.0}
                                                        step={0.05}
                                                        onChange={(val) => onSettingsChange({ ...settings, smcEqualHLThreshold: val })}
                                                        className="w-11 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none text-[9px]"
                                                    />
                                                </div>
                                            )}
                                        </label>
                                        <div className="p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5 flex flex-col gap-1">
                                            <div className="flex items-center justify-between gap-1.5">
                                                <label className="flex items-center gap-1.5 cursor-pointer">
                                                    <input type="checkbox" checked={settings.smcShowFVG}
                                                        onChange={() => onSettingsChange({ ...settings, smcShowFVG: !settings.smcShowFVG })}
                                                        className="w-2.5 h-2.5 rounded text-amber-500" />
                                                    <span className="text-gray-700 dark:text-gray-300 font-medium">Fair Value Gaps</span>
                                                </label>
                                                {settings.smcShowFVG && (
                                                    <div className="flex items-center gap-1.5">
                                                        <label className="flex items-center gap-1 cursor-pointer text-[9px] text-gray-500 dark:text-gray-400">
                                                            <input type="checkbox" checked={settings.smcFVGAutoThreshold}
                                                                onChange={() => onSettingsChange({ ...settings, smcFVGAutoThreshold: !settings.smcFVGAutoThreshold })}
                                                                className="w-2.5 h-2.5 rounded text-amber-500" />
                                                            Auto
                                                        </label>
                                                        <div className="flex items-center gap-0.5 text-[9px]">
                                                            <span className="text-gray-500 dark:text-gray-400">Ext:</span>
                                                            <BufferedNumberInput
                                                                value={settings.smcFVGExtendBars}
                                                                min={0}
                                                                max={50}
                                                                integer
                                                                step={1}
                                                                onChange={(val) => onSettingsChange({ ...settings, smcFVGExtendBars: val })}
                                                                className="w-9 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-gray-800 dark:text-gray-200 font-mono text-center focus:outline-none text-[9px]"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                            <input type="checkbox" checked={settings.smcShowPDZones}
                                                onChange={() => onSettingsChange({ ...settings, smcShowPDZones: !settings.smcShowPDZones })}
                                                className="w-2.5 h-2.5 rounded text-amber-500" />
                                            <span className="text-gray-700 dark:text-gray-300 font-medium">Premium/Discount Zones</span>
                                        </label>
                                    </div>

                                    {/* Secret Order Flow Features */}
                                    <div className="pt-2 mt-2 border-t border-gray-100 dark:border-white/5">
                                        <div className="text-[10px] font-bold text-amber-600 dark:text-amber-500 mb-1.5 uppercase tracking-wider">
                                            Institutional Order Flow ✨
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcL2Validation}
                                                    onChange={() => onSettingsChange({ ...settings, smcL2Validation: !settings.smcL2Validation })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">L2 Validated OBs (Glow)</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcCVDTrap}
                                                    onChange={() => onSettingsChange({ ...settings, smcCVDTrap: !settings.smcCVDTrap })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">CVD Trap Detection (BOS)</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcSweepDetection}
                                                    onChange={() => onSettingsChange({ ...settings, smcSweepDetection: !settings.smcSweepDetection })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">Live Absorption Sweeps (EQH)</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcMicroFVG}
                                                    onChange={() => onSettingsChange({ ...settings, smcMicroFVG: !settings.smcMicroFVG })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">Footprint Micro-FVG Lines</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcShowSwingPatterns}
                                                    onChange={() => onSettingsChange({ ...settings, smcShowSwingPatterns: !settings.smcShowSwingPatterns })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">Swing Candlestick Patterns</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcShowBreakers !== false}
                                                    onChange={() => onSettingsChange({ ...settings, smcShowBreakers: !(settings.smcShowBreakers !== false) })}
                                                    className="w-2.5 h-2.5 rounded text-purple-500 accent-purple-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">Breaker Blocks & Inverse FVG</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <input type="checkbox" checked={settings.smcShowOte !== false}
                                                    onChange={() => onSettingsChange({ ...settings, smcShowOte: !(settings.smcShowOte !== false) })}
                                                    className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                <span className="text-gray-700 dark:text-gray-300 font-medium">OTE Zone (0.618–0.786) & CE 50%</span>
                                            </label>
                                            <div className="flex items-center justify-between gap-1.5 p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                <label className="flex items-center gap-1.5 cursor-pointer">
                                                    <input type="checkbox" checked={Boolean(settings.smcShowMtfPoi)}
                                                        onChange={() => onSettingsChange({ ...settings, smcShowMtfPoi: !settings.smcShowMtfPoi })}
                                                        className="w-2.5 h-2.5 rounded text-cyan-500 accent-cyan-500" />
                                                    <span className="text-gray-700 dark:text-gray-300 font-medium">HTF OB/FVG Overlay</span>
                                                </label>
                                                {settings.smcShowMtfPoi && (
                                                    <select
                                                        value={settings.smcMtfTimeframe || 'auto'}
                                                        onChange={e => onSettingsChange({ ...settings, smcMtfTimeframe: e.target.value })}
                                                        className="bg-white dark:bg-black/30 border border-gray-300 dark:border-white/10 rounded px-1 py-0.5 text-cyan-600 dark:text-cyan-400 font-bold text-[9px] focus:outline-none"
                                                    >
                                                        <option value="auto">Auto HTF</option>
                                                        <option value="15m">15m</option>
                                                        <option value="1h">1h</option>
                                                        <option value="4h">4h</option>
                                                        <option value="1d">1d</option>
                                                        <option value="1w">1w</option>
                                                    </select>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-2 gap-1.5">
                                                <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                    <input type="checkbox" checked={settings.smcShowHud !== false}
                                                        onChange={() => onSettingsChange({ ...settings, smcShowHud: !(settings.smcShowHud !== false) })}
                                                        className="w-2.5 h-2.5 rounded text-amber-500 accent-amber-500" />
                                                    <span className="text-gray-700 dark:text-gray-300 font-medium">Floating HUD</span>
                                                </label>
                                                <label className="flex items-center gap-1.5 cursor-pointer p-1.5 bg-gray-50 dark:bg-white/5 rounded border border-gray-100 dark:border-white/5">
                                                    <input type="checkbox" checked={Boolean(settings.smcEnableAlerts)}
                                                        onChange={() => onSettingsChange({ ...settings, smcEnableAlerts: !settings.smcEnableAlerts })}
                                                        className="w-2.5 h-2.5 rounded text-rose-500 accent-rose-500" />
                                                    <span className="text-gray-700 dark:text-gray-300 font-medium">Structure Alerts</span>
                                                </label>
                                            </div>
                                        </div>
                                    </div>
                                    
                                </div>
                            )}
                         </div>
    </>
));
