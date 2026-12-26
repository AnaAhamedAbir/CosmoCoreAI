import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    FileCode2,
    Play,
    Code2,
    Pencil,
    Copy,
    Trash2,
    Check,
    RefreshCw,
    FolderCode,
    ShieldCheck,
} from 'lucide-react';
import type { CustomStrategyItem } from '@/types';
import {
    fetchMyCustomStrategies,
    fetchStrategyCode,
    updateMyCustomStrategy,
    duplicateMyCustomStrategy,
    deleteMyCustomStrategy,
} from '@/services/backtester';
import { useToast } from '@/context/ToastContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

interface MyStrategiesModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLoadAndBacktest: (strategyName: string) => void;
    onEditInAiLab: (strategyName: string, code: string) => void;
    onStrategiesMutated: (preferredStrategy?: string) => Promise<any> | void;
    onRequirePro?: (reason: string) => void;
}

const formatBytes = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
};

export const MyStrategiesModal: React.FC<MyStrategiesModalProps> = ({
    isOpen,
    onClose,
    onLoadAndBacktest,
    onEditInAiLab,
    onStrategiesMutated,
    onRequirePro,
}) => {
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const [items, setItems] = useState<CustomStrategyItem[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [busyName, setBusyName] = useState<string | null>(null);
    const [renamingName, setRenamingName] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);

    const loadList = useCallback(async () => {
        setIsLoading(true);
        try {
            const rows = await fetchMyCustomStrategies();
            setItems(rows);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to load your custom strategies.', 'error');
        } finally {
            setIsLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        if (!isOpen) return;
        loadList();
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, loadList, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    const handleEditInLab = async (item: CustomStrategyItem) => {
        setBusyName(item.name);
        try {
            const res = await fetchStrategyCode(item.name);
            onEditInAiLab(item.name, res?.code || '');
            onClose();
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to load strategy source code.', 'error');
        } finally {
            setBusyName(null);
        }
    };

    const handleConfirmRename = async (oldName: string) => {
        const cleaned = renameDraft.trim();
        if (!cleaned || cleaned === oldName) {
            setRenamingName(null);
            return;
        }
        setBusyName(oldName);
        try {
            const res = await updateMyCustomStrategy(oldName, { new_name: cleaned });
            showToast(res?.message || `Renamed "${oldName}" to "${res?.name || cleaned}"`, 'success');
            setRenamingName(null);
            await loadList();
            await onStrategiesMutated(res?.name || cleaned);
        } catch (err: any) {
            const status = err?.response?.status;
            const detail = err?.response?.data?.detail || 'Failed to rename strategy.';
            showToast(String(detail), 'error');
            if (status === 403 && onRequirePro) onRequirePro(String(detail));
        } finally {
            setBusyName(null);
        }
    };

    const handleDuplicate = async (item: CustomStrategyItem) => {
        setBusyName(item.name);
        try {
            const res = await duplicateMyCustomStrategy(item.name);
            showToast(res?.message || `Duplicated as "${res?.name || `${item.name}_copy`}"`, 'success');
            await loadList();
            await onStrategiesMutated(res?.name);
        } catch (err: any) {
            const status = err?.response?.status;
            const detail = err?.response?.data?.detail || 'Failed to duplicate strategy.';
            showToast(String(detail), 'error');
            if (status === 403 && onRequirePro) onRequirePro(String(detail));
        } finally {
            setBusyName(null);
        }
    };

    const handleDelete = async (name: string) => {
        setBusyName(name);
        try {
            const res = await deleteMyCustomStrategy(name);
            showToast(res?.message || `Deleted "${name}"`, 'info');
            setConfirmDeleteName(null);
            await loadList();
            await onStrategiesMutated();
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to delete strategy.', 'error');
        } finally {
            setBusyName(null);
        }
    };

    return createPortal(
        <div
            className={`cosmo-phone-glass-backdrop fixed inset-0 z-[99985] bg-black/75 backdrop-blur-sm flex ${
                isPhoneMobileUI ? 'items-end justify-center p-0' : 'items-center justify-center p-4'
            }`}
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="my-strategies-modal-title"
        >
            <div
                className={`cosmo-phone-glass-sheet w-full max-w-3xl bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] shadow-2xl flex flex-col overflow-hidden ${
                    isPhoneMobileUI
                        ? 'rounded-t-3xl rounded-b-none h-[85dvh] pb-[max(0.75rem,env(safe-area-inset-bottom))]'
                        : 'rounded-2xl max-h-[82vh]'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1F1F1F] flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#0F0F0F]">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-brand-primary/15 text-brand-primary shrink-0">
                            <FolderCode size={17} />
                        </div>
                        <div className="min-w-0">
                            <h3
                                id="my-strategies-modal-title"
                                className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"
                            >
                                My Custom Strategies
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#1B1B1B] text-slate-600 dark:text-slate-300">
                                    {items.length}
                                </span>
                            </h3>
                            <p className="text-[11px] text-slate-500 truncate">
                                User-scoped Python strategies executed inside the isolated no-network sandbox
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={loadList}
                            disabled={isLoading}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F] text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                            title="Refresh list"
                        >
                            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close modal"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
                    {isLoading && items.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                            <RefreshCw size={18} className="animate-spin text-brand-primary" />
                            Loading your custom strategies...
                        </div>
                    ) : items.length === 0 ? (
                        <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-[#1F1F1F] rounded-xl p-6">
                            <FileCode2 size={24} className="mx-auto text-slate-400" />
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                No custom strategies saved yet
                            </p>
                            <p className="text-xs text-slate-500 max-w-md mx-auto">
                                Create one in the <b>AI Lab</b> or via the <b>+ Builder</b> template wizard to manage, duplicate, and backtest it here.
                            </p>
                        </div>
                    ) : (
                        items.map((item) => {
                            const isBusy = busyName === item.name;
                            const isRenaming = renamingName === item.name;
                            const isConfirmingDelete = confirmDeleteName === item.name;

                            return (
                                <div
                                    key={item.strategy_key || item.name}
                                    className="p-3.5 rounded-xl border border-slate-200 dark:border-[#1F1F1F] bg-slate-50/70 dark:bg-[#111] space-y-2.5"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <FileCode2 size={15} className="text-cyan-400 shrink-0" />
                                            {isRenaming ? (
                                                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                                    <input
                                                        type="text"
                                                        value={renameDraft}
                                                        onChange={(e) => setRenameDraft(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') handleConfirmRename(item.name);
                                                            if (e.key === 'Escape') setRenamingName(null);
                                                        }}
                                                        autoFocus
                                                        className="bg-white dark:bg-[#050505] border border-brand-primary rounded px-2 py-1 text-xs font-mono text-slate-900 dark:text-white outline-none flex-1 min-w-[120px]"
                                                    />
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleConfirmRename(item.name)}
                                                        className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                                                    >
                                                        <Check size={12} /> Save
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setRenamingName(null)}
                                                        className="px-2 py-1 rounded bg-slate-200 dark:bg-[#222] text-slate-600 dark:text-slate-300 text-[11px]"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold font-mono text-slate-900 dark:text-white truncate">
                                                            {item.name}
                                                        </span>
                                                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                                                            <ShieldCheck size={10} /> Sandbox
                                                        </span>
                                                    </div>
                                                    <p className="text-[10px] font-mono text-slate-500">
                                                        {formatBytes(item.size_bytes)} • Updated{' '}
                                                        {item.updated_at ? new Date(item.updated_at).toLocaleString() : '-'}
                                                    </p>
                                                </div>
                                            )}
                                        </div>

                                        {!isRenaming && (
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => {
                                                        onLoadAndBacktest(item.name);
                                                        onClose();
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-brand-primary hover:opacity-90 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-all"
                                                >
                                                    <Play size={11} /> Load &amp; Backtest
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleEditInLab(item)}
                                                    className="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-[#1A1A1A] hover:border-brand-primary border border-transparent text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                                                >
                                                    <Code2 size={11} /> Edit in AI Lab
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => {
                                                        setRenamingName(item.name);
                                                        setRenameDraft(item.name);
                                                        setConfirmDeleteName(null);
                                                    }}
                                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#242424] text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                                                    title="Rename"
                                                >
                                                    <Pencil size={12} />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleDuplicate(item)}
                                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#242424] text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                                                    title="Duplicate"
                                                >
                                                    <Copy size={12} />
                                                </button>

                                                {isConfirmingDelete ? (
                                                    <div className="inline-flex items-center gap-1 pl-1">
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() => handleDelete(item.name)}
                                                            className="px-2 py-1 rounded bg-rose-600 text-white text-[10.5px] font-bold"
                                                        >
                                                            Confirm
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setConfirmDeleteName(null)}
                                                            className="px-2 py-1 rounded bg-slate-200 dark:bg-[#222] text-slate-600 dark:text-slate-300 text-[10.5px]"
                                                        >
                                                            Cancel
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => setConfirmDeleteName(item.name)}
                                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-[#242424] text-slate-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
                                                        title="Delete"
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {item.code_preview && (
                                        <pre className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-[#080808] border border-slate-200 dark:border-[#1A1A1A] rounded-lg px-3 py-2 overflow-x-auto max-h-20">
                                            {item.code_preview}
                                        </pre>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default MyStrategiesModal;
