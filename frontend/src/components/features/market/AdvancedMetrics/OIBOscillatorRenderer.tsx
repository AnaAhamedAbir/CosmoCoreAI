import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Bell, ChevronDown, ChevronUp, Lock, Waves, Zap } from 'lucide-react';
import { OibData, OibMeta } from '@/hooks/useOibOscillator';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface OibBotSyncAction {
    minOibThreshold: number;
    oibValue: number;
    bidDominance: number;
    bias: 'long' | 'short' | 'auto';
}

interface OIBOscillatorRendererProps {
    chart?: any;
    series?: any;
    visible: boolean;
    data?: OibData | null;
    meta?: OibMeta | null;
    loading?: boolean;
    error?: string | null;
    showEma?: boolean;
    threshold?: number;
    isProUser?: boolean;
    deltaProfileDockedRight?: boolean;
    liquidationHeatmapVisible?: boolean;
    onSyncToBot?: (action: OibBotSyncAction) => void;
    onCreatePriceAlert?: (price: number, levelLabel: string) => void;
}

const formatUsdCompact = (usd: number): string => {
    if (!Number.isFinite(usd) || usd <= 0) return '$0';
    if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
    if (usd >= 1_000) return `$${(usd / 1_000).toFixed(usd >= 100_000 ? 0 : 1)}K`;
    return `$${usd.toFixed(0)}`;
};

export const OIBOscillatorRenderer: React.FC<OIBOscillatorRendererProps> = ({
    visible,
    data = null,
    meta = null,
    loading = false,
    error = null,
    showEma = true,
    threshold = 0.4,
    isProUser = false,
    deltaProfileDockedRight = false,
    liquidationHeatmapVisible = false,
    onSyncToBot,
    onCreatePriceAlert,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [collapsed, setCollapsed] = useState<boolean>(false);
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);
    const [isDark, setIsDark] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
    );

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const syncTheme = () => setIsDark(document.documentElement.classList.contains('dark'));
        const observer = new MutationObserver(syncTheme);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    const drawOscillator = useCallback(() => {
        const canvas = canvasRef.current;
        if (!visible || collapsed || !canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const maxDpr = isThermalGuardActive() ? 1.35 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const cssW = canvas.clientWidth || 280;
        const cssH = canvas.clientHeight || 68;
        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const padY = 6;
        const midY = cssH / 2;
        const halfH = Math.max(10, midY - padY);
        const toY = (val: number) => midY - Math.max(-1, Math.min(1, val)) * halfH;

        // Zero line
        ctx.beginPath();
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(100, 116, 139, 0.35)';
        ctx.lineWidth = 1;
        ctx.moveTo(0, midY);
        ctx.lineTo(cssW, midY);
        ctx.stroke();

        // Extreme threshold dashed guides (+th / -th)
        const effTh = Math.max(0.15, Math.min(0.85, Number(threshold || 0.4)));
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.30)';
        ctx.moveTo(0, toY(effTh));
        ctx.lineTo(cssW, toY(effTh));
        ctx.stroke();

        ctx.beginPath();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.30)';
        ctx.moveTo(0, toY(-effTh));
        ctx.lineTo(cssW, toY(-effTh));
        ctx.stroke();
        ctx.setLineDash([]);

        const hist = data?.history || [];
        if (!hist.length) return;

        const n = hist.length;
        const stepX = n > 1 ? cssW / Math.max(1, n - 1) : cssW;
        const barW = Math.max(1.5, Math.min(6, stepX * 0.65));

        // Bi-directional OIB histogram bars
        for (let i = 0; i < n; i++) {
            const pt = hist[i];
            const x = n > 1 ? i * stepX : cssW / 2;
            const y = toY(pt.oib);
            const h = Math.abs(y - midY);
            const isPos = pt.oib >= 0;
            const isExtreme = Math.abs(pt.oib) >= effTh;
            ctx.fillStyle = isPos
                ? isExtreme
                    ? 'rgba(16, 185, 129, 0.85)'
                    : 'rgba(34, 197, 94, 0.45)'
                : isExtreme
                  ? 'rgba(244, 63, 94, 0.85)'
                  : 'rgba(239, 68, 68, 0.45)';
            ctx.fillRect(x - barW / 2, isPos ? y : midY, barW, Math.max(1, h));
        }

        // Smooth OIB curve
        if (n >= 2) {
            ctx.beginPath();
            ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.8)' : 'rgba(2, 132, 199, 0.85)';
            ctx.lineWidth = 1.3;
            for (let i = 0; i < n; i++) {
                const x = i * stepX;
                const y = toY(hist[i].oib);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        // EMA Signal Line (Pro)
        if (isProUser && showEma && n >= 2) {
            ctx.beginPath();
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.4;
            for (let i = 0; i < n; i++) {
                const x = i * stepX;
                const y = toY(hist[i].ema);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        // Hover marker
        if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
            const x = n > 1 ? hoverIdx * stepX : cssW / 2;
            const y = toY(hist[hoverIdx].oib);
            ctx.beginPath();
            ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.35)' : 'rgba(15, 23, 42, 0.35)';
            ctx.lineWidth = 1;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, cssH);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(x, y, 3, 0, Math.PI * 2);
            ctx.fillStyle = '#38bdf8';
            ctx.fill();
        }
    }, [visible, collapsed, data, threshold, showEma, isProUser, isDark, hoverIdx]);

    useEffect(() => {
        drawOscillator();
    }, [drawOscillator]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!visible || collapsed || !canvas || typeof ResizeObserver === 'undefined') return;
        const obs = new ResizeObserver(() => drawOscillator());
        obs.observe(canvas);
        return () => obs.disconnect();
    }, [visible, collapsed, drawOscillator]);

    if (!visible) return null;

    const hist = data?.history || [];
    const safeHoverIdx = hoverIdx !== null && hist.length > 0 ? Math.min(hoverIdx, hist.length - 1) : null;
    const hoveredPt = safeHoverIdx !== null && safeHoverIdx >= 0 ? hist[safeHoverIdx] : null;
    const oibVal = hoveredPt ? hoveredPt.oib : (data?.oib ?? 0);
    const oibDelta = data?.oib_delta ?? 0;
    const emaVal = hoveredPt ? hoveredPt.ema : (data?.oib_ema ?? 0);
    const bidDomPct = Math.round((data?.bid_dominance ?? 0.5) * 100);
    const askDomPct = 100 - bidDomPct;
    const effTh = Math.max(0.15, Math.min(0.85, Number(threshold || 0.4)));
    const isColdEmpty = Boolean(
        data &&
            !hist.length &&
            Number(data.total_bid_usd || 0) === 0 &&
            Number(data.total_ask_usd || 0) === 0
    );

    const rightOffsetPx = deltaProfileDockedRight ? 192 : 10;
    const topOffsetClass = liquidationHeatmapVisible ? 'top-12' : 'top-2';

    const regimeTag = (() => {
        if (oibVal >= effTh) return { label: 'STRONG BID', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
        if (oibVal <= -effTh) return { label: 'STRONG ASK', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' };
        if (oibVal > 0.12) return { label: 'BID BIAS', cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' };
        if (oibVal < -0.12) return { label: 'ASK BIAS', cls: 'bg-rose-500/10 text-rose-400 border-rose-500/30' };
        return { label: 'BALANCED', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' };
    })();

    const bandLabel =
        meta?.depth_band === 'top10'
            ? 'Top10'
            : meta?.depth_band === 'full'
              ? 'Full'
              : 'Top25';

    return (
        <div
            onClick={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
            className={`absolute ${topOffsetClass} z-30 pointer-events-auto rounded-xl border shadow-xl backdrop-blur-md font-mono transition-all ${
                collapsed ? 'w-auto' : 'w-[260px] sm:w-[318px]'
            } ${
                isDark
                    ? 'bg-[#070b14]/90 border-emerald-500/35 text-slate-100'
                    : 'bg-white/95 border-slate-300 text-slate-900'
            }`}
            style={{ right: `${rightOffsetPx}px` }}
        >
            {/* Header Bar */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-200/70 dark:border-white/10 text-[10px]">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Waves className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="font-black text-emerald-400">OIB</span>
                    <span className="text-[9px] text-slate-400">
                        ({bandLabel}{meta?.weighted ? '·Wt' : ''})
                    </span>
                    <span className={`font-black tabular-nums ${oibVal >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {oibVal >= 0 ? '+' : ''}
                        {oibVal.toFixed(2)}
                    </span>
                    {!hoveredPt && Math.abs(oibDelta) >= 0.03 && (
                        <span className={`text-[8.5px] font-bold ${oibDelta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {oibDelta > 0 ? '▲' : '▼'}
                        </span>
                    )}
                    <span className={`px-1 py-0.2 rounded border text-[8.5px] font-black ${regimeTag.cls}`}>
                        {regimeTag.label}
                    </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {!isProUser && (
                        <span
                            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[8.5px]"
                            title={meta?.entitlement_notice || 'Free tier: Top-25 unweighted OIB'}
                        >
                            <Lock className="w-2.5 h-2.5" />
                        </span>
                    )}
                    {onCreatePriceAlert && (data?.mid_price || 0) > 0 && (
                        <button
                            type="button"
                            onClick={() =>
                                onCreatePriceAlert(
                                    Number(data?.mid_price || 0),
                                    `OIB Imbalance (${oibVal >= 0 ? '+' : ''}${oibVal.toFixed(2)})`
                                )
                            }
                            className="p-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 cursor-pointer"
                            title="Set Sentinel Price Alert at current level"
                        >
                            <Bell className="w-2.5 h-2.5" />
                        </button>
                    )}
                    {onSyncToBot && data && (
                        <button
                            type="button"
                            onClick={() => {
                                const dom = Math.max(bidDomPct, askDomPct) / 100;
                                const calibrated = Math.max(0.55, Math.min(0.9, Number(dom.toFixed(2))));
                                const bias: 'long' | 'short' | 'auto' =
                                    oibVal >= 0.25 ? 'long' : oibVal <= -0.25 ? 'short' : 'auto';
                                onSyncToBot({
                                    minOibThreshold: calibrated,
                                    oibValue: oibVal,
                                    bidDominance: data.bid_dominance,
                                    bias,
                                });
                            }}
                            className="px-1.5 py-0.5 rounded flex items-center gap-0.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 text-[9px] font-bold cursor-pointer"
                            title="Sync OIB Threshold to WallHunter Bot (Pro)"
                        >
                            <Zap className="w-2.5 h-2.5" />
                            <span>Bot</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setCollapsed((c) => !c)}
                        className="p-0.5 rounded hover:bg-white/10 text-slate-400 cursor-pointer"
                        title={collapsed ? 'Expand OIB Oscillator' : 'Collapse OIB Oscillator'}
                    >
                        {collapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 space-y-1.5">
                    {loading && !data ? (
                        <div className="h-[68px] flex items-center justify-center text-[10px] text-amber-400">
                            Streaming L2 Order Book Imbalance…
                        </div>
                    ) : error && !data ? (
                        <div className="h-[68px] flex items-center justify-center text-[10px] text-rose-400 text-center px-2">
                            {error}
                        </div>
                    ) : meta?.supported === false ? (
                        <div className="h-[52px] flex items-center justify-center text-[10px] text-amber-400 text-center px-2">
                            {meta.reason || 'OIB requires live L2 crypto orderbook.'}
                        </div>
                    ) : isColdEmpty ? (
                        <div className="h-[52px] flex items-center justify-center text-[10px] text-cyan-400 text-center px-2">
                            {meta?.reason || 'Waiting for live L2 orderbook depth stream...'}
                        </div>
                    ) : (
                        <>
                            {/* Bid / Ask Dominance Progress Bar */}
                            <div className="space-y-0.5">
                                <div className="flex justify-between text-[9px] font-bold tabular-nums">
                                    <span className="text-emerald-400">
                                        {bidDomPct}% Bid ({formatUsdCompact(data?.total_bid_usd || 0)})
                                    </span>
                                    {data?.divergence && data.divergence !== 'none' && (
                                        <span
                                            className={`px-1 rounded text-[8px] font-black ${
                                                data.divergence === 'bullish_div'
                                                    ? 'bg-emerald-500/25 text-emerald-300'
                                                    : 'bg-rose-500/25 text-rose-300'
                                            }`}
                                        >
                                            {data.divergence === 'bullish_div' ? 'BULL DIV' : 'BEAR DIV'}
                                        </span>
                                    )}
                                    <span className="text-rose-400">
                                        ({formatUsdCompact(data?.total_ask_usd || 0)}) {askDomPct}% Ask
                                    </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-rose-500/35 overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-150"
                                        style={{ width: `${bidDomPct}%` }}
                                    />
                                </div>
                            </div>

                            {/* Live Canvas Oscillator Wave */}
                            <div
                                className={`relative rounded-lg border overflow-hidden ${
                                    isDark
                                        ? 'bg-slate-950/60 border-white/5'
                                        : 'bg-slate-100/90 border-slate-200'
                                }`}
                            >
                                <canvas
                                    ref={canvasRef}
                                    className="w-full h-[68px] block cursor-crosshair"
                                    onMouseMove={(e) => {
                                        if (!hist.length) return;
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                                        setHoverIdx(Math.min(hist.length - 1, Math.round(rel * (hist.length - 1))));
                                    }}
                                    onMouseLeave={() => setHoverIdx(null)}
                                />
                                <div className="absolute top-0.5 left-1.5 text-[8px] text-slate-400 pointer-events-none">
                                    +{effTh.toFixed(2)}
                                </div>
                                <div className="absolute bottom-0.5 left-1.5 text-[8px] text-slate-400 pointer-events-none">
                                    -{effTh.toFixed(2)}
                                </div>
                                {hoveredPt && (
                                    <div className="absolute top-0.5 right-1.5 px-1 rounded bg-black/75 text-[8.5px] text-cyan-300 pointer-events-none">
                                        {new Date(hoveredPt.timestamp).toLocaleTimeString()} · EMA {emaVal >= 0 ? '+' : ''}
                                        {emaVal.toFixed(2)}
                                    </div>
                                )}
                            </div>

                            {/* Multi-Band Comparison Footer */}
                            <div className="flex items-center justify-between text-[9px] text-slate-400 pt-0.5">
                                <span>
                                    T10:{' '}
                                    <b className={(data?.oib_top10 ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                        {(data?.oib_top10 ?? 0) >= 0 ? '+' : ''}
                                        {(data?.oib_top10 ?? 0).toFixed(2)}
                                    </b>
                                </span>
                                <span>
                                    Wt:{' '}
                                    <b className={(data?.oib_weighted ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                        {(data?.oib_weighted ?? 0) >= 0 ? '+' : ''}
                                        {(data?.oib_weighted ?? 0).toFixed(2)}
                                    </b>
                                </span>
                                <span>
                                    Full:{' '}
                                    <b className={(data?.oib_full ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                        {(data?.oib_full ?? 0) >= 0 ? '+' : ''}
                                        {(data?.oib_full ?? 0).toFixed(2)}
                                    </b>
                                </span>
                                <span className={meta?.source === 'live_ws' ? 'text-emerald-400 font-bold' : 'text-cyan-400'}>
                                    {meta?.source === 'live_ws' ? '● LIVE' : 'SNAP'}
                                </span>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
