import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Flame,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ForexToxicityVpinResponse } from '@/services/forexService';

interface ForexToxicityBarProps {
  data: ForexToxicityVpinResponse | null;
  loading: boolean;
  bucketSize: number;
  showVacuumZones: boolean;
  showThermalStrip: boolean;
  showSkewPulse: boolean;
  onBucketSizeChange: (size: number) => void;
  onToggleVacuumZones: () => void;
  onToggleThermalStrip: () => void;
  onToggleSkewPulse: () => void;
  onClose?: () => void;
}

const BUCKET_OPTIONS = [25, 50, 100];

const ForexToxicityBarInner: React.FC<ForexToxicityBarProps> = ({
  data,
  loading,
  bucketSize,
  showVacuumZones,
  showThermalStrip,
  showSkewPulse,
  onBucketSizeChange,
  onToggleVacuumZones,
  onToggleThermalStrip,
  onToggleSkewPulse,
  onClose,
}) => {
  const s = data?.summary || null;
  const regime = s?.toxicity_regime || 'CLEAN';

  const regimeBadge =
    regime === 'LIQUIDITY_VACUUM'
      ? {
          cls: 'bg-rose-500/20 border-rose-500/50 text-rose-700 dark:text-rose-300',
          icon: <AlertTriangle className="w-3 h-3" />,
          label: 'LIQUIDITY VACUUM',
        }
      : regime === 'TOXIC_FLOW'
        ? {
            cls: 'bg-orange-500/18 border-orange-500/45 text-orange-700 dark:text-orange-300',
            icon: <Flame className="w-3 h-3" />,
            label: 'TOXIC FLOW',
          }
        : regime === 'ELEVATED'
          ? {
              cls: 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300',
              icon: <Activity className="w-3 h-3" />,
              label: 'ELEVATED',
            }
          : {
              cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
              icon: <ShieldCheck className="w-3 h-3" />,
              label: 'CLEAN BOOK',
            };

  const vpinPct = s ? Math.min(100, Math.max(0, s.vpin_pct)) : 0;
  const isHighVpin = vpinPct >= 65;
  const isSpreadShock = (s?.spread_zscore ?? 0) >= 2.0;

  const sourceTag =
    data?.data_source === 'live_ticks'
      ? { label: `LIVE L1 (${s?.live_ticks_sampled ?? 0}t)`, cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
      : data?.data_source === 'hybrid'
        ? { label: `HYBRID (${s?.live_ticks_sampled ?? 0}t)`, cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' }
        : { label: 'BVC PROXY', cls: 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300' };

  const recentBuckets = (data?.vpin_buckets || []).slice(-12);

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-rose-500/35 dark:border-rose-400/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0">
              <Flame className="w-3.5 h-3.5 text-rose-700 dark:text-rose-300" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-rose-800 dark:text-rose-300">
              Toxicity & VPIN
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
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${regimeBadge.cls}`}
          >
            {regimeBadge.icon}
            <span>
              {regimeBadge.label} · {s ? s.toxicity_score.toFixed(0) : '0'}/100
            </span>
          </span>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span title={`Baseline ${s.session_baseline_spread_pips.toFixed(2)}p in ${s.session}`}>
                Spread{' '}
                <b className={isSpreadShock ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}>
                  {s.spread_pips.toFixed(1)}p
                </b>{' '}
                <span
                  className={`px-1 py-0.5 rounded text-[9px] font-bold ${
                    s.spread_zscore >= 3.0
                      ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                      : s.spread_zscore >= 2.0
                        ? 'bg-orange-500/20 text-orange-700 dark:text-orange-300'
                        : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Z {s.spread_zscore >= 0 ? '+' : ''}
                  {s.spread_zscore.toFixed(2)}σ · {s.session}
                </span>
              </span>

              <span className="text-slate-300 dark:text-slate-700">|</span>

              <div className="flex items-center gap-1.5" title={`Order Flow Imbalance: ${s.signed_ofi_pct >= 0 ? '+' : ''}${s.signed_ofi_pct.toFixed(1)}%`}>
                <span className="text-slate-500 dark:text-slate-400">VPIN</span>
                <div className="w-14 h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      vpinPct >= 75 ? 'bg-rose-500' : isHighVpin ? 'bg-orange-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${vpinPct}%` }}
                  />
                </div>
                <b className={isHighVpin ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}>
                  {s.vpin_pct.toFixed(1)}%
                </b>
                <span
                  className={`text-[9px] font-bold ${
                    s.signed_ofi_pct >= 15
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : s.signed_ofi_pct <= -15
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  ({s.signed_ofi_pct >= 0 ? '+' : ''}
                  {s.signed_ofi_pct.toFixed(0)}% OFI)
                </span>
              </div>

              <span className="hidden lg:inline text-slate-300 dark:text-slate-700">|</span>

              <span
                className="hidden lg:inline-flex items-center gap-1"
                title={`LP Quote-Skew: Bid-led ${s.bid_lead_pct.toFixed(0)}% vs Ask-led ${s.ask_lead_pct.toFixed(0)}% (${s.widening_bias})`}
              >
                <span className="text-slate-500 dark:text-slate-400">LP Skew</span>
                {s.quote_skew_score > 0.18 ? (
                  <ArrowUpRight className="w-3 h-3 text-emerald-500" />
                ) : s.quote_skew_score < -0.18 ? (
                  <ArrowDownRight className="w-3 h-3 text-rose-500" />
                ) : null}
                <b
                  className={
                    s.quote_skew_score > 0.18
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : s.quote_skew_score < -0.18
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-200'
                  }
                >
                  {s.skew_label.replace(/_/g, ' ')}
                </b>
                <span className="text-slate-400">
                  ({s.bid_lead_pct.toFixed(0)}B/{s.ask_lead_pct.toFixed(0)}A)
                </span>
              </span>

              {recentBuckets.length >= 2 && (
                <div
                  className="hidden 2xl:flex items-end gap-0.5 h-4 px-1.5 rounded bg-slate-200/60 dark:bg-white/5 border border-slate-200 dark:border-white/10"
                  title={`Last ${recentBuckets.length} completed ${bucketSize}-tick VPIN buckets`}
                >
                  {recentBuckets.map((bk) => {
                    const hPct = Math.max(18, Math.min(100, bk.imbalance_pct));
                    const colorCls =
                      bk.imbalance_pct >= 70
                        ? 'bg-rose-500'
                        : bk.imbalance_pct >= 50
                          ? 'bg-orange-400'
                          : 'bg-emerald-500';
                    return (
                      <span
                        key={bk.bucket_index}
                        className={`w-1 rounded-t-sm ${colorCls}`}
                        style={{ height: `${hPct}%` }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Controls: Bucket Size + Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {BUCKET_OPTIONS.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => onBucketSizeChange(sz)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  bucketSize === sz
                    ? 'bg-rose-600 dark:bg-rose-500 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`Compute VPIN using ${sz}-tick volume clock buckets`}
              >
                {sz}t
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleVacuumZones}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showVacuumZones
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Liquidity Vacuum & Toxic Flow Heat-Bands"
          >
            Vacuum
          </button>

          <button
            type="button"
            onClick={onToggleThermalStrip}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showThermalStrip
                ? 'bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Bottom VPIN & Toxicity Thermal Strip"
          >
            Strip
          </button>

          <button
            type="button"
            onClick={onToggleSkewPulse}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showSkewPulse
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle On-Chart Live LP Quote-Skew Badge"
          >
            Skew
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Toxicity & VPIN Radar"
              title="Disable Spread-Toxicity, VPIN & LP Quote-Skew Radar"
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

export const ForexToxicityBar = React.memo(ForexToxicityBarInner);
