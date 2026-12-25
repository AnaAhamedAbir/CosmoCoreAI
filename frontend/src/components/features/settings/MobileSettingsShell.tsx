import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Check,
    ChevronDown,
    CreditCard,
    Key,
    LayoutGrid,
    Shield,
    User,
    X,
} from 'lucide-react';
import type { ExchangeBalanceResult } from '@/services/settings';
import type { UserProfile } from '@/context/SettingsContext';

export interface MobileSettingsTabItem {
    id: string;
    label: string;
    shortLabel?: string;
    hint: string;
    icon: React.ReactNode;
}

export interface MobileSettingsShellProps {
    tabs: MobileSettingsTabItem[];
    activeTab: string;
    onSelectTab: (tabId: string) => void;
    userProfile: UserProfile;
    is2faEnabled: boolean;
    connectedKeysCount: number;
    exchangeBalances: ExchangeBalanceResult[];
    telegramConnected: boolean;
    children: React.ReactNode;
}

export const MobileSettingsShell: React.FC<MobileSettingsShellProps> = ({
    tabs,
    activeTab,
    onSelectTab,
    userProfile,
    is2faEnabled,
    connectedKeysCount,
    exchangeBalances,
    telegramConnected,
    children,
}) => {
    const [isDirectoryOpen, setIsDirectoryOpen] = useState(false);
    const bodyScrollRef = useRef<HTMLDivElement>(null);
    const activePillRef = useRef<HTMLButtonElement>(null);

    // Scroll body back to top and center active pill whenever section changes
    useEffect(() => {
        bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
        activePillRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }, [activeTab]);

    const totalEquityUsd = useMemo(() => {
        return exchangeBalances.reduce(
            (sum, item) => sum + (!item.error && Number.isFinite(item.total_usdt) ? item.total_usdt : 0),
            0
        );
    }, [exchangeBalances]);

    const isPro = Boolean(userProfile.is_pro || userProfile.plan_tier === 'pro' || userProfile.is_superuser);
    const securityScore = [
        Boolean(userProfile.is_email_verified),
        is2faEnabled,
        Boolean(userProfile.is_ip_whitelist_enabled && (userProfile.allowed_ips?.length || 0) > 0),
    ].filter(Boolean).length;

    const initials =
        (userProfile.fullName || 'T')
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((n) => n[0]?.toUpperCase() || '')
            .join('') || 'T';

    const currentTabObj = tabs.find((t) => t.id === activeTab) || tabs[0];
    const planLabel = userProfile.is_superuser
        ? 'OWNER'
        : (userProfile.plan_tier || 'free').toUpperCase();

    const isSecondarySectionActive = !['profile', 'billing', 'security', 'api-keys'].includes(activeTab);

    const getTabStatusTag = (tabId: string): { text: string; cls: string } | null => {
        if (tabId === 'security') {
            return is2faEnabled
                ? { text: '2FA ON', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' }
                : { text: '2FA OFF', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' };
        }
        if (tabId === 'api-keys') {
            return {
                text: `${connectedKeysCount} ${connectedKeysCount === 1 ? 'Key' : 'Keys'}`,
                cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
            };
        }
        if (tabId === 'notifications') {
            return telegramConnected
                ? { text: 'TG Live', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' }
                : { text: 'Not Linked', cls: 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-white/10' };
        }
        if (tabId === 'billing') {
            return {
                text: planLabel,
                cls:
                    planLabel === 'OWNER'
                        ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                        : planLabel === 'PRO'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
            };
        }
        return null;
    };

    const handlePickFromSheet = (id: string) => {
        onSelectTab(id);
        setIsDirectoryOpen(false);
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] text-slate-900 dark:text-white select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: User Identity + Plan Pill + 1-Tap All Sections Switcher */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white font-black text-xs flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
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
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-black text-slate-900 dark:text-white truncate">
                                    {userProfile.fullName || 'Workspace'}
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-extrabold uppercase border shrink-0 ${
                                        planLabel === 'OWNER'
                                            ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30'
                                            : planLabel === 'PRO'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    }`}
                                >
                                    {planLabel}
                                </span>
                            </div>
                            <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate leading-tight">
                                @{userProfile.username || 'trader'} • {connectedKeysCount} Keys
                                {totalEquityUsd > 0 ? ` • $${totalEquityUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : ''}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsDirectoryOpen(true)}
                        className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-[10.5px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 shrink-0 active:scale-95 cursor-pointer"
                    >
                        <span className="text-cyan-600 dark:text-cyan-400">{currentTabObj?.icon}</span>
                        <span className="max-w-[82px] truncate">{currentTabObj?.shortLabel || currentTabObj?.label}</span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                </div>

                {/* Row 2: Scrollable Quick-Jump Strip for All Settings Sections */}
                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar py-0.5">
                    {tabs.map((tab) => {
                        const isActive = activeTab === tab.id;
                        const hasWarningDot = tab.id === 'security' && !is2faEnabled;
                        const hasLiveDot = tab.id === 'notifications' && telegramConnected;
                        return (
                            <button
                                key={tab.id}
                                ref={isActive ? activePillRef : undefined}
                                type="button"
                                onClick={() => onSelectTab(tab.id)}
                                className={`relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40 shadow-sm'
                                        : 'bg-slate-100/80 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-slate-200/70 dark:border-white/5'
                                }`}
                            >
                                <span className={isActive ? 'text-cyan-600 dark:text-cyan-400' : 'text-slate-400'}>
                                    {tab.icon}
                                </span>
                                <span>{tab.shortLabel || tab.label}</span>
                                {tab.id === 'api-keys' && connectedKeysCount > 0 && (
                                    <span className="px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono text-[9px]">
                                        {connectedKeysCount}
                                    </span>
                                )}
                                {hasWarningDot && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                                {hasLiveDot && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                            </button>
                        );
                    })}
                </div>
            </header>

            {/* Main Scrollable Sub-Page Content */}
            <div
                ref={bodyScrollRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-3"
            >
                {/* Compact Account Status Shortcuts Banner on Profile Home */}
                {activeTab === 'profile' && (
                    <div className="grid grid-cols-3 gap-1.5">
                        <button
                            type="button"
                            onClick={() => onSelectTab('security')}
                            className="min-w-0 text-left rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-2 active:scale-[0.98] cursor-pointer"
                        >
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                Security ({securityScore}/3)
                            </span>
                            <span
                                className={`block font-mono font-black text-[11px] truncate mt-0.5 ${
                                    is2faEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                                }`}
                            >
                                {is2faEnabled ? '2FA Active' : 'Enable 2FA'}
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => onSelectTab('api-keys')}
                            className="min-w-0 text-left rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-2 active:scale-[0.98] cursor-pointer"
                        >
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                Vault ({connectedKeysCount})
                            </span>
                            <span className="block font-mono font-black text-[11px] text-cyan-600 dark:text-cyan-400 tabular-nums truncate mt-0.5">
                                {totalEquityUsd > 0
                                    ? `$${totalEquityUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                                    : connectedKeysCount > 0
                                    ? 'Connected'
                                    : 'Add Key'}
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => onSelectTab('notifications')}
                            className="min-w-0 text-left rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 px-2.5 py-2 active:scale-[0.98] cursor-pointer"
                        >
                            <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                Telegram
                            </span>
                            <span
                                className={`block font-mono font-black text-[11px] truncate mt-0.5 ${
                                    telegramConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {telegramConnected ? 'Linked' : 'Setup'}
                            </span>
                        </button>
                    </div>
                )}

                {activeTab === 'profile' && !isPro && (
                    <button
                        type="button"
                        onClick={() => onSelectTab('billing')}
                        className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-cyan-500/15 via-indigo-500/15 to-violet-500/15 border border-cyan-500/35 flex items-center justify-between text-xs active:scale-[0.99] cursor-pointer"
                    >
                        <span className="font-bold text-slate-900 dark:text-white">
                            Upgrade to Pro Trader
                        </span>
                        <span className="text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-300">
                            View Plans →
                        </span>
                    </button>
                )}

                {children}
            </div>

            {/* Bottom Thumb-Zone Quick Navigation Dock */}
            <nav
                aria-label="Settings Quick Navigation"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-1.5 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-5 gap-1">
                    {[
                        { id: 'profile', label: 'Profile', icon: <User className="w-4 h-4" /> },
                        { id: 'billing', label: 'Billing', icon: <CreditCard className="w-4 h-4" /> },
                        {
                            id: 'security',
                            label: 'Security',
                            icon: <Shield className="w-4 h-4" />,
                            warn: !is2faEnabled,
                        },
                        {
                            id: 'api-keys',
                            label: 'Keys',
                            icon: <Key className="w-4 h-4" />,
                            badge: connectedKeysCount > 0 ? connectedKeysCount : undefined,
                        },
                    ].map((item) => {
                        const isActive = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelectTab(item.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <div className="relative">
                                    {item.icon}
                                    {item.warn && (
                                        <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    )}
                                </div>
                                <span className="text-[9.5px] leading-none">{item.label}</span>
                                {item.badge !== undefined && (
                                    <span className="absolute top-0.5 right-1.5 px-1 min-w-[14px] h-[13px] rounded-full bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-bold flex items-center justify-center">
                                        {item.badge}
                                    </span>
                                )}
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        onClick={() => setIsDirectoryOpen(true)}
                        className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                            isSecondarySectionActive
                                ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                    >
                        <LayoutGrid className="w-4 h-4" />
                        <span className="text-[9.5px] leading-none">All</span>
                    </button>
                </div>
            </nav>

            {/* Portaled Frosted-Glass Settings Directory Bottom Sheet */}
            {isDirectoryOpen &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                        onClick={() => setIsDirectoryOpen(false)}
                    >
                        <div
                            className="w-full max-h-[82dvh] rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 flex flex-col overflow-hidden pb-[max(14px,env(safe-area-inset-bottom))]"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>

                            <div className="px-4 py-2 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between shrink-0">
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                                        Workspace Settings
                                    </h3>
                                    <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                        {tabs.length} sections • {planLabel} tier
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsDirectoryOpen(false)}
                                    className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                    aria-label="Close settings menu"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-3.5 space-y-1.5">
                                {tabs.map((tab) => {
                                    const isActive = activeTab === tab.id;
                                    const statusTag = getTabStatusTag(tab.id);
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => handlePickFromSheet(tab.id)}
                                            className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                                                isActive
                                                    ? 'bg-cyan-500/15 border-cyan-500/50 ring-1 ring-cyan-500/20'
                                                    : 'bg-white/75 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/10'
                                            }`}
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div
                                                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                                        isActive
                                                            ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-600 dark:text-cyan-300'
                                                            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {tab.icon}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                        {tab.label}
                                                    </div>
                                                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                                        {tab.hint}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {statusTag && (
                                                    <span
                                                        className={`px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold uppercase border ${statusTag.cls}`}
                                                    >
                                                        {statusTag.text}
                                                    </span>
                                                )}
                                                {isActive && <Check className="w-4 h-4 text-cyan-500" />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default MobileSettingsShell;
