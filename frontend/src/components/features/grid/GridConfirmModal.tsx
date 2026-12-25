import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import Button from '@/components/common/Button';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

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
    const { isPhoneMobileUI } = useDeviceProfile();
    if (!isOpen) return null;

    const isDanger = variant === 'danger';

    if (isPhoneMobileUI) {
        return createPortal(
            <div
                className="fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                onClick={onCancel}
            >
                <div
                    className={`w-full max-h-[85dvh] overflow-y-auto touch-pan-y overscroll-y-contain rounded-t-3xl cosmo-phone-glass-sheet border-t border-x p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4 ${
                        isDanger
                            ? 'border-rose-500/45'
                            : variant === 'warning'
                            ? 'border-amber-500/45'
                            : 'border-slate-200 dark:border-white/15'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex justify-center -mt-1.5 pb-1">
                        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                    isDanger
                                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-500'
                                        : 'bg-amber-500/15 border-amber-500/30 text-amber-500'
                                }`}
                            >
                                <AlertTriangle className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                                    {title}
                                </h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    {description}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onCancel}
                            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 cursor-pointer"
                            aria-label="Close confirmation dialog"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {details && details.length > 0 && (
                        <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
                            {details.map((d) => (
                                <div key={d.label} className="flex justify-between gap-3">
                                    <span className="text-slate-500 dark:text-slate-400 shrink-0">{d.label}</span>
                                    <span className="font-mono font-bold text-slate-900 dark:text-white text-right break-all">
                                        {d.value}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <Button variant="secondary" onClick={onCancel} disabled={isBusy} className="w-full justify-center">
                            Cancel
                        </Button>
                        <Button
                            variant={isDanger ? 'danger' : 'primary'}
                            onClick={onConfirm}
                            disabled={isBusy}
                            className="w-full justify-center"
                        >
                            {isBusy ? 'Processing...' : confirmLabel}
                        </Button>
                    </div>
                </div>
            </div>,
            document.body
        );
    }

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
