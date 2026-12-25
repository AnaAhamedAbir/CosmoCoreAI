import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  FlaskConical,
  ListChecks,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import Button from '@/components/common/Button';
import { AppView } from '@/types';
import { getPathFromView } from '@/utils/routeUtils';
import { MODULE_OPTIONS } from './MissionModal';
import type {
  LiveSystemJob,
  TaskCategory,
  TaskCommandQuota,
  TraderTask,
} from '@/types/taskCommand';

export type MobileTaskTab = 'missions' | 'ops' | 'hud';
export type MobileMissionStatusFilter = 'all' | 'pending' | 'in_progress' | 'completed';
export type MobileOpsFilter = 'all' | 'live' | 'ml_training' | 'backtest' | 'bots_guards';

const MODULE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  MODULE_OPTIONS.map((m) => [m.value, m.label])
);

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 0) {
    const aheadMin = Math.ceil(-diffSec / 60);
    if (aheadMin < 60) return `in ${aheadMin}m`;
    const aheadHr = Math.ceil(aheadMin / 60);
    if (aheadHr < 24) return `in ${aheadHr}h`;
    return dt.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface MobileTaskCommandStats {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  activeMissions: number;
  overdue: number;
  pct: number;
  runningJobs: number;
  activeBots: number;
  activeMonitors: number;
  totalLiveOps: number;
}

export interface MobileTaskCommandShellProps {
  loading: boolean;
  loadError: string | null;
  wsConnected: boolean;
  missions: TraderTask[];
  filteredMissions: TraderTask[];
  liveJobs: LiveSystemJob[];
  filteredLiveJobs: LiveSystemJob[];
  quota: TaskCommandQuota;
  stats: MobileTaskCommandStats;
  missionFilter: MobileMissionStatusFilter;
  setMissionFilter: (f: MobileMissionStatusFilter) => void;
  categoryFilter: 'all' | TaskCategory;
  setCategoryFilter: (c: 'all' | TaskCategory) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  opsFilter: MobileOpsFilter;
  setOpsFilter: (f: MobileOpsFilter) => void;
  busyKey: string | null;
  onRefresh: () => void;
  onOpenCreateMission: () => void;
  onOpenEditMission: (task: TraderTask) => void;
  onToggleComplete: (task: TraderTask) => void;
  onCycleStatus: (task: TraderTask) => void;
  onDeleteMission: (task: TraderTask) => void;
  onClearCompleted: () => void;
  onOpenLinkedModule: (task: TraderTask) => void;
  onJobAction: (job: LiveSystemJob, action: 'pause' | 'resume' | 'cancel') => void;
  onOpenLiveJob: (job: LiveSystemJob) => void;
  onNavigatePath: (path: string) => void;
}

export const MobileTaskCommandShell: React.FC<MobileTaskCommandShellProps> = ({
  loading,
  loadError,
  wsConnected,
  missions,
  filteredMissions,
  liveJobs,
  filteredLiveJobs,
  quota,
  stats,
  missionFilter,
  setMissionFilter,
  categoryFilter,
  setCategoryFilter,
  searchQuery,
  setSearchQuery,
  opsFilter,
  setOpsFilter,
  busyKey,
  onRefresh,
  onOpenCreateMission,
  onOpenEditMission,
  onToggleComplete,
  onCycleStatus,
  onDeleteMission,
  onClearCompleted,
  onOpenLinkedModule,
  onJobAction,
  onOpenLiveJob,
  onNavigatePath,
}) => {
  const [activeTab, setActiveTab] = useState<MobileTaskTab>('missions');
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const pieData = useMemo(
    () => [
      { name: 'Completed', value: stats.completed },
      { name: 'Active', value: stats.activeMissions },
    ],
    [stats.completed, stats.activeMissions]
  );

  const categoryBreakdown = useMemo(() => {
    const counts: Record<TaskCategory, number> = {
      analysis: 0,
      execution: 0,
      research: 0,
      risk: 0,
      general: 0,
    };
    for (const m of missions) {
      if (counts[m.category] !== undefined) counts[m.category]++;
    }
    return counts;
  }, [missions]);

  return (
    <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
      {/* ── SLIM 2-ROW STICKY PHONE TASK COMMAND HEADER ── */}
      <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-b border-slate-200 dark:border-white/10">
        <div className="h-[2px] w-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400" />

        {/* Row 1: Title + WS Status + Quota + Refresh + New Mission */}
        <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-500/20 to-cyan-500/20 border border-indigo-500/35 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0">
              <ListChecks className="w-4 h-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                  Task Command
                </span>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-black border ${
                    wsConnected
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {wsConnected ? (
                    <>
                      <Wifi className="w-2.5 h-2.5" /> LIVE
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-2.5 h-2.5" /> SYNC
                    </>
                  )}
                </span>
              </div>
              <span className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                Missions {stats.activeMissions}
                {quota.max_active_missions !== null ? `/${quota.max_active_missions}` : '/∞'} •{' '}
                {quota.plan_tier.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95 disabled:opacity-50"
              aria-label="Refresh Task Command"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onOpenCreateMission}
              className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3 h-3" />
              <span>Mission</span>
            </button>
          </div>
        </div>

        {/* Row 2: Compact Live Telemetry Strip */}
        <div className="px-2.5 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar font-mono text-[9.5px]">
          <button
            type="button"
            onClick={() => setActiveTab('hud')}
            className="shrink-0 px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 font-black"
          >
            {stats.pct}% Done
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('missions')}
            className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 font-bold"
          >
            {stats.activeMissions} Active{stats.overdue > 0 ? ` (${stats.overdue} Overdue)` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ops')}
            className="shrink-0 px-2 py-0.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300 font-bold"
          >
            {stats.totalLiveOps} Live Ops
          </button>
        </div>
      </header>

      {/* ── SCROLLABLE TAB WORKSPACE BODY ── */}
      <main
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
      >
        {/* Honest Error Banner */}
        {loadError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-rose-500 text-xs min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="truncate">{loadError}</span>
            </div>
            <Button
              variant="secondary"
              onClick={onRefresh}
              className="text-[11px] py-1 px-2.5 rounded-lg shrink-0"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Initial Loading State */}
        {loading && missions.length === 0 && liveJobs.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2.5">
            <Loader2 className="w-7 h-7 animate-spin text-indigo-500" />
            <p className="text-xs font-mono text-center px-6">
              Loading your missions and live system operations...
            </p>
          </div>
        ) : (
          <>
            {/* ═══════════════════════════════════════════════════════════════
                TAB 1: MISSIONS (DB-Backed Trader Checklists & Shortcuts)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'missions' && (
              <div className="space-y-2.5">
                {/* Status Filter Bar + Clear Done */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 flex-1">
                    {(
                      [
                        { id: 'all', label: 'All', count: stats.total },
                        { id: 'pending', label: 'Pending', count: stats.pending },
                        { id: 'in_progress', label: 'Active', count: stats.inProgress },
                        { id: 'completed', label: 'Done', count: stats.completed },
                      ] as Array<{
                        id: MobileMissionStatusFilter;
                        label: string;
                        count: number;
                      }>
                    ).map((t) => {
                      const active = missionFilter === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setMissionFilter(t.id)}
                          className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-black flex items-center gap-1.5 border transition-colors ${
                            active
                              ? 'bg-indigo-500 text-white border-indigo-400 shadow-sm'
                              : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <span>{t.label}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded-full text-[9.5px] ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300'
                            }`}
                          >
                            {t.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {stats.completed > 0 && (
                    <button
                      type="button"
                      disabled={busyKey === 'clear_completed'}
                      onClick={onClearCompleted}
                      className="shrink-0 px-2 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-[10px] font-mono font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {/* Search + Category Filter Row */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search missions, symbols..."
                      className="w-full pl-8 pr-2.5 py-2 text-xs bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as 'all' | TaskCategory)}
                    className="shrink-0 px-2.5 py-2 text-xs font-mono font-bold bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-slate-200 outline-none focus:ring-1 focus:ring-indigo-500"
                    aria-label="Filter by category"
                  >
                    <option value="all">All Cat</option>
                    <option value="analysis">Analysis</option>
                    <option value="execution">Execution</option>
                    <option value="research">Research</option>
                    <option value="risk">Risk</option>
                    <option value="general">General</option>
                  </select>
                </div>

                {/* Mission Cards List */}
                {filteredMissions.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-3">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        {missions.length === 0
                          ? 'No Trader Missions Yet'
                          : 'No Missions Match Filter'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {missions.length === 0
                          ? 'Create your pre-market checklist, strategy review, or execution mission with symbol & module shortcuts.'
                          : 'Try clearing the search query or switching status/category filters.'}
                      </p>
                    </div>
                    {missions.length === 0 && (
                      <Button
                        variant="primary"
                        onClick={onOpenCreateMission}
                        className="rounded-xl text-xs py-2 px-4 inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" /> Create First Mission
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredMissions.map((task) => {
                      const isCompleted = task.status === 'completed';
                      const isInProgress = task.status === 'in_progress';
                      const isOverdue =
                        !isCompleted &&
                        Boolean(task.due_at) &&
                        new Date(task.due_at!).getTime() < Date.now();

                      const priorityBar =
                        task.priority === 'high'
                          ? 'bg-rose-500'
                          : task.priority === 'medium'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500';

                      return (
                        <div
                          key={task.id}
                          className={`relative p-3 rounded-2xl border shadow-sm transition-all ${
                            isCompleted
                              ? 'bg-white/65 dark:bg-[#070b14]/65 border-slate-200 dark:border-white/10 opacity-75'
                              : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10'
                          }`}
                        >
                          <div
                            className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${priorityBar}`}
                          />

                          <div className="flex items-start gap-2.5 pl-1.5">
                            {/* Complete Checkbox */}
                            <button
                              type="button"
                              disabled={busyKey === `mission_${task.id}`}
                              onClick={() => onToggleComplete(task)}
                              className={`mt-0.5 w-5 h-5 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all ${
                                isCompleted
                                  ? 'bg-indigo-500 border-indigo-500 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                              title={isCompleted ? 'Reopen mission' : 'Mark completed'}
                            >
                              {isCompleted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </button>

                            <div className="flex-1 min-w-0 space-y-1.5">
                              {/* Metadata Pills */}
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                                  {task.category}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onCycleStatus(task)}
                                  className={`text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded ${
                                    isCompleted
                                      ? 'bg-emerald-500/15 text-emerald-500'
                                      : isInProgress
                                      ? 'bg-sky-500/15 text-sky-500'
                                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                  }`}
                                  title="Tap to cycle status"
                                >
                                  {task.status.replace('_', ' ')}
                                </button>
                                <span
                                  className={`text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded ${
                                    task.priority === 'high'
                                      ? 'bg-rose-500/15 text-rose-500'
                                      : task.priority === 'medium'
                                      ? 'bg-amber-500/15 text-amber-500'
                                      : 'bg-emerald-500/15 text-emerald-500'
                                  }`}
                                >
                                  {task.priority}
                                </span>
                                {task.due_at && (
                                  <span
                                    className={`text-[9.5px] font-mono flex items-center gap-0.5 ${
                                      isOverdue ? 'text-rose-500 font-black' : 'text-slate-400'
                                    }`}
                                  >
                                    <Clock className="w-2.5 h-2.5" />
                                    {isOverdue ? 'Overdue · ' : ''}
                                    {formatRelativeTime(task.due_at)}
                                  </span>
                                )}
                              </div>

                              {/* Title */}
                              <p
                                className={`text-[13px] font-bold leading-snug ${
                                  isCompleted
                                    ? 'line-through text-slate-400'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {task.title}
                              </p>

                              {/* Notes */}
                              {task.notes && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-line line-clamp-2">
                                  {task.notes}
                                </p>
                              )}

                              {/* Footer: Linked Symbol/Module + Edit/Delete */}
                              <div className="pt-1.5 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  {task.linked_symbol && (
                                    <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200">
                                      {task.linked_symbol}
                                    </span>
                                  )}
                                  {(task.linked_symbol || task.linked_view) && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenLinkedModule(task)}
                                      className="inline-flex items-center gap-0.5 text-[10.5px] font-mono font-black text-indigo-600 dark:text-indigo-400"
                                    >
                                      <span>
                                        {task.linked_view
                                          ? MODULE_LABEL_MAP[task.linked_view] || task.linked_view
                                          : 'Live Market'}
                                      </span>
                                      <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenEditMission(task)}
                                    className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
                                    title="Edit mission"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyKey === `del_mission_${task.id}`}
                                    onClick={() => onDeleteMission(task)}
                                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500"
                                    title="Delete mission"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════
                TAB 2: LIVE OPS (ML Training, Backtests, Bots & Trade Guards)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'ops' && (
              <div className="space-y-2.5">
                {/* Source Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      { id: 'all', label: `All (${liveJobs.length})` },
                      { id: 'live', label: `Live (${stats.totalLiveOps})` },
                      { id: 'ml_training', label: 'ML Training' },
                      { id: 'backtest', label: 'Backtests' },
                      { id: 'bots_guards', label: 'Bots & Guards' },
                    ] as Array<{ id: MobileOpsFilter; label: string }>
                  ).map((f) => {
                    const active = opsFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setOpsFilter(f.id)}
                        className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[10.5px] font-mono font-black border transition-colors ${
                          active
                            ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                            : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                {filteredLiveJobs.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-3">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-slate-100 dark:bg-white/5 text-slate-400 flex items-center justify-center">
                      <Cpu className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        No Active System Operations
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Backtests, ML training jobs, trading bots, and active SL/TP trade guards appear here in real time.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => onNavigatePath(getPathFromView(AppView.BACKTESTER))}
                        className="rounded-xl text-xs py-1.5 px-3"
                      >
                        Backtester
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => onNavigatePath(getPathFromView(AppView.BOT_LAB))}
                        className="rounded-xl text-xs py-1.5 px-3"
                      >
                        Bot Lab
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredLiveJobs.map((job) => {
                      const isRunning = job.status === 'running' || job.status === 'active';
                      const isPending = job.status === 'pending';
                      const isPaused = job.status === 'paused';
                      const isDone = job.status === 'completed';

                      const SourceIcon =
                        job.source === 'ml_training'
                          ? Cpu
                          : job.source === 'backtest'
                          ? FlaskConical
                          : job.source === 'trade_monitor'
                          ? ShieldCheck
                          : Bot;

                      const statusBadgeCls = isRunning
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : isPending
                        ? 'bg-sky-500/15 text-sky-500'
                        : isPaused
                        ? 'bg-amber-500/15 text-amber-500'
                        : isDone
                        ? 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                        : 'bg-rose-500/15 text-rose-500';

                      return (
                        <div
                          key={job.job_key}
                          className="p-3 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 space-y-2.5 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-500 shrink-0">
                                <SourceIcon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                  {job.title}
                                </p>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                  {job.subtitle} · {formatRelativeTime(job.updated_at || job.created_at)}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase shrink-0 ${statusBadgeCls}`}
                            >
                              {isRunning && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              )}
                              {job.status}
                            </span>
                          </div>

                          {/* Progress Bar */}
                          {job.progress !== null && (isRunning || isPending || isPaused) && (
                            <div>
                              <div className="flex justify-between text-[9.5px] font-mono text-slate-400 mb-1">
                                <span>Progress</span>
                                <span>{job.progress.toFixed(1)}%</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 rounded-full transition-all duration-300"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, job.progress))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          {/* Metrics & Action Controls */}
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/5 text-[10.5px]">
                            <div className="font-mono text-slate-500 dark:text-slate-400 truncate min-w-0">
                              {job.source === 'backtest' &&
                              job.metrics.profit_percent !== null &&
                              job.metrics.profit_percent !== undefined ? (
                                <span>
                                  PnL:{' '}
                                  <strong
                                    className={
                                      Number(job.metrics.profit_percent) >= 0
                                        ? 'text-emerald-500'
                                        : 'text-rose-500'
                                    }
                                  >
                                    {Number(job.metrics.profit_percent) >= 0 ? '+' : ''}
                                    {job.metrics.profit_percent}%
                                  </strong>
                                  {job.metrics.win_rate !== null &&
                                  job.metrics.win_rate !== undefined
                                    ? ` · WR ${job.metrics.win_rate}%`
                                    : ''}
                                </span>
                              ) : job.source === 'trade_monitor' ? (
                                <span>
                                  Entry ${job.metrics.entry_price}
                                  {job.metrics.trigger_price
                                    ? ` · SL $${job.metrics.trigger_price}`
                                    : ''}
                                </span>
                              ) : job.source === 'trading_bot' &&
                                (job.metrics.pnl !== undefined ||
                                  job.metrics.total_profit !== undefined) ? (
                                <span>
                                  PnL:{' '}
                                  <strong
                                    className={
                                      Number(job.metrics.pnl ?? job.metrics.total_profit ?? 0) >= 0
                                        ? 'text-emerald-500'
                                        : 'text-rose-500'
                                    }
                                  >
                                    $
                                    {Number(
                                      job.metrics.pnl ?? job.metrics.total_profit ?? 0
                                    ).toFixed(2)}
                                  </strong>
                                </span>
                              ) : job.metrics.error ? (
                                <span className="text-rose-500">{String(job.metrics.error)}</span>
                              ) : (
                                <span>{job.ref_id.slice(0, 12)}</span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {job.can_pause && (
                                <button
                                  type="button"
                                  disabled={busyKey === `job_pause_${job.job_key}`}
                                  onClick={() => onJobAction(job, 'pause')}
                                  className="p-1.5 rounded-lg bg-amber-500/15 text-amber-500"
                                  title="Pause job"
                                >
                                  <Pause className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {job.can_resume && (
                                <button
                                  type="button"
                                  disabled={busyKey === `job_resume_${job.job_key}`}
                                  onClick={() => onJobAction(job, 'resume')}
                                  className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-500"
                                  title="Resume job"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {job.can_cancel && (
                                <button
                                  type="button"
                                  disabled={busyKey === `job_cancel_${job.job_key}`}
                                  onClick={() => onJobAction(job, 'cancel')}
                                  className="p-1.5 rounded-lg bg-rose-500/15 text-rose-500"
                                  title="Stop / Cancel job"
                                >
                                  <Square className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenLiveJob(job)}
                                className="px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-mono font-black text-[10px] flex items-center gap-0.5"
                              >
                                Open <ArrowUpRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════
                TAB 3: HUD (Mission Completion Ring, KPIs & Workspace Launch)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'hud' && (
              <div className="space-y-3">
                {/* Completion Hero Card */}
                <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-lg flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-white/80">
                      Mission Completion
                    </p>
                    <h3 className="text-3xl font-black mt-0.5">{stats.pct}%</h3>
                    <p className="text-[11px] text-white/80 mt-0.5">
                      {stats.completed} of {stats.total} missions done
                    </p>
                  </div>
                  <div className="w-16 h-16 relative shrink-0">
                    <ResponsiveContainer debounce={200} width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={stats.total > 0 ? pieData : [{ name: 'Empty', value: 1 }]}
                          innerRadius={21}
                          outerRadius={30}
                          dataKey="value"
                          startAngle={90}
                          endAngle={-270}
                          stroke="none"
                          isAnimationActive={false}
                        >
                          {stats.total > 0 ? (
                            pieData.map((entry, idx) => (
                              <Cell
                                key={`mcell_${idx}`}
                                fill={
                                  entry.name === 'Completed'
                                    ? '#FFFFFF'
                                    : 'rgba(255,255,255,0.22)'
                                }
                              />
                            ))
                          ) : (
                            <Cell fill="rgba(255,255,255,0.2)" />
                          )}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono font-black">
                      {stats.total}
                    </div>
                  </div>
                </div>

                {/* 2x2 KPI Breakdown */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 border-l-4 border-l-amber-500 p-3 shadow-sm">
                    <span className="block text-[9.5px] font-mono font-bold uppercase text-slate-500">
                      Active Missions
                    </span>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">
                      {stats.activeMissions}
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold ${
                        stats.overdue > 0 ? 'text-rose-500' : 'text-amber-500'
                      }`}
                    >
                      {stats.overdue > 0
                        ? `${stats.overdue} overdue`
                        : `${stats.inProgress} active · ${stats.pending} queued`}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 border-l-4 border-l-emerald-500 p-3 shadow-sm">
                    <span className="block text-[9.5px] font-mono font-bold uppercase text-slate-500">
                      Completed
                    </span>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">
                      {stats.completed}
                    </div>
                    <span className="text-[10px] font-mono font-bold text-emerald-500">
                      Logged to DB
                    </span>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 border-l-4 border-l-sky-500 p-3 shadow-sm">
                    <span className="block text-[9.5px] font-mono font-bold uppercase text-slate-500">
                      Engine Jobs
                    </span>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">
                      {stats.runningJobs}
                    </div>
                    <span className="text-[10px] font-mono font-bold text-sky-500">
                      ML &amp; Backtests
                    </span>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 border-l-4 border-l-cyan-500 p-3 shadow-sm">
                    <span className="block text-[9.5px] font-mono font-bold uppercase text-slate-500">
                      Bots &amp; Guards
                    </span>
                    <div className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">
                      {stats.activeBots + stats.activeMonitors}
                    </div>
                    <span className="text-[10px] font-mono font-bold text-cyan-500">
                      {stats.activeBots} bots · {stats.activeMonitors} guards
                    </span>
                  </div>
                </div>

                {/* Category Distribution */}
                <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-2">
                  <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Missions by Category
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.entries(categoryBreakdown) as Array<[TaskCategory, number]>).map(
                      ([cat, count]) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setCategoryFilter(cat);
                            setActiveTab('missions');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                        >
                          <span className="capitalize">{cat}</span>
                          <span className="px-1.5 py-0.2 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[9.5px] font-black">
                            {count}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Quick Workspace Launchers */}
                <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-2">
                  <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Quick Engine Launchers
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: 'Backtester', path: getPathFromView(AppView.BACKTESTER) },
                      { label: 'Bot Lab', path: getPathFromView(AppView.BOT_LAB) },
                      { label: 'Training Studio', path: getPathFromView(AppView.MODEL_TRAINING_STUDIO) },
                      { label: 'Sentinels', path: getPathFromView(AppView.ALERTS_WATCHLIST) },
                    ].map((link) => (
                      <button
                        key={link.path}
                        type="button"
                        onClick={() => onNavigatePath(link.path)}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between active:scale-[0.98]"
                      >
                        <span>{link.label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-indigo-500" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* ── THUMB-ZONE 3-TAB BOTTOM NAVIGATION DOCK ── */}
      <nav
        aria-label="Task Command sections"
        className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              {
                id: 'missions' as const,
                label: 'Missions',
                icon: ListChecks,
                badge: stats.activeMissions > 0 ? String(stats.activeMissions) : null,
                dotClass: stats.overdue > 0 ? 'bg-rose-500 animate-pulse' : null,
              },
              {
                id: 'ops' as const,
                label: 'Live Ops',
                icon: Activity,
                badge: liveJobs.length > 0 ? String(liveJobs.length) : null,
                dotClass: stats.totalLiveOps > 0 ? 'bg-emerald-500' : null,
              },
              {
                id: 'hud' as const,
                label: 'HUD',
                icon: BarChart3,
                badge: `${stats.pct}%`,
                dotClass: null,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all active:scale-95 ${
                  isActive
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/35 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 border border-transparent'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4" />
                  {item.dotClass && (
                    <span className={`absolute -top-0.5 -left-1.5 w-1.5 h-1.5 rounded-full ${item.dotClass}`} />
                  )}
                  {item.badge && (
                    <span
                      className={`absolute -top-1.5 -right-4 px-1 min-w-[15px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                        isActive
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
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
    </div>
  );
};

export default MobileTaskCommandShell;
