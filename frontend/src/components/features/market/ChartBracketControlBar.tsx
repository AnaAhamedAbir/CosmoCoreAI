import React, { useState } from 'react';
import { Lock, Unlock, Hand, Zap, Magnet, Layers, Scale, SlidersHorizontal, X, Eye, EyeOff } from 'lucide-react';
import {
  ChartLineInteractionMode,
  ChartTpSlPreferences,
} from '@/utils/chartBracketSnap';

interface ChartBracketControlBarProps {
  prefs: ChartTpSlPreferences;
  onUpdatePrefs: (patch: Partial<ChartTpSlPreferences>) => void;
  isDark: boolean;
  unlockedCount: number;
  hasDraftPreview: boolean;
  isCompactMobile?: boolean;
}

const RR_CYCLE: Array<number | null> = [null, 1.5, 2, 3];

export const ChartBracketControlBar: React.FC<ChartBracketControlBarProps> = React.memo(({
  prefs,
  onUpdatePrefs,
  isDark,
  unlockedCount,
  hasDraftPreview,
  isCompactMobile = false,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const cycleInteractionMode = () => {
    const nextMap: Record<ChartLineInteractionMode, ChartLineInteractionMode> = {
      click_unlock: 'direct_drag',
      direct_drag: 'locked',
      locked: 'click_unlock',
    };
    onUpdatePrefs({ interactionMode: nextMap[prefs.interactionMode] });
  };

  const cycleRrLock = () => {
    const idx = RR_CYCLE.findIndex((r) => r === prefs.rrLockRatio);
    const next = RR_CYCLE[(idx + 1) % RR_CYCLE.length];
    onUpdatePrefs({ rrLockRatio: next });
  };

  const modeMeta =
    prefs.interactionMode === 'click_unlock'
      ? {
          icon: <Unlock className="w-3 h-3" />,
          label: unlockedCount > 0 ? 'Unlocked' : 'Tap-Unlock',
          activeClass: isDark
            ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
            : 'bg-cyan-50 border-cyan-500/50 text-cyan-800',
          title:
            'Binance Mode: Click a TP/SL pill to unlock & drag/edit, click again to lock. Click to switch to Direct Drag.',
        }
      : prefs.interactionMode === 'direct_drag'
        ? {
            icon: <Hand className="w-3 h-3" />,
            label: 'Free Drag',
            activeClass: isDark
              ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
              : 'bg-emerald-50 border-emerald-500/50 text-emerald-800',
            title:
              'Direct Drag Mode: Grab any TP/SL line directly without unlocking first. Click to Lock All lines.',
          }
        : {
            icon: <Lock className="w-3 h-3" />,
            label: 'Locked',
            activeClass: isDark
              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
              : 'bg-amber-50 border-amber-500/50 text-amber-800',
            title:
              'All TP/SL lines locked against accidental drags. Click to switch to Binance Tap-Unlock mode.',
          };

  const basePill = isDark
    ? 'bg-slate-950/90 border-white/15 text-slate-300 hover:text-white hover:border-white/30'
    : 'bg-white/95 border-slate-300 text-slate-700 hover:text-slate-950 hover:border-slate-400';

  // Mobile-only collapsible compact trigger (top-left empty space so TV watermark & candles stay 100% clear)
  // Desktop & Tablet (>= 560px) stays completely unchanged at bottom-left!
  if (isCompactMobile && !mobileExpanded) {
    return (
      <div
        className="pointer-events-auto absolute left-2 top-2 z-30 flex items-center gap-1 select-none"
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setMobileExpanded(true)}
          title="Open TP/SL Line Controls (Lock, Instant, Snap, Net/Gross, Zone, R:R)"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-mono font-bold shadow-md backdrop-blur-md cursor-pointer ${
            unlockedCount > 0
              ? isDark
                ? 'bg-cyan-950/90 border-cyan-400/70 text-cyan-200'
                : 'bg-cyan-50/95 border-cyan-500 text-cyan-800'
              : isDark
                ? 'bg-slate-950/85 border-white/15 text-slate-300'
                : 'bg-white/90 border-slate-300 text-slate-700'
          }`}
        >
          <SlidersHorizontal className="w-2.5 h-2.5" />
          <span>{unlockedCount > 0 ? 'Unlocked' : 'Lines'}</span>
          {prefs.fastScalperMode && <Zap className="w-2.5 h-2.5 text-amber-400" />}
          {prefs.netPnlMode && (
            <span className="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[7.5px] font-black leading-tight">
              NET
            </span>
          )}
          {hasDraftPreview && prefs.showDraftPreview && (
            <span className="px-1 rounded bg-cyan-500/25 text-cyan-300 text-[8px] font-black">
              DRAFT
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-auto absolute z-30 flex flex-wrap items-center gap-1 max-w-[calc(100%-16px)] px-1.5 py-1 rounded-lg border shadow-lg select-none backdrop-blur-md ${
        isCompactMobile ? 'left-2 top-2' : 'left-2 bottom-2'
      } ${
        isDark
          ? 'bg-slate-950/88 border-white/15 shadow-black/60'
          : 'bg-white/92 border-slate-300/90 shadow-slate-900/10'
      }`}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {/* Interaction Mode */}
      <button
        type="button"
        onClick={cycleInteractionMode}
        title={modeMeta.title}
        className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${modeMeta.activeClass}`}
      >
        {modeMeta.icon}
        <span>{modeMeta.label}</span>
      </button>

      {/* Fast Scalper Instant Modify */}
      <button
        type="button"
        onClick={() => onUpdatePrefs({ fastScalperMode: !prefs.fastScalperMode })}
        title={
          prefs.fastScalperMode
            ? 'Fast Scalper ON: Dragging TP/SL applies immediately without confirmation popup'
            : 'Safe Confirm Mode: Shows confirmation before modifying dragged TP/SL. Click for Instant Scalper mode.'
        }
        className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
          prefs.fastScalperMode
            ? isDark
              ? 'bg-amber-500/25 border-amber-400/70 text-amber-200'
              : 'bg-amber-100 border-amber-500 text-amber-900'
            : basePill
        }`}
      >
        <Zap className="w-2.5 h-2.5" />
        <span>Instant</span>
      </button>

      {/* Wall + Shift Wick Snap */}
      <button
        type="button"
        onClick={() => onUpdatePrefs({ wallSnapEnabled: !prefs.wallSnapEnabled })}
        title="Snap dragged TP/SL lines to Orderbook Walls (Hold Shift while dragging to snap to Candle Wicks)"
        className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
          prefs.wallSnapEnabled
            ? isDark
              ? 'bg-indigo-500/25 border-indigo-400/70 text-indigo-200'
              : 'bg-indigo-100 border-indigo-500 text-indigo-900'
            : basePill
        }`}
      >
        <Magnet className="w-2.5 h-2.5" />
        <span>Snap</span>
      </button>

      {/* Net vs Gross P/L */}
      <button
        type="button"
        onClick={() => onUpdatePrefs({ netPnlMode: !prefs.netPnlMode })}
        title={
          prefs.netPnlMode
            ? 'Showing Net P/L after estimated entry+exit trading fees. Click for Gross P/L.'
            : 'Showing Gross P/L (before fees). Click for fee-adjusted Net P/L.'
        }
        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
          prefs.netPnlMode
            ? isDark
              ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
              : 'bg-emerald-100 border-emerald-500 text-emerald-900'
            : basePill
        }`}
      >
        {prefs.netPnlMode ? 'Net' : 'Gross'}
      </button>

      {/* Shaded R:R Zone Toggle */}
      <button
        type="button"
        onClick={() => onUpdatePrefs({ showRrZones: !prefs.showRrZones })}
        title="Toggle shaded green/red Risk-Reward zones between Entry, TP, and SL"
        className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
          prefs.showRrZones
            ? isDark
              ? 'bg-teal-500/20 border-teal-400/60 text-teal-200'
              : 'bg-teal-100 border-teal-500 text-teal-900'
            : basePill
        }`}
      >
        <Layers className="w-2.5 h-2.5" />
        <span>Zone</span>
      </button>

      {/* R:R Auto-Mirror Lock */}
      <button
        type="button"
        onClick={cycleRrLock}
        title="R:R Auto-Mirror Lock: When active, dragging SL automatically mirrors TP to maintain your locked Risk:Reward ratio"
        className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
          prefs.rrLockRatio !== null
            ? isDark
              ? 'bg-fuchsia-500/25 border-fuchsia-400/70 text-fuchsia-200'
              : 'bg-fuchsia-100 border-fuchsia-500 text-fuchsia-900'
            : basePill
        }`}
      >
        <Scale className="w-2.5 h-2.5" />
        <span>{prefs.rrLockRatio !== null ? `1:${prefs.rrLockRatio}` : 'R:R'}</span>
      </button>

      {/* Draft TP/SL Preview ON/OFF Toggle */}
      <button
        type="button"
        onClick={() => onUpdatePrefs({ showDraftPreview: !prefs.showDraftPreview })}
        title={
          prefs.showDraftPreview
            ? 'Draft TP/SL Preview ON — click to hide pre-trade draft lines on chart'
            : 'Draft TP/SL Preview OFF — click to show draggable pre-trade TP/SL preview lines on chart'
        }
        className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-tight transition-colors cursor-pointer ${
          prefs.showDraftPreview
            ? isDark
              ? 'bg-cyan-500/25 border-cyan-400/70 text-cyan-200'
              : 'bg-cyan-100 border-cyan-500 text-cyan-900'
            : basePill
        }`}
      >
        {prefs.showDraftPreview ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5 opacity-70" />}
        <span>Draft</span>
      </button>

      {isCompactMobile && (
        <button
          type="button"
          onClick={() => setMobileExpanded(false)}
          title="Collapse line controls"
          className={`p-0.5 rounded border cursor-pointer ${basePill}`}
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
});
