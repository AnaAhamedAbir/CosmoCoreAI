import React from 'react';
import type { IndicatorSettings, SessionSettings } from '@/types/indicatorSettings';
import type { IndicatorSectionBaseProps } from './TrendAndMaSection';
import { BufferedNumberInput } from './BufferedNumberInput';

export interface UtBotAndQuantumSectionProps extends IndicatorSectionBaseProps {
    utBotSensLocal: string;
    setUtBotSensLocal: React.Dispatch<React.SetStateAction<string>>;
    utBotAtrLocal: string;
    setUtBotAtrLocal: React.Dispatch<React.SetStateAction<string>>;
}

export const UtBotAndQuantumSection = React.memo<UtBotAndQuantumSectionProps>(({
    settings,
    onSettingsChange,
    toggleIndicator,
    updateSetting,
    utBotSensLocal,
    setUtBotSensLocal,
    utBotAtrLocal,
    setUtBotAtrLocal,
}) => (
    <>
                         {/* UT Bot Alerts Block */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showUTBot}
                                    onChange={() => toggleIndicator('showUTBot')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">UT Bot Alerts</span>
                            </label>
                           </div>
                           
                            <div className="flex items-center gap-2 mt-1">
                                <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-2 py-1 rounded border border-gray-200 dark:border-transparent">
                                    <span className="text-gray-600 dark:text-gray-400 text-[10px] font-bold">Key Value:</span>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={utBotSensLocal}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === '' || /^\d*\.?\d*$/.test(val)) {
                                                setUtBotSensLocal(val);
                                                const parsed = parseFloat(val);
                                                if (Number.isFinite(parsed) && parsed > 0) {
                                                    const clamped = Math.min(100, Math.max(0.1, parsed));
                                                    onSettingsChange({ ...settings, utBotSensitivity: clamped });
                                                }
                                            }
                                        }}
                                        onBlur={() => {
                                            const parsed = parseFloat(utBotSensLocal);
                                            const safe = Number.isFinite(parsed) && parsed > 0
                                                ? Math.min(100, Math.max(0.1, parsed))
                                                : (settings.utBotSensitivity || 1);
                                            setUtBotSensLocal(String(safe));
                                            if (safe !== settings.utBotSensitivity) {
                                                onSettingsChange({ ...settings, utBotSensitivity: safe });
                                            }
                                        }}
                                        className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] text-right font-bold"
                                        placeholder="1"
                                    />
                                </div>
                                <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-2 py-1 rounded border border-gray-200 dark:border-transparent">
                                    <span className="text-gray-600 dark:text-gray-400 text-[10px] font-bold">ATR P:</span>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        value={utBotAtrLocal}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === '' || /^\d+$/.test(val)) {
                                                setUtBotAtrLocal(val);
                                                const parsed = parseInt(val, 10);
                                                if (Number.isFinite(parsed) && parsed >= 1) {
                                                    const clamped = Math.min(200, Math.max(1, parsed));
                                                    onSettingsChange({ ...settings, utBotAtrPeriod: clamped });
                                                }
                                            }
                                        }}
                                        onBlur={() => {
                                            const parsed = parseInt(utBotAtrLocal, 10);
                                            const safe = Number.isFinite(parsed) && parsed >= 1
                                                ? Math.min(200, Math.max(1, parsed))
                                                : (settings.utBotAtrPeriod || 10);
                                            setUtBotAtrLocal(String(safe));
                                            if (safe !== settings.utBotAtrPeriod) {
                                                onSettingsChange({ ...settings, utBotAtrPeriod: safe });
                                            }
                                        }}
                                        className="w-10 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none focus:text-brand-primary text-[10px] text-right font-bold"
                                        placeholder="10"
                                    />
                                </div>
                           </div>
                           
                           <div className="flex flex-col gap-1 mt-1">
                                <label className="flex items-center cursor-pointer group">
                                    <input
                                        type="checkbox"
                                        checked={settings.utBotUseHeikinAshi}
                                        onChange={() => onSettingsChange({ ...settings, utBotUseHeikinAshi: !settings.utBotUseHeikinAshi })}
                                        className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <span className="ml-2 text-[10px] font-bold text-gray-600 dark:text-gray-400 uppercase group-hover:text-brand-primary transition-colors italic">Heikin Ashi Signal (Pine)</span>
                                </label>
                           </div>

                           {settings.showUTBot && (
                               <div className="flex flex-col gap-1.5 mt-2 pt-2 border-t border-gray-200/80 dark:border-white/10 pl-1 text-[10px]">
                                   <div className="flex items-center justify-between gap-1">
                                       <span className="text-[9px] font-extrabold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                                           Pro Scalping Controls
                                       </span>
                                       <button
                                           type="button"
                                           onClick={() => onSettingsChange({
                                               ...settings,
                                               utBotSensitivity: 1.5,
                                               utBotAtrPeriod: 14,
                                               utBotUseHeikinAshi: true,
                                               utBotChopFilter: true,
                                               utBotAdxThreshold: 22,
                                               utBotCooldownBars: 2,
                                               utBotOrderFlowConfirm: true,
                                               utBotShowSLTP: true,
                                               utBotTp1RR: 1.5,
                                               utBotTp2RR: 2.5,
                                               utBotRetestSniper: true,
                                               utBotDualMode: true,
                                               utBotSlowSensitivity: 3,
                                               utBotSlowAtrPeriod: 20,
                                               utBotClimaxGuard: true,
                                               utBotMaxExtensionAtr: 1.6,
                                               utBotPullbackEntry: true,
                                               utBotFakeoutReversal: true,
                                           })}
                                           title="Apply Recommended Pro BTC/USDC Futures Scalping Preset"
                                           className="px-1.5 py-0.5 rounded bg-purple-500/15 hover:bg-purple-500/25 text-purple-600 dark:text-purple-300 border border-purple-500/30 text-[8.5px] font-bold cursor-pointer transition-colors"
                                       >
                                           ⚡ Pro BTC Preset
                                       </button>
                                   </div>

                                   {/* Game-Changer 1: Climax Spike Guard */}
                                   <div className="flex items-center justify-between gap-2">
                                       <label className="flex items-center gap-1.5 cursor-pointer flex-1" title="Blocks buying the top / selling the bottom of huge climax expansion candles">
                                           <input
                                               type="checkbox"
                                               checked={settings.utBotClimaxGuard !== false}
                                               onChange={() => onSettingsChange({ ...settings, utBotClimaxGuard: settings.utBotClimaxGuard === false })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Climax Spike Guard</span>
                                       </label>
                                       {settings.utBotClimaxGuard !== false && (
                                           <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded" title="Max candle ATR multiple before deferring entry for pullback">
                                               <span className="text-[9px] text-gray-500">Max×ATR</span>
                                               <BufferedNumberInput
                                                   min={0.8} max={5}
                                                   value={settings.utBotMaxExtensionAtr ?? 1.6}
                                                   onChange={(v) => onSettingsChange({ ...settings, utBotMaxExtensionAtr: v })}
                                                   className="w-8 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                               />
                                           </div>
                                       )}
                                   </div>

                                   {/* Game-Changer 2: Delayed Pullback (Dip Sniper) */}
                                   <label className="flex items-center gap-1.5 cursor-pointer" title="Waits for the post-signal opposite pullback dip before firing DIP BUY / DIP SELL">
                                       <input
                                           type="checkbox"
                                           checked={settings.utBotPullbackEntry !== false}
                                           onChange={() => onSettingsChange({ ...settings, utBotPullbackEntry: settings.utBotPullbackEntry === false })}
                                           className="w-3 h-3 rounded text-cyan-500 cursor-pointer"
                                       />
                                       <span className="text-gray-700 dark:text-gray-300 font-semibold">Delayed Pullback (Dip Entry)</span>
                                   </label>

                                   {/* Game-Changer 3: Liquidity Sweep Fakeout Reversal */}
                                   <label className="flex items-center gap-1.5 cursor-pointer" title="Fades trapped stop-hunt breakouts in chop/exhaustion with SWEEP L / SWEEP S">
                                       <input
                                           type="checkbox"
                                           checked={settings.utBotFakeoutReversal !== false}
                                           onChange={() => onSettingsChange({ ...settings, utBotFakeoutReversal: settings.utBotFakeoutReversal === false })}
                                           className="w-3 h-3 rounded text-purple-500 cursor-pointer"
                                       />
                                       <span className="text-gray-700 dark:text-gray-300 font-semibold">Sweep Fakeout Reversal</span>
                                   </label>

                                   {/* 1. EMA Trend Filter */}
                                   <div className="flex items-center justify-between gap-2">
                                       <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotTrendFilter)}
                                               onChange={() => onSettingsChange({ ...settings, utBotTrendFilter: !settings.utBotTrendFilter })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">EMA Trend Filter</span>
                                       </label>
                                       {settings.utBotTrendFilter && (
                                           <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                               <span className="text-[9px] text-gray-500">EMA</span>
                                               <BufferedNumberInput
                                                   min={5} max={500} integer
                                                   value={settings.utBotEmaPeriod ?? 50}
                                                   onChange={(v) => onSettingsChange({ ...settings, utBotEmaPeriod: v })}
                                                   className="w-10 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                               />
                                           </div>
                                       )}
                                   </div>

                                   {/* 2. Anti-Chop ADX Filter */}
                                   <div className="flex items-center justify-between gap-2">
                                       <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotChopFilter)}
                                               onChange={() => onSettingsChange({ ...settings, utBotChopFilter: !settings.utBotChopFilter })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Anti-Chop (ADX)</span>
                                       </label>
                                       {settings.utBotChopFilter && (
                                           <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                               <span className="text-[9px] text-gray-500">Min</span>
                                               <BufferedNumberInput
                                                   min={5} max={60} integer
                                                   value={settings.utBotAdxThreshold ?? 20}
                                                   onChange={(v) => onSettingsChange({ ...settings, utBotAdxThreshold: v })}
                                                   className="w-9 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                               />
                                           </div>
                                       )}
                                   </div>

                                   {/* 3. Candle Close & Cooldown */}
                                   <div className="flex items-center justify-between gap-2">
                                       <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotCandleClose)}
                                               onChange={() => onSettingsChange({ ...settings, utBotCandleClose: !settings.utBotCandleClose })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Candle Close Only</span>
                                       </label>
                                       <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded" title="Min bars cooldown between opposite flips">
                                           <span className="text-[9px] text-gray-500">CD</span>
                                           <BufferedNumberInput
                                               min={0} max={20} integer
                                               value={settings.utBotCooldownBars ?? 0}
                                               onChange={(v) => onSettingsChange({ ...settings, utBotCooldownBars: v })}
                                               className="w-8 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                           />
                                       </div>
                                   </div>

                                   {/* 4. Order Flow & L2 Grading */}
                                   <div className="flex items-center justify-between gap-2">
                                       <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotOrderFlowConfirm)}
                                               onChange={() => onSettingsChange({ ...settings, utBotOrderFlowConfirm: !settings.utBotOrderFlowConfirm })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Order Flow Grading</span>
                                       </label>
                                       {settings.utBotOrderFlowConfirm && (
                                           <label className="flex items-center gap-1 cursor-pointer text-[9px] text-gray-500 dark:text-gray-400">
                                               <input
                                                   type="checkbox"
                                                   checked={Boolean(settings.utBotHideWeakSignals)}
                                                   onChange={() => onSettingsChange({ ...settings, utBotHideWeakSignals: !settings.utBotHideWeakSignals })}
                                                   className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                               />
                                               <span>Hide Weak</span>
                                           </label>
                                       )}
                                   </div>

                                   {/* 5. Retest Sniper */}
                                   <label className="flex items-center gap-1.5 cursor-pointer">
                                       <input
                                           type="checkbox"
                                           checked={Boolean(settings.utBotRetestSniper)}
                                           onChange={() => onSettingsChange({ ...settings, utBotRetestSniper: !settings.utBotRetestSniper })}
                                           className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                       />
                                       <span className="text-gray-700 dark:text-gray-300 font-semibold">Retest Sniper Entries</span>
                                   </label>

                                   {/* 6. Auto SL / TP Levels */}
                                   <div className="flex flex-col gap-1">
                                       <label className="flex items-center gap-1.5 cursor-pointer">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotShowSLTP)}
                                               onChange={() => onSettingsChange({ ...settings, utBotShowSLTP: !settings.utBotShowSLTP })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Auto SL / TP1 / TP2 Lines</span>
                                       </label>
                                       {settings.utBotShowSLTP && (
                                           <div className="flex items-center gap-2 pl-4">
                                               <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                                   <span className="text-[9px] text-gray-500">TP1 R:</span>
                                                   <BufferedNumberInput
                                                       min={0.5} max={10}
                                                       value={settings.utBotTp1RR ?? 1.5}
                                                       onChange={(v) => onSettingsChange({ ...settings, utBotTp1RR: v })}
                                                       className="w-9 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                                   />
                                               </div>
                                               <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                                   <span className="text-[9px] text-gray-500">TP2 R:</span>
                                                   <BufferedNumberInput
                                                       min={1} max={15}
                                                       value={settings.utBotTp2RR ?? 2.5}
                                                       onChange={(v) => onSettingsChange({ ...settings, utBotTp2RR: v })}
                                                       className="w-9 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                                   />
                                               </div>
                                           </div>
                                       )}
                                   </div>

                                   {/* 7. Dual UT Bot (Slow Macro + Fast Trigger) */}
                                   <div className="flex flex-col gap-1">
                                       <label className="flex items-center gap-1.5 cursor-pointer">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotDualMode)}
                                               onChange={() => onSettingsChange({ ...settings, utBotDualMode: !settings.utBotDualMode })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Dual-UT Trend Mode</span>
                                       </label>
                                       {settings.utBotDualMode && (
                                           <div className="flex items-center gap-2 pl-4">
                                               <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                                   <span className="text-[9px] text-gray-500">Slow Key:</span>
                                                   <BufferedNumberInput
                                                       min={0.5} max={100}
                                                       value={settings.utBotSlowSensitivity ?? 3}
                                                       onChange={(v) => onSettingsChange({ ...settings, utBotSlowSensitivity: v })}
                                                       className="w-9 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                                   />
                                               </div>
                                               <div className="flex items-center justify-between w-1/2 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded">
                                                   <span className="text-[9px] text-gray-500">Slow ATR:</span>
                                                   <BufferedNumberInput
                                                       min={2} max={200} integer
                                                       value={settings.utBotSlowAtrPeriod ?? 20}
                                                       onChange={(v) => onSettingsChange({ ...settings, utBotSlowAtrPeriod: v })}
                                                       className="w-9 bg-transparent text-right font-bold text-gray-800 dark:text-gray-200 focus:outline-none"
                                                   />
                                               </div>
                                           </div>
                                       )}
                                   </div>

                                   {/* 8. Win-Rate HUD & Live Alerts */}
                                   <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-200/60 dark:border-white/5">
                                       <label className="flex items-center gap-1.5 cursor-pointer">
                                           <input
                                               type="checkbox"
                                               checked={settings.utBotShowHud !== false}
                                               onChange={() => onSettingsChange({ ...settings, utBotShowHud: settings.utBotShowHud === false })}
                                               className="w-3 h-3 rounded text-brand-primary cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Win-Rate HUD</span>
                                       </label>
                                       <label className="flex items-center gap-1.5 cursor-pointer">
                                           <input
                                               type="checkbox"
                                               checked={Boolean(settings.utBotEnableAlerts)}
                                               onChange={() => onSettingsChange({ ...settings, utBotEnableAlerts: !settings.utBotEnableAlerts })}
                                               className="w-3 h-3 rounded text-amber-500 cursor-pointer"
                                           />
                                           <span className="text-gray-700 dark:text-gray-300 font-semibold">Sound & Toast</span>
                                       </label>
                                   </div>
                               </div>
                           )}
                         </div>

                         {/* ── Quantum AI v8 Block ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showQuantumAI}
                                    onChange={() => toggleIndicator('showQuantumAI')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Quantum AI v8</span>
                            </label>
                           </div>

                           {settings.showQuantumAI && (
                               <div className="flex flex-col gap-2 mt-1 text-[10px]">
                                    <div className="flex items-center justify-between bg-gray-100 dark:bg-white/10 px-2 py-1.5 rounded-lg border border-gray-200 dark:border-transparent">
                                        <span className="text-gray-600 dark:text-gray-400 font-bold uppercase">Min Confidence</span>
                                        <div className="flex items-center gap-1">
                                            <input
                                                type="number"
                                                value={settings.quantumMinConf}
                                                onChange={(e) => updateSetting('quantumMinConf', Number(e.target.value))}
                                                className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none text-right font-mono font-bold"
                                                min={0} max={100} step={5}
                                            />
                                            <span className="text-gray-500 font-bold">%</span>
                                        </div>
                                    </div>
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200 dark:border-transparent hover:border-brand-primary/30 transition-all">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="flex items-center cursor-pointer group">
                                                <input
                                                    type="checkbox"
                                                    checked={settings.quantumVolatilityFilter}
                                                    onChange={() => onSettingsChange({ ...settings, quantumVolatilityFilter: !settings.quantumVolatilityFilter })}
                                                    className="w-3.5 h-3.5 text-brand-primary bg-white border-gray-300 rounded cursor-pointer"
                                                />
                                                <span className="ml-2 font-bold text-gray-600 dark:text-gray-400 uppercase group-hover:text-brand-primary transition-colors">Volatility Filter</span>
                                            </label>
                                        </div>
                                        {settings.quantumVolatilityFilter && (
                                            <div className="flex items-center justify-between bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-2 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-medium">ATR Vol Threshold %:</span>
                                                <input
                                                    type="number"
                                                    value={settings.quantumVolThreshold}
                                                    onChange={(e) => updateSetting('quantumVolThreshold', parseFloat(e.target.value))}
                                                    className="w-12 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none text-right font-mono font-bold"
                                                    min={0.05} max={5.0} step={0.05}
                                                />
                                            </div>
                                        )}
                                    </div>
                               </div>
                           )}
                         </div>

                         {/* Sessions Block */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                             <label className="flex items-center cursor-pointer flex-1">
                                 <input
                                     type="checkbox"
                                     checked={settings.showSessions}
                                     onChange={() => toggleIndicator('showSessions')}
                                     className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                 />
                                 <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Sessions [LuxAlgo]</span>
                             </label>
                            </div>

                            {settings.showSessions && (
                                <>
                                    <div className="flex flex-col gap-3 mt-2">
                                        {[
                                            { key: 'sessionA', label: 'Session A' },
                                            { key: 'sessionB', label: 'Session B' },
                                            { key: 'sessionC', label: 'Session C' },
                                            { key: 'sessionD', label: 'Session D' }
                                        ].map(({ key, label }) => {
                                            const sess = settings[key as keyof IndicatorSettings] as SessionSettings;
                                            return (
                                                <div key={key} className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200/80 dark:border-transparent hover:border-brand-primary/30 transition-all">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="checkbox"
                                                                checked={sess.show}
                                                                onChange={() => onSettingsChange({
                                                                    ...settings,
                                                                    [key]: { ...sess, show: !sess.show }
                                                                })}
                                                                className="w-3.5 h-3.5 rounded text-brand-primary cursor-pointer"
                                                            />
                                                            <span className="text-xs font-bold text-gray-800 dark:text-gray-200">{sess.name}</span>
                                                        </div>
                                                        <input
                                                            type="color"
                                                            value={sess.color}
                                                            onChange={(e) => onSettingsChange({
                                                                ...settings,
                                                                [key]: { ...sess, color: e.target.value }
                                                            })}
                                                            className="w-4 h-4 rounded cursor-pointer border-none bg-transparent"
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-2 mb-2">
                                                        <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold">Time:</span>
                                                        <input
                                                            type="text"
                                                            value={sess.session}
                                                            onChange={(e) => onSettingsChange({
                                                                ...settings,
                                                                [key]: { ...sess, session: e.target.value }
                                                            })}
                                                            className="flex-1 bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-800 dark:text-gray-200 focus:outline-none focus:border-brand-primary font-mono"
                                                        />
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                                                        {[
                                                            { skey: 'showRange', slabel: 'Range' },
                                                            { skey: 'showTrendline', slabel: 'LinReg' },
                                                            { skey: 'showMean', slabel: 'Mean' },
                                                            { skey: 'showVWAP', slabel: 'VWAP' },
                                                            { skey: 'showMaxMin', slabel: 'Max/Min' }
                                                        ].map(({ skey, slabel }) => (
                                                            <label key={skey} className="flex items-center gap-1.5 cursor-pointer group/item">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={sess[skey as keyof SessionSettings] as boolean}
                                                                    onChange={() => onSettingsChange({
                                                                        ...settings,
                                                                        [key]: { ...sess, [skey]: !(sess[skey as keyof SessionSettings]) }
                                                                    })}
                                                                    className="w-2.5 h-2.5 rounded text-brand-primary cursor-pointer"
                                                                />
                                                                <span className="text-[9px] text-gray-600 dark:text-gray-400 group-hover/item:text-brand-primary transition-colors">{slabel}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="mt-2 space-y-2 border-t border-gray-200/80 dark:border-white/5 pt-2">
                                       <div className="flex items-center justify-between">
                                            <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold">Timezone UTC (+/-):</span>
                                            <input
                                                type="number"
                                                value={settings.timezoneOffset / 60}
                                                onChange={(e) => onSettingsChange({ ...settings, timezoneOffset: Number(e.target.value) * 60 })}
                                                className="w-12 bg-gray-100 dark:bg-white/10 border border-gray-200 dark:border-transparent rounded px-1.5 py-0.5 text-[10px] text-gray-800 dark:text-gray-200 focus:outline-none font-bold"
                                            />
                                       </div>
                                       <div className="flex items-center justify-between">
                                            <span className="text-[10px] text-gray-600 dark:text-gray-400 font-bold">Range Alpha (0-100):</span>
                                            <input
                                                type="number"
                                                value={settings.rangeTransparency}
                                                onChange={(e) => onSettingsChange({ ...settings, rangeTransparency: Number(e.target.value) })}
                                                className="w-12 bg-gray-100 dark:bg-white/10 border border-gray-200 dark:border-transparent rounded px-1.5 py-0.5 text-[10px] text-gray-800 dark:text-gray-200 focus:outline-none font-bold"
                                                min={0} max={100}
                                            />
                                       </div>
                                       <div className="grid grid-cols-2 gap-2">
                                            {[
                                                { skey: 'showOutline', slabel: 'Outline' },
                                                { skey: 'showSessionLabel', slabel: 'Labels' },
                                                { skey: 'showSessionDashboard', slabel: 'Dashboard' },
                                                { skey: 'advancedDashboard', slabel: 'Advanced Info' }
                                            ].map(({ skey, slabel }) => (
                                                <label key={skey} className="flex items-center gap-2 cursor-pointer group">
                                                    <input
                                                        type="checkbox"
                                                        checked={settings[skey as keyof IndicatorSettings] as boolean}
                                                        onChange={() => onSettingsChange({ ...settings, [skey]: !settings[skey as keyof IndicatorSettings] })}
                                                        className="w-3.5 h-3.5 rounded text-brand-primary cursor-pointer"
                                                    />
                                                    <span className="text-[10px] text-gray-600 dark:text-gray-400 group-hover:text-brand-primary transition-colors uppercase font-bold">{slabel}</span>
                                                </label>
                                            ))}
                                       </div>
                                    </div>
                                </>
                            )}
                         </div>

                         {/* ── Dual Engine Command Center Block ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showDualEngine}
                                        onChange={() => toggleIndicator('showDualEngine')}
                                        className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                        Command Center HUD
                                    </span>
                                </label>
                                <div className="flex rounded overflow-hidden border border-gray-200 dark:border-white/10 text-[9px] ml-2">
                                    {(['Hybrid', 'Legacy'] as const).map(s => (
                                        <button key={s}
                                            onClick={() => onSettingsChange({ ...settings, dualEngineMode: s })}
                                            className={`px-1.5 py-0.5 font-bold transition-all ${
                                                settings.dualEngineMode === s ? 'bg-cyan-600 text-white' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-white/5'}`}>
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {settings.showDualEngine && (
                                <div className="flex flex-col gap-2 mt-2 text-[10px]">
                                    
                                    {settings.dualEngineMode === 'Legacy' && (
                                        <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200 dark:border-amber-500/30">
                                            <div className="flex flex-col gap-1">
                                                <span className="text-amber-600 dark:text-amber-400 font-bold uppercase text-[9px]">FRED API Key (For US CPI Data)</span>
                                                <input type="password" value={settings.fredApiKey || ''}
                                                    onChange={e => onSettingsChange({ ...settings, fredApiKey: e.target.value })}
                                                    className="w-full bg-white dark:bg-black/20 border border-gray-300 dark:border-white/10 rounded px-1.5 py-1 text-gray-800 dark:text-gray-200 focus:outline-none focus:border-amber-500 font-mono" placeholder="Enter API Key from fred.stlouisfed.org" />
                                            </div>
                                        </div>
                                    )}
                                    {/* EMA & RSI */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200 dark:border-white/5">
                                        <div className="grid grid-cols-2 gap-2 mb-2">
                                            <div className="flex items-center justify-between bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1.5 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-bold">EMA Length:</span>
                                                <input type="number" value={settings.dualEngineEmaPeriod}
                                                    onChange={e => updateSetting('dualEngineEmaPeriod', Number(e.target.value))}
                                                    className="w-10 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none text-right font-bold" min={1} max={500} />
                                            </div>
                                            <div className="flex items-center justify-between bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1.5 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-bold">RSI Period:</span>
                                                <input type="number" value={settings.dualEngineRsiPeriod}
                                                    onChange={e => updateSetting('dualEngineRsiPeriod', Number(e.target.value))}
                                                    className="w-10 bg-transparent text-gray-800 dark:text-gray-200 focus:outline-none text-right font-bold" min={2} max={200} />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className="flex items-center justify-between bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1.5 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-bold">RSI OB:</span>
                                                <input type="number" value={settings.dualEngineRsiOB}
                                                    onChange={e => updateSetting('dualEngineRsiOB', Number(e.target.value))}
                                                    className="w-10 bg-transparent text-red-500 font-bold focus:outline-none text-right" min={50} max={100} />
                                            </div>
                                            <div className="flex items-center justify-between bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1.5 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-bold">RSI OS:</span>
                                                <input type="number" value={settings.dualEngineRsiOS}
                                                    onChange={e => updateSetting('dualEngineRsiOS', Number(e.target.value))}
                                                    className="w-10 bg-transparent text-emerald-500 font-bold focus:outline-none text-right" min={0} max={50} />
                                            </div>
                                        </div>
                                    </div>

                                    {/* MACD */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200 dark:border-white/5">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5 text-[9px]">MACD Settings</p>
                                        <div className="grid grid-cols-3 gap-1">
                                            <div className="flex items-center gap-1 bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-medium">Fast:</span>
                                                <input type="number" value={settings.dualEngineMacdFast}
                                                    onChange={e => updateSetting('dualEngineMacdFast', Number(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" min={1} />
                                            </div>
                                            <div className="flex items-center gap-1 bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-medium">Slow:</span>
                                                <input type="number" value={settings.dualEngineMacdSlow}
                                                    onChange={e => updateSetting('dualEngineMacdSlow', Number(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" min={2} />
                                            </div>
                                            <div className="flex items-center gap-1 bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 font-medium">Sig:</span>
                                                <input type="number" value={settings.dualEngineMacdSignal}
                                                    onChange={e => updateSetting('dualEngineMacdSignal', Number(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" min={1} />
                                            </div>
                                        </div>
                                    </div>

                                    {/* Squeeze */}
                                    <div className="p-2 bg-gray-50 dark:bg-white/5 rounded-lg border border-gray-200 dark:border-white/5">
                                        <p className="font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide mb-1.5 text-[9px]">Squeeze Breakout</p>
                                        <div className="grid grid-cols-3 gap-1">
                                            <div className="flex flex-col bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 text-[8px] uppercase font-bold">Length</span>
                                                <input type="number" value={settings.dualEngineSqueezeLength}
                                                    onChange={e => updateSetting('dualEngineSqueezeLength', Number(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" min={5} />
                                            </div>
                                            <div className="flex flex-col bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 text-[8px] uppercase font-bold">BB Mult</span>
                                                <input type="number" value={settings.dualEngineSqueezeBB}
                                                    onChange={e => updateSetting('dualEngineSqueezeBB', parseFloat(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" step={0.1} />
                                            </div>
                                            <div className="flex flex-col bg-white dark:bg-black/20 border border-gray-200 dark:border-white/10 rounded px-1 py-1">
                                                <span className="text-gray-600 dark:text-gray-400 text-[8px] uppercase font-bold">KC Mult</span>
                                                <input type="number" value={settings.dualEngineSqueezeKC}
                                                    onChange={e => updateSetting('dualEngineSqueezeKC', parseFloat(e.target.value))}
                                                    className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none" step={0.1} />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                         </div>

                         {/* ── Watchlist Scanner ── */}
                         <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group border-t border-gray-200/80 dark:border-white/5 mt-1 pt-3">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showWatchlistScanner}
                                    onChange={() => toggleIndicator('showWatchlistScanner')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">
                                    Watchlist Scanner (Multi-Pair)
                                </span>
                            </label>
                        </div>
    </>
));
