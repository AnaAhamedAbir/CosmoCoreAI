import React from 'react';
import toast from 'react-hot-toast';
import type { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { OrderFlowMetricCards } from './OrderFlowMetricCards';
import { ProfileAndOscillatorCards } from './ProfileAndOscillatorCards';

export interface AdvancedMetricsFeatureItem {
    key: keyof AdvancedMetricsSettings;
    label: string;
    icon: string;
}

export interface AdvancedMetricsMenuProps {
    settings: AdvancedMetricsSettings;
    onSettingsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
    features: AdvancedMetricsFeatureItem[];
    activeCount: number;
    isPro: boolean;
    setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
    isPortal?: boolean;
    portalMaxHeight?: number;
}

export const AdvancedMetricsMenu: React.FC<AdvancedMetricsMenuProps> = ({
    settings,
    onSettingsChange,
    features,
    activeCount,
    isPro,
    setIsOpen,
    isPortal = false,
    portalMaxHeight,
}) => {
    const toggleFeature = (key: keyof AdvancedMetricsSettings) => {
        onSettingsChange({ [key]: !settings[key] });
    };

    const requirePro = (featureLabel: string): boolean => {
        if (isPro) return true;
        toast.error(`${featureLabel} requires a Pro or Enterprise plan.`);
        return false;
    };

    return (
        <div
            className={
                isPortal
                    ? 'w-full bg-white dark:bg-[#070b14] border border-slate-200 dark:border-purple-500/35 rounded-xl shadow-2xl overflow-hidden'
                    : 'absolute left-0 mt-2 w-72 bg-white dark:bg-[#070b14] border border-slate-200 dark:border-purple-500/35 rounded-xl shadow-2xl z-50 overflow-hidden'
            }
        >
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
            <div
                className="p-2 flex flex-col gap-0.5 max-h-[70vh] overflow-y-auto"
                style={isPortal && portalMaxHeight ? { maxHeight: `${Math.max(140, portalMaxHeight - 48)}px` } : undefined}
            >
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
                                className="w-3.5 h-3.5 rounded accent-purple-500 cursor-pointer"
                            />
                        </label>
                        <OrderFlowMetricCards
                            featureKey={key}
                            settings={settings}
                            onSettingsChange={onSettingsChange}
                            isPro={isPro}
                            requirePro={requirePro}
                        />
                        <ProfileAndOscillatorCards
                            featureKey={key}
                            settings={settings}
                            onSettingsChange={onSettingsChange}
                            isPro={isPro}
                            requirePro={requirePro}
                            setIsOpen={setIsOpen}
                        />
                    </React.Fragment>
                ))}
            </div>
        </div>
    );
};

export default AdvancedMetricsMenu;
