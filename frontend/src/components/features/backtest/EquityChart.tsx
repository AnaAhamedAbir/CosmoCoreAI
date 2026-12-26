import React, { useEffect, useRef, useState, useMemo } from 'react';
import { createChart, ColorType, IChartApi, Time, AreaSeries, LineSeries, LineStyle, PriceScaleMode } from 'lightweight-charts';
import { TrendingUp } from 'lucide-react';

interface EquityPoint {
    time: number;
    value: number;
}

interface CompareSeries {
    label: string;
    color: string;
    data: EquityPoint[];
}

interface EquityChartProps {
    data: EquityPoint[];
    benchmarkData?: EquityPoint[];
    compareSeries?: CompareSeries[];
    primaryLabel?: string;
    height?: number;
}

const normalizeTs = (raw: number) => (raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw));

const uniqueSorted = (pts: EquityPoint[]) => {
    const m = new Map<number, number>();
    for (const p of pts || []) {
        if (!p) continue;
        const t = normalizeTs(Number(p.time));
        const v = Number(p.value);
        if (Number.isFinite(t) && Number.isFinite(v)) {
            m.set(t, v);
        }
    }
    return Array.from(m.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([t, v]) => ({ time: t as Time, value: v }));
};

const EquityChart: React.FC<EquityChartProps> = ({
    data = [],
    benchmarkData = [],
    compareSeries = [],
    primaryLabel = 'Strategy',
    height = 300,
}) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const [isLogScale, setIsLogScale] = useState(false);
    const [showBenchmark, setShowBenchmark] = useState(true);

    const sortedPrimary = useMemo(() => uniqueSorted(data), [data]);
    const sortedBenchmark = useMemo(() => uniqueSorted(benchmarkData), [benchmarkData]);
    const sortedCompare = useMemo(
        () =>
            (compareSeries || [])
                .map((cs) => ({ ...cs, points: uniqueSorted(cs.data) }))
                .filter((cs) => cs.points.length > 0),
        [compareSeries]
    );

    const hasAnySeries = sortedPrimary.length > 0 || sortedCompare.length > 0;

    const stats = useMemo(() => {
        if (sortedPrimary.length < 1) return null;
        const first = sortedPrimary[0].value;
        const last = sortedPrimary[sortedPrimary.length - 1].value;
        const stratRet = Number.isFinite(first) && Number.isFinite(last) && first > 0
            ? ((last - first) / first) * 100
            : 0;

        let benchRet: number | null = null;
        if (sortedBenchmark.length > 1) {
            const bFirst = sortedBenchmark[0].value;
            const bLast = sortedBenchmark[sortedBenchmark.length - 1].value;
            if (Number.isFinite(bFirst) && Number.isFinite(bLast) && bFirst > 0) {
                benchRet = ((bLast - bFirst) / bFirst) * 100;
            }
        }
        return {
            stratRet,
            benchRet,
            alpha: benchRet !== null ? stratRet - benchRet : null,
        };
    }, [sortedPrimary, sortedBenchmark]);

    useEffect(() => {
        if (!chartContainerRef.current || !hasAnySeries) return;

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { type: ColorType.Solid, color: 'transparent' },
                textColor: '#9CA3AF',
            },
            grid: {
                vertLines: { color: '#18181B' },
                horzLines: { color: '#18181B' },
            },
            width: chartContainerRef.current.clientWidth,
            height,
            timeScale: {
                timeVisible: true,
                secondsVisible: false,
                borderColor: '#1F1F1F',
            },
            rightPriceScale: {
                borderColor: '#1F1F1F',
                scaleMargins: { top: 0.14, bottom: 0.12 },
                mode: isLogScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
            },
            crosshair: {
                vertLine: { color: '#6366f1', width: 1, style: 3, labelBackgroundColor: '#6366f1' },
                horzLine: { color: '#6366f1', width: 1, style: 3, labelBackgroundColor: '#6366f1' },
            },
        });
        chartRef.current = chart;

        if (sortedPrimary.length > 0) {
            const areaSeries = chart.addSeries(AreaSeries, {
                topColor: 'rgba(59, 130, 246, 0.35)',
                bottomColor: 'rgba(59, 130, 246, 0.0)',
                lineColor: '#3b82f6',
                lineWidth: 2,
                title: primaryLabel,
                crosshairMarkerVisible: true,
                crosshairMarkerRadius: 4,
            });
            areaSeries.setData(sortedPrimary);
        }

        if (showBenchmark && sortedBenchmark.length > 0) {
            const benchSeries = chart.addSeries(LineSeries, {
                color: '#F59E0B',
                lineWidth: 2,
                lineStyle: LineStyle.Dashed,
                title: 'Buy & Hold',
                priceLineVisible: false,
            });
            benchSeries.setData(sortedBenchmark);
        }

        sortedCompare.forEach((cs) => {
            const s = chart.addSeries(LineSeries, {
                color: cs.color,
                lineWidth: 2,
                title: cs.label,
                priceLineVisible: false,
            });
            s.setData(cs.points);
        });

        chart.timeScale().fitContent();

        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (entry.contentRect.width > 0) {
                    chart.applyOptions({ width: entry.contentRect.width, height });
                }
            }
        });
        observer.observe(chartContainerRef.current);

        return () => {
            observer.disconnect();
            chart.remove();
            chartRef.current = null;
        };
    }, [sortedPrimary, sortedBenchmark, sortedCompare, primaryLabel, hasAnySeries, height, isLogScale, showBenchmark]);

    return (
        <div className="relative w-full bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] rounded-xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
                <div className="flex items-center gap-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <TrendingUp size={13} className="text-blue-500" /> Equity Curve
                    </h3>
                    {stats && (
                        <div className="flex items-center gap-2 text-[11px] font-mono">
                            <span className={stats.stratRet >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                Strategy: {stats.stratRet >= 0 ? '+' : ''}{stats.stratRet.toFixed(2)}%
                            </span>
                            {stats.benchRet !== null && (
                                <span className="text-amber-400">
                                    B&amp;H: {stats.benchRet >= 0 ? '+' : ''}{stats.benchRet.toFixed(2)}%
                                </span>
                            )}
                            {stats.alpha !== null && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${stats.alpha >= 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                                    Alpha: {stats.alpha >= 0 ? '+' : ''}{stats.alpha.toFixed(2)}%
                                </span>
                            )}
                        </div>
                    )}
                </div>

                <div className="flex items-center gap-1.5">
                    {sortedBenchmark.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowBenchmark((v) => !v)}
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                                showBenchmark
                                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                    : 'text-slate-500 border-slate-200 dark:border-[#1F1F1F] hover:text-slate-300'
                            }`}
                        >
                            <span className="w-2.5 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />
                            vs Buy &amp; Hold
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setIsLogScale((v) => !v)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                            isLogScale
                                ? 'bg-blue-500/15 text-blue-400 border-blue-500/40'
                                : 'text-slate-500 border-slate-200 dark:border-[#1F1F1F] hover:text-slate-300'
                        }`}
                    >
                        {isLogScale ? 'LOG' : 'LIN'}
                    </button>
                </div>
            </div>
            <div ref={chartContainerRef} className="w-full" style={{ height }} />

            {!hasAnySeries && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-slate-500 text-sm rounded-xl pointer-events-none">
                    No Equity Curve Data
                </div>
            )}
        </div>
    );
};

export default EquityChart;
