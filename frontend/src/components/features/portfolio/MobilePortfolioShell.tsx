import React, { useEffect, useRef, useState } from 'react';
import {
    ResponsiveContainer,
    AreaChart,
    Area,
    Tooltip,
    PieChart,
    Pie,
    Cell,
    CartesianGrid,
    XAxis,
    YAxis,
} from 'recharts';
import {
    Activity,
    ArrowDown,
    ArrowUp,
    ArrowUpRight,
    CheckCircle2,
    ChevronRight,
    Eye,
    EyeOff,
    Layers,
    PieChart as PieChartIcon,
    Plus,
    RefreshCw,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    TrendingDown,
    TrendingUp,
    Wallet,
    X,
} from 'lucide-react';
import type { Asset, Exchange } from '@/types';
import CoinLogo from '@/components/common/CoinLogo';

export type MobilePortfolioTab = 'overview' | 'holdings' | 'allocation' | 'quant';
export type MobilePortfolioFilter = 'all' | 'spot' | 'stable';
export type MobilePortfolioSort = 'value' | 'change' | 'price' | 'symbol';
export type MobileMacroScenario = 'Normal' | 'Recession' | 'High Inflation' | 'Stagflation';

const ALLOCATION_COLORS = ['#06B6D4', '#6366F1', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

const formatCurrency = (val: number, maxDecimals = 2): string => {
    const abs = Math.abs(val);
    const formatted = abs.toLocaleString(undefined, {
        minimumFractionDigits: abs >= 1000 ? 0 : Math.min(2, maxDecimals),
        maximumFractionDigits: abs >= 1000 ? 0 : maxDecimals,
    });
    return val < 0 ? `-$${formatted}` : `$${formatted}`;
};

const formatUnitPrice = (price: number): string => {
    if (price >= 1000) return price.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (price >= 1) return price.toLocaleString(undefined, { maximumFractionDigits: 4 });
    if (price >= 0.001) return price.toLocaleString(undefined, { maximumFractionDigits: 5 });
    return price.toLocaleString(undefined, { maximumFractionDigits: 7 });
};

const renderBoldInline = (text: string): React.ReactNode => {
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
                <strong key={idx} className="font-bold text-slate-900 dark:text-white">
                    {part.slice(2, -2)}
                </strong>
            );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
};

const CompactSparkline: React.FC<{ data?: { time: string; value: number }[]; color: string }> = ({
    data,
    color,
}) => {
    if (!data || data.length < 2) return null;
    const values = data.map((d) => d.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const width = 56;
    const height = 20;
    const pad = 2;
    const points = values
        .map((v, i) => {
            const x = pad + (i / (values.length - 1)) * (width - pad * 2);
            const y = height - pad - ((v - min) / range) * (height - pad * 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-14 h-5 shrink-0 overflow-visible">
            <polyline
                fill="none"
                stroke={color}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={points}
            />
        </svg>
    );
};

export interface MobilePortfolioShellProps {
    wsStatus: 'connecting' | 'live' | 'offline';
    isThermalGuard: boolean;
    isInitialLoading: boolean;
    isSyncing: boolean;
    activeMarket: string;
    connectedExchanges: Exchange[];
    assets: Asset[];
    visibleAssets: Asset[];
    totalFilteredCount: number;
    dustHiddenCount: number;
    totalPortfolioValue: number;
    portfolio24hChange: number;
    portfolio24hChangePercent: number;
    stablecoinUsd: number;
    stablecoinPct: number;
    topHolding: Asset | null;
    topHoldingPct: number;
    selectedAsset: Asset | null;
    chartScope: 'portfolio' | 'asset';
    setChartScope: (s: 'portfolio' | 'asset') => void;
    onSelectAsset: (asset: Asset) => void;
    trajectorySeries: { time: string; value: number }[];
    allocationData: { name: string; value: number }[];
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    assetFilter: MobilePortfolioFilter;
    setAssetFilter: (f: MobilePortfolioFilter) => void;
    hideDust: boolean;
    setHideDust: (v: boolean) => void;
    sortField: MobilePortfolioSort;
    sortDesc: boolean;
    onToggleSort: (field: MobilePortfolioSort) => void;
    onShowAllHoldings: () => void;
    onTradeAsset: (asset: Asset) => void;
    onRefresh: () => void;
    onOpenConnectModal: () => void;
    riskTolerance: number;
    setRiskTolerance: (v: number) => void;
    scenario: MobileMacroScenario;
    setScenario: (s: MobileMacroScenario) => void;
    simulationData: { month: string; value: number }[];
    simulationResult: {
        projectedReturn: number;
        projectedFinalUsd: number;
        maxDrawdown: number;
    };
    isOptimizing: boolean;
    recommendations: string[];
    onOptimize: () => void;
    axisColor: string;
    gridColor: string;
    tooltipStyle: React.CSSProperties;
}

export const MobilePortfolioShell: React.FC<MobilePortfolioShellProps> = ({
    wsStatus,
    isThermalGuard,
    isInitialLoading,
    isSyncing,
    activeMarket,
    connectedExchanges,
    assets,
    visibleAssets,
    totalFilteredCount,
    dustHiddenCount,
    totalPortfolioValue,
    portfolio24hChange,
    portfolio24hChangePercent,
    stablecoinUsd,
    stablecoinPct,
    topHolding,
    topHoldingPct,
    selectedAsset,
    chartScope,
    setChartScope,
    onSelectAsset,
    trajectorySeries,
    allocationData,
    searchQuery,
    setSearchQuery,
    assetFilter,
    setAssetFilter,
    hideDust,
    setHideDust,
    sortField,
    sortDesc,
    onToggleSort,
    onShowAllHoldings,
    onTradeAsset,
    onRefresh,
    onOpenConnectModal,
    riskTolerance,
    setRiskTolerance,
    scenario,
    setScenario,
    simulationData,
    simulationResult,
    isOptimizing,
    recommendations,
    onOptimize,
    axisColor,
    gridColor,
    tooltipStyle,
}) => {
    const [activeTab, setActiveTab] = useState<MobilePortfolioTab>('overview');
    const scrollRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = 0;
        }
    }, [activeTab]);

    const handleInspectAsset = (asset: Asset) => {
        onSelectAsset(asset);
        setChartScope('asset');
        setActiveTab('overview');
    };

    return (
        <div className="h-full flex flex-col bg-slate-100 dark:bg-[#05070B] overflow-hidden relative">
            {/* Slim Top Treasury Header */}
            <div className="shrink-0 bg-white dark:bg-[#080C15] border-b border-slate-200 dark:border-white/[0.08] px-2.5 py-2 z-20">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/35 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                            <Wallet className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-[12px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate leading-tight">
                                Portfolio &amp; Treasury
                            </h1>
                            <div className="flex items-center gap-1.5 text-[9px] font-mono leading-none mt-0.5">
                                <span
                                    className={`inline-flex items-center gap-1 font-bold ${
                                        wsStatus === 'live'
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : wsStatus === 'connecting'
                                                ? 'text-amber-600 dark:text-amber-400'
                                                : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full ${
                                            wsStatus === 'live'
                                                ? 'bg-emerald-500'
                                                : wsStatus === 'connecting'
                                                    ? 'bg-amber-400'
                                                    : 'bg-slate-400'
                                        }`}
                                    />
                                    {wsStatus === 'live' ? 'Live' : wsStatus === 'connecting' ? 'Sync' : 'Standby'}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-cyan-600 dark:text-cyan-400 font-bold">
                                    {connectedExchanges.length} {connectedExchanges.length === 1 ? 'Venue' : 'Venues'}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-500 dark:text-slate-400">{assets.length} Assets</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={isSyncing}
                            aria-label="Sync Balances"
                            className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-cyan-500' : ''}`} />
                        </button>
                        <button
                            type="button"
                            onClick={onOpenConnectModal}
                            className="h-7 px-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 shadow-sm active:scale-95 cursor-pointer"
                        >
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>Connect</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Scrollable Workspace Viewport */}
            <div
                ref={scrollRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2.5 custom-scrollbar"
            >
                {activeTab === 'overview' && (
                    <>
                        {/* Hero Net Portfolio Equity Card */}
                        <div className="relative rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-cyan-500/25 p-3.5 shadow-sm overflow-hidden">
                            <div className="h-[2px] w-full absolute top-0 left-0 bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400" />
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-400">
                                        Net Portfolio Value
                                    </span>
                                    {isInitialLoading ? (
                                        <div className="h-8 w-36 mt-1 rounded-lg bg-slate-200 dark:bg-white/10 animate-pulse" />
                                    ) : (
                                        <div className="text-2xl font-mono font-black text-slate-900 dark:text-white tracking-tight mt-0.5 truncate">
                                            {formatCurrency(totalPortfolioValue, 0)}
                                        </div>
                                    )}
                                </div>

                                <div className="text-right shrink-0">
                                    <span
                                        className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-[10px] font-mono font-extrabold border ${
                                            portfolio24hChange >= 0
                                                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-rose-500/12 border-rose-500/35 text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {portfolio24hChange >= 0 ? (
                                            <TrendingUp className="w-3 h-3" />
                                        ) : (
                                            <TrendingDown className="w-3 h-3" />
                                        )}
                                        {portfolio24hChange >= 0 ? '+' : ''}
                                        {portfolio24hChangePercent.toFixed(2)}%
                                    </span>
                                    <div
                                        className={`text-[10.5px] font-mono font-bold mt-1 ${
                                            portfolio24hChange >= 0
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {portfolio24hChange >= 0 ? '+' : ''}
                                        {formatCurrency(portfolio24hChange, 0)} (24h)
                                        {activeMarket === 'forex' && (
                                            <span className="text-slate-400 ml-1">
                                                · {Math.abs(portfolio24hChange * 0.1).toFixed(0)}p
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Sub-KPI Strip: Stablecoin Reserve + Top Concentration */}
                            <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-slate-200 dark:border-white/[0.08]">
                                <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07] p-2.5">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-400">
                                        <span>Dry Powder</span>
                                        <Layers className="w-3 h-3 text-indigo-400" />
                                    </div>
                                    <div className="text-sm font-mono font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
                                        {formatCurrency(stablecoinUsd, 0)}
                                    </div>
                                    <span className="text-[9.5px] font-mono text-indigo-600 dark:text-indigo-300 font-bold">
                                        {stablecoinPct.toFixed(1)}% Stables
                                    </span>
                                </div>

                                <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.07] p-2.5">
                                    <div className="flex items-center justify-between text-[9px] font-mono font-bold uppercase text-slate-400">
                                        <span>Top Asset</span>
                                        <PieChartIcon className="w-3 h-3 text-purple-400" />
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                        {topHolding && <CoinLogo symbol={topHolding.symbol} className="w-4 h-4 shrink-0" />}
                                        <span className="text-sm font-mono font-extrabold text-slate-900 dark:text-white truncate">
                                            {topHolding ? topHolding.symbol : '--'}
                                        </span>
                                    </div>
                                    <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                        {topHolding ? `${topHoldingPct.toFixed(1)}% (${formatCurrency(topHolding.value, 0)})` : 'No position'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* 24h Valuation Trajectory Chart */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3 shadow-sm space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <h2 className="text-[11px] font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                                        <Activity className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                                        <span className="truncate">
                                            {chartScope === 'asset' && selectedAsset
                                                ? `${selectedAsset.symbol} 24h Curve`
                                                : '24h Equity Trajectory'}
                                        </span>
                                    </h2>
                                </div>
                                <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-[#050810] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => setChartScope('portfolio')}
                                        className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono font-bold cursor-pointer ${
                                            chartScope === 'portfolio'
                                                ? 'bg-cyan-500 text-slate-950'
                                                : 'text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        All
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!selectedAsset}
                                        onClick={() => setChartScope('asset')}
                                        className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono font-bold ${
                                            !selectedAsset
                                                ? 'opacity-40 text-slate-400'
                                                : chartScope === 'asset'
                                                    ? 'bg-cyan-500 text-slate-950 cursor-pointer'
                                                    : 'text-slate-500 dark:text-slate-400 cursor-pointer'
                                        }`}
                                    >
                                        {selectedAsset ? selectedAsset.symbol : 'Coin'}
                                    </button>
                                </div>
                            </div>

                            <div className="h-[195px] w-full">
                                {trajectorySeries.length > 0 ? (
                                    <ResponsiveContainer debounce={220} width="100%" height="100%">
                                        <AreaChart data={trajectorySeries} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="mobPortAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="0%" stopColor="#06B6D4" stopOpacity={0.3} />
                                                    <stop offset="100%" stopColor="#06B6D4" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                                            <XAxis
                                                dataKey="time"
                                                tick={{ fill: axisColor, fontSize: 10 }}
                                                axisLine={false}
                                                tickLine={false}
                                            />
                                            <YAxis
                                                tick={{ fill: axisColor, fontSize: 10 }}
                                                axisLine={false}
                                                tickLine={false}
                                                width={54}
                                                tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                                                domain={['auto', 'auto']}
                                            />
                                            <Tooltip
                                                contentStyle={tooltipStyle}
                                                formatter={(val: any) => [formatCurrency(Number(val)), 'Equity']}
                                            />
                                            <Area
                                                type="monotone"
                                                dataKey="value"
                                                stroke="#06B6D4"
                                                strokeWidth={2.2}
                                                fill="url(#mobPortAreaGrad)"
                                                isAnimationActive={!isThermalGuard}
                                            />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/10 text-center p-4 gap-2">
                                        <p className="text-[11px] font-mono text-slate-400">
                                            {isInitialLoading
                                                ? 'Syncing portfolio curve...'
                                                : 'Connect an exchange API key to stream live equity'}
                                        </p>
                                        {!isInitialLoading && (
                                            <button
                                                type="button"
                                                onClick={onOpenConnectModal}
                                                className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-600 dark:text-cyan-300 text-[11px] font-mono font-bold cursor-pointer"
                                            >
                                                + Connect Exchange
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Connected Venues Strip */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar min-w-0">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                {connectedExchanges.length > 0 ? (
                                    connectedExchanges.map((ex) => (
                                        <span
                                            key={ex.id}
                                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold uppercase"
                                        >
                                            <CheckCircle2 className="w-2.5 h-2.5" />
                                            {ex.name}
                                        </span>
                                    ))
                                ) : (
                                    <span className="text-[10.5px] font-mono text-slate-400 truncate">No active streams</span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={onOpenConnectModal}
                                className="text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 shrink-0 cursor-pointer"
                            >
                                Manage →
                            </button>
                        </div>

                        {/* Top Holdings Preview */}
                        {visibleAssets.length > 0 && (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] overflow-hidden">
                                <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                                    <span className="text-[10.5px] font-mono font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                        Top Positions
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('holdings')}
                                        className="text-[10.5px] font-mono font-bold text-cyan-600 dark:text-cyan-400 inline-flex items-center gap-0.5 cursor-pointer"
                                    >
                                        <span>All ({totalFilteredCount})</span>
                                        <ChevronRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                                <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                                    {visibleAssets.slice(0, 4).map((asset) => {
                                        const change24h = asset.price24h
                                            ? ((asset.price - asset.price24h) / asset.price24h) * 100
                                            : 0;
                                        return (
                                            <div
                                                key={asset.id}
                                                onClick={() => {
                                                    onSelectAsset(asset);
                                                    setChartScope('asset');
                                                    scrollRef.current?.scrollTo({ top: 130, behavior: 'smooth' });
                                                }}
                                                className={`px-3 py-2.5 flex items-center justify-between gap-2 active:bg-slate-50 dark:active:bg-white/[0.03] cursor-pointer ${
                                                    selectedAsset?.id === asset.id ? 'bg-cyan-500/[0.06]' : ''
                                                }`}
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <CoinLogo symbol={asset.symbol} className="w-6 h-6 shrink-0" />
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-extrabold text-slate-900 dark:text-white uppercase truncate">
                                                            {asset.symbol}
                                                        </p>
                                                        <p className="text-[10px] font-mono text-slate-500">
                                                            ${formatUnitPrice(asset.price)}
                                                        </p>
                                                    </div>
                                                </div>
                                                <CompactSparkline
                                                    data={asset.history}
                                                    color={change24h >= 0 ? '#10B981' : '#F43F5E'}
                                                />
                                                <div className="text-right shrink-0">
                                                    <p className="text-xs font-mono font-extrabold text-slate-900 dark:text-white">
                                                        {formatCurrency(asset.value)}
                                                    </p>
                                                    <span
                                                        className={`text-[10px] font-mono font-bold ${
                                                            change24h >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                                        }`}
                                                    >
                                                        {change24h >= 0 ? '+' : ''}
                                                        {change24h.toFixed(2)}%
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </>
                )}

                {activeTab === 'holdings' && (
                    <div className="space-y-2.5">
                        {/* Search, Filter, Hide Dust & Sort Controls */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-2.5 space-y-2">
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Filter coin or exchange..."
                                    className="w-full h-8 pl-8 pr-7 text-[11px] font-mono rounded-xl bg-slate-100 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center justify-between gap-1.5">
                                <div className="flex bg-slate-100 dark:bg-[#050810] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-[10px] font-mono font-bold">
                                    {(
                                        [
                                            { key: 'all', label: 'All' },
                                            { key: 'spot', label: 'Coins' },
                                            { key: 'stable', label: 'Stables' },
                                        ] as const
                                    ).map((tab) => (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            onClick={() => setAssetFilter(tab.key)}
                                            className={`px-2.5 py-1 rounded-md cursor-pointer ${
                                                assetFilter === tab.key
                                                    ? 'bg-cyan-500 text-slate-950'
                                                    : 'text-slate-600 dark:text-slate-400'
                                            }`}
                                        >
                                            {tab.label}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setHideDust(!hideDust)}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                                        hideDust
                                            ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                            : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-500'
                                    }`}
                                >
                                    {hideDust ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                    <span>Dust</span>
                                </button>
                            </div>

                            {/* Sort Pills (Full Desktop Table Header Parity) */}
                            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar pt-0.5">
                                {(
                                    [
                                        { key: 'value', label: 'Value' },
                                        { key: 'change', label: '24h %' },
                                        { key: 'price', label: 'Price' },
                                        { key: 'symbol', label: 'Asset' },
                                    ] as { key: MobilePortfolioSort; label: string }[]
                                ).map((s) => {
                                    const active = sortField === s.key;
                                    return (
                                        <button
                                            key={s.key}
                                            type="button"
                                            onClick={() => onToggleSort(s.key)}
                                            className={`shrink-0 px-2 py-1 rounded-lg border text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 cursor-pointer ${
                                                active
                                                    ? 'bg-indigo-500/15 border-indigo-500/35 text-indigo-700 dark:text-indigo-300'
                                                    : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.07] text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            <span>{s.label}</span>
                                            {active && (sortDesc ? <ArrowDown className="w-2.5 h-2.5" /> : <ArrowUp className="w-2.5 h-2.5" />)}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex items-center justify-between px-1 text-[10px] font-mono text-slate-500">
                            <span>Showing {visibleAssets.length} of {totalFilteredCount}</span>
                            {dustHiddenCount > 0 && <span>{dustHiddenCount} dust &lt;$1 hidden</span>}
                        </div>

                        {/* Holdings List */}
                        {isInitialLoading && assets.length === 0 ? (
                            <div className="space-y-2">
                                {[1, 2, 3].map((k) => (
                                    <div key={k} className="h-24 rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] animate-pulse" />
                                ))}
                            </div>
                        ) : visibleAssets.length === 0 ? (
                            <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-dashed border-slate-300 dark:border-white/15 p-8 text-center space-y-2.5">
                                <p className="text-xs font-mono text-slate-500">No holdings match your current filter.</p>
                                {hideDust && dustHiddenCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setHideDust(false)}
                                        className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[11px] font-mono font-bold cursor-pointer"
                                    >
                                        Show {dustHiddenCount} Dust Asset{dustHiddenCount === 1 ? '' : 's'} (&lt;$1)
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {visibleAssets.map((asset) => {
                                    const change24h = asset.price24h
                                        ? ((asset.price - asset.price24h) / asset.price24h) * 100
                                        : 0;
                                    const weightPct =
                                        totalPortfolioValue > 0 ? (asset.value / totalPortfolioValue) * 100 : 0;
                                    const isSelected = selectedAsset?.id === asset.id;

                                    return (
                                        <div
                                            key={asset.id}
                                            onClick={() => handleInspectAsset(asset)}
                                            className={`rounded-2xl bg-white dark:bg-[#0B1120] border p-3 space-y-2 shadow-sm cursor-pointer ${
                                                isSelected
                                                    ? 'border-cyan-500/50 bg-cyan-500/[0.03]'
                                                    : 'border-slate-200 dark:border-white/[0.08]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <CoinLogo symbol={asset.symbol} className="w-7 h-7 shrink-0" />
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[13px] font-black text-slate-900 dark:text-white uppercase">
                                                                {asset.symbol}
                                                            </span>
                                                            <span className="text-[9.5px] px-1.5 py-[1px] rounded bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 font-mono font-bold">
                                                                {weightPct.toFixed(1)}%
                                                            </span>
                                                        </div>
                                                        <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                                            {asset.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} @ ${formatUnitPrice(asset.price)}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <CompactSparkline
                                                        data={asset.history}
                                                        color={change24h >= 0 ? '#10B981' : '#F43F5E'}
                                                    />
                                                    <div className="text-right">
                                                        <div className="text-[13px] font-black text-slate-900 dark:text-white font-mono">
                                                            {formatCurrency(asset.value)}
                                                        </div>
                                                        <span
                                                            className={`text-[10px] font-mono font-bold ${
                                                                change24h >= 0
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : 'text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {change24h >= 0 ? '▲' : '▼'} {Math.abs(change24h).toFixed(2)}%
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.06]">
                                                <div className="flex flex-wrap gap-1 min-w-0">
                                                    {asset.allocations && asset.allocations.length > 0 ? (
                                                        asset.allocations.slice(0, 3).map((al) => (
                                                            <span
                                                                key={al.exchange}
                                                                className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] font-mono text-slate-600 dark:text-slate-300 uppercase"
                                                            >
                                                                {al.exchange}: {al.amount.toLocaleString(undefined, { maximumFractionDigits: 3 })}
                                                            </span>
                                                        ))
                                                    ) : (
                                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.05] font-mono text-slate-500 uppercase">
                                                            {asset.exchange || 'SPOT'}
                                                        </span>
                                                    )}
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onTradeAsset(asset);
                                                    }}
                                                    className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold shrink-0 active:scale-95 cursor-pointer"
                                                >
                                                    <span>Trade</span>
                                                    <ArrowUpRight className="w-3 h-3" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}

                                {totalFilteredCount > visibleAssets.length && (
                                    <button
                                        type="button"
                                        onClick={onShowAllHoldings}
                                        className="w-full py-2.5 rounded-xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.1] text-xs font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                        Show All {totalFilteredCount} Assets
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'allocation' && (
                    <div className="space-y-2.5">
                        {/* Asset Allocation Donut Card */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3.5 shadow-sm">
                            <div className="flex items-center justify-between mb-2">
                                <h2 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                                    <PieChartIcon className="w-3.5 h-3.5 text-cyan-500" />
                                    Asset Allocation
                                </h2>
                                <span className="text-[10px] font-mono text-slate-500">Top {allocationData.length}</span>
                            </div>

                            <div className="h-[200px] w-full relative">
                                {allocationData.length > 0 ? (
                                    <ResponsiveContainer debounce={220} width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={allocationData as any}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={56}
                                                outerRadius={82}
                                                paddingAngle={4}
                                                dataKey="value"
                                                isAnimationActive={!isThermalGuard}
                                            >
                                                {allocationData.map((_, i) => (
                                                    <Cell key={`mob-alloc-${i}`} fill={ALLOCATION_COLORS[i % ALLOCATION_COLORS.length]} />
                                                ))}
                                            </Pie>
                                            <Tooltip
                                                contentStyle={tooltipStyle}
                                                formatter={(val: any) => [formatCurrency(Number(val)), 'Value']}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-xs font-mono text-slate-400">
                                        Zero holdings detected
                                    </div>
                                )}
                            </div>

                            <div className="mt-2 space-y-2.5">
                                {allocationData.map((entry, idx) => {
                                    const pct = totalPortfolioValue > 0 ? (entry.value / totalPortfolioValue) * 100 : 0;
                                    const color = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
                                    return (
                                        <div key={entry.name} className="space-y-1">
                                            <div className="flex items-center justify-between text-xs font-mono">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                                    {entry.name !== 'OTHERS' && (
                                                        <CoinLogo symbol={entry.name} className="w-4 h-4 shrink-0" />
                                                    )}
                                                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                                                        {entry.name}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className="text-[11px] text-slate-500">{formatCurrency(entry.value, 0)}</span>
                                                    <span className="font-black text-slate-900 dark:text-white w-11 text-right">
                                                        {pct.toFixed(1)}%
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                                                <div
                                                    className="h-full rounded-full"
                                                    style={{ width: `${Math.min(100, Math.max(2, pct))}%`, backgroundColor: color }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Exchange Venues Panel */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                                    Exchange Data Streams
                                </span>
                                <span className="text-[10px] font-mono text-emerald-500 font-bold">
                                    {connectedExchanges.length} Active
                                </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {connectedExchanges.length > 0 ? (
                                    connectedExchanges.map((ex) => (
                                        <span
                                            key={ex.id}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-mono font-bold uppercase"
                                        >
                                            <CheckCircle2 className="w-3 h-3" />
                                            {ex.name}
                                        </span>
                                    ))
                                ) : (
                                    <span className="text-xs font-mono text-slate-400">No exchange API streams connected yet.</span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={onOpenConnectModal}
                                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer"
                            >
                                Manage Exchange Streams
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === 'quant' && (
                    <div className="space-y-2.5">
                        {/* 12-Month Stress Simulator */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3.5 shadow-sm space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                    <div className="p-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-500 shrink-0">
                                        <SlidersHorizontal className="w-3.5 h-3.5" />
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="text-xs font-mono font-extrabold uppercase text-slate-900 dark:text-white truncate">
                                            12M Stress Simulator
                                        </h3>
                                        <p className="text-[10px] font-mono text-slate-500">Macro regime &amp; beta modeling</p>
                                    </div>
                                </div>
                                <span
                                    className={`text-[9.5px] font-mono font-black px-2 py-0.5 rounded-md uppercase border shrink-0 ${
                                        riskTolerance > 66
                                            ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                            : riskTolerance < 33
                                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                                                : 'bg-indigo-500/15 border-indigo-500/35 text-indigo-600 dark:text-indigo-300'
                                    }`}
                                >
                                    {riskTolerance < 33 ? 'Conservative' : riskTolerance > 66 ? 'Aggressive' : 'Balanced'}
                                </span>
                            </div>

                            <div className="space-y-1.5">
                                <div className="flex justify-between text-[10.5px] font-mono">
                                    <span className="text-slate-500 font-bold">Risk Tolerance Beta</span>
                                    <span className="font-black text-slate-900 dark:text-white">{riskTolerance}%</span>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    value={riskTolerance}
                                    onChange={(e) => setRiskTolerance(Number(e.target.value))}
                                    className="w-full h-1.5 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                                {(['Normal', 'Recession', 'High Inflation', 'Stagflation'] as const).map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => setScenario(s)}
                                        className={`py-1.5 px-2 rounded-xl border text-[10.5px] font-mono font-bold cursor-pointer ${
                                            scenario === s
                                                ? 'bg-indigo-600 border-indigo-500 text-white'
                                                : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>

                            <div className="h-[135px] w-full">
                                <ResponsiveContainer debounce={220} width="100%" height="100%">
                                    <AreaChart data={simulationData} margin={{ top: 5, right: 6, left: 6, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="mobSimGrad" x1="0" y1="0" x2="0" y2="1">
                                                <stop
                                                    offset="0%"
                                                    stopColor={simulationResult.projectedReturn >= 0 ? '#10B981' : '#F43F5E'}
                                                    stopOpacity={0.25}
                                                />
                                                <stop offset="100%" stopColor="#6366F1" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                                        <Tooltip
                                            contentStyle={tooltipStyle}
                                            formatter={(val: any) => [formatCurrency(Number(val), 0), 'Projected']}
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="value"
                                            stroke={simulationResult.projectedReturn >= 0 ? '#10B981' : '#F43F5E'}
                                            strokeWidth={2}
                                            fill="url(#mobSimGrad)"
                                            isAnimationActive={!isThermalGuard}
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>

                            <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                <div>
                                    <p className="text-[9px] font-mono uppercase text-slate-400 font-bold">12M Return</p>
                                    <p
                                        className={`text-lg font-black font-mono ${
                                            simulationResult.projectedReturn >= 0
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {simulationResult.projectedReturn >= 0 ? '+' : ''}
                                        {simulationResult.projectedReturn.toFixed(1)}%
                                    </p>
                                    <span className="text-[10px] font-mono text-slate-500">
                                        Est. {formatCurrency(simulationResult.projectedFinalUsd, 0)}
                                    </span>
                                </div>
                                <div>
                                    <p className="text-[9px] font-mono uppercase text-slate-400 font-bold">Max Drawdown</p>
                                    <p className="text-lg font-black font-mono text-rose-600 dark:text-rose-400">
                                        -{simulationResult.maxDrawdown.toFixed(1)}%
                                    </p>
                                    <span className="text-[10px] font-mono text-slate-500">Stress trough</span>
                                </div>
                            </div>
                        </div>

                        {/* AI Portfolio Architect */}
                        <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/[0.08] p-3.5 shadow-sm space-y-3">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 shrink-0">
                                    <Sparkles className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                    <h3 className="text-xs font-mono font-extrabold uppercase text-slate-900 dark:text-white">
                                        AI Portfolio Architect
                                    </h3>
                                    <p className="text-[10px] font-mono text-slate-500">Rebalancing &amp; risk diagnostics</p>
                                </div>
                            </div>

                            {isOptimizing ? (
                                <div className="p-6 flex flex-col items-center justify-center gap-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                    <RefreshCw className="w-6 h-6 text-cyan-500 animate-spin" />
                                    <p className="text-[11px] font-mono font-bold text-slate-500">Analyzing portfolio allocation...</p>
                                </div>
                            ) : recommendations.length > 0 ? (
                                <div className="space-y-2">
                                    {recommendations.map((rec, i) => (
                                        <div
                                            key={i}
                                            className="flex gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]"
                                        >
                                            <span className="text-cyan-500 font-mono font-black text-xs shrink-0">0{i + 1}</span>
                                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                                {renderBoldInline(rec)}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="p-5 rounded-xl border border-dashed border-slate-200 dark:border-white/10 text-center space-y-1">
                                    <p className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
                                        Optimization Engine Ready
                                    </p>
                                    <p className="text-[10.5px] text-slate-500">
                                        Evaluate concentration, dry powder reserves &amp; exposure hedging.
                                    </p>
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={onOptimize}
                                disabled={isOptimizing || assets.length === 0}
                                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 text-white text-[11px] font-mono font-black uppercase tracking-wider shadow-md disabled:opacity-45 active:scale-[0.98] cursor-pointer"
                            >
                                {isOptimizing ? 'Synthesizing...' : 'Run AI & Quant Diagnostics'}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* 4-Tab Thumb-Zone Bottom Navigation */}
            <div className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]">
                <div className="grid grid-cols-4 gap-1.5">
                    {(
                        [
                            { id: 'overview', label: 'Overview', icon: Wallet },
                            { id: 'holdings', label: 'Holdings', icon: Layers, badge: totalFilteredCount },
                            { id: 'allocation', label: 'Alloc', icon: PieChartIcon },
                            { id: 'quant', label: 'Quant AI', icon: Sparkles },
                        ] as { id: MobilePortfolioTab; label: string; icon: any; badge?: number }[]
                    ).map((t) => {
                        const Icon = t.icon;
                        const active = activeTab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveTab(t.id)}
                                className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors active:scale-95 cursor-pointer ${
                                    active
                                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                {t.badge !== undefined && t.badge > 0 && (
                                    <span className="absolute top-1 right-2 px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-extrabold leading-tight">
                                        {t.badge}
                                    </span>
                                )}
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="text-[9.5px] font-mono font-bold leading-none">{t.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default MobilePortfolioShell;
