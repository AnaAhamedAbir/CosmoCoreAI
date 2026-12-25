import React from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    Bookmark,
    BrainCircuit,
    ChevronLeft,
    ChevronRight,
    Cpu,
    Database,
    GitCompare,
    Globe,
    Pause,
    Play,
    Rocket,
    Settings,
    SlidersHorizontal,
    Terminal,
    X,
    XCircle,
} from 'lucide-react';
import { WorkerQueueEtaBanner } from '@/components/ml/WorkerQueueEtaBanner';

export type StudioMobileStage = 'core' | 'neural' | 'data';

export interface MobileStudioTelemetryChip {
    label: string;
    value: string;
    toneClass?: string;
}

interface MobileStudioHeaderProps {
    variant: 'crypto' | 'forex';
    title: string;
    statusLabel: string;
    statusTone: 'training' | 'retrain' | 'ready';
    progressPct?: number | null;
    hasJob: boolean;
    onOpenConsole: () => void;
    onOpenTools: () => void;
    chips: MobileStudioTelemetryChip[];
    showWorkerEta?: boolean;
    isTraining: boolean;
}

export const MobileStudioHeader: React.FC<MobileStudioHeaderProps> = ({
    variant,
    title,
    statusLabel,
    statusTone,
    progressPct,
    hasJob,
    onOpenConsole,
    onOpenTools,
    chips,
    showWorkerEta = false,
    isTraining,
}) => {
    const isCrypto = variant === 'crypto';
    const statusCls =
        statusTone === 'training'
            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
            : statusTone === 'retrain'
                ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                : isCrypto
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                    : 'bg-teal-500/15 text-teal-600 dark:text-teal-300 border-teal-500/35';

    return (
        <div className="cosmo-studio-mobile-top shrink-0 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] px-2.5 pt-1.5 pb-1.5 space-y-1.5 z-20">
            {/* Row 1: Compact Identity + Live Status + Console/Tools Triggers */}
            <div className="flex items-center justify-between gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                    <div
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                            isCrypto
                                ? 'bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border-cyan-500/35 text-cyan-500 dark:text-cyan-400'
                                : 'bg-gradient-to-br from-teal-500/20 to-emerald-500/20 border-teal-500/35 text-teal-600 dark:text-teal-400'
                        }`}
                    >
                        {isCrypto ? <BrainCircuit className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-[11.5px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate leading-tight">
                            {title}
                        </h2>
                        <div className="flex items-center gap-1 mt-[1px]">
                            <span className={`px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase border leading-none ${statusCls}`}>
                                {statusLabel}
                            </span>
                            {showWorkerEta && (
                                <WorkerQueueEtaBanner isTraining={isTraining} compact />
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {hasJob && (
                        <button
                            type="button"
                            onClick={onOpenConsole}
                            className={`h-7 px-2 rounded-lg text-[9.5px] font-mono font-bold uppercase inline-flex items-center gap-1 border cursor-pointer active:scale-95 ${
                                isCrypto
                                    ? 'bg-cyan-500/12 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                    : 'bg-teal-500/12 border-teal-500/35 text-teal-700 dark:text-teal-300'
                            }`}
                        >
                            <Terminal className="w-3 h-3 shrink-0" />
                            <span>{Math.floor(progressPct || 0)}%</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onOpenTools}
                        aria-label="Open Studio Pro Tools"
                        className="h-7 px-2 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                        <SlidersHorizontal className="w-3 h-3 shrink-0" />
                        <span>Pro</span>
                    </button>
                </div>
            </div>

            {/* Row 2: Swipeable Pipeline Spec Chips */}
            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                {chips.map((c) => (
                    <span
                        key={c.label}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-[3px] rounded-lg bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-[9.5px] font-mono whitespace-nowrap"
                    >
                        <span className="text-slate-400 dark:text-slate-500 uppercase text-[8.5px] font-bold">
                            {c.label}
                        </span>
                        <span className={`font-bold ${c.toneClass || 'text-slate-800 dark:text-slate-100'}`}>
                            {c.value}
                        </span>
                    </span>
                ))}
            </div>
        </div>
    );
};

interface MobileStudioBottomDockProps {
    variant: 'crypto' | 'forex';
    activeStage: StudioMobileStage;
    onSelectStage: (stage: StudioMobileStage) => void;
    featureCount: number;
    dataLabel: string;
    isTraining: boolean;
    isPaused?: boolean;
    isRetrainMode?: boolean;
    isLaunchDisabled?: boolean;
    onLaunch: () => void;
    onOpenConsole: () => void;
    onPauseJob?: () => void;
    onResumeJob?: () => void;
    onStopJob: () => void;
    onOpenTools: () => void;
}

export const MobileStudioBottomDock: React.FC<MobileStudioBottomDockProps> = ({
    variant,
    activeStage,
    onSelectStage,
    featureCount,
    dataLabel,
    isTraining,
    isPaused = false,
    isRetrainMode = false,
    isLaunchDisabled = false,
    onLaunch,
    onOpenConsole,
    onPauseJob,
    onResumeJob,
    onStopJob,
    onOpenTools,
}) => {
    const isCrypto = variant === 'crypto';
    const prevStageMap: Record<StudioMobileStage, { id: StudioMobileStage; label: string } | null> = {
        core: null,
        neural: { id: 'core', label: 'Core' },
        data: { id: 'neural', label: 'Neural' },
    };
    const nextStageMap: Record<StudioMobileStage, { id: StudioMobileStage; label: string } | null> = {
        core: { id: 'neural', label: '02 · Neural' },
        neural: { id: 'data', label: `03 · ${dataLabel}` },
        data: null,
    };
    const prevStage = prevStageMap[activeStage];
    const nextStage = nextStageMap[activeStage];
    const isFinalStage = activeStage === 'data';

    return (
        <div className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] space-y-1.5">
            {/* Smart Step-by-Step Action Strip: Next on Stages 1-2, Launch ONLY on Final Stage 3 (or Live Console + Stop while training) */}
            <div className="flex items-center gap-1.5">
                {!isTraining && !isPaused ? (
                    <>
                        {prevStage && (
                            <button
                                type="button"
                                onClick={() => onSelectStage(prevStage.id)}
                                className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[10px] font-mono font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer active:scale-95"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>{prevStage.label}</span>
                            </button>
                        )}
                        {!isFinalStage && nextStage ? (
                            <button
                                type="button"
                                onClick={() => onSelectStage(nextStage.id)}
                                className={`flex-1 h-9 px-3 rounded-xl text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-colors cursor-pointer ${
                                    isCrypto
                                        ? 'bg-gradient-to-r from-cyan-600/90 to-indigo-600/90 text-white border border-cyan-400/30'
                                        : 'bg-gradient-to-r from-teal-600/90 to-emerald-600/90 text-white border border-teal-400/30'
                                }`}
                            >
                                <span>Continue to {nextStage.label}</span>
                                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onLaunch}
                                disabled={isLaunchDisabled}
                                className={`flex-1 h-9 px-3 rounded-xl text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] transition-colors cursor-pointer ${
                                    isLaunchDisabled
                                        ? 'opacity-50 cursor-not-allowed bg-slate-200 dark:bg-slate-800 text-slate-500'
                                        : isRetrainMode
                                            ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white border border-purple-400/30'
                                            : isCrypto
                                                ? 'bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 text-white border border-cyan-400/30'
                                                : 'bg-gradient-to-r from-teal-600 via-cyan-600 to-indigo-600 text-white border border-teal-400/30'
                                }`}
                            >
                                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                                <span className="truncate">
                                    {isRetrainMode ? 'Launch Fine-Tune' : isCrypto ? 'Launch Training' : 'Launch TradFi'}
                                </span>
                            </button>
                        )}
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            onClick={onOpenConsole}
                            className={`flex-1 h-9 px-2.5 rounded-xl text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 border cursor-pointer active:scale-95 ${
                                isCrypto
                                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/35'
                                    : 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/35'
                            }`}
                        >
                            <Activity className="w-3.5 h-3.5 shrink-0" />
                            <span>Console</span>
                        </button>
                        {isPaused && onResumeJob ? (
                            <button
                                type="button"
                                onClick={onResumeJob}
                                className="flex-1 h-9 px-2.5 rounded-xl text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 cursor-pointer active:scale-95"
                            >
                                <Play className="w-3.5 h-3.5 shrink-0 fill-current" />
                                <span>Resume</span>
                            </button>
                        ) : !isPaused && onPauseJob ? (
                            <button
                                type="button"
                                onClick={onPauseJob}
                                className="flex-1 h-9 px-2.5 rounded-xl text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 cursor-pointer active:scale-95"
                            >
                                <Pause className="w-3.5 h-3.5 shrink-0" />
                                <span>Pause</span>
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={onStopJob}
                            className="flex-1 h-9 px-2.5 rounded-xl text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/35 cursor-pointer active:scale-95"
                        >
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Stop</span>
                        </button>
                    </>
                )}
            </div>

            {/* 4-Tab Thumb Navigation */}
            <div className="grid grid-cols-4 items-center gap-1.5">
                {(
                    [
                        { id: 'core', label: '01 Core', icon: Settings },
                        { id: 'neural', label: '02 Neural', icon: Cpu },
                        { id: 'data', label: `03 ${dataLabel}`, icon: Database, badge: featureCount },
                    ] as { id: StudioMobileStage; label: string; icon: any; badge?: number }[]
                ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeStage === tab.id;
                    const activeCls = isCrypto
                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                        : 'bg-teal-500/15 border-teal-500/35 text-teal-700 dark:text-teal-300';
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => onSelectStage(tab.id)}
                            className={`relative h-10 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors active:scale-95 cursor-pointer ${
                                active
                                    ? activeCls
                                    : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                            }`}
                        >
                            {tab.badge !== undefined && tab.badge > 0 && (
                                <span className="absolute top-0.5 right-1.5 px-1 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 text-[8px] font-mono font-extrabold leading-tight">
                                    {tab.badge}
                                </span>
                            )}
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-[9px] font-mono font-bold leading-none truncate max-w-full px-0.5">
                                {tab.label}
                            </span>
                        </button>
                    );
                })}

                <button
                    type="button"
                    onClick={onOpenTools}
                    className="h-10 rounded-xl flex flex-col items-center justify-center gap-0.5 border bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400 active:scale-95 cursor-pointer"
                >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[9px] font-mono font-bold leading-none">Tools</span>
                </button>
            </div>
        </div>
    );
};

interface MobileStudioToolsSheetProps {
    isOpen: boolean;
    onClose: () => void;
    variant: 'crypto' | 'forex';
    chips: MobileStudioTelemetryChip[];
    hasJob: boolean;
    progressPct?: number | null;
    onOpenConsole: () => void;
    onOpenCompare?: () => void;
    onOpenPresets?: () => void;
    onOpenDeploy?: () => void;
    onOpenVisualizer?: () => void;
    onOpenChart?: () => void;
}

export const MobileStudioToolsSheet: React.FC<MobileStudioToolsSheetProps> = ({
    isOpen,
    onClose,
    variant,
    chips,
    hasJob,
    progressPct,
    onOpenConsole,
    onOpenCompare,
    onOpenPresets,
    onOpenDeploy,
    onOpenVisualizer,
    onOpenChart,
}) => {
    if (!isOpen || typeof document === 'undefined') return null;

    const isCrypto = variant === 'crypto';

    return createPortal(
        <div className="fixed inset-0 z-[99980] flex flex-col justify-end">
            <div
                className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/60"
                onClick={onClose}
                aria-hidden="true"
            />
            <div
                className="cosmo-phone-glass-sheet relative w-full max-h-[80dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-[0_-16px_48px_rgba(0,0,0,0.7)] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                    <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25 mx-auto mb-2" />
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                                <SlidersHorizontal className={`w-3.5 h-3.5 ${isCrypto ? 'text-cyan-500' : 'text-teal-500'}`} />
                                <span>{isCrypto ? 'Crypto Studio Pro Tools' : 'Forex TradFi Pro Tools'}</span>
                            </h3>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                Pipeline Summary, Presets, Replay &amp; 1-Click Deployment
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close Studio Tools"
                            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {/* Pipeline Snapshot Grid */}
                    <div className="grid grid-cols-2 gap-1.5">
                        {chips.map((c) => (
                            <div
                                key={c.label}
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] font-mono"
                            >
                                <span className="text-[9px] uppercase text-slate-400 block">{c.label}</span>
                                <span className={`text-xs font-bold truncate block mt-0.5 ${c.toneClass || 'text-slate-900 dark:text-white'}`}>
                                    {c.value}
                                </span>
                            </div>
                        ))}
                    </div>

                    {/* Pro Action Buttons */}
                    <div className="grid grid-cols-2 gap-2">
                        {onOpenCompare && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenCompare();
                                }}
                                className="p-3 rounded-xl bg-cyan-500/12 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                            >
                                <GitCompare className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">Compare</p>
                                    <p className="text-[9.5px] opacity-75">Replay Models</p>
                                </div>
                            </button>
                        )}

                        {onOpenPresets && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenPresets();
                                }}
                                className="p-3 rounded-xl bg-indigo-500/12 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                            >
                                <Bookmark className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">Presets</p>
                                    <p className="text-[9.5px] opacity-75">Save / Clone</p>
                                </div>
                            </button>
                        )}

                        {onOpenDeploy && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenDeploy();
                                }}
                                className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                            >
                                <Rocket className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">1-Click Deploy</p>
                                    <p className="text-[9.5px] opacity-75">Live Bot Engine</p>
                                </div>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onOpenConsole();
                            }}
                            className="p-3 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-800 dark:text-slate-200 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                        >
                            <Terminal className="w-4 h-4 shrink-0 text-cyan-500" />
                            <div>
                                <p className="text-[11px] font-mono font-bold">Live Console</p>
                                <p className="text-[9.5px] opacity-75">
                                    {hasJob ? `Progress ${Math.floor(progressPct || 0)}%` : 'View Output'}
                                </p>
                            </div>
                        </button>

                        {onOpenVisualizer && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenVisualizer();
                                }}
                                className={`${onOpenChart ? '' : 'col-span-2'} p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer`}
                            >
                                <Activity className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">Visualizer</p>
                                    <p className="text-[9.5px] opacity-75">Dataset / RL</p>
                                </div>
                            </button>
                        )}

                        {onOpenChart && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenChart();
                                }}
                                className="p-3 rounded-xl bg-purple-500/12 border border-purple-500/30 text-purple-700 dark:text-purple-300 flex items-center gap-2 text-left active:scale-95 cursor-pointer"
                            >
                                <Activity className="w-4 h-4 shrink-0" />
                                <div>
                                    <p className="text-[11px] font-mono font-bold">Live Chart</p>
                                    <p className="text-[9.5px] opacity-75">TV Mini Chart</p>
                                </div>
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
