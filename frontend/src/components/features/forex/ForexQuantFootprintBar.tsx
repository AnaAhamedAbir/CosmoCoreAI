import React from 'react';
import {
  Activity,
  BarChart3,
  Flame,
  Layers,
  Radar,
  TrendingDown,
  TrendingUp,
  X,
  ZoomIn,
} from 'lucide-react';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexFootprintDisplayMode } from '@/components/features/forex/ForexFootprintPrimitive';
import { ForexFootprintResponse } from '@/services/forexService';

interface ForexQuantFootprintBarProps {
  symbol: string;
  footprint: ForexFootprintResponse | null;
  loading: boolean;
  displayMode: ForexFootprintDisplayMode;
  stepMultiplier: number;
  imbalanceRatio: number;
  showSessionProfile: boolean;
  showStackedZones: boolean;
  showNakedPocs: boolean;
  showDivergence: boolean;
  showAbsorption: boolean;
  showInspector: boolean;
  showDeltaStrip: boolean;
  onDisplayModeChange: (mode: ForexFootprintDisplayMode) => void;
  onStepMultiplierChange: (mult: number) => void;
  onImbalanceRatioChange: (ratio: number) => void;
  onToggleSessionProfile: () => void;
  onToggleStackedZones: () => void;
  onToggleNakedPocs: () => void;
  onToggleDivergence: () => void;
  onToggleAbsorption: () => void;
  onToggleInspector: () => void;
  onToggleDeltaStrip: () => void;
  onZoomClusterView: () => void;
  onClose?: () => void;
}

const DISPLAY_MODES: [ForexFootprintDisplayMode, string][] = [
  ['bid_ask', 'Bid×Ask'],
  ['delta', 'Delta'],
  ['profile', 'Profile'],
];

const STEP_MULTIPLIERS = [0.5, 1, 2, 5];
const IMBALANCE_RATIOS = [2.5, 3, 4];

function formatSigned(n: number): string {
  const abs = Math.abs(n);
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  return `${sign}${Math.round(abs)}`;
}

const ForexQuantFootprintBarInner: React.FC<ForexQuantFootprintBarProps> = ({
  symbol,
  footprint,
  loading,
  displayMode,
  stepMultiplier,
  imbalanceRatio,
  showSessionProfile,
  showStackedZones,
  showNakedPocs,
  showDivergence,
  showAbsorption,
  showInspector,
  showDeltaStrip,
  onDisplayModeChange,
  onStepMultiplierChange,
  onImbalanceRatioChange,
  onToggleSessionProfile,
  onToggleStackedZones,
  onToggleNakedPocs,
  onToggleDivergence,
  onToggleAbsorption,
  onToggleInspector,
  onToggleDeltaStrip,
  onZoomClusterView,
  onClose,
}) => {
  const summary = footprint?.summary || null;
  const bias = summary?.bias || 'NEUTRAL';
  const buyPct = summary ? Math.max(0, Math.min(100, summary.buy_pressure_pct)) : 50;
  const sellPct = Number((100 - buyPct).toFixed(1));

  const sourceLabel =
    footprint?.data_source === 'live_l1_ticks'
      ? 'EXNESS L1 TICK-FLOW'
      : footprint?.data_source === 'sub_candle_tick_flow'
        ? 'SUB-CANDLE TICK-FLOW'
        : 'OHLC TICK-PROFILE';

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-amber-500/35 dark:border-[#D4AF37]/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      {/* Row 1: Institutional Quant Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-[#D4AF37]/15 border border-amber-500/35 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Radar className="w-3.5 h-3.5 text-amber-700 dark:text-[#D4AF37]" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-amber-800 dark:text-[#D4AF37]">
              FX Footprint
            </span>
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/5 border border-slate-300 dark:border-white/10 text-[9px] font-mono font-bold text-slate-700 dark:text-slate-300">
              {loading ? 'SYNCING...' : sourceLabel}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${
              bias === 'BULLISH'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : bias === 'BEARISH'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-300'
            }`}
          >
            {bias === 'BULLISH' ? (
              <TrendingUp className="w-3 h-3" />
            ) : bias === 'BEARISH' ? (
              <TrendingDown className="w-3 h-3" />
            ) : (
              <Activity className="w-3 h-3" />
            )}
            <span>{bias} FLOW</span>
          </span>

          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white dark:bg-black/45 border border-slate-200 dark:border-white/10 text-[10px] font-mono tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">{buyPct.toFixed(0)}%</span>
            <div className="w-16 sm:w-20 h-1.5 rounded-full bg-rose-500/45 overflow-hidden">
              <div
                className="h-full bg-emerald-500 dark:bg-emerald-400"
                style={{ width: `${buyPct}%` }}
              />
            </div>
            <span className="text-rose-600 dark:text-rose-400 font-bold">{sellPct.toFixed(0)}%</span>
          </div>
        </div>

        {/* Key Quant Metrics */}
        <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar text-[10px] font-mono tabular-nums">
          <div className="px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">Bar Δ </span>
            <b className={(summary?.last_bar_delta ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
              {formatSigned(summary?.last_bar_delta ?? 0)}
            </b>
          </div>

          <div className="px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">CVD </span>
            <b className={(summary?.net_cvd ?? 0) >= 0 ? 'text-cyan-700 dark:text-cyan-300' : 'text-rose-600 dark:text-rose-300'}>
              {formatSigned(summary?.net_cvd ?? 0)}
            </b>
          </div>

          {summary && summary.session_poc > 0 && (
            <div className="px-2 py-1 rounded-lg bg-amber-500/10 dark:bg-[#D4AF37]/10 border border-amber-500/35 dark:border-[#D4AF37]/30 whitespace-nowrap">
              <span className="text-amber-700 dark:text-[#D4AF37]">S-POC </span>
              <b className="text-slate-900 dark:text-white">{formatExnessPrice(summary.session_poc, symbol)}</b>
            </div>
          )}

          <div className="hidden md:block px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">Stacks </span>
            <b className="text-amber-700 dark:text-amber-300">{summary?.stacked_imbalance_count ?? 0}</b>
          </div>

          <div className="hidden lg:flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <Flame className="w-3 h-3 text-amber-500 dark:text-amber-400" />
            <span className="text-slate-500 dark:text-slate-400">Abs</span>
            <b className="text-slate-900 dark:text-white">{summary?.absorption_count ?? 0}</b>
          </div>

          <div className="hidden xl:block px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">Div </span>
            <b className="text-cyan-700 dark:text-cyan-300">{summary?.divergence_count ?? 0}</b>
          </div>

          <div className="hidden xl:block px-2 py-1 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">nPOC </span>
            <b className="text-amber-700 dark:text-[#D4AF37]">{summary?.naked_poc_count ?? 0}</b>
          </div>

          {summary && summary.tick_velocity_per_min > 0 && (
            <div className="hidden xl:block px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 whitespace-nowrap">
              <span className="text-emerald-700 dark:text-emerald-300 font-bold">{summary.tick_velocity_per_min} t/m</span>
            </div>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Turn Off Footprint"
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-700 dark:text-rose-300 font-bold whitespace-nowrap cursor-pointer transition-colors"
            >
              <X className="w-3 h-3" />
              <span>Off</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Compact Footprint Controls */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 overflow-x-auto hide-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {DISPLAY_MODES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onDisplayModeChange(id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  displayMode === id
                    ? 'bg-amber-500 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 px-1.5 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            <span className="text-[9px] font-mono uppercase text-slate-500 mr-0.5">Row</span>
            {STEP_MULTIPLIERS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onStepMultiplierChange(m)}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  stepMultiplier === m
                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white border border-transparent'
                }`}
              >
                {m}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 px-1.5 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            <span className="text-[9px] font-mono uppercase text-slate-500 mr-0.5">Imb</span>
            {IMBALANCE_RATIOS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onImbalanceRatioChange(r)}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  imbalanceRatio === r
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white border border-transparent'
                }`}
              >
                {r}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 pl-2 border-l border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={onToggleSessionProfile}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showSessionProfile
                ? 'bg-amber-500/15 dark:bg-[#D4AF37]/20 border-amber-500/45 dark:border-[#D4AF37]/45 text-amber-800 dark:text-[#D4AF37]'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            <span>S-VP</span>
          </button>

          <button
            type="button"
            onClick={onToggleStackedZones}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showStackedZones
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Stacks</span>
          </button>

          <button
            type="button"
            onClick={onToggleNakedPocs}
            title="Toggle Unmitigated Naked POC (nPOC) Gold Rays"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showNakedPocs
                ? 'bg-amber-500/15 dark:bg-[#D4AF37]/20 border-amber-500/45 dark:border-[#D4AF37]/45 text-amber-800 dark:text-[#D4AF37]'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            nPOC
          </button>

          <button
            type="button"
            onClick={onToggleDivergence}
            title="Toggle Price vs Delta Divergence Arrows (▲/▼ DIV)"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showDivergence
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            Div
          </button>

          <button
            type="button"
            onClick={onToggleAbsorption}
            title="Toggle Absorption Markers (ABS)"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showAbsorption
                ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            Abs
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            title="Toggle Draggable Candle Inspector HUD"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showInspector
                ? 'bg-violet-500/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            Inspect
          </button>

          <button
            type="button"
            onClick={onToggleDeltaStrip}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              showDeltaStrip
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            Δ Strip
          </button>

          <button
            type="button"
            onClick={onZoomClusterView}
            title="Zoom in to 24 candles for full Bid × Ask cluster numbers"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#D4AF37] to-amber-500 text-slate-950 text-[10px] font-mono font-black whitespace-nowrap cursor-pointer hover:brightness-110 transition-all"
          >
            <ZoomIn className="w-3 h-3" />
            <span>Zoom Clusters</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const ForexQuantFootprintBar = React.memo(ForexQuantFootprintBarInner);
