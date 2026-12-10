import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Settings, ShieldAlert, Target, Radar, Compass, Gauge, Flame, Zap, GitCompareArrows, Magnet } from 'lucide-react';
import Button from '@/components/common/Button';
import { ForexBot } from '@/components/features/forex/ForexBotCard';
import { forexService } from '@/services/forexService';

interface ForexBotSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  bot: ForexBot | null;
  onUpdate: (bot: ForexBot) => void;
}

const ForexBotSettingsModal: React.FC<ForexBotSettingsModalProps> = ({ isOpen, onClose, bot, onUpdate }) => {
  const [lotSize, setLotSize] = useState(0.1);
  const [maxDrawdown, setMaxDrawdown] = useState(5.0);
  const [takeProfit, setTakeProfit] = useState(20);
  const [stopLoss, setStopLoss] = useState(10);
  const [requireFootprint, setRequireFootprint] = useState(false);
  const [footprintMode, setFootprintMode] = useState<'balanced' | 'strict'>('balanced');
  const [requireSessionVwap, setRequireSessionVwap] = useState(false);
  const [sessionVwapMaxSigma, setSessionVwapMaxSigma] = useState(2.0);
  const [requireRegimeGate, setRequireRegimeGate] = useState(false);
  const [regimeGateMode, setRegimeGateMode] = useState<'auto' | 'trend_only' | 'mean_revert_only' | 'avoid_chop'>('auto');
  const [requireToxicityGate, setRequireToxicityGate] = useState(false);
  const [toxicityGateMode, setToxicityGateMode] = useState<'balanced' | 'strict' | 'vacuum_only'>('balanced');
  const [toxicityMaxVpin, setToxicityMaxVpin] = useState(70);
  const [toxicityMaxSpreadZ, setToxicityMaxSpreadZ] = useState(2.5);
  const [requireHawkesGate, setRequireHawkesGate] = useState(false);
  const [hawkesGateMode, setHawkesGateMode] = useState<'balanced' | 'burst_confirm' | 'iceberg_guard'>('balanced');
  const [requireSmtGate, setRequireSmtGate] = useState(false);
  const [smtGateMode, setSmtGateMode] = useState<'balanced' | 'smt_strict' | 'strength_align'>('balanced');
  const [requireHeatmapGate, setRequireHeatmapGate] = useState(false);
  const [heatmapGateMode, setHeatmapGateMode] = useState<'balanced' | 'magnet_align' | 'avoid_wall'>('balanced');
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    if (bot) {
      setLotSize(bot.lot_size || 0.1);
      setMaxDrawdown(bot.max_drawdown || 5.0);
      setTakeProfit(20);
      setStopLoss(10);
      setRequireFootprint(Boolean(bot.config?.require_footprint_confirmation));
      setFootprintMode(bot.config?.footprint_confirm_mode === 'strict' ? 'strict' : 'balanced');
      setRequireSessionVwap(Boolean(bot.config?.require_session_vwap_gate));
      setSessionVwapMaxSigma(Number(bot.config?.session_vwap_max_sigma) || 2.0);
      setRequireRegimeGate(Boolean(bot.config?.require_regime_gate));
      const rm = bot.config?.regime_gate_mode;
      setRegimeGateMode(
        rm === 'trend_only' || rm === 'mean_revert_only' || rm === 'avoid_chop' ? rm : 'auto'
      );
      setRequireToxicityGate(Boolean(bot.config?.require_toxicity_gate));
      const tm = bot.config?.toxicity_gate_mode;
      setToxicityGateMode(tm === 'strict' || tm === 'vacuum_only' ? tm : 'balanced');
      setToxicityMaxVpin(Number(bot.config?.toxicity_max_vpin) || 70);
      setToxicityMaxSpreadZ(Number(bot.config?.toxicity_max_spread_z) || 2.5);
      setRequireHawkesGate(Boolean(bot.config?.require_hawkes_gate));
      const hm = bot.config?.hawkes_gate_mode;
      setHawkesGateMode(hm === 'burst_confirm' || hm === 'iceberg_guard' ? hm : 'balanced');
      setRequireSmtGate(Boolean(bot.config?.require_smt_gate));
      const sm = bot.config?.smt_gate_mode;
      setSmtGateMode(sm === 'smt_strict' || sm === 'strength_align' ? sm : 'balanced');
      setRequireHeatmapGate(Boolean(bot.config?.require_heatmap_gate));
      const hgm = bot.config?.heatmap_gate_mode;
      setHeatmapGateMode(hgm === 'magnet_align' || hgm === 'avoid_wall' ? hgm : 'balanced');
    }
  }, [bot]);

  if (!isOpen || !bot) return null;

  const handleUpdate = async () => {
    setIsUpdating(true);
    try {
      const data = await forexService.updateBotSettings(Number(bot.id), {
        lot_size: lotSize,
        max_drawdown_percent: maxDrawdown,
        default_take_profit: takeProfit,
        default_stop_loss: stopLoss,
        config: {
          require_footprint_confirmation: requireFootprint,
          footprint_confirm_mode: footprintMode,
          require_session_vwap_gate: requireSessionVwap,
          session_vwap_anchor: 'session',
          session_vwap_max_sigma: sessionVwapMaxSigma,
          require_regime_gate: requireRegimeGate,
          regime_gate_mode: regimeGateMode,
          require_toxicity_gate: requireToxicityGate,
          toxicity_gate_mode: toxicityGateMode,
          toxicity_max_vpin: toxicityMaxVpin,
          toxicity_max_spread_z: toxicityMaxSpreadZ,
          require_hawkes_gate: requireHawkesGate,
          hawkes_gate_mode: hawkesGateMode,
          hawkes_sensitivity: bot.config?.hawkes_sensitivity || 'balanced',
          require_smt_gate: requireSmtGate,
          smt_gate_mode: smtGateMode,
          require_heatmap_gate: requireHeatmapGate,
          heatmap_gate_mode: heatmapGateMode,
        },
      });

      const updatedBot = {
        ...bot,
        lot_size: data.lot_size,
        max_drawdown: data.max_drawdown_percent,
        config: data.config,
      };

      onUpdate(updatedBot);
      onClose();
    } catch (error) {
      console.error(error);
      alert('Error updating bot settings.');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <motion.div 
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-[#0A101D] border border-white/10 rounded-3xl w-full max-w-lg max-h-[90vh] overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-white/5 shrink-0">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Settings className="text-[#D4AF37]" size={24} />
              Algorithm Parameters
            </h2>
            <p className="text-sm text-gray-400 mt-1">Adjust risk and execution logic for <span className="text-white font-mono">{bot.name}</span></p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors">
            <X size={24} />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar">
          {/* Main settings */}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><Target size={14}/> Lot Sizing</label>
              <div className="flex gap-2">
                <input 
                  type="number" 
                  value={lotSize} 
                  onChange={(e) => setLotSize(parseFloat(e.target.value))}
                  step="0.01"
                  className="w-full bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-[#D4AF37] font-mono" 
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><ShieldAlert size={14}/> Max Drawdown %</label>
              <input 
                type="number" 
                value={maxDrawdown} 
                onChange={(e) => setMaxDrawdown(parseFloat(e.target.value))}
                className="w-full bg-white/5 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-[#D4AF37] font-mono" 
              />
            </div>
          </div>

          <div className="border-t border-white/10 pt-6">
             <h3 className="text-sm font-bold text-gray-300 mb-4">Advanced Execution (Pips)</h3>
             <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-emerald-500 mb-1">Take Profit</label>
                  <input 
                    type="number" 
                    value={takeProfit} 
                    onChange={(e) => setTakeProfit(parseFloat(e.target.value))}
                    className="w-full bg-black/50 border border-emerald-500/20 rounded-xl p-2.5 text-white focus:outline-none focus:border-emerald-500 font-mono" 
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-red-500 mb-1">Stop Loss</label>
                  <input 
                    type="number" 
                    value={stopLoss} 
                    onChange={(e) => setStopLoss(parseFloat(e.target.value))}
                    className="w-full bg-black/50 border border-red-500/20 rounded-xl p-2.5 text-white focus:outline-none focus:border-red-500 font-mono" 
                  />
                </div>
             </div>
          </div>

          <div className="border-t border-white/10 pt-5">
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                  <Radar size={14} /> Footprint Order-Flow Gate
                </span>
                <input
                  type="checkbox"
                  checked={requireFootprint}
                  onChange={(e) => setRequireFootprint(e.target.checked)}
                  className="accent-cyan-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireFootprint && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Strictness</span>
                  <div className="flex gap-1">
                    {(['balanced', 'strict'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFootprintMode(m)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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

            <div className="mt-3 p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
                  <Compass size={14} /> Session VWAP ±σ Guard
                </span>
                <input
                  type="checkbox"
                  checked={requireSessionVwap}
                  onChange={(e) => setRequireSessionVwap(e.target.checked)}
                  className="accent-sky-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireSessionVwap && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Max Chase Band</span>
                  <div className="flex gap-1">
                    {[1.5, 2.0, 2.5].map((sig) => (
                      <button
                        key={sig}
                        type="button"
                        onClick={() => setSessionVwapMaxSigma(sig)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold cursor-pointer ${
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

            <div className="mt-3 p-3 rounded-xl bg-violet-500/10 border border-violet-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
                  <Gauge size={14} /> Hurst Regime & ADR Gate
                </span>
                <input
                  type="checkbox"
                  checked={requireRegimeGate}
                  onChange={(e) => setRequireRegimeGate(e.target.checked)}
                  className="accent-violet-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireRegimeGate && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Mode</span>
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
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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

            <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                  <Flame size={14} /> Spread-Toxicity & VPIN Pause
                </span>
                <input
                  type="checkbox"
                  checked={requireToxicityGate}
                  onChange={(e) => setRequireToxicityGate(e.target.checked)}
                  className="accent-rose-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireToxicityGate && (
                <div className="space-y-2 pt-2 border-t border-white/10 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-300">Mode</span>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['balanced', 'Balanced'],
                          ['strict', 'Strict'],
                          ['vacuum_only', 'Vacuum'],
                        ] as const
                      ).map(([mId, mLabel]) => (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => setToxicityGateMode(mId)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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
                  {toxicityGateMode !== 'vacuum_only' && (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-300">Max VPIN</span>
                        <div className="flex gap-1">
                          {[60, 70, 80].map((vCap) => (
                            <button
                              key={vCap}
                              type="button"
                              onClick={() => setToxicityMaxVpin(vCap)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold cursor-pointer ${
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
                      <div className="flex items-center justify-between">
                        <span className="text-gray-300">Max Spread Z</span>
                        <div className="flex gap-1">
                          {[2.0, 2.5, 3.5].map((zCap) => (
                            <button
                              key={zCap}
                              type="button"
                              onClick={() => setToxicityMaxSpreadZ(zCap)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold cursor-pointer ${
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
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="mt-3 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                  <Zap size={14} /> Hawkes Burst & Iceberg Gate
                </span>
                <input
                  type="checkbox"
                  checked={requireHawkesGate}
                  onChange={(e) => setRequireHawkesGate(e.target.checked)}
                  className="accent-cyan-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireHawkesGate && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['burst_confirm', 'Burst'],
                        ['iceberg_guard', 'Iceberg'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setHawkesGateMode(mId)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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

            <div className="mt-3 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
                  <GitCompareArrows size={14} /> Auto SMT & 8-FX Strength Gate
                </span>
                <input
                  type="checkbox"
                  checked={requireSmtGate}
                  onChange={(e) => setRequireSmtGate(e.target.checked)}
                  className="accent-indigo-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireSmtGate && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['smt_strict', 'SMT Strict'],
                        ['strength_align', '8-FX'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setSmtGateMode(mId)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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

            <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#D4AF37]">
                  <Magnet size={14} /> Bookmap Liquidity Magnet Gate
                </span>
                <input
                  type="checkbox"
                  checked={requireHeatmapGate}
                  onChange={(e) => setRequireHeatmapGate(e.target.checked)}
                  className="accent-amber-400 w-4 h-4 cursor-pointer"
                />
              </label>
              {requireHeatmapGate && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-gray-300">Mode</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['magnet_align', 'Magnet'],
                        ['avoid_wall', 'No Wall'],
                      ] as const
                    ).map(([mId, mLabel]) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setHeatmapGateMode(mId)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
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
          </div>
        </div>

        <div className="p-6 border-t border-white/10 bg-white/5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} className="border-white/10 text-gray-400 hover:text-white">Cancel</Button>
          <Button 
            onClick={handleUpdate} 
            disabled={isUpdating}
            className="bg-[#D4AF37]/10 text-[#D4AF37] border-[#D4AF37]/30 hover:bg-[#D4AF37]/20 font-bold px-6 transition-colors"
          >
            {isUpdating ? 'Applying...' : 'Apply Changes'}
          </Button>
        </div>
      </motion.div>
    </div>
  );
};

export default ForexBotSettingsModal;
