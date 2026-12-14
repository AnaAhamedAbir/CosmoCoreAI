import React, { useMemo, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Layers, Lock } from 'lucide-react';
import {
  GaugeTimeframe,
  IndicatorData,
  MtfSummary,
  OverallSentiment,
  determineSignal,
} from './useTechnicalIndicators';
import { SignalType } from './indicatorConfig';
import { isFloatingModalDragging } from '@/hooks/useFloatingModalDrag';

interface Props {
  sentiment: OverallSentiment;
  mtfSummary?: MtfSummary | null;
  indicators?: IndicatorData[];
  selectedTf: GaugeTimeframe;
  onSelectTf: (tf: GaugeTimeframe) => void;
  isPro: boolean;
}

const TIMEFRAME_PILLS: Array<{ id: GaugeTimeframe; label: string; title: string }> = [
  { id: 'ALL', label: 'ALL', title: 'Weighted Multi-Timeframe Consensus' },
  { id: '1m', label: '1m', title: '1-Minute Timeframe' },
  { id: '5m', label: '5m', title: '5-Minute Timeframe' },
  { id: '15m', label: '15m', title: '15-Minute Timeframe' },
  { id: '1h', label: '1H', title: '1-Hour Timeframe' },
  { id: '4h', label: '4H', title: '4-Hour Timeframe' },
  { id: '1d', label: '1D', title: '1-Day Timeframe' },
];

const FREE_UNLOCKED_TFS = new Set<GaugeTimeframe>(['15m', '1h']);

const signalToScore = (sig: SignalType): number => {
  switch (sig) {
    case 'STRONG_BUY':
      return 100;
    case 'BUY':
      return 75;
    case 'NEUTRAL':
      return 50;
    case 'SELL':
      return 25;
    case 'STRONG_SELL':
      return 0;
    default:
      return 50;
  }
};

export const OverallGauge: React.FC<Props> = ({
  sentiment,
  mtfSummary,
  indicators = [],
  selectedTf,
  onSelectTf,
  isPro,
}) => {
  // Compute active gauge metrics (score, signal, buy/neutral/sell counts) for the selected TF
  const activeMetrics = useMemo(() => {
    const computeFromIndicators = (tf: GaugeTimeframe) => {
      if (indicators.length === 0) {
        return {
          score: sentiment.score,
          signal: sentiment.signal,
          buy: 0,
          neutral: 0,
          sell: 0,
        };
      }

      let totalScore = 0;
      let totalWeight = 0;
      let buy = 0;
      let neutral = 0;
      let sell = 0;

      indicators.forEach((ind) => {
        if (tf === 'ALL' && ind.mtf && Object.keys(ind.mtf).length > 0) {
          const tfEntries = Object.values(ind.mtf);
          let indScoreSum = 0;
          tfEntries.forEach((entry) => {
            const sig = entry.signal || 'NEUTRAL';
            indScoreSum += signalToScore(sig);
            if (sig === 'BUY' || sig === 'STRONG_BUY') buy += 1;
            else if (sig === 'SELL' || sig === 'STRONG_SELL') sell += 1;
            else neutral += 1;
          });
          totalScore += (indScoreSum / tfEntries.length) * ind.weight;
          totalWeight += ind.weight;
        } else {
          const sig: SignalType =
            tf !== 'ALL' && ind.mtf?.[tf]?.signal ? ind.mtf[tf].signal : ind.signal;
          totalScore += signalToScore(sig) * ind.weight;
          totalWeight += ind.weight;
          if (sig === 'BUY' || sig === 'STRONG_BUY') buy += 1;
          else if (sig === 'SELL' || sig === 'STRONG_SELL') sell += 1;
          else neutral += 1;
        }
      });

      const score = totalWeight > 0 ? totalScore / totalWeight : 50;
      return {
        score,
        signal: determineSignal(score),
        buy,
        neutral,
        sell,
      };
    };

    if (selectedTf === 'ALL') {
      if (mtfSummary) {
        const tfValues = Object.values(mtfSummary.scores_by_tf || {});
        if (tfValues.length > 0) {
          const totals = tfValues.reduce(
            (acc, item) => ({
              buy: acc.buy + (item.buy || 0),
              neutral: acc.neutral + (item.neutral || 0),
              sell: acc.sell + (item.sell || 0),
            }),
            { buy: 0, neutral: 0, sell: 0 }
          );
          return {
            score: mtfSummary.overall_weighted_score,
            signal: mtfSummary.overall_signal || determineSignal(mtfSummary.overall_weighted_score),
            ...totals,
          };
        }
        const fallbackCounts = computeFromIndicators('ALL');
        return {
          score: mtfSummary.overall_weighted_score,
          signal: mtfSummary.overall_signal || determineSignal(mtfSummary.overall_weighted_score),
          buy: fallbackCounts.buy,
          neutral: fallbackCounts.neutral,
          sell: fallbackCounts.sell,
        };
      }
      return computeFromIndicators('ALL');
    }

    const tfSummary = mtfSummary?.scores_by_tf?.[selectedTf];
    if (tfSummary) {
      return {
        score: tfSummary.score,
        signal: tfSummary.signal || determineSignal(tfSummary.score),
        buy: tfSummary.buy || 0,
        neutral: tfSummary.neutral || 0,
        sell: tfSummary.sell || 0,
      };
    }

    return computeFromIndicators(selectedTf);
  }, [selectedTf, mtfSummary, indicators, sentiment]);

  const [animatedScore, setAnimatedScore] = useState(activeMetrics.score);

  // Animate the score number ticking smoothly
  useEffect(() => {
    if (isFloatingModalDragging()) {
      setAnimatedScore(activeMetrics.score);
      return;
    }
    let startTime: number;
    let rafId: number;
    const duration = 500;
    const startValue = animatedScore;
    const endValue = activeMetrics.score;
    if (Math.abs(endValue - startValue) < 0.5) {
      setAnimatedScore(endValue);
      return;
    }

    const animate = (time: number) => {
      if (isFloatingModalDragging()) {
        setAnimatedScore(endValue);
        return;
      }
      if (!startTime) startTime = time;
      const progress = Math.min((time - startTime) / duration, 1);
      const easeProgress = 1 - Math.pow(1 - progress, 4);
      setAnimatedScore(startValue + (endValue - startValue) * easeProgress);

      if (progress < 1) {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [activeMetrics.score]);

  const rotation = useMemo(() => (animatedScore / 100) * 180, [animatedScore]);
  const pathLength = 251.32;
  const dashOffset = pathLength - (animatedScore / 100) * pathLength;

  const getColor = (sig: string) => {
    switch (sig) {
      case 'STRONG_BUY':
        return 'text-emerald-400';
      case 'BUY':
        return 'text-green-400';
      case 'NEUTRAL':
        return 'text-amber-400';
      case 'SELL':
        return 'text-rose-400';
      case 'STRONG_SELL':
        return 'text-red-500';
      default:
        return 'text-slate-400';
    }
  };

  const getLabel = (sig: string) => sig.replace('_', ' ');

  const totalVotes = activeMetrics.buy + activeMetrics.neutral + activeMetrics.sell;
  const buyPct = totalVotes > 0 ? (activeMetrics.buy / totalVotes) * 100 : 33.3;
  const neutralPct = totalVotes > 0 ? (activeMetrics.neutral / totalVotes) * 100 : 33.4;
  const sellPct = totalVotes > 0 ? (activeMetrics.sell / totalVotes) * 100 : 33.3;

  const alignmentTone = useMemo(() => {
    if (!mtfSummary) return 'bg-slate-800/80 text-slate-300 border-white/10';
    if (mtfSummary.aligned_bullish_tfs > mtfSummary.aligned_bearish_tfs) {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }
    if (mtfSummary.aligned_bearish_tfs > mtfSummary.aligned_bullish_tfs) {
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    }
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }, [mtfSummary]);

  const handlePillClick = (tf: GaugeTimeframe) => {
    const isLocked = !isPro && !FREE_UNLOCKED_TFS.has(tf);
    if (isLocked) {
      toast('Upgrade to Pro to unlock Weighted MTF Consensus & all timeframes (1m, 5m, 4H, 1D)', {
        icon: '🔒',
      });
      return;
    }
    onSelectTf(tf);
  };

  return (
    <div className="flex flex-col items-center justify-center p-4 bg-slate-900/55 backdrop-blur-md rounded-2xl border border-white/10 shadow-2xl relative overflow-hidden">
      {/* Subtle Ambient Glow */}
      <div
        className={`absolute inset-0 opacity-10 blur-3xl transition-colors duration-700 pointer-events-none ${
          activeMetrics.signal.includes('BUY')
            ? 'bg-emerald-500'
            : activeMetrics.signal.includes('SELL')
              ? 'bg-rose-500'
              : 'bg-amber-500'
        }`}
      />

      {/* Top Row: Live Sentiment Header + Interactive Timeframe Selector */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-4 z-10">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
          <h3 className="text-[11px] font-bold text-slate-300 tracking-widest uppercase">
            {selectedTf === 'ALL' ? 'MTF Consensus' : `${selectedTf.toUpperCase()} Sentiment`}
          </h3>
        </div>

        {/* Timeframe Pill Switcher */}
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-950/70 border border-white/10">
          {TIMEFRAME_PILLS.map((pill) => {
            const isLocked = !isPro && !FREE_UNLOCKED_TFS.has(pill.id);
            const isActive = selectedTf === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => handlePillClick(pill.id)}
                title={isLocked ? `${pill.title} (Pro)` : pill.title}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-teal-600 text-white shadow-sm'
                    : isLocked
                      ? 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {pill.label}
                {isLocked && <Lock className="w-2.5 h-2.5 text-amber-400/90" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Gauge Arc */}
      <div className="relative w-60 h-28 z-10 flex flex-col items-center group">
        <svg viewBox="0 0 200 100" className="w-full h-full drop-shadow-2xl overflow-visible">
          <defs>
            <linearGradient id="gaugeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="25%" stopColor="#f87171" />
              <stop offset="50%" stopColor="#facc15" />
              <stop offset="75%" stopColor="#4ade80" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>

            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          <path
            d="M 10 90 A 80 80 0 0 1 190 90"
            fill="none"
            className="stroke-slate-300 dark:stroke-[#1e293b]"
            strokeWidth="15"
            strokeLinecap="round"
          />

          <path
            d="M 10 90 A 80 80 0 0 1 190 90"
            fill="none"
            stroke="url(#gaugeGradient)"
            strokeWidth="15"
            strokeLinecap="round"
            strokeDasharray={pathLength}
            strokeDashoffset={dashOffset}
            className="transition-all duration-75 ease-linear"
            filter="url(#glow)"
          />

          {[...Array(11)].map((_, i) => {
            const angle = i * 18 * (Math.PI / 180);
            const rOuter = 70;
            const rInner = i % 5 === 0 ? 60 : 65;
            const x1 = 100 - rOuter * Math.cos(angle);
            const y1 = 90 - rOuter * Math.sin(angle);
            const x2 = 100 - rInner * Math.cos(angle);
            const y2 = 90 - rInner * Math.sin(angle);
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#475569"
                strokeWidth={i % 5 === 0 ? 2 : 1}
              />
            );
          })}

          <g
            style={{
              transformOrigin: '100px 90px',
              transform: `rotate(${rotation - 90}deg)`,
            }}
            className="transition-all duration-75 ease-linear"
          >
            <polygon
              points="97,90 103,90 100,15"
              className="fill-slate-900 dark:fill-[#f8fafc] drop-shadow-xl"
            />
            <circle cx="100" cy="90" r="8" className="fill-slate-900 dark:fill-[#f8fafc]" filter="url(#glow)" />
            <circle cx="100" cy="90" r="3" className="fill-white dark:fill-[#0f172a]" />
          </g>
        </svg>

        <div className="absolute top-[86px] w-full flex justify-between px-3 text-[9.5px] font-bold uppercase tracking-wider">
          <span className="text-rose-400/90">Sell</span>
          <span className="text-amber-400/90">Neutral</span>
          <span className="text-emerald-400/90">Buy</span>
        </div>
      </div>

      {/* Primary Signal & Power Score */}
      <div className="mt-4 z-10 flex flex-col items-center">
        <span
          className={`text-2xl sm:text-3xl font-black tracking-tight ${getColor(activeMetrics.signal)} transition-colors duration-300`}
        >
          {getLabel(activeMetrics.signal)}
        </span>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-xs text-slate-400 font-medium">Power Score:</span>
          <span className={`text-base font-mono font-bold tabular-nums ${getColor(activeMetrics.signal)}`}>
            {animatedScore.toFixed(1)}
          </span>
          <span className="text-[11px] text-slate-500">/ 100</span>
        </div>
      </div>

      {/* Live Buy / Neutral / Sell Count Bar + MTF Alignment Pill */}
      <div className="w-full mt-3.5 pt-3 border-t border-white/10 z-10 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-mono">
          <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            Buy: <span className="tabular-nums">{activeMetrics.buy}</span>
          </span>
          <span className="flex items-center gap-1.5 text-amber-400 font-bold">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Neutral: <span className="tabular-nums">{activeMetrics.neutral}</span>
          </span>
          <span className="flex items-center gap-1.5 text-rose-400 font-bold">
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            Sell: <span className="tabular-nums">{activeMetrics.sell}</span>
          </span>
        </div>

        {/* Proportional Segmented Bar */}
        <div className="w-full h-2 rounded-full overflow-hidden flex bg-slate-800/90 border border-white/10">
          <div
            className="bg-emerald-500 transition-all duration-500"
            style={{ width: `${buyPct}%` }}
            title={`Buy: ${activeMetrics.buy}`}
          />
          <div
            className="bg-amber-400/90 transition-all duration-500"
            style={{ width: `${neutralPct}%` }}
            title={`Neutral: ${activeMetrics.neutral}`}
          />
          <div
            className="bg-rose-500 transition-all duration-500"
            style={{ width: `${sellPct}%` }}
            title={`Sell: ${activeMetrics.sell}`}
          />
        </div>

        {/* MTF Alignment Row */}
        {mtfSummary?.alignment_label && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10.5px] font-bold tracking-wide ${alignmentTone}`}
            >
              <Layers className="w-3 h-3" />
              {mtfSummary.alignment_label}
            </span>

            {/* Per-TF mini status dots */}
            {mtfSummary.scores_by_tf && Object.keys(mtfSummary.scores_by_tf).length > 0 && (
              <div className="flex items-center gap-1">
                {(['1m', '5m', '15m', '1h', '4h', '1d'] as const).map((tf) => {
                  const tfItem = mtfSummary.scores_by_tf[tf];
                  if (!tfItem) return null;
                  const locked = !isPro && !FREE_UNLOCKED_TFS.has(tf);
                  const dotColor = locked
                    ? 'bg-slate-600'
                    : tfItem.signal.includes('BUY')
                      ? 'bg-emerald-400'
                      : tfItem.signal.includes('SELL')
                        ? 'bg-rose-400'
                        : 'bg-amber-400';
                  return (
                    <span
                      key={tf}
                      title={
                        locked
                          ? `${tf.toUpperCase()} (Pro)`
                          : `${tf.toUpperCase()}: ${getLabel(tfItem.signal)} (${tfItem.score.toFixed(0)})`
                      }
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950/60 border border-white/10 text-[9px] font-mono text-slate-400"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                      {tf.toUpperCase()}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
