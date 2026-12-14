import React from 'react';
import type { IndicatorSettings } from '@/types/indicatorSettings';
import { DEFAULT_EMA_TIMEFRAMES } from '@/utils/indicators';
import { BufferedNumberInput } from './BufferedNumberInput';

export interface IndicatorSectionBaseProps {
    settings: IndicatorSettings;
    onSettingsChange: (settings: IndicatorSettings) => void;
    toggleIndicator: (key: keyof IndicatorSettings) => void;
    updateSetting: (key: keyof IndicatorSettings, value: number) => void;
}

export const TrendAndMaSection = React.memo<IndicatorSectionBaseProps>(({
    settings,
    onSettingsChange,
    toggleIndicator,
    updateSetting,
}) => (
    <>
                        {/* ── EMA Pro (MTF & Ribbon) Section ── */}
                        <div className="flex flex-col bg-gray-50/80 dark:bg-white/[0.02] border border-gray-200 dark:border-white/5 rounded-xl p-2.5 transition-all">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showEMA}
                                        onChange={() => toggleIndicator('showEMA')}
                                        className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <div className="ml-3 flex items-center gap-1.5">
                                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">{settings.emaType || 'EMA'}</span>
                                        <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                            {(settings.emaMode || 'mtf') === 'ribbon' ? 'RIBBON' : 'MTF PRO'}
                                        </span>
                                    </div>
                                </label>
                                {(settings.emaMode || 'mtf') === 'mtf' && (
                                    <div className="flex items-center gap-1 bg-white dark:bg-white/10 px-2 py-0.5 rounded-lg border border-gray-200 dark:border-white/10 shadow-sm">
                                        <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">P:</span>
                                        <BufferedNumberInput
                                            value={settings.emaPeriod}
                                            min={1}
                                            max={500}
                                            integer
                                            step={1}
                                            onChange={(val) => updateSetting('emaPeriod', val)}
                                            className="w-10 text-xs bg-transparent text-gray-800 dark:text-gray-200 text-center font-bold font-mono focus:outline-none focus:text-brand-primary"
                                            title="Global EMA Period (1 - 500 · Type or use ↑/↓ arrows)"
                                        />
                                    </div>
                                )}
                            </div>

                            {settings.showEMA && (
                                <div className="mt-2.5 pt-2 border-t border-gray-200/80 dark:border-white/10 space-y-2">
                                    {/* Top Control Row: MTF/Ribbon Mode + Render Mode */}
                                    <div className="flex items-center justify-between gap-1.5 text-[10px]">
                                        <div className="flex items-center gap-0.5 bg-white dark:bg-black/40 p-0.5 rounded border border-slate-200 dark:border-white/10">
                                            {(['mtf', 'ribbon'] as const).map((m) => {
                                                const active = (settings.emaMode || 'mtf') === m;
                                                return (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, emaMode: m })}
                                                        className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase transition-colors ${active ? 'bg-amber-500 text-slate-950' : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'}`}
                                                    >
                                                        {m === 'mtf' ? 'MTF Stack' : 'Ribbon 4x'}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {(settings.emaMode || 'mtf') === 'mtf' && (
                                            <button
                                                type="button"
                                                onClick={() => onSettingsChange({
                                                    ...settings,
                                                    emaRenderMode: settings.emaRenderMode === 'stepped' ? 'smooth' : 'stepped'
                                                })}
                                                className="text-[9px] px-1.5 py-0.5 rounded font-mono font-medium bg-slate-100 hover:bg-slate-200 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 dark:hover:text-white transition-colors"
                                                title="Toggle between Smooth curve and Stepped horizontal levels"
                                            >
                                                Line: <span className="text-amber-500 dark:text-amber-400 font-bold uppercase">{settings.emaRenderMode || 'smooth'}</span>
                                            </button>
                                        )}
                                    </div>

                                    {/* MA Type + Price Source + Line Width */}
                                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                                        <div className="flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10">
                                            <span className="text-gray-500 dark:text-gray-400">Type</span>
                                            <select
                                                value={settings.emaType || 'EMA'}
                                                onChange={(e) => onSettingsChange({ ...settings, emaType: e.target.value as any })}
                                                className="bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none cursor-pointer"
                                            >
                                                <option value="EMA" className="bg-white dark:bg-gray-900">EMA</option>
                                                <option value="SMA" className="bg-white dark:bg-gray-900">SMA</option>
                                                <option value="DEMA" className="bg-white dark:bg-gray-900">DEMA</option>
                                                <option value="HMA" className="bg-white dark:bg-gray-900">HMA</option>
                                            </select>
                                        </div>
                                        <div className="flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10">
                                            <span className="text-gray-500 dark:text-gray-400">Src</span>
                                            <select
                                                value={settings.emaSource || 'close'}
                                                onChange={(e) => onSettingsChange({ ...settings, emaSource: e.target.value as any })}
                                                className="bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none cursor-pointer"
                                            >
                                                <option value="close" className="bg-white dark:bg-gray-900">Close</option>
                                                <option value="hl2" className="bg-white dark:bg-gray-900">HL2</option>
                                                <option value="hlc3" className="bg-white dark:bg-gray-900">HLC3</option>
                                                <option value="ohlc4" className="bg-white dark:bg-gray-900">OHLC4</option>
                                            </select>
                                        </div>
                                        <div className="flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10">
                                            <span className="text-gray-500 dark:text-gray-400">Width</span>
                                            <select
                                                value={settings.emaLineWidth || 1}
                                                onChange={(e) => onSettingsChange({ ...settings, emaLineWidth: Number(e.target.value) as 1 | 2 | 3 })}
                                                className="bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none cursor-pointer"
                                            >
                                                <option value={1} className="bg-white dark:bg-gray-900">1px</option>
                                                <option value={2} className="bg-white dark:bg-gray-900">2px</option>
                                                <option value={3} className="bg-white dark:bg-gray-900">3px</option>
                                            </select>
                                        </div>
                                    </div>

                                    {(settings.emaMode || 'mtf') === 'mtf' ? (
                                        <>
                                            {/* Timeframe Pills Grid + Custom Color Dot */}
                                            <div className="grid grid-cols-4 gap-1.5">
                                                {Object.entries(DEFAULT_EMA_TIMEFRAMES).map(([tf, tfStyle]) => {
                                                    const activeList = settings.emaTimeframes && settings.emaTimeframes.length > 0 ? settings.emaTimeframes : ['1m'];
                                                    const isActive = activeList.includes(tf);
                                                    const lineColor = (settings.emaCustomColors && settings.emaCustomColors[tf]) || tfStyle.color;
                                                    return (
                                                        <div
                                                            key={tf}
                                                            className={`flex items-center justify-between gap-1 py-1 px-1.5 rounded-lg text-xs font-mono font-bold transition-all border ${
                                                                isActive
                                                                    ? 'bg-slate-900 text-white dark:bg-black/60 dark:text-white shadow-sm'
                                                                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-400 border-slate-200 dark:border-transparent hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-gray-200'
                                                            }`}
                                                            style={{
                                                                borderColor: isActive ? lineColor : 'transparent',
                                                                boxShadow: isActive ? `0 0 10px ${lineColor}25` : undefined
                                                            }}
                                                        >
                                                            <input
                                                                type="color"
                                                                value={lineColor}
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => onSettingsChange({
                                                                    ...settings,
                                                                    emaCustomColors: { ...(settings.emaCustomColors || {}), [tf]: e.target.value }
                                                                })}
                                                                title={`Pick custom color for ${tfStyle.label}`}
                                                                className="w-2.5 h-2.5 p-0 border-0 rounded-full bg-transparent cursor-pointer shrink-0"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    let next: string[];
                                                                    if (isActive) {
                                                                        next = activeList.filter(t => t !== tf);
                                                                        if (next.length === 0) next = [tf];
                                                                    } else {
                                                                        next = [...activeList, tf];
                                                                    }
                                                                    onSettingsChange({ ...settings, emaTimeframes: next });
                                                                }}
                                                                className="flex-1 text-center cursor-pointer"
                                                                title={`Toggle ${settings.emaType || 'EMA'} ${settings.emaPeriod} on ${tf}`}
                                                            >
                                                                {tfStyle.label}
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>

                                            {/* Presets Row */}
                                            <div className="flex items-center justify-between pt-0.5 text-[9px] text-gray-500">
                                                <span className="font-semibold text-slate-600 dark:text-gray-400">Presets:</span>
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, emaTimeframes: ['1m', '3m', '5m'] })}
                                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-black/40 dark:hover:bg-white/10 text-slate-700 hover:text-slate-900 dark:text-gray-300 dark:hover:text-white border border-slate-200 dark:border-white/5 transition-colors"
                                                    >
                                                        Scalp
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, emaTimeframes: ['5m', '15m', '1h'] })}
                                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-black/40 dark:hover:bg-white/10 text-slate-700 hover:text-slate-900 dark:text-gray-300 dark:hover:text-white border border-slate-200 dark:border-white/5 transition-colors"
                                                    >
                                                        Intraday
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, emaTimeframes: ['1h', '4h', '1d'] })}
                                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-black/40 dark:hover:bg-white/10 text-slate-700 hover:text-slate-900 dark:text-gray-300 dark:hover:text-white border border-slate-200 dark:border-white/5 transition-colors"
                                                    >
                                                        Swing
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, emaTimeframes: Object.keys(DEFAULT_EMA_TIMEFRAMES) })}
                                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-black/40 dark:hover:bg-white/10 text-slate-700 hover:text-slate-900 dark:text-gray-300 dark:hover:text-white border border-slate-200 dark:border-white/5 transition-colors"
                                                    >
                                                        All
                                                    </button>
                                                </div>
                                            </div>
                                        </>
                                    ) : (
                                        /* Pro Ribbon 4x Periods & Colors */
                                        <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                                            {(['Fast', 'Mid', 'Slow', 'Macro'] as const).map((slotName, idx) => {
                                                const ribbonPeriods = settings.emaRibbonPeriods || [9, 21, 50, 200];
                                                const defaultColors = ['#22d3ee', '#10b981', '#f59e0b', '#ec4899'];
                                                const colorKey = `ribbon_${idx}`;
                                                const lineColor = (settings.emaCustomColors && settings.emaCustomColors[colorKey]) || defaultColors[idx];
                                                return (
                                                    <div key={slotName} className="flex flex-col gap-0.5 bg-white dark:bg-white/5 p-1 rounded border border-gray-200 dark:border-white/10">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-[8.5px] font-bold text-gray-500 dark:text-gray-400">{slotName}</span>
                                                            <input
                                                                type="color"
                                                                value={lineColor}
                                                                onChange={(e) => onSettingsChange({
                                                                    ...settings,
                                                                    emaCustomColors: { ...(settings.emaCustomColors || {}), [colorKey]: e.target.value }
                                                                })}
                                                                className="w-2.5 h-2.5 p-0 border-0 rounded-full bg-transparent cursor-pointer"
                                                            />
                                                        </div>
                                                        <BufferedNumberInput
                                                            value={ribbonPeriods[idx]}
                                                            min={1}
                                                            max={500}
                                                            integer
                                                            step={1}
                                                            onChange={(val) => {
                                                                const next: [number, number, number, number] = [...ribbonPeriods] as any;
                                                                next[idx] = val;
                                                                onSettingsChange({ ...settings, emaRibbonPeriods: next });
                                                            }}
                                                            className="w-full text-[11px] bg-transparent text-gray-800 dark:text-gray-100 font-bold text-center font-mono focus:outline-none"
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* Pro Feature Toggles Grid */}
                                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 border-t border-gray-200/80 dark:border-white/10 text-[10px]">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.emaShowCloud !== false}
                                                onChange={() => onSettingsChange({ ...settings, emaShowCloud: !(settings.emaShowCloud !== false) })}
                                                className="w-3 h-3 rounded text-emerald-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Ribbon Cloud</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.emaSlopeColoring)}
                                                onChange={() => onSettingsChange({ ...settings, emaSlopeColoring: !settings.emaSlopeColoring })}
                                                className="w-3 h-3 rounded text-cyan-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Slope Colors</span>
                                        </label>
                                        <div className="flex items-center justify-between gap-1">
                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(settings.emaShowAtrBand)}
                                                    onChange={() => onSettingsChange({ ...settings, emaShowAtrBand: !settings.emaShowAtrBand })}
                                                    className="w-3 h-3 rounded text-indigo-500"
                                                />
                                                <span className="text-gray-700 dark:text-gray-300">ATR Band</span>
                                            </label>
                                            {settings.emaShowAtrBand && (
                                                <BufferedNumberInput
                                                    value={settings.emaAtrMult ?? 2.0}
                                                    min={0.5}
                                                    max={5.0}
                                                    step={0.5}
                                                    onChange={(val) => onSettingsChange({ ...settings, emaAtrMult: val })}
                                                    className="w-8 text-[9.5px] bg-white dark:bg-white/10 rounded px-1 text-center font-mono font-bold text-indigo-500 focus:outline-none"
                                                    title="ATR Multiplier (0.5 - 5.0)"
                                                />
                                            )}
                                        </div>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.emaShowSignals !== false}
                                                onChange={() => onSettingsChange({ ...settings, emaShowSignals: !(settings.emaShowSignals !== false) })}
                                                className="w-3 h-3 rounded text-amber-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Cross Signals</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.emaShowConfluence !== false}
                                                onChange={() => onSettingsChange({ ...settings, emaShowConfluence: !(settings.emaShowConfluence !== false) })}
                                                className="w-3 h-3 rounded text-emerald-500"
                                            />
                                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">L2 Confluence</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.emaShowHud !== false}
                                                onChange={() => onSettingsChange({ ...settings, emaShowHud: !(settings.emaShowHud !== false) })}
                                                className="w-3 h-3 rounded text-amber-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Floating HUD</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.emaEnableAlerts)}
                                                onChange={() => onSettingsChange({ ...settings, emaEnableAlerts: !settings.emaEnableAlerts })}
                                                className="w-3 h-3 rounded text-rose-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Touch Alerts</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.emaShowPriceLabels !== false}
                                                onChange={(e) => onSettingsChange({ ...settings, emaShowPriceLabels: e.target.checked })}
                                                className="w-3 h-3 rounded text-brand-primary"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Price Labels</span>
                                        </label>
                                    </div>
                                    {settings.emaCustomColors && Object.keys(settings.emaCustomColors).length > 0 && (
                                        <div className="flex justify-end pt-1">
                                            <button
                                                type="button"
                                                onClick={() => onSettingsChange({ ...settings, emaCustomColors: {} })}
                                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200/80 hover:bg-slate-300/80 dark:bg-white/5 dark:hover:bg-white/10 text-slate-600 dark:text-gray-400 transition-colors cursor-pointer"
                                            >
                                                ↺ Reset Custom Colors
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showBB}
                                    onChange={() => toggleIndicator('showBB')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Bollinger</span>
                            </label>
                            <div className="flex items-center gap-2 bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-slate-200 dark:border-transparent">
                                <div className="flex items-center">
                                    <span className="text-xs text-slate-500 dark:text-gray-400 font-semibold">P:</span>
                                    <input
                                        type="number"
                                        value={settings.bbPeriod}
                                        onChange={(e) => updateSetting('bbPeriod', Number(e.target.value))}
                                        className="w-8 text-xs bg-transparent text-slate-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary"
                                        min={1} max={500}
                                    />
                                </div>
                                <div className="flex items-center border-l border-slate-300 dark:border-white/10 pl-2">
                                    <span className="text-xs text-slate-500 dark:text-gray-400 font-semibold">D:</span>
                                    <input
                                        type="number"
                                        value={settings.bbStdDev}
                                        onChange={(e) => updateSetting('bbStdDev', parseFloat(e.target.value))}
                                        className="w-8 text-xs bg-transparent text-slate-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary"
                                        min={0.1} max={10} step={0.1}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-between p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showRSI}
                                    onChange={() => toggleIndicator('showRSI')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">RSI</span>
                            </label>
                            <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">P:</span>
                                <input
                                    type="number"
                                    value={settings.rsiPeriod}
                                    onChange={(e) => updateSetting('rsiPeriod', Number(e.target.value))}
                                    className="w-10 text-xs bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary"
                                    min={1} max={500}
                                />
                            </div>
                        </div>

                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showMACD}
                                        onChange={() => toggleIndicator('showMACD')}
                                        className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">MACD</span>
                                </label>
                            </div>
                            {settings.showMACD && (
                                <div className="grid grid-cols-3 gap-1 pl-7 text-[10px]">
                                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                        <span className="text-gray-500 dark:text-gray-400 font-medium">F:</span>
                                        <input
                                            type="number"
                                            value={settings.macdFast}
                                            onChange={(e) => updateSetting('macdFast', Number(e.target.value))}
                                            className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary text-center"
                                            min={1} max={100}
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                        <span className="text-gray-500 dark:text-gray-400 font-medium">S:</span>
                                        <input
                                            type="number"
                                            value={settings.macdSlow}
                                            onChange={(e) => updateSetting('macdSlow', Number(e.target.value))}
                                            className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary text-center"
                                            min={1} max={200}
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent">
                                        <span className="text-gray-500 dark:text-gray-400 font-medium">Sig:</span>
                                        <input
                                            type="number"
                                            value={settings.macdSignal}
                                            onChange={(e) => updateSetting('macdSignal', Number(e.target.value))}
                                            className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none focus:text-brand-primary text-center"
                                            min={1} max={100}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showVolume}
                                    onChange={() => toggleIndicator('showVolume')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Volume</span>
                            </label>
                        </div>

                        {/* ── Auto Fibo Pro Section ── */}
                        <div className="flex flex-col bg-gray-50/80 dark:bg-white/[0.02] border border-gray-200 dark:border-white/5 rounded-xl p-2 transition-all">
                            <div className="flex items-center justify-between">
                                <label className="flex items-center cursor-pointer flex-1">
                                    <input
                                        type="checkbox"
                                        checked={settings.showAutoFibo}
                                        onChange={() => toggleIndicator('showAutoFibo')}
                                        className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                    />
                                    <div className="ml-3 flex items-center gap-1.5">
                                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Auto Fibo</span>
                                        <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">PRO</span>
                                    </div>
                                </label>
                                <div className="flex items-center gap-1 bg-white dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-white/10 shadow-sm">
                                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium">LB:</span>
                                    <BufferedNumberInput
                                        value={settings.autoFiboLookback}
                                        min={10}
                                        max={1000}
                                        integer
                                        step={10}
                                        onChange={(val) => updateSetting('autoFiboLookback', val)}
                                        className="w-11 text-xs bg-transparent text-gray-800 dark:text-gray-200 font-bold text-right font-mono focus:outline-none focus:text-brand-primary"
                                        title="Auto Fibo Lookback (10 - 1000 candles · Type or use ↑/↓ arrows)"
                                    />
                                </div>
                            </div>

                            {settings.showAutoFibo && (
                                <div className="mt-2 pt-2 border-t border-gray-200/80 dark:border-white/10 flex flex-col gap-2 pl-1">
                                    {/* Anchor Mode + Pivot Depth + Timeframe */}
                                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                                        <div className="flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10">
                                            <span className="text-gray-500 dark:text-gray-400 font-medium">Mode</span>
                                            <select
                                                value={settings.autoFiboAnchorMode || 'pivot'}
                                                onChange={(e) => onSettingsChange({ ...settings, autoFiboAnchorMode: e.target.value as 'pivot' | 'rolling' })}
                                                className="bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none cursor-pointer"
                                            >
                                                <option value="pivot" className="bg-white dark:bg-gray-900">Pivot</option>
                                                <option value="rolling" className="bg-white dark:bg-gray-900">Rolling</option>
                                            </select>
                                        </div>
                                        <div className={`flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10 ${(settings.autoFiboAnchorMode || 'pivot') === 'rolling' ? 'opacity-40 pointer-events-none' : ''}`}>
                                            <span className="text-gray-500 dark:text-gray-400 font-medium">Depth</span>
                                            <BufferedNumberInput
                                                value={settings.autoFiboPivotDepth ?? 5}
                                                min={2}
                                                max={20}
                                                integer
                                                onChange={(val) => updateSetting('autoFiboPivotDepth', val)}
                                                className="w-7 bg-transparent text-gray-800 dark:text-gray-200 font-bold text-right font-mono focus:outline-none"
                                                title="ZigZag Pivot Confirmation Bars (2 - 20)"
                                            />
                                        </div>
                                        <div className="flex items-center justify-between bg-white dark:bg-white/5 px-1.5 py-1 rounded border border-gray-200 dark:border-white/10">
                                            <span className="text-gray-500 dark:text-gray-400 font-medium">MTF</span>
                                            <select
                                                value={settings.autoFiboTimeframe || 'chart'}
                                                onChange={(e) => onSettingsChange({ ...settings, autoFiboTimeframe: e.target.value })}
                                                className="bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none cursor-pointer"
                                                title="Calculate Auto Fibo on Higher Timeframe"
                                            >
                                                <option value="chart" className="bg-white dark:bg-gray-900">Chart</option>
                                                <option value="5m" className="bg-white dark:bg-gray-900">5m</option>
                                                <option value="15m" className="bg-white dark:bg-gray-900">15m</option>
                                                <option value="1h" className="bg-white dark:bg-gray-900">1h</option>
                                                <option value="4h" className="bg-white dark:bg-gray-900">4h</option>
                                                <option value="1d" className="bg-white dark:bg-gray-900">1d</option>
                                            </select>
                                        </div>
                                    </div>

                                    {/* Presets & Label Align */}
                                    <div className="flex items-center justify-between gap-2 text-[10px]">
                                        <div className="flex items-center gap-1">
                                            {(['all', 'core', 'ote'] as const).map((preset) => {
                                                const active = (settings.autoFiboPreset || 'all') === preset;
                                                return (
                                                    <button
                                                        key={preset}
                                                        type="button"
                                                        onClick={() => onSettingsChange({
                                                            ...settings,
                                                            autoFiboPreset: preset,
                                                            autoFiboShowOteZone: preset === 'ote' ? true : settings.autoFiboShowOteZone,
                                                        })}
                                                        className={`px-1.5 py-0.5 rounded font-bold uppercase transition-colors ${active ? 'bg-indigo-500 text-white' : 'bg-white dark:bg-white/5 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-white/10 hover:text-gray-900 dark:hover:text-white'}`}
                                                    >
                                                        {preset}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <div className="flex items-center gap-1 bg-white dark:bg-white/5 p-0.5 rounded border border-gray-200 dark:border-white/10">
                                            {(['left', 'right'] as const).map((align) => {
                                                const active = (settings.autoFiboLabelAlign || 'left') === align;
                                                return (
                                                    <button
                                                        key={align}
                                                        type="button"
                                                        onClick={() => onSettingsChange({ ...settings, autoFiboLabelAlign: align })}
                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase transition-colors ${active ? 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-400' : 'text-gray-500 dark:text-gray-400'}`}
                                                    >
                                                        {align}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Cloud Opacity Slider */}
                                    <div className="flex items-center gap-2 text-[10px] bg-white dark:bg-white/5 px-2 py-1 rounded border border-gray-200 dark:border-white/10">
                                        <label className="flex items-center gap-1.5 cursor-pointer shrink-0">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowCloud !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowCloud: !(settings.autoFiboShowCloud !== false) })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300 font-semibold">Cloud</span>
                                        </label>
                                        <input
                                            type="range"
                                            min={5}
                                            max={40}
                                            step={1}
                                            disabled={settings.autoFiboShowCloud === false}
                                            value={Math.round((settings.autoFiboCloudOpacity ?? 0.15) * 100)}
                                            onChange={(e) => onSettingsChange({ ...settings, autoFiboCloudOpacity: Number(e.target.value) / 100 })}
                                            className="flex-1 h-1 accent-indigo-500 cursor-pointer disabled:opacity-40"
                                        />
                                        <span className="font-mono font-bold text-gray-600 dark:text-gray-300 w-7 text-right">
                                            {Math.round((settings.autoFiboCloudOpacity ?? 0.15) * 100)}%
                                        </span>
                                    </div>

                                    {/* Feature Toggles Grid */}
                                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowRetracements !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowRetracements: !(settings.autoFiboShowRetracements !== false) })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Retracements</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowExtensions !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowExtensions: !(settings.autoFiboShowExtensions !== false) })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Extensions (TP)</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowGoldenPocket !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowGoldenPocket: !(settings.autoFiboShowGoldenPocket !== false) })}
                                                className="w-3 h-3 rounded text-amber-500"
                                            />
                                            <span className="text-amber-600 dark:text-amber-400 font-semibold">Golden Pocket</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.autoFiboShowOteZone)}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowOteZone: !settings.autoFiboShowOteZone })}
                                                className="w-3 h-3 rounded text-sky-500"
                                            />
                                            <span className="text-sky-600 dark:text-sky-400 font-semibold">ICT OTE Zone</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowConfluence !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowConfluence: !(settings.autoFiboShowConfluence !== false) })}
                                                className="w-3 h-3 rounded text-emerald-500"
                                            />
                                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">L2 Confluence</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowPctDistance !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowPctDistance: !(settings.autoFiboShowPctDistance !== false) })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">% Distance</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.autoFiboCompactLabels)}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboCompactLabels: !settings.autoFiboCompactLabels })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Compact Labels</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={settings.autoFiboShowHud !== false}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboShowHud: !(settings.autoFiboShowHud !== false) })}
                                                className="w-3 h-3 rounded text-indigo-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Floating HUD</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer col-span-2">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(settings.autoFiboEnableAlerts)}
                                                onChange={() => onSettingsChange({ ...settings, autoFiboEnableAlerts: !settings.autoFiboEnableAlerts })}
                                                className="w-3 h-3 rounded text-rose-500"
                                            />
                                            <span className="text-gray-700 dark:text-gray-300">Touch / Breakout Sound Alerts</span>
                                        </label>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex flex-col gap-2 p-2 hover:bg-gray-100/60 dark:hover:bg-white/5 rounded-lg transition-colors group">
                           <div className="flex items-center justify-between">
                            <label className="flex items-center cursor-pointer flex-1">
                                <input
                                    type="checkbox"
                                    checked={settings.showIchimoku}
                                    onChange={() => toggleIndicator('showIchimoku')}
                                    className="w-4 h-4 text-brand-primary bg-white border-gray-300 rounded focus:ring-brand-primary dark:focus:ring-brand-primary dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
                                />
                                <span className="ml-3 text-sm font-semibold text-gray-900 dark:text-gray-100 transition-colors">Ichimoku Cloud</span>
                            </label>
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400">
                                {settings.tenkanPeriod}/{settings.kijunPeriod}/{settings.senkouBPeriod}
                            </span>
                           </div>
                           {settings.showIchimoku && (
                            <div className="flex flex-col gap-2 pl-7 animate-in slide-in-from-top-1 duration-200">
                                {/* Market Profile Presets */}
                                <div className="grid grid-cols-4 gap-1 text-[9px] font-bold">
                                    {[
                                        { id: 'classic' as const, label: 'Classic', t: 9, k: 26, b: 52, d: 26 },
                                        { id: 'crypto' as const, label: 'Crypto', t: 10, k: 30, b: 60, d: 30 },
                                        { id: 'double_crypto' as const, label: 'Swing 2x', t: 20, k: 60, b: 120, d: 30 },
                                        { id: 'scalp' as const, label: 'Scalp', t: 6, k: 13, b: 26, d: 13 },
                                    ].map((preset) => {
                                        const isActivePreset =
                                            settings.tenkanPeriod === preset.t &&
                                            settings.kijunPeriod === preset.k &&
                                            settings.senkouBPeriod === preset.b &&
                                            settings.displacement === preset.d;
                                        return (
                                            <button
                                                key={preset.id}
                                                type="button"
                                                onClick={() => {
                                                    onSettingsChange({
                                                        ...settings,
                                                        ichimokuPreset: preset.id,
                                                        tenkanPeriod: preset.t,
                                                        kijunPeriod: preset.k,
                                                        senkouBPeriod: preset.b,
                                                        displacement: preset.d,
                                                    });
                                                }}
                                                className={`py-1 rounded border transition-colors cursor-pointer ${
                                                    isActivePreset
                                                        ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 border-sky-500/40'
                                                        : 'bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-400 border-transparent hover:border-gray-300 dark:hover:border-white/15'
                                                }`}
                                            >
                                                {preset.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* T / K / B / D Inputs via BufferedNumberInput */}
                                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                                    {[
                                        { label: 'T', key: 'tenkanPeriod' as const, min: 1, max: 100, title: 'Tenkan-sen (Conversion) Period' },
                                        { label: 'K', key: 'kijunPeriod' as const, min: 1, max: 200, title: 'Kijun-sen (Base) Period' },
                                        { label: 'B', key: 'senkouBPeriod' as const, min: 1, max: 400, title: 'Senkou Span B Period' },
                                        { label: 'D', key: 'displacement' as const, min: 1, max: 100, title: 'Cloud / Chikou Displacement' },
                                    ].map((fld) => (
                                        <div key={fld.key} className="flex items-center gap-0.5 bg-gray-100 dark:bg-white/10 px-1.5 py-0.5 rounded border border-gray-200 dark:border-transparent" title={fld.title}>
                                            <span className="text-gray-500 dark:text-gray-400 font-medium">{fld.label}:</span>
                                            <BufferedNumberInput
                                                value={settings[fld.key]}
                                                min={fld.min}
                                                max={fld.max}
                                                integer
                                                onChange={(val) =>
                                                    onSettingsChange({
                                                        ...settings,
                                                        ichimokuPreset: 'custom',
                                                        [fld.key]: val,
                                                    })
                                                }
                                                className="w-full bg-transparent text-gray-800 dark:text-gray-200 font-bold focus:outline-none focus:text-sky-500 text-center"
                                            />
                                        </div>
                                    ))}
                                </div>

                                {/* Cloud Opacity Slider */}
                                <div className="flex items-center gap-2 text-[10px]">
                                    <span className="text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">Cloud</span>
                                    <input
                                        type="range"
                                        min={5}
                                        max={45}
                                        step={1}
                                        disabled={settings.ichimokuShowCloud === false}
                                        value={Math.round((settings.ichimokuCloudOpacity ?? 0.18) * 100)}
                                        onChange={(e) => onSettingsChange({ ...settings, ichimokuCloudOpacity: Number(e.target.value) / 100 })}
                                        className="flex-1 h-1 accent-sky-500 cursor-pointer disabled:opacity-40"
                                    />
                                    <span className="font-mono font-bold text-gray-600 dark:text-gray-300 w-7 text-right">
                                        {Math.round((settings.ichimokuCloudOpacity ?? 0.18) * 100)}%
                                    </span>
                                </div>

                                {/* Feature Toggles Grid */}
                                <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowCloud !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowCloud: !(settings.ichimokuShowCloud !== false) })}
                                            className="w-3 h-3 rounded text-emerald-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">Kumo Cloud</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowTenkan !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowTenkan: !(settings.ichimokuShowTenkan !== false) })}
                                            className="w-3 h-3 rounded text-sky-500"
                                        />
                                        <span className="text-sky-600 dark:text-sky-400 font-semibold">Tenkan</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowKijun !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowKijun: !(settings.ichimokuShowKijun !== false) })}
                                            className="w-3 h-3 rounded text-orange-500"
                                        />
                                        <span className="text-orange-600 dark:text-orange-400 font-semibold">Kijun</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowChikou !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowChikou: !(settings.ichimokuShowChikou !== false) })}
                                            className="w-3 h-3 rounded text-violet-500"
                                        />
                                        <span className="text-violet-600 dark:text-violet-400 font-semibold">Chikou</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowSignals !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowSignals: !(settings.ichimokuShowSignals !== false) })}
                                            className="w-3 h-3 rounded text-emerald-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">TK & Breakout</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowTwists !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowTwists: !(settings.ichimokuShowTwists !== false) })}
                                            className="w-3 h-3 rounded text-sky-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">Kumo Twists</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowPriceTags !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowPriceTags: !(settings.ichimokuShowPriceTags !== false) })}
                                            className="w-3 h-3 rounded text-sky-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">Price Tags</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer" title="Pro plan: L2 Orderbook wall & liquidation magnet confluence">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowConfluence !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowConfluence: !(settings.ichimokuShowConfluence !== false) })}
                                            className="w-3 h-3 rounded text-emerald-500"
                                        />
                                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">L2 Confluence</span>
                                        <span className="text-[8px] px-1 rounded font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">PRO</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={settings.ichimokuShowHud !== false}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuShowHud: !(settings.ichimokuShowHud !== false) })}
                                            className="w-3 h-3 rounded text-indigo-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">Floating HUD</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(settings.ichimokuEnableAlerts)}
                                            onChange={() => onSettingsChange({ ...settings, ichimokuEnableAlerts: !settings.ichimokuEnableAlerts })}
                                            className="w-3 h-3 rounded text-rose-500"
                                        />
                                        <span className="text-gray-700 dark:text-gray-300">Sound Alerts</span>
                                    </label>
                                </div>
                            </div>
                           )}
                        </div>
    </>
));
