import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    CandlestickSeries,
    createChart,
    createSeriesMarkers,
    IChartApi,
    IPriceLine,
    ISeriesApi,
} from 'lightweight-charts';
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip } from 'recharts';
import {
    Activity,
    Bell,
    BellOff,
    Check,
    ChevronDown,
    Crosshair,
    Download,
    Flame,
    Gauge,
    Layers,
    Magnet,
    Maximize2,
    Minimize2,
    Search,
    ShieldAlert,
    Skull,
    X,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useBotStore } from '@/store/botStore';
import { useUIStore } from '@/store/uiStore';
import type { MarketPair } from '@/hooks/useCCXTMarkets';
import type { GodModeState, LiquidationPoolHorizon } from '@/hooks/useGodModeData';
import {
    type AggregatedStats,
    type CldData,
    type LiquidationEvent,
    normalizePairSymbol,
} from '@/hooks/useLiquidationWebSocket';
import { loadTradingViewScript } from '@/utils/tradingViewLoader';
import { marketDepthService } from '@/services/marketDepthService';
import { calculateGodModeSignal } from '@/utils/godModeSignal';
import { isChartDisposed, safeRemoveChart } from '@/utils/chartLifecycle';
import LiquidationBubbleChart from '@/components/features/trading/LiquidationBubbleChart';
import LiveLiquidityPoolChart from './LiveLiquidityPoolChart';
import PoolLadderPanel from './PoolLadderPanel';
import { LiquidationRenderer } from './LiquidationRenderer';
import { SmartMoneyHUD } from './SmartMoneyHUD';
import { formatCompactUsd, formatPairPrice } from './LiquidationCommandBar';

export type MobileLiqTab = 'chart' | 'pools' | 'feed' | 'intel';

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h'];
const HORIZONS: LiquidationPoolHorizon[] = ['24h', '3d', '7d'];

export interface MobileLiquidationMapShellProps {
    exchanges: string[];
    selectedExchange: string;
    onExchangeChange: (ex: string) => void;
    availablePairs: MarketPair[];
    activePair: string;
    onPairChange: (pair: string) => void;
    isPairsLoading: boolean;
    timeframe: string;
    onTimeframeChange: (tf: string) => void;
    horizon: LiquidationPoolHorizon;
    onHorizonChange: (h: LiquidationPoolHorizon) => void;
    isGodMode: boolean;
    onModeChange: (godMode: boolean) => void;
    oraclePrice: number;
    godModeState: GodModeState | null;
    godModeConnected: boolean;
    liqStream: {
        liveFeed: LiquidationEvent[];
        aggregatedStats: AggregatedStats;
        cldData: CldData[];
        currentPrice: number;
        priceUpdateStatus: 'up' | 'down' | 'none';
        isConnected: boolean;
    };
}

export const MobileLiquidationMapShell: React.FC<MobileLiquidationMapShellProps> = ({
    exchanges,
    selectedExchange,
    onExchangeChange,
    availablePairs,
    activePair,
    onPairChange,
    isPairsLoading,
    timeframe,
    onTimeframeChange,
    horizon,
    onHorizonChange,
    isGodMode,
    onModeChange,
    oraclePrice,
    godModeState,
    godModeConnected,
    liqStream,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const { indicatorSettings, setIndicatorSettings } = useBotStore();
    const {
        liquidationHighlightedLevels: highlightedLevels,
        setLiquidationHighlightedLevels: setHighlightedLevels,
        liquidationMinThreshold: minLiquidationThreshold,
        setLiquidationMinThreshold: setMinLiquidationThreshold,
        liquidationChartView: chartView,
        setLiquidationChartView: setChartView,
    } = useUIStore();

    const [activeTab, setActiveTab] = useState<MobileLiqTab>('chart');
    const [poolsSubTab, setPoolsSubTab] = useState<'ladder' | 'rails'>('ladder');
    const [feedSubTab, setFeedSubTab] = useState<'live' | 'whales'>('live');
    const [feedFilter, setFeedFilter] = useState<'all' | 'long' | 'short' | 'whale'>('all');
    const [soundAlert, setSoundAlert] = useState(false);
    const [highlightLevelInput, setHighlightLevelInput] = useState('');
    const [isMarketSheetOpen, setIsMarketSheetOpen] = useState(false);
    const [pairSearch, setPairSearch] = useState('');
    const [isChartFullScreen, setIsChartFullScreen] = useState(false);
    const [widgetKey, setWidgetKey] = useState(() => Date.now());
    const [tvChartReady, setTvChartReady] = useState(false);

    // Sound alert refs
    const lastAlertEventIdRef = useRef<number | null>(null);
    const audioCtxRef = useRef<AudioContext | null>(null);

    // TradingView refs (Standard 'price' view)
    const tvWidgetRef = useRef<any>(null);
    const tvChartApiRef = useRef<any>(null);
    const tvDrawnLinesRef = useRef<any[]>([]);

    // God Mode chart refs
    const gmChartContainerRef = useRef<HTMLDivElement>(null);
    const gmChartRef = useRef<IChartApi | null>(null);
    const gmSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const gmMarkersRef = useRef<any>(null);
    const gmPriceLinesRef = useRef<IPriceLine[]>([]);
    const gmLastCandleTimeRef = useRef<any>(null);
    const gmCandlesRef = useRef<any[]>([]);
    const [gmCandleTimes, setGmCandleTimes] = useState<number[]>([]);
    const [gmChartReadyTick, setGmChartReadyTick] = useState(0);
    const [trailingLiquidityEnabled, setTrailingLiquidityEnabled] = useState(
        Boolean(indicatorSettings.liquidationShowTrailingCloud),
    );

    const { liveFeed, aggregatedStats, cldData, priceUpdateStatus, isConnected: liqConnected } = liqStream;
    const isConnected = isGodMode ? godModeConnected : liqConnected;
    const cleanPair = useMemo(() => (activePair || 'BTC/USDT').split(':')[0], [activePair]);
    const cleanExchange = useMemo(() => (selectedExchange || 'binance').toLowerCase(), [selectedExchange]);

    // Sync God Mode chart dimensions when returning to Chart tab
    useEffect(() => {
        if (activeTab === 'chart' && isGodMode) {
            const raf = window.requestAnimationFrame(() => {
                const el = gmChartContainerRef.current;
                if (el && gmChartRef.current && !isChartDisposed(gmChartRef.current)) {
                    const w = Math.floor(el.clientWidth);
                    const h = Math.floor(el.clientHeight);
                    if (w > 0 && h > 0) {
                        gmChartRef.current.applyOptions({ width: w, height: h });
                        gmChartRef.current.timeScale().fitContent();
                    }
                }
            });
            return () => window.cancelAnimationFrame(raf);
        }
    }, [activeTab, isGodMode]);

    // Optional Whale Sound Alert via Web Audio API
    useEffect(() => {
        if (!soundAlert || liveFeed.length === 0) return;
        const latest = liveFeed[0];
        if (!latest || latest.id === lastAlertEventIdRef.current) return;
        if (latest.amount >= Math.max(50000, minLiquidationThreshold)) {
            lastAlertEventIdRef.current = latest.id;
            try {
                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
                if (AudioCtx) {
                    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
                        audioCtxRef.current = new AudioCtx();
                    }
                    const ctx = audioCtxRef.current;
                    if (ctx.state === 'suspended') {
                        void ctx.resume();
                    }
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = 'sine';
                    osc.frequency.value = latest.type === 'Long' ? 420 : 660;
                    gain.gain.value = 0.04;
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start();
                    osc.stop(ctx.currentTime + 0.14);
                }
            } catch {
                // ignore audio permission issues
            }
        }
    }, [liveFeed, soundAlert, minLiquidationThreshold]);

    useEffect(() => {
        return () => {
            if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
                void audioCtxRef.current.close().catch(() => {});
            }
        };
    }, []);

    // TradingView Widget (when Standard mode & chartView === 'price')
    useEffect(() => {
        if (isGodMode || chartView !== 'price') return;
        let isCancelled = false;

        const containerId = isChartFullScreen
            ? `mobile_tv_liq_fullscreen_${widgetKey}`
            : `mobile_tv_liq_chart_${widgetKey}`;

        const tvIntervalMap: Record<string, string> = {
            '1m': '1',
            '5m': '5',
            '15m': '15',
            '1h': '60',
            '4h': '240',
        };

        const createWidget = () => {
            if (isCancelled) return;
            const container = document.getElementById(containerId);
            if (!container) return;
            if (tvWidgetRef.current) {
                try {
                    tvWidgetRef.current.remove();
                } catch {}
                tvWidgetRef.current = null;
            }

            const cleanTvPair = cleanPair.replace('/', '');
            // @ts-ignore
            const widget = new window.TradingView.widget({
                symbol: `${selectedExchange.toUpperCase()}:${cleanTvPair}`,
                interval: tvIntervalMap[timeframe] || '15',
                autosize: true,
                container_id: containerId,
                theme: isDark ? 'Dark' : 'Light',
                style: '1',
                locale: 'en',
                toolbar_bg: isDark ? '#141414' : '#FFFFFF',
                enable_publishing: false,
                hide_side_toolbar: true,
                allow_symbol_change: false,
                studies: ['Volume@tv-basicstudies'],
                onready: () => {
                    try {
                        tvChartApiRef.current = typeof widget.chart === 'function' ? widget.chart() : null;
                    } catch {
                        tvChartApiRef.current = null;
                    }
                    setTvChartReady(true);
                },
            });
            tvWidgetRef.current = widget;
        };

        loadTradingViewScript()
            .then(() => {
                createWidget();
            })
            .catch(() => {});

        return () => {
            isCancelled = true;
            setTvChartReady(false);
            if (tvWidgetRef.current) {
                try {
                    tvWidgetRef.current.remove();
                } catch {}
                tvWidgetRef.current = null;
                tvChartApiRef.current = null;
            }
        };
    }, [isGodMode, chartView, selectedExchange, cleanPair, timeframe, isDark, widgetKey, isChartFullScreen]);

    // Sync tracked levels on TradingView
    useEffect(() => {
        const chartApi = tvChartApiRef.current;
        if (tvChartReady && chartApi && typeof chartApi.createHorzLine === 'function') {
            tvDrawnLinesRef.current.forEach((line) => {
                try {
                    chartApi.removeEntity(line.id);
                } catch {}
            });
            tvDrawnLinesRef.current = [];
            highlightedLevels.forEach((level) => {
                try {
                    const line = chartApi.createHorzLine({
                        price: level,
                        text: `$${level.toLocaleString()}`,
                        lineStyle: 2,
                        lineColor: '#FBBF24',
                        textColor: '#000000',
                        backgroundColor: '#FBBF24',
                        showLabel: true,
                    });
                    tvDrawnLinesRef.current.push(line);
                } catch {}
            });
        }
    }, [highlightedLevels, tvChartReady]);

    // Initialize God Mode Lightweight Chart (when isGodMode is active)
    useEffect(() => {
        if (!isGodMode || !gmChartContainerRef.current) return;
        const container = gmChartContainerRef.current;

        const chart = createChart(container, {
            layout: { background: { color: 'transparent' }, textColor: isDark ? '#d1d5db' : '#334155' },
            grid: {
                vertLines: { color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)' },
                horzLines: { color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)' },
            },
            width: container.clientWidth || 340,
            height: container.clientHeight || 320,
            timeScale: {
                timeVisible: true,
                secondsVisible: false,
                borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)',
            },
            rightPriceScale: { borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)' },
        });

        const series = chart.addSeries(CandlestickSeries, {
            upColor: '#10b981',
            downColor: '#ef4444',
            borderVisible: false,
            wickUpColor: '#10b981',
            wickDownColor: '#ef4444',
        });

        gmMarkersRef.current = createSeriesMarkers(series, []);
        gmChartRef.current = chart;
        gmSeriesRef.current = series;
        gmCandlesRef.current = [];
        setGmCandleTimes([]);
        setGmChartReadyTick((t) => t + 1);

        let cancelled = false;
        marketDepthService
            .getOHLCV(cleanPair, cleanExchange, timeframe || '15m', 200)
            .then((data: any[]) => {
                if (cancelled || !Array.isArray(data) || data.length === 0) return;
                const formatted = data
                    .map((k: any) => ({
                        time: (Number(k.time) > 10_000_000_000 ? Math.floor(Number(k.time) / 1000) : Number(k.time)) as any,
                        open: parseFloat(k.open),
                        high: parseFloat(k.high),
                        low: parseFloat(k.low),
                        close: parseFloat(k.close),
                    }))
                    .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.close))
                    .sort((a, b) => Number(a.time) - Number(b.time));

                if (!cancelled && !isChartDisposed(chart) && formatted.length > 0) {
                    gmLastCandleTimeRef.current = formatted[formatted.length - 1].time;
                    gmCandlesRef.current = formatted;
                    setGmCandleTimes(formatted.map((c) => Number(c.time)));
                    series.setData(formatted);
                    chart.timeScale().fitContent();
                    setGmChartReadyTick((t) => t + 1);
                }
            })
            .catch((e) => console.error('Failed to fetch GodMode mobile chart history', e));

        const resizeObserver = new ResizeObserver((entries) => {
            if (cancelled || isChartDisposed(chart)) return;
            if (entries.length === 0 || entries[0].target !== container) return;
            const rect = entries[0].contentRect;
            if (rect.width > 0 && rect.height > 0) {
                chart.applyOptions({ height: rect.height, width: rect.width });
            }
        });
        resizeObserver.observe(container);

        return () => {
            cancelled = true;
            resizeObserver.disconnect();
            gmPriceLinesRef.current = [];
            safeRemoveChart(chart);
            gmChartRef.current = null;
            gmSeriesRef.current = null;
        };
    }, [isGodMode, cleanPair, cleanExchange, timeframe]);

    // God Mode Theme Sync
    useEffect(() => {
        if (!isGodMode || !gmChartRef.current || isChartDisposed(gmChartRef.current)) return;
        gmChartRef.current.applyOptions({
            layout: { textColor: isDark ? '#d1d5db' : '#334155' },
            grid: {
                vertLines: { color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)' },
                horzLines: { color: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.06)' },
            },
            timeScale: { borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)' },
            rightPriceScale: { borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)' },
        });
    }, [isDark, isGodMode]);

    // God Mode Real-Time Tick Update
    useEffect(() => {
        if (!isGodMode || !godModeState || !gmSeriesRef.current || godModeState.current_price <= 0 || gmCandlesRef.current.length === 0) {
            return;
        }
        const lastIdx = gmCandlesRef.current.length - 1;
        const lastCandle = gmCandlesRef.current[lastIdx];
        if (lastCandle) {
            const updatedCandle = {
                ...lastCandle,
                close: godModeState.current_price,
                high: Math.max(lastCandle.high, godModeState.current_price),
                low: Math.min(lastCandle.low, godModeState.current_price),
            };
            gmCandlesRef.current[lastIdx] = updatedCandle;
            try {
                gmSeriesRef.current.update(updatedCandle);
            } catch {}
        }
    }, [isGodMode, godModeState]);

    // God Mode Signal Arrow Markers
    useEffect(() => {
        if (!isGodMode || !godModeState || !gmMarkersRef.current || !gmLastCandleTimeRef.current) return;
        const result = calculateGodModeSignal(godModeState as any);
        if (result.signal !== 'NEUTRAL') {
            const isBuy = result.signal === 'BUY';
            gmMarkersRef.current.setMarkers([
                {
                    time: gmLastCandleTimeRef.current,
                    position: isBuy ? 'belowBar' : 'aboveBar',
                    color: isBuy ? '#10b981' : '#ef4444',
                    shape: isBuy ? 'arrowUp' : 'arrowDown',
                    text: `GM ${result.signal} (${result.score})`,
                },
            ]);
        } else {
            gmMarkersRef.current.setMarkers([]);
        }
    }, [isGodMode, godModeState]);

    // God Mode Tracked Price Lines
    useEffect(() => {
        const series = gmSeriesRef.current;
        if (!isGodMode || !series) return;

        for (const line of gmPriceLinesRef.current) {
            try {
                series.removePriceLine(line);
            } catch {}
        }
        gmPriceLinesRef.current = [];

        for (const price of highlightedLevels) {
            if (!Number.isFinite(price) || price <= 0) continue;
            try {
                const digits = price < 1 ? 4 : 2;
                const line = series.createPriceLine({
                    price,
                    color: '#FBBF24',
                    lineWidth: 2,
                    lineStyle: 2,
                    axisLabelVisible: true,
                    title: `Target $${price.toLocaleString(undefined, { maximumFractionDigits: digits })}`,
                });
                gmPriceLinesRef.current.push(line);
            } catch {}
        }
    }, [isGodMode, highlightedLevels, gmChartReadyTick]);

    const handleToggleHighlight = useCallback(
        (level: number) => {
            if (!Number.isFinite(level) || level <= 0) return;
            const rounded = Number(level.toFixed(level < 1 ? 4 : 2));
            const exists = highlightedLevels.some((l) => Math.abs(l - rounded) / rounded < 0.0002);
            if (exists) {
                setHighlightedLevels(highlightedLevels.filter((l) => Math.abs(l - rounded) / rounded >= 0.0002));
            } else {
                setHighlightedLevels([...highlightedLevels, rounded].sort((a, b) => b - a));
            }
        },
        [highlightedLevels, setHighlightedLevels],
    );

    const handleRemoveHighlight = (level: number) => {
        setHighlightedLevels(highlightedLevels.filter((l) => l !== level));
    };

    const handleHighlightSubmit = (e: FormEvent) => {
        e.preventDefault();
        const level = parseFloat(highlightLevelInput);
        if (!isNaN(level) && level > 0) {
            if (!highlightedLevels.includes(level)) {
                setHighlightedLevels([...highlightedLevels, level].sort((a, b) => b - a));
            }
            setHighlightLevelInput('');
        }
    };

    const toggleFullScreen = () => {
        setIsChartFullScreen((prev) => !prev);
        setWidgetKey(Date.now());
    };

    const filteredFeed = useMemo(() => {
        return liveFeed.filter((e) => {
            if (e.amount < minLiquidationThreshold) return false;
            if (e.symbol && normalizePairSymbol(e.symbol) !== normalizePairSymbol(activePair)) return false;
            if (feedFilter === 'long' && e.type !== 'Long') return false;
            if (feedFilter === 'short' && e.type !== 'Short') return false;
            if (feedFilter === 'whale' && !e.isWhale) return false;
            return true;
        });
    }, [liveFeed, minLiquidationThreshold, activePair, feedFilter]);

    const handleExportFeedCsv = () => {
        if (filteredFeed.length === 0) return;
        const headers = ['Timestamp', 'Time', 'Symbol', 'Side', 'Price', 'USD_Value', 'Is_Whale'];
        const rows = filteredFeed.map((e) => [
            e.timestamp,
            e.time,
            e.symbol || activePair,
            e.type,
            e.price,
            e.amount.toFixed(2),
            e.isWhale ? 'YES' : 'NO',
        ]);
        const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `liquidations_${activePair.replace('/', '-')}_${Date.now()}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    };

    const filteredPairs = useMemo(() => {
        const q = pairSearch.trim().toLowerCase();
        if (!q) return availablePairs.slice(0, 120);
        return availablePairs.filter((m) => m.symbol.toLowerCase().includes(q)).slice(0, 120);
    }, [availablePairs, pairSearch]);

    const fundingPct =
        typeof godModeState?.funding_rate === 'number' && Number.isFinite(godModeState.funding_rate)
            ? godModeState.funding_rate * 100
            : null;
    const openInterestUsd = godModeState?.open_interest_usd;

    const totalLiq = aggregatedStats.longLiqs + aggregatedStats.shortLiqs;
    const longRatio = totalLiq > 0 ? (aggregatedStats.longLiqs / totalLiq) * 100 : 50;

    const poolSummary = godModeState?.liquidation_pool_summary;
    const shortPoolsUsd = poolSummary?.total_short_liq_usd || 0;
    const longPoolsUsd = poolSummary?.total_long_liq_usd || 0;
    const totalPoolUsd = shortPoolsUsd + longPoolsUsd;
    const shortPoolPct = totalPoolUsd > 0 ? (shortPoolsUsd / totalPoolUsd) * 100 : 50;

    const deepL2 = godModeState?.deep_l2_summary;
    const painLevel = godModeState?.pain_threshold?.level ?? 0;
    const painStatus = godModeState?.pain_threshold?.status ?? 'NORMAL';
    const smartMoney = godModeState?.smart_money ?? 50;
    const dumbMoney = godModeState?.dumb_money ?? 50;
    const cof = godModeState?.candle_orderflow;
    const gex = godModeState?.gex_data;

    const stdLayerToggles: Array<{
        key: keyof typeof indicatorSettings;
        label: string;
        active: boolean;
        activeCls: string;
    }> = [
        {
            key: 'liquidationShowLeveragePools',
            label: 'OI Pools',
            active: indicatorSettings.liquidationShowLeveragePools !== false,
            activeCls: 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/40',
        },
        {
            key: 'liquidationShowMagnetZones',
            label: 'Magnets',
            active: indicatorSettings.liquidationShowMagnetZones !== false,
            activeCls: 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40',
        },
        {
            key: 'liquidationShowBubbles',
            label: 'Bubbles',
            active: Boolean(indicatorSettings.liquidationShowBubbles),
            activeCls: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40',
        },
        {
            key: 'liquidationShowDeepWalls',
            label: 'Deep L2',
            active: indicatorSettings.liquidationShowDeepWalls !== false,
            activeCls: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
        },
        {
            key: 'liquidationShowBookmap',
            label: 'Bookmap',
            active: Boolean(indicatorSettings.liquidationShowBookmap),
            activeCls: 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40',
        },
        {
            key: 'liquidationShowTrajectory',
            label: 'Trajectory',
            active: indicatorSettings.liquidationShowTrajectory !== false,
            activeCls: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40',
        },
    ];

    const gmLayerToggles: Array<{ key: keyof typeof indicatorSettings; label: string; enabled: boolean }> = [
        { key: 'liquidationShowLeveragePools', label: 'Pools', enabled: indicatorSettings.liquidationShowLeveragePools !== false },
        { key: 'liquidationShowMagnetZones', label: 'Magnets', enabled: indicatorSettings.liquidationShowMagnetZones !== false },
        { key: 'liquidationShowBookmap', label: 'Bookmap', enabled: indicatorSettings.liquidationShowBookmap !== false },
        { key: 'liquidationShowBubbles', label: 'Bubbles', enabled: Boolean(indicatorSettings.liquidationShowBubbles) },
        { key: 'liquidationShowDeepWalls', label: 'Deep L2', enabled: indicatorSettings.liquidationShowDeepWalls !== false },
        { key: 'liquidationShowTrajectory', label: 'Trajectory', enabled: indicatorSettings.liquidationShowTrajectory !== false },
        { key: 'liquidationShowTrueCVD', label: 'True CVD', enabled: Boolean(indicatorSettings.liquidationShowTrueCVD) },
        { key: 'liquidationShowSpoofing', label: 'Spoof', enabled: indicatorSettings.liquidationShowSpoofing !== false },
        { key: 'liquidationShowGEX', label: 'GEX', enabled: indicatorSettings.liquidationShowGEX !== false },
        { key: 'liquidationShowSmartMoneyHUD', label: 'SM HUD', enabled: indicatorSettings.liquidationShowSmartMoneyHUD !== false },
    ];

    const navTabs: Array<{
        id: MobileLiqTab;
        label: string;
        icon: React.ReactNode;
        badge?: number;
        accent?: boolean;
    }> = [
        { id: 'chart', label: isGodMode ? 'Matrix' : 'Chart', icon: <Activity className="w-4 h-4" /> },
        {
            id: 'pools',
            label: 'Pools',
            icon: <Layers className="w-4 h-4" />,
            badge: godModeState?.liquidation_pools?.length || undefined,
        },
        {
            id: 'feed',
            label: 'Feed',
            icon: <Flame className="w-4 h-4" />,
            badge: filteredFeed.length > 0 ? filteredFeed.length : undefined,
            accent: isConnected,
        },
        {
            id: 'intel',
            label: 'Intel',
            icon: <Gauge className="w-4 h-4" />,
            badge: isGodMode && godModeState?.arbitrage?.length ? godModeState.arbitrage.length : undefined,
        },
    ];

    return (
        <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] text-slate-900 dark:text-white select-none">
            {/* Sticky 2-Row SaaS Command Header */}
            <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-b border-slate-200 dark:border-white/10 px-2.5 pt-2 pb-1.5 space-y-1.5">
                {/* Row 1: Market Selector Chip + Oracle Price + Standard/God Toggle */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={() => setIsMarketSheetOpen(true)}
                        className="flex items-center gap-1.5 min-w-0 flex-1 h-8 px-2 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 active:scale-[0.99] cursor-pointer"
                    >
                        <div
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                                isGodMode
                                    ? 'bg-rose-500/15 border-rose-500/35 text-rose-500'
                                    : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-600 dark:text-cyan-400'
                            }`}
                        >
                            {isGodMode ? <ShieldAlert className="w-3 h-3" /> : <Flame className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0 text-left">
                            <div className="flex items-center gap-1 min-w-0">
                                <span className="font-mono font-black text-[11px] text-slate-900 dark:text-white truncate">
                                    {cleanPair}
                                </span>
                                <span className="text-[9px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400 shrink-0">
                                    {selectedExchange.toUpperCase()}
                                </span>
                            </div>
                        </div>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" />
                    </button>

                    {/* Oracle Price + WS Dot */}
                    <div className="h-8 px-2 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 flex items-center gap-1.5 shrink-0">
                        <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isConnected ? 'bg-emerald-500 shadow-[0_0_6px_#10b981]' : 'bg-amber-400 animate-pulse'
                            }`}
                        />
                        <span
                            className={`text-[11px] font-mono font-black tabular-nums ${
                                priceUpdateStatus === 'up'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : priceUpdateStatus === 'down'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-900 dark:text-white'
                            }`}
                        >
                            {formatPairPrice(oraclePrice)}
                        </span>
                    </div>

                    {/* Standard / God Mode Segmented Toggle */}
                    <div className="h-8 p-0.5 rounded-xl bg-slate-100 dark:bg-black/60 border border-slate-200 dark:border-white/10 flex items-center shrink-0">
                        <button
                            type="button"
                            onClick={() => onModeChange(false)}
                            className={`h-full px-2 rounded-lg text-[9.5px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                                !isGodMode
                                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                        >
                            Std
                        </button>
                        <button
                            type="button"
                            onClick={() => onModeChange(true)}
                            className={`h-full px-2 rounded-lg text-[9.5px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                                isGodMode
                                    ? 'bg-rose-500 text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                        >
                            God
                        </button>
                    </div>
                </div>

                {/* Row 2: Quick Timeframe + Horizon + Funding + OI */}
                <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
                    <div className="flex items-center bg-slate-100 dark:bg-black/40 p-0.5 rounded-lg border border-slate-200 dark:border-white/10 shrink-0">
                        {TIMEFRAMES.map((tf) => (
                            <button
                                key={tf}
                                type="button"
                                onClick={() => onTimeframeChange(tf)}
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition-colors cursor-pointer ${
                                    timeframe === tf
                                        ? 'bg-white dark:bg-white/15 text-cyan-600 dark:text-white shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center bg-slate-100 dark:bg-black/40 p-0.5 rounded-lg border border-slate-200 dark:border-white/10 shrink-0">
                        {HORIZONS.map((h) => (
                            <button
                                key={h}
                                type="button"
                                onClick={() => onHorizonChange(h)}
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold uppercase transition-colors cursor-pointer ${
                                    horizon === h
                                        ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {h}
                            </button>
                        ))}
                    </div>

                    {fundingPct !== null && (
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-[9.5px] font-mono shrink-0">
                            <span className="text-slate-500 dark:text-slate-400 mr-1">F</span>
                            <strong className={fundingPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {fundingPct >= 0 ? '+' : ''}
                                {fundingPct.toFixed(3)}%
                            </strong>
                        </span>
                    )}

                    {typeof openInterestUsd === 'number' && openInterestUsd > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-[9.5px] font-mono shrink-0">
                            <span className="text-slate-500 dark:text-slate-400 mr-1">OI</span>
                            <strong className="text-slate-900 dark:text-white">{formatCompactUsd(openInterestUsd)}</strong>
                        </span>
                    )}
                </div>
            </header>

            {/* Main Viewport Body */}
            <div className="flex-1 min-h-0 relative overflow-hidden">
                {/* TAB 1: CHART / MATRIX (Persistently mounted via CSS flex/hidden so charts never unmount) */}
                <div
                    className={`h-full min-h-0 px-2 py-2 gap-1.5 ${
                        activeTab === 'chart' ? 'flex flex-col' : 'hidden'
                    }`}
                >
                    {!isGodMode ? (
                        <>
                            {/* Standard View Switcher + Fullscreen */}
                            <div className="shrink-0 flex items-center justify-between gap-1.5">
                                <div className="flex items-center bg-white dark:bg-[#070B14] p-0.5 rounded-xl border border-slate-200 dark:border-white/10 flex-1">
                                    {[
                                        { key: 'heatmap', label: 'Liquidity Map' },
                                        { key: 'price', label: 'TradingView' },
                                        { key: 'bubbles', label: 'Bubbles' },
                                    ].map((v) => (
                                        <button
                                            key={v.key}
                                            type="button"
                                            onClick={() => setChartView(v.key as any)}
                                            className={`flex-1 py-1.5 px-1.5 text-[10px] font-bold uppercase tracking-wide rounded-lg transition-all cursor-pointer truncate ${
                                                chartView === v.key
                                                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35'
                                                    : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            {v.label}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={toggleFullScreen}
                                    className="w-8 h-8 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 active:scale-95 cursor-pointer"
                                    title="Fullscreen Chart"
                                    aria-label="Fullscreen Chart"
                                >
                                    <Maximize2 className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {/* Non-overlapping Layer Toggles (only on Liquidity Map) */}
                            {chartView === 'heatmap' && (
                                <div className="shrink-0 flex items-center gap-1 overflow-x-auto hide-scrollbar py-0.5">
                                    {stdLayerToggles.map((layer) => (
                                        <button
                                            key={String(layer.key)}
                                            type="button"
                                            onClick={() => setIndicatorSettings({ [layer.key]: !layer.active })}
                                            className={`px-2 py-1 rounded-lg text-[9.5px] font-bold uppercase tracking-wider border shrink-0 transition-colors cursor-pointer ${
                                                layer.active
                                                    ? layer.activeCls
                                                    : 'bg-white dark:bg-[#070B14] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                            }`}
                                        >
                                            {layer.label}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Full-Width Chart Canvas */}
                            <div className="flex-1 min-h-[240px] relative rounded-xl bg-white dark:bg-[#05070C] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm">
                                {!isConnected && (
                                    <span className="absolute top-2 left-2 z-20 text-[9px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-md border border-rose-500/25 animate-pulse">
                                        WS RECONNECTING
                                    </span>
                                )}

                                {!isChartFullScreen && chartView === 'heatmap' && (
                                    <LiveLiquidityPoolChart
                                        symbol={activePair}
                                        exchange={selectedExchange}
                                        timeframe={timeframe}
                                        oraclePrice={oraclePrice}
                                        godModeData={godModeState}
                                        highlightedLevels={highlightedLevels}
                                        onToggleLevel={handleToggleHighlight}
                                        isDark={isDark}
                                        hideOverlayBar
                                    />
                                )}

                                {!isChartFullScreen && chartView === 'price' && (
                                    <div id={`mobile_tv_liq_chart_${widgetKey}`} className="w-full h-full relative z-10" />
                                )}

                                {!isChartFullScreen && chartView === 'bubbles' && (
                                    <LiquidationBubbleChart
                                        data={liveFeed}
                                        activePair={activePair}
                                        activeExchange={selectedExchange}
                                        timeframe={timeframe}
                                        onSelectPrice={(p) => handleToggleHighlight(Number(p.toFixed(p < 1 ? 4 : 2)))}
                                        compactMobile
                                    />
                                )}
                            </div>
                        </>
                    ) : (
                        <>
                            {/* God Mode Telemetry Ticker + Fullscreen */}
                            <div className="shrink-0 flex items-center gap-1.5">
                                <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto hide-scrollbar px-2 py-1 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[9.5px] font-mono">
                                    <span className="font-extrabold uppercase text-rose-600 dark:text-rose-400 shrink-0">
                                        GOD MATRIX
                                    </span>
                                    {gex && (gex.call_wall > 0 || gex.put_wall > 0) && (
                                        <span className="text-cyan-700 dark:text-cyan-300 font-bold shrink-0">
                                            GEX C:{formatPairPrice(gex.call_wall)} P:{formatPairPrice(gex.put_wall)}
                                        </span>
                                    )}
                                    {cof && (
                                        <span className="text-slate-700 dark:text-slate-200 font-bold shrink-0">
                                            1m Buy {cof.buy_pct.toFixed(0)}% • Δ {formatCompactUsd(cof.bar_delta_usd)}
                                        </span>
                                    )}
                                    <span
                                        className={`px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${
                                            godModeState?.cvd_spoof &&
                                            godModeState.cvd_spoof !== 'NEGATIVE' &&
                                            godModeState.cvd_spoof !== 'NEUTRAL'
                                                ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                                        }`}
                                    >
                                        Spoof: {godModeState?.cvd_spoof || 'SYNC'}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={toggleFullScreen}
                                    className="w-7 h-7 rounded-xl bg-white dark:bg-[#070B14] border border-rose-500/25 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 active:scale-95 cursor-pointer"
                                    title="Fullscreen Matrix"
                                    aria-label="Fullscreen Matrix"
                                >
                                    <Maximize2 className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {/* God Mode Layer Controls Strip (All 10 toggles + DTLC + L2 ±5/10%) */}
                            <div className="shrink-0 flex items-center gap-1 overflow-x-auto hide-scrollbar py-0.5">
                                {gmLayerToggles.map((lt) => (
                                    <button
                                        key={String(lt.key)}
                                        type="button"
                                        onClick={() => setIndicatorSettings({ [lt.key]: !lt.enabled })}
                                        className={`px-2 py-1 rounded-lg text-[9.5px] font-bold uppercase tracking-wider border shrink-0 transition-colors cursor-pointer ${
                                            lt.enabled
                                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                                                : 'bg-white dark:bg-[#070B14] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                        }`}
                                    >
                                        {lt.label}
                                    </button>
                                ))}

                                <button
                                    type="button"
                                    onClick={() => {
                                        const next = !trailingLiquidityEnabled;
                                        setTrailingLiquidityEnabled(next);
                                        setIndicatorSettings({ liquidationShowTrailingCloud: next });
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase border shrink-0 cursor-pointer ${
                                        trailingLiquidityEnabled
                                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                                            : 'bg-white dark:bg-[#070B14] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                    }`}
                                >
                                    DTLC
                                </button>

                                <button
                                    type="button"
                                    onClick={() =>
                                        setIndicatorSettings({
                                            liquidationDeepRangePct:
                                                indicatorSettings.liquidationDeepRangePct === 5 ? 10 : 5,
                                        })
                                    }
                                    className="px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold border border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0 cursor-pointer"
                                >
                                    L2 ±{indicatorSettings.liquidationDeepRangePct || 10}%
                                </button>
                            </div>

                            {/* Full-Width God Mode Matrix Canvas (supports instant CSS fullscreen without refetch) */}
                            <div
                                className={
                                    isChartFullScreen
                                        ? 'fixed inset-0 z-[99990] bg-white dark:bg-[#05080F]'
                                        : 'flex-1 min-h-[240px] relative rounded-xl bg-white dark:bg-[#05080F] border border-rose-500/25 overflow-hidden shadow-sm'
                                }
                            >
                                {isChartFullScreen && (
                                    <button
                                        type="button"
                                        onClick={toggleFullScreen}
                                        className="fixed bottom-[max(18px,env(safe-area-inset-bottom))] right-4 z-[99995] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900/90 dark:bg-white/95 text-white dark:text-slate-950 font-bold text-xs shadow-xl border border-white/15 active:scale-95 cursor-pointer"
                                    >
                                        <Minimize2 className="w-3.5 h-3.5" />
                                        Exit Fullscreen
                                    </button>
                                )}
                                {!godModeState && (
                                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-white/80 dark:bg-black/70 text-rose-500 font-mono">
                                        <div className="w-7 h-7 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
                                        <span className="text-[10px] tracking-widest uppercase">
                                            Syncing {cleanPair}...
                                        </span>
                                    </div>
                                )}

                                <div ref={gmChartContainerRef} className="absolute inset-0" />

                                <LiquidationRenderer
                                    chart={gmChartRef.current}
                                    series={gmSeriesRef.current}
                                    data={godModeState as any}
                                    symbol={cleanPair}
                                    showBubbles={Boolean(indicatorSettings.liquidationShowBubbles)}
                                    intensityScale={indicatorSettings.liquidationHeatmapIntensity || 75}
                                    useTrailingLiquidity={trailingLiquidityEnabled}
                                    showTrueCVD={Boolean(indicatorSettings.liquidationShowTrueCVD)}
                                    showSpoofing={indicatorSettings.liquidationShowSpoofing !== false}
                                    showGEX={indicatorSettings.liquidationShowGEX !== false}
                                    showBookmap={indicatorSettings.liquidationShowBookmap !== false}
                                    bookmapIntensity={indicatorSettings.liquidationBookmapIntensity || 50}
                                    bookmapHistoryMinutes={indicatorSettings.liquidationBookmapHistoryMin || 120}
                                    spoofingThreshold={indicatorSettings.liquidationSpoofingThreshold || 500000}
                                    smartMoneyBias={Boolean(indicatorSettings.liquidationSmartMoneyBias)}
                                    showMagnetZones={indicatorSettings.liquidationShowMagnetZones !== false}
                                    showDeepWalls={indicatorSettings.liquidationShowDeepWalls !== false}
                                    deepRangePct={indicatorSettings.liquidationDeepRangePct || 10}
                                    showLeveragePools={indicatorSettings.liquidationShowLeveragePools !== false}
                                    showTrajectory={indicatorSettings.liquidationShowTrajectory !== false}
                                    isDark={isDark}
                                    onZoneClick={handleToggleHighlight}
                                    candlesRef={gmCandlesRef}
                                    candleTimes={gmCandleTimes}
                                />

                                {indicatorSettings.liquidationShowSmartMoneyHUD !== false &&
                                    godModeState &&
                                    (godModeState.smart_trajectory || godModeState.pain_threshold) && (
                                        <SmartMoneyHUD
                                            symbol={cleanPair}
                                            data={godModeState.smart_trajectory as any}
                                            godModeData={godModeState}
                                            currentPrice={godModeState.current_price}
                                            icebergEvents={godModeState.iceberg_events}
                                            magnetZones={godModeState.magnet_zones}
                                            deepRangePct={indicatorSettings.liquidationDeepRangePct || 10}
                                            visible={activeTab === 'chart' && !isMarketSheetOpen && !isChartFullScreen}
                                            defaultMinimized
                                        />
                                    )}
                            </div>
                        </>
                    )}

                    {/* Compact Bottom Track Levels Bar (Works in BOTH Standard & God Mode!) */}
                    <div className="shrink-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-1.5 flex items-center gap-1.5">
                        <form onSubmit={handleHighlightSubmit} className="flex items-center gap-1 shrink-0">
                            <Crosshair className="w-3.5 h-3.5 text-amber-500 ml-1 shrink-0" />
                            <input
                                type="number"
                                step="any"
                                value={highlightLevelInput}
                                onChange={(e) => setHighlightLevelInput(e.target.value)}
                                placeholder="Pin price..."
                                className="w-24 bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white outline-none"
                            />
                            <button
                                type="submit"
                                className="px-2 py-1 rounded-lg bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 text-[11px] font-bold cursor-pointer"
                            >
                                +
                            </button>
                        </form>

                        <div className="flex-1 flex items-center gap-1 overflow-x-auto hide-scrollbar min-w-0">
                            {highlightedLevels.length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic truncate px-1">
                                    Tap any pool or enter price to pin
                                </span>
                            ) : (
                                highlightedLevels.map((lvl) => (
                                    <span
                                        key={lvl}
                                        className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold"
                                    >
                                        ${lvl.toLocaleString()}
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveHighlight(lvl)}
                                            className="hover:text-rose-500 cursor-pointer"
                                            aria-label={`Remove tracked level ${lvl}`}
                                        >
                                            &times;
                                        </button>
                                    </span>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                {/* TAB 2: POOLS, MAGNETS & CASCADE RAILS */}
                {activeTab === 'pools' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2.5 gap-2 overflow-hidden">
                        {/* Clickable Magnetic Targets Row */}
                        <div className="shrink-0 grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                disabled={!poolSummary?.nearest_short_pool}
                                onClick={() =>
                                    poolSummary?.nearest_short_pool &&
                                    handleToggleHighlight(poolSummary.nearest_short_pool.price)
                                }
                                className="text-left p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                            >
                                <div className="flex items-center justify-between text-[9.5px] font-bold uppercase text-rose-600 dark:text-rose-400">
                                    <span>Short Squeeze ↑</span>
                                    <Magnet className="w-3 h-3" />
                                </div>
                                <div className="text-sm font-mono font-black text-slate-900 dark:text-white mt-0.5 truncate">
                                    {poolSummary?.nearest_short_pool
                                        ? formatPairPrice(poolSummary.nearest_short_pool.price)
                                        : '--'}
                                </div>
                                <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {poolSummary?.nearest_short_pool
                                        ? `+${poolSummary.nearest_short_pool.dist_pct.toFixed(2)}% • ${formatCompactUsd(
                                              poolSummary.nearest_short_pool.estimated_usd,
                                          )}`
                                        : 'No upper pool'}
                                </div>
                            </button>

                            <button
                                type="button"
                                disabled={!poolSummary?.nearest_long_pool}
                                onClick={() =>
                                    poolSummary?.nearest_long_pool &&
                                    handleToggleHighlight(poolSummary.nearest_long_pool.price)
                                }
                                className="text-left p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                            >
                                <div className="flex items-center justify-between text-[9.5px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                                    <span>Long Sweep ↓</span>
                                    <Magnet className="w-3 h-3" />
                                </div>
                                <div className="text-sm font-mono font-black text-slate-900 dark:text-white mt-0.5 truncate">
                                    {poolSummary?.nearest_long_pool
                                        ? formatPairPrice(poolSummary.nearest_long_pool.price)
                                        : '--'}
                                </div>
                                <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {poolSummary?.nearest_long_pool
                                        ? `-${Math.abs(poolSummary.nearest_long_pool.dist_pct).toFixed(2)}% • ${formatCompactUsd(
                                              poolSummary.nearest_long_pool.estimated_usd,
                                          )}`
                                        : 'No lower pool'}
                                </div>
                            </button>
                        </div>

                        {/* Sub-Tab Switcher: OI Ladder vs Magnets & Cascade Rails */}
                        <div className="shrink-0 grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10">
                            <button
                                type="button"
                                onClick={() => setPoolsSubTab('ladder')}
                                className={`py-1.5 rounded-lg text-[10.5px] font-bold uppercase cursor-pointer ${
                                    poolsSubTab === 'ladder'
                                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                OI Ladder ({godModeState?.liquidation_pools?.length || 0})
                            </button>
                            <button
                                type="button"
                                onClick={() => setPoolsSubTab('rails')}
                                className={`py-1.5 rounded-lg text-[10.5px] font-bold uppercase cursor-pointer ${
                                    poolsSubTab === 'rails'
                                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                Magnets &amp; Cascade
                            </button>
                        </div>

                        <div className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden">
                            {poolsSubTab === 'ladder' ? (
                                <PoolLadderPanel
                                    godModeState={godModeState}
                                    currentPrice={oraclePrice}
                                    highlightedLevels={highlightedLevels}
                                    onToggleLevel={handleToggleHighlight}
                                    compactMobile
                                />
                            ) : (
                                <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain p-3 space-y-3">
                                    {/* OI Pool Split Bar */}
                                    <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 p-2.5 space-y-1.5">
                                        <div className="flex items-center justify-between text-[10px] font-mono">
                                            <span className="text-rose-600 dark:text-rose-400 font-bold">
                                                Shorts ↑ {formatCompactUsd(shortPoolsUsd)}
                                            </span>
                                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                                Longs ↓ {formatCompactUsd(longPoolsUsd)}
                                            </span>
                                        </div>
                                        <div className="w-full h-2 bg-slate-200 dark:bg-black/50 rounded-full overflow-hidden flex">
                                            <div className="h-full bg-rose-500" style={{ width: `${shortPoolPct}%` }} />
                                            <div className="h-full bg-emerald-500 flex-1" />
                                        </div>
                                    </div>

                                    {/* 2-Col Side-by-Side: Magnet Zones + Cascade Probabilities */}
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="space-y-1.5">
                                            <div className="text-[10px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400 text-center">
                                                Magnet Zones (Pin)
                                            </div>
                                            {(godModeState?.magnet_zones || [])
                                                .filter((z) => z.price > oraclePrice)
                                                .slice(0, 6)
                                                .map((zone, i) => (
                                                    <button
                                                        key={`m-s-${i}`}
                                                        type="button"
                                                        onClick={() => handleToggleHighlight(zone.price)}
                                                        className="w-full h-7 border border-rose-500/30 rounded-lg relative overflow-hidden bg-slate-50 dark:bg-black/40 cursor-pointer"
                                                    >
                                                        <div
                                                            className="absolute left-0 top-0 bottom-0 bg-rose-500/40"
                                                            style={{ width: `${zone.intensity}%` }}
                                                        />
                                                        <span className="relative z-10 text-[10px] font-mono font-bold text-slate-900 dark:text-white">
                                                            {formatPairPrice(zone.price)} ({Math.round(zone.intensity)}%)
                                                        </span>
                                                    </button>
                                                ))}

                                            <div className="py-1 text-center rounded-lg bg-slate-900 dark:bg-white text-white dark:text-black text-[10px] font-mono font-black">
                                                {formatPairPrice(oraclePrice)}
                                            </div>

                                            {(godModeState?.magnet_zones || [])
                                                .filter((z) => z.price <= oraclePrice)
                                                .slice(0, 6)
                                                .map((zone, i) => (
                                                    <button
                                                        key={`m-l-${i}`}
                                                        type="button"
                                                        onClick={() => handleToggleHighlight(zone.price)}
                                                        className="w-full h-7 border border-emerald-500/30 rounded-lg relative overflow-hidden bg-slate-50 dark:bg-black/40 cursor-pointer"
                                                    >
                                                        <div
                                                            className="absolute left-0 top-0 bottom-0 bg-emerald-500/40"
                                                            style={{ width: `${zone.intensity}%` }}
                                                        />
                                                        <span className="relative z-10 text-[10px] font-mono font-bold text-slate-900 dark:text-white">
                                                            {formatPairPrice(zone.price)} ({Math.round(zone.intensity)}%)
                                                        </span>
                                                    </button>
                                                ))}
                                        </div>

                                        <div className="space-y-1.5">
                                            <div className="text-[10px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400 text-center">
                                                Cascade Prob
                                            </div>
                                            {(godModeState?.cascade_probs || [])
                                                .filter((z) => z.price > oraclePrice)
                                                .slice(0, 6)
                                                .map((zone, i) => (
                                                    <div
                                                        key={`c-s-${i}`}
                                                        className="h-7 w-full bg-rose-500/10 border border-rose-500/25 rounded-lg relative overflow-hidden flex items-center justify-center px-1"
                                                    >
                                                        <div
                                                            className="absolute right-0 top-0 bottom-0 bg-rose-500/45"
                                                            style={{ width: `${zone.prob}%` }}
                                                        />
                                                        <span className="relative z-10 text-[10px] font-mono font-bold text-slate-900 dark:text-white truncate">
                                                            {formatPairPrice(zone.price)} ({zone.prob}%)
                                                        </span>
                                                    </div>
                                                ))}

                                            <div className="py-1 text-center text-[9.5px] font-mono text-slate-500 dark:text-slate-400 border-y border-slate-200 dark:border-white/10">
                                                SPOT LEVEL
                                            </div>

                                            {(godModeState?.cascade_probs || [])
                                                .filter((z) => z.price <= oraclePrice)
                                                .slice(0, 6)
                                                .map((zone, i) => (
                                                    <div
                                                        key={`c-l-${i}`}
                                                        className="h-7 w-full bg-emerald-500/10 border border-emerald-500/25 rounded-lg relative overflow-hidden flex items-center justify-center px-1"
                                                    >
                                                        <div
                                                            className="absolute right-0 top-0 bottom-0 bg-emerald-500/45"
                                                            style={{ width: `${zone.prob}%` }}
                                                        />
                                                        <span className="relative z-10 text-[10px] font-mono font-bold text-slate-900 dark:text-white truncate">
                                                            {formatPairPrice(zone.price)} ({zone.prob}%)
                                                        </span>
                                                    </div>
                                                ))}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* TAB 3: KILL FEED & WHALE STREAM */}
                {activeTab === 'feed' && (
                    <div className="h-full flex flex-col min-h-0 px-2.5 py-2.5 gap-2 overflow-hidden">
                        {/* Session Rekt Compact Card */}
                        <div className="shrink-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px]">
                                <span className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                    <Flame className="w-3.5 h-3.5 text-rose-500" />
                                    Session Rekt
                                </span>
                                <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                                    {formatCompactUsd(aggregatedStats.totalVol)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between text-[10.5px] font-mono font-bold">
                                <span className="text-rose-600 dark:text-rose-400">
                                    Longs {formatCompactUsd(aggregatedStats.longLiqs)} ({longRatio.toFixed(0)}%)
                                </span>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                    Shorts {formatCompactUsd(aggregatedStats.shortLiqs)} ({(100 - longRatio).toFixed(0)}%)
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 dark:bg-black/50 rounded-full overflow-hidden flex">
                                <div className="h-full bg-rose-500" style={{ width: `${longRatio}%` }} />
                                <div className="h-full bg-emerald-500 flex-1" />
                            </div>

                            {/* Min Threshold Presets + Slider */}
                            <div className="pt-1.5 border-t border-slate-200/70 dark:border-white/10 space-y-1">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-[9.5px] font-bold uppercase text-slate-500 dark:text-slate-400">
                                        Min Filter:{' '}
                                        <span className="font-mono text-cyan-600 dark:text-cyan-400">
                                            ${(minLiquidationThreshold / 1000).toFixed(0)}k
                                        </span>
                                    </span>
                                    <div className="flex items-center gap-1">
                                        {[0, 10000, 50000, 100000].map((val) => (
                                            <button
                                                key={val}
                                                type="button"
                                                onClick={() => setMinLiquidationThreshold(val)}
                                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border cursor-pointer ${
                                                    minLiquidationThreshold === val
                                                        ? 'bg-cyan-500 text-slate-950 border-cyan-500'
                                                        : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                                }`}
                                            >
                                                {val === 0 ? 'All' : `${val / 1000}k`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="100000"
                                    step="5000"
                                    value={minLiquidationThreshold}
                                    onChange={(e) => setMinLiquidationThreshold(Number(e.target.value))}
                                    className="w-full h-1.5 bg-slate-200 dark:bg-gray-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                />
                            </div>
                        </div>

                        {/* Sub-tab for Live Feed vs God Mode Whale Feed */}
                        {isGodMode && (
                            <div className="shrink-0 grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10">
                                <button
                                    type="button"
                                    onClick={() => setFeedSubTab('live')}
                                    className={`py-1.5 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                                        feedSubTab === 'live'
                                            ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    Kill Feed ({filteredFeed.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFeedSubTab('whales')}
                                    className={`py-1.5 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                                        feedSubTab === 'whales'
                                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    Whale Prints ({godModeState?.whale_feed?.length || 0})
                                </button>
                            </div>
                        )}

                        {/* Feed Container */}
                        <section className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
                            {(!isGodMode || feedSubTab === 'live') ? (
                                <>
                                    <div className="shrink-0 p-2 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-1.5 bg-slate-50 dark:bg-black/20">
                                        <div className="flex items-center gap-1">
                                            {(['all', 'long', 'short', 'whale'] as const).map((f) => (
                                                <button
                                                    key={f}
                                                    type="button"
                                                    onClick={() => setFeedFilter(f)}
                                                    className={`px-2 py-1 rounded-lg text-[9.5px] font-bold uppercase border cursor-pointer ${
                                                        feedFilter === f
                                                            ? 'bg-cyan-500 text-slate-950 border-cyan-500'
                                                            : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                                    }`}
                                                >
                                                    {f}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setSoundAlert((s) => !s)}
                                                className={`p-1.5 rounded-lg border cursor-pointer ${
                                                    soundAlert
                                                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                                                        : 'bg-white dark:bg-white/5 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10'
                                                }`}
                                                title={soundAlert ? 'Mute Whale Sound Alert' : 'Enable Whale Sound Alert'}
                                                aria-label="Toggle whale sound alert"
                                            >
                                                {soundAlert ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={filteredFeed.length === 0}
                                                onClick={handleExportFeedCsv}
                                                className="p-1.5 rounded-lg border bg-white dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 disabled:opacity-40 cursor-pointer"
                                                title="Export Kill Feed CSV"
                                                aria-label="Export Kill Feed CSV"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-1.5">
                                        {filteredFeed.length === 0 ? (
                                            <div className="h-full flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 text-center px-4 gap-2">
                                                <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
                                                <span className="text-[11px] font-mono">
                                                    {liqConnected
                                                        ? `Listening for ${cleanPair} prints (>= $${(minLiquidationThreshold / 1000).toFixed(0)}k)...`
                                                        : 'Connecting to Liquidation Node...'}
                                                </span>
                                            </div>
                                        ) : (
                                            filteredFeed.map((event) => {
                                                const isLong = event.type === 'Long';
                                                const priceDigits = event.price > 0 && event.price < 1 ? 4 : 2;
                                                const baseToken = (event.symbol || activePair).split(':')[0].split('/')[0];
                                                return (
                                                    <button
                                                        key={event.id}
                                                        type="button"
                                                        onClick={() => handleToggleHighlight(Number(event.price.toFixed(priceDigits)))}
                                                        className={`w-full text-left flex items-center justify-between p-2 rounded-xl border cursor-pointer active:scale-[0.99] ${
                                                            isLong
                                                                ? 'border-rose-500/25 bg-rose-500/5'
                                                                : 'border-emerald-500/25 bg-emerald-500/5'
                                                        }`}
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <div
                                                                className={`p-1.5 rounded-lg border shrink-0 ${
                                                                    isLong
                                                                        ? 'bg-rose-500/10 border-rose-500/25 text-rose-500'
                                                                        : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-500'
                                                                }`}
                                                            >
                                                                {event.isWhale ? (
                                                                    <Skull className="w-3.5 h-3.5" />
                                                                ) : (
                                                                    <Flame className="w-3.5 h-3.5" />
                                                                )}
                                                            </div>
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span
                                                                        className={`text-[10px] font-bold uppercase ${
                                                                            isLong ? 'text-rose-500' : 'text-emerald-500'
                                                                        }`}
                                                                    >
                                                                        {baseToken} {isLong ? 'Long Rekt' : 'Short Rekt'}
                                                                    </span>
                                                                    <span className="text-[9px] font-mono text-slate-400">
                                                                        {event.time}
                                                                    </span>
                                                                </div>
                                                                <div className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                                                                    $
                                                                    {event.price.toLocaleString(undefined, {
                                                                        minimumFractionDigits: priceDigits,
                                                                        maximumFractionDigits: priceDigits,
                                                                    })}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="text-right shrink-0">
                                                            <div
                                                                className={`font-mono font-bold text-xs ${
                                                                    isLong ? 'text-rose-500' : 'text-emerald-500'
                                                                }`}
                                                            >
                                                                ${event.amount.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                                            </div>
                                                            {event.isWhale && (
                                                                <span className="text-[8px] bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1 py-0.5 rounded uppercase font-bold border border-amber-500/30">
                                                                    Whale
                                                                </span>
                                                            )}
                                                        </div>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </>
                            ) : (
                                <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-2.5 space-y-2">
                                    {(!godModeState || godModeState.whale_feed.length === 0) ? (
                                        <div className="h-full flex items-center justify-center text-[11px] font-mono text-slate-400">
                                            NO WHALE LIQUIDATIONS YET...
                                        </div>
                                    ) : (
                                        godModeState.whale_feed.map((item, idx) => (
                                            <div
                                                key={idx}
                                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-black/40 border border-rose-500/20 flex items-center gap-2.5"
                                            >
                                                <div className="w-1 self-stretch bg-rose-500 rounded-full" />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex justify-between items-center">
                                                        <span
                                                            className={`text-[10px] font-bold uppercase ${
                                                                item.type?.includes('Long')
                                                                    ? 'text-rose-600 dark:text-rose-400'
                                                                    : 'text-emerald-600 dark:text-emerald-400'
                                                            }`}
                                                        >
                                                            {item.type}
                                                        </span>
                                                        <span className="text-[9.5px] font-mono text-slate-500">
                                                            {item.time}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between items-end mt-0.5">
                                                        <span className="text-sm font-mono font-bold text-slate-900 dark:text-white">
                                                            ${(item.value / 1_000_000).toFixed(2)}M
                                                        </span>
                                                        <span className="text-[9px] bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 px-1.5 py-0.5 rounded uppercase font-bold">
                                                            Smart Money
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </section>
                    </div>
                )}

                {/* TAB 4: INSTITUTIONAL INTEL, CLD, PAIN GAUGE, VULNERABILITY & ARBITRAGE */}
                {activeTab === 'intel' && (
                    <div className="h-full overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-6 space-y-2.5">
                        {/* 2-Col Top: Pain Threshold Gauge + Smart vs Dumb Money */}
                        <div className="grid grid-cols-2 gap-2">
                            {/* Pain Gauge */}
                            <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5 flex flex-col items-center">
                                <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 self-start">
                                    Pain Threshold
                                </span>
                                <div className="relative w-28 h-24 mt-1 flex items-center justify-center">
                                    <svg className="w-full h-full" viewBox="0 0 100 85" style={{ overflow: 'visible' }}>
                                        <path
                                            d="M 20 70 A 30 30 0 0 1 80 70"
                                            fill="none"
                                            stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.1)'}
                                            strokeWidth="8"
                                            strokeLinecap="round"
                                        />
                                        <path
                                            d="M 20 70 A 30 30 0 0 1 80 70"
                                            fill="none"
                                            stroke="url(#mobPainGradient)"
                                            strokeWidth="8"
                                            strokeLinecap="round"
                                            strokeDasharray="94.25"
                                            strokeDashoffset={94.25 - (painLevel / 100) * 94.25}
                                        />
                                        <defs>
                                            <linearGradient id="mobPainGradient" x1="0%" y1="100%" x2="100%" y2="100%">
                                                <stop offset="0%" stopColor="#34D399" />
                                                <stop offset="50%" stopColor="#FBBF24" />
                                                <stop offset="100%" stopColor="#F43F5E" />
                                            </linearGradient>
                                        </defs>
                                    </svg>
                                    <div className="absolute bottom-1 text-center">
                                        <div className="text-base font-mono font-black text-slate-900 dark:text-white leading-none">
                                            {painLevel}%
                                        </div>
                                        <div
                                            className={`text-[9px] font-bold uppercase mt-0.5 ${
                                                painStatus === 'EXTREME' ? 'text-rose-500 animate-pulse' : 'text-emerald-500'
                                            }`}
                                        >
                                            {painStatus}
                                        </div>
                                    </div>
                                </div>
                                <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                                    L2:{' '}
                                    <strong
                                        className={
                                            deepL2?.book_bias === 'BID_HEAVY'
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : deepL2?.book_bias === 'ASK_HEAVY'
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-slate-700 dark:text-slate-200'
                                        }
                                    >
                                        {deepL2?.book_bias || 'BALANCED'}
                                    </strong>
                                </div>
                            </div>

                            {/* Smart vs Dumb Money */}
                            <div className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-2.5 flex flex-col justify-between">
                                <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Smart vs Retail
                                </span>
                                <div className="flex items-center justify-around my-2">
                                    <div className="flex flex-col items-center gap-1">
                                        <div className="w-12 h-12 rounded-full relative flex items-center justify-center">
                                            <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 36 36">
                                                <path
                                                    className="text-slate-200 dark:text-gray-800"
                                                    strokeWidth="3.5"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                                <path
                                                    className="text-purple-500"
                                                    strokeDasharray={`${smartMoney}, 100`}
                                                    strokeWidth="3.5"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                            </svg>
                                            <span className="text-[11px] font-mono font-bold">{smartMoney}%</span>
                                        </div>
                                        <span className="text-[8.5px] font-bold uppercase text-slate-500">Smart</span>
                                    </div>

                                    <div className="flex flex-col items-center gap-1">
                                        <div className="w-12 h-12 rounded-full relative flex items-center justify-center">
                                            <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 36 36">
                                                <path
                                                    className="text-slate-200 dark:text-gray-800"
                                                    strokeWidth="3.5"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                                <path
                                                    className="text-rose-400"
                                                    strokeDasharray={`${dumbMoney}, 100`}
                                                    strokeWidth="3.5"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                            </svg>
                                            <span className="text-[11px] font-mono font-bold">{dumbMoney}%</span>
                                        </div>
                                        <span className="text-[8.5px] font-bold uppercase text-slate-500">Retail</span>
                                    </div>
                                </div>
                                <div className="h-1.5 w-full bg-slate-200 dark:bg-gray-800 rounded-full overflow-hidden flex">
                                    <div className="h-full bg-purple-500" style={{ width: `${smartMoney}%` }} />
                                    <div className="h-full bg-rose-400 flex-1" />
                                </div>
                            </div>
                        </div>

                        {/* Cumulative Liquidation Delta (CLD) Chart */}
                        <section className="rounded-xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                    Cumulative Liquidation Delta
                                </span>
                                {cldData.length > 0 && (
                                    <span
                                        className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 ${
                                            cldData[cldData.length - 1].value >= 0
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {cldData[cldData.length - 1].value >= 0 ? '+' : ''}
                                        {(cldData[cldData.length - 1].value / 1000).toFixed(1)}k
                                    </span>
                                )}
                            </div>

                            <div className="h-[150px] w-full bg-slate-50 dark:bg-black/25 rounded-xl border border-slate-200 dark:border-white/10 p-1.5">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={cldData}>
                                        <defs>
                                            <linearGradient id="mobCldGrad" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.4} />
                                                <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <Tooltip
                                            contentStyle={{
                                                backgroundColor: isDark ? 'rgba(11, 17, 32, 0.95)' : 'rgba(255, 255, 255, 0.95)',
                                                border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e2e8f0',
                                                borderRadius: '0.5rem',
                                                fontSize: '11px',
                                                fontFamily: 'monospace',
                                            }}
                                            formatter={(v: number) => [
                                                `${v >= 0 ? '+' : ''}$${v.toLocaleString()}`,
                                                'Delta',
                                            ]}
                                            labelFormatter={() => ''}
                                        />
                                        <ReferenceLine
                                            y={0}
                                            stroke={isDark ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.2)'}
                                            strokeDasharray="3 3"
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="value"
                                            stroke="#3B82F6"
                                            strokeWidth={2}
                                            fill="url(#mobCldGrad)"
                                            isAnimationActive={false}
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>

                            <div className="flex justify-between text-[9.5px] font-mono">
                                <span className="text-emerald-600 dark:text-emerald-400">+ Short Squeeze Bias</span>
                                <span className="text-rose-600 dark:text-rose-400">- Long Flush Bias</span>
                            </div>
                        </section>

                        {/* Cross-Market Vulnerability Scan */}
                        <section className="rounded-xl bg-white dark:bg-[#070B14] border border-rose-500/20 p-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                                    Vulnerability Scan
                                </span>
                                <span className="text-[9.5px] font-mono text-slate-500">
                                    {godModeState?.vulnerability?.length || 0} coins
                                </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                                {(godModeState?.vulnerability || []).length === 0 ? (
                                    <div className="col-span-2 text-center py-4 text-[11px] font-mono text-slate-400">
                                        Scanning cross-market leverage vulnerability...
                                    </div>
                                ) : (
                                    (godModeState?.vulnerability || []).map((item, i) => (
                                        <div
                                            key={`${item.coin}-${i}`}
                                            className="p-2 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 font-mono"
                                        >
                                            <div className="flex items-center justify-between gap-1">
                                                <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                                                    {item.coin}/USDT
                                                </span>
                                                {item.side && (
                                                    <span
                                                        className={`text-[8.5px] font-bold px-1 py-0.5 rounded ${
                                                            item.side === 'SHORTS'
                                                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                                        }`}
                                                    >
                                                        {item.side}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between text-[9.5px] mt-1">
                                                <span className="text-amber-600 dark:text-amber-400 font-bold">
                                                    Risk {item.risk}%
                                                </span>
                                                <span className="text-slate-500">Est ${item.est_liq}M</span>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>

                        {/* Cross-Exchange Arbitrage Radar */}
                        <section className="rounded-xl bg-white dark:bg-[#070B14] border border-emerald-500/20 p-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10.5px] font-bold font-mono uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                    Arbitrage Radar
                                </span>
                                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                    ACTIVE
                                </span>
                            </div>
                            <div className="space-y-1.5">
                                {(!godModeState || godModeState.arbitrage.length === 0) ? (
                                    <div className="text-center py-4 text-[11px] font-mono text-slate-400">
                                        SCANNING CROSS-EXCHANGE SPREADS...
                                    </div>
                                ) : (
                                    godModeState.arbitrage.map((arb, i) => (
                                        <div
                                            key={i}
                                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/10"
                                        >
                                            <div className="flex justify-between items-center">
                                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                                    {arb.pair}
                                                </span>
                                                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                                    +{arb.diff}%
                                                </span>
                                            </div>
                                            <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                                                <span className="truncate">{arb.target}</span>
                                                <span className="shrink-0">
                                                    Vol <strong className="text-slate-900 dark:text-white">${arb.vol}</strong>
                                                </span>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>
                    </div>
                )}
            </div>

            {/* Bottom Thumb-Zone Navigation Dock */}
            <nav
                aria-label="Liquidation Map Navigation"
                className="shrink-0 z-20 bg-white/95 dark:bg-[#070B14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
            >
                <div className="grid grid-cols-4 gap-1">
                    {navTabs.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 ${
                                    isActive
                                        ? isGodMode
                                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold'
                                            : 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold'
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
                                        className={`absolute top-1 right-2 px-1 min-w-[15px] h-[14px] rounded-full text-[8.5px] font-mono font-bold flex items-center justify-center ${
                                            isActive
                                                ? isGodMode
                                                    ? 'bg-rose-500 text-white'
                                                    : 'bg-cyan-500 text-slate-950'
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

            {/* Portaled Frosted-Glass Market & Pair Selector Sheet */}
            {isMarketSheetOpen &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop animate-fade-in"
                        onClick={() => setIsMarketSheetOpen(false)}
                    >
                        <div
                            className="w-full max-h-[82dvh] rounded-t-3xl cosmo-phone-glass-sheet border-t border-x border-slate-200/80 dark:border-white/15 flex flex-col overflow-hidden pb-[max(14px,env(safe-area-inset-bottom))]"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                            </div>

                            <div className="px-4 py-2 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between shrink-0">
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                                        Perpetual Venue &amp; Pair
                                    </h3>
                                    <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                        {selectedExchange.toUpperCase()} • {availablePairs.length} pairs
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsMarketSheetOpen(false)}
                                    className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                    aria-label="Close market selector"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Exchange Pills */}
                            <div className="px-3.5 pt-2.5 pb-2 border-b border-slate-200/60 dark:border-white/10 shrink-0 space-y-2">
                                <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
                                    {exchanges.map((ex) => (
                                        <button
                                            key={ex}
                                            type="button"
                                            onClick={() => onExchangeChange(ex)}
                                            className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-mono font-bold uppercase shrink-0 border cursor-pointer ${
                                                selectedExchange.toLowerCase() === ex.toLowerCase()
                                                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/45'
                                                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                                            }`}
                                        >
                                            {ex}
                                        </button>
                                    ))}
                                </div>

                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={pairSearch}
                                        onChange={(e) => setPairSearch(e.target.value)}
                                        placeholder={isPairsLoading ? 'Loading pairs...' : 'Search pair (e.g. BTC/USDT)...'}
                                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-cyan-500/60"
                                    />
                                </div>
                            </div>

                            {/* Scrollable Pair List */}
                            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain p-3 space-y-1">
                                {isPairsLoading ? (
                                    <div className="py-8 text-center text-xs font-mono text-slate-400">
                                        Loading perpetual markets...
                                    </div>
                                ) : filteredPairs.length === 0 ? (
                                    <div className="py-8 text-center text-xs font-mono text-slate-400">
                                        No matching pairs found.
                                    </div>
                                ) : (
                                    filteredPairs.map((m) => {
                                        const isSelected = m.symbol === activePair;
                                        return (
                                            <button
                                                key={m.symbol}
                                                type="button"
                                                onClick={() => {
                                                    onPairChange(m.symbol);
                                                    setPairSearch('');
                                                    setIsMarketSheetOpen(false);
                                                }}
                                                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between font-mono text-xs border cursor-pointer ${
                                                    isSelected
                                                        ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300 font-bold'
                                                        : 'bg-white/60 dark:bg-white/[0.025] border-slate-200/70 dark:border-white/5 text-slate-800 dark:text-slate-200'
                                                }`}
                                            >
                                                <span>{m.symbol}</span>
                                                {isSelected && <Check className="w-4 h-4 text-cyan-500" />}
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* Portaled Fullscreen Chart Overlay (Standard Mode) */}
            {isChartFullScreen &&
                !isGodMode &&
                createPortal(
                    <div className="fixed inset-0 z-[99990] bg-white dark:bg-[#05070C] flex flex-col">
                        <div className="flex-1 min-h-0 relative">
                            {chartView === 'heatmap' && (
                                <LiveLiquidityPoolChart
                                    symbol={activePair}
                                    exchange={selectedExchange}
                                    timeframe={timeframe}
                                    oraclePrice={oraclePrice}
                                    godModeData={godModeState}
                                    highlightedLevels={highlightedLevels}
                                    onToggleLevel={handleToggleHighlight}
                                    isDark={isDark}
                                    hideOverlayBar
                                />
                            )}
                            {chartView === 'price' && (
                                <div id={`mobile_tv_liq_fullscreen_${widgetKey}`} className="w-full h-full" />
                            )}
                            {chartView === 'bubbles' && (
                                <LiquidationBubbleChart
                                    data={liveFeed}
                                    activePair={activePair}
                                    activeExchange={selectedExchange}
                                    timeframe={timeframe}
                                    onSelectPrice={(p) => handleToggleHighlight(Number(p.toFixed(p < 1 ? 4 : 2)))}
                                    compactMobile
                                />
                            )}

                            <button
                                type="button"
                                onClick={toggleFullScreen}
                                className="fixed bottom-[max(18px,env(safe-area-inset-bottom))] right-4 z-[99995] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-900/90 dark:bg-white/95 text-white dark:text-slate-950 font-bold text-xs shadow-xl border border-white/15 active:scale-95 cursor-pointer"
                            >
                                <Minimize2 className="w-3.5 h-3.5" />
                                Exit Fullscreen
                            </button>
                        </div>
                    </div>,
                    document.body,
                )}
        </div>
    );
};

export default MobileLiquidationMapShell;
