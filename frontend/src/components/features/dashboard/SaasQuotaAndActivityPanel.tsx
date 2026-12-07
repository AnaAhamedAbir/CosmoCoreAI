import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Crown,
    Bell,
    CheckCheck,
    ArrowUpRight,
    Sparkles,
    AlertTriangle,
    Info,
    CheckCircle2,
} from 'lucide-react';
import { QuotaSummary } from '@/services/dashboard';
import { systemNotificationService } from '@/services/systemNotificationService';
import type { SystemNotificationItem } from '@/types/systemNotification';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';

interface Props {
    quota?: QuotaSummary | null;
}

const QuotaBar: React.FC<{
    label: string;
    used: number;
    limit: number | null;
    isUnlimited: boolean;
}> = ({ label, used, limit, isUnlimited }) => {
    const unlimited = isUnlimited || limit === null;
    const pct = unlimited ? Math.min(100, used > 0 ? 18 : 0) : limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    const nearLimit = !unlimited && limit > 0 && used / limit >= 0.8;

    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-600 dark:text-gray-300 font-semibold">{label}</span>
                <span className={`font-black tabular-nums ${nearLimit ? 'text-amber-600 dark:text-amber-300' : 'text-slate-900 dark:text-white'}`}>
                    {used} / {unlimited ? '∞' : limit}
                </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                    className={`h-full rounded-full transition-all duration-300 ${
                        nearLimit
                            ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                            : 'bg-gradient-to-r from-cyan-500 to-indigo-500'
                    }`}
                    style={{ width: `${Math.max(pct, used > 0 ? 6 : 0)}%` }}
                />
            </div>
        </div>
    );
};

const formatAgo = (iso?: string): string => {
    if (!iso) return '';
    // Normalize naive UTC ISO timestamps (missing trailing Z or +/-offset) so local TZ doesn't skew relative time
    const normalized = /(?:Z|[+-]\d{2}:\d{2})$/i.test(iso) ? iso : `${iso}Z`;
    const ts = new Date(normalized).getTime();
    if (!Number.isFinite(ts)) return '';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
};

const SaasQuotaAndActivityPanel: React.FC<Props> = ({ quota }) => {
    const navigate = useNavigate();
    const [notifications, setNotifications] = useState<SystemNotificationItem[]>([]);
    const [unreadTotal, setUnreadTotal] = useState(0);
    const [loadingNotifs, setLoadingNotifs] = useState(true);

    const fetchActivity = useCallback(async () => {
        try {
            const res = await systemNotificationService.list({ limit: 5 });
            setNotifications(Array.isArray(res.items) ? res.items : []);
            setUnreadTotal(res.unread_counts?.total ?? 0);
        } catch (err) {
            console.error('Failed to load activity feed:', err);
        } finally {
            setLoadingNotifs(false);
        }
    }, []);

    useEffect(() => {
        fetchActivity();
        const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fetchActivity();
        }, 45000);
        return () => clearInterval(timer);
    }, [fetchActivity]);

    const handleMarkAllRead = async () => {
        try {
            await systemNotificationService.markAllRead();
            setUnreadTotal(0);
            setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        } catch (err) {
            console.error('Mark all read failed:', err);
        }
    };

    const tier = quota?.plan_tier || 'free';
    const isFree = tier === 'free' && !quota?.is_unlimited;

    return (
        <div className="space-y-4">
            {/* 1. SaaS Plan & Quota Utilization Card */}
            {quota && (
                <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/25 text-amber-600 dark:text-amber-300">
                                <Crown className="w-4 h-4" />
                            </div>
                            <div>
                                <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                    Workspace Quotas
                                </h2>
                                <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                                    {quota.display_name}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate(`${getPathFromView(AppView.SETTINGS)}/billing`)}
                            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-black uppercase tracking-wider cursor-pointer transition-colors flex items-center gap-1 ${
                                isFree
                                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 hover:brightness-110'
                                    : 'bg-cyan-500/10 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20'
                            }`}
                        >
                            <span>{isFree ? 'Upgrade Pro' : 'Plan Details'}</span>
                            <ArrowUpRight className="w-3 h-3" />
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <QuotaBar
                            label="Exchanges"
                            used={quota.usage.exchanges}
                            limit={quota.limits.max_exchanges}
                            isUnlimited={quota.is_unlimited}
                        />
                        <QuotaBar
                            label="Active Bots"
                            used={quota.usage.active_bots}
                            limit={quota.limits.max_active_bots}
                            isUnlimited={quota.is_unlimited}
                        />
                        <QuotaBar
                            label="Backtests (Mo)"
                            used={quota.usage.backtests_this_month}
                            limit={quota.limits.max_backtests_per_month}
                            isUnlimited={quota.is_unlimited}
                        />
                        <QuotaBar
                            label="AI Calls (Day)"
                            used={quota.usage.ai_calls_today}
                            limit={quota.limits.max_ai_calls_per_day}
                            isUnlimited={quota.is_unlimited}
                        />
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/10 text-[10.5px] font-mono">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-gray-300">
                            <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                            Auto-ML &amp; RL Training
                        </span>
                        <span
                            className={`px-2 py-0.5 rounded font-black uppercase ${
                                quota.limits.ml_training_enabled
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                    : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-400'
                            }`}
                        >
                            {quota.limits.ml_training_enabled ? 'Unlocked' : 'Pro Tier'}
                        </span>
                    </div>
                </div>
            )}

            {/* 2. Live Execution & Alert Activity Feed */}
            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/25 text-indigo-600 dark:text-indigo-300">
                            <Bell className="w-4 h-4" />
                        </div>
                        <div>
                            <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                                <span>Live Activity Feed</span>
                                {unreadTotal > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-mono font-black">
                                        {unreadTotal}
                                    </span>
                                )}
                            </h2>
                            <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                                Real bot fills, WallHunter &amp; trade alerts
                            </p>
                        </div>
                    </div>

                    {unreadTotal > 0 && (
                        <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-[10px] font-mono font-bold text-slate-600 dark:text-gray-300 cursor-pointer"
                            title="Mark all notifications read"
                        >
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Read all</span>
                        </button>
                    )}
                </div>

                {loadingNotifs ? (
                    <div className="space-y-2 animate-pulse">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-[#0a101d]" />
                        ))}
                    </div>
                ) : notifications.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 text-center py-5 px-3 text-xs font-mono text-slate-500 dark:text-gray-400">
                        No live execution events recorded yet. Bot fills and bracket triggers will appear here automatically.
                    </div>
                ) : (
                    <div className="space-y-2">
                        {notifications.map((n) => {
                            const sev = String(n.severity || 'info').toLowerCase();
                            const Icon =
                                sev === 'error' || sev === 'critical' || sev === 'warning'
                                    ? AlertTriangle
                                    : sev === 'success'
                                        ? CheckCircle2
                                        : Info;
                            const iconColor =
                                sev === 'error' || sev === 'critical'
                                    ? 'text-rose-500'
                                    : sev === 'warning'
                                        ? 'text-amber-500'
                                        : sev === 'success'
                                            ? 'text-emerald-500'
                                            : 'text-cyan-500';

                            return (
                                <div
                                    key={n.id}
                                    className={`p-2.5 rounded-xl border transition-colors ${
                                        !n.is_read
                                            ? 'bg-cyan-500/[0.06] dark:bg-cyan-500/[0.07] border-cyan-500/25'
                                            : 'bg-slate-50 dark:bg-[#0a101d] border-slate-200/70 dark:border-white/10'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-start gap-2 min-w-0">
                                            <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${iconColor}`} />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                    {n.title}
                                                </p>
                                                <p className="text-[11px] text-slate-500 dark:text-gray-400 line-clamp-2">
                                                    {n.message}
                                                </p>
                                            </div>
                                        </div>
                                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                            {formatAgo(n.created_at)}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default SaasQuotaAndActivityPanel;
