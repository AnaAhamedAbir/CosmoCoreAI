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
            className="absolute inset-0 z-[1] pointer-events-none select-none flex items-end justify-start overflow-hidden pl-[74px] pb-2.5 sm:pl-[88px] sm:pb-3.5"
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
 * Bottom-left CosmoQuantAI emblem replacing the default Lightweight Charts
 * TradingView attribution logo on Order Flow & CVD panes.
 */
export const ChartCornerLogo: React.FC<ChartCornerLogoProps> = React.memo(({
    compact = false,
    isThermalGuard = false,
    className = '',
}) => {
    return (
        <div
            aria-hidden="true"
            className={`pointer-events-none select-none inline-flex items-center justify-center ${className}`}
        >
            <img
                src="/logo-nav.webp"
                alt="CosmoQuantAI"
                decoding="async"
                className={`object-contain shrink-0 opacity-90 ${
                    isThermalGuard ? '' : 'drop-shadow-[0_2px_10px_rgba(99,102,241,0.45)]'
                } ${compact ? 'h-14 w-14' : 'h-16 w-16'}`}
            />
        </div>
    );
});
