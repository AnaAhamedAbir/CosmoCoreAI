import {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import { ForexExecutionAnalyticsResponse, ForexExecutionTradeOverlay } from '@/services/forexService';

export interface ForexExecutionReplayPrimitiveState {
  visible: boolean;
  isDark: boolean;
  data: ForexExecutionAnalyticsResponse | null;
  liveSpotPrice?: number | null;
  showMfeMae: boolean;
  showSltp: boolean;
  showLabels: boolean;
  bottomOffsetPx?: number;
}

const DEFAULT_STATE: ForexExecutionReplayPrimitiveState = {
  visible: false,
  isDark: true,
  data: null,
  liveSpotPrice: null,
  showMfeMae: true,
  showSltp: true,
  showLabels: true,
  bottomOffsetPx: 0,
};

interface ProjectedTrade {
  trade: ForexExecutionTradeOverlay;
  liveRealizedPips: number;
  liveMfePips: number;
  liveMaePips: number;
  x1: number;
  x2: number;
  yEntry: number;
  yExit: number;
  yMfe: number | null;
  yMae: number | null;
  xMfe: number | null;
  xMae: number | null;
  ySl: number | null;
  yTp: number | null;
}

function projectTrades(
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  data: ForexExecutionAnalyticsResponse,
  liveSpotPrice: number | null | undefined,
  hRatio: number,
  vRatio: number,
  paneWidthPx: number
): ProjectedTrade[] {
  const ts = chart.timeScale();
  const pipSize = data.pip_size > 0 ? data.pip_size : 0.0001;
  const out: ProjectedTrade[] = [];

  for (const tr of data.trades) {
    if (!tr.in_chart_window) continue;
    const rawX1 = ts.timeToCoordinate(tr.entry_candle_time as Time);
    const rawX2 = ts.timeToCoordinate(tr.exit_candle_time as Time);
    if (rawX1 === null && rawX2 === null) continue;

    const x1 = rawX1 !== null ? rawX1 * hRatio : 0;
    const x2 = rawX2 !== null ? rawX2 * hRatio : Math.max(x1 + 14 * hRatio, paneWidthPx - 12 * hRatio);
    if (Math.max(x1, x2) < -24 * hRatio || Math.min(x1, x2) > paneWidthPx + 24 * hRatio) {
      continue;
    }

    const isOpen = tr.status === 'OPEN';
    const hasLiveSpot = isOpen && typeof liveSpotPrice === 'number' && Number.isFinite(liveSpotPrice) && liveSpotPrice > 0;
    const effExitPrice = hasLiveSpot ? liveSpotPrice! : tr.exit_price;
    const isBuy = tr.side === 'BUY';

    let effMfePrice = tr.mfe_price;
    let effMaePrice = tr.mae_price;
    let mfeUpdatedLive = false;
    let maeUpdatedLive = false;
    let liveRealizedPips = tr.realized_pips;
    let liveMfePips = tr.mfe_pips;
    let liveMaePips = tr.mae_pips;

    if (hasLiveSpot) {
      const signedDiff = isBuy ? effExitPrice - tr.entry_price : tr.entry_price - effExitPrice;
      liveRealizedPips = Math.round((signedDiff / pipSize) * 100) / 100;
      if (isBuy) {
        if (effExitPrice > effMfePrice) {
          effMfePrice = effExitPrice;
          mfeUpdatedLive = true;
        }
        if (effExitPrice < effMaePrice) {
          effMaePrice = effExitPrice;
          maeUpdatedLive = true;
        }
        liveMfePips = Math.max(0, Math.round(((effMfePrice - tr.entry_price) / pipSize) * 100) / 100);
        liveMaePips = Math.max(0, Math.round(((tr.entry_price - effMaePrice) / pipSize) * 100) / 100);
      } else {
        if (effExitPrice < effMfePrice) {
          effMfePrice = effExitPrice;
          mfeUpdatedLive = true;
        }
        if (effExitPrice > effMaePrice) {
          effMaePrice = effExitPrice;
          maeUpdatedLive = true;
        }
        liveMfePips = Math.max(0, Math.round(((tr.entry_price - effMfePrice) / pipSize) * 100) / 100);
        liveMaePips = Math.max(0, Math.round(((effMaePrice - tr.entry_price) / pipSize) * 100) / 100);
      }
    }

    const rawYEntry = series.priceToCoordinate(tr.entry_price);
    const rawYExit = series.priceToCoordinate(effExitPrice);
    if (rawYEntry === null || rawYExit === null) continue;

    const rawYMfe = series.priceToCoordinate(effMfePrice);
    const rawYMae = series.priceToCoordinate(effMaePrice);
    const rawXMfe = ts.timeToCoordinate(tr.mfe_time as Time);
    const rawXMae = ts.timeToCoordinate(tr.mae_time as Time);
    const rawYSl = tr.stop_loss != null ? series.priceToCoordinate(tr.stop_loss) : null;
    const rawYTp = tr.take_profit != null ? series.priceToCoordinate(tr.take_profit) : null;
    const clampedX2 = Math.max(x1 + 6 * hRatio, x2);

    out.push({
      trade: tr,
      liveRealizedPips,
      liveMfePips,
      liveMaePips,
      x1,
      x2: clampedX2,
      yEntry: rawYEntry * vRatio,
      yExit: rawYExit * vRatio,
      yMfe: rawYMfe !== null ? rawYMfe * vRatio : null,
      yMae: rawYMae !== null ? rawYMae * vRatio : null,
      xMfe: mfeUpdatedLive ? clampedX2 : rawXMfe !== null ? rawXMfe * hRatio : null,
      xMae: maeUpdatedLive ? clampedX2 : rawXMae !== null ? rawXMae * hRatio : null,
      ySl: rawYSl !== null ? rawYSl * vRatio : null,
      yTp: rawYTp !== null ? rawYTp * vRatio : null,
    });
  }
  return out;
}

/**
 * Background renderer (`zOrder: 'bottom'`): draws translucent MFE/MAE excursion
 * envelopes and historical SL/TP rails behind candlesticks so price action stays crisp.
 */
class ExecutionReplayBgRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly _getChart: () => IChartApi | null,
    private readonly _getSeries: () => ISeriesApi<SeriesType> | null,
    private readonly _getState: () => ForexExecutionReplayPrimitiveState
  ) {}

  draw(target: any): void {
    const chart = this._getChart();
    const series = this._getSeries();
    const state = this._getState();
    if (!chart || !series || !state.visible || !state.data || !state.data.trades.length) return;

    target.useBitmapCoordinateSpace((scope: any) => {
      const ctx: CanvasRenderingContext2D = scope.context;
      const hRatio = scope.horizontalPixelRatio || 1;
      const vRatio = scope.verticalPixelRatio || 1;
      const paneW = scope.bitmapSize?.width || scope.mediaSize?.width * hRatio || 800;

      const items = projectTrades(chart, series, state.data!, state.liveSpotPrice, hRatio, vRatio, paneW);
      if (!items.length) return;

      ctx.save();
      for (const p of items) {
        const spanW = Math.max(8 * hRatio, p.x2 - p.x1);

        // 1. MFE (Favorable Excursion) & MAE (Adverse Heat) translucent envelopes
        if (state.showMfeMae) {
          if (p.yMfe !== null && Math.abs(p.yMfe - p.yEntry) >= 1.5 * vRatio) {
            const topY = Math.min(p.yEntry, p.yMfe);
            const boxH = Math.abs(p.yMfe - p.yEntry);
            ctx.fillStyle = state.isDark ? 'rgba(16, 185, 129, 0.10)' : 'rgba(16, 185, 129, 0.13)';
            ctx.fillRect(p.x1, topY, spanW, boxH);

            ctx.strokeStyle = state.isDark ? 'rgba(16, 185, 129, 0.45)' : 'rgba(5, 150, 105, 0.50)';
            ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
            ctx.setLineDash([Math.round(3 * hRatio), Math.round(3 * hRatio)]);
            ctx.beginPath();
            ctx.moveTo(p.x1, p.yMfe);
            ctx.lineTo(p.x1 + spanW, p.yMfe);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          if (p.yMae !== null && Math.abs(p.yMae - p.yEntry) >= 1.5 * vRatio) {
            const topY = Math.min(p.yEntry, p.yMae);
            const boxH = Math.abs(p.yMae - p.yEntry);
            ctx.fillStyle = state.isDark ? 'rgba(244, 63, 94, 0.10)' : 'rgba(225, 29, 72, 0.12)';
            ctx.fillRect(p.x1, topY, spanW, boxH);

            ctx.strokeStyle = state.isDark ? 'rgba(244, 63, 94, 0.45)' : 'rgba(225, 29, 72, 0.50)';
            ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
            ctx.setLineDash([Math.round(3 * hRatio), Math.round(3 * hRatio)]);
            ctx.beginPath();
            ctx.moveTo(p.x1, p.yMae);
            ctx.lineTo(p.x1 + spanW, p.yMae);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // 2. Historical SL / TP rails over trade lifetime
        if (state.showSltp) {
          if (p.ySl !== null) {
            ctx.strokeStyle = state.isDark ? 'rgba(251, 113, 133, 0.55)' : 'rgba(225, 29, 72, 0.60)';
            ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
            ctx.setLineDash([Math.round(4 * hRatio), Math.round(3 * hRatio)]);
            ctx.beginPath();
            ctx.moveTo(p.x1, p.ySl);
            ctx.lineTo(p.x1 + spanW, p.ySl);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          if (p.yTp !== null) {
            ctx.strokeStyle = state.isDark ? 'rgba(52, 211, 153, 0.55)' : 'rgba(5, 150, 105, 0.60)';
            ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
            ctx.setLineDash([Math.round(4 * hRatio), Math.round(3 * hRatio)]);
            ctx.beginPath();
            ctx.moveTo(p.x1, p.yTp);
            ctx.lineTo(p.x1 + spanW, p.yTp);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
      ctx.restore();
    });
  }
}

/**
 * Foreground renderer (`zOrder: 'normal'`): draws entry/exit arrows, PnL connector
 * paths, MFE/MAE apex diamonds, and de-overlapped trade telemetry pills.
 */
class ExecutionReplayFgRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly _getChart: () => IChartApi | null,
    private readonly _getSeries: () => ISeriesApi<SeriesType> | null,
    private readonly _getState: () => ForexExecutionReplayPrimitiveState
  ) {}

  draw(target: any): void {
    const chart = this._getChart();
    const series = this._getSeries();
    const state = this._getState();
    if (!chart || !series || !state.visible || !state.data || !state.data.trades.length) return;

    target.useBitmapCoordinateSpace((scope: any) => {
      const ctx: CanvasRenderingContext2D = scope.context;
      const hRatio = scope.horizontalPixelRatio || 1;
      const vRatio = scope.verticalPixelRatio || 1;
      const paneW = scope.bitmapSize?.width || scope.mediaSize?.width * hRatio || 800;
      const paneH = scope.bitmapSize?.height || scope.mediaSize?.height * vRatio || 400;

      const topSafeY = Math.round(46 * vRatio);
      const bottomSafeY = paneH - Math.round(((state.bottomOffsetPx || 0) + 18) * vRatio);

      const items = projectTrades(chart, series, state.data!, state.liveSpotPrice, hRatio, vRatio, paneW);
      if (!items.length) return;

      ctx.save();
      const placedPills: Array<{ x: number; y: number; w: number; h: number }> = [];

      for (const p of items) {
        const tr = p.trade;
        const isWin = tr.outcome === 'WIN';
        const isLoss = tr.outcome === 'LOSS';
        const isOpen = tr.outcome === 'OPEN';
        const isBuy = tr.side === 'BUY';

        const lineColor = isOpen
          ? '#38bdf8'
          : isWin
            ? '#10b981'
            : isLoss
              ? '#f43f5e'
              : '#f59e0b';

        // 1. Entry -> Exit diagonal connector line
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = Math.max(1.5, 1.75 * vRatio);
        if (isOpen) {
          ctx.setLineDash([Math.round(5 * hRatio), Math.round(4 * hRatio)]);
        } else if (isLoss) {
          ctx.setLineDash([Math.round(4 * hRatio), Math.round(2.5 * hRatio)]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(p.x1, p.yEntry);
        ctx.lineTo(p.x2, p.yExit);
        ctx.stroke();
        ctx.setLineDash([]);

        // 2. Entry directional triangle marker (BUY = green up, SELL = rose down)
        const r = 5.5 * Math.min(hRatio, vRatio);
        ctx.fillStyle = isBuy ? '#10b981' : '#f43f5e';
        ctx.strokeStyle = state.isDark ? '#020617' : '#ffffff';
        ctx.lineWidth = Math.max(1, 1.4 * vRatio);
        ctx.beginPath();
        if (isBuy) {
          ctx.moveTo(p.x1, p.yEntry - r * 1.15);
          ctx.lineTo(p.x1 + r, p.yEntry + r * 0.85);
          ctx.lineTo(p.x1 - r, p.yEntry + r * 0.85);
        } else {
          ctx.moveTo(p.x1, p.yEntry + r * 1.15);
          ctx.lineTo(p.x1 + r, p.yEntry - r * 0.85);
          ctx.lineTo(p.x1 - r, p.yEntry - r * 0.85);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 3. Exit marker (filled circle for closed, double halo ring for open)
        const exitR = 4.2 * Math.min(hRatio, vRatio);
        if (isOpen) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.lineWidth = Math.max(1.5, 2 * vRatio);
          ctx.beginPath();
          ctx.arc(p.x2, p.yExit, exitR * 1.75, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = lineColor;
        ctx.strokeStyle = state.isDark ? '#020617' : '#ffffff';
        ctx.lineWidth = Math.max(1, 1.4 * vRatio);
        ctx.beginPath();
        ctx.arc(p.x2, p.yExit, exitR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 4. MFE / MAE peak apex diamonds
        if (state.showMfeMae) {
          const dR = 3.2 * Math.min(hRatio, vRatio);
          if (p.xMfe !== null && p.yMfe !== null && p.liveMfePips >= 0.5) {
            ctx.fillStyle = '#34d399';
            ctx.beginPath();
            ctx.moveTo(p.xMfe, p.yMfe - dR);
            ctx.lineTo(p.xMfe + dR, p.yMfe);
            ctx.lineTo(p.xMfe, p.yMfe + dR);
            ctx.lineTo(p.xMfe - dR, p.yMfe);
            ctx.closePath();
            ctx.fill();
          }
          if (p.xMae !== null && p.yMae !== null && p.liveMaePips >= 0.5) {
            ctx.fillStyle = '#fb7185';
            ctx.beginPath();
            ctx.moveTo(p.xMae, p.yMae - dR);
            ctx.lineTo(p.xMae + dR, p.yMae);
            ctx.lineTo(p.xMae, p.yMae + dR);
            ctx.lineTo(p.xMae - dR, p.yMae);
            ctx.closePath();
            ctx.fill();
          }
        }

        // 5. Compact trade outcome + MFE/MAE pill (with safe-zone clamping & collision avoidance)
        if (state.showLabels) {
          const sign = p.liveRealizedPips >= 0 ? '+' : '';
          const tag = isOpen ? 'LIVE ' : '';
          const text = state.showMfeMae
            ? `${tag}${tr.side[0]} ${sign}${p.liveRealizedPips.toFixed(1)}p · MFE ${p.liveMfePips.toFixed(0)} · MAE ${p.liveMaePips.toFixed(0)}`
            : `${tag}${tr.side} ${sign}${p.liveRealizedPips.toFixed(1)}p`;

          const fontPx = Math.round(9.5 * vRatio);
          ctx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          const textW = ctx.measureText(text).width;
          const padX = Math.round(5 * hRatio);
          const pillW = textW + padX * 2;
          const pillH = Math.round(15 * vRatio);

          let pillX = Math.round(p.x2 - pillW / 2);
          pillX = Math.max(Math.round(8 * hRatio), Math.min(paneW - pillW - Math.round(8 * hRatio), pillX));

          let pillY = Math.round((isBuy ? Math.min(p.yEntry, p.yExit) - pillH - 7 * vRatio : Math.max(p.yEntry, p.yExit) + 7 * vRatio));
          pillY = Math.max(topSafeY, Math.min(bottomSafeY - pillH, pillY));

          // De-overlap against previously drawn trade pills
          for (let attempt = 0; attempt < 5; attempt++) {
            const collides = placedPills.some(
              (b) =>
                pillX < b.x + b.w + 4 * hRatio &&
                pillX + pillW + 4 * hRatio > b.x &&
                pillY < b.y + b.h + 2 * vRatio &&
                pillY + pillH + 2 * vRatio > b.y
            );
            if (!collides) break;
            pillY = Math.max(topSafeY, pillY - (pillH + Math.round(3 * vRatio)));
          }
          placedPills.push({ x: pillX, y: pillY, w: pillW, h: pillH });

          const radius = Math.round(4 * vRatio);
          ctx.fillStyle = state.isDark ? 'rgba(6, 10, 20, 0.88)' : 'rgba(255, 255, 255, 0.93)';
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = Math.max(1, 1.1 * vRatio);
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(pillX, pillY, pillW, pillH, radius);
          } else {
            ctx.rect(pillX, pillY, pillW, pillH);
          }
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = state.isDark ? '#f8fafc' : '#0f172a';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, pillX + padX, pillY + pillH / 2 + 0.5 * vRatio);
        }
      }

      ctx.restore();
    });
  }
}

class ExecutionReplayBgView implements IPrimitivePaneView {
  constructor(private readonly _renderer: ExecutionReplayBgRenderer) {}
  zOrder(): 'bottom' {
    return 'bottom';
  }
  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
}

class ExecutionReplayFgView implements IPrimitivePaneView {
  constructor(private readonly _renderer: ExecutionReplayFgRenderer) {}
  zOrder(): 'normal' {
    return 'normal';
  }
  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
}

export class ForexExecutionReplayPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _state: ForexExecutionReplayPrimitiveState = { ...DEFAULT_STATE };
  private readonly _bgView: ExecutionReplayBgView;
  private readonly _fgView: ExecutionReplayFgView;

  constructor() {
    this._bgView = new ExecutionReplayBgView(
      new ExecutionReplayBgRenderer(
        () => this._chart,
        () => this._series,
        () => this._state
      )
    );
    this._fgView = new ExecutionReplayFgView(
      new ExecutionReplayFgRenderer(
        () => this._chart,
        () => this._series,
        () => this._state
      )
    );
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
    this._requestUpdate?.();
  }

  detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
  }

  get state(): ForexExecutionReplayPrimitiveState {
    return this._state;
  }

  setState(next: Partial<ForexExecutionReplayPrimitiveState>): void {
    this._state = { ...this._state, ...next };
    this._requestUpdate?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._bgView, this._fgView];
  }
}
