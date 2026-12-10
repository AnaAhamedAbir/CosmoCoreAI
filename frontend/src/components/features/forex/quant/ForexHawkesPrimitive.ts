import {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import {
  ForexHawkesBarItem,
  ForexHawkesEventMarker,
  ForexHawkesSensitivity,
  ForexHawkesSummary,
} from '@/services/forexService';

export interface ForexHawkesPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  sensitivity: ForexHawkesSensitivity;
  showMarkers: boolean;
  showIntensityStrip: boolean;
  showLivePill: boolean;
  bottomOffsetPx: number;
  topPillOffsetPx: number;
  bars: ForexHawkesBarItem[];
  markers: ForexHawkesEventMarker[];
  summary: ForexHawkesSummary | null;
}

const SENSITIVITY_PARAMS: Record<ForexHawkesSensitivity, { beta: number; branchN: number; burstThresh: number }> = {
  fast: { beta: 0.55, branchN: 0.62, burstThresh: 1.95 },
  balanced: { beta: 0.35, branchN: 0.65, burstThresh: 2.2 },
  smooth: { beta: 0.2, branchN: 0.68, burstThresh: 2.5 },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

class HawkesIcebergRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexHawkesPrimitive;

  constructor(primitive: ForexHawkesPrimitive) {
    this._primitive = primitive;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const { state, attachedParam } = this._primitive;
    if (!state.enabled || !attachedParam) return;

    const { chart, series } = attachedParam;
    const ts = chart.timeScale();

    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hRatio, verticalPixelRatio: vRatio }) => {
      const width = bitmapSize.width;
      const height = bitmapSize.height;
      if (width <= 0 || height <= 0) return;

      ctx.save();
      const fontPx = Math.max(8, Math.round(9 * vRatio));
      ctx.font = `700 ${fontPx}px ui-monospace, monospace`;

      const topSafeY = Math.round(44 * vRatio);

      // Estimate per-bar pixel spacing
      let barStepPx = 8 * hRatio;
      if (state.bars.length >= 2) {
        for (let i = state.bars.length - 1; i >= 1; i--) {
          const x2 = ts.timeToCoordinate(state.bars[i].time as Time);
          const x1 = ts.timeToCoordinate(state.bars[i - 1].time as Time);
          if (x2 !== null && x1 !== null && x2 > x1) {
            barStepPx = Math.max(3 * hRatio, Math.min(48 * hRatio, (x2 - x1) * hRatio));
            break;
          }
        }
      }

      const stripH = Math.round(28 * vRatio);
      const bottomMargin = Math.round((state.bottomOffsetPx + 4) * vRatio);
      const stripTop = height - stripH - bottomMargin;
      const maxPlotY = state.showIntensityStrip ? stripTop - 6 * vRatio : height - 10 * vRatio;

      // 1. ALGO BURST & HIDDEN ICEBERG Event Markers
      if (state.showMarkers && state.markers.length > 0) {
        const placedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

        for (const m of state.markers) {
          const xRaw = ts.timeToCoordinate(m.time as Time);
          const yRaw = series.priceToCoordinate(m.price);
          if (xRaw === null || yRaw === null) continue;

          const x = xRaw * hRatio;
          const y = yRaw * vRatio;
          if (x < -20 * hRatio || x > width + 20 * hRatio) continue;
          if (y < topSafeY - 12 * vRatio || y > maxPlotY + 12 * vRatio) continue;

          const isIceberg = m.event_type.startsWith('ICEBERG');
          const isBuy = m.side === 'buy';

          const accent = isIceberg
            ? state.isDark
              ? 'rgba(251, 191, 36, 0.95)'
              : 'rgba(217, 119, 6, 0.95)'
            : isBuy
              ? state.isDark
                ? 'rgba(34, 211, 238, 0.95)'
                : 'rgba(8, 145, 178, 0.95)'
              : state.isDark
                ? 'rgba(244, 114, 182, 0.95)'
                : 'rgba(219, 39, 119, 0.95)';

          if (isIceberg) {
            // Draw hidden liquidity wall shelf (horizontal institutional absorption rail)
            const wallHalfW = Math.max(10 * hRatio, barStepPx * 1.4);
            ctx.strokeStyle = accent;
            ctx.lineWidth = Math.max(1.5, 2.2 * vRatio);
            ctx.beginPath();
            ctx.moveTo(x - wallHalfW, y);
            ctx.lineTo(x + wallHalfW, y);
            ctx.stroke();

            // Wall end caps
            const capH = 3.5 * vRatio;
            ctx.beginPath();
            ctx.moveTo(x - wallHalfW, y - capH);
            ctx.lineTo(x - wallHalfW, y + capH);
            ctx.moveTo(x + wallHalfW, y - capH);
            ctx.lineTo(x + wallHalfW, y + capH);
            ctx.stroke();
          } else {
            // Draw directional ALGO BURST chevron/diamond marker
            const r = Math.max(3.5, 4.5 * hRatio);
            ctx.fillStyle = accent;
            ctx.beginPath();
            if (isBuy) {
              ctx.moveTo(x, y + 3 * vRatio);
              ctx.lineTo(x - r, y + 3 * vRatio + r * 1.35);
              ctx.lineTo(x + r, y + 3 * vRatio + r * 1.35);
            } else {
              ctx.moveTo(x, y - 3 * vRatio);
              ctx.lineTo(x - r, y - 3 * vRatio - r * 1.35);
              ctx.lineTo(x + r, y - 3 * vRatio - r * 1.35);
            }
            ctx.closePath();
            ctx.fill();
          }

          // Compact marker pill with 2D overlap suppression
          const shortLabel = isIceberg
            ? isBuy
              ? 'ICEBERG BID'
              : 'ICEBERG ASK'
            : isBuy
              ? `BURST ↑ ${m.burst_ratio.toFixed(1)}×`
              : `BURST ↓ ${m.burst_ratio.toFixed(1)}×`;

          const tw = ctx.measureText(shortLabel).width;
          const padX = Math.round(4.5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(14 * vRatio);
          const pillX = clamp(x - pillW / 2, 4 * hRatio, width - pillW - 4 * hRatio);
          const pillY = isBuy
            ? clamp(y + 11 * vRatio, topSafeY, maxPlotY - pillH)
            : clamp(y - pillH - 11 * vRatio, topSafeY, maxPlotY - pillH);

          const collides = placedBoxes.some(
            (b) =>
              pillX < b.x + b.w + 4 * hRatio &&
              pillX + pillW + 4 * hRatio > b.x &&
              pillY < b.y + b.h + 2 * vRatio &&
              pillY + pillH + 2 * vRatio > b.y
          );
          if (!collides) {
            placedBoxes.push({ x: pillX, y: pillY, w: pillW, h: pillH });
            ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)';
            ctx.strokeStyle = accent;
            ctx.lineWidth = Math.max(1, hRatio);
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3.5 * hRatio);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = accent;
            ctx.textBaseline = 'middle';
            ctx.fillText(shortLabel, pillX + padX, pillY + pillH / 2);
          }
        }
      }

      // 2. Bottom Hawkes λ(t) Intensity Spark-Ribbon
      if (state.showIntensityStrip && state.bars.length > 0 && stripTop > topSafeY + 14 * vRatio) {
        const stripBot = stripTop + stripH;

        ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.68)' : 'rgba(248, 250, 252, 0.78)';
        ctx.fillRect(0, stripTop, width, stripH);

        ctx.strokeStyle = state.isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.12)';
        ctx.lineWidth = Math.max(1, hRatio);
        ctx.beginPath();
        ctx.moveTo(0, stripTop + 0.5);
        ctx.lineTo(width, stripTop + 0.5);
        ctx.stroke();

        // 2.2x Burst Threshold dashed reference line (normalized to 4.5x cap)
        const threshY = stripBot - (2.2 / 4.5) * (stripH - 4 * vRatio);
        ctx.strokeStyle = state.isDark ? 'rgba(34, 211, 238, 0.34)' : 'rgba(8, 145, 178, 0.32)';
        ctx.setLineDash([3 * hRatio, 3 * hRatio]);
        ctx.beginPath();
        ctx.moveTo(0, threshY);
        ctx.lineTo(width, threshY);
        ctx.stroke();
        ctx.setLineDash([]);

        const colW = Math.max(2 * hRatio, Math.min(13 * hRatio, barStepPx * 0.68));
        const erCoords: Array<{ x: number; y: number }> = [];

        for (const b of state.bars) {
          const xRaw = ts.timeToCoordinate(b.time as Time);
          if (xRaw === null) continue;
          const x = xRaw * hRatio;
          if (x < -colW || x > width + colW) continue;

          const ratioNorm = clamp(b.burst_ratio / 4.5, 0.08, 1.0);
          const hBar = ratioNorm * (stripH - 4 * vRatio);

          let barColor: string;
          if (b.event_type.startsWith('ICEBERG')) {
            barColor = state.isDark ? 'rgba(251, 191, 36, 0.88)' : 'rgba(217, 119, 6, 0.85)';
          } else if (b.event_type === 'ALGO_BURST_BUY') {
            barColor = state.isDark ? 'rgba(34, 211, 238, 0.88)' : 'rgba(8, 145, 178, 0.85)';
          } else if (b.event_type === 'ALGO_BURST_SELL') {
            barColor = state.isDark ? 'rgba(244, 114, 182, 0.88)' : 'rgba(219, 39, 119, 0.85)';
          } else if (b.burst_ratio >= 2.0) {
            barColor = state.isDark ? 'rgba(56, 189, 248, 0.60)' : 'rgba(2, 132, 199, 0.55)';
          } else {
            barColor = state.isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(100, 116, 139, 0.26)';
          }

          ctx.fillStyle = barColor;
          ctx.fillRect(x - colW / 2, stripBot - hBar, colW, hBar);

          const erFrac = clamp(b.efficiency_ratio, 0, 1);
          erCoords.push({ x, y: stripBot - erFrac * (stripH - 4 * vRatio) });
        }

        // Efficiency Ratio (ER) curve overlay
        if (erCoords.length >= 2) {
          ctx.strokeStyle = state.isDark ? 'rgba(167, 139, 250, 0.85)' : 'rgba(109, 40, 217, 0.82)';
          ctx.lineWidth = Math.max(1, 1.2 * hRatio);
          ctx.beginPath();
          ctx.moveTo(erCoords[0].x, erCoords[0].y);
          for (let i = 1; i < erCoords.length; i++) {
            ctx.lineTo(erCoords[i].x, erCoords[i].y);
          }
          ctx.stroke();
        }

        ctx.fillStyle = state.isDark ? 'rgba(226, 232, 240, 0.78)' : 'rgba(51, 65, 85, 0.82)';
        ctx.textBaseline = 'top';
        ctx.fillText('HAWKES λ / ER', 6 * hRatio, stripTop + 3 * vRatio);
      }

      // 3. Top-Right Live Hawkes λ(t) & Iceberg Micro-Pill (auto-offsets below Toxicity pill if active)
      const s = state.summary;
      if (state.showLivePill && s) {
        const tag =
          s.active_event === 'ALGO_BURST_BUY'
            ? 'ALGO BURST ↑'
            : s.active_event === 'ALGO_BURST_SELL'
              ? 'ALGO BURST ↓'
              : s.active_event === 'ICEBERG_BID'
                ? 'ICEBERG BID WALL'
                : s.active_event === 'ICEBERG_ASK'
                  ? 'ICEBERG ASK WALL'
                  : s.state === 'BURST_ACTIVE'
                    ? 'HFT BURST'
                    : 'HAWKES CALM';

        const pillLabel = `${tag} · λ ${s.burst_ratio.toFixed(1)}× · ER ${Math.round(s.efficiency_ratio * 100)}%`;

        const tw = ctx.measureText(pillLabel).width;
        const padX = Math.round(7 * hRatio);
        const pillW = tw + padX * 2;
        const pillH = Math.round(18 * vRatio);
        const pillX = Math.max(8 * hRatio, width - pillW - 10 * hRatio);
        const pillY = topSafeY + Math.round(state.topPillOffsetPx * vRatio);

        const isIceberg = s.state === 'ICEBERG_WALL';
        const isBurst = s.state === 'ALGO_BURST' || s.state === 'BURST_ACTIVE';
        const accent = isIceberg
          ? state.isDark
            ? 'rgba(251, 191, 36, 0.96)'
            : 'rgba(217, 119, 6, 0.96)'
          : isBurst
            ? state.isDark
              ? 'rgba(34, 211, 238, 0.96)'
              : 'rgba(8, 145, 178, 0.96)'
            : state.isDark
              ? 'rgba(148, 163, 184, 0.85)'
              : 'rgba(71, 85, 105, 0.85)';

        ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.90)' : 'rgba(255, 255, 255, 0.94)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1, (isIceberg || isBurst ? 1.4 : 1) * hRatio);
        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 5 * hRatio);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accent;
        ctx.textBaseline = 'middle';
        ctx.fillText(pillLabel, pillX + padX, pillY + pillH / 2);
      }

      ctx.restore();
    });
  }
}

class HawkesIcebergPaneView implements IPrimitivePaneView {
  private _renderer: HawkesIcebergRenderer;

  constructor(primitive: ForexHawkesPrimitive) {
    this._renderer = new HawkesIcebergRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

export class ForexHawkesPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexHawkesPrimitiveState = {
    enabled: false,
    isDark: true,
    sensitivity: 'balanced',
    showMarkers: true,
    showIntensityStrip: true,
    showLivePill: true,
    bottomOffsetPx: 0,
    topPillOffsetPx: 0,
    bars: [],
    markers: [],
    summary: null,
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: HawkesIcebergPaneView;

  // Lightweight O(1) online Hawkes kernel for zero-latency live WebSocket updates
  private _lastTsMs: number | null = null;
  private _lastBid: number | null = null;
  private _lastAsk: number | null = null;
  private _lastMid: number | null = null;
  private _lastIsBuy = true;
  private _rKernel = 0;
  private _tickRing: Array<{ mid: number; isBuy: boolean }> = [];

  constructor() {
    this._view = new HawkesIcebergPaneView(this);
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._view];
  }

  resetLiveClientState(): void {
    this._lastTsMs = null;
    this._lastBid = null;
    this._lastAsk = null;
    this._lastMid = null;
    this._lastIsBuy = true;
    this._rKernel = 0;
    this._tickRing = [];
  }

  setState(next: Partial<ForexHawkesPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }

  /**
   * Zero-latency WebSocket L1 tick arrival update: evolves the exponential Hawkes
   * kernel R_i = exp(-β·Δt)*(R_{i-1}+1) using the user's active sensitivity preset,
   * Lee-Ready tick flow for accurate Iceberg Bid vs Ask wall classification, and
   * instant active-candle marker upserts.
   */
  applyLiveTick(
    bucketSec: number,
    bid: number,
    ask: number,
    nowMs: number,
    isFallback = false
  ): ForexHawkesSummary | null {
    if (!this.state.enabled || !this.state.summary) return null;
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) return null;

    const base = this.state.summary;
    if (isFallback && base.live_ticks_sampled > 0) return null;

    const mid = (bid + ask) / 2;
    if (this._lastMid !== null && bid === this._lastBid && ask === this._lastAsk && mid === this._lastMid) {
      return null;
    }

    let isBuy = this._lastIsBuy;
    if (this._lastMid !== null) {
      if (mid > this._lastMid || (mid === this._lastMid && this._lastAsk !== null && ask > this._lastAsk)) {
        isBuy = true;
      } else if (mid < this._lastMid || (mid === this._lastMid && this._lastBid !== null && bid < this._lastBid)) {
        isBuy = false;
      }
    }
    this._lastIsBuy = isBuy;

    const { beta, branchN, burstThresh } = SENSITIVITY_PARAMS[this.state.sensitivity] || SENSITIVITY_PARAMS.balanced;
    const alpha = beta * branchN;

    if (this._lastTsMs !== null) {
      const dtSec = clamp((nowMs - this._lastTsMs) / 1000, 0.01, 30.0);
      this._rKernel = Math.exp(-beta * dtSec) * (this._rKernel + 1.0);
    }
    this._lastTsMs = nowMs;
    this._lastBid = bid;
    this._lastAsk = ask;
    this._lastMid = mid;
    this._tickRing.push({ mid, isBuy });
    if (this._tickRing.length > 24) this._tickRing.shift();

    const baseRate = clamp(base.baseline_rate || 0.5, 0.08, 6.0);
    const mu = baseRate * (1.0 - branchN);
    const liveLambda = Math.round((mu + alpha * this._rKernel) * 1000) / 1000;
    const liveBurstRatio = Math.round(clamp(liveLambda / baseRate, 0.1, 15.0) * 100) / 100;

    let liveEr = base.efficiency_ratio;
    let liveDir = base.directional_bias;
    let netFlow = 0;
    if (this._tickRing.length >= 6) {
      const net = this._tickRing[this._tickRing.length - 1].mid - this._tickRing[0].mid;
      let path = 0;
      let buyCnt = 0;
      for (let i = 0; i < this._tickRing.length; i++) {
        if (this._tickRing[i].isBuy) buyCnt++;
        if (i > 0) {
          path += Math.abs(this._tickRing[i].mid - this._tickRing[i - 1].mid);
        }
      }
      netFlow = buyCnt - (this._tickRing.length - buyCnt);
      liveEr = path > 1e-12 ? Math.round(clamp(Math.abs(net) / path, 0, 1) * 1000) / 1000 : 0;
      liveDir = net > 0 || netFlow >= 4 ? 'BULLISH' : net < 0 || netFlow <= -4 ? 'BEARISH' : 'NEUTRAL';
    }

    let liveState: ForexHawkesSummary['state'] = 'CALM';
    let liveEvent: ForexHawkesSummary['active_event'] = 'NONE';
    if (liveBurstRatio >= burstThresh) {
      if (liveEr >= 0.56) {
        liveState = 'ALGO_BURST';
        liveEvent = liveDir === 'BEARISH' ? 'ALGO_BURST_SELL' : 'ALGO_BURST_BUY';
      } else if (liveEr <= 0.34) {
        liveState = 'ICEBERG_WALL';
        if (netFlow <= -2 || liveDir === 'BEARISH') liveEvent = 'ICEBERG_BID';
        else liveEvent = 'ICEBERG_ASK';
      } else {
        liveState = 'BURST_ACTIVE';
      }
    } else if (liveBurstRatio >= 1.45) {
      liveState = 'ELEVATED';
    }

    const nextSummary: ForexHawkesSummary = {
      ...base,
      state: liveState,
      hawkes_lambda: liveLambda,
      burst_ratio: liveBurstRatio,
      efficiency_ratio: liveEr,
      directional_bias: liveDir,
      active_event: liveEvent,
      live_ticks_sampled: base.live_ticks_sampled + 1,
    };

    const nextBars = this.state.bars.length > 0 ? this.state.bars.slice() : [];
    if (nextBars.length > 0) {
      const last = nextBars[nextBars.length - 1];
      if (bucketSec === last.time) {
        nextBars[nextBars.length - 1] = {
          ...last,
          hawkes_lambda: liveLambda,
          burst_ratio: liveBurstRatio,
          efficiency_ratio: liveEr,
          event_type: liveEvent,
          is_live: true,
        };
      } else if (bucketSec > last.time) {
        nextBars.push({
          time: bucketSec,
          hawkes_lambda: liveLambda,
          burst_ratio: liveBurstRatio,
          efficiency_ratio: liveEr,
          kyle_lambda_ratio: base.kyle_lambda_ratio,
          event_type: liveEvent,
          is_live: true,
        });
      }
    }

    // Upsert live chart marker immediately when a live Algo Burst or Iceberg Wall fires
    let nextMarkers = this.state.markers;
    if (liveEvent !== 'NONE') {
      const isBuySide = liveEvent === 'ALGO_BURST_BUY' || liveEvent === 'ICEBERG_BID';
      const markerObj: ForexHawkesEventMarker = {
        time: bucketSec,
        price: isBuySide ? bid : ask,
        event_type: liveEvent,
        side: isBuySide ? 'buy' : 'sell',
        burst_ratio: liveBurstRatio,
        efficiency_ratio: liveEr,
        kyle_lambda_ratio: base.kyle_lambda_ratio,
        label:
          liveEvent === 'ALGO_BURST_BUY'
            ? `BURST ↑ ${liveBurstRatio.toFixed(1)}×`
            : liveEvent === 'ALGO_BURST_SELL'
              ? `BURST ↓ ${liveBurstRatio.toFixed(1)}×`
              : `${liveEvent.replace('_', ' ')} · ER ${Math.round(liveEr * 100)}%`,
      };
      nextMarkers = this.state.markers.filter((m) => m.time !== bucketSec);
      nextMarkers.push(markerObj);
    }

    this.state = {
      ...this.state,
      bars: nextBars,
      markers: nextMarkers,
      summary: nextSummary,
    };
    this.attachedParam?.requestUpdate();
    return nextSummary;
  }
}
