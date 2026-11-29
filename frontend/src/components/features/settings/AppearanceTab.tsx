import React from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import DisplayOptimizerWidget from '@/components/common/DisplayOptimizerWidget';
import { SettingsSectionCard } from './SettingsPrimitives';

const AppearanceTab: React.FC = () => {
    const { theme, setTheme } = useTheme();
    const isDarkMode = theme === 'dark';

    return (
        <div className="space-y-6">
            <SettingsSectionCard
                title="Terminal Theme & Visual Mode"
                subtitle="Choose the surface contrast optimized for your trading environment and lighting."
                icon={<Palette className="w-5 h-5" />}
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Obsidian Dark Theme Card */}
                    <button
                        type="button"
                        onClick={() => setTheme('dark')}
                        className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                            isDarkMode
                                ? 'border-cyan-500/70 bg-cyan-500/10 ring-1 ring-cyan-500/30 shadow-lg shadow-cyan-500/10'
                                : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-cyan-500/40'
                        }`}
                    >
                        {/* Mini dark terminal preview */}
                        <div className="h-24 rounded-xl bg-[#050811] border border-white/10 p-3 mb-3 flex flex-col justify-between overflow-hidden">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                </div>
                                <span className="text-[9px] font-mono text-cyan-400">QUANT DESK</span>
                            </div>
                            <div className="flex items-end gap-1.5 h-9">
                                <div className="flex-1 h-4 rounded bg-cyan-500/25 border border-cyan-500/40" />
                                <div className="flex-1 h-7 rounded bg-emerald-500/25 border border-emerald-500/40" />
                                <div className="flex-1 h-5 rounded bg-indigo-500/25 border border-indigo-500/40" />
                                <div className="flex-1 h-8 rounded bg-cyan-500/35 border border-cyan-400/50" />
                            </div>
                        </div>

                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Moon className={`w-4 h-4 ${isDarkMode ? 'text-cyan-400' : 'text-slate-400'}`} />
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                    Obsidian Dark
                                </span>
                            </div>
                            {isDarkMode && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500 text-white">
                                    <Check className="w-3 h-3" /> Active
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Low-glare terminal contrast built for long chart and order-flow sessions.
                        </p>
                    </button>

                    {/* Clean Light Theme Card */}
                    <button
                        type="button"
                        onClick={() => setTheme('light')}
                        className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                            !isDarkMode
                                ? 'border-cyan-500/70 bg-cyan-500/10 ring-1 ring-cyan-500/30 shadow-lg shadow-cyan-500/10'
                                : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-cyan-500/40'
                        }`}
                    >
                        {/* Mini light workspace preview */}
                        <div className="h-24 rounded-xl bg-slate-50 border border-slate-200 p-3 mb-3 flex flex-col justify-between overflow-hidden">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                                </div>
                                <span className="text-[9px] font-mono text-indigo-600 font-bold">DAYLIGHT</span>
                            </div>
                            <div className="flex items-end gap-1.5 h-9">
                                <div className="flex-1 h-4 rounded bg-indigo-500/20 border border-indigo-500/30" />
                                <div className="flex-1 h-7 rounded bg-emerald-500/20 border border-emerald-500/30" />
                                <div className="flex-1 h-5 rounded bg-cyan-500/20 border border-cyan-500/30" />
                                <div className="flex-1 h-8 rounded bg-indigo-500/30 border border-indigo-500/40" />
                            </div>
                        </div>

                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Sun className={`w-4 h-4 ${!isDarkMode ? 'text-amber-500' : 'text-slate-400'}`} />
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                    Daylight Slate
                                </span>
                            </div>
                            {!isDarkMode && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500 text-white">
                                    <Check className="w-3 h-3" /> Active
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Crisp high-legibility light surface for bright daytime desks.
                        </p>
                    </button>
                </div>
            </SettingsSectionCard>

            <SettingsSectionCard
                title="Viewport & Resolution Auto-Optimizer"
                subtitle="Fine-tune workspace density across laptop, ultrawide, and 4K displays."
            >
                <DisplayOptimizerWidget />
            </SettingsSectionCard>
        </div>
    );
};

export default AppearanceTab;
