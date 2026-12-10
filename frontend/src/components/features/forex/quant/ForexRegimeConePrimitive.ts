import {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import {
  ForexRegimeConePoint,
  ForexRegimeConeSummary,
} from '@/services/forexService';

export interface ForexRegimeConePrimitiveState {
  enabled: boolean;
  isDark: boolean;
  showCone: boolean;
  showAdrRails: boolean;
  decimals: number;
  lastBarIndex: number;
  conePoints: ForexRegimeConePoint[];
  summary: ForexRegimeConeSummary | null;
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

class RegimeConeRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexRegimeConePrimitive;

  constructor(primitive: ForexRegimeConePrimitive) {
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

      // 1. Dynamic ADR High / Low Exhaustion Target Rails
      const s = state.summary;
      if (state.showAdrRails && s && s.adr_high_target > 0 && s.adr_low_target > 0) {
        const startRaw = s.today_start_time > 0 ? ts.timeToCoordinate(s.today_start_time as Time) : null;
        const xStart = startRaw !== null ? Math.max(0, Math.round(startRaw * hRatio)) : Math.round(width * 0.45);
        const xEnd = width - Math.round(4 * hRatio);
        const exhausted = s.adr_used_pct >= 85;

        const rails: Array<{ price: number; label: string; color: string }> = [
          {
            price: s.adr_high_target,
            label: `ADR HI · ${s.adr_used_pct.toFixed(0)}%`,
            color: exhausted
              ? state.isDark
                ? 'rgba(251, 113, 133, 0.90)'
                : 'rgba(225, 29, 72, 0.90)'
              : state.isDark
                ? 'rgba(167, 139, 250, 0.80)'
                : 'rgba(124, 58, 237, 0.82)',
          },
          {
            price: s.adr_low_target,
            label: `ADR LO · ${s.adr_pips.toFixed(0)}p`,
            color: exhausted
              ? state.isDark
                ? 'rgba(52, 211, 153, 0.90)'
                : 'rgba(5, 150, 105, 0.90)'
              : state.isDark
                ? 'rgba(167, 139, 250, 0.80)'
                : 'rgba(124, 58, 237, 0.82)',
          },
        ];

        for (const rail of rails) {
          const yRaw = series.priceToCoordinate(rail.price);
          if (yRaw === null) continue;
          const y = Math.round(yRaw * vRatio);
          if (y < 6 * vRatio || y > height - 6 * vRatio) continue;

          ctx.strokeStyle = rail.color;
          ctx.lineWidth = Math.max(1, 1.2 * hRatio);
          ctx.setLineDash([5 * hRatio, 4 * hRatio]);
          ctx.beginPath();
          ctx.moveTo(xStart, y + 0.5);
          ctx.lineTo(xEnd, y + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);

          const tw = ctx.measureText(rail.label).width;
          const padX = Math.round(5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(15 * vRatio);
          const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 6 * hRatio, xStart + 4 * hRatio));
          const pillY = Math.max(4 * vRatio, Math.min(height - pillH - 4 * vRatio, y - pillH / 2));

          ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeStyle = rail.color;
          ctx.lineWidth = Math.max(1, hRatio);
          drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4 * hRatio);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = rail.color;
          ctx.textBaseline = 'middle';
          ctx.fillText(rail.label, pillX + padX, pillY + pillH / 2);
        }
      }

      // 2. Yang-Zhang Forward Expected Move Probability Cone (±1σ inner, ±2σ outer)
      if (state.showCone && state.conePoints.length >= 2) {
        // Resolve live anchor bar's exact logical index directly from TimeScale (immune to live WS bar shifts)
        let anchorLogical: number | null = state.lastBarIndex >= 0 ? state.lastBarIndex : null;
        if (s && s.anchor_time > 0) {
          const anchorCoord = ts.timeToCoordinate(s.anchor_time as Time);
          if (anchorCoord !== null) {
            const resolved = ts.coordinateToLogical(anchorCoord);
            if (resolved !== null) {
              anchorLogical = resolved;
            }
          }
        }
        if (anchorLogical === null) {
          ctx.restore();
          return;
        }

        const coords: Array<{
          x: number;
          midY: number;
          u1Y: number;
          l1Y: number;
          u2Y: number;
          l2Y: number;
        }> = [];

        for (const pt of state.conePoints) {
          const xRaw = ts.logicalToCoordinate((anchorLogical + pt.step) as Logical);
          if (xRaw === null) continue;
          const midY = series.priceToCoordinate(pt.mid);
          const u1Y = series.priceToCoordinate(pt.upper_1);
          const l1Y = series.priceToCoordinate(pt.lower_1);
          const u2Y = series.priceToCoordinate(pt.upper_2);
          const l2Y = series.priceToCoordinate(pt.lower_2);
          if (midY === null || u1Y === null || l1Y === null || u2Y === null || l2Y === null) continue;

          coords.push({
            x: xRaw * hRatio,
            midY: midY * vRatio,
            u1Y: u1Y * vRatio,
            l1Y: l1Y * vRatio,
            u2Y: u2Y * vRatio,
            l2Y: l2Y * vRatio,
          });
        }

        if (coords.length >= 2) {
          const regime = s?.regime || 'RANDOM_CHOP';
          const isTrend = regime === 'TRENDING';
          const isMr = regime === 'MEAN_REVERTING';

          // Color-code cone by Hurst Regime: Emerald (Trend), Cyan (Mean-Reverting), Amber (Chop)
          const outerFill = isTrend
            ? state.isDark
              ? 'rgba(16, 185, 129, 0.08)'
              : 'rgba(5, 150, 105, 0.08)'
            : isMr
              ? state.isDark
                ? 'rgba(56, 189, 248, 0.08)'
                : 'rgba(2, 132, 199, 0.08)'
              : state.isDark
                ? 'rgba(245, 158, 11, 0.08)'
                : 'rgba(217, 119, 6, 0.08)';

          const innerFill = isTrend
            ? state.isDark
              ? 'rgba(16, 185, 129, 0.16)'
              : 'rgba(5, 150, 105, 0.14)'
            : isMr
              ? state.isDark
                ? 'rgba(56, 189, 248, 0.16)'
                : 'rgba(2, 132, 199, 0.14)'
              : state.isDark
                ? 'rgba(245, 158, 11, 0.15)'
                : 'rgba(217, 119, 6, 0.14)';

          const stroke1 = isTrend
            ? state.isDark
              ? 'rgba(52, 211, 153, 0.85)'
              : 'rgba(5, 150, 105, 0.85)'
            : isMr
              ? state.isDark
                ? 'rgba(56, 189, 248, 0.85)'
                : 'rgba(2, 132, 199, 0.85)'
              : state.isDark
                ? 'rgba(251, 191, 36, 0.85)'
                : 'rgba(217, 119, 6, 0.85)';

          const stroke2 = isTrend
            ? state.isDark
              ? 'rgba(52, 211, 153, 0.45)'
              : 'rgba(5, 150, 105, 0.48)'
            : isMr
              ? state.isDark
                ? 'rgba(56, 189, 248, 0.45)'
                : 'rgba(2, 132, 199, 0.48)'
              : state.isDark
                ? 'rgba(251, 191, 36, 0.45)'
                : 'rgba(217, 119, 6, 0.48)';

          // Outer ±2σ shaded cone (95% confidence envelope)
          ctx.fillStyle = outerFill;
          ctx.beginPath();
          ctx.moveTo(coords[0].x, coords[0].u2Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].u2Y);
          for (let i = coords.length - 1; i >= 0; i--) ctx.lineTo(coords[i].x, coords[i].l2Y);
          ctx.closePath();
          ctx.fill();

          // Inner ±1σ shaded cone (68% expected move envelope)
          ctx.fillStyle = innerFill;
          ctx.beginPath();
          ctx.moveTo(coords[0].x, coords[0].u1Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].u1Y);
          for (let i = coords.length - 1; i >= 0; i--) ctx.lineTo(coords[i].x, coords[i].l1Y);
          ctx.closePath();
          ctx.fill();

          // ±1σ solid curve
          ctx.strokeStyle = stroke1;
          ctx.lineWidth = Math.max(1.2, 1.5 * hRatio);
          ctx.beginPath();
          ctx.moveTo(coords[0].x, coords[0].u1Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].u1Y);
          ctx.moveTo(coords[0].x, coords[0].l1Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].l1Y);
          ctx.stroke();

          // ±2σ dashed curve
          ctx.strokeStyle = stroke2;
          ctx.lineWidth = Math.max(1, 1.1 * hRatio);
          ctx.setLineDash([3 * hRatio, 3 * hRatio]);
          ctx.beginPath();
          ctx.moveTo(coords[0].x, coords[0].u2Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].u2Y);
          ctx.moveTo(coords[0].x, coords[0].l2Y);
          for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].l2Y);
          ctx.stroke();

          // Anchor midline
          ctx.strokeStyle = state.isDark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.22)';
          ctx.beginPath();
          ctx.moveTo(coords[0].x, coords[0].midY);
          ctx.lineTo(coords[coords.length - 1].x, coords[coords.length - 1].midY);
          ctx.stroke();
          ctx.setLineDash([]);

          // Tip Labels (+1σ, -1σ, +2σ, -2σ) with vertical overlap guard
          const tip = coords[coords.length - 1];
          const exp1 = s ? `±${s.expected_move_1s_pips}p` : '';
          const exp2 = s ? `±${s.expected_move_2s_pips}p` : '';
          const labels: Array<{ y: number; text: string; color: string }> = [
            { y: tip.u1Y, text: `+1σ ${exp1}`, color: stroke1 },
            { y: tip.l1Y, text: `-1σ ${exp1}`, color: stroke1 },
            { y: tip.u2Y, text: `+2σ ${exp2}`, color: stroke2 },
            { y: tip.l2Y, text: `-2σ ${exp2}`, color: stroke2 },
          ];
          const labelX = Math.min(width - Math.round(64 * hRatio), tip.x + 4 * hRatio);
          const placedYs: number[] = [];
          const minGap = Math.round(13 * vRatio);
          for (const lb of labels) {
            if (lb.y < 10 * vRatio || lb.y > height - 10 * vRatio) continue;
            if (placedYs.some((py) => Math.abs(py - lb.y) < minGap)) continue;
            placedYs.push(lb.y);
            ctx.fillStyle = lb.color;
            ctx.textBaseline = 'middle';
            ctx.fillText(lb.text, Math.max(4 * hRatio, labelX), lb.y);
          }
        }
      }

      ctx.restore();
    });
  }
}

class RegimeConePaneView implements IPrimitivePaneView {
  private _renderer: RegimeConeRenderer;

  constructor(primitive: ForexRegimeConePrimitive) {
    this._renderer = new RegimeConeRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

export class ForexRegimeConePrimitive implements ISeriesPrimitive<Time> {
  public state: ForexRegimeConePrimitiveState = {
    enabled: false,
    isDark: true,
    showCone: true,
    showAdrRails: true,
    decimals: 5,
    lastBarIndex: -1,
    conePoints: [],
    summary: null,
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: RegimeConePaneView;

  constructor() {
    this._view = new RegimeConePaneView(this);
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

  setState(next: Partial<ForexRegimeConePrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }
}
