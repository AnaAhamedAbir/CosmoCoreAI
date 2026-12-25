import React, { useState } from 'react';
import { Sliders, ChevronDown, ChevronUp } from 'lucide-react';

interface AdvancedHyperparametersProps {
    learningRate: number;
    setLearningRate: (val: number) => void;
    maxDepth: number;
    setMaxDepth: (val: number) => void;
    isTraining: boolean;
    selectedAlgorithm?: string;
}

const TREE_ALGORITHMS = ['Random Forest', 'XGBoost', 'LightGBM', 'CatBoost'];

const AdvancedHyperparameters: React.FC<AdvancedHyperparametersProps> = ({ 
    learningRate, setLearningRate, maxDepth, setMaxDepth, isTraining, selectedAlgorithm
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const showMaxDepth = !selectedAlgorithm || TREE_ALGORITHMS.includes(selectedAlgorithm);

    return (
        <div className="mt-4 bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-colors shadow-sm">
            <button 
                onClick={() => setIsOpen(!isOpen)}
                className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                type="button"
            >
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                    <Sliders className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    Advanced Hyperparameters
                </div>
                {isOpen ? <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />}
            </button>
            
            {isOpen && (
                <div className={`p-3.5 pt-3 border-t border-slate-200 dark:border-slate-800 grid ${showMaxDepth ? 'grid-cols-2' : 'grid-cols-1'} gap-3 items-end`}>
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Learning Rate</label>
                        <input 
                            type="number" 
                            step="any"
                            min="0.0001"
                            max="1.0"
                            value={Number.isFinite(learningRate) ? learningRate : 0.1} 
                            onChange={e => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v)) {
                                    setLearningRate(Math.max(0.0001, Math.min(1.0, v)));
                                }
                            }}
                            disabled={isTraining}
                            className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 outline-none transition-colors disabled:opacity-50"
                        />
                    </div>
                    {showMaxDepth && (
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Max Depth</label>
                        <input 
                            type="number" 
                            min="1"
                            max="50"
                            value={Number.isFinite(maxDepth) ? maxDepth : 6} 
                            onChange={e => {
                                const v = parseInt(e.target.value, 10);
                                if (Number.isFinite(v)) {
                                    setMaxDepth(Math.max(1, Math.min(50, v)));
                                }
                            }}
                            disabled={isTraining}
                            className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 outline-none transition-colors disabled:opacity-50"
                        />
                    </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default AdvancedHyperparameters;
