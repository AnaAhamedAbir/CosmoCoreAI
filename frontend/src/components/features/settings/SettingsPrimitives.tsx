import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import Button from '@/components/common/Button';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

export const SETTINGS_INPUT_CLASS =
    'w-full bg-white dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/60 transition-all';

interface SettingsSectionCardProps {
    title: string;
    subtitle?: string;
    icon?: React.ReactNode;
    actions?: React.ReactNode;
    badge?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}

/**
 * Consistent dark/light SaaS card container for Settings panels.
 */
export const SettingsSectionCard: React.FC<SettingsSectionCardProps> = ({
    title,
    subtitle,
    icon,
    actions,
    badge,
    children,
    className = '',
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();

    return (
        <section
            className={`rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)] ${
                isPhoneMobileUI ? 'p-3.5' : 'p-5 sm:p-6'
            } ${className}`}
        >
            <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 dark:border-white/10 ${
                    isPhoneMobileUI ? 'gap-2.5 pb-3 mb-3.5' : 'gap-3 pb-4 mb-5'
                }`}
            >
                <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                    {icon && (
                        <div
                            className={`${
                                isPhoneMobileUI ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'
                            } bg-cyan-500/10 border border-cyan-500/25 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0`}
                        >
                            {icon}
                        </div>
                    )}
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2
                                className={`${
                                    isPhoneMobileUI ? 'text-[15px]' : 'text-lg'
                                } font-bold text-slate-900 dark:text-white tracking-tight`}
                            >
                                {title}
                            </h2>
                            {badge}
                        </div>
                        {subtitle && (
                            <p
                                className={`${
                                    isPhoneMobileUI ? 'text-[11px]' : 'text-xs'
                                } text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed`}
                            >
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>
                {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
            </div>
            {children}
        </section>
    );
};

interface SettingsToggleProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    ariaLabel?: string;
    accent?: 'cyan' | 'indigo' | 'emerald';
}

/**
 * Accessible SaaS toggle switch shared across Security, Notifications, and Data tabs.
 */
export const SettingsToggle: React.FC<SettingsToggleProps> = ({
    checked,
    onChange,
    disabled = false,
    ariaLabel,
    accent = 'cyan',
}) => {
    const activeBg =
        accent === 'emerald'
            ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.4)]'
            : accent === 'indigo'
            ? 'bg-brand-primary shadow-[0_0_12px_rgba(99,102,241,0.4)]'
            : 'bg-cyan-500 shadow-[0_0_12px_rgba(6,182,212,0.4)]';

    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={() => onChange(!checked)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 ${
                disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            } ${checked ? activeBg : 'bg-slate-300 dark:bg-white/15'}`}
        >
            <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                    checked ? 'translate-x-6' : 'translate-x-1'
                }`}
            />
        </button>
    );
};

interface SettingsConfirmModalProps {
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: 'danger' | 'warning';
    isBusy?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * Glassmorphic confirmation dialog replacing native window.confirm() calls.
 */
export const SettingsConfirmModal: React.FC<SettingsConfirmModalProps> = ({
    isOpen,
    title,
    description,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    variant = 'danger',
    isBusy = false,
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
                        isDanger ? 'border-rose-500/40' : 'border-amber-500/40'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex justify-center -mt-1.5 pb-1">
                        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                    </div>
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    isDanger
                                        ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                                        : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                                }`}
                            >
                                <AlertTriangle className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm font-black text-slate-900 dark:text-white">{title}</h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    {description}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onCancel}
                            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 cursor-pointer"
                            aria-label="Close modal"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <Button variant="secondary" onClick={onCancel} disabled={isBusy} className="w-full justify-center">
                            {cancelLabel}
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
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in"
            onClick={onCancel}
        >
            <div
                className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0F1C] border border-slate-200 dark:border-white/15 p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                isDanger
                                    ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                                    : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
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
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                        aria-label="Close modal"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                    <Button variant="secondary" onClick={onCancel} disabled={isBusy}>
                        {cancelLabel}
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
