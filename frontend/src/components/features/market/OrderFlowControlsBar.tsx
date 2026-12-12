import React, { useState, useMemo, useRef, useEffect } from 'react';
import { HelpCircle, SlidersHorizontal, ZoomIn, X } from 'lucide-react';
import type {
    FootprintMode,
    HeatmapHistoryMode,
    HeatmapPalette,
    OrderFlowViewConfig,
} from '../../../types/orderflow';
import { getAdaptiveTickPresets } from '../../../utils/orderflowMath';
import { marketDepthService } from '../../../services/marketDepthService';

interface OrderFlowControlsBarProps {
    showHeatmap: boolean;
    showFootprint: boolean;
    currentPrice: number;
    config: OrderFlowViewConfig;
    onUpdateConfig: (patch: Partial<OrderFlowViewConfig>) => void;
    onFitFootprintZoom: () => void;
    topOffset?: number;
    leftOffset?: number;
    compact?: boolean;
}

const PALETTES: Array<{ id: HeatmapPalette; label: string }> = [
    { id: 'emerald-amber', label: 'Std' },
    { id: 'bookmap', label: 'Bookmap' },
    { id: 'ice-fire', label: 'Ice/Fire' },
    { id: 'viridis', label: 'Viridis' },
];

const FP_MODES: Array<{ id: FootprintMode; label: string }> = [
    { id: 'bid-ask', label: 'Bid×Ask' },
    { id: 'delta', label: 'Delta' },
    { id: 'imbalance', label: 'Imb' },
];

const IMB_RATIOS = [2.0, 3.0, 4.0, 5.0];
const STACKED_COUNTS = [2, 3, 4, 5];
const DEFAULT_DOT_NOTIONAL_USD = 10000;
const DOT_SLIDER_STEPS = [
    0, 1000, 2500, 5000, 10000, 15000, 20000, 25000, 35000, 50000, 75000, 100000, 150000, 200000,
    250000, 350000, 500000, 750000, 1000000, 1500000, 2000000,
];
const DOT_QUICK_PRESETS = [
    { val: 0, label: 'All' },
    { val: 10000, label: '$10K' },
    { val: 50000, label: '$50K' },
    { val: 100000, label: '$100K' },
    { val: 250000, label: '$250K' },
    { val: 500000, label: '$500K' },
    { val: 1000000, label: '$1M' },
    { val: 2000000, label: '$2M' },
];
const DEFAULT_BIAS_LOOKBACK = 10;
const BIAS_LOOKBACK_PRESETS = [5, 10, 15, 25, 50, 100];
const HEATMAP_HISTORY_MODES: Array<{ id: HeatmapHistoryMode; label: string; desc: string }> = [
    { id: 'live', label: 'Live Only', desc: 'Zero history clutter' },
    { id: 'fade', label: 'Fade*', desc: 'Recent 48 bars smooth' },
    { id: 'full', label: 'Full', desc: 'All visible bars' },
];
const HEATMAP_FILTER_PRESETS: Array<{ val: number; label: string }> = [
    { val: 5, label: 'All (5%)' },
    { val: 18, label: 'Clean (18%)*' },
    { val: 30, label: 'Whales (30%)' },
    { val: 55, label: 'Mega (55%)' },
];

function formatDotThresholdLabel(val: number): string {
    if (!Number.isFinite(val) || val <= 0) return 'All';
    if (val >= 1_000_000) {
        const m = val / 1_000_000;
        return `$${Number.isInteger(m) ? m : m.toFixed(1)}M+`;
    }
    if (val >= 1_000) {
        const k = val / 1_000;
        return `$${Number.isInteger(k) ? k : k.toFixed(1)}K+`;
    }
    return `$${Math.round(val)}+`;
}

function findNearestDotStepIndex(val: number): number {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < DOT_SLIDER_STEPS.length; i++) {
        const d = Math.abs(DOT_SLIDER_STEPS[i] - val);
        if (d < bestDiff) {
            bestDiff = d;
            bestIdx = i;
        }
    }
    return bestIdx;
}

export const OrderFlowControlsBar: React.FC<OrderFlowControlsBarProps> = ({
    showHeatmap,
    showFootprint,
    currentPrice,
    config,
    onUpdateConfig,
    onFitFootprintZoom,
    topOffset = 8,
    leftOffset = 8,
    compact = false,
}) => {
    const [openPanel, setOpenPanel] = useState<'none' | 'tune' | 'guide' | 'dots' | 'bias' | 'l2tune'>('none');
    const [capabilities, setCapabilities] = useState<{
        storage_backend?: string;
        clickhouse_enabled?: boolean;
        cme_futures?: { enabled?: boolean; provider?: string; note?: string };
    } | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);

    const tickPresets = useMemo(() => getAdaptiveTickPresets(currentPrice), [Math.round(currentPrice / 10)]);

    useEffect(() => {
        if (openPanel === 'none') return;
        if (!capabilities) {
            marketDepthService
                .getOrderflowCapabilities()
                .then((res) => {
                    if (res && typeof res === 'object') setCapabilities(res);
                })
                .catch(() => {});
        }
        const onDocClick = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
                setOpenPanel('none');
            }
        };
        document.addEventListener('mousedown', onDocClick);
        return () => document.removeEventListener('mousedown', onDocClick);
    }, [openPanel]);

    if (!showHeatmap && !showFootprint) return null;

    return (
        <div
            ref={wrapRef}
            className={`absolute z-30 flex flex-col items-start gap-1.5 pointer-events-auto ${compact ? 'max-w-[88%]' : 'max-w-[92%]'}`}
            style={{ left: Math.max(8, leftOffset), top: topOffset }}
        >
            <div className="flex flex-wrap items-center gap-1.5">
                {/* L2 Heatmap Pro Controls */}
                {showHeatmap && (
                    <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-white/92 dark:bg-[#070b14]/90 border border-slate-200 dark:border-white/10 shadow-sm text-[9.5px] font-mono">
                        <span className="text-slate-400 font-bold uppercase pr-1">L2</span>
                        {PALETTES.map((p) => (
                            <button
                                key={p.id}
                                type="button"
                                onClick={() => onUpdateConfig({ heatmapPalette: p.id })}
                                className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                    config.heatmapPalette === p.id
                                        ? 'bg-cyan-500 text-slate-950'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {p.label}
                            </button>
                        ))}
                        <span className="mx-0.5 h-3 w-px bg-slate-200 dark:bg-white/10" />
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateConfig({
                                    heatmapMode: config.heatmapMode === 'bookmap' ? 'candle' : 'bookmap',
                                })
                            }
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.heatmapMode === 'bookmap'
                                    ? 'bg-indigo-500 text-white'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Switch between Candle-Aligned Heatmap and Continuous Sub-Second Bookmap + Trade Bubbles"
                        >
                            {config.heatmapMode === 'bookmap' ? 'Live Map' : 'Candle'}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (config.showVolumeDots && openPanel === 'dots') setOpenPanel('none');
                                onUpdateConfig({ showVolumeDots: !config.showVolumeDots });
                            }}
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.showVolumeDots
                                    ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/40'
                                    : 'text-slate-400'
                            }`}
                            title="Toggle Executed Trade Volume Dots (Bubbles)"
                        >
                            Dots
                        </button>
                        {config.showVolumeDots && (
                            <button
                                type="button"
                                onClick={() => setOpenPanel((p) => (p === 'dots' ? 'none' : 'dots'))}
                                className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                    openPanel === 'dots'
                                        ? 'bg-emerald-500 text-slate-950'
                                        : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20'
                                }`}
                                title="Filter Minimum Whale Trade Dot Size ($ USD)"
                            >
                                {formatDotThresholdLabel(config.minDotNotionalUsd)}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                if (config.showCandleBias && openPanel === 'bias') setOpenPanel('none');
                                onUpdateConfig({ showCandleBias: !config.showCandleBias });
                            }}
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.showCandleBias
                                    ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 border border-sky-500/40'
                                    : 'text-slate-400'
                            }`}
                            title="Toggle Per-Candle Top-Wick Buyer/Seller Dominance & Next-Candle Flow Bias"
                        >
                            Bias
                        </button>
                        {config.showCandleBias && (
                            <button
                                type="button"
                                onClick={() => setOpenPanel((p) => (p === 'bias' ? 'none' : 'bias'))}
                                className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                    openPanel === 'bias'
                                        ? 'bg-sky-500 text-slate-950'
                                        : 'bg-sky-500/10 text-sky-600 dark:text-sky-300 hover:bg-sky-500/20'
                                }`}
                                title="Configure Last N Candles Lookback for Dominance & Next Bias"
                            >
                                N:{config.candleBiasLookback}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setOpenPanel((p) => (p === 'l2tune' ? 'none' : 'l2tune'))}
                            className={`px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
                                openPanel === 'l2tune'
                                    ? 'bg-cyan-500 text-slate-950'
                                    : 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20'
                            }`}
                            title="L2 Heatmap Clarity: History Fade, Noise Filter, Opacity & Pulled Walls"
                        >
                            <SlidersHorizontal className="w-2.5 h-2.5" />
                            <span>
                                {config.heatmapHistoryMode === 'live'
                                    ? 'Live'
                                    : `${config.heatmapHistoryMode === 'fade' ? 'Fade' : 'Full'}·${config.heatmapMinIntensityPct}%`}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateConfig({
                                    heatmapRenderEngine: config.heatmapRenderEngine === 'webgl2' ? 'canvas2d' : 'webgl2',
                                })
                            }
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.heatmapRenderEngine === 'webgl2'
                                    ? 'bg-purple-500/20 text-purple-600 dark:text-purple-300'
                                    : 'text-slate-400'
                            }`}
                            title="Toggle WebGL2 GPU Shader vs 2D Canvas Engine"
                        >
                            {config.heatmapRenderEngine === 'webgl2' ? 'GPU' : '2D'}
                        </button>
                    </div>
                )}

                {/* Footprint Pro + User-Friendly Controls */}
                {showFootprint && (
                    <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-white/92 dark:bg-[#070b14]/90 border border-slate-200 dark:border-white/10 shadow-sm text-[9.5px] font-mono">
                        <span className="text-slate-400 font-bold uppercase pr-1">FP</span>
                        {FP_MODES.map((m) => (
                            <button
                                key={m.id}
                                type="button"
                                onClick={() => onUpdateConfig({ footprintMode: m.id })}
                                className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                    config.footprintMode === m.id
                                        ? 'bg-amber-500 text-slate-950'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {m.label}
                            </button>
                        ))}
                        <span className="mx-0.5 h-3 w-px bg-slate-200 dark:bg-white/10" />
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateConfig({
                                    footprintViewMode: config.footprintViewMode === 'signal' ? 'pro' : 'signal',
                                })
                            }
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.footprintViewMode === 'signal'
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Signal Mode hides noisy micro-numbers and highlights clean Entry/Exit signals"
                        >
                            {config.footprintViewMode === 'signal' ? 'Signal' : 'Pro'}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const nextLayout = config.footprintLayout === 'atas' ? 'overlay' : 'atas';
                                onUpdateConfig({ footprintLayout: nextLayout });
                                if (nextLayout === 'atas') {
                                    requestAnimationFrame(() => onFitFootprintZoom());
                                }
                            }}
                            className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                                config.footprintLayout === 'atas'
                                    ? 'bg-cyan-500 text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Layout: Overlay (Behind Candle) vs ATAS (Candle Left + Footprint Beside)"
                        >
                            {config.footprintLayout === 'atas' ? 'ATAS' : 'Overlay'}
                        </button>
                        <button
                            type="button"
                            onClick={onFitFootprintZoom}
                            className="px-1.5 py-0.5 rounded font-bold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/15 inline-flex items-center gap-0.5 cursor-pointer"
                            title="Auto-Zoom chart to last 18 candles for crisp Footprint legibility"
                        >
                            <ZoomIn className="w-3 h-3" />
                            <span>Fit</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setOpenPanel((p) => (p === 'tune' ? 'none' : 'tune'))}
                            className={`px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 cursor-pointer ${
                                openPanel === 'tune'
                                    ? 'bg-cyan-500 text-slate-950'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10'
                            }`}
                            title="Tick Grouping, Imbalance %, Histogram Bars, Matrix & Candle Dimmer"
                        >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Tune</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setOpenPanel((p) => (p === 'guide' ? 'none' : 'guide'))}
                            className={`px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 cursor-pointer ${
                                openPanel === 'guide'
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Visual Order-Flow Legend & Signal Guide"
                        >
                            <HelpCircle className="w-3 h-3" />
                        </button>
                    </div>
                )}
            </div>

            {/* Tune Popover: Manual Tick Size + Imbalance % + Stacked + UX Toggles */}
            {openPanel === 'tune' && showFootprint && (
                <div className="w-[290px] sm:w-[320px] rounded-xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 shadow-2xl p-3 font-mono text-[10.5px] space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                        <span className="font-black text-slate-800 dark:text-white uppercase tracking-wider">
                            Footprint & OrderFlow Tune
                        </span>
                        <button
                            type="button"
                            onClick={() => setOpenPanel('none')}
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>

                    {/* Candle Layout Style (Behind vs ATAS Beside) */}
                    <div>
                        <div className="text-[9.5px] text-slate-400 font-bold mb-1">Cluster Layout Style</div>
                        <div className="grid grid-cols-2 gap-1">
                            <button
                                type="button"
                                onClick={() => onUpdateConfig({ footprintLayout: 'overlay' })}
                                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                                    config.footprintLayout !== 'atas'
                                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                }`}
                            >
                                Behind Candle
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    onUpdateConfig({ footprintLayout: 'atas' });
                                    requestAnimationFrame(() => onFitFootprintZoom());
                                }}
                                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                                    config.footprintLayout === 'atas'
                                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                }`}
                            >
                                ATAS Beside
                            </button>
                        </div>
                    </div>

                    {/* Manual Tick Grouping */}
                    <div>
                        <div className="text-[9.5px] text-slate-400 font-bold mb-1">Tick Grouping (Cluster Step)</div>
                        <div className="flex flex-wrap gap-1">
                            <button
                                type="button"
                                onClick={() => onUpdateConfig({ tickStep: 0 })}
                                className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                                    config.tickStep === 0
                                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                }`}
                            >
                                Auto
                            </button>
                            {tickPresets.map((stepVal) => (
                                <button
                                    key={stepVal}
                                    type="button"
                                    onClick={() => onUpdateConfig({ tickStep: stepVal })}
                                    className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                                        config.tickStep === stepVal
                                            ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                            : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                    }`}
                                >
                                    {stepVal}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Imbalance Ratio & Stacked Count */}
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <div className="text-[9.5px] text-slate-400 font-bold mb-1">Imbalance Ratio</div>
                            <div className="flex flex-wrap gap-1">
                                {IMB_RATIOS.map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        onClick={() => onUpdateConfig({ imbalanceRatio: r })}
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                                            config.imbalanceRatio === r
                                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                                : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                        }`}
                                    >
                                        {Math.round(r * 100)}%
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <div className="text-[9.5px] text-slate-400 font-bold mb-1">Stacked Min Rows</div>
                            <div className="flex flex-wrap gap-1">
                                {STACKED_COUNTS.map((c) => (
                                    <button
                                        key={c}
                                        type="button"
                                        onClick={() => onUpdateConfig({ stackedCount: c })}
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                                            config.stackedCount === c
                                                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                                : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                                        }`}
                                    >
                                        {c}+
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* User-Friendly UX Toggles */}
                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 dark:border-white/10">
                        {[
                            { key: 'showHistogramBars' as const, label: 'Volume Bars' },
                            { key: 'dimCandles' as const, label: 'Hollow Candles' },
                            { key: 'showBottomMatrix' as const, label: 'Bottom Matrix' },
                            { key: 'showSignalCallouts' as const, label: 'Signal Badges' },
                            { key: 'showInspectorCard' as const, label: 'Tap Inspector' },
                        ].map((opt) => (
                            <label
                                key={opt.key}
                                className="flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200 select-none"
                            >
                                <input
                                    type="checkbox"
                                    checked={Boolean(config[opt.key])}
                                    onChange={() => onUpdateConfig({ [opt.key]: !config[opt.key] })}
                                    className="rounded accent-cyan-500"
                                />
                                <span>{opt.label}</span>
                            </label>
                        ))}
                    </div>
                </div>
            )}

            {/* Whale Volume Dots Size Filter Popover with Wide Range Slide Bar ($0 .. $2M+) */}
            {openPanel === 'dots' && showHeatmap && (
                <div
                    className="w-[290px] sm:w-[320px] rounded-xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 shadow-2xl p-3 font-mono text-[10.5px] space-y-2.5"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                        <div className="flex items-center gap-1.5">
                            <span className="font-black text-emerald-500 uppercase tracking-wider">
                                Whale Dots Filter
                            </span>
                            {config.minDotNotionalUsd === DEFAULT_DOT_NOTIONAL_USD && (
                                <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[8.5px] font-bold">
                                    STD
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            {config.minDotNotionalUsd !== DEFAULT_DOT_NOTIONAL_USD && (
                                <button
                                    type="button"
                                    onClick={() => onUpdateConfig({ minDotNotionalUsd: DEFAULT_DOT_NOTIONAL_USD })}
                                    className="text-[9px] font-bold text-cyan-500 hover:underline cursor-pointer"
                                    title="Reset to Standard Default ($10K+)"
                                >
                                    Reset Std
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setOpenPanel('none')}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-500 dark:text-slate-400">Min Trade Size:</span>
                            <span className="font-black text-emerald-500 text-[11.5px]">
                                {config.minDotNotionalUsd === 0
                                    ? 'All Trades ($0)'
                                    : formatDotThresholdLabel(config.minDotNotionalUsd)}
                            </span>
                        </div>
                        <input
                            type="range"
                            min={0}
                            max={DOT_SLIDER_STEPS.length - 1}
                            step={1}
                            value={findNearestDotStepIndex(config.minDotNotionalUsd)}
                            onChange={(e) => {
                                const idx = Number(e.target.value);
                                const nextVal = DOT_SLIDER_STEPS[idx] ?? DEFAULT_DOT_NOTIONAL_USD;
                                onUpdateConfig({ minDotNotionalUsd: nextVal });
                            }}
                            className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-emerald-500 bg-slate-200 dark:bg-white/15"
                            aria-label="Whale Volume Dots Minimum Dollar Threshold"
                        />
                        <div className="flex items-center justify-between text-[8.5px] text-slate-400 font-bold">
                            <span>All</span>
                            <span>$10K</span>
                            <span>$100K</span>
                            <span>$500K</span>
                            <span>$2M+</span>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-200 dark:border-white/10">
                        {DOT_QUICK_PRESETS.map((df) => (
                            <button
                                key={df.val}
                                type="button"
                                onClick={() => onUpdateConfig({ minDotNotionalUsd: df.val })}
                                className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                                    config.minDotNotionalUsd === df.val
                                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300 hover:border-emerald-500/40'
                                }`}
                            >
                                {df.label}
                                {df.val === DEFAULT_DOT_NOTIONAL_USD ? '*' : ''}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Candle Flow Dominance & Next-Candle Bias Lookback Popover */}
            {openPanel === 'bias' && showHeatmap && (
                <div
                    className="w-[295px] sm:w-[330px] rounded-xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 shadow-2xl p-3 font-mono text-[10.5px] space-y-2.5"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                        <div className="flex items-center gap-1.5">
                            <span className="font-black text-sky-500 uppercase tracking-wider">
                                Candle Dominance &amp; Bias
                            </span>
                            {config.candleBiasLookback === DEFAULT_BIAS_LOOKBACK && (
                                <span className="px-1 py-0.2 rounded bg-sky-500/15 text-sky-500 text-[8.5px] font-bold">
                                    STD
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            {config.candleBiasLookback !== DEFAULT_BIAS_LOOKBACK && (
                                <button
                                    type="button"
                                    onClick={() => onUpdateConfig({ candleBiasLookback: DEFAULT_BIAS_LOOKBACK })}
                                    className="text-[9px] font-bold text-cyan-500 hover:underline cursor-pointer"
                                    title="Reset to Standard Default (10 Candles)"
                                >
                                    Reset Std
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setOpenPanel('none')}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-500 dark:text-slate-400">Lookback Window:</span>
                            <span className="font-black text-sky-500 text-[11.5px]">
                                Last {config.candleBiasLookback} Candles
                            </span>
                        </div>
                        <input
                            type="range"
                            min={3}
                            max={100}
                            step={1}
                            value={config.candleBiasLookback}
                            onChange={(e) =>
                                onUpdateConfig({ candleBiasLookback: Math.max(3, Math.min(100, Number(e.target.value))) })
                            }
                            className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-sky-500 bg-slate-200 dark:bg-white/15"
                            aria-label="Last N Candles Lookback Slider"
                        />
                        <div className="flex items-center justify-between text-[8.5px] text-slate-400 font-bold">
                            <span>3</span>
                            <span>10*</span>
                            <span>25</span>
                            <span>50</span>
                            <span>100</span>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-200 dark:border-white/10">
                        {BIAS_LOOKBACK_PRESETS.map((nVal) => (
                            <button
                                key={nVal}
                                type="button"
                                onClick={() => onUpdateConfig({ candleBiasLookback: nVal })}
                                className={`px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                                    config.candleBiasLookback === nVal
                                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300 hover:border-sky-500/40'
                                }`}
                            >
                                {nVal}
                                {nVal === DEFAULT_BIAS_LOOKBACK ? '*' : ''}
                            </button>
                        ))}
                    </div>

                    <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5">
                        Shows <span className="text-emerald-400 font-bold">Buy%</span> vs <span className="text-rose-400 font-bold">Sell%</span> above each candle&apos;s top wick &amp; checks whether cumulative flow matches price or shows an <span className="text-amber-400 font-bold">Absorption Trap</span>.
                    </div>
                </div>
            )}

            {/* Beginner-Friendly Visual Guide Popover */}
            {/* L2 Heatmap Clarity & De-Clutter Popover */}
            {openPanel === 'l2tune' && showHeatmap && (
                <div
                    className="w-[295px] sm:w-[335px] max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 shadow-2xl p-3 font-mono text-[10.5px] space-y-2.5"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                        <span className="font-black text-cyan-500 uppercase tracking-wider">
                            L2 Heatmap Clarity
                        </span>
                        <div className="flex items-center gap-2">
                            {(config.heatmapHistoryMode !== 'fade' ||
                                config.heatmapMinIntensityPct !== 18 ||
                                Math.abs(config.heatmapOpacity - 0.78) > 0.02 ||
                                config.heatmapShowPulledWalls ||
                                !config.heatmapLivePulse ||
                                !config.heatmapDepthCurve ||
                                !config.heatmapWhaleRays ||
                                !config.heatmapDomGauge ||
                                !config.heatmapMiniRibbon ||
                                !config.heatmapAbsorptionHalo) && (
                                <button
                                    type="button"
                                    onClick={() =>
                                        onUpdateConfig({
                                            heatmapHistoryMode: 'fade',
                                            heatmapMinIntensityPct: 18,
                                            heatmapOpacity: 0.78,
                                            heatmapShowPulledWalls: false,
                                            heatmapLivePulse: true,
                                            heatmapDepthCurve: true,
                                            heatmapWhaleRays: true,
                                            heatmapDomGauge: true,
                                            heatmapMiniRibbon: true,
                                            heatmapAbsorptionHalo: true,
                                        })
                                    }
                                    className="text-[9px] font-bold text-cyan-500 hover:underline cursor-pointer"
                                >
                                    Reset Std
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setOpenPanel('none')}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* History Mode */}
                    <div className="space-y-1">
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-bold uppercase">
                            History Display Mode
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                            {HEATMAP_HISTORY_MODES.map((hm) => (
                                <button
                                    key={hm.id}
                                    type="button"
                                    onClick={() => onUpdateConfig({ heatmapHistoryMode: hm.id })}
                                    title={hm.desc}
                                    className={`py-1 px-1.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                                        config.heatmapHistoryMode === hm.id
                                            ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                            : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-cyan-500/40'
                                    }`}
                                >
                                    {hm.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Noise Filter Cutoff */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-slate-500 dark:text-slate-400 font-bold uppercase">Wall Strength Cutoff</span>
                            <span className="font-black text-cyan-500">{config.heatmapMinIntensityPct}%+</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                            {HEATMAP_FILTER_PRESETS.map((fp) => (
                                <button
                                    key={fp.val}
                                    type="button"
                                    onClick={() => onUpdateConfig({ heatmapMinIntensityPct: fp.val })}
                                    className={`py-1 px-1 rounded border text-[9px] font-bold cursor-pointer ${
                                        config.heatmapMinIntensityPct === fp.val
                                            ? 'bg-indigo-500 text-white border-indigo-400'
                                            : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-indigo-500/40'
                                    }`}
                                >
                                    {fp.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Opacity Slider */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-slate-500 dark:text-slate-400 font-bold uppercase">Heatmap Opacity</span>
                            <span className="font-black text-cyan-500">{Math.round((config.heatmapOpacity || 0.78) * 100)}%</span>
                        </div>
                        <input
                            type="range"
                            min={25}
                            max={100}
                            step={5}
                            value={Math.round((config.heatmapOpacity || 0.78) * 100)}
                            onChange={(e) => onUpdateConfig({ heatmapOpacity: Number(e.target.value) / 100 })}
                            className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-cyan-500 bg-slate-200 dark:bg-white/15"
                            aria-label="L2 Heatmap Opacity"
                        />
                    </div>

                    {/* Live Visual Premium Effects */}
                    <div className="space-y-1.5 pt-1.5 border-t border-slate-200 dark:border-white/10">
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-bold uppercase">
                            Live Order-Flow Visuals
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Live Pulse +Δ</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapLivePulse !== false}
                                    onChange={() => onUpdateConfig({ heatmapLivePulse: config.heatmapLivePulse === false })}
                                    className="w-3 h-3 rounded accent-cyan-500 cursor-pointer"
                                />
                            </label>
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Depth Curve</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapDepthCurve !== false}
                                    onChange={() => onUpdateConfig({ heatmapDepthCurve: config.heatmapDepthCurve === false })}
                                    className="w-3 h-3 rounded accent-cyan-500 cursor-pointer"
                                />
                            </label>
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Whale Rays %</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapWhaleRays !== false}
                                    onChange={() => onUpdateConfig({ heatmapWhaleRays: config.heatmapWhaleRays === false })}
                                    className="w-3 h-3 rounded accent-cyan-500 cursor-pointer"
                                />
                            </label>
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Bid/Ask Gauge</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapDomGauge !== false}
                                    onChange={() => onUpdateConfig({ heatmapDomGauge: config.heatmapDomGauge === false })}
                                    className="w-3 h-3 rounded accent-cyan-500 cursor-pointer"
                                />
                            </label>
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Live Strip</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapMiniRibbon !== false}
                                    onChange={() => onUpdateConfig({ heatmapMiniRibbon: config.heatmapMiniRibbon === false })}
                                    className="w-3 h-3 rounded accent-cyan-500 cursor-pointer"
                                />
                            </label>
                            <label className="flex items-center justify-between px-1.5 py-1 rounded border border-slate-200 dark:border-white/10 cursor-pointer">
                                <span className="text-[9.5px] text-slate-600 dark:text-slate-300 font-bold">Absorb Halo</span>
                                <input
                                    type="checkbox"
                                    checked={config.heatmapAbsorptionHalo !== false}
                                    onChange={() => onUpdateConfig({ heatmapAbsorptionHalo: config.heatmapAbsorptionHalo === false })}
                                    className="w-3 h-3 rounded accent-purple-500 cursor-pointer"
                                />
                            </label>
                        </div>
                    </div>

                    {/* Pulled / Spoof Outlines Toggle */}
                    <label className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-white/10 cursor-pointer">
                        <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold">
                            Show Pink Spoof/Pulled Boxes
                        </span>
                        <input
                            type="checkbox"
                            checked={Boolean(config.heatmapShowPulledWalls)}
                            onChange={() => onUpdateConfig({ heatmapShowPulledWalls: !config.heatmapShowPulledWalls })}
                            className="w-3.5 h-3.5 rounded accent-pink-500 cursor-pointer"
                        />
                    </label>
                </div>
            )}

            {openPanel === 'guide' && (
                <div className="w-[295px] sm:w-[340px] rounded-xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 shadow-2xl p-3 font-mono text-[10.5px] space-y-1.5">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                        <span className="font-black text-slate-800 dark:text-white uppercase">
                            Order-Flow Visual Guide
                        </span>
                        <button
                            type="button"
                            onClick={() => setOpenPanel('none')}
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <div className="space-y-1 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                        <div><span className="font-black text-amber-500">POC / dPOC:</span> Highest volume node &amp; its bar-to-bar trend.</div>
                        <div><span className="font-black text-yellow-400">nPOC (Dashed):</span> Untouched POC magnet (strong S/R &amp; TP target).</div>
                        <div><span className="font-black text-emerald-500">Green Stacked Zone:</span> 3+ aggressive Buy imbalances = Support.</div>
                        <div><span className="font-black text-rose-500">Red Stacked Zone:</span> 3+ aggressive Sell imbalances = Resistance.</div>
                        <div><span className="font-black text-purple-400">Purple Glow (Absorption):</span> Heavy volume trapped against a Limit Wall.</div>
                        <div><span className="font-black text-amber-400">★ Star (Unfinished):</span> Incomplete auction at High/Low (often retested).</div>
                        <div><span className="font-black text-pink-400">Dashed Pink L2 Box:</span> Spoof / Pulled Wall (&gt;45% removed).</div>
                        {capabilities && (
                            <div className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-white/10 text-[9.5px] text-slate-500 dark:text-slate-400 flex flex-col gap-0.5">
                                <div>
                                    Storage: <span className="font-bold text-cyan-500">{capabilities.storage_backend || 'postgres+redis'}</span>
                                </div>
                                <div>
                                    CME Feed:{' '}
                                    <span className={`font-bold ${capabilities.cme_futures?.enabled ? 'text-emerald-400' : 'text-amber-400'}`}>
                                        {capabilities.cme_futures?.enabled ? `Active (${capabilities.cme_futures.provider})` : 'Standby (API key unconfigured)'}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
