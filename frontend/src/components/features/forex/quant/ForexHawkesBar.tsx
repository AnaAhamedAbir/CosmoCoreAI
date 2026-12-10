import React from 'react';
import {
  Activity,
  Layers,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  ForexHawkesIcebergResponse,
  ForexHawkesSensitivity,
} from '@/services/forexService';

interface ForexHawkesBarProps {
  data: ForexHawkesIcebergResponse | null;
  loading: boolean;
  sensitivity: ForexHawkesSensitivity;
  showMarkers: boolean;
  showIntensityStrip: boolean;
  showLivePill: boolean;
  onSensitivityChange: (sens: ForexHawkesSensitivity) => void;
  onToggleMarkers: () => void;
  onToggleIntensityStrip: () => void;
  onToggleLivePill: () => void;
  onClose?: () => void;
}

const SENSITIVITY_OPTIONS: Array<[ForexHawkesSensitivity, string]> = [
  ['fast', 'Fast'],
  ['balanced', 'Bal'],
  ['smooth', 'Smooth'],
];

const ForexHawkesBarInner: React.FC<ForexHawkesBarProps> = ({
  data,
  loading,
  sensitivity,
  showMarkers,
  showIntensityStrip,
  showLivePill,
  onSensitivityChange,
  onToggleMarkers,
  onToggleIntensityStrip,
  onToggleLivePill,
  onClose,
}) => {
  const s = data?.summary || null;
  const st = s?.state || 'CALM';

  const stateBadge =
    st === 'ICEBERG_WALL'
      ? {
          cls: 'bg-amber-500/20 border-amber-500/50 text-amber-800 dark:text-amber-300',
          icon: <ShieldAlert className="w-3 h-3" />,
          label: s?.active_event === 'ICEBERG_BID' ? 'ICEBERG BID WALL' : 'ICEBERG ASK WALL',
        }
      : st === 'ALGO_BURST'
        ? {
            cls:
              s?.active_event === 'ALGO_BURST_SELL'
                ? 'bg-pink-500/20 border-pink-500/50 text-pink-700 dark:text-pink-300'
                : 'bg-cyan-500/20 border-cyan-500/50 text-cyan-800 dark:text-cyan-300',
            icon: <Zap className="w-3 h-3" />,
            label: s?.active_event === 'ALGO_BURST_SELL' ? 'ALGO BURST ↓' : 'ALGO BURST ↑',
          }
        : st === 'BURST_ACTIVE' || st === 'ELEVATED'
          ? {
              cls: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300',
              icon: <Sparkles className="w-3 h-3" />,
              label: st === 'BURST_ACTIVE' ? 'HFT BURST' : 'ELEVATED FLOW',
            }
          : {
              cls: 'bg-slate-200/80 dark:bg-white/10 border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300',
              icon: <Activity className="w-3 h-3" />,
              label: 'CALM ARRIVAL',
            };

  const sourceTag =
    data?.data_source === 'live_ticks'
      ? { label: `LIVE L1 (${s?.live_ticks_sampled ?? 0}t)`, cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
      : data?.data_source === 'hybrid'
        ? { label: `HYBRID (${s?.live_ticks_sampled ?? 0}t)`, cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' }
        : { label: 'OHLC PROXY', cls: 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300' };

  const erPct = s ? Math.round(Math.min(100, Math.max(0, s.efficiency_ratio * 100))) : 50;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-cyan-500/35 dark:border-cyan-400/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-300" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-cyan-800 dark:text-cyan-300">
              Hawkes & Iceberg
            </span>
            <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${sourceTag.cls}`}>
              {sourceTag.label}
            </span>
            {loading && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300">
                SYNCING...
              </span>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${stateBadge.cls}`}
          >
            {stateBadge.icon}
            <span>{stateBadge.label}</span>
          </span>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span title={`Instantaneous Hawkes λ=${s.hawkes_lambda.toFixed(2)}/s vs baseline ${s.baseline_rate.toFixed(2)}/s`}>
                λ(t){' '}
                <b
                  className={
                    s.burst_ratio >= 2.2
                      ? 'text-cyan-700 dark:text-cyan-300'
                      : 'text-slate-900 dark:text-white'
                  }
                >
                  {s.burst_ratio.toFixed(2)}×
                </b>{' '}
                <span className="text-slate-400">({s.hawkes_lambda.toFixed(2)}/s)</span>
              </span>

              <span className="text-slate-300 dark:text-slate-700">|</span>

              <div className="flex items-center gap-1.5" title="Price Efficiency Ratio: High (>=56%) = Algo Burst, Low (<=34%) = Iceberg Absorption">
                <span className="text-slate-500 dark:text-slate-400">ER</span>
                <div className="w-12 h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      erPct >= 56 ? 'bg-cyan-500' : erPct <= 34 ? 'bg-amber-500' : 'bg-violet-500'
                    }`}
                    style={{ width: `${erPct}%` }}
                  />
                </div>
                <b className={erPct <= 34 ? 'text-amber-600 dark:text-amber-300' : 'text-slate-900 dark:text-white'}>
                  {erPct}%
                </b>
              </div>

              <span className="hidden lg:inline text-slate-300 dark:text-slate-700">|</span>

              <span
                className="hidden lg:inline"
                title={`Kyle's Lambda Proxy: ${s.kyle_lambda_pips_per_tick.toFixed(4)} pips/flow unit`}
              >
                Kyle λ{' '}
                <b className={s.kyle_lambda_ratio <= 0.65 ? 'text-amber-600 dark:text-amber-300' : 'text-cyan-700 dark:text-cyan-300'}>
                  {s.kyle_lambda_ratio.toFixed(2)}×
                </b>
              </span>

              <span className="hidden xl:inline text-slate-300 dark:text-slate-700">|</span>

              <span className="hidden xl:inline-flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-slate-400" />
                <span className="text-cyan-700 dark:text-cyan-300 font-bold">{s.algo_bursts_count} Bursts</span>
                <span className="text-slate-400">·</span>
                <span className="text-amber-700 dark:text-amber-300 font-bold">{s.iceberg_walls_count} Icebergs</span>
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Sensitivity + Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {SENSITIVITY_OPTIONS.map(([sId, sLabel]) => (
              <button
                key={sId}
                type="button"
                onClick={() => onSensitivityChange(sId)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  sensitivity === sId
                    ? 'bg-cyan-600 dark:bg-cyan-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`Hawkes decay sensitivity: ${sId}`}
              >
                {sLabel}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleMarkers}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showMarkers
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle ALGO BURST & ICEBERG ABSORPTION Chart Markers"
          >
            Markers
          </button>

          <button
            type="button"
            onClick={onToggleIntensityStrip}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showIntensityStrip
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Bottom Hawkes λ(t) & ER Intensity Strip"
          >
            λ Strip
          </button>

          <button
            type="button"
            onClick={onToggleLivePill}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showLivePill
                ? 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle On-Chart Live Hawkes λ / Iceberg Micro-Pill"
          >
            Pill
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Hawkes & Iceberg Detector"
              title="Disable Hawkes Tick-Intensity & Hidden Iceberg Detector"
              className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const ForexHawkesBar = React.memo(ForexHawkesBarInner);
