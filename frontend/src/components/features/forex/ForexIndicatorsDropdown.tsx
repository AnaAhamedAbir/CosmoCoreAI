import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, BarChart2, Check, ChevronDown, Compass, Crosshair, Flame, Gauge, GitCompareArrows, Magnet, Radar, ShieldAlert, SlidersHorizontal, Zap } from 'lucide-react';

export interface ForexIndicatorsDropdownProps {
  showVolume: boolean;
  onToggleVolume: () => void;
  showEma: boolean;
  onToggleEma: () => void;
  showFootprint: boolean;
  onToggleFootprint: () => void;
  showSessionVwap?: boolean;
  onToggleSessionVwap?: () => void;
  showExecutionOverlay?: boolean;
  onToggleExecutionOverlay?: () => void;
  showRegimeCone?: boolean;
  onToggleRegimeCone?: () => void;
  showToxicityVpin?: boolean;
  onToggleToxicityVpin?: () => void;
  showHawkesIceberg?: boolean;
  onToggleHawkesIceberg?: () => void;
  showCrossPairSmt?: boolean;
  onToggleCrossPairSmt?: () => void;
  showLiquidityHeatmap?: boolean;
  onToggleLiquidityHeatmap?: () => void;
  showExecutionReplay?: boolean;
  onToggleExecutionReplay?: () => void;
}

interface IndicatorItem {
  id: string;
  label: string;
  description: string;
  active: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  accentCls: string;
  group: 'standard' | 'quant';
  badge?: string;
}

/**
 * Dedicated Indicators dropdown for the Forex Market Chart header
 * (Standard Overlays + Modular Institutional Quant Suite), positioned next to ForexTimeframeSelector.
 */
export const ForexIndicatorsDropdown: React.FC<ForexIndicatorsDropdownProps> = ({
  showVolume,
  onToggleVolume,
  showEma,
  onToggleEma,
  showFootprint,
  onToggleFootprint,
  showSessionVwap = false,
  onToggleSessionVwap,
  showExecutionOverlay = false,
  onToggleExecutionOverlay,
  showRegimeCone = false,
  onToggleRegimeCone,
  showToxicityVpin = false,
  onToggleToxicityVpin,
  showHawkesIceberg = false,
  onToggleHawkesIceberg,
  showCrossPairSmt = false,
  onToggleCrossPairSmt,
  showLiquidityHeatmap = false,
  onToggleLiquidityHeatmap,
  showExecutionReplay = false,
  onToggleExecutionReplay,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 296 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const width = Math.min(308, window.innerWidth - 16);
    const estimatedHeight = 420;
    const spaceBelow = window.innerHeight - r.bottom - 10;
    const top =
      spaceBelow < estimatedHeight && r.top > estimatedHeight
        ? Math.max(8, r.top - estimatedHeight - 8)
        : r.bottom + 8;

    setPos({
      top,
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePos();

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [isOpen, updatePos]);

  const items: IndicatorItem[] = [
    {
      id: 'volume',
      label: 'Volume',
      description: 'Candle tick volume histogram',
      active: showVolume,
      onToggle: onToggleVolume,
      icon: <BarChart2 className="w-3.5 h-3.5" />,
      accentCls: 'text-sky-600 dark:text-sky-400',
      group: 'standard',
    },
    {
      id: 'ema',
      label: 'EMA 20 / 50',
      description: 'Exponential moving averages',
      active: showEma,
      onToggle: onToggleEma,
      icon: <Activity className="w-3.5 h-3.5" />,
      accentCls: 'text-amber-600 dark:text-[#D4AF37]',
      group: 'standard',
    },
    {
      id: 'footprint',
      label: 'Footprint',
      description: 'Quant tick-cluster, delta & nPOC',
      active: showFootprint,
      onToggle: onToggleFootprint,
      icon: <Radar className="w-3.5 h-3.5" />,
      accentCls: 'text-emerald-600 dark:text-emerald-400',
      group: 'quant',
      badge: 'QUANT',
    },
    ...(onToggleSessionVwap
      ? [
          {
            id: 'session_vwap',
            label: 'Session VWAP & Liquidity',
            description: 'Killzone VWAP ±2σ, IB & Sweep Rails',
            active: showSessionVwap,
            onToggle: onToggleSessionVwap,
            icon: <Compass className="w-3.5 h-3.5" />,
            accentCls: 'text-sky-600 dark:text-sky-400',
            group: 'quant' as const,
            badge: 'QUANT',
          },
        ]
      : []),
    ...(onToggleExecutionOverlay
      ? [
          {
            id: 'execution_overlay',
            label: 'HMR, News & Swap Guard',
            description: 'Exness HMR caps, news shock & 3× swap',
            active: showExecutionOverlay,
            onToggle: onToggleExecutionOverlay,
            icon: <ShieldAlert className="w-3.5 h-3.5" />,
            accentCls: 'text-rose-600 dark:text-rose-400',
            group: 'quant' as const,
            badge: 'EXNESS',
          },
        ]
      : []),
    ...(onToggleRegimeCone
      ? [
          {
            id: 'regime_cone',
            label: 'Regime & Vol Cone',
            description: 'Hurst H, Yang-Zhang ±2σ cone & ADR',
            active: showRegimeCone,
            onToggle: onToggleRegimeCone,
            icon: <Gauge className="w-3.5 h-3.5" />,
            accentCls: 'text-violet-600 dark:text-violet-400',
            group: 'quant' as const,
            badge: 'QUANT',
          },
        ]
      : []),
    ...(onToggleToxicityVpin
      ? [
          {
            id: 'toxicity_vpin',
            label: 'Spread-Toxicity & VPIN',
            description: 'Spread Z-Score, 50t VPIN & LP Quote-Skew',
            active: showToxicityVpin,
            onToggle: onToggleToxicityVpin,
            icon: <Flame className="w-3.5 h-3.5" />,
            accentCls: 'text-rose-600 dark:text-rose-400',
            group: 'quant' as const,
            badge: 'L1 MICRO',
          },
        ]
      : []),
    ...(onToggleHawkesIceberg
      ? [
          {
            id: 'hawkes_iceberg',
            label: 'Hawkes & Iceberg Radar',
            description: 'Tick intensity λ(t), Algo Burst & Iceberg walls',
            active: showHawkesIceberg,
            onToggle: onToggleHawkesIceberg,
            icon: <Zap className="w-3.5 h-3.5" />,
            accentCls: 'text-cyan-600 dark:text-cyan-400',
            group: 'quant' as const,
            badge: 'L1 HFT',
          },
        ]
      : []),
    ...(onToggleCrossPairSmt
      ? [
          {
            id: 'cross_pair_smt',
            label: 'SMT & 8-FX Strength',
            description: 'Auto SMT lines, Synthetic FV & G8 matrix',
            active: showCrossPairSmt,
            onToggle: onToggleCrossPairSmt,
            icon: <GitCompareArrows className="w-3.5 h-3.5" />,
            accentCls: 'text-indigo-600 dark:text-indigo-400',
            group: 'quant' as const,
            badge: 'MULTI-FX',
          },
        ]
      : []),
    ...(onToggleLiquidityHeatmap
      ? [
          {
            id: 'liquidity_heatmap',
            label: 'Bookmap Liquidity Heatmap',
            description: 'EQH/EQL, PDH/L, Round #, FVG & Magnet %',
            active: showLiquidityHeatmap,
            onToggle: onToggleLiquidityHeatmap,
            icon: <Magnet className="w-3.5 h-3.5" />,
            accentCls: 'text-amber-600 dark:text-[#D4AF37]',
            group: 'quant' as const,
            badge: 'BOOKMAP',
          },
        ]
      : []),
    ...(onToggleExecutionReplay
      ? [
          {
            id: 'execution_replay',
            label: 'Execution Replay (MFE/MAE)',
            description: 'Account fills, MFE/MAE brackets, slippage & SL/TP opt',
            active: showExecutionReplay,
            onToggle: onToggleExecutionReplay,
            icon: <Crosshair className="w-3.5 h-3.5" />,
            accentCls: 'text-cyan-600 dark:text-cyan-400',
            group: 'quant' as const,
            badge: 'EDGE',
          },
        ]
      : []),
  ];

  const standardItems = items.filter((it) => it.group === 'standard');
  const quantItems = items.filter((it) => it.group === 'quant');
  const activeCount = items.filter((it) => it.active).length;

  const renderItem = (item: IndicatorItem) => (
    <button
      key={item.id}
      type="button"
      role="menuitemcheckbox"
      aria-checked={item.active}
      onClick={item.onToggle}
      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
        item.active
          ? 'bg-amber-500/10 dark:bg-[#D4AF37]/12 border-amber-500/40 dark:border-[#D4AF37]/35'
          : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
            item.active
              ? 'bg-white dark:bg-black/40 border-amber-500/35 dark:border-[#D4AF37]/35 ' + item.accentCls
              : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-400 dark:text-slate-500'
          }`}
        >
          {item.icon}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p
              className={`text-xs font-mono font-bold truncate ${
                item.active ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </p>
            {item.badge && (
              <span className="px-1 py-0.2 rounded bg-amber-500/15 dark:bg-[#D4AF37]/20 text-amber-700 dark:text-[#D4AF37] text-[8px] font-mono font-black uppercase shrink-0">
                {item.badge}
              </span>
            )}
          </div>
          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {item.description}
          </p>
        </div>
      </div>

      <span
        className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-mono font-black uppercase shrink-0 border ${
          item.active
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
        }`}
      >
        {item.active && <Check className="w-2.5 h-2.5" />}
        {item.active ? 'ON' : 'OFF'}
      </span>
    </button>
  );

  return (
    <div className="relative inline-block shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Indicators (${activeCount} active)`}
        title="Chart Indicators & Institutional Quant Suite"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
          isOpen
            ? 'bg-amber-50 dark:bg-[#0b1220] border-amber-500/60 dark:border-[#D4AF37]/60 shadow-[0_0_16px_rgba(212,175,55,0.18)]'
            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 hover:border-amber-500/50 dark:hover:border-[#D4AF37]/40'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600 dark:text-[#D4AF37] shrink-0" />
        <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">Indicators</span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-700 dark:text-[#D4AF37] text-[9px] font-mono font-black tabular-nums">
            {activeCount}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            role="menu"
            aria-label="Forex Chart Indicators"
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 200000 }}
            className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-white dark:bg-[#070b14] shadow-[0_28px_70px_-12px_rgba(0,0,0,0.35)] dark:shadow-[0_28px_70px_-12px_rgba(0,0,0,0.9)]"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-[#D4AF37] via-sky-400 to-emerald-400" />
            <div className="p-2 space-y-1 max-h-[75vh] overflow-y-auto">
              <p className="px-2.5 pt-1 pb-0.5 text-[9px] font-mono uppercase tracking-wider text-slate-500">
                Standard Overlays
              </p>
              {standardItems.map(renderItem)}

              <div className="my-1.5 border-t border-slate-200 dark:border-white/10" />
              <p className="px-2.5 pt-0.5 pb-0.5 text-[9px] font-mono uppercase tracking-wider text-amber-700 dark:text-[#D4AF37]">
                Institutional Quant Suite
              </p>
              {quantItems.map(renderItem)}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
