import React, { useEffect, useState, useCallback } from 'react';
import {
    ShieldAlert,
    ShieldCheck,
    RotateCcw,
    Save,
    Loader2,
    Flame,
    Lock,
    Settings2,
} from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import {
    fetchAccountRiskGuard,
    updateAccountRiskGuard,
    resetAccountRiskGuard,
    type AccountRiskGuardStatus,
} from '@/services/settings';
import { SettingsSectionCard, SETTINGS_INPUT_CLASS } from './SettingsPrimitives';

interface AccountRiskGuardPanelProps {
    mode?: 'full' | 'banner';
    onOpenSettings?: () => void;
    onStatusChange?: (status: AccountRiskGuardStatus) => void;
}

const QUICK_LIMITS = [50, 100, 250, 500, 1000];

const AccountRiskGuardPanel: React.FC<AccountRiskGuardPanelProps> = ({
    mode = 'full',
    onOpenSettings,
    onStatusChange,
}) => {
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const [status, setStatus] = useState<AccountRiskGuardStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);

    // Local editable form fields (full mode)
    const [enabled, setEnabled] = useState(false);
    const [dailyMaxLoss, setDailyMaxLoss] = useState('100');
    const [actionOnBreach, setActionOnBreach] = useState<'stop_all_keep_positions' | 'stop_all_close_positions'>(
        'stop_all_keep_positions'
    );
    const [blockNewStarts, setBlockNewStarts] = useState(true);
    const [includePaperTrades, setIncludePaperTrades] = useState(false);

    const loadStatus = useCallback(async () => {
        try {
            const data = await fetchAccountRiskGuard();
            setStatus(data);
            setEnabled(data.enabled);
            setDailyMaxLoss(String(data.daily_max_loss_usd));
            setActionOnBreach(data.action_on_breach);
            setBlockNewStarts(data.block_new_starts);
            setIncludePaperTrades(data.include_paper_trades);
            onStatusChange?.(data);
        } catch {
            // Non-fatal in banner mode
        } finally {
            setLoading(false);
        }
    }, [onStatusChange]);

    useEffect(() => {
        loadStatus();
    }, [loadStatus]);

    const handleSave = async () => {
        const parsedLimit = Number(dailyMaxLoss);
        if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
            showToast('Daily Max Loss must be at least $1.', 'warning');
            return;
        }
        setSaving(true);
        try {
            const updated = await updateAccountRiskGuard({
                enabled,
                daily_max_loss_usd: parsedLimit,
                action_on_breach: actionOnBreach,
                block_new_starts: blockNewStarts,
                include_paper_trades: includePaperTrades,
            });
            setStatus(updated);
            onStatusChange?.(updated);
            showToast(
                updated.enabled
                    ? `Account Risk Guard armed (-$${updated.daily_max_loss_usd.toFixed(0)}/day limit)`
                    : 'Account Risk Guard disabled',
                'success'
            );
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to save Risk Guard settings', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleReset = async () => {
        setResetting(true);
        try {
            const updated = await resetAccountRiskGuard(true);
            setStatus(updated);
            onStatusChange?.(updated);
            showToast('Kill-Switch reset. You may resume live trading.', 'success');
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to reset Kill-Switch', 'error');
        } finally {
            setResetting(false);
        }
    };

    if (mode === 'banner') {
        if (loading || !status) return null;
        if (!status.enabled && !status.is_tripped) return null;

        const isTripped = status.is_tripped;
        const pct = Math.min(100, Math.max(0, status.loss_used_pct || 0));
        const barColor = isTripped
            ? 'bg-rose-500'
            : pct >= 75
                ? 'bg-amber-500'
                : 'bg-emerald-500';

        return (
            <div
                className={`rounded-2xl border p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isTripped
                        ? 'bg-rose-500/10 border-rose-500/40'
                        : pct >= 75
                            ? 'bg-amber-500/[0.08] border-amber-500/30'
                            : 'bg-emerald-500/[0.06] border-emerald-500/25'
                }`}
            >
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isTripped
                                ? 'bg-rose-500/20 text-rose-500'
                                : pct >= 75
                                    ? 'bg-amber-500/20 text-amber-500'
                                    : 'bg-emerald-500/15 text-emerald-500'
                        }`}
                    >
                        {isTripped ? <ShieldAlert className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                {isTripped ? 'Account Kill-Switch Active' : 'Account Daily Risk Guard'}
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                                Limit: -${status.daily_max_loss_usd.toLocaleString()} / day (UTC)
                            </span>
                            <span
                                className={`text-[11px] font-mono font-bold ${
                                    status.daily_realized_pnl_usd < 0
                                        ? 'text-rose-500'
                                        : 'text-emerald-500'
                                }`}
                            >
                                Today: {status.daily_realized_pnl_usd >= 0 ? '+' : '-'}$
                                {Math.abs(status.daily_realized_pnl_usd).toFixed(2)}
                            </span>
                        </div>
                        {isTripped && status.tripped_reason ? (
                            <p className="text-[11px] text-rose-600 dark:text-rose-300 mt-0.5">
                                {status.tripped_reason} ({status.bots_stopped_on_breach} bot(s) stopped).
                            </p>
                        ) : (
                            <div className="mt-1.5 flex items-center gap-2 max-w-md">
                                <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                    <div
                                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                    ${status.remaining_loss_budget_usd.toFixed(0)} budget left
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {isTripped && (
                        <Button variant="secondary" onClick={handleReset} disabled={resetting}>
                            <span className="flex items-center gap-1.5 text-xs text-rose-500 font-bold">
                                {resetting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                )}
                                Reset Kill-Switch
                            </span>
                        </Button>
                    )}
                    {onOpenSettings && (
                        <button
                            type="button"
                            onClick={onOpenSettings}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-cyan-500/40 cursor-pointer"
                        >
                            <Settings2 className="w-3.5 h-3.5" />
                            Configure
                        </button>
                    )}
                </div>
            </div>
        );
    }

    // FULL SETTINGS MODE
    const pct = Math.min(100, Math.max(0, status?.loss_used_pct || 0));

    return (
        <SettingsSectionCard
            title="Account-Level Daily Max Loss Kill-Switch"
            subtitle="Portfolio-wide circuit breaker across all active bots. Automatically halts automation if cumulative daily realized losses exceed your threshold."
            icon={<ShieldAlert className="w-5 h-5" />}
            actions={
                <Button onClick={handleSave} disabled={saving || loading}>
                    <span className="flex items-center gap-1.5 text-xs">
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        {saving ? 'Saving...' : 'Save Risk Guard'}
                    </span>
                </Button>
            }
        >
            {loading ? (
                <div className="py-8 flex items-center justify-center text-xs font-mono text-slate-400 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading Risk Guard status...
                </div>
            ) : (
                <div className="space-y-5">
                    {/* Live UTC Daily Budget Card */}
                    {status && (
                        <div
                            className={`rounded-xl border p-4 space-y-3 ${
                                status.is_tripped
                                    ? 'bg-rose-500/10 border-rose-500/40'
                                    : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/10'
                            }`}
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span
                                        className={`w-2.5 h-2.5 rounded-full ${
                                            status.is_tripped
                                                ? 'bg-rose-500 animate-pulse'
                                                : status.enabled
                                                    ? 'bg-emerald-500 animate-pulse'
                                                    : 'bg-slate-400'
                                        }`}
                                    />
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                                        {status.is_tripped
                                            ? 'KILL-SWITCH TRIPPED'
                                            : status.enabled
                                                ? 'ARMED & MONITORING'
                                                : 'DISARMED'}
                                    </span>
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                        UTC Day: {status.utc_date}
                                    </span>
                                </div>

                                {status.is_tripped && (
                                    <Button variant="secondary" onClick={handleReset} disabled={resetting}>
                                        <span className="flex items-center gap-1.5 text-xs text-rose-500 font-bold">
                                            {resetting ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                <RotateCcw className="w-3.5 h-3.5" />
                                            )}
                                            Reset Kill-Switch &amp; Zero Today&apos;s Counter
                                        </span>
                                    </Button>
                                )}
                            </div>

                            {status.is_tripped && status.tripped_reason && (
                                <p className="text-xs text-rose-600 dark:text-rose-300 font-medium">
                                    {status.tripped_reason}
                                </p>
                            )}

                            <div className={`grid ${isPhoneMobileUI ? 'grid-cols-3 gap-1.5' : 'grid-cols-1 sm:grid-cols-3 gap-3'} text-xs font-mono`}>
                                <div className={`min-w-0 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 ${isPhoneMobileUI ? 'p-2' : 'p-3'}`}>
                                    <div className={`${isPhoneMobileUI ? 'text-[8.5px]' : 'text-[10px]'} uppercase font-sans font-bold text-slate-400 truncate`}>
                                        {isPhoneMobileUI ? 'Today PnL' : 'Daily Realized PnL'}
                                    </div>
                                    <div
                                        className={`${isPhoneMobileUI ? 'text-xs' : 'text-base'} font-black mt-0.5 truncate ${
                                            status.daily_realized_pnl_usd < 0 ? 'text-rose-500' : 'text-emerald-500'
                                        }`}
                                    >
                                        {status.daily_realized_pnl_usd >= 0 ? '+' : '-'}$
                                        {Math.abs(status.daily_realized_pnl_usd).toFixed(2)}
                                    </div>
                                </div>
                                <div className={`min-w-0 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 ${isPhoneMobileUI ? 'p-2' : 'p-3'}`}>
                                    <div className={`${isPhoneMobileUI ? 'text-[8.5px]' : 'text-[10px]'} uppercase font-sans font-bold text-slate-400 truncate`}>
                                        {isPhoneMobileUI ? 'Used' : 'Loss Budget Used'}
                                    </div>
                                    <div className={`${isPhoneMobileUI ? 'text-xs' : 'text-base'} font-black text-slate-900 dark:text-white mt-0.5 truncate`}>
                                        ${status.daily_loss_used_usd.toFixed(isPhoneMobileUI ? 0 : 2)}{' '}
                                        <span className="text-[10px] text-slate-400">({pct.toFixed(0)}%)</span>
                                    </div>
                                </div>
                                <div className={`min-w-0 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 ${isPhoneMobileUI ? 'p-2' : 'p-3'}`}>
                                    <div className={`${isPhoneMobileUI ? 'text-[8.5px]' : 'text-[10px]'} uppercase font-sans font-bold text-slate-400 truncate`}>
                                        {isPhoneMobileUI ? 'Buffer' : 'Remaining Buffer'}
                                    </div>
                                    <div className={`${isPhoneMobileUI ? 'text-xs' : 'text-base'} font-black text-cyan-600 dark:text-cyan-400 mt-0.5 truncate`}>
                                        ${status.remaining_loss_budget_usd.toFixed(isPhoneMobileUI ? 0 : 2)}
                                    </div>
                                </div>
                            </div>

                            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                        status.is_tripped
                                            ? 'bg-rose-500'
                                            : pct >= 75
                                                ? 'bg-amber-500'
                                                : 'bg-emerald-500'
                                    }`}
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                        </div>
                    )}

                    {/* Enable Master Switch */}
                    <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10">
                        <div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white">
                                Enable Account Daily Max Loss Kill-Switch
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Stops all running bots across your account when today&apos;s realized losses hit your limit.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setEnabled((v) => !v)}
                            className={`relative w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                                enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                        >
                            <span
                                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                                    enabled ? 'translate-x-6' : 'translate-x-0'
                                }`}
                            />
                        </button>
                    </div>

                    {/* Daily Max Loss Limit */}
                    <div className="space-y-2">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Daily Max Realized Loss Limit (USD)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className={isPhoneMobileUI ? 'relative w-full' : 'relative w-44'}>
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">
                                    -$
                                </span>
                                <input
                                    type="number"
                                    min={1}
                                    step={10}
                                    value={dailyMaxLoss}
                                    onChange={(e) => setDailyMaxLoss(e.target.value)}
                                    className={`${SETTINGS_INPUT_CLASS} pl-9 font-mono font-bold`}
                                />
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {QUICK_LIMITS.map((amt) => (
                                    <button
                                        key={amt}
                                        type="button"
                                        onClick={() => setDailyMaxLoss(String(amt))}
                                        className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                                            Number(dailyMaxLoss) === amt
                                                ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-600 dark:text-cyan-300'
                                                : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-cyan-500/35'
                                        }`}
                                    >
                                        -${amt}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Action on Breach */}
                    <div className="space-y-2">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Action When Limit Is Breached
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => setActionOnBreach('stop_all_keep_positions')}
                                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                                    actionOnBreach === 'stop_all_keep_positions'
                                        ? 'border-cyan-500 bg-cyan-500/10'
                                        : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.02] hover:border-cyan-500/40'
                                }`}
                            >
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                                    <Lock className="w-4 h-4 text-cyan-500" />
                                    Stop All Bots (Keep Positions)
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                    Halts all new entries immediately while preserving existing exchange SL/TP orders.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActionOnBreach('stop_all_close_positions')}
                                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                                    actionOnBreach === 'stop_all_close_positions'
                                        ? 'border-rose-500 bg-rose-500/10'
                                        : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.02] hover:border-rose-500/40'
                                }`}
                            >
                                <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                                    <Flame className="w-4 h-4 text-rose-500" />
                                    Stop All Bots &amp; Market Close
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                    Emergency market-exits every open position and stops all active bots immediately.
                                </p>
                            </button>
                        </div>
                    </div>

                    {/* Additional Safeguard Toggles */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={blockNewStarts}
                                onChange={(e) => setBlockNewStarts(e.target.checked)}
                                className="mt-0.5 rounded border-slate-400 text-cyan-500 focus:ring-cyan-500"
                            />
                            <div>
                                <div className="text-xs font-bold text-slate-800 dark:text-white">
                                    Block Starting New Live Bots
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Prevents revenge-trading until you reset or the UTC day resets.
                                </div>
                            </div>
                        </label>

                        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includePaperTrades}
                                onChange={(e) => setIncludePaperTrades(e.target.checked)}
                                className="mt-0.5 rounded border-slate-400 text-cyan-500 focus:ring-cyan-500"
                            />
                            <div>
                                <div className="text-xs font-bold text-slate-800 dark:text-white">
                                    Include Paper Simulation Trades
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Off by default so paper testing never trips your live account guard.
                                </div>
                            </div>
                        </label>
                    </div>
                </div>
            )}
        </SettingsSectionCard>
    );
};

export default AccountRiskGuardPanel;
