import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Layers,
  Magnet,
  X,
} from 'lucide-react';
import {
  ForexHeatmapIntensity,
  ForexLiquidityHeatmapResponse,
} from '@/services/forexService';

interface ForexLiquidityHeatmapBarProps {
  data: ForexLiquidityHeatmapResponse | null;
  liveSpotPrice?: number | null;
  loading: boolean;
  intensity: ForexHeatmapIntensity;
  showHeatmap: boolean;
  showDepthProfile: boolean;
  showPools: boolean;
  showFvgs: boolean;
  onIntensityChange: (val: ForexHeatmapIntensity) => void;
  onToggleHeatmap: () => void;
  onToggleDepthProfile: () => void;
  onTogglePools: () => void;
  onToggleFvgs: () => void;
  onClose?: () => void;
}

const INTENSITY_OPTIONS: Array<[ForexHeatmapIntensity, string]> = [
  ['subtle', 'Low'],
  ['medium', 'Med'],
  ['vivid', 'Vivid'],
];

const ForexLiquidityHeatmapBarInner: React.FC<ForexLiquidityHeatmapBarProps> = ({
  data,
  liveSpotPrice = null,
  loading,
  intensity,
  showHeatmap,
  showDepthProfile,
  showPools,
  showFvgs,
  onIntensityChange,
  onToggleHeatmap,
  onToggleDepthProfile,
  onTogglePools,
  onToggleFvgs,
  onClose,
}) => {
  const s = data?.summary || null;
  const pipSize = data?.pip_size || 0.0001;
  const liveBslPips =
    s && s.nearest_bsl_price > 0
      ? liveSpotPrice && liveSpotPrice > 0 && pipSize > 0
        ? (s.nearest_bsl_price - liveSpotPrice) / pipSize
        : s.nearest_bsl_pips
      : 0;
  const liveSslPips =
    s && s.nearest_ssl_price > 0
      ? liveSpotPrice && liveSpotPrice > 0 && pipSize > 0
        ? (s.nearest_ssl_price - liveSpotPrice) / pipSize
        : s.nearest_ssl_pips
      : 0;
  const upPct = s ? Math.round(s.upward_gravity_pct) : 50;
  const dnPct = s ? Math.round(s.downward_gravity_pct) : 50;
  const bias = s?.magnet_bias || 'BALANCED';

  const biasBadge =
    bias === 'BULL_MAGNET_UP'
      ? {
          cls: 'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300',
          icon: <ArrowUp className="w-3 h-3" />,
          label: `MAGNET UP ${upPct}%`,
        }
      : bias === 'BEAR_MAGNET_DOWN'
        ? {
            cls: 'bg-rose-500/20 border-rose-500/45 text-rose-700 dark:text-rose-300',
            icon: <ArrowDown className="w-3 h-3" />,
            label: `MAGNET DN ${dnPct}%`,
          }
        : {
            cls: 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-[#D4AF37]',
            icon: <Magnet className="w-3 h-3" />,
            label: `BALANCED ${upPct}/${dnPct}`,
          };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-amber-500/40 dark:border-[#D4AF37]/35 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-[#D4AF37]/15 border border-amber-500/40 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Magnet className="w-3.5 h-3.5 text-amber-700 dark:text-[#D4AF37]" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-amber-800 dark:text-[#D4AF37]">
              Bookmap Heatmap
            </span>
            {loading && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300">
                SYNCING...
              </span>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${biasBadge.cls}`}
          >
            {biasBadge.icon}
            <span>{biasBadge.label}</span>
          </span>

          {s && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {/* Dual Tug-of-War Stop-Hunt Gravity Meter */}
              <div
                className="flex items-center gap-1.5"
                title={`Stop-Hunt Gravity: Upward BSL ${s.upward_gravity_pct.toFixed(1)}% vs Downward SSL ${s.downward_gravity_pct.toFixed(1)}%`}
              >
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">▲{upPct}%</span>
                <div className="w-16 h-1.5 rounded-full bg-rose-500/75 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, s.upward_gravity_pct))}%` }}
                  />
                </div>
                <span className="text-rose-600 dark:text-rose-400 font-bold">▼{dnPct}%</span>
              </div>

              {s.nearest_bsl_price > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <span title={`Nearest High-Gravity Buy-Side Liquidity Pool: ${s.nearest_bsl_label}`}>
                    BSL{' '}
                    <b className="text-rose-600 dark:text-rose-400">
                      {s.nearest_bsl_price.toFixed(data?.decimals ?? 5)}
                    </b>{' '}
                    <span className="text-slate-400">
                      ({liveBslPips >= 0 ? '+' : ''}
                      {liveBslPips.toFixed(1)}p · {Math.round(s.nearest_bsl_heat)}%)
                    </span>
                  </span>
                </>
              )}

              {s.nearest_ssl_price > 0 && (
                <>
                  <span className="hidden lg:inline text-slate-300 dark:text-slate-700">|</span>
                  <span
                    className="hidden lg:inline"
                    title={`Nearest High-Gravity Sell-Side Liquidity Pool: ${s.nearest_ssl_label}`}
                  >
                    SSL{' '}
                    <b className="text-emerald-600 dark:text-emerald-400">
                      {s.nearest_ssl_price.toFixed(data?.decimals ?? 5)}
                    </b>{' '}
                    <span className="text-slate-400">
                      ({liveSslPips >= 0 ? '+' : ''}
                      {liveSslPips.toFixed(1)}p · {Math.round(s.nearest_ssl_heat)}%)
                    </span>
                  </span>
                </>
              )}

              <span className="hidden xl:inline text-slate-300 dark:text-slate-700">|</span>
              <span className="hidden xl:inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <Layers className="w-3 h-3" />
                <span>
                  {s.eqh_eql_count} EQH/L · {s.unmitigated_fvg_count} FVG · {s.total_pools_count} Pools
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Intensity + Layer Toggles + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {INTENSITY_OPTIONS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onIntensityChange(id)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  intensity === id
                    ? 'bg-amber-600 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`Heatmap thermal opacity: ${label}`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleHeatmap}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showHeatmap
                ? 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-[#D4AF37]'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Horizontal Thermal Liquidity Heatmap"
          >
            Heat
          </button>

          <button
            type="button"
            onClick={onToggleDepthProfile}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showDepthProfile
                ? 'bg-pink-500/15 border-pink-500/40 text-pink-700 dark:text-pink-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Right-Edge Liquidity Depth Histogram"
          >
            Depth
          </button>

          <button
            type="button"
            onClick={onTogglePools}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showPools
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle EQH/EQL, PDH/PDL & Round-Number Pool Rails"
          >
            Pools
          </button>

          <button
            type="button"
            onClick={onToggleFvgs}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showFvgs
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Unmitigated Fair Value Gap (FVG) Boxes"
          >
            FVG
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Bookmap Liquidity Heatmap"
              title="Disable Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap"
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

export const ForexLiquidityHeatmapBar = React.memo(ForexLiquidityHeatmapBarInner);
