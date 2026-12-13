import React, { useEffect, useState } from 'react';
import { Cpu, Flame, Layers } from 'lucide-react';
import { OnChainMetric } from '../../../types/on_chain';
import { isThermalGuardActive } from '@/utils/deviceProfile';

interface ExtendedOnChainMetric extends OnChainMetric {
    depth_source?: string;
    telemetry?: {
        symbol?: string;
        bitcoin?: {
            available?: boolean;
            fastest_fee_sat_vb?: number;
            unconfirmed_txs?: number;
            hash_rate_eh_s?: number;
            congestion_status?: string;
        };
        ethereum_gas?: {
            available?: boolean;
            safe_gwei?: number;
            propose_gwei?: number;
            fast_gwei?: number;
            activity_regime?: string;
            source?: string;
        };
        defi_liquidity?: {
            available?: boolean;
            active_chain?: string;
            active_chain_tvl_usd?: number;
            total_defi_tvl_usd?: number;
            total_stablecoin_mcap_usd?: number;
            stablecoin_change_7d_usd?: number;
            stablecoin_change_7d_pct?: number;
            dry_powder_signal?: string;
        };
    };
}

const formatCompactUsd = (val?: number) => {
    if (!val || isNaN(val)) return '--';
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
    return `${sign}$${abs.toLocaleString()}`;
};

const OnChainLiquidityWidget: React.FC<{ symbol: string }> = React.memo(({ symbol }) => {
    const thermalGuard = isThermalGuardActive();
    const [data, setData] = useState<ExtendedOnChainMetric | null>(null);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        const fetchData = async () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            try {
                const baseSymbol = symbol.includes('/') ? symbol.split('/')[0] : symbol;
                const response = await fetch(
                    `${import.meta.env.VITE_API_URL || ''}/api/v1/on-chain/${baseSymbol}`
                );
                if (response.ok) {
                    const result = await response.json();
                    setData(result);
                }
            } catch (error) {
                console.error('Failed to fetch on-chain metrics', error);
            } finally {
                setLoading(false);
            }
        };

        fetchData();
        const interval = setInterval(fetchData, thermalGuard ? 45000 : 30000);
        return () => clearInterval(interval);
    }, [symbol, thermalGuard]);

    if (loading && !data) {
        return (
            <div className="animate-pulse h-56 bg-slate-100 dark:bg-[#070b14] rounded-2xl border border-slate-200 dark:border-white/10" />
        );
    }

    const inflowVol = Number(data?.exchange_inflow_volume || 0);
    const outflowVol = Number(data?.exchange_outflow_volume || 0);
    const netStatus = data?.net_flow_status || 'Balanced Flow';
    const totalVol = inflowVol + outflowVol;
    const inflowPct = totalVol > 0 ? (inflowVol / totalVol) * 100 : 50;

    const isBullish = netStatus === 'Strong Buying Pressure' || outflowVol > inflowVol;
    const isBearish = netStatus === 'High Sell Pressure' || inflowVol > outflowVol;

    const btc = data?.telemetry?.bitcoin;
    const ethGas = data?.telemetry?.ethereum_gas;
    const defi = data?.telemetry?.defi_liquidity;

    return (
        <div className="bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-5 rounded-2xl shadow-sm flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-2">
                <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white">
                        On-Chain &amp; Liquidity Depth ({symbol.split('/')[0]})
                    </h3>
                    <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                        L2 Orderbook Depth • BTC Mempool • ETH Gas • DeFiLlama Dry Powder
                    </p>
                </div>
                <span
                    className={`text-[10px] font-mono font-black uppercase px-2.5 py-1 rounded-lg border shrink-0 ${
                        isBullish
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                            : isBearish
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
                              : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-white/10'
                    }`}
                >
                    {netStatus}
                </span>
            </div>

            {/* CEX L2 Resting Liquidity Bar */}
            <div className="space-y-2">
                <div className="flex justify-between text-xs font-mono">
                    <span className="text-slate-500 dark:text-gray-400">
                        Ask Wall (Sell):{' '}
                        <strong className="text-rose-600 dark:text-rose-400">${inflowVol.toFixed(2)}M</strong>
                    </span>
                    <span className="text-slate-500 dark:text-gray-400">
                        Bid Wall (Buy):{' '}
                        <strong className="text-emerald-600 dark:text-emerald-400">${outflowVol.toFixed(2)}M</strong>
                    </span>
                </div>

                <div className="h-2.5 bg-slate-200 dark:bg-[#050811] rounded-full overflow-hidden flex relative border border-slate-200 dark:border-white/10">
                    <div
                        className="h-full bg-gradient-to-r from-rose-600 to-rose-400"
                        style={{ width: `${inflowPct}%` }}
                    />
                    <div
                        className="h-full bg-gradient-to-r from-emerald-400 to-emerald-600"
                        style={{ width: `${100 - inflowPct}%` }}
                    />
                    <div className="absolute top-0 bottom-0 w-0.5 bg-white/60 left-1/2" />
                </div>
            </div>

            {/* Real Multi-Chain Telemetry Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                    <div className="flex items-center gap-1 text-[9.5px] uppercase text-amber-600 dark:text-amber-400 font-bold mb-1">
                        <Cpu className="w-3 h-3" /> BTC Mempool
                    </div>
                    <div className="text-xs font-black text-slate-900 dark:text-white">
                        {btc?.available ? `${btc.fastest_fee_sat_vb} sat/vB` : '--'}
                    </div>
                    <div className="text-[9.5px] text-slate-500 dark:text-gray-400 truncate">
                        {btc?.available
                            ? `${(btc.unconfirmed_txs || 0).toLocaleString()} unconf • ${btc.hash_rate_eh_s || 0} EH/s`
                            : 'Blockchain.com'}
                    </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                    <div className="flex items-center gap-1 text-[9.5px] uppercase text-indigo-600 dark:text-indigo-400 font-bold mb-1">
                        <Flame className="w-3 h-3" /> ETH Gas Gwei
                    </div>
                    <div className="text-xs font-black text-slate-900 dark:text-white">
                        {ethGas?.available ? `${ethGas.propose_gwei} Gwei` : '--'}
                    </div>
                    <div className="text-[9.5px] text-slate-500 dark:text-gray-400 truncate">
                        {ethGas?.available
                            ? `Safe ${ethGas.safe_gwei} • Fast ${ethGas.fast_gwei}`
                            : 'Gas Oracle'}
                    </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10">
                    <div className="flex items-center gap-1 text-[9.5px] uppercase text-emerald-600 dark:text-emerald-400 font-bold mb-1">
                        <Layers className="w-3 h-3" /> Stablecoin 7d
                    </div>
                    <div
                        className={`text-xs font-black ${
                            (defi?.stablecoin_change_7d_pct ?? 0) >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                        }`}
                    >
                        {defi?.available
                            ? `${(defi.stablecoin_change_7d_pct ?? 0) >= 0 ? '+' : ''}${defi.stablecoin_change_7d_pct}% (${formatCompactUsd(defi.stablecoin_change_7d_usd)})`
                            : '--'}
                    </div>
                    <div className="text-[9.5px] text-slate-500 dark:text-gray-400 truncate">
                        {defi?.available
                            ? `${defi.active_chain} TVL ${formatCompactUsd(defi.active_chain_tvl_usd)}`
                            : 'DeFiLlama'}
                    </div>
                </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-white/5 text-[10px] font-mono text-slate-400 flex flex-wrap justify-between gap-1">
                <span>Sources: Binance L2 • Blockchain.com • Mempool.space • DeFiLlama</span>
                <span>
                    Updated:{' '}
                    {data?.timestamp ? new Date(data.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Live'}
                </span>
            </div>
        </div>
    );
});

export default OnChainLiquidityWidget;
