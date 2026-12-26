import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import type { IndicatorSettings } from '@/types/indicatorSettings';
import { TrendAndMaSection } from './TrendAndMaSection';
import { StructureAndPriceActionSection } from './StructureAndPriceActionSection';
import { TrendAndZoneProSection } from './TrendAndZoneProSection';
import { UtBotAndQuantumSection } from './UtBotAndQuantumSection';
import { SmcAndIctSection } from './SmcAndIctSection';
import { OrderFlowOverlaysSection } from './OrderFlowOverlaysSection';

type IndicatorTabId = 'all' | 'trend' | 'structure' | 'zone' | 'signals' | 'smc' | 'l2';

export interface IndicatorSelectorMenuProps {
    settings: IndicatorSettings;
    onSettingsChange: (settings: IndicatorSettings) => void;
    isOpen: boolean;
    usePortal: boolean;
    portalMenuRef: React.RefObject<HTMLDivElement | null>;
    portalPos: { top: number; left: number; width: number; maxHeight: number } | null;
    chartLabel?: string;
    activeCount: number;
    onResetAll?: () => void;
    isHeatmapActive: boolean;
    handleToggleHeatmap: () => void;
    isVPVRActive: boolean;
    handleToggleVPVR: () => void;
    isCVDActive: boolean;
    handleToggleCVD: () => void;
    isFootprintActive: boolean;
    handleToggleFootprint: () => void;
}

interface ActiveChipItem {
    id: string;
    label: string;
    onRemove: () => void;
}

export const IndicatorSelectorMenu: React.FC<IndicatorSelectorMenuProps> = ({
    settings,
    onSettingsChange,
    isOpen,
    usePortal,
    portalMenuRef,
    portalPos,
    chartLabel,
    activeCount,
    onResetAll,
    isHeatmapActive,
    handleToggleHeatmap,
    isVPVRActive,
    handleToggleVPVR,
    isCVDActive,
    handleToggleCVD,
    isFootprintActive,
    handleToggleFootprint,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const [activeTab, setActiveTab] = useState<IndicatorTabId>('all');
    const [lookbackLocal, setLookbackLocal] = useState(String(settings.trendFinderLookback ?? 30));
    const [devLocal, setDevLocal] = useState(String(settings.trendFinderDev ?? 2.0));
    const [multiplierLocal, setMultiplierLocal] = useState(String(settings.trendFinderVolumeMultiplier ?? 1.5));
    const [utBotSensLocal, setUtBotSensLocal] = useState(settings.utBotSensitivity?.toString() || '1');
    const [utBotAtrLocal, setUtBotAtrLocal] = useState(settings.utBotAtrPeriod?.toString() || '10');

    useEffect(() => {
        setLookbackLocal(String(settings.trendFinderLookback ?? 30));
    }, [settings.trendFinderLookback, isOpen]);

    useEffect(() => {
        setDevLocal(String(settings.trendFinderDev ?? 2.0));
    }, [settings.trendFinderDev, isOpen]);

    useEffect(() => {
        setMultiplierLocal(String(settings.trendFinderVolumeMultiplier ?? 1.5));
    }, [settings.trendFinderVolumeMultiplier, isOpen]);

    useEffect(() => {
        setUtBotSensLocal((prev) => {
            const parsed = parseFloat(prev);
            return Number.isFinite(parsed) && parsed === settings.utBotSensitivity
                ? prev
                : String(settings.utBotSensitivity ?? 1);
        });
    }, [settings.utBotSensitivity]);

    useEffect(() => {
        setUtBotAtrLocal((prev) => {
            const parsed = parseInt(prev, 10);
            return Number.isFinite(parsed) && parsed === settings.utBotAtrPeriod
                ? prev
                : String(settings.utBotAtrPeriod ?? 10);
        });
    }, [settings.utBotAtrPeriod]);

    const handleClearAll = () => {
        onResetAll?.();
        if (isHeatmapActive) handleToggleHeatmap();
        if (isVPVRActive) handleToggleVPVR();
        if (isCVDActive) handleToggleCVD();
        if (isFootprintActive) handleToggleFootprint();
    };

    const toggleIndicator = (key: keyof IndicatorSettings) => {
        onSettingsChange({
            ...settings,
            [key]: !settings[key],
        });
    };

    const updateSetting = (key: keyof IndicatorSettings, value: number) => {
        if (!isNaN(value)) {
            const isPeriod = /period|lookback|length|len|fast|slow|signal|minconf|touches|depth|displacement/i.test(String(key));
            const isPositiveFloat = /stddev|dev|mult|multiplier|factor|sensitiv/i.test(String(key));
            let safeValue = value;
            if (isPeriod) {
                safeValue = Math.max(1, Math.floor(value));
            } else if (isPositiveFloat) {
                safeValue = value <= 0 ? 0.1 : value;
            }
            onSettingsChange({
                ...settings,
                [key]: safeValue,
            });
        }
    };

    const categoryCounts = useMemo(() => {
        const trend = [
            settings.showEMA,
            settings.showBB,
            settings.showRSI,
            settings.showMACD,
            settings.showVolume,
            settings.showAutoFibo,
            settings.showIchimoku,
            settings.showVWAPSD,
        ].filter(Boolean).length;
        const structure = [
            settings.showSupertrend,
            settings.showMsbOb,
            settings.showCandlestickPatterns,
            settings.showAetherFlow,
            settings.showWickSR,
            settings.showLiquiditySweepAbsorption,
        ].filter(Boolean).length;
        const zone = [settings.showTrendFinder, settings.showTradingZone].filter(Boolean).length;
        const signals = [
            settings.showUTBot,
            settings.showSessions,
            settings.showQuantumAI,
            settings.showDualEngine,
            settings.showWatchlistScanner,
        ].filter(Boolean).length;
        const smc = [
            settings.showLiquidationHeatmap,
            settings.showSMC,
            settings.showICTKillzones,
            settings.showICTPO3,
            settings.luxShowIndicator,
        ].filter(Boolean).length;
        const l2 = [isHeatmapActive, isVPVRActive, isCVDActive, isFootprintActive].filter(Boolean).length;
        return { trend, structure, zone, signals, smc, l2 };
    }, [settings, isHeatmapActive, isVPVRActive, isCVDActive, isFootprintActive]);

    const activeChips = useMemo<ActiveChipItem[]>(() => {
        const list: ActiveChipItem[] = [];
        const addIf = (cond: unknown, id: string, label: string, onRemove: () => void) => {
            if (cond) list.push({ id, label, onRemove });
        };
        addIf(settings.showEMA, 'ema', settings.emaType || 'EMA', () => toggleIndicator('showEMA'));
        addIf(settings.showBB, 'bb', 'BB', () => toggleIndicator('showBB'));
        addIf(settings.showRSI, 'rsi', 'RSI', () => toggleIndicator('showRSI'));
        addIf(settings.showMACD, 'macd', 'MACD', () => toggleIndicator('showMACD'));
        addIf(settings.showVolume, 'vol', 'Volume', () => toggleIndicator('showVolume'));
        addIf(settings.showAutoFibo, 'fibo', 'Auto Fibo', () => toggleIndicator('showAutoFibo'));
        addIf(settings.showIchimoku, 'ichi', 'Ichimoku', () => toggleIndicator('showIchimoku'));
        addIf(settings.showVWAPSD, 'vwapsd', 'VWAP SD', () => toggleIndicator('showVWAPSD'));
        addIf(settings.showSupertrend, 'st', 'Supertrend', () => toggleIndicator('showSupertrend'));
        addIf(settings.showMsbOb, 'msbob', 'MSB/OB', () => toggleIndicator('showMsbOb'));
        addIf(settings.showCandlestickPatterns, 'pat', 'Patterns', () => toggleIndicator('showCandlestickPatterns'));
        addIf(settings.showAetherFlow, 'smcflow', 'SMC Flow', () => toggleIndicator('showAetherFlow'));
        addIf(settings.showWickSR, 'wicksr', 'Wick S/R', () => toggleIndicator('showWickSR'));
        addIf(settings.showLiquiditySweepAbsorption, 'lsa', 'Sweep/Absorb', () => toggleIndicator('showLiquiditySweepAbsorption'));
        addIf(settings.showTrendFinder, 'tf', 'Trend Finder', () => toggleIndicator('showTrendFinder'));
        addIf(settings.showTradingZone, 'tz', 'Trading Zone', () => toggleIndicator('showTradingZone'));
        addIf(settings.showUTBot, 'ut', 'UT Bot', () => toggleIndicator('showUTBot'));
        addIf(settings.showSessions, 'sess', 'Sessions', () => toggleIndicator('showSessions'));
        addIf(settings.showQuantumAI, 'qai', 'Quantum AI', () => toggleIndicator('showQuantumAI'));
        addIf(settings.showDualEngine, 'dual', 'Dual Engine', () => toggleIndicator('showDualEngine'));
        addIf(settings.showWatchlistScanner, 'scan', 'Scanner', () => toggleIndicator('showWatchlistScanner'));
        addIf(settings.showLiquidationHeatmap, 'liq', 'God Mode Liq', () => toggleIndicator('showLiquidationHeatmap'));
        addIf(settings.showSMC, 'smc', 'SMC Pro', () => toggleIndicator('showSMC'));
        addIf(settings.showICTKillzones, 'ictkz', 'Killzones', () => toggleIndicator('showICTKillzones'));
        addIf(settings.showICTPO3, 'ictpo3', 'ICT PO3', () => toggleIndicator('showICTPO3'));
        addIf(settings.luxShowIndicator, 'lux', 'Lux ICT', () => toggleIndicator('luxShowIndicator'));
        addIf(isHeatmapActive, 'hm', 'Heatmap', handleToggleHeatmap);
        addIf(isVPVRActive, 'vpvr', 'VPVR', handleToggleVPVR);
        addIf(isCVDActive, 'cvd', 'CVD', handleToggleCVD);
        addIf(isFootprintActive, 'fp', 'Footprint', handleToggleFootprint);
        return list;
    }, [
        settings,
        onSettingsChange,
        isHeatmapActive,
        isVPVRActive,
        isCVDActive,
        isFootprintActive,
        handleToggleHeatmap,
        handleToggleVPVR,
        handleToggleCVD,
        handleToggleFootprint,
    ]);

    const tabs: Array<{ id: IndicatorTabId; label: string; count: number }> = [
        { id: 'all', label: 'All', count: activeCount },
        { id: 'trend', label: 'Trend', count: categoryCounts.trend },
        { id: 'structure', label: 'Structure', count: categoryCounts.structure },
        { id: 'zone', label: 'Pro Zone', count: categoryCounts.zone },
        { id: 'signals', label: 'Signals', count: categoryCounts.signals },
        { id: 'smc', label: 'SMC/ICT', count: categoryCounts.smc },
        { id: 'l2', label: 'L2', count: categoryCounts.l2 },
    ];

    const showSection = (id: Exclude<IndicatorTabId, 'all'>) => activeTab === 'all' || activeTab === id;

    return (
        <div
            ref={usePortal ? portalMenuRef : undefined}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={
                usePortal
                    ? portalPos
                        ? {
                              position: 'fixed',
                              top: portalPos.top,
                              left: portalPos.left,
                              width: portalPos.width,
                              zIndex: 100055,
                              backgroundColor: isDark ? '#090D16' : '#FFFFFF',
                              backdropFilter: 'none',
                              WebkitBackdropFilter: 'none',
                          }
                        : {
                              position: 'fixed',
                              top: -9999,
                              left: -9999,
                              visibility: 'hidden',
                              zIndex: 100055,
                          }
                    : {
                          backgroundColor: isDark ? '#090D16' : '#FFFFFF',
                          backdropFilter: 'none',
                          WebkitBackdropFilter: 'none',
                      }
            }
            className={`${
                usePortal ? '' : 'absolute left-0 sm:left-auto sm:right-0 mt-2 w-[calc(100vw-24px)] max-w-sm sm:w-[356px] z-50'
            } border border-slate-200 dark:border-white/[0.12] rounded-2xl shadow-[0_18px_45px_-8px_rgba(15,23,42,0.24)] dark:shadow-[0_22px_55px_-8px_rgba(0,0,0,0.92)] overflow-hidden text-slate-900 dark:text-slate-100`}
        >
            {/* Top Accent Strip */}
            <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400" />

            {/* Header */}
            <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#050810]">
                <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-[10.5px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider truncate">
                        Indicators{chartLabel ? ` · ${chartLabel}` : ''}
                    </h3>
                    <span className="text-[8.5px] px-1.5 py-[2px] rounded bg-slate-200/80 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 font-mono font-bold tabular-nums leading-none shrink-0">
                        {activeCount} ON
                    </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {onResetAll && activeCount > 0 && (
                        <button
                            type="button"
                            onClick={handleClearAll}
                            className="text-[9.5px] px-1.5 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/25 font-mono font-bold transition-colors cursor-pointer"
                            title="Turn off all indicators on this chart"
                        >
                            Clear All
                        </button>
                    )}
                    <span className="text-[9px] font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                        Multi-Engine
                    </span>
                </div>
            </div>

            {/* Active Indicators Quick-Remove Chips */}
            {activeChips.length > 0 && (
                <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-white/[0.06] bg-white dark:bg-[#090D16] flex items-center gap-1 overflow-x-auto hide-scrollbar">
                    {activeChips.map((chip) => (
                        <button
                            key={chip.id}
                            type="button"
                            onClick={chip.onRemove}
                            title={`Turn off ${chip.label}`}
                            className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[9px] font-mono font-bold hover:bg-rose-500/15 hover:border-rose-500/35 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                            <span>{chip.label}</span>
                            <X className="w-2.5 h-2.5 shrink-0" />
                        </button>
                    ))}
                </div>
            )}

            {/* Category Filter Tabs */}
            <div className="px-2 py-1.5 border-b border-slate-100 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#070A12] flex items-center gap-1 overflow-x-auto hide-scrollbar">
                {tabs.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`shrink-0 px-2 py-1 rounded-lg border text-[9.5px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                selected
                                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                                    : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <span>{tab.label}</span>
                            {tab.count > 0 && (
                                <span
                                    className={`px-1 rounded text-[8px] font-mono font-bold tabular-nums leading-tight ${
                                        selected
                                            ? 'bg-white/20 text-white dark:bg-cyan-400/25 dark:text-cyan-200'
                                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                >
                                    {tab.count}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Scrollable Body */}
            <div
                style={
                    usePortal && portalPos
                        ? { maxHeight: Math.max(150, portalPos.maxHeight - (activeChips.length > 0 ? 32 : 0)) }
                        : undefined
                }
                className={`p-2 flex flex-col gap-1 ${
                    usePortal ? '' : 'max-h-[65vh]'
                } overflow-y-auto custom-scrollbar touch-pan-y overscroll-contain`}
            >
                {showSection('trend') && (
                    <TrendAndMaSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                    />
                )}
                {showSection('structure') && (
                    <StructureAndPriceActionSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                    />
                )}
                {showSection('zone') && (
                    <TrendAndZoneProSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                        lookbackLocal={lookbackLocal}
                        setLookbackLocal={setLookbackLocal}
                        devLocal={devLocal}
                        setDevLocal={setDevLocal}
                        multiplierLocal={multiplierLocal}
                        setMultiplierLocal={setMultiplierLocal}
                    />
                )}
                {showSection('signals') && (
                    <UtBotAndQuantumSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                        utBotSensLocal={utBotSensLocal}
                        setUtBotSensLocal={setUtBotSensLocal}
                        utBotAtrLocal={utBotAtrLocal}
                        setUtBotAtrLocal={setUtBotAtrLocal}
                    />
                )}
                {showSection('smc') && (
                    <SmcAndIctSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                    />
                )}
                {showSection('l2') && (
                    <OrderFlowOverlaysSection
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        toggleIndicator={toggleIndicator}
                        updateSetting={updateSetting}
                        isHeatmapActive={isHeatmapActive}
                        handleToggleHeatmap={handleToggleHeatmap}
                        isVPVRActive={isVPVRActive}
                        handleToggleVPVR={handleToggleVPVR}
                        isCVDActive={isCVDActive}
                        handleToggleCVD={handleToggleCVD}
                        isFootprintActive={isFootprintActive}
                        handleToggleFootprint={handleToggleFootprint}
                    />
                )}
            </div>
        </div>
    );
};

export default IndicatorSelectorMenu;
