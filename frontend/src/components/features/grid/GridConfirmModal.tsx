import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import Button from '@/components/common/Button';

interface GridConfirmModalProps {
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    variant?: 'danger' | 'warning' | 'primary';
    isBusy?: boolean;
    details?: Array<{ label: string; value: string }>;
    onConfirm: () => void;
    onCancel: () => void;
}

const GridConfirmModal: React.FC<GridConfirmModalProps> = ({
    isOpen,
    title,
    description,
    confirmLabel = 'Confirm',
    variant = 'warning',
    isBusy = false,
    details,
    onConfirm,
    onCancel,
}) => {
    if (!isOpen) return null;

    const isDanger = variant === 'danger';

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
            onClick={onCancel}
        >
            <div
                className={`w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0F1C] border p-6 shadow-2xl space-y-4 ${
                    isDanger
                        ? 'border-rose-500/40'
                        : variant === 'warning'
                        ? 'border-amber-500/40'
                        : 'border-slate-200 dark:border-white/15'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                                isDanger
                                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-500'
                                    : 'bg-amber-500/15 border-amber-500/30 text-amber-500'
                            }`}
                        >
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                {description}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {details && details.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
                        {details.map((d) => (
                            <div key={d.label} className="flex justify-between gap-3">
                                <span className="text-slate-500">{d.label}</span>
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                    {d.value}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                <div className="flex justify-end gap-2.5 pt-2">
                    <Button variant="secondary" onClick={onCancel} disabled={isBusy}>
                        Cancel
                    </Button>
                    <Button
                        variant={isDanger ? 'danger' : 'primary'}
                        onClick={onConfirm}
                        disabled={isBusy}
                    >
                        {isBusy ? 'Processing...' : confirmLabel}
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default GridConfirmModal;
