import React, { Suspense, lazy, useState, useRef, useEffect } from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import type { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { useSettings } from '@/context/SettingsContext';
import type { AdvancedMetricsFeatureItem } from './AdvancedMetrics/AdvancedMetricsMenu';

const AdvancedMetricsMenu = lazy(() => import('./AdvancedMetrics/AdvancedMetricsMenu'));

interface AdvancedMetricsDropdownProps {
    settings: AdvancedMetricsSettings;
    onSettingsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
}

const FEATURES: AdvancedMetricsFeatureItem[] = [
    { key: 'showDeltaProfile', label: 'Delta Profile (Bid/Ask)', icon: '📊' },
    { key: 'showFootprintImbalance', label: 'Footprint Imbalance', icon: '👣' },
    { key: 'showTradeBubbles', label: 'Trade Bubbles (Blocks)', icon: '🫧' },
    { key: 'showSpoofingDetection', label: 'Spoofing Detection', icon: '🚨' },
    { key: 'showAnchoredVWAP', label: 'Anchored VWAP', icon: '⚓' },
    { key: 'showOIBOscillator', label: 'OIB Oscillator', icon: '🌊' },
    { key: 'showTPOProfile', label: 'TPO Market Profile', icon: '⏳' },
    { key: 'showDeltaDivergence', label: 'Delta Divergence', icon: '⚠️' },
];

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

    const activeCount = FEATURES.reduce((cnt, f) => cnt + (settings[f.key] ? 1 : 0), 0);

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
                <Suspense fallback={null}>
                    <AdvancedMetricsMenu
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        features={FEATURES}
                        activeCount={activeCount}
                        isPro={isPro}
                        setIsOpen={setIsOpen}
                    />
                </Suspense>
            )}
        </div>
    );
};
