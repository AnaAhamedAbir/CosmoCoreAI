import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    ArrowUpDown,
    BarChart3,
    ChevronDown,
    ChevronUp,
    Cpu,
    Database,
    Download,
    FolderUp,
    GitCompare,
    Layers,
    LayoutGrid,
    List,
    MoreHorizontal,
    Pin,
    PinOff,
    Play,
    Plus,
    RefreshCw,
    Rocket,
    RotateCcw,
    Search,
    Sparkles,
    Target,
    Trash2,
    Trophy,
    X,
    Zap,
} from 'lucide-react';
import type { RegistryFilter, RegistrySort } from '@/components/ml/RegistryHeader';
import type { InspectorTab } from '@/components/ml/ModelInspectorModal';
import RegistryTableView from '@/components/ml/RegistryTableView';
import type { ManualTradePinInfo, ModelCompareItem } from '@/services/trainingStudioToolsService';
import type { CustomMLModel, ModelVersion } from '@/types';

export type MobileRegistryTab = 'fleet' | 'matrix' | 'jobs' | 'stats';

export interface MobileMLRegistryShellProps {
    models: CustomMLModel[];
    filteredModels: CustomMLModel[];
    compareMap: Record<string, ModelCompareItem>;
    telemetry: {
        ready: number;
        processing: number;
        error: number;
        avgAccuracyPct: number | null;
        avgLatencyMs: number | null;
        championModel: ModelCompareItem | null;
    };
    pinnedModel: ManualTradePinInfo | null;
    activeJobs: any[];
    isLoading: boolean;
    isRefreshing: boolean;
    isUploadingFolder: boolean;
    retrainingModelId: string | null;
    searchQuery: string;
    onSearchChange: (q: string) => void;
    activeFilter: RegistryFilter;
    onFilterChange: (f: RegistryFilter) => void;
    sortBy: RegistrySort;
    onSortChange: (s: RegistrySort) => void;
    onRefresh: () => void;
    onOpenCompare: () => void;
    onTriggerFolderUpload: () => void;
    onOpenNewModel: () => void;
    onUnpinModel: () => void;
    onDeleteModel: (model: CustomMLModel) => void;
    onUploadVersion: (model: CustomMLModel) => void;
    onSetActiveVersion: (modelId: string, versionId: string) => void;
    onQuickRetrain: (modelId: string) => void;
    onRetrainStudio: (modelId: string) => void;
    onInspect: (modelId: string, modelName: string, tab?: InspectorTab) => void;
    onDownloadModel: (modelId: string, modelName: string) => void;
    onDownloadDataset: (modelId: string, modelName: string) => void;
    onOpenSignal: (model: CustomMLModel) => void;
    onPinToggle: (model: CustomMLModel) => void;
    onDeploy: (model: CustomMLModel, cmp?: ModelCompareItem) => void;
    onCancelJob: (id: string) => void;
    onPauseJob: (id: string) => void;
    onResumeJob: (id: string) => void;
    onVisualizeJob: (job: any) => void;
}

const FILTER_OPTIONS: { key: RegistryFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'ready', label: 'Ready' },
    { key: 'crypto', label: 'Crypto' },
    { key: 'forex', label: 'Forex' },
    { key: 'backtested', label: 'Backtested' },
    { key: 'pinned', label: 'Pinned' },
    { key: 'processing', label: 'Processing' },
    { key: 'error', label: 'Error' },
];

const SORT_OPTIONS: { key: RegistrySort; label: string }[] = [
    { key: 'newest', label: 'Newest First' },
    { key: 'profit_desc', label: 'OOS Return (High → Low)' },
    { key: 'accuracy_desc', label: 'Accuracy / Win Rate (High → Low)' },
    { key: 'sharpe_desc', label: 'F1 / Sharpe Ratio (High → Low)' },
    { key: 'dd_asc', label: 'Lowest Max Drawdown' },
    { key: 'latency_asc', label: 'Lowest Latency (ms)' },
    { key: 'name_asc', label: 'Alphabetical (A → Z)' },
];

const isForexModel = (m: CustomMLModel) =>
    m.marketType === 'forex' ||
    m.name.toLowerCase().includes('forex') ||
    Boolean(m.datasetPath && m.datasetPath.toLowerCase().includes('forex'));

const getStatusBadgeCls = (status?: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'ready') return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35';
    if (s === 'processing') return 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35';
    if (s === 'error') return 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35';
    return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
};

export const MobileMLRegistryShell: React.FC<MobileMLRegistryShellProps> = ({
    models,
    filteredModels,
    compareMap,
    telemetry,
    pinnedModel,
    activeJobs,
    isLoading,
    isRefreshing,
    isUploadingFolder,
    retrainingModelId,
    searchQuery,
    onSearchChange,
    activeFilter,
    onFilterChange,
    sortBy,
    onSortChange,
    onRefresh,
    onOpenCompare,
    onTriggerFolderUpload,
    onOpenNewModel,
    onUnpinModel,
    onDeleteModel,
    onUploadVersion,
    onSetActiveVersion,
    onQuickRetrain,
    onRetrainStudio,
    onInspect,
    onDownloadModel,
    onDownloadDataset,
    onOpenSignal,
    onPinToggle,
    onDeploy,
    onCancelJob,
    onPauseJob,
    onResumeJob,
    onVisualizeJob,
}) => {
    const [activeTab, setActiveTab] = useState<MobileRegistryTab>('fleet');
    const [sortSheetOpen, setSortSheetOpen] = useState(false);
    const [actionSheetModel, setActionSheetModel] = useState<CustomMLModel | null>(null);
    const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = 0;
        }
    }, [activeTab]);

    const currentSortLabel = SORT_OPTIONS.find((o) => o.key === sortBy)?.label || 'Newest';

    // Sync actionSheetModel if models update (e.g. version activated)
    const liveActionModel = actionSheetModel
        ? models.find((m) => m.id === actionSheetModel.id) || actionSheetModel
        : null;

    const renderModelCard = (model: CustomMLModel) => {
        const isForex = isForexModel(model);
        const cmp = compareMap[model.id];
        const activeVersion: ModelVersion | undefined =
            model.versions.find((v) => v.id === model.activeVersionId) || model.versions[0];
        const statusStr = String(activeVersion?.status || 'Unknown');
        const isReady = statusStr.toLowerCase() === 'ready';
        const isChampion = telemetry.championModel?.model_id === model.id;
        const isPinned = pinnedModel?.model_id === model.id;
        const isRetraining = retrainingModelId === model.id;
        const isHistoryOpen = expandedHistoryId === model.id;

        const modelUpper = String(model.modelType || '').toUpperCase();
        const isRL =
            modelUpper.includes('-RL') ||
            modelUpper.includes('RL-BASED MOE') ||
            ['QR-DQN', 'CQL', 'GAIL', 'DECISION-TRANSFORMER', 'LIQUID-NN'].includes(modelUpper);
        const exp = (activeVersion?.explainability || {}) as any;
        const predTarget = String(exp.prediction_target || '').toLowerCase();
        const isClassification =
            Boolean(exp.confusionMatrix) ||
            ['classification', 'multi_task', 'advanced_setup', 'smc_dynamic_mtf'].includes(predTarget);
        const isRegression = !isRL && !isClassification && Boolean(activeVersion?.explainability);

        // Metrics computation
        let m1Label = isForex ? 'Win Rate' : isRL ? 'Win Rate' : isRegression ? 'R2 Score' : 'Accuracy';
        let m2Label = isForex ? 'Sharpe' : isRL ? 'Sharpe' : isRegression ? 'MSE/RMSE' : 'F1 Score';
        let m3Label = isForex ? 'Net Profit' : 'Latency';

        let m1Val = '--';
        let m2Val = '--';
        let m3Val = '--';
        let m3Tone = 'text-purple-600 dark:text-purple-300';

        if (isForex) {
            m1Val = exp.win_rate != null ? `${Number(exp.win_rate).toFixed(1)}%` : '--';
            m2Val = exp.sharpe_ratio != null ? Number(exp.sharpe_ratio).toFixed(2) : '--';
            if (exp.total_return_pct != null) {
                const np = Number(exp.total_return_pct);
                m3Val = `${np > 0 ? '+' : ''}${np.toFixed(1)}%`;
                m3Tone = np >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
            } else {
                m3Tone = 'text-slate-500 dark:text-slate-400';
            }
        } else {
            if (activeVersion?.accuracy != null) {
                m1Val = isRegression
                    ? activeVersion.accuracy.toFixed(3)
                    : `${(activeVersion.accuracy <= 1 ? activeVersion.accuracy * 100 : activeVersion.accuracy).toFixed(1)}%`;
            }
            if (activeVersion?.f1_score != null) {
                m2Val =
                    isRegression && activeVersion.f1_score < 0.001 && activeVersion.f1_score > 0
                        ? activeVersion.f1_score.toExponential(2)
                        : activeVersion.f1_score.toFixed(4);
            }
            if (activeVersion?.latency != null) {
                m3Val = `${Math.round(activeVersion.latency)}ms`;
            }
        }

        const hasOosStrip =
            !isForex && cmp && (cmp.profit_pct != null || cmp.win_rate != null || cmp.max_drawdown != null);

        return (
            <div
                key={model.id}
                className={`rounded-2xl bg-white dark:bg-[#0B1120] border overflow-hidden shadow-sm ${
                    isForex
                        ? 'border-amber-500/25 border-t-2 border-t-amber-500'
                        : isChampion
                            ? 'border-amber-500/35 border-t-2 border-t-amber-400'
                            : 'border-slate-200 dark:border-white/[0.08] border-t-2 border-t-cyan-500'
                }`}
            >
                <div className="p-3 space-y-2.5">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                        <div
                            className="min-w-0 flex-1 cursor-pointer"
                            onClick={() => onInspect(model.id, model.name, 'config')}
                        >
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate max-w-[205px]">
                                    {model.name}
                                </h3>
                                {isForex && (
                                    <span className="px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35">
                                        Forex
                                    </span>
                                )}
                                {isChampion && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35">
                                        <Trophy className="w-2.5 h-2.5" /> Champ
                                    </span>
                                )}
                                {isPinned && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/35">
                                        <Pin className="w-2.5 h-2.5" /> Pinned
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                                <span className="px-1.5 py-[1px] rounded bg-slate-100 dark:bg-white/[0.06] text-[9px] font-mono font-bold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]">
                                    {model.modelType}
                                </span>
                                <span className="px-1.5 py-[1px] rounded bg-cyan-500/10 text-[9px] font-mono font-bold text-cyan-700 dark:text-cyan-300 border border-cyan-500/25">
                                    v{activeVersion?.version?.toFixed(1) || '1.0'}
                                </span>
                                <span className={`px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase border ${getStatusBadgeCls(statusStr)}`}>
                                    {statusStr}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onClick={() => setActionSheetModel(model)}
                                aria-label="More model actions"
                                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95 cursor-pointer"
                            >
                                <MoreHorizontal className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onDeleteModel(model)}
                                aria-label="Delete model"
                                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-400 hover:text-rose-500 flex items-center justify-center active:scale-95 cursor-pointer"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* Market / Optuna Context Pills */}
                    {(cmp?.symbol || (cmp?.optuna_trials_count ?? 0) > 0 || exp.prediction_target) && (
                        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar text-[9.5px] font-mono">
                            {cmp?.symbol && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25 font-bold">
                                    {cmp.symbol} · {cmp.timeframe || '1h'}
                                </span>
                            )}
                            {cmp?.data_source && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-white/[0.08]">
                                    {cmp.data_source}
                                </span>
                            )}
                            {(cmp?.optuna_trials_count ?? 0) > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onInspect(model.id, model.name, 'optuna')}
                                    className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-purple-500/25 font-bold cursor-pointer"
                                >
                                    <Sparkles className="w-2.5 h-2.5" /> {cmp!.optuna_trials_count} Optuna
                                </button>
                            )}
                            {exp.prediction_target && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-bold uppercase">
                                    {exp.prediction_target}
                                </span>
                            )}
                        </div>
                    )}

                    {/* Primary 3-Metric Bar */}
                    <div className="grid grid-cols-3 gap-1.5">
                        <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07] py-2 px-1.5 text-center">
                            <span className="block text-[8.5px] font-mono uppercase text-slate-400 font-bold">{m1Label}</span>
                            <span className="text-xs font-mono font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                                {m1Val}
                            </span>
                        </div>
                        <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07] py-2 px-1.5 text-center">
                            <span className="block text-[8.5px] font-mono uppercase text-slate-400 font-bold">{m2Label}</span>
                            <span className="text-xs font-mono font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">
                                {m2Val}
                            </span>
                        </div>
                        <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07] py-2 px-1.5 text-center">
                            <span className="block text-[8.5px] font-mono uppercase text-slate-400 font-bold">{m3Label}</span>
                            <span className={`text-xs font-mono font-extrabold mt-0.5 block ${m3Tone}`}>
                                {m3Val}
                            </span>
                        </div>
                    </div>

                    {/* OOS Backtest Strip */}
                    {hasOosStrip && (
                        <div className="grid grid-cols-4 gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/5 dark:bg-white/[0.025] border border-emerald-500/20 dark:border-white/[0.08] text-center font-mono">
                            <div>
                                <span className="block text-[8px] uppercase text-slate-400 font-bold">OOS</span>
                                <span
                                    className={`text-[10.5px] font-bold ${
                                        (cmp!.profit_pct ?? 0) >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                >
                                    {cmp!.profit_pct != null ? `${cmp!.profit_pct >= 0 ? '+' : ''}${cmp!.profit_pct.toFixed(1)}%` : '--'}
                                </span>
                            </div>
                            <div>
                                <span className="block text-[8px] uppercase text-slate-400 font-bold">WR</span>
                                <span className="text-[10.5px] font-bold text-cyan-600 dark:text-cyan-300">
                                    {cmp!.win_rate != null ? `${cmp!.win_rate.toFixed(1)}%` : '--'}
                                </span>
                            </div>
                            <div>
                                <span className="block text-[8px] uppercase text-slate-400 font-bold">DD</span>
                                <span className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                                    {cmp!.max_drawdown != null ? `-${cmp!.max_drawdown.toFixed(1)}%` : '--'}
                                </span>
                            </div>
                            <div>
                                <span className="block text-[8px] uppercase text-slate-400 font-bold">Kelly</span>
                                <span className="text-[10.5px] font-bold text-purple-600 dark:text-purple-300">
                                    {cmp!.kelly_pct != null ? `${cmp!.kelly_pct.toFixed(1)}%` : '--'}
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Primary 3-Button Action Bar */}
                    <div className="grid grid-cols-3 gap-1.5">
                        <button
                            type="button"
                            onClick={() => onInspect(model.id, model.name, 'config')}
                            className="h-8 rounded-xl bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono font-bold uppercase inline-flex items-center justify-center gap-1 active:scale-95 cursor-pointer"
                        >
                            <span>Inspect</span>
                        </button>
                        {!isForex ? (
                            <button
                                type="button"
                                onClick={() => onInspect(model.id, model.name, 'replay')}
                                className="h-8 rounded-xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold uppercase inline-flex items-center justify-center gap-1 active:scale-95 cursor-pointer"
                            >
                                <Play className="w-3 h-3" />
                                <span>Replay</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => onRetrainStudio(model.id)}
                                className="h-8 rounded-xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold uppercase inline-flex items-center justify-center gap-1 active:scale-95 cursor-pointer"
                            >
                                <RotateCcw className="w-3 h-3" />
                                <span>Retrain</span>
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={!isReady}
                            onClick={() => onOpenSignal(model)}
                            className="h-8 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold uppercase inline-flex items-center justify-center gap-1 active:scale-95 disabled:opacity-40 cursor-pointer"
                        >
                            <Zap className="w-3 h-3" />
                            <span>Signal</span>
                        </button>
                    </div>

                    {/* Quick MLOps Row */}
                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
                        <div className="flex items-center gap-1.5">
                            {!isForex && (
                                <>
                                    <button
                                        type="button"
                                        disabled={!isReady}
                                        onClick={() => onDeploy(model, cmp)}
                                        className="h-7 px-2 rounded-lg bg-blue-600/12 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 disabled:opacity-40 active:scale-95 cursor-pointer"
                                    >
                                        <Rocket className="w-3 h-3" /> Deploy
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!isReady}
                                        onClick={() => onPinToggle(model)}
                                        className={`h-7 px-2 rounded-lg border text-[9.5px] font-mono font-bold inline-flex items-center gap-1 disabled:opacity-40 active:scale-95 cursor-pointer ${
                                            isPinned
                                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                                : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.1]'
                                        }`}
                                    >
                                        <Pin className="w-3 h-3" /> {isPinned ? 'Pinned' : 'Pin'}
                                    </button>
                                </>
                            )}
                            {isForex && (
                                <button
                                    type="button"
                                    onClick={() => onDownloadDataset(model.id, model.name)}
                                    className="h-7 px-2 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                                >
                                    <Database className="w-3 h-3" /> Dataset
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                            {!isForex && (
                                <button
                                    type="button"
                                    disabled={isRetraining}
                                    onClick={() => onQuickRetrain(model.id)}
                                    className="h-7 px-2 rounded-lg bg-purple-500/12 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 disabled:opacity-40 active:scale-95 cursor-pointer"
                                >
                                    <RotateCcw className={`w-3 h-3 ${isRetraining ? 'animate-spin' : ''}`} />
                                    <span>Retrain</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setExpandedHistoryId(isHistoryOpen ? null : model.id)}
                                className={`h-7 px-2 rounded-lg border text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 active:scale-95 cursor-pointer ${
                                    isHistoryOpen
                                        ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40'
                                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.1]'
                                }`}
                            >
                                <span>v{model.versions.length}</span>
                                {isHistoryOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                        </div>
                    </div>
                </div>

                {/* Inline Expandable Version History */}
                {isHistoryOpen && (
                    <div className="p-2.5 space-y-1.5 bg-slate-50 dark:bg-[#050810] border-t border-slate-200 dark:border-white/[0.08]">
                        {model.versions.map((v) => {
                            const isActiveVer = v.id === model.activeVersionId;
                            const verReady = String(v.status).toLowerCase() === 'ready';
                            return (
                                <div
                                    key={v.id}
                                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08]"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono font-bold text-[11px] text-slate-900 dark:text-white">
                                                v{v.version?.toFixed(1) || '1.0'}
                                            </span>
                                            {isActiveVer && (
                                                <span className="text-[8.5px] font-mono font-extrabold bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 px-1.5 py-[1px] rounded border border-cyan-500/30">
                                                    ACTIVE
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                            {v.description || 'No notes'}
                                        </p>
                                    </div>
                                    {verReady && !isActiveVer ? (
                                        <button
                                            type="button"
                                            onClick={() => onSetActiveVersion(model.id, v.id)}
                                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-mono font-bold uppercase shrink-0 cursor-pointer"
                                        >
                                            Activate
                                        </button>
                                    ) : (
                                        <span className="text-[9.5px] font-mono text-slate-400 shrink-0">
                                            {new Date(v.uploadDate || Date.now()).toLocaleDateString()}
                                        </span>
                                    )}
                                </div>
                            );
                        })}

                        <button
                            type="button"
                            onClick={() => onUploadVersion(model)}
                            className="w-full py-2 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-[10.5px] font-mono font-bold text-slate-600 dark:text-slate-300 active:scale-95 cursor-pointer"
                        >
                            + Upload New Version
                        </button>
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="h-full flex flex-col bg-slate-100 dark:bg-[#05070B] overflow-hidden relative">
            {/* Slim Pro SaaS Top Command Header */}
            <div className="shrink-0 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] px-2.5 pt-2 pb-1.5 space-y-1.5 z-20">
                {/* Row 1: Identity + Primary Quick Triggers */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/35 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Cpu className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-[12px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate leading-tight">
                                ML Model Registry
                            </h2>
                            <div className="flex items-center gap-1 text-[9px] font-mono leading-none mt-0.5">
                                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                    {telemetry.ready}/{models.length} Ready
                                </span>
                                {activeJobs.length > 0 && (
                                    <span className="px-1 py-[1px] rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold">
                                        {activeJobs.length} Running
                                    </span>
                                )}
                                {pinnedModel && (
                                    <span className="px-1 py-[1px] rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-bold truncate max-w-[85px]">
                                        ★ {pinnedModel.model_name}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={isRefreshing}
                            aria-label="Sync Registry"
                            className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                            type="button"
                            onClick={onTriggerFolderUpload}
                            disabled={isUploadingFolder}
                            aria-label="Upload Model Folder"
                            title="Upload Model Folder"
                            className="h-7 px-1.5 rounded-lg bg-indigo-500/12 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 disabled:opacity-50 cursor-pointer"
                        >
                            <FolderUp className={`w-3 h-3 shrink-0 ${isUploadingFolder ? 'animate-pulse' : ''}`} />
                            <span>{isUploadingFolder ? '...' : 'Folder'}</span>
                        </button>
                        <button
                            type="button"
                            onClick={onOpenCompare}
                            className="h-7 px-1.5 rounded-lg bg-cyan-500/12 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                        >
                            <GitCompare className="w-3 h-3 shrink-0" />
                            <span>Matrix</span>
                        </button>
                        <button
                            type="button"
                            onClick={onOpenNewModel}
                            className="h-7 px-2 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 text-white text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 shadow-sm active:scale-95 cursor-pointer"
                        >
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>New</span>
                        </button>
                    </div>
                </div>

                {/* Row 2: Search + Sort/Upload Trigger (visible on Fleet & Matrix tabs) */}
                {(activeTab === 'fleet' || activeTab === 'matrix') && (
                    <>
                        <div className="flex items-center gap-1.5">
                            <div className="relative flex-1 min-w-0">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => onSearchChange(e.target.value)}
                                    placeholder="Search model, pair, algo, feature..."
                                    className="w-full h-8 pl-8 pr-7 text-[11px] rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => onSearchChange('')}
                                        aria-label="Clear search"
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setSortSheetOpen(true)}
                                className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 text-[10px] font-mono font-bold inline-flex items-center gap-1 shrink-0 active:scale-95 cursor-pointer"
                            >
                                <ArrowUpDown className="w-3 h-3 text-cyan-500" />
                                <span>Sort</span>
                            </button>
                        </div>

                        {/* Row 3: Swipeable Filter Pills */}
                        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar pb-0.5">
                            {FILTER_OPTIONS.map((opt) => {
                                const active = activeFilter === opt.key;
                                return (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => onFilterChange(opt.key)}
                                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                            active
                                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                                                : 'bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.07]'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>

            {/* Scrollable Viewport */}
            <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2.5 custom-scrollbar"
            >
                {activeTab === 'fleet' && (
                    <>
                        {/* Compact Active Jobs Alert Banner if running */}
                        {activeJobs.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setActiveTab('jobs')}
                                className="w-full p-2.5 rounded-xl bg-cyan-500/12 border border-cyan-500/35 flex items-center justify-between gap-2 text-left active:scale-[0.99] cursor-pointer"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Cpu className="w-4 h-4 text-cyan-500 animate-spin shrink-0" />
                                    <div className="min-w-0">
                                        <p className="text-[11px] font-mono font-extrabold text-cyan-700 dark:text-cyan-300 truncate">
                                            {activeJobs.length} Active Training {activeJobs.length === 1 ? 'Job' : 'Jobs'}
                                        </p>
                                        <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                            {activeJobs[0]?.symbol} · {activeJobs[0]?.algorithm} ({Math.round(activeJobs[0]?.progress || 0)}%)
                                        </p>
                                    </div>
                                </div>
                                <span className="text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-300 shrink-0">
                                    Manage →
                                </span>
                            </button>
                        )}

                        {isLoading ? (
                            <div className="space-y-2.5 py-2">
                                {[1, 2, 3].map((n) => (
                                    <div
                                        key={n}
                                        className="h-44 rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] animate-pulse"
                                    />
                                ))}
                            </div>
                        ) : filteredModels.length === 0 ? (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-dashed border-slate-300 dark:border-white/15 p-8 text-center space-y-2.5">
                                <Cpu className="w-8 h-8 text-slate-400 mx-auto opacity-60" />
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                    {models.length === 0 ? 'No models registered yet.' : 'No models match your filter.'}
                                </p>
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    {models.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onSearchChange('');
                                                onFilterChange('all');
                                            }}
                                            className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 cursor-pointer"
                                        >
                                            Reset Filters
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={onTriggerFolderUpload}
                                        disabled={isUploadingFolder}
                                        className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/35 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                    >
                                        <FolderUp className="w-3.5 h-3.5" />
                                        {isUploadingFolder ? 'Uploading...' : 'Upload Folder'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onOpenNewModel}
                                        className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold bg-gradient-to-r from-cyan-600 to-indigo-600 text-white cursor-pointer"
                                    >
                                        + Initialize Model
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between px-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    <span>Showing {filteredModels.length} of {models.length}</span>
                                    <span className="truncate max-w-[170px]">{currentSortLabel}</span>
                                </div>
                                {filteredModels.map((m) => renderModelCard(m))}

                                {/* Quick Deploy Custom Model & Direct Folder Upload CTAs */}
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={onTriggerFolderUpload}
                                        disabled={isUploadingFolder}
                                        className="p-3.5 rounded-2xl border-2 border-dashed border-indigo-400/40 dark:border-indigo-500/30 bg-indigo-500/5 flex items-center justify-center gap-2 text-indigo-700 dark:text-indigo-300 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                                    >
                                        <FolderUp className="w-4 h-4 shrink-0" />
                                        <div className="text-left min-w-0">
                                            <p className="text-[11px] font-bold truncate">{isUploadingFolder ? 'Uploading...' : 'Upload Folder'}</p>
                                            <p className="text-[9.5px] opacity-75 truncate">Direct Sync</p>
                                        </div>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onOpenNewModel}
                                        className="p-3.5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 bg-white/60 dark:bg-[#0B1120]/60 flex items-center justify-center gap-2 text-slate-600 dark:text-slate-300 active:scale-[0.98] cursor-pointer"
                                    >
                                        <Plus className="w-4 h-4 text-cyan-500 shrink-0" />
                                        <div className="text-left min-w-0">
                                            <p className="text-[11px] font-bold truncate">Custom Model</p>
                                            <p className="text-[9.5px] text-slate-500 truncate">.pkl/.h5/.onnx</p>
                                        </div>
                                    </button>
                                </div>
                            </>
                        )}
                    </>
                )}

                {activeTab === 'matrix' && (
                    <div className="space-y-2">
                        {filteredModels.length === 0 ? (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-dashed border-slate-300 dark:border-white/15 p-8 text-center space-y-2">
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                    No models match your current filter.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onSearchChange('');
                                        onFilterChange('all');
                                    }}
                                    className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 cursor-pointer"
                                >
                                    Reset Filters
                                </button>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between px-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    <span>Quant Matrix ({filteredModels.length}) · Swipe horizontally →</span>
                                </div>
                                <RegistryTableView
                                    models={filteredModels}
                                    compareMap={compareMap}
                                    championId={telemetry.championModel?.model_id}
                                    pinnedModelId={pinnedModel?.model_id}
                                    retrainingId={retrainingModelId}
                                    onInspect={onInspect}
                                    onGenerateSignal={onOpenSignal}
                                    onPinToggle={onPinToggle}
                                    onDeploy={onDeploy}
                                    onQuickRetrain={onQuickRetrain}
                                    onDownloadDataset={onDownloadDataset}
                                    onDelete={onDeleteModel}
                                />
                            </>
                        )}
                    </div>
                )}

                {activeTab === 'jobs' && (
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between px-0.5">
                            <h3 className="text-[11px] font-mono font-extrabold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                                <Cpu className={`w-3.5 h-3.5 ${activeJobs.length > 0 ? 'animate-spin' : ''}`} />
                                Celery Training Queue ({activeJobs.length})
                            </h3>
                            <button
                                type="button"
                                onClick={onRefresh}
                                className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 cursor-pointer"
                            >
                                <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} /> Sync
                            </button>
                        </div>

                        {activeJobs.length === 0 ? (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-8 text-center space-y-2">
                                <Activity className="w-8 h-8 text-emerald-500 mx-auto opacity-75" />
                                <p className="text-xs font-bold text-slate-800 dark:text-white">All Workers Idle &amp; Nominal</p>
                                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                    Active, paused, or queued Celery training jobs will appear here in real time.
                                </p>
                            </div>
                        ) : (
                            activeJobs.map((job) => {
                                const pct = Math.min(100, Math.max(0, job.progress || 0));
                                return (
                                    <div
                                        key={job.id}
                                        className="rounded-2xl bg-white dark:bg-[#0B1120] border border-cyan-500/30 p-3 space-y-2.5 shadow-sm"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                                                    {job.symbol}
                                                </span>
                                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 text-[9px] font-mono font-bold uppercase">
                                                    {job.algorithm}
                                                </span>
                                            </div>
                                            <span className="text-xs font-mono font-extrabold text-cyan-600 dark:text-cyan-400 shrink-0">
                                                {pct.toFixed(0)}%
                                            </span>
                                        </div>

                                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                            <div
                                                className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 rounded-full transition-all duration-300"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>

                                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                            {job.logs && job.logs.length > 0 ? job.logs[job.logs.length - 1] : 'Initializing...'}
                                        </p>

                                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                            {String(job.algorithm || '').includes('-RL') && (
                                                <button
                                                    type="button"
                                                    onClick={() => onVisualizeJob(job)}
                                                    className="flex-1 h-8 px-2.5 rounded-xl bg-cyan-500/12 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold cursor-pointer"
                                                >
                                                    RL Visualizer
                                                </button>
                                            )}
                                            {job.status === 'PAUSED' || job.status === 'FAILED' ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onResumeJob(job.id)}
                                                    className="flex-1 h-8 px-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold cursor-pointer"
                                                >
                                                    {job.status === 'FAILED' ? 'Retry' : 'Resume'}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => onPauseJob(job.id)}
                                                    className="flex-1 h-8 px-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold cursor-pointer"
                                                >
                                                    Pause
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => onCancelJob(job.id)}
                                                className="flex-1 h-8 px-2.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[10px] font-mono font-bold cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {activeTab === 'stats' && (
                    <div className="space-y-2.5">
                        {/* 2x2 Quant Fleet KPI Grid */}
                        <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-[9px] font-mono font-bold uppercase text-slate-400">Model Fleet</span>
                                    <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
                                </div>
                                <div className="flex items-baseline gap-1.5">
                                    <span className="text-xl font-mono font-black text-slate-900 dark:text-white">
                                        {telemetry.ready}
                                    </span>
                                    <span className="text-[11px] font-mono text-slate-400">/ {models.length}</span>
                                </div>
                                <div className="flex flex-wrap gap-1 mt-1.5 text-[9px] font-mono font-bold">
                                    {telemetry.processing > 0 && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300">
                                            {telemetry.processing} Proc
                                        </span>
                                    )}
                                    {telemetry.error > 0 && (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300">
                                            {telemetry.error} Err
                                        </span>
                                    )}
                                    {telemetry.processing === 0 && telemetry.error === 0 && (
                                        <span className="text-emerald-600 dark:text-emerald-400">Nominal</span>
                                    )}
                                </div>
                            </div>

                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-[9px] font-mono font-bold uppercase text-slate-400">Avg Acc / Lat</span>
                                    <Activity className="w-3.5 h-3.5 text-purple-500" />
                                </div>
                                <div className="text-xl font-mono font-black text-indigo-600 dark:text-indigo-400">
                                    {telemetry.avgAccuracyPct !== null ? `${telemetry.avgAccuracyPct.toFixed(1)}%` : '--'}
                                </div>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                                    Latency: {telemetry.avgLatencyMs !== null ? `${Math.round(telemetry.avgLatencyMs)} ms` : '--'}
                                </p>
                            </div>
                        </div>

                        {/* Champion OOS Alpha Card */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-amber-500/25 p-3.5">
                            <div className="flex items-center justify-between mb-1.5">
                                <span className="text-[10px] font-mono font-bold uppercase text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                    <Trophy className="w-3.5 h-3.5" /> Champion OOS Alpha
                                </span>
                                {telemetry.championModel?.win_rate != null && (
                                    <span className="text-[10px] font-mono font-bold text-cyan-600 dark:text-cyan-300">
                                        {telemetry.championModel.win_rate.toFixed(1)}% WR
                                    </span>
                                )}
                            </div>
                            {telemetry.championModel ? (
                                <div className="flex items-baseline justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                            {telemetry.championModel.name}
                                        </p>
                                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                            {telemetry.championModel.algorithm}
                                        </p>
                                    </div>
                                    <span
                                        className={`text-xl font-mono font-black shrink-0 ${
                                            (telemetry.championModel.profit_pct ?? 0) >= 0
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {(telemetry.championModel.profit_pct ?? 0) >= 0 ? '+' : ''}
                                        {(telemetry.championModel.profit_pct ?? 0).toFixed(2)}%
                                    </span>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Run post-training backtest or OOS replay to rank models.
                                </p>
                            )}
                        </div>

                        {/* Manual Trade AI Filter Pin Card */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-emerald-500/25 p-3.5">
                            <div className="flex items-center justify-between mb-1.5">
                                <span className="text-[10px] font-mono font-bold uppercase text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                    <Target className="w-3.5 h-3.5" /> Manual Trade AI Filter
                                </span>
                                {pinnedModel && (
                                    <button
                                        type="button"
                                        onClick={onUnpinModel}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[10px] font-mono font-bold cursor-pointer"
                                    >
                                        <PinOff className="w-3 h-3" /> Unpin
                                    </button>
                                )}
                            </div>
                            {pinnedModel ? (
                                <div>
                                    <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                                        <Pin className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate">{pinnedModel.model_name}</span>
                                    </p>
                                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                                        {pinnedModel.algorithm} · Min Conf {(pinnedModel.min_confidence * 100).toFixed(0)}%
                                    </p>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Not pinned. Tap Pin on any Ready model to filter live manual entries.
                                </p>
                            )}
                        </div>

                        {/* MLOps Quick Actions Grid */}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                                type="button"
                                onClick={onOpenCompare}
                                className="p-3 rounded-2xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                            >
                                <GitCompare className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">Compare Matrix</p>
                                    <p className="text-[9.5px] opacity-75">Rank &amp; Replay</p>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={onTriggerFolderUpload}
                                disabled={isUploadingFolder}
                                className="p-3 rounded-2xl bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 flex items-center gap-2 text-left active:scale-95 disabled:opacity-50 cursor-pointer"
                            >
                                <FolderUp className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">
                                        {isUploadingFolder ? 'Uploading...' : 'Upload Folder'}
                                    </p>
                                    <p className="text-[9.5px] opacity-75">Batch Sync</p>
                                </div>
                            </button>
                            <button
                                type="button"
                                onClick={onOpenNewModel}
                                className="col-span-2 p-3 rounded-2xl bg-gradient-to-r from-cyan-600 to-indigo-600 text-white flex items-center justify-center gap-2 text-xs font-mono font-extrabold uppercase tracking-wider shadow-md active:scale-[0.98] cursor-pointer"
                            >
                                <Plus className="w-4 h-4" /> Initialize New Model
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* 4-Tab Thumb-Zone Bottom Dock */}
            <div className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]">
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            { id: 'fleet', label: 'Fleet', icon: LayoutGrid, badge: filteredModels.length },
                            { id: 'matrix', label: 'Matrix', icon: List },
                            { id: 'jobs', label: 'Jobs', icon: Cpu, badge: activeJobs.length > 0 ? activeJobs.length : undefined },
                            { id: 'stats', label: 'Telemetry', icon: BarChart3 },
                        ] as { id: MobileRegistryTab; label: string; icon: any; badge?: number }[]
                    ).map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors active:scale-95 cursor-pointer ${
                                    active
                                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                {tab.badge !== undefined && (
                                    <span
                                        className={`absolute top-1 right-2 px-1 rounded text-[8px] font-mono font-extrabold leading-tight ${
                                            tab.id === 'jobs'
                                                ? 'bg-amber-500/25 text-amber-600 dark:text-amber-300'
                                                : 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                                        }`}
                                    >
                                        {tab.badge}
                                    </span>
                                )}
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="text-[9.5px] font-mono font-bold leading-none">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Frosted-Glass Sort & Quick-Upload Bottom Sheet */}
            {sortSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[99980] flex flex-col justify-end">
                        <div
                            className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/60"
                            onClick={() => setSortSheetOpen(false)}
                        />
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="cosmo-phone-glass-sheet relative w-full max-h-[80dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-[0_-16px_48px_rgba(0,0,0,0.7)] flex flex-col overflow-hidden"
                        >
                            <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25 mx-auto mb-2" />
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                                        <ArrowUpDown className="w-3.5 h-3.5 text-cyan-500" />
                                        Sort &amp; Registry Tools
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={() => setSortSheetOpen(false)}
                                        className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                                <div className="space-y-1.5">
                                    {SORT_OPTIONS.map((opt) => {
                                        const active = sortBy === opt.key;
                                        return (
                                            <button
                                                key={opt.key}
                                                type="button"
                                                onClick={() => {
                                                    onSortChange(opt.key);
                                                    setSortSheetOpen(false);
                                                }}
                                                className={`w-full px-3 py-2.5 rounded-xl border text-left text-xs font-mono font-bold flex items-center justify-between cursor-pointer ${
                                                    active
                                                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                                        : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                <span>{opt.label}</span>
                                                {active && <span className="text-[10px]">ACTIVE</span>}
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.08]">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSortSheetOpen(false);
                                            onTriggerFolderUpload();
                                        }}
                                        disabled={isUploadingFolder}
                                        className="p-2.5 rounded-xl bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-mono font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        <FolderUp className="w-3.5 h-3.5" />
                                        Upload Folder
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSortSheetOpen(false);
                                            onOpenCompare();
                                        }}
                                        className="p-2.5 rounded-xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[11px] font-mono font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        <GitCompare className="w-3.5 h-3.5" />
                                        Compare Matrix
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* Frosted-Glass Per-Model Full Action Sheet */}
            {liveActionModel &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[99980] flex flex-col justify-end">
                        <div
                            className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/60"
                            onClick={() => setActionSheetModel(null)}
                        />
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="cosmo-phone-glass-sheet relative w-full max-h-[82dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-[0_-16px_48px_rgba(0,0,0,0.7)] flex flex-col overflow-hidden"
                        >
                            <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25 mx-auto mb-2" />
                                <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <h3 className="text-xs font-mono font-extrabold text-slate-900 dark:text-white truncate">
                                            {liveActionModel.name}
                                        </h3>
                                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                            {liveActionModel.modelType} · {liveActionModel.versions.length} versions
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setActionSheetModel(null)}
                                        className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onInspect(m.id, m.name, 'explain');
                                        }}
                                        className="p-2.5 rounded-xl bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Sparkles className="w-3.5 h-3.5 shrink-0" /> Explainability
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onInspect(m.id, m.name, 'optuna');
                                        }}
                                        className="p-2.5 rounded-xl bg-purple-500/12 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Layers className="w-3.5 h-3.5 shrink-0" /> Optuna Trials
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onRetrainStudio(m.id);
                                        }}
                                        className="p-2.5 rounded-xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Cpu className="w-3.5 h-3.5 shrink-0" /> Open Studio
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onUploadVersion(m);
                                        }}
                                        className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Plus className="w-3.5 h-3.5 shrink-0" /> Upload Version
                                    </button>
                                    <button
                                        type="button"
                                        disabled={
                                            String(
                                                (liveActionModel.versions.find((v) => v.id === liveActionModel.activeVersionId) ||
                                                    liveActionModel.versions[0])?.status || '',
                                            ).toLowerCase() !== 'ready'
                                        }
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onDownloadModel(m.id, m.name);
                                        }}
                                        className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-700 dark:text-cyan-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                                    >
                                        <Download className="w-3.5 h-3.5 shrink-0" /> Model (.zip)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const m = liveActionModel;
                                            setActionSheetModel(null);
                                            onDownloadDataset(m.id, m.name);
                                        }}
                                        className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Database className="w-3.5 h-3.5 shrink-0" /> Dataset (.csv)
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        const m = liveActionModel;
                                        setActionSheetModel(null);
                                        onDeleteModel(m);
                                    }}
                                    className="w-full p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-mono font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                    <Trash2 className="w-3.5 h-3.5" /> Delete Model Permanently
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </div>
    );
};

export default MobileMLRegistryShell;
