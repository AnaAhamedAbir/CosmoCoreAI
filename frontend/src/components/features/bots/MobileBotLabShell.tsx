import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Activity,
    BarChart2,
    ChevronDown,
    Copy,
    Cpu,
    Globe,
    Hammer,
    LayoutGrid,
    List,
    Plus,
    Search,
    Settings,
    ShieldAlert,
    Skull,
    Trash2,
} from 'lucide-react';
import Button from '@/components/common/Button';
import type { ActiveBot } from '@/types';
import BotCard from './BotCard';
import BotLabHeader from './BotLabHeader';
import DEXExecutionWidget from './DEXExecutionWidget';
import AccountRiskGuardPanel from '@/components/features/settings/AccountRiskGuardPanel';

export type MobileBotLabTab = 'fleet' | 'risk' | 'defi';
export type BotLabStatusFilter = 'all' | 'active' | 'inactive' | 'paper' | 'live' | 'winning' | 'losing';
export type BotLabSortBy = 'active_first' | 'pnl_desc' | 'pnl_asc' | 'roi_desc' | 'name';

export interface MobileBotLabShellProps {
    bots: ActiveBot[];
    filteredBots: ActiveBot[];
    stats: {
        total_pnl: number;
        average_win_rate: number;
        active_bots: number;
        total_bots: number;
    };
    hasMore: boolean;
    backtestingBotId: string | null;
    isLatencyWarning: boolean;
    isLatencyGuarded: boolean;
    latencySeverity: string;
    latencyReasons: string[];
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    statusFilter: BotLabStatusFilter;
    setStatusFilter: (f: BotLabStatusFilter) => void;
    sortBy: BotLabSortBy;
    setSortBy: (s: BotLabSortBy) => void;
    viewMode: 'grid' | 'table';
    setViewMode: (m: 'grid' | 'table') => void;
    onLoadMore: () => void;
    onFleetChanged: () => void;
    onOpenCreate: () => void;
    onOpenVisualBuilder: () => void;
    onOpenDeFiModal: () => void;
    onOpenRiskSettings: () => void;
    onRunBacktest: (bot: ActiveBot) => void;
    onToggleStatus: (id: string, currentStatus?: string) => void;
    onDelete: (id: string) => void;
    onDetails: (bot: ActiveBot) => void;
    onSettings: (bot: ActiveBot) => void;
    onClone: (bot: ActiveBot) => void;
    onEmergencySell: (bot: ActiveBot) => void;
}

export const MobileBotLabShell: React.FC<MobileBotLabShellProps> = ({
    bots,
    filteredBots,
    stats,
    hasMore,
    backtestingBotId,
    isLatencyWarning,
    isLatencyGuarded,
    latencySeverity,
    latencyReasons,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy,
    viewMode,
    setViewMode,
    onLoadMore,
    onFleetChanged,
    onOpenCreate,
    onOpenVisualBuilder,
    onOpenRiskSettings,
    onRunBacktest,
    onToggleStatus,
    onDelete,
    onDetails,
    onSettings,
    onClone,
    onEmergencySell,
}) => {
    const [activeTab, setActiveTab] = useState<MobileBotLabTab>('fleet');
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
        }
    }, [activeTab]);

    const activeExposure = useMemo(() => {
        return bots
            .filter((b) => b.status === 'active')
            .reduce((acc, b) => acc + Number(b.trade_value ?? b.tradeValue ?? 0), 0);
    }, [bots]);

    const losingActiveCount = useMemo(
        () => bots.filter((b) => b.status === 'active' && (b.pnl || 0) < 0).length,
        [bots]
    );

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
            {/* ── SLIM 2-ROW STICKY PHONE BOT LAB HEADER ── */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10">
                <div className="h-[2px] w-full bg-gradient-to-r from-emerald-400 via-cyan-500 to-indigo-500" />

                {/* Row 1: Brand + Active Count + Visual Builder + Deploy */}
                <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="relative w-7 h-7 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                            <Cpu className="w-4 h-4" />
                            {stats.active_bots > 0 && (
                                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 animate-pulse ring-2 ring-white dark:ring-[#070B14]" />
                            )}
                        </div>
                        <div className="min-w-0 leading-tight">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[12.5px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    Bot Laboratory
                                </span>
                                <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[8.5px] font-mono font-black uppercase bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                                    {stats.active_bots}/{stats.total_bots} ON
                                </span>
                            </div>
                            <span className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                Fleet Terminal • WR {stats.average_win_rate.toFixed(1)}%
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onOpenVisualBuilder}
                            className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95"
                            title="Visual Strategy Builder"
                            aria-label="Open Visual Strategy Builder"
                        >
                            <Hammer className="w-3.5 h-3.5" />
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('risk')}
                            className="p-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 active:scale-95"
                            title="Emergency Kill Switch & Risk Guard"
                            aria-label="Open Risk & Kill Switch"
                        >
                            <Skull className="w-3.5 h-3.5" />
                        </button>

                        <button
                            type="button"
                            onClick={onOpenCreate}
                            className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95"
                        >
                            <Plus className="w-3 h-3" />
                            <span>Deploy</span>
                        </button>
                    </div>
                </div>

                {/* Row 2: Compact Fleet Telemetry Strip */}
                <div className="px-2.5 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar font-mono text-[9.5px]">
                    <span
                        className={`shrink-0 px-2 py-0.5 rounded-lg font-black border ${
                            stats.total_pnl >= 0
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-300'
                        }`}
                    >
                        PnL {stats.total_pnl >= 0 ? '+' : '-'}${Math.abs(stats.total_pnl).toFixed(2)}
                    </span>
                    <span className="shrink-0 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 font-bold">
                        Exp ${activeExposure.toLocaleString()}
                    </span>
                    {losingActiveCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setActiveTab('risk')}
                            className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300 font-black"
                        >
                            {losingActiveCount} Losing
                        </button>
                    )}
                </div>
            </header>

            {/* ── SCROLLABLE WORKSPACE BODY ── */}
            <main
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
            >
                {/* High Latency Warning Banner */}
                {isLatencyWarning && (
                    <div className="rounded-2xl border border-rose-500/40 bg-rose-950/35 px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                            <div className="min-w-0">
                                <span className="text-[10.5px] font-black uppercase text-rose-300 block truncate">
                                    Latency Warning ({latencySeverity.toUpperCase()})
                                </span>
                                <span className="text-[10px] font-mono text-rose-200/85 block truncate">
                                    {latencyReasons.join(' • ') || 'Elevated network latency detected.'}
                                </span>
                            </div>
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-rose-600/80 text-white text-[9px] font-black uppercase shrink-0">
                            {isLatencyGuarded ? 'Guarded' : 'Lag'}
                        </span>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════
                    TAB 1: FLEET (Search, Filter, Sort, Bot Cards / Matrix)
                   ═════════════════════════════════════════════════════════════ */}
                {activeTab === 'fleet' && (
                    <div className="space-y-2.5">
                        {/* Search + Sort + Grid/Table Toggle */}
                        <div className="flex items-center gap-1.5">
                            <div className="relative flex-1 min-w-0">
                                <Search
                                    size={13}
                                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                                />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search bot, pair, strategy..."
                                    className="w-full pl-8 pr-2.5 py-2 bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                                />
                            </div>

                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value as BotLabSortBy)}
                                aria-label="Sort bots"
                                className="shrink-0 bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 rounded-xl px-2 py-2 text-[11px] font-mono font-bold text-slate-800 dark:text-slate-200 outline-none"
                            >
                                <option value="active_first">Active</option>
                                <option value="pnl_desc">PnL ↓</option>
                                <option value="pnl_asc">PnL ↑</option>
                                <option value="roi_desc">ROI ↓</option>
                                <option value="name">A-Z</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => setViewMode(viewMode === 'grid' ? 'table' : 'grid')}
                                className="shrink-0 p-2 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 text-cyan-600 dark:text-cyan-400 active:scale-95"
                                title={viewMode === 'grid' ? 'Switch to Matrix Table' : 'Switch to Card View'}
                            >
                                {viewMode === 'grid' ? <List size={14} /> : <LayoutGrid size={14} />}
                            </button>
                        </div>

                        {/* Swipeable Status Filter Pills */}
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                            {(
                                [
                                    { id: 'all', label: 'All' },
                                    { id: 'active', label: 'Active' },
                                    { id: 'inactive', label: 'Stopped' },
                                    { id: 'live', label: 'Live' },
                                    { id: 'paper', label: 'Paper' },
                                    { id: 'winning', label: 'Winning' },
                                    { id: 'losing', label: 'Losing' },
                                ] as const
                            ).map((pill) => {
                                const active = statusFilter === pill.id;
                                return (
                                    <button
                                        key={pill.id}
                                        type="button"
                                        onClick={() => setStatusFilter(pill.id)}
                                        className={`shrink-0 px-2.5 py-1 rounded-xl text-[10.5px] font-mono font-black border transition-colors ${
                                            active
                                                ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                                                : 'bg-white dark:bg-[#070B14] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        {pill.label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Fleet Cards OR Compact Matrix Table */}
                        {viewMode === 'grid' ? (
                            <div className="space-y-3">
                                {filteredBots.map((bot, index) => (
                                    <BotCard
                                        key={bot.id}
                                        bot={bot}
                                        index={index}
                                        isLoading={backtestingBotId === bot.id}
                                        onRunBacktest={onRunBacktest}
                                        onToggleStatus={onToggleStatus}
                                        onDelete={onDelete}
                                        onDetails={onDetails}
                                        onSettings={onSettings}
                                        onClone={onClone}
                                        onEmergencySell={onEmergencySell}
                                    />
                                ))}

                                {filteredBots.length === 0 && (
                                    <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-2.5">
                                        <Cpu className="w-8 h-8 mx-auto text-slate-400 opacity-40" />
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            {bots.length === 0
                                                ? 'No bots deployed yet. Deploy your first Spot or Futures unit.'
                                                : 'No bots match your current search or filter.'}
                                        </p>
                                    </div>
                                )}

                                {!hasMore && (
                                    <button
                                        type="button"
                                        onClick={onOpenCreate}
                                        className="w-full py-5 border border-dashed border-slate-300 dark:border-white/15 rounded-2xl flex flex-col items-center justify-center text-center bg-white/60 dark:bg-[#070B14]/60 active:scale-[0.99]"
                                    >
                                        <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center mb-2">
                                            <Plus size={18} />
                                        </div>
                                        <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                            Deploy New Unit
                                        </span>
                                        <span className="text-[10.5px] text-slate-400 mt-0.5">
                                            Configure Spot, Margin, or Futures bot
                                        </span>
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden shadow-sm">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-[11px] text-left">
                                        <thead className="bg-slate-50 dark:bg-[#0b101d] text-slate-500 uppercase text-[9.5px] font-mono">
                                            <tr>
                                                <th className="px-2.5 py-2.5">Status</th>
                                                <th className="px-2.5 py-2.5">Unit</th>
                                                <th className="px-2.5 py-2.5">Market</th>
                                                <th className="px-2.5 py-2.5 text-right">PnL</th>
                                                <th className="px-2.5 py-2.5 text-right">ROI</th>
                                                <th className="px-2.5 py-2.5 text-center">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200/70 dark:divide-white/5 font-mono">
                                            {filteredBots.map((bot) => {
                                                const roi = Number(
                                                    bot.pnlPercent ?? bot.pnl_percent ?? 0
                                                );
                                                return (
                                                    <tr key={bot.id}>
                                                        <td className="px-2.5 py-2">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    onToggleStatus(
                                                                        bot.id,
                                                                        bot.status
                                                                    )
                                                                }
                                                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                                                    bot.status === 'active'
                                                                        ? 'bg-emerald-500/15 text-emerald-500'
                                                                        : 'bg-slate-500/15 text-slate-400'
                                                                }`}
                                                            >
                                                                {bot.status === 'active'
                                                                    ? 'ON'
                                                                    : 'OFF'}
                                                            </button>
                                                        </td>
                                                        <td className="px-2.5 py-2 font-sans font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                            {bot.name}
                                                        </td>
                                                        <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                            {bot.market}
                                                        </td>
                                                        <td
                                                            className={`px-2.5 py-2 text-right font-bold whitespace-nowrap ${
                                                                (bot.pnl ?? 0) >= 0
                                                                    ? 'text-emerald-500'
                                                                    : 'text-rose-500'
                                                            }`}
                                                        >
                                                            {(bot.pnl ?? 0) >= 0 ? '+' : '-'}$
                                                            {Math.abs(bot.pnl ?? 0).toFixed(2)}
                                                        </td>
                                                        <td
                                                            className={`px-2.5 py-2 text-right font-bold whitespace-nowrap ${
                                                                roi >= 0
                                                                    ? 'text-emerald-500'
                                                                    : 'text-rose-500'
                                                            }`}
                                                        >
                                                            {roi >= 0 ? '+' : ''}
                                                            {roi.toFixed(1)}%
                                                        </td>
                                                        <td className="px-2.5 py-2">
                                                            <div className="flex items-center justify-center gap-1">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onDetails(bot)}
                                                                    className="p-1 text-blue-400"
                                                                    title="Details"
                                                                >
                                                                    <Activity size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onSettings(bot)}
                                                                    className="p-1 text-slate-400"
                                                                    title="Settings"
                                                                >
                                                                    <Settings size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onClone(bot)}
                                                                    className="p-1 text-purple-400"
                                                                    title="Clone"
                                                                >
                                                                    <Copy size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        onRunBacktest(bot)
                                                                    }
                                                                    className="p-1 text-cyan-400"
                                                                    title="Simulate"
                                                                >
                                                                    <BarChart2 size={13} />
                                                                </button>
                                                                {bot.status === 'active' && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            onEmergencySell(bot)
                                                                        }
                                                                        className="p-1 text-amber-400"
                                                                        title="Emergency Close"
                                                                    >
                                                                        <ShieldAlert size={13} />
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onDelete(bot.id)}
                                                                    className="p-1 text-rose-400"
                                                                    title="Delete"
                                                                >
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {hasMore && (
                            <div className="flex justify-center pt-2">
                                <Button
                                    variant="secondary"
                                    onClick={onLoadMore}
                                    className="px-5 py-2 text-xs inline-flex items-center gap-1.5 rounded-xl"
                                >
                                    Load More Bots <ChevronDown size={14} />
                                </Button>
                            </div>
                        )}
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════
                    TAB 2: RISK & HUD (Fleet KPIs, Panic Stop, Kill Switch & Risk Guard)
                   ═════════════════════════════════════════════════════════════ */}
                {activeTab === 'risk' && (
                    <div className="space-y-3">
                        <BotLabHeader
                            bots={bots}
                            stats={stats}
                            onOpenCreate={onOpenCreate}
                            onFleetChanged={onFleetChanged}
                        />

                        <AccountRiskGuardPanel
                            mode="banner"
                            onOpenSettings={onOpenRiskSettings}
                        />
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════
                    TAB 3: DEFI & BUILDER (Direct On-Chain DEX + Visual Strategy Studio)
                   ═════════════════════════════════════════════════════════════ */}
                {activeTab === 'defi' && (
                    <div className="space-y-3">
                        <div className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3.5 shadow-sm flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                                    <Hammer className="w-3.5 h-3.5 text-indigo-500" />
                                    Visual Strategy Builder
                                </h3>
                                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    Build node-based execution protocols and deploy directly to Fleet.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={onOpenVisualBuilder}
                                className="shrink-0 px-3 py-2 rounded-xl bg-indigo-600 text-white text-[11px] font-mono font-black active:scale-95"
                            >
                                Launch
                            </button>
                        </div>

                        <DEXExecutionWidget />
                    </div>
                )}
            </main>

            {/* ── THUMB-ZONE 3-TAB BOTTOM NAVIGATION DOCK ── */}
            <nav
                aria-label="Bot Laboratory sections"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-3 gap-1.5">
                    {(
                        [
                            {
                                id: 'fleet' as const,
                                label: 'Fleet',
                                icon: Cpu,
                                badge: bots.length > 0 ? String(bots.length) : null,
                                dot: stats.active_bots > 0,
                            },
                            {
                                id: 'risk' as const,
                                label: 'Risk & Kill',
                                icon: ShieldAlert,
                                badge: losingActiveCount > 0 ? String(losingActiveCount) : null,
                                dot: false,
                            },
                            {
                                id: 'defi' as const,
                                label: 'DeFi & Build',
                                icon: Globe,
                                badge: null,
                                dot: false,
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
                                    {item.dot && (
                                        <span className="absolute -top-0.5 -left-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                    )}
                                    {item.badge && (
                                        <span
                                            className={`absolute -top-1.5 -right-3.5 px-1 min-w-[15px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                                                isActive
                                                    ? 'bg-cyan-500 text-slate-950'
                                                    : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[9.5px] font-mono font-black uppercase tracking-tight leading-none">
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
};

export default MobileBotLabShell;
