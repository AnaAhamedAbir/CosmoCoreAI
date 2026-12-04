import React, { useState } from 'react';
import {
    AlertTriangle,
    ChevronDown,
    ChevronUp,
    Key,
    Loader2,
    Lock,
    Plus,
    RefreshCw,
    ShieldCheck,
    Trash2,
} from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings, type ApiKeyConfig } from '@/context/SettingsContext';
import {
    checkApiKeyHealth,
    syncExchangeBalance,
    type ApiKeyHealthResult,
    type ExchangeBalanceResult,
} from '@/services/settings';
import AddExchangeKeyModal from './AddExchangeKeyModal';
import ApiKeyHealthBadges from './ApiKeyHealthBadges';
import { SettingsConfirmModal, SettingsSectionCard } from './SettingsPrimitives';

interface ApiKeysTabProps {
    exchangeBalances: ExchangeBalanceResult[];
    isFetchingBalances: boolean;
    onRefreshBalances: () => Promise<void>;
}

const ERROR_LABELS: Record<string, string> = {
    authentication_failed: 'Invalid Key',
    ip_restricted: 'IP Blocked',
    invalid_key_format: 'Bad Key Format',
    decryption_failed: 'Decrypt Error',
    clock_sync_error: 'Time Sync Error',
    permission_denied: 'No Permission',
};

const ApiKeysTab: React.FC<ApiKeysTabProps> = ({
    exchangeBalances,
    isFetchingBalances,
    onRefreshBalances,
}) => {
    const { showToast } = useToast();
    const { apiKeys, deleteApiKey } = useSettings();

    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isSyncingAll, setIsSyncingAll] = useState(false);
    const [syncingKeyId, setSyncingKeyId] = useState<number | null>(null);
    const [checkingHealthId, setCheckingHealthId] = useState<number | null>(null);
    const [healthResults, setHealthResults] = useState<Record<number, ApiKeyHealthResult>>({});
    const [expandedKeyId, setExpandedKeyId] = useState<number | null>(null);
    const [pendingDeleteKey, setPendingDeleteKey] = useState<ApiKeyConfig | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleSyncAll = async () => {
        setIsSyncingAll(true);
        try {
            const result = await syncExchangeBalance();
            showToast(result.message, 'success');
            await onRefreshBalances();
        } catch (e: any) {
            showToast(`Sync failed: ${e.response?.data?.detail || e.message}`, 'error');
        } finally {
            setIsSyncingAll(false);
        }
    };

    const handleSyncSingle = async (keyId: number) => {
        setSyncingKeyId(keyId);
        try {
            const result = await syncExchangeBalance();
            showToast(result.message, 'success');
            await onRefreshBalances();
        } catch {
            showToast('Sync failed', 'error');
        } finally {
            setSyncingKeyId(null);
        }
    };

    const handleHealthCheck = async (keyId: number) => {
        setCheckingHealthId(keyId);
        try {
            const res = await checkApiKeyHealth(keyId);
            setHealthResults((prev) => ({ ...prev, [keyId]: res }));
            if (res.ok) {
                showToast(
                    res.security_status === 'warning'
                        ? 'API key reachable — check security warning!'
                        : `API key healthy (${res.latency_ms ?? 0}ms)`,
                    res.security_status === 'warning' ? 'warning' : 'success'
                );
            } else {
                showToast(res.error || 'Health check failed', 'error');
            }
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Health check failed', 'error');
        } finally {
            setCheckingHealthId(null);
        }
    };

    const handleConfirmDelete = async () => {
        if (!pendingDeleteKey?.id) return;
        const deletedId = pendingDeleteKey.id;
        setIsDeleting(true);
        try {
            await deleteApiKey(deletedId);
            setHealthResults((prev) => {
                const next = { ...prev };
                delete next[deletedId];
                return next;
            });
            setPendingDeleteKey(null);
        } finally {
            setIsDeleting(false);
        }
    };

    const maskKey = (raw: string) => {
        if (!raw || raw.length < 8) return '••••••••';
        return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
    };

    return (
        <div className="space-y-6">
            <SettingsSectionCard
                title="Exchange API Vault"
                subtitle="Manage your encrypted exchange connections and live wallet synchronization."
                icon={<Key className="w-5 h-5" />}
                actions={
                    <div className="flex items-center gap-2">
                        {apiKeys.length > 0 && (
                            <Button variant="secondary" onClick={handleSyncAll} disabled={isSyncingAll}>
                                <span className="flex items-center gap-1.5 text-xs">
                                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
                                    {isSyncingAll ? 'Syncing...' : 'Sync All Balances'}
                                </span>
                            </Button>
                        )}
                        <Button onClick={() => setIsAddModalOpen(true)}>
                            <span className="flex items-center gap-1.5 text-xs">
                                <Plus className="w-3.5 h-3.5" />
                                Add Connection
                            </span>
                        </Button>
                    </div>
                }
            >
                <div className="space-y-4">
                    {/* Security Trust Cue */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-emerald-500/[0.07] border border-emerald-500/25 text-xs">
                        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            <span>
                                AES-256 Encrypted at Rest • Trade-Only Execution (Zero Withdrawal Custody)
                            </span>
                        </div>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            <Lock className="w-3 h-3" /> Non-Custodial
                        </span>
                    </div>

                    {apiKeys.length === 0 ? (
                        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/15 text-center space-y-3 bg-slate-50/50 dark:bg-white/[0.015]">
                            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-500 flex items-center justify-center mx-auto">
                                <Key className="w-6 h-6" />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    No Exchange Connections Yet
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                                    Link a Binance, Bybit, OKX, Coinbase, or Kraken trade-only API key to sync balances and run live bots.
                                </p>
                            </div>
                            <Button onClick={() => setIsAddModalOpen(true)}>
                                <span className="flex items-center gap-1.5 text-xs">
                                    <Plus className="w-3.5 h-3.5" /> Connect First Exchange
                                </span>
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {apiKeys.map((key) => {
                                const balData = exchangeBalances.find((b) => b.id === key.id);
                                const hasError = balData?.error;
                                const isSyncing = syncingKeyId === key.id;
                                const isCheckingHealth = checkingHealthId === key.id;
                                const healthData = key.id ? healthResults[key.id] : undefined;
                                const isExpanded = expandedKeyId === key.id;
                                const coinEntries = Object.entries(balData?.balances || {}).filter(
                                    ([, amount]) => Number(amount) > 0
                                );

                                return (
                                    <div
                                        key={key.id || `${key.exchange}-${key.name}`}
                                        className="rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 overflow-hidden transition-colors hover:border-cyan-500/35"
                                    >
                                        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                            {/* Left: Exchange Info */}
                                            <div className="flex items-center gap-3.5 min-w-0">
                                                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-300 font-black text-xs uppercase flex items-center justify-center shrink-0">
                                                    {key.exchange.slice(0, 3)}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                                            {key.name}
                                                        </span>
                                                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                                                            {key.exchange}
                                                        </span>
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                hasError
                                                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                                    : key.isEnabled
                                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                    : 'bg-slate-500/15 text-slate-500'
                                                            }`}
                                                        >
                                                            {hasError ? 'Error' : key.isEnabled ? 'Active' : 'Inactive'}
                                                        </span>
                                                    </div>
                                                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                                        Key: {maskKey(key.apiKey)}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Right: Balance & Actions */}
                                            <div className="flex items-center justify-between md:justify-end gap-4">
                                                <div className="text-left md:text-right">
                                                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                                                        Wallet Equity
                                                    </div>
                                                    {isFetchingBalances ? (
                                                        <span className="text-xs text-slate-400 animate-pulse font-mono">
                                                            Syncing...
                                                        </span>
                                                    ) : hasError ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-500"
                                                            title={balData?.error}
                                                        >
                                                            <AlertTriangle className="w-3.5 h-3.5" />
                                                            {ERROR_LABELS[hasError] || 'Fetch Error'}
                                                        </span>
                                                    ) : balData ? (
                                                        <span className="text-sm font-mono font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                                                            $
                                                            {balData.total_usdt.toLocaleString(undefined, {
                                                                minimumFractionDigits: 2,
                                                                maximumFractionDigits: 2,
                                                            })}
                                                        </span>
                                                    ) : (
                                                        <span className="text-xs text-slate-400 font-mono">—</span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1.5">
                                                    {coinEntries.length > 0 && key.id && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setExpandedKeyId(isExpanded ? null : key.id!)
                                                            }
                                                            className="p-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-cyan-500/40 transition-colors cursor-pointer"
                                                            title="Asset breakdown"
                                                        >
                                                            {isExpanded ? (
                                                                <ChevronUp className="w-4 h-4" />
                                                            ) : (
                                                                <ChevronDown className="w-4 h-4" />
                                                            )}
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => key.id && handleHealthCheck(key.id)}
                                                        disabled={isCheckingHealth || !key.id}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-emerald-600 dark:text-emerald-400 hover:border-emerald-500/40 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                        title="1-Click Health & Permission Check"
                                                    >
                                                        {isCheckingHealth ? (
                                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                        ) : (
                                                            <ShieldCheck className="w-3.5 h-3.5" />
                                                        )}
                                                        <span className="hidden sm:inline">
                                                            {isCheckingHealth ? 'Checking...' : 'Health Check'}
                                                        </span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => key.id && handleSyncSingle(key.id)}
                                                        disabled={isSyncing || !key.id}
                                                        className="p-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-cyan-600 dark:text-cyan-400 hover:border-cyan-500/40 transition-colors cursor-pointer disabled:opacity-50"
                                                        title="Sync Balance"
                                                    >
                                                        <RefreshCw
                                                            className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`}
                                                        />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDeleteKey(key)}
                                                        className="p-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-rose-500 hover:bg-rose-500/10 hover:border-rose-500/30 transition-colors cursor-pointer"
                                                        title="Delete Connection"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Inline 1-Click Health & Permission Report */}
                                        {healthData && (
                                            <div className="px-4 pb-3.5 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                                <ApiKeyHealthBadges result={healthData} compact />
                                            </div>
                                        )}

                                        {/* Expandable Per-Coin Breakdown */}
                                        {isExpanded && coinEntries.length > 0 && (
                                            <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-white/10 bg-white/60 dark:bg-black/25">
                                                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                                    Asset Holdings Breakdown
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {coinEntries.slice(0, 12).map(([asset, amount]) => (
                                                        <div
                                                            key={asset}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] font-mono"
                                                        >
                                                            <span className="font-bold text-slate-800 dark:text-white">
                                                                {asset}
                                                            </span>{' '}
                                                            <span className="text-slate-500 dark:text-slate-400">
                                                                {Number(amount).toLocaleString(undefined, {
                                                                    maximumFractionDigits: 6,
                                                                })}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </SettingsSectionCard>

            <AddExchangeKeyModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

            <SettingsConfirmModal
                isOpen={Boolean(pendingDeleteKey)}
                title="Disconnect Exchange API"
                description={`Are you sure you want to remove "${pendingDeleteKey?.name || ''}" (${pendingDeleteKey?.exchange || ''})? Running bots using this connection will stop executing trades.`}
                confirmLabel="Remove Connection"
                variant="danger"
                isBusy={isDeleting}
                onConfirm={handleConfirmDelete}
                onCancel={() => setPendingDeleteKey(null)}
            />
        </div>
    );
};

export default ApiKeysTab;
