import React, { useEffect, useRef, useState } from 'react';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
} from 'recharts';
import {
    ArrowUpRight,
    BarChart3,
    Bot,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    Circle,
    Cpu,
    FlaskConical,
    History,
    KeyRound,
    LayoutDashboard,
    Layers,
    OctagonAlert,
    PieChart as PieChartIcon,
    Play,
    Radar,
    RefreshCw,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Square,
    TrendingUp,
    Wallet,
    Zap,
} from 'lucide-react';
import type { DashboardSummary, BotSummary, BotEngineType } from '@/services/dashboard';
import type { PerformanceMetrics } from '@/services/analytics';
import { AppView } from '@/types';
import LiveMarketPulseBar from '@/components/features/dashboard/LiveMarketPulseBar';
import SaasQuotaAndActivityPanel from '@/components/features/dashboard/SaasQuotaAndActivityPanel';
import AccountRiskGuardPanel from '@/components/features/settings/AccountRiskGuardPanel';
import MarketStatusWidget from '@/components/features/market/MarketStatusWidget';
import EconomicCalendarWidget from '@/components/features/market/EconomicCalendarWidget';
import SystemHealthWidget from '@/components/features/system/SystemHealthWidget';
import WhaleMovementWidget from '@/pages/app/WhaleMovementWidget';

export type MobileDashboardTab = 'overview' | 'bots' | 'portfolio' | 'intel';

export interface MobileDashboardShellProps {
    displayName: string;
    wsStatus: 'connecting' | 'live' | 'reconnecting';
    equitySource: string;
    equitySourceBadge: { label: string; cls: string };
    pulseInfo: { label: string; dot: string; badge: string };
    planTier?: string;
    isSuperuser?: boolean;
    connectedKeysCount: number;
    isRefreshing: boolean;
    isSyncingExchanges: boolean;
    loadError: string | null;
    onRefresh: () => void;
    onSyncExchanges: () => void;
    goToView: (view: AppView, section?: string) => void;
    setGlobalSymbol: (sym: string) => void;
    activeMarket: string;
    dashboardData: DashboardSummary | null;
    analyticsData: PerformanceMetrics | null;
    totalPortfolioValue: number;
    profit24h: number;
    equityChange24h: number;
    totalBots: number;
    totalBotsConfigured: number;
    winRate: number;
    bots: BotSummary[];
    filteredBots: BotSummary[];
    botFilter: 'all' | 'active' | BotEngineType;
    setBotFilter: (f: 'all' | 'active' | BotEngineType) => void;
    togglingBotKey: string | null;
    onToggleBot: (e: React.MouseEvent, bot: BotSummary) => void;
    isStoppingAll: boolean;
    onStopAllBots: () => void;
    recentTrades: DashboardSummary['recent_trades'];
    activeMonitors: DashboardSummary['active_monitors'];
    recentBacktests: DashboardSummary['recent_backtests'];
    activityTab: 'trades' | 'monitors';
    setActivityTab: (t: 'trades' | 'monitors') => void;
    portfolioValueData: DashboardSummary['portfolio_value'];
    portfolioAllocationData: DashboardSummary['portfolio_allocation'];
    activeTimeframe: '1W' | '1M' | '1Y' | 'ALL';
    setActiveTimeframe: (tf: '1W' | '1M' | '1Y' | 'ALL') => void;
    curveDeltaPct: number | null;
    onboardingSteps: { id: string; done: boolean; label: string; sub: string; action: () => void }[];
    completedOnboarding: number;
    showOnboarding: boolean;
    axisColor: string;
    gridColor: string;
    tooltipStyle: React.CSSProperties;
    formatCurrencyValue: (val: number, showSign?: boolean) => string;
    engineMeta: Record<BotEngineType, { label: string; view: AppView; badgeClass: string }>;
}

const CHART_COLORS = ['#06B6D4', '#6366F1', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

const MobileDashboardShell: React.FC<MobileDashboardShellProps> = ({
    displayName,
    wsStatus,
    equitySource,
    equitySourceBadge,
    pulseInfo,
    planTier,
    isSuperuser,
    connectedKeysCount,
    isRefreshing,
    isSyncingExchanges,
    loadError,
    onRefresh,
    onSyncExchanges,
    goToView,
    setGlobalSymbol,
    activeMarket,
    dashboardData,
    analyticsData,
    totalPortfolioValue,
    profit24h,
    equityChange24h,
    totalBots,
    totalBotsConfigured,
    winRate,
    bots,
    filteredBots,
    botFilter,
    setBotFilter,
    togglingBotKey,
    onToggleBot,
    isStoppingAll,
    onStopAllBots,
    recentTrades,
    activeMonitors,
    recentBacktests,
    activityTab,
    setActivityTab,
    portfolioValueData,
    portfolioAllocationData,
    activeTimeframe,
    setActiveTimeframe,
    curveDeltaPct,
    onboardingSteps,
    completedOnboarding,
    showOnboarding,
    axisColor,
    gridColor,
    tooltipStyle,
    formatCurrencyValue,
    engineMeta,
}) => {
    const [activeTab, setActiveTab] = useState<MobileDashboardTab>('overview');
    const [isOnboardingExpanded, setIsOnboardingExpanded] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }, [activeTab]);

    const quickShortcuts = [
        { label: 'WallHunter', icon: Zap, color: 'text-amber-500 bg-amber-500/15 border-amber-500/30', view: AppView.ORDER_FLOW_HEATMAP },
        { label: 'Bot Lab', icon: Cpu, color: 'text-cyan-500 bg-cyan-500/15 border-cyan-500/30', view: AppView.BOT_LAB },
        { label: 'Market', icon: TrendingUp, color: 'text-emerald-500 bg-emerald-500/15 border-emerald-500/30', view: AppView.MARKET },
        { label: 'Portfolio', icon: PieChartIcon, color: 'text-pink-500 bg-pink-500/15 border-pink-500/30', view: AppView.PORTFOLIO },
        { label: 'Backtest', icon: FlaskConical, color: 'text-indigo-500 bg-indigo-500/15 border-indigo-500/30', view: AppView.BACKTESTER },
        { label: 'AI Foundry', icon: Sparkles, color: 'text-purple-500 bg-purple-500/15 border-purple-500/30', view: AppView.AI_FOUNDRY },
    ];

    const renderEquityCurveCard = (compactHeight = false) => (
        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                            Equity Curve
                        </h2>
                        {curveDeltaPct !== null && (
                            <span
                                className={`px-1.5 py-[1px] rounded text-[9.5px] font-mono font-bold border tabular-nums ${
                                    curveDeltaPct >= 0
                                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-rose-500/12 border-rose-500/30 text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {curveDeltaPct >= 0 ? '+' : ''}
                                {curveDeltaPct.toFixed(2)}%
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex bg-slate-100 dark:bg-[#050810] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] gap-0.5 shrink-0">
                    {(['1W', '1M', '1Y', 'ALL'] as const).map((t) => (
                        <button
                            key={t}
                            type="button"
                            onClick={() => setActiveTimeframe(t)}
                            className={`text-[10px] font-mono px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                                t === activeTimeframe
                                    ? 'bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                        >
                            {t}
                        </button>
                    ))}
                </div>
            </div>

            <div className={`${compactHeight ? 'h-[190px]' : 'h-[225px]'} w-full min-w-0 overflow-hidden`}>
                {portfolioValueData.length >= 2 ? (
                    <ResponsiveContainer debounce={0} width="100%" height="100%">
                        <AreaChart data={portfolioValueData} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                            <defs>
                                <linearGradient id="mobileEquityGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                                    <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                            <XAxis dataKey="name" stroke={axisColor} fontSize={10} tickLine={false} axisLine={false} />
                            <YAxis
                                stroke={axisColor}
                                tickFormatter={(value) => {
                                    const n = Number(value);
                                    return Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(0)}`;
                                }}
                                fontSize={10}
                                tickLine={false}
                                axisLine={false}
                                width={48}
                            />
                            <Tooltip
                                contentStyle={tooltipStyle}
                                formatter={(val: any) => [formatCurrencyValue(Number(val || 0)), 'Equity']}
                                cursor={{ stroke: '#06B6D4', strokeWidth: 1, strokeDasharray: '4 4' }}
                            />
                            <Area
                                type="monotone"
                                dataKey="value"
                                stroke="#06B6D4"
                                strokeWidth={2.2}
                                fillOpacity={1}
                                fill="url(#mobileEquityGrad)"
                                isAnimationActive={false}
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center rounded-xl bg-slate-50 dark:bg-[#050810] border border-dashed border-slate-200 dark:border-white/10 p-4">
                        <BarChart3 className="w-6 h-6 text-cyan-500/60 mb-1.5" />
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            Building Live Equity History
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-[260px]">
                            Connect an exchange API key or complete bot trades to stream verified NAV snapshots.
                        </p>
                        <div className="flex items-center gap-2 mt-2.5">
                            <button
                                type="button"
                                onClick={() => goToView(AppView.SETTINGS, 'api-keys')}
                                className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10.5px] font-mono font-bold cursor-pointer"
                            >
                                Connect API
                            </button>
                            <button
                                type="button"
                                onClick={() => goToView(AppView.BACKTESTER)}
                                className="px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-[10.5px] font-mono font-bold cursor-pointer"
                            >
                                Backtest
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );

    const renderBotCard = (bot: BotSummary) => {
        const isRunning = bot.status === 'active';
        const isProfit = bot.pnl >= 0;
        const progressWidth = Math.min(Math.max(Math.abs(bot.pnl_percent) * 4, 8), 100);
        const meta = engineMeta[bot.engine] || engineMeta.standard;
        const botKey = `${bot.engine}-${bot.id}`;
        const isToggling = togglingBotKey === botKey;

        return (
            <div
                key={botKey}
                onClick={() => goToView(meta.view)}
                className={`p-3 rounded-xl border transition-colors cursor-pointer active:scale-[0.99] ${
                    isRunning
                        ? 'bg-slate-50 dark:bg-[#050810] border-cyan-500/35'
                        : 'bg-slate-50/70 dark:bg-[#050810]/70 border-slate-200 dark:border-white/[0.08]'
                }`}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                            <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    isRunning ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                            />
                            <span className={`px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase border ${meta.badgeClass}`}>
                                {meta.label}
                            </span>
                            <span
                                className={`px-1.5 py-[1px] rounded text-[8.5px] font-mono font-bold uppercase border ${
                                    bot.is_paper_trading
                                        ? 'bg-slate-200/80 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-300/60 dark:border-white/10'
                                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                }`}
                            >
                                {bot.is_paper_trading ? 'PAPER' : 'LIVE'}
                            </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{bot.name}</p>
                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {bot.market} · {bot.strategy}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 font-mono">
                        <div className="text-right">
                            <p
                                className={`text-xs font-extrabold tabular-nums ${
                                    isProfit
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {formatCurrencyValue(bot.pnl, true)}
                            </p>
                            <p className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {bot.pnl_percent >= 0 ? '+' : ''}
                                {bot.pnl_percent}%
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => onToggleBot(e, bot)}
                            disabled={isToggling}
                            className={`h-8 px-2.5 rounded-lg text-[10px] font-bold uppercase border inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50 ${
                                isRunning
                                    ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                    : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            }`}
                        >
                            {isRunning ? <Square className="w-2.5 h-2.5 fill-current" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                            <span>{isToggling ? '...' : isRunning ? 'Stop' : 'Start'}</span>
                        </button>
                    </div>
                </div>
                <div className="w-full bg-slate-200 dark:bg-white/[0.08] h-1 rounded-full mt-2 overflow-hidden">
                    <div
                        className={`h-full rounded-full ${isProfit ? 'bg-emerald-500' : 'bg-rose-500'}`}
                        style={{ width: `${progressWidth}%` }}
                    />
                </div>
            </div>
        );
    };

    return (
        <div className="flex flex-col h-full min-h-0 bg-slate-100 dark:bg-[#05070B] text-slate-900 dark:text-white overflow-hidden">
            {/* Scrollable Workspace Content */}
            <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
            >
                {/* Inline Error Banner (if stale cache visible) */}
                {loadError && dashboardData && (
                    <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono text-amber-700 dark:text-amber-300">
                        <span className="truncate">{loadError}</span>
                        <button
                            type="button"
                            onClick={onRefresh}
                            className="px-2 py-1 rounded-lg bg-amber-500/20 font-bold uppercase cursor-pointer shrink-0"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* ── HERO INSTITUTIONAL EQUITY CARD (Always visible at top of Overview & Portfolio; slim strip on Bots/Intel) ── */}
                {activeTab === 'overview' || activeTab === 'portfolio' ? (
                    <section className="relative rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-cyan-500/25 p-3.5 shadow-sm dark:shadow-[0_12px_30px_rgba(0,0,0,0.5)] overflow-hidden">
                        <div className="h-[2px] w-full absolute top-0 left-0 bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400" />

                        {/* Status Row */}
                        <div className="flex items-center justify-between gap-1.5 mb-2.5">
                            <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto hide-scrollbar">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[9px] font-mono font-bold uppercase shrink-0">
                                    <span className={`w-1.5 h-1.5 rounded-full ${wsStatus === 'live' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                                    {wsStatus === 'live' ? 'Live' : 'Sync'}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded-md border text-[9px] font-mono font-bold uppercase shrink-0 ${equitySourceBadge.cls}`}>
                                    {equitySourceBadge.label}
                                </span>
                                {planTier && (
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.SETTINGS, 'billing')}
                                        className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[9px] font-mono font-bold uppercase shrink-0 cursor-pointer"
                                    >
                                        {isSuperuser ? 'OWNER' : planTier}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.SETTINGS, 'api-keys')}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 text-[9px] font-mono font-bold shrink-0 cursor-pointer"
                                >
                                    <KeyRound className="w-2.5 h-2.5 text-cyan-500" />
                                    <span>{connectedKeysCount} API</span>
                                </button>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                                {connectedKeysCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={onSyncExchanges}
                                        disabled={isSyncingExchanges}
                                        className="h-7 px-2 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50"
                                        title="Sync Live Exchanges"
                                    >
                                        <RefreshCw className={`w-3 h-3 ${isSyncingExchanges ? 'animate-spin' : ''}`} />
                                        <span>Sync</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={onRefresh}
                                    disabled={isRefreshing}
                                    aria-label="Refresh dashboard"
                                    className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer active:scale-95 disabled:opacity-50"
                                >
                                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
                                </button>
                            </div>
                        </div>

                        {/* Main Balance + 24h PnL */}
                        <div className="flex items-end justify-between gap-2">
                            <div className="min-w-0">
                                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                                    Total Equity · {displayName}
                                </p>
                                <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
                                    <h1 className="text-[26px] leading-none font-mono font-black tracking-tight text-slate-900 dark:text-white tabular-nums">
                                        {formatCurrencyValue(totalPortfolioValue)}
                                    </h1>
                                    <span
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-extrabold border tabular-nums ${
                                            equityChange24h >= 0
                                                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-rose-500/12 border-rose-500/30 text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {equityChange24h >= 0 ? '▲' : '▼'} {Math.abs(equityChange24h).toFixed(2)}%
                                    </span>
                                </div>
                            </div>

                            <div className="text-right shrink-0 font-mono">
                                <p className="text-[9.5px] uppercase text-slate-500 dark:text-slate-400 font-semibold">
                                    24h Net PnL
                                </p>
                                <p
                                    className={`text-sm font-black tabular-nums ${
                                        profit24h >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                >
                                    {formatCurrencyValue(profit24h, true)}
                                </p>
                                {dashboardData?.unrealized_bot_pnl ? (
                                    <p className="text-[9px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        Bots {formatCurrencyValue(dashboardData.unrealized_bot_pnl, true)}
                                    </p>
                                ) : (
                                    <p className="inline-flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400">
                                        <span className={`w-1.5 h-1.5 rounded-full ${pulseInfo.dot}`} />
                                        <span>{pulseInfo.label}</span>
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* 3-KPI Micro Telemetry Strip */}
                        <div className="grid grid-cols-3 gap-1.5 mt-3 pt-2.5 border-t border-slate-100 dark:border-white/[0.07] font-mono">
                            <button
                                type="button"
                                onClick={() => setActiveTab('bots')}
                                className="p-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/80 dark:border-white/[0.06] text-left active:scale-95 cursor-pointer"
                            >
                                <span className="text-[9px] uppercase text-slate-500 dark:text-slate-400 block">Bots</span>
                                <span className="text-xs font-black text-slate-900 dark:text-white tabular-nums">
                                    {totalBots}
                                    <span className="text-[10px] font-normal text-slate-400">/{totalBotsConfigured}</span>
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab('portfolio')}
                                className="p-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/80 dark:border-white/[0.06] text-left active:scale-95 cursor-pointer"
                            >
                                <span className="text-[9px] uppercase text-slate-500 dark:text-slate-400 block">Win Rate</span>
                                <span className="text-xs font-black text-purple-600 dark:text-purple-300 tabular-nums">
                                    {winRate.toFixed(1)}%
                                    {analyticsData && analyticsData.total_trades > 0 && (
                                        <span className="text-[8.5px] font-normal text-slate-400 ml-1">
                                            PF {(dashboardData?.profit_factor || 0).toFixed(1)}
                                        </span>
                                    )}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setActivityTab('monitors');
                                    setActiveTab('bots');
                                }}
                                className="p-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/80 dark:border-white/[0.06] text-left active:scale-95 cursor-pointer"
                            >
                                <span className="text-[9px] uppercase text-slate-500 dark:text-slate-400 block">Guards</span>
                                <span className="text-xs font-black text-cyan-600 dark:text-cyan-300 tabular-nums">
                                    {dashboardData?.active_monitors_count ?? activeMonitors.length}
                                    <span className="text-[9px] font-normal text-slate-400 ml-1">active</span>
                                </span>
                            </button>
                        </div>

                        {/* Primary Execution CTA Row */}
                        <div className="grid grid-cols-2 gap-2 mt-2.5">
                            <button
                                type="button"
                                onClick={() => goToView(AppView.ORDER_FLOW_HEATMAP)}
                                className="h-9 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                            >
                                <Zap className="w-3.5 h-3.5 fill-current" />
                                <span>WallHunter L2</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => goToView(AppView.MARKET)}
                                className="h-9 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
                            >
                                <TrendingUp className="w-3.5 h-3.5" />
                                <span>Live Market</span>
                            </button>
                        </div>
                    </section>
                ) : (
                    /* Compact Sticky Context Bar on Bots & Intel Tabs */
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] font-mono">
                        <div className="flex items-center gap-2 min-w-0">
                            <Wallet className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                            <span className="text-xs font-black text-slate-900 dark:text-white tabular-nums truncate">
                                {formatCurrencyValue(totalPortfolioValue)}
                            </span>
                            <span
                                className={`text-[10px] font-bold tabular-nums ${
                                    profit24h >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                }`}
                            >
                                {formatCurrencyValue(profit24h, true)}
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={isRefreshing}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 cursor-pointer"
                            aria-label="Refresh"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
                        </button>
                    </div>
                )}

                {/* ── TAB 1: OVERVIEW (HOME DESK) ── */}
                {activeTab === 'overview' && (
                    <div className="space-y-3">
                        {/* Collapsible Onboarding Readiness Pill */}
                        {showOnboarding && (
                            <div className="rounded-2xl bg-gradient-to-r from-cyan-500/10 via-indigo-500/10 to-emerald-500/10 border border-cyan-500/30 overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setIsOnboardingExpanded((v) => !v)}
                                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                            Desk Setup ({completedOnboarding}/{onboardingSteps.length} Complete)
                                        </p>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                            Tap to finish live exchange &amp; bot setup
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[9.5px] font-mono font-black">
                                            {Math.round((completedOnboarding / onboardingSteps.length) * 100)}%
                                        </span>
                                        <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isOnboardingExpanded ? 'rotate-180' : ''}`} />
                                    </div>
                                </button>
                                {isOnboardingExpanded && (
                                    <div className="px-3 pb-3 space-y-1.5">
                                        {onboardingSteps.map((step) => (
                                            <button
                                                key={step.id}
                                                type="button"
                                                onClick={step.action}
                                                className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl border text-left cursor-pointer ${
                                                    step.done
                                                        ? 'bg-emerald-500/10 border-emerald-500/30'
                                                        : 'bg-white/90 dark:bg-[#080C15] border-slate-200 dark:border-white/10'
                                                }`}
                                            >
                                                {step.done ? (
                                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                                ) : (
                                                    <Circle className="w-4 h-4 text-cyan-500 shrink-0" />
                                                )}
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{step.label}</p>
                                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{step.sub}</p>
                                                </div>
                                                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Swipeable Quick Launch App Shortcuts */}
                        <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar py-0.5">
                            {quickShortcuts.map((item) => {
                                const Icon = item.icon;
                                return (
                                    <button
                                        key={item.label}
                                        type="button"
                                        onClick={() => goToView(item.view)}
                                        className="shrink-0 w-[72px] py-2 px-1 rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.08] flex flex-col items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                                    >
                                        <span className={`w-8 h-8 rounded-xl border flex items-center justify-center ${item.color}`}>
                                            <Icon className="w-4 h-4" />
                                        </span>
                                        <span className="text-[9.5px] font-mono font-bold text-slate-700 dark:text-slate-200 truncate max-w-full">
                                            {item.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Daily Max Loss Risk Guard Banner */}
                        <AccountRiskGuardPanel
                            mode="banner"
                            onOpenSettings={() => goToView(AppView.SETTINGS, 'risk-guard')}
                        />

                        {/* Equity Curve */}
                        {renderEquityCurveCard(true)}

                        {/* Active Bot Snapshot (Top 3 + Quick Jump to Bots Tab) */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Cpu className="w-4 h-4 text-cyan-500" />
                                    <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        Bot Fleet ({totalBots}/{totalBotsConfigured})
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('bots')}
                                    className="text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                    <span>All Bots</span>
                                    <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                            {bots.length > 0 ? (
                                <div className="space-y-2">
                                    {bots.slice(0, 3).map((b) => renderBotCard(b))}
                                </div>
                            ) : (
                                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#050810] border border-dashed border-slate-200 dark:border-white/10 text-center space-y-2">
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">No Bots Deployed Yet</p>
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.ORDER_FLOW_HEATMAP)}
                                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10.5px] font-mono font-bold cursor-pointer"
                                    >
                                        ⚡ Launch WallHunter Bot
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Workspace Quotas & Live Alerts */}
                        <SaasQuotaAndActivityPanel quota={dashboardData?.quota} />
                    </div>
                )}

                {/* ── TAB 2: BOTS, EXECUTIONS, GUARDS & BACKTESTS ── */}
                {activeTab === 'bots' && (
                    <div className="space-y-3">
                        {/* Unified Bot Fleet */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        Unified Bot Fleet
                                    </h2>
                                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                        {totalBots} running · {totalBotsConfigured} total
                                    </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {totalBots > 0 && (
                                        <button
                                            type="button"
                                            onClick={onStopAllBots}
                                            disabled={isStoppingAll}
                                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                        >
                                            <OctagonAlert className="w-3 h-3" />
                                            <span>{isStoppingAll ? '...' : 'Stop All'}</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.BOT_LAB)}
                                        className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold cursor-pointer"
                                    >
                                        Bot Lab
                                    </button>
                                </div>
                            </div>

                            {/* Engine Filter Pills */}
                            {bots.length > 0 && (
                                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar pb-0.5">
                                    {(
                                        [
                                            { id: 'all', label: `All (${totalBotsConfigured})` },
                                            { id: 'active', label: `Running (${totalBots})` },
                                            { id: 'wall_hunter', label: 'WallHunter' },
                                            { id: 'standard', label: 'Standard' },
                                            { id: 'grid', label: 'Grid' },
                                            { id: 'lead_lag', label: 'Lead-Lag' },
                                            { id: 'arbitrage', label: 'Arbitrage' },
                                        ] as const
                                    ).map((tab) => (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => setBotFilter(tab.id)}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap border cursor-pointer ${
                                                botFilter === tab.id
                                                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-500 dark:text-slate-950 dark:border-cyan-400'
                                                    : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {tab.label}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {filteredBots.length > 0 ? (
                                <div className="space-y-2">{filteredBots.slice(0, 12).map((b) => renderBotCard(b))}</div>
                            ) : (
                                <div className="p-5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-dashed border-slate-200 dark:border-white/10 text-center space-y-2">
                                    <Layers className="w-6 h-6 text-cyan-500/60 mx-auto" />
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                        {bots.length > 0 ? 'No Bots Match This Filter' : 'No Bots Deployed Yet'}
                                    </p>
                                    <div className="flex items-center justify-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => goToView(AppView.ORDER_FLOW_HEATMAP)}
                                            className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10.5px] font-mono font-bold cursor-pointer"
                                        >
                                            ⚡ WallHunter
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => goToView(AppView.BOT_LAB)}
                                            className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10.5px] font-mono font-bold cursor-pointer"
                                        >
                                            Bot Lab
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Executions & Active Trade Guards */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    {activityTab === 'trades' ? (
                                        <History className="w-4 h-4 text-emerald-500" />
                                    ) : (
                                        <ShieldCheck className="w-4 h-4 text-cyan-500" />
                                    )}
                                    <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        {activityTab === 'trades' ? 'Recent Trades' : 'Active Guards'}
                                    </h2>
                                </div>
                                <div className="flex bg-slate-100 dark:bg-[#050810] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] gap-0.5">
                                    <button
                                        type="button"
                                        onClick={() => setActivityTab('trades')}
                                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold cursor-pointer ${
                                            activityTab === 'trades'
                                                ? 'bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950'
                                                : 'text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        Trades ({recentTrades.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActivityTab('monitors')}
                                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold cursor-pointer ${
                                            activityTab === 'monitors'
                                                ? 'bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950'
                                                : 'text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        Guards ({dashboardData?.active_monitors_count ?? activeMonitors.length})
                                    </button>
                                </div>
                            </div>

                            {activityTab === 'trades' ? (
                                recentTrades.length > 0 ? (
                                    <div className="space-y-1.5">
                                        {recentTrades.slice(0, 6).map((t) => {
                                            const isBuy = t.side === 'BUY' || t.side === 'LONG';
                                            const isProfit = t.pnl >= 0;
                                            return (
                                                <div
                                                    key={`${t.source}-${t.id}`}
                                                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/70 dark:border-white/[0.07] font-mono"
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[9px] font-black border shrink-0 ${
                                                                isBuy
                                                                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                                                    : 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
                                                            }`}
                                                        >
                                                            {t.side}
                                                        </span>
                                                        <div className="min-w-0">
                                                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                {t.symbol}{' '}
                                                                <span className="text-[9.5px] font-normal text-slate-400">({t.status})</span>
                                                            </p>
                                                            <p className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                                                                ${t.entry_price.toLocaleString()}
                                                                {t.exit_price ? ` → $${t.exit_price.toLocaleString()}` : ''} ·{' '}
                                                                {new Date(t.timestamp).toLocaleString([], {
                                                                    month: 'short',
                                                                    day: 'numeric',
                                                                    hour: '2-digit',
                                                                    minute: '2-digit',
                                                                })}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <p className={`text-xs font-black tabular-nums ${isProfit ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                            {formatCurrencyValue(t.pnl, true)}
                                                        </p>
                                                        {t.pnl_percent !== 0 && (
                                                            <p className="text-[9.5px] text-slate-400 tabular-nums">
                                                                {t.pnl_percent >= 0 ? '+' : ''}
                                                                {t.pnl_percent.toFixed(2)}%
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-center py-4">
                                        No bot executions recorded yet.
                                    </p>
                                )
                            ) : activeMonitors.length > 0 ? (
                                <div className="space-y-1.5">
                                    {activeMonitors.map((m) => (
                                        <div
                                            key={m.monitor_id}
                                            onClick={() => {
                                                if (m.symbol) setGlobalSymbol(m.symbol);
                                                goToView(AppView.MARKET);
                                            }}
                                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-cyan-500/25 cursor-pointer font-mono"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-bold text-slate-900 dark:text-white">{m.symbol}</span>
                                                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 text-[8.5px] font-bold uppercase">
                                                        {m.kind.replace(/_/g, ' ')}
                                                    </span>
                                                    {m.breakeven_activated && (
                                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[8.5px] font-bold uppercase">
                                                            BE Armed
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                    Entry ${m.entry_price.toLocaleString()}
                                                    {m.trigger_price ? ` · SL $${m.trigger_price.toLocaleString()}` : ''}
                                                    {m.tp_price ? ` · TP $${m.tp_price.toLocaleString()}` : ''}
                                                </p>
                                            </div>
                                            <ArrowUpRight className="w-4 h-4 text-cyan-500 shrink-0" />
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-4 space-y-2">
                                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                        No active Smart Chase / Trailing SL / OTOCO monitors.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.MARKET)}
                                        className="px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 text-[10.5px] font-mono font-bold cursor-pointer"
                                    >
                                        Open Market Terminal
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Recent Backtests */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between">
                                <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                    Recent Backtests
                                </h2>
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.BACKTESTER)}
                                    className="text-[10.5px] font-mono font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                    <span>Backtester</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                            {recentBacktests.length > 0 ? (
                                <div className="space-y-1.5">
                                    {recentBacktests.slice(0, 4).map((r) => (
                                        <div
                                            key={r.id}
                                            onClick={() => goToView(AppView.BACKTESTER)}
                                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/70 dark:border-white/[0.07] cursor-pointer"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{r.strategy}</p>
                                                <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                    {r.market} · {r.timeframe} · WR {r.win_rate}% · Sharpe {r.sharpe_ratio}
                                                </p>
                                            </div>
                                            <span
                                                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono font-black shrink-0 tabular-nums border ${
                                                    r.profit_percent >= 0
                                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                                                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
                                                }`}
                                            >
                                                {r.profit_percent > 0 ? '+' : ''}
                                                {r.profit_percent}%
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-center py-3">
                                    No backtests executed yet.
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {/* ── TAB 3: PORTFOLIO, ALLOCATION & RISK TELEMETRY ── */}
                {activeTab === 'portfolio' && (
                    <div className="space-y-3">
                        {renderEquityCurveCard(false)}

                        {/* Capital Allocation Donut */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm">
                            <div className="flex items-center justify-between mb-2">
                                <div>
                                    <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        Capital Allocation
                                    </h2>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                        {equitySource === 'live_exchange'
                                            ? 'Live exchange holdings'
                                            : equitySource === 'synced_balance'
                                                ? 'Synced exchange holdings'
                                                : 'Active bot capital split'}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.PORTFOLIO)}
                                    className="text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                    <span>Full Portfolio</span>
                                    <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {portfolioAllocationData.length > 0 ? (() => {
                                const totalAlloc = portfolioAllocationData.reduce((acc, item) => acc + Number(item.value || 0), 0);
                                const displayTotal =
                                    equitySource === 'live_exchange' || equitySource === 'synced_balance'
                                        ? Math.max(totalPortfolioValue, totalAlloc)
                                        : totalAlloc || totalPortfolioValue;
                                const pctDenom = displayTotal > 0 ? displayTotal : totalAlloc;

                                return (
                                    <>
                                        <div className="h-[175px] w-full relative">
                                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                                                <span className="text-[9.5px] font-mono uppercase text-slate-500 font-bold">Total</span>
                                                <span className="text-sm font-mono font-black text-slate-900 dark:text-white tabular-nums">
                                                    {formatCurrencyValue(displayTotal)}
                                                </span>
                                            </div>
                                            <ResponsiveContainer debounce={0} width="100%" height="100%">
                                                <PieChart>
                                                    <Pie
                                                        data={portfolioAllocationData as any}
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={50}
                                                        outerRadius={70}
                                                        dataKey="value"
                                                        isAnimationActive={false}
                                                        paddingAngle={3}
                                                        cornerRadius={4}
                                                    >
                                                        {portfolioAllocationData.map((_, idx) => (
                                                            <Cell key={`mcell-${idx}`} fill={CHART_COLORS[idx % CHART_COLORS.length]} stroke="none" />
                                                        ))}
                                                    </Pie>
                                                </PieChart>
                                            </ResponsiveContainer>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-white/[0.07]">
                                            {portfolioAllocationData.slice(0, 6).map((item, idx) => {
                                                const pct = pctDenom > 0 ? ((Number(item.value || 0) / pctDenom) * 100).toFixed(0) : '0';
                                                return (
                                                    <div
                                                        key={`${item.name}-${idx}`}
                                                        className="flex items-center justify-between text-[10.5px] font-mono px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-[#050810]"
                                                    >
                                                        <span className="flex items-center gap-1.5 truncate font-bold text-slate-700 dark:text-slate-200">
                                                            <span
                                                                className="w-2 h-2 rounded-full shrink-0"
                                                                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                                                            />
                                                            <span className="truncate">{item.name}</span>
                                                        </span>
                                                        <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0 ml-1">{pct}%</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                );
                            })() : (
                                <div className="py-6 text-center rounded-xl bg-slate-50 dark:bg-[#050810] border border-dashed border-slate-200 dark:border-white/10">
                                    <PieChartIcon className="w-6 h-6 text-indigo-500/60 mx-auto mb-1" />
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">No Live Holdings Yet</p>
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.PORTFOLIO)}
                                        className="mt-2 px-3 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-mono font-bold cursor-pointer"
                                    >
                                        Open Portfolio
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Risk & Quant Telemetry */}
                        <div className="rounded-2xl bg-white dark:bg-[#080C15] border border-slate-200 dark:border-white/[0.09] p-3.5 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                    <ShieldAlert className="w-4 h-4 text-rose-500" />
                                    <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                        Risk &amp; Quant Telemetry
                                    </h2>
                                </div>
                                <span className="text-[9.5px] font-mono text-slate-400">Closed Trades</span>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 font-mono">
                                {[
                                    { label: 'Sharpe', val: analyticsData?.sharpe_ratio?.toFixed(2) || '0.00', cls: 'text-cyan-600 dark:text-cyan-300' },
                                    { label: 'Profit F.', val: (dashboardData?.profit_factor || 0).toFixed(2), cls: 'text-indigo-600 dark:text-indigo-300' },
                                    { label: 'Trades', val: String(analyticsData?.total_trades ?? 0), cls: 'text-slate-900 dark:text-white' },
                                    {
                                        label: 'Realized',
                                        val: formatCurrencyValue(analyticsData?.total_pnl || 0, true),
                                        cls: (analyticsData?.total_pnl || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
                                    },
                                    { label: 'Avg Win', val: formatCurrencyValue(dashboardData?.avg_win || 0, true), cls: 'text-emerald-600 dark:text-emerald-400' },
                                    {
                                        label: 'Avg Loss',
                                        val: dashboardData?.avg_loss ? `-${formatCurrencyValue(dashboardData.avg_loss)}` : '$0.00',
                                        cls: 'text-rose-600 dark:text-rose-400',
                                    },
                                ].map((m) => (
                                    <div key={m.label} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200/80 dark:border-white/[0.06]">
                                        <p className="text-[9px] uppercase text-slate-500 dark:text-slate-400">{m.label}</p>
                                        <p className={`text-xs font-black tabular-nums mt-0.5 truncate ${m.cls}`}>{m.val}</p>
                                    </div>
                                ))}
                            </div>

                            <div className="p-2.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-500/25">
                                <div className="flex justify-between items-center mb-1">
                                    <span className="text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300 uppercase">
                                        Max Drawdown Guard
                                    </span>
                                    <span className="text-xs font-mono font-black text-rose-700 dark:text-rose-300 tabular-nums">
                                        {analyticsData?.max_drawdown?.toFixed(2) || '0.00'}%
                                    </span>
                                </div>
                                <div className="w-full bg-rose-200/70 dark:bg-rose-950/60 h-1.5 rounded-full overflow-hidden">
                                    <div
                                        className="bg-gradient-to-r from-amber-500 to-rose-500 h-full rounded-full"
                                        style={{ width: `${Math.min(analyticsData?.max_drawdown || 0, 100)}%` }}
                                    />
                                </div>
                            </div>
                        </div>

                        <AccountRiskGuardPanel
                            mode="banner"
                            onOpenSettings={() => goToView(AppView.SETTINGS, 'risk-guard')}
                        />
                    </div>
                )}

                {/* ── TAB 4: LIVE MARKET, WHALE, MACRO & SYSTEM INTEL ── */}
                {activeTab === 'intel' && (
                    <div className="space-y-3">
                        <LiveMarketPulseBar />
                        <MarketStatusWidget />
                        {activeMarket === 'crypto' && <WhaleMovementWidget limit={4} />}
                        <EconomicCalendarWidget limit={4} />
                        {activeMarket === 'crypto' && <SystemHealthWidget />}
                    </div>
                )}
            </div>

            {/* ── THUMB-ZONE FIXED BOTTOM APP NAVIGATION BAR ── */}
            <nav
                aria-label="Mobile Dashboard Sections"
                className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 items-center gap-1.5">
                    {(
                        [
                            { id: 'overview', label: 'Home', icon: LayoutDashboard },
                            { id: 'bots', label: 'Bots', icon: Bot, badge: totalBots > 0 ? totalBots : undefined },
                            { id: 'portfolio', label: 'Portfolio', icon: PieChartIcon },
                            { id: 'intel', label: 'Intel', icon: Radar },
                        ] as { id: MobileDashboardTab; label: string; icon: any; badge?: number }[]
                    ).map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer border ${
                                    active
                                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                {tab.badge !== undefined && (
                                    <span className="absolute top-1 right-2.5 px-1 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 text-[8px] font-mono font-extrabold leading-tight">
                                        {tab.badge}
                                    </span>
                                )}
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="text-[9.5px] font-mono font-bold leading-none">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};

export default MobileDashboardShell;
