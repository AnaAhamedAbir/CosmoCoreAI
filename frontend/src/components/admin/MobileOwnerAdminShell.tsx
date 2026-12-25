import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  Users,
  Bot,
  DollarSign,
  Power,
  Search,
  RefreshCw,
  FileText,
  Wrench,
  CreditCard,
  Settings,
  Check,
  X,
  KeyRound,
  CalendarPlus,
  Megaphone,
  Sparkles,
  Download,
  HardDriveUpload,
  Terminal,
  Copy,
  SlidersHorizontal,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import type {
  AdminAuditLogItem,
  AdminBotItem,
  AdminOverviewData,
  AdminPaymentItem,
  AdminUserItem,
  PlatformNoCodeConfig,
} from '@/services/adminService';

export type MobileOwnerAdminTab = 'overview' | 'payments' | 'users' | 'nocode' | 'bots' | 'audit';
export type MobilePresenceFilter = 'all' | 'online' | 'offline';

interface MobileOwnerAdminShellProps {
  activeTab: MobileOwnerAdminTab;
  onTabChange: (tab: MobileOwnerAdminTab) => void;
  overview: AdminOverviewData | null;
  users: AdminUserItem[];
  bots: AdminBotItem[];
  payments: AdminPaymentItem[];
  auditLogs: AdminAuditLogItem[];
  platformCfg: PlatformNoCodeConfig | null;
  onPlatformCfgChange: (cfg: PlatformNoCodeConfig) => void;
  presenceFilter: MobilePresenceFilter;
  onPresenceFilterChange: (filter: MobilePresenceFilter) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  loading: boolean;
  busyId: string | null;
  showPendingOnly: boolean;
  onShowPendingOnlyChange: (pendingOnly: boolean) => void;
  tempPasswordBanner: { email: string; password: string } | null;
  onDismissTempPassword: () => void;
  pendingPaymentsCount: number;
  totalUsersCount: number;
  onlineUsersCount: number;
  offlineUsersCount: number;
  formatRelativeLastSeen: (iso?: string | null) => string;
  onRefresh: () => void;
  onDownloadBackup: () => void;
  onOpenBackupModal: () => void;
  onRunAutopilotSweep: () => void;
  onToggleKillSwitch: () => void;
  onToggleMaintenance: () => void;
  onApprovePayment: (tx: AdminPaymentItem) => void;
  onRejectPayment: (tx: AdminPaymentItem) => void;
  onToggleUserStatus: (u: AdminUserItem) => void;
  onPlanChange: (u: AdminUserItem, tier: string) => void;
  onExtend30Days: (u: AdminUserItem) => void;
  onReset2FA: (u: AdminUserItem) => void;
  onResetPassword: (u: AdminUserItem) => void;
  onOpenUserLiveLogs: (u: AdminUserItem) => void;
  onSavePlatformConfig: (e: React.FormEvent) => void;
  onForceStopBot: (botId: number) => void;
}

const MobileOwnerAdminShell: React.FC<MobileOwnerAdminShellProps> = ({
  activeTab,
  onTabChange,
  overview,
  users,
  bots,
  payments,
  auditLogs,
  platformCfg,
  onPlatformCfgChange,
  presenceFilter,
  onPresenceFilterChange,
  searchQuery,
  onSearchQueryChange,
  loading,
  busyId,
  showPendingOnly,
  onShowPendingOnlyChange,
  tempPasswordBanner,
  onDismissTempPassword,
  pendingPaymentsCount,
  totalUsersCount,
  onlineUsersCount,
  offlineUsersCount,
  formatRelativeLastSeen,
  onRefresh,
  onDownloadBackup,
  onOpenBackupModal,
  onRunAutopilotSweep,
  onToggleKillSwitch,
  onToggleMaintenance,
  onApprovePayment,
  onRejectPayment,
  onToggleUserStatus,
  onPlanChange,
  onExtend30Days,
  onReset2FA,
  onResetPassword,
  onOpenUserLiveLogs,
  onSavePlatformConfig,
  onForceStopBot,
}) => {
  const [opsDrawerOpen, setOpsDrawerOpen] = useState(false);
  const [botStatusFilter, setBotStatusFilter] = useState<'all' | 'active' | 'stopped'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const visiblePayments = useMemo(
    () => (showPendingOnly ? payments.filter((p) => p.status === 'pending_approval') : payments),
    [payments, showPendingOnly]
  );

  const visibleBots = useMemo(() => {
    if (botStatusFilter === 'active') return bots.filter((b) => b.status === 'active');
    if (botStatusFilter === 'stopped') return bots.filter((b) => b.status !== 'active');
    return bots;
  }, [bots, botStatusFilter]);

  const activeBotsCount = useMemo(
    () => bots.filter((b) => b.status === 'active').length,
    [bots]
  );

  const tabs: Array<{
    id: MobileOwnerAdminTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'amber' | 'slate';
  }> = [
    { id: 'overview', label: 'Overview', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
    {
      id: 'payments',
      label: 'Payments',
      icon: <CreditCard className="w-3.5 h-3.5" />,
      badge: pendingPaymentsCount > 0 ? pendingPaymentsCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'users',
      label: 'Users',
      icon: <Users className="w-3.5 h-3.5" />,
      badge: totalUsersCount,
      badgeTone: 'slate',
    },
    { id: 'nocode', label: 'No-Code', icon: <Settings className="w-3.5 h-3.5" /> },
    {
      id: 'bots',
      label: 'Bots',
      icon: <Bot className="w-3.5 h-3.5" />,
      badge: bots.length,
      badgeTone: 'slate',
    },
    {
      id: 'audit',
      label: 'Audit',
      icon: <FileText className="w-3.5 h-3.5" />,
      badge: auditLogs.length > 0 ? auditLogs.length : undefined,
      badgeTone: 'slate',
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-slate-50 dark:bg-[#050810]">
      {/* ─── Sticky Executive Command Header ─── */}
      <div className="flex-shrink-0 px-3 pt-2.5 pb-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#070B14]/95 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-widest bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30">
                <ShieldCheck className="w-2.5 h-2.5" />
                Owner
              </span>
              <h1 className="text-[15px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Admin Console
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {/* Live Online Now Quick Jump Pill */}
            <button
              type="button"
              onClick={() => {
                onPresenceFilterChange('online');
                onTabChange('users');
              }}
              className={`h-8 px-2 rounded-xl border inline-flex items-center gap-1.5 text-[10px] font-bold transition-all active:scale-95 ${
                activeTab === 'users' && presenceFilter === 'online'
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-600 dark:text-emerald-300'
                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
              }`}
              title="View currently online users"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span className="font-mono font-extrabold">{onlineUsersCount}</span>
            </button>

            {/* Quick Ops Drawer Toggle (Backup / Restore / Sweep) */}
            <button
              type="button"
              onClick={() => setOpsDrawerOpen((v) => !v)}
              className={`h-8 px-2.5 rounded-xl border inline-flex items-center gap-1 text-[10px] font-bold transition-all active:scale-95 ${
                opsDrawerOpen
                  ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                  : 'bg-slate-100 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
              }`}
              title="Backup, Restore & Auto-Expiry Tools"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Ops</span>
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh owner console"
              className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-500' : ''}`} />
            </button>
          </div>
        </div>

        {/* Collapsible Quick Ops Drawer (100% Header Action Parity) */}
        {opsDrawerOpen && (
          <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={onDownloadBackup}
              disabled={busyId === 'backup_export'}
              className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-bold active:scale-95 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="truncate max-w-full">
                {busyId === 'backup_export' ? 'Exporting...' : 'Full .zip'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpsDrawerOpen(false);
                onOpenBackupModal();
              }}
              className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[9.5px] font-bold active:scale-95"
            >
              <HardDriveUpload className="w-3.5 h-3.5" />
              <span className="truncate max-w-full">Restore</span>
            </button>
            <button
              type="button"
              onClick={onRunAutopilotSweep}
              disabled={busyId === 'autopilot_sweep'}
              className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-bold active:scale-95 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="truncate max-w-full">
                {busyId === 'autopilot_sweep' ? 'Sweeping...' : 'Auto-Sweep'}
              </span>
            </button>
          </div>
        )}

        {/* Horizontal Scrollable 6-Tab Pill Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pb-0.5">
          {tabs.map((t) => {
            const isActive =
              t.id === 'users'
                ? activeTab === 'users' && presenceFilter !== 'online'
                : activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id === 'users' && presenceFilter === 'online') {
                    onPresenceFilterChange('all');
                  }
                  onTabChange(t.id);
                }}
                className={`flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all active:scale-95 ${
                  isActive
                    ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm'
                    : 'bg-slate-100/90 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono font-black leading-none ${
                      t.badgeTone === 'amber'
                        ? 'bg-amber-400 text-slate-950'
                        : isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── Main Touch-Scrollable Content Body ─── */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-3 pt-3 pb-24 space-y-3">
        {/* ═══ TAB 1: OVERVIEW & SWITCHES ═══ */}
        {activeTab === 'overview' && (
          <>
            {loading && !overview ? (
              <div className="grid grid-cols-2 gap-2.5">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-slate-200/70 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 animate-pulse"
                  />
                ))}
              </div>
            ) : overview ? (
              <>
                {pendingPaymentsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onShowPendingOnlyChange(true);
                      onTabChange('payments');
                    }}
                    className="w-full text-left p-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 flex items-center justify-between gap-2.5 active:scale-[0.99] transition-transform"
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 block">
                        Pending Verification
                      </span>
                      <p className="text-xs font-semibold text-slate-900 dark:text-amber-200 mt-0.5 leading-snug">
                        {pendingPaymentsCount}টি নতুন bKash/Nagad/Binance Pay রিকোয়েস্ট Approve-এর অপেক্ষায় আছে
                      </p>
                    </div>
                    <span className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center flex-shrink-0">
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </button>
                )}

                {/* 2x2 Executive KPI Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total Users
                      </span>
                      <Users className="w-3.5 h-3.5 text-cyan-500" />
                    </div>
                    <p className="text-2xl font-mono font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                      {overview.users.total}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                      <span className="text-emerald-500 font-bold">{onlineUsersCount} On</span> · {overview.users.pro} Pro · {overview.users.free} Free · {overview.users.suspended} Susp
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Active Bots
                      </span>
                      <Bot className="w-3.5 h-3.5 text-emerald-500" />
                    </div>
                    <p className="text-2xl font-mono font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                      {overview.bots.total_active}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                      Std {overview.bots.standard} · Grid {overview.bots.grid} · Arb {overview.bots.arbitrage} · FX {overview.bots.forex}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Est. MRR
                      </span>
                      <DollarSign className="w-3.5 h-3.5 text-violet-500" />
                    </div>
                    <p className="text-2xl font-mono font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                      ${overview.revenue.estimated_mrr_usd.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                      Col: ${overview.revenue.total_collected_usd.toLocaleString()} · Pend: {pendingPaymentsCount}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        API Vault
                      </span>
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    </div>
                    <p className="text-2xl font-mono font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                      {overview.infrastructure.connected_exchanges}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                      AES-encrypted tenant keys
                    </p>
                  </div>
                </div>

                {/* Emergency Platform Switches */}
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-2.5">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    Platform Emergency Switches
                  </h2>

                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                          <Power className="w-3.5 h-3.5 text-rose-500 flex-shrink-0" />
                          <span>Global Admin Kill Switch</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          Immediately halts bot trading execution platform-wide.
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase flex-shrink-0 ${
                          overview.infrastructure.global_kill_switch
                            ? 'bg-rose-600 text-white'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {overview.infrastructure.global_kill_switch ? 'ACTIVE' : 'STANDBY'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleKillSwitch}
                      disabled={busyId === 'kill_switch'}
                      className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-50 ${
                        overview.infrastructure.global_kill_switch
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-900 dark:bg-slate-800 text-white border border-rose-500/30'
                      }`}
                    >
                      {busyId === 'kill_switch'
                        ? 'Updating...'
                        : overview.infrastructure.global_kill_switch
                          ? 'Kill Switch ACTIVE — Tap to Turn Off'
                          : 'Activate Global Kill Switch'}
                    </button>
                  </div>

                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                          <Wrench className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                          <span>Maintenance Mode</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          Pauses regular user traffic while Owner Console stays open.
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase flex-shrink-0 ${
                          overview.infrastructure.maintenance_mode
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {overview.infrastructure.maintenance_mode ? 'ENABLED' : 'LIVE'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleMaintenance}
                      disabled={busyId === 'maintenance'}
                      className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-50 ${
                        overview.infrastructure.maintenance_mode
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900 dark:bg-slate-800 text-white border border-amber-500/30'
                      }`}
                    >
                      {busyId === 'maintenance'
                        ? 'Updating...'
                        : overview.infrastructure.maintenance_mode
                          ? 'Maintenance ENABLED — Tap to Disable'
                          : 'Enable Maintenance Mode'}
                    </button>
                  </div>
                </div>

                {/* Quick Backup & Maintenance Actions */}
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-2">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    Zero-Code Operations
                  </h2>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={onDownloadBackup}
                      disabled={busyId === 'backup_export'}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold active:scale-[0.99] disabled:opacity-50"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Download className="w-4 h-4" />
                        {busyId === 'backup_export' ? 'Exporting Full .zip...' : 'Download Full Backup (.zip)'}
                      </span>
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </button>
                    <button
                      type="button"
                      onClick={onOpenBackupModal}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold active:scale-[0.99]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <HardDriveUpload className="w-4 h-4" />
                        Restore Platform Backup
                      </span>
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </button>
                    <button
                      type="button"
                      onClick={onRunAutopilotSweep}
                      disabled={busyId === 'autopilot_sweep'}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-xs font-bold active:scale-[0.99] disabled:opacity-50"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="w-4 h-4" />
                        {busyId === 'autopilot_sweep' ? 'Running Auto-Expiry Sweep...' : 'Run Auto-Expiry Sweep'}
                      </span>
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 text-center space-y-2.5">
                <ShieldAlert className="w-7 h-7 text-amber-500 mx-auto" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Could not load overview metrics.
                </p>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}
          </>
        )}

        {/* ═══ TAB 2: PAYMENTS APPROVAL ═══ */}
        {activeTab === 'payments' && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 space-y-2.5">
              <div>
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  bKash / Nagad / Rocket / Binance Pay
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  TrxID মিলিয়ে <strong>Approve (+30d)</strong> ট্যাপ করলেই অটোমেটিক Pro চালু হবে।
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onShowPendingOnlyChange(false)}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    !showPendingOnly
                      ? 'bg-cyan-600 text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  All ({payments.length})
                </button>
                <button
                  type="button"
                  onClick={() => onShowPendingOnlyChange(true)}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    showPendingOnly
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Pending ({pendingPaymentsCount})
                </button>
              </div>
            </div>

            {visiblePayments.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center">
                <CreditCard className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No matching payment transactions found.
                </p>
              </div>
            ) : (
              visiblePayments.map((tx) => (
                <div
                  key={tx.id}
                  className={`rounded-2xl border bg-white dark:bg-[#0B1120] p-3.5 space-y-2.5 ${
                    tx.status === 'pending_approval'
                      ? 'border-amber-500/40'
                      : 'border-slate-200/80 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate">
                        {tx.user_name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {tx.user_email}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase flex-shrink-0 ${
                        tx.status === 'paid'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : tx.status === 'pending_approval'
                            ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {tx.status.replace('_', ' ')}
                    </span>
                  </div>

                  {/* TrxID & Sender Monospace Box */}
                  <div className="rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200/80 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 font-mono text-[11px]">
                      <div className="font-bold text-slate-900 dark:text-white truncate select-all">
                        TrxID: {tx.trx_id}
                      </div>
                      {tx.sender_account && (
                        <div className="text-slate-500 dark:text-slate-400 truncate select-all text-[10.5px]">
                          From: {tx.sender_account}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyValue(`trx_${tx.id}`, tx.trx_id)}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[10px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 flex-shrink-0 active:scale-95"
                    >
                      {copiedKey === `trx_${tx.id}` ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedKey === `trx_${tx.id}` ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {/* Provider + Amount */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25">
                      {tx.provider}
                    </span>
                    <div className="text-right font-mono">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {tx.amount_bdt ? `৳${tx.amount_bdt.toLocaleString()} ` : ''}(${tx.amount_usd})
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        {tx.plan_tier.toUpperCase()} · {tx.billing_cycle}
                      </span>
                    </div>
                  </div>

                  {/* 1-Click Approve / Reject Row */}
                  {tx.status === 'pending_approval' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === `approve_${tx.id}`}
                        onClick={() => onApprovePayment(tx)}
                        className="py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{busyId === `approve_${tx.id}` ? 'Approving...' : 'Approve (+30d)'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `reject_${tx.id}`}
                        onClick={() => onRejectPayment(tx)}
                        className="py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{busyId === `reject_${tx.id}` ? 'Rejecting...' : 'Reject'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ═══ TAB 3: USERS & 1-CLICK SUPPORT ═══ */}
        {activeTab === 'users' && (
          <div className="space-y-3">
            {/* Temporary Password Banner */}
            {tempPasswordBanner && (
              <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs text-emerald-700 dark:text-emerald-300 leading-snug">
                    <strong>{tempPasswordBanner.email}</strong>-এর নতুন টেম্পোরারি পাসওয়ার্ড তৈরি হয়েছে:
                  </div>
                  <button
                    type="button"
                    onClick={onDismissTempPassword}
                    className="p-1 rounded-lg text-slate-400 hover:text-white"
                    aria-label="Dismiss password banner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/90 px-3 py-2 border border-emerald-500/30">
                  <span className="font-mono text-sm font-bold text-white select-all truncate">
                    {tempPasswordBanner.password}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyValue('temp_pwd', tempPasswordBanner.password)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10.5px] font-bold inline-flex items-center gap-1 flex-shrink-0 active:scale-95"
                  >
                    {copiedKey === 'temp_pwd' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'temp_pwd' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Search + Presence Filter Controls */}
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchQueryChange(e.target.value)}
                  placeholder="Search email or name..."
                  className="w-full h-9 pl-9 pr-8 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500/60"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchQueryChange('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onPresenceFilterChange('all')}
                  className={`py-1.5 rounded-lg text-[10.5px] font-bold transition-colors ${
                    presenceFilter === 'all'
                      ? 'bg-cyan-600 text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  All ({totalUsersCount})
                </button>
                <button
                  type="button"
                  onClick={() => onPresenceFilterChange('online')}
                  className={`py-1.5 rounded-lg text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                    presenceFilter === 'online'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      presenceFilter === 'online' ? 'bg-slate-950' : 'bg-emerald-500'
                    }`}
                  />
                  <span>On ({onlineUsersCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPresenceFilterChange('offline')}
                  className={`py-1.5 rounded-lg text-[10.5px] font-bold transition-colors ${
                    presenceFilter === 'offline'
                      ? 'bg-slate-700 text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Off ({offlineUsersCount})
                </button>
              </div>
            </div>

            {/* User Support Cards */}
            {users.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center">
                <Users className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No matching {presenceFilter !== 'all' ? `${presenceFilter} ` : ''}users found.
                </p>
              </div>
            ) : (
              users.map((u) => (
                <div
                  key={u.id}
                  className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-2.5"
                >
                  {/* User Identity + Presence */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-bold text-slate-900 dark:text-white truncate">
                          {u.full_name || 'Trader'}
                        </span>
                        {u.is_superuser && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-violet-500/20 text-violet-600 dark:text-violet-300">
                            OWNER
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {u.email}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      {u.is_online ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Online
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-slate-500/15 text-slate-500 dark:text-slate-400 border border-slate-500/20">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          {u.last_seen_at ? formatRelativeLastSeen(u.last_seen_at) : 'Offline'}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                          u.is_active
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {u.is_active ? 'Active' : 'Suspended'}
                      </span>
                    </div>
                  </div>

                  {/* Metadata & Plan Selector Row */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5 min-w-0">
                      <div>
                        {u.active_bot_count}/{u.bot_count} bots · {u.api_key_count} keys
                      </div>
                      <div>
                        {u.is_2fa_enabled ? '2FA On' : '2FA Off'} · {u.is_email_verified ? 'Verified' : 'Unverified'}
                      </div>
                      {u.subscription_expires_at && !u.is_superuser && (
                        <div className="text-[10px] text-cyan-600 dark:text-cyan-400">
                          Exp: {new Date(u.subscription_expires_at).toLocaleDateString()}
                        </div>
                      )}
                    </div>

                    {u.is_superuser ? (
                      <span className="text-[10px] font-mono font-bold text-violet-500 dark:text-violet-400 flex-shrink-0">
                        ENTERPRISE
                      </span>
                    ) : (
                      <select
                        value={u.plan_tier}
                        disabled={busyId === `plan_${u.id}`}
                        onChange={(e) => onPlanChange(u, e.target.value)}
                        className="h-8 px-2.5 text-xs font-bold rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white flex-shrink-0"
                      >
                        <option value="free">Free</option>
                        <option value="pro">Pro</option>
                        <option value="enterprise">Enterprise</option>
                      </select>
                    )}
                  </div>

                  {/* 1-Click Support Actions */}
                  {(u.is_online || !u.is_superuser) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {u.is_online && (
                        <button
                          type="button"
                          onClick={() => onOpenUserLiveLogs(u)}
                          className="flex-1 min-w-[110px] py-2 px-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-95"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                          <span>Live Logs</span>
                        </button>
                      )}
                      {!u.is_superuser && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === `ext_${u.id}`}
                            onClick={() => onExtend30Days(u)}
                            className="flex-1 min-w-[96px] py-2 px-2.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-[11px] font-bold inline-flex items-center justify-center gap-1 active:scale-95 disabled:opacity-50"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            <span>+30d Pro</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `pwd_${u.id}`}
                            onClick={() => onResetPassword(u)}
                            className="flex-1 min-w-[96px] py-2 px-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-bold inline-flex items-center justify-center gap-1 active:scale-95 disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Pass</span>
                          </button>
                          {u.is_2fa_enabled && (
                            <button
                              type="button"
                              disabled={busyId === `2fa_${u.id}`}
                              onClick={() => onReset2FA(u)}
                              className="py-2 px-2.5 rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300 text-[11px] font-bold active:scale-95 disabled:opacity-50"
                            >
                              Reset 2FA
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === `status_${u.id}`}
                            onClick={() => onToggleUserStatus(u)}
                            className={`py-2 px-3 rounded-xl border text-[11px] font-bold active:scale-95 disabled:opacity-50 ${
                              u.is_active
                                ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {u.is_active ? 'Suspend' : 'Activate'}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ═══ TAB 4: NO-CODE SETTINGS & GLOBAL NOTICE ═══ */}
        {activeTab === 'nocode' && (
          !platformCfg ? (
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 text-center space-y-2.5">
              <Settings className={`w-7 h-7 text-cyan-500 mx-auto ${loading ? 'animate-spin' : ''}`} />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {loading ? 'Loading No-Code platform settings...' : 'No-Code settings unavailable.'}
              </p>
              {!loading && (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          ) : (
          <form onSubmit={onSavePlatformConfig} className="space-y-3">
            {/* Section 1: Global Announcement */}
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-3">
              <div className="flex items-start gap-2">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center flex-shrink-0">
                  <Megaphone className="w-4 h-4 text-cyan-500" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    Global Announcement Banner
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    সব ইউজারের ড্যাশবোর্ডের একদম উপরে সাথে সাথে নোটিশ দেখাবে।
                  </p>
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <span className="text-xs font-bold text-slate-900 dark:text-white">Show Banner Live</span>
                <input
                  type="checkbox"
                  checked={platformCfg.announcement_active}
                  onChange={(e) =>
                    onPlatformCfgChange({ ...platformCfg, announcement_active: e.target.checked })
                  }
                  className="w-4 h-4 rounded text-cyan-500"
                />
              </label>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Banner Style
                </label>
                <select
                  value={platformCfg.announcement_type}
                  onChange={(e) =>
                    onPlatformCfgChange({
                      ...platformCfg,
                      announcement_type: e.target.value as PlatformNoCodeConfig['announcement_type'],
                    })
                  }
                  className="w-full h-10 px-3 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="info">Info (Cyan Banner)</option>
                  <option value="warning">Warning (Amber Banner)</option>
                  <option value="success">Success (Emerald Banner)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Notice Message
                </label>
                <textarea
                  rows={2}
                  value={platformCfg.announcement_message}
                  onChange={(e) =>
                    onPlatformCfgChange({ ...platformCfg, announcement_message: e.target.value })
                  }
                  placeholder="যেমন: আজ রাত ২টায় সার্ভার আপডেট চলবে / ঈদ অফারে Pro প্ল্যান ২০% ছাড়!"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500/60"
                />
              </div>

              {platformCfg.announcement_active && platformCfg.announcement_message.trim() && (
                <div
                  className={`rounded-xl px-3 py-2 border text-[11px] font-semibold leading-snug ${
                    platformCfg.announcement_type === 'warning'
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-200'
                      : platformCfg.announcement_type === 'success'
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
                        : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-200'
                  }`}
                >
                  <span className="text-[9px] font-black uppercase tracking-wider opacity-75 block mb-0.5">
                    Live Banner Preview
                  </span>
                  {platformCfg.announcement_message}
                </div>
              )}
            </div>

            {/* Section 2: Payment Numbers & Pricing */}
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-3">
              <div>
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  Payment Numbers &amp; Pricing
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  ইউজারদের Billing পেজে ঠিক এই নাম্বার ও দাম দেখাবে।
                </p>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    bKash Number &amp; Instruction
                  </label>
                  <input
                    type="text"
                    value={platformCfg.bkash_number}
                    onChange={(e) => onPlatformCfgChange({ ...platformCfg, bkash_number: e.target.value })}
                    className="w-full h-10 px-3 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Nagad Number &amp; Instruction
                  </label>
                  <input
                    type="text"
                    value={platformCfg.nagad_number}
                    onChange={(e) => onPlatformCfgChange({ ...platformCfg, nagad_number: e.target.value })}
                    className="w-full h-10 px-3 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Rocket Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={platformCfg.rocket_number}
                    onChange={(e) => onPlatformCfgChange({ ...platformCfg, rocket_number: e.target.value })}
                    className="w-full h-10 px-3 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Binance Pay ID / USDT TRC20
                  </label>
                  <input
                    type="text"
                    value={platformCfg.binance_pay_id}
                    onChange={(e) => onPlatformCfgChange({ ...platformCfg, binance_pay_id: e.target.value })}
                    className="w-full h-10 px-3 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Pro Monthly (৳)
                    </label>
                    <input
                      type="number"
                      value={platformCfg.pro_monthly_bdt}
                      onChange={(e) =>
                        onPlatformCfgChange({ ...platformCfg, pro_monthly_bdt: Number(e.target.value) })
                      }
                      className="w-full h-10 px-3 text-xs font-mono rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Pro Monthly ($)
                    </label>
                    <input
                      type="number"
                      value={platformCfg.pro_monthly_usd}
                      onChange={(e) =>
                        onPlatformCfgChange({ ...platformCfg, pro_monthly_usd: Number(e.target.value) })
                      }
                      className="w-full h-10 px-3 text-xs font-mono rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Pro Yearly Price (BDT ৳)
                  </label>
                  <input
                    type="number"
                    value={platformCfg.pro_yearly_bdt}
                    onChange={(e) =>
                      onPlatformCfgChange({ ...platformCfg, pro_yearly_bdt: Number(e.target.value) })
                    }
                    className="w-full h-10 px-3 text-xs font-mono rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Support Telegram / WhatsApp Link
                  </label>
                  <input
                    type="text"
                    value={platformCfg.support_url}
                    onChange={(e) => onPlatformCfgChange({ ...platformCfg, support_url: e.target.value })}
                    placeholder="https://t.me/YourSupportUsername"
                    className="w-full h-10 px-3 text-xs rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busyId === 'save_cfg'}
              className="w-full py-3 rounded-2xl bg-cyan-600 text-white text-xs font-extrabold uppercase tracking-wider shadow-lg active:scale-[0.99] disabled:opacity-50"
            >
              {busyId === 'save_cfg' ? 'Saving Settings...' : 'Save All No-Code Settings'}
            </button>
          </form>
          )
        )}

        {/* ═══ TAB 5: BOT FLEET ═══ */}
        {activeTab === 'bots' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setBotStatusFilter('all')}
                className={`py-1.5 rounded-lg text-[10.5px] font-bold ${
                  botStatusFilter === 'all' ? 'bg-cyan-600 text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                All ({bots.length})
              </button>
              <button
                type="button"
                onClick={() => setBotStatusFilter('active')}
                className={`py-1.5 rounded-lg text-[10.5px] font-bold ${
                  botStatusFilter === 'active' ? 'bg-emerald-600 text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Active ({activeBotsCount})
              </button>
              <button
                type="button"
                onClick={() => setBotStatusFilter('stopped')}
                className={`py-1.5 rounded-lg text-[10.5px] font-bold ${
                  botStatusFilter === 'stopped' ? 'bg-slate-700 text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Other ({bots.length - activeBotsCount})
              </button>
            </div>

            {visibleBots.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center">
                <Bot className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No bots in this view.
                </p>
              </div>
            ) : (
              visibleBots.map((b) => (
                <div
                  key={b.id}
                  className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate">
                        #{b.id} {b.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {b.owner_email}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase flex-shrink-0 ${
                        b.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-slate-500/15 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {b.exchange} · {b.market} ({b.strategy})
                    </span>
                    <span
                      className={`text-xs font-mono font-extrabold flex-shrink-0 ${
                        b.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      ${b.pnl.toFixed(2)}
                    </span>
                  </div>

                  {b.status === 'active' && (
                    <button
                      type="button"
                      disabled={busyId === `bot_${b.id}`}
                      onClick={() => onForceStopBot(b.id)}
                      className="w-full py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold active:scale-[0.99] disabled:opacity-50"
                    >
                      {busyId === `bot_${b.id}` ? 'Stopping...' : 'Force Stop Bot'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ═══ TAB 6: IMMUTABLE AUDIT LOGS ═══ */}
        {activeTab === 'audit' && (
          <div className="space-y-2.5">
            {auditLogs.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 text-center">
                <FileText className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No owner actions logged yet.
                </p>
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-mono text-[10px] font-bold truncate">
                      {log.action}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 flex-shrink-0">
                      {log.target_type} #{log.target_id}
                    </span>
                  </div>
                  <p className="text-[10.5px] font-mono text-slate-600 dark:text-slate-300 break-words bg-slate-50 dark:bg-black/40 rounded-lg px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                    {JSON.stringify(log.details)}
                  </p>
                  <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
                    <span>IP: {log.ip_address || 'n/a'}</span>
                    <span>{log.created_at ? new Date(log.created_at).toLocaleString() : ''}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MobileOwnerAdminShell;
