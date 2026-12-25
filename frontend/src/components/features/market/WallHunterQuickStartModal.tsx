import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Bot,
    CheckCircle2,
    Crosshair,
    Newspaper,
    Rocket,
    ShieldAlert,
    Sparkles,
    X,
    Zap,
} from 'lucide-react';
import type { HeatmapWorkspacePreset } from './HeatmapSubNav';

interface WallHunterQuickStartModalProps {
    isOpen: boolean;
    symbol: string;
    activePreset: HeatmapWorkspacePreset;
    isProUser?: boolean;
    onClose: () => void;
    onApplyPreset: (preset: Exclude<HeatmapWorkspacePreset, 'custom'>) => void;
    onLaunchWallHunterBot: () => void;
}

const PRESET_CARDS: Array<{
    id: Exclude<HeatmapWorkspacePreset, 'custom'>;
    title: string;
    badge: string;
    desc: string;
    bullets: string[];
    icon: React.FC<{ className?: string }>;
    accent: string;
}> = [
    {
        id: 'breakout_pro',
        title: 'Safe Breakout + Spike Shield',
        badge: 'RECOMMENDED · PRO',
        desc: 'Best for BTC/USDT Futures & volatile alts. Auto Trading Zone + No-Trade Spike Protection + News Markers.',
        bullets: [
            'Auto Trading Zone (POC/VA + Breakout/Breakdown Triggers)',
            'Spike Hazard Shield (Air-Pocket, Cascade Magnet & Flash-Shock Freeze)',
            'Historical News Markers + Buy-News / Sell-Hype Signals',
        ],
        icon: ShieldAlert,
        accent: 'border-rose-500/45 bg-rose-500/10 text-rose-300',
    },
    {
        id: 'wallhunter',
        title: 'WallHunter L2 Sniper',
        badge: 'ORDERFLOW',
        desc: 'Spot whale liquidity walls, spoofing shifts, and high-volume VPVR nodes before price hits them.',
        bullets: [
            'Real-Time L2 Orderbook Heatmap + VPVR',
            'Whale Trade Bubbles + Spoofing Pull Radar',
            'Ready for 1-Click WallHunter Cloud Bot Sync',
        ],
        icon: Crosshair,
        accent: 'border-amber-500/45 bg-amber-500/10 text-amber-300',
    },
    {
        id: 'scalping',
        title: 'High-Speed Scalper',
        badge: 'EXECUTION',
        desc: 'Fast tape reading with live CVD delta, Bid/Ask spread lines, and Docked DOM Ladder.',
        bullets: [
            'L2 Heatmap + True CVD Delta Pane',
            'Bid/Ask BBO + Crosshair Delta Telemetry',
            'Docked Depth-of-Market (DOM) Ladder',
        ],
        icon: Zap,
        accent: 'border-emerald-500/45 bg-emerald-500/10 text-emerald-300',
    },
    {
        id: 'clean',
        title: 'Clean Price Action',
        badge: 'MINIMAL',
        desc: 'Distraction-free candlesticks with all heavy overlays turned off for pure structure analysis.',
        bullets: [
            'Ultra-fast low-CPU chart rendering',
            'Zero overlay clutter on small screens',
            'Add individual indicators anytime',
        ],
        icon: Sparkles,
        accent: 'border-sky-500/45 bg-sky-500/10 text-sky-300',
    },
];

export const WallHunterQuickStartModal: React.FC<WallHunterQuickStartModalProps> = ({
    isOpen,
    symbol,
    activePreset,
    isProUser = true,
    onClose,
    onApplyPreset,
    onLaunchWallHunterBot,
}) => {
    const [selectedPreset, setSelectedPreset] = useState<Exclude<HeatmapWorkspacePreset, 'custom'>>(
        activePreset === 'custom' ? 'breakout_pro' : activePreset
    );
    const [step, setStep] = useState<1 | 2>(1);

    if (!isOpen) return null;

    const markCompleted = () => {
        try {
            localStorage.setItem('cosmo_wallhunter_quickstart_done_v1', '1');
        } catch {}
    };

    const handleApplyAndStart = () => {
        markCompleted();
        onApplyPreset(selectedPreset);
        onClose();
    };

    const handleApplyAndBot = () => {
        markCompleted();
        onApplyPreset(selectedPreset);
        onClose();
        onLaunchWallHunterBot();
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[100020] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => {
                markCompleted();
                onClose();
            }}
        >
            <div
                className="w-full max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0B1120] border-t sm:border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between bg-gradient-to-r from-indigo-500/10 via-cyan-500/10 to-rose-500/10 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-500 dark:text-indigo-300">
                            <Rocket className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
                                    CosmoCoreAI Quick-Start Setup
                                </h2>
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                                    Step {step}/2
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Configure <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{symbol}</span> in 1 click — zero clutter, built-in Spike Hazard protection.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            markCompleted();
                            onClose();
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                        aria-label="Close Quick Start"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-4 sm:p-5 overflow-y-auto touch-pan-y space-y-3.5 sm:space-y-4">
                    {step === 1 ? (
                        <>
                            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                1. Choose your 1-Click Trading Workspace Preset:
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {PRESET_CARDS.map((card) => {
                                    const Icon = card.icon;
                                    const active = selectedPreset === card.id;
                                    return (
                                        <button
                                            key={card.id}
                                            type="button"
                                            onClick={() => setSelectedPreset(card.id)}
                                            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-2 ${
                                                active
                                                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/50 shadow-sm'
                                                    : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-indigo-400/50'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${card.accent}`}>
                                                        <Icon className="w-4 h-4" />
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                                                            {card.title}
                                                        </div>
                                                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                                                            {card.badge}
                                                        </span>
                                                    </div>
                                                </div>
                                                {active && <CheckCircle2 className="w-4 h-4 text-indigo-500 shrink-0" />}
                                            </div>
                                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                                                {card.desc}
                                            </p>
                                            <ul className="space-y-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
                                                {card.bullets.map((b) => (
                                                    <li key={b} className="text-[10px] text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                                                        <span className="text-emerald-500 font-bold">✓</span>
                                                        <span>{b}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    ) : (
                        <div className="space-y-3">
                            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                2. How CosmoCoreAI protects your capital before you go Live:
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-1">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-300">
                                        <ShieldAlert className="w-4 h-4 shrink-0" />
                                        <span>Spike Hazard Veto</span>
                                    </div>
                                    <p className="text-[10.5px] text-slate-600 dark:text-slate-300 leading-snug">
                                        Marks Thin L2 Air-Pockets, Liq/SL Cascade Magnets, Flash-Shocks &amp; High-Impact Macro Windows — and auto-vetoes risky bot entries.
                                    </p>
                                </div>
                                <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-1">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-300">
                                        <Newspaper className="w-4 h-4 shrink-0" />
                                        <span>News Reaction Signals</span>
                                    </div>
                                    <p className="text-[10.5px] text-slate-600 dark:text-slate-300 leading-snug">
                                        Hover any marked spike candle to see the exact news/macro cause, Positive/Negative sentiment, and <strong>BUY NEWS / SELL HYPE / BUY FEAR</strong> signal.
                                    </p>
                                </div>
                                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-300">
                                        <Bot className="w-4 h-4 shrink-0" />
                                        <span>Paper First + Telegram</span>
                                    </div>
                                    <p className="text-[10.5px] text-slate-600 dark:text-slate-300 leading-snug">
                                        Test your WallHunter Bot in Paper Mode first, review live Win Rate &amp; R-multiple stats in the HUD, and receive instant Telegram alerts on entries &amp; vetoes.
                                    </p>
                                </div>
                            </div>
                            {!isProUser && (
                                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                                    <strong>Starter Plan Note:</strong> You can explore charts and Paper bots right now. Upgrade to <strong>Pro Trader</strong> to unlock Spike Hazard Shield, News Candle Markers, Live Flow Force, and 10 concurrent cloud bots.
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 sm:px-5 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => {
                            if (step === 2) {
                                setStep(1);
                            } else {
                                markCompleted();
                                onClose();
                            }
                        }}
                        className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer text-center"
                    >
                        {step === 2 ? '← Back' : 'Skip for now'}
                    </button>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        {step === 1 ? (
                            <>
                                <button
                                    type="button"
                                    onClick={handleApplyAndStart}
                                    className="px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold border border-indigo-500/40 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/10 transition-colors cursor-pointer"
                                >
                                    Apply Now
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setStep(2)}
                                    className="px-4 py-2 sm:py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-colors cursor-pointer"
                                >
                                    Next: Safety Shield →
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={handleApplyAndStart}
                                    className="px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                >
                                    Apply Preset &amp; Open Chart
                                </button>
                                <button
                                    type="button"
                                    onClick={handleApplyAndBot}
                                    className="px-4 py-2 sm:py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                >
                                    <Bot className="w-3.5 h-3.5" />
                                    <span>Apply &amp; Launch Paper Bot</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
