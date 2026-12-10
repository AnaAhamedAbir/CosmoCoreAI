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
  ForexSmtLine,
  ForexSyntheticFairValue,
  ForexSyntheticPoint,
} from '@/services/forexService';

export interface ForexSmtPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  showSmtLines: boolean;
  showSyntheticCurve: boolean;
  bottomOffsetPx: number;
  smtLines: ForexSmtLine[];
  syntheticSeries: ForexSyntheticPoint[];
  syntheticFv: ForexSyntheticFairValue | null;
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

class SmtDivergenceRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexSmtPrimitive;

  constructor(primitive: ForexSmtPrimitive) {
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
      const maxPlotY = height - Math.round((state.bottomOffsetPx + 10) * vRatio);

      // 1. Triangular Synthetic Fair-Value Curve (dashed Indigo/Gold fair-value anchor)
      if (state.showSyntheticCurve && state.syntheticSeries.length >= 2) {
        const pts: Array<{ x: number; y: number }> = [];
        for (const sp of state.syntheticSeries) {
          const xRaw = ts.timeToCoordinate(sp.time as Time);
          const yRaw = series.priceToCoordinate(sp.value);
          if (xRaw === null || yRaw === null) continue;
          pts.push({ x: xRaw * hRatio, y: yRaw * vRatio });
        }
        if (pts.length >= 2) {
          const curveColor = state.isDark
            ? 'rgba(129, 140, 248, 0.85)'
            : 'rgba(79, 70, 229, 0.85)';
          ctx.strokeStyle = curveColor;
          ctx.lineWidth = Math.max(1.2, 1.5 * hRatio);
          ctx.setLineDash([4 * hRatio, 3 * hRatio]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Right-tip Fair-Value Dislocation Tag
          const fv = state.syntheticFv;
          const tip = pts[pts.length - 1];
          if (fv && fv.available && tip.y > topSafeY && tip.y < maxPlotY) {
            const sign = fv.dislocation_pips >= 0 ? '+' : '';
            const label = `FV ${sign}${fv.dislocation_pips.toFixed(1)}p`;
            const tw = ctx.measureText(label).width;
            const padX = Math.round(5 * hRatio);
            const pillW = tw + padX * 2;
            const pillH = Math.round(14 * vRatio);
            const pillX = clamp(tip.x + 6 * hRatio, 6 * hRatio, width - pillW - 6 * hRatio);
            const pillY = clamp(tip.y - pillH / 2, topSafeY, Math.max(topSafeY, maxPlotY - pillH));

            ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.90)' : 'rgba(255, 255, 255, 0.94)';
            ctx.strokeStyle = curveColor;
            ctx.lineWidth = Math.max(1, hRatio);
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3.5 * hRatio);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = curveColor;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, pillX + padX, pillY + pillH / 2);
          }
        }
      }

      // 2. Auto SMT Divergence Diagonal Trendlines & Labels
      if (state.showSmtLines && state.smtLines.length > 0) {
        const placedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

        for (const line of state.smtLines) {
          const x1Raw = ts.timeToCoordinate(line.start_time as Time);
          const x2Raw = ts.timeToCoordinate(line.end_time as Time);
          const y1Raw = series.priceToCoordinate(line.start_price);
          const y2Raw = series.priceToCoordinate(line.end_price);
          if (x1Raw === null || x2Raw === null || y1Raw === null || y2Raw === null) continue;

          const x1 = x1Raw * hRatio;
          const x2 = x2Raw * hRatio;
          const y1 = y1Raw * vRatio;
          const y2 = y2Raw * vRatio;
          if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > width) continue;

          const isBull = line.kind === 'BULLISH_SMT';
          const color = isBull
            ? state.isDark
              ? line.is_recent
                ? 'rgba(52, 211, 153, 0.96)'
                : 'rgba(52, 211, 153, 0.58)'
              : line.is_recent
                ? 'rgba(5, 150, 105, 0.96)'
                : 'rgba(5, 150, 105, 0.62)'
            : state.isDark
              ? line.is_recent
                ? 'rgba(251, 113, 133, 0.96)'
                : 'rgba(251, 113, 133, 0.58)'
              : line.is_recent
                ? 'rgba(225, 29, 72, 0.96)'
                : 'rgba(225, 29, 72, 0.62)';

          // Diagonal SMT divergence line
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.3, (line.is_recent ? 2.1 : 1.4) * hRatio);
          if (!line.is_recent) {
            ctx.setLineDash([4 * hRatio, 3 * hRatio]);
          }
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Pivot anchor dots
          const dotR = Math.max(2.5, (line.is_recent ? 3.5 : 2.5) * hRatio);
          ctx.fillStyle = color;
          for (const [px, py] of [
            [x1, y1],
            [x2, y2],
          ]) {
            ctx.beginPath();
            ctx.arc(px, py, dotR, 0, Math.PI * 2);
            ctx.fill();
          }

          // Label pill at second pivot with 2D overlap guard & Top HUD safe clamp
          const tw = ctx.measureText(line.label).width;
          const padX = Math.round(5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(14 * vRatio);
          const pillX = clamp(x2 - pillW / 2, 4 * hRatio, width - pillW - 4 * hRatio);
          const pillY = isBull
            ? clamp(y2 + 7 * vRatio, topSafeY, Math.max(topSafeY, maxPlotY - pillH))
            : clamp(y2 - pillH - 7 * vRatio, topSafeY, Math.max(topSafeY, maxPlotY - pillH));

          const collides = placedBoxes.some(
            (b) =>
              pillX < b.x + b.w + 4 * hRatio &&
              pillX + pillW + 4 * hRatio > b.x &&
              pillY < b.y + b.h + 2 * vRatio &&
              pillY + pillH + 2 * vRatio > b.y
          );
          if (!collides) {
            placedBoxes.push({ x: pillX, y: pillY, w: pillW, h: pillH });
            ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.95)';
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, hRatio);
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3.5 * hRatio);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.textBaseline = 'middle';
            ctx.fillText(line.label, pillX + padX, pillY + pillH / 2);
          }
        }
      }

      ctx.restore();
    });
  }
}

class SmtDivergencePaneView implements IPrimitivePaneView {
  private _renderer: SmtDivergenceRenderer;

  constructor(primitive: ForexSmtPrimitive) {
    this._renderer = new SmtDivergenceRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

export class ForexSmtPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexSmtPrimitiveState = {
    enabled: false,
    isDark: true,
    showSmtLines: true,
    showSyntheticCurve: true,
    bottomOffsetPx: 0,
    smtLines: [],
    syntheticSeries: [],
    syntheticFv: null,
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: SmtDivergencePaneView;

  constructor() {
    this._view = new SmtDivergencePaneView(this);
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

  setState(next: Partial<ForexSmtPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }
}
