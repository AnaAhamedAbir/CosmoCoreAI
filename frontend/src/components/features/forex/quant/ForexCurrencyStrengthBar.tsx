import React from 'react';
import {
  GitCompareArrows,
  Scale,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { ForexCrossPairSmtResponse } from '@/services/forexService';

interface ForexCurrencyStrengthBarProps {
  data: ForexCrossPairSmtResponse | null;
  loading: boolean;
  pivotLen: number;
  showSmtLines: boolean;
  showSyntheticCurve: boolean;
  onPivotLenChange: (len: number) => void;
  onToggleSmtLines: () => void;
  onToggleSyntheticCurve: () => void;
  onSelectSymbol?: (sym: string) => void;
  onClose?: () => void;
}

const PIVOT_OPTIONS = [2, 3, 5];

const ForexCurrencyStrengthBarInner: React.FC<ForexCurrencyStrengthBarProps> = ({
  data,
  loading,
  pivotLen,
  showSmtLines,
  showSyntheticCurve,
  onPivotLenChange,
  onToggleSmtLines,
  onToggleSyntheticCurve,
  onSelectSymbol,
  onClose,
}) => {
  const s = data?.summary || null;
  const fv = data?.synthetic_fv || null;
  const activeSmt = s?.active_smt || 'NONE';

  const smtBadge =
    activeSmt === 'BULLISH_SMT'
      ? {
          cls: 'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300',
          icon: <TrendingUp className="w-3 h-3" />,
          label: `BULL SMT vs ${data?.peer_symbol || 'PEER'}`,
        }
      : activeSmt === 'BEARISH_SMT'
        ? {
            cls: 'bg-rose-500/20 border-rose-500/45 text-rose-700 dark:text-rose-300',
            icon: <TrendingDown className="w-3 h-3" />,
            label: `BEAR SMT vs ${data?.peer_symbol || 'PEER'}`,
          }
        : {
            cls: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-700 dark:text-indigo-300',
            icon: <GitCompareArrows className="w-3 h-3" />,
            label: `SYNCED · ${data?.peer_symbol || 'PEER'}`,
          };

  const matrix = data?.currency_strength || [];

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-indigo-500/35 dark:border-indigo-400/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      {/* Row 1: SMT Divergence, Correlation, Lead-Lag, Triangular Synthetic Fair-Value & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center shrink-0">
              <GitCompareArrows className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-300" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
              SMT & 8-FX Matrix
            </span>
            {loading && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300">
                SYNCING...
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => data?.peer_symbol && onSelectSymbol?.(data.peer_symbol)}
            disabled={!data?.peer_symbol || !onSelectSymbol}
            title={data?.peer_symbol ? `Click to inspect SMT sister pair ${data.peer_symbol}` : undefined}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase transition-opacity ${smtBadge.cls} ${
              data?.peer_symbol && onSelectSymbol ? 'cursor-pointer hover:opacity-85' : ''
            }`}
          >
            {smtBadge.icon}
            <span>{smtBadge.label}</span>
          </button>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span title="Rolling correlation & lead-lag with SMT sister pair">
                Corr{' '}
                <b className="text-slate-900 dark:text-white">
                  {s.peer_correlation >= 0 ? '+' : ''}
                  {s.peer_correlation.toFixed(2)}
                </b>{' '}
                <span className="px-1 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 text-[9px] font-bold text-slate-700 dark:text-slate-200">
                  {s.lead_lag_status.replace(/_/g, ' ')}
                </span>
              </span>

              {fv && fv.available && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <span
                    className="inline-flex items-center gap-1"
                    title={`Triangular Synthetic Fair-Value: ${fv.formula} = ${fv.synthetic_price}`}
                  >
                    <Scale className="w-3 h-3 text-indigo-500" />
                    <span className="text-slate-500 dark:text-slate-400">Synth FV</span>
                    <b
                      className={
                        fv.signal === 'UNDERVALUED_BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : fv.signal === 'OVERVALUED_SELL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                      }
                    >
                      {fv.dislocation_pips >= 0 ? '+' : ''}
                      {fv.dislocation_pips.toFixed(1)}p
                    </b>
                    <span className="hidden xl:inline text-slate-400">({fv.formula})</span>
                  </span>
                </>
              )}

              <span className="hidden lg:inline text-slate-300 dark:text-slate-700">|</span>

              <span className="hidden lg:inline">
                Top Flow:{' '}
                <button
                  type="button"
                  onClick={() => onSelectSymbol?.(s.top_divergence_pair)}
                  disabled={!onSelectSymbol}
                  title={`Switch chart to strongest-vs-weakest pair ${s.top_divergence_pair}`}
                  className="font-bold text-amber-700 dark:text-[#D4AF37] hover:underline cursor-pointer"
                >
                  {s.top_divergence_pair}
                </button>{' '}
                <span className="text-slate-400">
                  ({s.base_currency}/{s.quote_currency} {s.pair_strength_spread >= 0 ? '+' : ''}
                  {s.pair_strength_spread.toFixed(0)})
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Pivot Length + Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {PIVOT_OPTIONS.map((pl) => (
              <button
                key={pl}
                type="button"
                onClick={() => onPivotLenChange(pl)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  pivotLen === pl
                    ? 'bg-indigo-600 dark:bg-indigo-500 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`SMT Swing Pivot Sensitivity (${pl}-bar fractal)`}
              >
                P{pl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleSmtLines}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showSmtLines
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Automatic SMT Divergence Lines"
          >
            SMT
          </button>

          <button
            type="button"
            onClick={onToggleSyntheticCurve}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showSyntheticCurve
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Triangular Synthetic Fair-Value Curve"
          >
            Synth FV
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close SMT & 8-Currency Matrix"
              title="Disable SMT Divergence & 8-Currency Strength Matrix"
              className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Compact 8-Currency G8 Institutional Strength Matrix */}
      {matrix.length > 0 && (
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 px-3 py-1.5 border-t border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#050811]">
          {matrix.map((item) => {
            const isBase = s?.base_currency === item.currency;
            const isQuote = s?.quote_currency === item.currency;
            const barColor =
              item.status === 'STRONG'
                ? 'bg-emerald-500'
                : item.status === 'WEAK'
                  ? 'bg-rose-500'
                  : 'bg-indigo-400';
            const textColor =
              item.status === 'STRONG'
                ? 'text-emerald-600 dark:text-emerald-400'
                : item.status === 'WEAK'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-700 dark:text-slate-300';

            return (
              <div
                key={item.currency}
                title={`#${item.rank} ${item.currency}: Score ${item.score.toFixed(1)}/100 (${item.delta_bps >= 0 ? '+' : ''}${item.delta_bps.toFixed(1)} bps across ${item.pairs_used} pairs)`}
                className={`px-2 py-1 rounded-lg border text-[10px] font-mono tabular-nums ${
                  isBase || isQuote
                    ? 'bg-indigo-500/10 border-indigo-500/40 dark:border-indigo-400/45'
                    : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200/80 dark:border-white/[0.07]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-black text-slate-900 dark:text-white flex items-center gap-0.5">
                    {item.currency}
                    {isBase && <span className="text-[8px] text-emerald-500">B</span>}
                    {isQuote && <span className="text-[8px] text-amber-500">Q</span>}
                  </span>
                  <span className={`font-bold ${textColor}`}>{item.score.toFixed(0)}</span>
                </div>
                <div className="mt-1 h-1 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, Math.max(4, item.score))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ForexCurrencyStrengthBar = React.memo(ForexCurrencyStrengthBarInner);
