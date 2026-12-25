import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ShieldCheck, Flame, X, Loader2 } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import type { BotLivePositionSnapshot } from '@/services/botService';

export interface SmartStopModalProps {
    isOpen: boolean;
    botName: string;
    symbol?: string;
    isPaperTrading?: boolean;
    tradingMode?: string;
    position?: BotLivePositionSnapshot | null;
    isSubmitting?: boolean;
    onClose: () => void;
    onConfirmKeepPosition: () => void;
    onConfirmClosePosition: () => void;
}

const formatPrice = (val?: number | null) => {
    if (val == null || Number.isNaN(Number(val))) return '—';
    const num = Number(val);
    if (num >= 1000) return `$${num.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    if (num >= 1) return `$${num.toFixed(4)}`;
    return `$${num.toFixed(6)}`;
};

const SmartStopBotModal: React.FC<SmartStopModalProps> = ({
    isOpen,
    botName,
    symbol,
    isPaperTrading,
    tradingMode,
    position,
    isSubmitting = false,
    onClose,
    onConfirmKeepPosition,
    onConfirmClosePosition,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    if (!isOpen) return null;

    const side = (position?.side || 'LONG').toUpperCase();
    const isShort = side === 'SHORT' || side === 'SELL';

    const modalNode = (
        <div
            className={
                isPhoneMobileUI
                    ? 'fixed inset-0 z-[99995] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65'
                    : 'fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4'
            }
            onClick={() => !isSubmitting && onClose()}
        >
            <div
                className={
                    isPhoneMobileUI
                        ? 'w-full max-w-md rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070B14]/95 cosmo-phone-glass-sheet shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]'
                        : 'w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0D1117] shadow-2xl overflow-hidden'
                }
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-500/5">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                            <AlertTriangle size={20} />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                                Open Position Detected
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Choose how to stop <span className="font-semibold text-slate-700 dark:text-slate-200">{botName}</span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Active Position Summary */}
                <div className="px-5 pt-4 pb-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3.5">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-2">
                                <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider ${
                                        isShort
                                            ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                                            : 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                                    }`}
                                >
                                    {side}
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                                    {symbol || 'Active Pair'}
                                </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                {tradingMode && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-indigo-500/10 text-indigo-500 dark:text-indigo-400 border border-indigo-500/20">
                                        {tradingMode}
                                    </span>
                                )}
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${
                                        isPaperTrading
                                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                                            : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                                    }`}
                                >
                                    {isPaperTrading ? 'PAPER' : 'LIVE'}
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                            <div className="rounded-lg bg-white dark:bg-slate-950/70 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                                <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">Entry</div>
                                <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                                    {formatPrice(position?.entry)}
                                </div>
                            </div>
                            <div className="rounded-lg bg-white dark:bg-slate-950/70 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                                <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">Size</div>
                                <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                                    {position?.amount != null ? Number(position.amount).toPrecision(5) : '—'}
                                </div>
                            </div>
                            <div className="rounded-lg bg-white dark:bg-slate-950/70 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                                <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">SL / TP</div>
                                <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                                    {position?.sl ? formatPrice(position.sl) : '—'}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Action Choices */}
                <div className="px-5 pb-5 space-y-2.5">
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onConfirmKeepPosition}
                        className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-cyan-500/60 bg-white dark:bg-slate-900/60 hover:bg-cyan-500/5 transition-all group disabled:opacity-50"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0 mt-0.5">
                                {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-cyan-500 transition-colors">
                                    Stop Bot &amp; Keep Position Open
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                    Pauses automation immediately while leaving your open position &amp; exchange SL/TP orders intact.
                                </p>
                            </div>
                        </div>
                    </button>

                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onConfirmClosePosition}
                        className="w-full text-left p-3.5 rounded-xl border border-rose-500/35 hover:border-rose-500 bg-rose-500/5 hover:bg-rose-500/10 transition-all group disabled:opacity-50"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-500 flex items-center justify-center shrink-0 mt-0.5">
                                {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Flame size={16} />}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-xs font-bold text-rose-600 dark:text-rose-400">
                                    Stop Bot &amp; Close Position at Market
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                    Cancels open orders, exits the position at market price right now, then stops the bot.
                                </p>
                            </div>
                        </div>
                    </button>

                    <div className="pt-1 flex justify-end">
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={onClose}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );

    if (isPhoneMobileUI && typeof document !== 'undefined') {
        return createPortal(modalNode, document.body);
    }
    return modalNode;
};

export default SmartStopBotModal;
