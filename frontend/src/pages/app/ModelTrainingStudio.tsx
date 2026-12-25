import React, { useState, useEffect } from 'react';
import { mlModelsService } from '@/services/mlModelsService';
import { Cpu, Globe } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import CryptoModelTrainingStudio from './CryptoModelTrainingStudio';
import ForexModelTrainingStudio from './ForexModelTrainingStudio';

const ModelTrainingStudio: React.FC<{ retrainModelId?: string | null }> = ({ retrainModelId }) => {
    const [mode, setMode] = useState<'crypto' | 'forex'>('crypto');
    const { isPhoneMobileUI } = useDeviceProfile();

    useEffect(() => {
        if (!retrainModelId) return;
        let cancelled = false;
        mlModelsService.getModelConfig(retrainModelId).then((config) => {
            if (cancelled || !config) return;
            const marketType = String(config.market_type || config.config?.market_type || '').toLowerCase();
            const datasetType = String(config.config?.dataset_type || config.dataset_type || config.config?.data_source || '').toLowerCase();
            const symbolStr = typeof config.symbol === 'string' && config.symbol !== 'N/A' ? config.symbol : '';
            const isForex =
                marketType === 'forex' ||
                datasetType === 'forex' ||
                (symbolStr.includes('_') && !symbolStr.includes('/'));
            setMode(isForex ? 'forex' : 'crypto');
        }).catch(err => {
            if (!cancelled) {
                console.error("Failed to fetch retrain model config", err);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [retrainModelId]);

    return (
        <div className="h-full flex flex-col relative w-full min-h-0">
            {/* Pro SaaS Top Desk Mode Switcher Bar (Dedicated compact 9:16 switcher on phones; PC/Tablet unchanged) */}
            {isPhoneMobileUI ? (
                <div className="cosmo-studio-topbar px-2 pt-1.5 pb-1 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] flex-shrink-0">
                    <div className="grid grid-cols-2 gap-1 p-0.5 h-8 rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                        <button
                            type="button"
                            onClick={() => setMode('crypto')}
                            className={`flex items-center justify-center gap-1.5 h-full rounded-[9px] text-[10.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                                mode === 'crypto'
                                    ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40 shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 border border-transparent'
                            }`}
                        >
                            <Cpu className="w-3 h-3 shrink-0" />
                            <span>Crypto Desk</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('forex')}
                            className={`flex items-center justify-center gap-1.5 h-full rounded-[9px] text-[10.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                                mode === 'forex'
                                    ? 'bg-gradient-to-r from-teal-500/20 to-emerald-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/40 shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 border border-transparent'
                            }`}
                        >
                            <Globe className="w-3 h-3 shrink-0" />
                            <span>Forex TradFi</span>
                        </button>
                    </div>
                </div>
            ) : (
            <div className="cosmo-studio-topbar flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2 border-b border-slate-200 dark:border-slate-800/80 flex-shrink-0">
                <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25">
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                        ML TRAINING WORKBENCH
                    </span>
                    <span className="cosmo-studio-topbar-sub text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                        Institutional Feature Engineering, Hyperparameter Optimization &amp; 1-Click Deployment
                    </span>
                </div>

                <div className="inline-flex items-center p-0.5 h-9 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800/90 shadow-inner">
                    <button
                        type="button"
                        onClick={() => setMode('crypto')}
                        className={`flex items-center gap-1.5 px-3.5 h-full rounded-[10px] text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                            mode === 'crypto'
                                ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40 shadow-sm'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                        }`}
                    >
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Crypto Desk</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('forex')}
                        className={`flex items-center gap-1.5 px-3.5 h-full rounded-[10px] text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                            mode === 'forex'
                                ? 'bg-gradient-to-r from-teal-500/20 to-emerald-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/40 shadow-sm'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                        }`}
                    >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Forex TradFi</span>
                    </button>
                </div>
            </div>
            )}

            <div className="flex-1 min-h-0 w-full">
                {mode === 'crypto' ? (
                    <CryptoModelTrainingStudio retrainModelId={retrainModelId} />
                ) : (
                    <ForexModelTrainingStudio retrainModelId={retrainModelId} />
                )}
            </div>
        </div>
    );
};

export default ModelTrainingStudio;
