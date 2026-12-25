import React, { useEffect, useRef, useState } from 'react';
import { Activity, TrendingUp, TrendingDown } from 'lucide-react';
import { motion } from 'framer-motion';
import { isThermalGuardActive } from '@/utils/deviceProfile';

interface LiveMarketPulseProps {
    symbol: string;
    exchange: string;
}

const resolveWsHost = (): string => {
    const rawApiUrl = import.meta.env.VITE_API_URL;
    if (rawApiUrl) {
        try {
            return new URL(rawApiUrl, window.location.origin).host;
        } catch {
            // Fall back to current location host
        }
    }
    return window.location.host;
};

const LiveMarketPulse: React.FC<LiveMarketPulseProps> = ({ symbol, exchange }) => {
    const [price, setPrice] = useState<number | null>(null);
    const [prevPrice, setPrevPrice] = useState<number | null>(null);
    const [change, setChange] = useState<number>(0);
    const [volume, setVolume] = useState<number>(0);
    const [isPulsing, setIsPulsing] = useState(false);
    const latestPriceRef = useRef<number | null>(null);
    const lastFlushRef = useRef<number>(0);
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        let ws: WebSocket | null = null;
        let isMounted = true;
        let pulseTimer: ReturnType<typeof setTimeout> | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let reconnectAttempt = 0;

        latestPriceRef.current = null;
        setPrice(null);
        setPrevPrice(null);
        setChange(0);
        setVolume(0);

        const host = resolveWsHost();
        const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const encodedSymbol = encodeURIComponent(symbol);
        const wsUrl = `${wsProtocol}//${host}/ws/market-data/${encodedSymbol}`;

        const connect = () => {
            if (!isMounted) return;
            try {
                ws = new WebSocket(wsUrl);

                ws.onopen = () => {
                    reconnectAttempt = 0;
                };

                ws.onmessage = (event) => {
                    if (!isMounted) return;
                    if (isThermalGuardActive()) {
                        if (typeof document !== 'undefined' && document.hidden) return;
                        const now = Date.now();
                        if (now - lastFlushRef.current < 1000) return;
                        lastFlushRef.current = now;
                    }
                    try {
                        const payload = JSON.parse(event.data);
                        // Unified format: { "type": "ticker", "data": {...} }
                        if (payload && payload.type === 'ticker' && payload.data) {
                            const data = payload.data;
                            const newPrice = parseFloat(data.price);
                            if (!Number.isFinite(newPrice)) return;

                            const previous = latestPriceRef.current;
                            latestPriceRef.current = newPrice;
                            setPrevPrice(previous);
                            setPrice(newPrice);

                            const nextChange = parseFloat(data.changePercent ?? 0);
                            const nextVol = parseFloat(data.volume ?? 0);
                            setChange(Number.isFinite(nextChange) ? nextChange : 0);
                            setVolume(Number.isFinite(nextVol) ? nextVol : 0);

                            if (!isThermalGuardActive()) {
                                setIsPulsing(true);
                                if (pulseTimer) clearTimeout(pulseTimer);
                                pulseTimer = setTimeout(() => {
                                    if (isMounted) setIsPulsing(false);
                                }, 150);
                            }
                        }
                    } catch {
                        // Ignore malformed WS frames
                    }
                };

                ws.onerror = () => {
                    console.warn(`WebSocket error for ${symbol}`);
                };

                ws.onclose = () => {
                    if (!isMounted) return;
                    if (reconnectAttempt < 5) {
                        const backoffMs = Math.min(15000, 1500 * Math.pow(2, reconnectAttempt));
                        reconnectAttempt += 1;
                        reconnectTimer = setTimeout(connect, backoffMs);
                    }
                };
            } catch (e) {
                console.error(e);
            }
        };

        connect();

        return () => {
            isMounted = false;
            if (pulseTimer) clearTimeout(pulseTimer);
            if (reconnectTimer) clearTimeout(reconnectTimer);
            if (ws) {
                ws.onclose = null;
                ws.close();
            }
        };
    }, [symbol]);

    const isUp = change >= 0;
    const priceColor = !prevPrice || !price ? 'text-slate-900 dark:text-white' : price >= prevPrice ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400';

    return (
        <div className="min-w-0 bg-white dark:bg-[#070B14] border border-slate-200 dark:border-slate-800/90 rounded-xl p-3 flex flex-col justify-center min-h-[76px] relative overflow-hidden group transition-colors hover:border-cyan-500/35 shadow-sm">
            <div className="flex items-center justify-between gap-2 z-10">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Activity className={`w-4 h-4 shrink-0 ${isPulsing ? 'text-cyan-600 dark:text-cyan-400 opacity-100' : 'text-slate-400 dark:text-slate-500 opacity-75 dark:opacity-50'} transition-all`} />
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-400 truncate">Live Pulse</span>
                    <span
                        className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-white/10 shrink-0"
                        title={`Spot reference feed (${exchange ? `${exchange.toUpperCase()} selected` : 'Binance'})`}
                    >
                        {exchange ? exchange.toUpperCase() : 'SPOT'}
                    </span>
                </div>
                
                <div className={`shrink-0 whitespace-nowrap flex items-center gap-1 text-[10px] font-bold ${isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'} bg-slate-100 dark:bg-black/50 px-2 py-0.5 rounded-full border border-slate-200 dark:border-white/5`}>
                    {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                    {Math.abs(change).toFixed(2)}%
                </div>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 mt-1.5 z-10">
                {thermalGuard ? (
                    <div className={`text-lg sm:text-xl font-black font-mono tracking-tight leading-tight whitespace-nowrap ${priceColor}`}>
                        {price ? `$${price > 10 ? price.toFixed(2) : price.toFixed(4)}` : 'Connecting...'}
                    </div>
                ) : (
                    <motion.div 
                        key={price}
                        initial={{ opacity: 0.8, y: -2 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`text-lg sm:text-xl font-black font-mono tracking-tight leading-tight whitespace-nowrap ${priceColor} dark:drop-shadow-[0_0_8px_rgba(255,255,255,0.1)]`}
                    >
                        {price ? `$${price > 10 ? price.toFixed(2) : price.toFixed(4)}` : 'Connecting...'}
                    </motion.div>
                )}

                {volume > 0 && (
                    <div className="text-[9px] font-mono text-slate-600 dark:text-slate-500 font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
                        Vol: {volume > 1000000 ? (volume / 1000000).toFixed(2) + 'M' : volume > 1000 ? (volume / 1000).toFixed(2) + 'K' : volume.toFixed(0)}
                    </div>
                )}
            </div>
        </div>
    );
};

export default LiveMarketPulse;
