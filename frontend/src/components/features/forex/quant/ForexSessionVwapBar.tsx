import React from 'react';
import {
  Compass,
  Crosshair,
  Layers,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import {
  ForexSessionVwapResponse,
  ForexVwapAnchorMode,
} from '@/services/forexService';

interface ForexSessionVwapBarProps {
  symbol: string;
  data: ForexSessionVwapResponse | null;
  loading: boolean;
  anchorMode: ForexVwapAnchorMode;
  showBands: boolean;
  showSessionBoxes: boolean;
  showIbBoxes: boolean;
  showLiquidityRails: boolean;
  onAnchorModeChange: (mode: ForexVwapAnchorMode) => void;
  onToggleBands: () => void;
  onToggleSessionBoxes: () => void;
  onToggleIbBoxes: () => void;
  onToggleLiquidityRails: () => void;
  onClose?: () => void;
}

const ANCHOR_MODES: [ForexVwapAnchorMode, string][] = [
  ['session', 'Session'],
  ['daily', 'Daily'],
  ['weekly', 'Weekly'],
];

const ZONE_STYLE: Record<string, { label: string; cls: string }> = {
  EXTREME_PREMIUM: {
    label: 'EXTREME PREMIUM',
    cls: 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300',
  },
  PREMIUM: {
    label: 'PREMIUM',
    cls: 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300',
  },
  FAIR_VALUE: {
    label: 'FAIR VALUE',
    cls: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300',
  },
  DISCOUNT: {
    label: 'DISCOUNT',
    cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
  },
  EXTREME_DISCOUNT: {
    label: 'EXTREME DISCOUNT',
    cls: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300',
  },
};

const ForexSessionVwapBarInner: React.FC<ForexSessionVwapBarProps> = ({
  symbol,
  data,
  loading,
  anchorMode,
  showBands,
  showSessionBoxes,
  showIbBoxes,
  showLiquidityRails,
  onAnchorModeChange,
  onToggleBands,
  onToggleSessionBoxes,
  onToggleIbBoxes,
  onToggleLiquidityRails,
  onClose,
}) => {
  const s = data?.summary || null;
  const zone = ZONE_STYLE[s?.zone_label || 'FAIR_VALUE'] || ZONE_STYLE.FAIR_VALUE;
  const zScore = s ? s.z_score : 0;
  const pipsDiff = s ? s.price_vs_vwap_pips : 0;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-sky-500/35 dark:border-sky-400/30 overflow-hidden shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      {/* Row 1: Institutional VWAP, Z-Score & Empirical Liquidity Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
              <Compass className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
            </span>
            <span className="text-[11px] font-mono font-black uppercase tracking-wider text-sky-800 dark:text-sky-300">
              Session VWAP & Liquidity
            </span>
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/5 border border-slate-300 dark:border-white/10 text-[9px] font-mono font-bold text-slate-700 dark:text-slate-300">
              {loading ? 'SYNCING...' : s?.current_session || 'SESSION'}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-mono font-black uppercase ${zone.cls}`}
          >
            {zScore >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            <span>
              {zone.label} ({zScore >= 0 ? '+' : ''}
              {zScore.toFixed(2)}σ)
            </span>
          </span>

          {s && s.current_vwap > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span>
                VWAP{' '}
                <b className="text-amber-700 dark:text-[#F5D061]">
                  {formatExnessPrice(s.current_vwap, symbol)}
                </b>
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span>
                Δ{' '}
                <b className={pipsDiff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {pipsDiff >= 0 ? '+' : ''}
                  {pipsDiff.toFixed(1)}p
                </b>
              </span>
              {s.active_ib_status && s.active_ib_status !== 'NONE' && (
                <>
                  <span className="hidden md:inline text-slate-300 dark:text-slate-700">|</span>
                  <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">
                    <Target className="w-2.5 h-2.5" />
                    {s.active_ib_status.replace(/_/g, ' ')}
                  </span>
                </>
              )}
              {s.sessions_analyzed > 0 && (
                <>
                  <span className="hidden xl:inline text-slate-300 dark:text-slate-700">|</span>
                  <span
                    className="hidden xl:inline text-slate-500 dark:text-slate-400"
                    title={`Empirical sweep stats across ${s.sessions_analyzed} completed Asia sessions`}
                  >
                    Asia Sweep H/L:{' '}
                    <b className="text-slate-900 dark:text-white">
                      {s.asia_high_sweep_pct}%/{s.asia_low_sweep_pct}%
                    </b>{' '}
                    · Reclaim <b className="text-amber-700 dark:text-[#D4AF37]">{s.sweep_reversal_pct}%</b>
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right Controls: Anchor Mode + Layer Toggles + Close */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-black/50 border border-slate-200 dark:border-white/10">
            {ANCHOR_MODES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onAnchorModeChange(id)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  anchorMode === id
                    ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleBands}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showBands
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-[#F5D061]'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle ±1σ / ±2σ Standard Deviation Bands"
          >
            ±2σ Bands
          </button>

          <button
            type="button"
            onClick={onToggleSessionBoxes}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showSessionBoxes
                ? 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Asia / London / NY Killzone Session Boxes"
          >
            <Layers className="w-3 h-3" />
            <span>Sessions</span>
          </button>

          <button
            type="button"
            onClick={onToggleIbBoxes}
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showIbBoxes
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle Initial Balance (First-60m IBH/IBL + 1.5x Extensions)"
          >
            IB Box
          </button>

          <button
            type="button"
            onClick={onToggleLiquidityRails}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors ${
              showLiquidityRails
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
            }`}
            title="Toggle PDH/PDL & Asia/London Liquidity Sweep Rails"
          >
            <Crosshair className="w-3 h-3" />
            <span>Liq Rails{s ? ` (${s.untapped_rails_count})` : ''}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Session VWAP"
              title="Disable Session VWAP & Liquidity"
              className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Nearest Untapped Liquidity Targets (Buy-Side & Sell-Side Magnets) */}
      {s && (s.nearest_above_price || s.nearest_below_price) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[10px] font-mono tabular-nums bg-white dark:bg-[#070b14]">
          <div className="flex flex-wrap items-center gap-3">
            {s.nearest_above_price && s.nearest_above_label && (
              <span className="text-slate-500 dark:text-slate-400">
                Buy-Side Magnet:{' '}
                <b className="text-rose-600 dark:text-rose-400">
                  {s.nearest_above_label} @ {formatExnessPrice(s.nearest_above_price, symbol)}
                </b>
              </span>
            )}
            {s.nearest_below_price && s.nearest_below_label && (
              <span className="text-slate-500 dark:text-slate-400">
                Sell-Side Magnet:{' '}
                <b className="text-emerald-600 dark:text-emerald-400">
                  {s.nearest_below_label} @ {formatExnessPrice(s.nearest_below_price, symbol)}
                </b>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[9px] text-slate-500 dark:text-slate-400">
            <span>
              +1σ <b className="text-slate-700 dark:text-slate-200">{formatExnessPrice(s.upper_1, symbol)}</b>
            </span>
            <span>·</span>
            <span>
              -1σ <b className="text-slate-700 dark:text-slate-200">{formatExnessPrice(s.lower_1, symbol)}</b>
            </span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              ±2σ{' '}
              <b className="text-sky-700 dark:text-sky-300">
                {formatExnessPrice(s.lower_2, symbol)} – {formatExnessPrice(s.upper_2, symbol)}
              </b>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export const ForexSessionVwapBar = React.memo(ForexSessionVwapBarInner);
