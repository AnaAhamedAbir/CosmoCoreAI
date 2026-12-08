import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import {
  BarData,
  BarSeries,
  CandlestickData,
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineData,
  LineSeries,
  LineStyle,
  Time,
} from 'lightweight-charts';
import {
  ForexCandleItem,
  ForexFootprintBar,
  ForexFootprintResponse,
  ForexFootprintSummary,
  ForexLiveTick,
  ForexPositionItem,
} from '@/services/forexService';
import { ForexFootprintInspector } from './ForexFootprintInspector';
import {
  ForexFootprintDisplayMode,
  ForexFootprintPrimitive,
} from './ForexFootprintPrimitive';
import {
  detectMarketOffGaps,
  ForexOffDayGapPrimitive,
  getTimeframeSeconds,
  isFxMarketClosedUtc,
} from './ForexOffDayGapPrimitive';
import {
  formatExnessPrice,
  ForexPriceAxisPrimitive,
  getExnessPriceSpec,
} from './ForexPriceAxisPrimitive';

export type ForexChartStyle = 'candles' | 'heikin_ashi' | 'bars' | 'line' | 'footprint';

interface ForexChartCanvasProps {
  broker: string;
  symbol: string;
  timeframe: string;
  chartStyle?: ForexChartStyle;
  candles: ForexCandleItem[];
  liveTick?: ForexLiveTick | null;
  openPositions?: ForexPositionItem[];
  showEma?: boolean;
  showBidAskLines?: boolean;
  showSessions?: boolean;
  showOffDayGaps?: boolean;
  showFootprint?: boolean;
  footprintData?: ForexFootprintResponse | null;
  footprintDisplayMode?: ForexFootprintDisplayMode;
  footprintImbalanceRatio?: number;
  showFootprintSessionProfile?: boolean;
  showFootprintStackedZones?: boolean;
  showFootprintNakedPocs?: boolean;
  showFootprintDivergence?: boolean;
  showFootprintAbsorption?: boolean;
  showFootprintInspector?: boolean;
  showFootprintDeltaStrip?: boolean;
  zoomClusterSignal?: number;
  isChartFullscreen?: boolean;
  onToggleChartFullscreen?: () => void;
  onLiveFootprintSummary?: (summary: ForexFootprintSummary) => void;
  onLoadOlderCandles?: (oldestTimeSec: number) => void;
}

const MAX_SINGLE_BAR_DEVIATION_RATIO = 0.45;
const MAX_LIVE_TICK_JUMP_RATIO = 0.15;

/**
 * Sanitize incoming OHLC bars:
 * 1. Enforce strictly positive finite OHLC prices (rejects 0.0 / negative / NaN feed glitches)
 * 2. Bucket-align & merge intraday timestamps so unaligned trailing snapshot bars (O=H=L=C, V=0)
 *    update the active bar instead of rendering a ghost flat candle next to the live bar
 * 3. Normalize high >= max(open, close) and low <= min(open, close)
 * 4. Reject extreme single-bar corrupt spikes (e.g. cross-symbol bleed or 0-low ticks) relative to series median
 */
function sanitizeForexCandles(rawCandles: ForexCandleItem[], timeframe: string): ForexCandleItem[] {
  const tfSec = getTimeframeSeconds(timeframe);
  const isIntraday = tfSec > 0 && tfSec < 86400;
  const dedupMap = new Map<number, ForexCandleItem>();
  let lastBucketKey: number | null = null;

  for (const c of rawCandles) {
    if (
      Number.isFinite(c.time) &&
      c.time > 0 &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.open > 0 &&
      c.high > 0 &&
      c.low > 0 &&
      c.close > 0
    ) {
      const rawSec = Math.floor(c.time);
      const bucketSec = isIntraday
        ? Math.floor(rawSec / tfSec) * tfSec
        : lastBucketKey !== null && rawSec >= lastBucketKey && rawSec - lastBucketKey < tfSec
          ? lastBucketKey
          : rawSec;
      const high = Math.max(c.open, c.high, c.low, c.close);
      const low = Math.min(c.open, c.high, c.low, c.close);
      const vol = Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0;

      const existing = dedupMap.get(bucketSec);
      if (!existing) {
        dedupMap.set(bucketSec, {
          time: bucketSec,
          open: c.open,
          high,
          low,
          close: c.close,
          volume: vol,
        });
        lastBucketKey = bucketSec;
      } else {
        existing.high = Math.max(existing.high, high);
        existing.low = Math.min(existing.low, low);
        existing.close = c.close;
        existing.volume += vol;
      }
    }
  }

  const sorted = Array.from(dedupMap.values()).sort((a, b) => a.time - b.time);
  if (sorted.length < 5) return sorted;

  const closes = sorted.map((c) => c.close).sort((a, b) => a - b);
  const medianClose = closes[Math.floor(closes.length / 2)];
  if (!Number.isFinite(medianClose) || medianClose <= 0) return sorted;

  const minAllowed = medianClose * (1 - MAX_SINGLE_BAR_DEVIATION_RATIO);
  const maxAllowed = medianClose * (1 + MAX_SINGLE_BAR_DEVIATION_RATIO);

  return sorted.filter(
    (c) =>
      c.low >= minAllowed &&
      c.high <= maxAllowed &&
      c.open >= minAllowed &&
      c.open <= maxAllowed &&
      c.close >= minAllowed &&
      c.close <= maxAllowed
  );
}

function isPriceConsistentWithAnchor(price: number, anchor: number, maxRatio = MAX_LIVE_TICK_JUMP_RATIO): boolean {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(anchor) || anchor <= 0) {
    return false;
  }
  return Math.abs(price - anchor) / anchor <= maxRatio;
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

function toHeikinAshi(candles: ForexCandleItem[]): ForexCandleItem[] {
  if (!candles.length) return [];
  const out: ForexCandleItem[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: c.volume,
    });
  }
  return out;
}

type MainSeriesKind = 'candlestick' | 'bar' | 'line';

function getSeriesKind(style: ForexChartStyle): MainSeriesKind {
  if (style === 'bars') return 'bar';
  if (style === 'line') return 'line';
  return 'candlestick';
}

function createMainSeries(
  chart: IChartApi,
  kind: MainSeriesKind,
  precision: number,
  minMove: number
): ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'> | ISeriesApi<'Line'> {
  if (kind === 'bar') {
    return chart.addSeries(BarSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      thinBars: false,
      priceFormat: { type: 'price', precision, minMove },
    });
  }
  if (kind === 'line') {
    return chart.addSeries(LineSeries, {
      color: '#D4AF37',
      lineWidth: 2,
      priceFormat: { type: 'price', precision, minMove },
    });
  }
  return chart.addSeries(CandlestickSeries, {
    upColor: '#10b981',
    downColor: '#ef4444',
    borderUpColor: '#10b981',
    borderDownColor: '#ef4444',
    wickUpColor: '#10b981',
    wickDownColor: '#ef4444',
    priceFormat: { type: 'price', precision, minMove },
  });
}

function getSessionLabel(utcHour: number): { name: string; color: string } {
  if (utcHour >= 7 && utcHour < 12) return { name: 'London Session', color: 'text-sky-700 dark:text-sky-400 border-sky-500/35 bg-sky-500/10' };
  if (utcHour >= 12 && utcHour < 16) return { name: 'London / NY Overlap (Killzone)', color: 'text-amber-800 dark:text-[#D4AF37] border-amber-500/40 dark:border-[#D4AF37]/40 bg-amber-500/15 dark:bg-[#D4AF37]/15' };
  if (utcHour >= 16 && utcHour < 21) return { name: 'New York Session', color: 'text-emerald-700 dark:text-emerald-400 border-emerald-500/35 bg-emerald-500/10' };
  return { name: 'Asian / Sydney Session', color: 'text-violet-700 dark:text-violet-400 border-violet-500/35 bg-violet-500/10' };
}

const ForexChartCanvasInner: React.FC<ForexChartCanvasProps> = ({
  broker,
  symbol,
  timeframe,
  chartStyle = 'candles',
  candles,
  liveTick,
  openPositions = [],
  showEma = true,
  showBidAskLines = true,
  showSessions = true,
  showOffDayGaps = true,
  showFootprint = false,
  footprintData = null,
  footprintDisplayMode = 'bid_ask',
  footprintImbalanceRatio = 3.0,
  showFootprintSessionProfile = true,
  showFootprintStackedZones = true,
  showFootprintNakedPocs = true,
  showFootprintDivergence = true,
  showFootprintAbsorption = true,
  showFootprintInspector = true,
  showFootprintDeltaStrip = true,
  zoomClusterSignal = 0,
  isChartFullscreen = false,
  onToggleChartFullscreen,
  onLiveFootprintSummary,
  onLoadOlderCandles,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const isDarkRef = useRef<boolean>(isDark);
  isDarkRef.current = isDark;
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'> | ISeriesApi<'Line'> | null>(null);
  const seriesKindRef = useRef<MainSeriesKind | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const offGapPrimitiveRef = useRef<ForexOffDayGapPrimitive | null>(null);
  const priceAxisPrimitiveRef = useRef<ForexPriceAxisPrimitive | null>(null);
  const footprintPrimitiveRef = useRef<ForexFootprintPrimitive | null>(null);

  const bidLineRef = useRef<IPriceLine | null>(null);
  const askLineRef = useRef<IPriceLine | null>(null);
  const posLinesRef = useRef<IPriceLine[]>([]);
  const oldestLoadedRef = useRef<number | null>(null);
  const lastCandleCountRef = useRef<number>(0);
  const lastRawCandleRef = useRef<ForexCandleItem | null>(null);
  const lastRawBarKeyRef = useRef<string>('');
  const lastHaCandleRef = useRef<ForexCandleItem | null>(null);
  const displayBarsRef = useRef<ForexCandleItem[]>([]);
  const activeSeriesKey = `${broker.toLowerCase()}|${symbol.toUpperCase()}|${timeframe}`;
  const savedLogicalRangeRef = useRef<{ from: number; to: number } | null>(null);
  const isSwappingSeriesRef = useRef<boolean>(false);
  const chartStyleRef = useRef<ForexChartStyle>(chartStyle);
  chartStyleRef.current = chartStyle;
  const precisionRef = useRef<number>(getExnessPriceSpec(symbol).precision);
  const onLoadOlderRef = useRef(onLoadOlderCandles);
  const onLiveFootprintSummaryRef = useRef(onLiveFootprintSummary);

  useEffect(() => {
    onLoadOlderRef.current = onLoadOlderCandles;
  }, [onLoadOlderCandles]);

  useEffect(() => {
    onLiveFootprintSummaryRef.current = onLiveFootprintSummary;
  }, [onLiveFootprintSummary]);

  const [hoverBar, setHoverBar] = useState<ForexCandleItem | null>(null);
  const [liveLatestBar, setLiveLatestBar] = useState<ForexCandleItem | null>(null);
  const [hoverFpBar, setHoverFpBar] = useState<ForexFootprintBar | null>(null);
  const [pinnedFpBar, setPinnedFpBar] = useState<ForexFootprintBar | null>(null);
  const [offGapCount, setOffGapCount] = useState<number>(0);
  const [wideRange, setWideRange] = useState<boolean>(true);
  const wideRangeRef = useRef<boolean>(wideRange);
  wideRangeRef.current = wideRange;
  const isFootprintActive = showFootprint || chartStyle === 'footprint';
  const footprintActiveRef = useRef<boolean>(isFootprintActive);
  footprintActiveRef.current = isFootprintActive;
  const footprintBarMapRef = useRef<Map<number, ForexFootprintBar>>(new Map());
  const lastHoverFpTimeRef = useRef<number | null>(null);

  // Initialize Lightweight Charts v5 instance (only recreated on broker/symbol/timeframe change so style switches keep pan & zoom!)
  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    lastCandleCountRef.current = 0;
    lastRawCandleRef.current = null;
    lastRawBarKeyRef.current = '';
    lastHaCandleRef.current = null;
    displayBarsRef.current = [];
    oldestLoadedRef.current = null;
    savedLogicalRangeRef.current = null;
    isSwappingSeriesRef.current = false;

    const initialSpec = getExnessPriceSpec(symbol);
    precisionRef.current = initialSpec.precision;

    const darkInit = isDarkRef.current;
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: darkInit ? '#050811' : '#ffffff' },
        textColor: darkInit ? '#94a3b8' : '#334155',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      },
      grid: {
        vertLines: { color: darkInit ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: darkInit ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
      },
      crosshair: {
        mode: 0,
        vertLine: { color: darkInit ? 'rgba(212, 175, 55, 0.45)' : 'rgba(180, 83, 9, 0.45)', style: LineStyle.Dashed },
        horzLine: { color: darkInit ? 'rgba(212, 175, 55, 0.45)' : 'rgba(180, 83, 9, 0.45)', style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: darkInit ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.12)',
        scaleMargins: { top: 0.14, bottom: 0.20 },
        minimumWidth: 96,
        ticksVisible: true,
        ensureEdgeTickMarksVisible: true,
        alignLabels: true,
      },
      localization: {
        priceFormatter: (price: number) =>
          Number.isFinite(price) ? price.toFixed(precisionRef.current) : '—',
      },
      timeScale: {
        borderColor: darkInit ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.12)',
        timeVisible: true,
        secondsVisible: timeframe.endsWith('s'),
        rightOffset: 6,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        // Let vertical finger swipes scroll the mobile page down to Watchlist & Positions instead of trapping the user on the chart
        vertTouchDrag: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
      },
      width: Math.max(el.clientWidth, 300),
      height: Math.max(el.clientHeight, 360),
    });

    const { precision, minMove } = initialSpec;
    const initialKind = getSeriesKind(chartStyleRef.current);
    const mainSeries = createMainSeries(chart, initialKind, precision, minMove);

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
      priceFormat: { type: 'price', precision, minMove },
    });
    const ema50 = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: 'price', precision, minMove },
    });

    chartRef.current = chart;
    priceSeriesRef.current = mainSeries;
    seriesKindRef.current = initialKind;
    volumeSeriesRef.current = volumeSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;

    const gapPrimitive = new ForexOffDayGapPrimitive();
    mainSeries.attachPrimitive(gapPrimitive);
    offGapPrimitiveRef.current = gapPrimitive;

    const axisPrimitive = new ForexPriceAxisPrimitive();
    axisPrimitive.setState({ symbol, timeframe, wideRange: wideRangeRef.current });
    mainSeries.attachPrimitive(axisPrimitive);
    priceAxisPrimitiveRef.current = axisPrimitive;

    const fpPrimitive = new ForexFootprintPrimitive();
    mainSeries.attachPrimitive(fpPrimitive);
    footprintPrimitiveRef.current = fpPrimitive;

    const countdownInterval = window.setInterval(() => {
      if (document.hidden) return;
      priceAxisPrimitiveRef.current?.tickNow(Math.floor(Date.now() / 1000));
    }, 1000);

    const onVisibility = () => {
      if (!document.hidden) {
        priceAxisPrimitiveRef.current?.tickNow(Math.floor(Date.now() / 1000));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const handleResize = () => {
      if (!containerRef.current || !chartRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      if (w > 0 && h > 0) {
        chartRef.current.applyOptions({ width: w, height: h });
      }
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(el);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !priceSeriesRef.current) {
        setHoverBar(null);
        if (lastHoverFpTimeRef.current !== null) {
          lastHoverFpTimeRef.current = null;
          setHoverFpBar(null);
        }
        return;
      }
      const barTimeSec = Number(param.time);
      if (footprintActiveRef.current && lastHoverFpTimeRef.current !== barTimeSec) {
        lastHoverFpTimeRef.current = barTimeSec;
        setHoverFpBar(footprintBarMapRef.current.get(barTimeSec) ?? null);
      }
      const d = param.seriesData.get(priceSeriesRef.current) as any;
      if (d) {
        if ('open' in d) {
          setHoverBar({
            time: Number(d.time),
            open: d.open,
            high: d.high,
            low: d.low,
            close: d.close,
            volume: 0,
          });
        } else if ('value' in d) {
          setHoverBar({
            time: Number(d.time),
            open: d.value,
            high: d.value,
            low: d.value,
            close: d.value,
            volume: 0,
          });
        }
      }
    });

    // Tap/Click any candle when Footprint is active to pin the Quant Inspector card (ideal for mobile)
    chart.subscribeClick((param) => {
      if (!footprintActiveRef.current || !param.time) return;
      const barTimeSec = Number(param.time);
      const found = footprintBarMapRef.current.get(barTimeSec) ?? null;
      if (found) {
        setPinnedFpBar((prev) => (prev && prev.time === found.time ? null : found));
      }
    });

    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (isSwappingSeriesRef.current) return;
      if (range && lastCandleCountRef.current > 0) {
        savedLogicalRangeRef.current = { from: range.from, to: range.to };
      }
      if (range && range.from < 2 && lastCandleCountRef.current > 0 && oldestLoadedRef.current && onLoadOlderRef.current) {
        onLoadOlderRef.current(oldestLoadedRef.current);
      }
    });

    return () => {
      window.clearInterval(countdownInterval);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      seriesKindRef.current = null;
      volumeSeriesRef.current = null;
      ema20Ref.current = null;
      ema50Ref.current = null;
      offGapPrimitiveRef.current = null;
      priceAxisPrimitiveRef.current = null;
      footprintPrimitiveRef.current = null;
      bidLineRef.current = null;
      askLineRef.current = null;
      posLinesRef.current = [];
      savedLogicalRangeRef.current = null;
      lastRawCandleRef.current = null;
      lastRawBarKeyRef.current = '';
      lastHaCandleRef.current = null;
      displayBarsRef.current = [];
    };
  }, [broker, symbol, timeframe]);

  // Update candles, EMA series & seamlessly swap price series style without resetting zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    const vs = volumeSeriesRef.current;
    const e20 = ema20Ref.current;
    const e50 = ema50Ref.current;
    if (!chart || !vs) return;
    if (!candles.length) {
      // Clear stale live-bar refs immediately while next symbol/timeframe candles are loading
      lastCandleCountRef.current = 0;
      lastRawCandleRef.current = null;
      lastRawBarKeyRef.current = '';
      lastHaCandleRef.current = null;
      displayBarsRef.current = [];
      oldestLoadedRef.current = null;
      setLiveLatestBar(null);
      return;
    }

    // Capture the user's exact visible candle window (e.g. 50 zoomed candles) BEFORE any series swap or setData
    const liveRange = chart.timeScale().getVisibleLogicalRange();
    const preservedRange =
      lastCandleCountRef.current > 0
        ? (liveRange ? { from: liveRange.from, to: liveRange.to } : savedLogicalRangeRef.current)
        : null;

    // Sanitize, deduplicate & sort strictly ascending by timestamp (required by lightweight-charts v5)
    const sorted = sanitizeForexCandles(candles, timeframe);
    if (!sorted.length) return;

    // Preserve active live-tick bar progress ONLY when it belongs to the exact same broker|symbol|timeframe
    // and its price range is consistent with the fetched series (prevents cross-symbol spike candles!)
    const prevLiveBar = lastRawBarKeyRef.current === activeSeriesKey ? lastRawCandleRef.current : null;
    const fetchedLast = sorted[sorted.length - 1];
    if (
      prevLiveBar &&
      prevLiveBar.time >= fetchedLast.time &&
      isPriceConsistentWithAnchor(prevLiveBar.open, fetchedLast.close) &&
      isPriceConsistentWithAnchor(prevLiveBar.high, fetchedLast.close) &&
      isPriceConsistentWithAnchor(prevLiveBar.low, fetchedLast.close) &&
      isPriceConsistentWithAnchor(prevLiveBar.close, fetchedLast.close)
    ) {
      if (prevLiveBar.time === fetchedLast.time) {
        sorted[sorted.length - 1] = {
          ...fetchedLast,
          high: Math.max(fetchedLast.high, prevLiveBar.high),
          low: Math.min(fetchedLast.low, prevLiveBar.low),
          close: prevLiveBar.close,
          volume: Math.max(fetchedLast.volume, prevLiveBar.volume),
        };
      } else {
        sorted.push(prevLiveBar);
      }
    }

    const prevOldest = oldestLoadedRef.current;
    oldestLoadedRef.current = sorted[0]?.time ?? null;
    lastRawCandleRef.current = sorted[sorted.length - 1] ?? null;
    lastRawBarKeyRef.current = activeSeriesKey;

    const displayBars = chartStyle === 'heikin_ashi' ? toHeikinAshi(sorted) : sorted;
    displayBarsRef.current = displayBars;
    lastHaCandleRef.current = displayBars[displayBars.length - 1] ?? null;
    setLiveLatestBar(displayBars[displayBars.length - 1] ?? null);

    const refPrice = displayBars[displayBars.length - 1]?.close ?? sorted[sorted.length - 1]?.close;
    const { precision, minMove } = getExnessPriceSpec(symbol, refPrice);
    const prevPrecision = precisionRef.current;
    const precisionChanged = precision !== prevPrecision;
    precisionRef.current = precision;

    const prependedCount =
      prevOldest !== null && sorted[0].time < prevOldest
        ? Math.max(0, sorted.findIndex((c) => c.time >= prevOldest))
        : 0;

    // Swap only the main price series if switching between Candlestick/HA <-> Bars <-> Line
    const desiredKind = getSeriesKind(chartStyle);
    isSwappingSeriesRef.current = true;
    try {
      let ps = priceSeriesRef.current;
      let swappedSeries = false;
      if (!ps || seriesKindRef.current !== desiredKind) {
        if (ps) {
          chart.removeSeries(ps);
        }
        bidLineRef.current = null;
        askLineRef.current = null;
        posLinesRef.current = [];
        offGapPrimitiveRef.current = null;
        priceAxisPrimitiveRef.current = null;
        footprintPrimitiveRef.current = null;

        ps = createMainSeries(chart, desiredKind, precision, minMove);
        priceSeriesRef.current = ps;
        seriesKindRef.current = desiredKind;
        swappedSeries = true;

        const gapPrimitive = new ForexOffDayGapPrimitive();
        ps.attachPrimitive(gapPrimitive);
        offGapPrimitiveRef.current = gapPrimitive;

        const axisPrimitive = new ForexPriceAxisPrimitive();
        ps.attachPrimitive(axisPrimitive);
        priceAxisPrimitiveRef.current = axisPrimitive;

        const fpPrimitive = new ForexFootprintPrimitive();
        ps.attachPrimitive(fpPrimitive);
        footprintPrimitiveRef.current = fpPrimitive;
      }

      // IMPORTANT (Lightweight Charts v5): Update ALL series data BEFORE calling applyOptions({ priceFormat })!
      // Calling e20.applyOptions before ps.setData marks e20's pane view dirty ("options" without "data");
      // when ps.setData re-indexes TimeScale during an active crosshair hover, synchronous hit-testing
      // evaluates e20._g() against stale time indices and throws "Uncaught Error: Value is null".
      if (chartStyle === 'line') {
        (ps as ISeriesApi<'Line'>).setData(
          displayBars.map((c): LineData<Time> => ({ time: c.time as Time, value: c.close }))
        );
      } else if (chartStyle === 'bars') {
        (ps as ISeriesApi<'Bar'>).setData(
          displayBars.map((c): BarData<Time> => ({
            time: c.time as Time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      } else {
        (ps as ISeriesApi<'Candlestick'>).setData(
          displayBars.map((c): CandlestickData<Time> => ({
            time: c.time as Time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
      }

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

      if (precisionChanged) {
        if (!swappedSeries) {
          ps.applyOptions({ priceFormat: { type: 'price', precision, minMove } });
        }
        e20.applyOptions({ priceFormat: { type: 'price', precision, minMove } });
        e50.applyOptions({ priceFormat: { type: 'price', precision, minMove } });
        chart.applyOptions({
          localization: {
            priceFormatter: (price: number) =>
              Number.isFinite(price) ? price.toFixed(precisionRef.current) : '—',
          },
        });
      }

      priceAxisPrimitiveRef.current?.setState({
        symbol,
        timeframe,
        bars: displayBars,
        anchorPrice: displayBars[displayBars.length - 1]?.close ?? null,
        wideRange,
      });

      if (lastCandleCountRef.current === 0 && !preservedRange && sorted.length > 0) {
        const DEFAULT_VISIBLE_CANDLES = 200;
        if (sorted.length > DEFAULT_VISIBLE_CANDLES) {
          const defaultRange = {
            from: sorted.length - DEFAULT_VISIBLE_CANDLES,
            to: sorted.length - 1 + 6,
          };
          chart.timeScale().setVisibleLogicalRange(defaultRange);
          savedLogicalRangeRef.current = defaultRange;
        } else {
          chart.timeScale().fitContent();
          const fitted = chart.timeScale().getVisibleLogicalRange();
          if (fitted) {
            savedLogicalRangeRef.current = { from: fitted.from, to: fitted.to };
          }
        }
      } else if (preservedRange) {
        const nextRange =
          prependedCount > 0
            ? {
                from: preservedRange.from + prependedCount,
                to: preservedRange.to + prependedCount,
              }
            : preservedRange;
        chart.timeScale().setVisibleLogicalRange(nextRange);
        savedLogicalRangeRef.current = nextRange;
      }
      lastCandleCountRef.current = sorted.length;

      // Update Smart Off-Day / Weekend Gap markers & canvas dividers
      const gaps = detectMarketOffGaps(sorted, timeframe, symbol);
      setOffGapCount(gaps.length);
      if (offGapPrimitiveRef.current) {
        offGapPrimitiveRef.current.update(gaps, showOffDayGaps);
      }
    } finally {
      isSwappingSeriesRef.current = false;
    }
  }, [candles, showEma, chartStyle, showOffDayGaps, wideRange, timeframe, symbol, activeSeriesKey]);

  // Update live tick: auto-rollover new candles on timeframe boundary (5-day FX week aware) + Bid/Ask lines
  useEffect(() => {
    const ps = priceSeriesRef.current;
    const vs = volumeSeriesRef.current;
    if (!ps || !liveTick) return;

    // Strictly reject ticks belonging to another symbol or carrying non-positive prices
    if (String(liveTick.symbol || '').toUpperCase() !== symbol.toUpperCase()) return;

    const bid = parseFloat(liveTick.bid);
    const ask = parseFloat(liveTick.ask);
    const mid = liveTick.mid ?? (bid + ask) / 2;
    if (!Number.isFinite(mid) || mid <= 0 || !Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask <= 0) {
      return;
    }

    const tickSec = Math.floor(liveTick.timestamp || Date.now() / 1000);
    const tfSec = getTimeframeSeconds(timeframe);
    const bucketSec = Math.floor(tickSec / tfSec) * tfSec;
    const marketClosed = isFxMarketClosedUtc(symbol, tickSec);

    const rawLast = lastRawBarKeyRef.current === activeSeriesKey ? lastRawCandleRef.current : null;
    // SaaS Outlier Tick Circuit Breaker: reject anomalous >15% single-tick spikes (e.g. stale fallback or feed glitch)
    if (rawLast && !isPriceConsistentWithAnchor(mid, rawLast.close)) {
      return;
    }

    if (rawLast && Number.isFinite(mid) && !marketClosed) {
      const isNewBar = bucketSec > rawLast.time;
      const priceChanged = isNewBar || mid !== rawLast.close;
      if (priceChanged) {
        const hadGap = isNewBar && (bucketSec - rawLast.time) > tfSec;
        const newOpen = hadGap ? mid : rawLast.close;
        const updatedRaw: ForexCandleItem = isNewBar
          ? {
              time: bucketSec,
              open: newOpen,
              high: Math.max(newOpen, mid),
              low: Math.min(newOpen, mid),
              close: mid,
              volume: 1,
            }
          : {
              ...rawLast,
              high: Math.max(rawLast.high, mid),
              low: Math.min(rawLast.low, mid),
              close: mid,
              volume: (rawLast.volume || 0) + 1,
            };
        lastRawCandleRef.current = updatedRaw;

        if (hadGap && offGapPrimitiveRef.current && showOffDayGaps) {
          const liveGap = detectMarketOffGaps([rawLast, updatedRaw], timeframe, symbol);
          if (liveGap.length > 0) {
            offGapPrimitiveRef.current.update([...offGapPrimitiveRef.current.gaps, ...liveGap], true);
          }
        }

        if (vs) {
          vs.update({
            time: updatedRaw.time as Time,
            value: updatedRaw.volume,
            color: updatedRaw.close >= updatedRaw.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
          });
        }

        if (chartStyle === 'line') {
          (ps as ISeriesApi<'Line'>).update({ time: updatedRaw.time as Time, value: updatedRaw.close });
          const curBars = displayBarsRef.current;
          if (curBars.length && curBars[curBars.length - 1].time === updatedRaw.time) {
            curBars[curBars.length - 1] = updatedRaw;
          } else {
            curBars.push(updatedRaw);
          }
          setLiveLatestBar(updatedRaw);
        } else if (chartStyle === 'heikin_ashi' && lastHaCandleRef.current) {
          const prevHa = lastHaCandleRef.current;
          const haOpen = isNewBar ? (prevHa.open + prevHa.close) / 2 : prevHa.open;
          const haClose = (updatedRaw.open + updatedRaw.high + updatedRaw.low + updatedRaw.close) / 4;
          const updatedHa: ForexCandleItem = {
            time: updatedRaw.time,
            open: haOpen,
            high: Math.max(updatedRaw.high, haOpen, haClose),
            low: Math.min(updatedRaw.low, haOpen, haClose),
            close: haClose,
            volume: updatedRaw.volume,
          };
          lastHaCandleRef.current = updatedHa;
          const curBars = displayBarsRef.current;
          if (curBars.length && curBars[curBars.length - 1].time === updatedHa.time) {
            curBars[curBars.length - 1] = updatedHa;
          } else {
            curBars.push(updatedHa);
          }
          (ps as ISeriesApi<'Candlestick'>).update({
            time: updatedHa.time as Time,
            open: updatedHa.open,
            high: updatedHa.high,
            low: updatedHa.low,
            close: updatedHa.close,
          });
          setLiveLatestBar(updatedHa);
        } else {
          const curBars = displayBarsRef.current;
          if (curBars.length && curBars[curBars.length - 1].time === updatedRaw.time) {
            curBars[curBars.length - 1] = updatedRaw;
          } else {
            curBars.push(updatedRaw);
          }
          (ps as ISeriesApi<'Candlestick'> | ISeriesApi<'Bar'>).update({
            time: updatedRaw.time as Time,
            open: updatedRaw.open,
            high: updatedRaw.high,
            low: updatedRaw.low,
            close: updatedRaw.close,
          });
          setLiveLatestBar(updatedRaw);
        }
      }
    }

    // Reuse existing Bid/Ask price lines via applyOptions (zero allocations per tick for cooler mobile GPU/CPU)
    if (showBidAskLines && Number.isFinite(bid) && Number.isFinite(ask)) {
      if (bidLineRef.current) {
        bidLineRef.current.applyOptions({ price: bid });
      } else {
        bidLineRef.current = ps.createPriceLine({
          price: bid,
          color: '#ef4444',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'BID',
        });
      }
      if (askLineRef.current) {
        askLineRef.current.applyOptions({ price: ask, title: `ASK (${liveTick.spread}p)` });
      } else {
        askLineRef.current = ps.createPriceLine({
          price: ask,
          color: '#10b981',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `ASK (${liveTick.spread}p)`,
        });
      }
    } else {
      if (bidLineRef.current) {
        ps.removePriceLine(bidLineRef.current);
        bidLineRef.current = null;
      }
      if (askLineRef.current) {
        ps.removePriceLine(askLineRef.current);
        askLineRef.current = null;
      }
    }

    priceAxisPrimitiveRef.current?.setState({
      symbol,
      timeframe,
      bars: displayBarsRef.current,
      anchorPrice: lastHaCandleRef.current?.close ?? lastRawCandleRef.current?.close ?? null,
      bidPrice: showBidAskLines && Number.isFinite(bid) ? bid : null,
      askPrice: showBidAskLines && Number.isFinite(ask) ? ask : null,
      wideRange: wideRangeRef.current,
    });

    if ((showFootprint || chartStyle === 'footprint') && !marketClosed && Number.isFinite(bid) && Number.isFinite(ask)) {
      const updatedSummary = footprintPrimitiveRef.current?.applyLiveTick(
        bucketSec,
        bid,
        ask,
        footprintImbalanceRatio
      );
      if (updatedSummary && onLiveFootprintSummaryRef.current) {
        onLiveFootprintSummaryRef.current(updatedSummary);
      }
    }
  }, [liveTick, showBidAskLines, chartStyle, timeframe, symbol, showFootprint, footprintImbalanceRatio, activeSeriesKey]);

  // Dynamically apply Light / Dark theme to Lightweight Charts canvas without resetting zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#050811' : '#ffffff' },
        textColor: isDark ? '#94a3b8' : '#334155',
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)' },
      },
      crosshair: {
        vertLine: { color: isDark ? 'rgba(212, 175, 55, 0.45)' : 'rgba(180, 83, 9, 0.45)' },
        horzLine: { color: isDark ? 'rgba(212, 175, 55, 0.45)' : 'rgba(180, 83, 9, 0.45)' },
      },
      rightPriceScale: {
        borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.12)',
      },
      timeScale: {
        borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.12)',
      },
    });
  }, [isDark]);

  // Clear pinned/hover HUD & Footprint Inspector when switching instrument, broker, or timeframe
  useEffect(() => {
    lastHoverFpTimeRef.current = null;
    setHoverBar(null);
    setLiveLatestBar(null);
    setHoverFpBar(null);
    setPinnedFpBar(null);
  }, [broker, symbol, timeframe]);

  // Sync Footprint Primitive state & subtle candlestick dimming when Footprint mode is active
  useEffect(() => {
    const nextMap = new Map<number, ForexFootprintBar>();
    if (footprintData?.bars) {
      for (const b of footprintData.bars) {
        nextMap.set(b.time, b);
      }
    }
    footprintBarMapRef.current = nextMap;
    if (!isFootprintActive) {
      setHoverFpBar(null);
      setPinnedFpBar(null);
    } else if (footprintData?.bars) {
      setPinnedFpBar((prev) => (prev ? nextMap.get(prev.time) ?? null : null));
    }

    const fp = footprintPrimitiveRef.current;
    if (fp) {
      fp.setState({
        enabled: isFootprintActive,
        isDark,
        displayMode: footprintDisplayMode,
        showSessionProfile: showFootprintSessionProfile,
        showStackedZones: showFootprintStackedZones,
        showNakedPocs: showFootprintNakedPocs,
        showDivergence: showFootprintDivergence,
        showAbsorption: showFootprintAbsorption,
        showDeltaStrip: showFootprintDeltaStrip,
        rowSize: footprintData?.row_size ?? 0.0001,
        decimals: footprintData?.decimals ?? precisionRef.current,
        bars: footprintData?.bars ?? [],
        stackedZones: footprintData?.stacked_zones ?? [],
        nakedPocs: footprintData?.naked_pocs ?? [],
        sessionProfile: footprintData?.session_profile ?? [],
        summary: footprintData?.summary ?? null,
      });
    }

    const ps = priceSeriesRef.current;
    if (ps && seriesKindRef.current === 'candlestick' && lastCandleCountRef.current > 0) {
      const dim = chartStyle === 'footprint';
      (ps as ISeriesApi<'Candlestick'>).applyOptions({
        upColor: dim ? 'rgba(16, 185, 129, 0.22)' : '#10b981',
        downColor: dim ? 'rgba(239, 68, 68, 0.22)' : '#ef4444',
        borderUpColor: dim ? 'rgba(16, 185, 129, 0.45)' : '#10b981',
        borderDownColor: dim ? 'rgba(239, 68, 68, 0.45)' : '#ef4444',
        wickUpColor: dim ? 'rgba(16, 185, 129, 0.50)' : '#10b981',
        wickDownColor: dim ? 'rgba(239, 68, 68, 0.50)' : '#ef4444',
      });
    }
  }, [
    isFootprintActive,
    isDark,
    chartStyle,
    footprintData,
    footprintDisplayMode,
    showFootprintSessionProfile,
    showFootprintStackedZones,
    showFootprintNakedPocs,
    showFootprintDivergence,
    showFootprintAbsorption,
    showFootprintDeltaStrip,
    candles.length,
  ]);

  // 1-Click Zoom to Footprint Cluster View (~24 visible candles so full Bid × Ask numbers appear immediately)
  useEffect(() => {
    if (!zoomClusterSignal) return;
    const chart = chartRef.current;
    const total = displayBarsRef.current.length;
    if (!chart || total <= 0) return;
    const windowSize = typeof window !== 'undefined' && window.innerWidth < 768 ? 10 : 24;
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - windowSize),
      to: total - 1 + 2,
    });
  }, [zoomClusterSignal]);

  // Render active Entry / SL / TP price lines on chart
  useEffect(() => {
    const ps = priceSeriesRef.current;
    if (!ps) return;
    posLinesRef.current.forEach((line) => ps.removePriceLine(line));
    posLinesRef.current = [];

    const matching = openPositions.filter((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
    for (const pos of matching) {
      posLinesRef.current.push(
        ps.createPriceLine({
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
          ps.createPriceLine({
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
          ps.createPriceLine({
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
  }, [openPositions, symbol, chartStyle]);

  const latestBar = hoverBar || liveLatestBar || (candles.length ? candles[candles.length - 1] : null);
  const nowSec = Math.floor(Date.now() / 1000);
  const utcHour = new Date().getUTCHours();
  const isCryptoCfd = symbol.toUpperCase().startsWith('BTC') || symbol.toUpperCase().startsWith('ETH');
  const isClosed = isFxMarketClosedUtc(symbol, nowSec);
  const session = getSessionLabel(utcHour);

  return (
    <div className="relative flex-1 w-full h-full min-h-[360px] sm:min-h-[440px] lg:min-h-[460px] bg-white dark:bg-[#050811] select-none">
      {/* Top HUD Overlay Bar (Unified flex wrap prevents Left/Right badge collision at all viewports) */}
      <div className="absolute top-2 left-2.5 right-24 sm:right-28 z-20 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="px-2 sm:px-2.5 py-1 rounded-lg bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/15 flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] font-mono shadow-sm">
            <span className="font-black text-amber-700 dark:text-[#D4AF37] uppercase">{broker}</span>
            <span className="text-slate-900 dark:text-white font-bold">{symbol}</span>
            <span className="text-slate-500 dark:text-slate-400">{timeframe}</span>
            <span className="text-cyan-700 dark:text-cyan-400 uppercase text-[9px] sm:text-[10px] font-bold">
              {chartStyle === 'heikin_ashi' ? 'HA' : chartStyle === 'footprint' ? 'FOOTPRINT' : chartStyle}
            </span>
            {latestBar && (
              <span className="hidden md:inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 border-l border-slate-200 dark:border-white/10 pl-2 tabular-nums">
                <span>O <b className="text-slate-900 dark:text-white">{formatExnessPrice(latestBar.open, symbol, latestBar.close)}</b></span>
                <span>H <b className="text-emerald-600 dark:text-emerald-400">{formatExnessPrice(latestBar.high, symbol, latestBar.close)}</b></span>
                <span>L <b className="text-rose-600 dark:text-rose-400">{formatExnessPrice(latestBar.low, symbol, latestBar.close)}</b></span>
                <span>C <b className="text-slate-900 dark:text-white">{formatExnessPrice(latestBar.close, symbol, latestBar.close)}</b></span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setWideRange((v) => !v);
              chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
            }}
            className={`pointer-events-auto px-2 py-1 rounded-lg border text-[10px] font-mono font-bold cursor-pointer transition-colors shadow-sm ${
              wideRange
                ? 'text-cyan-700 dark:text-cyan-300 border-cyan-500/50 bg-cyan-50 dark:bg-[#08202c] hover:bg-cyan-100 dark:hover:bg-[#0c2d3d]'
                : 'text-slate-700 dark:text-slate-300 border-slate-300 dark:border-white/15 bg-white dark:bg-[#070b14] hover:text-slate-950 dark:hover:text-white'
            }`}
            title="Toggle Exness Wide Price Scale Range & 7+ Digit Precision"
          >
            {wideRange ? 'Range: Wide · 7D+' : 'Range: Tight · 7D+'}
          </button>

          <span
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1.5 shadow-sm ${
              isClosed
                ? 'text-amber-800 dark:text-amber-300 border-amber-500/45 bg-amber-50 dark:bg-[#1f1607]'
                : 'text-emerald-800 dark:text-emerald-300 border-emerald-500/45 bg-emerald-50 dark:bg-[#071f17]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isClosed ? 'bg-amber-500 dark:bg-amber-400' : 'bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]'}`} />
            <span className="sm:hidden">
              {isCryptoCfd ? '24/7' : isClosed ? 'CLOSED' : 'OPEN'}
            </span>
            <span className="hidden sm:inline">
              {isCryptoCfd
                ? '24/7 CRYPTO CFD'
                : isClosed
                  ? 'FX WEEKEND CLOSED · Opens Sun 22:00 UTC'
                  : 'FX MARKET OPEN'}
            </span>
          </span>

          {showSessions && !isClosed && (
            <span className={`hidden sm:inline-flex px-2 py-1 rounded-lg border bg-white dark:bg-[#070b14] text-[10px] font-mono font-bold shadow-sm ${session.color}`}>
              {session.name}
            </span>
          )}

          {showOffDayGaps && offGapCount > 0 && (
            <span className="hidden xl:inline-flex px-2 py-1 rounded-lg bg-amber-50 dark:bg-[#1f1607] border border-amber-500/45 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300 shadow-sm">
              {offGapCount} Off-Day Gap{offGapCount > 1 ? 's' : ''}
            </span>
          )}

          {showEma && (
            <span className="hidden xl:flex px-2 py-1 rounded-lg bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/15 text-[10px] font-mono text-slate-600 dark:text-slate-300 items-center gap-2 shadow-sm">
              <span className="text-amber-700 dark:text-[#D4AF37] font-bold">EMA20</span>
              <span className="text-sky-600 dark:text-sky-400 font-bold">EMA50</span>
            </span>
          )}
        </div>

        {/* Right: Live Bid/Ask Pill + Direct Chart Fullscreen Toggle */}
        <div className="flex items-center gap-1.5 ml-auto">
          {liveTick && (
            <div className="hidden lg:flex px-2.5 py-1 rounded-lg bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/15 items-center gap-2 text-[11px] font-mono tabular-nums shadow-sm">
              <span className="text-rose-600 dark:text-rose-400 font-semibold">B {formatExnessPrice(liveTick.bid, symbol)}</span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">A {formatExnessPrice(liveTick.ask, symbol)}</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-700 dark:text-[#D4AF37] text-[10px] font-bold">
                {liveTick.spread} pips
              </span>
            </div>
          )}

          {onToggleChartFullscreen && (
            <button
              type="button"
              onClick={onToggleChartFullscreen}
              title={isChartFullscreen ? 'Exit Chart Fullscreen (Esc)' : 'Fullscreen Candle Chart'}
              className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/15 hover:border-amber-500 dark:hover:border-[#D4AF37] text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-[#D4AF37] text-[10px] font-mono font-bold shadow-sm cursor-pointer transition-colors"
            >
              {isChartFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isChartFullscreen ? 'Exit' : 'Full'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Phase 2 Interactive Draggable Tap/Hover Candle Footprint Inspector HUD */}
      {isFootprintActive && showFootprintInspector && (pinnedFpBar || hoverFpBar) && (
        <div className="absolute bottom-11 left-2.5 z-30 pointer-events-none">
          <ForexFootprintInspector
            symbol={symbol}
            bar={pinnedFpBar || hoverFpBar}
            pinned={Boolean(pinnedFpBar)}
            onPinBar={(b) => setPinnedFpBar(b)}
            onDismiss={() => {
              setPinnedFpBar(null);
              setHoverFpBar(null);
            }}
          />
        </div>
      )}

      <div ref={containerRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
};

export const ForexChartCanvas = React.memo(ForexChartCanvasInner);
