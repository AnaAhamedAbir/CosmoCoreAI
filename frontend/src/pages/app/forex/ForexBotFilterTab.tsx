import React from 'react';
import { Globe, Activity, Radar, Compass, Gauge, Flame, Zap, GitCompareArrows, Magnet } from 'lucide-react';

interface ForexBotFilterTabProps {
  useNewsFilter: boolean;
  setUseNewsFilter: (val: boolean) => void;
  maxSpread: number;
  setMaxSpread: (val: number) => void;
  sessions: { london: boolean; ny: boolean; tokyo: boolean; sydney: boolean };
  setSessions: (val: any) => void;
  enableAiTrend: boolean;
  setEnableAiTrend: (val: boolean) => void;
  requireFootprint?: boolean;
  setRequireFootprint?: (val: boolean) => void;
  footprintMode?: 'balanced' | 'strict';
  setFootprintMode?: (val: 'balanced' | 'strict') => void;
  requireSessionVwap?: boolean;
  setRequireSessionVwap?: (val: boolean) => void;
  sessionVwapMaxSigma?: number;
  setSessionVwapMaxSigma?: (val: number) => void;
  requireRegimeGate?: boolean;
  setRequireRegimeGate?: (val: boolean) => void;
  regimeGateMode?: 'auto' | 'trend_only' | 'mean_revert_only' | 'avoid_chop';
  setRegimeGateMode?: (val: 'auto' | 'trend_only' | 'mean_revert_only' | 'avoid_chop') => void;
  requireToxicityGate?: boolean;
  setRequireToxicityGate?: (val: boolean) => void;
  toxicityGateMode?: 'balanced' | 'strict' | 'vacuum_only';
  setToxicityGateMode?: (val: 'balanced' | 'strict' | 'vacuum_only') => void;
  toxicityMaxVpin?: number;
  setToxicityMaxVpin?: (val: number) => void;
  toxicityMaxSpreadZ?: number;
  setToxicityMaxSpreadZ?: (val: number) => void;
  requireHawkesGate?: boolean;
  setRequireHawkesGate?: (val: boolean) => void;
  hawkesGateMode?: 'balanced' | 'burst_confirm' | 'iceberg_guard';
  setHawkesGateMode?: (val: 'balanced' | 'burst_confirm' | 'iceberg_guard') => void;
  requireSmtGate?: boolean;
  setRequireSmtGate?: (val: boolean) => void;
  smtGateMode?: 'balanced' | 'smt_strict' | 'strength_align';
  setSmtGateMode?: (val: 'balanced' | 'smt_strict' | 'strength_align') => void;
  requireHeatmapGate?: boolean;
  setRequireHeatmapGate?: (val: boolean) => void;
  heatmapGateMode?: 'balanced' | 'magnet_align' | 'avoid_wall';
  setHeatmapGateMode?: (val: 'balanced' | 'magnet_align' | 'avoid_wall') => void;
}

export const ForexBotFilterTab: React.FC<ForexBotFilterTabProps> = ({
  useNewsFilter, setUseNewsFilter,
  maxSpread, setMaxSpread,
  sessions, setSessions,
  enableAiTrend, setEnableAiTrend,
  requireFootprint = false,
  setRequireFootprint,
  footprintMode = 'balanced',
  setFootprintMode,
  requireSessionVwap = false,
  setRequireSessionVwap,
  sessionVwapMaxSigma = 2.0,
  setSessionVwapMaxSigma,
  requireRegimeGate = false,
  setRequireRegimeGate,
  regimeGateMode = 'auto',
  setRegimeGateMode,
  requireToxicityGate = false,
  setRequireToxicityGate,
  toxicityGateMode = 'balanced',
  setToxicityGateMode,
  toxicityMaxVpin = 70,
  setToxicityMaxVpin,
  toxicityMaxSpreadZ = 2.5,
  setToxicityMaxSpreadZ,
  requireHawkesGate = false,
  setRequireHawkesGate,
  hawkesGateMode = 'balanced',
  setHawkesGateMode,
  requireSmtGate = false,
  setRequireSmtGate,
  smtGateMode = 'balanced',
  setSmtGateMode,
  requireHeatmapGate = false,
  setRequireHeatmapGate,
  heatmapGateMode = 'balanced',
  setHeatmapGateMode,
}) => {
  const handleSessionToggle = (sessionKey: string) => {
    setSessions((prev: any) => ({ ...prev, [sessionKey]: !prev[sessionKey] }));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-4">
        <Globe className="text-[#D4AF37]" size={20} />
        <h3 className="text-lg font-bold text-white">Execution Filters & AI</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Market Conditions */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
          <h4 className="text-sm font-semibold text-gray-300">Market Conditions</h4>
          
          <label className="flex items-center justify-between p-3 bg-black/20 rounded-xl border border-white/5 cursor-pointer hover:border-white/20 transition-colors">
            <div>
              <span className="block text-sm text-gray-200 font-medium">Avoid High-Impact News</span>
              <span className="block text-xs text-gray-500 mt-1">Pauses trading 30m before/after red folder events</span>
            </div>
            <div className="relative inline-flex items-center">
              <input type="checkbox" checked={useNewsFilter} onChange={(e) => setUseNewsFilter(e.target.checked)} className="sr-only peer" />
              <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#D4AF37]"></div>
            </div>
          </label>

          <div className="p-3 bg-black/20 rounded-xl border border-white/5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-300">Max Acceptable Spread (Pips)</span>
              <input 
                type="number" step="0.1" 
                value={maxSpread} 
                onChange={(e) => setMaxSpread(parseFloat(e.target.value))}
                className="w-20 bg-black/40 border border-white/10 rounded p-1 text-center text-white text-sm focus:border-[#D4AF37] outline-none" 
              />
            </div>
          </div>
        </div>

        {/* Sessions & AI */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
          <h4 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
            <Activity size={16} /> Advanced Targeting
          </h4>

          <div className="p-3 bg-black/20 rounded-xl border border-white/5">
            <span className="block text-sm text-gray-300 mb-3">Active Trading Sessions</span>
            <div className="grid grid-cols-2 gap-3">
              {Object.keys(sessions).map((session) => (
                <label key={session} className="flex items-center gap-2 cursor-pointer group">
                  <input 
                    type="checkbox" 
                    checked={sessions[session as keyof typeof sessions]} 
                    onChange={() => handleSessionToggle(session)} 
                    className="accent-[#D4AF37] w-4 h-4 cursor-pointer"
                  />
                  <span className="text-sm text-gray-400 group-hover:text-gray-200 capitalize">{session} Session</span>
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between p-3 bg-[#D4AF37]/5 rounded-xl border border-[#D4AF37]/20 cursor-pointer hover:border-[#D4AF37]/50 transition-colors">
            <div>
              <span className="block text-sm text-[#D4AF37] font-bold">AI Trend Confluence</span>
              <span className="block text-xs text-gray-400 mt-1">Requires ML Model + EMA agreement for entries</span>
            </div>
            <div className="relative inline-flex items-center">
              <input type="checkbox" checked={enableAiTrend} onChange={(e) => setEnableAiTrend(e.target.checked)} className="sr-only peer" />
              <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#D4AF37]"></div>
            </div>
          </label>

          {setRequireFootprint && (
            <div className="p-3 bg-cyan-500/10 rounded-xl border border-cyan-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-cyan-300 font-bold">
                    <Radar size={15} /> Footprint Order-Flow Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Requires FX Tick-Footprint CVD, Absorption, Divergence or Stacked Imbalance confirmation
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireFootprint}
                    onChange={(e) => setRequireFootprint(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-cyan-500"></div>
                </div>
              </label>

              {requireFootprint && setFootprintMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Confirmation Strictness</span>
                  <div className="flex gap-1">
                    {(['balanced', 'strict'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFootprintMode(m)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold uppercase cursor-pointer ${
                          footprintMode === m
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireSessionVwap && (
            <div className="p-3 bg-sky-500/10 rounded-xl border border-sky-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-sky-300 font-bold">
                    <Compass size={15} /> Session VWAP ±σ Guard Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Blocks chasing overextended ±σ VWAP extremes across Asia/London/NY anchors
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireSessionVwap}
                    onChange={(e) => setRequireSessionVwap(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-500"></div>
                </div>
              </label>

              {requireSessionVwap && setSessionVwapMaxSigma && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Max Chase Band (σ)</span>
                  <div className="flex gap-1">
                    {[1.5, 2.0, 2.5].map((sig) => (
                      <button
                        key={sig}
                        type="button"
                        onClick={() => setSessionVwapMaxSigma(sig)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold cursor-pointer ${
                          sessionVwapMaxSigma === sig
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        ±{sig}σ
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireRegimeGate && (
            <div className="p-3 bg-violet-500/10 rounded-xl border border-violet-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-violet-300 font-bold">
                    <Gauge size={15} /> Hurst Regime & ADR Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Aligns entries with Hurst (H) trend/mean-reversion regime, Vol Shock & ADR exhaustion
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireRegimeGate}
                    onChange={(e) => setRequireRegimeGate(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-violet-500"></div>
                </div>
              </label>

              {requireRegimeGate && setRegimeGateMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Regime Filter</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['auto', 'Auto'],
                        ['trend_only', 'Trend'],
                        ['mean_revert_only', 'Revert'],
                        ['avoid_chop', 'No Chop'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setRegimeGateMode(mId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                          regimeGateMode === mId
                            ? 'bg-violet-500 text-white'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireToxicityGate && (
            <div className="p-3 bg-rose-500/10 rounded-xl border border-rose-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-rose-300 font-bold">
                    <Flame size={15} /> Spread-Toxicity & VPIN Auto-Pause Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Auto-pauses entries during LP Liquidity Vacuums (Spread Z-Score blowout) & toxic VPIN spikes
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireToxicityGate}
                    onChange={(e) => setRequireToxicityGate(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-rose-500"></div>
                </div>
              </label>

              {requireToxicityGate && setToxicityGateMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Protection Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['strict', 'Strict'],
                        ['vacuum_only', 'Vacuum Only'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setToxicityGateMode(mId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                          toxicityGateMode === mId
                            ? 'bg-rose-500 text-white'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {requireToxicityGate && setToxicityMaxVpin && toxicityGateMode !== 'vacuum_only' && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Max VPIN %</span>
                  <div className="flex gap-1">
                    {[60, 70, 80].map((vCap) => (
                      <button
                        key={vCap}
                        type="button"
                        onClick={() => setToxicityMaxVpin(vCap)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold cursor-pointer ${
                          toxicityMaxVpin === vCap
                            ? 'bg-rose-500 text-white'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {vCap}%
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {requireToxicityGate && setToxicityMaxSpreadZ && toxicityGateMode !== 'vacuum_only' && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Max Spread Z-Score</span>
                  <div className="flex gap-1">
                    {[2.0, 2.5, 3.5].map((zCap) => (
                      <button
                        key={zCap}
                        type="button"
                        onClick={() => setToxicityMaxSpreadZ(zCap)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold cursor-pointer ${
                          toxicityMaxSpreadZ === zCap
                            ? 'bg-rose-500 text-white'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {zCap.toFixed(1)}σ
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireHawkesGate && (
            <div className="p-3 bg-cyan-500/10 rounded-xl border border-cyan-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-cyan-300 font-bold">
                    <Zap size={15} /> Hawkes Burst & Iceberg Wall Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Blocks entries into hidden Iceberg absorption walls or opposing HFT Algo Bursts
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireHawkesGate}
                    onChange={(e) => setRequireHawkesGate(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-cyan-500"></div>
                </div>
              </label>

              {requireHawkesGate && setHawkesGateMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Filter Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['burst_confirm', 'Burst Only'],
                        ['iceberg_guard', 'Iceberg Guard'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setHawkesGateMode(mId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                          hawkesGateMode === mId
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireSmtGate && (
            <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-indigo-300 font-bold">
                    <GitCompareArrows size={15} /> Auto SMT & 8-Currency Strength Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Blocks counter-SMT divergences & ensures entries align with G8 strong-vs-weak flows
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireSmtGate}
                    onChange={(e) => setRequireSmtGate(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-500"></div>
                </div>
              </label>

              {requireSmtGate && setSmtGateMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Confirmation Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['smt_strict', 'SMT Strict'],
                        ['strength_align', '8-FX Align'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setSmtGateMode(mId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                          smtGateMode === mId
                            ? 'bg-indigo-500 text-white'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {setRequireHeatmapGate && (
            <div className="p-3 bg-amber-500/10 rounded-xl border border-amber-500/30 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-2">
                  <span className="flex items-center gap-1.5 text-sm text-[#D4AF37] font-bold">
                    <Magnet size={15} /> Bookmap Liquidity Magnet & Wall Gate
                  </span>
                  <span className="block text-xs text-gray-400 mt-1">
                    Aligns entries with EQH/EQL/PDH/Round-Number Stop-Hunt Gravity & avoids firing into walls
                  </span>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={requireHeatmapGate}
                    onChange={(e) => setRequireHeatmapGate(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#D4AF37]"></div>
                </div>
              </label>

              {requireHeatmapGate && setHeatmapGateMode && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Gravity Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['magnet_align', 'Magnet Align'],
                        ['avoid_wall', 'Avoid Wall'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setHeatmapGateMode(mId)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                          heatmapGateMode === mId
                            ? 'bg-[#D4AF37] text-slate-950'
                            : 'bg-black/40 text-gray-400 hover:text-white'
                        }`}
                      >
                        {mLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
