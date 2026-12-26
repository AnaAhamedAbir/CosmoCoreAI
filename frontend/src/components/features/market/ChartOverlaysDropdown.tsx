import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';

export interface ChartLayersBatchUpdates {
    showHeatmap?: boolean;
    showVPVR?: boolean;
    showFootprint?: boolean;
    showCVD?: boolean;
    showLastPriceLine?: boolean;
    showBidAsk?: boolean;
    showMarkPrice?: boolean;
    showCrosshairDelta?: boolean;
}

interface ChartOverlaysDropdownProps {
    showHeatmap: boolean;
    showVPVR: boolean;
    hasIndependentVpvr: boolean;
    showFootprint: boolean;
    showCVD: boolean;
    showLastPriceLine: boolean;
    showBidAsk: boolean;
    showMarkPrice: boolean;
    hasMarkPrice: boolean;
    showCrosshairDelta: boolean;
    onToggleHeatmap?: () => void;
    onToggleVPVR?: () => void;
    onToggleFootprint?: () => void;
    onToggleCVD?: () => void;
    onToggleLastPriceLine?: () => void;
    onToggleBidAsk?: () => void;
    onToggleMarkPrice?: () => void;
    onToggleCrosshairDelta?: () => void;
    onBatchUpdate?: (updates: ChartLayersBatchUpdates) => void;
}

interface LayerRowConfig {
    key: keyof ChartLayersBatchUpdates;
    label: string;
    description: string;
    dotClass: string;
    active: boolean;
    badge?: string;
    disabled?: boolean;
    disabledBadge?: string;
    onToggle?: () => void;
}

export const ChartOverlaysDropdown: React.FC<ChartOverlaysDropdownProps> = ({
    showHeatmap,
    showVPVR,
    hasIndependentVpvr,
    showFootprint,
    showCVD,
    showLastPriceLine,
    showBidAsk,
    showMarkPrice,
    hasMarkPrice,
    showCrosshairDelta,
    onToggleHeatmap,
    onToggleVPVR,
    onToggleFootprint,
    onToggleCVD,
    onToggleLastPriceLine,
    onToggleBidAsk,
    onToggleMarkPrice,
    onToggleCrosshairDelta,
    onBatchUpdate,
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

    const computePortalPos = useCallback(() => {
        if (!triggerRef.current || typeof window === 'undefined') return;
        const rect = triggerRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(340, vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const maxTop = Math.max(12, vh - 300);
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

    const orderflowRows = useMemo<LayerRowConfig[]>(() => {
        const rows: LayerRowConfig[] = [];
        if (onToggleHeatmap) {
            rows.push({
                key: 'showHeatmap',
                label: 'L2 Heatmap',
                description: '250-level live L2 liquidity bookmap',
                dotClass: 'bg-amber-500',
                active: showHeatmap,
                badge: 'H',
                onToggle: onToggleHeatmap,
            });
        }
        if (hasIndependentVpvr && onToggleVPVR) {
            rows.push({
                key: 'showVPVR',
                label: 'VPVR',
                description: 'Visible-range volume profile & POC',
                dotClass: 'bg-sky-500',
                active: showVPVR,
                onToggle: onToggleVPVR,
            });
        }
        if (onToggleFootprint) {
            rows.push({
                key: 'showFootprint',
                label: 'Footprint',
                description: 'Per-bar Bid × Ask cluster imbalance',
                dotClass: 'bg-amber-400',
                active: showFootprint,
                onToggle: onToggleFootprint,
            });
        }
        if (onToggleCVD) {
            rows.push({
                key: 'showCVD',
                label: 'CVD',
                description: 'Cumulative Volume Delta sub-pane',
                dotClass: 'bg-emerald-500',
                active: showCVD,
                badge: 'SUB-PANE',
                onToggle: onToggleCVD,
            });
        }
        return rows;
    }, [
        onToggleHeatmap,
        showHeatmap,
        hasIndependentVpvr,
        onToggleVPVR,
        showVPVR,
        onToggleFootprint,
        showFootprint,
        onToggleCVD,
        showCVD,
    ]);

    const priceHudRows = useMemo<LayerRowConfig[]>(() => {
        const rows: LayerRowConfig[] = [];
        if (onToggleLastPriceLine) {
            rows.push({
                key: 'showLastPriceLine',
                label: 'Last Line',
                description: 'Main live traded price horizontal line',
                dotClass: 'bg-slate-700 dark:bg-slate-200',
                active: showLastPriceLine,
                onToggle: onToggleLastPriceLine,
            });
        }
        if (onToggleBidAsk) {
            rows.push({
                key: 'showBidAsk',
                label: 'BBO Lines',
                description: 'Live Best Bid / Ask spread corridor',
                dotClass: 'bg-cyan-400',
                active: showBidAsk,
                onToggle: onToggleBidAsk,
            });
        }
        rows.push({
            key: 'showMarkPrice',
            label: 'Mark Price',
            description: 'Futures Mark price line & basis',
            dotClass: 'bg-amber-400',
            active: hasMarkPrice && showMarkPrice,
            disabled: !hasMarkPrice || !onToggleMarkPrice,
            disabledBadge: 'FUTURES',
            onToggle: hasMarkPrice ? onToggleMarkPrice : undefined,
        });
        if (onToggleCrosshairDelta) {
            rows.push({
                key: 'showCrosshairDelta',
                label: 'Δ% Ruler',
                description: 'Crosshair % / $ distance & anchor ruler',
                dotClass: 'bg-emerald-400',
                active: showCrosshairDelta,
                badge: 'Shift+Click',
                onToggle: onToggleCrosshairDelta,
            });
        }
        return rows;
    }, [
        onToggleLastPriceLine,
        showLastPriceLine,
        onToggleBidAsk,
        showBidAsk,
        hasMarkPrice,
        showMarkPrice,
        onToggleMarkPrice,
        onToggleCrosshairDelta,
        showCrosshairDelta,
    ]);

    const allAvailableRows = useMemo(
        () => [...orderflowRows, ...priceHudRows].filter((r) => !r.disabled),
        [orderflowRows, priceHudRows]
    );
    const activeRows = useMemo(
        () => allAvailableRows.filter((r) => r.active),
        [allAvailableRows]
    );
    const activeCount = activeRows.length;
    const totalAvailable = allAvailableRows.length;

    const handleClearAll = () => {
        if (!onBatchUpdate) return;
        onBatchUpdate({
            showHeatmap: false,
            showVPVR: false,
            showFootprint: false,
            showCVD: false,
            showLastPriceLine: false,
            showBidAsk: false,
            ...(hasMarkPrice ? { showMarkPrice: false } : {}),
            showCrosshairDelta: false,
        });
    };

    const presets: Array<{
        id: string;
        label: string;
        title: string;
        isActive: boolean;
        updates: ChartLayersBatchUpdates;
    }> = [
        {
            id: 'l2_focus',
            label: 'L2 Focus',
            title: 'L2 Heatmap + VPVR + CVD + Last Line + Δ% Ruler',
            isActive:
                showHeatmap &&
                (!hasIndependentVpvr || showVPVR) &&
                !showFootprint &&
                showCVD &&
                showLastPriceLine &&
                !showBidAsk &&
                showCrosshairDelta,
            updates: {
                showHeatmap: true,
                ...(hasIndependentVpvr ? { showVPVR: true } : {}),
                showFootprint: false,
                showCVD: true,
                showLastPriceLine: true,
                showBidAsk: false,
                showCrosshairDelta: true,
            },
        },
        {
            id: 'spread_hud',
            label: 'Spread HUD',
            title: 'Last Line + BBO Lines + Mark Price + Δ% Ruler',
            isActive:
                showLastPriceLine &&
                showBidAsk &&
                (!hasMarkPrice || showMarkPrice) &&
                showCrosshairDelta,
            updates: {
                showLastPriceLine: true,
                showBidAsk: true,
                ...(hasMarkPrice ? { showMarkPrice: true } : {}),
                showCrosshairDelta: true,
            },
        },
        {
            id: 'default',
            label: 'Default',
            title: 'L2 Heatmap + Last Line + Mark Price + Δ% Ruler',
            isActive:
                showHeatmap &&
                (!hasIndependentVpvr || !showVPVR) &&
                !showFootprint &&
                !showCVD &&
                showLastPriceLine &&
                !showBidAsk &&
                (!hasMarkPrice || showMarkPrice) &&
                showCrosshairDelta,
            updates: {
                showHeatmap: true,
                showVPVR: false,
                showFootprint: false,
                showCVD: false,
                showLastPriceLine: true,
                showBidAsk: false,
                ...(hasMarkPrice ? { showMarkPrice: true } : {}),
                showCrosshairDelta: true,
            },
        },
    ];

    const renderRow = (row: LayerRowConfig) => {
        const isDisabled = Boolean(row.disabled);
        const isOn = row.active && !isDisabled;

        return (
            <button
                key={row.key}
                type="button"
                role="switch"
                aria-checked={isOn}
                disabled={isDisabled}
                onClick={() => {
                    if (!isDisabled) row.onToggle?.();
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    isDisabled
                        ? 'border-transparent opacity-50 cursor-not-allowed'
                        : isOn
                          ? 'bg-slate-900/[0.04] dark:bg-white/[0.06] border-slate-200 dark:border-white/[0.12] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.09] cursor-pointer'
                          : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer'
                }`}
            >
                <div className="flex items-start gap-2 min-w-0">
                    <span
                        className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                            isOn ? row.dotClass : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                    />
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                                className={`text-[11px] font-mono font-semibold leading-tight ${
                                    isOn
                                        ? 'text-slate-900 dark:text-white'
                                        : 'text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                {row.label}
                            </span>
                            {isDisabled && row.disabledBadge ? (
                                <span className="px-1 py-[1px] rounded bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-[8px] font-mono font-bold text-slate-400 dark:text-slate-500 leading-none">
                                    {row.disabledBadge}
                                </span>
                            ) : row.badge ? (
                                <span className="px-1 py-[1px] rounded bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-[8px] font-mono font-semibold text-slate-500 dark:text-slate-400 leading-none">
                                    {row.badge}
                                </span>
                            ) : null}
                        </div>
                        <p className="text-[9.5px] font-sans text-slate-500 dark:text-slate-400 leading-snug mt-0.5 truncate">
                            {row.description}
                        </p>
                    </div>
                </div>

                {/* Animated Switch Track */}
                <span
                    aria-hidden="true"
                    className={`relative inline-flex items-center w-8 h-[18px] rounded-full shrink-0 transition-colors p-[2px] ${
                        isOn
                            ? 'bg-emerald-500'
                            : 'bg-slate-200 dark:bg-slate-700/90'
                    }`}
                >
                    <span
                        className={`w-[14px] h-[14px] rounded-full bg-white shadow-sm transform transition-transform ${
                            isOn ? 'translate-x-[14px]' : 'translate-x-0'
                        }`}
                    />
                </span>
            </button>
        );
    };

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
                      <div className="h-[2px] w-full bg-gradient-to-r from-amber-500 via-cyan-500 to-emerald-400" />

                      {/* Header */}
                      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                              <h3 className="text-[10.5px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider truncate">
                                  Chart Layers &amp; Price HUD
                              </h3>
                              <span className="px-1.5 py-[2px] rounded bg-slate-200/80 dark:bg-white/[0.08] text-[9px] font-mono font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0 leading-none">
                                  {activeCount}/{totalAvailable} ON
                              </span>
                          </div>
                          {activeCount > 0 && onBatchUpdate && (
                              <button
                                  type="button"
                                  onClick={handleClearAll}
                                  className="text-[10px] font-mono font-semibold text-rose-500 hover:text-rose-400 hover:underline shrink-0 cursor-pointer"
                              >
                                  Clear All
                              </button>
                          )}
                      </div>

                      {/* Quick Smart Combos */}
                      {onBatchUpdate && (
                          <div className="px-2.5 py-2 border-b border-slate-100 dark:border-white/[0.06] bg-white dark:bg-[#090D16] flex items-center gap-1.5">
                              {presets.map((preset) => (
                                  <button
                                      key={preset.id}
                                      type="button"
                                      title={preset.title}
                                      onClick={() => onBatchUpdate(preset.updates)}
                                      className={`flex-1 px-2 py-1 rounded-lg border text-[9.5px] font-mono font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                          preset.isActive
                                              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                              : 'border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.09] hover:border-cyan-500/35 text-slate-700 dark:text-slate-200'
                                      }`}
                                  >
                                      {preset.label}
                                  </button>
                              ))}
                          </div>
                      )}

                      {/* Categorized Switch Sections */}
                      <div
                          className="p-2 flex flex-col gap-2 overflow-y-auto custom-scrollbar"
                          style={{
                              maxHeight: `${Math.max(110, portalPos.maxHeight - (onBatchUpdate ? 88 : 48))}px`,
                          }}
                      >
                          {orderflowRows.length > 0 && (
                              <div className="flex flex-col gap-0.5">
                                  <div className="px-2 pb-1 text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                      OrderFlow &amp; Volume Layers
                                  </div>
                                  {orderflowRows.map(renderRow)}
                              </div>
                          )}

                          {orderflowRows.length > 0 && priceHudRows.length > 0 && (
                              <div className="w-full h-px bg-slate-100 dark:bg-white/[0.06]" />
                          )}

                          {priceHudRows.length > 0 && (
                              <div className="flex flex-col gap-0.5">
                                  <div className="px-2 pb-1 text-[9px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                      Price Lines &amp; Crosshair HUD
                                  </div>
                                  {priceHudRows.map(renderRow)}
                              </div>
                          )}
                      </div>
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
                title="Configure OrderFlow overlays, Price Lines & Crosshair Δ% Ruler"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-xl border font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeCount > 0 || isOpen
                        ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                        : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <SlidersHorizontal
                    className={`w-3.5 h-3.5 shrink-0 ${
                        activeCount > 0
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-400 dark:text-slate-500'
                    }`}
                />
                <span>Chart Layers</span>

                {/* Compact active color dots preview */}
                {activeRows.length > 0 && (
                    <span className="hidden sm:inline-flex items-center gap-0.5 ml-0.5">
                        {activeRows.slice(0, 5).map((r) => (
                            <span
                                key={r.key}
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${r.dotClass}`}
                            />
                        ))}
                    </span>
                )}

                {activeCount > 0 && (
                    <span className="px-1.5 py-[2px] rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 text-[9.5px] font-mono font-bold tabular-nums leading-none">
                        {activeCount}
                    </span>
                )}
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
