import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Layers, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import { AdvancedMetricsSettings } from '../../../hooks/useAdvancedMetricsSettings';
import { useSettings } from '@/context/SettingsContext';

interface AdvancedMetricsDropdownProps {
    settings: AdvancedMetricsSettings;
    onSettingsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
}

export const AdvancedMetricsDropdown: React.FC<AdvancedMetricsDropdownProps> = ({
    settings,
    onSettingsChange,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const { userProfile } = useSettings();
    const isPro = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const toggleFeature = (key: keyof AdvancedMetricsSettings) => {
        onSettingsChange({ [key]: !settings[key] });
    };

    const requirePro = (featureLabel: string): boolean => {
        if (isPro) return true;
        toast.error(`${featureLabel} requires a Pro or Enterprise plan.`);
        return false;
    };

    const features: { key: keyof AdvancedMetricsSettings; label: string; icon: string }[] = [
        { key: 'showDeltaProfile', label: 'Delta Profile (Bid/Ask)', icon: '📊' },
        { key: 'showFootprintImbalance', label: 'Footprint Imbalance', icon: '👣' },
        { key: 'showTradeBubbles', label: 'Trade Bubbles (Blocks)', icon: '🫧' },
        { key: 'showSpoofingDetection', label: 'Spoofing Detection', icon: '🚨' },
        { key: 'showAnchoredVWAP', label: 'Anchored VWAP', icon: '⚓' },
        { key: 'showOIBOscillator', label: 'OIB Oscillator', icon: '🌊' },
        { key: 'showTPOProfile', label: 'TPO Market Profile', icon: '⏳' },
        { key: 'showDeltaDivergence', label: 'Delta Divergence', icon: '⚠️' },
    ];

    const activeCount = features.reduce((cnt, f) => cnt + (settings[f.key] ? 1 : 0), 0);

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors cursor-pointer ${
                    activeCount > 0 || isOpen
                        ? 'bg-purple-500/15 border-purple-500/45 text-purple-700 dark:text-purple-300'
                        : 'bg-slate-100 dark:bg-[#0b101d] text-slate-700 dark:text-gray-300 border-slate-200 dark:border-white/10 hover:border-purple-400/40'
                }`}
            >
                <Layers className="w-3.5 h-3.5 text-purple-500" />
                <span>OrderFlow Suite</span>
                {activeCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded bg-purple-500 text-white text-[9.5px] font-black leading-none">
                        {activeCount}
                    </span>
                )}
                <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                />
            </button>

            {isOpen && (
                <div className="absolute left-0 mt-2 w-72 bg-white dark:bg-[#070b14] border border-slate-200 dark:border-purple-500/35 rounded-xl shadow-2xl z-50 overflow-hidden">
                    <div className="h-[2px] w-full bg-gradient-to-r from-purple-500 via-indigo-500 to-cyan-400" />
                    <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
                        <h3 className="text-[10.5px] font-mono font-black text-purple-600 dark:text-purple-300 uppercase tracking-wider">
                            Institutional Microstructure
                        </h3>
                        {activeCount > 0 && (
                            <button
                                type="button"
                                onClick={() =>
                                    onSettingsChange({
                                        showDeltaProfile: false,
                                        showFootprintImbalance: false,
                                        showTradeBubbles: false,
                                        showSpoofingDetection: false,
                                        showAnchoredVWAP: false,
                                        showOIBOscillator: false,
                                        showTPOProfile: false,
                                        showDeltaDivergence: false,
                                    })
                                }
                                className="text-[10px] font-mono text-rose-500 hover:underline cursor-pointer"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                    <div className="p-2 flex flex-col gap-0.5 max-h-[70vh] overflow-y-auto">
                        {features.map(({ key, label, icon }) => (
                            <React.Fragment key={key}>
                                <label
                                    className="flex items-center justify-between px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
                                >
                                    <span className="text-xs font-medium text-slate-800 dark:text-gray-200 flex items-center gap-2">
                                        <span>{icon}</span>
                                        <span>{label}</span>
                                    </span>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(settings[key])}
                                        onChange={() => toggleFeature(key)}
                                        className="w-3.5 h-3.5 accent-purple-500 rounded cursor-pointer"
                                    />
                                </label>
                                {key === 'showDeltaProfile' && settings.showDeltaProfile && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Mode & Dock */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1">
                                                {(['both', 'net', 'split'] as const).map((m) => (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() => onSettingsChange({ deltaProfileMode: m })}
                                                        className={`px-1.5 py-0.5 rounded capitalize cursor-pointer transition-colors ${
                                                            (settings.deltaProfileMode || 'both') === m
                                                                ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-bold border border-cyan-500/40'
                                                                : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                        }`}
                                                    >
                                                        {m === 'net' ? 'Net Δ' : m}
                                                    </button>
                                                ))}
                                            </div>
                                            <div className="flex items-center gap-1 border-l border-slate-300 dark:border-white/10 pl-1.5">
                                                {(['left', 'right'] as const).map((d) => (
                                                    <button
                                                        key={d}
                                                        type="button"
                                                        onClick={() => onSettingsChange({ deltaProfileDock: d })}
                                                        className={`px-1.5 py-0.5 rounded uppercase cursor-pointer transition-colors ${
                                                            (settings.deltaProfileDock || 'right') === d
                                                                ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                        }`}
                                                        title={`Dock profile on ${d} side`}
                                                    >
                                                        {d[0]}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Row 2: Scope (Rolling / Session / Visible) */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Scope:</span>
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'rolling', label: 'Roll', pro: false },
                                                        { id: 'session', label: 'Sess', pro: true },
                                                        { id: 'visible', label: 'Vis', pro: true },
                                                    ] as const
                                                ).map((sc) => {
                                                    const active = (settings.deltaProfileScope || 'rolling') === sc.id;
                                                    const locked = sc.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={sc.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${sc.label} Delta Profile`)) return;
                                                                onSettingsChange({ deltaProfileScope: sc.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : `Scope: ${sc.id}`}
                                                        >
                                                            <span>{sc.label}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 3: Custom Tick Multiplier */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Tick:</span>
                                            <div className="flex items-center gap-1">
                                                {[0, 2, 5, 10].map((mult) => {
                                                    const active = (settings.deltaProfileTickMult || 0) === mult;
                                                    const locked = mult > 0 && !isPro;
                                                    return (
                                                        <button
                                                            key={mult}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Custom Tick Grouping')) return;
                                                                onSettingsChange({ deltaProfileTickMult: mult });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : mult === 0 ? 'Auto adaptive tick' : `${mult}x tick grouping`}
                                                        >
                                                            <span>{mult === 0 ? 'Auto' : `${mult}x`}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 4: Microstructure Overlays */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            {(
                                                [
                                                    { k: 'deltaProfileShowPoc', label: 'POC/VA', def: true },
                                                    { k: 'deltaProfileShowDevDpoc', label: 'Dev dPOC', def: true },
                                                    { k: 'deltaProfileShowExtremes', label: 'Extremes', def: true },
                                                ] as const
                                            ).map((opt) => {
                                                const on = settings[opt.k] !== undefined ? Boolean(settings[opt.k]) : opt.def;
                                                return (
                                                    <button
                                                        key={opt.k}
                                                        type="button"
                                                        onClick={() => onSettingsChange({ [opt.k]: !on })}
                                                        className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                            on
                                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                                : 'text-slate-500 dark:text-gray-500 hover:text-slate-800 dark:hover:text-gray-200'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                                {key === 'showFootprintImbalance' && settings.showFootprintImbalance && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Diagonal Imbalance Ratio */}
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Ratio:</span>
                                            <div className="flex items-center gap-1">
                                                {[2, 3, 4, 5].map((r) => {
                                                    const active = Math.abs((settings.footprintImbalanceRatio || 3) - r) < 0.1;
                                                    const locked = r !== 3 && !isPro;
                                                    return (
                                                        <button
                                                            key={r}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${r}x Imbalance Ratio`)) return;
                                                                onSettingsChange({ footprintImbalanceRatio: r });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : `${r}00% diagonal imbalance`}
                                                        >
                                                            <span>{r}x</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Stacked Count & Zone Overlays */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Stack:</span>
                                                {[2, 3, 4].map((cnt) => {
                                                    const active = (settings.footprintStackedCount || 3) === cnt;
                                                    const locked = !isPro;
                                                    return (
                                                        <button
                                                            key={cnt}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Stacked Imbalance Zones')) return;
                                                                onSettingsChange({ footprintStackedCount: cnt });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{cnt}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Stacked S/R Zones')) return;
                                                        onSettingsChange({ footprintShowZones: !(settings.footprintShowZones !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        isPro && settings.footprintShowZones !== false
                                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    Zones
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onSettingsChange({ footprintShowMitigated: !(settings.footprintShowMitigated !== false) })}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        settings.footprintShowMitigated !== false
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    Mit
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {key === 'showTradeBubbles' && settings.showTradeBubbles && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Block Sensitivity Percentile */}
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Pct:</span>
                                            <div className="flex items-center gap-1">
                                                {[90, 95, 99].map((pct) => {
                                                    const active = Math.round(settings.tradeBubblePercentile || 95) === pct;
                                                    const locked = pct !== 95 && !isPro;
                                                    return (
                                                        <button
                                                            key={pct}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`p${pct} Whale Threshold`)) return;
                                                                onSettingsChange({ tradeBubblePercentile: pct });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-bold border border-cyan-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : `Top ${100 - pct}% trades`}
                                                        >
                                                            <span>p{pct}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Min USD Notional Filter */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Min$:</span>
                                            <div className="flex items-center gap-1">
                                                {[
                                                    { v: 0, lbl: 'Auto' },
                                                    { v: 25000, lbl: '25K' },
                                                    { v: 100000, lbl: '100K' },
                                                    { v: 250000, lbl: '250K' },
                                                ].map((opt) => {
                                                    const active = (settings.tradeBubbleMinNotional || 0) === opt.v;
                                                    const locked = opt.v > 0 && !isPro;
                                                    return (
                                                        <button
                                                            key={opt.v}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`$${opt.lbl}+ Notional Filter`)) return;
                                                                onSettingsChange({ tradeBubbleMinNotional: opt.v });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{opt.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 3: Sweeps Cluster & Labels */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Size:</span>
                                                {[
                                                    { s: 0.75, lbl: 'S' },
                                                    { s: 1, lbl: 'M' },
                                                    { s: 1.35, lbl: 'L' },
                                                ].map((sz) => {
                                                    const active = Math.abs((settings.tradeBubbleScale || 1) - sz.s) < 0.05;
                                                    return (
                                                        <button
                                                            key={sz.lbl}
                                                            type="button"
                                                            onClick={() => onSettingsChange({ tradeBubbleScale: sz.s })}
                                                            className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                    : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            {sz.lbl}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Sweep Clustering')) return;
                                                        onSettingsChange({ tradeBubbleClusterSweeps: !(settings.tradeBubbleClusterSweeps !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        (isPro ? settings.tradeBubbleClusterSweeps !== false : true)
                                                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    Sweeps
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onSettingsChange({ tradeBubbleShowLabels: !(settings.tradeBubbleShowLabels !== false) })}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        settings.tradeBubbleShowLabels !== false
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    Lbl
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {key === 'showSpoofingDetection' && settings.showSpoofingDetection && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Min USD Notional Floor */}
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Min$:</span>
                                            <div className="flex items-center gap-1">
                                                {[
                                                    { v: 0, lbl: 'Auto' },
                                                    { v: 50000, lbl: '50K' },
                                                    { v: 250000, lbl: '250K' },
                                                    { v: 1000000, lbl: '1M' },
                                                ].map((opt) => {
                                                    const active = (settings.spoofMinNotional || 0) === opt.v;
                                                    const locked = opt.v > 0 && !isPro;
                                                    return (
                                                        <button
                                                            key={opt.v}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`$${opt.lbl}+ Spoof Filter`)) return;
                                                                onSettingsChange({ spoofMinNotional: opt.v });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 font-bold border border-rose-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : opt.v === 0 ? 'Adaptive median notional' : `Minimum $${opt.lbl} wall`}
                                                        >
                                                            <span>{opt.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Pull Speed Window */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Pull:</span>
                                            <div className="flex items-center gap-1">
                                                {[
                                                    { s: 3, lbl: '3s', pro: true },
                                                    { s: 8, lbl: '8s', pro: false },
                                                    { s: 15, lbl: '15s', pro: true },
                                                ].map((opt) => {
                                                    const active = Math.round(settings.spoofMaxLifetimeSec || 8) === opt.s;
                                                    const locked = opt.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={opt.s}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${opt.lbl} Pull Window`)) return;
                                                                onSettingsChange({ spoofMaxLifetimeSec: opt.s });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : `Flag walls pulled within ${opt.lbl}`}
                                                        >
                                                            <span>&lt;{opt.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 3: Mode, Layering & Candle Ghost Markers */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'all', lbl: 'All', pro: false },
                                                        { id: 'pulled', lbl: 'Pulled', pro: true },
                                                    ] as const
                                                ).map((m) => {
                                                    const active = (settings.spoofViewMode || 'all') === m.id;
                                                    const locked = m.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={m.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Pulled-Only Filter')) return;
                                                                onSettingsChange({ spoofViewMode: m.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-bold border border-cyan-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{m.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Staircase Layering Detection')) return;
                                                        onSettingsChange({ spoofDetectLayering: !(settings.spoofDetectLayering !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        isPro && settings.spoofDetectLayering !== false
                                                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                    title="Detect multi-level staircase layering spoofs (Pro)"
                                                >
                                                    <span>Layer</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onSettingsChange({ spoofShowHistoryMarkers: !(settings.spoofShowHistoryMarkers !== false) })}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        settings.spoofShowHistoryMarkers !== false
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                    title="Show time-pinned pulled spoof markers on chart candles"
                                                >
                                                    Ghost
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {key === 'showAnchoredVWAP' && settings.showAnchoredVWAP && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Anchor Mode */}
                                        <div className="flex items-center justify-between gap-1 flex-wrap">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Anchor:</span>
                                            <div className="flex items-center gap-1 flex-wrap justify-end">
                                                {(
                                                    [
                                                        { id: 'daily', lbl: 'Daily', pro: false },
                                                        { id: 'weekly', lbl: 'Wk', pro: true },
                                                        { id: 'swing_high', lbl: 'SwH', pro: true },
                                                        { id: 'swing_low', lbl: 'SwL', pro: true },
                                                        { id: 'volume_spike', lbl: 'Vol', pro: true },
                                                    ] as const
                                                ).map((opt) => {
                                                    const active = (settings.anchoredVwapAnchorMode || 'daily') === opt.id;
                                                    const locked = opt.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={opt.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${opt.lbl} Anchored VWAP`)) return;
                                                                onSettingsChange({ anchoredVwapAnchorMode: opt.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold border border-amber-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : `Anchor from ${opt.lbl}`}
                                                        >
                                                            <span>{opt.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: SD Bands & Custom Pin Status */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('VWAP ±1σ/±2σ SD Bands')) return;
                                                        onSettingsChange({ anchoredVwapShowBands: !(settings.anchoredVwapShowBands !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        isPro && settings.anchoredVwapShowBands !== false
                                                            ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                    title="Toggle ±1σ / ±2σ Standard Deviation Bands (Pro)"
                                                >
                                                    <span>±1σ/2σ</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                {(settings.anchoredVwapAnchorMode === 'custom' && settings.anchoredVwapCustomTime) && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            onSettingsChange({
                                                                anchoredVwapAnchorMode: 'daily',
                                                                anchoredVwapCustomTime: null,
                                                            })
                                                        }
                                                        className="px-1.5 py-0.5 rounded text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                                        title="Clear custom candle pin"
                                                    >
                                                        Unpin
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Click-to-Pin Custom Anchored VWAP')) return;
                                                        onSettingsChange({ anchoredVwapPickNonce: Date.now() });
                                                        setIsOpen(false);
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        settings.anchoredVwapAnchorMode === 'custom'
                                                            ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40 font-bold'
                                                            : isPro
                                                              ? 'bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                                              : 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                    }`}
                                                    title="Click any candle on the chart to anchor VWAP (Pro)"
                                                >
                                                    <span>📌 {settings.anchoredVwapAnchorMode === 'custom' ? 'Repin' : 'Pin'}</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {key === 'showOIBOscillator' && settings.showOIBOscillator && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: L2 Depth Band */}
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Depth:</span>
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'top10', lbl: 'Top 10', pro: true },
                                                        { id: 'top25', lbl: 'Top 25', pro: false },
                                                        { id: 'full', lbl: 'Full', pro: true },
                                                    ] as const
                                                ).map((b) => {
                                                    const active = (settings.oibDepthBand || 'top10') === b.id;
                                                    const locked = b.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={b.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${b.lbl} OIB Depth`)) return;
                                                                onSettingsChange({ oibDepthBand: b.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{b.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Distance Weighting, EMA & Extreme Threshold */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Distance-Weighted OIB')) return;
                                                        onSettingsChange({ oibWeighted: !(settings.oibWeighted !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        isPro && settings.oibWeighted !== false
                                                            ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                    title="Exponentially weight orders closer to spread (Pro)"
                                                >
                                                    <span>Wt</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('OIB EMA Signal Line')) return;
                                                        onSettingsChange({ oibShowEma: !(settings.oibShowEma !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        isPro && settings.oibShowEma !== false
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                    title="Show 9-EMA Signal Line (Pro)"
                                                >
                                                    <span>EMA</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                {[0.35, 0.5].map((th) => {
                                                    const active = Math.abs((settings.oibThreshold || 0.4) - th) < 0.06;
                                                    return (
                                                        <button
                                                            key={th}
                                                            type="button"
                                                            onClick={() => onSettingsChange({ oibThreshold: th })}
                                                            className={`px-1 py-0.5 rounded cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-purple-500/20 text-purple-600 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                    : 'text-slate-500 dark:text-gray-400'
                                                            }`}
                                                            title={`Extreme alert band ±${th}`}
                                                        >
                                                            ±{th.toFixed(2)}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {key === 'showTPOProfile' && settings.showTPOProfile && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Composite vs Split Sessions & Bars vs Letters */}
                                        <div className="flex items-center justify-between gap-1">
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'composite', lbl: 'Comp', pro: false },
                                                        { id: 'sessions', lbl: 'Split', pro: true },
                                                    ] as const
                                                ).map((m) => {
                                                    const active = (settings.tpoDisplayMode || 'composite') === m.id;
                                                    const locked = m.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={m.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Multi-Session Split TPO')) return;
                                                                onSettingsChange({ tpoDisplayMode: m.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : m.id === 'sessions' ? 'Multi-day split session profiles' : 'Single composite profile'}
                                                        >
                                                            <span>{m.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1 border-l border-slate-300 dark:border-white/10 pl-1.5">
                                                {(
                                                    [
                                                        { id: 'bars', lbl: 'Bars', pro: false },
                                                        { id: 'letters', lbl: 'ABC', pro: true },
                                                    ] as const
                                                ).map((st) => {
                                                    const active = (settings.tpoVisualStyle || 'bars') === st.id;
                                                    const locked = st.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={st.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('TPO Period Letters')) return;
                                                                onSettingsChange({ tpoVisualStyle: st.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                            title={locked ? 'Pro / Enterprise feature' : st.id === 'letters' ? 'Render TPO period letters (A/B/C...)' : 'Render TPO histogram bars'}
                                                        >
                                                            <span>{st.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Scope & Session Timezone Anchor */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'rolling', lbl: 'Roll', pro: false },
                                                        { id: 'session', lbl: 'Sess', pro: true },
                                                    ] as const
                                                ).map((sc) => {
                                                    const active = (settings.tpoScope || 'rolling') === sc.id;
                                                    const locked = sc.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={sc.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Session-Anchored TPO')) return;
                                                                onSettingsChange({ tpoScope: sc.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-bold border border-cyan-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{sc.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-0.5">
                                                {(
                                                    [
                                                        { id: 'utc', lbl: 'UTC', pro: false },
                                                        { id: 'ny', lbl: 'NY', pro: true },
                                                        { id: 'london', lbl: 'LDN', pro: true },
                                                    ] as const
                                                ).map((tz) => {
                                                    const active = (settings.tpoSessionTz || 'utc') === tz.id;
                                                    const locked = tz.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={tz.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${tz.lbl} Session Anchor`)) return;
                                                                onSettingsChange({ tpoSessionTz: tz.id });
                                                            }}
                                                            className={`px-1 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold border border-amber-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{tz.lbl}</span>
                                                            {locked && <Lock className="w-2 h-2 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 3: Custom Tick Multiplier */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Tick:</span>
                                            <div className="flex items-center gap-1">
                                                {[0, 2, 5, 10].map((mult) => {
                                                    const active = (settings.tpoTickMult || 0) === mult;
                                                    const locked = mult > 0 && !isPro;
                                                    return (
                                                        <button
                                                            key={mult}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro('Custom TPO Tick Grouping')) return;
                                                                onSettingsChange({ tpoTickMult: mult });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{mult === 0 ? 'Auto' : `${mult}x`}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 4: Microstructure Overlays (VA/POC, IB, Naked POC, Single Prints) */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <button
                                                type="button"
                                                onClick={() => onSettingsChange({ tpoShowValueArea: !(settings.tpoShowValueArea !== false) })}
                                                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                    settings.tpoShowValueArea !== false
                                                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35 font-bold'
                                                        : 'text-slate-500 dark:text-gray-500'
                                                }`}
                                            >
                                                POC/VA
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onSettingsChange({ tpoShowIB: !(settings.tpoShowIB !== false) })}
                                                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                    settings.tpoShowIB !== false
                                                        ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/35 font-bold'
                                                        : 'text-slate-500 dark:text-gray-500'
                                                }`}
                                            >
                                                IB
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (!isPro && !requirePro('Naked / Virgin POC (nPOC) Rays')) return;
                                                    onSettingsChange({ tpoShowNakedPoc: !(settings.tpoShowNakedPoc !== false) });
                                                }}
                                                className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                    isPro && settings.tpoShowNakedPoc !== false
                                                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-bold'
                                                        : 'text-slate-500 dark:text-gray-500'
                                                }`}
                                                title="Show untested Virgin/Naked POC rays from prior sessions (Pro)"
                                            >
                                                <span>nPOC</span>
                                                {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (!isPro && !requirePro('Single Prints Highlighting')) return;
                                                    onSettingsChange({ tpoShowSinglePrints: !(settings.tpoShowSinglePrints !== false) });
                                                }}
                                                className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                    isPro && settings.tpoShowSinglePrints !== false
                                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/35 font-bold'
                                                        : 'text-slate-500 dark:text-gray-500'
                                                }`}
                                                title="Highlight unfilled Single Print liquidity zones (Pro)"
                                            >
                                                <span>SP</span>
                                                {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {key === 'showDeltaDivergence' && settings.showDeltaDivergence && (
                                    <div className="mx-2 mb-1.5 p-2 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-1.5 text-[10px] font-mono">
                                        {/* Row 1: Detection Mode */}
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Mode:</span>
                                            <div className="flex items-center gap-1">
                                                {(
                                                    [
                                                        { id: 'swing', lbl: 'Swing', pro: false },
                                                        { id: 'candle', lbl: 'Candle', pro: true },
                                                        { id: 'both', lbl: 'Both', pro: true },
                                                    ] as const
                                                ).map((m) => {
                                                    const active = (isPro ? settings.deltaDivMode || 'both' : 'swing') === m.id;
                                                    const locked = m.pro && !isPro;
                                                    return (
                                                        <button
                                                            key={m.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${m.lbl} Delta Divergence`)) return;
                                                                onSettingsChange({ deltaDivMode: m.id });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 font-bold border border-rose-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{m.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Row 2: Pivot Sensitivity & Hidden / Lines */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Piv:</span>
                                                {[3, 5, 8].map((pv) => {
                                                    const active = (settings.deltaDivPivotLen || 5) === pv;
                                                    const locked = pv !== 5 && !isPro;
                                                    return (
                                                        <button
                                                            key={pv}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`Pivot ${pv} Sensitivity`)) return;
                                                                onSettingsChange({ deltaDivPivotLen: pv });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{pv}</span>
                                                            {locked && <Lock className="w-2 h-2 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!isPro && !requirePro('Hidden Continuation Divergences')) return;
                                                        onSettingsChange({ deltaDivShowHidden: !(settings.deltaDivShowHidden !== false) });
                                                    }}
                                                    className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                        isPro && settings.deltaDivShowHidden !== false
                                                            ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    <span>Hidden</span>
                                                    {!isPro && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onSettingsChange({ deltaDivShowTrendlines: !(settings.deltaDivShowTrendlines !== false) })}
                                                    className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                                        settings.deltaDivShowTrendlines !== false
                                                            ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 font-bold'
                                                            : 'text-slate-500 dark:text-gray-500'
                                                    }`}
                                                >
                                                    Lines
                                                </button>
                                            </div>
                                        </div>

                                        {/* Row 3: Min Confidence Strength */}
                                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400">Strength:</span>
                                            <div className="flex items-center gap-1">
                                                {[
                                                    { v: 0, lbl: 'All' },
                                                    { v: 55, lbl: '55%+' },
                                                    { v: 70, lbl: '70%+' },
                                                ].map((opt) => {
                                                    const active = (settings.deltaDivMinStrength || 0) === opt.v;
                                                    const locked = opt.v > 0 && !isPro;
                                                    return (
                                                        <button
                                                            key={opt.v}
                                                            type="button"
                                                            onClick={() => {
                                                                if (locked && !requirePro(`${opt.lbl} Signal Strength Filter`)) return;
                                                                onSettingsChange({ deltaDivMinStrength: opt.v });
                                                            }}
                                                            className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 cursor-pointer transition-colors ${
                                                                active
                                                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/40'
                                                                    : locked
                                                                      ? 'text-slate-400 dark:text-gray-500 hover:text-amber-400'
                                                                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                                            }`}
                                                        >
                                                            <span>{opt.lbl}</span>
                                                            {locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </React.Fragment>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};
