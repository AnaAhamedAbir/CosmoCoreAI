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
    { key: 'showDeltaProfile', label: 'Delta Profile (Bid/Ask)', icon: 'Δ' },
    { key: 'showFootprintImbalance', label: 'Footprint Imbalance', icon: '≡' },
    { key: 'showTradeBubbles', label: 'Trade Bubbles (Blocks)', icon: '○' },
    { key: 'showSpoofingDetection', label: 'Spoofing Detection', icon: '◈' },
    { key: 'showAnchoredVWAP', label: 'Anchored VWAP', icon: '≈' },
    { key: 'showOIBOscillator', label: 'OIB Oscillator', icon: '∿' },
    { key: 'showTPOProfile', label: 'TPO Market Profile', icon: '▤' },
    { key: 'showDeltaDivergence', label: 'Delta Divergence', icon: '⇅' },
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
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                    activeCount > 0 || isOpen
                        ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                        : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <Layers className={`w-3.5 h-3.5 ${activeCount > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`} />
                <span>OrderFlow Suite</span>
                {activeCount > 0 && (
                    <span className="px-1.5 py-[2px] rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 text-[9.5px] font-mono font-bold tabular-nums leading-none">
                        {activeCount}
                    </span>
                )}
                <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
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
