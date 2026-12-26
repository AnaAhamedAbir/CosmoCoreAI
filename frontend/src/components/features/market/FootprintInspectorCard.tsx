import React, { useMemo } from 'react';
import { X, TrendingUp, TrendingDown, ShieldAlert, Activity } from 'lucide-react';
import type { FootprintCandleData } from './FootprintRenderer';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';

interface FootprintInspectorCardProps {
    candle: FootprintCandleData | null;
    onClose: () => void;
    compact?: boolean;
}

export const FootprintInspectorCard: React.FC<FootprintInspectorCardProps> = ({
    candle,
    onClose,
    compact = false,
}) => {
    const stats = useMemo(() => {
        if (!candle || !candle.ticks || candle.ticks.length === 0) return null;
        let totalBuy = 0;
        let totalSell = 0;
        let askImbCount = 0;
        let bidImbCount = 0;
        let stackedCount = 0;
        let hasAbsorption = false;
        let hasUnfinished = false;

        const rankedRows = [...candle.ticks]
            .map((t) => {
                totalBuy += t.askVolume;
                totalSell += t.bidVolume;
                if (t.isAskImbalance) askImbCount++;
                if (t.isBidImbalance) bidImbCount++;
                if (t.isStackedImbalance) stackedCount++;
                if (t.isAbsorption) hasAbsorption = true;
                if (t.isUnfinishedAuction) hasUnfinished = true;
                return {
                    price: t.price,
                    bid: t.bidVolume,
                    ask: t.askVolume,
                    total: t.bidVolume + t.askVolume,
                    isPoc: t.price === candle.pocPrice,
                    isAskImb: Boolean(t.isAskImbalance),
                    isBidImb: Boolean(t.isBidImbalance),
                    isAbs: Boolean(t.isAbsorption),
                };
            })
            .sort((a, b) => b.total - a.total)
            .slice(0, 3);

        const totalVol = totalBuy + totalSell;
        const buyPct = totalVol > 0 ? (totalBuy / totalVol) * 100 : 50;
        const delta = candle.totalDelta ?? totalBuy - totalSell;

        let biasLabel = 'Neutral Auction';
        let biasTone: 'bull' | 'bear' | 'neutral' = 'neutral';
        if (candle.divergenceType === 'bullish' || (hasAbsorption && delta > 0)) {
            biasLabel = hasAbsorption ? 'Bullish Absorption' : 'Bullish Divergence';
            biasTone = 'bull';
        } else if (candle.divergenceType === 'bearish' || (hasAbsorption && delta < 0)) {
            biasLabel = hasAbsorption ? 'Bearish Trap / Absorb' : 'Bearish Divergence';
            biasTone = 'bear';
        } else if (askImbCount > bidImbCount && delta > 0) {
            biasLabel = stackedCount >= 3 ? 'Strong Buy Stack' : 'Buyer Dominance';
            biasTone = 'bull';
        } else if (bidImbCount > askImbCount && delta < 0) {
            biasLabel = stackedCount >= 3 ? 'Strong Sell Stack' : 'Seller Dominance';
            biasTone = 'bear';
        }

        const timeLabel = new Date(candle.time * 1000).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });

        return {
            timeLabel,
            totalBuy,
            totalSell,
            totalVol,
            buyPct,
            delta,
            maxDelta: candle.maxDelta ?? delta,
            minDelta: candle.minDelta ?? delta,
            askImbCount,
            bidImbCount,
            stackedCount,
            hasAbsorption,
            hasUnfinished,
            rankedRows,
            biasLabel,
            biasTone,
        };
    }, [candle]);

    if (!candle || !stats) return null;

    const biasColors =
        stats.biasTone === 'bull'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
            : stats.biasTone === 'bear'
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
              : 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-400/30';

    return (
        <div
            className={`absolute z-30 right-2 ${compact ? 'bottom-9 w-[232px] bg-white dark:bg-[#161A25]' : 'bottom-10 w-[268px] bg-white/95 dark:bg-[#070b14]/95'} rounded-xl border border-slate-200 dark:border-white/15 shadow-xl pointer-events-auto p-2.5 font-mono text-[10.5px]`}
        >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Activity className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                    <span className="font-black text-slate-800 dark:text-white truncate">
                        Cluster {stats.timeLabel}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    title="Close Inspector"
                >
                    <X className="w-3.5 h-3.5" />
                </button>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-bold text-[10px] ${biasColors}`}>
                    {stats.biasTone === 'bull' && <TrendingUp className="w-3 h-3" />}
                    {stats.biasTone === 'bear' && <TrendingDown className="w-3 h-3" />}
                    {stats.biasTone === 'neutral' && <ShieldAlert className="w-3 h-3" />}
                    {stats.biasLabel}
                </span>
                {candle.pocPrice && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/35 font-black text-[10px]">
                        POC {candle.pocPrice}
                    </span>
                )}
            </div>

            {/* Buy% vs Sell% Split Bar */}
            <div className="mt-2">
                <div className="flex justify-between text-[9.5px] font-bold mb-0.5">
                    <span className="text-emerald-600 dark:text-emerald-400">
                        Buy {stats.buyPct.toFixed(0)}% ({formatCompactOrderflowNumber(stats.totalBuy)})
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                        Sell {(100 - stats.buyPct).toFixed(0)}% ({formatCompactOrderflowNumber(stats.totalSell)})
                    </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-rose-500/45 overflow-hidden flex">
                    <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.min(97, Math.max(3, stats.buyPct))}%` }}
                    />
                </div>
            </div>

            {/* Delta & Min/Max Grid */}
            <div className="grid grid-cols-3 gap-1 mt-2 text-center bg-slate-50 dark:bg-white/5 rounded-lg p-1.5 border border-slate-200/70 dark:border-white/5">
                <div>
                    <div className="text-[8.5px] text-slate-400">Delta</div>
                    <div className={`font-black ${stats.delta >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {formatCompactOrderflowNumber(stats.delta, true)}
                    </div>
                </div>
                <div>
                    <div className="text-[8.5px] text-slate-400">Max / Min Δ</div>
                    <div className="font-bold text-slate-700 dark:text-slate-200">
                        {formatCompactOrderflowNumber(stats.maxDelta, true)} / {formatCompactOrderflowNumber(stats.minDelta, true)}
                    </div>
                </div>
                <div>
                    <div className="text-[8.5px] text-slate-400">Imb (B/S)</div>
                    <div className="font-bold text-slate-700 dark:text-slate-200">
                        <span className="text-emerald-500">{stats.askImbCount}</span>
                        {' / '}
                        <span className="text-rose-500">{stats.bidImbCount}</span>
                    </div>
                </div>
            </div>

            {/* Top 3 Volume Nodes */}
            <div className="mt-2 space-y-0.5">
                <div className="text-[9px] text-slate-400 uppercase font-bold">Top Volume Nodes</div>
                {stats.rankedRows.map((row) => (
                    <div
                        key={row.price}
                        className="flex items-center justify-between text-[9.5px] px-1.5 py-0.5 rounded bg-slate-50/80 dark:bg-white/[0.03]"
                    >
                        <span className={`font-bold ${row.isPoc ? 'text-amber-500' : 'text-slate-600 dark:text-slate-300'}`}>
                            {row.price} {row.isPoc ? '★POC' : ''}
                        </span>
                        <span>
                            <span className="text-rose-500">{formatCompactOrderflowNumber(row.bid)}</span>
                            <span className="text-slate-400 mx-1">×</span>
                            <span className="text-emerald-500">{formatCompactOrderflowNumber(row.ask)}</span>
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};
