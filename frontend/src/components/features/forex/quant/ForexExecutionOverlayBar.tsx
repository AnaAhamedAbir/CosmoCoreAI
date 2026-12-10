import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ForexExecutionOverlayResponse } from '@/services/forexService';

interface ForexExecutionOverlayBarProps {
  data: ForexExecutionOverlayResponse | null;
  loading: boolean;
  showHmrZones: boolean;
  showNewsMarkers: boolean;
  showRolloverZones: boolean;
  onToggleHmrZones: () => void;
  onToggleNewsMarkers: () => void;
  onToggleRolloverZones: () => void;
  onClose?: () => void;
}

function formatCountdown(mins?: number | null): string {
  if (mins === null || mins === undefined) return '—';
  if (mins <= 0) return 'LIVE NOW';
  if (mins < 60) return `in ${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `in ${h}h ${m}m` : `in ${h}h`;
}

const ForexExecutionOverlayBarInner: React.FC<ForexExecutionOverlayBarProps> = ({
  data,
  loading,
  showHmrZones,
  showNewsMarkers,
  showRolloverZones,
  onToggleHmrZones,
  onToggleNewsMarkers,
  onToggleRolloverZones,
  onClose,
}) => {
  const s = data?.summary || null;
  const risk = s?.risk_level || 'SAFE';

  const riskBadge =
    risk === 'DANGER'
      ? {
          cls: 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300',
          icon: <ShieldAlert className="w-3 h-3" />,
          label: 'EXECUTION DANGER',
        }
      : risk === 'CAUTION'
        ? {
            cls: 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-amber-300',
            icon: <AlertTriangle className="w-3 h-3" />,
            label: 'ELEVATED RISK',
          }
        : {
            cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
            icon: <ShieldCheck className="w-3 h-3" />,
            label: 'EXECUTION SAFE',
          };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-rose-500/30 dark:border-rose-400/25 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
              Exness HMR, News & Swap
            </span>
            {loading && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300">
                SYNCING...
              </span>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${riskBadge.cls}`}
          >
            {riskBadge.icon}
            <span>{riskBadge.label}</span>
          </span>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {s.active_hmr_leverage ? (
                <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300 font-bold">
                  HMR 1:{s.active_hmr_leverage} ACTIVE
                </span>
              ) : s.next_hmr_in_min !== null && s.next_hmr_in_min !== undefined ? (
                <span>
                  Next HMR:{' '}
                  <b className="text-amber-700 dark:text-amber-300">
                    1:{s.next_hmr_leverage || '200'} ({formatCountdown(s.next_hmr_in_min)})
                  </b>
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">HMR: Clear</span>
              )}

              <span className="text-slate-300 dark:text-slate-700">|</span>

              {s.next_high_news_title ? (
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="w-3 h-3 text-rose-500 shrink-0" />
                  <b className="text-slate-900 dark:text-white">
                    {s.next_high_news_currency} {s.next_high_news_title}
                  </b>
                  <span className="text-rose-600 dark:text-rose-400 font-bold">
                    ({formatCountdown(s.next_high_news_in_min)} · ±{s.expected_news_shock_pips}p)
                  </span>
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">No High-Impact News Soon</span>
              )}

              <span className="hidden xl:inline text-slate-300 dark:text-slate-700">|</span>

              <span className="hidden xl:inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <Clock className="w-3 h-3 text-violet-500" />
                Swap/Lot:
                <b className={s.swap_long_usd_per_lot >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  L {s.swap_long_usd_per_lot >= 0 ? '+' : ''}${s.swap_long_usd_per_lot.toFixed(2)}
                </b>
                <span>/</span>
                <b className={s.swap_short_usd_per_lot >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  S {s.swap_short_usd_per_lot >= 0 ? '+' : ''}${s.swap_short_usd_per_lot.toFixed(2)}
                </b>
                {s.is_triple_swap_today && (
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 text-violet-700 dark:text-violet-300 text-[9px] font-black">
                    3× WED SWAP
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Right Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleHmrZones}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showHmrZones
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Exness HMR Leverage Cap Zones"
          >
            HMR{s ? ` (${s.hmr_count})` : ''}
          </button>

          <button
            type="button"
            onClick={onToggleNewsMarkers}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showNewsMarkers
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle High & Medium-Impact Macro News Markers"
          >
            News{s ? ` (${s.news_count})` : ''}
          </button>

          <button
            type="button"
            onClick={onToggleRolloverZones}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showRolloverZones
                ? 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle 21:00-22:00 UTC Rollover & Wednesday 3× Swap Ribbons"
          >
            Rollover/Swap
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Exness Execution Overlay"
              title="Disable Exness HMR, News & Swap Overlay"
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

export const ForexExecutionOverlayBar = React.memo(ForexExecutionOverlayBarInner);
