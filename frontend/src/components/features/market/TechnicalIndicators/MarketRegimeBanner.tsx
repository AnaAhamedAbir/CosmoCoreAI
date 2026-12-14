import React from 'react';
import { Activity, AlertTriangle, Ban, CheckCircle2, Flame, TrendingUp, Zap } from 'lucide-react';
import { MarketRegime } from './useTechnicalIndicators';

interface MarketRegimeBannerProps {
  regime: MarketRegime | null;
}

const REGIME_STYLES: Record<
  MarketRegime['code'],
  {
    container: string;
    badge: string;
    accentText: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  TRENDING: {
    container: 'border-emerald-500/30 bg-gradient-to-r from-emerald-500/[0.09] via-cyan-500/[0.06] to-slate-900/40',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    accentText: 'text-emerald-300',
    Icon: TrendingUp,
  },
  SQUEEZE: {
    container: 'border-purple-500/35 bg-gradient-to-r from-purple-500/[0.10] via-amber-500/[0.07] to-slate-900/40',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    accentText: 'text-amber-300',
    Icon: Zap,
  },
  RANGING: {
    container: 'border-yellow-500/30 bg-gradient-to-r from-yellow-500/[0.08] via-slate-800/40 to-slate-900/40',
    badge: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/35',
    accentText: 'text-yellow-300',
    Icon: Activity,
  },
  VOLATILE: {
    container: 'border-rose-500/35 bg-gradient-to-r from-rose-500/[0.11] via-orange-500/[0.06] to-slate-900/40',
    badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    accentText: 'text-rose-300',
    Icon: Flame,
  },
};

export const MarketRegimeBanner: React.FC<MarketRegimeBannerProps> = ({ regime }) => {
  if (!regime) return null;

  const style = REGIME_STYLES[regime.code] || REGIME_STYLES.RANGING;
  const Icon = style.Icon;
  const trusted = Array.isArray(regime.trusted_indicators) ? regime.trusted_indicators : [];
  const avoid = Array.isArray(regime.avoid_indicators) ? regime.avoid_indicators : [];

  return (
    <div className={`mb-3.5 rounded-xl border p-3 transition-colors ${style.container}`}>
      {/* Top Row: Regime Badge + Telemetry Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10.5px] font-black uppercase tracking-wider shrink-0 ${style.badge}`}
          >
            <Icon className="w-3 h-3" />
            {regime.code}
          </span>
          <span className="text-[12px] font-bold text-slate-100 truncate">
            {regime.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {regime.squeeze_on && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-[9.5px] font-bold text-purple-300 uppercase tracking-wide animate-pulse">
              <AlertTriangle className="w-2.5 h-2.5" />
              Squeeze ON
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-slate-900/70 border border-white/10 text-[10px] font-mono text-slate-300">
            ADX <strong className={style.accentText}>{Number.isFinite(regime.adx) ? regime.adx.toFixed(1) : '—'}</strong>
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-900/70 border border-white/10 text-[10px] font-mono text-slate-300">
            ATR <strong className={style.accentText}>{Number.isFinite(regime.atr_pct) ? `${regime.atr_pct.toFixed(2)}%` : '—'}</strong>
          </span>
        </div>
      </div>

      {/* Strategy Advisor Line */}
      {regime.recommendation && (
        <p className="mt-2 text-[11.5px] leading-relaxed text-slate-300">
          {regime.recommendation}
        </p>
      )}

      {/* Trusted vs Avoid Indicator Chips */}
      {(trusted.length > 0 || avoid.length > 0) && (
        <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {trusted.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-emerald-400 mr-0.5">
                <CheckCircle2 className="w-3 h-3" />
                Trust:
              </span>
              {trusted.map((ind) => (
                <span
                  key={`trust-${ind}`}
                  className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/25 text-[9.5px] font-semibold text-emerald-300"
                >
                  {ind}
                </span>
              ))}
            </div>
          )}

          {avoid.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-rose-400 mr-0.5">
                <Ban className="w-3 h-3" />
                Avoid:
              </span>
              {avoid.map((ind) => (
                <span
                  key={`avoid-${ind}`}
                  className="px-1.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/25 text-[9.5px] font-medium text-rose-300/90"
                >
                  {ind}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
