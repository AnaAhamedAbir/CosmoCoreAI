import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Activity,
    Eye,
    Search,
    Settings,
    Shield,
    X,
    Zap,
} from 'lucide-react';
import type { BlockTrade, BlockTradeConfig } from '@/types/blockTrade';
import type { UnusualVolumeSpike } from '@/types';

export type UnusualVolumeSpikeWithStatus = UnusualVolumeSpike & { isUpdated?: boolean };
export type MobileBlockTab = 'tape' | 'whales' | 'anomalies';

export interface MobileBlockTradesShellProps {
    liveTrades: BlockTrade[];
    whaleTrades: BlockTrade[];
    unusualVolume: UnusualVolumeSpikeWithStatus[];
    isConnected: boolean;
    config: BlockTradeConfig | null;
    isConfigLoading: boolean;
    totalFlow: number;
    maxTradeValue: number;
    minBlockValueInput: string;
    setMinBlockValueInput: (v: string) => void;
    whaleValueInput: string;
    setWhaleValueInput: (v: string) => void;
    onSaveConfig: () => Promise<void>;
}

const formatValue = (value: number) => {
    if (!Number.isFinite(value)) return '$0';
    if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
    return `$${value.toFixed(2)}`;
};

const formatPrice = (price: number) => {
    if (!Number.isFinite(price)) return '0';
    const digits = price > 0 && price < 1 ? 5 : price < 10 ? 4 : 2;
    return price.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
};

export const MobileBlockTradesShell: React.FC<MobileBlockTradesShellProps> = ({
    liveTrades,
    whaleTrades,
    unusualVolume,
    isConnected,
    config,
    isConfigLoading,
    totalFlow,
    maxTradeValue,
    minBlockValueInput,
    setMinBlockValueInput,
    whaleValueInput,
    setWhaleValueInput,
    onSaveConfig,
}) => {
    const [activeTab, setActiveTab] = useState<MobileBlockTab>('tape');
    const [sideFilter, setSideFilter] = useState<'all' | 'buy' | 'sell' | 'whale'>('all');
    const [symbolQuery, setSymbolQuery] = useState('');
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    const { buyFlow, sellFlow, buyPct, whaleFlow } = useMemo(() => {
        let buy = 0;
        let sell = 0;
        let whale = 0;
        for (const t of liveTrades) {
            if (t.side === 'buy') buy += t.value;
            else sell += t.value;
            if (t.is_whale) whale += t.value;
        }
        const total = buy + sell;
        return {
            buyFlow: buy,
            sellFlow: sell,
            buyPct: total > 0 ? (buy / total) * 100 : 50,
            whaleFlow: whale,
        };
    }, [liveTrades]);

    const filteredTrades = useMemo(() => {
        const q = symbolQuery.trim().toLowerCase();
        return liveTrades.filter((t) => {
            if (sideFilter === 'buy' && t.side !== 'buy') return false;
            if (sideFilter === 'sell' && t.side !== 'sell') return false;
            if (sideFilter === 'whale' && !t.is_whale) return false;
            if (q && !t.symbol.toLowerCase().includes(q) && !t.exchange.toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });
    }, [liveTrades, sideFilter, symbolQuery]);

    const handleSave = async () => {
        try {
            await onSaveConfig();
            setIsSettingsOpen(false);
        } catch {
            // Keep sheet open if update failed (toast already fired by hook)
        }
    };

    const navTabs: Array<{
        id: MobileBlockTab;
        label: string;
        icon: React.ReactNode;
        badge?: number;
        accent?: boolean;
    }> = [
        {
            id: 'tape',
            label: 'Block Tape',
            icon: <Zap className="w-4 h-4" />,
            badge: filteredTrades.length > 0 ? filteredTrades.length : undefined,
            accent: isConnected,
        },
        {
            id: 'whales',
            label: 'Whales',
            icon: <Shield className="w-4 h-4" />,
            badge: whaleTrades.length > 0 ? whaleTrades.length : undefined,
        },
        {
            id: 'anomalies',
            label: 'Anomalies',
            icon: <Activity className="w-4 h-4" />,
            badge: unusualVolume.length > 0 ? unusualVolume.length : undefined,
        },
    ];

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] text-slate-900 dark:text-white select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: Radar + Title + Live Status + Settings */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="relative w-7 h-7 rounded-full border border-cyan-500/40 bg-cyan-500/10 flex items-center justify-center shrink-0">
                            {isConnected && (
                                <span className="absolute inset-0 rounded-full border border-cyan-500/50 animate-ping" />
                            )}
                            <span className="w-2 h-2 rounded-full bg-cyan-500" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                                    Liquidity Scanner
                                </span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-extrabold uppercase border shrink-0 ${
                                        isConnected
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30 animate-pulse'
                                    }`}
                                >
                                    {isConnected ? 'LIVE' : 'OFFLINE'}
                                </span>
                            </div>
                            <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate leading-tight">
                                {isConnected ? 'SCANNING LIT MARKETS...' : 'CONNECTING TO STREAM...'}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsSettingsOpen(true)}
                        className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 text-[10.5px] font-bold flex items-center gap-1.5 shrink-0 active:scale-95 cursor-pointer"
                    >
                        <Settings className="w-3.5 h-3.5 text-cyan-500" />
                        <span>Config</span>
                    </button>
                </div>

                {/* Row 2: Compact 3-Metric Telemetry Strip */}
                <div className="grid grid-cols-3 gap-1.5">
                    <div className="min-w-0 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1">
                        <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                            Session Flow
                        </span>
                        <span className="block font-mono font-black text-[11.5px] text-cyan-600 dark:text-cyan-400 tabular-nums truncate">
                            {formatValue(totalFlow)}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={() => setActiveTab('whales')}
                        className="min-w-0 text-left rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1 active:scale-[0.98] cursor-pointer"
                    >
                        <span className="flex items-center justify-between text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400">
                            <span className="truncate">Whales</span>
                            <Eye className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                        </span>
                        <span className="block font-mono font-black text-[11.5px] text-slate-900 dark:text-white tabular-nums truncate">
                            {whaleTrades.length}{' '}
                            <span className="text-[9px] font-normal text-slate-500 dark:text-slate-400">
                                &gt;{config ? formatValue(config.whale_value) : '$500K'}
                            </span>
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsSettingsOpen(true)}
                        className="min-w-0 text-left rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-2 py-1 active:scale-[0.98] cursor-pointer"
                    >
                        <span className="block text-[8.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                            Min Block
                        </span>
                        <span className="block font-mono font-black text-[11.5px] text-slate-900 dark:text-white tabular-nums truncate">
                            {config ? formatValue(config.min_block_value) : '--'}
                        </span>
                    </button>
                </div>
            </header>

            {/* Main Viewport Body */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {/* TAB 1: LIVE BLOCK TAPE */}
                {activeTab === 'tape' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2 gap-2">
                        {/* Buy/Sell Flow Pressure Bar */}
                        <div className="shrink-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2 space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-mono font-bold">
                                <span className="text-emerald-600 dark:text-emerald-400">
                                    Buy {formatValue(buyFlow)} ({buyPct.toFixed(0)}%)
                                </span>
                                <span className="text-rose-600 dark:text-rose-400">
                                    Sell {formatValue(sellFlow)} ({(100 - buyPct).toFixed(0)}%)
                                </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden flex">
                                <div
                                    className="h-full bg-emerald-500 transition-all duration-500"
                                    style={{ width: `${buyPct}%` }}
                                />
                                <div className="h-full bg-rose-500 flex-1 transition-all duration-500" />
                            </div>
                        </div>

                        {/* Filter Pills + Symbol Search */}
                        <div className="shrink-0 flex items-center gap-1.5">
                            <div className="flex items-center gap-1 shrink-0">
                                {(['all', 'buy', 'sell', 'whale'] as const).map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setSideFilter(f)}
                                        className={`px-2 py-1.5 rounded-lg text-[9.5px] font-bold uppercase border transition-colors cursor-pointer ${
                                            sideFilter === f
                                                ? f === 'buy'
                                                    ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                                                    : f === 'sell'
                                                    ? 'bg-rose-500 text-white border-rose-500'
                                                    : f === 'whale'
                                                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                                                    : 'bg-cyan-500 text-slate-950 border-cyan-500'
                                                : 'bg-white dark:bg-[#070B14] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                        }`}
                                    >
                                        {f}
                                    </button>
                                ))}
                            </div>

                            <div className="relative flex-1 min-w-0">
                                <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={symbolQuery}
                                    onChange={(e) => setSymbolQuery(e.target.value)}
                                    placeholder="Filter..."
                                    className="w-full pl-6 pr-6 py-1.5 rounded-lg bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-900 dark:text-white outline-none focus:border-cyan-500/50"
                                />
                                {symbolQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSymbolQuery('')}
                                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                                        aria-label="Clear filter"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Live Block Tape List */}
                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain divide-y divide-slate-100 dark:divide-white/5">
                                {filteredTrades.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center p-6 text-center text-slate-500 dark:text-slate-400 gap-2">
                                        <Zap className="w-7 h-7 opacity-25 text-amber-500" />
                                        <p className="text-xs font-mono">
                                            {liveTrades.length === 0
                                                ? 'Waiting for live block trades...'
                                                : 'No trades match the active filter.'}
                                        </p>
                                    </div>
                                ) : (
                                    filteredTrades.map((trade, index) => {
                                        const isBuy = trade.side === 'buy';
                                        const widthPercent = Math.min((trade.value / maxTradeValue) * 100, 100);
                                        const timeString = new Date(trade.timestamp).toLocaleTimeString([], {
                                            hour12: false,
                                        });
                                        const tradeKey = `${trade.exchange}-${trade.symbol}-${trade.timestamp}-${trade.price}-${trade.amount}-${index}`;

                                        return (
                                            <div
                                                key={tradeKey}
                                                className={`relative px-3 py-2.5 overflow-hidden ${
                                                    index === 0 ? 'animate-flash-blue' : ''
                                                }`}
                                            >
                                                {/* Proportional Volume Bar */}
                                                <div
                                                    className={`absolute inset-y-0 left-0 pointer-events-none transition-all duration-500 ${
                                                        isBuy ? 'bg-emerald-500/10' : 'bg-rose-500/10'
                                                    }`}
                                                    style={{ width: `${widthPercent}%` }}
                                                />

                                                <div className="relative z-10 flex items-center justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                            <span
                                                                className={`font-mono font-black text-xs truncate ${
                                                                    trade.is_whale
                                                                        ? 'text-amber-600 dark:text-amber-400'
                                                                        : 'text-slate-900 dark:text-white'
                                                                }`}
                                                            >
                                                                {trade.symbol}
                                                            </span>
                                                            {trade.is_whale && (
                                                                <span className="text-[8.5px] font-mono font-extrabold px-1 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                                                    WHALE
                                                                </span>
                                                            )}
                                                            <span className="text-[9.5px] font-mono text-slate-400 shrink-0">
                                                                {timeString}
                                                            </span>
                                                        </div>
                                                        <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                                                            {trade.amount.toLocaleString()} @{' '}
                                                            <span
                                                                className={`font-bold ${
                                                                    isBuy
                                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                                        : 'text-rose-600 dark:text-rose-400'
                                                                }`}
                                                            >
                                                                ${formatPrice(trade.price)}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="text-right shrink-0 space-y-0.5">
                                                        <div className="font-mono font-black text-xs text-slate-900 dark:text-white tabular-nums">
                                                            {formatValue(trade.value)}
                                                        </div>
                                                        <span
                                                            className={`inline-block text-[8.5px] font-mono font-bold uppercase px-1.5 py-0.5 rounded-full border max-w-[78px] truncate ${
                                                                isBuy
                                                                    ? 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                                                    : 'border-rose-500/30 text-rose-600 dark:text-rose-400 bg-rose-500/10'
                                                            }`}
                                                        >
                                                            {trade.exchange}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>
                )}

                {/* TAB 2: WHALE MOVEMENTS */}
                {activeTab === 'whales' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2 gap-2">
                        <div className="shrink-0 rounded-xl bg-purple-500/10 border border-purple-500/25 p-2.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                <div className="w-8 h-8 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                                    <Shield className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                        Whale Movements
                                    </div>
                                    <div className="text-[10px] font-mono text-purple-700 dark:text-purple-300 truncate">
                                        Threshold &gt; {config ? formatValue(config.whale_value) : '$500K'}
                                    </div>
                                </div>
                            </div>
                            <div className="text-right shrink-0">
                                <div className="text-[9px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                    Whale Vol
                                </div>
                                <div className="font-mono font-black text-xs text-purple-600 dark:text-purple-400">
                                    {formatValue(whaleFlow)}
                                </div>
                            </div>
                        </div>

                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-purple-500/20 overflow-hidden flex flex-col">
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2">
                                {whaleTrades.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 p-6 gap-2">
                                        <Eye className="w-7 h-7 opacity-25 text-purple-500" />
                                        <p className="text-xs font-mono">No recent whales detected.</p>
                                    </div>
                                ) : (
                                    whaleTrades.map((trade, index) => {
                                        const isBuy = trade.side === 'buy';
                                        const tradeKey = `whale-${trade.exchange}-${trade.symbol}-${trade.timestamp}-${trade.price}-${trade.amount}-${index}`;
                                        return (
                                            <div
                                                key={tradeKey}
                                                className="flex justify-between items-center p-2.5 border-l-4 border-purple-500 bg-slate-50 dark:bg-white/[0.03] rounded-r-xl border border-slate-200/70 dark:border-white/5 gap-2"
                                            >
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                                                            {trade.symbol}
                                                        </span>
                                                        <span className="text-[8.5px] font-mono font-bold bg-purple-500/15 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded border border-purple-500/30 uppercase">
                                                            Whale Alert
                                                        </span>
                                                        <span
                                                            className={`text-[8.5px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                                                                isBuy
                                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {trade.side}
                                                        </span>
                                                    </div>
                                                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                                        {new Date(trade.timestamp).toLocaleTimeString([], { hour12: false })} •{' '}
                                                        {trade.exchange.toUpperCase()} @ ${formatPrice(trade.price)}
                                                    </p>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p className="font-mono font-black text-xs text-purple-600 dark:text-purple-400">
                                                        {formatValue(trade.value)}
                                                    </p>
                                                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                        Amt: {trade.amount.toLocaleString()}
                                                    </p>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>
                )}

                {/* TAB 3: VOLUME ANOMALIES (ALPHA) */}
                {activeTab === 'anomalies' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2 gap-2">
                        <div className="shrink-0 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-center justify-between">
                            <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                                <Activity className="w-3.5 h-3.5 text-amber-500" />
                                Volume Anomalies (Alpha)
                            </span>
                            <span className="text-[10px] font-mono font-bold text-amber-600 dark:text-amber-400">
                                {unusualVolume.length} Spikes
                            </span>
                        </div>

                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] grid grid-cols-3 text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <span>Ticker</span>
                                <span className="text-right">Vol Ratio</span>
                                <span className="text-right">Last Price</span>
                            </div>
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain divide-y divide-slate-100 dark:divide-white/5">
                                {unusualVolume.map((spike) => (
                                    <div
                                        key={spike.ticker}
                                        className={`px-3 py-2.5 grid grid-cols-3 items-center text-xs ${
                                            spike.isUpdated ? 'animate-flash-blue' : ''
                                        }`}
                                    >
                                        <span className="font-mono font-black text-slate-900 dark:text-white">
                                            {spike.ticker}
                                        </span>
                                        <span className="text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                                            {spike.volumeRatio.toFixed(1)}x
                                        </span>
                                        <span className="text-right font-mono text-slate-600 dark:text-slate-300">
                                            ${spike.lastPrice.toFixed(2)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </section>
                    </div>
                )}
            </div>

            {/* Bottom Thumb-Zone Navigation Dock */}
            <nav
                aria-label="Block Trades Navigation"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-3 gap-1">
                    {navTabs.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <div className="relative">
                                    {tab.icon}
                                    {tab.accent && (
                                        <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    )}
                                </div>
                                <span className="text-[10px] leading-none">{tab.label}</span>
                                {tab.badge !== undefined && (
                                    <span
                                        className={`absolute top-1 right-3 px-1 min-w-[15px] h-[14px] rounded-full text-[8.5px] font-mono font-bold flex items-center justify-center ${
                                            isActive
                                                ? 'bg-cyan-500 text-slate-950'
                                                : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                                        }`}
                                    >
                                        {tab.badge > 99 ? '99+' : tab.badge}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </nav>

            {/* Portaled Frosted-Glass Scanner Settings Bottom Sheet */}
            {isSettingsOpen &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                        onClick={() => setIsSettingsOpen(false)}
                    >
                        <div
                            className="w-full max-h-[82dvh] overflow-y-auto touch-pan-y overscroll-y-contain rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex justify-center -mt-1.5 pb-1">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>

                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                                        <Settings className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                                            Scanner Settings
                                        </h3>
                                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                            Block &amp; Whale Thresholds
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsSettingsOpen(false)}
                                    className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                    aria-label="Close settings"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="space-y-3">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Minimum Block Trade Value ($)
                                    </label>
                                    <input
                                        type="number"
                                        value={minBlockValueInput}
                                        onChange={(e) => setMinBlockValueInput(e.target.value)}
                                        className="w-full rounded-xl bg-slate-100 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 px-3 py-2.5 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-cyan-500/60"
                                    />
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {[10000, 25000, 50000, 100000, 250000].map((preset) => {
                                            const active = Number(minBlockValueInput) === preset;
                                            return (
                                                <button
                                                    key={preset}
                                                    type="button"
                                                    onClick={() => setMinBlockValueInput(String(preset))}
                                                    className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                                                        active
                                                            ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/45'
                                                            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                                                    }`}
                                                >
                                                    {formatValue(preset)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Whale Alert Threshold ($)
                                    </label>
                                    <input
                                        type="number"
                                        value={whaleValueInput}
                                        onChange={(e) => setWhaleValueInput(e.target.value)}
                                        className="w-full rounded-xl bg-slate-100 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 px-3 py-2.5 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-cyan-500/60"
                                    />
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {[100000, 250000, 500000, 1000000, 5000000].map((preset) => {
                                            const active = Number(whaleValueInput) === preset;
                                            return (
                                                <button
                                                    key={preset}
                                                    type="button"
                                                    onClick={() => setWhaleValueInput(String(preset))}
                                                    className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                                                        active
                                                            ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/45'
                                                            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                                                    }`}
                                                >
                                                    {formatValue(preset)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {config?.active_exchanges && config.active_exchanges.length > 0 && (
                                    <div className="p-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-1.5">
                                        <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Active Monitored Exchanges
                                        </span>
                                        <div className="flex flex-wrap gap-1">
                                            {config.active_exchanges.map((ex) => (
                                                <span
                                                    key={ex}
                                                    className="px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 text-[10px] font-mono font-bold uppercase"
                                                >
                                                    {ex}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setIsSettingsOpen(false)}
                                    disabled={isConfigLoading}
                                    className="py-2.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleSave()}
                                    disabled={isConfigLoading}
                                    className="py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-white font-bold text-xs shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-50"
                                >
                                    {isConfigLoading ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </div>
    );
};

export default MobileBlockTradesShell;
