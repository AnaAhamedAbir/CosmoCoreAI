import React, { useState, useEffect } from 'react';
import Card from "@/components/common/Card";
import Button from "@/components/common/Button";
import { ExternalLink, RefreshCw, Wallet, Radio, Anchor, Zap } from 'lucide-react';
import apiClient from '@/services/client';

interface WhaleAlert {
    hash?: string;
    symbol: string;
    volume: number;
    price: number;
    usd_value?: number;
    side?: 'buy' | 'sell' | string;
    timestamp: string;
    exchange: string;
}

export const WhaleActivityWidget: React.FC = React.memo(() => {
    const [threshold, setThreshold] = useState<number>(10); // in Millions
    const [alerts, setAlerts] = useState<WhaleAlert[]>([]);
    const [updating, setUpdating] = useState(false);

    useEffect(() => {
        fetchData();
        const interval = setInterval(() => {
            if (typeof document === 'undefined' || !document.hidden) {
                fetchData();
            }
        }, 30000);
        return () => clearInterval(interval);
    }, []);

    const fetchData = async () => {
        try {
            const tRes = await apiClient.get('/whale-alerts/threshold');
            if (tRes.data.threshold) {
                setThreshold(tRes.data.threshold / 1_000_000);
            }
            const aRes = await apiClient.get('/whale-alerts/recent');
            setAlerts(aRes.data);
        } catch (error) {
            console.error("Failed to fetch whale data", error);
        }
    };

    const handleUpdateThreshold = async () => {
        setUpdating(true);
        try {
            await apiClient.post('/whale-alerts/threshold', {
                amount_usd: threshold * 1_000_000
            });
            await fetchData();
        } catch (error) {
            console.error("Failed to update threshold", error);
        } finally {
            setUpdating(false);
        }
    };

    const formatCurrency = (val: number) => {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            notation: 'compact',
            maximumFractionDigits: 1
        }).format(val);
    };

    return (
        <Card className="w-full h-[380px] !p-0 border border-slate-200 dark:border-white/10 bg-white dark:bg-[#070b14] shadow-sm overflow-hidden relative group">
            {/* Header */}
            <div className="relative px-5 py-4 border-b border-slate-200 dark:border-white/5 flex justify-between items-center bg-slate-50 dark:bg-white/[0.02]">
                <div className="flex items-center gap-3">
                    <div className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 shadow-[0_0_15px_rgba(59,130,246,0.15)]">
                        <Anchor className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-wide uppercase">Whale Watch</h3>
                        <div className="flex items-center gap-1.5 text-[10px] text-blue-600 dark:text-blue-300 font-mono">
                            <Radio className="h-3 w-3" /> ON-CHAIN RADAR
                        </div>
                    </div>
                </div>
                <div className="flex flex-col items-end">
                    <span className="flex items-center gap-1.5">
                        <span className="relative flex h-2 w-2">
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500 cosmo-live-dot"></span>
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tracking-wider">LIVE</span>
                    </span>
                    <span className="text-[9px] text-slate-500 dark:text-slate-600 mt-0.5">Threshold: ${threshold}M</span>
                </div>
            </div>

            <div className="p-5 flex flex-col h-[calc(100%-65px)]">

                {/* Controls - Compact */}
                <div className="flex items-center gap-2 mb-4 p-2 bg-slate-100/80 dark:bg-[#050505]/60 rounded-lg border border-slate-200 dark:border-[#1F1F1F]/50">
                    <div className="flex-1 flex items-center gap-2 pl-2">
                        <label className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Min Value:</label>
                        <div className="flex items-center">
                            <span className="text-blue-600 dark:text-blue-400 font-bold text-sm">$</span>
                            <input
                                type="number"
                                value={threshold}
                                onChange={(e) => setThreshold(parseFloat(e.target.value))}
                                className="h-6 bg-transparent border-b border-slate-300 dark:border-[#1F1F1F] text-slate-900 dark:text-slate-200 w-12 text-sm text-center focus:outline-none focus:border-blue-500 mx-1"
                            />
                            <span className="text-xs text-slate-500 font-bold">M</span>
                        </div>
                    </div>
                    <Button
                        onClick={handleUpdateThreshold}
                        disabled={updating}
                        className="bg-blue-600/10 hover:bg-blue-600/20 dark:bg-blue-600/20 dark:hover:bg-blue-600/40 text-blue-600 dark:text-blue-400 border border-blue-500/30 h-7 px-3 text-xs rounded-md transition-all"
                    >
                        {updating ? <RefreshCw className="h-3 w-3 animate-spin" /> : "Update"}
                    </Button>
                </div>

                {/* Alerts List */}
                <div className="flex-1 overflow-hidden flex flex-col">
                    <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                        <Zap className="h-3 w-3" /> Detected Movements
                    </h3>

                    <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700 scrollbar-track-transparent">
                        {alerts.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-500/70 dark:text-slate-600/50 text-xs gap-2">
                                <Wallet className="h-8 w-8 opacity-30 dark:opacity-20" />
                                <span>No whales &gt; ${threshold}M</span>
                            </div>
                        ) : (
                            alerts.map((alert, idx) => (
                                <div key={idx} className="group/item relative flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-[#141414]/60 bg-slate-50/70 dark:bg-[#050505]/40 hover:bg-slate-100 dark:hover:bg-[#0A0A0A] hover:border-blue-500/30 hover:shadow-[0_0_15px_rgba(59,130,246,0.1)] transition-all duration-200">
                                    <div className="flex items-start gap-3">
                                        <div className="p-1.5 rounded bg-blue-500/10 border border-blue-500/20 mt-0.5">
                                            <Wallet className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                {alert.volume.toFixed(2)} <span className="text-slate-500 font-normal">{alert.symbol}</span>
                                                {alert.side && (
                                                    <span
                                                        className={`px-1.5 py-0.2 rounded text-[9px] font-mono uppercase font-black ${
                                                            alert.side.toLowerCase() === 'sell'
                                                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                        }`}
                                                    >
                                                        {alert.side.toUpperCase()}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[9px] text-slate-500 mt-0.5 uppercase tracking-wide font-mono">
                                                {alert.exchange} • {new Date(alert.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="text-right flex flex-col items-end">
                                        <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-300">
                                            {formatCurrency(alert.usd_value || alert.price * alert.volume)}
                                        </span>
                                        <a
                                            href={
                                                alert.hash
                                                    ? `https://etherscan.io/tx/${alert.hash}`
                                                    : `https://www.binance.com/en/trade/${alert.symbol.replace('/', '_')}`
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[9px] text-slate-500 dark:text-slate-600 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 mt-0.5 transition-colors group-hover/item:text-blue-600/80 dark:group-hover/item:text-blue-400/80"
                                        >
                                            {alert.hash ? 'View Tx' : 'Inspect Pair'} <ExternalLink className="h-2 w-2" />
                                        </a>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </Card>
    );
});
