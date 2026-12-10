import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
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
  ForexCrossPairSmtResponse,
  ForexExecutionAnalyticsResponse,
  ForexExecutionOverlayResponse,
  ForexFootprintBar,
  ForexFootprintResponse,
  ForexFootprintSummary,
  ForexHawkesIcebergResponse,
  ForexHawkesSensitivity,
  ForexHawkesSummary,
  ForexHeatmapIntensity,
  ForexLiquidityHeatmapResponse,
  ForexLiveTick,
  ForexPositionItem,
  ForexRegimeConeResponse,
  ForexSessionVwapResponse,
  ForexToxicitySummary,
  ForexToxicityVpinResponse,
} from '@/services/forexService';
import { ForexFootprintInspector } from './ForexFootprintInspector';
import {
  ForexFootprintDisplayMode,
  ForexFootprintPrimitive,
} from './ForexFootprintPrimitive';
import {
  ForexExecutionOverlayPrimitive,
  ForexExecutionReplayPrimitive,
  ForexHawkesPrimitive,
  ForexLiquidityHeatmapPrimitive,
  ForexRegimeConePrimitive,
  ForexSessionVwapPrimitive,
  ForexSmtPrimitive,
  ForexToxicityPrimitive,
} from './quant';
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
  isLiveBrokerCandles?: boolean;
  liveTick?: ForexLiveTick | null;
  openPositions?: ForexPositionItem[];
  showVolume?: boolean;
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
  showSessionVwap?: boolean;
  sessionVwapData?: ForexSessionVwapResponse | null;
  showSessionVwapBands?: boolean;
  showSessionVwapBoxes?: boolean;
  showSessionVwapIb?: boolean;
  showSessionVwapRails?: boolean;
  showExecutionOverlay?: boolean;
  executionOverlayData?: ForexExecutionOverlayResponse | null;
  showExecHmrZones?: boolean;
  showExecNewsMarkers?: boolean;
  showExecRolloverZones?: boolean;
  showRegimeCone?: boolean;
  regimeConeData?: ForexRegimeConeResponse | null;
  showRegimeConeEnvelope?: boolean;
  showRegimeAdrRails?: boolean;
  showToxicityVpin?: boolean;
  toxicityVpinData?: ForexToxicityVpinResponse | null;
  showToxVacuumZones?: boolean;
  showToxThermalStrip?: boolean;
  showToxSkewPulse?: boolean;
  showHawkesIceberg?: boolean;
  hawkesIcebergData?: ForexHawkesIcebergResponse | null;
  hawkesSensitivity?: ForexHawkesSensitivity;
  showHawkesMarkers?: boolean;
  showHawkesIntensityStrip?: boolean;
  showHawkesLivePill?: boolean;
  showCrossPairSmt?: boolean;
  crossPairSmtData?: ForexCrossPairSmtResponse | null;
  showSmtLines?: boolean;
  showSmtSyntheticCurve?: boolean;
  showLiquidityHeatmap?: boolean;
  liquidityHeatmapData?: ForexLiquidityHeatmapResponse | null;
  heatmapIntensity?: ForexHeatmapIntensity;
  showHeatmapThermal?: boolean;
  showHeatmapDepth?: boolean;
  showHeatmapPools?: boolean;
  showHeatmapFvgs?: boolean;
  showExecutionReplay?: boolean;
  executionAnalyticsData?: ForexExecutionAnalyticsResponse | null;
  showReplayMfeMae?: boolean;
  showReplaySltp?: boolean;
  zoomClusterSignal?: number;
  isChartFullscreen?: boolean;
  onToggleChartFullscreen?: () => void;
  onLiveFootprintSummary?: (summary: ForexFootprintSummary) => void;
  onLiveToxicitySummary?: (summary: ForexToxicitySummary) => void;
  onLiveHawkesSummary?: (summary: ForexHawkesSummary) => void;
  onLoadOlderCandles?: (oldestTimeSec: number) => void;
  onRegisterRawTickHandler?: (handler: ((tick: ForexLiveTick) => void) | null) => void;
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
  isLiveBrokerCandles = false,
  liveTick,
  openPositions = [],
  showVolume = true,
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
  showSessionVwap = false,
  sessionVwapData = null,
  showSessionVwapBands = true,
  showSessionVwapBoxes = true,
  showSessionVwapIb = true,
  showSessionVwapRails = true,
  showExecutionOverlay = false,
  executionOverlayData = null,
  showExecHmrZones = true,
  showExecNewsMarkers = true,
  showExecRolloverZones = true,
  showRegimeCone = false,
  regimeConeData = null,
  showRegimeConeEnvelope = true,
  showRegimeAdrRails = true,
  showToxicityVpin = false,
  toxicityVpinData = null,
  showToxVacuumZones = true,
  showToxThermalStrip = true,
  showToxSkewPulse = true,
  showHawkesIceberg = false,
  hawkesIcebergData = null,
  hawkesSensitivity = 'balanced',
  showHawkesMarkers = true,
  showHawkesIntensityStrip = true,
  showHawkesLivePill = true,
  showCrossPairSmt = false,
  crossPairSmtData = null,
  showSmtLines = true,
  showSmtSyntheticCurve = true,
  showLiquidityHeatmap = false,
  liquidityHeatmapData = null,
  heatmapIntensity = 'medium',
  showHeatmapThermal = true,
  showHeatmapDepth = true,
  showHeatmapPools = true,
  showHeatmapFvgs = true,
  showExecutionReplay = false,
  executionAnalyticsData = null,
  showReplayMfeMae = true,
  showReplaySltp = true,
  zoomClusterSignal = 0,
  isChartFullscreen = false,
  onToggleChartFullscreen,
  onLiveFootprintSummary,
  onLiveToxicitySummary,
  onLiveHawkesSummary,
  onLoadOlderCandles,
  onRegisterRawTickHandler,
}) => {
  const { theme } = useTheme();
  const { isThermalGuardActive } = useDeviceProfile();
  const isThermalGuardRef = useRef<boolean>(isThermalGuardActive);
  isThermalGuardRef.current = isThermalGuardActive;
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
  const sessionVwapPrimitiveRef = useRef<ForexSessionVwapPrimitive | null>(null);
  const executionOverlayPrimitiveRef = useRef<ForexExecutionOverlayPrimitive | null>(null);
  const regimeConePrimitiveRef = useRef<ForexRegimeConePrimitive | null>(null);
  const toxicityPrimitiveRef = useRef<ForexToxicityPrimitive | null>(null);
  const hawkesPrimitiveRef = useRef<ForexHawkesPrimitive | null>(null);
  const smtPrimitiveRef = useRef<ForexSmtPrimitive | null>(null);
  const heatmapPrimitiveRef = useRef<ForexLiquidityHeatmapPrimitive | null>(null);
  const executionReplayPrimitiveRef = useRef<ForexExecutionReplayPrimitive | null>(null);
  const appliedRegimeOffsetRef = useRef<number | null>(null);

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
  const hasUserAdjustedZoomRef = useRef<boolean>(false);
  const isSwappingSeriesRef = useRef<boolean>(false);
  const chartStyleRef = useRef<ForexChartStyle>(chartStyle);
  chartStyleRef.current = chartStyle;
  const isLiveBrokerCandlesRef = useRef<boolean>(isLiveBrokerCandles);
  isLiveBrokerCandlesRef.current = isLiveBrokerCandles;
  const showVolumeRef = useRef<boolean>(showVolume);
  showVolumeRef.current = showVolume;
  const precisionRef = useRef<number>(getExnessPriceSpec(symbol).precision);
  const onLoadOlderRef = useRef(onLoadOlderCandles);
  const onLiveFootprintSummaryRef = useRef(onLiveFootprintSummary);
  const onLiveToxicitySummaryRef = useRef(onLiveToxicitySummary);
  const onLiveHawkesSummaryRef = useRef(onLiveHawkesSummary);
  const lastToxSummarySyncMsRef = useRef<number>(0);
  const lastHawkesSummarySyncMsRef = useRef<number>(0);
  const toxicityActiveRef = useRef<boolean>(false);
  toxicityActiveRef.current = Boolean(showToxicityVpin);
  const hawkesActiveRef = useRef<boolean>(false);
  hawkesActiveRef.current = Boolean(showHawkesIceberg);
  const toxicityPipSizeRef = useRef<number>(0.0001);
  toxicityPipSizeRef.current =
    toxicityVpinData?.pip_size ??
    (symbol.toUpperCase().includes('JPY') ? 0.01 : symbol.toUpperCase().startsWith('XAU') ? 0.1 : 0.0001);

  useEffect(() => {
    onLoadOlderRef.current = onLoadOlderCandles;
  }, [onLoadOlderCandles]);

  useEffect(() => {
    onLiveFootprintSummaryRef.current = onLiveFootprintSummary;
  }, [onLiveFootprintSummary]);

  useEffect(() => {
    onLiveToxicitySummaryRef.current = onLiveToxicitySummary;
  }, [onLiveToxicitySummary]);

  useEffect(() => {
    onLiveHawkesSummaryRef.current = onLiveHawkesSummary;
  }, [onLiveHawkesSummary]);

  const [hoverBar, setHoverBar] = useState<ForexCandleItem | null>(null);
  const [liveLatestBar, setLiveLatestBar] = useState<ForexCandleItem | null>(null);
  const [hoverFpBar, setHoverFpBar] = useState<ForexFootprintBar | null>(null);
  const [pinnedFpBar, setPinnedFpBar] = useState<ForexFootprintBar | null>(null);
  const [offGapCount, setOffGapCount] = useState<number>(0);
  const [wideRange, setWideRange] = useState<boolean>(true);
  const [showHud, setShowHud] = useState<boolean>(true);
  const wideRangeRef = useRef<boolean>(wideRange);
  wideRangeRef.current = wideRange;
  const isFootprintActive = showFootprint || chartStyle === 'footprint';
  const footprintActiveRef = useRef<boolean>(isFootprintActive);
  footprintActiveRef.current = isFootprintActive;
  const lastHoverFpTimeRef = useRef<number | null>(null);
  const lastHoverBarSigRef = useRef<string>('');
  const lastHudBarSyncMsRef = useRef<number>(0);
  const lastFpSummarySyncMsRef = useRef<number>(0);
  const lastProcessedTickSigRef = useRef<string>('');
  const lastFpSeriesKeyRef = useRef<string>('');
  const lastCanvasTickRunMsRef = useRef<number>(0);
  const pendingCanvasTickRef = useRef<ForexLiveTick | null>(null);
  const pendingCanvasTimerRef = useRef<number | null>(null);
  const processLiveTickRef = useRef<(tick: ForexLiveTick) => void>(() => {});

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
    hasUserAdjustedZoomRef.current = false;
    isSwappingSeriesRef.current = false;
    pendingCanvasTickRef.current = null;
    if (pendingCanvasTimerRef.current !== null) {
      window.clearTimeout(pendingCanvasTimerRef.current);
      pendingCanvasTimerRef.current = null;
    }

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
    axisPrimitive.setState({ symbol, timeframe, wideRange: wideRangeRef.current, footprintActive: footprintActiveRef.current });
    mainSeries.attachPrimitive(axisPrimitive);
    priceAxisPrimitiveRef.current = axisPrimitive;

    const fpPrimitive = new ForexFootprintPrimitive();
    mainSeries.attachPrimitive(fpPrimitive);
    footprintPrimitiveRef.current = fpPrimitive;

    const svPrimitive = new ForexSessionVwapPrimitive();
    mainSeries.attachPrimitive(svPrimitive);
    sessionVwapPrimitiveRef.current = svPrimitive;

    const execPrimitive = new ForexExecutionOverlayPrimitive();
    mainSeries.attachPrimitive(execPrimitive);
    executionOverlayPrimitiveRef.current = execPrimitive;

    const regPrimitive = new ForexRegimeConePrimitive();
    mainSeries.attachPrimitive(regPrimitive);
    regimeConePrimitiveRef.current = regPrimitive;

    const toxPrimitive = new ForexToxicityPrimitive();
    mainSeries.attachPrimitive(toxPrimitive);
    toxicityPrimitiveRef.current = toxPrimitive;

    const hwkPrimitive = new ForexHawkesPrimitive();
    mainSeries.attachPrimitive(hwkPrimitive);
    hawkesPrimitiveRef.current = hwkPrimitive;

    const smtPrimitive = new ForexSmtPrimitive();
    mainSeries.attachPrimitive(smtPrimitive);
    smtPrimitiveRef.current = smtPrimitive;

    const hmPrimitive = new ForexLiquidityHeatmapPrimitive();
    mainSeries.attachPrimitive(hmPrimitive);
    heatmapPrimitiveRef.current = hmPrimitive;

    const replayPrimitive = new ForexExecutionReplayPrimitive();
    mainSeries.attachPrimitive(replayPrimitive);
    executionReplayPrimitiveRef.current = replayPrimitive;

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

    const isDesktopWidth = () => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
    let scalingPriceAxisByTouch = false;

    const markUserZoom = () => {
      hasUserAdjustedZoomRef.current = true;
    };
    const onTouchStartCapture = (ev: TouchEvent) => {
      if (ev.touches.length !== 1 || !chartRef.current) return;
      const touch = ev.touches[0];
      const rect = el.getBoundingClientRect();
      const rightAxisCell = el.querySelector('tr > td:last-child') as HTMLElement | null;
      const priceAxisW = Math.max(96, chartRef.current.priceScale('right').width() || 96);
      const hitRightAxis =
        (rightAxisCell && ev.target instanceof Node && rightAxisCell.contains(ev.target)) ||
        touch.clientX >= rect.right - priceAxisW;
      if (hitRightAxis) {
        scalingPriceAxisByTouch = true;
        if (!isDesktopWidth()) {
          chartRef.current.applyOptions({
            handleScroll: {
              mouseWheel: true,
              pressedMouseMove: true,
              horzTouchDrag: true,
              vertTouchDrag: true,
            },
          });
        }
      }
    };
    const onTouchEndRestore = (ev: TouchEvent) => {
      if (!scalingPriceAxisByTouch || ev.touches.length > 0) return;
      scalingPriceAxisByTouch = false;
      if (chartRef.current && !isDesktopWidth()) {
        chartRef.current.applyOptions({
          handleScroll: {
            mouseWheel: true,
            pressedMouseMove: true,
            horzTouchDrag: true,
            vertTouchDrag: false,
          },
        });
      }
    };

    el.addEventListener('pointerdown', markUserZoom, { passive: true });
    el.addEventListener('wheel', markUserZoom, { passive: true });
    el.addEventListener('touchstart', markUserZoom, { passive: true });
    el.addEventListener('touchstart', onTouchStartCapture, { capture: true, passive: true });
    window.addEventListener('touchend', onTouchEndRestore, { capture: true, passive: true });
    window.addEventListener('touchcancel', onTouchEndRestore, { capture: true, passive: true });

    const handleResize = () => {
      if (!containerRef.current || !chartRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      if (w > 0 && h > 0) {
        chartRef.current.applyOptions({
          width: w,
          height: h,
          ...(scalingPriceAxisByTouch
            ? {}
            : {
                handleScroll: {
                  mouseWheel: true,
                  pressedMouseMove: true,
                  horzTouchDrag: true,
                  vertTouchDrag: isDesktopWidth(),
                },
              }),
        });
        if (!hasUserAdjustedZoomRef.current && chartStyleRef.current !== 'footprint' && lastCandleCountRef.current > 100) {
          const total = lastCandleCountRef.current;
          const defaultRange = { from: total - 100, to: total - 1 + 6 };
          isSwappingSeriesRef.current = true;
          try {
            chartRef.current.timeScale().setVisibleLogicalRange(defaultRange);
            savedLogicalRangeRef.current = defaultRange;
          } finally {
            isSwappingSeriesRef.current = false;
          }
        }
      }
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(el);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !priceSeriesRef.current) {
        if (lastHoverBarSigRef.current !== '') {
          lastHoverBarSigRef.current = '';
          setHoverBar(null);
        }
        if (lastHoverFpTimeRef.current !== null) {
          lastHoverFpTimeRef.current = null;
          setHoverFpBar(null);
        }
        return;
      }
      const barTimeSec = Number(param.time);
      if (footprintActiveRef.current && lastHoverFpTimeRef.current !== barTimeSec) {
        lastHoverFpTimeRef.current = barTimeSec;
        setHoverFpBar(footprintPrimitiveRef.current?.getBarByTime(barTimeSec) ?? null);
      }
      const d = param.seriesData.get(priceSeriesRef.current) as any;
      if (d) {
        if ('open' in d) {
          const sig = `${d.time}|${d.close}|${d.high}|${d.low}`;
          if (lastHoverBarSigRef.current !== sig) {
            lastHoverBarSigRef.current = sig;
            setHoverBar({
              time: Number(d.time),
              open: d.open,
              high: d.high,
              low: d.low,
              close: d.close,
              volume: 0,
            });
          }
        } else if ('value' in d) {
          const sig = `${d.time}|${d.value}`;
          if (lastHoverBarSigRef.current !== sig) {
            lastHoverBarSigRef.current = sig;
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
      }
    });

    // Tap/Click any candle when Footprint is active to pin the Quant Inspector card (ideal for mobile)
    chart.subscribeClick((param) => {
      if (!footprintActiveRef.current || !param.time) return;
      const barTimeSec = Number(param.time);
      const found = footprintPrimitiveRef.current?.getBarByTime(barTimeSec) ?? null;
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
      el.removeEventListener('pointerdown', markUserZoom);
      el.removeEventListener('wheel', markUserZoom);
      el.removeEventListener('touchstart', markUserZoom);
      el.removeEventListener('touchstart', onTouchStartCapture, true);
      window.removeEventListener('touchend', onTouchEndRestore, true);
      window.removeEventListener('touchcancel', onTouchEndRestore, true);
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
      sessionVwapPrimitiveRef.current = null;
      executionOverlayPrimitiveRef.current = null;
      regimeConePrimitiveRef.current = null;
      toxicityPrimitiveRef.current = null;
      hawkesPrimitiveRef.current = null;
      smtPrimitiveRef.current = null;
      heatmapPrimitiveRef.current = null;
      executionReplayPrimitiveRef.current = null;
      appliedRegimeOffsetRef.current = null;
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
        const prevFpState = footprintPrimitiveRef.current?.state ?? null;
        const prevSvState = sessionVwapPrimitiveRef.current?.state ?? null;
        const prevExecState = executionOverlayPrimitiveRef.current?.state ?? null;
        const prevRegState = regimeConePrimitiveRef.current?.state ?? null;
        const prevToxState = toxicityPrimitiveRef.current?.state ?? null;
        const prevHwkState = hawkesPrimitiveRef.current?.state ?? null;
        const prevSmtState = smtPrimitiveRef.current?.state ?? null;
        const prevHmState = heatmapPrimitiveRef.current?.state ?? null;
        const prevReplayState = executionReplayPrimitiveRef.current?.state ?? null;
        if (ps) {
          chart.removeSeries(ps);
        }
        bidLineRef.current = null;
        askLineRef.current = null;
        posLinesRef.current = [];
        offGapPrimitiveRef.current = null;
        priceAxisPrimitiveRef.current = null;
        footprintPrimitiveRef.current = null;
        sessionVwapPrimitiveRef.current = null;
        executionOverlayPrimitiveRef.current = null;
        regimeConePrimitiveRef.current = null;
        toxicityPrimitiveRef.current = null;
        hawkesPrimitiveRef.current = null;
        smtPrimitiveRef.current = null;
        heatmapPrimitiveRef.current = null;
        executionReplayPrimitiveRef.current = null;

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
        if (prevFpState) {
          fpPrimitive.setState(prevFpState);
        }
        ps.attachPrimitive(fpPrimitive);
        footprintPrimitiveRef.current = fpPrimitive;

        const svPrimitive = new ForexSessionVwapPrimitive();
        if (prevSvState) {
          svPrimitive.setState(prevSvState);
        }
        ps.attachPrimitive(svPrimitive);
        sessionVwapPrimitiveRef.current = svPrimitive;

        const execPrimitive = new ForexExecutionOverlayPrimitive();
        if (prevExecState) {
          execPrimitive.setState(prevExecState);
        }
        ps.attachPrimitive(execPrimitive);
        executionOverlayPrimitiveRef.current = execPrimitive;

        const regPrimitive = new ForexRegimeConePrimitive();
        if (prevRegState) {
          regPrimitive.setState(prevRegState);
        }
        ps.attachPrimitive(regPrimitive);
        regimeConePrimitiveRef.current = regPrimitive;

        const toxPrimitive = new ForexToxicityPrimitive();
        if (prevToxState) {
          toxPrimitive.setState(prevToxState);
        }
        ps.attachPrimitive(toxPrimitive);
        toxicityPrimitiveRef.current = toxPrimitive;

        const hwkPrimitive = new ForexHawkesPrimitive();
        if (prevHwkState) {
          hwkPrimitive.setState(prevHwkState);
        }
        ps.attachPrimitive(hwkPrimitive);
        hawkesPrimitiveRef.current = hwkPrimitive;

        const smtPrimitive = new ForexSmtPrimitive();
        if (prevSmtState) {
          smtPrimitive.setState(prevSmtState);
        }
        ps.attachPrimitive(smtPrimitive);
        smtPrimitiveRef.current = smtPrimitive;

        const hmPrimitive = new ForexLiquidityHeatmapPrimitive();
        if (prevHmState) {
          hmPrimitive.setState(prevHmState);
        }
        ps.attachPrimitive(hmPrimitive);
        heatmapPrimitiveRef.current = hmPrimitive;

        const replayPrimitive = new ForexExecutionReplayPrimitive();
        if (prevReplayState) {
          replayPrimitive.setState(prevReplayState);
        }
        ps.attachPrimitive(replayPrimitive);
        executionReplayPrimitiveRef.current = replayPrimitive;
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

      if (showVolume) {
        vs.setData(
          sorted.map((c) => ({
            time: c.time as Time,
            value: c.volume,
            color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
          }))
        );
      } else {
        vs.setData([]);
      }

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
        footprintActive: footprintActiveRef.current,
      });

      if (lastCandleCountRef.current === 0 && !preservedRange && sorted.length > 0) {
        if (chartStyle === 'footprint') {
          const containerW = containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 900);
          const plotW = Math.max(260, containerW - 104);
          const targetBarSpacing = plotW < 520 ? 48 : 58;
          const windowSize = Math.max(6, Math.min(22, Math.floor(plotW / targetBarSpacing)));
          const clusterRange = {
            from: Math.max(0, sorted.length - windowSize),
            to: sorted.length - 1 + 2,
          };
          chart.timeScale().setVisibleLogicalRange(clusterRange);
          savedLogicalRangeRef.current = clusterRange;
        } else {
          const DEFAULT_VISIBLE_CANDLES = 100;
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

      // Sync latest candle OHLC into Footprint primitive in case footprint arrived before candles
      if (footprintPrimitiveRef.current && lastRawCandleRef.current) {
        footprintPrimitiveRef.current.syncLiveCandle(lastRawCandleRef.current);
      }
    } finally {
      isSwappingSeriesRef.current = false;
    }
  }, [candles, showVolume, showEma, chartStyle, showOffDayGaps, wideRange, timeframe, symbol, activeSeriesKey]);

  // Imperative live tick processor: handles BOTH un-throttled raw WS ticks (zero dropped footprint ticks)
  // and React prop ticks with strict dedup & throttled HUD updates (prevents 60Hz React re-render storms).
  processLiveTickRef.current = (tick: ForexLiveTick) => {
    const ps = priceSeriesRef.current;
    const vs = volumeSeriesRef.current;
    if (!ps || !tick) return;

    // Strictly reject ticks belonging to another symbol or carrying non-positive prices
    if (String(tick.symbol || '').toUpperCase() !== symbol.toUpperCase()) return;

    // Strict Source Isolation: never let public/Yahoo fallback ticks (e.g. GC=F gold futures)
    // corrupt live broker spot candles or draw offset Bid/Ask lines on a live broker chart.
    if (isLiveBrokerCandlesRef.current && tick.is_fallback) {
      return;
    }

    const bid = parseFloat(tick.bid);
    const ask = parseFloat(tick.ask);
    const mid = tick.mid ?? (bid + ask) / 2;
    if (!Number.isFinite(mid) || mid <= 0 || !Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask <= 0) {
      return;
    }
    // Exness REST candles are Bid-priced (price_type="bid"); update live forming bar with Bid
    // so candle close stays pixel-aligned with the Bid line and matches Exness REST resyncs cleanly.
    const liveCandlePrice = broker.toLowerCase() === 'exness' ? bid : mid;

    const tickSig = `${tick.symbol}|${tick.timestamp}|${tick.bid}|${tick.ask}`;
    const isDuplicateTick = lastProcessedTickSigRef.current === tickSig;

    // Always keep Bid/Ask price lines in sync with showBidAskLines toggle (even if tick didn't change)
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
        askLineRef.current.applyOptions({ price: ask, title: `ASK (${tick.spread}p)` });
      } else {
        askLineRef.current = ps.createPriceLine({
          price: ask,
          color: '#10b981',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `ASK (${tick.spread}p)`,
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

    if (isDuplicateTick) {
      priceAxisPrimitiveRef.current?.setState({
        bidPrice: showBidAskLines && Number.isFinite(bid) ? bid : null,
        askPrice: showBidAskLines && Number.isFinite(ask) ? ask : null,
      });
      return;
    }
    lastProcessedTickSigRef.current = tickSig;

    const tickSec = Math.floor(tick.timestamp || Date.now() / 1000);
    const tfSec = getTimeframeSeconds(timeframe);
    const rawLast = lastRawBarKeyRef.current === activeSeriesKey ? lastRawCandleRef.current : null;
    // Align intraday ticks to exact tfSec boundaries; for daily/weekly bars preserve broker session anchor
    const bucketSec =
      tfSec < 86400
        ? Math.floor(tickSec / tfSec) * tfSec
        : rawLast && tickSec >= rawLast.time && tickSec - rawLast.time < tfSec
          ? rawLast.time
          : Math.floor(tickSec / tfSec) * tfSec;
    const marketClosed = isFxMarketClosedUtc(symbol, tickSec);

    // SaaS Outlier Tick Circuit Breaker: reject anomalous >15% single-tick spikes
    if (rawLast && !isPriceConsistentWithAnchor(liveCandlePrice, rawLast.close)) {
      return;
    }

    const nowMs = performance.now();
    let updatedCandleForFp: ForexCandleItem | null = rawLast;

    if (rawLast && Number.isFinite(liveCandlePrice) && !marketClosed) {
      const isNewBar = bucketSec > rawLast.time;
      const priceChanged = isNewBar || liveCandlePrice !== rawLast.close;
      if (priceChanged) {
        const hadGap = isNewBar && bucketSec - rawLast.time > tfSec;
        const newOpen = hadGap ? liveCandlePrice : rawLast.close;
        const updatedRaw: ForexCandleItem = isNewBar
          ? {
              time: bucketSec,
              open: newOpen,
              high: Math.max(newOpen, liveCandlePrice),
              low: Math.min(newOpen, liveCandlePrice),
              close: liveCandlePrice,
              volume: 1,
            }
          : {
              ...rawLast,
              high: Math.max(rawLast.high, liveCandlePrice),
              low: Math.min(rawLast.low, liveCandlePrice),
              close: liveCandlePrice,
              volume: (rawLast.volume || 0) + 1,
            };
        lastRawCandleRef.current = updatedRaw;
        updatedCandleForFp = updatedRaw;

        if (hadGap && offGapPrimitiveRef.current && showOffDayGaps) {
          const liveGap = detectMarketOffGaps([rawLast, updatedRaw], timeframe, symbol);
          if (liveGap.length > 0) {
            offGapPrimitiveRef.current.update([...offGapPrimitiveRef.current.gaps, ...liveGap], true);
          }
        }

        if (vs && showVolumeRef.current) {
          vs.update({
            time: updatedRaw.time as Time,
            value: updatedRaw.volume,
            color: updatedRaw.close >= updatedRaw.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
          });
        }

        let hudCandidate = updatedRaw;
        if (chartStyle === 'line') {
          (ps as ISeriesApi<'Line'>).update({ time: updatedRaw.time as Time, value: updatedRaw.close });
          const curBars = displayBarsRef.current;
          if (curBars.length && curBars[curBars.length - 1].time === updatedRaw.time) {
            curBars[curBars.length - 1] = updatedRaw;
          } else {
            curBars.push(updatedRaw);
          }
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
          hudCandidate = updatedHa;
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
        }

        // Throttle React HUD OHLC text updates (~2.5Hz) while canvas updates at full tick rate
        if (isNewBar || nowMs - lastHudBarSyncMsRef.current >= 400) {
          lastHudBarSyncMsRef.current = nowMs;
          setLiveLatestBar(hudCandidate);
        }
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
      footprintActive: footprintActiveRef.current,
    });

    if (footprintActiveRef.current && !marketClosed && Number.isFinite(bid) && Number.isFinite(ask)) {
      const updatedSummary = footprintPrimitiveRef.current?.applyLiveTick(
        bucketSec,
        bid,
        ask,
        footprintImbalanceRatio,
        updatedCandleForFp,
        Boolean(tick.is_fallback)
      );
      // Throttle parent Ribbon React state update to 1Hz so ticks never cause full page re-renders
      if (updatedSummary && onLiveFootprintSummaryRef.current && nowMs - lastFpSummarySyncMsRef.current >= 1000) {
        lastFpSummarySyncMsRef.current = nowMs;
        onLiveFootprintSummaryRef.current(updatedSummary);
      }
    }

    if (toxicityActiveRef.current && !marketClosed && Number.isFinite(bid) && Number.isFinite(ask)) {
      const spreadVal = parseFloat(tick.spread);
      const updatedTox = toxicityPrimitiveRef.current?.applyLiveTick(
        bucketSec,
        bid,
        ask,
        Number.isFinite(spreadVal) ? spreadVal : 0,
        toxicityPipSizeRef.current,
        Boolean(tick.is_fallback)
      );
      if (updatedTox && onLiveToxicitySummaryRef.current && nowMs - lastToxSummarySyncMsRef.current >= 1000) {
        lastToxSummarySyncMsRef.current = nowMs;
        onLiveToxicitySummaryRef.current(updatedTox);
      }
    }

    if (hawkesActiveRef.current && !marketClosed && Number.isFinite(bid) && Number.isFinite(ask)) {
      const updatedHwk = hawkesPrimitiveRef.current?.applyLiveTick(
        bucketSec,
        bid,
        ask,
        nowMs,
        Boolean(tick.is_fallback)
      );
      if (updatedHwk && onLiveHawkesSummaryRef.current && nowMs - lastHawkesSummarySyncMsRef.current >= 1000) {
        lastHawkesSummarySyncMsRef.current = nowMs;
        onLiveHawkesSummaryRef.current(updatedHwk);
      }
    }
  };

  // Register direct raw WebSocket tick handler with parent.
  // Under Thermal Guard (mobile/tablet 120Hz screens), coalesce rapid ticks to <=10Hz trailing-edge
  // so fast pairs (XAU/USD, BTC/USD) stay responsive without overheating Galaxy/Redmi GPUs.
  useEffect(() => {
    if (!onRegisterRawTickHandler) return;
    const THERMAL_TICK_MIN_INTERVAL_MS = 100;

    const flushPendingCanvasTick = () => {
      pendingCanvasTimerRef.current = null;
      const queued = pendingCanvasTickRef.current;
      pendingCanvasTickRef.current = null;
      if (!queued || document.hidden) return;
      lastCanvasTickRunMsRef.current = performance.now();
      processLiveTickRef.current(queued);
    };

    const handler = (tick: ForexLiveTick) => {
      if (!isThermalGuardRef.current) {
        processLiveTickRef.current(tick);
        return;
      }
      const now = performance.now();
      const elapsed = now - lastCanvasTickRunMsRef.current;
      if (elapsed >= THERMAL_TICK_MIN_INTERVAL_MS) {
        if (pendingCanvasTimerRef.current !== null) {
          window.clearTimeout(pendingCanvasTimerRef.current);
          pendingCanvasTimerRef.current = null;
        }
        pendingCanvasTickRef.current = null;
        lastCanvasTickRunMsRef.current = now;
        processLiveTickRef.current(tick);
      } else {
        pendingCanvasTickRef.current = tick;
        if (pendingCanvasTimerRef.current === null) {
          pendingCanvasTimerRef.current = window.setTimeout(
            flushPendingCanvasTick,
            Math.max(16, THERMAL_TICK_MIN_INTERVAL_MS - elapsed)
          );
        }
      }
    };

    onRegisterRawTickHandler(handler);
    return () => {
      onRegisterRawTickHandler(null);
      pendingCanvasTickRef.current = null;
      if (pendingCanvasTimerRef.current !== null) {
        window.clearTimeout(pendingCanvasTimerRef.current);
        pendingCanvasTimerRef.current = null;
      }
    };
  }, [onRegisterRawTickHandler]);

  // Also process React prop liveTick (deduplicated against raw WS stream) & Bid/Ask toggle changes
  useEffect(() => {
    if (liveTick) {
      processLiveTickRef.current(liveTick);
    } else if (!showBidAskLines && priceSeriesRef.current) {
      if (bidLineRef.current) {
        priceSeriesRef.current.removePriceLine(bidLineRef.current);
        bidLineRef.current = null;
      }
      if (askLineRef.current) {
        priceSeriesRef.current.removePriceLine(askLineRef.current);
        askLineRef.current = null;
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
    lastHoverBarSigRef.current = '';
    lastProcessedTickSigRef.current = '';
    setHoverBar(null);
    setLiveLatestBar(null);
    setHoverFpBar(null);
    setPinnedFpBar(null);
  }, [broker, symbol, timeframe]);

  // 1. Sync Footprint display options, vertical scale breathing room, and candlestick dimming
  // (Kept strictly separate from snapshot data merging so toggles never wipe live tick state!)
  const hasCandles = candles.length > 0;
  useEffect(() => {
    const sv = sessionVwapPrimitiveRef.current;
    if (!sv) return;
    sv.setState({
      enabled: Boolean(showSessionVwap && hasCandles),
      isDark,
      showBands: showSessionVwapBands,
      showSessionBoxes: showSessionVwapBoxes,
      showIbBoxes: showSessionVwapIb,
      showLiquidityRails: showSessionVwapRails,
      decimals: sessionVwapData?.decimals ?? precisionRef.current,
      points: sessionVwapData?.points ?? [],
      sessionBoxes: sessionVwapData?.session_boxes ?? [],
      ibBoxes: sessionVwapData?.ib_boxes ?? [],
      liquidityRails: sessionVwapData?.liquidity_rails ?? [],
    });
  }, [
    showSessionVwap,
    hasCandles,
    isDark,
    showSessionVwapBands,
    showSessionVwapBoxes,
    showSessionVwapIb,
    showSessionVwapRails,
    sessionVwapData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const exec = executionOverlayPrimitiveRef.current;
    if (!exec) return;
    const bars = displayBarsRef.current;
    const lastBar = bars.length > 0 ? bars[bars.length - 1] : null;
    exec.setState({
      enabled: Boolean(showExecutionOverlay && hasCandles),
      isDark,
      showHmrZones: showExecHmrZones,
      showNewsMarkers: showExecNewsMarkers,
      showRolloverZones: showExecRolloverZones,
      timeframeSec: getTimeframeSeconds(timeframe),
      lastBarTime: lastBar?.time ?? 0,
      lastBarIndex: bars.length - 1,
      hmrZones: executionOverlayData?.hmr_zones ?? [],
      newsMarkers: executionOverlayData?.news_markers ?? [],
      rolloverMarkers: executionOverlayData?.rollover_markers ?? [],
    });
  }, [
    showExecutionOverlay,
    hasCandles,
    candles.length,
    isDark,
    showExecHmrZones,
    showExecNewsMarkers,
    showExecRolloverZones,
    executionOverlayData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const reg = regimeConePrimitiveRef.current;
    if (!reg) return;
    const bars = displayBarsRef.current;
    const enabled = Boolean(showRegimeCone && hasCandles);
    reg.setState({
      enabled,
      isDark,
      showCone: showRegimeConeEnvelope,
      showAdrRails: showRegimeAdrRails,
      decimals: regimeConeData?.decimals ?? precisionRef.current,
      lastBarIndex: bars.length - 1,
      conePoints: regimeConeData?.cone_points ?? [],
      summary: regimeConeData?.summary ?? null,
    });

    // Only adjust rightOffset when Regime Cone actually changes required whitespace
    const chart = chartRef.current;
    if (chart) {
      const desiredOffset =
        enabled && showRegimeConeEnvelope
          ? Math.max(12, (regimeConeData?.horizon_bars ?? 16) + 4)
          : 6;
      if (appliedRegimeOffsetRef.current !== desiredOffset) {
        if (enabled || appliedRegimeOffsetRef.current !== null) {
          chart.timeScale().applyOptions({ rightOffset: desiredOffset });
        }
        appliedRegimeOffsetRef.current = desiredOffset;
      }
    }
  }, [
    showRegimeCone,
    hasCandles,
    candles.length,
    isDark,
    showRegimeConeEnvelope,
    showRegimeAdrRails,
    regimeConeData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    toxicityPrimitiveRef.current?.resetLiveClientState();
    hawkesPrimitiveRef.current?.resetLiveClientState();
  }, [broker, symbol, timeframe]);

  useEffect(() => {
    const tox = toxicityPrimitiveRef.current;
    if (!tox) return;
    tox.setState({
      enabled: Boolean(showToxicityVpin && hasCandles),
      isDark,
      showVacuumZones: showToxVacuumZones,
      showThermalStrip: showToxThermalStrip,
      showSkewPulse: showToxSkewPulse,
      hasBottomOffset: Boolean(isFootprintActive && showFootprintDeltaStrip),
      bars: toxicityVpinData?.bars ?? [],
      vacuumZones: toxicityVpinData?.vacuum_zones ?? [],
      summary: toxicityVpinData?.summary ?? null,
    });
  }, [
    showToxicityVpin,
    hasCandles,
    isDark,
    showToxVacuumZones,
    showToxThermalStrip,
    showToxSkewPulse,
    isFootprintActive,
    showFootprintDeltaStrip,
    toxicityVpinData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const hwk = hawkesPrimitiveRef.current;
    if (!hwk) return;
    const fpOffset = isFootprintActive && showFootprintDeltaStrip ? 38 : 0;
    const toxOffset = showToxicityVpin && showToxThermalStrip ? 34 : 0;
    const topOffset = showToxicityVpin && showToxSkewPulse ? 24 : 0;
    hwk.setState({
      enabled: Boolean(showHawkesIceberg && hasCandles),
      isDark,
      sensitivity: hawkesSensitivity,
      showMarkers: showHawkesMarkers,
      showIntensityStrip: showHawkesIntensityStrip,
      showLivePill: showHawkesLivePill,
      bottomOffsetPx: fpOffset + toxOffset,
      topPillOffsetPx: topOffset,
      bars: hawkesIcebergData?.bars ?? [],
      markers: hawkesIcebergData?.markers ?? [],
      summary: hawkesIcebergData?.summary ?? null,
    });
  }, [
    showHawkesIceberg,
    hasCandles,
    isDark,
    hawkesSensitivity,
    showHawkesMarkers,
    showHawkesIntensityStrip,
    showHawkesLivePill,
    isFootprintActive,
    showFootprintDeltaStrip,
    showToxicityVpin,
    showToxThermalStrip,
    showToxSkewPulse,
    hawkesIcebergData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const smt = smtPrimitiveRef.current;
    if (!smt) return;
    const fpOffset = isFootprintActive && showFootprintDeltaStrip ? 38 : 0;
    const toxOffset = showToxicityVpin && showToxThermalStrip ? 34 : 0;
    const hwkOffset = showHawkesIceberg && showHawkesIntensityStrip ? 32 : 0;
    smt.setState({
      enabled: Boolean(showCrossPairSmt && hasCandles),
      isDark,
      showSmtLines,
      showSyntheticCurve: showSmtSyntheticCurve,
      bottomOffsetPx: fpOffset + toxOffset + hwkOffset,
      smtLines: crossPairSmtData?.smt_lines ?? [],
      syntheticSeries: crossPairSmtData?.synthetic_series ?? [],
      syntheticFv: crossPairSmtData?.synthetic_fv ?? null,
    });
  }, [
    showCrossPairSmt,
    hasCandles,
    isDark,
    showSmtLines,
    showSmtSyntheticCurve,
    isFootprintActive,
    showFootprintDeltaStrip,
    showToxicityVpin,
    showToxThermalStrip,
    showHawkesIceberg,
    showHawkesIntensityStrip,
    crossPairSmtData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const hm = heatmapPrimitiveRef.current;
    if (!hm) return;
    const fpOffset = isFootprintActive && showFootprintDeltaStrip ? 38 : 0;
    const toxOffset = showToxicityVpin && showToxThermalStrip ? 34 : 0;
    const hwkOffset = showHawkesIceberg && showHawkesIntensityStrip ? 32 : 0;
    hm.setState({
      enabled: Boolean(showLiquidityHeatmap && hasCandles),
      isDark,
      intensity: heatmapIntensity,
      showHeatmap: showHeatmapThermal,
      showDepthProfile: showHeatmapDepth,
      showPools: showHeatmapPools,
      showFvgs: showHeatmapFvgs,
      bottomOffsetPx: fpOffset + toxOffset + hwkOffset,
      thermalBands: liquidityHeatmapData?.thermal_bands ?? [],
      pools: liquidityHeatmapData?.pools ?? [],
      fvgs: liquidityHeatmapData?.fvgs ?? [],
    });
  }, [
    showLiquidityHeatmap,
    hasCandles,
    isDark,
    heatmapIntensity,
    showHeatmapThermal,
    showHeatmapDepth,
    showHeatmapPools,
    showHeatmapFvgs,
    isFootprintActive,
    showFootprintDeltaStrip,
    showToxicityVpin,
    showToxThermalStrip,
    showHawkesIceberg,
    showHawkesIntensityStrip,
    liquidityHeatmapData,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    const rp = executionReplayPrimitiveRef.current;
    if (!rp) return;
    const fpOffset = isFootprintActive && showFootprintDeltaStrip ? 38 : 0;
    const toxOffset = showToxicityVpin && showToxThermalStrip ? 34 : 0;
    const hwkOffset = showHawkesIceberg && showHawkesIntensityStrip ? 32 : 0;
    rp.setState({
      visible: Boolean(showExecutionReplay && hasCandles),
      isDark,
      data: executionAnalyticsData,
      liveSpotPrice: liveTick?.mid ?? null,
      showMfeMae: showReplayMfeMae,
      showSltp: showReplaySltp,
      showLabels: true,
      bottomOffsetPx: fpOffset + toxOffset + hwkOffset,
    });
  }, [
    showExecutionReplay,
    hasCandles,
    isDark,
    executionAnalyticsData,
    liveTick?.mid,
    showReplayMfeMae,
    showReplaySltp,
    isFootprintActive,
    showFootprintDeltaStrip,
    showToxicityVpin,
    showToxThermalStrip,
    showHawkesIceberg,
    showHawkesIntensityStrip,
    broker,
    symbol,
    timeframe,
  ]);

  useEffect(() => {
    if (!isFootprintActive) {
      setHoverFpBar(null);
      setPinnedFpBar(null);
    }

    const fp = footprintPrimitiveRef.current;
    if (fp) {
      fp.setOptions({
        enabled: isFootprintActive,
        isDark,
        displayMode: footprintDisplayMode,
        showSessionProfile: showFootprintSessionProfile,
        showStackedZones: showFootprintStackedZones,
        showNakedPocs: showFootprintNakedPocs,
        showDivergence: showFootprintDivergence,
        showAbsorption: showFootprintAbsorption,
        showDeltaStrip: showFootprintDeltaStrip,
      });
    }

    // Tighten Y-axis scale margins while preserving breathing room for Footprint Delta Strip / Toxicity / Hawkes Strips
    const chart = chartRef.current;
    if (chart) {
      const hasToxStrip = Boolean(showToxicityVpin && showToxThermalStrip);
      const hasHwkStrip = Boolean(showHawkesIceberg && showHawkesIntensityStrip);
      const extraStrips = (hasToxStrip ? 0.07 : 0) + (hasHwkStrip ? 0.07 : 0);
      const baseBottom = isFootprintActive
        ? showFootprintDeltaStrip
          ? 0.14
          : 0.08
        : showVolume
          ? 0.18
          : 0.08;
      const bottomMargin = Math.min(0.32, baseBottom + extraStrips);
      chart.priceScale('right').applyOptions({
        scaleMargins: isFootprintActive
          ? { top: 0.08, bottom: bottomMargin }
          : { top: 0.14, bottom: bottomMargin },
      });
    }

    priceAxisPrimitiveRef.current?.setState({
      footprintActive: isFootprintActive,
    });

    const ps = priceSeriesRef.current;
    if (ps && seriesKindRef.current === 'candlestick' && lastCandleCountRef.current > 0) {
      const fullDim = chartStyle === 'footprint';
      const overlayDim = !fullDim && isFootprintActive;
      (ps as ISeriesApi<'Candlestick'>).applyOptions({
        upColor: fullDim ? 'rgba(16, 185, 129, 0.14)' : overlayDim ? 'rgba(16, 185, 129, 0.34)' : '#10b981',
        downColor: fullDim ? 'rgba(239, 68, 68, 0.14)' : overlayDim ? 'rgba(239, 68, 68, 0.34)' : '#ef4444',
        borderUpColor: fullDim ? 'rgba(16, 185, 129, 0.38)' : overlayDim ? 'rgba(16, 185, 129, 0.55)' : '#10b981',
        borderDownColor: fullDim ? 'rgba(239, 68, 68, 0.38)' : overlayDim ? 'rgba(239, 68, 68, 0.55)' : '#ef4444',
        wickUpColor: fullDim ? 'rgba(16, 185, 129, 0.45)' : overlayDim ? 'rgba(16, 185, 129, 0.60)' : '#10b981',
        wickDownColor: fullDim ? 'rgba(239, 68, 68, 0.45)' : overlayDim ? 'rgba(239, 68, 68, 0.60)' : '#ef4444',
      });
    }
  }, [
    activeSeriesKey,
    isFootprintActive,
    isDark,
    chartStyle,
    showFootprintSessionProfile,
    showFootprintStackedZones,
    showFootprintNakedPocs,
    showFootprintDivergence,
    showFootprintAbsorption,
    showFootprintDeltaStrip,
    showVolume,
    showToxicityVpin,
    showToxThermalStrip,
    showHawkesIceberg,
    showHawkesIntensityStrip,
    hasCandles,
  ]);

  // 2. Smartly merge backend Footprint snapshots while preserving active live-candle tick accumulation
  useEffect(() => {
    const fp = footprintPrimitiveRef.current;
    if (!fp) return;
    if (!footprintData) {
      if (lastFpSeriesKeyRef.current !== activeSeriesKey) {
        fp.setState({
          bars: [],
          stackedZones: [],
          nakedPocs: [],
          sessionProfile: [],
          summary: null,
        });
      }
      return;
    }

    const isNewSeries = lastFpSeriesKeyRef.current !== activeSeriesKey;
    lastFpSeriesKeyRef.current = activeSeriesKey;

    fp.mergeSnapshot(
      {
        rowSize: footprintData.row_size ?? 0.0001,
        decimals: footprintData.decimals ?? precisionRef.current,
        bars: footprintData.bars ?? [],
        stackedZones: footprintData.stacked_zones ?? [],
        nakedPocs: footprintData.naked_pocs ?? [],
        sessionProfile: footprintData.session_profile ?? [],
        summary: footprintData.summary ?? null,
      },
      lastRawBarKeyRef.current === activeSeriesKey ? lastRawCandleRef.current : null,
      isNewSeries
    );

    if (isFootprintActive) {
      setPinnedFpBar((prev) => (prev ? fp.getBarByTime(prev.time) : null));
    }
  }, [footprintData, activeSeriesKey, isFootprintActive]);

  // 1-Click Zoom to Footprint Cluster View (computes exact bar window from canvas width so barSpacing >= 48–58px)
  useEffect(() => {
    if (!zoomClusterSignal) return;
    const chart = chartRef.current;
    const total = displayBarsRef.current.length;
    if (!chart || total <= 0) return;
    const containerW = containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 900);
    const plotW = Math.max(260, containerW - 104);
    const targetBarSpacing = plotW < 520 ? 48 : 58;
    const windowSize = Math.max(6, Math.min(22, Math.floor(plotW / targetBarSpacing)));
    hasUserAdjustedZoomRef.current = true;
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - windowSize),
      to: total - 1 + 2,
    });
    chart.priceScale('right').applyOptions({ autoScale: true });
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
        {showHud && (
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
        )}

        {/* Right: Live Bid/Ask Pill + Direct Chart Fullscreen Toggle + HUD Collapse Arrow */}
        <div className="flex items-center gap-1.5 ml-auto">
          {showHud && liveTick && (
            <div className="hidden lg:flex px-2.5 py-1 rounded-lg bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/15 items-center gap-2 text-[11px] font-mono tabular-nums shadow-sm">
              <span className="text-rose-600 dark:text-rose-400 font-semibold">B {formatExnessPrice(liveTick.bid, symbol)}</span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">A {formatExnessPrice(liveTick.ask, symbol)}</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-700 dark:text-[#D4AF37] text-[10px] font-bold">
                {liveTick.spread} pips
              </span>
            </div>
          )}

          {showHud && onToggleChartFullscreen && (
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

          <button
            type="button"
            onClick={() => setShowHud((v) => !v)}
            title={showHud ? 'Hide Chart Overlay Badges' : 'Show Chart Overlay Badges'}
            aria-label={showHud ? 'Hide Chart Overlay Badges' : 'Show Chart Overlay Badges'}
            aria-expanded={showHud}
            className="pointer-events-auto flex items-center justify-center p-1 rounded-lg bg-white/90 dark:bg-[#070b14]/90 border border-slate-300 dark:border-white/15 hover:border-amber-500 dark:hover:border-[#D4AF37] text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] shadow-sm cursor-pointer transition-colors"
          >
            {showHud ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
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

      <div ref={containerRef} className="forex-chart-host absolute inset-0 w-full h-full" />
    </div>
  );
};

export const ForexChartCanvas = React.memo(ForexChartCanvasInner);
