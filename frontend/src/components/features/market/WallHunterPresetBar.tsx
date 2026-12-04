import React from 'react';
import { Sparkles, Sliders, Check } from 'lucide-react';
import { WALLHUNTER_PRESETS, type WallHunterPreset, type WallHunterPresetId } from './wallHunterPresets';

interface WallHunterPresetBarProps {
    activePresetId: WallHunterPresetId | null;
    uiMode: 'basic' | 'pro';
    tradingMode: 'spot' | 'futures';
    onSelectPreset: (preset: WallHunterPreset) => void;
    onChangeUiMode: (mode: 'basic' | 'pro') => void;
}

const ACCENT_ACTIVE: Record<WallHunterPreset['accent'], string> = {
    emerald: 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.22)]',
    cyan: 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.22)]',
    indigo: 'border-indigo-400/70 bg-indigo-500/15 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.22)]',
    orange: 'border-orange-400/70 bg-orange-500/15 text-orange-200 shadow-[0_0_12px_rgba(249,115,22,0.22)]',
};

const BADGE_TONE: Record<WallHunterPreset['accent'], string> = {
    emerald: 'bg-emerald-500/20 text-emerald-300',
    cyan: 'bg-cyan-500/20 text-cyan-300',
    indigo: 'bg-indigo-500/20 text-indigo-300',
    orange: 'bg-orange-500/20 text-orange-300',
};

export const WallHunterPresetBar: React.FC<WallHunterPresetBarProps> = ({
    activePresetId,
    uiMode,
    tradingMode,
    onSelectPreset,
    onChangeUiMode,
}) => {
    const activePreset = WALLHUNTER_PRESETS.find((p) => p.id === activePresetId) || null;

    return (
        <div className="px-3 py-2 border-b border-white/10 bg-[#050811]/95 shrink-0 space-y-2">
            {/* Header row: 1-Click Presets + Basic/Pro Mode Switch */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider text-amber-300">
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    <span>1-Click Presets</span>
                    {activePreset && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/10 text-gray-300 font-bold normal-case">
                            {activePreset.name}
                        </span>
                    )}
                </div>

                {/* Basic vs Pro UI Toggle */}
                <div
                    className="flex items-center bg-[#0a101d] p-0.5 rounded-lg border border-white/10"
                    title="Basic hides complex filters for fast deployment; Pro reveals all 40+ quant controls"
                >
                    <button
                        type="button"
                        onClick={() => onChangeUiMode('basic')}
                        className={`px-2 py-0.5 text-[9.5px] font-mono font-black uppercase rounded transition-all cursor-pointer ${
                            uiMode === 'basic'
                                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                                : 'text-gray-400 hover:text-white'
                        }`}
                    >
                        Basic
                    </button>
                    <button
                        type="button"
                        onClick={() => onChangeUiMode('pro')}
                        className={`px-2 py-0.5 text-[9.5px] font-mono font-black uppercase rounded transition-all cursor-pointer flex items-center gap-1 ${
                            uiMode === 'pro'
                                ? 'bg-amber-500 text-slate-950 shadow-sm'
                                : 'text-gray-400 hover:text-white'
                        }`}
                    >
                        <Sliders className="w-2.5 h-2.5" />
                        <span>Pro</span>
                    </button>
                </div>
            </div>

            {/* 4 Curated 1-Click Preset Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {WALLHUNTER_PRESETS.map((preset) => {
                    const isSelected = activePresetId === preset.id;
                    return (
                        <button
                            key={preset.id}
                            type="button"
                            onClick={() => onSelectPreset(preset)}
                            title={`${preset.name}: ${preset.description}`}
                            className={`text-left px-2 py-1.5 rounded-lg border transition-all cursor-pointer active:scale-[0.98] ${
                                isSelected
                                    ? ACCENT_ACTIVE[preset.accent]
                                    : 'border-white/10 bg-white/[0.025] hover:bg-white/[0.06] hover:border-white/25 text-gray-300'
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-black truncate">{preset.shortName}</span>
                                {isSelected && <Check className="w-3 h-3 shrink-0" />}
                            </div>
                            <div className="flex items-center justify-between gap-1 mt-1">
                                <span className={`text-[8px] font-mono font-extrabold px-1 py-0.2 rounded ${BADGE_TONE[preset.accent]}`}>
                                    {preset.riskBadge}
                                </span>
                                {tradingMode === 'futures' && (
                                    <span className="text-[8.5px] font-mono text-gray-400">
                                        {preset.recommendedLeverage}x
                                    </span>
                                )}
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Active Preset Highlights Strip (especially helpful in Basic Mode) */}
            {activePreset && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {activePreset.highlights.map((tag) => (
                        <span
                            key={tag}
                            className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 text-gray-300"
                        >
                            ✓ {tag}
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
};

export default WallHunterPresetBar;
