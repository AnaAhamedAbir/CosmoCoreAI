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
  ForexLiquidityVacuumZone,
  ForexToxicityBarItem,
  ForexToxicitySummary,
} from '@/services/forexService';

export interface ForexToxicityPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  showVacuumZones: boolean;
  showThermalStrip: boolean;
  showSkewPulse: boolean;
  hasBottomOffset: boolean;
  bars: ForexToxicityBarItem[];
  vacuumZones: ForexLiquidityVacuumZone[];
  summary: ForexToxicitySummary | null;
}

interface ClientSkewSample {
  lead: 'bid' | 'ask' | 'two';
  pressure: number;
  isBuy: boolean;
}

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

function classifyRegimeClient(tox: number, spZ: number, vpin: number): ForexToxicitySummary['toxicity_regime'] {
  if (spZ >= 3.0 || tox >= 75) return 'LIQUIDITY_VACUUM';
  if (spZ >= 2.0 || vpin >= 65 || tox >= 55) return 'TOXIC_FLOW';
  if (tox >= 35 || spZ >= 1.25 || vpin >= 52) return 'ELEVATED';
  return 'CLEAN';
}

function computeCompositeToxClient(spZ: number, vpin: number, skew: number): number {
  const spComp = clamp((Math.max(0, spZ) / 3.5) * 100, 0, 100);
  const vpComp = clamp(((vpin - 18) / 62) * 100, 0, 100);
  const skComp = clamp(Math.abs(skew) * 100, 0, 100);
  let score = 0.45 * spComp + 0.40 * vpComp + 0.15 * skComp;
  if (spZ >= 3.0) score = Math.max(score, 78);
  if (vpin >= 75) score = Math.max(score, 74);
  return Math.round(clamp(score, 0, 100) * 10) / 10;
}

class ToxicityRadarRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexToxicityPrimitive;

  constructor(primitive: ForexToxicityPrimitive) {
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

      // Safe top margin clears the Top HUD Overlay Bar (top: 8px, ~34px height)
      const topSafeY = Math.round(44 * vRatio);

      // Estimate per-bar pixel spacing from visible bars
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
      const halfBar = Math.max(2 * hRatio, barStepPx * 0.45);

      const stripH = Math.round(30 * vRatio);
      const bottomMargin = state.hasBottomOffset ? Math.round(38 * vRatio) : Math.round(4 * vRatio);
      const stripTop = height - stripH - bottomMargin;

      // 1. "Liquidity Vacuum" & "Toxic Flow" Chart Heat-Bands
      if (state.showVacuumZones && state.vacuumZones.length > 0) {
        const placedPillXs: number[] = [];

        for (const z of state.vacuumZones) {
          const x1Raw = ts.timeToCoordinate(z.start_time as Time);
          const x2Raw = ts.timeToCoordinate(z.end_time as Time);
          if (x1Raw === null && x2Raw === null) continue;

          const xLeft = (x1Raw !== null ? x1Raw * hRatio : (x2Raw as number) * hRatio) - halfBar;
          const xRight = (x2Raw !== null ? x2Raw * hRatio : (x1Raw as number) * hRatio) + halfBar;
          if (xRight < 0 || xLeft > width) continue;

          const drawLeft = Math.max(0, xLeft);
          const drawW = Math.max(4 * hRatio, Math.min(width, xRight) - drawLeft);
          const isVacuum = z.severity === 'VACUUM';

          // Subtle full-height vertical liquidity danger curtain
          ctx.fillStyle = isVacuum
            ? state.isDark
              ? 'rgba(244, 63, 94, 0.085)'
              : 'rgba(225, 29, 72, 0.075)'
            : state.isDark
              ? 'rgba(249, 115, 22, 0.06)'
              : 'rgba(234, 88, 12, 0.06)';
          ctx.fillRect(drawLeft, 0, drawW, state.showThermalStrip ? Math.max(0, stripTop) : height);

          // Price-enclosing heat-band around the affected candles
          const yHiRaw = series.priceToCoordinate(z.high_price);
          const yLoRaw = series.priceToCoordinate(z.low_price);
          if (yHiRaw !== null && yLoRaw !== null) {
            const yTop = Math.min(yHiRaw, yLoRaw) * vRatio - 4 * vRatio;
            const yBot = Math.max(yHiRaw, yLoRaw) * vRatio + 4 * vRatio;
            const boxH = Math.max(10 * vRatio, yBot - yTop);

            const borderColor = isVacuum
              ? state.isDark
                ? 'rgba(251, 113, 133, 0.65)'
                : 'rgba(225, 29, 72, 0.65)'
              : state.isDark
                ? 'rgba(251, 146, 60, 0.55)'
                : 'rgba(234, 88, 12, 0.55)';

            ctx.fillStyle = isVacuum
              ? state.isDark
                ? 'rgba(244, 63, 94, 0.14)'
                : 'rgba(225, 29, 72, 0.12)'
              : state.isDark
                ? 'rgba(249, 115, 22, 0.11)'
                : 'rgba(234, 88, 12, 0.10)';
            drawRoundedRect(ctx, drawLeft, yTop, drawW, boxH, 3 * hRatio);
            ctx.fill();

            ctx.strokeStyle = borderColor;
            ctx.lineWidth = Math.max(1, 1.1 * hRatio);
            ctx.setLineDash(isVacuum ? [4 * hRatio, 2.5 * hRatio] : [2.5 * hRatio, 2.5 * hRatio]);
            drawRoundedRect(ctx, drawLeft, yTop, drawW, boxH, 3 * hRatio);
            ctx.stroke();
            ctx.setLineDash([]);

            // Top label pill clamped below Top HUD bar with horizontal overlap suppression
            const pillText = z.label;
            const tw = ctx.measureText(pillText).width;
            const padX = Math.round(4.5 * hRatio);
            const pillW = tw + padX * 2;
            const pillH = Math.round(14 * vRatio);
            const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 4 * hRatio, drawLeft + (drawW - pillW) / 2));
            const pillY = Math.max(topSafeY, yTop - pillH - 3 * vRatio);

            const maxPillY = state.showThermalStrip ? stripTop - pillH - 4 * vRatio : height - pillH - 6 * vRatio;
            const overlaps = placedPillXs.some((px) => Math.abs(px - pillX) < pillW + 8 * hRatio);
            if (!overlaps && pillY <= maxPillY) {
              placedPillXs.push(pillX);
              ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)';
              ctx.strokeStyle = borderColor;
              ctx.lineWidth = Math.max(1, hRatio);
              drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3.5 * hRatio);
              ctx.fill();
              ctx.stroke();

              ctx.fillStyle = borderColor;
              ctx.textBaseline = 'middle';
              ctx.fillText(pillText, pillX + padX, pillY + pillH / 2);
            }
          }
        }
      }

      // 2. Bottom Toxicity & VPIN Thermal Strip
      if (state.showThermalStrip && state.bars.length > 0 && stripTop > topSafeY + 12 * vRatio) {
        const stripBot = stripTop + stripH;

        ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.68)' : 'rgba(248, 250, 252, 0.78)';
        ctx.fillRect(0, stripTop, width, stripH);

        ctx.strokeStyle = state.isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.12)';
        ctx.lineWidth = Math.max(1, hRatio);
        ctx.beginPath();
        ctx.moveTo(0, stripTop + 0.5);
        ctx.lineTo(width, stripTop + 0.5);
        ctx.stroke();

        // 70% VPIN danger threshold line
        const threshY = stripBot - 0.70 * (stripH - 4 * vRatio);
        ctx.strokeStyle = state.isDark ? 'rgba(251, 113, 133, 0.34)' : 'rgba(225, 29, 72, 0.30)';
        ctx.setLineDash([3 * hRatio, 3 * hRatio]);
        ctx.beginPath();
        ctx.moveTo(0, threshY);
        ctx.lineTo(width, threshY);
        ctx.stroke();
        ctx.setLineDash([]);

        const vpinCoords: Array<{ x: number; y: number }> = [];
        const colW = Math.max(2 * hRatio, Math.min(14 * hRatio, barStepPx * 0.72));

        for (const b of state.bars) {
          const xRaw = ts.timeToCoordinate(b.time as Time);
          if (xRaw === null) continue;
          const x = xRaw * hRatio;
          if (x < -colW || x > width + colW) continue;

          const frac = Math.max(0.06, Math.min(1, b.toxicity_score / 100));
          const hBar = frac * (stripH - 4 * vRatio);

          let barColor: string;
          if (b.regime === 'LIQUIDITY_VACUUM') {
            barColor = state.isDark ? 'rgba(244, 63, 94, 0.88)' : 'rgba(225, 29, 72, 0.84)';
          } else if (b.regime === 'TOXIC_FLOW') {
            barColor = state.isDark ? 'rgba(249, 115, 22, 0.80)' : 'rgba(234, 88, 12, 0.76)';
          } else if (b.regime === 'ELEVATED') {
            barColor = state.isDark ? 'rgba(245, 158, 11, 0.56)' : 'rgba(217, 119, 6, 0.52)';
          } else {
            barColor = state.isDark ? 'rgba(16, 185, 129, 0.34)' : 'rgba(5, 150, 105, 0.30)';
          }

          ctx.fillStyle = barColor;
          ctx.fillRect(x - colW / 2, stripBot - hBar, colW, hBar);

          const vFrac = Math.max(0, Math.min(1, b.vpin_pct / 100));
          vpinCoords.push({ x, y: stripBot - vFrac * (stripH - 4 * vRatio) });
        }

        // VPIN % overlay curve
        if (vpinCoords.length >= 2) {
          ctx.strokeStyle = state.isDark ? 'rgba(251, 191, 36, 0.92)' : 'rgba(180, 83, 9, 0.90)';
          ctx.lineWidth = Math.max(1.1, 1.35 * hRatio);
          ctx.beginPath();
          ctx.moveTo(vpinCoords[0].x, vpinCoords[0].y);
          for (let i = 1; i < vpinCoords.length; i++) {
            ctx.lineTo(vpinCoords[i].x, vpinCoords[i].y);
          }
          ctx.stroke();
        }

        // Left-corner strip legend
        const legend = 'TOX / VPIN';
        ctx.fillStyle = state.isDark ? 'rgba(226, 232, 240, 0.78)' : 'rgba(51, 65, 85, 0.82)';
        ctx.textBaseline = 'top';
        ctx.fillText(legend, 6 * hRatio, stripTop + 3 * vRatio);
      }

      // 3. Live LP Quote-Skew & Vacuum Status Micro-Pill (positioned cleanly below Top HUD Overlay Bar)
      const s = state.summary;
      if (state.showSkewPulse && s) {
        const skewText =
          s.skew_label === 'BID_LED_BULL'
            ? `LP BID-LED ↑ ${s.bid_lead_pct.toFixed(0)}%`
            : s.skew_label === 'BID_LED_BEAR'
              ? `LP BID-PULL ↓ ${s.bid_lead_pct.toFixed(0)}%`
              : s.skew_label === 'ASK_LED_BULL'
                ? `LP ASK-PULL ↑ ${s.ask_lead_pct.toFixed(0)}%`
                : s.skew_label === 'ASK_LED_BEAR'
                  ? `LP ASK-LED ↓ ${s.ask_lead_pct.toFixed(0)}%`
                  : `LP BALANCED ${s.bid_lead_pct.toFixed(0)}/${s.ask_lead_pct.toFixed(0)}`;

        const zSign = s.spread_zscore >= 0 ? '+' : '';
        const pillLabel = `${skewText} · Z ${zSign}${s.spread_zscore.toFixed(1)}σ · VPIN ${s.vpin_pct.toFixed(0)}%`;

        const tw = ctx.measureText(pillLabel).width;
        const padX = Math.round(7 * hRatio);
        const pillW = tw + padX * 2;
        const pillH = Math.round(18 * vRatio);
        const pillX = Math.max(8 * hRatio, width - pillW - 10 * hRatio);
        const pillY = topSafeY;

        const isDanger = s.toxicity_regime === 'LIQUIDITY_VACUUM';
        const isWarn = s.toxicity_regime === 'TOXIC_FLOW';

        const accent = isDanger
          ? state.isDark
            ? 'rgba(251, 113, 133, 0.96)'
            : 'rgba(225, 29, 72, 0.96)'
          : isWarn
            ? state.isDark
              ? 'rgba(251, 146, 60, 0.95)'
              : 'rgba(234, 88, 12, 0.95)'
            : state.isDark
              ? 'rgba(52, 211, 153, 0.92)'
              : 'rgba(5, 150, 105, 0.92)';

        ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.90)' : 'rgba(255, 255, 255, 0.94)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1, (isDanger ? 1.5 : 1) * hRatio);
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

class ToxicityRadarPaneView implements IPrimitivePaneView {
  private _renderer: ToxicityRadarRenderer;

  constructor(primitive: ForexToxicityPrimitive) {
    this._renderer = new ToxicityRadarRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

export class ForexToxicityPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexToxicityPrimitiveState = {
    enabled: false,
    isDark: true,
    showVacuumZones: true,
    showThermalStrip: true,
    showSkewPulse: true,
    hasBottomOffset: false,
    bars: [],
    vacuumZones: [],
    summary: null,
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: ToxicityRadarPaneView;

  // Lightweight O(1) client L1 tick micro-state for zero-latency WebSocket reactivity
  private _lastBid: number | null = null;
  private _lastAsk: number | null = null;
  private _lastMid: number | null = null;
  private _lastIsBuy = true;
  private _skewRing: ClientSkewSample[] = [];

  constructor() {
    this._view = new ToxicityRadarPaneView(this);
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
    this._lastBid = null;
    this._lastAsk = null;
    this._lastMid = null;
    this._lastIsBuy = true;
    this._skewRing = [];
  }

  setState(next: Partial<ForexToxicityPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }

  /**
   * Zero-latency WebSocket L1 tick update: keeps Spread Z-Score, LP Quote-Skew,
   * and the active bar's toxicity heat level responsive on every single tick without waiting
   * for the next HTTP snapshot poll.
   */
  applyLiveTick(
    bucketSec: number,
    bid: number,
    ask: number,
    spreadPips: number,
    pipSize: number,
    isFallback = false
  ): ForexToxicitySummary | null {
    if (!this.state.enabled || !this.state.summary) return null;
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0 || pipSize <= 0) {
      return null;
    }
    const baseSummary = this.state.summary;
    // Never let fallback quotes overwrite genuine live broker L1 ticks
    if (isFallback && baseSummary.live_ticks_sampled > 0) return null;

    const mid = (bid + ask) / 2;
    const effSpread = Number.isFinite(spreadPips) && spreadPips > 0 ? spreadPips : Math.max(0, (ask - bid) / pipSize);

    if (this._lastBid !== null && this._lastAsk !== null && this._lastMid !== null) {
      if (bid !== this._lastBid || ask !== this._lastAsk) {
        const dBid = bid - this._lastBid;
        const dAsk = ask - this._lastAsk;
        const absDb = Math.abs(dBid);
        const absDa = Math.abs(dAsk);

        let isBuy = this._lastIsBuy;
        if (mid > this._lastMid || (mid === this._lastMid && dAsk > 0)) isBuy = true;
        else if (mid < this._lastMid || (mid === this._lastMid && dBid < 0)) isBuy = false;
        this._lastIsBuy = isBuy;

        let lead: 'bid' | 'ask' | 'two' = 'two';
        let pressure = 0;
        if (absDb > absDa * 1.05 + 1e-12) {
          lead = 'bid';
          pressure = clamp(dBid / pipSize, -3, 3);
        } else if (absDa > absDb * 1.05 + 1e-12) {
          lead = 'ask';
          pressure = clamp(dAsk / pipSize, -3, 3);
        } else {
          pressure = clamp(((dBid + dAsk) * 0.5) / pipSize, -3, 3) * 0.5;
        }
        this._skewRing.push({ lead, pressure, isBuy });
        if (this._skewRing.length > 50) this._skewRing.shift();
      }
    }
    this._lastBid = bid;
    this._lastAsk = ask;
    this._lastMid = mid;

    const baseSpread = Math.max(0.1, baseSummary.session_baseline_spread_pips || 0.8);
    const estStd = Math.max(0.22, baseSpread * 0.35);
    const liveSpZ = Math.round(clamp((effSpread - baseSpread) / estStd, -5, 12) * 100) / 100;

    let liveSkew = baseSummary.quote_skew_score;
    let liveBidLead = baseSummary.bid_lead_pct;
    let liveAskLead = baseSummary.ask_lead_pct;
    let liveSkewLabel = baseSummary.skew_label;
    let liveVpin = baseSummary.vpin_pct;
    let liveOfi = baseSummary.signed_ofi_pct;

    if (this._skewRing.length >= 6) {
      let bCnt = 0;
      let aCnt = 0;
      let pSum = 0;
      let buyCnt = 0;
      for (const s of this._skewRing) {
        if (s.lead === 'bid') bCnt++;
        else if (s.lead === 'ask') aCnt++;
        pSum += s.pressure;
        if (s.isBuy) buyCnt++;
      }
      const asym = bCnt + aCnt;
      if (asym > 0) {
        liveBidLead = Math.round((bCnt / asym) * 1000) / 10;
        liveAskLead = Math.round((aCnt / asym) * 1000) / 10;
      }
      liveSkew = Math.round(Math.tanh((pSum / this._skewRing.length) * 1.15) * 1000) / 1000;
      if (Math.abs(liveSkew) < 0.18) {
        liveSkewLabel = 'BALANCED';
      } else if (liveBidLead >= liveAskLead) {
        liveSkewLabel = liveSkew > 0 ? 'BID_LED_BULL' : 'BID_LED_BEAR';
      } else {
        liveSkewLabel = liveSkew > 0 ? 'ASK_LED_BULL' : 'ASK_LED_BEAR';
      }
      // Smoothly blend live tick-ring imbalance with backend VPIN when ring has >= 12 ticks
      if (this._skewRing.length >= 12) {
        const ringOfi = ((buyCnt - (this._skewRing.length - buyCnt)) / this._skewRing.length) * 100;
        const ringVpin = Math.abs(ringOfi);
        liveVpin = Math.round((0.55 * baseSummary.vpin_pct + 0.45 * ringVpin) * 10) / 10;
        liveOfi = Math.round((0.55 * baseSummary.signed_ofi_pct + 0.45 * ringOfi) * 10) / 10;
      }
    }

    const liveTox = computeCompositeToxClient(liveSpZ, liveVpin, liveSkew);
    const liveRegime = classifyRegimeClient(liveTox, liveSpZ, liveVpin);

    const nextSummary: ForexToxicitySummary = {
      ...baseSummary,
      spread_pips: Math.round(effSpread * 100) / 100,
      spread_zscore: liveSpZ,
      vpin_pct: liveVpin,
      signed_ofi_pct: liveOfi,
      quote_skew_score: liveSkew,
      skew_label: liveSkewLabel,
      bid_lead_pct: liveBidLead,
      ask_lead_pct: liveAskLead,
      toxicity_score: liveTox,
      toxicity_regime: liveRegime,
      live_ticks_sampled: baseSummary.live_ticks_sampled + 1,
    };

    const nextBars = this.state.bars.length > 0 ? this.state.bars.slice() : [];
    if (nextBars.length > 0) {
      const last = nextBars[nextBars.length - 1];
      if (bucketSec === last.time) {
        nextBars[nextBars.length - 1] = {
          ...last,
          toxicity_score: liveTox,
          vpin_pct: liveVpin,
          spread_zscore: liveSpZ,
          avg_spread_pips: nextSummary.spread_pips,
          max_spread_pips: Math.max(last.max_spread_pips, nextSummary.spread_pips),
          quote_skew: liveSkew,
          ofi_pct: liveOfi,
          regime: liveRegime,
          is_live: true,
        };
      } else if (bucketSec > last.time) {
        nextBars.push({
          time: bucketSec,
          toxicity_score: liveTox,
          vpin_pct: liveVpin,
          spread_zscore: liveSpZ,
          avg_spread_pips: nextSummary.spread_pips,
          max_spread_pips: nextSummary.spread_pips,
          quote_skew: liveSkew,
          ofi_pct: liveOfi,
          regime: liveRegime,
          is_live: true,
        });
      }
    }

    this.state = {
      ...this.state,
      bars: nextBars,
      summary: nextSummary,
    };
    this.attachedParam?.requestUpdate();
    return nextSummary;
  }
}
