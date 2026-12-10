import React from 'react';
import {
  Activity,
  Gauge,
  TrendingUp,
  Waves,
  X,
} from 'lucide-react';
import { ForexRegimeConeResponse } from '@/services/forexService';

interface ForexRegimeBarProps {
  data: ForexRegimeConeResponse | null;
  loading: boolean;
  horizonBars: number;
  showCone: boolean;
  showAdrRails: boolean;
  onHorizonChange: (bars: number) => void;
  onToggleCone: () => void;
  onToggleAdrRails: () => void;
  onClose?: () => void;
}

const HORIZON_OPTIONS = [8, 16, 24];

const ForexRegimeBarInner: React.FC<ForexRegimeBarProps> = ({
  data,
  loading,
  horizonBars,
  showCone,
  showAdrRails,
  onHorizonChange,
  onToggleCone,
  onToggleAdrRails,
  onClose,
}) => {
  const s = data?.summary || null;
  const regime = s?.regime || 'RANDOM_CHOP';

  const regimeBadge =
    regime === 'TRENDING'
      ? {
          cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
          icon: <TrendingUp className="w-3 h-3" />,
          label: 'TRENDING',
        }
      : regime === 'MEAN_REVERTING'
        ? {
            cls: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300',
            icon: <Waves className="w-3 h-3" />,
            label: 'MEAN REVERTING',
          }
        : {
            cls: 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300',
            icon: <Activity className="w-3 h-3" />,
            label: 'RANDOM CHOP',
          };

  const adrPct = s ? Math.min(100, Math.max(0, s.adr_used_pct)) : 0;
  const adrExhausted = (s?.adr_used_pct ?? 0) >= 85;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-violet-500/35 dark:border-violet-400/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-violet-500/15 border border-violet-500/35 flex items-center justify-center shrink-0">
              <Gauge className="w-3.5 h-3.5 text-violet-700 dark:text-violet-300" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-violet-800 dark:text-violet-300">
              Regime & Vol Cone
            </span>
            {loading && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300">
                SYNCING...
              </span>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${regimeBadge.cls}`}
          >
            {regimeBadge.icon}
            <span>
              {regimeBadge.label} · H={s ? s.hurst_exponent.toFixed(2) : '0.50'}
            </span>
          </span>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span>
                YZ Vol{' '}
                <b className="text-slate-900 dark:text-white">{s.yz_annualized_vol_pct.toFixed(1)}%</b>{' '}
                <span
                  className={`px-1 py-0.5 rounded text-[9px] font-bold ${
                    s.vol_regime === 'EXTREME_SHOCK'
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      : s.vol_regime === 'COMPRESSION'
                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                        : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {s.vol_regime} ({s.vol_percentile.toFixed(0)}p)
                </span>
              </span>

              <span className="text-slate-300 dark:text-slate-700">|</span>

              <span>
                Exp ({horizonBars}b):{' '}
                <b className="text-emerald-600 dark:text-emerald-400">±{s.expected_move_1s_pips}p</b>{' '}
                <span className="text-slate-400">(2σ ±{s.expected_move_2s_pips}p)</span>
              </span>

              <span className="hidden xl:inline text-slate-300 dark:text-slate-700">|</span>

              <div className="hidden xl:flex items-center gap-1.5" title={`Today ${s.today_range_pips}p / ${s.adr_pips}p ADR`}>
                <span className="text-slate-500 dark:text-slate-400">ADR</span>
                <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      adrExhausted ? 'bg-rose-500' : 'bg-violet-500'
                    }`}
                    style={{ width: `${adrPct}%` }}
                  />
                </div>
                <b className={adrExhausted ? 'text-rose-600 dark:text-rose-400' : 'text-violet-700 dark:text-violet-300'}>
                  {s.adr_used_pct.toFixed(0)}% ({s.today_range_pips}/{s.adr_pips}p)
                </b>
              </div>
            </div>
          )}
        </div>

        {/* Right Controls: Horizon + Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {HORIZON_OPTIONS.map((hb) => (
              <button
                key={hb}
                type="button"
                onClick={() => onHorizonChange(hb)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  horizonBars === hb
                    ? 'bg-violet-600 dark:bg-violet-500 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`Project Expected Move Cone ${hb} bars ahead`}
              >
                {hb}b
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleCone}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showCone
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle ±1σ / ±2σ Yang-Zhang Expected Move Cone"
          >
            Cone
          </button>

          <button
            type="button"
            onClick={onToggleAdrRails}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showAdrRails
                ? 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Daily ADR High/Low Exhaustion Rails"
          >
            ADR Rails
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Regime & Vol Cone"
              title="Disable Volatility Regime & Expected Move Cone"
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

export const ForexRegimeBar = React.memo(ForexRegimeBarInner);
