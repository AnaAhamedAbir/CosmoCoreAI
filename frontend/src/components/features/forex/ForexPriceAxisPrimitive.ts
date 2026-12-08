import {
  AutoscaleInfo,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { ForexCandleItem } from '@/services/forexService';
import { getTimeframeSeconds, isFxMarketClosedUtc } from './ForexOffDayGapPrimitive';

/**
 * Compute Exness-style minimum-7-digit precision and minMove for any Forex/Metal/Crypto/Index pair.
 * Example outputs:
 *  - EUR/USD (~1.08319)  -> precision 6 (1.083190 = 7 digits)
 *  - USD/JPY (~149.325)  -> precision 4 (149.3250 = 7 digits)
 *  - XAU/USD (~2642.50)  -> precision 3 (2642.500 = 7 digits)
 *  - BTC/USD (~84200.00) -> precision 2 (84200.00 = 7 digits)
 */
export function getExnessPriceSpec(
  symbol: string,
  referencePrice?: number | null
): { precision: number; minMove: number } {
  const s = symbol.toUpperCase();
  let fallbackRef = 1.09;
  let baseDec = 5;

  if (s.includes('JPY')) {
    fallbackRef = 149.3;
    baseDec = 4;
  } else if (s.includes('XAU')) {
    fallbackRef = 2642.5;
    baseDec = 3;
  } else if (s.includes('XAG')) {
    fallbackRef = 31.2;
    baseDec = 5;
  } else if (s.includes('BTC')) {
    fallbackRef = 84200.0;
    baseDec = 2;
  } else if (s.includes('ETH')) {
    fallbackRef = 3200.0;
    baseDec = 3;
  } else if (s.includes('US30') || s.includes('NAS') || s.includes('SPX')) {
    fallbackRef = 42000.0;
    baseDec = 2;
  } else {
    baseDec = 6;
  }

  const ref =
    referencePrice && Number.isFinite(referencePrice) && referencePrice > 0
      ? Math.abs(referencePrice)
      : fallbackRef;

  const intDigits = ref >= 1 ? Math.floor(Math.log10(ref)) + 1 : 1;
  // Guarantee at least 7 numeric digits while keeping Lightweight Charts precision safe [2..8]
  const minTotalDigits = 7;
  const precision = Math.min(8, Math.max(baseDec, minTotalDigits - intDigits));
  const minMove = Number(Math.pow(10, -precision).toFixed(precision));
  return { precision, minMove };
}

export function formatExnessPrice(
  price: number | string | null | undefined,
  symbol: string,
  referencePrice?: number | null
): string {
  const num = typeof price === 'string' ? parseFloat(price) : Number(price);
  if (!Number.isFinite(num)) return '—';
  const { precision } = getExnessPriceSpec(symbol, referencePrice ?? num);
  return num.toFixed(precision);
}

function getComfortableMinSpan(symbol: string, timeframe: string, midPrice: number): number {
  const safeMid = midPrice > 0 ? midPrice : 1.0;
  let ratio = 0.004;
  if (timeframe === '1s' || timeframe === '5s' || timeframe === '15s') ratio = 0.0014;
  else if (timeframe === '1m') ratio = 0.0022;
  else if (timeframe === '3m' || timeframe === '5m') ratio = 0.0032;
  else if (timeframe === '10m' || timeframe === '15m') ratio = 0.0048;
  else if (timeframe === '30m') ratio = 0.0065;
  else if (timeframe === '1h' || timeframe === '2h') ratio = 0.0095;
  else if (timeframe === '4h') ratio = 0.015;
  else if (timeframe === '1d' || timeframe === '1w') ratio = 0.028;

  const s = symbol.toUpperCase();
  if (s.includes('BTC') || s.includes('ETH')) ratio *= 1.35;
  return safeMid * ratio;
}

export function formatCandleCountdown(symbol: string, timeframe: string, nowSec: number): {
  text: string;
  closed: boolean;
  urgent: boolean;
} {
  if (isFxMarketClosedUtc(symbol, nowSec)) {
    return { text: 'WKD OFF', closed: true, urgent: false };
  }
  const tfSec = Math.max(1, getTimeframeSeconds(timeframe));
  const rem = Math.max(0, tfSec - (nowSec % tfSec));
  const hrs = Math.floor(rem / 3600);
  const mins = Math.floor((rem % 3600) / 60);
  const secs = rem % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const text = hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return { text, closed: false, urgent: rem <= 10 };
}

class CountdownPriceAxisView implements ISeriesPrimitiveAxisView {
  private _primitive: ForexPriceAxisPrimitive;

  constructor(primitive: ForexPriceAxisPrimitive) {
    this._primitive = primitive;
  }

  coordinate(): number {
    return this._primitive.cachedCoord;
  }

  text(): string {
    return this._primitive.cachedCountdown.text;
  }

  textColor(): string {
    if (this._primitive.cachedCountdown.closed) return '#fbbf24';
    if (this._primitive.cachedCountdown.urgent) return '#34d399';
    return '#f8fafc';
  }

  backColor(): string {
    if (this._primitive.cachedCountdown.closed) return '#451a03';
    if (this._primitive.cachedCountdown.urgent) return '#064e3b';
    return '#1e293b';
  }

  visible(): boolean {
    return this._primitive.cachedCoord > -5000;
  }

  tickVisible(): boolean {
    return false;
  }
}

/**
 * Lightweight Charts v5 Series Primitive that provides:
 * 1. Exness-style Candle Close Countdown badge rendered directly below the live Bid/Ask / Last price label.
 * 2. Wider dynamic Y-axis AutoScale range padding so tight/flat FX pairs still show an actionable multi-level price ladder.
 */
export class ForexPriceAxisPrimitive implements ISeriesPrimitive<Time> {
  private _attached: SeriesAttachedParameter<Time> | null = null;
  private _symbol = 'EUR/USD';
  private _timeframe = '15m';
  private _bars: ForexCandleItem[] = [];
  private _anchorPrice: number | null = null;
  private _bidPrice: number | null = null;
  private _askPrice: number | null = null;
  private _wideRange = true;
  private _footprintActive = false;
  private _nowSec = Math.floor(Date.now() / 1000);
  private _views: readonly ISeriesPrimitiveAxisView[];

  public cachedCoord = -9999;
  public cachedCountdown = { text: '00:00', closed: false, urgent: false };

  constructor() {
    this._views = [new CountdownPriceAxisView(this)];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this._attached = param;
    this.updateAllViews();
  }

  detached(): void {
    this._attached = null;
  }

  setState(opts: {
    symbol?: string;
    timeframe?: string;
    bars?: ForexCandleItem[];
    anchorPrice?: number | null;
    bidPrice?: number | null;
    askPrice?: number | null;
    wideRange?: boolean;
    footprintActive?: boolean;
  }): void {
    if (opts.symbol !== undefined) this._symbol = opts.symbol;
    if (opts.timeframe !== undefined) this._timeframe = opts.timeframe;
    if (opts.bars !== undefined) this._bars = opts.bars;
    if (opts.anchorPrice !== undefined) this._anchorPrice = opts.anchorPrice;
    if (opts.bidPrice !== undefined) this._bidPrice = opts.bidPrice;
    if (opts.askPrice !== undefined) this._askPrice = opts.askPrice;
    if (opts.wideRange !== undefined) this._wideRange = opts.wideRange;
    if (opts.footprintActive !== undefined) this._footprintActive = opts.footprintActive;
    this.updateAllViews();
    this._attached?.requestUpdate();
  }

  tickNow(nowSec: number): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const prevText = this.cachedCountdown.text;
    const prevUrgent = this.cachedCountdown.urgent;
    const prevClosed = this.cachedCountdown.closed;
    const prevCoord = this.cachedCoord;

    this._nowSec = nowSec;
    this.updateAllViews();

    // Avoid forcing full canvas repaints when nothing changed (e.g. WKD OFF on weekends)
    if (
      this.cachedCountdown.text !== prevText ||
      this.cachedCountdown.urgent !== prevUrgent ||
      this.cachedCountdown.closed !== prevClosed ||
      Math.abs(this.cachedCoord - prevCoord) >= 0.5
    ) {
      this._attached?.requestUpdate();
    }
  }

  updateAllViews(): void {
    this.cachedCountdown = formatCandleCountdown(this._symbol, this._timeframe, this._nowSec);
    if (!this._attached) {
      this.cachedCoord = -9999;
      return;
    }

    const fallbackClose = this._bars.length ? this._bars[this._bars.length - 1].close : null;
    const targetPrice =
      this._bidPrice !== null && Number.isFinite(this._bidPrice)
        ? this._bidPrice
        : this._anchorPrice !== null && Number.isFinite(this._anchorPrice)
          ? this._anchorPrice
          : fallbackClose;

    if (targetPrice === null || !Number.isFinite(targetPrice)) {
      this.cachedCoord = -9999;
      return;
    }

    const y = this._attached.series.priceToCoordinate(targetPrice);
    if (y === null || !Number.isFinite(y)) {
      this.cachedCoord = -9999;
      return;
    }

    // Place 22px directly below the live BID / Last-Price label on the right price axis
    this.cachedCoord = y + 22;
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._views;
  }

  autoscaleInfo(startTimePoint: Logical, endTimePoint: Logical): AutoscaleInfo | null {
    if (!this._wideRange || !this._bars.length) return null;

    const startIdx = Math.max(0, Math.floor(Number(startTimePoint)));
    const endIdx = Math.min(this._bars.length - 1, Math.ceil(Number(endTimePoint)));
    if (endIdx < startIdx) return null;

    let minLow = Infinity;
    let maxHigh = -Infinity;
    for (let i = startIdx; i <= endIdx; i++) {
      const b = this._bars[i];
      if (!Number.isFinite(b.low) || !Number.isFinite(b.high) || b.low <= 0 || b.high <= 0) {
        continue;
      }
      if (b.low < minLow) minLow = b.low;
      if (b.high > maxHigh) maxHigh = b.high;
    }

    // Include live Bid/Ask only when near right edge and consistent with visible range
    if (endIdx >= this._bars.length - 3 && Number.isFinite(minLow) && Number.isFinite(maxHigh)) {
      const refMid = (maxHigh + minLow) / 2;
      if (
        this._bidPrice !== null &&
        Number.isFinite(this._bidPrice) &&
        this._bidPrice > 0 &&
        Math.abs(this._bidPrice - refMid) / refMid <= 0.2
      ) {
        minLow = Math.min(minLow, this._bidPrice);
        maxHigh = Math.max(maxHigh, this._bidPrice);
      }
      if (
        this._askPrice !== null &&
        Number.isFinite(this._askPrice) &&
        this._askPrice > 0 &&
        Math.abs(this._askPrice - refMid) / refMid <= 0.2
      ) {
        minLow = Math.min(minLow, this._askPrice);
        maxHigh = Math.max(maxHigh, this._askPrice);
      }
    }

    if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || minLow <= 0 || maxHigh <= 0) {
      return null;
    }

    const rawSpan = Math.max(0, maxHigh - minLow);
    const mid = (maxHigh + minLow) / 2;
    const minComf = getComfortableMinSpan(this._symbol, this._timeframe, mid);
    // When Footprint mode is active, keep vertical range tighter (~16% breathing room)
    // so candle rows stay tall, readable, and properly fitted instead of vertically squashed.
    const targetHalfSpan = this._footprintActive
      ? Math.max(rawSpan * 0.58, minComf * 0.24)
      : Math.max(rawSpan * 0.85, minComf * 0.55);
    const safeMin = Math.max(minLow * 0.05, mid - targetHalfSpan);

    return {
      priceRange: {
        minValue: safeMin,
        maxValue: mid + targetHalfSpan,
      },
    };
  }
}
