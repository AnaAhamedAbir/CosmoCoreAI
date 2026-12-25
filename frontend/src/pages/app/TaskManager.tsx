import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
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
import Card from '@/components/common/Card';
import { useToast } from '@/context/ToastContext';
import { useBacktestSocket } from '@/hooks/useBacktestSocket';
import { useMarketStore } from '@/store/marketStore';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';
import {
  extractTaskApiError,
  taskCommandService,
} from '@/services/taskCommandService';
import type {
  LinkedModuleKey,
  LiveJobStatus,
  LiveSystemJob,
  TaskCategory,
  TaskCommandQuota,
  TaskStatus,
  TraderTask,
  TraderTaskCreatePayload,
  TraderTaskUpdatePayload,
} from '@/types/taskCommand';
import MissionModal, { MODULE_OPTIONS } from '@/components/features/taskCommand/MissionModal';
import { MobileTaskCommandShell } from '@/components/features/taskCommand/MobileTaskCommandShell';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

type MissionStatusFilter = 'all' | 'pending' | 'in_progress' | 'completed';
type OpsFilter = 'all' | 'live' | 'ml_training' | 'backtest' | 'bots_guards';

const DEFAULT_QUOTA: TaskCommandQuota = {
  plan_tier: 'free',
  display_name: 'Free',
  active_missions: 0,
  max_active_missions: 25,
};

const MODULE_PATH_MAP: Record<LinkedModuleKey, AppView> = {
  market: AppView.MARKET,
  backtester: AppView.BACKTESTER,
  sentinels: AppView.ALERTS_WATCHLIST,
  bot_lab: AppView.BOT_LAB,
  training_studio: AppView.MODEL_TRAINING_STUDIO,
  wallhunter: AppView.ORDER_FLOW_HEATMAP,
  portfolio: AppView.PORTFOLIO,
  on_chain: AppView.ON_CHAIN_ANALYZER,
  sentiment: AppView.SENTIMENT_ENGINE,
};

const MODULE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  MODULE_OPTIONS.map((m) => [m.value, m.label])
);

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 0) {
    // Future due date
    const aheadMin = Math.ceil(-diffSec / 60);
    if (aheadMin < 60) return `in ${aheadMin}m`;
    const aheadHr = Math.ceil(aheadMin / 60);
    if (aheadHr < 24) return `in ${aheadHr}h`;
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function mapSocketStatus(raw: string): LiveJobStatus {
  const low = String(raw || '').toLowerCase();
  if (low === 'processing' || low === 'running') return 'running';
  if (low === 'pending') return 'pending';
  if (low === 'completed' || low === 'success') return 'completed';
  return 'failed';
}

function normalizeChartSymbol(raw: string): string {
  const sym = raw.trim().toUpperCase();
  if (!sym || sym.includes('/') || sym.includes('_')) return sym;
  for (const quote of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'BTC', 'ETH', 'BNB', 'EUR']) {
    if (sym.endsWith(quote) && sym.length > quote.length) {
      return `${sym.slice(0, -quote.length)}/${quote}`;
    }
  }
  return sym;
}

const TaskManager: React.FC = () => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { setGlobalSymbol } = useMarketStore();
  const { isPhoneMobileUI } = useDeviceProfile();
  const { isConnected: wsConnected, lastMessage } = useBacktestSocket();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missions, setMissions] = useState<TraderTask[]>([]);
  const [liveJobs, setLiveJobs] = useState<LiveSystemJob[]>([]);
  const [quota, setQuota] = useState<TaskCommandQuota>(DEFAULT_QUOTA);

  // Filters
  const [missionFilter, setMissionFilter] = useState<MissionStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TaskCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [opsFilter, setOpsFilter] = useState<OpsFilter>('all');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    editingTask?: TraderTask | null;
  }>({ open: false, mode: 'create' });

  // ── Hydrate Overview from Backend ───────────────────────────────────────────

  const hydrateOverview = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const data = await taskCommandService.getOverview();
        setMissions(data.missions);
        setLiveJobs(data.live_jobs);
        setQuota(data.quota);
        setLoadError(null);
      } catch (err) {
        const msg = extractTaskApiError(err, 'Unable to load Task Command from server.');
        setLoadError(msg);
        if (!silent) showToast(msg, 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void hydrateOverview(false);
  }, [hydrateOverview]);

  // ── Live WebSocket Merge (/ws/backtest) ─────────────────────────────────────

  useEffect(() => {
    if (!lastMessage || !lastMessage.task_id) return;
    const mappedStatus = mapSocketStatus(lastMessage.status);
    const taskId = String(lastMessage.task_id);
    const progress =
      typeof lastMessage.progress === 'number' && Number.isFinite(lastMessage.progress)
        ? Math.min(100, Math.max(0, lastMessage.progress))
        : mappedStatus === 'completed'
        ? 100
        : 0;

    setLiveJobs((prev) => {
      const idx = prev.findIndex(
        (j) => j.source === 'backtest' && j.ref_id === taskId
      );
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          status: mappedStatus,
          progress,
          can_cancel: mappedStatus === 'running' || mappedStatus === 'pending',
          updated_at: new Date().toISOString(),
        };
        return updated;
      }

      // Dynamically register newly launched Celery task (Download / Optimize / Batch / Backtest)
      const label =
        lastMessage.type === 'DOWNLOAD'
          ? 'Market Data Download'
          : lastMessage.type === 'OPTIMIZE'
          ? 'Strategy Optimization'
          : lastMessage.type === 'BATCH'
          ? 'Batch Backtest'
          : 'Backtest Job';

      const syntheticLive: LiveSystemJob = {
        job_key: `backtest:${taskId}`,
        source: 'backtest',
        ref_id: taskId,
        title: `${label} · ${taskId.slice(0, 8)}`,
        subtitle: `Live Celery Task (${lastMessage.type})`,
        symbol: lastMessage.payload?.symbol || null,
        market_type: 'crypto',
        status: mappedStatus,
        progress,
        metrics: {},
        can_pause: false,
        can_resume: false,
        can_cancel: mappedStatus === 'running' || mappedStatus === 'pending',
        target_path: '/backtester',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      return [syntheticLive, ...prev];
    });

    if (mappedStatus === 'completed' || mappedStatus === 'failed') {
      void taskCommandService
        .getLiveJobs()
        .then((fresh) => setLiveJobs(fresh))
        .catch(() => {});
    }
  }, [lastMessage]);

  // Poll live jobs every 12s while any background job (e.g. ML Training) is running/pending
  const hasInFlightBackgroundJob = useMemo(
    () =>
      liveJobs.some(
        (j) =>
          (j.source === 'ml_training' || j.source === 'backtest') &&
          (j.status === 'running' || j.status === 'pending')
      ),
    [liveJobs]
  );

  useEffect(() => {
    if (!hasInFlightBackgroundJob) return;
    const timer = setInterval(() => {
      void taskCommandService
        .getLiveJobs()
        .then((fresh) => setLiveJobs(fresh))
        .catch(() => {});
    }, 12000);
    return () => clearInterval(timer);
  }, [hasInFlightBackgroundJob]);

  // ── Mission CRUD Handlers ───────────────────────────────────────────────────

  const handleCreateMission = async (payload: TraderTaskCreatePayload) => {
    const created = await taskCommandService.createMission(payload);
    setMissions((prev) => [created, ...prev]);
    if (created.status !== 'completed') {
      setQuota((prev) => ({ ...prev, active_missions: prev.active_missions + 1 }));
    }
    showToast('Mission saved.', 'success');
  };

  const handleUpdateMission = async (taskId: number, payload: TraderTaskUpdatePayload) => {
    const prevTask = missions.find((t) => t.id === taskId);
    const updated = await taskCommandService.updateMission(taskId, payload);
    setMissions((prev) => prev.map((t) => (t.id === taskId ? updated : t)));

    if (prevTask && prevTask.status !== updated.status) {
      const wasActive = prevTask.status !== 'completed';
      const nowActive = updated.status !== 'completed';
      if (wasActive !== nowActive) {
        setQuota((prev) => ({
          ...prev,
          active_missions: Math.max(0, prev.active_missions + (nowActive ? 1 : -1)),
        }));
      }
    }
    showToast('Mission updated.', 'success');
  };

  const handleToggleComplete = async (task: TraderTask) => {
    const nextStatus: TaskStatus = task.status === 'completed' ? 'pending' : 'completed';
    setBusyKey(`mission_${task.id}`);
    try {
      await handleUpdateMission(task.id, { status: nextStatus });
    } catch (err) {
      showToast(extractTaskApiError(err, 'Failed to update mission status.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCycleStatus = async (task: TraderTask) => {
    const nextStatus: TaskStatus =
      task.status === 'pending'
        ? 'in_progress'
        : task.status === 'in_progress'
        ? 'completed'
        : 'pending';
    setBusyKey(`mission_${task.id}`);
    try {
      await handleUpdateMission(task.id, { status: nextStatus });
    } catch (err) {
      showToast(extractTaskApiError(err, 'Failed to update status.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMission = async (task: TraderTask) => {
    setBusyKey(`del_mission_${task.id}`);
    try {
      await taskCommandService.deleteMission(task.id);
      setMissions((prev) => prev.filter((t) => t.id !== task.id));
      if (task.status !== 'completed') {
        setQuota((prev) => ({
          ...prev,
          active_missions: Math.max(0, prev.active_missions - 1),
        }));
      }
      showToast('Mission deleted.', 'info');
    } catch (err) {
      showToast(extractTaskApiError(err, 'Failed to delete mission.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearCompleted = async () => {
    setBusyKey('clear_completed');
    try {
      const res = await taskCommandService.clearCompletedMissions();
      setMissions((prev) => prev.filter((t) => t.status !== 'completed'));
      showToast(`Cleared ${res.deleted} completed mission(s).`, 'info');
    } catch (err) {
      showToast(extractTaskApiError(err, 'Failed to clear completed missions.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenLinkedModule = (task: TraderTask) => {
    if (task.linked_symbol) {
      setGlobalSymbol(normalizeChartSymbol(task.linked_symbol));
    }
    if (task.linked_view && MODULE_PATH_MAP[task.linked_view]) {
      navigate(getPathFromView(MODULE_PATH_MAP[task.linked_view]));
    } else if (task.linked_symbol) {
      navigate(getPathFromView(AppView.MARKET));
    }
  };

  // ── Live Job Action Handlers ────────────────────────────────────────────────

  const handleJobAction = async (
    job: LiveSystemJob,
    action: 'pause' | 'resume' | 'cancel'
  ) => {
    if (action === 'cancel' && !window.confirm(`Stop "${job.title}"?`)) {
      return;
    }
    setBusyKey(`job_${action}_${job.job_key}`);
    try {
      if (job.source === 'ml_training') {
        if (action === 'pause') await taskCommandService.pauseMlJob(job.ref_id);
        else if (action === 'resume') await taskCommandService.resumeMlJob(job.ref_id);
        else await taskCommandService.cancelMlJob(job.ref_id, job.market_type);
      } else if (job.source === 'backtest' && action === 'cancel') {
        await taskCommandService.revokeBacktestTask(job.ref_id);
      }
      showToast(
        action === 'pause'
          ? 'Pause requested.'
          : action === 'resume'
          ? 'Job resumed.'
          : 'Stop signal sent.',
        'info'
      );
      const fresh = await taskCommandService.getLiveJobs();
      setLiveJobs(fresh);
    } catch (err) {
      showToast(extractTaskApiError(err, `Failed to ${action} job.`), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  // ── Derived Metrics & Filtered Lists ────────────────────────────────────────

  const stats = useMemo(() => {
    const nowMs = Date.now();
    let pending = 0;
    let inProgress = 0;
    let completed = 0;
    let overdue = 0;

    for (const m of missions) {
      if (m.status === 'completed') completed++;
      else if (m.status === 'in_progress') inProgress++;
      else pending++;

      if (m.status !== 'completed' && m.due_at) {
        const dueMs = new Date(m.due_at).getTime();
        if (Number.isFinite(dueMs) && dueMs < nowMs) overdue++;
      }
    }

    const total = missions.length;
    const activeMissions = pending + inProgress;
    const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

    const runningJobs = liveJobs.filter(
      (j) =>
        (j.source === 'ml_training' || j.source === 'backtest') &&
        (j.status === 'running' || j.status === 'pending' || j.status === 'paused')
    ).length;
    const activeBots = liveJobs.filter(
      (j) => j.source === 'trading_bot' && j.status === 'active'
    ).length;
    const activeMonitors = liveJobs.filter(
      (j) => j.source === 'trade_monitor' && j.status === 'active'
    ).length;

    return {
      total,
      pending,
      inProgress,
      completed,
      activeMissions,
      overdue,
      pct,
      runningJobs,
      activeBots,
      activeMonitors,
      totalLiveOps: runningJobs + activeBots + activeMonitors,
    };
  }, [missions, liveJobs]);

  const filteredMissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = missions.filter((m) => {
      if (missionFilter !== 'all' && m.status !== missionFilter) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (q) {
        const hay = `${m.title} ${m.notes || ''} ${m.linked_symbol || ''} ${m.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Sort active (in_progress -> pending -> completed) and priority (high -> medium -> low)
    const statusWeight: Record<TaskStatus, number> = {
      in_progress: 0,
      pending: 1,
      completed: 2,
    };
    const prioWeight = { high: 0, medium: 1, low: 2 };
    return [...list].sort((a, b) => {
      const sw = statusWeight[a.status] - statusWeight[b.status];
      if (sw !== 0) return sw;
      return prioWeight[a.priority] - prioWeight[b.priority];
    });
  }, [missions, missionFilter, categoryFilter, searchQuery]);

  const filteredLiveJobs = useMemo(() => {
    return liveJobs.filter((j) => {
      if (opsFilter === 'all') return true;
      if (opsFilter === 'live') {
        return j.status === 'running' || j.status === 'pending' || j.status === 'paused' || j.status === 'active';
      }
      if (opsFilter === 'ml_training') return j.source === 'ml_training';
      if (opsFilter === 'backtest') return j.source === 'backtest';
      return j.source === 'trading_bot' || j.source === 'trade_monitor';
    });
  }, [liveJobs, opsFilter]);

  const pieData = useMemo(
    () => [
      { name: 'Completed', value: stats.completed },
      { name: 'Active', value: stats.activeMissions },
    ],
    [stats.completed, stats.activeMissions]
  );

  const handleOpenLiveJob = useCallback(
    (job: LiveSystemJob) => {
      if (job.symbol && job.market_type !== 'forex') {
        setGlobalSymbol(normalizeChartSymbol(job.symbol));
      }
      navigate(job.target_path);
    },
    [navigate, setGlobalSymbol]
  );

  const sharedModal = modalState.open ? (
    <MissionModal
      mode={modalState.mode}
      editingTask={modalState.editingTask}
      onCreate={handleCreateMission}
      onUpdate={handleUpdateMission}
      onClose={() => setModalState({ open: false, mode: 'create' })}
    />
  ) : null;

  if (isPhoneMobileUI) {
    return (
      <>
        {sharedModal}
        <MobileTaskCommandShell
          loading={loading}
          loadError={loadError}
          wsConnected={wsConnected}
          missions={missions}
          filteredMissions={filteredMissions}
          liveJobs={liveJobs}
          filteredLiveJobs={filteredLiveJobs}
          quota={quota}
          stats={stats}
          missionFilter={missionFilter}
          setMissionFilter={setMissionFilter}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          opsFilter={opsFilter}
          setOpsFilter={setOpsFilter}
          busyKey={busyKey}
          onRefresh={() => void hydrateOverview(false)}
          onOpenCreateMission={() => setModalState({ open: true, mode: 'create' })}
          onOpenEditMission={(editingTask) =>
            setModalState({ open: true, mode: 'edit', editingTask })
          }
          onToggleComplete={(task) => void handleToggleComplete(task)}
          onCycleStatus={(task) => void handleCycleStatus(task)}
          onDeleteMission={(task) => void handleDeleteMission(task)}
          onClearCompleted={() => void handleClearCompleted()}
          onOpenLinkedModule={handleOpenLinkedModule}
          onJobAction={(job, action) => void handleJobAction(job, action)}
          onOpenLiveJob={handleOpenLiveJob}
          onNavigatePath={(path) => navigate(path)}
        />
      </>
    );
  }

  // ── Render (Desktop & Tablet Untouched) ─────────────────────────────────────

  return (
    <div className="h-full flex flex-col gap-5">
      {sharedModal}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <ListChecks className="w-6 h-6 text-brand-primary" />
              Task Command
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                wsConnected
                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-500 border-amber-500/25'
              }`}
            >
              {wsConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5" /> Live Task Stream
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" /> Syncing Stream
                </>
              )}
            </span>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Unified command center for your trading missions and live ML, Backtest, Bot &amp; Trade Guard operations.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1E1E1E] text-xs flex items-center gap-2">
            <span className="text-gray-500 dark:text-gray-400 font-medium">Missions:</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {stats.activeMissions}
              {quota.max_active_missions !== null ? ` / ${quota.max_active_missions}` : ' / ∞'}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary text-[10px] font-bold uppercase">
              {quota.plan_tier}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void hydrateOverview(false)}
            disabled={loading}
            className="p-2 rounded-xl bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1E1E1E] text-gray-500 hover:text-slate-900 dark:hover:text-white transition-colors"
            title="Refresh Task Command"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <Button
            variant="primary"
            onClick={() => setModalState({ open: true, mode: 'create' })}
            className="rounded-xl shadow-lg shadow-brand-primary/20 flex items-center gap-2 py-2 px-4 text-sm"
          >
            <Plus className="w-4 h-4" /> New Mission
          </Button>
        </div>
      </div>

      {/* Error Banner (No Fake Fallback) */}
      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-rose-500 text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button
            variant="secondary"
            onClick={() => void hydrateOverview(false)}
            className="text-xs py-1.5 px-3 rounded-lg"
          >
            Retry
          </Button>
        </div>
      )}

      {/* 4-Card Live HUD */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="relative overflow-hidden flex items-center justify-between !p-5 bg-gradient-to-br from-brand-primary to-purple-600 text-white border-none shadow-lg">
          <div className="relative z-10">
            <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">
              Mission Completion
            </p>
            <h3 className="text-3xl font-extrabold mt-1">
              {stats.pct}%
            </h3>
            <p className="text-[11px] opacity-80 mt-0.5">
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
                        key={`cell_${idx}`}
                        fill={entry.name === 'Completed' ? '#FFFFFF' : 'rgba(255,255,255,0.22)'}
                      />
                    ))
                  ) : (
                    <Cell fill="rgba(255,255,255,0.2)" />
                  )}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
              {stats.total}
            </div>
          </div>
        </Card>

        <Card className="flex flex-col justify-center !p-5 border-l-4 border-l-amber-500">
          <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            Active Missions
          </p>
          <div className="flex items-baseline gap-2.5 mt-1">
            <h3 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {stats.activeMissions}
            </h3>
            {stats.overdue > 0 ? (
              <span className="text-xs font-bold text-rose-500">{stats.overdue} overdue</span>
            ) : (
              <span className="text-xs font-semibold text-amber-500">
                {stats.inProgress} active · {stats.pending} queued
              </span>
            )}
          </div>
        </Card>

        <Card className="flex flex-col justify-center !p-5 border-l-4 border-l-emerald-500">
          <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            Completed Missions
          </p>
          <div className="flex items-baseline gap-2.5 mt-1">
            <h3 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {stats.completed}
            </h3>
            <span className="text-xs font-semibold text-emerald-500">Logged</span>
          </div>
        </Card>

        <Card className="flex flex-col justify-center !p-5 border-l-4 border-l-sky-500">
          <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            Live Engine Ops
          </p>
          <div className="flex items-baseline gap-2.5 mt-1">
            <h3 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {stats.totalLiveOps}
            </h3>
            <span className="text-xs font-semibold text-sky-500">
              {stats.runningJobs} jobs · {stats.activeBots} bots · {stats.activeMonitors} guards
            </span>
          </div>
        </Card>
      </div>

      {/* Main Split Workspace */}
      {loading && missions.length === 0 && liveJobs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-sm font-medium">Loading your missions and live system operations...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 flex-1">
          {/* ── LEFT: TRADER MISSIONS (100% DB-BACKED) ── */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            <Card className="flex-1 flex flex-col min-h-0 !p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-gray-100 dark:border-[#1A1A1A]">
                <div className="flex items-center gap-2 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'All', count: stats.total },
                      { id: 'pending', label: 'Pending', count: stats.pending },
                      { id: 'in_progress', label: 'In Progress', count: stats.inProgress },
                      { id: 'completed', label: 'Completed', count: stats.completed },
                    ] as Array<{ id: MissionStatusFilter; label: string; count: number }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setMissionFilter(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                        missionFilter === t.id
                          ? 'bg-brand-primary text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-[#141414] text-gray-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                          missionFilter === t.id
                            ? 'bg-white/20 text-white'
                            : 'bg-white dark:bg-[#0A0A0A] text-gray-500'
                        }`}
                      >
                        {t.count}
                      </span>
                    </button>
                  ))}
                </div>

                {stats.completed > 0 && (
                  <button
                    type="button"
                    disabled={busyKey === 'clear_completed'}
                    onClick={() => void handleClearCompleted()}
                    className="text-xs font-semibold text-gray-400 hover:text-rose-500 flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear Done
                  </button>
                )}
              </div>

              {/* Search + Category Filter */}
              <div className="flex flex-col sm:flex-row gap-2.5 mb-4">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search missions, symbols, or notes..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#222] rounded-xl text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-primary outline-none"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | TaskCategory)}
                  className="px-3 py-2 text-xs font-semibold bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#222] rounded-xl text-slate-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-brand-primary"
                >
                  <option value="all">All Categories</option>
                  <option value="analysis">Analysis</option>
                  <option value="execution">Execution</option>
                  <option value="research">Research</option>
                  <option value="risk">Risk</option>
                  <option value="general">General</option>
                </select>
              </div>

              {/* Mission Cards */}
              <div className="flex-1 overflow-y-auto pr-1 space-y-2.5">
                {filteredMissions.length === 0 ? (
                  <div className="py-16 text-center flex flex-col items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {missions.length === 0
                          ? 'No Trader Missions Yet'
                          : 'No Missions Match This Filter'}
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-sm">
                        {missions.length === 0
                          ? 'Create your pre-market checklist, strategy review, or execution mission with symbol & module shortcuts.'
                          : 'Try clearing the search query or switching category/status tabs.'}
                      </p>
                    </div>
                    {missions.length === 0 && (
                      <Button
                        variant="primary"
                        onClick={() => setModalState({ open: true, mode: 'create' })}
                        className="rounded-xl text-xs py-2 px-4 flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" /> Create First Mission
                      </Button>
                    )}
                  </div>
                ) : (
                  filteredMissions.map((task) => {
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
                        className={`relative p-4 rounded-2xl border transition-all ${
                          isCompleted
                            ? 'bg-gray-50/70 dark:bg-[#0D0D0D]/60 border-gray-200 dark:border-[#1B1B1B] opacity-75'
                            : 'bg-gray-50 dark:bg-[#0E0E0E] border-gray-200 dark:border-[#1E1E1E] hover:border-brand-primary/40'
                        }`}
                      >
                        <div
                          className={`absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full ${priorityBar}`}
                        />

                        <div className="flex items-start gap-3 pl-2">
                          {/* Complete Checkbox */}
                          <button
                            type="button"
                            disabled={busyKey === `mission_${task.id}`}
                            onClick={() => void handleToggleComplete(task)}
                            className={`mt-0.5 w-5 h-5 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all ${
                              isCompleted
                                ? 'bg-brand-primary border-brand-primary text-white'
                                : 'border-gray-300 dark:border-gray-600 hover:border-brand-primary'
                            }`}
                            title={isCompleted ? 'Reopen mission' : 'Mark completed'}
                          >
                            {isCompleted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary">
                                {task.category}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCycleStatus(task)}
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded transition-colors ${
                                  isCompleted
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : isInProgress
                                    ? 'bg-sky-500/15 text-sky-500'
                                    : 'bg-gray-200 dark:bg-white/10 text-gray-500 dark:text-gray-300'
                                }`}
                                title="Click to cycle status (Pending → In Progress → Completed)"
                              >
                                {task.status.replace('_', ' ')}
                              </button>
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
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
                                  className={`text-[10px] font-mono flex items-center gap-1 ${
                                    isOverdue ? 'text-rose-500 font-bold' : 'text-gray-400'
                                  }`}
                                >
                                  <Clock className="w-3 h-3" />
                                  {isOverdue ? 'Overdue · ' : 'Due '}
                                  {formatRelativeTime(task.due_at)}
                                </span>
                              )}
                            </div>

                            <p
                              className={`text-sm font-semibold ${
                                isCompleted
                                  ? 'line-through text-gray-400'
                                  : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {task.title}
                            </p>

                            {task.notes && (
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 whitespace-pre-line line-clamp-2">
                                {task.notes}
                              </p>
                            )}

                            {/* Linked Symbol / Quick Launch */}
                            {(task.linked_symbol || task.linked_view) && (
                              <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                                {task.linked_symbol && (
                                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-white dark:bg-[#171717] border border-gray-200 dark:border-[#262626] text-slate-700 dark:text-gray-200">
                                    {task.linked_symbol}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenLinkedModule(task)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-primary hover:underline"
                                >
                                  Open{' '}
                                  {task.linked_view
                                    ? MODULE_LABEL_MAP[task.linked_view] || task.linked_view
                                    : 'Live Market'}
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Always-accessible Edit & Delete */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setModalState({
                                  open: true,
                                  mode: 'edit',
                                  editingTask: task,
                                })
                              }
                              className="p-1.5 rounded-lg text-gray-400 hover:text-brand-primary hover:bg-brand-primary/10 transition-colors"
                              title="Edit mission"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `del_mission_${task.id}`}
                              onClick={() => void handleDeleteMission(task)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                              title="Delete mission"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>

          {/* ── RIGHT: LIVE SYSTEM OPERATIONS (100% REAL BACKEND STREAM) ── */}
          <div className="lg:col-span-5 flex flex-col min-h-0">
            <Card className="flex-1 flex flex-col min-h-0 !p-5">
              <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-gray-100 dark:border-[#1A1A1A]">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-brand-primary" />
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Live Engine Operations
                  </h3>
                </div>
                <span className="text-xs font-mono text-gray-400">{liveJobs.length} tracked</span>
              </div>

              {/* Source Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap mb-4">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'live', label: 'Running / Active' },
                    { id: 'ml_training', label: 'ML Training' },
                    { id: 'backtest', label: 'Backtests' },
                    { id: 'bots_guards', label: 'Bots & Guards' },
                  ] as Array<{ id: OpsFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOpsFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      opsFilter === f.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-gray-100 dark:bg-[#141414] text-gray-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto pr-1 space-y-3">
                {filteredLiveJobs.length === 0 ? (
                  <div className="py-14 text-center flex flex-col items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center">
                      <Cpu className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        No Active System Operations
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-xs">
                        Backtests, ML training jobs, running trading bots, and active SL/TP trade monitors automatically appear here in real time.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => navigate(getPathFromView(AppView.BACKTESTER))}
                        className="rounded-xl text-xs py-1.5 px-3"
                      >
                        Open Backtester
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => navigate(getPathFromView(AppView.BOT_LAB))}
                        className="rounded-xl text-xs py-1.5 px-3"
                      >
                        Open Bot Lab
                      </Button>
                    </div>
                  </div>
                ) : (
                  filteredLiveJobs.map((job) => {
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
                      ? 'bg-gray-200 dark:bg-white/10 text-gray-600 dark:text-gray-300'
                      : 'bg-rose-500/15 text-rose-500';

                    return (
                      <div
                        key={job.job_key}
                        className="p-3.5 rounded-2xl bg-gray-50 dark:bg-[#0E0E0E] border border-gray-200 dark:border-[#1E1E1E] space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div className="p-2 rounded-xl bg-brand-primary/10 text-brand-primary shrink-0">
                              <SourceIcon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {job.title}
                              </p>
                              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                {job.subtitle} · {formatRelativeTime(job.updated_at || job.created_at)}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${statusBadgeCls}`}
                          >
                            {isRunning && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            )}
                            {job.status}
                          </span>
                        </div>

                        {/* Progress Bar for Running/Pending/Paused Jobs */}
                        {job.progress !== null && (isRunning || isPending || isPaused) && (
                          <div>
                            <div className="flex justify-between text-[10px] font-mono text-gray-400 mb-1">
                              <span>Progress</span>
                              <span>{job.progress.toFixed(1)}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-gray-200 dark:bg-[#1E1E1E] overflow-hidden">
                              <div
                                className="h-full bg-brand-primary rounded-full transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Compact Real Metrics */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-200/70 dark:border-white/5 text-[11px]">
                          <div className="font-mono text-gray-500 dark:text-gray-400 truncate">
                            {job.source === 'backtest' && job.metrics.profit_percent !== null && job.metrics.profit_percent !== undefined ? (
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
                                {job.metrics.win_rate !== null && job.metrics.win_rate !== undefined
                                  ? ` · WR ${job.metrics.win_rate}%`
                                  : ''}
                              </span>
                            ) : job.source === 'trade_monitor' ? (
                              <span>
                                Entry ${job.metrics.entry_price}
                                {job.metrics.trigger_price ? ` · SL $${job.metrics.trigger_price}` : ''}
                              </span>
                            ) : job.source === 'trading_bot' &&
                              (job.metrics.pnl !== undefined || job.metrics.total_profit !== undefined) ? (
                              <span>
                                PnL:{' '}
                                <strong
                                  className={
                                    Number(job.metrics.pnl ?? job.metrics.total_profit ?? 0) >= 0
                                      ? 'text-emerald-500'
                                      : 'text-rose-500'
                                  }
                                >
                                  ${Number(job.metrics.pnl ?? job.metrics.total_profit ?? 0).toFixed(2)}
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
                                onClick={() => void handleJobAction(job, 'pause')}
                                className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-500/10 transition-colors"
                                title="Pause training job"
                              >
                                <Pause className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {job.can_resume && (
                              <button
                                type="button"
                                disabled={busyKey === `job_resume_${job.job_key}`}
                                onClick={() => void handleJobAction(job, 'resume')}
                                className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                                title="Resume training job"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {job.can_cancel && (
                              <button
                                type="button"
                                disabled={busyKey === `job_cancel_${job.job_key}`}
                                onClick={() => void handleJobAction(job, 'cancel')}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors"
                                title="Stop / Cancel job"
                              >
                                <Square className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (job.symbol && job.market_type !== 'forex') {
                                  setGlobalSymbol(normalizeChartSymbol(job.symbol));
                                }
                                navigate(job.target_path);
                              }}
                              className="px-2 py-1 rounded-lg text-[11px] font-bold text-brand-primary hover:bg-brand-primary/10 flex items-center gap-0.5 transition-colors"
                            >
                              Open <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};

export default TaskManager;
