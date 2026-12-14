import React, { useEffect, useState } from 'react';
import type { IndicatorSettings } from '@/types/indicatorSettings';
import { TrendAndMaSection } from './TrendAndMaSection';
import { StructureAndPriceActionSection } from './StructureAndPriceActionSection';
import { TrendAndZoneProSection } from './TrendAndZoneProSection';
import { UtBotAndQuantumSection } from './UtBotAndQuantumSection';
import { SmcAndIctSection } from './SmcAndIctSection';
import { OrderFlowOverlaysSection } from './OrderFlowOverlaysSection';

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
        setUtBotSensLocal(prev => {
            const parsed = parseFloat(prev);
            return Number.isFinite(parsed) && parsed === settings.utBotSensitivity
                ? prev
                : String(settings.utBotSensitivity ?? 1);
        });
    }, [settings.utBotSensitivity]);

    useEffect(() => {
        setUtBotAtrLocal(prev => {
            const parsed = parseInt(prev, 10);
            return Number.isFinite(parsed) && parsed === settings.utBotAtrPeriod
                ? prev
                : String(settings.utBotAtrPeriod ?? 10);
        });
    }, [settings.utBotAtrPeriod]);

    const toggleIndicator = (key: keyof IndicatorSettings) => {
        onSettingsChange({
            ...settings,
            [key]: !settings[key]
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
                [key]: safeValue
            });
        }
    };

    return (
        <div
            ref={usePortal ? portalMenuRef : undefined}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={usePortal ? (portalPos ? {
                position: 'fixed',
                top: portalPos.top,
                left: portalPos.left,
                width: portalPos.width,
                zIndex: 100001,
            } : {
                position: 'fixed',
                top: -9999,
                left: -9999,
                visibility: 'hidden',
                zIndex: 100001,
            }) : undefined}
            className={`${usePortal ? '' : 'absolute left-0 sm:left-auto sm:right-0 mt-2 w-[calc(100vw-32px)] max-w-sm sm:w-80 z-50'} bg-white dark:bg-[#0c0e14] border border-gray-200 dark:border-white/10 rounded-xl shadow-2xl overflow-hidden text-gray-900 dark:text-gray-100`}
        >
            <div className="p-3 border-b border-gray-200 dark:border-white/10 flex items-center justify-between gap-2 bg-gray-50/90 dark:bg-white/[0.02]">
                <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider truncate">
                        Indicators{chartLabel ? ` · ${chartLabel}` : ''}
                    </h3>
                    {activeCount > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-primary/15 text-brand-primary font-bold">
                            {activeCount}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {onResetAll && activeCount > 0 && (
                        <button
                            type="button"
                            onClick={onResetAll}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 font-bold transition-colors"
                            title="Turn off all indicators on this chart"
                        >
                            Clear All
                        </button>
                    )}
                    <span className="text-[10px] text-brand-primary font-bold">Pro Multi-Engine</span>
                </div>
            </div>
            <div
                style={usePortal && portalPos ? { maxHeight: portalPos.maxHeight } : undefined}
                className={`p-2 flex flex-col gap-1 ${usePortal ? '' : 'max-h-[75vh]'} overflow-y-auto custom-scrollbar touch-pan-y overscroll-contain`}
            >
                <TrendAndMaSection
                    settings={settings}
                    onSettingsChange={onSettingsChange}
                    toggleIndicator={toggleIndicator}
                    updateSetting={updateSetting}
                />
                <StructureAndPriceActionSection
                    settings={settings}
                    onSettingsChange={onSettingsChange}
                    toggleIndicator={toggleIndicator}
                    updateSetting={updateSetting}
                />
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
                <SmcAndIctSection
                    settings={settings}
                    onSettingsChange={onSettingsChange}
                    toggleIndicator={toggleIndicator}
                    updateSetting={updateSetting}
                />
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
            </div>
        </div>
    );
};

export default IndicatorSelectorMenu;
