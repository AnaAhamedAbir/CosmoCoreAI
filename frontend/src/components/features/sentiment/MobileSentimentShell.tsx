import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowUpRight,
    BarChart3,
    BrainCircuit,
    ChevronDown,
    Download,
    FileText,
    Globe,
    Loader2,
    Newspaper,
    Printer,
    Radar,
    RefreshCw,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    X,
    Zap,
} from 'lucide-react';
import AssetSearchControl from '@/components/common/AssetSearchControl';
import { DigitalClock } from '@/components/common/DigitalClock';
import { EntityAnalysisWidget } from '@/components/features/sentiment/EntityAnalysisWidget';
import { SentimentScoreCards } from '@/components/features/sentiment/SentimentScoreCards';
import {
    SentimentPriceChart,
    SentimentDivergenceChart,
} from '@/components/features/sentiment/SentimentCharts';
import { SentimentNewsFeed } from '@/components/features/sentiment/SentimentNewsFeed';
import { WhaleActivityWidget } from '@/components/features/sentiment/WhaleActivityWidget';
import { CommunityVoting } from '@/components/features/sentiment/CommunityVoting';
import { SentimentHeatmap } from '@/components/features/sentiment/SentimentHeatmap';
import { SentimentNarratives } from '@/components/features/sentiment/SentimentNarratives';
import { SentimentSignalAnalysis } from '@/components/features/sentiment/SentimentSignalAnalysis';
import OnChainLiquidityWidget from '@/components/features/sentiment/OnChainLiquidityWidget';
import ExchangeFlowWidget from '@/components/features/sentiment/ExchangeFlowWidget';
import FearGreedWidget from '@/components/features/sentiment/FearGreedWidget';
import { HighImpactWidget } from '@/components/features/sentiment/HighImpactWidget';
import { DarkPoolWidget } from '@/components/features/sentiment/DarkPoolWidget';
import SmartExecutionWidget from '@/components/features/trading/SmartExecutionWidget';
import { ArbitrageScannerWidget } from '@/components/features/sentiment/ArbitrageScannerWidget';
import { SentimentCommandCenter } from '@/components/features/sentiment/SentimentCommandCenter';
import { MacroEconomicWidget } from '@/components/features/sentiment/MacroEconomicWidget';
import SentimentGeoMap from '@/components/features/sentiment/SentimentGeoMap';
import { CatalystsAndTrendingWidget } from '@/components/features/sentiment/CatalystsAndTrendingWidget';
import { DevVsHypeWidget } from '@/components/features/sentiment/DevVsHypeWidget';
import { MetricsSkeleton } from '@/components/features/sentiment/skeletons/MetricsSkeleton';
import { ChartSkeleton } from '@/components/features/sentiment/skeletons/ChartSkeleton';
import { HeatmapSkeleton } from '@/components/features/sentiment/skeletons/HeatmapSkeleton';
import type { SentimentHeatmapItem, SentimentLabel, SentimentSource } from '@/types';

export type MobileSentimentTab = 'alpha' | 'news' | 'whales' | 'macro' | 'exec';

const QUICK_MAJOR_PAIRS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT'] as const;

export interface AlphaTelemetry {
    nlpScore: number;
    smartMoney: number;
    momentum: number;
    clampedAlpha: number;
    convictionPct: number;
    posCount: number;
    negCount: number;
    neuCount: number;
    highImpactCount: number;
    bullHeadlineRatio: number;
    isBullishDivergence: boolean;
    isBearishDivergence: boolean;
    regimeLabel: string;
    actionLabel: string;
    tone: 'emerald' | 'rose' | 'amber' | 'cyan';
}

export interface MobileSentimentShellProps {
    activePair: string;
    setActivePair: (pair: string) => void;
    activeExchange: string;
    setActiveExchange: (exchange: string) => void;
    baseSymbol: string;
    latestReferencePrice: number;
    syncData: () => void;
    isHeatmapLoading: boolean;
    isNerEnabled: boolean;
    setIsNerEnabled: (v: boolean) => void;
    nerData: any;
    isNerLoading: boolean;
    currentMetrics: any;
    scoreCardData: any;
    fearGreedIndex: number;
    fearGreedLabel: string;
    chartData: any[];
    timeframe: string;
    setTimeframe: (tf: string) => void;
    correlation: number;
    heatmapData: SentimentHeatmapItem[];
    pollStats: any;
    handleVote: (vote: 'bullish' | 'bearish') => void;
    influencers: any[];
    socialDominance: any[];
    sentimentSources: SentimentSource[];
    filteredSources: SentimentSource[];
    activeFilter: 'All' | SentimentLabel;
    setActiveFilter: (f: 'All' | SentimentLabel) => void;
    narratives: any[];
    wordCloud: any[];
    isNarrativeLoading: boolean;
    hasNarrativesLoaded: boolean;
    handleGenerateNarratives: () => void;
    sourceBreakdownData: { name: string; value: number }[];
    aiSummary: string;
    isSummaryLoading: boolean;
    selectedProvider: string;
    setSelectedProvider: (p: string) => void;
    handleGenerateSummary: () => void;
    aiModel: 'vader' | 'finbert';
    setAiModel: (m: 'vader' | 'finbert') => void;
    selectedTopic: string | null;
    activeSourceFilter: 'All' | string;
    setActiveSourceFilter: (s: 'All' | string) => void;
    availableSources: string[];
    handleTopicClick: (topic: string) => void;
    marketReport: {
        score_analysis: string;
        news_summary: string;
        correlation_insight: string;
        whale_insight: string;
        executive_summary: string;
    } | null;
    isReportLoading: boolean;
    generateMarketReport: (language: 'en' | 'bn') => void;
    alphaTelemetry: AlphaTelemetry;
    onExportCSV: (type: 'chart' | 'news') => void;
    onSelectScannerOpportunity: (symbol: string, exchange: string, action: string) => void;
    onNavigateWallHunter: () => void;
    onNavigateLiveMarket: () => void;
}

export const MobileSentimentShell: React.FC<MobileSentimentShellProps> = ({
    activePair,
    setActivePair,
    activeExchange,
    setActiveExchange,
    baseSymbol,
    latestReferencePrice,
    syncData,
    isHeatmapLoading,
    isNerEnabled,
    setIsNerEnabled,
    nerData,
    isNerLoading,
    currentMetrics,
    scoreCardData,
    fearGreedIndex,
    fearGreedLabel,
    chartData,
    timeframe,
    setTimeframe,
    correlation,
    heatmapData,
    pollStats,
    handleVote,
    influencers,
    socialDominance,
    sentimentSources,
    filteredSources,
    activeFilter,
    setActiveFilter,
    narratives,
    wordCloud,
    isNarrativeLoading,
    hasNarrativesLoaded,
    handleGenerateNarratives,
    sourceBreakdownData,
    aiSummary,
    isSummaryLoading,
    selectedProvider,
    setSelectedProvider,
    handleGenerateSummary,
    aiModel,
    setAiModel,
    selectedTopic,
    activeSourceFilter,
    setActiveSourceFilter,
    availableSources,
    handleTopicClick,
    marketReport,
    isReportLoading,
    generateMarketReport,
    alphaTelemetry,
    onExportCSV,
    onSelectScannerOpportunity,
    onNavigateWallHunter,
    onNavigateLiveMarket,
}) => {
    const [activeTab, setActiveTab] = useState<MobileSentimentTab>('alpha');
    const [isPairSheetOpen, setIsPairSheetOpen] = useState(false);
    const [isToolsSheetOpen, setIsToolsSheetOpen] = useState(false);
    const [isCommandCenterOpen, setIsCommandCenterOpen] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Smoothly reset scroll position when switching primary bottom tabs
    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
        }
    }, [activeTab]);

    const toneBadgeClass =
        alphaTelemetry.tone === 'emerald'
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
            : alphaTelemetry.tone === 'rose'
              ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
              : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-600 dark:text-cyan-300';

    const toneTextClass =
        alphaTelemetry.tone === 'emerald'
            ? 'text-emerald-600 dark:text-emerald-400'
            : alphaTelemetry.tone === 'rose'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-cyan-600 dark:text-cyan-400';

    const handleOpenBrief = () => {
        setIsCommandCenterOpen(true);
        if (!marketReport && !isReportLoading) {
            generateMarketReport('en');
        }
    };

    const handleSwitchToExec = () => {
        setActiveTab('exec');
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* ── SLIM 2-ROW STICKY PHONE COMMAND HEADER ── */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-b border-slate-200 dark:border-white/10">
                <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400" />

                {/* Row 1: Pair/Venue Switcher + NLP Model + AI Brief + Tools + Sync */}
                <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
                    <button
                        type="button"
                        onClick={() => setIsPairSheetOpen(true)}
                        className="flex items-center gap-1.5 min-w-0 max-w-[46%] px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 active:scale-[0.98] transition-transform"
                        aria-label="Select trading pair and exchange"
                    >
                        <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-cyan-500/20 to-indigo-500/25 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-300 shrink-0">
                            <BrainCircuit className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0 text-left leading-tight">
                            <div className="flex items-center gap-1">
                                <span className="text-[12px] font-black font-mono text-slate-900 dark:text-white truncate">
                                    {activePair}
                                </span>
                                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                            </div>
                            <span className="block text-[8.5px] font-mono font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 truncate">
                                {activeExchange || 'binance'} • NLP
                            </span>
                        </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                        {/* 1-Tap NLP Engine Toggle */}
                        <button
                            type="button"
                            onClick={() => setAiModel(aiModel === 'vader' ? 'finbert' : 'vader')}
                            className={`px-2 py-1.5 rounded-xl border text-[10px] font-mono font-black transition-colors active:scale-95 ${
                                aiModel === 'finbert'
                                    ? 'bg-purple-500/15 border-purple-500/40 text-purple-700 dark:text-purple-300'
                                    : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                            }`}
                            title="Switch NLP Engine (VADER / FinBERT)"
                        >
                            {aiModel === 'finbert' ? '🧠 FinBERT' : '⚡ VADER'}
                        </button>

                        {/* AI Executive Brief / Command Center */}
                        <button
                            type="button"
                            onClick={handleOpenBrief}
                            className={`relative px-2 py-1.5 rounded-xl border text-[10px] font-mono font-black flex items-center gap-1 transition-colors active:scale-95 ${
                                marketReport
                                    ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                                    : 'bg-slate-100 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                            }`}
                            aria-label="Open AI Executive Brief"
                        >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Brief</span>
                            {!marketReport && !isReportLoading && (
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            )}
                        </button>

                        {/* Tools Sheet (NER + Export + Clock) */}
                        <button
                            type="button"
                            onClick={() => setIsToolsSheetOpen(true)}
                            className={`relative p-1.5 rounded-xl border transition-colors active:scale-95 ${
                                isNerEnabled
                                    ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300'
                                    : 'bg-slate-100 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                            }`}
                            aria-label="Open Sentiment Tools & Export"
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            {isNerEnabled && (
                                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-indigo-500 ring-2 ring-white dark:ring-[#070b14]" />
                            )}
                        </button>

                        {/* Sync Intel */}
                        <button
                            type="button"
                            onClick={syncData}
                            disabled={isHeatmapLoading}
                            className="p-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-sm active:scale-95 disabled:opacity-50"
                            aria-label="Sync Sentiment Intelligence"
                        >
                            {isHeatmapLoading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                            )}
                        </button>
                    </div>
                </div>

                {/* Row 2: Swipeable Quick Pairs + Live Alpha Badge + Active Topic Chip */}
                <div className="px-2.5 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span
                        className={`shrink-0 px-2 py-0.5 rounded-lg border text-[9.5px] font-mono font-black uppercase ${toneBadgeClass}`}
                    >
                        {alphaTelemetry.convictionPct}% •{' '}
                        {alphaTelemetry.clampedAlpha >= 0 ? '+' : ''}
                        {alphaTelemetry.clampedAlpha}
                    </span>

                    <div className="h-3.5 w-px bg-slate-200 dark:bg-white/10 shrink-0" />

                    {QUICK_MAJOR_PAIRS.map((pair) => {
                        const isCurrent = activePair === pair;
                        return (
                            <button
                                key={pair}
                                type="button"
                                onClick={() => setActivePair(pair)}
                                className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-mono font-black transition-colors ${
                                    isCurrent
                                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                                        : 'bg-slate-100 dark:bg-[#0b101d] text-slate-600 dark:text-slate-400 border border-slate-200/80 dark:border-white/5'
                                }`}
                            >
                                {pair.split('/')[0]}
                            </button>
                        );
                    })}

                    {selectedTopic && (
                        <button
                            type="button"
                            onClick={() => handleTopicClick(selectedTopic)}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono font-black"
                        >
                            <span>#{selectedTopic}</span>
                            <X className="w-2.5 h-2.5" />
                        </button>
                    )}
                </div>
            </header>

            {/* ── SCROLLABLE TAB WORKSPACE BODY ── */}
            <main
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
            >
                {/* ════════════════════════════════════════════════════════════════
                    TAB 1: ALPHA (Overview, Conviction, Scanner, Charts & Signals)
                   ════════════════════════════════════════════════════════════════ */}
                {activeTab === 'alpha' && (
                    <div className="space-y-3">
                        {/* Hero Composite Alpha Conviction Card */}
                        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Composite Alpha Signal
                                </span>
                                <span
                                    className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono font-black uppercase border ${toneBadgeClass}`}
                                >
                                    {alphaTelemetry.convictionPct}% Conviction
                                </span>
                            </div>

                            <div>
                                <div className="text-[13px] font-black tracking-tight text-slate-900 dark:text-white leading-snug">
                                    {alphaTelemetry.regimeLabel}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono">
                                    <span className="text-slate-500 dark:text-slate-400">
                                        Desk Bias:
                                    </span>
                                    <span className={`font-black ${toneTextClass}`}>
                                        {alphaTelemetry.actionLabel}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
                                <button
                                    type="button"
                                    onClick={onNavigateWallHunter}
                                    className="py-2 px-2.5 rounded-xl bg-cyan-500/15 active:bg-cyan-500/25 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10.5px] font-mono font-black uppercase flex items-center justify-center gap-1"
                                >
                                    <Zap className="w-3 h-3" />
                                    <span>L2 WallHunter</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSwitchToExec}
                                    className="py-2 px-2.5 rounded-xl bg-slate-100 dark:bg-white/5 active:bg-slate-200 dark:active:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 text-[10.5px] font-mono font-black uppercase flex items-center justify-center gap-1"
                                >
                                    <span>Smart Exec</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                </button>
                            </div>
                        </div>

                        {/* Compact 2x2 Live Telemetry Strip */}
                        <div className="grid grid-cols-2 gap-2">
                            {/* KPI 1: Smart Money vs NLP */}
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-2.5 shadow-sm flex flex-col justify-between gap-1.5">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-[9px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                                        Smart vs {aiModel.toUpperCase()}
                                    </span>
                                    <span className="text-[8.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 truncate max-w-[72px]">
                                        {currentMetrics?.currentNetflow || 'Neutral'}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 font-mono">
                                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050811] border border-slate-200/70 dark:border-white/5">
                                        <span className="block text-[8px] text-slate-500 uppercase">
                                            Smart
                                        </span>
                                        <span
                                            className={`text-xs font-black ${
                                                alphaTelemetry.smartMoney > 0.1
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : alphaTelemetry.smartMoney < -0.1
                                                      ? 'text-rose-600 dark:text-rose-400'
                                                      : 'text-slate-800 dark:text-white'
                                            }`}
                                        >
                                            {alphaTelemetry.smartMoney > 0 ? '+' : ''}
                                            {alphaTelemetry.smartMoney.toFixed(2)}
                                        </span>
                                    </div>
                                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050811] border border-slate-200/70 dark:border-white/5">
                                        <span className="block text-[8px] text-slate-500 uppercase">
                                            NLP
                                        </span>
                                        <span
                                            className={`text-xs font-black ${
                                                alphaTelemetry.nlpScore > 0.1
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : alphaTelemetry.nlpScore < -0.1
                                                      ? 'text-rose-600 dark:text-rose-400'
                                                      : 'text-slate-800 dark:text-white'
                                            }`}
                                        >
                                            {alphaTelemetry.nlpScore > 0 ? '+' : ''}
                                            {alphaTelemetry.nlpScore.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400">
                                    <span>Mom {alphaTelemetry.momentum.toFixed(2)}</span>
                                    <span>Vol {currentMetrics?.currentVolume ?? 0}</span>
                                </div>
                            </div>

                            {/* KPI 2: Fear & Greed + Price Correlation */}
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-2.5 shadow-sm flex flex-col justify-between gap-1.5">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-[9px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400">
                                        Fear & Greed
                                    </span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-black uppercase truncate max-w-[78px] ${
                                            fearGreedIndex < 30
                                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                                : fearGreedIndex > 65
                                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                        }`}
                                    >
                                        {fearGreedLabel}
                                    </span>
                                </div>
                                <div>
                                    <div className="flex items-baseline justify-between font-mono">
                                        <span className="text-lg font-black text-slate-900 dark:text-white leading-none">
                                            {fearGreedIndex}
                                            <span className="text-[10px] font-normal text-slate-400">
                                                /100
                                            </span>
                                        </span>
                                        <span
                                            className={`text-[9.5px] font-black ${
                                                Math.abs(correlation) > 0.5
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : 'text-amber-600 dark:text-amber-400'
                                            }`}
                                        >
                                            r={correlation.toFixed(2)}
                                        </span>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden mt-1.5">
                                        <div
                                            className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500"
                                            style={{
                                                width: `${Math.min(100, Math.max(4, fearGreedIndex))}%`,
                                            }}
                                        />
                                    </div>
                                </div>
                                <div className="text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {fearGreedIndex < 25
                                        ? 'Contrarian Buy Zone'
                                        : fearGreedIndex > 75
                                          ? 'Contrarian Take-Profit'
                                          : 'Balanced Emotion'}
                                </div>
                            </div>

                            {/* KPI 3: Headline Bull/Bear Tape (Full-Width 2-Col Card) */}
                            <div className="col-span-2 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-2.5 shadow-sm space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Headline & Catalyst Tape ({sentimentSources.length} Signals •{' '}
                                        {availableSources.length} Sources)
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('news')}
                                        className="shrink-0 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[9px] font-mono font-black uppercase"
                                    >
                                        ⚡ {alphaTelemetry.highImpactCount} High
                                    </button>
                                </div>
                                <div className="flex items-center justify-between text-[10.5px] font-mono font-bold">
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                        {alphaTelemetry.posCount} Bull (
                                        {alphaTelemetry.bullHeadlineRatio}%)
                                    </span>
                                    <span className="text-slate-400">
                                        {alphaTelemetry.neuCount} Neu
                                    </span>
                                    <span className="text-rose-600 dark:text-rose-400">
                                        {alphaTelemetry.negCount} Bear (
                                        {100 - alphaTelemetry.bullHeadlineRatio}%)
                                    </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-rose-500/40 overflow-hidden flex">
                                    <div
                                        className="h-full bg-emerald-500"
                                        style={{
                                            width: `${Math.min(96, Math.max(4, alphaTelemetry.bullHeadlineRatio))}%`,
                                        }}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Conditional AI Entities (NER) Drawer */}
                        {isNerEnabled && (nerData || isNerLoading) && (
                            <EntityAnalysisWidget data={nerData} isLoading={isNerLoading} />
                        )}

                        {/* Divergence Alpha Scanner Hotlist */}
                        <div className="h-[310px]">
                            <ArbitrageScannerWidget
                                onSelectOpportunity={onSelectScannerOpportunity}
                            />
                        </div>

                        {/* Sentiment Score Cards (Smart Money Reactor) */}
                        {isHeatmapLoading && !currentMetrics ? (
                            <MetricsSkeleton />
                        ) : (
                            <SentimentScoreCards
                                data={scoreCardData}
                                onActionClick={handleSwitchToExec}
                            />
                        )}

                        {/* Dual-Axis Sentiment vs Price + Smart Money vs Retail Divergence Charts */}
                        {isHeatmapLoading && !chartData ? (
                            <ChartSkeleton />
                        ) : (
                            <>
                                <SentimentPriceChart
                                    historyData={chartData}
                                    timeframe={timeframe}
                                    setTimeframe={setTimeframe}
                                    activePair={activePair}
                                    correlation={correlation}
                                />
                                <SentimentDivergenceChart
                                    data={chartData}
                                    correlation={correlation}
                                />
                            </>
                        )}

                        {/* Fear & Greed Historical Widget */}
                        <FearGreedWidget />

                        {/* High-Impact Breaking Catalysts */}
                        <HighImpactWidget news={filteredSources} />
                    </div>
                )}

                {/* ════════════════════════════════════════════════════════════════
                    TAB 2: NEWS & NARRATIVES (Social Mindshare, Radar, NLP Tape)
                   ════════════════════════════════════════════════════════════════ */}
                {activeTab === 'news' && (
                    <div className="space-y-3">
                        {/* Cross-Asset Social Dominance Mindshare Strip */}
                        {Array.isArray(socialDominance) && socialDominance.length > 0 && (
                            <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3 shadow-sm">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-[10.5px] font-mono font-black uppercase tracking-wider text-slate-900 dark:text-white">
                                        📡 Social Mindshare Dominance
                                    </span>
                                    <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                        Tap to inspect
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                                    {socialDominance.map((item: any, idx: number) => {
                                        const sym = String(
                                            item.symbol || item.asset || item.name || ''
                                        ).toUpperCase();
                                        const share = Number(
                                            item.dominance ?? item.share ?? item.value ?? 0
                                        );
                                        if (!sym) return null;
                                        const pairStr = sym.includes('/') ? sym : `${sym}/USDT`;
                                        const isCurrent = activePair.toUpperCase() === pairStr;
                                        return (
                                            <button
                                                key={`${sym}-${idx}`}
                                                type="button"
                                                onClick={() => setActivePair(pairStr)}
                                                className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono font-bold flex items-center gap-1.5 transition-colors ${
                                                    isCurrent
                                                        ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300'
                                                        : 'bg-slate-50 dark:bg-[#050811] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                <span className="font-black">{sym}</span>
                                                {share > 0 && (
                                                    <span className="px-1 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 text-[9.5px]">
                                                        {share.toFixed(1)}%
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Trending Narrative Radar & Upcoming Coin Catalysts */}
                        <CatalystsAndTrendingWidget
                            symbol={activePair}
                            onSelectPair={setActivePair}
                        />

                        {/* Hype vs Reality Matrix */}
                        <DevVsHypeWidget symbol={activePair} />

                        {/* Narrative Mindshare Cloud + Top Emerging Narratives */}
                        <SentimentNarratives
                            narratives={narratives}
                            wordCloud={wordCloud}
                            isNarrativeLoading={isNarrativeLoading}
                            hasNarrativesLoaded={hasNarrativesLoaded}
                            onGenerateNarratives={handleGenerateNarratives}
                            onWordClick={handleTopicClick}
                            selectedWord={selectedTopic}
                        />

                        {/* Signal Source Breakdown + Multi-LLM Intelligence Synthesizer */}
                        <SentimentSignalAnalysis
                            sourceBreakdownData={sourceBreakdownData}
                            sentimentSources={sentimentSources}
                            aiSummary={aiSummary}
                            isSummaryLoading={isSummaryLoading}
                            selectedProvider={selectedProvider}
                            setSelectedProvider={setSelectedProvider}
                            onGenerateSummary={handleGenerateSummary}
                        />

                        {/* Verified Neural News Stream */}
                        <SentimentNewsFeed
                            news={filteredSources}
                            activeFilter={activeFilter}
                            setActiveFilter={setActiveFilter}
                            activeSourceFilter={activeSourceFilter}
                            onSourceSelect={setActiveSourceFilter}
                            availableSources={availableSources}
                        />
                    </div>
                )}

                {/* ════════════════════════════════════════════════════════════════
                    TAB 3: WHALES (Dark Pool, Whale Flow, On-Chain Liquidity & Flows)
                   ════════════════════════════════════════════════════════════════ */}
                {activeTab === 'whales' && (
                    <div className="space-y-3">
                        <DarkPoolWidget symbol={baseSymbol} />
                        <WhaleActivityWidget />
                        <OnChainLiquidityWidget symbol={activePair} />
                        <ExchangeFlowWidget />
                        {isNerEnabled && (nerData || isNerLoading) && (
                            <EntityAnalysisWidget data={nerData} isLoading={isNerLoading} />
                        )}
                    </div>
                )}

                {/* ════════════════════════════════════════════════════════════════
                    TAB 4: MACRO (Sentiment Heatmap, Macro Calendar, Geo Map, Poll)
                   ════════════════════════════════════════════════════════════════ */}
                {activeTab === 'macro' && (
                    <div className="space-y-3">
                        {isHeatmapLoading && heatmapData.length === 0 ? (
                            <HeatmapSkeleton />
                        ) : (
                            <SentimentHeatmap
                                heatmapData={heatmapData}
                                isHeatmapLoading={isHeatmapLoading}
                                onSync={syncData}
                            />
                        )}
                        <MacroEconomicWidget />
                        <SentimentGeoMap symbol={activePair} />
                        <CommunityVoting
                            votes={pollStats}
                            onVote={handleVote}
                            influencers={influencers}
                        />
                    </div>
                )}

                {/* ════════════════════════════════════════════════════════════════
                    TAB 5: EXEC (Smart Execution Desk & Pre-Trade Confluence Matrix)
                   ════════════════════════════════════════════════════════════════ */}
                {activeTab === 'exec' && (
                    <div className="space-y-3">
                        <SmartExecutionWidget
                            symbol={activePair}
                            referencePrice={latestReferencePrice}
                            defaultSide={alphaTelemetry.clampedAlpha < 0 ? 'sell' : 'buy'}
                        />

                        {/* Pre-Trade Institutional Confluence Checklist */}
                        <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm space-y-3">
                            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-white/10">
                                <div className="min-w-0">
                                    <h3 className="text-[13px] font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                                        <ShieldCheck className="w-4 h-4 text-cyan-500 shrink-0" />
                                        <span className="truncate">
                                            Confluence Checklist ({activePair})
                                        </span>
                                    </h3>
                                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                        Multi-factor institutional alignment check
                                    </p>
                                </div>
                                <span
                                    className={`shrink-0 px-2 py-0.5 rounded-lg text-[9px] font-mono font-black uppercase border ${toneBadgeClass}`}
                                >
                                    {alphaTelemetry.actionLabel}
                                </span>
                            </div>

                            <div className="space-y-2 font-mono text-[11px]">
                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                            1. Institutional Smart Money
                                        </span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {alphaTelemetry.smartMoney > 0.15
                                                ? 'Accumulating (Bullish)'
                                                : alphaTelemetry.smartMoney < -0.15
                                                  ? 'Distributing (Bearish)'
                                                  : 'Neutral Flow'}
                                        </span>
                                    </div>
                                    <span
                                        className={`text-xs font-black shrink-0 ${
                                            alphaTelemetry.smartMoney >= 0
                                                ? 'text-emerald-500'
                                                : 'text-rose-500'
                                        }`}
                                    >
                                        {alphaTelemetry.smartMoney > 0 ? '+' : ''}
                                        {alphaTelemetry.smartMoney.toFixed(2)}
                                    </span>
                                </div>

                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                            2. {aiModel.toUpperCase()} News NLP Bias
                                        </span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {alphaTelemetry.bullHeadlineRatio}% Bullish Headlines
                                        </span>
                                    </div>
                                    <span
                                        className={`text-xs font-black shrink-0 ${
                                            alphaTelemetry.nlpScore >= 0
                                                ? 'text-emerald-500'
                                                : 'text-rose-500'
                                        }`}
                                    >
                                        {alphaTelemetry.nlpScore > 0 ? '+' : ''}
                                        {alphaTelemetry.nlpScore.toFixed(2)}
                                    </span>
                                </div>

                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                            3. Fear & Greed Contrarian Check
                                        </span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {fearGreedLabel}
                                        </span>
                                    </div>
                                    <span className="text-xs font-black text-cyan-500 shrink-0">
                                        {fearGreedIndex} / 100
                                    </span>
                                </div>

                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                            4. Flash Catalyst Risk
                                        </span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {alphaTelemetry.highImpactCount > 0
                                                ? `${alphaTelemetry.highImpactCount} Critical Catalysts`
                                                : 'No High-Impact Shock'}
                                        </span>
                                    </div>
                                    <span className="text-xs font-black text-amber-500 shrink-0">
                                        r = {correlation.toFixed(2)}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={onNavigateWallHunter}
                                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-[11px] font-mono font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-[0.99]"
                                >
                                    <Zap className="w-3.5 h-3.5" />
                                    <span>Execute on L2 WallHunter Terminal</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={onNavigateLiveMarket}
                                    className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-white text-[11px] font-mono font-black uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-[0.99]"
                                >
                                    <span>Open Live Market Spot/TWAP Desk</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>

                        <HighImpactWidget news={filteredSources} />
                    </div>
                )}
            </main>

            {/* ── THUMB-ZONE 5-TAB BOTTOM NAVIGATION DOCK ── */}
            <nav
                aria-label="Sentiment AI sections"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-t border-slate-200 dark:border-white/10 px-1.5 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-5 gap-1">
                    {(
                        [
                            {
                                id: 'alpha' as const,
                                label: 'Alpha',
                                icon: BarChart3,
                                badge: null,
                                liveDot: false,
                            },
                            {
                                id: 'news' as const,
                                label: 'News',
                                icon: Newspaper,
                                badge:
                                    filteredSources.length > 0
                                        ? filteredSources.length > 99
                                            ? '99+'
                                            : String(filteredSources.length)
                                        : null,
                                liveDot: false,
                            },
                            {
                                id: 'whales' as const,
                                label: 'Whales',
                                icon: Radar,
                                badge: null,
                                liveDot: true,
                            },
                            {
                                id: 'macro' as const,
                                label: 'Macro',
                                icon: Globe,
                                badge:
                                    heatmapData.length > 0 ? String(heatmapData.length) : null,
                                liveDot: false,
                            },
                            {
                                id: 'exec' as const,
                                label: 'Exec',
                                icon: Zap,
                                badge: null,
                                liveDot: false,
                            },
                        ] as const
                    ).map((item) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setActiveTab(item.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/35 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 border border-transparent'
                                }`}
                            >
                                <div className="relative">
                                    <Icon className="w-4 h-4" />
                                    {item.liveDot && (
                                        <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    )}
                                    {item.badge && (
                                        <span
                                            className={`absolute -top-1.5 -right-3 px-1 min-w-[14px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                                                isActive
                                                    ? 'bg-cyan-500 text-slate-950'
                                                    : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[9px] font-mono font-black uppercase tracking-tight leading-none">
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>

            {/* ── CONTROLLED INTERACTIVE AI COMMAND CENTER MODAL (NO FLOATING BUBBLE ON PHONE) ── */}
            <SentimentCommandCenter
                report={marketReport}
                isLoading={isReportLoading}
                onGenerate={generateMarketReport}
                hideFloatingButton
                externalOpen={isCommandCenterOpen}
                onExternalOpenChange={setIsCommandCenterOpen}
            />

            {/* ── PORTALED FROSTED-GLASS SHEET 1: PAIR & VENUE SELECTOR ── */}
            {isPairSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
                        onClick={() => setIsPairSheetOpen(false)}
                    >
                        <div
                            className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Grab Handle + Header */}
                            <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                            Select Venue & Asset
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            Active: {activePair} on{' '}
                                            {(activeExchange || 'binance').toUpperCase()}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsPairSheetOpen(false)}
                                        className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                        aria-label="Close venue selector"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Body with generous height so SearchableSelect dropdown never clips */}
                            <div className="flex-1 min-h-[340px] overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Exchange & Searchable Pair
                                    </label>
                                    <AssetSearchControl
                                        activeExchange={activeExchange}
                                        setActiveExchange={setActiveExchange}
                                        activePair={activePair}
                                        setActivePair={(pair) => {
                                            setActivePair(pair);
                                            if (pair) setIsPairSheetOpen(false);
                                        }}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Quick Major Pairs
                                    </span>
                                    <div className="grid grid-cols-3 gap-2">
                                        {QUICK_MAJOR_PAIRS.map((pair) => {
                                            const active = activePair === pair;
                                            return (
                                                <button
                                                    key={pair}
                                                    type="button"
                                                    onClick={() => {
                                                        setActivePair(pair);
                                                        setIsPairSheetOpen(false);
                                                    }}
                                                    className={`py-2 px-2.5 rounded-xl border text-xs font-mono font-black transition-colors ${
                                                        active
                                                            ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                                            : 'bg-slate-50 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200'
                                                    }`}
                                                >
                                                    {pair}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {Array.isArray(socialDominance) && socialDominance.length > 0 && (
                                    <div className="space-y-2">
                                        <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Trending Mindshare Assets
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {socialDominance.slice(0, 10).map((item: any, idx: number) => {
                                                const sym = String(
                                                    item.symbol || item.asset || item.name || ''
                                                ).toUpperCase();
                                                if (!sym) return null;
                                                const pairStr = sym.includes('/')
                                                    ? sym
                                                    : `${sym}/USDT`;
                                                return (
                                                    <button
                                                        key={`${sym}-${idx}`}
                                                        type="button"
                                                        onClick={() => {
                                                            setActivePair(pairStr);
                                                            setIsPairSheetOpen(false);
                                                        }}
                                                        className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200"
                                                    >
                                                        {sym}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}

            {/* ── PORTALED FROSTED-GLASS SHEET 2: TOOLS, NER, AI BRIEF & EXPORTS ── */}
            {isToolsSheetOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
                        onClick={() => setIsToolsSheetOpen(false)}
                    >
                        <div
                            className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Grab Handle + Header */}
                            <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                            Intelligence Controls & Export
                                        </h3>
                                        <div className="flex items-center gap-2 mt-0.5">
                                            <span className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 font-bold">
                                                PRO QUANT DESK
                                            </span>
                                            <span className="text-slate-400">•</span>
                                            <DigitalClock className="text-[10px] font-mono text-slate-500 dark:text-slate-400" />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsToolsSheetOpen(false)}
                                        className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                                        aria-label="Close tools sheet"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4">
                                {/* NLP Engine Selector */}
                                <div className="space-y-1.5">
                                    <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        NLP Sentiment Engine
                                    </span>
                                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                                        <button
                                            type="button"
                                            onClick={() => setAiModel('vader')}
                                            className={`py-2 rounded-lg text-xs font-mono font-black transition-colors ${
                                                aiModel === 'vader'
                                                    ? 'bg-white dark:bg-cyan-500 text-slate-900 dark:text-slate-950 shadow-sm'
                                                    : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            ⚡ VADER (Fast)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAiModel('finbert')}
                                            className={`py-2 rounded-lg text-xs font-mono font-black transition-colors ${
                                                aiModel === 'finbert'
                                                    ? 'bg-white dark:bg-purple-500 text-slate-900 dark:text-white shadow-sm'
                                                    : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            🧠 FinBERT (Deep)
                                        </button>
                                    </div>
                                </div>

                                {/* Deep Entity NER Toggle */}
                                <div className="space-y-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsNerEnabled(!isNerEnabled)}
                                        className={`w-full p-3 rounded-2xl border flex items-center justify-between transition-colors ${
                                            isNerEnabled
                                                ? 'bg-indigo-500/15 border-indigo-500/45 text-indigo-700 dark:text-indigo-200'
                                                : 'bg-slate-50 dark:bg-[#0b101d] border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5 text-left">
                                            <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-500">
                                                <Sparkles className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <div className="text-xs font-black">
                                                    AI Entities Recognition (NER)
                                                </div>
                                                <div className="text-[10px] font-mono opacity-75">
                                                    Extract coins, institutions & macro catalysts
                                                </div>
                                            </div>
                                        </div>
                                        <span
                                            className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-black uppercase ${
                                                isNerEnabled
                                                    ? 'bg-indigo-500 text-white'
                                                    : 'bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            {isNerEnabled ? 'ON' : 'OFF'}
                                        </span>
                                    </button>

                                    {isNerEnabled && (nerData || isNerLoading) && (
                                        <EntityAnalysisWidget
                                            data={nerData}
                                            isLoading={isNerLoading}
                                        />
                                    )}
                                </div>

                                {/* AI Executive Market Brief Launcher */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsToolsSheetOpen(false);
                                        handleOpenBrief();
                                    }}
                                    className="w-full p-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white flex items-center justify-between shadow-md active:scale-[0.99]"
                                >
                                    <div className="flex items-center gap-2.5 text-left">
                                        <div className="p-2 rounded-xl bg-white/15">
                                            <BrainCircuit className="w-4 h-4" />
                                        </div>
                                        <div>
                                            <div className="text-xs font-black">
                                                AI Executive Market Brief (EN / BN)
                                            </div>
                                            <div className="text-[10px] font-mono text-white/80">
                                                Full interactive narrative & whale report
                                            </div>
                                        </div>
                                    </div>
                                    <ArrowUpRight className="w-4 h-4 shrink-0" />
                                </button>

                                {/* Telemetry Export Controls */}
                                <div className="space-y-2">
                                    <span className="block text-[10px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Export Sentiment Telemetry
                                    </span>
                                    <div className="grid grid-cols-1 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onExportCSV('chart');
                                                setIsToolsSheetOpen(false);
                                            }}
                                            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between active:scale-[0.99]"
                                        >
                                            <span className="flex items-center gap-2">
                                                <Download className="w-3.5 h-3.5 text-cyan-500" />
                                                Export Chart History CSV
                                            </span>
                                            <span className="text-[10px] text-slate-400">.CSV</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onExportCSV('news');
                                                setIsToolsSheetOpen(false);
                                            }}
                                            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between active:scale-[0.99]"
                                        >
                                            <span className="flex items-center gap-2">
                                                <Download className="w-3.5 h-3.5 text-emerald-500" />
                                                Export News Tape CSV
                                            </span>
                                            <span className="text-[10px] text-slate-400">.CSV</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsToolsSheetOpen(false);
                                                window.print();
                                            }}
                                            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between active:scale-[0.99]"
                                        >
                                            <span className="flex items-center gap-2">
                                                <Printer className="w-3.5 h-3.5 text-purple-500" />
                                                Print / Save Executive PDF
                                            </span>
                                            <span className="text-[10px] text-slate-400">.PDF</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default MobileSentimentShell;
