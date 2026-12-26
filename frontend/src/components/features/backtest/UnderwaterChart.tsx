import React, { useEffect, useRef, useMemo } from 'react';
import { createChart, ColorType, IChartApi, AreaSeries, Time } from 'lightweight-charts';
import { TrendingDown } from 'lucide-react';

interface DrawdownData {
    time: string | number;
    value: number;
}

interface UnderwaterChartProps {
    data: DrawdownData[];
    height?: number;
}

const normalizeTs = (raw: string | number): number => {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(n)) {
        return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
    }
    const parsed = Date.parse(String(raw));
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : NaN;
};

const UnderwaterChart: React.FC<UnderwaterChartProps> = ({ data = [], height = 180 }) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);

    const formattedData = useMemo(() => {
        if (!Array.isArray(data) || data.length === 0) return [];
        const dedup = new Map<number, number>();
        for (const d of data) {
            if (!d) continue;
            const t = normalizeTs(d.time);
            const rawVal = Number(d.value);
            if (!Number.isFinite(t) || !Number.isFinite(rawVal)) continue;
            const ddVal = rawVal > 0 ? -rawVal : rawVal;
            dedup.set(t, ddVal);
        }
        return Array.from(dedup.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([t, v]) => ({ time: t as Time, value: v }));
    }, [data]);

    const maxDD = useMemo(() => {
        let minVal = 0;
        for (const pt of formattedData) {
            if (pt.value < minVal) minVal = pt.value;
        }
        return minVal;
    }, [formattedData]);

    useEffect(() => {
        if (!chartContainerRef.current) return;

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { type: ColorType.Solid, color: '#0A0A0A' },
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
                scaleMargins: { top: 0.12, bottom: 0.12 },
            },
        });
        chartRef.current = chart;

        const drawdownSeries = chart.addSeries(AreaSeries, {
            topColor: 'rgba(239, 68, 68, 0)',
            bottomColor: 'rgba(239, 68, 68, 0.45)',
            lineColor: '#EF4444',
            lineWidth: 2,
        });

        if (formattedData.length > 0) {
            drawdownSeries.setData(formattedData);
            chart.timeScale().fitContent();
        }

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
    }, [formattedData, height]);

    return (
        <div className="relative w-full bg-white dark:bg-[#0A0A0A] rounded-xl border border-slate-200 dark:border-[#1F1F1F] p-3">
            <div className="flex items-center justify-between mb-2 px-1">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <TrendingDown size={13} className="text-rose-500" /> Drawdown (Underwater)
                </h3>
                <span className="text-[11px] font-mono font-bold text-rose-400">
                    Peak DD: {maxDD.toFixed(2)}%
                </span>
            </div>
            <div ref={chartContainerRef} className="w-full" style={{ height }} />

            {!formattedData.length && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-slate-500 text-sm rounded-xl pointer-events-none">
                    No Drawdown Data
                </div>
            )}
        </div>
    );
};

export default UnderwaterChart;
