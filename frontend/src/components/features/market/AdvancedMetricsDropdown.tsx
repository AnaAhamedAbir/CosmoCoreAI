import React, { Suspense, lazy, useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Layers } from 'lucide-react';
import type { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { useSettings } from '@/context/SettingsContext';
import type { AdvancedMetricsFeatureItem } from './AdvancedMetrics/AdvancedMetricsMenu';

const AdvancedMetricsMenu = lazy(() => import('./AdvancedMetrics/AdvancedMetricsMenu'));

interface AdvancedMetricsDropdownProps {
    settings: AdvancedMetricsSettings;
    onSettingsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
    isPhoneMobileUI?: boolean;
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
    isPhoneMobileUI = false,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const portalMenuRef = useRef<HTMLDivElement>(null);
    const [portalPos, setPortalPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
    const { userProfile } = useSettings();
    const isPro = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );

    const computePortalPos = useCallback(() => {
        if (!isPhoneMobileUI || !dropdownRef.current || typeof window === 'undefined') return;
        const rect = dropdownRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(312, vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const maxTop = Math.max(12, vh - 260);
        const top = Math.max(8, Math.min(rect.bottom + 6, maxTop));
        const maxHeight = Math.max(180, vh - top - 14);
        setPortalPos({ top, left, width, maxHeight });
    }, [isPhoneMobileUI]);

    useEffect(() => {
        if (!isOpen) return;
        if (isPhoneMobileUI) computePortalPos();
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            const insideTrigger = dropdownRef.current?.contains(target);
            const insidePortal = portalMenuRef.current?.contains(target);
            if (!insideTrigger && !insidePortal) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        const handleScroll = (event: Event) => {
            if (!isPhoneMobileUI) return;
            if (portalMenuRef.current && event.target instanceof Node && portalMenuRef.current.contains(event.target)) {
                return;
            }
            computePortalPos();
        };
        const handleResize = () => {
            if (isPhoneMobileUI) computePortalPos();
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
        };
    }, [isOpen, isPhoneMobileUI, computePortalPos]);

    const activeCount = FEATURES.reduce((cnt, f) => cnt + (settings[f.key] ? 1 : 0), 0);

    const menuElement = isOpen ? (
        <Suspense fallback={null}>
            <AdvancedMetricsMenu
                settings={settings}
                onSettingsChange={onSettingsChange}
                features={FEATURES}
                activeCount={activeCount}
                isPro={isPro}
                setIsOpen={setIsOpen}
                isPortal={isPhoneMobileUI}
                portalMaxHeight={portalPos?.maxHeight}
            />
        </Suspense>
    ) : null;

    return (
        <div className={`relative ${isPhoneMobileUI ? 'w-full min-w-0' : ''}`} ref={dropdownRef}>
            <button
                type="button"
                onClick={() => {
                    if (!isOpen && isPhoneMobileUI) computePortalPos();
                    setIsOpen(!isOpen);
                }}
                className={`flex items-center ${isPhoneMobileUI ? 'w-full justify-between px-2 py-1.5 text-[10.5px]' : 'gap-1.5 px-2.5 py-1.5 text-[11px]'} rounded-xl border font-mono font-semibold transition-colors cursor-pointer ${
                    activeCount > 0 || isOpen
                        ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                        : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <span className="flex items-center gap-1.5 min-w-0">
                    <Layers className={`w-3.5 h-3.5 shrink-0 ${activeCount > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className="truncate">OrderFlow Suite</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                    {activeCount > 0 && (
                        <span className="px-1.5 py-[2px] rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 text-[9.5px] font-mono font-bold tabular-nums leading-none">
                            {activeCount}
                        </span>
                    )}
                    <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                </span>
            </button>

            {isOpen &&
                (isPhoneMobileUI && typeof document !== 'undefined' && portalPos
                    ? createPortal(
                          <div
                              ref={portalMenuRef}
                              style={{
                                  position: 'fixed',
                                  top: portalPos.top,
                                  left: portalPos.left,
                                  width: portalPos.width,
                                  zIndex: 100050,
                              }}
                          >
                              {menuElement}
                          </div>,
                          document.body
                      )
                    : menuElement)}
        </div>
    );
};
