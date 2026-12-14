import React from 'react';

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
                <div className="px-3 py-2 border-t border-amber-500/20 bg-[#04070e]/95 shrink-0 space-y-1.5">

                    {/* Live Armed Pre-Deploy Telemetry Pills */}
                    <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[#0a101d]/90 border border-white/10 text-[9.5px] font-mono overflow-x-auto hide-scrollbar">
                        <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`px-1.5 py-0.2 rounded font-black uppercase border ${form.isPaper ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/20 border-rose-500/50 text-rose-300'}`}>
                                {form.isPaper ? 'SIM' : 'REAL API'}
                            </span>
                            <span className="text-gray-300 font-bold">
                                {tradingMode === 'futures' ? `${form.leverage}x FUT` : 'SPOT'} • {currencyPrefix}{form.amount}{currencySuffix}
                            </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                                🎯 {triggersArmedCount}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-bold">
                                🛡️ {riskArmedCount}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 font-bold">
                                🔬 {advArmedCount}
                            </span>
                        </div>
                    </div>

                    {/* --- ACTIVE BOT WARNING BANNER (Option C) --- */}
                    {existingBot && (
                        <div className="p-2 rounded-xl border border-amber-500/40 bg-amber-500/10 animate-fadeIn">
                            <div className="flex items-center gap-1.5 mb-1">
                                <svg className="w-3 h-3 text-amber-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <p className="text-[10.5px] font-mono font-black text-amber-300 uppercase tracking-wider">Active Bot Detected on {existingBot.market}</p>
                            </div>
                            <p className="text-[10px] text-gray-300 mb-1.5 pl-4">
                                <span className="text-white font-bold">"{existingBot.name}"</span> is currently <span className="text-emerald-400 font-bold">running</span>. Choose an action:
                            </p>
                            <div className="flex gap-1.5 pl-4">
                                <button
                                    type="button"
                                    onClick={() => setDeployMode('update')}
                                    className={`flex-1 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all border cursor-pointer ${deployMode === 'update'
                                            ? 'bg-blue-500/25 border-blue-400/60 text-blue-300 shadow-[0_0_8px_rgba(59,130,246,0.2)]'
                                            : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/20'
                                        }`}
                                >
                                    ⚙️ Update Existing
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDeployMode('new')}
                                    className={`flex-1 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all border cursor-pointer ${deployMode === 'new'
                                            ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.2)]'
                                            : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/20'
                                        }`}
                                >
                                    🚀 Deploy New Bot
                                </button>
                            </div>
                        </div>
                    )}

                    {errorMsg && (
                        <p className={`text-[11.5px] font-mono font-bold text-center py-1 px-2 rounded-lg border ${errorMsg.includes('Success') ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35' : 'text-rose-300 bg-rose-500/15 border-rose-500/35'}`}>
                            {errorMsg}
                        </p>
                    )}

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isLoading}
                            className="w-[88px] h-9 sm:h-10 bg-white/[0.04] hover:bg-white/10 text-gray-300 border border-white/10 rounded-lg text-[11.5px] font-mono font-bold transition-all cursor-pointer shrink-0"
                        >
                            CANCEL
                        </button>
                        <button
                            type="button"
                            onClick={handleDeploy}
                            disabled={isLoading}
                            className={`flex-1 h-9 sm:h-10 rounded-lg font-mono font-black text-white text-[12.5px] tracking-wider uppercase transition-all shadow-[0_0_15px_rgba(245,158,11,0.25)] cursor-pointer active:scale-[0.99] ${isLoading
                                    ? 'bg-gray-600 cursor-not-allowed opacity-70'
                                    : (existingBot && deployMode === 'update')
                                        ? 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:brightness-110'
                                        : tradingMode === 'futures'
                                            ? 'bg-gradient-to-r from-orange-500 to-red-600 hover:brightness-110'
                                            : 'bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110'
                                }`}
                        >
                            {isLoading
                                ? 'PROCESSING...'
                                : (existingBot && deployMode === 'update')
                                    ? '⚙️ UPDATE CONFIGURATION'
                                    : tradingMode === 'futures'
                                        ? '⚡ DEPLOY FUTURE BOT'
                                        : '🚀 DEPLOY SNIPER'
                            }
                        </button>
                    </div>

                    {/* Footer Status Bar */}
                    <div className="flex items-center justify-between text-[9.5px] font-mono text-gray-500 select-none">
                        <span className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                            Level 2 Sniper Engine Ready
                        </span>
                        <span className="text-[9px] text-gray-400">
                            Drag header to position anywhere
                        </span>
                    </div>
                </div>
    );
};
