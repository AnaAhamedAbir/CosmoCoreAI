import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';
import type { SpikeNewsMarker } from '../../../utils/spikeHazardEngine';

export interface TooltipCandleData {
    time: number; // timestamp in seconds or ms
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    delta?: number;
    buyPct?: number;
    pocPrice?: number;
    ichimoku?: {
        tenkan: number | null;
        kijun: number | null;
        cloudTop: number | null;
        cloudBottom: number | null;
    };
    spikeNewsMarker?: SpikeNewsMarker | null;
}

export interface CandlestickTooltipProps {
    candle: TooltipCandleData | null;
    position: { x: number; y: number } | null;
    chartContainerRef: React.RefObject<HTMLDivElement | null>;
    leftAxisOffset?: number;
    rightAxisOffset?: number;
    isMobileCompact?: boolean;
    topLeftSafeOffset?: number;
    topRightSafeOffset?: number;
}

const formatCandlePrice = (p: number): string => {
    if (!Number.isFinite(p)) return '0.00';
    const abs = Math.abs(p);
    if (abs === 0) return '0.00';
    if (abs >= 1000) {
        return p.toLocaleString('en-US', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 2,
        });
    }
    if (abs >= 10) return p.toFixed(2);
    if (abs >= 1) return p.toFixed(4);
    if (abs >= 0.01) return p.toFixed(5);
    if (abs >= 0.0001) return p.toFixed(6);
    if (abs >= 0.00001) return p.toFixed(8);
    return p.toFixed(10);
};

const formatCandleChange = (change: number, refPrice: number): string => {
    if (!Number.isFinite(change)) return '0.00';
    const refAbs = Math.abs(refPrice);
    if (refAbs >= 1000) {
        return change.toLocaleString('en-US', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 2,
        });
    }
    if (refAbs >= 10) return change.toFixed(2);
    if (refAbs >= 1) return change.toFixed(4);
    if (refAbs >= 0.01) return change.toFixed(5);
    if (refAbs >= 0.0001) return change.toFixed(6);
    if (refAbs >= 0.00001) return change.toFixed(8);
    return change.toFixed(10);
};

const formatCandleVol = (v: number): string => {
    if (!Number.isFinite(v) || v <= 0) return '0';
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e5) return `${(v / 1e3).toFixed(1)}K`;
    if (v >= 100) {
        return v.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }
    return v.toFixed(2);
};

const formatCandleTurnover = (v: number): string => {
    if (!Number.isFinite(v) || v <= 0) return '0';
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
    return v.toFixed(2);
};

export const CandlestickTooltip: React.FC<CandlestickTooltipProps> = ({
    candle,
    position,
    chartContainerRef,
    leftAxisOffset = 0,
    rightAxisOffset,
    isMobileCompact,
    topLeftSafeOffset,
    topRightSafeOffset,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const deviceProfile = useDeviceProfile();
    const isPhone = isMobileCompact ?? (deviceProfile.isPhoneMobileUI || deviceProfile.isPhone);

    const resolvedRightAxisOffset = rightAxisOffset ?? (isPhone ? 46 : 64);
    const resolvedTopLeftOffset = topLeftSafeOffset ?? (isPhone ? 6 : 10);
    const resolvedTopRightOffset = topRightSafeOffset ?? (isPhone ? 34 : 10);
    const edgePad = isPhone ? 6 : 8;

    const tooltipRef = useRef<HTMLDivElement>(null);
    const [dockPos, setDockPos] = useState<{ left: number; top: number } | null>(null);

    useLayoutEffect(() => {
        if (!candle || !position || !chartContainerRef.current) {
            setDockPos(null);
            return;
        }
        const containerEl = chartContainerRef.current;
        const containerWidth = containerEl.clientWidth || (isPhone ? 360 : 800);
        const containerHeight = containerEl.clientHeight || (isPhone ? 320 : 500);
        const cardWidth = tooltipRef.current?.offsetWidth || (isPhone ? 124 : 138);
        const cardHeight = tooltipRef.current?.offsetHeight || (isPhone ? 144 : 162);

        const minX = leftAxisOffset + edgePad;
        const maxRightEdge = Math.max(minX + cardWidth, containerWidth - resolvedRightAxisOffset - edgePad);
        const hoverX = position.x + leftAxisOffset;

        // Dock top-left stably (Binance style); flip to top-right only when cursor/finger enters the left card zone
        const dockLeftSide = hoverX > minX + cardWidth + (isPhone ? 20 : 28);
        const nextLeft = dockLeftSide ? minX : Math.max(minX, maxRightEdge - cardWidth);
        const preferredTop = dockLeftSide ? resolvedTopLeftOffset : resolvedTopRightOffset;
        const nextTop = Math.max(4, Math.min(preferredTop, Math.max(4, containerHeight - cardHeight - 4)));

        setDockPos((prev) =>
            prev && prev.left === nextLeft && prev.top === nextTop
                ? prev
                : { left: nextLeft, top: nextTop }
        );
    }, [
        candle,
        position,
        chartContainerRef,
        leftAxisOffset,
        resolvedRightAxisOffset,
        resolvedTopLeftOffset,
        resolvedTopRightOffset,
        edgePad,
        isPhone,
    ]);

    if (!candle || !position) return null;

    const change = candle.close - candle.open;
    const isBullish = change >= 0;
    const percentChange = candle.open > 0 ? (change / candle.open) * 100 : 0;
    const rangePct = candle.open > 0 ? (Math.max(0, candle.high - candle.low) / candle.open) * 100 : 0;
    const turnover = candle.volume > 0 && candle.close > 0 ? candle.volume * candle.close : 0;

    const timeMs = candle.time > 1e11 ? candle.time : candle.time * 1000;
    const dateObj = new Date(timeMs);
    const mm = (dateObj.getUTCMonth() + 1).toString().padStart(2, '0');
    const dd = dateObj.getUTCDate().toString().padStart(2, '0');
    const hh = dateObj.getUTCHours().toString().padStart(2, '0');
    const min = dateObj.getUTCMinutes().toString().padStart(2, '0');
    const sec = dateObj.getUTCSeconds().toString().padStart(2, '0');
    const compactTime = sec !== '00' ? `${mm}-${dd},${hh}:${min}:${sec}` : `${mm}-${dd},${hh}:${min}`;

    const labelClass = isDark ? 'text-[#848E9C]' : 'text-slate-500';
    const valClass = isDark ? 'text-[#EAECEF]' : 'text-slate-900';
    const dirClass = isBullish
        ? isDark ? 'text-[#0ECB81]' : 'text-emerald-600'
        : isDark ? 'text-[#F6465D]' : 'text-rose-600';
    const borderClass = isDark ? 'border-[#2B3139]' : 'border-slate-300';
    const dividerClass = isDark ? 'bg-[#2B3139]' : 'bg-slate-200';

    const hasIchimoku = Boolean(
        candle.ichimoku && (candle.ichimoku.tenkan !== null || candle.ichimoku.kijun !== null)
    );
    const hasExtraRows =
        candle.delta !== undefined ||
        candle.buyPct !== undefined ||
        (candle.pocPrice !== undefined && candle.pocPrice > 0) ||
        hasIchimoku ||
        Boolean(candle.spikeNewsMarker);

    const renderedLeft = dockPos ? dockPos.left : leftAxisOffset + edgePad;
    const renderedTop = dockPos ? dockPos.top : resolvedTopLeftOffset;

    const sizeClass = isPhone
        ? 'w-[124px] px-2 py-1.5 text-[9.5px] leading-[1.32]'
        : 'w-[138px] px-2.5 py-2 text-[10.5px] leading-[1.36]';

    return (
        <div
            ref={tooltipRef}
            style={{
                left: renderedLeft,
                top: renderedTop,
                backgroundColor: isDark ? '#161A25' : '#FFFFFF',
                backdropFilter: 'none',
                WebkitBackdropFilter: 'none',
            }}
            className={`absolute z-50 pointer-events-none select-none rounded-md border ${borderClass} shadow-lg font-mono tabular-nums ${sizeClass}`}
        >
            <div className="flex flex-col gap-[1px]">
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Time</span>
                    <span className={`${valClass} font-medium truncate`}>{compactTime}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Open</span>
                    <span className={`${valClass} font-medium`}>{formatCandlePrice(candle.open)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>High</span>
                    <span className={`${valClass} font-medium`}>{formatCandlePrice(candle.high)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Low</span>
                    <span className={`${valClass} font-medium`}>{formatCandlePrice(candle.low)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Close</span>
                    <span className={`${valClass} font-semibold`}>{formatCandlePrice(candle.close)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Chg</span>
                    <span className={`${dirClass} font-semibold`}>
                        {change > 0 ? '+' : ''}
                        {formatCandleChange(change, Math.max(Math.abs(candle.close), Math.abs(candle.open)))}
                    </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>%Chg</span>
                    <span className={`${dirClass} font-semibold`}>
                        {percentChange > 0 ? '+' : ''}{percentChange.toFixed(2)}%
                    </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Range</span>
                    <span className={`${valClass} font-medium`}>{rangePct.toFixed(2)}%</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Vol</span>
                    <span className={`${valClass} font-medium`}>{formatCandleVol(candle.volume)}</span>
                </div>
                {turnover > 0 && (
                    <div className="flex items-center justify-between gap-1.5">
                        <span className={labelClass}>Txn</span>
                        <span className={`${valClass} font-medium`}>{formatCandleTurnover(turnover)}</span>
                    </div>
                )}

                {hasExtraRows && (
                    <>
                        <div className={`w-full h-px my-0.5 ${dividerClass}`} />
                        {candle.delta !== undefined && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Delta</span>
                                <span
                                    className={`font-semibold ${
                                        candle.delta >= 0
                                            ? isDark ? 'text-[#0ECB81]' : 'text-emerald-600'
                                            : isDark ? 'text-[#F6465D]' : 'text-rose-600'
                                    }`}
                                >
                                    {formatCompactOrderflowNumber(candle.delta, true)}
                                </span>
                            </div>
                        )}
                        {candle.buyPct !== undefined && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Buy%</span>
                                <span className={`${valClass} font-medium`}>{candle.buyPct.toFixed(0)}%</span>
                            </div>
                        )}
                        {candle.pocPrice !== undefined && candle.pocPrice > 0 && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>POC</span>
                                <span className={`${isDark ? 'text-amber-400' : 'text-amber-600'} font-semibold`}>
                                    {formatCandlePrice(candle.pocPrice)}
                                </span>
                            </div>
                        )}
                        {candle.ichimoku?.tenkan !== undefined && candle.ichimoku.tenkan !== null && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className="text-sky-500">Tenkan</span>
                                <span className={`${isDark ? 'text-sky-300' : 'text-sky-700'} font-medium`}>
                                    {formatCandlePrice(candle.ichimoku.tenkan)}
                                </span>
                            </div>
                        )}
                        {candle.ichimoku?.kijun !== undefined && candle.ichimoku.kijun !== null && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className="text-orange-500">Kijun</span>
                                <span className={`${isDark ? 'text-orange-300' : 'text-orange-700'} font-medium`}>
                                    {formatCandlePrice(candle.ichimoku.kijun)}
                                </span>
                            </div>
                        )}
                        {candle.spikeNewsMarker && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Catalyst</span>
                                <span className={`${isDark ? 'text-sky-400' : 'text-sky-600'} font-semibold truncate`}>
                                    {candle.spikeNewsMarker.category === 'MACRO' ? 'Macro' : 'News'}{' '}
                                    {candle.spikeNewsMarker.moveAtrRatio.toFixed(1)}x
                                </span>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};
