import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Network, AlertTriangle, Loader2 } from 'lucide-react';
import apiClient from '@/services/client';

interface FeatureCorrelationModalProps {
    isOpen: boolean;
    onClose: () => void;
    selectedFeatures: string[];
    symbol?: string;
    timeframe?: string;
    exchange?: string;
    dataSource?: string;
}

export const FeatureCorrelationModal: React.FC<FeatureCorrelationModalProps> = ({
    isOpen,
    onClose,
    selectedFeatures,
    symbol = 'BTC/USDT',
    timeframe = '1h',
    exchange = 'binance',
    dataSource = 'ohlcv',
}) => {
    const [isLoading, setIsLoading] = useState(true);
    const [matrix, setMatrix] = useState<number[][]>([]);
    const [matrixFeatures, setMatrixFeatures] = useState<string[]>([]);

    const uniqueFeatures = useMemo(
        () => Array.from(new Set((selectedFeatures || []).filter((f): f is string => typeof f === 'string' && f.trim().length > 0))),
        [selectedFeatures]
    );
    const featuresKey = useMemo(() => uniqueFeatures.join('|'), [uniqueFeatures]);

    useEffect(() => {
        if (!isOpen || uniqueFeatures.length < 2) {
            setIsLoading(false);
            return;
        }

        const controller = new AbortController();
        setIsLoading(true);
        apiClient
            .post(
                '/model-training/correlation-matrix',
                {
                    features: uniqueFeatures.slice(0, 60),
                    symbol,
                    timeframe,
                    exchange,
                    data_source: dataSource,
                },
                { signal: controller.signal }
            )
            .then((res) => {
                if (controller.signal.aborted) return;
                const respFeatures: string[] = Array.isArray(res.data?.features)
                    ? res.data.features.map((f: unknown) => String(f ?? ''))
                    : uniqueFeatures;
                const rawMatrix = Array.isArray(res.data?.matrix) ? res.data.matrix : [];
                setMatrixFeatures(respFeatures);
                setMatrix(rawMatrix);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
                    return;
                }
                console.error("Failed to fetch correlation matrix", err);
                setMatrixFeatures(uniqueFeatures);
                setMatrix(
                    uniqueFeatures.map((_, i) =>
                        uniqueFeatures.map((__, j) => (i === j ? 1 : 0))
                    )
                );
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setIsLoading(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, [isOpen, featuresKey, symbol, timeframe, exchange, dataSource]);

    if (!isOpen || typeof document === 'undefined') return null;

    const getColorForCorrelation = (val: number) => {
        // -1 to 1 mapping to color. Red = high positive, Blue = high negative
        if (val === 1) return 'bg-rose-500 text-white font-bold';
        if (val > 0.8) return 'bg-rose-500/80 text-white';
        if (val > 0.5) return 'bg-rose-500/40 text-rose-950 dark:text-white/80';
        if (val > 0) return 'bg-rose-500/20 text-slate-700 dark:text-slate-400';
        if (val > -0.5) return 'bg-blue-500/20 text-slate-700 dark:text-slate-400';
        if (val > -0.8) return 'bg-blue-500/40 text-blue-950 dark:text-white/80';
        return 'bg-blue-500/80 text-white';
    };

    const displayFeatures = matrixFeatures.length > 0 ? matrixFeatures : uniqueFeatures;

    return createPortal(
        <AnimatePresence>
            <div className="fixed inset-0 z-[99995] flex items-center justify-center p-4">
                <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="cosmo-phone-glass-backdrop absolute inset-0 bg-black/60 dark:bg-black/80 backdrop-blur-sm"
                    onClick={onClose}
                />
                
                <motion.div 
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="cosmo-phone-glass-sheet relative w-full max-w-5xl max-h-[90vh] bg-white dark:bg-[#0A0A0A] border border-purple-200 dark:border-purple-500/30 rounded-2xl shadow-2xl dark:shadow-[0_0_50px_rgba(168,85,247,0.2)] flex flex-col overflow-hidden"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-white/10 bg-gradient-to-r from-purple-50 dark:from-purple-900/20 to-transparent">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-purple-500/15 dark:bg-purple-500/20 rounded-lg border border-purple-300 dark:border-purple-500/30">
                                <Network className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-widest">Real-Time Feature Correlation</h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Identify heavily correlated features to prevent model overfitting</p>
                            </div>
                        </div>
                        <button 
                            onClick={onClose}
                            className="p-2 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 transition-colors text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {/* Content */}
                    <div className="p-6 overflow-auto flex-1 custom-scrollbar">
                        {uniqueFeatures.length < 2 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-12">
                                <AlertTriangle className="w-12 h-12 text-amber-500 mb-4 opacity-50" />
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Not Enough Features</h3>
                                <p className="text-slate-500 dark:text-slate-400 text-sm max-w-md">Please select at least 2 features from the Data Engine to view their correlation matrix.</p>
                            </div>
                        ) : isLoading ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-12">
                                <Loader2 className="w-12 h-12 text-purple-500 animate-spin mb-4" />
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Calculating Matrix</h3>
                                <p className="text-slate-500 dark:text-slate-400 text-sm">Computing Pearson correlation coefficients for {uniqueFeatures.length} features...</p>
                            </div>
                        ) : (
                            <div className="w-full overflow-x-auto overflow-y-auto pt-4 pr-10">
                                <table className="w-max border-collapse border-spacing-0">
                                    <thead>
                                        <tr>
                                            <th className="sticky left-0 top-0 z-20 bg-white dark:bg-[#0A0A0A] p-2 border-b border-r border-slate-200 dark:border-white/10"></th>
                                            {displayFeatures.map((f, i) => (
                                                <th key={i} className="sticky top-0 z-10 bg-white dark:bg-[#0A0A0A] h-28 align-bottom px-1 pb-2 pt-6 border-b border-r border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-600 dark:text-slate-400 overflow-visible" title={f}>
                                                    <div className="relative w-12 h-20 overflow-visible">
                                                        <span className="absolute bottom-0 left-3 -rotate-45 origin-bottom-left whitespace-nowrap max-w-[120px] truncate block">
                                                            {String(f || '').split('_').join(' ')}
                                                        </span>
                                                    </div>
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {matrix.map((row, i) => {
                                            const rowLabel = displayFeatures[i] ?? `Feature ${i + 1}`;
                                            const safeRow = Array.isArray(row) ? row : [];
                                            return (
                                                <tr key={i}>
                                                    <th className="sticky left-0 z-10 bg-white dark:bg-[#0A0A0A] p-2 border-b border-r border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-600 dark:text-slate-400 whitespace-nowrap text-right pr-4" title={rowLabel}>
                                                        {String(rowLabel).split('_').join(' ')}
                                                    </th>
                                                    {safeRow.map((val, j) => {
                                                        const colLabel = displayFeatures[j] ?? `Feature ${j + 1}`;
                                                        const num = typeof val === 'number' && Number.isFinite(val) ? val : 0;
                                                        return (
                                                            <td key={j} className={`p-2 border-b border-r border-white dark:border-[#0A0A0A] text-[10px] text-center w-12 h-12 transition-colors ${getColorForCorrelation(num)}`} title={`${rowLabel} vs ${colLabel}: ${num.toFixed(2)}`}>
                                                                {num.toFixed(2)}
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="p-4 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/50 flex items-center justify-between">
                        <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <div className="flex items-center gap-2"><div className="w-3 h-3 bg-rose-500 rounded-sm"></div> Strong Positive</div>
                            <div className="flex items-center gap-2"><div className="w-3 h-3 bg-slate-100 dark:bg-[#0A0A0A] border border-slate-300 dark:border-white/20 rounded-sm"></div> Neutral (0)</div>
                            <div className="flex items-center gap-2"><div className="w-3 h-3 bg-blue-500 rounded-sm"></div> Strong Negative</div>
                        </div>
                        <button 
                            onClick={onClose}
                            className="px-6 py-2 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/20 text-slate-800 dark:text-white font-bold text-sm transition-all"
                        >
                            Close
                        </button>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>,
        document.body
    );
};
