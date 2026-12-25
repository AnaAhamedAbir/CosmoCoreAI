import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    Calendar,
    ChevronLeft,
    ChevronRight,
    Clock,
    Crosshair,
    ExternalLink,
    Newspaper,
    TrendingDown,
    TrendingUp,
    X,
    Zap,
} from 'lucide-react';
import type { SpikeNewsMarker } from '@/utils/spikeHazardEngine';

interface SpikeNewsDetailModalProps {
    marker: SpikeNewsMarker | null;
    allMarkers: SpikeNewsMarker[];
    symbol: string;
    formatPrice: (price: number) => string;
    onClose: () => void;
    onSelectMarker: (marker: SpikeNewsMarker) => void;
    onSnapPrice?: (price: number, label: string) => void;
}

const formatTimestamp = (sec: number): { utc: string; local: string } => {
    const ms = sec > 1e11 ? sec : sec * 1000;
    const d = new Date(ms);
    const utc = d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const local = d.toLocaleString(undefined, {
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });
    return { utc, local };
};

const getReactionExplanation = (mk: SpikeNewsMarker): string => {
    switch (mk.reactionSignal) {
        case 'SELL_THE_HYPE':
            return 'Positive / bullish hype news met with heavy rejection or selloff on the candle — classic "Buy the Rumor, Sell the Hype" exhaustion signal (SHORT bias).';
        case 'BUY_THE_NEWS':
            return 'Positive news confirmed by strong bullish candle expansion and close — organic upward momentum catalyst (LONG bias).';
        case 'BUY_THE_FEAR':
            return 'Negative / FUD news absorbed by aggressive buyers (green close or deep lower rejection wick) — classic capitulation reversal signal (LONG bias).';
        case 'SELL_THE_NEWS':
            return 'Negative news confirmed by decisive bearish candle expansion — strong panic/distribution continuation (SHORT bias).';
        case 'MOMENTUM_PUMP':
            return 'Abnormal high-ATR upward shock candle detected without a matched directional sentiment article — exercise caution chasing into thin books.';
        default:
            return 'Abnormal high-ATR downward shock candle detected — likely cascade liquidation or sudden market sell sweep.';
    }
};

export const SpikeNewsDetailModal: React.FC<SpikeNewsDetailModalProps> = ({
    marker,
    allMarkers,
    symbol,
    formatPrice,
    onClose,
    onSelectMarker,
    onSnapPrice,
}) => {
    const currentIdx = marker
        ? allMarkers.findIndex((m) => m.candleTime === marker.candleTime && m.title === marker.title)
        : -1;
    const hasPrev = currentIdx > 0;
    const hasNext = currentIdx >= 0 && currentIdx < allMarkers.length - 1;

    useEffect(() => {
        if (!marker) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            } else if (e.key === 'ArrowLeft' && hasPrev) {
                onSelectMarker(allMarkers[currentIdx - 1]);
            } else if (e.key === 'ArrowRight' && hasNext) {
                onSelectMarker(allMarkers[currentIdx + 1]);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [marker, hasPrev, hasNext, currentIdx, allMarkers, onClose, onSelectMarker]);

    if (!marker || typeof document === 'undefined') return null;

    const safeExternalUrl =
        marker.url && /^https?:\/\//i.test(marker.url.trim()) ? marker.url.trim() : null;

    const sentLow = String(marker.sentiment || 'Neutral').toLowerCase();
    const isPos = sentLow.includes('pos') || sentLow.includes('bull');
    const isNeg = sentLow.includes('neg') || sentLow.includes('bear');
    const isPump = marker.direction === 'PUMP';
    const tsFmt = formatTimestamp(marker.eventTime || marker.candleTime);
    const candleFmt = formatTimestamp(marker.candleTime);

    const signalClasses =
        marker.reactionSignal === 'SELL_THE_HYPE'
            ? 'bg-purple-500/15 border-purple-500/40 text-purple-700 dark:text-purple-200'
            : marker.reactionSignal === 'BUY_THE_FEAR'
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-200'
                : marker.reactionBias === 'LONG'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                    : marker.reactionBias === 'SHORT'
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-200'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-200';

    const CatIcon = marker.category === 'MACRO' ? Calendar : marker.category === 'NEWS' ? Newspaper : Zap;

    return createPortal(
        <div
            className="fixed inset-0 z-[100030] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={onClose}
        >
            <div
                className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0B1120] border-t sm:border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 bg-slate-50 dark:bg-white/[0.03] shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
                            <CatIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black uppercase tracking-wide text-slate-900 dark:text-white">
                                    {marker.category === 'MACRO'
                                        ? 'Macro Economic Release'
                                        : marker.category === 'NEWS'
                                            ? 'News Spike Catalyst'
                                            : 'Orderflow Shock Candle'}
                                </span>
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                                    {symbol}
                                </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                <span className="font-semibold text-sky-600 dark:text-sky-400">{marker.source}</span>
                                <span>·</span>
                                <Clock className="w-3 h-3 shrink-0" />
                                <span className="truncate">{tsFmt.local} ({tsFmt.utc})</span>
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close news details"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-4 overflow-y-auto touch-pan-y space-y-3.5">
                    {/* Sentiment + Candle Impact Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                            className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
                                isPos
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                                    : isNeg
                                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                                        : 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30'
                            }`}
                        >
                            {isPos ? '🟢 POSITIVE NEWS' : isNeg ? '🔴 NEGATIVE NEWS' : '⚪ NEUTRAL'}
                            {Number.isFinite(marker.sentimentScore) && marker.sentimentScore !== 0 && (
                                <span className="font-mono opacity-80">
                                    ({marker.sentimentScore > 0 ? '+' : ''}{marker.sentimentScore.toFixed(2)})
                                </span>
                            )}
                        </span>

                        <span
                            className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg border ${
                                isPump
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                            }`}
                        >
                            {isPump ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                            <span>
                                {marker.movePct >= 0 ? '+' : ''}{marker.movePct.toFixed(2)}% ({marker.moveAtrRatio.toFixed(1)}×ATR)
                            </span>
                        </span>
                    </div>

                    {/* Full Headline */}
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                        {marker.title}
                    </h3>

                    {/* Summary / Details */}
                    {marker.summary && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 rounded-xl p-3">
                            {marker.summary}
                        </p>
                    )}

                    {/* Macro Actual vs Forecast Box */}
                    {(marker.actual || marker.forecast) && (
                        <div className="grid grid-cols-2 gap-2 font-mono text-xs bg-purple-500/10 border border-purple-500/30 rounded-xl p-2.5">
                            <div>
                                <div className="text-[10px] uppercase text-purple-500 dark:text-purple-300 font-bold">Actual</div>
                                <div className="font-extrabold text-slate-900 dark:text-white">{marker.actual ?? 'Pending'}</div>
                            </div>
                            <div>
                                <div className="text-[10px] uppercase text-purple-500 dark:text-purple-300 font-bold">Forecast</div>
                                <div className="font-extrabold text-slate-900 dark:text-white">{marker.forecast ?? '--'}</div>
                            </div>
                        </div>
                    )}

                    {/* Buy the News / Sell the Hype Signal Analysis Card */}
                    <div className={`rounded-xl border p-3 space-y-1.5 ${signalClasses}`}>
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black tracking-wide">{marker.reactionLabel}</span>
                            {marker.reactionBias !== 'NEUTRAL' && (
                                <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded bg-black/15 dark:bg-white/10">
                                    {marker.reactionBias} SIGNAL
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] leading-snug opacity-90">
                            {getReactionExplanation(marker)}
                        </p>
                    </div>

                    {/* Candle Telemetry Strip */}
                    <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px] bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 text-center">
                        <div>
                            <div className="text-[9px] uppercase text-slate-400">Spike Price</div>
                            <div className="font-bold text-slate-900 dark:text-white">${formatPrice(marker.price)}</div>
                        </div>
                        <div>
                            <div className="text-[9px] uppercase text-slate-400">Candle Time</div>
                            <div className="font-bold text-slate-700 dark:text-slate-200 truncate">{candleFmt.local}</div>
                        </div>
                        <div>
                            <div className="text-[9px] uppercase text-slate-400">Impact</div>
                            <div className="font-bold text-amber-600 dark:text-amber-300 uppercase">{marker.impact}</div>
                        </div>
                    </div>
                </div>

                {/* Footer: Prev/Next + Snap Price + External Full Article Link */}
                <div className="px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2 shrink-0">
                    {allMarkers.length > 1 && currentIdx >= 0 ? (
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                disabled={!hasPrev}
                                onClick={() => hasPrev && onSelectMarker(allMarkers[currentIdx - 1])}
                                className="p-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer disabled:cursor-not-allowed"
                                title="Previous news candle"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[10.5px] font-mono font-bold text-slate-500 dark:text-slate-400 px-1">
                                {currentIdx + 1} / {allMarkers.length}
                            </span>
                            <button
                                type="button"
                                disabled={!hasNext}
                                onClick={() => hasNext && onSelectMarker(allMarkers[currentIdx + 1])}
                                className="p-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 disabled:opacity-35 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer disabled:cursor-not-allowed"
                                title="Next news candle"
                            >
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    ) : (
                        <div />
                    )}

                    <div className="flex items-center gap-2">
                        {onSnapPrice && (
                            <button
                                type="button"
                                onClick={() => {
                                    onSnapPrice(marker.price, `${marker.reactionLabel} Level`);
                                    onClose();
                                }}
                                className="px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Crosshair className="w-3.5 h-3.5" />
                                <span>Snap Price</span>
                            </button>
                        )}
                        {safeExternalUrl && (
                            <a
                                href={safeExternalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                            >
                                <span>Read Full Article</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
