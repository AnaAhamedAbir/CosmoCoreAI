import React, { useRef, useCallback, useEffect, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';

export type OptimizationParamValue = { start: number | string; end: number | string; step: number | string };
export type OptimizationParams = Record<string, OptimizationParamValue>;

export const MAX_GRID_COMBINATIONS = 500;

export const estimateGridCombinations = (optimizationParams: OptimizationParams): number => {
    const entries = Object.values(optimizationParams || {});
    if (entries.length === 0) return 0;
    let total = 1;
    for (const p of entries) {
        const s = Number(p?.start);
        const e = Number(p?.end);
        const st = Number(p?.step);
        if (!Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(st) || st <= 0 || e < s) {
            return 0;
        }
        const count = Math.floor((e - s) / st + 1e-9) + 1;
        total *= Math.max(1, count);
        if (total > 1_000_000) return total;
    }
    return total;
};

const normalizeParamConfig = (key: string, rawConfig: any) => {
    if (rawConfig !== null && typeof rawConfig === 'object') {
        const def = rawConfig.default ?? rawConfig.defaultValue;
        const numDef = Number(def);
        const isNumeric = typeof def !== 'boolean' && rawConfig.type !== 'text' && rawConfig.type !== 'boolean' && Number.isFinite(numDef);
        const min = Number.isFinite(Number(rawConfig.min)) ? Number(rawConfig.min) : (isNumeric ? Math.min(0, numDef) : 0);
        const max = Number.isFinite(Number(rawConfig.max)) ? Number(rawConfig.max) : (isNumeric ? Math.max(100, numDef * 3) : 100);
        const step = Number.isFinite(Number(rawConfig.step)) && Number(rawConfig.step) > 0 ? Number(rawConfig.step) : 1;
        return {
            label: rawConfig.label || key,
            type: rawConfig.type || (isNumeric ? 'number' : typeof def === 'boolean' ? 'boolean' : 'text'),
            isNumeric,
            min,
            max: max > min ? max : min + 10,
            step,
            default: def,
        };
    }
    const numDef = Number(rawConfig);
    const isNumeric = typeof rawConfig !== 'boolean' && rawConfig !== '' && rawConfig !== null && Number.isFinite(numDef);
    const min = isNumeric ? Math.min(0, numDef) : 0;
    const max = isNumeric ? Math.max(100, numDef * 3) : 100;
    return {
        label: key,
        type: isNumeric ? 'number' : typeof rawConfig === 'boolean' ? 'boolean' : 'text',
        isNumeric,
        min,
        max: max > min ? max : min + 10,
        step: 1,
        default: rawConfig,
    };
};

const RangeSliderInput: React.FC<{
    config: { label: string; min: number; max: number; step: number };
    value: OptimizationParamValue;
    onChange: (newValue: OptimizationParamValue) => void;
    hideStepInput?: boolean;
}> = ({ config, value, onChange, hideStepInput = false }) => {
    const startNum = Number.isFinite(Number(value.start)) ? Number(value.start) : config.min;
    const endNum = Number.isFinite(Number(value.end)) ? Number(value.end) : config.max;
    const stepNum = Number.isFinite(Number(value.step)) && Number(value.step) > 0 ? Number(value.step) : config.step;

    const sliderMin = Math.min(config.min, startNum);
    const sliderMax = Math.max(config.max, endNum, sliderMin + stepNum);

    const rangeRef = useRef<HTMLDivElement>(null);
    const getPercent = useCallback(
        (val: number) => {
            if (sliderMax === sliderMin) return 0;
            return Math.max(0, Math.min(100, Math.round(((val - sliderMin) / (sliderMax - sliderMin)) * 100)));
        },
        [sliderMin, sliderMax]
    );

    useEffect(() => {
        const startPercent = getPercent(startNum);
        const endPercent = getPercent(endNum);
        if (rangeRef.current) {
            rangeRef.current.style.left = `${startPercent}%`;
            rangeRef.current.style.width = `${Math.max(0, endPercent - startPercent)}%`;
        }
    }, [startNum, endNum, getPercent]);

    const handleValueChange = (field: 'start' | 'end' | 'step', val: string | number) => {
        const numVal = Number(val);
        if (!Number.isFinite(numVal)) return;
        if (field === 'step') {
            const safeStep = numVal > 0 ? numVal : Math.max(config.step, 0.01);
            onChange({ ...value, step: safeStep });
            return;
        }
        const nextStart = field === 'start' ? Math.min(numVal, endNum) : startNum;
        const nextEnd = field === 'end' ? Math.max(numVal, startNum) : endNum;
        onChange({ ...value, start: nextStart, end: nextEnd, step: stepNum });
    };

    const handleRangeChange = (field: 'start' | 'end', e: React.ChangeEvent<HTMLInputElement>) => {
        const val = Number(e.target.value);
        if (!Number.isFinite(val)) return;
        if (field === 'start') {
            const newStart = Math.min(val, endNum);
            if (newStart !== startNum) onChange({ ...value, start: newStart, step: stepNum });
        } else {
            const newEnd = Math.max(val, startNum);
            if (newEnd !== endNum) onChange({ ...value, end: newEnd, step: stepNum });
        }
    };

    const inputClasses = 'w-full bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] rounded-md px-2 py-1 text-slate-900 dark:text-white text-xs font-mono focus:ring-1 focus:ring-brand-primary focus:border-brand-primary outline-none';

    return (
        <div className="space-y-2.5 bg-slate-50 dark:bg-[#0F0F0F] p-2.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F]">
            <div className="range-slider-container">
                <input type="range" min={sliderMin} max={sliderMax} step={config.step} value={startNum} onChange={(e) => handleRangeChange('start', e)} className="thumb thumb--left" aria-label="Start value" />
                <input type="range" min={sliderMin} max={sliderMax} step={config.step} value={endNum} onChange={(e) => handleRangeChange('end', e)} className="thumb thumb--right" aria-label="End value" />
                <div className="range-slider-track"></div>
                <div ref={rangeRef} className="range-slider-range"></div>
            </div>
            <div className={`grid gap-2 ${hideStepInput ? 'grid-cols-2' : 'grid-cols-3'}`}>
                <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">Min</label>
                    <input type="number" step={config.step} value={value.start} onChange={(e) => handleValueChange('start', e.target.value)} className={inputClasses} />
                </div>
                {!hideStepInput && (
                    <div>
                        <label className="block text-[10px] text-slate-400 mb-0.5 text-center">Step</label>
                        <input type="number" min={config.step > 0 ? Math.min(config.step, 0.01) : 0.01} step={config.step} value={value.step} onChange={(e) => handleValueChange('step', e.target.value)} className={inputClasses} />
                    </div>
                )}
                <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5 text-right">Max</label>
                    <input type="number" step={config.step} value={value.end} onChange={(e) => handleValueChange('end', e.target.value)} className={inputClasses} />
                </div>
            </div>
        </div>
    );
};

interface StrategyParamsProps {
    mode: 'single' | 'optimization';
    activeParamsConfig: Record<string, any>;
    params: Record<string, any>;
    setParams: React.Dispatch<React.SetStateAction<Record<string, any>>>;
    optimizationParams: OptimizationParams;
    setOptimizationParams: React.Dispatch<React.SetStateAction<OptimizationParams>>;
    optimizationMethod: 'gridSearch' | 'geneticAlgorithm';
    setOptimizationMethod: (m: 'gridSearch' | 'geneticAlgorithm') => void;
    hideOptimizationMethod?: boolean;
    gaParams: { populationSize: number; generations: number };
    setGaParams: React.Dispatch<React.SetStateAction<{ populationSize: number; generations: number }>>;
}

export const StrategyParams: React.FC<StrategyParamsProps> = ({
    mode,
    activeParamsConfig,
    params,
    setParams,
    optimizationParams,
    setOptimizationParams,
    optimizationMethod,
    setOptimizationMethod,
    hideOptimizationMethod = false,
    gaParams,
    setGaParams,
}) => {
    const inputBaseClasses = 'w-full bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-primary focus:border-brand-primary outline-none';

    const normalizedEntries = useMemo(() => {
        if (!activeParamsConfig || typeof activeParamsConfig !== 'object') return [];
        return Object.entries(activeParamsConfig).map(([key, cfg]) => [key, normalizeParamConfig(key, cfg)] as const);
    }, [activeParamsConfig]);

    const gridCombos = useMemo(() => estimateGridCombinations(optimizationParams), [optimizationParams]);

    const handleParamChange = (key: string, value: string, isBool?: boolean) => {
        if (isBool) {
            setParams((prev) => ({ ...prev, [key]: value === 'true' }));
            return;
        }
        const numValue = Number(value);
        setParams((prev) => ({ ...prev, [key]: value === '' || isNaN(numValue) ? value : numValue }));
    };

    const handleOptimizationParamChange = (key: string, newValue: OptimizationParamValue) => {
        setOptimizationParams((prev) => ({ ...prev, [key]: newValue }));
    };

    if (normalizedEntries.length === 0) return null;

    if (mode === 'single') {
        return (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1F1F1F] space-y-2.5">
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Strategy Parameters</h4>
                <div className="grid grid-cols-2 gap-2.5">
                    {normalizedEntries.map(([key, config]) => (
                        <div key={key}>
                            <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1 truncate" title={config.label}>
                                {config.label}
                            </label>
                            {config.type === 'boolean' ? (
                                <select
                                    value={String(Boolean(params[key]))}
                                    onChange={(e) => handleParamChange(key, e.target.value, true)}
                                    className={inputBaseClasses}
                                >
                                    <option value="true">True</option>
                                    <option value="false">False</option>
                                </select>
                            ) : (
                                <input
                                    type={config.isNumeric ? 'number' : 'text'}
                                    value={params[key] ?? ''}
                                    onChange={(e) => handleParamChange(key, e.target.value)}
                                    className={inputBaseClasses}
                                />
                            )}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (mode === 'optimization') {
        const numericEntries = normalizedEntries.filter(([, cfg]) => cfg.isNumeric);
        const showGridCounter = hideOptimizationMethod || optimizationMethod === 'gridSearch';
        const exceedsLimit = showGridCounter && gridCombos > MAX_GRID_COMBINATIONS;

        return (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1F1F1F] space-y-3">
                {!hideOptimizationMethod && (
                    <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Search Algorithm</label>
                        <div className="grid grid-cols-2 bg-slate-100 dark:bg-[#111] rounded-lg p-1 gap-1 border border-slate-200 dark:border-[#1F1F1F]">
                            <button
                                type="button"
                                onClick={() => setOptimizationMethod('gridSearch')}
                                className={`py-1.5 text-[11px] font-semibold rounded-md transition-all ${
                                    optimizationMethod === 'gridSearch'
                                        ? 'bg-white dark:bg-[#222] shadow-sm text-brand-primary'
                                        : 'text-slate-500 hover:text-slate-300'
                                }`}
                            >
                                Grid Search
                            </button>
                            <button
                                type="button"
                                onClick={() => setOptimizationMethod('geneticAlgorithm')}
                                className={`py-1.5 text-[11px] font-semibold rounded-md transition-all ${
                                    optimizationMethod === 'geneticAlgorithm'
                                        ? 'bg-white dark:bg-[#222] shadow-sm text-brand-primary'
                                        : 'text-slate-500 hover:text-slate-300'
                                }`}
                            >
                                Genetic Algo
                            </button>
                        </div>
                    </div>
                )}

                {optimizationMethod === 'geneticAlgorithm' && !hideOptimizationMethod && (
                    <div className="grid grid-cols-2 gap-2.5">
                        <div>
                            <label className="block text-[10px] text-slate-500 mb-1">Pop. Size (4–200)</label>
                            <input
                                type="number"
                                min={4}
                                max={200}
                                value={gaParams.populationSize}
                                onChange={(e) => setGaParams((p) => ({ ...p, populationSize: Math.max(4, Math.min(200, parseInt(e.target.value, 10) || 10)) }))}
                                className={inputBaseClasses}
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] text-slate-500 mb-1">Generations (1–50)</label>
                            <input
                                type="number"
                                min={1}
                                max={50}
                                value={gaParams.generations}
                                onChange={(e) => setGaParams((p) => ({ ...p, generations: Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 5)) }))}
                                className={inputBaseClasses}
                            />
                        </div>
                    </div>
                )}

                {showGridCounter && numericEntries.length > 0 && (
                    <div
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[10.5px] font-mono border ${
                            exceedsLimit
                                ? 'bg-rose-500/10 border-rose-500/40 text-rose-400'
                                : 'bg-slate-50 dark:bg-[#111] border-slate-200 dark:border-[#1F1F1F] text-slate-500 dark:text-slate-400'
                        }`}
                    >
                        <span className="flex items-center gap-1.5">
                            {exceedsLimit && <AlertTriangle size={12} className="shrink-0" />}
                            Grid Combinations
                        </span>
                        <span className="font-bold">
                            {gridCombos.toLocaleString()} / {MAX_GRID_COMBINATIONS}
                        </span>
                    </div>
                )}

                <div className="space-y-3">
                    {numericEntries.map(([key, config]) => (
                        <div key={key} className="space-y-1">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                {config.label}
                            </label>
                            {optimizationParams[key] && (
                                <RangeSliderInput
                                    config={config}
                                    value={optimizationParams[key]}
                                    onChange={(v) => handleOptimizationParamChange(key, v)}
                                    hideStepInput={optimizationMethod === 'geneticAlgorithm' && !hideOptimizationMethod}
                                />
                            )}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    return null;
};
