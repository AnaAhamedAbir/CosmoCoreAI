import React, { useState, useEffect } from 'react';
import { Filter } from 'lucide-react';

interface VolumeFilterControlProps {
    threshold: number;
    onThresholdChange: (value: number) => void;
    mode: 'base' | 'quote';
    onModeChange: (mode: 'base' | 'quote') => void;
    isPhoneMobileUI?: boolean;
    mobileTrailingSlot?: React.ReactNode;
}

const WHALE_PRESETS = [
    { label: 'All', val: 0 },
    { label: '100K', val: 100_000 },
    { label: '500K', val: 500_000 },
    { label: '1M', val: 1_000_000 },
    { label: '5M', val: 5_000_000 },
];

const formatSize = (s: number) => {
    if (isNaN(s) || s <= 0) return '0';
    if (s >= 1_000_000_000) return parseFloat((s / 1_000_000_000).toFixed(2)) + 'B';
    if (s >= 1_000_000) return parseFloat((s / 1_000_000).toFixed(2)) + 'M';
    if (s >= 1_000) return parseFloat((s / 1_000).toFixed(2)) + 'K';
    return parseFloat(s.toFixed(2)).toString();
};

const parseSize = (val: string): number => {
    if (!val) return 0;
    const str = val.toString().trim().toLowerCase();
    const numMatch = str.match(/[\d.]+/);
    if (!numMatch) return 0;
    let num = parseFloat(numMatch[0]);

    if (str.endsWith('b')) num *= 1_000_000_000;
    else if (str.endsWith('m')) num *= 1_000_000;
    else if (str.endsWith('k')) num *= 1_000;

    return isNaN(num) ? 0 : num;
};

export const VolumeFilterControl: React.FC<VolumeFilterControlProps> = ({
    threshold,
    onThresholdChange,
    mode,
    onModeChange,
    isPhoneMobileUI = false,
    mobileTrailingSlot,
}) => {
    const min = 1000;
    const max = 100_000_000;
    const [inputValue, setInputValue] = useState<string>(formatSize(threshold));

    useEffect(() => {
        setInputValue(formatSize(threshold));
    }, [threshold]);

    const valueToSlider = (val: number) => {
        if (val <= 0) return 0;
        if (val <= min) return 1;
        if (val >= max) return 100;
        return (100 * Math.log(val / min)) / Math.log(max / min);
    };

    const sliderToValue = (slider: number) => {
        if (slider <= 0) return 0;
        if (slider >= 100) return max;
        const raw = min * Math.pow(max / min, slider / 100);
        if (raw >= 1_000_000) return Math.round(raw / 100_000) * 100_000;
        if (raw >= 1_000) return Math.round(raw / 1_000) * 1_000;
        return Math.round(raw);
    };

    const handleInputBlur = () => {
        const parsed = parseSize(inputValue);
        if (parsed >= 0) {
            onThresholdChange(parsed);
            setInputValue(formatSize(parsed));
        } else {
            setInputValue(formatSize(threshold));
        }
    };

    if (isPhoneMobileUI) {
        return (
            <div className="cosmo-whale-control w-full flex flex-col gap-1.5 bg-slate-50 dark:bg-[#050810] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08]">
                {/* Row 1: Icon + COIN/USD Toggle + Fluid Thumb Slider + Input */}
                <div className="flex items-center gap-1.5 w-full min-w-0">
                    <Filter className="w-3 h-3 text-amber-500 dark:text-amber-400 shrink-0" />
                    <div className="flex items-center bg-white dark:bg-[#090D16] rounded-lg p-0.5 border border-slate-200 dark:border-white/[0.08] shrink-0">
                        <button
                            type="button"
                            className={`px-1.5 py-0.5 text-[9.5px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                                mode === 'base'
                                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                            onClick={() => onModeChange('base')}
                        >
                            COIN
                        </button>
                        <button
                            type="button"
                            className={`px-1.5 py-0.5 text-[9.5px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                                mode === 'quote'
                                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                            onClick={() => onModeChange('quote')}
                        >
                            USD
                        </button>
                    </div>
                    <input
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        value={valueToSlider(threshold)}
                        onChange={(e) => onThresholdChange(sliderToValue(parseFloat(e.target.value)))}
                        className="cosmo-whale-slider flex-1 min-w-[56px] h-1.5 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                    <input
                        type="text"
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        onBlur={handleInputBlur}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') handleInputBlur();
                        }}
                        className="cosmo-whale-input w-[52px] shrink-0 bg-white dark:bg-[#090D16] border border-slate-200 dark:border-white/[0.08] focus:border-amber-500/60 rounded-md px-1.5 py-0.5 text-[10.5px] font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300 outline-none text-right transition-colors"
                        placeholder="5M"
                        title="Custom minimum wall size (e.g. 250K, 2.5M)"
                    />
                </div>

                {/* Row 2: 1-Tap Whale Threshold Presets + Optional Trailing Slot (Split Chart) */}
                <div className="flex items-center justify-between gap-1.5 w-full min-w-0">
                    <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar min-w-0">
                        {WHALE_PRESETS.map((p) => {
                            const isActive = threshold === p.val;
                            return (
                                <button
                                    key={p.label}
                                    type="button"
                                    onClick={() => onThresholdChange(p.val)}
                                    className={`shrink-0 px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-semibold tabular-nums border transition-colors cursor-pointer ${
                                        isActive
                                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                            : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    {p.label}
                                </button>
                            );
                        })}
                    </div>
                    {mobileTrailingSlot && <div className="shrink-0">{mobileTrailingSlot}</div>}
                </div>
            </div>
        );
    }

    return (
        <div className="cosmo-whale-control shrink-0 whitespace-nowrap flex items-center gap-2 bg-slate-50 dark:bg-[#050810] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-white/[0.08]">
            <span className="cosmo-whale-filter-label inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <Filter className="w-3 h-3 text-amber-500 dark:text-amber-400" />
                <span className="hidden sm:inline">Whale Filter</span>
            </span>

            <div className="flex items-center bg-white dark:bg-[#090D16] rounded-lg p-0.5 border border-slate-200 dark:border-white/[0.08]">
                <button
                    type="button"
                    className={`px-1.5 py-0.5 text-[9.5px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                        mode === 'base'
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    onClick={() => onModeChange('base')}
                    title="Filter walls by Base Coin size"
                >
                    COIN
                </button>
                <button
                    type="button"
                    className={`px-1.5 py-0.5 text-[9.5px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                        mode === 'quote'
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    onClick={() => onModeChange('quote')}
                    title="Filter walls by USD Notional size"
                >
                    USD
                </button>
            </div>

            {/* 1-Click Whale Threshold Chips (Full desktop only so tablet SubNav stays locked single-row) */}
            <div className="hidden 2xl:flex items-center gap-1 shrink-0">
                {WHALE_PRESETS.map((p) => {
                    const isActive = threshold === p.val;
                    return (
                        <button
                            key={p.label}
                            type="button"
                            onClick={() => onThresholdChange(p.val)}
                            className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-semibold tabular-nums border transition-colors cursor-pointer ${
                                isActive
                                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                    : 'bg-white dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/15'
                            }`}
                            title={`Filter orderbook walls ≥ ${p.label}`}
                        >
                            {p.label}
                        </button>
                    );
                })}
            </div>

            <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={valueToSlider(threshold)}
                onChange={(e) => onThresholdChange(sliderToValue(parseFloat(e.target.value)))}
                className="cosmo-whale-slider w-16 sm:w-20 h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-amber-500"
            />
            <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onBlur={handleInputBlur}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') handleInputBlur();
                }}
                className="cosmo-whale-input w-14 bg-white dark:bg-[#090D16] border border-slate-200 dark:border-white/[0.08] focus:border-amber-500/60 rounded-md px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300 outline-none text-right transition-colors"
                placeholder="5M"
                title="Custom minimum wall size (e.g. 250K, 2.5M)"
            />
        </div>
    );
};
