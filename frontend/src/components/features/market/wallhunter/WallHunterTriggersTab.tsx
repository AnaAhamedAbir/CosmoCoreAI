import React from 'react';
import { Lock, Target } from 'lucide-react';
import { toast } from 'react-hot-toast';
import type { CustomMLModel } from '@/types';
import { useSettings } from '@/context/SettingsContext';
import { HeatmapSymbolSelector } from '../HeatmapSymbolSelector';
import { GodModeBotTriggerSettings } from '../GodModeBotTriggerSettings';
import { parseIntInput, parseFloatInput, toSafeNumber, toSafeInt } from './wallHunterHelpers';

export interface WallHunterTriggersTabProps {
    form: any;
    setForm: React.Dispatch<React.SetStateAction<any>>;
    handleFormChange: (field: string, value: any) => void;
    symbol: string;
    exchange: string;
    tradingMode: 'spot' | 'futures';
    strategyMode: 'long' | 'short' | 'auto';
    effectiveProxySymbol: string;
    mlModels: CustomMLModel[];
}

export const WallHunterTriggersTab: React.FC<WallHunterTriggersTabProps> = ({
    form,
    setForm,
    handleFormChange,
    symbol,
    exchange,
    tradingMode,
    strategyMode,
    effectiveProxySymbol,
    mlModels,
}) => {
    const { userProfile } = useSettings();
    const isProUser = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );

    return (
                        <div className="animate-fadeIn space-y-2.5">
                            {/* Interactive Trading Session Filter Chips */}
                            <div className="bg-[#04070e]/90 p-2.5 rounded-xl border border-blue-500/25 space-y-2">
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-mono font-black text-blue-300 uppercase tracking-wider">
                                        🕒 Trading Session Filter (UTC)
                                    </span>
                                    <span className="text-[9.5px] font-mono text-gray-400">
                                        {form.tradingSessions.includes('None') ? '24/7 Continuous' : `${form.tradingSessions.length} Selected`}
                                    </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {[
                                        { id: 'None', label: '24/7 All Hours' },
                                        { id: 'Sydney', label: '🇦🇺 Sydney (22–07)' },
                                        { id: 'Tokyo', label: '🇯🇵 Tokyo (00–09)' },
                                        { id: 'London', label: '🇬🇧 London (08–17)' },
                                        { id: 'New York', label: '🇺🇸 NY (13–22)' },
                                        { id: 'Overlap', label: '🔥 LDN+NY (13–17)' }
                                    ].map(session => {
                                        const isActive = form.tradingSessions.includes(session.id);
                                        return (
                                            <button
                                                key={session.id}
                                                type="button"
                                                onClick={() => {
                                                    let updated = [...form.tradingSessions];
                                                    if (!isActive) {
                                                        if (session.id === 'None') updated = ['None'];
                                                        else {
                                                            updated = updated.filter(s => s !== 'None');
                                                            if (!updated.includes(session.id)) updated.push(session.id);
                                                        }
                                                    } else {
                                                        updated = updated.filter(s => s !== session.id);
                                                        if (updated.length === 0) updated = ['None'];
                                                    }
                                                    handleFormChange('tradingSessions', updated);
                                                }}
                                                className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                                    isActive
                                                        ? 'bg-blue-500/25 border-blue-400/60 text-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.2)]'
                                                        : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                                }`}
                                            >
                                                {session.label}
                                            </button>
                                        );
                                    })}

                                    <button
                                        type="button"
                                        onClick={() => {
                                            const hasCustom = form.tradingSessions.some(s => s.startsWith('Custom|'));
                                            let updated = form.tradingSessions.filter(s => !s.startsWith('Custom|'));
                                            if (!hasCustom) {
                                                updated = updated.filter(s => s !== 'None');
                                                updated.push('Custom|00:00-00:00');
                                            } else if (updated.length === 0) {
                                                updated = ['None'];
                                            }
                                            handleFormChange('tradingSessions', updated);
                                        }}
                                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                            form.tradingSessions.some(s => s.startsWith('Custom|'))
                                                ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
                                                : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                        }`}
                                    >
                                        ⏱ Custom UTC
                                    </button>
                                </div>

                                {form.tradingSessions.some(s => s.startsWith('Custom|')) && (
                                    <div className="pt-1 flex items-center gap-2 animate-fadeIn">
                                        <input
                                            type="text"
                                            className="flex-1 bg-[#0a101d] border border-white/15 rounded-lg p-1.5 text-white outline-none focus:border-cyan-400 text-[12px] font-mono"
                                            placeholder="e.g. 14:30-16:00"
                                            value={form.tradingSessions.find(s => s.startsWith('Custom|'))?.split('|')[1] || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                let updated = form.tradingSessions.filter(s => !s.startsWith('Custom|'));
                                                updated.push(`Custom|${val}`);
                                                handleFormChange('tradingSessions', updated);
                                            }}
                                        />
                                        <span className="text-[9.5px] font-mono text-gray-400 shrink-0">HH:MM-HH:MM UTC</span>
                                    </div>
                                )}
                                <p className="text-[9.5px] text-gray-500 leading-tight">
                                    Bot runs while any selected session is active and auto-shuts down with a Telegram alert once all windows end.
                                </p>
                            </div>

                            {/* Triggers remain untouched */}
                            <p className="text-[10px] text-gray-400 uppercase tracking-wider">Select the conditions that will trigger an entry order.</p>

                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableWallTrigger ? 'bg-white/5 border-brand-primary/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableWallTrigger', !form.enableWallTrigger)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableWallTrigger ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWallTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">Orderbook Wall</span>
                                    </div>
                                </div>
                                {form.enableWallTrigger && (
                                    <div className="mt-2.5 pl-0.5 space-y-2.5" onClick={e => e.stopPropagation()}>
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Volume Wall Threshold</label>
                                                <span className="text-[12px] font-mono font-bold text-brand-primary">{form.vol.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0" max="10000000" step="1000" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-brand-primary" value={form.vol} onChange={(e) => setForm({ ...form, vol: parseFloat(e.target.value) || 0 })} />
                                                <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.vol} onChange={(e) => setForm({ ...form, vol: parseFloat(e.target.value) || 0 })} />
                                            </div>
                                        </div>
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5">
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Max Wall Distance (%)</label>
                                                <span className="text-[12px] font-mono font-bold text-brand-primary">{form.maxWallDistancePct}%</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="10.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-brand-primary" value={form.maxWallDistancePct} onChange={(e) => setForm({ ...form, maxWallDistancePct: parseFloat(e.target.value) })} />
                                                <input type="number" min="0.1" max="100" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.maxWallDistancePct} onChange={(e) => setForm({ ...form, maxWallDistancePct: parseFloat(e.target.value) })} />
                                            </div>
                                        </div>

                                        {/* --- NEW: PROXY ORDERBOOK ROUTING --- */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableProxyWall ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableProxyWall', !form.enableProxyWall)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableProxyWall ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableProxyWall ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Proxy Orderbook Routing (Lead-Lag)
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableProxyWall && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div className="space-y-1.5">
                                                        <div className="flex flex-col gap-1 z-[100] relative">
                                                            <HeatmapSymbolSelector
                                                                compact
                                                                exchange={form.proxyExchange}
                                                                symbol={effectiveProxySymbol}
                                                                onExchangeChange={(ex) => handleFormChange('proxyExchange', ex)}
                                                                onSymbolChange={(sym) => handleFormChange('proxySymbol', sym)}
                                                            />
                                                        </div>
                                                        <p className="text-[9px] text-gray-500 italic leading-tight">Detects massive walls on the Proxy Market ({form.proxyExchange}) but executes trades on the Native Asset {form.symbol} ({form.exchange}). Multi-exchange tracking enables institutional arbitrage setups.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* --- NEW: OIB FILTER INTEGRATION --- */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableOibFilter ? 'bg-amber-500/10 border-amber-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableOibFilter', !form.enableOibFilter)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableOibFilter ? 'bg-amber-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableOibFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Orderbook Imbalance (OIB) Filter
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableOibFilter && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Min L2 Dominance</label>
                                                            <span className="text-[12px] font-mono font-bold text-amber-400">{Math.round(form.minOibThreshold * 100)}%</span>
                                                        </div>
                                                        <div className="flex gap-2 items-center">
                                                            <input type="range" min="0.5" max="0.95" step="0.05" className="flex-1 h-1.5 accent-amber-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.minOibThreshold} onChange={(e) => handleFormChange('minOibThreshold', parseFloat(e.target.value) || 0)} />
                                                            <input type="number" min="0.5" max="0.95" step="0.01" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-amber-500 text-center font-mono text-[13px]" value={form.minOibThreshold} onChange={(e) => handleFormChange('minOibThreshold', parseFloat(e.target.value) || 0)} />
                                                        </div>
                                                        <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">Blocks "Trap" entries. Validates if your entry direction controls at least {Math.round(form.minOibThreshold * 100)}% of the Top 10 Limit Order volumes compared to the opposing side.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* CVD ABSORPTION CONFIRMATION */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableAbsorption ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableAbsorption', !form.enableAbsorption)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableAbsorption ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableAbsorption ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        CVD Absorption Meta-Confirmation
                                                        <div className="group relative">
                                                            <svg className="w-3 h-3 text-gray-400 cursor-help" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" /></svg>
                                                            <div className="absolute bottom-full right-0 mb-1.5 w-44 p-2 bg-black border border-white/10 rounded-lg text-[9.5px] text-gray-300 hidden group-hover:block z-50 shadow-xl backdrop-blur-md">
                                                                Triggers ONLY if high market volume (Delta) hits the wall but fails to break it. High probability reversal signal.
                                                            </div>
                                                        </div>
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableAbsorption && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Delta to Absorb ($)</label>
                                                            <span className="text-[12px] font-mono font-bold text-cyan-400">${form.absorptionThreshold.toLocaleString()}</span>
                                                        </div>
                                                        <div className="flex gap-2 items-center">
                                                            <input type="range" min="1000" max="1000000" step="1000" className="flex-1 h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.absorptionThreshold} onChange={(e) => handleFormChange('absorptionThreshold', parseFloat(e.target.value) || 0)} />
                                                            <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-cyan-500 text-center font-mono text-[13px]" value={form.absorptionThreshold} onChange={(e) => handleFormChange('absorptionThreshold', parseFloat(e.target.value) || 0)} />
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Analysis Window (sec)</label>
                                                            <span className="text-[12px] font-mono font-bold text-cyan-400">{form.absorptionWindow}s</span>
                                                        </div>
                                                        <input type="range" min="1" max="60" className="w-full h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.absorptionWindow} onChange={(e) => handleFormChange('absorptionWindow', parseInt(e.target.value))} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* VWAP SD SNIPE TRIGGER */}
                            <div className={`p-2.5 rounded-lg border transition-all ${form.enableVWAPSDSnipe ? 'bg-pink-500/10 border-pink-500/50' : 'bg-black/20 border-white/5'}`}>
                                <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableVWAPSDSnipe', !form.enableVWAPSDSnipe)}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableVWAPSDSnipe ? 'bg-pink-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableVWAPSDSnipe ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                            🎯 VWAP SD Confluence Snipe
                                        </span>
                                    </div>
                                </div>
                                {form.enableVWAPSDSnipe && (
                                    <div className="mt-2 space-y-2 animate-fadeIn">
                                        <p className="text-[9px] text-gray-400 italic">Snipes extremely oversold/overbought prices at the 3rd SD band if an orderbook wall confluence exists.</p>
                                        <div className="flex gap-2">
                                            <div className="flex-1">
                                                <div className="flex justify-between items-end mb-0.5">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Anchor</label>
                                                </div>
                                                <select className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px]" value={form.vwapSDAnchor} onChange={(e) => handleFormChange('vwapSDAnchor', e.target.value)}>
                                                    <option value="Session">Session</option>
                                                    <option value="Daily">Daily</option>
                                                    <option value="Weekly">Weekly</option>
                                                </select>
                                            </div>
                                            <div className="flex-1">
                                                <div className="flex justify-between items-end mb-0.5">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Multiplier</label>
                                                    <span className="text-[11px] font-mono text-pink-400">{form.vwapSDMultiplier}x</span>
                                                </div>
                                                <input type="number" min="1.0" max="5.0" step="0.1" className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px] font-mono text-center" value={form.vwapSDMultiplier} onChange={(e) => handleFormChange('vwapSDMultiplier', parseFloat(e.target.value))} />
                                            </div>
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-end mb-0.5">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Confluence Wall ($)</label>
                                                <span className="text-[11px] font-mono text-pink-400">${form.vwapSDMinWall.toLocaleString()}</span>
                                            </div>
                                            <input type="number" step="1000" className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px] font-mono text-center" value={form.vwapSDMinWall} onChange={(e) => handleFormChange('vwapSDMinWall', parseInt(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ICEBERG / HIDDEN WALL TRIGGER */}
                            <div className={`p-2.5 rounded-lg border transition-all ${form.enableIcebergTrigger ? 'bg-purple-500/10 border-purple-500/50' : 'bg-black/20 border-white/5'}`}>
                                <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableIcebergTrigger', !form.enableIcebergTrigger)}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableIcebergTrigger ? 'bg-purple-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableIcebergTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                            💎 Iceberg / Hidden Wall Trigger
                                            <div className="group relative">
                                                <svg className="w-3 h-3 text-gray-400 cursor-help" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" /></svg>
                                                <div className="absolute bottom-full right-0 mb-1.5 w-44 p-2 bg-black border border-white/10 rounded-lg text-[9.5px] text-gray-300 hidden group-hover:block z-50 shadow-xl backdrop-blur-md">
                                                    Detects hidden institutional limit orders ("Reloading Walls") by correlating high trade tape volume against persistent orderbook depth. Bypasses standard volume rules for highest-priority entry.
                                                </div>
                                            </div>
                                        </span>
                                    </div>
                                    {form.enableIcebergTrigger && (
                                        <span className="text-[9px] font-bold text-purple-400 bg-purple-500/20 px-1.5 py-0.5 rounded-full">HIGH PRIORITY</span>
                                    )}
                                </div>
                                {form.enableIcebergTrigger && (
                                    <div className="mt-2 space-y-2 animate-fadeIn">
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Absorbed Volume ($)</label>
                                                <span className="text-[12px] font-mono font-bold text-purple-400">${form.icebergMinAbsorbedVol.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="5000" max="2000000" step="5000" className="flex-1 h-1.5 accent-purple-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.icebergMinAbsorbedVol} onChange={(e) => handleFormChange('icebergMinAbsorbedVol', parseFloat(e.target.value) || 0)} />
                                                <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-purple-500 text-center font-mono text-[13px]" value={form.icebergMinAbsorbedVol} onChange={(e) => handleFormChange('icebergMinAbsorbedVol', parseFloat(e.target.value) || 0)} />
                                            </div>
                                            <p className="text-[9px] text-gray-500 mt-0.5">Total trade $ that must hit a price level before confirming the hidden wall.</p>
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Detection Window (sec)</label>
                                                <span className="text-[12px] font-mono font-bold text-purple-400">{form.icebergTimeWindowSecs}s</span>
                                            </div>
                                            <input type="range" min="2" max="60" step="1" className="w-full h-1.5 accent-purple-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.icebergTimeWindowSecs} onChange={(e) => handleFormChange('icebergTimeWindowSecs', parseInt(e.target.value))} />
                                            <p className="text-[9px] text-gray-500 mt-0.5">Rolling time window to accumulate and analyse trade tape data.</p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <GodModeBotTriggerSettings
                                enableGodModeEntryTrigger={form.enableGodModeEntryTrigger}
                                godModeLongThreshold={form.godModeLongThreshold}
                                godModeShortThreshold={form.godModeShortThreshold}
                                onChange={handleFormChange}
                            />

                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableLiqTrigger ? 'bg-rose-500/5 border-rose-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableLiqTrigger', !form.enableLiqTrigger)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableLiqTrigger ? 'bg-rose-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableLiqTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">Liquidation Sniping</span>
                                    </div>
                                </div>
                                {form.enableLiqTrigger && (
                                    <div className="mt-2.5 pl-0.5 space-y-2.5" onClick={e => e.stopPropagation()}>
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5 space-y-1.5">
                                            <div className="flex justify-between items-center text-[10px] font-bold text-gray-400 uppercase">
                                                <span>Target Liquidation Side</span>
                                            </div>
                                            <div className="flex bg-black/40 rounded-lg p-0.5 border border-white/10">
                                                <button onClick={() => handleFormChange('liqTargetSide', 'auto')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'auto' ? 'bg-brand-primary text-white' : 'text-gray-500 hover:text-white'}`}>Auto</button>
                                                <button onClick={() => handleFormChange('liqTargetSide', 'long')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'long' ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-white'}`}>Long (Dump)</button>
                                                <button onClick={() => handleFormChange('liqTargetSide', 'short')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'short' ? 'bg-green-500 text-white' : 'text-gray-500 hover:text-white'}`}>Short (Pump)</button>
                                            </div>
                                            <p className="text-[9px] text-gray-500 italic mt-0.5 leading-tight">Auto: Normal mode snipes Short liqs (pumps). Accumulate Mode snipes Long liqs (dumps).</p>
                                        </div>

                                        <div className={form.followBtcLiq ? 'opacity-30 pointer-events-none grayscale transition-all' : 'transition-all'}>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Local Asset Liq. Threshold ($) {form.followBtcLiq && '(Ignored)'}</label>
                                                <span className="text-[12px] font-mono font-bold text-rose-500">${form.liqThreshold.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input
                                                    type="range"
                                                    min="1000"
                                                    max="1000000"
                                                    step="1000"
                                                    className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer accent-rose-500 bg-white/10"
                                                    value={form.liqThreshold}
                                                    disabled={form.followBtcLiq}
                                                    onChange={(e) => setForm({ ...form, liqThreshold: parseFloat(e.target.value) || 0 })}
                                                />
                                                <input
                                                    type="number"
                                                    min="0"
                                                    className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-rose-500 text-center font-mono text-[13px]"
                                                    value={form.liqThreshold}
                                                    disabled={form.followBtcLiq}
                                                    onChange={(e) => setForm({ ...form, liqThreshold: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>

                                        {/* BTC Follower */}
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5 space-y-2">
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('followBtcLiq', !form.followBtcLiq)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.followBtcLiq ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.followBtcLiq ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider">Follow BTC Liquidation Flux</span>
                                                </div>
                                            </div>
                                            {form.followBtcLiq && (
                                                <div className="animate-fadeIn pt-0.5">
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase">BTC Threshold ($)</label>
                                                        <span className="text-[12px] font-mono font-bold text-orange-400">${form.btcLiqThreshold.toLocaleString()}</span>
                                                    </div>
                                                    <div className="flex gap-2 items-center">
                                                        <input type="range" min="10000" max="5000000" step="10000" className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer accent-orange-500 bg-white/10" value={form.btcLiqThreshold} onChange={(e) => handleFormChange('btcLiqThreshold', parseFloat(e.target.value))} />
                                                        <input type="number" step="10000" className="w-20 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.btcLiqThreshold} onChange={(e) => handleFormChange('btcLiqThreshold', parseFloat(e.target.value))} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Cascade & Dynamic */}
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableLiqCascade ? 'border-rose-500/30 bg-rose-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableLiqCascade', !form.enableLiqCascade)}>
                                                <span className="text-[10px] font-bold text-white uppercase block mb-1">Cascade Detection</span>
                                                {form.enableLiqCascade ? (
                                                    <div onClick={e => e.stopPropagation()}>
                                                        <div className="flex justify-between text-[10px] mb-1">
                                                            <span className="text-gray-400">WINDOW</span>
                                                            <span className="text-rose-400 font-mono">{form.liqCascadeWindow}s</span>
                                                        </div>
                                                        <input type="range" min="1" max="60" className="w-full h-1 accent-rose-500" value={form.liqCascadeWindow} onChange={(e) => handleFormChange('liqCascadeWindow', parseInt(e.target.value))} />
                                                    </div>
                                                ) : (
                                                    <span className="text-[9px] text-gray-500">Enable to detect liquidations in series</span>
                                                )}
                                            </div>

                                            <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableDynamicLiq ? 'border-cyan-500/30 bg-cyan-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableDynamicLiq', !form.enableDynamicLiq)}>
                                                <span className="text-[10px] font-bold text-white uppercase block mb-1">Dynamic Adapt</span>
                                                {form.enableDynamicLiq ? (
                                                    <div onClick={e => e.stopPropagation()}>
                                                        <div className="flex justify-between text-[10px] mb-1">
                                                            <span className="text-gray-400">MULT</span>
                                                            <span className="text-cyan-400 font-mono">{form.dynamicLiqMultiplier}x</span>
                                                        </div>
                                                        <input type="range" min="0.5" max="5.0" step="0.1" className="w-full h-1 accent-cyan-500" value={form.dynamicLiqMultiplier} onChange={(e) => handleFormChange('dynamicLiqMultiplier', parseFloat(e.target.value))} />
                                                    </div>
                                                ) : (
                                                    <span className="text-[9px] text-gray-500">Auto-adjust threshold based on volatility</span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Imbalance Filter for Liquidation */}
                                        <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableObImbalance ? 'border-amber-500/30 bg-amber-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableObImbalance', !form.enableObImbalance)}>
                                            <div className="flex justify-between items-center mb-1">
                                                <span className="text-[10px] font-bold text-white uppercase">Bid/Ask Imbalance Filter</span>
                                                {form.enableObImbalance && <span className="text-[12px] font-mono font-bold text-amber-500">{form.obImbalanceRatio}x</span>}
                                            </div>
                                            {form.enableObImbalance && (
                                                <div onClick={e => e.stopPropagation()} className="animate-fadeIn">
                                                    <input type="range" min="1.1" max="10.0" step="0.1" className="w-full h-1.5 accent-amber-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.obImbalanceRatio} onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic">Only trigger if orderbook also shows {form.obImbalanceRatio}x imbalance.</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- L2 MACHINE LEARNING FILTER --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableMlFilter ? 'bg-blue-500/5 border-blue-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableMlFilter', !form.enableMlFilter)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableMlFilter ? 'bg-blue-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableMlFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableMlFilter ? 'bg-blue-500/20 text-blue-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">L2 Machine Learning Filter</h4>
                                                <p className="text-[10px] text-gray-400">Validate Orderbook Walls with Pre-Trained AI Models</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableMlFilter && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="bg-black/40 p-2.5 rounded-lg border border-blue-500/20">
                                            <label className="text-[10px] font-bold text-blue-400 uppercase mb-1 flex items-center gap-2">
                                                Select L2 Trained Model
                                            </label>
                                            {mlModels.length === 0 ? (
                                                <p className="text-[12px] text-gray-500 italic">No models found in Registry. Train an AI model first.</p>
                                            ) : (
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-blue-500 text-[13px] font-bold"
                                                    value={form.mlModelId}
                                                    onChange={(e) => handleFormChange('mlModelId', e.target.value)}
                                                >
                                                    <option value="" disabled>-- Select a Model --</option>
                                                    {mlModels.map(m => (
                                                        <option key={m.id} value={m.id}>
                                                            {m.name} ({m.modelType}) - v{m.versions?.find(v => v.id === m.activeVersionId)?.version || '1.0'}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}

                                            {/* ML Execution Mode Selector */}
                                            <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                <div className="flex justify-between items-center mb-1.5">
                                                    <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                        Execution Mode
                                                    </label>
                                                </div>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    <div
                                                        className={`p-1.5 rounded-lg cursor-pointer border text-center transition-all ${form.mlExecutionMode === 'basic' ? 'bg-blue-500/20 border-blue-500/50 text-blue-400' : 'bg-black/40 border-white/10 text-gray-400 hover:border-white/20'}`}
                                                        onClick={() => handleFormChange('mlExecutionMode', 'basic')}
                                                    >
                                                        <p className="text-[11px] font-bold uppercase">Signal Only</p>
                                                        <p className="text-[9px] mt-0.5 opacity-70 leading-tight">Bot handles SL/TP based on Spread/Wick config.</p>
                                                    </div>
                                                    <div
                                                        className={`p-1.5 rounded-lg cursor-pointer border text-center transition-all ${form.mlExecutionMode === 'advanced' ? 'bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-400 shadow-[0_0_10px_rgba(217,70,239,0.2)]' : 'bg-black/40 border-white/10 text-gray-400 hover:border-white/20'}`}
                                                        onClick={() => handleFormChange('mlExecutionMode', 'advanced')}
                                                    >
                                                        <p className="text-[11px] font-bold uppercase">Dynamic Setup</p>
                                                        <p className="text-[9px] mt-0.5 opacity-70 leading-tight">AI enforces optimal SL/TP directly from Multi-Output models or falls back to ATR/Confidence rules.</p>
                                                    </div>
                                                </div>
                                            </div>

                                            {(tradingMode === 'spot' ? strategyMode !== 'short' : form.positionDirection !== 'short') && (
                                                <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                    <div className="flex justify-between items-center mb-1">
                                                        <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                            Bullish Probability Threshold
                                                        </label>
                                                        <span className="text-[12px] font-mono text-blue-400">{(form.mlBullishThreshold * 100).toFixed(0)}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="0.1" max="0.9" step="0.01"
                                                        value={form.mlBullishThreshold}
                                                        onChange={(e) => handleFormChange('mlBullishThreshold', parseFloat(e.target.value))}
                                                        className="w-full accent-blue-500"
                                                    />
                                                    <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">
                                                        Lowering this (e.g. 0.40) makes the bot take Longs more easily. Higher (e.g. 0.60) makes it stricter. Defaults to 0.50.
                                                    </p>
                                                </div>
                                            )}

                                            {(tradingMode === 'spot' ? strategyMode === 'short' : form.positionDirection !== 'long') && (
                                                <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                    <div className="flex justify-between items-center mb-1">
                                                        <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                            Bearish Probability Threshold
                                                        </label>
                                                        <span className="text-[12px] font-mono text-fuchsia-400">{(form.mlBearishThreshold * 100).toFixed(0)}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="0.1" max="0.9" step="0.01"
                                                        value={form.mlBearishThreshold}
                                                        onChange={(e) => handleFormChange('mlBearishThreshold', parseFloat(e.target.value))}
                                                        className="w-full accent-fuchsia-500"
                                                    />
                                                    <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">
                                                        Higher this (e.g. 0.60) makes the bot take Shorts more easily. Lower (e.g. 0.40) makes it stricter. Defaults to 0.50.
                                                    </p>
                                                </div>
                                            )}

                                            <p className="text-[9px] text-gray-500 mt-1.5 italic leading-tight">
                                                When enabled, the WallHunter will extract L2 state features (Bids/Asks, Imbalance, Spread) and pass them to your Custom AI. It will only fire if the AI predicts "BULLISH" for Longs or "BEARISH" for Shorts. This is the ultimate defense against spoofed walls.
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- UT BOT ALERTS INTEGRATION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableUtBot ? 'bg-fuchsia-500/5 border-fuchsia-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableUtBot', !form.enableUtBot)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableUtBot ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableUtBot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableUtBot ? 'bg-fuchsia-500/20 text-fuchsia-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">UT Bot Alerts (PineScript)</h4>
                                                <p className="text-[10px] text-gray-400">Advanced algorithmic signals based on ATR and RMA</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableUtBot && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="grid grid-cols-2 gap-2 mb-2.5">
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableUtTrendFilter ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrendFilter', !form.enableUtTrendFilter)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Trend Filter</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtTrendFilter ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableUtEntryTrigger ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtEntryTrigger', !form.enableUtEntryTrigger)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Entry Trigger</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtEntryTrigger ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between col-span-2 ${form.enableUtTrailingSl ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrailingSl', !form.enableUtTrailingSl)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Dynamic Trailing SL</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtTrailingSl ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                        </div>

                                        {form.enableUtEntryTrigger && (
                                            <div className="mb-2.5 animate-fadeIn">
                                                <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableUtTrendUnlockMode ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrendUnlockMode', !form.enableUtTrendUnlockMode)}>
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[11px] font-bold text-white uppercase flex items-center gap-1.5">
                                                            <svg className="w-3.5 h-3.5 text-fuchsia-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                                                            Trend Unlock Mode
                                                        </p>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableUtTrendUnlockMode ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableUtTrendUnlockMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    <p className="text-[10px] text-gray-400 mt-1">Unlocks multiple execution signals during an active UT Bot trend after the initial crossover. Recommended for Wave Riding along Orderbook Walls.</p>
                                                </div>
                                            </div>
                                        )}

                                        {(form.enableUtTrendFilter || form.enableUtEntryTrigger || form.enableUtTrailingSl) && (
                                            <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-fuchsia-500/20">
                                                <div className="col-span-2">
                                                    <label className="text-[10px] font-bold text-fuchsia-400 uppercase mb-1 block">UT Timeframe</label>
                                                    <select
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center"
                                                        value={form.utBotTimeframe}
                                                        onChange={(e) => handleFormChange('utBotTimeframe', e.target.value)}
                                                    >
                                                        <option value="1m">1 Minute</option>
                                                        <option value="3m">3 Minutes</option>
                                                        <option value="5m">5 Minutes</option>
                                                        <option value="15m">15 Minutes</option>
                                                        <option value="30m">30 Minutes</option>
                                                        <option value="1h">1 Hour</option>
                                                        <option value="4h">4 Hours</option>
                                                        <option value="1d">1 Day</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Sensitivity (Key)</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.utBotSensitivity}
                                                        onChange={(e) => handleFormChange('utBotSensitivity', parseFloat(e.target.value))}
                                                        min={0.1}
                                                        step={0.1}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Period</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.utBotAtrPeriod}
                                                        onChange={(e) => handleFormChange('utBotAtrPeriod', parseInt(e.target.value))}
                                                        min={1}
                                                        step={1}
                                                    />
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between bg-white/5 p-1.5 rounded-lg cursor-pointer hover:bg-white/10 transition-colors" onClick={() => handleFormChange('utBotUseHeikinAshi', !form.utBotUseHeikinAshi)}>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider">Use Heikin Ashi Candles</span>
                                                    <div className={`w-8 h-4 rounded-full p-0.5 flex items-center ${form.utBotUseHeikinAshi ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.utBotUseHeikinAshi ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {form.enableUtEntryTrigger && (
                                            <div className="mt-2.5 bg-black/40 border border-fuchsia-500/20 rounded-lg p-2.5 shadow-lg animate-fadeIn">
                                                <h5 className="text-[11px] font-black text-fuchsia-400 uppercase tracking-widest mb-2 border-b border-fuchsia-500/20 pb-1.5">Entry Fakeout Protection</h5>

                                                <div className="space-y-2.5">
                                                    <div className="flex items-center justify-between cursor-pointer group" onClick={() => handleFormChange('utBotCandleClose', !form.utBotCandleClose)}>
                                                        <div>
                                                            <span className="text-[10px] font-bold text-gray-200 uppercase block tracking-wider">Wait for Candle Close</span>
                                                            <span className="text-[9px] text-gray-500 block">Wait until timeframe candle fully prints</span>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.utBotCandleClose ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.utBotCandleClose ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>

                                                    {!form.utBotCandleClose && (
                                                        <div className="animate-fadeIn bg-black/20 p-2 rounded-lg border border-white/5">
                                                            <div className="flex justify-between items-center mb-1">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">Sustain Validation</span>
                                                                <span className="text-[12px] font-mono font-bold text-fuchsia-400">{form.utBotValidationSecs}s</span>
                                                            </div>
                                                            <input type="range" min="0" max="300" step="5" className="w-full h-1.5 accent-fuchsia-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.utBotValidationSecs} onChange={(e) => handleFormChange('utBotValidationSecs', parseInt(e.target.value))} />
                                                            <span className="text-[9px] text-gray-500 block mt-1 leading-tight">Wait time before executing to ensure signal doesn't vanish. Set to 0 for instant execution.</span>
                                                        </div>
                                                    )}

                                                    <div className="flex items-center justify-between cursor-pointer group pt-2 border-t border-white/10" onClick={() => handleFormChange('utBotRetestSnipe', !form.utBotRetestSnipe)}>
                                                        <div>
                                                            <span className="text-[10px] font-bold text-gray-200 uppercase block tracking-wider flex items-center gap-1.5">
                                                                Retest Snipe Limit
                                                                <span className="bg-fuchsia-500/20 text-fuchsia-400 text-[9px] px-1 py-0.5 rounded">Pro</span>
                                                            </span>
                                                            <span className="text-[9px] text-gray-500 block">Place Limit order exactly at UT Support/Resistance</span>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.utBotRetestSnipe ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.utBotRetestSnipe ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* --- MODULAR SUPERTREND INTEGRATION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableSupertrendBot ? 'bg-sky-500/5 border-sky-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableSupertrendBot', !form.enableSupertrendBot)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableSupertrendBot ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableSupertrendBot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableSupertrendBot ? 'bg-sky-500/20 text-sky-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Supertrend (PineScript)</h4>
                                                <p className="text-[10px] text-gray-400">Trend following signals based on ATR</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableSupertrendBot && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="grid grid-cols-2 gap-2 mb-2.5">
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendTrendFilter ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrendFilter', !form.enableSupertrendTrendFilter)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Trend Filter</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendTrendFilter ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendEntryTrigger ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendEntryTrigger', !form.enableSupertrendEntryTrigger)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Entry Trigger</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendEntryTrigger ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendTrailingSl ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrailingSl', !form.enableSupertrendTrailingSl)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Dynamic Trailing SL</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendTrailingSl ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableSupertrendExit ? 'bg-red-500/20 border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.15)]' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendExit', !form.enableSupertrendExit)}>
                                                <div className="flex items-center justify-between">
                                                    <p className="text-[11px] font-bold text-white uppercase">Reversal Dual-Exit</p>
                                                    <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendExit ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.8)]' : 'bg-gray-600'}`}></div>
                                                </div>
                                                <p className="text-[9px] text-gray-400 mt-0.5 leading-tight">Fallback to Market if Post-Only Exit unfills in time.</p>
                                            </div>
                                        </div>

                                        {form.enableSupertrendExit && (
                                            <div className="mb-2.5 animate-fadeIn bg-red-500/5 p-2 rounded-lg border border-red-500/20">
                                                <div className="flex justify-between items-end mb-1">
                                                    <label className="text-[10px] font-bold text-red-400 uppercase tracking-wider flex justify-between w-full">
                                                        <span>Maker-to-Taker Exit Timeout</span>
                                                        <span className="text-[12px] font-mono text-white">{form.supertrendExitTimeout} Sec</span>
                                                    </label>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="1"
                                                    max="60"
                                                    step="1"
                                                    className="w-full h-1.5 accent-red-500 bg-white/10 rounded-lg appearance-none cursor-pointer"
                                                    value={form.supertrendExitTimeout}
                                                    onChange={(e) => handleFormChange('supertrendExitTimeout', parseInt(e.target.value))}
                                                />
                                            </div>
                                        )}

                                        {form.enableSupertrendEntryTrigger && (
                                            <div className="mb-2.5 animate-fadeIn">
                                                <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableSupertrendTrendUnlockMode ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrendUnlockMode', !form.enableSupertrendTrendUnlockMode)}>
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[11px] font-bold text-white uppercase flex items-center gap-1.5">
                                                            <svg className="w-3.5 h-3.5 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                                                            Trend Unlock Mode
                                                        </p>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableSupertrendTrendUnlockMode ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableSupertrendTrendUnlockMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    <p className="text-[10px] text-gray-400 mt-1">Unlocks multiple execution signals during an active Supertrend trend after the initial crossover. Recommended for Wave Riding along Orderbook Walls.</p>
                                                </div>
                                            </div>
                                        )}

                                        {(form.enableSupertrendTrendFilter || form.enableSupertrendEntryTrigger || form.enableSupertrendTrailingSl) && (
                                            <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-sky-500/20">
                                                <div className="col-span-2">
                                                    <label className="text-[10px] font-bold text-sky-400 uppercase mb-1 block">Supertrend Timeframe</label>
                                                    <select
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center"
                                                        value={form.supertrendTimeframe}
                                                        onChange={(e) => handleFormChange('supertrendTimeframe', e.target.value)}
                                                    >
                                                        <option value="1m">1 Minute</option>
                                                        <option value="3m">3 Minutes</option>
                                                        <option value="5m">5 Minutes</option>
                                                        <option value="15m">15 Minutes</option>
                                                        <option value="30m">30 Minutes</option>
                                                        <option value="1h">1 Hour</option>
                                                        <option value="4h">4 Hours</option>
                                                        <option value="1d">1 Day</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Period</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.supertrendPeriod}
                                                        onChange={(e) => handleFormChange('supertrendPeriod', parseInt(e.target.value))}
                                                        min={1}
                                                        step={1}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Multiplier</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.supertrendMultiplier}
                                                        onChange={(e) => handleFormChange('supertrendMultiplier', parseFloat(e.target.value))}
                                                        min={0.1}
                                                        step={0.1}
                                                    />
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between bg-white/5 p-1.5 rounded-lg cursor-pointer hover:bg-white/10 transition-colors mt-1 border-t border-white/10" onClick={() => handleFormChange('supertrendCandleClose', !form.supertrendCandleClose)}>
                                                    <div>
                                                        <span className="text-[10px] font-black text-white uppercase tracking-wider block">Wait for Candle Close</span>
                                                        <span className="text-[9px] text-gray-500 block">Wait until timeframe candle fully prints</span>
                                                    </div>
                                                    <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.supertrendCandleClose ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.supertrendCandleClose ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* --- SMART WICK S/R MODULE --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableWickSr ? 'bg-emerald-500/5 border-emerald-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableWickSr', !form.enableWickSr)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableWickSr ? 'bg-emerald-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWickSr ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableWickSr ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/5 text-gray-500'}`}>
                                                <span className="text-[15px]">🔥</span>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Smart Support/Resistance</h4>
                                                <p className="text-[10px] text-gray-400">Institutional Wick Rejection Confluence</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableWickSr && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        {/* Modes Selection */}
                                        <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                                            {[
                                                { id: 'bounce', label: 'Bounce', color: 'text-emerald-400', border: 'border-emerald-500/50', bg: 'bg-emerald-500/20' },
                                                { id: 'breakout', label: 'Breakout', color: 'text-blue-400', border: 'border-blue-500/50', bg: 'bg-blue-500/20' },
                                                { id: 'sweep', label: 'Liq Sweep', color: 'text-orange-400', border: 'border-orange-500/50', bg: 'bg-orange-500/20' },
                                                { id: 'retest', label: 'Retest', color: 'text-cyan-400', border: 'border-cyan-500/50', bg: 'bg-cyan-500/20' }
                                            ].map(mode => {
                                                const isSelected = form.wickSrModes.includes(mode.id);
                                                return (
                                                    <div key={mode.id}
                                                        className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${isSelected ? `${mode.bg} ${mode.border}` : 'bg-black/20 border-white/10'}`}
                                                        onClick={() => {
                                                            const newModes = isSelected
                                                                ? form.wickSrModes.filter(m => m !== mode.id)
                                                                : [...form.wickSrModes, mode.id];
                                                            handleFormChange('wickSrModes', newModes.length ? newModes : ['bounce']);
                                                        }}
                                                    >
                                                        <p className="text-[10px] font-bold text-white uppercase">{mode.label}</p>
                                                        <div className={`w-2 h-2 rounded-full ${isSelected ? mode.color.replace('text-', 'bg-') + ' shadow-[0_0_10px_currentColor]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-emerald-500/20">
                                            <div className="col-span-2">
                                                <label className="text-[10px] font-bold text-emerald-400 uppercase mb-1 block">Calculation Timeframe</label>
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-emerald-500 text-[13px] font-bold text-center"
                                                    value={form.wickSrTimeframe}
                                                    onChange={(e) => handleFormChange('wickSrTimeframe', e.target.value)}
                                                >
                                                    <option value="1m">1 Minute</option>
                                                    <option value="5m">5 Minutes</option>
                                                    <option value="15m">15 Minutes (Strong)</option>
                                                    <option value="1h">1 Hour (Ultra)</option>
                                                    <option value="4h">4 Hours</option>
                                                    <option value="1d">1 Day</option>
                                                </select>
                                            </div>

                                            {form.wickSrModes.includes('sweep') && (
                                                <div className="col-span-2 bg-orange-500/5 p-2 rounded-lg border border-orange-500/20">
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-orange-400 uppercase">Sweep Fakeout Tolerance</label>
                                                        <span className="text-[12px] font-mono font-bold text-white">{form.wickSrSweepThreshold} Candles</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="1" max="10" step="1"
                                                        className="w-full h-1.5 accent-orange-500 bg-white/10 rounded-lg cursor-pointer appearance-none"
                                                        value={form.wickSrSweepThreshold}
                                                        onChange={(e) => handleFormChange('wickSrSweepThreshold', parseInt(e.target.value))}
                                                    />
                                                </div>
                                            )}

                                            <div className="col-span-2 grid grid-cols-2 gap-2 pt-1.5 border-t border-white/10">
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">LB</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrLookback} onChange={(e) => handleFormChange('wickSrLookback', parseInt(e.target.value))} min={50} max={1000} step={10} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Min</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrMinTouches} onChange={(e) => handleFormChange('wickSrMinTouches', parseInt(e.target.value) || 3)} min={2} max={50} step={1} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">ATR P</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrAtrPeriod} onChange={(e) => handleFormChange('wickSrAtrPeriod', parseInt(e.target.value))} min={1} step={1} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">ATRx</label>
                                                    <input type="number" step="0.1" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrAtrMultiplier} onChange={(e) => handleFormChange('wickSrAtrMultiplier', parseFloat(e.target.value))} min={0.1} />
                                                </div>
                                            </div>

                                            {/* OIB Confluence integration */}
                                            <div className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.enableWickSrOib ? 'bg-amber-500/10 border border-amber-500/30' : 'bg-white/5 border border-white/10'}`} onClick={() => handleFormChange('enableWickSrOib', !form.enableWickSrOib)}>
                                                <div>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider block text-amber-400">Orderbook Flow Confluence</span>
                                                    <span className="text-[9px] text-gray-500 block">Require OIB filter verification on entry</span>
                                                </div>
                                                <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableWickSrOib ? 'bg-amber-500' : 'bg-gray-700'}`}>
                                                    <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWickSrOib ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>

                                            {/* Dynamic TP Level-to-Level */}
                                            <div className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.enableDynamicWickTp ? 'bg-cyan-500/10 border border-cyan-500/30' : 'bg-white/5 border border-white/10'}`} onClick={() => handleFormChange('enableDynamicWickTp', !form.enableDynamicWickTp)}>
                                                <div>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider block text-cyan-400">🎯 Dynamic TP (Level-to-Level)</span>
                                                    <span className="text-[9px] text-gray-500 block">Ignore fixed spread. Use next SR zone as TP target</span>
                                                </div>
                                                <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableDynamicWickTp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                    <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableDynamicWickTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>

                                            {/* Front-Run % input shown only when Dynamic TP is ON */}
                                            {form.enableDynamicWickTp && (
                                                <div className="col-span-2 flex items-center justify-between p-1.5 rounded-lg bg-cyan-500/5 border border-cyan-500/20">
                                                    <div>
                                                        <span className="text-[10px] font-black text-white uppercase tracking-wider block text-cyan-300">TP Front-Run %</span>
                                                        <span className="text-[9px] text-gray-500 block">Take profit this % before the zone (0 = exactly at zone)</span>
                                                    </div>
                                                    <input
                                                        type="number"
                                                        className="w-16 bg-[#000000] border border-cyan-500/30 rounded-lg p-1 text-cyan-300 outline-none focus:border-cyan-400 text-[13px] font-bold text-center font-mono"
                                                        value={form.dynamicTpFrontrunPct}
                                                        onChange={(e) => handleFormChange('dynamicTpFrontrunPct', parseFloat(e.target.value) || 0)}
                                                        min={0} max={5} step={0.05}
                                                        placeholder="0.0"
                                                    />
                                                </div>
                                            )}

                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Auto Trading Zone & Breakout/Breakdown Strategy Card */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableTradingZone ? 'bg-indigo-500/10 border-indigo-500/40' : 'bg-white/5 border-white/10 hover:border-indigo-500/30'}`}>
                                <div
                                    className="flex items-center justify-between"
                                    onClick={() => {
                                        if (!form.enableTradingZone && !isProUser) {
                                            toast.error('Auto Trading Zone & Breakout Bot requires a Pro or Enterprise plan.');
                                            return;
                                        }
                                        handleFormChange('enableTradingZone', !form.enableTradingZone);
                                    }}
                                >
                                    <div className="flex items-center gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableTradingZone ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white/5 text-gray-500'}`}>
                                            <span className="text-sm">🎯</span>
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Auto Trading Zone &amp; Breakout</h4>
                                                <span className={`inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded font-bold border ${isProUser ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                                    {!isProUser && <Lock className="w-2.5 h-2.5" />}
                                                    PRO
                                                </span>
                                            </div>
                                            <p className="text-[10px] text-gray-400">24/7 auto-trade Breakouts, Breakdowns &amp; Fakeout Traps</p>
                                        </div>
                                    </div>
                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 ${form.enableTradingZone ? 'bg-indigo-500' : 'bg-gray-700'} ${!isProUser && !form.enableTradingZone ? 'opacity-50' : ''}`}>
                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTradingZone ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                    </div>
                                </div>

                                {form.enableTradingZone && (
                                    <div className="mt-2.5 pt-2.5 border-t border-white/10 grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Timeframe</label>
                                            <select
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneTimeframe}
                                                onChange={(e) => handleFormChange('tradingZoneTimeframe', e.target.value)}
                                            >
                                                {['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d'].map((tf) => (
                                                    <option key={tf} value={tf}>{tf}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Sensitivity</label>
                                            <select
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-bold outline-none focus:border-indigo-400 capitalize"
                                                value={form.tradingZoneSensitivity}
                                                onChange={(e) => handleFormChange('tradingZoneSensitivity', e.target.value as 'tight' | 'balanced' | 'wide')}
                                            >
                                                <option value="tight">Tight</option>
                                                <option value="balanced">Balanced</option>
                                                <option value="wide">Wide</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Lookback Bars</label>
                                            <input
                                                type="number"
                                                min={20}
                                                max={500}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneLookback}
                                                onChange={(e) => handleFormChange('tradingZoneLookback', parseIntInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneLookback', Math.max(20, Math.min(500, toSafeInt(form.tradingZoneLookback, 80))))}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Min Confidence %</label>
                                            <input
                                                type="number"
                                                min={20}
                                                max={99}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneMinConfidence}
                                                onChange={(e) => handleFormChange('tradingZoneMinConfidence', parseIntInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneMinConfidence', Math.max(20, Math.min(99, toSafeInt(form.tradingZoneMinConfidence, 62))))}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">ATR Corridor ×</label>
                                            <input
                                                type="number"
                                                min={0.15}
                                                max={2.0}
                                                step={0.05}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneAtrMultiplier}
                                                onChange={(e) => handleFormChange('tradingZoneAtrMultiplier', parseFloatInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneAtrMultiplier', Math.max(0.15, Math.min(2.0, toSafeNumber(form.tradingZoneAtrMultiplier, 0.45))))}
                                            />
                                        </div>
                                        <div
                                            className={`flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.tradingZoneEnableFakeout ? 'bg-purple-500/15 border border-purple-500/35' : 'bg-white/5 border border-white/10'}`}
                                            onClick={() => handleFormChange('tradingZoneEnableFakeout', !form.tradingZoneEnableFakeout)}
                                        >
                                            <div>
                                                <span className="text-[9.5px] font-black text-purple-300 uppercase block">Fakeout Reversals</span>
                                                <span className="text-[8.5px] text-gray-400 block">Trade Bull/Bear Traps</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${form.tradingZoneEnableFakeout ? 'bg-purple-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.tradingZoneEnableFakeout ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.tradingZoneConfirmOnClose !== false ? 'bg-emerald-500/15 border border-emerald-500/35' : 'bg-white/5 border border-white/10'}`}
                                            onClick={() => handleFormChange('tradingZoneConfirmOnClose', form.tradingZoneConfirmOnClose === false)}
                                        >
                                            <div>
                                                <span className="text-[9.5px] font-black text-emerald-300 uppercase block">Confirm on Candle Close</span>
                                                <span className="text-[8.5px] text-gray-400 block">Wait for bar close to prevent intra-bar whipsaw entries</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${form.tradingZoneConfirmOnClose !== false ? 'bg-emerald-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.tradingZoneConfirmOnClose !== false ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg transition-colors ${
                                                !isProUser
                                                    ? 'bg-white/[0.03] border border-amber-500/25 opacity-70 cursor-not-allowed'
                                                    : form.tradingZoneUseLiveForce !== false
                                                        ? 'bg-cyan-500/15 border border-cyan-500/35 cursor-pointer'
                                                        : 'bg-white/5 border border-white/10 cursor-pointer'
                                            }`}
                                            onClick={() => {
                                                if (!isProUser) {
                                                    toast.error('Live Flow Force Filter requires a Pro or Enterprise plan.');
                                                    return;
                                                }
                                                handleFormChange('tradingZoneUseLiveForce', form.tradingZoneUseLiveForce === false);
                                            }}
                                        >
                                            <div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[9.5px] font-black text-cyan-300 uppercase">Live Flow Force Filter (LMT+AGG)</span>
                                                    <span className={`inline-flex items-center gap-0.5 text-[8px] px-1 py-0.25 rounded font-bold border ${isProUser ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                                        {!isProUser && <Lock className="w-2 h-2" />}
                                                        PRO
                                                    </span>
                                                </div>
                                                <span className="text-[8.5px] text-gray-400 block">Blocks breakouts into absorption walls &amp; strong counter-flow</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${isProUser && form.tradingZoneUseLiveForce !== false ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${isProUser && form.tradingZoneUseLiveForce !== false ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg transition-colors ${
                                                !isProUser || form.tradingZoneUseLiveForce === false
                                                    ? 'bg-white/[0.03] border border-white/10 opacity-60 cursor-not-allowed'
                                                    : form.tradingZoneEarlyIgnition
                                                        ? 'bg-amber-500/15 border border-amber-500/40 cursor-pointer'
                                                        : 'bg-white/5 border border-white/10 cursor-pointer'
                                            }`}
                                            onClick={() => {
                                                if (!isProUser) {
                                                    toast.error('Pro Early Ignition Entry requires a Pro or Enterprise plan.');
                                                    return;
                                                }
                                                if (form.tradingZoneUseLiveForce === false) {
                                                    toast.error('Enable Live Flow Force Filter first to use Early Ignition Entry.');
                                                    return;
                                                }
                                                handleFormChange('tradingZoneEarlyIgnition', !form.tradingZoneEarlyIgnition);
                                            }}
                                        >
                                            <div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[9.5px] font-black text-amber-300 uppercase">🔥 Pro Early Ignition Entry (Pre-Breakout ≥74%)</span>
                                                    <span className={`inline-flex items-center gap-0.5 text-[8px] px-1 py-0.25 rounded font-bold border ${isProUser ? 'bg-amber-500/15 text-amber-300 border-amber-500/35' : 'bg-amber-500/10 text-amber-400 border-amber-500/25'}`}>
                                                        {!isProUser && <Lock className="w-2 h-2" />}
                                                        PRO
                                                    </span>
                                                </div>
                                                <span className="text-[8.5px] text-gray-400 block">
                                                    {form.tradingZoneEarlyIgnition
                                                        ? 'Early Mode: anticipates breakouts on ≥74% Ignition / Trapped flow'
                                                        : 'Safe Mode (OFF): waits for confirmed breakout/breakdown/fakeout'}
                                                </span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${isProUser && form.tradingZoneUseLiveForce !== false && form.tradingZoneEarlyIgnition ? 'bg-amber-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${isProUser && form.tradingZoneUseLiveForce !== false && form.tradingZoneEarlyIgnition ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg transition-colors ${
                                                !isProUser
                                                    ? 'bg-white/[0.03] border border-amber-500/25 opacity-70 cursor-not-allowed'
                                                    : (form.tradingZoneUseSlClusters !== false && form.tradingZoneAntiStopHuntSl !== false)
                                                        ? 'bg-indigo-500/15 border border-indigo-400/40 cursor-pointer'
                                                        : 'bg-white/5 border border-white/10 cursor-pointer'
                                            }`}
                                            onClick={() => {
                                                if (!isProUser) {
                                                    toast.error('Est. SL Clusters & Anti-Stop-Hunt SL requires a Pro or Enterprise plan.');
                                                    return;
                                                }
                                                const nextVal = !(form.tradingZoneUseSlClusters !== false && form.tradingZoneAntiStopHuntSl !== false);
                                                handleFormChange('tradingZoneUseSlClusters', nextVal);
                                                handleFormChange('tradingZoneAntiStopHuntSl', nextVal);
                                            }}
                                        >
                                            <div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[9.5px] font-black text-indigo-300 uppercase">🛡️ Est. SL Clusters &amp; Anti-Stop-Hunt SL</span>
                                                    <span className={`inline-flex items-center gap-0.5 text-[8px] px-1 py-0.25 rounded font-bold border ${isProUser ? 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                                        {!isProUser && <Lock className="w-2 h-2" />}
                                                        PRO
                                                    </span>
                                                </div>
                                                <span className="text-[8.5px] text-gray-400 block">Detects Est. SL magnets &amp; buffers bot SL safely past retail stop-hunt pockets</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${isProUser && form.tradingZoneUseSlClusters !== false && form.tradingZoneAntiStopHuntSl !== false ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${isProUser && form.tradingZoneUseSlClusters !== false && form.tradingZoneAntiStopHuntSl !== false ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg transition-colors ${
                                                !isProUser
                                                    ? 'bg-white/[0.03] border border-amber-500/25 opacity-70 cursor-not-allowed'
                                                    : form.tradingZoneFootprintConfirm !== false
                                                        ? 'bg-cyan-500/15 border border-cyan-400/40 cursor-pointer'
                                                        : 'bg-white/5 border border-white/10 cursor-pointer'
                                            }`}
                                            onClick={() => {
                                                if (!isProUser) {
                                                    toast.error('Footprint X-Ray Confirm & Trap Veto requires a Pro or Enterprise plan.');
                                                    return;
                                                }
                                                handleFormChange('tradingZoneFootprintConfirm', !(form.tradingZoneFootprintConfirm !== false));
                                            }}
                                        >
                                            <div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[9.5px] font-black text-cyan-300 uppercase">◆ Footprint X-Ray Confirm &amp; Trap Veto</span>
                                                    <span className={`inline-flex items-center gap-0.5 text-[8px] px-1 py-0.25 rounded font-bold border ${isProUser ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                                        {!isProUser && <Lock className="w-2 h-2" />}
                                                        FP · PRO
                                                    </span>
                                                </div>
                                                <span className="text-[8.5px] text-gray-400 block">Real tick-cluster 300% Stacked Imbalance boost &amp; Trapped POC / Delta Bleed veto</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${isProUser && form.tradingZoneFootprintConfirm !== false ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${isProUser && form.tradingZoneFootprintConfirm !== false ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                        <div
                                            className={`col-span-2 flex flex-col gap-1.5 p-1.5 rounded-lg transition-colors ${
                                                !isProUser
                                                    ? 'bg-white/[0.03] border border-amber-500/25 opacity-70 cursor-not-allowed'
                                                    : form.tradingZoneSpikeVeto !== false
                                                        ? 'bg-rose-500/15 border border-rose-500/40 cursor-pointer'
                                                        : 'bg-white/5 border border-white/10 cursor-pointer'
                                            }`}
                                            onClick={() => {
                                                if (!isProUser) {
                                                    toast.error('Spike Hazard & News-Shock Veto requires a Pro or Enterprise plan.');
                                                    return;
                                                }
                                                handleFormChange('tradingZoneSpikeVeto', !(form.tradingZoneSpikeVeto !== false));
                                            }}
                                        >
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[9.5px] font-black text-rose-300 uppercase">⛔ Spike Hazard &amp; Macro Veto Shield</span>
                                                        <span className={`inline-flex items-center gap-0.5 text-[8px] px-1 py-0.25 rounded font-bold border ${isProUser ? 'bg-rose-500/15 text-rose-300 border-rose-500/35' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                                            {!isProUser && <Lock className="w-2 h-2" />}
                                                            PRO
                                                        </span>
                                                    </div>
                                                    <span className="text-[8.5px] text-gray-400 block">Blocks bot entries in Air-Pockets, Cascade Magnets, Flash-Shocks &amp; High-Impact Macro Windows</span>
                                                </div>
                                                <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${isProUser && form.tradingZoneSpikeVeto !== false ? 'bg-rose-500' : 'bg-gray-700'}`}>
                                                    <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${isProUser && form.tradingZoneSpikeVeto !== false ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>
                                            {isProUser && form.tradingZoneSpikeVeto !== false && (
                                                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10" onClick={(e) => e.stopPropagation()}>
                                                    <span className="text-[8.5px] text-rose-200 font-bold uppercase">Veto Risk Threshold % (45-95)</span>
                                                    <input
                                                        type="number"
                                                        min={45}
                                                        max={95}
                                                        className="w-16 bg-[#000000] border border-rose-500/35 rounded px-1.5 py-0.5 text-white text-[10px] font-mono font-bold outline-none text-right focus:border-rose-400"
                                                        value={form.tradingZoneSpikeVetoThreshold ?? 72}
                                                        onChange={(e) => handleFormChange('tradingZoneSpikeVetoThreshold', parseIntInput(e.target.value))}
                                                        onBlur={() => handleFormChange('tradingZoneSpikeVetoThreshold', Math.max(45, Math.min(95, toSafeInt(form.tradingZoneSpikeVetoThreshold, 72))))}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-yellow-500/30 transition-colors shadow-[0_4px_20px_rgba(0,0,0,0.2)]">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableDualEngine', !form.enableDualEngine); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableDualEngine ? 'bg-yellow-500/20 text-yellow-400' : 'bg-white/5 text-gray-500'}`}>
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                        </div>
                                        <div>
                                            <h4 className="text-[13px] font-black text-white uppercase tracking-wider">⚡ Dual Engine Command Center</h4>
                                            <p className="text-[10px] text-gray-400">Advanced multi-indicator confluence filters</p>
                                        </div>
                                    </div>
                                    <div className={`w-9 h-5 rounded-full p-0.5 flex items-center transition-colors duration-300 shrink-0 ${form.enableDualEngine ? 'bg-yellow-500 shadow-[0_0_15px_rgba(234,179,8,0.5)]' : 'bg-gray-700'}`}>
                                        <div className={`w-4 h-4 bg-white rounded-full transform transition-transform duration-300 ${form.enableDualEngine ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                    </div>
                                </div>

                                {form.enableDualEngine && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="flex justify-between items-center gap-1.5 mb-2.5">
                                            <div className="flex items-center gap-1 p-0.5 bg-black/20 rounded-lg border border-white/5 flex-1">
                                                {(['Classic', 'Hybrid', 'Legacy'] as const).map(mode => (
                                                    <button
                                                        key={mode}
                                                        onClick={() => handleFormChange('dualEngineMode', mode)}
                                                        className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.dualEngineMode === mode ? 'bg-yellow-500 text-black shadow-[0_0_10px_rgba(234,179,8,0.5)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                                    >
                                                        {mode}
                                                    </button>
                                                ))}
                                            </div>
                                            <select
                                                value={form.dualEngineTimeframe}
                                                onChange={e => handleFormChange('dualEngineTimeframe', e.target.value)}
                                                className="bg-black/50 border border-white/10 text-yellow-500 font-mono text-[11px] rounded px-1.5 py-1 focus:border-yellow-500 outline-none w-16 text-center"
                                                title="Dual Engine Timeframe"
                                            >
                                                <option value="1s">1s</option>
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                            </select>
                                        </div>
                                        {form.dualEngineMode === 'Classic' ? (
                                            <>
                                                <div className="flex justify-between items-center mb-2 bg-yellow-500/10 border border-yellow-500/30 p-1.5 rounded-lg cursor-pointer" onClick={() => handleFormChange('dualEngineConfluenceMode', !form.dualEngineConfluenceMode)}>
                                                    <div>
                                                        <span className="text-[10px] font-bold text-yellow-500 uppercase block">Majority Vote Confluence</span>
                                                        <span className="text-[9px] text-gray-400">Trigger if min. required active filters align</span>
                                                    </div>
                                                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                        {form.dualEngineConfluenceMode && (
                                                            <input type="number" min="1" max="8" className="bg-black/50 text-center text-yellow-400 font-mono text-[11px] w-9 border border-yellow-500/30 rounded py-0.5 outline-none" value={form.dualEngineMinConfluence} onChange={(e) => handleFormChange('dualEngineMinConfluence', parseIntInput(e.target.value))} title="Min Confluence Count" />
                                                        )}
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.dualEngineConfluenceMode ? 'bg-yellow-500' : 'bg-gray-700'}`} onClick={() => handleFormChange('dualEngineConfluenceMode', !form.dualEngineConfluenceMode)}>
                                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform duration-200 ${form.dualEngineConfluenceMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineEmaFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineEmaFilter', !form.dualEngineEmaFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">SMA 100</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineEmaFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineTripleEmaFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineTripleEmaFilter', !form.dualEngineTripleEmaFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Triple EMA</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineTripleEmaFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineRsiFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineRsiFilter', !form.dualEngineRsiFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">RSI Mom</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineRsiFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineMacdFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineMacdFilter', !form.dualEngineMacdFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">MACD Cross</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineMacdFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineAdxFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineAdxFilter', !form.dualEngineAdxFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">ADX Trend</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineAdxFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineVolFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineVolFilter', !form.dualEngineVolFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Volume</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineVolFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineSqueezeFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineSqueezeFilter', !form.dualEngineSqueezeFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Squeeze</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineSqueezeFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineCandleFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineCandleFilter', !form.dualEngineCandleFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Candles</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineCandleFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                </div>

                                                {/* Settings Parameters Panel */}
                                                <div className="space-y-1.5 bg-black/30 p-2.5 rounded-lg border border-white/5">
                                                    {form.dualEngineEmaFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">EMA Length</span>
                                                            <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-14 outline-none" value={form.dualEngineEmaLength} onChange={(e) => handleFormChange('dualEngineEmaLength', parseIntInput(e.target.value))} />
                                                        </div>
                                                    )}
                                                    {form.dualEngineRsiFilter && (
                                                        <div className="flex gap-1.5">
                                                            <div className="flex-1 flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2 border border-yellow-500/10">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">RSI Len</span>
                                                                <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-10 outline-none" value={form.dualEngineRsiLength} onChange={(e) => handleFormChange('dualEngineRsiLength', parseIntInput(e.target.value))} />
                                                            </div>
                                                            <div className="flex-1 flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2 border border-yellow-500/10">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">OB/OS</span>
                                                                <div className="flex items-center gap-1">
                                                                    <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineRsiOb} onChange={(e) => handleFormChange('dualEngineRsiOb', parseIntInput(e.target.value))} />
                                                                    <span className="text-gray-500 text-[10px]">/</span>
                                                                    <input type="number" className="bg-transparent text-left text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineRsiOs} onChange={(e) => handleFormChange('dualEngineRsiOs', parseIntInput(e.target.value))} />
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineMacdFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">MACD Fast / Slow / Signal</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdFast} onChange={(e) => handleFormChange('dualEngineMacdFast', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdSlow} onChange={(e) => handleFormChange('dualEngineMacdSlow', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdSignal} onChange={(e) => handleFormChange('dualEngineMacdSignal', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineSqueezeFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Squeeze Len / BB / KC</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineSqueezeLength} onChange={(e) => handleFormChange('dualEngineSqueezeLength', parseIntInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineSqueezeBbMult} onChange={(e) => handleFormChange('dualEngineSqueezeBbMult', parseFloatInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineSqueezeKcMult} onChange={(e) => handleFormChange('dualEngineSqueezeKcMult', parseFloatInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineTripleEmaFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Fast / Med / Slow</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaFast} onChange={(e) => handleFormChange('dualEngineEmaFast', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaMed} onChange={(e) => handleFormChange('dualEngineEmaMed', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaSlow} onChange={(e) => handleFormChange('dualEngineEmaSlow', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineAdxFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">ADX Length / Threshold</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineAdxLength} onChange={(e) => handleFormChange('dualEngineAdxLength', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineAdxThreshold} onChange={(e) => handleFormChange('dualEngineAdxThreshold', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineVolFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Vol Length / Multiplier</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineVolLength} onChange={(e) => handleFormChange('dualEngineVolLength', parseIntInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineVolMultiplier} onChange={(e) => handleFormChange('dualEngineVolMultiplier', parseFloatInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {!form.dualEngineEmaFilter && !form.dualEngineTripleEmaFilter && !form.dualEngineRsiFilter && !form.dualEngineMacdFilter && !form.dualEngineAdxFilter && !form.dualEngineVolFilter && !form.dualEngineSqueezeFilter && (
                                                        <p className="text-center text-[10px] text-gray-500 uppercase">Enable filters to see parameters</p>
                                                    )}
                                                </div>
                                            </>
                                        ) : (
                                            <div className="bg-cyan-500/10 border border-cyan-500/20 p-2.5 rounded-lg flex items-start gap-2 mt-1.5 shadow-[0_0_15px_rgba(6,182,212,0.15)] animate-fadeIn">
                                                <span className="text-cyan-400 text-[15px] leading-none mt-0.5">🧠</span>
                                                <div>
                                                    <h4 className="text-cyan-300 text-[10px] font-bold uppercase tracking-wider mb-0.5">Macro Brain Active</h4>
                                                    <p className="text-[10px] text-cyan-200/80 leading-relaxed">
                                                        Bot will ignore Classic inputs and automatically score <strong>OBV, Market Structure, Momentum, and HTF trends</strong>. It strictly takes entries when the Overall Insight Score hits <strong>+4 or -4</strong>.
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                    </div>
                                )}
                            </div>
                        </div>
    );
};
