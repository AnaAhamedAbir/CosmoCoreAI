import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Lock,
  Unlock,
  Hand,
  Zap,
  Magnet,
  Layers,
  Scale,
  SlidersHorizontal,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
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
  mobileTopOffset?: number;
  mobileLeftOffset?: number;
}

const RR_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'Off' },
  { value: 1.5, label: '1:1.5' },
  { value: 2, label: '1:2' },
  { value: 3, label: '1:3' },
];

const RR_CYCLE: Array<number | null> = [null, 1.5, 2, 3];

export const ChartBracketControlBar: React.FC<ChartBracketControlBarProps> = React.memo(({
  prefs,
  onUpdatePrefs,
  isDark,
  unlockedCount,
  hasDraftPreview,
  isCompactMobile = false,
  mobileTopOffset = 8,
  mobileLeftOffset = 8,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const portalCardRef = useRef<HTMLDivElement>(null);
  const [portalPos, setPortalPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const computeMobilePortalPos = useCallback(() => {
    if (!triggerWrapRef.current || typeof window === 'undefined') return;
    const rect = triggerWrapRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(264, vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const maxTop = Math.max(12, vh - 310);
    const top = Math.max(8, Math.min(rect.bottom + 6, maxTop));
    const maxHeight = Math.max(180, vh - top - 12);
    setPortalPos({ top, left, width, maxHeight });
  }, []);

  useEffect(() => {
    if (!isCompactMobile || !mobileExpanded) return;
    computeMobilePortalPos();

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (triggerWrapRef.current?.contains(target) || portalCardRef.current?.contains(target)) {
        return;
      }
      setMobileExpanded(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileExpanded(false);
    };
    const handleReposition = () => computeMobilePortalPos();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isCompactMobile, mobileExpanded, computeMobilePortalPos]);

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

  // Dedicated Compact Mobile Dropdown System (Zero chart-wide pill clutter, 100% solid opaque)
  if (isCompactMobile) {
    const mobileActiveDots = [
      prefs.fastScalperMode ? 'bg-amber-400' : null,
      prefs.wallSnapEnabled ? 'bg-indigo-400' : null,
      prefs.netPnlMode ? 'bg-emerald-400' : null,
      prefs.showRrZones ? 'bg-teal-400' : null,
      prefs.rrLockRatio !== null ? 'bg-fuchsia-400' : null,
      prefs.showDraftPreview ? 'bg-cyan-400' : null,
    ].filter(Boolean) as string[];

    const dropdownCard =
      mobileExpanded && portalPos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={portalCardRef}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: portalPos.top,
                left: portalPos.left,
                width: portalPos.width,
                zIndex: 100060,
                backgroundColor: isDark ? '#090D16' : '#FFFFFF',
                backdropFilter: 'none',
                WebkitBackdropFilter: 'none',
              }}
              className="rounded-2xl border border-slate-200 dark:border-white/[0.14] shadow-[0_18px_45px_-6px_rgba(15,23,42,0.28)] dark:shadow-[0_22px_55px_-6px_rgba(0,0,0,0.92)] overflow-hidden"
            >
              {/* Top Accent Strip */}
              <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-fuchsia-400" />

              {/* Header */}
              <div className="px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                  <span className="text-[10.5px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide truncate">
                    TP/SL Line Controls
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileExpanded(false)}
                  aria-label="Close line controls"
                  className="p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div
                className="p-2.5 space-y-2.5 overflow-y-auto custom-scrollbar"
                style={{ maxHeight: `${Math.max(140, portalPos.maxHeight - 40)}px` }}
              >
                {/* 1. Drag Mode Segmented Control */}
                <div className="space-y-1">
                  <div className="text-[8.5px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-0.5">
                    Interaction Mode
                  </div>
                  <div className="p-0.5 rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] grid grid-cols-3 gap-0.5">
                    {(
                      [
                        {
                          id: 'click_unlock' as const,
                          label: 'Tap-Unlock',
                          Icon: Unlock,
                          activeCls: 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-200 border-cyan-500/40',
                        },
                        {
                          id: 'direct_drag' as const,
                          label: 'Free Drag',
                          Icon: Hand,
                          activeCls: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-200 border-emerald-500/40',
                        },
                        {
                          id: 'locked' as const,
                          label: 'Locked',
                          Icon: Lock,
                          activeCls: 'bg-amber-500/20 text-amber-700 dark:text-amber-200 border-amber-500/40',
                        },
                      ]
                    ).map(({ id, label, Icon, activeCls }) => {
                      const active = prefs.interactionMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdatePrefs({ interactionMode: id })}
                          className={`py-1.5 px-1 rounded-lg border text-[9px] font-mono font-bold flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                            active
                              ? activeCls
                              : 'border-transparent text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Icon className="w-3 h-3 shrink-0" />
                          <span className="truncate leading-none">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. R:R Auto-Mirror Selector */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[8.5px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                      <Scale className="w-2.5 h-2.5" />
                      R:R Mirror
                    </span>
                    <span className="text-[8.5px] font-mono font-bold text-fuchsia-500 dark:text-fuchsia-300">
                      {prefs.rrLockRatio !== null ? `1:${prefs.rrLockRatio}` : 'Off'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {RR_OPTIONS.map((opt) => {
                      const active = prefs.rrLockRatio === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => onUpdatePrefs({ rrLockRatio: opt.value })}
                          className={`py-1 rounded-lg border text-[9.5px] font-mono font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-700 dark:text-fuchsia-200'
                              : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. 2-Column Bento Toggle Grid */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ fastScalperMode: !prefs.fastScalperMode })}
                    className={`px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                      prefs.fastScalperMode
                        ? 'bg-amber-500/15 border-amber-400/50 text-amber-700 dark:text-amber-200'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Zap className="w-3 h-3 shrink-0 text-amber-500" />
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-mono font-bold leading-tight">Instant</div>
                      <div className="text-[8px] font-sans opacity-75 leading-tight truncate">No confirm</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ wallSnapEnabled: !prefs.wallSnapEnabled })}
                    className={`px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                      prefs.wallSnapEnabled
                        ? 'bg-indigo-500/15 border-indigo-400/50 text-indigo-700 dark:text-indigo-200'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Magnet className="w-3 h-3 shrink-0 text-indigo-400" />
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-mono font-bold leading-tight">Snap</div>
                      <div className="text-[8px] font-sans opacity-75 leading-tight truncate">Wall magnet</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ netPnlMode: !prefs.netPnlMode })}
                    className={`px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                      prefs.netPnlMode
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-700 dark:text-emerald-200'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        prefs.netPnlMode ? 'bg-emerald-400' : 'bg-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-mono font-bold leading-tight">
                        {prefs.netPnlMode ? 'P/L: Net' : 'P/L: Gross'}
                      </div>
                      <div className="text-[8px] font-sans opacity-75 leading-tight truncate">
                        {prefs.netPnlMode ? 'After fees' : 'Before fees'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ showRrZones: !prefs.showRrZones })}
                    className={`px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-1.5 ${
                      prefs.showRrZones
                        ? 'bg-teal-500/15 border-teal-400/50 text-teal-700 dark:text-teal-200'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Layers className="w-3 h-3 shrink-0 text-teal-400" />
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-mono font-bold leading-tight">Zone</div>
                      <div className="text-[8px] font-sans opacity-75 leading-tight truncate">R:R shade</div>
                    </div>
                  </button>

                  {/* Full-width Draft Lines Toggle */}
                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ showDraftPreview: !prefs.showDraftPreview })}
                    className={`col-span-2 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      prefs.showDraftPreview
                        ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-700 dark:text-cyan-200'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {prefs.showDraftPreview ? (
                        <Eye className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono font-bold leading-tight">Draft Lines</span>
                          {hasDraftPreview && prefs.showDraftPreview && (
                            <span className="px-1 py-[1px] rounded bg-cyan-500/25 text-cyan-700 dark:text-cyan-200 text-[7.5px] font-mono font-bold leading-none">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <div className="text-[8px] font-sans opacity-75 leading-tight truncate">
                          Draggable pre-trade TP/SL preview
                        </div>
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex items-center w-7 h-4 rounded-full shrink-0 p-[2px] transition-colors ${
                        prefs.showDraftPreview ? 'bg-cyan-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-3 h-3 rounded-full bg-white shadow-sm transform transition-transform ${
                          prefs.showDraftPreview ? 'translate-x-3' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null;

    return (
      <div
        ref={triggerWrapRef}
        style={{ top: mobileTopOffset, left: mobileLeftOffset }}
        className="pointer-events-auto absolute z-30 flex items-center select-none"
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-haspopup="true"
          aria-expanded={mobileExpanded}
          onClick={() => {
            if (!mobileExpanded) computeMobilePortalPos();
            setMobileExpanded((prev) => !prev);
          }}
          title="Open TP/SL Line Controls"
          style={{
            backgroundColor: isDark ? '#090D16' : '#FFFFFF',
            backdropFilter: 'none',
            WebkitBackdropFilter: 'none',
          }}
          className={`h-6 px-2 rounded-lg border text-[9.5px] font-mono font-bold shadow-md cursor-pointer inline-flex items-center gap-1 transition-colors active:scale-95 ${
            mobileExpanded || unlockedCount > 0
              ? 'border-cyan-400/70 text-cyan-700 dark:text-cyan-200'
              : 'border-slate-300 dark:border-white/[0.16] text-slate-700 dark:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
          <span>{unlockedCount > 0 ? 'Unlocked' : 'Lines'}</span>
          {mobileActiveDots.length > 0 && (
            <span className="inline-flex items-center gap-0.5">
              {mobileActiveDots.slice(0, 3).map((cls, i) => (
                <span key={i} className={`w-1.5 h-1.5 rounded-full ${cls}`} />
              ))}
            </span>
          )}
          <ChevronDown
            className={`w-2.5 h-2.5 opacity-75 shrink-0 transition-transform ${
              mobileExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        {dropdownCard}
      </div>
    );
  }

  // Desktop & Tablet bottom-left bar (unchanged)
  return (
    <div
      className={`pointer-events-auto absolute z-30 flex flex-wrap items-center gap-1 max-w-[calc(100%-16px)] px-1.5 py-1 rounded-lg border shadow-lg select-none backdrop-blur-md left-2 bottom-2 ${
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
    </div>
  );
});
