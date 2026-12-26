import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
    X,
    Crown,
    Sparkles,
    ShieldCheck,
    Infinity as InfinityIcon,
    Layers,
    Database,
    ArrowRight,
    AlertCircle,
} from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

interface UpgradeProModalProps {
    isOpen: boolean;
    onClose: () => void;
    reason?: string | null;
    currentPlan?: string;
}

const BENEFITS = [
    {
        icon: InfinityIcon,
        title: 'Unlimited Backtests & Higher Quotas',
        desc: 'Run single, batch, optimization, and walk-forward simulations without daily free-tier limits.',
    },
    {
        icon: ShieldCheck,
        title: 'Isolated Custom Python Sandbox',
        desc: 'Write, save, upload, and execute your own Backtrader strategies in a hardened zero-network container.',
    },
    {
        icon: Layers,
        title: 'Full Optimization & Walk-Forward Analysis',
        desc: 'Explore 2D parameter robustness heatmaps, genetic search, and rolling out-of-sample validation.',
    },
    {
        icon: Database,
        title: 'Persistent DB Snapshots & PDF Reports',
        desc: 'Re-open full historical charts, trade ledgers, Monte Carlo fans, and QuantStats PDFs anytime.',
    },
];

export const UpgradeProModal: React.FC<UpgradeProModalProps> = ({
    isOpen,
    onClose,
    reason,
    currentPlan = 'free',
}) => {
    const navigate = useNavigate();
    const { isPhoneMobileUI } = useDeviceProfile();

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    const handleUpgrade = () => {
        onClose();
        navigate('/settings/billing');
    };

    return createPortal(
        <div
            className={`cosmo-phone-glass-backdrop fixed inset-0 z-[99990] bg-black/75 backdrop-blur-sm flex ${
                isPhoneMobileUI ? 'items-end justify-center p-0' : 'items-center justify-center p-4'
            }`}
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="upgrade-pro-modal-title"
        >
            <div
                className={`cosmo-phone-glass-sheet w-full max-w-lg bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] shadow-2xl overflow-hidden ${
                    isPhoneMobileUI ? 'rounded-t-3xl rounded-b-none pb-[max(1rem,env(safe-area-inset-bottom))]' : 'rounded-2xl'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="relative px-6 py-5 bg-gradient-to-br from-indigo-600 via-purple-600 to-fuchsia-600 text-white">
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close upgrade modal"
                        className="absolute top-4 right-4 w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
                    >
                        <X size={16} />
                    </button>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-mono font-bold uppercase tracking-wider mb-2">
                        <Crown size={11} className="text-amber-300" />
                        Current Plan: {String(currentPlan || 'free').toUpperCase()}
                    </div>
                    <h3 id="upgrade-pro-modal-title" className="text-xl font-extrabold tracking-tight flex items-center gap-2">
                        <Sparkles size={18} className="text-amber-300" />
                        Upgrade to Pro or Enterprise
                    </h3>
                    <p className="text-xs text-indigo-100 mt-1">
                        Unlock institutional-grade quantitative backtesting and isolated custom Python execution.
                    </p>
                </div>

                <div className="p-5 space-y-4">
                    {reason && (
                        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-600 dark:text-amber-300">
                            <AlertCircle size={15} className="shrink-0 mt-0.5" />
                            <p className="leading-relaxed font-medium">{reason}</p>
                        </div>
                    )}

                    <div className="space-y-2.5">
                        {BENEFITS.map((b) => {
                            const Icon = b.icon;
                            return (
                                <div
                                    key={b.title}
                                    className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#111] border border-slate-200 dark:border-[#1F1F1F]"
                                >
                                    <div className="p-2 rounded-lg bg-brand-primary/10 text-brand-primary shrink-0">
                                        <Icon size={15} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-white">{b.title}</p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                                            {b.desc}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-[#1F1F1F]">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#1F1F1F] transition-colors"
                        >
                            Maybe Later
                        </button>
                        <button
                            type="button"
                            onClick={handleUpgrade}
                            className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 hover:opacity-95 shadow-lg shadow-purple-500/25 inline-flex items-center gap-1.5 transition-all"
                        >
                            View Plans &amp; Billing <ArrowRight size={14} />
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default UpgradeProModal;
