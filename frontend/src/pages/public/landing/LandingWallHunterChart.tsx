import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { ArrowRight, Layers, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { safeRemoveChart } from '@/utils/chartLifecycle';
import { isThermalGuardActive } from '@/utils/deviceProfile';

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

// Deterministic institutional-grade preview candles (used for Forex/Indices & offline graceful fallback)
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
    // Walk backward from target anchor price so the latest candle matches our Market Summary cleanly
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
        const volume = Math.round((450 + nextRand() * 1900) * (1 + Math.abs(close - open) / (close * cfg.vol + 1e-6)));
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

interface LandingWallHunterChartProps {
    tvSymbol: string;
    onSignUp: () => void;
    compact?: boolean;
    heightClassName?: string;
}

export const LandingWallHunterChart: React.FC<LandingWallHunterChartProps> = ({
    tvSymbol,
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
    const [isNearViewport, setIsNearViewport] = useState<boolean>(!thermalGuard);

    const hostSectionRef = useRef<HTMLDivElement>(null);
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartApiRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const askLineRef = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']> | null>(null);
    const bidLineRef = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']> | null>(null);

    // Defer canvas init + REST fetch on mobile/tablet until user scrolls within 320px
    useEffect(() => {
        if (!thermalGuard || isNearViewport || typeof IntersectionObserver === 'undefined') {
            setIsNearViewport(true);
            return;
        }
        const el = hostSectionRef.current;
        if (!el) return;
        const obs = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setIsNearViewport(true);
                    obs.disconnect();
                }
            },
            { rootMargin: '320px' }
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, [thermalGuard, isNearViewport]);

    // Fetch public Binance klines for Crypto pairs (read-only snapshot, zero auth, zero WS thermal storm)
    useEffect(() => {
        const fallback = generateDeterministicCandles(symbol, timeframe);
        setCandles(fallback);
        setHoverOhlc(fallback[fallback.length - 1] || null);
        setFeedSource('preview');

        if (!isNearViewport || exchange !== 'BINANCE') {
            return;
        }

        let cancelled = false;
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 4500);

        fetch(
            `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${timeframe}&limit=110`,
            { signal: controller.signal }
        )
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error('HTTP error'))))
            .then((raw: any[]) => {
                if (cancelled || !Array.isArray(raw) || raw.length < 10) return;
                const parsed: PreviewCandle[] = raw
                    .map((k) => ({
                        time: Math.floor(Number(k[0]) / 1000) as UTCTimestamp,
                        open: Number(k[1]),
                        high: Number(k[2]),
                        low: Number(k[3]),
                        close: Number(k[4]),
                        volume: Number(k[5]),
                    }))
                    .filter((c) => Number.isFinite(c.close) && c.time > 0);
                if (!cancelled && parsed.length >= 10) {
                    setCandles(parsed);
                    setHoverOhlc(parsed[parsed.length - 1]);
                    setFeedSource('live');
                }
            })
            .catch(() => {
                // Keep clean deterministic institutional preview if Binance is blocked/offline
            })
            .finally(() => {
                window.clearTimeout(timeoutId);
            });

        return () => {
            cancelled = true;
            controller.abort();
            window.clearTimeout(timeoutId);
        };
    }, [exchange, symbol, timeframe, isNearViewport]);

    // Escape key dismisses Pro Unlock modal overlay
    useEffect(() => {
        if (!lockedPrompt) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setLockedPrompt(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [lockedPrompt]);

    // Mount lightweight-charts v5 once near viewport and resize cleanly with ResizeObserver
    useEffect(() => {
        if (!isNearViewport) return;
        const container = chartContainerRef.current;
        if (!container) return;

        const chart = createChart(container, {
            width: container.clientWidth || 340,
            height: container.clientHeight || (compact ? 290 : 420),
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
                scaleMargins: { top: 0.12, bottom: 0.22 },
            },
            timeScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
                timeVisible: true,
                secondsVisible: false,
                rightOffset: compact ? 4 : 7,
            },
            handleScroll: {
                mouseWheel: !compact,
                pressedMouseMove: true,
                horzTouchDrag: true,
                vertTouchDrag: false,
            },
            handleScale: {
                axisPressedMouseMove: true,
                mouseWheel: !compact,
                pinch: !compact,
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
    }, [compact, isNearViewport]);

    // Subscribe crosshair OHLC readout cleanly
    useEffect(() => {
        if (!isNearViewport) return;
        const chart = chartApiRef.current;
        const candleSeries = candleSeriesRef.current;
        if (!chart || !candleSeries) return;

        const candleMap = new Map<number, PreviewCandle>();
        candles.forEach((c) => candleMap.set(Number(c.time), c));

        const handler = (param: any) => {
            if (!param?.time) {
                setHoverOhlc(candles[candles.length - 1] || null);
                return;
            }
            const found = candleMap.get(Number(param.time));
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
    }, [candles, isNearViewport]);

    // Push candle + volume data and WallHunter teaser Ask/Bid wall lines
    useEffect(() => {
        if (!isNearViewport) return;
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

        // Clear prior preview wall lines safely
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
    }, [candles, decimals, showPreviewWalls, compact, isNearViewport]);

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
            className={`rounded-2xl overflow-hidden border border-white/15 bg-[#0B101B]/95 ${
                thermalGuard ? 'shadow-md' : 'shadow-[0_20px_60px_rgba(0,0,0,0.6)]'
            }`}
        >
            {/* Top WallHunter Native Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 bg-[#0D1322] border-b border-white/10">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-[#089981] shrink-0" />
                    <span className="text-xs font-mono font-bold text-white truncate">
                        WallHunter Engine — {symbol}
                    </span>
                    <span
                        className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                            feedSource === 'live'
                                ? 'bg-[#089981]/15 border-[#089981]/35 text-emerald-300'
                                : 'bg-white/5 border-white/15 text-slate-300'
                        }`}
                    >
                        {feedSource === 'live' ? 'LIVE SPOT KLINES' : 'TEASER PREVIEW'}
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
                            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-white/[0.03] hover:bg-white/10 border border-white/10 text-slate-400 hover:text-amber-300 transition-colors"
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
                            className={`px-2.5 py-1 rounded-md font-bold uppercase transition-colors ${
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
            <div className="flex items-center gap-1.5 px-3.5 py-2 bg-[#090E1A] border-b border-white/10 overflow-x-auto no-scrollbar">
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

            {/* Chart Stage + Compact OHLC HUD + Inline Pro Unlock Gate */}
            <div
                className={`relative w-full bg-[#070B14] ${
                    heightClassName || (compact ? 'aspect-[9/10] max-h-[320px]' : 'h-[400px] md:h-[440px]')
                }`}
            >
                {/* Live Crosshair OHLC Strip (constrained away from right price scale on 360px phones) */}
                {latest && (
                    <div className="pointer-events-none absolute top-2.5 left-3 z-10 max-w-[calc(100%-5rem)] flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2.5 py-1 rounded-lg bg-[#070B14]/90 border border-white/10 font-mono text-[10px] sm:text-[11px]">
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

                {/* Native Lightweight Charts v5 Canvas Host */}
                <div ref={chartContainerRef} className="w-full h-full" />

                {/* Subtle Teaser Watermark Footer Badge */}
                <div className="pointer-events-none absolute bottom-2 left-3 z-10 hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#070B14]/85 border border-white/10 text-[10px] font-mono text-slate-400">
                    <ShieldCheck className="w-3 h-3 text-[#089981]" />
                    <span>Native CosmoQuant Lightweight Engine • Pro Overlays Locked in Public Preview</span>
                </div>

                {/* Inline Pro Feature Gate Overlay (Triggered when clicking any Locked Pro Chip or Scalping TF) */}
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
