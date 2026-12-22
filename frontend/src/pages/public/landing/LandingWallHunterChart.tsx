import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    CandlestickSeries,
    ColorType,
    createChart,
    HistogramSeries,
    IChartApi,
    ISeriesApi,
    LineStyle,
    UTCTimestamp,
} from 'lightweight-charts';
import {
    ArrowRight,
    Check,
    ChevronDown,
    Layers,
    Lock,
    Maximize2,
    Minus,
    Plus,
    Search,
    ShieldCheck,
    Sparkles,
    X,
} from 'lucide-react';
import { safeRemoveChart } from '@/utils/chartLifecycle';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { MARKET_SUMMARY_ASSETS, MARKET_SUMMARY_TABS, MarketCategory, MarketSummaryAsset } from './landingData';

type PublicTimeframe = '1h' | '4h';

interface LockedFeatureInfo {
    id: string;
    label: string;
    shortLabel: string;
    title: string;
    description: string;
    badge: string;
}

const LOCKED_PRO_FEATURES: LockedFeatureInfo[] = [
    {
        id: 'heatmap',
        label: 'OrderFlow Heatmap',
        shortLabel: 'Heatmap',
        badge: 'WallHunter L2',
        title: 'Real-Time L2 OrderFlow Heatmap',
        description:
            'Visualize resting institutional bid/ask liquidity clusters, whale wall absorption, and spoofing shifts directly overlaid on live price flow.',
    },
    {
        id: 'footprint',
        label: 'Footprint & CVD',
        shortLabel: 'Footprint',
        badge: 'Microstructure',
        title: 'Candle Footprint & Delta Divergence',
        description:
            'Inspect per-price bid/ask volume imbalances, aggressive market sweeps, and cumulative volume delta (CVD) inside every bar.',
    },
    {
        id: 'smc',
        label: 'SMC & UT Bot Pro',
        shortLabel: 'SMC Pro',
        badge: '20+ Pro Indicators',
        title: 'SMC Pro, UT Bot & TrendFinder Suite',
        description:
            'Unlock order blocks, ICT killzones, adaptive EMA clouds, anchored VWAP bands, and automated Smart S/R overlays.',
    },
    {
        id: 'ml',
        label: 'ML Cloud',
        shortLabel: 'ML Cloud',
        badge: 'AutoML + SHAP',
        title: 'Live ML Prediction Cloud Overlay',
        description:
            'Overlay real-time XGBoost + SHAP probability bands trained in ML Trading Studio directly onto your execution chart.',
    },
    {
        id: 'autobot',
        label: 'Auto WallHunter',
        shortLabel: 'Auto Bot',
        badge: '24/7 Cloud Execution',
        title: 'Automated WallHunter & Smart Chase SL',
        description:
            'Connect trade-only exchange API keys to auto-execute liquidity sweeps with trailing Smart Chase stops and split take-profits.',
    },
];

const LOCKED_SCALPING_TFS = ['1m', '5m', '15m'] as const;

interface PreviewCandle {
    time: UTCTimestamp;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

const SYMBOL_SEED_CONFIG: Record<string, { base: number; vol: number; decimals: number }> = {
    BTCUSDT: { base: 97420, vol: 0.0085, decimals: 2 },
    ETHUSDT: { base: 3685, vol: 0.011, decimals: 2 },
    SOLUSDT: { base: 244.6, vol: 0.016, decimals: 2 },
    BNBUSDT: { base: 658.4, vol: 0.009, decimals: 2 },
    XRPUSDT: { base: 1.482, vol: 0.015, decimals: 4 },
    ADAUSDT: { base: 0.985, vol: 0.014, decimals: 4 },
    DOGEUSDT: { base: 0.412, vol: 0.018, decimals: 4 },
    AVAXUSDT: { base: 42.15, vol: 0.015, decimals: 2 },
    LINKUSDT: { base: 19.62, vol: 0.013, decimals: 2 },
    SUIUSDT: { base: 3.46, vol: 0.019, decimals: 4 },
    EURUSD: { base: 1.0842, vol: 0.0022, decimals: 4 },
    GBPUSD: { base: 1.2715, vol: 0.0024, decimals: 4 },
    USDJPY: { base: 153.48, vol: 0.0026, decimals: 2 },
    XAUUSD: { base: 2684.3, vol: 0.0042, decimals: 2 },
    NDX: { base: 21185.4, vol: 0.0055, decimals: 2 },
    SPX: { base: 6012.8, vol: 0.004, decimals: 2 },
    DXY: { base: 105.62, vol: 0.0022, decimals: 2 },
    VIX: { base: 14.28, vol: 0.018, decimals: 2 },
};

const extractCleanSymbol = (tvSymbol: string): { exchange: string; symbol: string } => {
    const upper = (tvSymbol || 'BINANCE:BTCUSDT').trim().toUpperCase();
    if (upper.includes(':')) {
        const [exchange, symbol] = upper.split(':');
        return { exchange, symbol };
    }
    return { exchange: 'BINANCE', symbol: upper };
};

const formatPrice = (price: number, decimals: number): string => {
    if (!Number.isFinite(price)) return '—';
    return price.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
};

const generateDeterministicCandles = (
    symbolKey: string,
    tf: PublicTimeframe,
    count = 96
): PreviewCandle[] => {
    const cfg = SYMBOL_SEED_CONFIG[symbolKey] || { base: 100, vol: 0.012, decimals: 2 };
    const stepSec = tf === '4h' ? 4 * 3600 : 3600;
    const nowAligned = Math.floor(Date.now() / 1000 / stepSec) * stepSec;

    let seed = 0;
    for (let i = 0; i < symbolKey.length; i++) {
        seed = (seed * 31 + symbolKey.charCodeAt(i)) % 100000;
    }
    seed += tf === '4h' ? 7919 : 3571;

    const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    };

    const closes: number[] = [];
    let p = cfg.base;
    for (let i = 0; i < count; i++) {
        closes.push(p);
        const drift = (nextRand() - 0.505) * cfg.vol;
        p = Math.max(cfg.base * 0.55, p / (1 + drift));
    }
    closes.reverse();

    const candles: PreviewCandle[] = [];
    for (let i = 0; i < count; i++) {
        const close = closes[i];
        const open = i === 0 ? close * (1 - cfg.vol * 0.25) : closes[i - 1];
        const wickUp = Math.abs(nextRand()) * cfg.vol * 0.65 * close;
        const wickDn = Math.abs(nextRand()) * cfg.vol * 0.65 * close;
        const high = Math.max(open, close) + wickUp;
        const low = Math.min(open, close) - wickDn;
        const volume = Math.round(
            (450 + nextRand() * 1900) * (1 + Math.abs(close - open) / (close * cfg.vol + 1e-6))
        );
        candles.push({
            time: (nowAligned - (count - 1 - i) * stepSec) as UTCTimestamp,
            open: Number(open.toFixed(cfg.decimals)),
            high: Number(high.toFixed(cfg.decimals)),
            low: Number(low.toFixed(cfg.decimals)),
            close: Number(close.toFixed(cfg.decimals)),
            volume,
        });
    }
    return candles;
};

const fetchBinanceKlinesWithFallback = async (
    symbol: string,
    timeframe: PublicTimeframe,
    signal: AbortSignal
): Promise<PreviewCandle[] | null> => {
    const endpoints = [
        `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${timeframe}&limit=110`,
        `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${timeframe}&limit=110`,
    ];

    for (const url of endpoints) {
        try {
            const res = await fetch(url, { signal });
            if (!res.ok) continue;
            const raw = await res.json();
            if (!Array.isArray(raw) || raw.length < 10) continue;
            const parsed: PreviewCandle[] = raw
                .map((k: any) => ({
                    time: Math.floor(Number(k[0]) / 1000) as UTCTimestamp,
                    open: Number(k[1]),
                    high: Number(k[2]),
                    low: Number(k[3]),
                    close: Number(k[4]),
                    volume: Number(k[5]),
                }))
                .filter((c) => Number.isFinite(c.close) && c.time > 0);
            if (parsed.length >= 10) return parsed;
        } catch {
            if (signal.aborted) return null;
        }
    }
    return null;
};

interface LandingWallHunterChartProps {
    tvSymbol: string;
    onChangeSymbol?: (tvSymbol: string) => void;
    onSignUp: () => void;
    compact?: boolean;
    heightClassName?: string;
}

export const LandingWallHunterChart: React.FC<LandingWallHunterChartProps> = ({
    tvSymbol,
    onChangeSymbol,
    onSignUp,
    compact = false,
    heightClassName,
}) => {
    const thermalGuard = isThermalGuardActive();
    const { exchange, symbol } = useMemo(() => extractCleanSymbol(tvSymbol), [tvSymbol]);
    const decimals = SYMBOL_SEED_CONFIG[symbol]?.decimals ?? (symbol.endsWith('USDT') ? 2 : 4);

    const [timeframe, setTimeframe] = useState<PublicTimeframe>('1h');
    const [showPreviewWalls, setShowPreviewWalls] = useState<boolean>(true);
    const [feedSource, setFeedSource] = useState<'live' | 'preview'>('preview');
    const [candles, setCandles] = useState<PreviewCandle[]>(() =>
        generateDeterministicCandles(symbol, '1h')
    );
    const [lockedPrompt, setLockedPrompt] = useState<LockedFeatureInfo | null>(null);
    const [hoverOhlc, setHoverOhlc] = useState<PreviewCandle | null>(null);
    const [isHoveringChart, setIsHoveringChart] = useState<boolean>(false);
    const [isVisible, setIsVisible] = useState<boolean>(!thermalGuard);
    const [hasMountedOnce, setHasMountedOnce] = useState<boolean>(!thermalGuard);
    const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.hidden : false
    );
    const [isSymbolMenuOpen, setIsSymbolMenuOpen] = useState<boolean>(false);
    const [symbolQuery, setSymbolQuery] = useState<string>('');

    useEffect(() => {
        const onVis = () => setIsTabHidden(document.hidden);
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    const hostSectionRef = useRef<HTMLDivElement>(null);
    const symbolMenuRef = useRef<HTMLDivElement>(null);
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartApiRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const askLineRef = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']> | null>(null);
    const bidLineRef = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']> | null>(null);
    const latestCandleRef = useRef<PreviewCandle | null>(null);
    const isHoveringRef = useRef<boolean>(false);

    useEffect(() => {
        isHoveringRef.current = isHoveringChart;
    }, [isHoveringChart]);

    // Track visibility cleanly: mount lazily on mobile/tablet, pause live ticks when scrolled offscreen
    useEffect(() => {
        const el = hostSectionRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') {
            setIsVisible(true);
            setHasMountedOnce(true);
            return;
        }
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 320 && rect.bottom > -120) {
            setIsVisible(true);
            setHasMountedOnce(true);
        }
        const obs = new IntersectionObserver(
            ([entry]) => {
                setIsVisible(entry.isIntersecting);
                if (entry.isIntersecting) {
                    setHasMountedOnce(true);
                }
            },
            { rootMargin: '280px' }
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    // Fetch public Binance klines for Crypto pairs (with data-api.binance.vision mirror fallback)
    useEffect(() => {
        const fallback = generateDeterministicCandles(symbol, timeframe);
        setCandles(fallback);
        const lastFallback = fallback[fallback.length - 1] || null;
        latestCandleRef.current = lastFallback;
        setHoverOhlc(lastFallback);
        setFeedSource('preview');

        if (!hasMountedOnce || exchange !== 'BINANCE') {
            return;
        }

        let cancelled = false;
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 5000);

        fetchBinanceKlinesWithFallback(symbol, timeframe, controller.signal)
            .then((parsed) => {
                if (!cancelled && parsed && parsed.length >= 10) {
                    setCandles(parsed);
                    const last = parsed[parsed.length - 1];
                    latestCandleRef.current = last;
                    if (!isHoveringRef.current) setHoverOhlc(last);
                    setFeedSource('live');
                }
            })
            .finally(() => {
                window.clearTimeout(timeoutId);
            });

        return () => {
            cancelled = true;
            controller.abort();
            window.clearTimeout(timeoutId);
        };
    }, [exchange, symbol, timeframe, hasMountedOnce]);

    // Real-time throttled live candle stream (closes WS immediately when offscreen or tab hidden for zero heat)
    useEffect(() => {
        if (!hasMountedOnce || !isVisible || isTabHidden) return;

        let isDisposed = false;
        let ws: WebSocket | null = null;
        let simTimer: number | null = null;
        let reconnectTimer: number | null = null;
        let lastFlushAt = 0;
        const minFlushMs = thermalGuard ? 1000 : 250;

        const applyLiveCandle = (bar: PreviewCandle) => {
            if (isDisposed) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            const currentLatest = latestCandleRef.current;
            if (currentLatest && Number(bar.time) < Number(currentLatest.time)) return;
            const now = Date.now();
            if (now - lastFlushAt < minFlushMs) return;
            lastFlushAt = now;

            latestCandleRef.current = bar;
            try {
                candleSeriesRef.current?.update({
                    time: bar.time,
                    open: bar.open,
                    high: bar.high,
                    low: bar.low,
                    close: bar.close,
                });
                volumeSeriesRef.current?.update({
                    time: bar.time,
                    value: bar.volume,
                    color: bar.close >= bar.open ? 'rgba(8, 153, 129, 0.28)' : 'rgba(242, 54, 69, 0.28)',
                });
            } catch {
                // Ignore if chart is mid-transition
            }
            if (!isHoveringRef.current) {
                setHoverOhlc(bar);
            }
        };

        const startPreviewTickFallback = () => {
            if (isDisposed || simTimer !== null) return;
            const cfg = SYMBOL_SEED_CONFIG[symbol] || { base: 100, vol: 0.008, decimals };
            const stepMs = thermalGuard ? 1800 : 1100;
            simTimer = window.setInterval(() => {
                if (isDisposed || (typeof document !== 'undefined' && document.hidden)) return;
                const prev = latestCandleRef.current;
                if (!prev) return;
                const delta = (Math.random() - 0.498) * prev.close * cfg.vol * 0.08;
                const nextClose = Number(Math.max(prev.close * 0.5, prev.close + delta).toFixed(decimals));
                const nextBar: PreviewCandle = {
                    time: prev.time,
                    open: prev.open,
                    high: Math.max(prev.high, nextClose),
                    low: Math.min(prev.low, nextClose),
                    close: nextClose,
                    volume: Math.round(prev.volume + Math.random() * 18),
                };
                applyLiveCandle(nextBar);
            }, stepMs);
        };

        if (exchange === 'BINANCE') {
            const wsUrls = [
                `wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@kline_${timeframe}`,
                `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${timeframe}`,
            ];
            let urlIdx = 0;

            const connectWs = () => {
                if (isDisposed || urlIdx >= wsUrls.length) {
                    startPreviewTickFallback();
                    return;
                }
                try {
                    const socket = new WebSocket(wsUrls[urlIdx]);
                    ws = socket;

                    socket.onopen = () => {
                        if (!isDisposed) setFeedSource('live');
                    };

                    socket.onmessage = (event) => {
                        if (isDisposed) return;
                        try {
                            const payload = JSON.parse(event.data);
                            const k = payload?.k;
                            if (!k) return;
                            const nextBar: PreviewCandle = {
                                time: Math.floor(Number(k.t) / 1000) as UTCTimestamp,
                                open: Number(k.o),
                                high: Number(k.h),
                                low: Number(k.l),
                                close: Number(k.c),
                                volume: Number(k.v),
                            };
                            if (Number.isFinite(nextBar.close) && nextBar.time > 0) {
                                applyLiveCandle(nextBar);
                            }
                        } catch {
                            // Ignore malformed frame
                        }
                    };

                    socket.onerror = () => {
                        try {
                            socket.close();
                        } catch {
                            // ignore
                        }
                    };

                    socket.onclose = () => {
                        if (isDisposed) return;
                        urlIdx += 1;
                        if (urlIdx < wsUrls.length) {
                            reconnectTimer = window.setTimeout(connectWs, 400);
                        } else {
                            startPreviewTickFallback();
                        }
                    };
                } catch {
                    urlIdx += 1;
                    connectWs();
                }
            };

            connectWs();
        } else {
            startPreviewTickFallback();
        }

        return () => {
            isDisposed = true;
            if (simTimer !== null) window.clearInterval(simTimer);
            if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
            if (ws) {
                const closingSocket = ws;
                try {
                    closingSocket.onmessage = null;
                    closingSocket.onerror = null;
                    closingSocket.onclose = null;
                    if (closingSocket.readyState === WebSocket.CONNECTING) {
                        // Avoid Chrome's "WebSocket is closed before the connection is established" console error
                        closingSocket.onopen = () => {
                            try {
                                closingSocket.close();
                            } catch {
                                // ignore
                            }
                        };
                    } else {
                        closingSocket.onopen = null;
                        if (closingSocket.readyState === WebSocket.OPEN) {
                            closingSocket.close();
                        }
                    }
                } catch {
                    // ignore
                }
            }
        };
    }, [exchange, symbol, timeframe, decimals, hasMountedOnce, isVisible, isTabHidden, thermalGuard]);

    // Escape key & outside click dismiss Pro Unlock overlay or Symbol Selector menu
    useEffect(() => {
        if (!lockedPrompt && !isSymbolMenuOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setLockedPrompt(null);
                setIsSymbolMenuOpen(false);
            }
        };
        const onDocClick = (e: MouseEvent) => {
            if (isSymbolMenuOpen && symbolMenuRef.current && !symbolMenuRef.current.contains(e.target as Node)) {
                setIsSymbolMenuOpen(false);
            }
        };
        window.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDocClick);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.removeEventListener('mousedown', onDocClick);
        };
    }, [lockedPrompt, isSymbolMenuOpen]);

    const filteredSymbolGroups = useMemo(() => {
        const q = symbolQuery.trim().toLowerCase();
        return MARKET_SUMMARY_TABS.map((tab) => {
            const list: MarketSummaryAsset[] = MARKET_SUMMARY_ASSETS[tab.id as MarketCategory].filter((a) => {
                if (!q) return true;
                return (
                    a.symbol.toLowerCase().includes(q) ||
                    a.displayPair.toLowerCase().includes(q) ||
                    a.name.toLowerCase().includes(q)
                );
            });
            return { ...tab, assets: list };
        }).filter((g) => g.assets.length > 0);
    }, [symbolQuery]);

    const activeAssetMeta = useMemo(() => {
        const all = [
            ...MARKET_SUMMARY_ASSETS.crypto,
            ...MARKET_SUMMARY_ASSETS.forex,
            ...MARKET_SUMMARY_ASSETS.indices,
        ];
        return all.find((a) => a.tvSymbol.toUpperCase() === tvSymbol.toUpperCase());
    }, [tvSymbol]);

    const openAllPairsUnlock = (searchedTerm?: string) => {
        setIsSymbolMenuOpen(false);
        const cleanTerm = searchedTerm?.trim().toUpperCase();
        setLockedPrompt({
            id: 'all-markets',
            label: '500+ Pairs',
            shortLabel: '500+ Pairs',
            badge: 'Full Market Coverage',
            title: cleanTerm
                ? `Unlock ${cleanTerm} & 500+ Live Instruments`
                : 'Unlock 500+ Crypto Perps, Forex & Indices',
            description:
                'Public landing preview includes 12 curated benchmark pairs. Launch a free CosmoQuantAI workspace to chart, scan walls, and run bots across 500+ live Binance, Bybit, OKX & Forex markets.',
        });
    };

    // Mount lightweight-charts v5 with FULL touch pan + pinch zoom enabled on BOTH mobile and desktop
    useEffect(() => {
        if (!hasMountedOnce) return;
        const container = chartContainerRef.current;
        if (!container) return;

        const chart = createChart(container, {
            width: container.clientWidth || 340,
            height: container.clientHeight || (compact ? 300 : 420),
            layout: {
                background: { type: ColorType.Solid, color: '#070B14' },
                textColor: '#94a3b8',
                fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
                fontSize: compact ? 10 : 11,
                attributionLogo: false,
            },
            grid: {
                vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
                horzLines: { color: 'rgba(255, 255, 255, 0.04)' },
            },
            crosshair: {
                vertLine: {
                    color: 'rgba(56, 189, 248, 0.35)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#1E293B',
                },
                horzLine: {
                    color: 'rgba(56, 189, 248, 0.35)',
                    width: 1,
                    style: LineStyle.Dashed,
                    labelBackgroundColor: '#1E293B',
                },
            },
            rightPriceScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
                scaleMargins: { top: 0.14, bottom: 0.22 },
            },
            timeScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
                timeVisible: true,
                secondsVisible: false,
                rightOffset: compact ? 5 : 7,
                minBarSpacing: 2,
            },
            handleScroll: {
                mouseWheel: true,
                pressedMouseMove: true,
                horzTouchDrag: true,
                vertTouchDrag: true,
            },
            handleScale: {
                axisPressedMouseMove: { time: true, price: true },
                axisDoubleClickReset: { time: true, price: true },
                mouseWheel: true,
                pinch: true,
            },
        });

        const candleSeries = chart.addSeries(CandlestickSeries, {
            upColor: '#089981',
            downColor: '#F23645',
            borderUpColor: '#089981',
            borderDownColor: '#F23645',
            wickUpColor: '#089981',
            wickDownColor: '#F23645',
        });

        const volumeSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: '',
        });
        volumeSeries.priceScale().applyOptions({
            scaleMargins: { top: 0.82, bottom: 0 },
        });

        chartApiRef.current = chart;
        candleSeriesRef.current = candleSeries;
        volumeSeriesRef.current = volumeSeries;

        const ro =
            typeof ResizeObserver !== 'undefined'
                ? new ResizeObserver((entries) => {
                      const rect = entries[0]?.contentRect;
                      if (rect && rect.width > 0 && rect.height > 0) {
                          chart.applyOptions({
                              width: Math.floor(rect.width),
                              height: Math.floor(rect.height),
                          });
                      }
                  })
                : null;
        ro?.observe(container);

        return () => {
            ro?.disconnect();
            askLineRef.current = null;
            bidLineRef.current = null;
            candleSeriesRef.current = null;
            volumeSeriesRef.current = null;
            chartApiRef.current = null;
            safeRemoveChart(chart);
        };
    }, [compact, hasMountedOnce]);

    // Subscribe crosshair OHLC readout cleanly
    useEffect(() => {
        if (!hasMountedOnce) return;
        const chart = chartApiRef.current;
        const candleSeries = candleSeriesRef.current;
        if (!chart || !candleSeries) return;

        const candleMap = new Map<number, PreviewCandle>();
        candles.forEach((c) => candleMap.set(Number(c.time), c));

        const handler = (param: any) => {
            if (!param?.time) {
                setIsHoveringChart(false);
                setHoverOhlc(latestCandleRef.current || candles[candles.length - 1] || null);
                return;
            }
            setIsHoveringChart(true);
            const t = Number(param.time);
            if (latestCandleRef.current && Number(latestCandleRef.current.time) === t) {
                setHoverOhlc(latestCandleRef.current);
                return;
            }
            const found = candleMap.get(t);
            if (found) setHoverOhlc(found);
        };
        chart.subscribeCrosshairMove(handler);
        return () => {
            try {
                chart.unsubscribeCrosshairMove(handler);
            } catch {
                // ignore if chart already disposed
            }
        };
    }, [candles, hasMountedOnce]);

    // Push candle + volume data and WallHunter teaser Ask/Bid wall lines
    useEffect(() => {
        if (!hasMountedOnce) return;
        const candleSeries = candleSeriesRef.current;
        const volumeSeries = volumeSeriesRef.current;
        const chart = chartApiRef.current;
        if (!candleSeries || !volumeSeries || !chart || candles.length === 0) return;

        candleSeries.applyOptions({
            priceFormat: {
                type: 'price',
                precision: decimals,
                minMove: Number((1 / Math.pow(10, decimals)).toFixed(decimals)),
            },
        });

        candleSeries.setData(
            candles.map((c) => ({
                time: c.time,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
            }))
        );

        volumeSeries.setData(
            candles.map((c) => ({
                time: c.time,
                value: c.volume,
                color: c.close >= c.open ? 'rgba(8, 153, 129, 0.28)' : 'rgba(242, 54, 69, 0.28)',
            }))
        );

        if (askLineRef.current) {
            try {
                candleSeries.removePriceLine(askLineRef.current);
            } catch {
                // ignore
            }
            askLineRef.current = null;
        }
        if (bidLineRef.current) {
            try {
                candleSeries.removePriceLine(bidLineRef.current);
            } catch {
                // ignore
            }
            bidLineRef.current = null;
        }

        if (showPreviewWalls) {
            const recent = candles.slice(-36);
            const recentHigh = Math.max(...recent.map((c) => c.high));
            const recentLow = Math.min(...recent.map((c) => c.low));

            askLineRef.current = candleSeries.createPriceLine({
                price: Number((recentHigh * 1.0015).toFixed(decimals)),
                color: '#F23645',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: compact ? 'ASK WALL' : 'ASK WALL (Preview)',
            });

            bidLineRef.current = candleSeries.createPriceLine({
                price: Number((recentLow * 0.9985).toFixed(decimals)),
                color: '#089981',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: compact ? 'BID WALL' : 'BID DEFENSE (Preview)',
            });
        }

        chart.timeScale().fitContent();
    }, [candles, decimals, showPreviewWalls, compact, hasMountedOnce]);

    // One-tap zoom & reset controls (great for single-thumb mobile 9:16 + desktop convenience)
    const handleZoom = useCallback((factor: number) => {
        const chart = chartApiRef.current;
        if (!chart) return;
        const ts = chart.timeScale();
        const range = ts.getVisibleLogicalRange();
        if (!range) return;
        const span = range.to - range.from;
        const nextSpan = Math.max(12, Math.min(260, span * factor));
        const anchorRight = range.to;
        ts.setVisibleLogicalRange({ from: anchorRight - nextSpan, to: anchorRight });
    }, []);

    const handleFitContent = useCallback(() => {
        chartApiRef.current?.timeScale().fitContent();
    }, []);

    const latest = hoverOhlc || candles[candles.length - 1];
    const isBull = latest ? latest.close >= latest.open : true;

    const handleLockedTimeframeClick = (tf: string) => {
        setLockedPrompt({
            id: `tf-${tf}`,
            label: `${tf} Scalping`,
            shortLabel: tf,
            badge: 'Real-Time Scalping Feed',
            title: `Unlock ${tf.toUpperCase()} Live Scalping & L2 Ticks`,
            description: `Public landing preview is limited to 1H & 4H swing candles. Create a free CosmoQuantAI workspace to stream sub-second ${tf} candles, live L2 walls, and WallHunter triggers.`,
        });
    };

    return (
        <div
            ref={hostSectionRef}
            className={`rounded-2xl border border-white/15 bg-[#0B101B]/95 ${
                thermalGuard ? 'shadow-md' : 'shadow-[0_20px_60px_rgba(0,0,0,0.6)]'
            }`}
        >
            {/* Top WallHunter Native Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-[#0D1322] border-b border-white/10 rounded-t-2xl">
                <div className="flex items-center gap-2 min-w-0">
                    {/* Interactive Curated Symbol Dropdown */}
                    <div ref={symbolMenuRef} className="relative">
                        <button
                            type="button"
                            onClick={() => setIsSymbolMenuOpen((prev) => !prev)}
                            aria-expanded={isSymbolMenuOpen}
                            aria-label="Select chart asset pair"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 border border-white/15 hover:border-cyan-400/50 text-xs font-mono font-bold text-white transition-colors"
                        >
                            <span className="w-2 h-2 rounded-full bg-[#089981] shrink-0" />
                            <span>{activeAssetMeta?.displayPair || symbol}</span>
                            <ChevronDown
                                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                                    isSymbolMenuOpen ? 'rotate-180 text-cyan-400' : ''
                                }`}
                            />
                        </button>

                        {isSymbolMenuOpen && (
                            <div className="absolute left-0 mt-2 w-[272px] sm:w-[310px] rounded-2xl bg-[#0B101B] border border-white/15 shadow-2xl z-30 overflow-hidden">
                                <div className="p-2.5 border-b border-white/10 bg-[#0D1322]">
                                    <div className="relative">
                                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={symbolQuery}
                                            onChange={(e) => setSymbolQuery(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    const first = filteredSymbolGroups[0]?.assets[0];
                                                    if (first && onChangeSymbol) {
                                                        onChangeSymbol(first.tvSymbol);
                                                        setIsSymbolMenuOpen(false);
                                                        setSymbolQuery('');
                                                    } else if (symbolQuery.trim()) {
                                                        openAllPairsUnlock(symbolQuery);
                                                    }
                                                }
                                            }}
                                            placeholder="Search 12 preview pairs or 500+..."
                                            className="w-full bg-[#070B14] border border-white/10 focus:border-[#2962FF]/70 rounded-lg py-1.5 pl-8 pr-7 text-xs text-white placeholder-slate-500 outline-none"
                                        />
                                        {symbolQuery && (
                                            <button
                                                type="button"
                                                onClick={() => setSymbolQuery('')}
                                                aria-label="Clear symbol search"
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="max-h-[235px] overflow-y-auto divide-y divide-white/5">
                                    {filteredSymbolGroups.length > 0 ? (
                                        filteredSymbolGroups.map((group) => (
                                            <div key={group.id} className="p-1.5">
                                                <p className="px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500">
                                                    {group.label}
                                                </p>
                                                {group.assets.map((asset) => {
                                                    const isCurrent =
                                                        asset.tvSymbol.toUpperCase() === tvSymbol.toUpperCase();
                                                    const isUp = asset.changePct >= 0;
                                                    return (
                                                        <button
                                                            key={asset.id}
                                                            type="button"
                                                            onClick={() => {
                                                                onChangeSymbol?.(asset.tvSymbol);
                                                                setIsSymbolMenuOpen(false);
                                                                setSymbolQuery('');
                                                            }}
                                                            className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                                                isCurrent
                                                                    ? 'bg-[#2962FF]/20 text-white'
                                                                    : 'hover:bg-white/5 text-slate-200'
                                                            }`}
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="text-xs font-mono font-bold text-white flex items-center gap-1.5">
                                                                    <span>{asset.displayPair}</span>
                                                                    {isCurrent && (
                                                                        <Check className="w-3 h-3 text-cyan-400 shrink-0" />
                                                                    )}
                                                                </p>
                                                                <p className="text-[10px] text-slate-400 truncate">
                                                                    {asset.name}
                                                                </p>
                                                            </div>
                                                            <div className="text-right font-mono shrink-0">
                                                                <p className="text-[11px] font-bold text-slate-100">
                                                                    {asset.price}
                                                                </p>
                                                                <p
                                                                    className={`text-[10px] font-bold ${
                                                                        isUp ? 'text-[#089981]' : 'text-[#F23645]'
                                                                    }`}
                                                                >
                                                                    {isUp ? '+' : ''}
                                                                    {asset.changePct.toFixed(2)}%
                                                                </p>
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ))
                                    ) : (
                                        <div className="p-4 text-center">
                                            <p className="text-xs text-slate-300 font-semibold mb-1">
                                                &ldquo;{symbolQuery.trim().toUpperCase()}&rdquo; is in the Full Terminal
                                            </p>
                                            <p className="text-[11px] text-slate-400 mb-3">
                                                Public preview covers 12 benchmark pairs.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => openAllPairsUnlock(symbolQuery)}
                                                className="w-full py-2 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5"
                                            >
                                                <Lock className="w-3 h-3" />
                                                <span>Unlock 500+ Pairs Free</span>
                                            </button>
                                        </div>
                                    )}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => openAllPairsUnlock()}
                                    className="w-full px-3 py-2.5 bg-[#0D1322] hover:bg-[#131C31] border-t border-white/10 flex items-center justify-between text-left transition-colors"
                                >
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-amber-300">
                                        <Lock className="w-3 h-3 shrink-0" />
                                        <span>500+ Perps, FX &amp; Equities</span>
                                    </span>
                                    <span className="text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-0.5">
                                        Unlock <ArrowRight className="w-3 h-3" />
                                    </span>
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Live Ticking Status Badge */}
                    <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                            feedSource === 'live'
                                ? 'bg-[#089981]/15 border-[#089981]/35 text-emerald-300'
                                : 'bg-cyan-500/10 border-cyan-400/30 text-cyan-300'
                        }`}
                    >
                        {feedSource === 'live' ? (compact ? 'LIVE' : 'LIVE STREAM') : 'LIVE PREVIEW'}
                    </span>
                </div>

                {/* Timeframe Bar: 1H / 4H Public + 1m / 5m / 15m Locked Pro */}
                <div className="flex items-center gap-1 font-mono text-[10px] sm:text-[11px]">
                    {LOCKED_SCALPING_TFS.map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => handleLockedTimeframeClick(tf)}
                            title={`Unlock ${tf} scalping in Workspace`}
                            className="inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-1 rounded-md bg-white/[0.03] hover:bg-white/10 border border-white/10 text-slate-400 hover:text-amber-300 transition-colors"
                        >
                            <Lock className="w-2.5 h-2.5 text-amber-400" />
                            <span>{tf}</span>
                        </button>
                    ))}
                    {(['1h', '4h'] as PublicTimeframe[]).map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`px-2 sm:px-2.5 py-1 rounded-md font-bold uppercase transition-colors ${
                                timeframe === tf
                                    ? 'bg-[#2962FF] text-white'
                                    : 'bg-white/5 text-slate-300 hover:text-white'
                            }`}
                        >
                            {tf}
                        </button>
                    ))}
                </div>
            </div>

            {/* Teaser Indicator Toolbar: 1 Free Wall Toggle + Locked Institutional Pro Chips */}
            <div className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 bg-[#090E1A] border-b border-white/10 overflow-x-auto no-scrollbar">
                <button
                    type="button"
                    onClick={() => setShowPreviewWalls((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                        showPreviewWalls
                            ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                            : 'bg-white/5 border-white/10 text-slate-400'
                    }`}
                >
                    <Layers className="w-3 h-3" />
                    <span>{compact ? 'Walls' : 'Preview Walls'}</span>
                </button>

                <span className="w-px h-4 bg-white/10 shrink-0 mx-0.5" />

                {LOCKED_PRO_FEATURES.map((feat) => (
                    <button
                        key={feat.id}
                        type="button"
                        onClick={() => setLockedPrompt(feat)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium bg-white/[0.03] hover:bg-[#2962FF]/15 border border-white/10 hover:border-[#2962FF]/50 text-slate-300 hover:text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                        <Lock className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                        <span>{compact ? feat.shortLabel : feat.label}</span>
                    </button>
                ))}
            </div>

            {/* Chart Stage + Compact OHLC HUD + Touch Zoom/Pan Controls + Inline Pro Unlock Gate */}
            <div
                className={`relative w-full bg-[#070B14] rounded-b-2xl overflow-hidden ${
                    heightClassName || (compact ? 'aspect-[9/10] max-h-[320px]' : 'h-[400px] md:h-[440px]')
                }`}
            >
                {/* Live Crosshair OHLC Strip (constrained away from right price scale on 360px phones) */}
                {latest && (
                    <div className="pointer-events-none absolute top-2.5 left-2.5 sm:left-3 z-10 max-w-[calc(100%-5.25rem)] flex flex-wrap items-center gap-x-2 sm:gap-x-2.5 gap-y-0.5 px-2 py-1 rounded-lg bg-[#070B14]/90 border border-white/10 font-mono text-[10px] sm:text-[11px]">
                        <span className="font-bold text-white">{symbol}</span>
                        <span className="text-slate-400">
                            O <strong className="text-slate-200">{formatPrice(latest.open, decimals)}</strong>
                        </span>
                        <span className="text-slate-400">
                            H <strong className="text-slate-200">{formatPrice(latest.high, decimals)}</strong>
                        </span>
                        <span className="text-slate-400">
                            L <strong className="text-slate-200">{formatPrice(latest.low, decimals)}</strong>
                        </span>
                        <span className="text-slate-400">
                            C{' '}
                            <strong className={isBull ? 'text-[#089981]' : 'text-[#F23645]'}>
                                {formatPrice(latest.close, decimals)}
                            </strong>
                        </span>
                    </div>
                )}

                {/* Native Lightweight Charts v5 Canvas Host (touch-action: none enables full pinch zoom & 1-finger pan on mobile!) */}
                <div
                    ref={chartContainerRef}
                    className="w-full h-full select-none"
                    style={{ touchAction: 'none' }}
                />

                {/* Quick 1-Thumb Zoom / Fit Controls */}
                <div className="absolute bottom-8 sm:bottom-10 left-2.5 sm:left-3 z-10 flex items-center gap-1 bg-[#0B101B]/90 border border-white/15 rounded-lg p-0.5">
                    <button
                        type="button"
                        onClick={() => handleZoom(0.75)}
                        aria-label="Zoom in chart"
                        title="Zoom In"
                        className="w-7 h-7 rounded-md hover:bg-white/10 active:bg-[#2962FF]/30 text-slate-200 flex items-center justify-center transition-colors"
                    >
                        <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => handleZoom(1.33)}
                        aria-label="Zoom out chart"
                        title="Zoom Out"
                        className="w-7 h-7 rounded-md hover:bg-white/10 active:bg-[#2962FF]/30 text-slate-200 flex items-center justify-center transition-colors"
                    >
                        <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleFitContent}
                        aria-label="Reset chart zoom"
                        title="Fit Chart"
                        className="w-7 h-7 rounded-md hover:bg-white/10 active:bg-[#2962FF]/30 text-slate-200 flex items-center justify-center transition-colors"
                    >
                        <Maximize2 className="w-3 h-3" />
                    </button>
                </div>

                {/* Subtle Teaser Watermark Footer Badge */}
                <div className="pointer-events-none absolute bottom-2 left-3 z-10 hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#070B14]/85 border border-white/10 text-[10px] font-mono text-slate-400">
                    <ShieldCheck className="w-3 h-3 text-[#089981]" />
                    <span>Native CosmoQuant Lightweight Engine • Drag to Pan • Pinch/Scroll to Zoom</span>
                </div>

                {/* Inline Pro Feature Gate Overlay */}
                {lockedPrompt && (
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={lockedPrompt.title}
                        onClick={() => setLockedPrompt(null)}
                        className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#050912]/90"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-sm rounded-2xl bg-[#0B101B] border border-[#2962FF]/45 p-5 shadow-2xl relative text-left"
                        >
                            <button
                                type="button"
                                onClick={() => setLockedPrompt(null)}
                                aria-label="Close upgrade preview"
                                className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>

                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wider mb-3">
                                <Lock className="w-3 h-3" />
                                <span>{lockedPrompt.badge}</span>
                            </div>

                            <h4 className="text-base sm:text-lg font-extrabold text-white leading-snug mb-2">
                                {lockedPrompt.title}
                            </h4>
                            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mb-5">
                                {lockedPrompt.description}
                            </p>

                            <div className="flex flex-col sm:flex-row gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLockedPrompt(null);
                                        onSignUp();
                                    }}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-white text-xs font-bold transition-colors"
                                >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>Unlock Free Workspace</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLockedPrompt(null)}
                                    className="px-4 py-2.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 transition-colors"
                                >
                                    Keep Previewing
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default LandingWallHunterChart;
