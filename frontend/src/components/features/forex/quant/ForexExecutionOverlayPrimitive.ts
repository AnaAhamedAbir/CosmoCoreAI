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
  ForexHmrZoneOverlay,
  ForexNewsMarkerOverlay,
  ForexRolloverMarkerOverlay,
} from '@/services/forexService';

export interface ForexExecutionOverlayPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  showHmrZones: boolean;
  showNewsMarkers: boolean;
  showRolloverZones: boolean;
  timeframeSec: number;
  lastBarTime: number;
  lastBarIndex: number;
  hmrZones: ForexHmrZoneOverlay[];
  newsMarkers: ForexNewsMarkerOverlay[];
  rolloverMarkers: ForexRolloverMarkerOverlay[];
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
 * Resolve any historical OR future UTC timestamp into a Lightweight Charts X coordinate.
 * For future timestamps beyond `lastBarTime`, projects into the chart's right whitespace
 * using `logicalToCoordinate(lastBarIndex + deltaBars)` so upcoming HMR / News / Rollover
 * markers actually render ahead of the live candle!
 */
function resolveTimeCoord(
  ts: ReturnType<SeriesAttachedParameter<Time>['chart']['timeScale']>,
  unixSec: number,
  tfSec: number,
  lastBarTime: number,
  lastBarIndex: number
): number | null {
  if (lastBarTime > 0 && lastBarIndex >= 0 && unixSec > lastBarTime && tfSec > 0) {
    const deltaBars = (unixSec - lastBarTime) / tfSec;
    if (deltaBars <= 600) {
      const projected = ts.logicalToCoordinate((lastBarIndex + deltaBars) as Logical);
      if (projected !== null) return projected;
    }
    return null;
  }

  const exact = ts.timeToCoordinate(unixSec as Time);
  if (exact !== null) return exact;
  if (tfSec > 0) {
    const aligned = Math.floor(unixSec / tfSec) * tfSec;
    const hit = ts.timeToCoordinate(aligned as Time);
    if (hit !== null) return hit;
    const nextHit = ts.timeToCoordinate((aligned + tfSec) as Time);
    if (nextHit !== null) return nextHit;
  }
  return null;
}

class ExecutionOverlayRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexExecutionOverlayPrimitive;

  constructor(primitive: ForexExecutionOverlayPrimitive) {
    this._primitive = primitive;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const { state, attachedParam } = this._primitive;
    if (!state.enabled || !attachedParam) return;

    const { chart } = attachedParam;
    const ts = chart.timeScale();
    const tfSec = Math.max(60, state.timeframeSec || 900);
    const { lastBarTime } = state;
    let lastBarIndex = state.lastBarIndex;
    if (lastBarTime > 0) {
      const liveCoord = ts.timeToCoordinate(lastBarTime as Time);
      if (liveCoord !== null) {
        const resolved = ts.coordinateToLogical(liveCoord);
        if (resolved !== null) {
          lastBarIndex = resolved;
        }
      }
    }

    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hRatio, verticalPixelRatio: vRatio }) => {
      const width = bitmapSize.width;
      const height = bitmapSize.height;
      if (width <= 0 || height <= 0) return;

      ctx.save();
      const fontPx = Math.max(8, Math.round(9 * vRatio));
      ctx.font = `700 ${fontPx}px ui-monospace, monospace`;

      // 1. Daily 21:00-22:00 UTC Rollover & Wed 3x Swap Vertical Ribbons
      if (state.showRolloverZones && state.rolloverMarkers.length > 0) {
        let lastTopPillRight = -Infinity;
        for (const r of state.rolloverMarkers) {
          const x1Raw = resolveTimeCoord(ts, r.start_time, tfSec, lastBarTime, lastBarIndex);
          const x2Raw = resolveTimeCoord(ts, r.end_time, tfSec, lastBarTime, lastBarIndex);
          if (x1Raw === null && x2Raw === null) continue;

          const x1 = x1Raw !== null ? Math.round(x1Raw * hRatio) : Math.round((x2Raw! * hRatio) - 10 * hRatio);
          const x2 = x2Raw !== null ? Math.round(x2Raw * hRatio) : x1 + Math.round(10 * hRatio);
          if (x2 < 0 || x1 > width) continue;

          const left = Math.max(0, Math.min(x1, x2));
          const bandW = Math.max(4 * hRatio, Math.abs(x2 - x1));

          ctx.fillStyle = r.is_triple_swap
            ? state.isDark
              ? 'rgba(192, 132, 252, 0.10)'
              : 'rgba(147, 51, 234, 0.08)'
            : state.isDark
              ? 'rgba(148, 163, 184, 0.065)'
              : 'rgba(100, 116, 139, 0.06)';
          ctx.fillRect(left, 0, bandW, height);

          ctx.strokeStyle = r.is_triple_swap
            ? state.isDark
              ? 'rgba(192, 132, 252, 0.55)'
              : 'rgba(147, 51, 234, 0.55)'
            : state.isDark
              ? 'rgba(148, 163, 184, 0.30)'
              : 'rgba(100, 116, 139, 0.35)';
          ctx.lineWidth = Math.max(1, hRatio);
          ctx.setLineDash([2 * vRatio, 4 * vRatio]);
          ctx.beginPath();
          ctx.moveTo(left + 0.5, 0);
          ctx.lineTo(left + 0.5, height);
          ctx.stroke();
          ctx.setLineDash([]);

          const text = r.label;
          const tw = ctx.measureText(text).width;
          const padX = Math.round(4 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(14 * vRatio);
          const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 4 * hRatio, left - pillW / 2));
          const pillY = Math.round(28 * vRatio);

          if (pillX >= lastTopPillRight + 6 * hRatio) {
            ctx.fillStyle = state.isDark ? 'rgba(15, 10, 28, 0.88)' : 'rgba(255, 255, 255, 0.92)';
            ctx.strokeStyle = r.is_triple_swap
              ? 'rgba(192, 132, 252, 0.65)'
              : 'rgba(148, 163, 184, 0.45)';
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 3 * hRatio);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = r.is_triple_swap
              ? state.isDark
                ? '#e9d5ff'
                : '#7e22ce'
              : state.isDark
                ? '#cbd5e1'
                : '#475569';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, pillX + padX, pillY + pillH / 2);
            lastTopPillRight = pillX + pillW;
          }
        }
      }

      // 2. Exness HMR Leverage Cap Danger Bands
      if (state.showHmrZones && state.hmrZones.length > 0) {
        let lastHmrRight = -Infinity;
        for (const z of state.hmrZones) {
          const x1Raw = resolveTimeCoord(ts, z.start_time, tfSec, lastBarTime, lastBarIndex);
          const x2Raw = resolveTimeCoord(ts, z.end_time, tfSec, lastBarTime, lastBarIndex);
          if (x1Raw === null && x2Raw === null) continue;

          const x1 = x1Raw !== null ? Math.round(x1Raw * hRatio) : 0;
          const x2 = x2Raw !== null ? Math.round(x2Raw * hRatio) : Math.min(width, x1 + Math.round(32 * hRatio));
          if (x2 < 0 || x1 > width) continue;

          const left = Math.max(0, Math.min(x1, x2));
          const bandW = Math.max(6 * hRatio, Math.abs(x2 - x1));
          const isActive = z.status === 'ACTIVE';

          ctx.fillStyle = isActive
            ? 'rgba(239, 68, 68, 0.14)'
            : 'rgba(245, 158, 11, 0.10)';
          ctx.fillRect(left, 0, bandW, height);

          ctx.strokeStyle = isActive ? 'rgba(248, 113, 113, 0.75)' : 'rgba(251, 191, 36, 0.58)';
          ctx.lineWidth = Math.max(1, 1.2 * hRatio);
          ctx.beginPath();
          ctx.moveTo(left + 0.5, 0);
          ctx.lineTo(left + 0.5, height);
          ctx.stroke();

          const pillText = isActive ? `${z.label} LIVE` : z.label;
          const tw = ctx.measureText(pillText).width;
          const padX = Math.round(5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(16 * vRatio);
          const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 4 * hRatio, left + 2 * hRatio));
          const pillY = Math.round(8 * vRatio);

          if (pillX >= lastHmrRight + 6 * hRatio) {
            ctx.fillStyle = isActive ? 'rgba(127, 29, 29, 0.94)' : 'rgba(120, 53, 15, 0.92)';
            ctx.strokeStyle = isActive ? '#f87171' : '#fbbf24';
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4 * hRatio);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = isActive ? '#fecaca' : '#fef3c7';
            ctx.textBaseline = 'middle';
            ctx.fillText(pillText, pillX + padX, pillY + pillH / 2);
            lastHmrRight = pillX + pillW;
          }
        }
      }

      // 3. Macro Economic Calendar News Shock Markers (High / Medium Impact)
      if (state.showNewsMarkers && state.newsMarkers.length > 0) {
        let lastNewsRight = -Infinity;
        for (const m of state.newsMarkers) {
          const xRaw = resolveTimeCoord(ts, m.time, tfSec, lastBarTime, lastBarIndex);
          if (xRaw === null) continue;
          const x = Math.round(xRaw * hRatio);
          if (x < 0 || x > width) continue;

          const isHigh = m.impact === 'High';
          const lineColor = isHigh
            ? 'rgba(244, 63, 94, 0.72)'
            : 'rgba(245, 158, 11, 0.55)';

          ctx.strokeStyle = lineColor;
          ctx.lineWidth = Math.max(1, (isHigh ? 1.35 : 1.0) * hRatio);
          ctx.setLineDash([4 * vRatio, 3 * vRatio]);
          ctx.beginPath();
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
          ctx.setLineDash([]);

          const shockStr =
            m.realized_shock_pips !== null && m.realized_shock_pips !== undefined
              ? `${m.realized_shock_pips}p`
              : `±${m.expected_shock_pips}p`;
          const shortTitle = m.title.length > 16 ? `${m.title.slice(0, 15)}…` : m.title;
          const label = `${m.currency} ${shortTitle} · ${shockStr}`;
          const tw = ctx.measureText(label).width;
          const padX = Math.round(5 * hRatio);
          const pillW = tw + padX * 2;
          const pillH = Math.round(16 * vRatio);
          const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 4 * hRatio, x - pillW / 2));
          const pillY = Math.max(46 * vRatio, height - pillH - Math.round(28 * vRatio));

          if (pillX >= lastNewsRight + 6 * hRatio) {
            ctx.fillStyle = state.isDark ? 'rgba(10, 14, 24, 0.94)' : 'rgba(255, 255, 255, 0.95)';
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = Math.max(1, hRatio);
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4 * hRatio);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = isHigh
              ? state.isDark
                ? '#fda4af'
                : '#be123c'
              : state.isDark
                ? '#fcd34d'
                : '#b45309';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, pillX + padX, pillY + pillH / 2);
            lastNewsRight = pillX + pillW;
          }
        }
      }

      ctx.restore();
    });
  }
}

class ExecutionOverlayPaneView implements IPrimitivePaneView {
  private _renderer: ExecutionOverlayRenderer;

  constructor(primitive: ForexExecutionOverlayPrimitive) {
    this._renderer = new ExecutionOverlayRenderer(primitive);
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }
}

export class ForexExecutionOverlayPrimitive implements ISeriesPrimitive<Time> {
  public state: ForexExecutionOverlayPrimitiveState = {
    enabled: false,
    isDark: true,
    showHmrZones: true,
    showNewsMarkers: true,
    showRolloverZones: true,
    timeframeSec: 900,
    lastBarTime: 0,
    lastBarIndex: -1,
    hmrZones: [],
    newsMarkers: [],
    rolloverMarkers: [],
  };

  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: ExecutionOverlayPaneView;

  constructor() {
    this._view = new ExecutionOverlayPaneView(this);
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

  setState(next: Partial<ForexExecutionOverlayPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }
}

