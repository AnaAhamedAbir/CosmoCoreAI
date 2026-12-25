import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Crosshair,
    Target,
    Zap,
    Activity,
    ShieldAlert,
    CheckSquare,
    Square,
    Search,
    Clock,
    CandlestickChart,
    Sparkles,
} from 'lucide-react';

import { PLP_MODULES } from '@/constants/mlFeatures';

export const GET_DEFAULT_MANDATORY_PLP_FEATURES = () => {
    const defaultFeatures: string[] = [];
    PLP_MODULES.forEach(mod => {
        mod.features.forEach(feat => {
            if (feat.mandatory) defaultFeatures.push(feat.id);
        });
    });
    return defaultFeatures;
};

const PLP_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
    Target,
    Zap,
    Crosshair,
    Activity,
    Clock,
    CandlestickChart,
    ShieldAlert,
    Search,
};

const PLP_COLOR_STYLES: Record<
    string,
    {
        border: string;
        bg: string;
        iconBg: string;
        text: string;
        checkbox: string;
        checkboxRetrain: string;
        mandatoryBg: string;
    }
> = {
    rose: {
        border: 'border-rose-500/30',
        bg: 'bg-rose-500/10',
        iconBg: 'bg-rose-500/20',
        text: 'text-rose-600 dark:text-rose-400',
        checkbox: 'bg-rose-500 border-rose-500',
        checkboxRetrain: 'bg-rose-500 border-rose-400',
        mandatoryBg: 'bg-rose-500/15 dark:bg-rose-900/50',
    },
    orange: {
        border: 'border-orange-500/30',
        bg: 'bg-orange-500/10',
        iconBg: 'bg-orange-500/20',
        text: 'text-orange-600 dark:text-orange-400',
        checkbox: 'bg-orange-500 border-orange-500',
        checkboxRetrain: 'bg-orange-500 border-orange-400',
        mandatoryBg: 'bg-orange-500/15 dark:bg-orange-900/50',
    },
    red: {
        border: 'border-red-500/30',
        bg: 'bg-red-500/10',
        iconBg: 'bg-red-500/20',
        text: 'text-red-600 dark:text-red-400',
        checkbox: 'bg-red-500 border-red-500',
        checkboxRetrain: 'bg-red-500 border-red-400',
        mandatoryBg: 'bg-red-500/15 dark:bg-red-900/50',
    },
    purple: {
        border: 'border-purple-500/30',
        bg: 'bg-purple-500/10',
        iconBg: 'bg-purple-500/20',
        text: 'text-purple-600 dark:text-purple-400',
        checkbox: 'bg-purple-500 border-purple-500',
        checkboxRetrain: 'bg-purple-500 border-purple-400',
        mandatoryBg: 'bg-purple-500/15 dark:bg-purple-900/50',
    },
    emerald: {
        border: 'border-emerald-500/30',
        bg: 'bg-emerald-500/10',
        iconBg: 'bg-emerald-500/20',
        text: 'text-emerald-600 dark:text-emerald-400',
        checkbox: 'bg-emerald-500 border-emerald-500',
        checkboxRetrain: 'bg-emerald-500 border-emerald-400',
        mandatoryBg: 'bg-emerald-500/15 dark:bg-emerald-900/50',
    },
    yellow: {
        border: 'border-amber-500/30',
        bg: 'bg-amber-500/10',
        iconBg: 'bg-amber-500/20',
        text: 'text-amber-600 dark:text-amber-400',
        checkbox: 'bg-amber-500 border-amber-500',
        checkboxRetrain: 'bg-amber-500 border-amber-400',
        mandatoryBg: 'bg-amber-500/15 dark:bg-amber-900/50',
    },
    pink: {
        border: 'border-pink-500/30',
        bg: 'bg-pink-500/10',
        iconBg: 'bg-pink-500/20',
        text: 'text-pink-600 dark:text-pink-400',
        checkbox: 'bg-pink-500 border-pink-500',
        checkboxRetrain: 'bg-pink-500 border-pink-400',
        mandatoryBg: 'bg-pink-500/15 dark:bg-pink-900/50',
    },
    cyan: {
        border: 'border-cyan-500/30',
        bg: 'bg-cyan-500/10',
        iconBg: 'bg-cyan-500/20',
        text: 'text-cyan-600 dark:text-cyan-400',
        checkbox: 'bg-cyan-500 border-cyan-500',
        checkboxRetrain: 'bg-cyan-500 border-cyan-400',
        mandatoryBg: 'bg-cyan-500/15 dark:bg-cyan-900/50',
    },
};

// Curated deterministic Top-17 PLP signal pack (5 mandatory + 12 high-signal cross-module features)
const CURATED_TOP_17_OPTIONAL_IDS = [
    'liquidation_density_z_score',
    'high_leverage_cluster_proximity',
    'liquidation_cascade_multiplier',
    'long_squeeze_probability',
    'short_squeeze_probability',
    'stop_hunt_probability',
    'liquidity_sweep_velocity',
    'institutional_order_flow_imbalance',
    'smart_money_accumulation_dist',
    'london_killzone_momentum',
    'lower_wick_absorption_ratio',
    'spoofing_flag',
];

interface PredatoryLiquidityPipelineProps {
    selectedFeatures: string[];
    onToggleFeature: (featureId: string) => void;
    onSetMultipleFeatures: (featureIds: string[]) => void;
    isTraining: boolean;
    isRetrainMode?: boolean;
    initialLoadedFeatures?: string[];
}

const PredatoryLiquidityPipeline: React.FC<PredatoryLiquidityPipelineProps> = ({
    selectedFeatures,
    onToggleFeature,
    onSetMultipleFeatures,
    isTraining,
    isRetrainMode = false,
    initialLoadedFeatures = []
}) => {
    const [expandedModule, setExpandedModule] = useState<string | null>('liquidity_cluster');
    const [justAppliedPreset, setJustAppliedPreset] = useState(false);
    const presetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (presetTimerRef.current) {
                clearTimeout(presetTimerRef.current);
                presetTimerRef.current = null;
            }
        };
    }, []);

    const handleSelectAll = (moduleId: string, features: {id: string}[], isAllSelected: boolean) => {
        if (isTraining) return;
        
        let newSelection = [...selectedFeatures];
        if (isAllSelected) {
            // Remove all non-mandatory features from this module
            const moduleFeatureIds = features.map(f => f.id);
            const mandatoryIds = PLP_MODULES.find(m => m.id === moduleId)?.features.filter(f => f.mandatory).map(f => f.id) || [];
            
            newSelection = newSelection.filter(id => !moduleFeatureIds.includes(id) || mandatoryIds.includes(id));
        } else {
            // Add all
            features.forEach(f => {
                if (!newSelection.includes(f.id)) newSelection.push(f.id);
            });
        }
        onSetMultipleFeatures(newSelection);
    };

    const handleSelectTop17Preset = () => {
        if (isTraining) return;
        const mandatoryIds = GET_DEFAULT_MANDATORY_PLP_FEATURES();
        const availableIds = new Set(PLP_MODULES.flatMap(m => m.features).map(f => f.id));
        const validOptional = CURATED_TOP_17_OPTIONAL_IDS.filter(id => availableIds.has(id) && !mandatoryIds.includes(id));
        const merged = Array.from(new Set([...mandatoryIds, ...validOptional])).slice(0, 17);
        onSetMultipleFeatures(merged);
        setJustAppliedPreset(true);
        if (presetTimerRef.current) clearTimeout(presetTimerRef.current);
        presetTimerRef.current = setTimeout(() => {
            setJustAppliedPreset(false);
        }, 1200);
    };

    return (
        <div className="mt-6 p-1 rounded-3xl bg-gradient-to-b from-rose-500/20 to-purple-500/20 dark:to-purple-900/20 shadow-lg dark:shadow-[0_0_30px_rgba(225,29,72,0.15)] relative overflow-hidden">
            {/* Ambient Background Effects */}
            <div className="absolute top-0 right-0 w-64 h-64 bg-rose-600/10 blur-[100px] rounded-full pointer-events-none"></div>
            <div className="absolute bottom-0 left-0 w-64 h-64 bg-purple-600/10 blur-[100px] rounded-full pointer-events-none"></div>
            
            <div className="bg-white/95 dark:bg-[#0A0A0A]/90 backdrop-blur-xl rounded-[22px] border border-rose-200 dark:border-rose-500/20 p-5 relative z-10">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                    <div>
                        <h3 className="text-lg font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-rose-600 to-purple-600 dark:from-rose-400 dark:to-purple-500 flex items-center gap-3 uppercase">
                            <Target className="w-5 h-5 text-rose-500" />
                            Predatory Liquidity Pipeline (PLP)
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 font-medium max-w-xl">
                            Advanced feature engineering engine mapping institutional stop-hunts, liquidation cascades, and margin squeeze dynamics in real-time.
                        </p>
                    </div>
                    
                    <button
                        type="button"
                        onClick={handleSelectTop17Preset}
                        disabled={isTraining}
                        className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg ${
                            justAppliedPreset
                                ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                                : 'bg-gradient-to-r from-rose-600 to-orange-600 text-white hover:shadow-[0_0_20px_rgba(225,29,72,0.4)] border border-rose-400/50 hover:scale-105'
                        }`}
                    >
                        <Sparkles className="w-4 h-4" />
                        {justAppliedPreset ? 'Top 17 Applied' : 'Select Top 17 Preset'}
                    </button>
                </div>

                <div className="flex items-center gap-3 mb-5 px-3 py-2 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/10 rounded-xl">
                    <div className="text-xs font-bold bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-400 px-3 py-1 rounded-full border border-rose-300 dark:border-rose-500/30">
                        {selectedFeatures.length} / {PLP_MODULES.reduce((acc, mod) => acc + mod.features.length, 0)} Features Selected
                    </div>
                    <p className="text-[10px] text-slate-500 font-medium">
                        (Open Interest & Funding Rate variables are mandatory for accurate prediction)
                    </p>
                </div>

                <div className="space-y-3">
                    {PLP_MODULES.map((module) => {
                        const isExpanded = expandedModule === module.id;
                        const Icon = PLP_ICON_MAP[module.icon] || Activity;
                        const palette = PLP_COLOR_STYLES[module.color] || PLP_COLOR_STYLES.rose;
                        const moduleFeatureIds = module.features.map(f => f.id);
                        const selectedInModule = moduleFeatureIds.filter(id => selectedFeatures.includes(id));
                        const isAllSelected = selectedInModule.length === moduleFeatureIds.length;

                        return (
                            <div key={module.id} className={`rounded-2xl border transition-all duration-300 overflow-hidden ${isExpanded ? `${palette.border} ${palette.bg}` : 'border-slate-200 dark:border-white/5 bg-slate-50 dark:bg-black/40 hover:border-slate-300 dark:hover:border-white/10'}`}>
                                <div 
                                    className="flex items-center justify-between p-4 cursor-pointer"
                                    onClick={() => setExpandedModule(isExpanded ? null : module.id)}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className={`p-2 rounded-xl ${isExpanded ? `${palette.iconBg} ${palette.text}` : 'bg-slate-200/70 dark:bg-white/5 text-slate-500 dark:text-slate-400'}`}>
                                            <Icon className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <h4 className={`text-sm font-bold ${isExpanded ? 'text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>{module.name}</h4>
                                            <p className="text-[10px] text-slate-500 font-medium mt-0.5">{module.desc}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-4">
                                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-black/50 border border-slate-200 dark:border-transparent px-2 py-1 rounded-lg">
                                            {selectedInModule.length} / {moduleFeatureIds.length}
                                        </span>
                                        <svg className={`w-4 h-4 text-slate-500 dark:text-slate-400 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                                    </div>
                                </div>

                                <AnimatePresence>
                                    {isExpanded && (
                                        <motion.div 
                                            initial={{ height: 0, opacity: 0 }}
                                            animate={{ height: 'auto', opacity: 1 }}
                                            exit={{ height: 0, opacity: 0 }}
                                            className="overflow-hidden"
                                        >
                                            <div className="p-4 pt-0 border-t border-slate-200 dark:border-white/5 mt-2">
                                                <div className="flex justify-end mb-3">
                                                    <button 
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); handleSelectAll(module.id, module.features, isAllSelected); }}
                                                        disabled={isTraining}
                                                        className={`text-[10px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-lg border transition-all flex items-center gap-1.5 ${isAllSelected ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white border-slate-300 dark:border-white/20' : `${palette.text} ${palette.bg} ${palette.border}`}`}
                                                    >
                                                        {isAllSelected ? <Square className="w-3 h-3" /> : <CheckSquare className="w-3 h-3" />}
                                                        {isAllSelected ? 'Deselect All' : 'Select All'}
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                                    {module.features.map(feat => {
                                                        const isSelected = selectedFeatures.includes(feat.id);
                                                        return (
                                                            <button
                                                                type="button"
                                                                key={feat.id}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (feat.mandatory && isSelected) {
                                                                        return;
                                                                    }
                                                                    onToggleFeature(feat.id);
                                                                }}
                                                                disabled={isTraining}
                                                                className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all duration-200 ${
                                                                    isSelected 
                                                                        ? `${palette.bg} ${palette.border}` 
                                                                        : 'bg-white dark:bg-[#0A0A0A] border-slate-200 dark:border-white/5 hover:border-slate-300 dark:hover:border-white/20'
                                                                } ${feat.mandatory && isSelected ? 'cursor-not-allowed opacity-90' : ''}`}
                                                            >
                                                                <div className={`w-4 h-4 mt-0.5 rounded flex-shrink-0 border flex items-center justify-center transition-colors relative ${
                                                                    isSelected ? (isRetrainMode && initialLoadedFeatures.includes(feat.id) ? palette.checkboxRetrain : palette.checkbox) : 'border-slate-300 dark:border-slate-600'
                                                                }`}>
                                                                    {isSelected && <svg className="w-3 h-3 text-white relative z-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                                                                    {isRetrainMode && initialLoadedFeatures.includes(feat.id) && isSelected && (
                                                                        <div className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-white rounded-full animate-ping z-20"></div>
                                                                    )}
                                                                </div>
                                                                <div>
                                                                    <span className={`text-[11px] font-bold block leading-tight ${isSelected ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>
                                                                        {feat.name}
                                                                    </span>
                                                                    {feat.mandatory && (
                                                                        <span className={`text-[9px] font-black uppercase mt-1 inline-block px-1.5 py-0.5 rounded ${palette.mandatoryBg} ${palette.text}`}>
                                                                            Mandatory
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default PredatoryLiquidityPipeline;
