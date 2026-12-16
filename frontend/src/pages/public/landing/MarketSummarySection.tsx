import React, { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Radar } from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { loadTradingViewScript } from '@/utils/tradingViewLoader';
import {
    MARKET_SUMMARY_ASSETS,
    MARKET_SUMMARY_TABS,
    MarketCategory,
    MarketSummaryAsset,
} from './landingData';
import { useScrollAnimation } from './useScrollAnimation';

interface MarketSummarySectionProps {
    activeTvSymbol: string;
    onChangeTvSymbol: (tvSymbol: string) => void;
    onSignUp: () => void;
}

const WALLHUNTER_STREAM = [
    { pair: 'BTC/USDT', tvSymbol: 'BINANCE:BTCUSDT', signal: 'BID WALL ABSORPTION', conf: 88, long: true },
    { pair: 'SOL/USDT', tvSymbol: 'BINANCE:SOLUSDT', signal: 'LIQUIDITY SWEEP', conf: 92, long: true },
    { pair: 'ETH/USDT', tvSymbol: 'BINANCE:ETHUSDT', signal: 'ASK WALL CLUSTER', conf: 79, long: false },
    { pair: 'XAU/USD', tvSymbol: 'OANDA:XAUUSD', signal: 'REGIME BREAKOUT', conf: 85, long: true },
];

const SECTOR_ROTATION = [
    { name: 'AI', pct: 86, bar: 'bg-cyan-400' },
    { name: 'Perps', pct: 78, bar: 'bg-[#2962FF]' },
    { name: 'L1', pct: 66, bar: 'bg-violet-400' },
    { name: 'FX Major', pct: 61, bar: 'bg-[#089981]' },
    { name: 'DeFi', pct: 52, bar: 'bg-amber-400' },
];

export const MarketSummarySection: React.FC<MarketSummarySectionProps> = ({
    activeTvSymbol,
    onChangeTvSymbol,
    onSignUp,
}) => {
    const ref = useScrollAnimation(0.02);
    const { isPhoneMobileUI } = useDeviceProfile();
    const thermalGuard = isThermalGuardActive();

    const [activeCategory, setActiveCategory] = useState<MarketCategory>('crypto');
    const [chartStatus, setChartStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
    const [activeSignalIdx, setActiveSignalIdx] = useState(0);
    const [isSectionVisible, setIsSectionVisible] = useState(!thermalGuard);

    // Sync category tab automatically whenever activeTvSymbol changes externally (e.g. Quick Jump or Scanner)
    useEffect(() => {
        const upper = activeTvSymbol.toUpperCase();
        if (upper.startsWith('FX:') || upper.startsWith('OANDA:')) {
            setActiveCategory('forex');
        } else if (upper.startsWith('NASDAQ:') || upper.startsWith('SP:') || upper.startsWith('TVC:')) {
            setActiveCategory('indices');
        } else if (upper.startsWith('BINANCE:')) {
            setActiveCategory('crypto');
        }
    }, [activeTvSymbol]);

    const categoryAssets: MarketSummaryAsset[] = MARKET_SUMMARY_ASSETS[activeCategory];

    // Pause scanner highlight timer when offscreen on mobile/tablet to prevent background re-renders
    useEffect(() => {
        if (!thermalGuard || typeof IntersectionObserver === 'undefined') {
            setIsSectionVisible(true);
            return;
        }
        const el = ref.current;
        if (!el) return;
        const obs = new IntersectionObserver(
            ([entry]) => setIsSectionVisible(entry.isIntersecting),
            { rootMargin: '80px' }
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, [thermalGuard, ref]);

    useEffect(() => {
        if (thermalGuard && !isSectionVisible) return;
        const intervalMs = thermalGuard ? 5500 : 2800;
        const timer = window.setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            setActiveSignalIdx((prev) => (prev + 1) % WALLHUNTER_STREAM.length);
        }, intervalMs);
        return () => window.clearInterval(timer);
    }, [thermalGuard, isSectionVisible]);

    useEffect(() => {
        let cancelled = false;
        let startTimer: number | undefined;
        let observer: IntersectionObserver | undefined;
        let mountAttempted = false;

        setChartStatus('loading');

        const mountWidgetWhenReady = () => {
            if (cancelled || mountAttempted) return;
            mountAttempted = true;

            loadTradingViewScript(8000)
                .then((tv) => {
                    if (cancelled) return;
                    const container = document.getElementById('homepage_chart');
                    if (!container || !tv?.widget) {
                        setChartStatus('unavailable');
                        return;
                    }
                    container.innerHTML = '';
                    new tv.widget({
                        symbol: activeTvSymbol,
                        interval: '60',
                        autosize: true,
                        container_id: 'homepage_chart',
                        theme: 'Dark',
                        style: '1',
                        locale: 'en',
                        toolbar_bg: '#0B101B',
                        enable_publishing: false,
                        allow_symbol_change: true,
                        hide_top_toolbar: false,
                        hide_legend: false,
                        hide_side_toolbar: thermalGuard,
                        withdateranges: true,
                        hotlist: !thermalGuard,
                        calendar: !thermalGuard,
                        save_image: false,
                        studies: ['MASimple@tv-basicstudies', 'RSI@tv-basicstudies'],
                    });
                    setChartStatus('ready');
                })
                .catch(() => {
                    if (!cancelled) {
                        setChartStatus('unavailable');
                    }
                });
        };

        const container = document.getElementById('homepage_chart');
        if (!thermalGuard || !container || typeof IntersectionObserver === 'undefined') {
            startTimer = window.setTimeout(mountWidgetWhenReady, 180);
        } else {
            observer = new IntersectionObserver(
                ([entry]) => {
                    if (entry.isIntersecting) {
                        mountWidgetWhenReady();
                        observer?.disconnect();
                    }
                },
                { rootMargin: '250px' }
            );
            observer.observe(container);
        }

        return () => {
            cancelled = true;
            if (startTimer) window.clearTimeout(startTimer);
            observer?.disconnect();
        };
    }, [activeTvSymbol, thermalGuard]);

    const handleCategoryChange = (cat: MarketCategory) => {
        setActiveCategory(cat);
        const firstAsset = MARKET_SUMMARY_ASSETS[cat]?.[0];
        if (firstAsset) {
            onChangeTvSymbol(firstAsset.tvSymbol);
        }
    };

    return (
        <section
            id="homepage_chart_card"
            ref={ref}
            className="py-20 md:py-24 relative fade-in-up border-t border-white/5 scroll-mt-20"
        >
            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* TradingView-Style Market Summary Header + Category Tabs */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
                    <div>
                        <p className="text-xs font-mono font-bold uppercase tracking-[0.22em] text-cyan-400 mb-2">
                            Market Summary
                        </p>
                        <h2 className="text-3xl sm:text-4xl md:text-[2.75rem] font-extrabold tracking-tight text-white leading-tight">
                            Live Multi-Asset Pulse &amp;{' '}
                            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] to-cyan-300">
                                Superchart Terminal
                            </span>
                        </h2>
                    </div>

                    {/* Asset Category Pill Tabs */}
                    <div className="flex items-center gap-1.5 p-1 rounded-full bg-[#0B101B]/90 border border-white/10 self-start md:self-auto overflow-x-auto no-scrollbar max-w-full">
                        {MARKET_SUMMARY_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => handleCategoryChange(tab.id)}
                                className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-all ${
                                    activeCategory === tab.id
                                        ? 'bg-white text-[#070B14] shadow-sm'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Sparkline Ticker Cards Row (TradingView Market Summary Pattern) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6">
                    {categoryAssets.map((asset) => {
                        const isSelected = activeTvSymbol === asset.tvSymbol;
                        const isUp = asset.changePct >= 0;
                        return (
                            <button
                                key={asset.id}
                                type="button"
                                onClick={() => onChangeTvSymbol(asset.tvSymbol)}
                                className={`text-left rounded-2xl p-4 border transition-all duration-200 ${
                                    isSelected
                                        ? 'bg-[#11192E]/95 border-[#2962FF]/70 shadow-[0_0_25px_rgba(41,98,255,0.18)]'
                                        : `bg-[#0B101B]/85 border-white/10 hover:border-white/25 hover:bg-[#10172A]/90 ${
                                              thermalGuard ? '' : 'backdrop-blur-md'
                                          }`
                                }`}
                            >
                                <div className="flex items-start justify-between gap-2 mb-2.5">
                                    <div>
                                        <p className="text-sm font-bold text-white tracking-tight">
                                            {asset.displayPair}
                                        </p>
                                        <p className="text-[11px] text-slate-400">{asset.name}</p>
                                    </div>
                                    <span
                                        className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold ${
                                            isUp
                                                ? 'bg-[#089981]/15 text-[#089981]'
                                                : 'bg-[#F23645]/15 text-[#F23645]'
                                        }`}
                                    >
                                        {isUp ? '+' : ''}
                                        {asset.changePct.toFixed(2)}%
                                    </span>
                                </div>

                                <div className="flex items-end justify-between gap-3">
                                    <div>
                                        <p className="text-lg font-extrabold font-mono text-white tracking-tight">
                                            {asset.price}
                                        </p>
                                        <span
                                            className={`inline-block mt-1 text-[10px] font-mono font-semibold ${
                                                asset.signalBullish ? 'text-cyan-300' : 'text-amber-300'
                                            }`}
                                        >
                                            {asset.signalTag}
                                        </span>
                                    </div>
                                    <svg viewBox="0 0 100 28" className="w-20 h-7 shrink-0 overflow-visible">
                                        <polyline
                                            fill="none"
                                            stroke={isUp ? '#089981' : '#F23645'}
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            points={asset.sparklinePoints}
                                        />
                                    </svg>
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Main Live Chart Terminal + Side Institutional Telemetry */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Live Interactive Superchart */}
                    <div className={`lg:col-span-8 rounded-2xl overflow-hidden border border-white/15 bg-[#0B101B]/95 ${thermalGuard ? 'shadow-md' : 'shadow-[0_20px_60px_rgba(0,0,0,0.6)]'}`}>
                        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#0D1322] border-b border-white/10">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex gap-1.5 shrink-0">
                                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" />
                                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/75" />
                                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/75" />
                                </div>
                                <span className="text-xs font-mono text-slate-300 truncate">
                                    CosmoQuant Terminal — {activeTvSymbol}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="relative flex h-1.5 w-1.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#089981] opacity-75" />
                                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#089981]" />
                                </span>
                                <span className="text-[10px] font-mono font-bold text-[#089981]">LIVE FEED</span>
                            </div>
                        </div>

                        <div className={`relative w-full ${isPhoneMobileUI ? 'h-[320px]' : 'h-[430px] md:h-[470px]'}`}>
                            <div id="homepage_chart" className="w-full h-full" />
                            {chartStatus === 'loading' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0B101B]/95 pointer-events-none">
                                    <div className="w-9 h-9 rounded-full border-2 border-[#2962FF]/25 border-t-[#2962FF] animate-spin" />
                                    <span className="text-xs font-mono text-slate-400">
                                        Loading {activeTvSymbol} chart feed...
                                    </span>
                                </div>
                            )}
                            {chartStatus === 'unavailable' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0B101B] px-6 text-center">
                                    <Activity className="w-8 h-8 text-cyan-400/80" />
                                    <p className="text-sm font-semibold text-white">
                                        External Chart Feed Offline or Restricted
                                    </p>
                                    <p className="text-xs text-slate-400 max-w-md">
                                        Open a free CosmoQuantAI workspace to access our native OrderFlow Heatmap, WallHunter L2 radar, and Liquidation Map directly.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={onSignUp}
                                        className="mt-1 px-5 py-2 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-xs font-bold text-white transition-colors"
                                    >
                                        Open Free Terminal
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right Telemetry Column: WallHunter Signal Stream + Capital Rotation */}
                    <div className="lg:col-span-4 flex flex-col gap-5">
                        {/* WallHunter Alert Stream */}
                        <div
                            className={`rounded-2xl border border-white/15 bg-[#0B101B]/90 ${
                                thermalGuard ? '' : 'backdrop-blur-xl'
                            } p-5 flex-1 flex flex-col`}
                        >
                            <div className="flex items-center justify-between mb-4">
                                <div className="flex items-center gap-2">
                                    <Radar className="w-4 h-4 text-cyan-400" />
                                    <div>
                                        <p className="text-xs font-bold text-white uppercase tracking-wider">
                                            WallHunter Scanner
                                        </p>
                                        <p className="text-[11px] text-slate-400">Click row to inspect chart</p>
                                    </div>
                                </div>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#089981]/15 text-[#089981] border border-[#089981]/30">
                                    LIVE PREVIEW
                                </span>
                            </div>

                            <div className="space-y-2 flex-1">
                                {WALLHUNTER_STREAM.map((sig, idx) => (
                                    <button
                                        key={sig.pair}
                                        type="button"
                                        onClick={() => onChangeTvSymbol(sig.tvSymbol)}
                                        className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left transition-all ${
                                            idx === activeSignalIdx
                                                ? 'bg-[#2962FF]/15 border-[#2962FF]/45'
                                                : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                                        }`}
                                    >
                                        <span className="font-mono font-bold text-xs sm:text-sm text-white">
                                            {sig.pair}
                                        </span>
                                        <span
                                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
                                                sig.long
                                                    ? 'bg-[#089981]/15 text-emerald-300'
                                                    : 'bg-[#F23645]/15 text-rose-300'
                                            }`}
                                        >
                                            {sig.signal}
                                        </span>
                                        <span className="text-xs font-mono font-bold text-cyan-300 flex items-center gap-0.5">
                                            {sig.conf}%
                                            <ArrowUpRight className="w-3 h-3 opacity-60" />
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Capital Rotation Snapshot */}
                        <div
                            className={`rounded-2xl border border-white/15 bg-[#0B101B]/90 ${
                                thermalGuard ? '' : 'backdrop-blur-xl'
                            } p-5`}
                        >
                            <div className="flex items-center justify-between mb-3.5">
                                <p className="text-xs font-bold text-white uppercase tracking-wider">
                                    24h Liquidity Rotation
                                </p>
                                <span className="text-[11px] font-mono text-[#089981]">Risk-On (68)</span>
                            </div>
                            <div className="space-y-2.5">
                                {SECTOR_ROTATION.map((sec) => (
                                    <div key={sec.name} className="flex items-center gap-3 text-xs">
                                        <span className="w-16 font-mono text-slate-300 shrink-0">{sec.name}</span>
                                        <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
                                            <div
                                                className={`h-full rounded-full ${sec.bar}`}
                                                style={{ width: `${sec.pct}%` }}
                                            />
                                        </div>
                                        <span className="w-9 text-right font-mono font-bold text-slate-200">
                                            {sec.pct}%
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default MarketSummarySection;
