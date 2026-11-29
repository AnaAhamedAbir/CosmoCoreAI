import React from 'react';
import Button from '@/components/common/Button';
import { ASTValidationResult, FoundryBacktestConfig } from '../types';
import {
    CheckCircle2,
    AlertTriangle,
    XCircle,
    Save,
    Play,
    Square,
    Copy,
    Download,
    Trash2,
} from 'lucide-react';

interface ForgeHeaderProps {
    activeTab: 'code' | 'results' | 'optimize';
    setActiveTab: (tab: 'code' | 'results' | 'optimize') => void;
    strategyName: string;
    setStrategyName: (name: string) => void;
    hasCode: boolean;
    hasResults: boolean;
    hasOptimizableParams: boolean;
    validation: ASTValidationResult | null;
    isValidating: boolean;
    isSaving: boolean;
    isRunningTask: boolean;
    taskProgress: number;
    taskStatusText: string;
    config: FoundryBacktestConfig;
    setConfig: React.Dispatch<React.SetStateAction<FoundryBacktestConfig>>;
    exchanges: string[];
    markets: string[];
    onSave: () => void;
    onClear: () => void;
    onCopyCode: () => void;
    onDownloadCode: () => void;
    onRunBacktest: () => void;
    onStopTask: () => void;
}

const TIMEFRAMES = ['5m', '15m', '30m', '1h', '4h', '1d'];

export const ForgeHeader: React.FC<ForgeHeaderProps> = ({
    activeTab,
    setActiveTab,
    strategyName,
    setStrategyName,
    hasCode,
    hasResults,
    hasOptimizableParams,
    validation,
    isValidating,
    isSaving,
    isRunningTask,
    taskProgress,
    taskStatusText,
    config,
    setConfig,
    exchanges,
    markets,
    onSave,
    onClear,
    onCopyCode,
    onDownloadCode,
    onRunBacktest,
    onStopTask,
}) => {
    const canRun = hasCode && !isRunningTask && (!validation || validation.valid);

    return (
        <div className="border-b border-brand-border-light dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#000000]/30">
            {/* Top Row: Tabs + Strategy Name + Validation + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center space-x-5 overflow-x-auto no-scrollbar">
                    {(['code', 'results', 'optimize'] as const).map((tab) => {
                        const disabled =
                            (tab === 'results' && !hasResults) ||
                            (tab === 'optimize' && !hasOptimizableParams);
                        return (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveTab(tab)}
                                disabled={disabled}
                                className={`relative py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                                    activeTab === tab
                                        ? 'text-brand-primary'
                                        : 'text-gray-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                } disabled:opacity-30 disabled:cursor-not-allowed`}
                            >
                                {tab === 'code' && 'Python Code'}
                                {tab === 'results' && 'Backtest Results'}
                                {tab === 'optimize' && 'Parameter Lab'}
                                {activeTab === tab && (
                                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-brand-primary rounded-t-full" />
                                )}
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <input
                        type="text"
                        value={strategyName}
                        onChange={(e) => setStrategyName(e.target.value)}
                        placeholder="StrategyName"
                        className="w-40 bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-white focus:ring-1 focus:ring-brand-primary"
                    />

                    {/* AST Validation Pill */}
                    {hasCode && (
                        <span
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border ${
                                isValidating
                                    ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                    : validation?.valid
                                      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                                      : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                            }`}
                            title={
                                validation?.errors?.join('\n') ||
                                validation?.warnings?.join('\n') ||
                                'AST Verified'
                            }
                        >
                            {isValidating ? (
                                <>Checking AST...</>
                            ) : validation?.valid ? (
                                <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    AST Valid
                                    {validation.warnings.length > 0 && (
                                        <AlertTriangle className="w-3 h-3 text-amber-400 ml-0.5" />
                                    )}
                                </>
                            ) : (
                                <>
                                    <XCircle className="w-3.5 h-3.5" />
                                    {validation?.errors?.length || 1} AST Error(s)
                                </>
                            )}
                        </span>
                    )}

                    <Button
                        variant="secondary"
                        className="text-xs h-8 px-2.5 inline-flex items-center gap-1"
                        onClick={onCopyCode}
                        disabled={!hasCode}
                        title="Copy Python Code"
                    >
                        <Copy className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                        variant="secondary"
                        className="text-xs h-8 px-2.5 inline-flex items-center gap-1"
                        onClick={onDownloadCode}
                        disabled={!hasCode}
                        title="Download .py"
                    >
                        <Download className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                        variant="secondary"
                        className="text-xs h-8 px-2.5 inline-flex items-center gap-1"
                        onClick={onSave}
                        disabled={!canRun || isSaving}
                    >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSaving ? 'Saving...' : 'Save'}</span>
                    </Button>
                    <Button
                        variant="secondary"
                        className="text-xs h-8 px-2.5 inline-flex items-center gap-1"
                        onClick={onClear}
                        disabled={!hasCode || isRunningTask}
                        title="Clear Code"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </Button>

                    {isRunningTask ? (
                        <Button
                            variant="secondary"
                            className="text-xs h-8 px-3 bg-rose-500/10 text-rose-500 border-rose-500/30 inline-flex items-center gap-1.5"
                            onClick={onStopTask}
                        >
                            <Square className="w-3.5 h-3.5" />
                            <span>Stop ({taskProgress}%)</span>
                        </Button>
                    ) : (
                        <Button
                            variant="primary"
                            className="text-xs h-8 px-3 inline-flex items-center gap-1.5"
                            onClick={onRunBacktest}
                            disabled={!canRun}
                        >
                            <Play className="w-3.5 h-3.5" />
                            <span>Run Backtest</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Compact Live Market & Risk Config Strip */}
            <div className="px-5 py-2.5 border-t border-brand-border-light dark:border-[#1A1A1A] flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">Exchange</span>
                    <select
                        value={config.exchange}
                        onChange={(e) => setConfig((p) => ({ ...p, exchange: e.target.value }))}
                        className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs text-slate-900 dark:text-white"
                    >
                        {(exchanges.length > 0 ? exchanges : ['binance']).map((ex) => (
                            <option key={ex} value={ex}>
                                {ex}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">Pair</span>
                    <select
                        value={config.symbol}
                        onChange={(e) => setConfig((p) => ({ ...p, symbol: e.target.value }))}
                        className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white max-w-[130px]"
                    >
                        {(markets.length > 0 ? markets : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT']).map((m) => (
                            <option key={m} value={m}>
                                {m}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">TF</span>
                    <select
                        value={config.timeframe}
                        onChange={(e) => setConfig((p) => ({ ...p, timeframe: e.target.value }))}
                        className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    >
                        {TIMEFRAMES.map((tf) => (
                            <option key={tf} value={tf}>
                                {tf}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">From</span>
                    <input
                        type="date"
                        value={config.startDate}
                        onChange={(e) => setConfig((p) => ({ ...p, startDate: e.target.value }))}
                        className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">To</span>
                    <input
                        type="date"
                        value={config.endDate}
                        onChange={(e) => setConfig((p) => ({ ...p, endDate: e.target.value }))}
                        className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">Cash $</span>
                    <input
                        type="number"
                        min={100}
                        step={500}
                        value={config.initialCash}
                        onChange={(e) =>
                            setConfig((p) => ({ ...p, initialCash: Math.max(100, Number(e.target.value) || 1000) }))
                        }
                        className="w-20 bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">SL%</span>
                    <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={config.stopLoss}
                        onChange={(e) =>
                            setConfig((p) => ({ ...p, stopLoss: Math.max(0, Number(e.target.value) || 0) }))
                        }
                        className="w-14 bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold text-gray-400">TP%</span>
                    <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={config.takeProfit}
                        onChange={(e) =>
                            setConfig((p) => ({ ...p, takeProfit: Math.max(0, Number(e.target.value) || 0) }))
                        }
                        className="w-14 bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-md px-2 py-1 text-xs font-mono text-slate-900 dark:text-white"
                    />
                </div>
            </div>

            {/* Live Progress Bar when Celery task runs */}
            {isRunningTask && (
                <div className="px-5 py-2 border-t border-brand-border-light dark:border-[#1A1A1A] bg-brand-primary/5">
                    <div className="flex justify-between text-[11px] text-brand-primary font-mono mb-1">
                        <span>{taskStatusText || 'Executing on worker...'}</span>
                        <span>{taskProgress}%</span>
                    </div>
                    <div className="w-full bg-gray-200 dark:bg-white/10 rounded-full h-1.5 overflow-hidden">
                        <div
                            className="bg-gradient-to-r from-brand-primary to-purple-500 h-1.5 rounded-full transition-all duration-300"
                            style={{ width: `${Math.max(4, taskProgress)}%` }}
                        />
                    </div>
                </div>
            )}

            {/* AST Errors / Warnings Banner */}
            {hasCode && validation && (!validation.valid || validation.warnings.length > 0) && activeTab === 'code' && (
                <div
                    className={`px-5 py-2 border-t text-xs space-y-1 ${
                        !validation.valid
                            ? 'bg-rose-500/10 border-rose-500/20 text-rose-400'
                            : 'bg-amber-500/10 border-amber-500/20 text-amber-400'
                    }`}
                >
                    {validation.errors.map((err, idx) => (
                        <div key={`err-${idx}`} className="font-mono">
                            • {err}
                        </div>
                    ))}
                    {validation.warnings.map((warn, idx) => (
                        <div key={`warn-${idx}`} className="font-mono text-amber-400">
                            ⚠ {warn}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
