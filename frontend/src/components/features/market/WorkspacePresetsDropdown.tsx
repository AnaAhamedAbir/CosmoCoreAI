import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Check,
    ChevronDown,
    Crosshair,
    LayoutGrid,
    Rocket,
    ShieldAlert,
    Sparkles,
    Zap,
} from 'lucide-react';
import type { HeatmapWorkspacePreset } from './HeatmapSubNav';

type SelectablePreset = Exclude<HeatmapWorkspacePreset, 'custom'>;

interface WorkspacePresetsDropdownProps {
    workspacePreset: HeatmapWorkspacePreset;
    onApplyWorkspacePreset: (preset: SelectablePreset) => void;
    onOpenQuickStart?: () => void;
}

interface PresetOption {
    id: SelectablePreset;
    label: string;
    description: string;
    badge?: string;
    Icon: React.FC<{ className?: string }>;
    iconWrapActive: string;
    iconWrapIdle: string;
    chipClass: string;
    rowActiveClass: string;
    checkClass: string;
}

const PRESET_OPTIONS: PresetOption[] = [
    {
        id: 'scalping',
        label: 'Scalp',
        description: 'L2 Heatmap + Trade Bubbles + CVD + BBO + Docked DOM',
        badge: '1',
        Icon: Zap,
        iconWrapActive: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/35',
        iconWrapIdle: 'bg-slate-100 dark:bg-white/[0.06] text-emerald-600 dark:text-emerald-400 border-slate-200 dark:border-white/[0.08]',
        chipClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
        rowActiveClass: 'bg-emerald-500/[0.08] border-emerald-500/30',
        checkClass: 'text-emerald-600 dark:text-emerald-400',
    },
    {
        id: 'wallhunter',
        label: 'WallHunter',
        description: 'L2 Heatmap + VPVR + Trade Bubbles + Spoofing Radar',
        badge: '2',
        Icon: Crosshair,
        iconWrapActive: 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/35',
        iconWrapIdle: 'bg-slate-100 dark:bg-white/[0.06] text-amber-600 dark:text-amber-400 border-slate-200 dark:border-white/[0.08]',
        chipClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
        rowActiveClass: 'bg-amber-500/[0.08] border-amber-500/30',
        checkClass: 'text-amber-600 dark:text-amber-400',
    },
    {
        id: 'breakout_pro',
        label: 'Safe BRK',
        description: 'Auto Trading Zone + Spike Hazard Shield + News + CVD',
        badge: 'SHIELD',
        Icon: ShieldAlert,
        iconWrapActive: 'bg-rose-500/20 text-rose-600 dark:text-rose-300 border-rose-500/40',
        iconWrapIdle: 'bg-slate-100 dark:bg-white/[0.06] text-rose-600 dark:text-rose-400 border-slate-200 dark:border-white/[0.08]',
        chipClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40',
        rowActiveClass: 'bg-rose-500/[0.08] border-rose-500/35',
        checkClass: 'text-rose-600 dark:text-rose-400',
    },
    {
        id: 'clean',
        label: 'Clean',
        description: 'Distraction-free price action with collapsed panels',
        badge: '3',
        Icon: Sparkles,
        iconWrapActive: 'bg-sky-500/20 text-sky-600 dark:text-sky-300 border-sky-500/35',
        iconWrapIdle: 'bg-slate-100 dark:bg-white/[0.06] text-sky-600 dark:text-sky-400 border-slate-200 dark:border-white/[0.08]',
        chipClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
        rowActiveClass: 'bg-sky-500/[0.08] border-sky-500/30',
        checkClass: 'text-sky-600 dark:text-sky-400',
    },
];

export const WorkspacePresetsDropdown: React.FC<WorkspacePresetsDropdownProps> = ({
    workspacePreset,
    onApplyWorkspacePreset,
    onOpenQuickStart,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const triggerRef = useRef<HTMLDivElement>(null);
    const portalRef = useRef<HTMLDivElement>(null);
    const [portalPos, setPortalPos] = useState<{
        top: number;
        left: number;
        width: number;
        maxHeight: number;
    } | null>(null);

    const activeOption = useMemo(
        () => PRESET_OPTIONS.find((opt) => opt.id === workspacePreset) || null,
        [workspacePreset]
    );

    const computePortalPos = useCallback(() => {
        if (!triggerRef.current || typeof window === 'undefined') return;
        const rect = triggerRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(336, vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const maxTop = Math.max(12, vh - 310);
        const top = Math.max(8, Math.min(rect.bottom + 6, maxTop));
        const maxHeight = Math.max(160, vh - top - 12);
        setPortalPos({ top, left, width, maxHeight });
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        computePortalPos();

        const handleOutside = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node;
            if (
                triggerRef.current?.contains(target) ||
                portalRef.current?.contains(target)
            ) {
                return;
            }
            setIsOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        const handleScroll = (event: Event) => {
            if (
                portalRef.current &&
                event.target instanceof Node &&
                portalRef.current.contains(event.target)
            ) {
                return;
            }
            computePortalPos();
        };
        const handleResize = () => computePortalPos();

        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside, { passive: true });
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('touchstart', handleOutside);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
        };
    }, [isOpen, computePortalPos]);

    const TriggerIcon = activeOption?.Icon || LayoutGrid;
    const activeBadgeLabel = activeOption?.label || 'Custom';
    const activeBadgeClass =
        activeOption?.chipClass ||
        'bg-slate-200/80 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 border-slate-300/60 dark:border-white/[0.1]';

    const menuNode =
        isOpen && portalPos && typeof document !== 'undefined'
            ? createPortal(
                  <div
                      ref={portalRef}
                      style={{
                          position: 'fixed',
                          top: portalPos.top,
                          left: portalPos.left,
                          width: portalPos.width,
                          zIndex: 100050,
                          backdropFilter: 'none',
                          WebkitBackdropFilter: 'none',
                      }}
                      className="bg-white dark:bg-[#090D16] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-[0_18px_45px_-8px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_55px_-8px_rgba(0,0,0,0.88)] overflow-hidden"
                  >
                      {/* Top Accent Bar */}
                      <div className="h-[2px] w-full bg-gradient-to-r from-emerald-500 via-amber-500 to-indigo-500" />

                      {/* Header */}
                      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] flex items-center justify-between gap-2">
                          <h3 className="text-[10.5px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider truncate">
                              Workspace Modes &amp; Guide
                          </h3>
                          <span
                              className={`px-1.5 py-[2px] rounded border text-[9px] font-mono font-bold shrink-0 leading-none ${activeBadgeClass}`}
                          >
                              {activeBadgeLabel}
                          </span>
                      </div>

                      {/* Preset List */}
                      <div
                          className="p-2 flex flex-col gap-1 overflow-y-auto custom-scrollbar"
                          style={{
                              maxHeight: `${Math.max(110, portalPos.maxHeight - (onOpenQuickStart ? 96 : 44))}px`,
                          }}
                      >
                          {PRESET_OPTIONS.map((opt) => {
                              const isSelected = workspacePreset === opt.id;
                              const Icon = opt.Icon;
                              return (
                                  <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                          onApplyWorkspacePreset(opt.id);
                                          setIsOpen(false);
                                      }}
                                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                                          isSelected
                                              ? opt.rowActiveClass
                                              : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                                      }`}
                                  >
                                      <div className="flex items-start gap-2.5 min-w-0">
                                          <span
                                              className={`mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                                                  isSelected ? opt.iconWrapActive : opt.iconWrapIdle
                                              }`}
                                          >
                                              <Icon className="w-3.5 h-3.5" />
                                          </span>
                                          <div className="min-w-0">
                                              <div className="flex items-center gap-1.5">
                                                  <span className="text-[11px] font-mono font-bold text-slate-900 dark:text-white leading-tight">
                                                      {opt.label}
                                                  </span>
                                                  {opt.badge && (
                                                      <span className="px-1 py-[1px] rounded bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-[8px] font-mono font-bold text-slate-500 dark:text-slate-400 leading-none">
                                                          {opt.badge}
                                                      </span>
                                                  )}
                                              </div>
                                              <p className="text-[9.5px] font-sans text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                                  {opt.description}
                                              </p>
                                          </div>
                                      </div>

                                      {isSelected && (
                                          <Check className={`w-4 h-4 shrink-0 ${opt.checkClass}`} />
                                      )}
                                  </button>
                              );
                          })}
                      </div>

                      {/* Guided Setup Footer */}
                      {onOpenQuickStart && (
                          <div className="p-2 border-t border-slate-100 dark:border-white/[0.06] bg-slate-50/80 dark:bg-[#050810]">
                              <button
                                  type="button"
                                  onClick={() => {
                                      setIsOpen(false);
                                      onOpenQuickStart();
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/15 text-left transition-colors cursor-pointer"
                              >
                                  <span className="w-7 h-7 rounded-lg border border-indigo-500/35 bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                                      <Rocket className="w-3.5 h-3.5" />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                      <div className="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 leading-tight">
                                          Quick-Start Guide
                                      </div>
                                      <p className="text-[9.5px] font-sans text-slate-500 dark:text-slate-400 leading-snug mt-0.5 truncate">
                                          Interactive walkthrough &amp; 1-click preset wizard
                                      </p>
                                  </div>
                              </button>
                          </div>
                      )}
                  </div>,
                  document.body
              )
            : null;

    return (
        <div className="relative shrink-0" ref={triggerRef}>
            <button
                type="button"
                aria-haspopup="true"
                aria-expanded={isOpen}
                onClick={() => {
                    if (!isOpen) computePortalPos();
                    setIsOpen((prev) => !prev);
                }}
                title="Switch Workspace Layout Preset or open Quick-Start Guide"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-xl border font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeOption || isOpen
                        ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                        : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <TriggerIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                        activeOption ? activeOption.checkClass : 'text-slate-400 dark:text-slate-500'
                    }`}
                />
                <span>Workspace</span>
                <span
                    className={`px-1.5 py-[2px] rounded-md border text-[9.5px] font-mono font-bold leading-none ${activeBadgeClass}`}
                >
                    {activeBadgeLabel}
                </span>
                <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                />
            </button>

            {menuNode}
        </div>
    );
};
