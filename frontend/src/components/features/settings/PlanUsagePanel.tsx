import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchMyPlanUsage } from '@/services/auth';
import { billingService, type PlatformNoCodeConfig } from '@/services/adminService';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import Button from '@/components/common/Button';
import {
    Crown,
    Cpu,
    Bot,
    Key,
    BarChart3,
    Sparkles,
    CreditCard,
    Coins,
    Smartphone,
    CheckCircle2,
    HelpCircle,
    Copy,
    Check,
    ArrowUpRight,
    FileText,
    Lock,
    X,
    CalendarClock,
    Zap,
    RefreshCw,
} from 'lucide-react';
import { SETTINGS_INPUT_CLASS, SettingsSectionCard } from './SettingsPrimitives';

interface PlanUsageResponse {
    plan_tier: string;
    display_name: string;
    is_unlimited: boolean;
    usage: {
        exchanges: number;
        active_bots: number;
        backtests_this_month: number;
        ai_calls_today: number;
    };
    limits: {
        max_exchanges: number | null;
        max_active_bots: number | null;
        max_backtests_per_month: number | null;
        max_ai_calls_per_day: number | null;
        ml_training_enabled: boolean;
        quant_ai_live_context_enabled?: boolean;
        quant_ai_provider_select_enabled?: boolean;
        smart_sr_pro_enabled?: boolean;
    };
}

interface BillingTransaction {
    id: number;
    provider: string;
    amount_usd: number;
    amount_bdt?: number | null;
    currency: string;
    plan_tier: string;
    billing_cycle: string;
    status: string;
    trx_id?: string | null;
    sender_account?: string | null;
    created_at: string | null;
}

interface BillingInfo {
    providers: { stripe: boolean; nowpayments: boolean };
    local_config?: PlatformNoCodeConfig;
    subscription: {
        status: string;
        provider: string;
        billing_cycle: string;
        current_period_end: string | null;
    } | null;
    transactions: BillingTransaction[];
}

const QuotaCard: React.FC<{
    icon: React.ReactNode;
    label: string;
    used: number;
    limit: number | null;
    accentClass: string;
}> = ({ icon, label, used, limit, accentClass }) => {
    const isUnlimited = limit === null;
    const pct = isUnlimited
        ? used > 0
            ? 18
            : 0
        : limit === 0
        ? used > 0
            ? 100
            : 0
        : Math.min(100, Math.round((used / limit) * 100));
    const nearLimit = !isUnlimited && ((limit === 0 && used > 0) || (limit > 0 && used / limit >= 0.8));

    return (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span className="p-1.5 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10">
                        {icon}
                    </span>
                    {label}
                </span>
                <span
                    className={`font-mono text-xs font-bold tabular-nums ${
                        nearLimit ? 'text-rose-500' : 'text-cyan-600 dark:text-cyan-400'
                    }`}
                >
                    {isUnlimited ? `${used} / ∞` : `${used} / ${limit}`}
                </span>
            </div>

            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                    className={`h-full rounded-full transition-all duration-300 ${
                        nearLimit ? 'bg-gradient-to-r from-amber-500 to-rose-500' : accentClass
                    }`}
                    style={{ width: `${Math.max(used > 0 ? 6 : 0, pct)}%` }}
                />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{isUnlimited ? 'Unlimited capacity' : `${Math.max(0, limit - used)} remaining`}</span>
                {!isUnlimited && <span className="font-mono tabular-nums">{pct}%</span>}
            </div>
        </div>
    );
};

const PlanUsagePanel: React.FC = () => {
    const { showToast } = useToast();
    const { loadUserData } = useSettings();
    const { isPhoneMobileUI } = useDeviceProfile();
    const [data, setData] = useState<PlanUsageResponse | null>(null);
    const [billing, setBilling] = useState<BillingInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [checkingOut, setCheckingOut] = useState<string | null>(null);

    const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
    const [receiptTx, setReceiptTx] = useState<BillingTransaction | null>(null);
    const [copiedDest, setCopiedDest] = useState(false);

    // Bangladesh & Direct Crypto Manual Payment State
    const [localMethod, setLocalMethod] = useState<'bkash' | 'nagad' | 'rocket' | 'binance_pay'>('bkash');
    const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
    const [senderAccount, setSenderAccount] = useState('');
    const [trxId, setTrxId] = useState('');
    const [note, setNote] = useState('');
    const [submittingLocal, setSubmittingLocal] = useState(false);

    const refreshAll = useCallback(async () => {
        const [usageRes, billingRes] = await Promise.all([
            fetchMyPlanUsage().catch(() => null),
            billingService.getSubscription().catch(() => null),
        ]);
        if (usageRes) setData(usageRes);
        if (billingRes) setBilling(billingRes);
    }, []);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const checkoutState = params.get('checkout');
        if (checkoutState === 'success') {
            showToast('Payment completed! Syncing your upgraded plan...', 'success');
            void loadUserData();
            params.delete('checkout');
            const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
            window.history.replaceState({}, '', nextUrl);
        } else if (checkoutState === 'canceled') {
            showToast('Checkout was canceled. Your current plan remains unchanged.', 'warning');
            params.delete('checkout');
            const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
            window.history.replaceState({}, '', nextUrl);
        }
    }, [loadUserData, showToast]);

    useEffect(() => {
        let alive = true;
        refreshAll().finally(() => {
            if (alive) setLoading(false);
        });
        return () => {
            alive = false;
        };
    }, [refreshAll]);

    const handleUpgrade = async (provider: 'stripe' | 'nowpayments') => {
        setCheckingOut(provider);
        try {
            const res = await billingService.createCheckout(provider, 'pro', billingCycle);
            if (res?.checkout_url) {
                window.location.href = res.checkout_url;
            }
        } catch (err: any) {
            const msg = err?.response?.data?.detail || err?.response?.data?.message || 'Checkout unavailable';
            showToast(msg, 'warning');
        } finally {
            setCheckingOut(null);
        }
    };

    const handleManualSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!senderAccount.trim() || !trxId.trim()) {
            showToast('Please enter your Sender Number/ID and Transaction ID (TrxID).', 'warning');
            return;
        }
        setSubmittingLocal(true);
        try {
            const res = await billingService.submitManualPayment({
                provider: localMethod,
                trx_id: trxId.trim(),
                sender_account: senderAccount.trim(),
                plan_tier: 'pro',
                billing_cycle: billingCycle,
                note: note.trim() || undefined,
            });
            showToast(res?.message || 'Payment submitted for verification!', 'success');
            setTrxId('');
            setSenderAccount('');
            setNote('');
            setIsCheckoutOpen(false);
            await refreshAll();
        } catch (err: any) {
            const msg = err?.response?.data?.detail || err?.response?.data?.message || 'Failed to submit payment';
            showToast(msg, 'error');
        } finally {
            setSubmittingLocal(false);
        }
    };

    if (loading) {
        return (
            <SettingsSectionCard title="Billing & Subscription" icon={<Crown className="w-5 h-5" />}>
                <div className="space-y-4 animate-pulse">
                    <div className="h-28 rounded-xl bg-slate-200 dark:bg-white/5" />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="h-24 rounded-xl bg-slate-200 dark:bg-white/5" />
                        <div className="h-24 rounded-xl bg-slate-200 dark:bg-white/5" />
                    </div>
                </div>
            </SettingsSectionCard>
        );
    }

    if (!data) {
        return (
            <SettingsSectionCard title="Billing & Subscription" icon={<Crown className="w-5 h-5" />}>
                <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                    Unable to load current plan quota details.
                </div>
            </SettingsSectionCard>
        );
    }

    const cfg = billing?.local_config;
    const priceUsd = billingCycle === 'yearly' ? (cfg?.pro_yearly_usd ?? 468) : (cfg?.pro_monthly_usd ?? 49);
    const priceBdt = billingCycle === 'yearly' ? (cfg?.pro_yearly_bdt ?? 52000) : (cfg?.pro_monthly_bdt ?? 5500);
    const monthlyUsd = cfg?.pro_monthly_usd ?? 49;
    const yearlyMonthlyEq = Math.round((cfg?.pro_yearly_usd ?? 468) / 12);
    const pendingTx = billing?.transactions?.find((t) => t.status === 'pending_approval');

    const isProActive = data.plan_tier === 'pro' || data.is_unlimited;
    const periodEnd = billing?.subscription?.current_period_end
        ? new Date(billing.subscription.current_period_end)
        : null;
    const daysLeft = periodEnd
        ? Math.max(0, Math.ceil((periodEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
        : null;

    const getDestinationNumber = () => {
        if (!cfg) return '01931645993';
        if (localMethod === 'bkash') return cfg.bkash_number || 'Not configured';
        if (localMethod === 'nagad') return cfg.nagad_number || 'Not configured';
        if (localMethod === 'rocket') return cfg.rocket_number || 'Not configured';
        return cfg.binance_pay_id || 'Not configured';
    };

    const handleCopyDestination = async () => {
        const val = getDestinationNumber();
        try {
            await navigator.clipboard.writeText(val);
            setCopiedDest(true);
            showToast('Copied account number/ID!', 'success');
            setTimeout(() => setCopiedDest(false), 2000);
        } catch {
            showToast('Copy failed. Please copy manually.', 'warning');
        }
    };

    const proCapabilities = [
        { label: 'Auto-ML & RL Model Training Studio', unlocked: data.limits.ml_training_enabled },
        { label: 'WallHunter & Full Depth OrderFlow', unlocked: isProActive },
        { label: 'Unlimited Parallel 1m Backtests', unlocked: isProActive },
        { label: 'Up to 5 Exchange Connections & 10 Bots', unlocked: isProActive },
        { label: '200 Daily Quant AI Copilot, Foundry & Sentiment Calls', unlocked: isProActive },
        { label: 'Quant AI Live Portfolio, Bot & Backtest Context', unlocked: data.limits.quant_ai_live_context_enabled ?? isProActive },
        { label: 'Smart Support & Resistance (MTF + L2 Wall Confluence)', unlocked: data.limits.smart_sr_pro_enabled ?? isProActive },
        { label: 'Smart Chase SL & Multi-Target TP Engine', unlocked: isProActive },
    ];

    return (
        <div className="space-y-6">
            {/* 1. Plan Hero & Subscription Status */}
            <SettingsSectionCard
                title="Subscription & Workspace Quotas"
                subtitle="Monitor live plan entitlements, feature unlocks, and billing history."
                icon={<Crown className="w-5 h-5" />}
                actions={
                    <div className="flex items-center gap-2">
                        {cfg?.support_url && (
                            <a
                                href={cfg.support_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25 hover:bg-cyan-500/20 transition-colors"
                            >
                                <HelpCircle className="w-3.5 h-3.5" />
                                Desk Support
                            </a>
                        )}
                        <span className="text-[11px] font-mono uppercase tracking-wider px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300">
                            Tier: {data.plan_tier}
                        </span>
                    </div>
                }
            >
                <div className="space-y-6">
                    {/* Hero Tier Banner */}
                    <div className="relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 via-indigo-500/10 to-violet-500/5 p-5">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                            <div className="space-y-2">
                                <div className="flex items-center gap-2.5 flex-wrap">
                                    <span className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
                                        {data.display_name}
                                    </span>
                                    {data.is_unlimited ? (
                                        <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-600 dark:text-violet-300 border border-violet-500/30">
                                            Owner Unlimited
                                        </span>
                                    ) : isProActive ? (
                                        <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                                            Active Subscription
                                        </span>
                                    ) : (
                                        <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                                            Starter Limits
                                        </span>
                                    )}
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                                    {billing?.subscription?.current_period_end ? (
                                        <span className="inline-flex items-center gap-1.5 flex-wrap">
                                            <CalendarClock className="w-3.5 h-3.5 text-cyan-500" />
                                            Active via{' '}
                                            <strong className="uppercase">{billing.subscription.provider}</strong> •
                                            Renews/Expires{' '}
                                            <strong>
                                                {new Date(billing.subscription.current_period_end).toLocaleDateString()}
                                            </strong>
                                            {daysLeft !== null && (
                                                <span className="font-mono text-cyan-600 dark:text-cyan-300 font-bold">
                                                    ({daysLeft}d left)
                                                </span>
                                            )}
                                        </span>
                                    ) : data.plan_tier === 'free' ? (
                                        `Unlock institutional order-flow telemetry, 10 concurrent bots, unlimited backtests, and Auto-ML Training starting at $${yearlyMonthlyEq}/mo billed yearly (or $${monthlyUsd}/mo).`
                                    ) : (
                                        'Active SaaS tier enforcement & monthly/daily resource telemetry.'
                                    )}
                                </p>
                            </div>

                            {!data.is_unlimited && (
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                                    <div className="inline-flex rounded-xl p-1 bg-white/80 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs font-semibold">
                                        <button
                                            type="button"
                                            onClick={() => setBillingCycle('monthly')}
                                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                                billingCycle === 'monthly'
                                                    ? 'bg-cyan-500 text-white shadow'
                                                    : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            ${monthlyUsd}/mo
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setBillingCycle('yearly')}
                                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                                billingCycle === 'yearly'
                                                    ? 'bg-violet-500 text-white shadow'
                                                    : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            ${yearlyMonthlyEq}/mo (Save 20%)
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => setIsCheckoutOpen(true)}
                                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 text-white text-xs font-bold shadow-lg shadow-cyan-500/20 hover:brightness-110 transition-all cursor-pointer"
                                    >
                                        <Zap className="w-3.5 h-3.5" />
                                        <span>{data.plan_tier === 'free' ? 'Upgrade to Pro' : 'Renew / Extend Plan'}</span>
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Pending Manual Payment Banner */}
                    {pendingTx && (
                        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
                                <div className="font-bold">
                                    ⏳ আপনার পেমেন্টটি ({pendingTx.provider.toUpperCase()} • TrxID:{' '}
                                    {pendingTx.trx_id || 'Submitted'}) ভেরিফিকেশনের অপেক্ষায় আছে।
                                </div>
                                <div>
                                    Owner আপনার TrxID অ্যাপ্রুভ করার সাথে সাথেই আপনার Pro প্ল্যান অটোমেটিক চালু হয়ে যাবে।
                                </div>
                            </div>
                            <Button
                                variant="secondary"
                                onClick={() => {
                                    void refreshAll();
                                    void loadUserData();
                                    showToast('Checked latest subscription status!', 'info');
                                }}
                            >
                                <span className="flex items-center gap-1.5 text-xs">
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Refresh Status
                                </span>
                            </Button>
                        </div>
                    )}

                    {/* 2. Live Resource Telemetry */}
                    <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                            Live Quota Utilization
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <QuotaCard
                                icon={<Key className="w-4 h-4 text-cyan-500" />}
                                label="Connected Exchanges"
                                used={data.usage.exchanges}
                                limit={data.limits.max_exchanges}
                                accentClass="bg-gradient-to-r from-cyan-500 to-sky-500"
                            />
                            <QuotaCard
                                icon={<Bot className="w-4 h-4 text-emerald-500" />}
                                label="Active Running Bots"
                                used={data.usage.active_bots}
                                limit={data.limits.max_active_bots}
                                accentClass="bg-gradient-to-r from-emerald-500 to-teal-500"
                            />
                            <QuotaCard
                                icon={<BarChart3 className="w-4 h-4 text-violet-500" />}
                                label="Monthly Backtests"
                                used={data.usage.backtests_this_month}
                                limit={data.limits.max_backtests_per_month}
                                accentClass="bg-gradient-to-r from-violet-500 to-indigo-500"
                            />
                            <QuotaCard
                                icon={<Sparkles className="w-4 h-4 text-amber-500" />}
                                label="Daily AI Strategy / Sentiment Calls"
                                used={data.usage.ai_calls_today}
                                limit={data.limits.max_ai_calls_per_day}
                                accentClass="bg-gradient-to-r from-amber-500 to-orange-500"
                            />
                        </div>
                    </div>

                    {/* 3. Pro Capabilities Matrix */}
                    <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                            Included Capabilities
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {proCapabilities.map((cap) => (
                                <div
                                    key={cap.label}
                                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
                                        cap.unlocked
                                            ? 'bg-emerald-500/[0.06] border-emerald-500/25 text-slate-800 dark:text-slate-100'
                                            : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    <span className="font-medium leading-snug">{cap.label}</span>
                                    {cap.unlocked ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                    ) : (
                                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </SettingsSectionCard>

            {/* 4. Billing & Invoices Table */}
            {billing && billing.transactions.length > 0 && (
                <SettingsSectionCard
                    title="Invoices & Payment History"
                    subtitle="Download or review verified transaction receipts."
                    icon={<FileText className="w-5 h-5" />}
                >
                    {isPhoneMobileUI ? (
                        <div className="space-y-2.5">
                            {billing.transactions.map((t) => (
                                <div
                                    key={t.id}
                                    className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-2"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                {t.plan_tier.toUpperCase()} ({t.billing_cycle})
                                            </div>
                                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                {t.created_at ? new Date(t.created_at).toLocaleDateString() : '—'} •{' '}
                                                {t.provider.toUpperCase()}
                                            </div>
                                        </div>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase shrink-0 ${
                                                t.status === 'paid'
                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                    : t.status === 'pending_approval'
                                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                                    : t.status === 'rejected'
                                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                    : 'bg-slate-500/15 text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            {t.status.replace('_', ' ')}
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/10 text-[11px] font-mono">
                                        <span className="text-cyan-600 dark:text-cyan-400 truncate">
                                            {t.trx_id || `#INV-${t.id}`}
                                        </span>
                                        <div className="flex items-center gap-2.5 shrink-0">
                                            <span className="font-black text-slate-900 dark:text-white">
                                                {t.amount_bdt ? `৳${t.amount_bdt.toLocaleString()} / ` : ''}${t.amount_usd}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setReceiptTx(t)}
                                                className="px-2 py-0.5 rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-sans font-bold text-[10.5px] cursor-pointer"
                                            >
                                                Receipt
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 dark:bg-white/[0.03] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    <tr>
                                        <th className="px-4 py-3 rounded-l-lg">Date</th>
                                        <th className="px-4 py-3">Plan & Cycle</th>
                                        <th className="px-4 py-3">Method</th>
                                        <th className="px-4 py-3">Reference / TrxID</th>
                                        <th className="px-4 py-3">Amount</th>
                                        <th className="px-4 py-3">Status</th>
                                        <th className="px-4 py-3 text-right rounded-r-lg">Receipt</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                                    {billing.transactions.map((t) => (
                                        <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                                            <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                {t.created_at ? new Date(t.created_at).toLocaleDateString() : '—'}
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                                {t.plan_tier.toUpperCase()} ({t.billing_cycle})
                                            </td>
                                            <td className="px-4 py-3 uppercase font-mono text-slate-500 dark:text-slate-400">
                                                {t.provider}
                                            </td>
                                            <td className="px-4 py-3 font-mono text-cyan-600 dark:text-cyan-400">
                                                {t.trx_id || `#INV-${t.id}`}
                                            </td>
                                            <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                {t.amount_bdt ? `৳${t.amount_bdt.toLocaleString()} / ` : ''}${t.amount_usd}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                        t.status === 'paid'
                                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                            : t.status === 'pending_approval'
                                                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                                            : t.status === 'rejected'
                                                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                            : 'bg-slate-500/15 text-slate-500 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {t.status.replace('_', ' ')}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => setReceiptTx(t)}
                                                    className="text-cyan-600 dark:text-cyan-400 hover:underline font-semibold cursor-pointer"
                                                >
                                                    View
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SettingsSectionCard>
            )}

            {/* 5. Checkout Modal */}
            {isCheckoutOpen && !data.is_unlimited && (() => {
                const checkoutContent = (
                    <div
                        className={
                            isPhoneMobileUI
                                ? 'w-full max-h-[88dvh] overflow-y-auto touch-pan-y overscroll-y-contain rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 p-4 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4'
                                : 'w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0A0F1C] border border-slate-200 dark:border-white/15 p-6 shadow-2xl space-y-5'
                        }
                        onClick={(e) => e.stopPropagation()}
                    >
                        {isPhoneMobileUI && (
                            <div className="flex justify-center -mt-1 pb-0.5">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>
                        )}
                        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <Cpu className="w-5 h-5 text-cyan-500" />
                                    <h3 className="text-lg font-black text-slate-900 dark:text-white">
                                        {data.plan_tier === 'free' ? 'Upgrade to Pro Trader' : 'Renew / Extend Pro Trader'}
                                    </h3>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                    5 Exchanges • 10 Concurrent Bots • Unlimited Backtests • 200 AI Calls/day • Auto-ML Studio
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsCheckoutOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Cycle Toggle + Price Summary */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/25">
                            <div>
                                <div className="text-xs uppercase font-bold tracking-wider text-cyan-600 dark:text-cyan-300">
                                    Selected Billing Total
                                </div>
                                <div className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                                    ${priceUsd}{' '}
                                    <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                                        / ৳{priceBdt.toLocaleString()} ({billingCycle === 'yearly' ? '1 Year' : '30 Days'})
                                    </span>
                                </div>
                            </div>

                            <div className="inline-flex rounded-xl p-1 bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs font-semibold">
                                <button
                                    type="button"
                                    onClick={() => setBillingCycle('monthly')}
                                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                        billingCycle === 'monthly' ? 'bg-cyan-500 text-white' : 'text-slate-500'
                                    }`}
                                >
                                    Monthly (30d)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setBillingCycle('yearly')}
                                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                        billingCycle === 'yearly' ? 'bg-violet-500 text-white' : 'text-slate-500'
                                    }`}
                                >
                                    Yearly (Save 20%)
                                </button>
                            </div>
                        </div>

                        {/* Bangladesh Local & Direct Crypto Payment */}
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-4">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                                    <Smartphone className="w-4 h-4" />
                                    Local Mobile Banking & Direct Crypto (Instant TrxID Submit)
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                    {(
                                        [
                                            { id: 'bkash', label: 'bKash' },
                                            { id: 'nagad', label: 'Nagad' },
                                            { id: 'rocket', label: 'Rocket' },
                                            { id: 'binance_pay', label: 'Binance Pay / USDT' },
                                        ] as const
                                    ).map((m) => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            onClick={() => setLocalMethod(m.id)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                                                localMethod === m.id
                                                    ? 'bg-cyan-500 text-white border-cyan-500'
                                                    : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                                            }`}
                                        >
                                            {m.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                                <div>
                                    ১. নিচের <strong>{localMethod.toUpperCase()}</strong> নাম্বার/আইডিতে{' '}
                                    <strong className="text-cyan-600 dark:text-cyan-300">
                                        {localMethod === 'binance_pay'
                                            ? `$${priceUsd} USDT`
                                            : `৳${priceBdt.toLocaleString()} BDT`}
                                    </strong>{' '}
                                    পাঠান:
                                </div>
                                <div className="flex items-center justify-between gap-2 bg-white dark:bg-black/40 border border-cyan-500/25 rounded-lg px-3 py-2">
                                    <span className="font-mono text-sm font-bold text-cyan-700 dark:text-cyan-300 select-all">
                                        {getDestinationNumber()}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleCopyDestination}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25 cursor-pointer"
                                    >
                                        {copiedDest ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                        {copiedDest ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    ২. টাকা পাঠানোর পর আপনার নাম্বার এবং Transaction ID (TrxID) নিচে দিয়ে Submit করুন—Owner ভেরিফাই করলেই অটোমেটিক Pro চালু হয়ে যাবে।
                                </div>
                            </div>

                            <form onSubmit={handleManualSubmit} className="space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <input
                                        type="text"
                                        required
                                        value={senderAccount}
                                        onChange={(e) => setSenderAccount(e.target.value)}
                                        placeholder={
                                            localMethod === 'binance_pay'
                                                ? 'Your Binance ID / Wallet'
                                                : 'Sender Number (e.g. 017XXXXXXXX)'
                                        }
                                        className={SETTINGS_INPUT_CLASS}
                                    />
                                    <input
                                        type="text"
                                        required
                                        value={trxId}
                                        onChange={(e) => setTrxId(e.target.value)}
                                        placeholder="Transaction ID (TrxID)"
                                        className={`${SETTINGS_INPUT_CLASS} font-mono`}
                                    />
                                </div>
                                <div className="flex flex-col sm:flex-row gap-3">
                                    <input
                                        type="text"
                                        value={note}
                                        onChange={(e) => setNote(e.target.value)}
                                        placeholder="Optional note (e.g. reference or account email)"
                                        className={`${SETTINGS_INPUT_CLASS} flex-1`}
                                    />
                                    <Button type="submit" variant="primary" disabled={submittingLocal}>
                                        <span className="flex items-center justify-center gap-1.5 text-xs whitespace-nowrap">
                                            <CheckCircle2 className="w-4 h-4" />
                                            {submittingLocal ? 'Submitting...' : 'Submit TrxID'}
                                        </span>
                                    </Button>
                                </div>
                            </form>
                        </div>

                        {/* International Gateways */}
                        {(billing?.providers?.stripe || billing?.providers?.nowpayments) && (
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-white/10">
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                    Or pay via automated international gateway:
                                </span>
                                <div className="flex flex-wrap gap-2">
                                    {billing?.providers?.stripe && (
                                        <Button
                                            variant="secondary"
                                            disabled={checkingOut !== null}
                                            onClick={() => handleUpgrade('stripe')}
                                        >
                                            <span className="flex items-center gap-1.5 text-xs">
                                                <CreditCard className="w-4 h-4" />
                                                {checkingOut === 'stripe' ? 'Redirecting...' : 'Card (Stripe)'}
                                            </span>
                                        </Button>
                                    )}
                                    {billing?.providers?.nowpayments && (
                                        <Button
                                            variant="secondary"
                                            disabled={checkingOut !== null}
                                            onClick={() => handleUpgrade('nowpayments')}
                                        >
                                            <span className="flex items-center gap-1.5 text-xs">
                                                <Coins className="w-4 h-4" />
                                                {checkingOut === 'nowpayments'
                                                    ? 'Redirecting...'
                                                    : 'Crypto (NOWPayments)'}
                                            </span>
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                );

                if (isPhoneMobileUI) {
                    return createPortal(
                        <div
                            className="fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                            onClick={() => setIsCheckoutOpen(false)}
                        >
                            {checkoutContent}
                        </div>,
                        document.body
                    );
                }

                return (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
                        onClick={() => setIsCheckoutOpen(false)}
                    >
                        {checkoutContent}
                    </div>
                );
            })()}

            {/* 6. Receipt Modal */}
            {receiptTx && (() => {
                const receiptContent = (
                    <div
                        className={
                            isPhoneMobileUI
                                ? 'w-full max-h-[85dvh] overflow-y-auto touch-pan-y overscroll-y-contain rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4'
                                : 'w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0F1C] border border-slate-200 dark:border-white/15 p-6 shadow-2xl space-y-4'
                        }
                        onClick={(e) => e.stopPropagation()}
                    >
                        {isPhoneMobileUI && (
                            <div className="flex justify-center -mt-1.5 pb-0.5">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>
                        )}
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
                            <div>
                                <div className="text-xs font-mono uppercase text-cyan-500 font-bold">
                                    CosmoQuantAI Receipt
                                </div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Invoice #{receiptTx.id}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setReceiptTx(null)}
                                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="space-y-2.5 text-xs">
                            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-white/5">
                                <span className="text-slate-500">Plan</span>
                                <span className="font-bold text-slate-900 dark:text-white">
                                    {receiptTx.plan_tier.toUpperCase()} ({receiptTx.billing_cycle})
                                </span>
                            </div>
                            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-white/5">
                                <span className="text-slate-500">Provider</span>
                                <span className="font-mono uppercase text-slate-800 dark:text-slate-200">
                                    {receiptTx.provider}
                                </span>
                            </div>
                            {receiptTx.trx_id && (
                                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-white/5">
                                    <span className="text-slate-500">Transaction ID</span>
                                    <span className="font-mono text-cyan-600 dark:text-cyan-400">
                                        {receiptTx.trx_id}
                                    </span>
                                </div>
                            )}
                            {receiptTx.sender_account && (
                                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-white/5">
                                    <span className="text-slate-500">Sender Account</span>
                                    <span className="font-mono text-slate-800 dark:text-slate-200">
                                        {receiptTx.sender_account}
                                    </span>
                                </div>
                            )}
                            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-white/5">
                                <span className="text-slate-500">Date</span>
                                <span className="font-mono text-slate-800 dark:text-slate-200">
                                    {receiptTx.created_at
                                        ? new Date(receiptTx.created_at).toLocaleString()
                                        : '—'}
                                </span>
                            </div>
                            <div className="flex justify-between py-1.5">
                                <span className="text-slate-500">Amount</span>
                                <span className="font-mono font-black text-base text-slate-900 dark:text-white">
                                    {receiptTx.amount_bdt ? `৳${receiptTx.amount_bdt.toLocaleString()} / ` : ''}$
                                    {receiptTx.amount_usd}
                                </span>
                            </div>
                        </div>

                        <div className={isPhoneMobileUI ? 'grid grid-cols-2 gap-2 pt-2' : 'flex justify-end gap-2 pt-2'}>
                            <Button
                                variant="secondary"
                                onClick={() => window.print()}
                                className={isPhoneMobileUI ? 'w-full justify-center' : ''}
                            >
                                Print Receipt
                            </Button>
                            <Button
                                variant="primary"
                                onClick={() => setReceiptTx(null)}
                                className={isPhoneMobileUI ? 'w-full justify-center' : ''}
                            >
                                Close
                            </Button>
                        </div>
                    </div>
                );

                if (isPhoneMobileUI) {
                    return createPortal(
                        <div
                            className="fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                            onClick={() => setReceiptTx(null)}
                        >
                            {receiptContent}
                        </div>,
                        document.body
                    );
                }

                return (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
                        onClick={() => setReceiptTx(null)}
                    >
                        {receiptContent}
                    </div>
                );
            })()}
        </div>
    );
};

export default PlanUsagePanel;
