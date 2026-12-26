import React from 'react';

interface ChartWatermarkProps {
    leftAxisOffset?: number;
    rightAxisOffset?: number;
    compact?: boolean;
}

/**
 * Binance-style bottom-left institutional chart watermark ("CosmoQuantAI").
 * Renders cleanly behind the transparent Lightweight Charts canvas and L2 Heatmap
 * with zero pointer interference and ultra-lightweight GPU cost on mobile/tablet Chrome.
 */
export const ChartWatermark: React.FC<ChartWatermarkProps> = React.memo(({
    leftAxisOffset = 0,
    rightAxisOffset = 64,
    compact = false,
}) => {
    return (
        <div
            aria-hidden="true"
            className="absolute inset-0 z-[1] pointer-events-none select-none flex items-end justify-start overflow-hidden pl-3 pb-2.5 sm:pl-5 sm:pb-3.5"
            style={{
                left: leftAxisOffset,
                right: rightAxisOffset,
                bottom: 26,
            }}
        >
            <div className="flex items-center gap-2.5 sm:gap-3 text-slate-900/[0.16] dark:text-white/[0.15]">
                {/* Minimalist CosmoQuantAI Geometric Mark (Binance-inspired crisp vector) */}
                <svg
                    viewBox="0 0 40 40"
                    fill="none"
                    className={compact ? 'w-8 h-8 shrink-0' : 'w-10 h-10 sm:w-12 sm:h-12 shrink-0'}
                >
                    <path
                        d="M20 3L35 20L20 37L5 20L20 3Z"
                        stroke="currentColor"
                        strokeWidth="2.8"
                        strokeLinejoin="round"
                    />
                    <path
                        d="M20 10.5L28 20L20 29.5L12 20L20 10.5Z"
                        fill="currentColor"
                    />
                    <circle cx="20" cy="3" r="2.2" fill="currentColor" />
                    <circle cx="35" cy="20" r="2.2" fill="currentColor" />
                    <circle cx="20" cy="37" r="2.2" fill="currentColor" />
                    <circle cx="5" cy="20" r="2.2" fill="currentColor" />
                </svg>

                <div className="flex flex-col leading-none">
                    <span
                        className={`font-sans font-extrabold tracking-[0.04em] whitespace-nowrap ${
                            compact
                                ? 'text-[26px]'
                                : 'text-[36px] sm:text-[42px] md:text-[48px]'
                        }`}
                    >
                        CosmoQuantAI
                    </span>
                </div>
            </div>
        </div>
    );
});

interface ChartCornerLogoProps {
    compact?: boolean;
    isThermalGuard?: boolean;
    className?: string;
}

/**
 * Compact bottom-right CosmoQuantAI brand badge replacing the default
 * Lightweight Charts TradingView attribution logo on Order Flow & CVD panes.
 */
export const ChartCornerLogo: React.FC<ChartCornerLogoProps> = React.memo(({
    compact = false,
    isThermalGuard = false,
    className = '',
}) => {
    return (
        <div
            aria-hidden="true"
            className={`pointer-events-none select-none inline-flex items-center rounded-md border shadow-sm transition-colors ${
                isThermalGuard
                    ? 'bg-white/90 dark:bg-[#070B14]/85'
                    : 'bg-white/80 dark:bg-[#070B14]/75 backdrop-blur-md'
            } border-slate-200/80 dark:border-white/10 ${
                compact ? 'gap-1 px-1.5 py-0.5' : 'gap-1.5 px-2 py-0.5'
            } ${className}`}
        >
            <img
                src="/logo-nav.webp"
                alt="CosmoQuantAI"
                decoding="async"
                className={`object-contain shrink-0 drop-shadow-[0_0_6px_rgba(99,102,241,0.45)] ${
                    compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
                }`}
            />
            <span
                className={`font-sans font-extrabold tracking-tight whitespace-nowrap text-slate-800 dark:text-white/90 ${
                    compact ? 'text-[9.5px]' : 'text-[11px]'
                }`}
            >
                CosmoQuantAI
            </span>
        </div>
    );
});
