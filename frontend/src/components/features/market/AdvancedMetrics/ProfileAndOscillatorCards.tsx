import React from 'react';
import { Lock } from 'lucide-react';
import type { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import type { MetricCardsSectionProps } from './OrderFlowMetricCards';

export interface ProfileAndOscillatorCardsProps extends MetricCardsSectionProps {
    setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export const ProfileAndOscillatorCards = React.memo<ProfileAndOscillatorCardsProps>(({
    featureKey: key,
    settings,
    onSettingsChange,
    isPro,
    requirePro,
    setIsOpen,
}) => (
    <>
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
    </>
));
