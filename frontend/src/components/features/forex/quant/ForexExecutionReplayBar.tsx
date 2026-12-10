import React from 'react';
import { Award, Crosshair, Loader2, RefreshCw, Sliders, X } from 'lucide-react';
import { ForexExecutionAnalyticsResponse } from '@/services/forexService';

interface ForexExecutionReplayBarProps {
  data: ForexExecutionAnalyticsResponse | null;
  loading?: boolean;
  showMfeMae: boolean;
  onToggleMfeMae: () => void;
  showSltp: boolean;
  onToggleSltp: () => void;
  includePaper: boolean;
  onToggleIncludePaper: () => void;
  onRefresh?: () => void;
  onClose: () => void;
}

const GRADE_STYLE: Record<string, string> = {
  'A+': 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/40',
  A: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35',
  B: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/35',
  C: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35',
  D: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
  'N/A': 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30',
};

export const ForexExecutionReplayBar: React.FC<ForexExecutionReplayBarProps> = ({
  data,
  loading = false,
  showMfeMae,
  onToggleMfeMae,
  showSltp,
  onToggleSltp,
  includePaper,
  onToggleIncludePaper,
  onRefresh,
  onClose,
}) => {
  const s = data?.summary;
  const grade = s?.execution_grade || 'N/A';
  const gradeCls = GRADE_STYLE[grade] || GRADE_STYLE['N/A'];

  const edgeColor =
    !s || s.total_trades === 0
      ? 'text-slate-500 dark:text-slate-400'
      : s.edge_ratio >= 1.5
        ? 'text-emerald-600 dark:text-emerald-400'
        : s.edge_ratio >= 1.0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-rose-600 dark:text-rose-400';

  const slipColor =
    !s || s.total_trades === 0
      ? 'text-slate-500 dark:text-slate-400'
      : s.avg_slippage_pips <= 0.4
        ? 'text-emerald-600 dark:text-emerald-400'
        : s.avg_slippage_pips <= 1.4
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-rose-600 dark:text-rose-400';

  const sourceLabel =
    s?.data_source === 'broker_deals'
      ? `${(data?.broker || 'BROKER').toUpperCase()} DEALS`
      : s?.data_source === 'mixed'
        ? 'LIVE+PAPER'
        : s?.data_source === 'paper_db'
          ? 'PAPER DB'
          : s?.data_source === 'db_live'
            ? 'LIVE DB'
            : 'SYNC READY';

  return (
    <div className="px-3 py-1.5 border-b border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-[#070b14]/95 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
      {/* Left: Grade, Edge Ratio, Win Rate, MFE/MAE, Slippage, Optimal SL/TP */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 font-black uppercase tracking-wider">
          <Crosshair className="w-3 h-3" />
          EDGE REPLAY
        </span>

        {loading && !s ? (
          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-3 h-3 animate-spin" /> Syncing account executions…
          </span>
        ) : s && s.total_trades > 0 ? (
          <>
            {/* Grade Badge */}
            <span
              title={`${s.sl_insight}\n${s.tp_insight}\n${s.slippage_insight}`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-black ${gradeCls}`}
            >
              <Award className="w-3 h-3" />
              {grade}
            </span>

            {/* Edge Ratio */}
            <span
              title="Edge Ratio = Avg MFE / Avg MAE (>1.5 = Strong institutional entry edge)"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10"
            >
              <span className="text-slate-500 dark:text-slate-400">E-RATIO</span>
              <span className={`font-black ${edgeColor}`}>{s.edge_ratio.toFixed(2)}x</span>
            </span>

            {/* Win Rate & Trade Counts */}
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200">
              <span className="text-slate-500 dark:text-slate-400">WR</span>
              <span className="font-bold">{s.win_rate_pct.toFixed(0)}%</span>
              <span className="text-slate-400">
                ({s.wins}W/{s.losses}L{s.open_trades > 0 ? `·${s.open_trades}O` : ''})
              </span>
            </span>

            {/* MFE / MAE & Capture Efficiency */}
            <span
              title={`Median MFE ${s.median_mfe_pips.toFixed(1)}p | Median MAE ${s.median_mae_pips.toFixed(1)}p | Avg Giveback ${s.avg_giveback_pips.toFixed(1)}p | Entry Precision ${s.avg_entry_precision_pct.toFixed(0)}%`}
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10"
            >
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                MFE {s.avg_mfe_pips.toFixed(1)}p
              </span>
              <span className="text-slate-400">/</span>
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                MAE {s.avg_mae_pips.toFixed(1)}p
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                · Cap <b className="text-slate-800 dark:text-slate-200">{s.avg_capture_efficiency_pct.toFixed(0)}%</b>
              </span>
            </span>

            {/* Slippage & Cost Drag */}
            <span
              title={s.slippage_insight}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10"
            >
              <span className="text-slate-500 dark:text-slate-400">SLIP</span>
              <span className={`font-bold ${slipColor}`}>
                {s.avg_slippage_pips >= 0 ? '+' : ''}
                {s.avg_slippage_pips.toFixed(2)}p
              </span>
              {s.total_cost_drag_usd > 0 && (
                <span className="text-slate-500 dark:text-slate-400">
                  · Drag ${s.total_cost_drag_usd.toFixed(2)}
                </span>
              )}
            </span>

            {/* Quant Optimal SL / TP Calibration */}
            {s.optimal_sl_pips != null && s.optimal_tp_pips != null && (
              <span
                title={`${s.sl_insight}\n${s.tp_insight}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-[#D4AF37] font-bold"
              >
                <Sliders className="w-3 h-3" />
                OPT SL {s.optimal_sl_pips.toFixed(1)}p · TP {s.optimal_tp_pips.toFixed(1)}p
                {s.optimal_rr_ratio ? ` (1:${s.optimal_rr_ratio.toFixed(1)})` : ''}
              </span>
            )}

            <span className="text-[9px] text-slate-400 hidden xl:inline">
              {sourceLabel} · {s.visible_on_chart_trades}/{s.total_trades} on chart
            </span>
          </>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            {s?.sl_insight || 'No account fills on this pair yet — execute a Paper or Live trade to plot MFE/MAE replay.'}
          </span>
        )}
      </div>

      {/* Right: Layer Toggles + Refresh + Close */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleMfeMae}
          className={`px-1.5 py-0.5 rounded border font-bold transition-colors cursor-pointer ${
            showMfeMae
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-500'
          }`}
          title="Toggle translucent MFE/MAE excursion brackets & peak apex diamonds"
        >
          MFE/MAE
        </button>

        <button
          type="button"
          onClick={onToggleSltp}
          className={`px-1.5 py-0.5 rounded border font-bold transition-colors cursor-pointer ${
            showSltp
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-[#D4AF37]'
              : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-500'
          }`}
          title="Toggle historical Stop-Loss / Take-Profit rails"
        >
          SL/TP
        </button>

        <button
          type="button"
          onClick={onToggleIncludePaper}
          className={`px-1.5 py-0.5 rounded border font-bold transition-colors cursor-pointer ${
            includePaper
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
              : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-500'
          }`}
          title="Include local Paper trades alongside Live Exness/OANDA deals"
        >
          PAPER
        </button>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="p-1 rounded border border-slate-200 dark:border-white/10 text-slate-500 hover:text-cyan-500 transition-colors cursor-pointer"
            title="Refresh execution analytics"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded border border-slate-200 dark:border-white/10 text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
          title="Hide Live Account Execution Overlay"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
