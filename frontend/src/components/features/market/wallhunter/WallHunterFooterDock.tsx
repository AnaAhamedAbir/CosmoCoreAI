import React from 'react';
import { Target, Shield, Activity, AlertTriangle, Settings2, Rocket, Zap } from 'lucide-react';

export interface WallHunterFooterDockProps {
    form: any;
    tradingMode: 'spot' | 'futures';
    currencyPrefix: string;
    currencySuffix: string;
    triggersArmedCount: number;
    riskArmedCount: number;
    advArmedCount: number;
    existingBot: any;
    deployMode: 'update' | 'new';
    setDeployMode: (mode: 'update' | 'new') => void;
    errorMsg: string;
    isLoading: boolean;
    onClose: () => void;
    handleDeploy: () => void;
}

export const WallHunterFooterDock: React.FC<WallHunterFooterDockProps> = ({
    form,
    tradingMode,
    currencyPrefix,
    currencySuffix,
    triggersArmedCount,
    riskArmedCount,
    advArmedCount,
    existingBot,
    deployMode,
    setDeployMode,
    errorMsg,
    isLoading,
    onClose,
    handleDeploy,
}) => {
    // Sticky SaaS Footer Dock
    return (
        <div className="px-3 py-2 border-t border-white/[0.08] bg-[#050810]/95 shrink-0 space-y-2">
            {/* Live Armed Pre-Deploy Telemetry Pills */}
            <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[9.5px] font-mono tabular-nums overflow-x-auto hide-scrollbar">
                <div className="flex items-center gap-1.5 shrink-0">
                    <span
                        className={`px-1.5 py-[2px] rounded-md font-bold uppercase border leading-none ${
                            form.isPaper
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                                : 'bg-rose-500/20 border-rose-400/45 text-rose-300'
                        }`}
                    >
                        {form.isPaper ? 'SIM' : 'REAL API'}
                    </span>
                    <span className="text-slate-200 font-semibold">
                        {tradingMode === 'futures' ? `${form.leverage}x FUT` : 'SPOT'} · {currencyPrefix}
                        {form.amount}
                        {currencySuffix}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-emerald-500/10 border border-emerald-400/30 text-emerald-300 font-semibold leading-none">
                        <Target className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                        <span>{triggersArmedCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-white/[0.04] border border-white/[0.09] text-slate-200 font-semibold leading-none">
                        <Shield className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                        <span>{riskArmedCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-amber-500/10 border border-amber-400/30 text-amber-300 font-semibold leading-none">
                        <Activity className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                        <span>{advArmedCount}</span>
                    </span>
                </div>
            </div>

            {/* Active Bot Warning Banner */}
            {existingBot && (
                <div className="p-2.5 rounded-xl border border-amber-500/35 bg-amber-950/35 animate-fadeIn">
                    <div className="flex items-center gap-1.5 mb-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <p className="text-[10.5px] font-mono font-bold text-amber-300 uppercase tracking-wider">
                            Active Bot Detected on {existingBot.market}
                        </p>
                    </div>
                    <p className="text-[10px] text-slate-300 mb-2 pl-5">
                        <span className="text-slate-100 font-semibold">"{existingBot.name}"</span> is currently{' '}
                        <span className="text-emerald-400 font-semibold">running</span>. Choose an action:
                    </p>
                    <div className="flex gap-1.5 pl-5">
                        <button
                            type="button"
                            onClick={() => setDeployMode('update')}
                            className={`flex-1 py-1.5 text-[10px] font-mono font-bold uppercase rounded-lg transition-colors border cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                                deployMode === 'update'
                                    ? 'bg-slate-200 border-white/25 text-slate-950 shadow-sm'
                                    : 'bg-[#050810] border-white/[0.08] text-slate-400 hover:text-slate-100 hover:border-white/20'
                            }`}
                        >
                            <Settings2 className="w-3 h-3 shrink-0" />
                            <span>Update Existing</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setDeployMode('new')}
                            className={`flex-1 py-1.5 text-[10px] font-mono font-bold uppercase rounded-lg transition-colors border cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                                deployMode === 'new'
                                    ? 'bg-amber-500 border-amber-300/60 text-slate-950 shadow-sm'
                                    : 'bg-[#050810] border-white/[0.08] text-slate-400 hover:text-slate-100 hover:border-white/20'
                            }`}
                        >
                            <Rocket className="w-3 h-3 shrink-0" />
                            <span>Deploy New Bot</span>
                        </button>
                    </div>
                </div>
            )}

            {errorMsg && (
                <p
                    className={`text-[11px] font-mono font-semibold text-center py-1.5 px-2.5 rounded-xl border ${
                        errorMsg.includes('Success')
                            ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35'
                            : 'text-rose-300 bg-rose-500/15 border-rose-500/35'
                    }`}
                >
                    {errorMsg}
                </p>
            )}

            <div className="flex gap-2">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isLoading}
                    className="w-[88px] h-9 sm:h-10 bg-white/[0.04] hover:bg-white/[0.09] text-slate-300 hover:text-white border border-white/[0.09] rounded-xl text-[11px] font-mono font-semibold uppercase tracking-wider transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={handleDeploy}
                    disabled={isLoading}
                    className={`flex-1 h-9 sm:h-10 rounded-xl font-mono font-bold text-[12px] tracking-wider uppercase transition-all border cursor-pointer active:scale-[0.99] inline-flex items-center justify-center gap-2 ${
                        isLoading
                            ? 'bg-slate-600 border-white/10 text-white cursor-not-allowed opacity-70'
                            : existingBot && deployMode === 'update'
                                ? 'bg-slate-200 hover:bg-white border-white/25 text-slate-950 shadow-md'
                                : 'bg-amber-500 hover:bg-amber-400 border-amber-300/60 text-slate-950 shadow-md shadow-amber-950/40'
                    }`}
                >
                    {isLoading ? (
                        <span>Processing...</span>
                    ) : existingBot && deployMode === 'update' ? (
                        <>
                            <Settings2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Update Configuration</span>
                        </>
                    ) : tradingMode === 'futures' ? (
                        <>
                            <Zap className="w-3.5 h-3.5 fill-current shrink-0" />
                            <span>Deploy Futures Bot</span>
                        </>
                    ) : (
                        <>
                            <Rocket className="w-3.5 h-3.5 shrink-0" />
                            <span>Deploy Sniper</span>
                        </>
                    )}
                </button>
            </div>

            {/* Footer Status Bar */}
            <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500 select-none">
                <span className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span>Level 2 Sniper Engine Ready</span>
                </span>
                <span className="text-[9px] text-slate-500">Drag header to position anywhere</span>
            </div>
        </div>
    );
};
