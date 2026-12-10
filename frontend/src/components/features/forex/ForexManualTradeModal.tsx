import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Award, Calculator, GitCompareArrows, GripVertical, Loader2, Magnet, ShieldAlert, X, Zap } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { FloatingModalCyberFX } from '@/components/common/FloatingModalCyberFX';
import {
  ForexBrokerAccount,
  ForexCrossPairSmtSummary,
  ForexExecutionAnalyticsSummary,
  ForexHawkesSummary,
  ForexLiquidityHeatmapSummary,
  ForexLiveTick,
  ForexToxicitySummary,
  forexService,
} from '@/services/forexService';

interface ForexManualTradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  broker: string;
  symbol: string;
  liveTick?: ForexLiveTick | null;
  toxicitySummary?: ForexToxicitySummary | null;
  hawkesSummary?: ForexHawkesSummary | null;
  smtSummary?: ForexCrossPairSmtSummary | null;
  heatmapSummary?: ForexLiquidityHeatmapSummary | null;
  executionAnalyticsSummary?: ForexExecutionAnalyticsSummary | null;
  accountBalance: number;
  brokerAccounts: ForexBrokerAccount[];
  selectedBrokerAccountId?: number | null;
  onOrderExecuted: () => void;
}

export const ForexManualTradeModal: React.FC<ForexManualTradeModalProps> = ({
  isOpen,
  onClose,
  broker,
  symbol,
  liveTick,
  toxicitySummary = null,
  hawkesSummary = null,
  smtSummary = null,
  heatmapSummary = null,
  executionAnalyticsSummary = null,
  accountBalance,
  brokerAccounts,
  selectedBrokerAccountId,
  onOrderExecuted,
}) => {
  const { isThermalGuardActive } = useDeviceProfile();
  const { modalContainerRef, handleStartDrag, containerStyle } = useFloatingModalDrag({
    isOpen,
    storageKey: 'cosmo_forex_manual_trade_modal_v1',
    defaultWidth: 360,
    defaultHeight: 470,
    maxCapHeight: 540,
    compactMaxCapHeight: 480,
  });

  const [orderType, setOrderType] = useState<'market' | 'limit' | 'stop'>('market');
  const [sizingMode, setSizingMode] = useState<'lot' | 'risk'>('risk');
  const [fixedLot, setFixedLot] = useState(0.05);
  const [riskPercent, setRiskPercent] = useState(1.0);
  const [entryPrice, setEntryPrice] = useState('');
  const [slPips, setSlPips] = useState(20);
  const [tpPips, setTpPips] = useState(40);
  const [maxSpread, setMaxSpread] = useState(3.5);
  const [useNewsFilter, setUseNewsFilter] = useState(false);
  const [useHmrGuard, setUseHmrGuard] = useState(true);
  const [isPaper, setIsPaper] = useState(!selectedBrokerAccountId);
  const [accountIdOverride, setAccountIdOverride] = useState<number | null>(selectedBrokerAccountId ?? null);

  useEffect(() => {
    setAccountIdOverride(selectedBrokerAccountId ?? null);
    if (selectedBrokerAccountId) {
      setIsPaper(false);
    }
  }, [selectedBrokerAccountId, broker]);

  const [submitting, setSubmitting] = useState<'buy' | 'sell' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const calculatedLot = useMemo(() => {
    if (sizingMode === 'lot') return fixedLot;
    const bal = accountBalance > 0 ? accountBalance : 10000;
    const riskUsd = bal * (riskPercent / 100);
    // Approx $10/pip per 1.0 standard lot for USD-quoted pairs
    const pipValPerLot = symbol.includes('JPY') ? 7.0 : symbol.includes('XAU') ? 10.0 : 10.0;
    const raw = slPips > 0 ? riskUsd / (slPips * pipValPerLot) : 0.01;
    return Math.max(0.01, Math.min(50, Math.round(raw * 100) / 100));
  }, [sizingMode, fixedLot, accountBalance, riskPercent, slPips, symbol]);

  const rrRatio = slPips > 0 ? (tpPips / slPips).toFixed(2) : '0.00';

  if (!isOpen || typeof document === 'undefined') return null;

  const matchingAccounts = brokerAccounts.filter((a) => a.broker.toLowerCase() === broker.toLowerCase());

  const submitOrder = async (side: 'buy' | 'sell') => {
    setFeedback(null);
    if (!isPaper && matchingAccounts.length === 0 && !accountIdOverride) {
      setFeedback({ type: 'err', msg: `No live ${broker.toUpperCase()} account connected. Switch to Paper or connect Broker Vault.` });
      return;
    }
    if (orderType !== 'market' && (!entryPrice || parseFloat(entryPrice) <= 0)) {
      setFeedback({ type: 'err', msg: 'Enter target entry price for Limit/Stop order.' });
      return;
    }

    setSubmitting(side);
    try {
      const res = await forexService.placeOrder({
        broker,
        broker_account_id: accountIdOverride,
        symbol,
        side,
        order_type: orderType,
        lot_size: calculatedLot,
        price: orderType !== 'market' ? parseFloat(entryPrice) : undefined,
        stop_loss_pips: slPips > 0 ? slPips : undefined,
        take_profit_pips: tpPips > 0 ? tpPips : undefined,
        max_spread_pips: maxSpread,
        use_news_filter: useNewsFilter,
        use_hmr_guard: useHmrGuard,
        is_paper_trading: isPaper,
      });
      setFeedback({
        type: 'ok',
        msg: `${side.toUpperCase()} ${calculatedLot}L ${symbol} @ ${res.fill_price} (${isPaper ? 'PAPER' : broker.toUpperCase()})`,
      });
      onOrderExecuted();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        msg: err?.response?.data?.detail || err?.message || 'Execution failed.',
      });
    } finally {
      setSubmitting(null);
    }
  };

  return createPortal(
    <div
      ref={modalContainerRef}
      style={containerStyle}
      className="fixed w-[360px] max-w-[calc(100vw-12px)] rounded-xl border border-cyan-500/40 bg-[#070b14] shadow-2xl z-[99999] overflow-hidden flex flex-col select-none"
    >
      <FloatingModalCyberFX color="cyan" isThermalGuard={isThermalGuardActive} />
      <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-emerald-400" />

      <div
        onMouseDown={handleStartDrag}
        onTouchStart={handleStartDrag}
        style={{ touchAction: 'none' }}
        className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-white/[0.03] cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 pointer-events-none">
          <GripVertical className="w-3.5 h-3.5 text-cyan-400" />
          <div>
            <h3 className="text-xs font-black text-white tracking-wide uppercase">
              Forex Execution Ticket
            </h3>
            <p className="text-[9px] font-mono text-slate-400">
              {broker.toUpperCase()} · {symbol} · {liveTick ? `${liveTick.spread}p spread` : 'Live'}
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

      <div className="p-3 space-y-3 overflow-y-auto custom-scrollbar text-xs">
        {/* Paper vs Live Account Mode */}
        <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/40 border border-white/10">
          <span className="text-[10px] font-mono uppercase text-slate-400">Execution Mode</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsPaper(true)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                isPaper ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Paper
            </button>
            <button
              type="button"
              onClick={() => setIsPaper(false)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                !isPaper ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Live API
            </button>
          </div>
        </div>

        {!isPaper && matchingAccounts.length > 0 && (
          <select
            value={accountIdOverride ?? matchingAccounts[0].id}
            onChange={(e) => setAccountIdOverride(Number(e.target.value))}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-[11px] font-mono text-white outline-none"
          >
            {matchingAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.environment.toUpperCase()} · {a.account_id})
              </option>
            ))}
          </select>
        )}

        {/* Order Type */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-black/40 border border-white/10">
          {(['market', 'limit', 'stop'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setOrderType(t)}
              className={`py-1 rounded text-[10px] font-mono font-bold uppercase cursor-pointer ${
                orderType === t ? 'bg-[#D4AF37] text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {orderType !== 'market' && (
          <div>
            <label className="block text-[10px] font-mono text-slate-400 mb-1">Trigger Price</label>
            <input
              type="number"
              step="any"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              placeholder={liveTick?.ask || '1.09250'}
              className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs font-mono text-white outline-none focus:border-cyan-400"
            />
          </div>
        )}

        {/* Auto Lot / Risk Calculator */}
        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[10px] font-mono font-bold text-[#D4AF37] uppercase">
              <Calculator className="w-3 h-3" /> Position Sizing
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setSizingMode('risk')}
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer ${
                  sizingMode === 'risk' ? 'bg-[#D4AF37]/25 text-[#D4AF37]' : 'text-slate-500'
                }`}
              >
                Risk %
              </button>
              <button
                type="button"
                onClick={() => setSizingMode('lot')}
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer ${
                  sizingMode === 'lot' ? 'bg-[#D4AF37]/25 text-[#D4AF37]' : 'text-slate-500'
                }`}
              >
                Fixed Lot
              </button>
            </div>
          </div>

          {sizingMode === 'risk' ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1">
                <label className="text-[9px] text-slate-400 block">Risk (% of ${accountBalance.toFixed(0)})</label>
                <input
                  type="number"
                  step="0.25"
                  min="0.1"
                  max="20"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(parseFloat(e.target.value) || 0.5)}
                  className="w-full mt-0.5 px-2 py-1 rounded bg-black/50 border border-white/10 text-xs font-mono text-white"
                />
              </div>
              <div className="text-right">
                <span className="text-[9px] text-slate-400 block">Computed Lot</span>
                <span className="text-sm font-mono font-black text-emerald-400">{calculatedLot} L</span>
              </div>
            </div>
          ) : (
            <div>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={fixedLot}
                onChange={(e) => setFixedLot(parseFloat(e.target.value) || 0.01)}
                className="w-full px-2 py-1 rounded bg-black/50 border border-white/10 text-xs font-mono text-white"
              />
            </div>
          )}
        </div>

        {/* SL / TP in Pips */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-mono text-rose-400 mb-1">Stop Loss (Pips)</label>
            <input
              type="number"
              min="0"
              value={slPips}
              onChange={(e) => setSlPips(parseFloat(e.target.value) || 0)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-rose-500/30 text-xs font-mono text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-emerald-400 mb-1">
              Take Profit (Pips · {rrRatio}R)
            </label>
            <input
              type="number"
              min="0"
              value={tpPips}
              onChange={(e) => setTpPips(parseFloat(e.target.value) || 0)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-black/50 border border-emerald-500/30 text-xs font-mono text-white outline-none"
            />
          </div>
        </div>

        {/* 1-Click MFE/MAE Quant SL/TP Calibration Hint (Module #8) */}
        {executionAnalyticsSummary &&
          executionAnalyticsSummary.total_trades > 0 &&
          executionAnalyticsSummary.optimal_sl_pips != null &&
          executionAnalyticsSummary.optimal_tp_pips != null && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono text-cyan-200">
              <div className="flex items-center gap-1.5 min-w-0">
                <Award className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">
                  Quant Edge ({executionAnalyticsSummary.execution_grade}): SL{' '}
                  <b>{executionAnalyticsSummary.optimal_sl_pips.toFixed(1)}p</b> · TP{' '}
                  <b>{executionAnalyticsSummary.optimal_tp_pips.toFixed(1)}p</b>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSlPips(Math.round(executionAnalyticsSummary.optimal_sl_pips! * 10) / 10);
                  setTpPips(Math.round(executionAnalyticsSummary.optimal_tp_pips! * 10) / 10);
                }}
                className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 font-black uppercase text-[9px] shrink-0 hover:bg-cyan-400 cursor-pointer"
                title={executionAnalyticsSummary.sl_insight}
              >
                Apply
              </button>
            </div>
          )}

        {/* Risk Guards */}
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300 bg-black/30 p-2 rounded-lg border border-white/5">
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={useHmrGuard} onChange={(e) => setUseHmrGuard(e.target.checked)} />
            <span>HMR Guard</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={useNewsFilter} onChange={(e) => setUseNewsFilter(e.target.checked)} />
            <span>News Block</span>
          </label>
          <div className="flex items-center gap-1">
            <span className="text-slate-400">MaxSpd</span>
            <input
              type="number"
              step="0.5"
              value={maxSpread}
              onChange={(e) => setMaxSpread(parseFloat(e.target.value) || 3)}
              className="w-11 px-1 py-0.5 rounded bg-black/50 border border-white/10 text-center font-mono"
            />
          </div>
        </div>

        {/* Live Liquidity Vacuum / Toxic Flow Microstructure Alert (Module #4) */}
        {toxicitySummary &&
          (toxicitySummary.toxicity_regime === 'LIQUIDITY_VACUUM' ||
            toxicitySummary.toxicity_regime === 'TOXIC_FLOW') && (
            <div
              className={`flex items-start gap-2 p-2 rounded-lg border text-[10px] font-mono ${
                toxicitySummary.toxicity_regime === 'LIQUIDITY_VACUUM'
                  ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                  : 'bg-orange-500/15 border-orange-500/45 text-orange-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div className="leading-snug">
                <b className="uppercase">{toxicitySummary.toxicity_regime.replace(/_/g, ' ')}</b> · Z{' '}
                {toxicitySummary.spread_zscore >= 0 ? '+' : ''}
                {toxicitySummary.spread_zscore.toFixed(1)}σ · VPIN {toxicitySummary.vpin_pct.toFixed(0)}% ·{' '}
                {toxicitySummary.recommended_action}
              </div>
            </div>
          )}

        {/* Live Hawkes Algo Burst / Hidden Iceberg Wall Alert (Module #5) */}
        {hawkesSummary && hawkesSummary.active_event && hawkesSummary.active_event !== 'NONE' && (
          <div
            className={`flex items-start gap-2 p-2 rounded-lg border text-[10px] font-mono ${
              hawkesSummary.active_event.startsWith('ICEBERG')
                ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                : 'bg-cyan-500/15 border-cyan-500/45 text-cyan-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <b className="uppercase">{hawkesSummary.active_event.replace(/_/g, ' ')}</b> · λ{' '}
              {hawkesSummary.burst_ratio.toFixed(1)}× · ER {Math.round(hawkesSummary.efficiency_ratio * 100)}% ·{' '}
              {hawkesSummary.recommended_action}
            </div>
          </div>
        )}

        {/* Live Cross-Pair SMT Divergence Alert (Module #6) */}
        {smtSummary && smtSummary.active_smt && smtSummary.active_smt !== 'NONE' && (
          <div
            className={`flex items-start gap-2 p-2 rounded-lg border text-[10px] font-mono ${
              smtSummary.active_smt === 'BULLISH_SMT'
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/45 text-rose-300'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <b className="uppercase">{smtSummary.active_smt.replace(/_/g, ' ')}</b> · Strength{' '}
              {smtSummary.pair_strength_spread >= 0 ? '+' : ''}
              {smtSummary.pair_strength_spread.toFixed(0)} · {smtSummary.recommended_action}
            </div>
          </div>
        )}

        {/* Live Bookmap Stop-Hunt Magnet Alert (Module #7) */}
        {heatmapSummary && heatmapSummary.magnet_bias !== 'BALANCED' && (
          <div className="flex items-start gap-2 p-2 rounded-lg border bg-amber-500/15 border-amber-500/45 text-amber-300 text-[10px] font-mono">
            <Magnet className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <b className="uppercase">
                {heatmapSummary.magnet_bias === 'BULL_MAGNET_UP'
                  ? `MAGNET UP ${Math.round(heatmapSummary.upward_gravity_pct)}%`
                  : `MAGNET DOWN ${Math.round(heatmapSummary.downward_gravity_pct)}%`}
              </b>{' '}
              · {heatmapSummary.recommended_action}
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`p-2 rounded-lg text-[11px] font-mono flex items-start gap-1.5 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{feedback.msg}</span>
          </div>
        )}

        {/* BUY / SELL Buttons */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => submitOrder('sell')}
            className="py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/40 font-black text-xs uppercase tracking-wider transition-all flex flex-col items-center cursor-pointer disabled:opacity-50"
          >
            <span>{submitting === 'sell' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'SELL / SHORT'}</span>
            {liveTick && <span className="text-[10px] font-mono opacity-80">{liveTick.bid}</span>}
          </button>
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => submitOrder('buy')}
            className="py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/40 font-black text-xs uppercase tracking-wider transition-all flex flex-col items-center cursor-pointer disabled:opacity-50"
          >
            <span>{submitting === 'buy' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'BUY / LONG'}</span>
            {liveTick && <span className="text-[10px] font-mono opacity-80">{liveTick.ask}</span>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
