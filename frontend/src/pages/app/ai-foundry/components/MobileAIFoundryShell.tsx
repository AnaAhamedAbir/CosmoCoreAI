import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertTriangle,
    BarChart3,
    CheckCircle2,
    Code2,
    Copy,
    Download,
    FileText,
    FolderOpen,
    Play,
    Save,
    Sliders,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
    Upload,
    X,
    XCircle,
} from 'lucide-react';
import Button from '@/components/common/Button';
import CodeEditor from '@/components/common/CodeEditor';
import { AIFoundryIcon } from '@/constants';
import { BacktestResultsView } from './BacktestResultsView';
import { ParameterLabView } from './ParameterLabView';
import type {
    AIProviderInfo,
    ASTValidationResult,
    FoundryBacktestConfig,
    FoundryQuotaSummary,
    KnowledgeContextFile,
    OptimizableParamConfig,
    OptimizationParamRange,
    RealBacktestResult,
    RealOptimizationRow,
    SavedFoundryStrategy,
} from '../types';

export type MobileFoundryTab = 'forge' | 'code' | 'results' | 'lab';

const TIMEFRAMES = ['5m', '15m', '30m', '1h', '4h', '1d'] as const;

const PROMPT_TEMPLATES = [
    {
        label: 'SMA Crossover',
        text: 'Create an EMA/SMA crossover strategy: buy when 10-period EMA crosses above 30-period EMA with RSI(14) < 68, and exit when 10-period EMA crosses below 30-period EMA.',
    },
    {
        label: 'RSI Mean Reversion',
        text: 'Build an RSI(14) mean reversion strategy: buy when RSI drops below 30 and price is near or below the lower Bollinger Band(20, 2.0), close when RSI rises above 65.',
    },
    {
        label: 'Bollinger Breakout',
        text: 'Create a volatility breakout strategy: enter long when close breaks above Upper Bollinger Band(20, 2.0) with ATR(14) filter, close when price crosses below middle SMA(20).',
    },
    {
        label: 'MACD Trend',
        text: 'Build a MACD(12, 26, 9) trend-following strategy: go long when MACD line crosses above Signal line and price is above 50-period SMA; close on bearish MACD crossover.',
    },
] as const;

export interface MobileAIFoundryShellProps {
    prompt: string;
    setPrompt: (value: string) => void;
    strategyName: string;
    setStrategyName: (name: string) => void;
    generatedCode: string;
    setGeneratedCode: (code: string) => void;
    isGenerating: boolean;
    providers: AIProviderInfo[];
    selectedProvider: string;
    setSelectedProvider: (value: string) => void;
    quota: FoundryQuotaSummary | null;
    validation: ASTValidationResult | null;
    isValidating: boolean;
    optimizableParams: Record<string, OptimizableParamConfig>;
    optimizationRanges: Record<string, OptimizationParamRange>;
    setOptimizationRanges: React.Dispatch<
        React.SetStateAction<Record<string, OptimizationParamRange>>
    >;
    savedStrategies: SavedFoundryStrategy[];
    isSaving: boolean;
    knowledgeFiles: KnowledgeContextFile[];
    selectedKnowledgeFiles: string[];
    onToggleKnowledgeFile: (filename: string) => void;
    onUploadKnowledgeFile: (file: File) => void;
    onDeleteKnowledgeFile: (filename: string) => void;
    isUploadingKnowledge: boolean;
    exchanges: string[];
    markets: string[];
    config: FoundryBacktestConfig;
    setConfig: React.Dispatch<React.SetStateAction<FoundryBacktestConfig>>;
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
    activeTab: 'code' | 'results' | 'optimize';
    setActiveTab: (tab: 'code' | 'results' | 'optimize') => void;
    isRunningTask: boolean;
    activeTaskMode: 'backtest' | 'optimize' | null;
    taskProgress: number;
    taskStatusText: string;
    backtestResults: RealBacktestResult | null;
    optimizationResults: RealOptimizationRow[];
    appliedOptParams: Record<string, number> | null;
    onGenerate: () => void;
    onLoadStrategy: (name: string) => void;
    onDeleteStrategy: (name: string) => void;
    onSave: () => void;
    onClear: () => void;
    onCopyCode: () => void;
    onDownloadCode: () => void;
    onRunBacktest: () => void;
    onRunOptimization: () => void;
    onStopTask: () => void;
    onApplyParams: (params: Record<string, number>) => void;
}

export const MobileAIFoundryShell: React.FC<MobileAIFoundryShellProps> = ({
    prompt,
    setPrompt,
    strategyName,
    setStrategyName,
    generatedCode,
    setGeneratedCode,
    isGenerating,
    providers,
    selectedProvider,
    setSelectedProvider,
    quota,
    validation,
    isValidating,
    optimizableParams,
    optimizationRanges,
    setOptimizationRanges,
    savedStrategies,
    isSaving,
    knowledgeFiles,
    selectedKnowledgeFiles,
    onToggleKnowledgeFile,
    onUploadKnowledgeFile,
    onDeleteKnowledgeFile,
    isUploadingKnowledge,
    exchanges,
    markets,
    config,
    setConfig,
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
    activeTab,
    setActiveTab,
    isRunningTask,
    activeTaskMode,
    taskProgress,
    taskStatusText,
    backtestResults,
    optimizationResults,
    appliedOptParams,
    onGenerate,
    onLoadStrategy,
    onDeleteStrategy,
    onSave,
    onClear,
    onCopyCode,
    onDownloadCode,
    onRunBacktest,
    onRunOptimization,
    onStopTask,
    onApplyParams,
}) => {
    const [mobileTab, setMobileTab] = useState<MobileFoundryTab>('forge');
    const [isConfigSheetOpen, setIsConfigSheetOpen] = useState(false);
    const [isLibrarySheetOpen, setIsLibrarySheetOpen] = useState(false);

    const prevGeneratingRef = useRef(isGenerating);
    const prevResultsRef = useRef<RealBacktestResult | null>(backtestResults);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    const hasCode = Boolean(generatedCode);
    const hasResults = Boolean(backtestResults);
    const numericParamCount = Object.values(optimizableParams).filter(
        (p) => p.type === 'number',
    ).length;
    const hasOptimizableParams = numericParamCount > 0;
    const canRun = hasCode && !isRunningTask && (!validation || validation.valid);

    const aiUsed = quota?.usage?.ai_calls_today ?? 0;
    const aiLimit = quota?.limits?.max_ai_calls_per_day;
    const availableCount = providers.filter((p) => p.available).length;

    // Auto-jump to Code tab as soon as AI generation completes with code
    useEffect(() => {
        if (prevGeneratingRef.current && !isGenerating && hasCode) {
            setMobileTab('code');
            setActiveTab('code');
        }
        prevGeneratingRef.current = isGenerating;
    }, [isGenerating, hasCode, setActiveTab]);

    // Auto-jump to Results tab whenever a fresh backtest result arrives
    useEffect(() => {
        if (backtestResults && backtestResults !== prevResultsRef.current) {
            setMobileTab('results');
        }
        prevResultsRef.current = backtestResults;
    }, [backtestResults]);

    // Reset scroll position on tab switch
    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
        }
    }, [mobileTab]);

    const handleSelectMobileTab = (tab: MobileFoundryTab) => {
        setMobileTab(tab);
        if (tab === 'code') setActiveTab('code');
        else if (tab === 'results' && hasResults) setActiveTab('results');
        else if (tab === 'lab' && hasOptimizableParams) setActiveTab('optimize');
    };

    const handleLoadFromLibrary = (name: string) => {
        onLoadStrategy(name);
        setIsLibrarySheetOpen(false);
        setMobileTab('code');
        setActiveTab('code');
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* ── SLIM 2-ROW STICKY PHONE FOUNDRY HEADER ── */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-b border-slate-200 dark:border-white/10">
                <div className="h-[2px] w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-cyan-400" />

                {/* Row 1: Brand + Strategy Status + Library + Config + Run/Stop */}
                <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/25 border border-indigo-500/35 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0">
                            <AIFoundryIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 leading-tight">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[12.5px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    {strategyName ? `${strategyName}.py` : 'AI Foundry'}
                                </span>
                                {hasCode && (
                                    <button
                                        type="button"
                                        onClick={() => handleSelectMobileTab('code')}
                                        className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[8.5px] font-mono font-black border active:scale-95 ${
                                            isValidating
                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                                                : validation?.valid
                                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                                                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
                                        }`}
                                        title="View Python code and AST validation details"
                                    >
                                        {isValidating ? (
                                            'AST...'
                                        ) : validation?.valid ? (
                                            <>
                                                <CheckCircle2 className="w-2.5 h-2.5" />
                                                AST
                                            </>
                                        ) : (
                                            <>
                                                <XCircle className="w-2.5 h-2.5" />
                                                ERR
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                            <span className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {isGenerating
                                    ? 'Synthesizing & AST Validating...'
                                    : hasCode
                                      ? 'Live Python Strategy Ready'
                                      : 'Describe rules to forge code'}
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {/* Library & Context Files Button */}
                        <button
                            type="button"
                            onClick={() => setIsLibrarySheetOpen(true)}
                            className="relative p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95"
                            aria-label="Open Saved Strategies and Reference Context"
                        >
                            <FolderOpen className="w-3.5 h-3.5" />
                            {(savedStrategies.length > 0 || selectedKnowledgeFiles.length > 0) && (
                                <span className="absolute -top-1 -right-1 px-1 min-w-[14px] text-center rounded-full bg-indigo-500 text-white text-[8px] font-mono font-black leading-tight">
                                    {savedStrategies.length + selectedKnowledgeFiles.length}
                                </span>
                            )}
                        </button>

                        {/* Market & Risk Config Button */}
                        <button
                            type="button"
                            onClick={() => setIsConfigSheetOpen(true)}
                            className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95"
                            aria-label="Open Backtest Market and Risk Settings"
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                        </button>

                        {/* Primary Run Backtest / Stop Task CTA */}
                        {isRunningTask ? (
                            <button
                                type="button"
                                onClick={onStopTask}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-300 text-[10px] font-mono font-black flex items-center gap-1 active:scale-95"
                            >
                                <Square className="w-3 h-3 fill-current" />
                                <span>{taskProgress}%</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onRunBacktest}
                                disabled={!canRun}
                                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-[10px] font-mono font-black uppercase tracking-wide flex items-center gap-1 shadow-sm active:scale-95 disabled:opacity-40"
                            >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Run</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Row 2: Active Market/Risk Config Strip + AI Quota Pill */}
                <div className="px-2.5 pb-2 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                        type="button"
                        onClick={() => setIsConfigSheetOpen(true)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[9.5px] font-mono font-bold text-slate-700 dark:text-slate-200"
                    >
                        <span className="uppercase text-indigo-600 dark:text-indigo-400">
                            {config.exchange}
                        </span>
                        <span className="text-slate-400">•</span>
                        <span>{config.symbol}</span>
                        <span className="text-slate-400">•</span>
                        <span className="text-cyan-600 dark:text-cyan-400">{config.timeframe}</span>
                        <span className="text-slate-400">•</span>
                        <span>${config.initialCash.toLocaleString()}</span>
                        {(config.stopLoss > 0 || config.takeProfit > 0) && (
                            <>
                                <span className="text-slate-400">•</span>
                                <span className="text-slate-500 dark:text-slate-400">
                                    SL {config.stopLoss}% / TP {config.takeProfit}%
                                </span>
                            </>
                        )}
                    </button>

                    {quota && (
                        <span className="shrink-0 px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-600 dark:text-indigo-300 text-[9px] font-mono font-black">
                            {quota.is_unlimited || aiLimit === null
                                ? `${quota.display_name}: ∞ AI`
                                : `AI ${aiUsed}/${aiLimit}`}
                        </span>
                    )}
                </div>

                {/* Live Celery Worker Progress Strip */}
                {isRunningTask && (
                    <div className="px-2.5 py-1.5 border-t border-slate-200 dark:border-white/10 bg-indigo-500/5">
                        <div className="flex justify-between text-[9.5px] font-mono font-bold text-indigo-600 dark:text-indigo-300 mb-1">
                            <span className="truncate pr-2">
                                {taskStatusText || 'Executing on live Celery worker...'}
                            </span>
                            <span className="shrink-0">{taskProgress}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300"
                                style={{ width: `${Math.max(4, taskProgress)}%` }}
                            />
                        </div>
                    </div>
                )}
            </header>

            {/* ── MAIN TAB BODY ── */}
            {mobileTab === 'code' ? (
                /* CODE TAB: Dedicated full-height IDE layout so CodeEditor scrolls natively */
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    {/* Compact Code Actions Toolbar */}
                    <div className="shrink-0 px-2.5 py-2 bg-white dark:bg-[#070b14] border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-1.5">
                        <input
                            type="text"
                            value={strategyName}
                            onChange={(e) => setStrategyName(e.target.value)}
                            placeholder="StrategyName"
                            className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:ring-1 focus:ring-indigo-500 outline-none"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onClick={onCopyCode}
                                disabled={!hasCode}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 disabled:opacity-35"
                                title="Copy Python Code"
                            >
                                <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={onDownloadCode}
                                disabled={!hasCode}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 disabled:opacity-35"
                                title="Download .py"
                            >
                                <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={onSave}
                                disabled={!canRun || isSaving}
                                className="px-2 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-mono font-black inline-flex items-center gap-1 disabled:opacity-35"
                            >
                                <Save className="w-3 h-3" />
                                <span>{isSaving ? '...' : 'Save'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={onClear}
                                disabled={!hasCode || isRunningTask}
                                className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-500 disabled:opacity-35"
                                title="Clear Code"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* AST Validation Errors / Warnings Banner */}
                    {hasCode &&
                        validation &&
                        (!validation.valid || validation.warnings.length > 0) && (
                            <div
                                className={`shrink-0 max-h-24 overflow-y-auto px-3 py-2 border-b text-[11px] font-mono space-y-1 ${
                                    !validation.valid
                                        ? 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300'
                                        : 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-300'
                                }`}
                            >
                                {validation.errors.map((err, idx) => (
                                    <div key={`err-${idx}`} className="flex items-start gap-1.5">
                                        <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span>{err}</span>
                                    </div>
                                ))}
                                {validation.warnings.map((warn, idx) => (
                                    <div
                                        key={`warn-${idx}`}
                                        className="flex items-start gap-1.5 text-amber-600 dark:text-amber-300"
                                    >
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span>{warn}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                    {/* Editor Area */}
                    <div className="flex-1 min-h-0 relative bg-slate-50 dark:bg-[#050811] p-2">
                        {hasCode ? (
                            <div className="h-full w-full rounded-xl overflow-hidden border border-slate-200 dark:border-white/10">
                                <CodeEditor value={generatedCode} onChange={setGeneratedCode} />
                            </div>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-3">
                                <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-500">
                                    <Code2 className="w-7 h-7" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        No Python Strategy Loaded
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        Generate live AST-validated strategy code in the Forge tab or load one from your library.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => handleSelectMobileTab('forge')}
                                        className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-mono font-black flex items-center gap-1.5"
                                    >
                                        <Sparkles className="w-3.5 h-3.5" />
                                        <span>Open Forge</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsLibrarySheetOpen(true)}
                                        className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 text-xs font-mono font-bold flex items-center gap-1.5"
                                    >
                                        <FolderOpen className="w-3.5 h-3.5" />
                                        <span>Saved ({savedStrategies.length})</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <main
                    ref={scrollContainerRef}
                    className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4"
                >
                    {/* ════════════════════════════════════════════════════════════════
                        TAB 1: FORGE (AI Strategy Composer, Provider, Saved & Context)
                       ════════════════════════════════════════════════════════════════ */}
                    {mobileTab === 'forge' && (
                        <div className="space-y-3">
                            {/* Strategy Composer Card */}
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span
                                            className={`w-2 h-2 rounded-full ${
                                                isGenerating
                                                    ? 'bg-amber-400 animate-pulse'
                                                    : hasCode
                                                      ? 'bg-emerald-500'
                                                      : 'bg-slate-400'
                                            }`}
                                        />
                                        <h2 className="text-xs font-mono font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                            AI Strategy Composer
                                        </h2>
                                    </div>
                                    {hasCode && (
                                        <button
                                            type="button"
                                            onClick={() => handleSelectMobileTab('code')}
                                            className="px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-[10px] font-mono font-black"
                                        >
                                            View Code →
                                        </button>
                                    )}
                                </div>

                                {/* Inference Provider Selector */}
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Live AI Inference Provider
                                    </label>
                                    <select
                                        value={selectedProvider}
                                        onChange={(e) => setSelectedProvider(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:ring-1 focus:ring-indigo-500 outline-none"
                                    >
                                        <option value="auto">
                                            Auto (Best Healthy Server Provider)
                                        </option>
                                        {providers.map((p) => (
                                            <option
                                                key={p.id}
                                                value={p.id}
                                                disabled={!p.available}
                                            >
                                                {p.label} {p.available ? '' : '(Not Configured)'}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Strategy Rules Prompt */}
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Describe Strategy Rules
                                    </label>
                                    <textarea
                                        rows={5}
                                        value={prompt}
                                        onChange={(e) => setPrompt(e.target.value)}
                                        className="w-full bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 rounded-xl p-3 text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-y text-xs leading-relaxed outline-none"
                                        placeholder="Example: Buy BTC/USDT when RSI(14) crosses below 30 while close is above EMA(200). Close when RSI exceeds 70."
                                    />
                                </div>

                                {/* Quick Prompt Templates */}
                                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                                    {PROMPT_TEMPLATES.map((tpl) => (
                                        <button
                                            key={tpl.label}
                                            type="button"
                                            onClick={() => setPrompt(tpl.text)}
                                            className="shrink-0 px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-bold bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 active:bg-indigo-500/15 active:text-indigo-500"
                                        >
                                            {tpl.label}
                                        </button>
                                    ))}
                                </div>

                                {/* Active Reference Context Chip */}
                                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200/80 dark:border-white/10">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                        <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                                            Context: {selectedKnowledgeFiles.length} /{' '}
                                            {knowledgeFiles.length} files active
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsLibrarySheetOpen(true)}
                                        className="shrink-0 text-[10.5px] font-mono font-black text-indigo-600 dark:text-indigo-400"
                                    >
                                        Manage
                                    </button>
                                </div>

                                {/* Primary Generate CTA */}
                                <Button
                                    onClick={onGenerate}
                                    disabled={isGenerating || availableCount === 0}
                                    className="w-full py-3 text-xs font-mono font-black uppercase tracking-wider shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2"
                                >
                                    <Sparkles className="w-4 h-4" />
                                    <span>
                                        {isGenerating
                                            ? 'Synthesizing & AST Validating...'
                                            : 'Generate Live Code'}
                                    </span>
                                </Button>
                                {providers.length > 0 && availableCount === 0 && (
                                    <p className="text-[11px] text-amber-500 font-mono">
                                        No AI provider API key is configured on the server yet.
                                    </p>
                                )}
                            </div>

                            {/* Quick Saved Strategies Card */}
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10.5px] font-mono font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                        <FolderOpen className="w-3.5 h-3.5 text-indigo-500" />
                                        Saved Strategies ({savedStrategies.length})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setIsLibrarySheetOpen(true)}
                                        className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400"
                                    >
                                        Expand
                                    </button>
                                </div>
                                {savedStrategies.length === 0 ? (
                                    <p className="text-[11px] text-slate-400 italic">
                                        No saved strategies yet. Generate and save one to persist it here.
                                    </p>
                                ) : (
                                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                        {savedStrategies.map((s) => {
                                            const isActive = s.name === strategyName;
                                            return (
                                                <div
                                                    key={s.name}
                                                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-xs ${
                                                        isActive
                                                            ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                                                            : 'bg-slate-50 dark:bg-[#050811] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => handleLoadFromLibrary(s.name)}
                                                        className="flex-1 text-left truncate font-mono font-bold"
                                                    >
                                                        {s.name}.py
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onDeleteStrategy(s.name)}
                                                        className="ml-2 text-slate-400 hover:text-rose-500 p-1"
                                                        aria-label={`Delete ${s.name}`}
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ════════════════════════════════════════════════════════════════
                        TAB 3: RESULTS (Real Backtest Equity Curve, Metrics & Trades)
                       ════════════════════════════════════════════════════════════════ */}
                    {mobileTab === 'results' &&
                        (backtestResults ? (
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm">
                                <BacktestResultsView
                                    results={backtestResults}
                                    appliedOptParams={appliedOptParams}
                                />
                            </div>
                        ) : (
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-3">
                                <div className="w-12 h-12 mx-auto rounded-2xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-500">
                                    <BarChart3 className="w-6 h-6" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        No Backtest Results Yet
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        {hasCode
                                            ? 'Tap Run Backtest to execute your AST-verified strategy on live historical OHLCV data.'
                                            : 'Forge or load a strategy first, then run a real Celery backtest.'}
                                    </p>
                                </div>
                                {hasCode ? (
                                    <button
                                        type="button"
                                        onClick={onRunBacktest}
                                        disabled={!canRun}
                                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-xs font-mono font-black inline-flex items-center gap-1.5 disabled:opacity-40"
                                    >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                        <span>Run Backtest</span>
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => handleSelectMobileTab('forge')}
                                        className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-mono font-black inline-flex items-center gap-1.5"
                                    >
                                        <Sparkles className="w-3.5 h-3.5" />
                                        <span>Go to AI Forge</span>
                                    </button>
                                )}
                            </div>
                        ))}

                    {/* ════════════════════════════════════════════════════════════════
                        TAB 4: PARAMETER LAB (Grid & Genetic Optimizer + Leaderboard)
                       ════════════════════════════════════════════════════════════════ */}
                    {mobileTab === 'lab' &&
                        (hasOptimizableParams ? (
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm">
                                <ParameterLabView
                                    optimizableParams={optimizableParams}
                                    optimizationRanges={optimizationRanges}
                                    setOptimizationRanges={setOptimizationRanges}
                                    optMethod={optMethod}
                                    setOptMethod={setOptMethod}
                                    optTarget={optTarget}
                                    setOptTarget={setOptTarget}
                                    minTrades={minTrades}
                                    setMinTrades={setMinTrades}
                                    populationSize={populationSize}
                                    setPopulationSize={setPopulationSize}
                                    generations={generations}
                                    setGenerations={setGenerations}
                                    isRunning={isRunningTask && activeTaskMode === 'optimize'}
                                    taskProgress={taskProgress}
                                    taskStatusText={taskStatusText}
                                    optimizationResults={optimizationResults}
                                    onRunOptimization={onRunOptimization}
                                    onStopTask={onStopTask}
                                    onApplyParams={onApplyParams}
                                />
                            </div>
                        ) : (
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-3">
                                <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-500/10 border border-purple-500/25 flex items-center justify-center text-purple-500">
                                    <Sliders className="w-6 h-6" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        No Optimizable Parameters Detected
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        Generate or load a Python strategy with numeric `params` so Grid & Genetic optimization sliders appear automatically.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleSelectMobileTab(hasCode ? 'code' : 'forge')}
                                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-mono font-black inline-flex items-center gap-1.5"
                                >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>{hasCode ? 'Inspect Code' : 'Go to AI Forge'}</span>
                                </button>
                            </div>
                        ))}
                </main>
            )}

            {/* ── THUMB-ZONE 4-TAB BOTTOM NAVIGATION DOCK ── */}
            <nav
                aria-label="AI Foundry workspaces"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            {
                                id: 'forge' as const,
                                label: 'Forge',
                                icon: Sparkles,
                                badge: null,
                                dot: isGenerating ? 'bg-amber-400 animate-pulse' : null,
                            },
                            {
                                id: 'code' as const,
                                label: 'Code',
                                icon: Code2,
                                badge: null,
                                dot: hasCode
                                    ? validation?.valid
                                        ? 'bg-emerald-500'
                                        : 'bg-rose-500'
                                    : null,
                            },
                            {
                                id: 'results' as const,
                                label: 'Results',
                                icon: BarChart3,
                                badge:
                                    backtestResults
                                        ? `${Number(backtestResults.profit_percent ?? 0) >= 0 ? '+' : ''}${Number(backtestResults.profit_percent ?? 0).toFixed(0)}%`
                                        : null,
                                dot: null,
                            },
                            {
                                id: 'lab' as const,
                                label: 'Lab',
                                icon: Sliders,
                                badge: hasOptimizableParams ? String(numericParamCount) : null,
                                dot: null,
                            },
                        ] as const
                    ).map((item) => {
                        const Icon = item.icon;
                        const isActive = mobileTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => handleSelectMobileTab(item.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all active:scale-95 ${
                                    isActive
                                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 border border-transparent'
                                }`}
                            >
                                <div className="relative">
                                    <Icon className="w-4 h-4" />
                                    {item.dot && (
                                        <span
                                            className={`absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full ${item.dot}`}
                                        />
                                    )}
                                    {item.badge && (
                                        <span
                                            className={`absolute -top-1.5 -right-4 px-1 min-w-[16px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                                                isActive
                                                    ? 'bg-indigo-500 text-white'
                                                    : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                                            }`}
                                        >
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[9.5px] font-mono font-black uppercase tracking-tight leading-none">
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>

            {/* ── PORTALED FROSTED-GLASS SHEET 1: MARKET & RISK BACKTEST CONFIG ── */}
            {isConfigSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
                        onClick={() => setIsConfigSheetOpen(false)}
                    >
                        <div
                            className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                            Backtest Market & Risk Config
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            Live OHLCV engine parameters for backtests & optimizer
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsConfigSheetOpen(false)}
                                        className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                        aria-label="Close config sheet"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3.5 text-xs">
                                <div className="grid grid-cols-2 gap-2.5">
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            Exchange
                                        </label>
                                        <select
                                            value={config.exchange}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    exchange: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        >
                                            {(exchanges.length > 0 ? exchanges : ['binance']).map(
                                                (ex) => (
                                                    <option key={ex} value={ex}>
                                                        {ex}
                                                    </option>
                                                ),
                                            )}
                                        </select>
                                    </div>

                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            Trading Pair
                                        </label>
                                        <select
                                            value={config.symbol}
                                            onChange={(e) =>
                                                setConfig((p) => ({ ...p, symbol: e.target.value }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        >
                                            {(markets.length > 0
                                                ? markets
                                                : ['BTC/USDT', 'ETH/USDT', 'SOL/USDT']
                                            ).map((m) => (
                                                <option key={m} value={m}>
                                                    {m}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                        Timeframe
                                    </label>
                                    <div className="grid grid-cols-6 gap-1.5">
                                        {TIMEFRAMES.map((tf) => (
                                            <button
                                                key={tf}
                                                type="button"
                                                onClick={() =>
                                                    setConfig((p) => ({ ...p, timeframe: tf }))
                                                }
                                                className={`py-1.5 rounded-lg text-[11px] font-mono font-black border transition-colors ${
                                                    config.timeframe === tf
                                                        ? 'bg-indigo-500 text-white border-indigo-400'
                                                        : 'bg-slate-50 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                                                }`}
                                            >
                                                {tf}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2.5">
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            From Date
                                        </label>
                                        <input
                                            type="date"
                                            value={config.startDate}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    startDate: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            To Date
                                        </label>
                                        <input
                                            type="date"
                                            value={config.endDate}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    endDate: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2">
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            Cash ($)
                                        </label>
                                        <input
                                            type="number"
                                            min={100}
                                            step={500}
                                            value={config.initialCash}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    initialCash: Math.max(
                                                        100,
                                                        Number(e.target.value) || 1000,
                                                    ),
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            SL (%)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={0.5}
                                            value={config.stopLoss}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    stopLoss: Math.max(
                                                        0,
                                                        Number(e.target.value) || 0,
                                                    ),
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                                            TP (%)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={0.5}
                                            value={config.takeProfit}
                                            onChange={(e) =>
                                                setConfig((p) => ({
                                                    ...p,
                                                    takeProfit: Math.max(
                                                        0,
                                                        Number(e.target.value) || 0,
                                                    ),
                                                }))
                                            }
                                            className="w-full bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                                        />
                                    </div>
                                </div>

                                <div className="pt-1 flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsConfigSheetOpen(false)}
                                        className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white text-xs font-mono font-bold"
                                    >
                                        Done
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!canRun}
                                        onClick={() => {
                                            setIsConfigSheetOpen(false);
                                            onRunBacktest();
                                        }}
                                        className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-xs font-mono font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                                    >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                        <span>Run Backtest</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* ── PORTALED FROSTED-GLASS SHEET 2: SAVED LIBRARY & KNOWLEDGE CONTEXT ── */}
            {isLibrarySheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
                        onClick={() => setIsLibrarySheetOpen(false)}
                    >
                        <div
                            className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                            Strategy Library & AI Context
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            Load saved strategies or attach CSV / notes for grounding
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsLibrarySheetOpen(false)}
                                        className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                        aria-label="Close library sheet"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-5">
                                {/* Saved Strategies Section */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10.5px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                            <FolderOpen className="w-3.5 h-3.5 text-indigo-500" />
                                            My Saved Strategies ({savedStrategies.length})
                                        </span>
                                    </div>

                                    {savedStrategies.length === 0 ? (
                                        <p className="text-xs text-slate-400 italic py-2">
                                            No saved strategies yet. Generate and save one to persist it here.
                                        </p>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {savedStrategies.map((s) => {
                                                const isActive = s.name === strategyName;
                                                return (
                                                    <div
                                                        key={s.name}
                                                        className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs ${
                                                            isActive
                                                                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-200'
                                                                : 'bg-slate-50 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleLoadFromLibrary(s.name)
                                                            }
                                                            className="flex-1 text-left min-w-0"
                                                        >
                                                            <div className="font-mono font-bold truncate">
                                                                {s.name}.py
                                                            </div>
                                                            {s.prompt && (
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                                    {s.prompt}
                                                                </div>
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteStrategy(s.name)}
                                                            className="ml-2 p-1.5 text-slate-400 hover:text-rose-500"
                                                            aria-label={`Delete ${s.name}`}
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* Reference Context Files (CSV / Notes) */}
                                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0b101d] border border-dashed border-slate-300 dark:border-white/15 space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <div>
                                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                                Reference Context (CSV / Notes)
                                            </h4>
                                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                                Attach market CSV samples or notes to ground the AI prompt.
                                            </p>
                                        </div>
                                        <label
                                            htmlFor="mobile-foundry-knowledge-upload"
                                            className="shrink-0 cursor-pointer inline-flex items-center gap-1 bg-indigo-600 text-white text-[11px] font-mono font-black py-1.5 px-2.5 rounded-xl shadow-sm active:scale-95"
                                        >
                                            <Upload className="w-3.5 h-3.5" />
                                            <span>
                                                {isUploadingKnowledge ? 'Uploading...' : 'Upload'}
                                            </span>
                                            <input
                                                id="mobile-foundry-knowledge-upload"
                                                type="file"
                                                className="sr-only"
                                                accept=".csv,.txt,.md"
                                                disabled={isUploadingKnowledge}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) onUploadKnowledgeFile(file);
                                                    e.target.value = '';
                                                }}
                                            />
                                        </label>
                                    </div>

                                    {knowledgeFiles.length > 0 ? (
                                        <div className="space-y-1.5">
                                            {knowledgeFiles.map((kf) => {
                                                const checked = selectedKnowledgeFiles.includes(
                                                    kf.filename,
                                                );
                                                return (
                                                    <div
                                                        key={kf.filename}
                                                        className="flex items-center justify-between gap-2 bg-white dark:bg-[#050811] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-xs"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                onToggleKnowledgeFile(kf.filename)
                                                            }
                                                            className="flex items-center gap-2 flex-1 text-left min-w-0"
                                                        >
                                                            <CheckCircle2
                                                                className={`w-4 h-4 shrink-0 ${
                                                                    checked
                                                                        ? 'text-emerald-500'
                                                                        : 'text-slate-400'
                                                                }`}
                                                            />
                                                            <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                            <span className="truncate font-mono text-slate-800 dark:text-slate-200">
                                                                {kf.filename}
                                                            </span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                onDeleteKnowledgeFile(kf.filename)
                                                            }
                                                            className="p-1 text-slate-400 hover:text-rose-500"
                                                            aria-label={`Remove ${kf.filename}`}
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <p className="text-[11px] font-mono text-slate-400">
                                            No context files uploaded yet (.csv, .txt, .md).
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </div>
    );
};

export default MobileAIFoundryShell;
