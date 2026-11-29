import React from 'react';
import Button from '@/components/common/Button';
import { AIFoundryIcon } from '@/constants';
import {
    AIProviderInfo,
    FoundryQuotaSummary,
    KnowledgeContextFile,
    SavedFoundryStrategy,
} from '../types';
import { FolderOpen, Trash2, Upload, FileText, Sparkles, CheckCircle2 } from 'lucide-react';

const PROMPT_TEMPLATES = [
    {
        label: 'SMA Crossover',
        text: 'Create an EMA/SMA crossover strategy: buy when 10-period EMA crosses above 30-period EMA with RSI(14) < 68, and exit when 10-period EMA crosses below 30-period EMA.',
    },
    {
        label: 'RSI Mean Reversion',
        text: 'Build an RSI(14) mean reversion strategy: buy when RSI drops below 30 and price is near or below the lower Bollinger Band(20, 2.0), close when RSI rises above 65.',
    },
    {
        label: 'Bollinger Breakout',
        text: 'Create a volatility breakout strategy: enter long when close breaks above Upper Bollinger Band(20, 2.0) with ATR(14) filter, close when price crosses below middle SMA(20).',
    },
    {
        label: 'MACD Trend',
        text: 'Build a MACD(12, 26, 9) trend-following strategy: go long when MACD line crosses above Signal line and price is above 50-period SMA; close on bearish MACD crossover.',
    },
];

interface StrategyComposerPanelProps {
    prompt: string;
    setPrompt: (value: string) => void;
    isGenerating: boolean;
    hasCode: boolean;
    providers: AIProviderInfo[];
    selectedProvider: string;
    setSelectedProvider: (value: string) => void;
    quota: FoundryQuotaSummary | null;
    savedStrategies: SavedFoundryStrategy[];
    currentStrategyName: string;
    onLoadStrategy: (name: string) => void;
    onDeleteStrategy: (name: string) => void;
    knowledgeFiles: KnowledgeContextFile[];
    selectedKnowledgeFiles: string[];
    onToggleKnowledgeFile: (filename: string) => void;
    onUploadKnowledgeFile: (file: File) => void;
    onDeleteKnowledgeFile: (filename: string) => void;
    isUploadingKnowledge: boolean;
    onGenerate: () => void;
}

export const StrategyComposerPanel: React.FC<StrategyComposerPanelProps> = ({
    prompt,
    setPrompt,
    isGenerating,
    hasCode,
    providers,
    selectedProvider,
    setSelectedProvider,
    quota,
    savedStrategies,
    currentStrategyName,
    onLoadStrategy,
    onDeleteStrategy,
    knowledgeFiles,
    selectedKnowledgeFiles,
    onToggleKnowledgeFile,
    onUploadKnowledgeFile,
    onDeleteKnowledgeFile,
    isUploadingKnowledge,
    onGenerate,
}) => {
    const aiUsed = quota?.usage?.ai_calls_today ?? 0;
    const aiLimit = quota?.limits?.max_ai_calls_per_day;
    const availableCount = providers.filter((p) => p.available).length;

    return (
        <div className="flex flex-col gap-4 h-full overflow-y-auto pr-0.5">
            {/* Strategy Composer Card */}
            <div className="bg-white dark:bg-[#0A0A0A] border border-brand-border-light dark:border-[#1A1A1A] rounded-2xl shadow-lg relative overflow-hidden flex flex-col p-5">
                <div className="absolute top-0 right-0 w-32 h-32 bg-brand-primary/10 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none" />

                <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-brand-primary/10 rounded-lg text-brand-primary">
                            <AIFoundryIcon className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
                                AI Strategy Composer
                            </h2>
                            <div className="flex items-center gap-2 mt-0.5">
                                <span
                                    className={`w-2 h-2 rounded-full ${
                                        isGenerating
                                            ? 'bg-amber-400 animate-pulse'
                                            : hasCode
                                              ? 'bg-emerald-500'
                                              : 'bg-gray-400'
                                    }`}
                                />
                                <p className="text-[11px] text-gray-500">
                                    {isGenerating
                                        ? 'Synthesizing & AST Validating...'
                                        : hasCode
                                          ? 'Strategy Ready'
                                          : 'Live Engine Ready'}
                                </p>
                            </div>
                        </div>
                    </div>

                    {quota && (
                        <span className="text-[10px] font-mono px-2 py-1 rounded-md bg-brand-primary/10 text-brand-primary border border-brand-primary/20">
                            {quota.is_unlimited || aiLimit === null
                                ? `${quota.display_name}: Unlimited AI`
                                : `AI Quota: ${aiUsed}/${aiLimit} today`}
                        </span>
                    )}
                </div>

                <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    Describe Strategy Rules
                </label>
                <textarea
                    rows={5}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    className="w-full bg-gray-50 dark:bg-[#000000]/50 border border-gray-200 dark:border-white/10 rounded-xl p-3.5 text-slate-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-brand-primary focus:border-transparent resize-y font-sans text-sm leading-relaxed shadow-inner"
                    placeholder="Example: Buy BTC/USDT when RSI(14) crosses below 30 while close is above EMA(200). Close when RSI exceeds 70."
                />

                <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {PROMPT_TEMPLATES.map((tpl) => (
                        <button
                            key={tpl.label}
                            type="button"
                            onClick={() => setPrompt(tpl.text)}
                            className="px-2.5 py-1 text-[10px] font-medium bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-brand-primary/10 hover:text-brand-primary hover:border-brand-primary/30 transition-all"
                        >
                            {tpl.label}
                        </button>
                    ))}
                </div>

                <div className="mt-4">
                    <Button
                        onClick={onGenerate}
                        disabled={isGenerating || availableCount === 0}
                        className="w-full py-3 text-sm font-bold uppercase tracking-wider shadow-lg shadow-brand-primary/20 flex items-center justify-center gap-2"
                    >
                        <Sparkles className="w-4 h-4" />
                        <span>{isGenerating ? 'Synthesizing Strategy...' : 'Generate Live Code'}</span>
                    </Button>
                    {providers.length > 0 && availableCount === 0 && (
                        <p className="text-[11px] text-amber-500 mt-2">
                            No AI provider API key is configured on the server yet.
                        </p>
                    )}
                </div>
            </div>

            {/* Live AI Provider & Saved Strategies */}
            <div className="bg-white dark:bg-[#0A0A0A] border border-brand-border-light dark:border-[#1A1A1A] rounded-2xl p-5 shadow-sm space-y-4">
                <div>
                    <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                        Live AI Inference Provider
                    </label>
                    <select
                        value={selectedProvider}
                        onChange={(e) => setSelectedProvider(e.target.value)}
                        className="w-full bg-gray-50 dark:bg-[#000000]/50 border border-gray-200 dark:border-white/10 rounded-lg p-2.5 text-xs text-slate-900 dark:text-white focus:ring-brand-primary focus:border-brand-primary"
                    >
                        <option value="auto">Auto (Best Healthy Server Provider)</option>
                        {providers.map((p) => (
                            <option key={p.id} value={p.id} disabled={!p.available}>
                                {p.label} {p.available ? '' : '(Not Configured)'}
                            </option>
                        ))}
                    </select>
                </div>

                {/* Saved User Strategies */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                            <FolderOpen className="w-3.5 h-3.5" />
                            My Saved Strategies ({savedStrategies.length})
                        </span>
                    </div>
                    {savedStrategies.length === 0 ? (
                        <p className="text-xs text-gray-400 italic py-2">
                            No saved strategies yet. Generate and save one to persist it here.
                        </p>
                    ) : (
                        <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                            {savedStrategies.map((s) => {
                                const isActive = s.name === currentStrategyName;
                                return (
                                    <div
                                        key={s.name}
                                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                                            isActive
                                                ? 'bg-brand-primary/10 border-brand-primary/40 text-brand-primary'
                                                : 'bg-gray-50 dark:bg-white/5 border-gray-200 dark:border-white/10 text-slate-700 dark:text-gray-300'
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => onLoadStrategy(s.name)}
                                            className="flex-1 text-left truncate font-mono hover:underline"
                                            title={s.prompt || s.name}
                                        >
                                            {s.name}.py
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onDeleteStrategy(s.name)}
                                            className="ml-2 text-gray-400 hover:text-rose-500 p-0.5"
                                            title="Delete strategy"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Real Reference Context Files */}
                <div className="p-3.5 bg-gray-50 dark:bg-[#000000]/30 rounded-xl border border-dashed border-gray-300 dark:border-gray-700">
                    <div className="flex justify-between items-center mb-1.5">
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                            Reference Context (CSV / Notes)
                        </h4>
                        <label
                            htmlFor="foundry-knowledge-upload"
                            className="cursor-pointer inline-flex items-center gap-1 bg-white dark:bg-[#0A0A0A] hover:bg-gray-50 dark:hover:bg-white/5 border border-gray-200 dark:border-gray-700 text-brand-primary text-[11px] font-bold py-1 px-2.5 rounded-lg transition-colors"
                        >
                            <Upload className="w-3 h-3" />
                            {isUploadingKnowledge ? 'Uploading...' : 'Upload'}
                            <input
                                id="foundry-knowledge-upload"
                                type="file"
                                className="sr-only"
                                accept=".csv,.txt,.md"
                                disabled={isUploadingKnowledge}
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) onUploadKnowledgeFile(file);
                                    e.target.value = '';
                                }}
                            />
                        </label>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2">
                        Attach real market CSV samples or trading notes to ground the AI prompt.
                    </p>

                    {knowledgeFiles.length > 0 && (
                        <div className="space-y-1.5 max-h-32 overflow-y-auto">
                            {knowledgeFiles.map((kf) => {
                                const checked = selectedKnowledgeFiles.includes(kf.filename);
                                return (
                                    <div
                                        key={kf.filename}
                                        className="flex items-center justify-between gap-2 bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-[11px]"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => onToggleKnowledgeFile(kf.filename)}
                                            className="flex items-center gap-1.5 flex-1 text-left truncate"
                                            title={kf.summary}
                                        >
                                            <CheckCircle2
                                                className={`w-3.5 h-3.5 flex-shrink-0 ${
                                                    checked ? 'text-emerald-500' : 'text-gray-400'
                                                }`}
                                            />
                                            <FileText className="w-3 h-3 text-gray-400 flex-shrink-0" />
                                            <span className="truncate font-mono text-slate-700 dark:text-gray-200">
                                                {kf.filename}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onDeleteKnowledgeFile(kf.filename)}
                                            className="text-gray-400 hover:text-rose-500"
                                            title="Remove context file"
                                        >
                                            <Trash2 className="w-3 h-3" />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
