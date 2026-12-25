import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { createChart, IChartApi, ISeriesApi, Time, CandlestickSeries, HistogramSeries, LineSeries } from 'lightweight-charts';
import { X, Maximize2, Minimize2, Activity } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

interface DatasetVisualizerModalProps {
    isOpen: boolean;
    onClose: () => void;
    symbol: string;
}

const normalizeSymbolKey = (sym?: string | null): string => {
    if (!sym) return '';
    return String(sym).split(':')[0].replace(/[/\-_\s]/g, '').toUpperCase();
};

const parseEpochSeconds = (rawTs: unknown): number | null => {
    if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
        return rawTs > 1e12 ? rawTs / 1000 : rawTs;
    }
    if (typeof rawTs === 'string' && rawTs.trim()) {
        const asNum = Number(rawTs);
        if (Number.isFinite(asNum)) {
            return asNum > 1e12 ? asNum / 1000 : asNum;
        }
        const parsed = Date.parse(rawTs);
        if (Number.isFinite(parsed)) return parsed / 1000;
    }
    return null;
};

export const DatasetVisualizerModal: React.FC<DatasetVisualizerModalProps> = ({
    isOpen,
    onClose,
    symbol
}) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
    const histogramSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
    const tpSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const slSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
    const lastTickTimeRef = useRef<number>(0);
    
    const [isExpanded, setIsExpanded] = useState(false);
    const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
    const [stats, setStats] = useState({ rows: 0, lastPrice: 0, type: 'Waiting for data...' });
    const wsRef = useRef<WebSocket | null>(null);
    const { theme } = useTheme();
    const { isPhoneMobileUI } = useDeviceProfile();
    const isDark = theme === 'dark';

    // Update chart options dynamically when theme changes
    useEffect(() => {
        if (!chartRef.current) return;
        chartRef.current.applyOptions({
            layout: {
                textColor: isDark ? '#9CA3AF' : '#475569',
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.7)' },
                horzLines: { color: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.7)' },
            },
            timeScale: {
                borderColor: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.9)',
            },
            rightPriceScale: {
                borderColor: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.9)',
            },
        });
    }, [isDark, isOpen]);

    // Initialize chart
    useEffect(() => {
        if (!isOpen || !chartContainerRef.current) return;

        const handleResize = () => {
            if (chartContainerRef.current && chartRef.current) {
                chartRef.current.applyOptions({ 
                    width: chartContainerRef.current.clientWidth,
                    height: chartContainerRef.current.clientHeight 
                });
            }
        };

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { color: 'transparent' },
                textColor: isDark ? '#9CA3AF' : '#475569',
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.7)' },
                horzLines: { color: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.7)' },
            },
            timeScale: {
                timeVisible: true,
                secondsVisible: true,
                borderColor: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.9)',
            },
            rightPriceScale: {
                borderColor: isDark ? 'rgba(31, 41, 55, 0.5)' : 'rgba(203, 213, 225, 0.9)',
            },
            crosshair: {
                mode: 0,
            }
        });

        const candleSeries = chart.addSeries(CandlestickSeries, {
            upColor: '#10B981',
            downColor: '#EF4444',
            borderVisible: false,
            wickUpColor: '#10B981',
            wickDownColor: '#EF4444',
        });

        const histogramSeries = chart.addSeries(HistogramSeries, {
            color: '#3B82F6',
            priceFormat: {
                type: 'volume',
            },
            priceScaleId: 'histogram_scale',
        });
        
        const tpSeries = chart.addSeries(LineSeries, {
            color: 'rgba(16, 185, 129, 0.6)',
            lineWidth: 1,
            lineStyle: 2, // Dashed
            crosshairMarkerVisible: false,
            lastValueVisible: false,
        });

        const slSeries = chart.addSeries(LineSeries, {
            color: 'rgba(239, 68, 68, 0.6)',
            lineWidth: 1,
            lineStyle: 2, // Dashed
            crosshairMarkerVisible: false,
            lastValueVisible: false,
        });
        
        chart.priceScale('histogram_scale').applyOptions({
            scaleMargins: {
                top: 0.8,
                bottom: 0,
            },
        });

        chartRef.current = chart;
        candleSeriesRef.current = candleSeries;
        histogramSeriesRef.current = histogramSeries;
        tpSeriesRef.current = tpSeries as any;
        slSeriesRef.current = slSeries as any;

        window.addEventListener('resize', handleResize);
        
        // Let it layout first, then resize
        const resizeTimer = window.setTimeout(handleResize, 100);

        return () => {
            window.clearTimeout(resizeTimer);
            window.removeEventListener('resize', handleResize);
            chart.remove();
            chartRef.current = null;
            candleSeriesRef.current = null;
            histogramSeriesRef.current = null;
            tpSeriesRef.current = null;
            slSeriesRef.current = null;
            lastTickTimeRef.current = 0;
        };
    }, [isOpen, isExpanded]);

    // WebSocket Connection
    useEffect(() => {
        if (!isOpen) {
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            return;
        }

        let cancelled = false;
        const targetSymbolKey = normalizeSymbolKey(symbol);

        const connectWs = async () => {
            setConnectionStatus('connecting');
            const baseOverride = import.meta.env.VITE_WS_URL
                ? String(import.meta.env.VITE_WS_URL).replace(/\/api\/v1\/?$/, '')
                : undefined;
            const wsUrl = await buildAuthenticatedWsUrl('/api/v1/model-training/ws/training-visualizer', baseOverride);
            if (cancelled) return;
            if (!wsUrl) {
                setConnectionStatus('disconnected');
                return;
            }
            const ws = new WebSocket(wsUrl);
            if (cancelled) {
                ws.close();
                return;
            }
            wsRef.current = ws;
            
            ws.onopen = () => {
                if (cancelled) return;
                setConnectionStatus('connected');
                setStats(s => ({ ...s, type: 'Listening for Live Ticks...' }));
            };

            ws.onmessage = (event) => {
                if (cancelled) return;
                try {
                    let parsed: any = JSON.parse(event.data);
                    // Defensive unwrap in case a double-JSON-encoded string frame arrives
                    if (typeof parsed === 'string') {
                        parsed = JSON.parse(parsed);
                    }
                    const data = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object' && !parsed.type
                        ? parsed.data
                        : parsed;
                    if (!data || typeof data !== 'object') return;

                    const matchesSymbol =
                        !data.symbol || normalizeSymbolKey(data.symbol) === targetSymbolKey;
                    if (!matchesSymbol) return;
                    
                    if (data.type === 'live_tick' || data.type === 'hybrid_deep_tick') {
                        const rawTs = parseEpochSeconds(data.timestamp) ?? Date.now() / 1000;
                        const tsSec = Math.max(Math.floor(rawTs), lastTickTimeRef.current);
                        lastTickTimeRef.current = tsSec;
                        const ts = tsSec as Time;
                        const price = Number(data.Close ?? data.close ?? data.price);
                        if (!Number.isFinite(price)) return;
                        
                        if (candleSeriesRef.current) {
                            candleSeriesRef.current.update({
                                time: ts,
                                open: price,
                                high: price,
                                low: price,
                                close: price
                            });
                        }
                        
                        if (histogramSeriesRef.current) {
                            const obiVal = Number(data.obi);
                            const qtyVal = Number(data.qty);
                            if (Number.isFinite(obiVal)) {
                                histogramSeriesRef.current.update({
                                    time: ts,
                                    value: obiVal,
                                    color: obiVal > 0.5 ? 'rgba(16, 185, 129, 0.5)' : 'rgba(239, 68, 68, 0.5)'
                                });
                            } else if (Number.isFinite(qtyVal)) {
                                const isSell = String(data.side || '').toLowerCase() === 'sell';
                                histogramSeriesRef.current.update({
                                    time: ts,
                                    value: qtyVal,
                                    color: isSell ? 'rgba(239, 68, 68, 0.55)' : 'rgba(16, 185, 129, 0.55)'
                                });
                            }
                        }

                        setStats(prev => ({
                            rows: prev.rows + 1,
                            lastPrice: price,
                            type: data.type === 'hybrid_deep_tick' ? 'Hybrid Deep Streaming...' : 'Live Scraping...'
                        }));
                    }
                    else if (data.type === 'final_dataset' && Array.isArray(data.data)) {
                        setStats(s => ({ ...s, type: 'Final Merged Dataset Rendered!' }));
                        
                        if (!candleSeriesRef.current || !histogramSeriesRef.current) return;
                        
                        // Parse, sort ascending, and deduplicate timestamps before setData()
                        const candleMap = new Map<number, { time: Time; open: number; high: number; low: number; close: number }>();
                        const histMap = new Map<number, { time: Time; value: number; color: string }>();
                        const tpMap = new Map<number, { time: Time; value: number }>();
                        const slMap = new Map<number, { time: Time; value: number }>();
                        
                        for (const row of data.data) {
                            const rawTs = parseEpochSeconds(row?.timestamp);
                            const closeVal = Number(row?.Close ?? row?.close ?? row?.price);
                            if (rawTs === null || !Number.isFinite(closeVal)) continue;
                            const tsSec = Math.floor(rawTs);
                            const ts = tsSec as Time;

                            const openVal = Number(row?.Open ?? row?.open);
                            const highVal = Number(row?.High ?? row?.high);
                            const lowVal = Number(row?.Low ?? row?.low);
                            candleMap.set(tsSec, {
                                time: ts,
                                open: Number.isFinite(openVal) ? openVal : closeVal,
                                high: Number.isFinite(highVal) ? highVal : closeVal,
                                low: Number.isFinite(lowVal) ? lowVal : closeVal,
                                close: closeVal
                            });
                            
                            const featureRaw = Number(row?.RSI ?? row?.Spread ?? row?.spread ?? row?.obi ?? 0);
                            const featureVal = Number.isFinite(featureRaw) ? featureRaw : 0;
                            histMap.set(tsSec, {
                                time: ts,
                                value: featureVal,
                                color: featureVal > 50 ? 'rgba(16, 185, 129, 0.8)' : 'rgba(59, 130, 246, 0.8)'
                            });

                            const targetTp = Number(row?.Target_TP);
                            if (row?.Target_TP !== undefined && row?.Target_TP !== null && Number.isFinite(targetTp)) {
                                tpMap.set(tsSec, {
                                    time: ts,
                                    value: closeVal + targetTp
                                });
                            }
                            const targetSl = Number(row?.Target_SL);
                            if (row?.Target_SL !== undefined && row?.Target_SL !== null && Number.isFinite(targetSl)) {
                                slMap.set(tsSec, {
                                    time: ts,
                                    value: closeVal - targetSl
                                });
                            }
                        }

                        const sortedKeys = Array.from(candleMap.keys()).sort((a, b) => a - b);
                        const candleData = sortedKeys.map((k) => candleMap.get(k)!);
                        const histData = sortedKeys.filter((k) => histMap.has(k)).map((k) => histMap.get(k)!);
                        const tpData = sortedKeys.filter((k) => tpMap.has(k)).map((k) => tpMap.get(k)!);
                        const slData = sortedKeys.filter((k) => slMap.has(k)).map((k) => slMap.get(k)!);

                        if (sortedKeys.length > 0) {
                            lastTickTimeRef.current = sortedKeys[sortedKeys.length - 1];
                        }
                        
                        candleSeriesRef.current.setData(candleData);
                        histogramSeriesRef.current.setData(histData);
                        
                        if (tpSeriesRef.current && tpData.length > 0) {
                            tpSeriesRef.current.setData(tpData);
                        }
                        if (slSeriesRef.current && slData.length > 0) {
                            slSeriesRef.current.setData(slData);
                        }
                        
                        if (chartRef.current) {
                            chartRef.current.timeScale().fitContent();
                        }
                    }
                } catch (e) {
                    console.error("Error parsing WS message in visualizer", e);
                }
            };

            ws.onclose = () => {
                if (!cancelled) {
                    setConnectionStatus('disconnected');
                }
            };
        };

        connectWs();

        return () => {
            cancelled = true;
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
        };
    }, [isOpen, symbol]);

    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, y: 50, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 50, scale: 0.95 }}
                className={`fixed z-[99992] bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 shadow-2xl overflow-hidden flex flex-col ${
                    isPhoneMobileUI
                        ? isExpanded
                            ? 'inset-2 rounded-2xl cosmo-phone-glass-sheet'
                            : 'inset-x-2 bottom-2 h-[66dvh] rounded-2xl cosmo-phone-glass-sheet'
                        : isExpanded 
                            ? 'inset-4 rounded-xl' 
                            : 'bottom-6 right-6 w-[500px] h-[350px] rounded-lg'
                }`}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-2 bg-slate-100 dark:bg-gray-800 border-b border-slate-200 dark:border-gray-700 select-none">
                    <div className="flex items-center gap-2">
                        <Activity className={`w-4 h-4 ${connectionStatus === 'connected' ? 'text-emerald-600 dark:text-green-400 animate-pulse' : 'text-slate-400 dark:text-gray-500'}`} />
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Dataset Visualizer <span className="text-slate-500 dark:text-gray-400 font-normal">({symbol})</span>
                        </h3>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-blue-700 dark:text-blue-400 mr-2 bg-blue-100 dark:bg-blue-900/30 px-2 py-0.5 rounded">
                            {stats.type}
                        </span>
                        <button 
                            onClick={() => setIsExpanded(!isExpanded)}
                            className="p-1 hover:bg-slate-200 dark:hover:bg-gray-700 rounded text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                            {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                        </button>
                        <button 
                            onClick={onClose}
                            className="p-1 hover:bg-red-500/15 dark:hover:bg-red-500/20 rounded text-slate-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Stats Bar */}
                <div className="flex px-4 py-1.5 bg-slate-50 dark:bg-gray-800/50 border-b border-slate-200 dark:border-gray-700 gap-4 text-xs">
                    <div className="flex flex-col">
                        <span className="text-slate-500 dark:text-gray-500">Rows Scraped</span>
                        <span className="font-mono text-slate-900 dark:text-white">{stats.rows}</span>
                    </div>
                    <div className="flex flex-col">
                        <span className="text-slate-500 dark:text-gray-500">Last Price</span>
                        <span className="font-mono text-emerald-600 dark:text-green-400">
                            {Number.isFinite(stats.lastPrice) ? stats.lastPrice.toFixed(4) : '0.0000'}
                        </span>
                    </div>
                </div>

                {/* Chart Container */}
                <div className="flex-1 relative bg-white dark:bg-[#131722]">
                    <div ref={chartContainerRef} className="absolute inset-0" />
                </div>
            </motion.div>
        </AnimatePresence>,
        document.body
    );
};
