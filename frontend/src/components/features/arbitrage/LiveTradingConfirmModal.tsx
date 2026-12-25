import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';
import Button from '@/components/common/Button';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

interface LiveTradingConfirmModalProps {
    isOpen: boolean;
    pair: string;
    exchangeA: string;
    exchangeB: string;
    tradeSize: number;
    minSpread: number;
    mode: 'auto' | 'manual';
    isBusy: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

const LiveTradingConfirmModal: React.FC<LiveTradingConfirmModalProps> = ({
    isOpen,
    pair,
    exchangeA,
    exchangeB,
    tradeSize,
    minSpread,
    mode,
    isBusy,
    onConfirm,
    onCancel,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    if (!isOpen) return null;

    const modalNode = (
        <div
            className={
                isPhoneMobileUI
                    ? 'fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65'
                    : 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in'
            }
            onClick={onCancel}
        >
            <div
                className={
                    isPhoneMobileUI
                        ? 'w-full max-w-md rounded-t-3xl bg-white/95 dark:bg-[#070B14]/95 cosmo-phone-glass-sheet border-t border-x border-amber-500/40 p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4'
                        : 'w-full max-w-md rounded-2xl bg-white dark:bg-[#0A0F1C] border border-amber-500/40 p-6 shadow-2xl space-y-4'
                }
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                Confirm Live Capital Execution
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                You are initializing the Arbitrage Engine with real exchange funds.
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

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-2 text-xs">
                    <div className="flex justify-between">
                        <span className="text-slate-500">Asset Pair</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">{pair}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-slate-500">Route</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white uppercase">
                            {exchangeA} → {exchangeB}
                        </span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-slate-500">Order Size</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">${tradeSize}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-slate-500">Min Spread / Mode</span>
                        <span className="font-mono font-bold text-cyan-500 uppercase">
                            {minSpread}% • {mode}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Global Kill Switch remains active at all times.</span>
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                    <Button variant="secondary" onClick={onCancel} disabled={isBusy}>
                        Cancel
                    </Button>
                    <Button variant="primary" onClick={onConfirm} disabled={isBusy}>
                        {isBusy ? 'Starting...' : 'Confirm & Launch Live'}
                    </Button>
                </div>
            </div>
        </div>
    );

    if (isPhoneMobileUI && typeof document !== 'undefined') {
        return createPortal(modalNode, document.body);
    }
    return modalNode;
};

export default LiveTradingConfirmModal;
