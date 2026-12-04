import { useState, useEffect } from 'react';

export type DeltaProfileMode = 'both' | 'net' | 'split';
export type DeltaProfileDock = 'right' | 'left';
export type DeltaProfileScope = 'rolling' | 'session' | 'visible';
export type SpoofViewMode = 'all' | 'pulled' | 'active';
export type AnchoredVwapMode = 'daily' | 'weekly' | 'swing_high' | 'swing_low' | 'volume_spike' | 'custom';
export type OibDepthBand = 'top10' | 'top25' | 'full';
export type TpoDisplayMode = 'composite' | 'sessions';
export type TpoScope = 'rolling' | 'session';
export type TpoSessionTz = 'utc' | 'ny' | 'london' | 'asia';
export type TpoVisualStyle = 'bars' | 'letters';
export type DeltaDivMode = 'swing' | 'candle' | 'both';

export interface AdvancedMetricsSettings {
    showDeltaProfile: boolean;
    showFootprintImbalance: boolean;
    showTradeBubbles: boolean;
    showSpoofingDetection: boolean;
    showAnchoredVWAP: boolean;
    showOIBOscillator: boolean;
    showTPOProfile: boolean;
    showDeltaDivergence: boolean;
    deltaProfileMode?: DeltaProfileMode;
    deltaProfileDock?: DeltaProfileDock;
    deltaProfileScope?: DeltaProfileScope;
    deltaProfileTickMult?: number;
    deltaProfileShowPoc?: boolean;
    deltaProfileShowDevDpoc?: boolean;
    deltaProfileShowExtremes?: boolean;
    footprintImbalanceRatio?: number;
    footprintStackedCount?: number;
    footprintShowZones?: boolean;
    footprintShowMitigated?: boolean;
    tradeBubblePercentile?: number;
    tradeBubbleMinNotional?: number;
    tradeBubbleScale?: number;
    tradeBubbleClusterSweeps?: boolean;
    tradeBubbleShowLabels?: boolean;
    spoofMinNotional?: number;
    spoofMaxLifetimeSec?: number;
    spoofViewMode?: SpoofViewMode;
    spoofDetectLayering?: boolean;
    spoofShowHistoryMarkers?: boolean;
    anchoredVwapAnchorMode?: AnchoredVwapMode;
    anchoredVwapCustomTime?: number | null;
    anchoredVwapShowBands?: boolean;
    anchoredVwapBandMult1?: number;
    anchoredVwapBandMult2?: number;
    anchoredVwapPickNonce?: number;
    oibDepthBand?: OibDepthBand;
    oibWeighted?: boolean;
    oibShowEma?: boolean;
    oibThreshold?: number;
    tpoDisplayMode?: TpoDisplayMode;
    tpoScope?: TpoScope;
    tpoSessionTz?: TpoSessionTz;
    tpoTickMult?: number;
    tpoVisualStyle?: TpoVisualStyle;
    tpoShowValueArea?: boolean;
    tpoShowIB?: boolean;
    tpoShowNakedPoc?: boolean;
    tpoShowSinglePrints?: boolean;
    deltaDivMode?: DeltaDivMode;
    deltaDivPivotLen?: number;
    deltaDivShowHidden?: boolean;
    deltaDivShowTrendlines?: boolean;
    deltaDivMinStrength?: number;
}

const defaultSettings: AdvancedMetricsSettings = {
    showDeltaProfile: false,
    showFootprintImbalance: false,
    showTradeBubbles: false,
    showSpoofingDetection: false,
    showAnchoredVWAP: false,
    showOIBOscillator: false,
    showTPOProfile: false,
    showDeltaDivergence: false,
    deltaProfileMode: 'both',
    deltaProfileDock: 'right',
    deltaProfileScope: 'rolling',
    deltaProfileTickMult: 0,
    deltaProfileShowPoc: true,
    deltaProfileShowDevDpoc: true,
    deltaProfileShowExtremes: true,
    footprintImbalanceRatio: 3.0,
    footprintStackedCount: 3,
    footprintShowZones: true,
    footprintShowMitigated: true,
    tradeBubblePercentile: 95,
    tradeBubbleMinNotional: 0,
    tradeBubbleScale: 1,
    tradeBubbleClusterSweeps: true,
    tradeBubbleShowLabels: true,
    spoofMinNotional: 0,
    spoofMaxLifetimeSec: 8,
    spoofViewMode: 'all',
    spoofDetectLayering: true,
    spoofShowHistoryMarkers: true,
    anchoredVwapAnchorMode: 'daily',
    anchoredVwapCustomTime: null,
    anchoredVwapShowBands: true,
    anchoredVwapBandMult1: 1.0,
    anchoredVwapBandMult2: 2.0,
    oibDepthBand: 'top10',
    oibWeighted: true,
    oibShowEma: true,
    oibThreshold: 0.4,
    tpoDisplayMode: 'composite',
    tpoScope: 'rolling',
    tpoSessionTz: 'utc',
    tpoTickMult: 0,
    tpoVisualStyle: 'bars',
    tpoShowValueArea: true,
    tpoShowIB: true,
    tpoShowNakedPoc: true,
    tpoShowSinglePrints: true,
    deltaDivMode: 'both',
    deltaDivPivotLen: 5,
    deltaDivShowHidden: true,
    deltaDivShowTrendlines: true,
    deltaDivMinStrength: 0,
};

export const useAdvancedMetricsSettings = () => {
    const [settings, setSettings] = useState<AdvancedMetricsSettings>(() => {
        const saved = localStorage.getItem('advancedMetricsSettings');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed && typeof parsed === 'object') {
                    return { ...defaultSettings, ...parsed };
                }
            } catch (e) {
                return defaultSettings;
            }
        }
        return defaultSettings;
    });

    useEffect(() => {
        localStorage.setItem('advancedMetricsSettings', JSON.stringify(settings));
    }, [settings]);

    const updateSettings = (newSettings: Partial<AdvancedMetricsSettings>) => {
        setSettings(prev => ({ ...prev, ...newSettings }));
    };

    return { settings, updateSettings };
};
