import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { MOCK_CRYPTO_NEWS } from '@/constants';
import { isThermalGuardActive } from '@/utils/deviceProfile';

interface NewsItem {
    id: string | number;
    source: string;
    text: string;
    sentiment: 'positive' | 'negative' | 'neutral' | string;
}

export const MarketWireTicker: React.FC<{ onSignUp: () => void }> = ({ onSignUp }) => {
    const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);
    const [isVisible, setIsVisible] = useState(true);
    const [isHidden, setIsHidden] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.hidden : false
    );
    const containerRef = useRef<HTMLDivElement>(null);
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        const onVis = () => setIsHidden(document.hidden);
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const obs = new IntersectionObserver(
            ([entry]) => setIsVisible(entry.isIntersecting),
            { rootMargin: '60px' }
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    useEffect(() => {
        if (!selectedNews) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedNews(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedNews]);

    return (
        <>
            <div
                ref={containerRef}
                className={`w-full bg-[#050912]/90 border-t border-white/10 py-2 px-4 overflow-hidden flex items-center relative z-20 ${
                    thermalGuard ? '' : 'backdrop-blur-md'
                }`}
            >
                <div className="flex items-center gap-2 px-2.5 py-1 bg-[#F23645]/10 border border-[#F23645]/25 rounded-full flex-shrink-0 mr-4">
                    <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F23645] opacity-75" />
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#F23645]" />
                    </span>
                    <span className="text-[10px] font-bold text-rose-300 uppercase tracking-wider whitespace-nowrap">
                        Sentiment Wire
                    </span>
                </div>
                <div className="flex-1 overflow-hidden relative h-6">
                    <div
                        className="animate-marquee-slow landing-ticker-marquee hover:[animation-play-state:paused] whitespace-nowrap absolute top-0 left-0 flex items-center h-full text-xs sm:text-sm text-slate-400"
                        style={{
                            animationDuration: '65s',
                            animationPlayState: isVisible && !isHidden ? 'running' : 'paused',
                        }}
                    >
                        {[...MOCK_CRYPTO_NEWS, ...MOCK_CRYPTO_NEWS].map((news: NewsItem, i: number) => (
                            <button
                                type="button"
                                key={`${news.id}-${i}`}
                                className="mx-7 flex flex-shrink-0 items-center cursor-pointer hover:text-white transition-colors"
                                onClick={() => setSelectedNews(news)}
                            >
                                <span className="font-mono font-semibold text-slate-500 text-xs mr-2">
                                    [{news.source}]
                                </span>
                                {news.text}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {selectedNews &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Sentiment Wire Headline Details"
                        className={`fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/80 ${
                            thermalGuard ? '' : 'backdrop-blur-md'
                        }`}
                        onClick={() => setSelectedNews(null)}
                    >
                        <div
                            className="bg-[#0B101B] w-full max-w-md rounded-2xl shadow-2xl border border-white/15 overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="h-0.5 bg-gradient-to-r from-[#2962FF] via-cyan-400 to-violet-500" />
                            <div className="p-6 relative">
                                <button
                                    type="button"
                                    onClick={() => setSelectedNews(null)}
                                    aria-label="Close news details"
                                    className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                                <div className="flex items-center gap-3 mb-4">
                                    <span className="px-2.5 py-1 rounded-full bg-[#F23645]/10 text-rose-300 border border-[#F23645]/25 text-[10px] font-bold uppercase tracking-wider">
                                        {selectedNews.source}
                                    </span>
                                    <span className="text-xs text-slate-500 font-mono">Sentiment AI Snapshot</span>
                                </div>
                                <h3 className="text-lg font-bold text-white leading-snug mb-4">
                                    {selectedNews.text}
                                </h3>
                                <div className="p-4 bg-white/[0.04] rounded-xl border border-white/10 mb-5">
                                    <p className="text-sm text-slate-300 leading-relaxed">
                                        <strong className="block mb-1 text-slate-400 text-[11px] uppercase tracking-wider">
                                            NLP Sentiment Polarity
                                        </strong>
                                        Classified:{' '}
                                        <span
                                            className={`font-bold capitalize ${
                                                selectedNews.sentiment === 'positive'
                                                    ? 'text-[#089981]'
                                                    : selectedNews.sentiment === 'negative'
                                                        ? 'text-[#F23645]'
                                                        : 'text-amber-400'
                                            }`}
                                        >
                                            {selectedNews.sentiment}
                                        </span>
                                    </p>
                                </div>
                                <div className="flex gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedNews(null);
                                            onSignUp();
                                        }}
                                        className="flex-1 py-2.5 rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-xs font-semibold text-white transition-colors"
                                    >
                                        Analyze in Sentiment AI
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedNews(null)}
                                        className="px-4 py-2.5 rounded-full bg-white/5 border border-white/10 text-xs text-slate-300 hover:bg-white/10 transition-all"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
};

export default MarketWireTicker;
