import React, { useCallback, useEffect, useRef } from 'react';
import Button from '@/components/common/Button';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import {
    OptimizableParamConfig,
    OptimizationParamRange,
    RealOptimizationRow,
} from '../types';
import { Play, Square, Check } from 'lucide-react';

const RangeSliderInput: React.FC<{
    config: OptimizableParamConfig;
    value: OptimizationParamRange;
    onChange: (newValue: OptimizationParamRange) => void;
}> = ({ config, value, onChange }) => {
    const min = Number(config.min ?? 0);
    const max = Number(config.max ?? 100);
    const step = Number(config.step ?? 1) || 1;
    const { start, end, step: stepValue } = value;
    const rangeRef = useRef<HTMLDivElement>(null);

    const getPercent = useCallback(
        (val: number) => (max === min ? 0 : Math.round(((val - min) / (max - min)) * 100)),
        [min, max],
    );

    useEffect(() => {
        const startPercent = Math.max(0, Math.min(100, getPercent(start)));
        const endPercent = Math.max(startPercent, Math.min(100, getPercent(end)));
        if (rangeRef.current) {
            rangeRef.current.style.left = `${startPercent}%`;
            rangeRef.current.style.width = `${endPercent - startPercent}%`;
        }
    }, [start, end, getPercent]);

    const handleValueChange = (field: 'start' | 'end' | 'step', raw: string) => {
        const parsed = Number(raw);
        if (Number.isNaN(parsed)) return;
        onChange({ ...value, [field]: parsed });
    };

    const handleRangeChange = (field: 'start' | 'end', e: React.ChangeEvent<HTMLInputElement>) => {
        const val = Number(e.target.value);
        if (field === 'start') {
            const newStart = Math.min(val, end - stepValue);
            if (newStart !== start) onChange({ ...value, start: newStart });
        } else {
            const newEnd = Math.max(val, start + stepValue);
            if (newEnd !== end) onChange({ ...value, end: newEnd });
        }
    };

    const inputClasses =
        'w-full bg-gray-100 dark:bg-[#0A0A0A]/60 border border-gray-200 dark:border-white/10 rounded-lg p-1.5 text-center text-xs font-mono text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-primary';

    return (
        <div className="bg-white dark:bg-white/5 p-4 rounded-xl border border-gray-200 dark:border-white/10">
            <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase">
                    {config.label}
                </span>
                <span className="text-xs font-mono text-brand-primary">
                    Bounds: {min} – {max}
                </span>
            </div>
            <div className="range-slider-container mb-5">
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={start}
                    onChange={(e) => handleRangeChange('start', e)}
                    className="thumb thumb--left"
                    aria-label={`${config.label} Start`}
                />
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={end}
                    onChange={(e) => handleRangeChange('end', e)}
                    className="thumb thumb--right"
                    aria-label={`${config.label} End`}
                />
                <div className="range-slider-track" />
                <div
                    ref={rangeRef}
                    className="range-slider-range bg-gradient-to-r from-brand-primary to-purple-500"
                />
            </div>
            <div className="grid grid-cols-3 gap-2">
                <div>
                    <label className="block text-[10px] text-gray-400 text-center mb-1">Start</label>
                    <input
                        type="number"
                        min={min}
                        max={max}
                        step={step}
                        value={start}
                        onChange={(e) => handleValueChange('start', e.target.value)}
                        className={inputClasses}
                    />
                </div>
                <div>
                    <label className="block text-[10px] text-gray-400 text-center mb-1">Step</label>
                    <input
                        type="number"
                        min={step > 0 ? step : 0.1}
                        step={step}
                        value={stepValue}
                        onChange={(e) => handleValueChange('step', e.target.value)}
                        className={inputClasses}
                    />
                </div>
                <div>
                    <label className="block text-[10px] text-gray-400 text-center mb-1">End</label>
                    <input
                        type="number"
                        min={min}
                        max={max}
                        step={step}
                        value={end}
                        onChange={(e) => handleValueChange('end', e.target.value)}
                        className={inputClasses}
                    />
                </div>
            </div>
        </div>
    );
};

interface ParameterLabViewProps {
    optimizableParams: Record<string, OptimizableParamConfig>;
    optimizationRanges: Record<string, OptimizationParamRange>;
    setOptimizationRanges: React.Dispatch<
        React.SetStateAction<Record<string, OptimizationParamRange>>
    >;
    optMethod: 'grid' | 'genetic';
    setOptMethod: (m: 'grid' | 'genetic') => void;
    optTarget: 'profit' | 'sharpe' | 'win_rate' | 'drawdown';
    setOptTarget: (t: 'profit' | 'sharpe' | 'win_rate' | 'drawdown') => void;
    minTrades: number;
    setMinTrades: (n: number) => void;
    populationSize: number;
    setPopulationSize: (n: number) => void;
    generations: number;
    setGenerations: (n: number) => void;
    isRunning: boolean;
    taskProgress: number;
    taskStatusText: string;
    optimizationResults: RealOptimizationRow[];
    onRunOptimization: () => void;
    onStopTask: () => void;
    onApplyParams: (params: Record<string, number>) => void;
}

export const ParameterLabView: React.FC<ParameterLabViewProps> = ({
    optimizableParams,
    optimizationRanges,
    setOptimizationRanges,
    optMethod,
    setOptMethod,
    optTarget,
    setOptTarget,
    minTrades,
    setMinTrades,
    populationSize,
    setPopulationSize,
    generations,
    setGenerations,
    isRunning,
    taskProgress,
    taskStatusText,
    optimizationResults,
    onRunOptimization,
    onStopTask,
    onApplyParams,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    const numericEntries = Object.entries(optimizableParams).filter(
        ([, cfg]) => cfg.type === 'number',
    );

    const estimatedCombinations = numericEntries.reduce((acc, [key]) => {
        const r = optimizationRanges[key];
        if (!r || r.step <= 0 || r.end < r.start) return acc;
        return acc * (Math.floor((r.end - r.start) / r.step) + 1);
    }, 1);

    return (
        <div className={`${isPhoneMobileUI ? 'p-3 space-y-4' : 'h-full p-5 overflow-y-auto space-y-6'} animate-fade-in-slide-up`}>
            {/* Parameter Sliders */}
            <div className={`grid grid-cols-1 md:grid-cols-2 ${isPhoneMobileUI ? 'gap-3' : 'gap-4'}`}>
                {numericEntries.map(([key, cfg]) => {
                    const rangeVal = optimizationRanges[key];
                    if (!rangeVal) return null;
                    return (
                        <RangeSliderInput
                            key={key}
                            config={cfg}
                            value={rangeVal}
                            onChange={(val) =>
                                setOptimizationRanges((prev) => ({ ...prev, [key]: val }))
                            }
                        />
                    );
                })}
            </div>

            {/* Real Optimization Engine Controls */}
            <div className="p-4 bg-gray-50 dark:bg-white/5 rounded-xl border border-gray-200 dark:border-white/10 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div>
                        <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                            Search Method
                        </label>
                        <select
                            value={optMethod}
                            onChange={(e) => setOptMethod(e.target.value as 'grid' | 'genetic')}
                            className="w-full bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg p-2 text-slate-900 dark:text-white"
                        >
                            <option value="grid">Grid Search ({estimatedCombinations} runs)</option>
                            <option value="genetic">Genetic Algorithm</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                            Objective Target
                        </label>
                        <select
                            value={optTarget}
                            onChange={(e) => setOptTarget(e.target.value as any)}
                            className="w-full bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg p-2 text-slate-900 dark:text-white"
                        >
                            <option value="sharpe">Max Sharpe Ratio</option>
                            <option value="profit">Max Net Profit %</option>
                            <option value="win_rate">Max Win Rate %</option>
                            <option value="drawdown">Min Drawdown %</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                            Min Trades Filter
                        </label>
                        <input
                            type="number"
                            min={1}
                            value={minTrades}
                            onChange={(e) => setMinTrades(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg p-2 font-mono text-slate-900 dark:text-white"
                        />
                    </div>

                    {optMethod === 'genetic' && (
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                                    Pop
                                </label>
                                <input
                                    type="number"
                                    min={6}
                                    max={100}
                                    value={populationSize}
                                    onChange={(e) =>
                                        setPopulationSize(Math.max(6, Number(e.target.value) || 12))
                                    }
                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg p-2 font-mono text-slate-900 dark:text-white"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                                    Gens
                                </label>
                                <input
                                    type="number"
                                    min={2}
                                    max={50}
                                    value={generations}
                                    onChange={(e) =>
                                        setGenerations(Math.max(2, Number(e.target.value) || 5))
                                    }
                                    className="w-full bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg p-2 font-mono text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {isRunning ? (
                        <Button
                            variant="secondary"
                            onClick={onStopTask}
                            className={`${isPhoneMobileUI ? 'w-full justify-center' : ''} bg-rose-500/10 text-rose-500 border-rose-500/30 inline-flex items-center gap-2`}
                        >
                            <Square className="w-4 h-4" />
                            <span>Cancel Optimization ({taskProgress}%)</span>
                        </Button>
                    ) : (
                        <Button
                            onClick={onRunOptimization}
                            disabled={numericEntries.length === 0}
                            className={`${isPhoneMobileUI ? 'w-full justify-center' : ''} inline-flex items-center gap-2 shadow-lg`}
                        >
                            <Play className="w-4 h-4" />
                            <span>
                                Run Real {optMethod === 'genetic' ? 'Genetic' : 'Grid'} Optimization
                            </span>
                        </Button>
                    )}

                    {taskStatusText && (
                        <span className="text-xs font-mono text-gray-500">{taskStatusText}</span>
                    )}
                </div>
            </div>

            {/* Real Optimization Results Leaderboard */}
            {optimizationResults.length > 0 && (
                <div className="bg-white dark:bg-[#000000]/30 rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-200 dark:border-white/10 flex justify-between items-center">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                            Ranked Parameter Combinations ({optimizationResults.length})
                        </h3>
                    </div>
                    <div className="overflow-x-auto max-h-72">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 dark:bg-white/5 text-gray-500 uppercase text-[10px]">
                                <tr>
                                    <th className="px-4 py-2">#</th>
                                    <th className="px-4 py-2">Parameters</th>
                                    <th className="px-4 py-2">Return %</th>
                                    <th className="px-4 py-2">Sharpe</th>
                                    <th className="px-4 py-2">Max DD</th>
                                    <th className="px-4 py-2">Win Rate</th>
                                    <th className="px-4 py-2">Trades</th>
                                    <th className="px-4 py-2 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-white/5 font-mono">
                                {optimizationResults.slice(0, 30).map((row, idx) => (
                                    <tr key={idx} className="hover:bg-gray-50 dark:hover:bg-white/5">
                                        <td className="px-4 py-2 text-gray-400">{idx + 1}</td>
                                        <td className="px-4 py-2 text-[11px] text-slate-700 dark:text-gray-200">
                                            {Object.entries(row.params || {})
                                                .map(([k, v]) => `${k}=${v}`)
                                                .join(', ')}
                                        </td>
                                        <td
                                            className={`px-4 py-2 font-bold ${
                                                row.profitPercent >= 0
                                                    ? 'text-emerald-500'
                                                    : 'text-rose-500'
                                            }`}
                                        >
                                            {row.profitPercent >= 0 ? '+' : ''}
                                            {Number(row.profitPercent).toFixed(2)}%
                                        </td>
                                        <td className="px-4 py-2">{Number(row.sharpeRatio).toFixed(2)}</td>
                                        <td className="px-4 py-2 text-rose-400">
                                            {Number(row.maxDrawdown).toFixed(2)}%
                                        </td>
                                        <td className="px-4 py-2">{Number(row.winRate).toFixed(1)}%</td>
                                        <td className="px-4 py-2">{row.total_trades}</td>
                                        <td className="px-4 py-2 text-right">
                                            <button
                                                type="button"
                                                onClick={() => onApplyParams(row.params)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand-primary/15 text-brand-primary hover:bg-brand-primary hover:text-white transition-colors font-sans font-semibold text-[11px] whitespace-nowrap"
                                            >
                                                <Check className="w-3 h-3" />
                                                Apply & Run
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};
