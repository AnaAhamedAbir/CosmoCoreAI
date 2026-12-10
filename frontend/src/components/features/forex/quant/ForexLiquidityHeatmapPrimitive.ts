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
  ForexFvgZone,
  ForexHeatmapIntensity,
  ForexLiquidityPool,
  ForexThermalBand,
} from '@/services/forexService';

export interface ForexLiquidityHeatmapPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  intensity: ForexHeatmapIntensity;
  showHeatmap: boolean;
  showDepthProfile: boolean;
  showPools: boolean;
  showFvgs: boolean;
  bottomOffsetPx: number;
  thermalBands: ForexThermalBand[];
  pools: ForexLiquidityPool[];
  fvgs: ForexFvgZone[];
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

/**
 * Authentic Bookmap-style thermal color ramp:
 * Deep Indigo -> Electric Violet/Magenta -> Fiery Orange -> Incandescent Gold/Yellow
 */
function thermalRgba(heatPct: number, isDark: boolean, alphaMult: number): string {
  const h = clamp(heatPct, 0, 100);
  const baseA = isDark
    ? 0.05 + (h / 100) * 0.24
    : 0.05 + (h / 100) * 0.20;
  const a = clamp(baseA * alphaMult, 0.02, 0.55);

  if (h >= 82) {
    return isDark
      ? `rgba(250, 204, 21, ${a.toFixed(3)})`   // Incandescent Gold
      : `rgba(217, 119, 6, ${a.toFixed(3)})`;
  }
  if (h >= 60) {
    return isDark
      ? `rgba(249, 115, 22, ${a.toFixed(3)})`   // Fiery Orange
      : `rgba(234, 88, 12, ${a.toFixed(3)})`;
  }
  if (h >= 38) {
    return isDark
      ? `rgba(236, 72, 153, ${a.toFixed(3)})`   // Electric Magenta
      : `rgba(190, 24, 93, ${a.toFixed(3)})`;
  }
  return isDark
    ? `rgba(59, 130, 246, ${(a * 0.85).toFixed(3)})` // Deep Bookmap Blue
    : `rgba(37, 99, 235, ${(a * 0.85).toFixed(3)})`;
}

class LiquidityHeatmapBgRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexLiquidityHeatmapPrimitive;

  constructor(primitive: ForexLiquidityHeatmapPrimitive) {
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
      const alphaMult = state.intensity === 'vivid' ? 1.45 : state.intensity === 'subtle' ? 0.65 : 1.0;

      // 1. Bookmap-Style Horizontal Thermal Heatmap Bands (rendered behind candlesticks at zOrder='bottom')
      if (state.showHeatmap && state.thermalBands.length > 0) {
        for (const band of state.thermalBands) {
          const yTopRaw = series.priceToCoordinate(band.price_high);
          const yBotRaw = series.priceToCoordinate(band.price_low);
          if (yTopRaw === null || yBotRaw === null) continue;

          const y1 = Math.min(yTopRaw, yBotRaw) * vRatio;
          const y2 = Math.max(yTopRaw, yBotRaw) * vRatio;
          if (y2 < 0 || y1 > height) continue;

          const bandH = Math.max(2 * vRatio, y2 - y1);
          ctx.fillStyle = thermalRgba(band.heat_pct, state.isDark, alphaMult);
          ctx.fillRect(0, y1, width, bandH);

          // Hot-core specular highlight line on incandescent liquidity pools (>= 78%)
          if (band.heat_pct >= 78) {
            const yMid = (y1 + y2) * 0.5;
            ctx.fillStyle = state.isDark
              ? `rgba(254, 240, 138, ${clamp(0.24 * alphaMult, 0.1, 0.48).toFixed(3)})`
              : `rgba(180, 83, 9, ${clamp(0.22 * alphaMult, 0.1, 0.42).toFixed(3)})`;
            ctx.fillRect(0, yMid - 0.5 * vRatio, width, Math.max(1, 1.2 * vRatio));
          }
        }
      }

      // 2. Unmitigated Fair Value Gap (FVG) Institutional Imbalance Boxes (behind candles)
      if (state.showFvgs && state.fvgs.length > 0) {
        for (const fvg of state.fvgs) {
          const yTopRaw = series.priceToCoordinate(fvg.top_price);
          const yBotRaw = series.priceToCoordinate(fvg.bottom_price);
          if (yTopRaw === null || yBotRaw === null) continue;

          const xStartRaw = ts.timeToCoordinate(fvg.start_time as Time);
          const xLeft = xStartRaw !== null ? Math.max(0, xStartRaw * hRatio) : Math.round(width * 0.35);
          if (xLeft > width) continue;

          const yTop = Math.min(yTopRaw, yBotRaw) * vRatio;
          const yBot = Math.max(yTopRaw, yBotRaw) * vRatio;
          if (yBot < 0 || yTop > height) continue;

          const boxH = Math.max(3 * vRatio, yBot - yTop);
          const isBull = fvg.direction === 'BULL_FVG';

          ctx.fillStyle = isBull
            ? state.isDark
              ? 'rgba(16, 185, 129, 0.11)'
              : 'rgba(5, 150, 105, 0.10)'
            : state.isDark
              ? 'rgba(244, 63, 94, 0.11)'
              : 'rgba(225, 29, 72, 0.10)';
          ctx.fillRect(xLeft, yTop, width - xLeft, boxH);

          ctx.strokeStyle = isBull
            ? state.isDark
              ? 'rgba(52, 211, 153, 0.36)'
              : 'rgba(5, 150, 105, 0.38)'
            : state.isDark
              ? 'rgba(251, 113, 133, 0.36)'
              : 'rgba(225, 29, 72, 0.38)';
          ctx.lineWidth = Math.max(1, hRatio);
          ctx.setLineDash([3 * hRatio, 3 * hRatio]);
          ctx.strokeRect(xLeft, yTop, width - xLeft, boxH);
          ctx.setLineDash([]);
        }
      }

      ctx.restore();
    });
  }
}

class LiquidityHeatmapFgRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexLiquidityHeatmapPrimitive;

  constructor(primitive: ForexLiquidityHeatmapPrimitive) {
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
      const maxPlotY = height - Math.round((state.bottomOffsetPx + 8) * vRatio);

      // 3. Right-Edge Bookmap Liquidity Depth Histogram (foreground zOrder='normal' for crisp legibility)
      if (state.showDepthProfile && state.thermalBands.length > 0) {
        const maxBarW = Math.min(Math.round(56 * hRatio), Math.round(width * 0.10));
        for (const band of state.thermalBands) {
          const yTopRaw = series.priceToCoordinate(band.price_high);
          const yBotRaw = series.priceToCoordinate(band.price_low);
          if (yTopRaw === null || yBotRaw === null) continue;

          const y1 = Math.min(yTopRaw, yBotRaw) * vRatio;
          const y2 = Math.max(yTopRaw, yBotRaw) * vRatio;
          if (y2 < topSafeY || y1 > maxPlotY) continue;

          const barW = Math.max(3 * hRatio, (band.heat_pct / 100) * maxBarW);
          const barH = Math.max(1.5 * vRatio, y2 - y1 - 1 * vRatio);
          const isHot = band.heat_pct >= 75;
          ctx.fillStyle = isHot
            ? state.isDark
              ? 'rgba(250, 204, 21, 0.72)'
              : 'rgba(217, 119, 6, 0.72)'
            : band.side === 'BSL'
              ? state.isDark
                ? 'rgba(251, 113, 133, 0.48)'
                : 'rgba(225, 29, 72, 0.44)'
              : state.isDark
                ? 'rgba(52, 211, 153, 0.48)'
                : 'rgba(5, 150, 105, 0.44)';
          ctx.fillRect(width - barW - 2 * hRatio, y1, barW, barH);
        }
      }

      // 4. Named Stop-Hunt Pool Rails & Magnetic Labels (foreground so candles never obscure labels!)
      if (state.showPools && state.pools.length > 0) {
        const placedYs: number[] = [];
        const minGap = Math.round(16 * vRatio);
        const depthClearance = state.showDepthProfile ? Math.round(64 * hRatio) : Math.round(8 * hRatio);

        for (const pool of state.pools.slice(0, 12)) {
          const yRaw = series.priceToCoordinate(pool.price);
          if (yRaw === null) continue;
          const y = Math.round(yRaw * vRatio);
          if (y < topSafeY || y > maxPlotY) continue;

          const xStartRaw = ts.timeToCoordinate(pool.start_time as Time);
          const xStart = xStartRaw !== null ? Math.max(0, Math.round(xStartRaw * hRatio)) : Math.round(width * 0.25);
          const isSuper = pool.strength >= 85;
          const isBsl = pool.side === 'BSL';

          const strokeCol = isSuper
            ? state.isDark
              ? 'rgba(250, 204, 21, 0.92)'
              : 'rgba(180, 83, 9, 0.92)'
            : isBsl
              ? state.isDark
                ? 'rgba(251, 113, 133, 0.78)'
                : 'rgba(225, 29, 72, 0.78)'
              : state.isDark
                ? 'rgba(52, 211, 153, 0.78)'
                : 'rgba(5, 150, 105, 0.78)';

          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = Math.max(1, (isSuper ? 1.4 : 1.0) * hRatio);
          ctx.setLineDash(isSuper ? [6 * hRatio, 3 * hRatio] : [3 * hRatio, 4 * hRatio]);
          ctx.beginPath();
          ctx.moveTo(xStart, y + 0.5);
          ctx.lineTo(width - 4 * hRatio, y + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);

          if (placedYs.some((py) => Math.abs(py - y) < minGap)) continue;
          placedYs.push(y);

          const distStr = `${pool.distance_pips >= 0 ? '+' : ''}${pool.distance_pips.toFixed(0)}p`;
          const text = `${pool.label} · ${Math.round(pool.strength)}% (${distStr})`;
          const tw = ctx.measureText(text).width;
          const padX = Math.round(5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(14 * vRatio);
          const pillX = clamp(width - pillW - depthClearance, 6 * hRatio, width - pillW - 4 * hRatio);
          const pillY = clamp(y - pillH / 2, topSafeY, Math.max(topSafeY, maxPlotY - pillH));

          ctx.fillStyle = state.isDark ? 'rgba(7, 11, 20, 0.92)' : 'rgba(255, 255, 255, 0.95)';
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = Math.max(1, hRatio);
          drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3.5 * hRatio);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = strokeCol;
          ctx.textBaseline = 'middle';
          ctx.fillText(text, pillX + padX, pillY + pillH / 2);
        }
      }

      ctx.restore();
    });
  }
}

class LiquidityHeatmapBgPaneView implements IPrimitivePaneView {
  private _renderer: LiquidityHeatmapBgRenderer;

  constructor(primitive: ForexLiquidityHeatmapPrimitive) {
    this._renderer = new LiquidityHeatmapBgRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }
}

class LiquidityHeatmapFgPaneView implements IPrimitivePaneView {
  private _renderer: LiquidityHeatmapFgRenderer;

  constructor(primitive: ForexLiquidityHeatmapPrimitive) {
    this._renderer = new LiquidityHeatmapFgRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

export class ForexLiquidityHeatmapPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexLiquidityHeatmapPrimitiveState = {
    enabled: false,
    isDark: true,
    intensity: 'medium',
    showHeatmap: true,
    showDepthProfile: true,
    showPools: true,
    showFvgs: true,
    bottomOffsetPx: 0,
    thermalBands: [],
    pools: [],
    fvgs: [],
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _bgView: LiquidityHeatmapBgPaneView;
  private _fgView: LiquidityHeatmapFgPaneView;

  constructor() {
    this._bgView = new LiquidityHeatmapBgPaneView(this);
    this._fgView = new LiquidityHeatmapFgPaneView(this);
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._bgView, this._fgView];
  }

  setState(next: Partial<ForexLiquidityHeatmapPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }
}
