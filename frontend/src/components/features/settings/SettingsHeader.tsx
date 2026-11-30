import React from 'react';
import {
    Crown,
    ShieldCheck,
    ShieldAlert,
    KeyRound,
    ArrowUpRight,
    CheckCircle2,
    Sparkles,
    Send,
} from 'lucide-react';
import type { UserProfile } from '@/context/SettingsContext';
import type { ExchangeBalanceResult } from '@/services/settings';

interface SettingsHeaderProps {
    userProfile: UserProfile;
    is2faEnabled: boolean;
    connectedKeysCount: number;
    exchangeBalances: ExchangeBalanceResult[];
    telegramConnected: boolean;
    onNavigateTab: (tabId: string) => void;
}

/**
 * Top workspace command header showing account identity, plan status, and live health pills.
 */
const SettingsHeader: React.FC<SettingsHeaderProps> = ({
    userProfile,
    is2faEnabled,
    connectedKeysCount,
    exchangeBalances,
    telegramConnected,
    onNavigateTab,
}) => {
    const isPro = Boolean(userProfile.is_pro || userProfile.plan_tier === 'pro' || userProfile.is_superuser);
    const totalEquity = exchangeBalances.reduce((acc, item) => acc + (item.error ? 0 : item.total_usdt || 0), 0);

    const initials = (userProfile.fullName || 'T')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((n) => n[0]?.toUpperCase() || '')
        .join('') || 'T';

    const securityScore = [
        Boolean(userProfile.is_email_verified),
        is2faEnabled,
        Boolean(userProfile.is_ip_whitelist_enabled && (userProfile.allowed_ips?.length || 0) > 0),
    ].filter(Boolean).length;

    return (
        <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-5 sm:p-6 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
            {/* Subtle ambient gradient accent */}
            <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-indigo-500/10 blur-3xl" />

            <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                {/* Identity block */}
                <div className="flex items-center gap-4 min-w-0">
                    <div
                        className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center font-black text-xl text-white shrink-0 overflow-hidden shadow-lg ${
                            isPro
                                ? 'bg-gradient-to-br from-cyan-500 via-indigo-500 to-violet-600 ring-2 ring-cyan-400/40'
                                : 'bg-gradient-to-br from-slate-600 to-slate-800 ring-1 ring-white/15'
                        }`}
                    >
                        {userProfile.avatar_url ? (
                            <img
                                src={userProfile.avatar_url}
                                alt={userProfile.fullName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            initials
                        )}
                    </div>

                    <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                                {userProfile.fullName || 'Quant Trader'}
                            </h1>

                            {userProfile.is_superuser ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30">
                                    <Sparkles className="w-3 h-3" />
                                    Owner Unlimited
                                </span>
                            ) : isPro ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30">
                                    <Crown className="w-3 h-3" />
                                    Pro Trader
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10">
                                    Free Tier
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                            <span className="truncate">{userProfile.email}</span>
                            {userProfile.is_email_verified && (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Verified
                                </span>
                            )}
                            <span className="hidden sm:inline text-slate-300 dark:text-slate-700">•</span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {userProfile.timezone} / {userProfile.currency}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Live Telemetry Pills + Plan CTA */}
                <div className="flex flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={() => onNavigateTab('security')}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                            is2faEnabled
                                ? 'bg-emerald-500/10 border-emerald-500/25 hover:border-emerald-500/50'
                                : 'bg-amber-500/10 border-amber-500/25 hover:border-amber-500/50'
                        }`}
                    >
                        {is2faEnabled ? (
                            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                        )}
                        <div>
                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                                Security
                            </div>
                            <div
                                className={`text-xs font-mono font-bold ${
                                    is2faEnabled
                                        ? 'text-emerald-600 dark:text-emerald-300'
                                        : 'text-amber-600 dark:text-amber-300'
                                }`}
                            >
                                {securityScore}/3 Checks
                            </div>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => onNavigateTab('api-keys')}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 text-left transition-all cursor-pointer"
                    >
                        <KeyRound className="w-4 h-4 text-cyan-500 shrink-0" />
                        <div>
                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                                Venues ({connectedKeysCount})
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                                ${totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => onNavigateTab('notifications')}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 text-left transition-all cursor-pointer"
                    >
                        <Send className={`w-4 h-4 shrink-0 ${telegramConnected ? 'text-cyan-500' : 'text-slate-400'}`} />
                        <div>
                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                                Telegram
                            </div>
                            <div
                                className={`text-xs font-mono font-bold ${
                                    telegramConnected
                                        ? 'text-cyan-600 dark:text-cyan-300'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {telegramConnected ? 'Connected' : 'Setup'}
                            </div>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => onNavigateTab('billing')}
                        className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isPro
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25'
                                : 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-white shadow-lg shadow-cyan-500/20 hover:brightness-110'
                        }`}
                    >
                        <Crown className="w-3.5 h-3.5" />
                        <span>{isPro ? 'Manage Plan' : 'Upgrade Pro'}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SettingsHeader;
