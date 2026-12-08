import React, { useMemo } from 'react';
import { Flame, Pin, TrendingDown, TrendingUp, X } from 'lucide-react';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexFootprintBar } from '@/services/forexService';

interface ForexFootprintInspectorProps {
  symbol: string;
  bar: ForexFootprintBar | null;
  pinned: boolean;
  onDismiss: () => void;
}

function formatUtcBarTime(unixSec: number): string {
  const dt = new Date(unixSec * 1000);
  const mon = dt.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${mon} ${day} · ${hh}:${mm} UTC`;
}

const ForexFootprintInspectorInner: React.FC<ForexFootprintInspectorProps> = ({
  symbol,
  bar,
  pinned,
  onDismiss,
}) => {
  const topLevels = useMemo(() => {
    if (!bar || !bar.levels.length) return [];
    return [...bar.levels]
      .sort((a, b) => b.total - a.total)
      .slice(0, 3);
  }, [bar]);

  if (!bar) return null;

  const total = Math.max(1, bar.total_ticks);
  const buyPct = Math.round((bar.buy_ticks / total) * 100);
  const sellPct = 100 - buyPct;

  return (
    <div className="pointer-events-auto w-[235px] sm:w-[255px] rounded-xl bg-white/95 dark:bg-[#070b14]/95 border border-slate-200 dark:border-white/15 shadow-xl p-2.5 text-[10px] font-mono tabular-nums space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 dark:border-white/10 pb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {pinned && <Pin className="w-3 h-3 text-amber-600 dark:text-[#D4AF37] shrink-0" />}
          <span className="font-bold text-slate-900 dark:text-white truncate">
            {formatUtcBarTime(bar.time)}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          title="Dismiss Inspector"
          className="p-0.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Signal Pills (Absorption / Divergence / Unfinished) */}
      {(bar.absorption || bar.divergence || bar.unfinished_high || bar.unfinished_low) && (
        <div className="flex flex-wrap items-center gap-1">
          {bar.absorption && (
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${
                bar.absorption === 'buy'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
              }`}
            >
              <Flame className="w-2.5 h-2.5" />
              {bar.absorption} ABS
            </span>
          )}
          {bar.divergence && (
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${
                bar.divergence === 'bullish'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
              }`}
            >
              {bar.divergence === 'bullish' ? (
                <TrendingUp className="w-2.5 h-2.5" />
              ) : (
                <TrendingDown className="w-2.5 h-2.5" />
              )}
              {bar.divergence} DIV
            </span>
          )}
          {bar.unfinished_high && (
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[9px] font-bold">
              UNF HIGH
            </span>
          )}
          {bar.unfinished_low && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[9px] font-bold">
              UNF LOW
            </span>
          )}
        </div>
      )}

      {/* Buy vs Sell Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-emerald-600 dark:text-emerald-400 font-bold">
            Buy {bar.buy_ticks} ({buyPct}%)
          </span>
          <span className="text-rose-600 dark:text-rose-400 font-bold">
            Sell {bar.sell_ticks} ({sellPct}%)
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-rose-500/40 overflow-hidden">
          <div className="h-full bg-emerald-500 dark:bg-emerald-400" style={{ width: `${buyPct}%` }} />
        </div>
      </div>

      {/* Core Quant Grid */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
          <span className="text-slate-500 dark:text-slate-400 block text-[8px] uppercase">Delta / %</span>
          <b className={bar.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
            {bar.delta >= 0 ? '+' : ''}{bar.delta} ({bar.delta_pct >= 0 ? '+' : ''}{bar.delta_pct}%)
          </b>
        </div>
        <div className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
          <span className="text-slate-500 dark:text-slate-400 block text-[8px] uppercase">CVD / Ticks</span>
          <b className={bar.cvd >= 0 ? 'text-cyan-700 dark:text-cyan-300' : 'text-rose-600 dark:text-rose-300'}>
            {bar.cvd >= 0 ? '+' : ''}{bar.cvd} · {bar.total_ticks}t
          </b>
        </div>
        <div className="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30">
          <span className="text-amber-700 dark:text-[#D4AF37] block text-[8px] uppercase">Candle POC</span>
          <b className="text-slate-900 dark:text-white">{formatExnessPrice(bar.poc, symbol)}</b>
        </div>
        <div className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
          <span className="text-slate-500 dark:text-slate-400 block text-[8px] uppercase">Max / Min Δ</span>
          <b className="text-slate-800 dark:text-slate-200">
            +{bar.max_delta} / {bar.min_delta}
          </b>
        </div>
      </div>

      {/* Top 3 Hot Clusters inside this Candle */}
      {topLevels.length > 0 && (
        <div className="pt-1 border-t border-slate-200 dark:border-white/10 space-y-1">
          <span className="text-[8px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Top Price Clusters (Bid × Ask)
          </span>
          {topLevels.map((lv) => (
            <div
              key={lv.price}
              className="flex items-center justify-between gap-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-50 dark:bg-black/35"
            >
              <span className={lv.is_poc ? 'font-bold text-amber-700 dark:text-[#D4AF37]' : 'text-slate-700 dark:text-slate-300'}>
                {formatExnessPrice(lv.price, symbol)} {lv.is_poc ? '★' : ''}
              </span>
              <span className="flex items-center gap-1">
                <span className="text-rose-600 dark:text-rose-400 font-bold">{lv.bid}</span>
                <span className="text-slate-400">×</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">{lv.ask}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ForexFootprintInspector = React.memo(ForexFootprintInspectorInner);
