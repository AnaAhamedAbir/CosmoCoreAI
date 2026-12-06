import React, { useEffect, useRef, useState } from 'react';
import {
  CandlestickData,
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  LineStyle,
  Time,
} from 'lightweight-charts';
import { ForexCandleItem, ForexLiveTick, ForexPositionItem } from '@/services/forexService';

interface ForexChartCanvasProps {
  broker: string;
  symbol: string;
  timeframe: string;
  candles: ForexCandleItem[];
  liveTick?: ForexLiveTick | null;
  openPositions?: ForexPositionItem[];
  showEma?: boolean;
  showBidAskLines?: boolean;
  showSessions?: boolean;
  onLoadOlderCandles?: (oldestTimeSec: number) => void;
}

function calcEma(candles: ForexCandleItem[], period: number) {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let ema = candles.slice(0, period).reduce((s, c) => s + c.close, 0) / period;
  const out: { time: Time; value: number }[] = [{ time: candles[period - 1].time as Time, value: ema }];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time as Time, value: ema });
  }
  return out;
}

function getPricePrecision(symbol: string): { precision: number; minMove: number } {
  const s = symbol.toUpperCase();
  if (s.includes('JPY')) return { precision: 3, minMove: 0.001 };
  if (s.includes('XAU') || s.includes('XAG') || s.includes('BTC') || s.includes('ETH')) {
    return { precision: 2, minMove: 0.01 };
  }
  return { precision: 5, minMove: 0.00001 };
}

function getSessionLabel(utcHour: number): { name: string; color: string } {
  if (utcHour >= 7 && utcHour < 12) return { name: 'London Session', color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' };
  if (utcHour >= 12 && utcHour < 16) return { name: 'London / NY Overlap (Killzone)', color: 'text-[#D4AF37] border-[#D4AF37]/40 bg-[#D4AF37]/15' };
  if (utcHour >= 16 && utcHour < 21) return { name: 'New York Session', color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' };
  return { name: 'Asian / Sydney Session', color: 'text-violet-400 border-violet-500/30 bg-violet-500/10' };
}

export const ForexChartCanvas: React.FC<ForexChartCanvasProps> = ({
  broker,
  symbol,
  timeframe,
  candles,
  liveTick,
  openPositions = [],
  showEma = true,
  showBidAskLines = true,
  showSessions = true,
  onLoadOlderCandles,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);

  const bidLineRef = useRef<IPriceLine | null>(null);
  const askLineRef = useRef<IPriceLine | null>(null);
  const posLinesRef = useRef<IPriceLine[]>([]);
  const oldestLoadedRef = useRef<number | null>(null);
  const lastCandleCountRef = useRef<number>(0);
  const lastCandleRef = useRef<ForexCandleItem | null>(null);

  const [hoverBar, setHoverBar] = useState<ForexCandleItem | null>(null);

  // Initialize Lightweight Charts v5 instance
  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#050811' },
        textColor: '#94a3b8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.06)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.06)' },
      },
      crosshair: {
        mode: 0,
        vertLine: { color: 'rgba(212, 175, 55, 0.45)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(212, 175, 55, 0.45)', style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: 'rgba(255,255,255,0.08)',
        scaleMargins: { top: 0.1, bottom: 0.18 },
      },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.08)',
        timeVisible: true,
        secondsVisible: timeframe.endsWith('s'),
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });

    const { precision, minMove } = getPricePrecision(symbol);
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderUpColor: '#10b981',
      borderDownColor: '#ef4444',
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
      priceFormat: { type: 'price', precision, minMove },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: 'rgba(56, 189, 248, 0.25)',
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });

    const ema20 = chart.addSeries(LineSeries, {
      color: '#D4AF37',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ema50 = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;

    const handleResize = () => {
      if (!containerRef.current || !chartRef.current) return;
      chartRef.current.applyOptions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(el);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !candleSeriesRef.current) {
        setHoverBar(null);
        return;
      }
      const d = param.seriesData.get(candleSeriesRef.current) as CandlestickData<Time> | undefined;
      if (d) {
        setHoverBar({
          time: Number(d.time),
          open: d.open,
          high: d.high,
          low: d.low,
          close: d.close,
          volume: 0,
        });
      }
    });

    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 5 && oldestLoadedRef.current && onLoadOlderCandles) {
        onLoadOlderCandles(oldestLoadedRef.current);
      }
    });

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema20Ref.current = null;
      ema50Ref.current = null;
      bidLineRef.current = null;
      askLineRef.current = null;
      posLinesRef.current = [];
    };
  }, [symbol, timeframe]);

  // Update candles & EMA series
  useEffect(() => {
    const cs = candleSeriesRef.current;
    const vs = volumeSeriesRef.current;
    const e20 = ema20Ref.current;
    const e50 = ema50Ref.current;
    if (!cs || !vs || !candles.length) return;

    const sorted = [...candles].sort((a, b) => a.time - b.time);
    oldestLoadedRef.current = sorted[0]?.time ?? null;
    lastCandleRef.current = sorted[sorted.length - 1] ?? null;

    const savedRange = lastCandleCountRef.current > 0 ? chartRef.current?.timeScale().getVisibleLogicalRange() : null;
    const prependedCount =
      lastCandleCountRef.current > 0 && sorted.length > lastCandleCountRef.current
        ? sorted.length - lastCandleCountRef.current
        : 0;

    cs.setData(
      sorted.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    vs.setData(
      sorted.map((c) => ({
        time: c.time as Time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
      }))
    );

    if (e20 && e50) {
      if (showEma) {
        e20.setData(calcEma(sorted, 20));
        e50.setData(calcEma(sorted, 50));
      } else {
        e20.setData([]);
        e50.setData([]);
      }
    }

    if (lastCandleCountRef.current === 0 && sorted.length > 0) {
      chartRef.current?.timeScale().fitContent();
    } else if (savedRange && prependedCount > 0) {
      chartRef.current?.timeScale().setVisibleLogicalRange({
        from: savedRange.from + prependedCount,
        to: savedRange.to + prependedCount,
      });
    }
    lastCandleCountRef.current = sorted.length;
  }, [candles, showEma]);

  // Update live tick into last candle + Bid/Ask lines
  useEffect(() => {
    const cs = candleSeriesRef.current;
    if (!cs || !liveTick) return;

    const mid = liveTick.mid ?? (parseFloat(liveTick.bid) + parseFloat(liveTick.ask)) / 2;
    const bid = parseFloat(liveTick.bid);
    const ask = parseFloat(liveTick.ask);

    const last = lastCandleRef.current;
    if (last && Number.isFinite(mid)) {
      const updated = {
        ...last,
        high: Math.max(last.high, mid),
        low: Math.min(last.low, mid),
        close: mid,
      };
      lastCandleRef.current = updated;
      cs.update({
        time: updated.time as Time,
        open: updated.open,
        high: updated.high,
        low: updated.low,
        close: updated.close,
      });
    }

    if (bidLineRef.current) {
      cs.removePriceLine(bidLineRef.current);
      bidLineRef.current = null;
    }
    if (askLineRef.current) {
      cs.removePriceLine(askLineRef.current);
      askLineRef.current = null;
    }

    if (showBidAskLines && Number.isFinite(bid) && Number.isFinite(ask)) {
      bidLineRef.current = cs.createPriceLine({
        price: bid,
        color: '#ef4444',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'BID',
      });
      askLineRef.current = cs.createPriceLine({
        price: ask,
        color: '#10b981',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `ASK (${liveTick.spread}p)`,
      });
    }
  }, [liveTick, showBidAskLines]);

  // Render active Entry / SL / TP price lines on chart
  useEffect(() => {
    const cs = candleSeriesRef.current;
    if (!cs) return;
    posLinesRef.current.forEach((line) => cs.removePriceLine(line));
    posLinesRef.current = [];

    const matching = openPositions.filter((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
    for (const pos of matching) {
      posLinesRef.current.push(
        cs.createPriceLine({
          price: pos.open_price,
          color: pos.side.toLowerCase() === 'buy' ? '#38bdf8' : '#fb923c',
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: `${pos.side.toUpperCase()} ${pos.volume}L`,
        })
      );
      if (pos.stop_loss && pos.stop_loss > 0) {
        posLinesRef.current.push(
          cs.createPriceLine({
            price: pos.stop_loss,
            color: '#ef4444',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          })
        );
      }
      if (pos.take_profit && pos.take_profit > 0) {
        posLinesRef.current.push(
          cs.createPriceLine({
            price: pos.take_profit,
            color: '#10b981',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'TP',
          })
        );
      }
    }
  }, [openPositions, symbol]);

  const latestBar = hoverBar || (candles.length ? candles[candles.length - 1] : null);
  const utcHour = new Date().getUTCHours();
  const session = getSessionLabel(utcHour);

  return (
    <div className="relative w-full h-full bg-[#050811] select-none">
      {/* Top-Left Pro HUD Overlay */}
      <div className="absolute top-2.5 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="px-2.5 py-1 rounded-lg bg-black/65 border border-white/10 backdrop-blur-md flex items-center gap-2 text-[11px] font-mono">
          <span className="font-black text-[#D4AF37] uppercase">{broker}</span>
          <span className="text-white font-bold">{symbol}</span>
          <span className="text-slate-400">{timeframe}</span>
          {latestBar && (
            <span className="hidden md:inline-flex items-center gap-2 text-slate-300 border-l border-white/10 pl-2">
              <span>O <b className="text-white">{latestBar.open}</b></span>
              <span>H <b className="text-emerald-400">{latestBar.high}</b></span>
              <span>L <b className="text-rose-400">{latestBar.low}</b></span>
              <span>C <b className="text-white">{latestBar.close}</b></span>
            </span>
          )}
        </div>

        {showSessions && (
          <span className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold ${session.color}`}>
            {session.name}
          </span>
        )}

        {showEma && (
          <span className="px-2 py-1 rounded-lg bg-black/55 border border-white/10 text-[10px] font-mono text-slate-300 flex items-center gap-2">
            <span className="text-[#D4AF37]">EMA20</span>
            <span className="text-sky-400">EMA50</span>
          </span>
        )}
      </div>

      {/* Live Bid / Ask Spread Pill Top-Right */}
      {liveTick && (
        <div className="absolute top-2.5 right-16 z-20 px-2.5 py-1 rounded-lg bg-black/70 border border-white/10 backdrop-blur-md flex items-center gap-2 text-[11px] font-mono pointer-events-none">
          <span className="text-rose-400">B {liveTick.bid}</span>
          <span className="text-slate-600">|</span>
          <span className="text-emerald-400">A {liveTick.ask}</span>
          <span className="px-1.5 py-0.5 rounded bg-[#D4AF37]/15 text-[#D4AF37] text-[10px] font-bold">
            {liveTick.spread} pips
          </span>
        </div>
      )}

      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
};
