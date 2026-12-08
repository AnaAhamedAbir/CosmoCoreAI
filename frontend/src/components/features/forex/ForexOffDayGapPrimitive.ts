import {
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { ForexCandleItem } from '@/services/forexService';

export interface OffDayGapZone {
  closeTime: number;
  reopenTime: number;
  closePrice: number;
  reopenPrice: number;
  gapHours: number;
  kind: 'weekend' | 'holiday';
  shortDate: string;
  label: string;
  pipGapLabel: string;
}

const TF_SEC_MAP: Record<string, number> = {
  '1s': 1,
  '5s': 5,
  '15s': 15,
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '10m': 600,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
  '1M': 2592000,
};

export function getTimeframeSeconds(tf: string): number {
  return TF_SEC_MAP[tf] || 900;
}

export function isFxMarketClosedUtc(symbol: string, unixSec: number): boolean {
  const clean = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.startsWith('BTC') || clean.startsWith('ETH')) return false;
  const dt = new Date(unixSec * 1000);
  const wd = dt.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const hr = dt.getUTCHours();
  if (wd === 6) return true;
  if (wd === 5 && hr >= 22) return true;
  if (wd === 0 && hr < 22) return true;
  return false;
}

function getPipDivisor(symbol: string): number {
  const s = symbol.toUpperCase();
  if (s.includes('JPY')) return 0.01;
  if (s.includes('XAU') || s.includes('XAG')) return 0.1;
  if (s.includes('BTC') || s.includes('ETH')) return 1.0;
  return 0.0001;
}

export function detectMarketOffGaps(
  candles: ForexCandleItem[],
  timeframe: string,
  symbol: string
): OffDayGapZone[] {
  const clean = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.startsWith('BTC') || clean.startsWith('ETH')) return [];
  if (timeframe === '1w' || timeframe === '1M' || candles.length < 2) return [];

  const tfSec = getTimeframeSeconds(timeframe);
  const thresholdSec = timeframe === '1d' ? 2 * 86400 : Math.max(tfSec * 4, 4 * 3600);
  const pipDiv = getPipDivisor(symbol);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const gaps: OffDayGapZone[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const diffSec = cur.time - prev.time;
    if (diffSec < thresholdSec) continue;

    const hours = Math.round(diffSec / 3600);
    const closeDt = new Date(prev.time * 1000);
    const openDt = new Date(cur.time * 1000);
    const closeDay = dayNames[closeDt.getUTCDay()];
    const openDay = dayNames[openDt.getUTCDay()];
    const dateStr = closeDt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

    const pipGap = (cur.open - prev.close) / pipDiv;
    const pipGapLabel =
      Math.abs(pipGap) >= 1.0 ? `${pipGap >= 0 ? '+' : ''}${pipGap.toFixed(1)}p` : '';

    // Show exact off-day date(s) so traders immediately distinguish Weekends vs Market Holidays (e.g. Thanksgiving)
    const offStartDt = new Date((prev.time + 86400) * 1000);
    const offStartStr = offStartDt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const isWeekend = closeDay === 'Fri' && (openDay === 'Sun' || openDay === 'Mon');
    const kind: 'weekend' | 'holiday' = isWeekend ? 'weekend' : 'holiday';
    const shortDate = isWeekend ? offStartStr : dateStr;
    const label = isWeekend
      ? `WKD OFF · ${offStartStr} (${hours}h)`
      : `HOLIDAY · ${dateStr} (${hours}h)`;

    gaps.push({
      closeTime: prev.time,
      reopenTime: cur.time,
      closePrice: prev.close,
      reopenPrice: cur.open,
      gapHours: hours,
      kind,
      shortDate,
      label,
      pipGapLabel,
    });
  }
  return gaps;
}

class OffDayGapPaneRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexOffDayGapPrimitive;

  constructor(primitive: ForexOffDayGapPrimitive) {
    this._primitive = primitive;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const p = this._primitive;
      if (!p.visible || !p.gaps.length || !p.attachedParam) return;

      const timeScale = p.attachedParam.chart.timeScale();
      const hRatio = scope.horizontalPixelRatio;
      const vRatio = scope.verticalPixelRatio;
      const height = scope.bitmapSize.height;
      const width = scope.bitmapSize.width;
      if (height <= 0 || width <= 0) return;

      const ctx = scope.context;
      ctx.save();

      interface RenderGapItem {
        xMid: number;
        bandW: number;
        kind: 'weekend' | 'holiday' | 'combined';
        totalHours: number;
        shortDate: string;
        label: string;
        pipGapLabel: string;
      }

      // 1. Project visible gaps to pixel coordinates with zoom-proportional band width
      const projected: RenderGapItem[] = [];
      for (const gap of p.gaps) {
        const x1Media = timeScale.timeToCoordinate(gap.closeTime as Time);
        const x2Media = timeScale.timeToCoordinate(gap.reopenTime as Time);
        if (x1Media === null && x2Media === null) continue;

        const xMidMedia =
          x1Media !== null && x2Media !== null
            ? (x1Media + x2Media) / 2
            : (x2Media ?? x1Media)!;
        const xMid = Math.round(xMidMedia * hRatio);
        if (xMid < -80 * hRatio || xMid > width + 80 * hRatio) continue;

        const barSpanPx =
          x1Media !== null && x2Media !== null ? Math.abs(x2Media - x1Media) * hRatio : 8 * hRatio;
        const bandW = Math.max(3 * hRatio, Math.min(10 * hRatio, barSpanPx * 0.85));

        projected.push({
          xMid,
          bandW,
          kind: gap.kind,
          totalHours: gap.gapHours,
          shortDate: gap.shortDate,
          label: gap.label,
          pipGapLabel: gap.pipGapLabel,
        });
      }

      // 2. Coalesce adjacent closures (e.g. Thu Holiday + Fri Weekend separated by only 1-2 bars when zoomed out)
      //    so two vertical bands never double-stack into a thick blurred line; zooming in cleanly separates them again.
      const minSeparationPx = 14 * hRatio;
      const renderItems: RenderGapItem[] = [];
      for (const item of projected) {
        const prev = renderItems.length ? renderItems[renderItems.length - 1] : null;
        if (prev && Math.abs(item.xMid - prev.xMid) < minSeparationPx) {
          const leftEdge = Math.min(prev.xMid - prev.bandW / 2, item.xMid - item.bandW / 2);
          const rightEdge = Math.max(prev.xMid + prev.bandW / 2, item.xMid + item.bandW / 2);
          const mergedHours = prev.totalHours + item.totalHours;
          const mergedKind: 'weekend' | 'holiday' | 'combined' =
            prev.kind === item.kind ? prev.kind : 'combined';
          const mergedPrefix = mergedKind === 'combined' ? 'HOL+WKD' : mergedKind === 'holiday' ? 'HOLIDAY' : 'WKD OFF';
          prev.xMid = Math.round((leftEdge + rightEdge) / 2);
          prev.bandW = Math.min(14 * hRatio, Math.max(prev.bandW, rightEdge - leftEdge));
          prev.kind = mergedKind;
          prev.totalHours = mergedHours;
          prev.label = `${mergedPrefix} · ${prev.shortDate} (${mergedHours}h)`;
          prev.pipGapLabel = item.pipGapLabel || prev.pipGapLabel;
        } else {
          renderItems.push({ ...item });
        }
      }

      // 3. Draw crisp non-overlapping vertical bands, divider lines, and bottom pill badges
      let lastPillRight = -Infinity;
      for (const item of renderItems) {
        const isHolidayOnly = item.kind === 'holiday';
        const bandLeft = Math.round(item.xMid - item.bandW / 2);

        // Soft vertical off-day band (amber for Weekend / combined, sky-cyan for pure Holiday)
        ctx.fillStyle = isHolidayOnly ? 'rgba(56, 189, 248, 0.085)' : 'rgba(245, 158, 11, 0.09)';
        ctx.fillRect(bandLeft, 0, Math.max(3, Math.round(item.bandW)), height);

        // Crisp single dashed market-break divider line
        ctx.strokeStyle = isHolidayOnly ? 'rgba(56, 189, 248, 0.62)' : 'rgba(212, 175, 55, 0.58)';
        ctx.lineWidth = Math.max(1, Math.round(1.15 * hRatio));
        ctx.setLineDash([4 * vRatio, 4 * vRatio]);
        ctx.beginPath();
        ctx.moveTo(item.xMid, 0);
        ctx.lineTo(item.xMid, height);
        ctx.stroke();
        ctx.setLineDash([]);

        // Bottom pill badge right above the time axis showing off-day date, duration & price gap
        const text = item.pipGapLabel ? `${item.label} · ${item.pipGapLabel}` : item.label;
        const fontPx = Math.round(9.5 * vRatio);
        ctx.font = `700 ${fontPx}px ui-monospace, monospace`;
        const textW = ctx.measureText(text).width;
        const padX = Math.round(6 * hRatio);
        const pillW = textW + padX * 2;
        const pillH = Math.round(17 * vRatio);
        const pillX = Math.max(4 * hRatio, Math.min(width - pillW - 4 * hRatio, item.xMid - pillW / 2));
        const pillY = Math.max(42 * vRatio, height - pillH - Math.round(8 * vRatio));

        if (pillX >= lastPillRight + 6 * hRatio) {
          ctx.fillStyle = 'rgba(10, 16, 29, 0.92)';
          ctx.strokeStyle = isHolidayOnly ? 'rgba(56, 189, 248, 0.6)' : 'rgba(212, 175, 55, 0.6)';
          ctx.lineWidth = Math.max(1, hRatio);
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(pillX, pillY, pillW, pillH, 4 * hRatio);
          } else {
            ctx.rect(pillX, pillY, pillW, pillH);
          }
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isHolidayOnly ? '#7dd3fc' : '#fbbf24';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, pillX + padX, pillY + pillH / 2);
          lastPillRight = pillX + pillW;
        }
      }

      ctx.restore();
    });
  }
}

class OffDayGapPaneView implements IPrimitivePaneView {
  private _renderer: OffDayGapPaneRenderer;
  constructor(primitive: ForexOffDayGapPrimitive) {
    this._renderer = new OffDayGapPaneRenderer(primitive);
  }
  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
  zOrder(): 'bottom' {
    return 'bottom';
  }
}

export class ForexOffDayGapPrimitive implements ISeriesPrimitive<Time> {
  public gaps: OffDayGapZone[] = [];
  public visible = true;
  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  private _view: OffDayGapPaneView;

  constructor() {
    this._view = new OffDayGapPaneView(this);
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

  update(gaps: OffDayGapZone[], visible: boolean): void {
    this.gaps = gaps;
    this.visible = visible;
    this.attachedParam?.requestUpdate();
  }
}
