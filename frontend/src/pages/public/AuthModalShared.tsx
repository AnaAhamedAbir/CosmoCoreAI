import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Eye, EyeOff, X } from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export const formatApiError = (err: any, fallback: string): string => {
    const raw = err?.response?.data?.message ?? err?.response?.data?.detail;
    if (!raw) return fallback;
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
        const msgs = raw
            .map((item) => (typeof item === 'string' ? item : item?.msg))
            .filter(Boolean);
        return msgs.length > 0 ? msgs.join('. ') : fallback;
    }
    if (typeof raw === 'object' && typeof raw.msg === 'string') {
        return raw.msg;
    }
    return fallback;
};

export const AuthBrandBadge: React.FC = () => (
    <div className="inline-flex items-center gap-2.5 select-none">
        <img
            src="/logo-nav.webp"
            alt="CosmoQuantAI"
            decoding="async"
            className="h-9 w-auto object-contain shrink-0 drop-shadow-[0_0_12px_rgba(6,182,212,0.45)]"
        />
        <div className="text-left leading-none">
            <span className="block font-extrabold text-base tracking-tight text-white">
                CosmoQuantAI
            </span>
            <span className="block text-[10px] font-mono uppercase tracking-widest text-cyan-400/85 mt-0.5">
                Quant Terminal
            </span>
        </div>
    </div>
);

interface AuthModalShellProps {
    onClose: () => void;
    ariaLabel: string;
    maxWidthClass?: string;
    children: React.ReactNode;
}

export const AuthModalShell: React.FC<AuthModalShellProps> = ({
    onClose,
    ariaLabel,
    maxWidthClass = 'max-w-[440px]',
    children,
}) => {
    const thermalGuard = isThermalGuardActive();

    return (
        <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
        >
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className={`absolute inset-0 bg-[#020611]/80 ${thermalGuard ? '' : 'backdrop-blur-sm'}`}
                style={{ willChange: 'opacity', transform: 'translateZ(0)' }}
                onClick={onClose}
            />

            <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`relative w-full ${maxWidthClass} max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#070E1D]/95 ${thermalGuard ? '' : 'backdrop-blur-2xl'} border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.75),0_0_50px_rgba(6,182,212,0.12)]`}
                style={{ willChange: 'transform, opacity', transform: 'translateZ(0)' }}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sticky top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-cyan-400 via-indigo-400 to-violet-500 z-30" />

                <button
                    type="button"
                    onClick={onClose}
                    aria-label={`Close ${ariaLabel}`}
                    className="absolute top-4 right-4 z-30 w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 hover:border-white/20 flex items-center justify-center transition-colors"
                >
                    <X className="w-4 h-4" />
                </button>

                {children}
            </motion.div>
        </div>
    );
};

interface AuthAlertProps {
    type?: 'error' | 'info' | 'success';
    message: string;
}

export const AuthAlert: React.FC<AuthAlertProps> = ({ type = 'error', message }) => {
    const styles =
        type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
            : type === 'info'
                ? 'bg-cyan-500/10 border-cyan-500/25 text-cyan-200'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300';

    return (
        <div
            role={type === 'error' ? 'alert' : 'status'}
            className={`p-3 rounded-xl border text-xs sm:text-[13px] leading-relaxed flex items-start gap-2.5 animate-fade-in-down ${styles}`}
        >
            {type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            ) : (
                <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${type === 'info' ? 'text-cyan-400' : 'text-rose-400'}`} />
            )}
            <span>{message}</span>
        </div>
    );
};

interface AuthInputFieldProps {
    id: string;
    label: string;
    type: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    placeholder: string;
    autoComplete?: string;
    required?: boolean;
    icon: React.ReactNode;
    labelAction?: React.ReactNode;
    showPasswordToggle?: boolean;
    isPasswordVisible?: boolean;
    onTogglePassword?: () => void;
}

export const AuthInputField: React.FC<AuthInputFieldProps> = ({
    id,
    label,
    type,
    value,
    onChange,
    placeholder,
    autoComplete,
    required = true,
    icon,
    labelAction,
    showPasswordToggle = false,
    isPasswordVisible = false,
    onTogglePassword,
}) => (
    <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
            <label htmlFor={id} className="block text-xs font-semibold text-slate-300 tracking-wide">
                {label}
            </label>
            {labelAction}
        </div>
        <div className="relative group">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 group-focus-within:text-cyan-400 transition-colors">
                {icon}
            </div>
            <input
                id={id}
                type={type}
                value={value}
                onChange={onChange}
                placeholder={placeholder}
                autoComplete={autoComplete}
                required={required}
                className={`w-full rounded-xl bg-[#0B1324] border border-white/[0.1] py-2.5 pl-10 ${showPasswordToggle ? 'pr-10' : 'pr-3.5'} text-sm text-white placeholder-slate-500 outline-none transition-all focus:border-cyan-400/70 focus:bg-[#0D172B] focus:ring-2 focus:ring-cyan-500/20`}
            />
            {showPasswordToggle && onTogglePassword && (
                <button
                    type="button"
                    onClick={onTogglePassword}
                    aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-200 transition-colors"
                >
                    {isPasswordVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
            )}
        </div>
    </div>
);
