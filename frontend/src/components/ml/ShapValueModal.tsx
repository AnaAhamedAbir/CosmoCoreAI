import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, BrainCircuit, BarChart2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

interface ShapDataPoint {
    feature: string;
    score: number;
}

interface ShapValueModalProps {
    isOpen: boolean;
    onClose: () => void;
    onApply?: () => void;
    data: ShapDataPoint[];
    method: string;
}

export const ShapValueModal: React.FC<ShapValueModalProps> = ({ isOpen, onClose, onApply, data, method }) => {
    const { theme } = useTheme();
    const { isPhoneMobileUI } = useDeviceProfile();
    const isDark = theme === 'dark';

    if (!isOpen || typeof document === 'undefined') return null;

    const handleApplyClick = () => {
        if (onApply) {
            onApply();
        }
        onClose();
    };

    return createPortal(
        <AnimatePresence>
            <div className="fixed inset-0 z-[99995] flex items-center justify-center p-4">
                <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="cosmo-phone-glass-backdrop absolute inset-0 bg-black/60 backdrop-blur-sm"
                    onClick={onClose}
                />
                <motion.div
                    initial={{ scale: 0.95, opacity: 0, y: 20 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.95, opacity: 0, y: 20 }}
                    className="cosmo-phone-glass-sheet relative w-full max-w-4xl bg-white dark:bg-[#0B1121] border border-cyan-200 dark:border-cyan-500/30 rounded-2xl shadow-2xl dark:shadow-[0_0_40px_rgba(6,182,212,0.15)] overflow-hidden flex flex-col max-h-[90vh]"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-white/5 bg-slate-50 dark:bg-white/[0.02]">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
                                <BrainCircuit className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    God-Tier AutoML Analysis
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                                    <BarChart2 className="w-3.5 h-3.5" />
                                    Powered by {method || 'XGBoost + SHAP'}
                                </p>
                            </div>
                        </div>
                        <button 
                            type="button"
                            onClick={onClose}
                            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10 rounded-lg transition-colors"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {/* Chart Container */}
                    <div className={`${isPhoneMobileUI ? 'p-3 overflow-y-auto' : 'p-6 overflow-hidden min-h-[500px]'} flex-1`}>
                        <div className="h-full w-full bg-slate-50 dark:bg-black/20 rounded-xl border border-slate-200 dark:border-white/5 p-3 sm:p-4 pt-5 sm:pt-6" style={{ minHeight: isPhoneMobileUI ? '360px' : '500px' }}>
                            <ResponsiveContainer width="100%" height={isPhoneMobileUI ? 340 : 450}>
                                <BarChart
                                    data={data}
                                    layout="vertical"
                                    margin={isPhoneMobileUI ? { top: 8, right: 12, left: 4, bottom: 8 } : { top: 10, right: 30, left: 20, bottom: 10 }}
                                >
                                    <XAxis type="number" hide />
                                    <YAxis 
                                        type="category" 
                                        dataKey="feature" 
                                        interval={0}
                                        axisLine={false}
                                        tickLine={false}
                                        tick={{ fill: isDark ? '#94a3b8' : '#475569', fontSize: 12, fontWeight: 500 }}
                                        width={isPhoneMobileUI ? 115 : 160}
                                    />
                                    <Tooltip
                                        cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)' }}
                                        content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                return (
                                                    <div className="bg-white dark:bg-[#0f172a] border border-cyan-200 dark:border-cyan-500/30 p-3 rounded-xl shadow-xl">
                                                        <p className="text-cyan-600 dark:text-cyan-400 font-bold mb-1">{payload[0].payload.feature}</p>
                                                        <p className="text-slate-600 dark:text-slate-300 text-sm">
                                                            Impact Score: <span className="text-slate-900 dark:text-white font-mono">{Number(payload[0].value).toFixed(4)}</span>
                                                        </p>
                                                    </div>
                                                );
                                            }
                                            return null;
                                        }}
                                    />
                                    <Bar 
                                        dataKey="score" 
                                        radius={[0, 4, 4, 0]} 
                                        animationDuration={1500}
                                    >
                                        {data.map((_, index) => (
                                            <Cell 
                                                key={`cell-${index}`} 
                                                fill={index < 5 ? '#06b6d4' : index < 10 ? '#3b82f6' : '#6366f1'} 
                                                fillOpacity={0.8 + (index * 0.01)}
                                            />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="p-4 border-t border-slate-200 dark:border-white/5 bg-slate-50 dark:bg-white/[0.01] flex flex-wrap justify-between items-center gap-3">
                        <p className="text-xs text-slate-500">
                            * Features with higher scores have a more significant impact on predicting future price movements.
                        </p>
                        <div className="flex items-center gap-2">
                            <button 
                                type="button"
                                onClick={onClose}
                                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 font-medium text-sm transition-all cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button 
                                type="button"
                                onClick={handleApplyClick}
                                className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-sm transition-all shadow-[0_0_15px_rgba(6,182,212,0.3)] cursor-pointer"
                            >
                                Apply Features
                            </button>
                        </div>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>,
        document.body
    );
};
