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
  ForexInitialBalanceBox,
  ForexLiquidityRail,
  ForexSessionBox,
  ForexSessionVwapPoint,
} from '@/services/forexService';

export interface ForexSessionVwapPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  showBands: boolean;
  showSessionBoxes: boolean;
  showIbBoxes: boolean;
  showLiquidityRails: boolean;
  decimals: number;
  points: ForexSessionVwapPoint[];
  sessionBoxes: ForexSessionBox[];
  ibBoxes: ForexInitialBalanceBox[];
  liquidityRails: ForexLiquidityRail[];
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

class SessionVwapBackgroundRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexSessionVwapPrimitive;

  constructor(primitive: ForexSessionVwapPrimitive) {
    this._primitive = primitive;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const { state, attachedParam } = this._primitive;
    if (!state.enabled || !attachedParam) return;
    if (!state.showSessionBoxes && !state.showIbBoxes) return;

    const { chart, series } = attachedParam;
    const ts = chart.timeScale();

    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hRatio, verticalPixelRatio: vRatio }) => {
      const width = bitmapSize.width;
      const height = bitmapSize.height;
      if (width <= 0 || height <= 0) return;

      ctx.save();

      // 1. Session Killzone Translucent Boxes (Asia / London / NY)
      if (state.showSessionBoxes && state.sessionBoxes.length > 0) {
        const fontPx = Math.max(8, Math.round(9 * vRatio));
        ctx.font = `700 ${fontPx}px ui-monospace, monospace`;

        for (const box of state.sessionBoxes) {
          const x1Raw = ts.timeToCoordinate(box.start_time as Time);
          const x2Raw = ts.timeToCoordinate(box.end_time as Time);
          if (x1Raw === null && x2Raw === null) continue;

          const x1 = x1Raw !== null ? Math.round(x1Raw * hRatio) : 0;
          const x2 = x2Raw !== null ? Math.round(x2Raw * hRatio) : width;
          if (x2 < 0 || x1 > width) continue;

          const yHiRaw = series.priceToCoordinate(box.high);
          const yLoRaw = series.priceToCoordinate(box.low);
          if (yHiRaw === null || yLoRaw === null) continue;

          const left = Math.max(0, Math.min(x1, x2));
          const right = Math.min(width, Math.max(x1, x2));
          const boxW = Math.max(2, right - left);
          const top = Math.round(Math.min(yHiRaw, yLoRaw) * vRatio);
          const bottom = Math.round(Math.max(yHiRaw, yLoRaw) * vRatio);
          const boxH = Math.max(2, bottom - top);

          let fill = state.isDark ? 'rgba(139, 92, 246, 0.055)' : 'rgba(139, 92, 246, 0.07)';
          let border = state.isDark ? 'rgba(167, 139, 250, 0.25)' : 'rgba(124, 58, 237, 0.28)';
          let labelColor = state.isDark ? 'rgba(196, 181, 253, 0.78)' : 'rgba(109, 40, 217, 0.82)';

          if (box.session === 'london') {
            fill = state.isDark ? 'rgba(56, 189, 248, 0.05)' : 'rgba(14, 165, 233, 0.065)';
            border = state.isDark ? 'rgba(56, 189, 248, 0.26)' : 'rgba(2, 132, 199, 0.3)';
            labelColor = state.isDark ? 'rgba(125, 211, 252, 0.8)' : 'rgba(3, 105, 161, 0.85)';
          } else if (box.session === 'ny') {
            fill = state.isDark ? 'rgba(212, 175, 55, 0.055)' : 'rgba(217, 119, 6, 0.065)';
            border = state.isDark ? 'rgba(212, 175, 55, 0.28)' : 'rgba(217, 119, 6, 0.3)';
            labelColor = state.isDark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(180, 83, 9, 0.85)';
          }

          ctx.fillStyle = fill;
          ctx.fillRect(left, top, boxW, boxH);

          ctx.strokeStyle = border;
          ctx.lineWidth = Math.max(1, hRatio);
          ctx.setLineDash([3 * hRatio, 3 * hRatio]);
          ctx.strokeRect(left + 0.5, top + 0.5, boxW, boxH);
          ctx.setLineDash([]);

          if (boxW >= 42 * hRatio) {
            const tag = `${box.label} · ${box.range_pips}p`;
            ctx.fillStyle = labelColor;
            ctx.textBaseline = 'bottom';
            const tagY = Math.max(fontPx + 4 * vRatio, top - 3 * vRatio);
            ctx.fillText(tag, left + 4 * hRatio, tagY);
          }
        }
      }

      // 2. Initial Balance (IBH / IBL) Brackets + 1.5x Extension Guides
      if (state.showIbBoxes && state.ibBoxes.length > 0) {
        const fontPx = Math.max(8, Math.round(8.5 * vRatio));
        ctx.font = `700 ${fontPx}px ui-monospace, monospace`;

        for (const ib of state.ibBoxes) {
          const xStartRaw = ts.timeToCoordinate(ib.start_time as Time);
          const xIbEndRaw = ts.timeToCoordinate(ib.ib_end_time as Time);
          const xSessEndRaw = ts.timeToCoordinate(ib.session_end_time as Time);
          if (xStartRaw === null && xSessEndRaw === null) continue;

          const xStart = xStartRaw !== null ? Math.round(xStartRaw * hRatio) : 0;
          const xIbEnd = xIbEndRaw !== null ? Math.round(xIbEndRaw * hRatio) : Math.min(width, xStart + Math.round(28 * hRatio));
          const xSessEnd = xSessEndRaw !== null ? Math.round(xSessEndRaw * hRatio) : width;
          if (xSessEnd < 0 || xStart > width) continue;

          const yHiRaw = series.priceToCoordinate(ib.ib_high);
          const yLoRaw = series.priceToCoordinate(ib.ib_low);
          if (yHiRaw === null || yLoRaw === null) continue;

          const yHi = Math.round(yHiRaw * vRatio);
          const yLo = Math.round(yLoRaw * vRatio);
          const ibLeft = Math.max(0, xStart);
          const ibRight = Math.min(width, Math.max(xIbEnd, ibLeft + Math.round(6 * hRatio)));
          const sessRight = Math.min(width, Math.max(xSessEnd, ibRight));

          // First-60m IB shaded bracket
          ctx.fillStyle = state.isDark ? 'rgba(16, 185, 129, 0.09)' : 'rgba(5, 150, 105, 0.1)';
          ctx.fillRect(ibLeft, Math.min(yHi, yLo), Math.max(2, ibRight - ibLeft), Math.max(2, Math.abs(yLo - yHi)));

          // IBH & IBL horizontal rails extended across the session
          ctx.strokeStyle = state.isDark ? 'rgba(52, 211, 153, 0.65)' : 'rgba(5, 150, 105, 0.72)';
          ctx.lineWidth = Math.max(1, 1.1 * hRatio);
          ctx.beginPath();
          ctx.moveTo(ibLeft, yHi);
          ctx.lineTo(sessRight, yHi);
          ctx.moveTo(ibLeft, yLo);
          ctx.lineTo(sessRight, yLo);
          ctx.stroke();

          // Subtle 1.5x IB extension targets
          const yExtUp = series.priceToCoordinate(ib.ext_up_15);
          const yExtDn = series.priceToCoordinate(ib.ext_dn_15);
          ctx.strokeStyle = state.isDark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(5, 150, 105, 0.34)';
          ctx.setLineDash([2 * hRatio, 4 * hRatio]);
          ctx.beginPath();
          if (yExtUp !== null) {
            const yu = Math.round(yExtUp * vRatio);
            ctx.moveTo(ibRight, yu);
            ctx.lineTo(sessRight, yu);
          }
          if (yExtDn !== null) {
            const yd = Math.round(yExtDn * vRatio);
            ctx.moveTo(ibRight, yd);
            ctx.lineTo(sessRight, yd);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          if (sessRight - ibLeft >= 36 * hRatio) {
            ctx.fillStyle = state.isDark ? 'rgba(110, 231, 183, 0.85)' : 'rgba(4, 120, 87, 0.9)';
            ctx.textBaseline = 'top';
            ctx.fillText(`IBH`, ibLeft + 3 * hRatio, yHi + 2 * vRatio);
            ctx.textBaseline = 'bottom';
            ctx.fillText(`IBL`, ibLeft + 3 * hRatio, yLo - 2 * vRatio);
          }
        }
      }

      ctx.restore();
    });
  }
}

class SessionVwapForegroundRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexSessionVwapPrimitive;

  constructor(primitive: ForexSessionVwapPrimitive) {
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

      // 1. Session-Anchored VWAP & ±1σ / ±2σ Bands (broken cleanly at anchor resets)
      if (state.points.length > 0) {
        type CoordPt = {
          x: number;
          vwapY: number;
          u1Y: number;
          l1Y: number;
          u2Y: number;
          l2Y: number;
        };

        const segments: CoordPt[][] = [];
        let curSeg: CoordPt[] = [];

        for (let i = 0; i < state.points.length; i++) {
          const p = state.points[i];
          if (p.is_reset && curSeg.length > 0) {
            segments.push(curSeg);
            curSeg = [];
          }
          const xRaw = ts.timeToCoordinate(p.time as Time);
          if (xRaw === null) continue;
          const x = xRaw * hRatio;
          if (x < -120 * hRatio || x > width + 120 * hRatio) continue;

          const vwapY = series.priceToCoordinate(p.vwap);
          const u1Y = series.priceToCoordinate(p.upper_1);
          const l1Y = series.priceToCoordinate(p.lower_1);
          const u2Y = series.priceToCoordinate(p.upper_2);
          const l2Y = series.priceToCoordinate(p.lower_2);
          if (vwapY === null || u1Y === null || l1Y === null || u2Y === null || l2Y === null) continue;

          curSeg.push({
            x,
            vwapY: vwapY * vRatio,
            u1Y: u1Y * vRatio,
            l1Y: l1Y * vRatio,
            u2Y: u2Y * vRatio,
            l2Y: l2Y * vRatio,
          });
        }
        if (curSeg.length > 0) segments.push(curSeg);

        for (const seg of segments) {
          if (seg.length < 2) continue;

          if (state.showBands) {
            // Shaded ±1σ Value Channel
            ctx.fillStyle = state.isDark ? 'rgba(212, 175, 55, 0.085)' : 'rgba(217, 119, 6, 0.085)';
            ctx.beginPath();
            ctx.moveTo(seg[0].x, seg[0].u1Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].u1Y);
            for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x, seg[i].l1Y);
            ctx.closePath();
            ctx.fill();

            // Shaded outer ±1σ..±2σ premium/discount band
            ctx.fillStyle = state.isDark ? 'rgba(56, 189, 248, 0.045)' : 'rgba(2, 132, 199, 0.05)';
            ctx.beginPath();
            ctx.moveTo(seg[0].x, seg[0].u2Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].u2Y);
            for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x, seg[i].u1Y);
            ctx.closePath();
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(seg[0].x, seg[0].l1Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].l1Y);
            for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x, seg[i].l2Y);
            ctx.closePath();
            ctx.fill();

            // ±1σ Lines
            ctx.strokeStyle = state.isDark ? 'rgba(251, 191, 36, 0.45)' : 'rgba(217, 119, 6, 0.52)';
            ctx.lineWidth = Math.max(1, 1.05 * hRatio);
            ctx.setLineDash([4 * hRatio, 3 * hRatio]);
            ctx.beginPath();
            ctx.moveTo(seg[0].x, seg[0].u1Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].u1Y);
            ctx.moveTo(seg[0].x, seg[0].l1Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].l1Y);
            ctx.stroke();

            // ±2σ Extreme Lines
            ctx.strokeStyle = state.isDark ? 'rgba(56, 189, 248, 0.5)' : 'rgba(2, 132, 199, 0.55)';
            ctx.setLineDash([2 * hRatio, 4 * hRatio]);
            ctx.beginPath();
            ctx.moveTo(seg[0].x, seg[0].u2Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].u2Y);
            ctx.moveTo(seg[0].x, seg[0].l2Y);
            for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].l2Y);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Core Institutional VWAP Glow Line
          ctx.strokeStyle = state.isDark ? '#F5D061' : '#B45309';
          ctx.lineWidth = Math.max(1.5, 2.0 * hRatio);
          ctx.beginPath();
          ctx.moveTo(seg[0].x, seg[0].vwapY);
          for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].vwapY);
          ctx.stroke();
        }
      }

      // 2. Session & Previous-Day Liquidity Sweep Rails (UNTAPPED / SWEPT / RECLAIMED)
      if (state.showLiquidityRails && state.liquidityRails.length > 0) {
        const fontPx = Math.max(8, Math.round(9 * vRatio));
        ctx.font = `700 ${fontPx}px ui-monospace, monospace`;
        const usedLabelYs: number[] = [];

        for (const rail of state.liquidityRails) {
          const yRaw = series.priceToCoordinate(rail.price);
          if (yRaw === null) continue;
          const y = Math.round(yRaw * vRatio);
          if (y < 6 * vRatio || y > height - 6 * vRatio) continue;

          const xStartRaw = ts.timeToCoordinate(rail.start_time as Time);
          const xStart = xStartRaw !== null ? Math.max(0, Math.round(xStartRaw * hRatio)) : 0;

          const isUntapped = rail.status === 'UNTAPPED';
          const isReclaimed = rail.status === 'RECLAIMED';
          const xEndRaw =
            !isUntapped && rail.swept_time
              ? ts.timeToCoordinate(rail.swept_time as Time)
              : null;
          const xEnd = isUntapped
            ? width - Math.round(4 * hRatio)
            : xEndRaw !== null
              ? Math.min(width, Math.round(xEndRaw * hRatio))
              : width - Math.round(4 * hRatio);

          if (xEnd < 0 || xStart > width) continue;

          const isHigh = rail.side === 'high';
          const strokeColor = isUntapped
            ? isHigh
              ? state.isDark
                ? 'rgba(251, 113, 133, 0.85)'
                : 'rgba(225, 29, 72, 0.85)'
              : state.isDark
                ? 'rgba(52, 211, 153, 0.85)'
                : 'rgba(5, 150, 105, 0.85)'
            : isReclaimed
              ? state.isDark
                ? 'rgba(251, 191, 36, 0.72)'
                : 'rgba(217, 119, 6, 0.78)'
              : state.isDark
                ? 'rgba(148, 163, 184, 0.42)'
                : 'rgba(100, 116, 139, 0.48)';

          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = Math.max(1, (isUntapped ? 1.35 : 1.0) * hRatio);
          if (!isUntapped) {
            ctx.setLineDash([4 * hRatio, 4 * hRatio]);
          }
          ctx.beginPath();
          ctx.moveTo(xStart, y + 0.5);
          ctx.lineTo(xEnd, y + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);

          // Diamond sweep marker at exact sweep bar
          if (!isUntapped && xEndRaw !== null && xEnd >= 0 && xEnd <= width) {
            const d = Math.max(3, Math.round(4 * hRatio));
            ctx.fillStyle = isReclaimed ? '#fbbf24' : '#94a3b8';
            ctx.beginPath();
            ctx.moveTo(xEnd, y - d);
            ctx.lineTo(xEnd + d, y);
            ctx.lineTo(xEnd, y + d);
            ctx.lineTo(xEnd - d, y);
            ctx.closePath();
            ctx.fill();
          }

          // Avoid pill overlap vertically
          if (usedLabelYs.some((uy) => Math.abs(uy - y) < 16 * vRatio)) continue;
          usedLabelYs.push(y);

          const statusTag = isUntapped ? 'LIQ' : isReclaimed ? 'SWEEP↩' : 'SWEPT';
          const pillText = `${rail.label} · ${statusTag}`;
          const textW = ctx.measureText(pillText).width;
          const padX = Math.round(5 * hRatio);
          const pillW = textW + padX * 2;
          const pillH = Math.round(15 * vRatio);
          const pillX = isUntapped
            ? Math.max(4 * hRatio, width - pillW - 6 * hRatio)
            : Math.max(4 * hRatio, Math.min(width - pillW - 6 * hRatio, xEnd - pillW / 2));
          const pillY = Math.max(4 * vRatio, Math.min(height - pillH - 4 * vRatio, y - pillH / 2));

          ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = Math.max(1, hRatio);
          drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4 * hRatio);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = strokeColor;
          ctx.textBaseline = 'middle';
          ctx.fillText(pillText, pillX + padX, pillY + pillH / 2);
        }
      }

      ctx.restore();
    });
  }
}

class SessionVwapPaneView implements IPrimitivePaneView {
  private _renderer: IPrimitivePaneRenderer;
  private _zOrder: PrimitivePaneViewZOrder;

  constructor(renderer: IPrimitivePaneRenderer, zOrder: PrimitivePaneViewZOrder) {
    this._renderer = renderer;
    this._zOrder = zOrder;
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return this._zOrder;
  }
}

export class ForexSessionVwapPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexSessionVwapPrimitiveState = {
    enabled: false,
    isDark: true,
    showBands: true,
    showSessionBoxes: true,
    showIbBoxes: true,
    showLiquidityRails: true,
    decimals: 5,
    points: [],
    sessionBoxes: [],
    ibBoxes: [],
    liquidityRails: [],
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _views: readonly IPrimitivePaneView[];

  constructor() {
    this._views = [
      new SessionVwapPaneView(new SessionVwapBackgroundRenderer(this), 'bottom'),
      new SessionVwapPaneView(new SessionVwapForegroundRenderer(this), 'normal'),
    ];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._views;
  }

  setState(next: Partial<ForexSessionVwapPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }
}
