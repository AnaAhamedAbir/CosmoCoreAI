import React, { useEffect, useRef, useState } from 'react';
import {
    AlertTriangle,
    BarChart3,
    CheckCircle2,
    CheckSquare,
    Code2,
    Crown,
    Database,
    Download,
    FolderCode,
    GitCompare,
    GitMerge,
    History,
    Layers,
    LayoutGrid,
    Play,
    Rocket,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
} from 'lucide-react';
import { BacktestResult, BacktestHistoryItem, BacktestQuotaStatus } from '@/types';
import type { BacktestStage } from '../hooks/useBacktestExecution';
import { ResultsPanel } from './ResultsPanel';
import { BatchResults } from './BatchResults';
import { WalkForwardResults } from './WalkForwardResults';
import { AIStrategyLab } from './AIStrategyLab';

export type MobileBacktesterTab = 'setup' | 'results' | 'ailab' | 'runs';

export interface MobileSavedRunSnapshot {
    runId: string;
    savedAt: string;
    label: string;
    result: BacktestResult;
    params: Record<string, any>;
    timeframe: string;
}

export interface MobileBacktesterShellProps {
    activeTab: 'single' | 'batch' | 'optimization' | 'walk_forward' | 'editor';
    onModeChange: (tab: 'single' | 'batch' | 'optimization' | 'walk_forward' | 'editor') => void;
    symbol: string;
    csvFileName: string;
    dataSource: 'database' | 'csv';
    timeframe: string;
    leverage: number;
    initialCash: number;
    positionSizing: string;
    positionSizeValue: number;
    direction: string;
    strategy: string;
    isLoading: boolean;
    progress: number;
    stage: BacktestStage;
    elapsedSeconds: number;
    statusMessage: string;
    errorMessage: string | null;
    quota: BacktestQuotaStatus | null;
    onOpenUpgrade: (reason?: string) => void;
    onOpenMyStrategies: () => void;
    onDeployToBotLab: (mode: 'paper' | 'live') => void;
    onRunDemoBacktest: () => void;
    activeResults: any;
    liveResultsVersion: number;
    resultsTab: string;
    setResultsTab: (t: string) => void;
    taskId?: string | null;
    batchViewMode: 'table' | 'chart';
    setBatchViewMode: (m: 'table' | 'chart') => void;
    setSelectedBatchResult: (r: any) => void;
    savedRuns: MobileSavedRunSnapshot[];
    dbHistory: BacktestHistoryItem[];
    compareIds: string[];
    onToggleCompareId: (id: string) => void;
    onOpenCompare: () => void;
    onOpenDownloadData: () => void;
    onRun: () => void;
    onStop: () => void;
    onApplyParamsAndRun: (p: Record<string, any>) => void;
    onPinToCompare: () => void;
    isPinnedForCompare: boolean;
    onCopyConfig: () => void;
    onLoadLocalRun: (run: MobileSavedRunSnapshot) => void;
    onLoadDbRun: (item: BacktestHistoryItem) => Promise<boolean>;
    onClearLocalRuns: () => void;
    onApplyQuickPreset: (preset: { title: string; sym: string; tf: string; strategy?: string; sl: number; tp: number; lev: number }) => void;
    formElement: React.ReactNode;
    aiLabProps: {
        aiPrompt: string;
        setAiPrompt: (p: string) => void;
        handleAiGenerate: () => void;
        isGenerating: boolean;
        fileInputRef: React.RefObject<HTMLInputElement>;
        handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
        handleUpload: () => void;
        fileName: string;
        strategy: string;
        currentStrategyCode: string;
        setCurrentStrategyCode: (code: string) => void;
        customStrategyName: string;
        setCustomStrategyName: (name: string) => void;
        handleSaveCustomStrategy: () => void;
        isSavingStrategy: boolean;
        onRequirePro?: (reason: string) => void;
    };
}

const MODE_OPTIONS: { id: 'single' | 'batch' | 'optimization' | 'walk_forward' | 'editor'; label: string; icon: any }[] = [
    { id: 'single', label: 'Single', icon: Play },
    { id: 'batch', label: 'Batch', icon: LayoutGrid },
    { id: 'optimization', label: 'Optimize', icon: Layers },
    { id: 'walk_forward', label: 'WFA', icon: GitMerge },
    { id: 'editor', label: 'AI Lab', icon: Code2 },
];

const QUICK_PRESETS = [
    { title: 'BTC 1H EMA', sym: 'BTC/USDT', tf: '1h', strategy: 'EMA Crossover', sl: 2.0, tp: 6.0, lev: 1 },
    { title: 'ETH 4H BB', sym: 'ETH/USDT', tf: '4h', strategy: 'Bollinger Bands', sl: 3.0, tp: 9.0, lev: 1 },
    { title: 'DOGE 1H 3x', sym: 'DOGE/USDT', tf: '1h', strategy: 'EMA Crossover', sl: 2.5, tp: 7.5, lev: 3 },
];

const MOBILE_STAGE_STEPS: { id: string; label: string }[] = [
    { id: 'queued', label: 'Queued' },
    { id: 'loading_data', label: 'Data' },
    { id: 'executing', label: 'Engine' },
    { id: 'analyzing', label: 'Report' },
];

const getActiveStageIndex = (stage: BacktestStage): number => {
    if (stage === 'completed') return 4;
    if (stage === 'analyzing') return 3;
    if (stage === 'executing' || stage === 'sandbox_executing') return 2;
    if (stage === 'loading_data') return 1;
    return 0;
};

export const MobileBacktesterShell: React.FC<MobileBacktesterShellProps> = ({
    activeTab,
    onModeChange,
    symbol,
    csvFileName,
    dataSource,
    timeframe,
    leverage,
    initialCash,
    positionSizing,
    positionSizeValue,
    direction,
    strategy,
    isLoading,
    progress,
    stage,
    elapsedSeconds,
    statusMessage,
    errorMessage,
    quota,
    onOpenUpgrade,
    onOpenMyStrategies,
    onDeployToBotLab,
    onRunDemoBacktest,
    activeResults,
    liveResultsVersion,
    resultsTab,
    setResultsTab,
    taskId,
    batchViewMode,
    setBatchViewMode,
    setSelectedBatchResult,
    savedRuns,
    dbHistory,
    compareIds,
    onToggleCompareId,
    onOpenCompare,
    onOpenDownloadData,
    onRun,
    onStop,
    onApplyParamsAndRun,
    onPinToCompare,
    isPinnedForCompare,
    onCopyConfig,
    onLoadLocalRun,
    onLoadDbRun,
    onClearLocalRuns,
    onApplyQuickPreset,
    formElement,
    aiLabProps,
}) => {
    const [mobileTab, setMobileTab] = useState<MobileBacktesterTab>('setup');
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const prevResultsVerRef = useRef<number>(liveResultsVersion);

    // Sync top mode selector 'editor' <-> bottom 'ailab' tab
    useEffect(() => {
        if (activeTab === 'editor') {
            setMobileTab('ailab');
        } else {
            setMobileTab((prev) => (prev === 'ailab' ? 'setup' : prev));
        }
    }, [activeTab]);

    // Auto-switch to Results tab whenever a new backtest completes
    useEffect(() => {
        if (liveResultsVersion > prevResultsVerRef.current && activeResults) {
            prevResultsVerRef.current = liveResultsVersion;
            setMobileTab('results');
        }
    }, [liveResultsVersion, activeResults]);

    // Auto-scroll to top on tab switch
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = 0;
        }
    }, [mobileTab]);

    const handleBottomTabClick = (tab: MobileBacktesterTab) => {
        setMobileTab(tab);
        if (tab === 'ailab' && activeTab !== 'editor') {
            onModeChange('editor');
        } else if (tab === 'setup' && activeTab === 'editor') {
            onModeChange('single');
        }
    };

    const runLabel =
        activeTab === 'walk_forward'
            ? 'Run Walk-Forward'
            : activeTab === 'optimization'
                ? 'Run Optimization'
                : activeTab === 'batch'
                    ? 'Run Batch Test'
                    : 'Run Backtest';

    const showActionStrip = isLoading || (mobileTab === 'setup' && activeTab !== 'editor');
    const activeStageIdx = getActiveStageIndex(stage);

    return (
        <div className="h-full flex flex-col bg-slate-100 dark:bg-[#05070B] overflow-hidden relative">
            {/* Slim 2-Row Top Command Header */}
            <div className="shrink-0 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] px-2.5 pt-2 pb-1.5 space-y-1.5 z-20">
                {/* Row 1: Brand + Context Badge + Quick Actions */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="text-brand-primary text-xs">⚡</span>
                            <h1 className="text-[12.5px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate leading-tight">
                                Quant Backtester
                            </h1>
                        </div>
                        <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5 leading-none">
                            {dataSource === 'csv' ? (csvFileName || 'CSV') : symbol} · {timeframe} · {leverage}x
                            {strategy ? ` · ${strategy}` : ''}
                        </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {quota && (
                            <button
                                type="button"
                                onClick={() => !quota.unlimited && onOpenUpgrade()}
                                className={`min-h-[34px] px-2 rounded-lg text-[9.5px] font-mono font-bold inline-flex items-center gap-1 border active:scale-95 ${
                                    quota.unlimited
                                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 cursor-default'
                                        : (quota.remaining_today ?? 0) <= 1
                                            ? 'bg-rose-500/10 border-rose-500/40 text-rose-400 cursor-pointer'
                                            : 'bg-amber-500/10 border-amber-500/30 text-amber-400 cursor-pointer'
                                }`}
                                title={quota.unlimited ? `Plan: ${quota.plan_tier}` : 'Tap to upgrade plan'}
                            >
                                <Crown className="w-3 h-3 shrink-0" />
                                <span>
                                    {quota.unlimited
                                        ? quota.is_superuser
                                            ? 'Admin'
                                            : String(quota.plan_tier || 'Pro').toUpperCase()
                                        : `${quota.remaining_today ?? 0}/${quota.daily_limit ?? 0}`}
                                </span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onOpenMyStrategies}
                            className="min-h-[34px] px-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                            title="My Custom Strategies"
                            aria-label="My Custom Strategies"
                        >
                            <FolderCode className="w-3.5 h-3.5 shrink-0" />
                            <span>Mine</span>
                        </button>
                        {compareIds.length >= 2 && (
                            <button
                                type="button"
                                onClick={onOpenCompare}
                                className="min-h-[34px] px-2 rounded-lg bg-purple-600 text-white text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                            >
                                <GitCompare className="w-3 h-3" />
                                <span>{compareIds.length}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onOpenDownloadData}
                            className="min-h-[34px] px-2 rounded-lg bg-blue-500/12 border border-blue-500/30 text-blue-600 dark:text-blue-400 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>Data</span>
                        </button>
                    </div>
                </div>

                {/* Row 2: Swipeable 5-Mode Selector */}
                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                    {MODE_OPTIONS.map((m) => {
                        const Icon = m.icon;
                        const active = activeTab === m.id;
                        return (
                            <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                    onModeChange(m.id);
                                    if (m.id === 'editor') setMobileTab('ailab');
                                    else if (mobileTab === 'ailab') setMobileTab('setup');
                                }}
                                className={`shrink-0 h-8 px-2.5 rounded-lg text-[10px] font-mono font-bold inline-flex items-center gap-1 border transition-colors cursor-pointer ${
                                    active
                                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                                        : 'bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.08]'
                                }`}
                            >
                                <Icon className="w-3 h-3 shrink-0" />
                                <span>{m.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Scrollable Workspace Viewport */}
            <div
                ref={scrollRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2.5 custom-scrollbar"
            >
                {mobileTab === 'setup' && (
                    <div className="space-y-2.5 pb-4">
                        {formElement}
                    </div>
                )}

                {mobileTab === 'results' && (
                    <div className="space-y-3 pb-4">
                        {errorMessage && !activeResults && (
                            <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 flex items-start gap-2 text-rose-500 dark:text-rose-300 text-xs">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                    <p className="font-bold">Backtest Execution Error</p>
                                    <p className="mt-0.5 font-mono text-[11px] break-words">{errorMessage}</p>
                                </div>
                            </div>
                        )}

                        {activeResults ? (
                            !Array.isArray(activeResults) && Array.isArray(activeResults.steps_detail) ? (
                                <WalkForwardResults
                                    results={activeResults}
                                    onApplyParams={(p) => {
                                        onApplyParamsAndRun(p);
                                        setMobileTab('setup');
                                    }}
                                />
                            ) : !Array.isArray(activeResults) && Array.isArray(activeResults.results) ? (
                                <BatchResults
                                    batchResults={activeResults.results || []}
                                    batchErrors={activeResults.errors || []}
                                    viewMode={batchViewMode}
                                    setViewMode={setBatchViewMode}
                                    setSelectedBatchResult={setSelectedBatchResult}
                                />
                            ) : (
                                <ResultsPanel
                                    singleResult={activeResults}
                                    resultsTab={resultsTab}
                                    setResultsTab={setResultsTab}
                                    taskId={taskId || undefined}
                                    onApplyOptimizationParams={(p) => {
                                        onApplyParamsAndRun(p);
                                        setMobileTab('setup');
                                    }}
                                    onPinToCompare={onPinToCompare}
                                    isPinnedForCompare={isPinnedForCompare}
                                    onCopyConfig={onCopyConfig}
                                    onDeployToBotLab={onDeployToBotLab}
                                />
                            )
                        ) : (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-4 text-center space-y-3.5">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 text-[10.5px] font-mono font-bold">
                                    <Sparkles className="w-3.5 h-3.5" /> Quant Backtesting Terminal
                                </div>
                                <h2 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                                    Validate Your Edge Before Risking Capital
                                </h2>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Benchmark against Buy &amp; Hold alpha, run 1,000-path Monte Carlo risk tests, and deploy winners to BotLab in 1 tap.
                                </p>

                                <button
                                    type="button"
                                    onClick={onRunDemoBacktest}
                                    disabled={isLoading}
                                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-gradient-to-r from-brand-primary via-indigo-600 to-cyan-600 text-white text-xs font-mono font-extrabold uppercase tracking-wider shadow-lg shadow-brand-primary/25 inline-flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                                >
                                    <Play className="w-3.5 h-3.5 fill-current" /> Run Demo Backtest (BTC 1H)
                                </button>

                                {/* 3-Step SaaS Onboarding Cards */}
                                <div className="grid grid-cols-1 gap-2 text-left">
                                    {[
                                        {
                                            step: '01',
                                            title: 'Choose Market & Strategy',
                                            desc: 'Pick any exchange pair or CSV, plus 30+ built-in or sandboxed Python strategies.',
                                            icon: CheckCircle2,
                                        },
                                        {
                                            step: '02',
                                            title: 'Simulate & Stress-Test',
                                            desc: 'Inspect Equity vs Buy & Hold Alpha, Drawdown, Monthly Heatmap & Monte Carlo.',
                                            icon: Sparkles,
                                        },
                                        {
                                            step: '03',
                                            title: 'Deploy to BotLab',
                                            desc: 'Carry your exact strategy, SL/TP, and leverage into Paper or Live bots in 1 tap.',
                                            icon: Rocket,
                                        },
                                    ].map((card) => {
                                        const StepIcon = card.icon;
                                        return (
                                            <div
                                                key={card.step}
                                                className="p-3 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] flex items-start gap-2.5"
                                            >
                                                <span className="shrink-0 text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-brand-primary/15 text-brand-primary mt-0.5">
                                                    {card.step}
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                                        {card.title}
                                                        <StepIcon className="w-3 h-3 text-slate-400 shrink-0" />
                                                    </p>
                                                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                                        {card.desc}
                                                    </p>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="grid grid-cols-1 gap-2 text-left pt-1">
                                    {QUICK_PRESETS.map((preset) => (
                                        <button
                                            key={preset.title}
                                            type="button"
                                            onClick={() => {
                                                onApplyQuickPreset(preset);
                                                setMobileTab('setup');
                                            }}
                                            className="min-h-[44px] p-3 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] flex items-center justify-between active:scale-95 cursor-pointer"
                                        >
                                            <div>
                                                <p className="text-xs font-bold text-slate-900 dark:text-white">{preset.title}</p>
                                                <p className="text-[10px] font-mono text-slate-500">
                                                    {preset.sym} · {preset.tf} · SL {preset.sl}% / TP {preset.tp}%
                                                </p>
                                            </div>
                                            <span className="px-2 py-0.5 rounded bg-cyan-500/12 text-cyan-600 dark:text-cyan-300 text-[10px] font-mono font-bold">
                                                {preset.lev}x
                                            </span>
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setMobileTab('setup')}
                                    className="w-full min-h-[42px] py-2.5 rounded-xl bg-slate-900 dark:bg-white/[0.08] text-white text-xs font-mono font-bold uppercase tracking-wider cursor-pointer"
                                >
                                    Customize in Setup →
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {mobileTab === 'ailab' && (
                    <div className="pb-4">
                        <AIStrategyLab {...aiLabProps} />
                    </div>
                )}

                {mobileTab === 'runs' && (
                    <div className="space-y-3 pb-4">
                        {compareIds.length >= 2 && (
                            <button
                                type="button"
                                onClick={onOpenCompare}
                                className="w-full min-h-[42px] py-2.5 px-3 rounded-xl bg-purple-600 text-white text-xs font-mono font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] cursor-pointer"
                            >
                                <GitCompare className="w-4 h-4" />
                                Open A/B Comparison ({compareIds.length} Runs)
                            </button>
                        )}

                        {/* Local Full Snapshots */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] overflow-hidden">
                            <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                                <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Local Snapshots ({savedRuns.length})
                                </span>
                                {savedRuns.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={onClearLocalRuns}
                                        className="text-[10px] font-mono font-bold text-rose-500 inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <Trash2 className="w-3 h-3" /> Clear
                                    </button>
                                )}
                            </div>

                            {savedRuns.length === 0 ? (
                                <p className="text-xs text-slate-500 p-5 text-center">No saved local runs yet.</p>
                            ) : (
                                <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                                    {savedRuns.map((run) => {
                                        const checked = compareIds.includes(run.runId);
                                        const ret = run.result.profit_percent ?? 0;
                                        return (
                                            <div key={run.runId} className="p-2.5 flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => onToggleCompareId(run.runId)}
                                                        className="p-1 text-slate-400 shrink-0 cursor-pointer"
                                                        aria-label="Toggle compare"
                                                    >
                                                        {checked ? (
                                                            <CheckSquare className="w-4 h-4 text-purple-500" />
                                                        ) : (
                                                            <Square className="w-4 h-4" />
                                                        )}
                                                    </button>
                                                    <div
                                                        className="min-w-0 flex-1 cursor-pointer"
                                                        onClick={() => {
                                                            onLoadLocalRun(run);
                                                            setMobileTab('results');
                                                        }}
                                                    >
                                                        <p className="text-[11.5px] font-bold text-slate-900 dark:text-white truncate">
                                                            {run.label}
                                                        </p>
                                                        <p className="text-[9.5px] font-mono text-slate-500 truncate">
                                                            Sharpe: {run.result.advanced_metrics?.sharpe ?? '-'} · DD: {run.result.advanced_metrics?.max_drawdown ?? '-'}% · {run.result.total_trades ?? 0}T
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <span className={`text-[11px] font-mono font-extrabold ${ret >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                        {ret >= 0 ? '+' : ''}{ret}%
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            onLoadLocalRun(run);
                                                            setMobileTab('results');
                                                        }}
                                                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold cursor-pointer"
                                                    >
                                                        Inspect
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Database Audit Log */}
                        {dbHistory.length > 0 && (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] overflow-hidden">
                                <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08]">
                                    <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Database Audit Log ({dbHistory.length})
                                    </span>
                                </div>
                                <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                                    {dbHistory.map((h) => (
                                        <div key={h.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <p className="font-bold text-[11px] text-slate-800 dark:text-slate-200 truncate">
                                                        {h.symbol} · {h.strategy} ({h.timeframe})
                                                    </p>
                                                    {h.has_snapshot && (
                                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-[8.5px] font-mono font-bold shrink-0">
                                                            <Database className="w-2.5 h-2.5" /> Snapshot
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[9.5px] font-mono text-slate-500">
                                                    {h.created_at ? new Date(h.created_at).toLocaleString() : ''}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className={`font-mono font-bold text-[11px] ${h.profit_percent >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                    {h.profit_percent >= 0 ? '+' : ''}{h.profit_percent}%
                                                </span>
                                                {h.task_id && (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            const loaded = await onLoadDbRun(h);
                                                            if (loaded) setMobileTab('results');
                                                        }}
                                                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-300 text-[10px] font-mono font-bold cursor-pointer"
                                                    >
                                                        Load
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Smart Bottom Dock: Contextual Run Bar / 4-Step Live Stage Stepper + 4-Tab Thumb Navigation */}
            <div className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] space-y-1.5">
                {showActionStrip && (
                    <div className="space-y-1.5">
                        {isLoading ? (
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 min-w-0">
                                        <div className="flex justify-between text-[9.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 mb-1">
                                            <span className="truncate pr-2">
                                                {statusMessage || 'Running Engine...'}
                                            </span>
                                            <span className="shrink-0">{progress}% · {elapsedSeconds}s</span>
                                        </div>
                                        <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all duration-300"
                                                style={{ width: `${progress}%` }}
                                            />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={onStop}
                                        className="min-h-[36px] px-3 rounded-xl bg-rose-500 text-white text-[10px] font-mono font-bold inline-flex items-center gap-1 shrink-0 active:scale-95 cursor-pointer"
                                    >
                                        <Square className="w-3 h-3 fill-current" /> Stop
                                    </button>
                                </div>

                                {/* 4-Step Live Stage Progress Stepper */}
                                <div className="grid grid-cols-4 gap-1">
                                    {MOBILE_STAGE_STEPS.map((st, idx) => {
                                        const done = idx < activeStageIdx;
                                        const current = idx === activeStageIdx;
                                        const label =
                                            st.id === 'executing' && stage === 'sandbox_executing'
                                                ? 'Sandbox'
                                                : st.label;
                                        return (
                                            <div
                                                key={st.id}
                                                className={`px-1 py-0.5 rounded text-[8.5px] font-mono font-bold text-center truncate border ${
                                                    done
                                                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-500'
                                                        : current
                                                            ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-600 dark:text-cyan-300 animate-pulse'
                                                            : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] text-slate-400'
                                                }`}
                                            >
                                                {label}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5">
                                <div className="px-2 py-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] text-[9.5px] font-mono text-slate-600 dark:text-slate-300 leading-tight shrink-0">
                                    <div className="font-bold text-slate-900 dark:text-white">${initialCash.toLocaleString()}</div>
                                    <div className="text-[8.5px] opacity-80">
                                        {positionSizing === 'risk_percent'
                                            ? `${positionSizeValue}%R`
                                            : positionSizing === 'fixed_usd'
                                                ? `$${positionSizeValue}`
                                                : `${positionSizeValue}%Eq`} · {direction.toUpperCase()}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={onRun}
                                    disabled={isLoading}
                                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 text-white text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                                >
                                    {activeTab === 'walk_forward' ? (
                                        <GitMerge className="w-3.5 h-3.5" />
                                    ) : activeTab === 'batch' ? (
                                        <LayoutGrid className="w-3.5 h-3.5" />
                                    ) : (
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                    )}
                                    <span>{runLabel}</span>
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* 4-Tab Thumb Bar (>= 44px touch height) */}
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
                            { id: 'results', label: 'Results', icon: BarChart3, dot: Boolean(activeResults) },
                            { id: 'ailab', label: 'AI Lab', icon: Code2 },
                            { id: 'runs', label: 'Runs', icon: History, badge: savedRuns.length > 0 ? savedRuns.length : undefined },
                        ] as { id: MobileBacktesterTab; label: string; icon: any; dot?: boolean; badge?: number }[]
                    ).map((t) => {
                        const Icon = t.icon;
                        const active = mobileTab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => handleBottomTabClick(t.id)}
                                className={`relative min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors active:scale-95 cursor-pointer ${
                                    active
                                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                {t.dot && (
                                    <span className="absolute top-1.5 right-3 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                )}
                                {t.badge !== undefined && (
                                    <span className="absolute top-0.5 right-2 px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-extrabold leading-tight">
                                        {t.badge}
                                    </span>
                                )}
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="text-[9.5px] font-mono font-bold leading-none">{t.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default MobileBacktesterShell;
