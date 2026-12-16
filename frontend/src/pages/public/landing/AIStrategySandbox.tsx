import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Sparkles } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { STRATEGY_PRESETS, StrategyPreset } from './landingData';
import { useScrollAnimation } from './useScrollAnimation';

const synthesizeStrategyFromPrompt = (rawPrompt: string): StrategyPreset => {
    const p = rawPrompt.toLowerCase();
    if (p.includes('wall') || p.includes('sweep') || p.includes('heatmap')) {
        return STRATEGY_PRESETS[0];
    }
    if (p.includes('liquidat') || p.includes('cascade') || p.includes('godmode') || p.includes('funding')) {
        return STRATEGY_PRESETS[1];
    }
    if (p.includes('sentiment') || p.includes('fear') || p.includes('divergence') || p.includes('nlp')) {
        return STRATEGY_PRESETS[2];
    }
    if (p.includes('ml') || p.includes('xgboost') || p.includes('shap') || p.includes('regime')) {
        return STRATEGY_PRESETS[3];
    }

    const pairMatch = rawPrompt.toUpperCase().match(/\b(BTC|ETH|SOL|BNB|XRP|DOGE|AVAX|ARB|ADA|SUI|EURUSD|XAUUSD)\b/);
    const pair = pairMatch
        ? pairMatch[1].length > 4
            ? pairMatch[1]
            : `${pairMatch[1]}/USDT`
        : 'BTC/USDT';
    const tfMatch = rawPrompt.match(/\b(1m|5m|15m|30m|1h|4h|1d)\b/i);
    const timeframe = tfMatch ? tfMatch[1].toLowerCase() : '1h';
    const rsiLowMatch = rawPrompt.match(/(?:below|under|<)\s*(\d{1,2})/i);
    const rsiHighMatch = rawPrompt.match(/(?:above|over|>)\s*(\d{1,2})/i);
    const rsiLow = rsiLowMatch ? rsiLowMatch[1] : '30';
    const rsiHigh = rsiHighMatch ? rsiHighMatch[1] : '70';

    return {
        id: 'custom',
        label: 'Synthesized Custom Rule',
        moduleTag: 'AI Strategy Builder',
        prompt: rawPrompt,
        metrics: { winRate: '60.8%', profitFactor: '1.97', maxDrawdown: '-7.5%' },
        code: `class CustomSynthesizedStrategy(CosmoStrategy):
    symbol = "${pair}"
    timeframe = "${timeframe}"
    use_smart_chase_sl = True

    def on_bar(self, bar):
        # Compiled from natural-language rule
        rsi = self.rsi(bar.close, period=14)
        ema_trend = self.ema(bar.close, period=50)

        if rsi < ${rsiLow} and bar.close >= ema_trend * 0.985 and not self.position:
            self.enter_long(size_pct=1.5, smart_chase=True)
            self.set_split_tp(tp1_rr=1.5, tp2_rr=2.5, move_sl_be_on_tp1=True)
        elif self.position and rsi > ${rsiHigh}:
            self.close_position()`,
    };
};

const PYTHON_KEYWORDS = new Set([
    'def',
    'return',
    'import',
    'from',
    'class',
    'if',
    'else',
    'elif',
    'for',
    'while',
    'in',
    'and',
    'or',
    'not',
    'is',
    'None',
    'True',
    'False',
]);

const PYTHON_TOKEN_RE = /(#.*$)|('(?:\\.|[^'])*'|"(?:\\.|[^"])*")|\b([A-Za-z_]\w*)\b|\b(\d+(?:_\d+)*(?:\.\d+)?)\b/gm;

export const renderHighlightedPython = (code: string): React.ReactNode[] => {
    const nodes: React.ReactNode[] = [];
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    PYTHON_TOKEN_RE.lastIndex = 0;

    while ((match = PYTHON_TOKEN_RE.exec(code)) !== null) {
        if (match.index > lastIdx) {
            nodes.push(code.slice(lastIdx, match.index));
        }
        const [full, comment, str, ident, num] = match;
        const key = `${match.index}-${full.length}`;
        if (comment) {
            nodes.push(
                <span key={key} className="token-comment">
                    {comment}
                </span>
            );
        } else if (str) {
            nodes.push(
                <span key={key} className="token-string">
                    {str}
                </span>
            );
        } else if (ident) {
            const nextChar = code[PYTHON_TOKEN_RE.lastIndex];
            if (PYTHON_KEYWORDS.has(ident)) {
                nodes.push(
                    <span key={key} className="token-keyword">
                        {ident}
                    </span>
                );
            } else if (nextChar === '(') {
                nodes.push(
                    <span key={key} className="token-function">
                        {ident}
                    </span>
                );
            } else {
                nodes.push(ident);
            }
        } else if (num) {
            nodes.push(
                <span key={key} className="token-number">
                    {num}
                </span>
            );
        } else {
            nodes.push(full);
        }
        lastIdx = PYTHON_TOKEN_RE.lastIndex;
    }

    if (lastIdx < code.length) {
        nodes.push(code.slice(lastIdx));
    }
    return nodes;
};

export const AIStrategySandbox: React.FC<{
    onSignUp: () => void;
    requestedPreset?: { id: string; nonce: number } | null;
}> = ({ onSignUp, requestedPreset }) => {
    const { showToast } = useToast();
    const ref = useScrollAnimation(0.02);
    const [prompt, setPrompt] = useState(STRATEGY_PRESETS[0].prompt);
    const [activeResult, setActiveResult] = useState<StrategyPreset>(STRATEGY_PRESETS[0]);
    const [isLoading, setIsLoading] = useState(false);
    const [copied, setCopied] = useState(false);
    const timersRef = useRef<number[]>([]);
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        if (!requestedPreset?.id) return;
        const found = STRATEGY_PRESETS.find((p) => p.id === requestedPreset.id);
        if (found) {
            setPrompt(found.prompt);
            setActiveResult(found);
            setIsLoading(false);
        }
    }, [requestedPreset]);

    useEffect(() => {
        return () => {
            timersRef.current.forEach((id) => window.clearTimeout(id));
            timersRef.current = [];
        };
    }, []);

    const scheduleTimer = (fn: () => void, ms: number) => {
        const id = window.setTimeout(() => {
            timersRef.current = timersRef.current.filter((t) => t !== id);
            fn();
        }, ms);
        timersRef.current.push(id);
    };

    const runSynthesis = (inputPrompt: string) => {
        if (!inputPrompt.trim()) {
            showToast('Please enter a strategy rule or select a preset.', 'error');
            return;
        }
        setIsLoading(true);
        scheduleTimer(() => {
            setActiveResult(synthesizeStrategyFromPrompt(inputPrompt));
            setIsLoading(false);
        }, 260);
    };

    const handlePresetClick = (preset: StrategyPreset) => {
        setPrompt(preset.prompt);
        setIsLoading(true);
        scheduleTimer(() => {
            setActiveResult(preset);
            setIsLoading(false);
        }, 180);
    };

    const handleCopy = () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            navigator.clipboard.writeText(activeResult.code).catch(() => {});
        }
        setCopied(true);
        showToast('Strategy Python blueprint copied.', 'success');
        scheduleTimer(() => setCopied(false), 1800);
    };

    return (
        <section
            id="ai-strategy-demo"
            ref={ref}
            className="py-20 md:py-24 relative fade-in-up border-t border-white/5 scroll-mt-20"
        >
            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                    {/* Left: Compiled Python Terminal */}
                    <div className="lg:col-span-6 order-2 lg:order-1">
                        <div
                            className={`rounded-2xl border border-white/15 bg-[#0B101B]/95 ${
                                thermalGuard ? 'shadow-lg' : 'backdrop-blur-xl shadow-[0_24px_70px_rgba(0,0,0,0.6)]'
                            } overflow-hidden`}
                        >
                            <div className="bg-[#0D1322] px-4 py-3 flex items-center gap-3 border-b border-white/10">
                                <div className="flex gap-1.5">
                                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                                </div>
                                <div className="flex items-center gap-2 ml-1 min-w-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse shrink-0" />
                                    <span className="text-xs text-slate-300 font-mono truncate">
                                        ai_foundry_blueprint.py
                                    </span>
                                    <span className="hidden sm:inline px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-cyan-300">
                                        {activeResult.moduleTag}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleCopy}
                                    className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] font-mono text-slate-300 hover:text-white hover:border-white/25 transition-colors shrink-0"
                                >
                                    {copied ? (
                                        <Check className="w-3 h-3 text-[#089981]" />
                                    ) : (
                                        <Copy className="w-3 h-3" />
                                    )}
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                            </div>

                            <div className="p-5 sm:p-6 min-h-[280px] max-h-[340px] overflow-y-auto font-mono text-xs sm:text-[13px] bg-[#070B14]">
                                {isLoading ? (
                                    <div className="flex flex-col items-center justify-center h-[230px] gap-3">
                                        <div className="w-9 h-9 rounded-full border-2 border-[#2962FF]/25 border-t-cyan-400 animate-spin" />
                                        <p className="text-cyan-300 text-xs font-mono">
                                            Synthesizing CosmoStrategy Blueprint...
                                        </p>
                                    </div>
                                ) : (
                                    <pre className="whitespace-pre-wrap leading-relaxed text-slate-200">
                                        <code>{renderHighlightedPython(activeResult.code)}</code>
                                    </pre>
                                )}
                            </div>

                            <div className="bg-[#0D1322] px-5 py-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-4 text-xs font-mono">
                                    <span className="text-slate-400">
                                        Sim Win:{' '}
                                        <strong className="text-[#089981]">{activeResult.metrics.winRate}</strong>
                                    </span>
                                    <span className="text-slate-400">
                                        PF:{' '}
                                        <strong className="text-cyan-300">{activeResult.metrics.profitFactor}</strong>
                                    </span>
                                    <span className="text-slate-400">
                                        DD:{' '}
                                        <strong className="text-[#F23645]">{activeResult.metrics.maxDrawdown}</strong>
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={onSignUp}
                                    className="text-xs font-bold text-[#5B8DEF] hover:text-white inline-flex items-center gap-1 transition-colors"
                                >
                                    Run in Backtester <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Right: Interactive Prompt Form */}
                    <div className="lg:col-span-6 order-1 lg:order-2">
                        <p className="text-xs font-mono font-bold uppercase tracking-[0.22em] text-cyan-400 mb-3 inline-flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" />
                            Interactive AI Strategy Builder
                        </p>
                        <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight leading-tight mb-4">
                            Describe Your Institutional Logic.{' '}
                            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                                Compile Clean Quant Code.
                            </span>
                        </h2>
                        <p className="text-sm sm:text-base text-slate-300/90 mb-6 leading-relaxed">
                            Test a WallHunter, Liquidation Map, Sentiment AI, or ML Studio preset — or type your own rule below to preview the compiled Python strategy before signing up.
                        </p>

                        {/* Preset Chips */}
                        <div className="flex flex-wrap gap-2 mb-4">
                            {STRATEGY_PRESETS.map((preset) => (
                                <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => handlePresetClick(preset)}
                                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                                        activeResult.id === preset.id
                                            ? 'bg-[#2962FF] border-[#2962FF] text-white'
                                            : 'bg-[#0B101B]/80 border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>

                        <div
                            className={`rounded-2xl border border-white/15 bg-[#0B101B]/85 ${
                                thermalGuard ? '' : 'backdrop-blur-md'
                            } focus-within:border-[#2962FF]/70 transition-all`}
                        >
                            <textarea
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                onKeyDown={(e) => {
                                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isLoading) {
                                        e.preventDefault();
                                        runSynthesis(prompt);
                                    }
                                }}
                                rows={3}
                                className="w-full bg-transparent border-none focus:ring-0 text-white placeholder-slate-500 resize-none p-4 sm:p-5 text-sm leading-relaxed outline-none"
                                placeholder="E.g., Long BTC on 15m when WallHunter detects bid sweep + Sentiment bullish divergence with Smart Chase SL..."
                            />
                            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4">
                                <span className="text-[11px] font-mono text-slate-400">
                                    Supports: WallHunter, Liquidation, Sentiment, ML SHAP, RSI, VWAP
                                </span>
                                <button
                                    type="button"
                                    onClick={() => runSynthesis(prompt)}
                                    disabled={isLoading}
                                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-white text-sm font-semibold transition-all disabled:opacity-50 shadow-[0_0_24px_rgba(41,98,255,0.35)]"
                                >
                                    <Sparkles className="w-4 h-4" />
                                    {isLoading ? 'Compiling...' : 'Generate Blueprint'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default AIStrategySandbox;
