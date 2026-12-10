import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Loader2, X, Zap } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { FloatingModalCyberFX } from '@/components/common/FloatingModalCyberFX';
import { ForexBrokerAccount, forexService } from '@/services/forexService';

interface ForexDeployBotModalProps {
  isOpen: boolean;
  onClose: () => void;
  broker: string;
  symbol: string;
  timeframe: string;
  brokerAccounts: ForexBrokerAccount[];
  onDeploySuccess?: (botId: number) => void;
}

const STRATEGIES = [
  'Forex WallHunter FX',
  'SMC OrderBlock FX',
  'ICT Killzone Sweep',
  'London Breakout',
  'EMA Mean Reversion',
  'ML Ensemble FX',
];

export const ForexDeployBotModal: React.FC<ForexDeployBotModalProps> = ({
  isOpen,
  onClose,
  broker,
  symbol,
  timeframe,
  brokerAccounts,
  onDeploySuccess,
}) => {
  const { isThermalGuardActive } = useDeviceProfile();
  const { modalContainerRef, handleStartDrag, containerStyle } = useFloatingModalDrag({
    isOpen,
    storageKey: 'cosmo_forex_deploy_bot_modal_v1',
    defaultWidth: 365,
    defaultHeight: 465,
    maxCapHeight: 530,
    compactMaxCapHeight: 470,
  });

  const [botName, setBotName] = useState('');
  const [strategy, setStrategy] = useState(STRATEGIES[0]);
  const [lotSize, setLotSize] = useState(0.05);
  const [slPips, setSlPips] = useState(20);
  const [tpPips, setTpPips] = useState(40);
  const [maxSpreadPips, setMaxSpreadPips] = useState(2.0);
  const [useNewsFilter, setUseNewsFilter] = useState(true);
  const [enableTrailing, setEnableTrailing] = useState(false);
  const [enableBreakeven, setEnableBreakeven] = useState(true);
  const [requireFootprint, setRequireFootprint] = useState(true);
  const [footprintMode, setFootprintMode] = useState<'balanced' | 'strict'>('balanced');
  const [requireSessionVwap, setRequireSessionVwap] = useState(false);
  const [sessionVwapMaxSigma, setSessionVwapMaxSigma] = useState(2.0);
  const [requireRegimeGate, setRequireRegimeGate] = useState(false);
  const [regimeGateMode, setRegimeGateMode] = useState<'auto' | 'trend_only' | 'mean_revert_only' | 'avoid_chop'>('auto');
  const [requireToxicityGate, setRequireToxicityGate] = useState(false);
  const [toxicityGateMode, setToxicityGateMode] = useState<'balanced' | 'strict' | 'vacuum_only'>('balanced');
  const [requireHawkesGate, setRequireHawkesGate] = useState(false);
  const [hawkesGateMode, setHawkesGateMode] = useState<'balanced' | 'burst_confirm' | 'iceberg_guard'>('balanced');
  const [requireSmtGate, setRequireSmtGate] = useState(false);
  const [smtGateMode, setSmtGateMode] = useState<'balanced' | 'smt_strict' | 'strength_align'>('balanced');
  const [requireHeatmapGate, setRequireHeatmapGate] = useState(false);
  const [heatmapGateMode, setHeatmapGateMode] = useState<'balanced' | 'magnet_align' | 'avoid_wall'>('balanced');
  const [london, setLondon] = useState(true);
  const [ny, setNy] = useState(true);
  const matchingAccounts = brokerAccounts.filter((a) => a.broker.toLowerCase() === broker.toLowerCase());
  const [isPaper, setIsPaper] = useState(matchingAccounts.length === 0);
  const [selectedAcctId, setSelectedAcctId] = useState<number | null>(matchingAccounts[0]?.id ?? null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const first = brokerAccounts.find((a) => a.broker.toLowerCase() === broker.toLowerCase()) || null;
    setSelectedAcctId(first?.id ?? null);
    setIsPaper(!first);
  }, [broker, brokerAccounts]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleDeploy = async () => {
    setErrorMsg('');
    if (!isPaper && matchingAccounts.length === 0 && !selectedAcctId) {
      setErrorMsg(`Connect a ${broker.toUpperCase()} API account first or keep Paper Mode enabled.`);
      return;
    }

    setLoading(true);
    try {
      const bot = await forexService.createBot({
        name: botName.trim() || `${broker.toUpperCase()} ${strategy.split(' ')[0]} · ${symbol}`,
        pair: symbol,
        strategy,
        broker,
        broker_account_id: isPaper ? null : selectedAcctId ?? matchingAccounts[0]?.id ?? null,
        timeframe,
        lot_size: lotSize,
        leverage: broker === 'exness' ? 500 : 50,
        max_drawdown_percent: 5.0,
        use_news_filter: useNewsFilter,
        max_spread_pips: maxSpreadPips,
        default_stop_loss: slPips,
        default_take_profit: tpPips,
        is_paper_trading: isPaper,
        config: {
          enable_trailing_stop: enableTrailing,
          enable_breakeven: enableBreakeven,
          require_footprint_confirmation: requireFootprint,
          footprint_confirm_mode: footprintMode,
          require_session_vwap_gate: requireSessionVwap,
          session_vwap_anchor: 'session',
          session_vwap_max_sigma: sessionVwapMaxSigma,
          require_regime_gate: requireRegimeGate,
          regime_gate_mode: regimeGateMode,
          require_toxicity_gate: requireToxicityGate,
          toxicity_gate_mode: toxicityGateMode,
          toxicity_max_vpin: 70.0,
          toxicity_max_spread_z: 2.5,
          require_hawkes_gate: requireHawkesGate,
          hawkes_gate_mode: hawkesGateMode,
          hawkes_sensitivity: 'balanced',
          require_smt_gate: requireSmtGate,
          smt_gate_mode: smtGateMode,
          require_heatmap_gate: requireHeatmapGate,
          heatmap_gate_mode: heatmapGateMode,
          trading_sessions: { london, ny, tokyo: false, sydney: false },
        },
      });
      onDeploySuccess?.(bot.id);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to deploy Forex bot.');
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div
      ref={modalContainerRef}
      style={containerStyle}
      className="fixed w-[365px] max-w-[calc(100vw-12px)] rounded-xl border border-[#D4AF37]/45 bg-[#070b14] shadow-2xl z-[99999] overflow-hidden flex flex-col select-none"
    >
      <FloatingModalCyberFX color="amber" isThermalGuard={isThermalGuardActive} />
      <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-[#D4AF37] to-emerald-400" />

      <div
        onMouseDown={handleStartDrag}
        onTouchStart={handleStartDrag}
        style={{ touchAction: 'none' }}
        className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-white/[0.03] cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 pointer-events-none">
          <GripVertical className="w-3.5 h-3.5 text-[#D4AF37]" />
          <div>
            <h3 className="text-xs font-black italic text-white uppercase tracking-wide">
              <span className="text-[#D4AF37]">{broker.toUpperCase()}</span> FOREX ALGO BOT
            </h3>
            <p className="text-[9px] font-mono text-slate-400">
              {symbol} · {timeframe} · {lotSize} Lot
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 space-y-2.5 overflow-y-auto custom-scrollbar text-xs">
        <div>
          <label className="block text-[10px] font-mono text-slate-400 mb-1">Bot Name</label>
          <input
            type="text"
            value={botName}
            onChange={(e) => setBotName(e.target.value)}
            placeholder={`${broker.toUpperCase()} Sniper · ${symbol}`}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div>
          <label className="block text-[10px] font-mono text-slate-400 mb-1">Strategy Engine</label>
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white outline-none focus:border-[#D4AF37]"
          >
            {STRATEGIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] font-mono text-slate-400 mb-1">Lots</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={lotSize}
              onChange={(e) => setLotSize(parseFloat(e.target.value) || 0.01)}
              className="w-full px-2 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-rose-400 mb-1">SL Pips</label>
            <input
              type="number"
              value={slPips}
              onChange={(e) => setSlPips(parseFloat(e.target.value) || 10)}
              className="w-full px-2 py-1.5 rounded-lg bg-black/50 border border-rose-500/30 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-emerald-400 mb-1">TP Pips</label>
            <input
              type="number"
              value={tpPips}
              onChange={(e) => setTpPips(parseFloat(e.target.value) || 20)}
              className="w-full px-2 py-1.5 rounded-lg bg-black/50 border border-emerald-500/30 text-xs font-mono text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] bg-black/30 p-2.5 rounded-xl border border-white/5">
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input type="checkbox" checked={useNewsFilter} onChange={(e) => setUseNewsFilter(e.target.checked)} />
            <span>News Filter</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input type="checkbox" checked={enableBreakeven} onChange={(e) => setEnableBreakeven(e.target.checked)} />
            <span>Auto Breakeven</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input type="checkbox" checked={enableTrailing} onChange={(e) => setEnableTrailing(e.target.checked)} />
            <span>Trailing Stop</span>
          </label>
          <div className="flex items-center justify-between gap-1 text-slate-300">
            <span className="text-[10px]">Max Spd</span>
            <input
              type="number"
              step="0.1"
              value={maxSpreadPips}
              onChange={(e) => setMaxSpreadPips(parseFloat(e.target.value) || 2)}
              className="w-12 px-1 py-0.5 rounded bg-black/50 border border-white/10 text-center font-mono text-[11px]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 bg-[#D4AF37]/10 p-2.5 rounded-xl border border-[#D4AF37]/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-[#D4AF37] font-bold">
            <input
              type="checkbox"
              checked={requireFootprint}
              onChange={(e) => setRequireFootprint(e.target.checked)}
            />
            <span>Footprint Order-Flow Filter</span>
          </label>
          {requireFootprint && (
            <div className="flex items-center gap-1">
              {(['balanced', 'strict'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFootprintMode(m)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    footprintMode === m
                      ? 'bg-[#D4AF37] text-slate-950'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-sky-500/10 p-2.5 rounded-xl border border-sky-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-sky-300 font-bold">
            <input
              type="checkbox"
              checked={requireSessionVwap}
              onChange={(e) => setRequireSessionVwap(e.target.checked)}
            />
            <span>Session VWAP ±σ Guard</span>
          </label>
          {requireSessionVwap && (
            <div className="flex items-center gap-1">
              {[1.5, 2.0, 2.5].map((sig) => (
                <button
                  key={sig}
                  type="button"
                  onClick={() => setSessionVwapMaxSigma(sig)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold cursor-pointer ${
                    sessionVwapMaxSigma === sig
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  ±{sig}σ
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-violet-500/10 p-2.5 rounded-xl border border-violet-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-violet-300 font-bold">
            <input
              type="checkbox"
              checked={requireRegimeGate}
              onChange={(e) => setRequireRegimeGate(e.target.checked)}
            />
            <span>Hurst Regime & ADR Gate</span>
          </label>
          {requireRegimeGate && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['auto', 'Auto'],
                  ['trend_only', 'Trend'],
                  ['avoid_chop', 'NoChop'],
                ] as const
              ).map(([mId, mLabel]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setRegimeGateMode(mId)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    regimeGateMode === mId
                      ? 'bg-violet-500 text-white'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-rose-500/10 p-2.5 rounded-xl border border-rose-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-rose-300 font-bold">
            <input
              type="checkbox"
              checked={requireToxicityGate}
              onChange={(e) => setRequireToxicityGate(e.target.checked)}
            />
            <span>Toxic Flow & VPIN Pause</span>
          </label>
          {requireToxicityGate && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['balanced', 'Bal'],
                  ['strict', 'Strict'],
                  ['vacuum_only', 'Vac'],
                ] as const
              ).map(([mId, mLabel]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setToxicityGateMode(mId)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    toxicityGateMode === mId
                      ? 'bg-rose-500 text-white'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-cyan-500/10 p-2.5 rounded-xl border border-cyan-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-cyan-300 font-bold">
            <input
              type="checkbox"
              checked={requireHawkesGate}
              onChange={(e) => setRequireHawkesGate(e.target.checked)}
            />
            <span>Hawkes & Iceberg Wall Gate</span>
          </label>
          {requireHawkesGate && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['balanced', 'Bal'],
                  ['burst_confirm', 'Burst'],
                  ['iceberg_guard', 'Wall'],
                ] as const
              ).map(([mId, mLabel]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setHawkesGateMode(mId)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    hawkesGateMode === mId
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-indigo-500/10 p-2.5 rounded-xl border border-indigo-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-indigo-300 font-bold">
            <input
              type="checkbox"
              checked={requireSmtGate}
              onChange={(e) => setRequireSmtGate(e.target.checked)}
            />
            <span>SMT & 8-FX Strength Gate</span>
          </label>
          {requireSmtGate && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['balanced', 'Bal'],
                  ['smt_strict', 'SMT'],
                  ['strength_align', '8-FX'],
                ] as const
              ).map(([mId, mLabel]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setSmtGateMode(mId)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    smtGateMode === mId
                      ? 'bg-indigo-500 text-white'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/30 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-[#D4AF37] font-bold">
            <input
              type="checkbox"
              checked={requireHeatmapGate}
              onChange={(e) => setRequireHeatmapGate(e.target.checked)}
            />
            <span>Bookmap Liquidity Magnet</span>
          </label>
          {requireHeatmapGate && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['balanced', 'Bal'],
                  ['magnet_align', 'Mag'],
                  ['avoid_wall', 'Wall'],
                ] as const
              ).map(([mId, mLabel]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setHeatmapGateMode(mId)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase cursor-pointer ${
                    heatmapGateMode === mId
                      ? 'bg-[#D4AF37] text-slate-950'
                      : 'bg-black/40 text-slate-400 hover:text-white'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between bg-black/30 p-2 rounded-lg border border-white/5 text-[11px]">
          <span className="text-slate-400">Sessions:</span>
          <div className="flex gap-3">
            <label className="flex items-center gap-1 cursor-pointer text-slate-200">
              <input type="checkbox" checked={london} onChange={(e) => setLondon(e.target.checked)} /> London
            </label>
            <label className="flex items-center gap-1 cursor-pointer text-slate-200">
              <input type="checkbox" checked={ny} onChange={(e) => setNy(e.target.checked)} /> New York
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-black/40 border border-white/10">
          <span className="text-[10px] font-mono uppercase text-slate-400">Account</span>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setIsPaper(true)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                isPaper ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              Paper
            </button>
            <button
              type="button"
              onClick={() => setIsPaper(false)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                !isPaper ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              Live API
            </button>
          </div>
        </div>

        {!isPaper && matchingAccounts.length > 0 && (
          <select
            value={selectedAcctId ?? matchingAccounts[0].id}
            onChange={(e) => setSelectedAcctId(Number(e.target.value))}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-[11px] font-mono text-white outline-none"
          >
            {matchingAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.environment.toUpperCase()} · {a.account_id})
              </option>
            ))}
          </select>
        )}

        {errorMsg && (
          <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleDeploy}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 hover:brightness-110 cursor-pointer disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 fill-current" />}
          Deploy Forex Bot
        </button>
      </div>
    </div>,
    document.body
  );
};
