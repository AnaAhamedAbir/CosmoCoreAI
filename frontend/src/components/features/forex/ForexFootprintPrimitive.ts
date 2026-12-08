import {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import {
  ForexCandleItem,
  ForexFootprintBar,
  ForexFootprintLevel,
  ForexFootprintSummary,
  ForexNakedPoc,
  ForexSessionProfileLevel,
  ForexStackedZone,
} from '@/services/forexService';

export type ForexFootprintDisplayMode = 'bid_ask' | 'delta' | 'profile';

export interface ForexFootprintPrimitiveState {
  enabled: boolean;
  isDark: boolean;
  displayMode: ForexFootprintDisplayMode;
  showSessionProfile: boolean;
  showStackedZones: boolean;
  showNakedPocs: boolean;
  showDivergence: boolean;
  showAbsorption: boolean;
  showDeltaStrip: boolean;
  rowSize: number;
  decimals: number;
  bars: ForexFootprintBar[];
  stackedZones: ForexStackedZone[];
  nakedPocs: ForexNakedPoc[];
  sessionProfile: ForexSessionProfileLevel[];
  summary: ForexFootprintSummary | null;
}

interface CoalescedDisplayLevel {
  price: number;
  bid: number;
  ask: number;
  total: number;
  delta: number;
  imbalance: 'buy' | 'sell' | null;
  is_poc: boolean;
}

interface VisualRowCacheEntry {
  groupSize: number;
  rowSize: number;
  totalTicks: number;
  levelCount: number;
  rows: CoalescedDisplayLevel[];
  maxTotal: number;
}

function formatCompactCount(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000) return `${(n / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function quantizeClientPrice(price: number, rowSize: number, decimals: number): number {
  if (rowSize <= 0) return Number(price.toFixed(decimals));
  const q = Math.round(price / rowSize) * rowSize;
  return Number(q.toFixed(Math.max(decimals, 5)));
}

/**
 * Binary search first bar with bar.time >= targetTime (bars must be sorted ascending).
 */
function lowerBoundBarIndex(bars: ForexFootprintBar[], targetTime: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Dynamically coalesce consecutive fine price levels into readable visual rows when zoomed out
 * vertically, eliminating overlapping text, abrupt LOD pop-in/out flicker, and canvas fillText storms.
 */
function buildVisualLevels(
  bar: ForexFootprintBar,
  rowSize: number,
  groupSize: number,
  cache: WeakMap<ForexFootprintBar, VisualRowCacheEntry>
): { rows: CoalescedDisplayLevel[]; maxTotal: number } {
  const levels = bar.levels;
  const cached = cache.get(bar);
  if (
    cached &&
    cached.groupSize === groupSize &&
    cached.rowSize === rowSize &&
    cached.totalTicks === bar.total_ticks &&
    cached.levelCount === levels.length
  ) {
    return { rows: cached.rows, maxTotal: cached.maxTotal };
  }

  if (groupSize <= 1 || levels.length <= 1 || rowSize <= 0) {
    let maxT = 1;
    const nonEmpty: CoalescedDisplayLevel[] = [];
    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      if (lv.total <= 0) continue;
      if (lv.total > maxT) maxT = lv.total;
      nonEmpty.push(lv);
    }
    cache.set(bar, {
      groupSize,
      rowSize,
      totalTicks: bar.total_ticks,
      levelCount: levels.length,
      rows: nonEmpty,
      maxTotal: maxT,
    });
    return { rows: nonEmpty, maxTotal: maxT };
  }

  // Uniform global price grid so adjacent rows are ALWAYS spaced by exact effStep (zero boundary overlap)
  // and neighboring candles align cleanly across the same horizontal price ladder (ATAS / Quantower standard)
  const effStep = rowSize * groupSize;
  const rows: CoalescedDisplayLevel[] = [];
  let maxT = 1;

  let curBucketKey = Number.NaN;
  let acc: CoalescedDisplayLevel | null = null;
  let buyImbWeight = 0;
  let sellImbWeight = 0;

  const flushAcc = () => {
    if (!acc || acc.total <= 0) {
      acc = null;
      buyImbWeight = 0;
      sellImbWeight = 0;
      return;
    }
    if (buyImbWeight > 0 && buyImbWeight >= sellImbWeight) {
      acc.imbalance = 'buy';
    } else if (sellImbWeight > 0) {
      acc.imbalance = 'sell';
    }
    if (acc.total > maxT) maxT = acc.total;
    rows.push(acc);
    acc = null;
    buyImbWeight = 0;
    sellImbWeight = 0;
  };

  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    if (lv.total <= 0) continue;
    const bKey = Math.floor((lv.price + rowSize * 0.001) / effStep);
    if (bKey !== curBucketKey) {
      flushAcc();
      curBucketKey = bKey;
      const centerPx = (bKey + 0.5) * effStep;
      acc = {
        price: centerPx,
        bid: lv.bid,
        ask: lv.ask,
        total: lv.total,
        delta: lv.delta,
        imbalance: null,
        is_poc: lv.is_poc,
      };
    } else if (acc) {
      acc.bid += lv.bid;
      acc.ask += lv.ask;
      acc.total += lv.total;
      acc.delta += lv.delta;
      if (lv.is_poc) acc.is_poc = true;
    }
    if (lv.imbalance === 'buy') buyImbWeight += lv.ask;
    else if (lv.imbalance === 'sell') sellImbWeight += lv.bid;
  }
  flushAcc();

  cache.set(bar, {
    groupSize,
    rowSize,
    totalTicks: bar.total_ticks,
    levelCount: levels.length,
    rows,
    maxTotal: maxT,
  });
  return { rows, maxTotal: maxT };
}

class FootprintPaneRenderer implements IPrimitivePaneRenderer {
  private _primitive: ForexFootprintPrimitive;

  constructor(primitive: ForexFootprintPrimitive) {
    this._primitive = primitive;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const p = this._primitive;
      if (!p.state.enabled || !p.attachedParam) return;
      const { bars, stackedZones, nakedPocs, sessionProfile, summary, rowSize, displayMode, isDark } = p.state;
      if (!bars.length) return;

      const chart = p.attachedParam.chart;
      const series = p.attachedParam.series;
      const timeScale = chart.timeScale();

      const hRatio = scope.horizontalPixelRatio;
      const vRatio = scope.verticalPixelRatio;
      const width = scope.bitmapSize.width;
      const height = scope.bitmapSize.height;
      if (width <= 0 || height <= 0) return;

      const ctx = scope.context;
      ctx.save();

      // 1. O(log N) visible bar slice using TimeScale visible range + O(1) barSpacing
      const marginMedia = 80;
      const maxXMedia = width / hRatio + marginMedia;
      let startIdx = 0;
      let endIdx = bars.length - 1;

      const visTimeRange = timeScale.getVisibleRange();
      if (visTimeRange) {
        const fromT = Number(visTimeRange.from);
        const toT = Number(visTimeRange.to);
        if (Number.isFinite(fromT) && Number.isFinite(toT)) {
          startIdx = Math.max(0, lowerBoundBarIndex(bars, fromT) - 2);
          endIdx = Math.min(bars.length - 1, lowerBoundBarIndex(bars, toT) + 2);
        }
      }

      const visibleEntries: { bar: ForexFootprintBar; xMedia: number; xPx: number }[] = [];
      let spacingSample = 0;
      let prevXMedia: number | null = null;

      for (let i = startIdx; i <= endIdx; i++) {
        const bar = bars[i];
        const xMedia = timeScale.timeToCoordinate(bar.time as Time);
        if (xMedia === null) continue;
        if (prevXMedia !== null && spacingSample === 0) {
          const dx = Math.abs(xMedia - prevXMedia);
          if (dx > 0.5 && dx < 350) spacingSample = dx;
        }
        prevXMedia = xMedia;
        if (xMedia < -marginMedia || xMedia > maxXMedia) continue;
        visibleEntries.push({ bar, xMedia, xPx: Math.round(xMedia * hRatio) });
      }

      const tsBarSpacing = Number(timeScale.options().barSpacing);
      const barSpacingMedia =
        Number.isFinite(tsBarSpacing) && tsBarSpacing > 0
          ? tsBarSpacing
          : spacingSample > 0
            ? spacingSample
            : 10;
      const barSpacingPx = barSpacingMedia * hRatio;

      // Measure raw row height in CSS/media px from latest visible bar
      const refBar = visibleEntries.length > 0 ? visibleEntries[visibleEntries.length - 1].bar : bars[bars.length - 1];
      const refPx = refBar.poc || refBar.close;
      const safeRow = rowSize > 0 ? rowSize : 0.0001;
      const yA = series.priceToCoordinate(refPx);
      const yB = series.priceToCoordinate(refPx + safeRow);
      const rawRowHeightMedia = yA !== null && yB !== null ? Math.max(0.5, Math.abs(yA - yB)) : 8;
      const rawRowHeightPx = rawRowHeightMedia * vRatio;

      const showFooter = p.state.showDeltaStrip && barSpacingMedia >= 22;
      const footerHeightPx = showFooter ? Math.round(34 * vRatio) : 0;
      const plotBottomPx = height - footerHeightPx;

      // 2. Stacked Imbalance Horizontal Liquidity Rays
      if (p.state.showStackedZones && stackedZones.length > 0) {
        const fontSz = Math.max(8, Math.round(9 * vRatio));
        ctx.font = `700 ${fontSz}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const dashArr = [Math.round(4 * hRatio), Math.round(4 * hRatio)];
        const minLabelH = Math.round(11 * vRatio);
        const labelPadX = Math.round(6 * hRatio);

        for (let i = 0; i < stackedZones.length; i++) {
          const zone = stackedZones[i];
          const yTopMedia = series.priceToCoordinate(zone.high_price + safeRow * 0.5);
          const yBotMedia = series.priceToCoordinate(zone.low_price - safeRow * 0.5);
          if (yTopMedia === null || yBotMedia === null) continue;

          const xStartMedia = timeScale.timeToCoordinate(zone.bar_time as Time);
          const xStartPx = xStartMedia !== null ? Math.max(0, Math.round(xStartMedia * hRatio)) : 0;
          if (xStartPx >= width) continue;

          const yTop = Math.round(Math.min(yTopMedia, yBotMedia) * vRatio);
          const yBot = Math.round(Math.max(yTopMedia, yBotMedia) * vRatio);
          if (yBot < 0 || yTop > plotBottomPx) continue;

          const rectH = Math.max(Math.round(3 * vRatio), yBot - yTop);
          const isBuy = zone.side === 'buy';

          ctx.fillStyle = isBuy ? 'rgba(16, 185, 129, 0.10)' : 'rgba(244, 63, 94, 0.10)';
          ctx.fillRect(xStartPx, yTop, width - xStartPx, rectH);

          ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.40)' : 'rgba(244, 63, 94, 0.40)';
          ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
          ctx.setLineDash(dashArr);
          ctx.beginPath();
          ctx.moveTo(xStartPx, yTop);
          ctx.lineTo(width, yTop);
          ctx.moveTo(xStartPx, yTop + rectH);
          ctx.lineTo(width, yTop + rectH);
          ctx.stroke();
          ctx.setLineDash([]);

          if (rectH >= minLabelH) {
            ctx.fillStyle = isBuy ? 'rgba(52, 211, 153, 0.85)' : 'rgba(251, 113, 133, 0.85)';
            ctx.fillText(isBuy ? `BUY STACK ×${zone.count}` : `SELL STACK ×${zone.count}`, xStartPx + labelPadX, yTop + rectH / 2);
          }
        }
      }

      // 2b. Naked POC (nPOC) Unmitigated Gold Rays
      if (p.state.showNakedPocs && nakedPocs.length > 0) {
        const fs = Math.max(8, Math.round(8.5 * vRatio));
        ctx.font = `800 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';

        const tagText = 'nPOC';
        const pillW = Math.round(ctx.measureText(tagText).width + 8 * hRatio);
        const pillH = Math.round(13 * vRatio);
        const halfPillH = Math.floor(pillH / 2);
        const rayColor = isDark ? 'rgba(212, 175, 55, 0.78)' : 'rgba(180, 83, 9, 0.72)';
        const dotColor = isDark ? '#D4AF37' : '#b45309';
        const pillBg = isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 251, 235, 0.94)';
        const pillFg = isDark ? '#fde68a' : '#92400e';
        const dashArr = [Math.round(5 * hRatio), Math.round(3 * hRatio)];
        const dotR = Math.max(2, 2.3 * hRatio);

        for (let i = 0; i < nakedPocs.length; i++) {
          const npoc = nakedPocs[i];
          const yMedia = series.priceToCoordinate(npoc.price);
          if (yMedia === null) continue;
          const yPx = Math.round(yMedia * vRatio);
          if (yPx < 6 || yPx > plotBottomPx - 6) continue;

          const xStartMedia = timeScale.timeToCoordinate(npoc.bar_time as Time);
          const xStartPx = xStartMedia !== null ? Math.max(0, Math.round(xStartMedia * hRatio)) : 0;
          if (xStartPx >= width - Math.round(12 * hRatio)) continue;

          ctx.strokeStyle = rayColor;
          ctx.lineWidth = Math.max(1, Math.round(1.1 * vRatio));
          ctx.setLineDash(dashArr);
          ctx.beginPath();
          ctx.moveTo(xStartPx, yPx);
          ctx.lineTo(width, yPx);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = dotColor;
          ctx.beginPath();
          ctx.arc(xStartPx, yPx, dotR, 0, Math.PI * 2);
          ctx.fill();

          const labelX = p.state.showSessionProfile
            ? Math.max(xStartPx + Math.round(28 * hRatio), width - Math.round(80 * hRatio))
            : width - Math.round(6 * hRatio);

          ctx.fillStyle = pillBg;
          ctx.fillRect(labelX - pillW, yPx - halfPillH, pillW, pillH);
          ctx.strokeStyle = rayColor;
          ctx.lineWidth = Math.max(1, Math.round(0.9 * vRatio));
          ctx.strokeRect(labelX - pillW + 0.5, yPx - halfPillH + 0.5, pillW - 1, pillH - 1);
          ctx.fillStyle = pillFg;
          ctx.fillText(tagText, labelX - pillW / 2, yPx);
        }
      }

      // 3. Session Tick Volume Profile Histogram (Right Edge)
      if (p.state.showSessionProfile && sessionProfile.length > 0) {
        const maxTotal = p.maxSessionTotal;
        const maxHistWidthPx = Math.min(Math.round(70 * hRatio), Math.round(width * 0.16));
        const rightEdgePx = width - Math.round(2 * hRatio);
        const histBarH = Math.max(Math.round(2 * vRatio), Math.min(Math.round(rawRowHeightPx * 0.85), Math.round(10 * vRatio)));
        const halfHistH = Math.floor(histBarH / 2);

        for (let i = 0; i < sessionProfile.length; i++) {
          const lv = sessionProfile[i];
          const yMedia = series.priceToCoordinate(lv.price);
          if (yMedia === null) continue;
          const yPx = Math.round(yMedia * vRatio);
          if (yPx < 0 || yPx > plotBottomPx) continue;

          const totalW = Math.max(Math.round(2 * hRatio), Math.round((lv.total / maxTotal) * maxHistWidthPx));
          const askW = lv.total > 0 ? Math.round(totalW * (lv.ask / lv.total)) : 0;
          const bidW = totalW - askW;
          const isPoc = Boolean(summary && Math.abs(lv.price - summary.session_poc) <= safeRow * 0.6);

          ctx.fillStyle = isPoc ? 'rgba(212, 175, 55, 0.55)' : 'rgba(244, 63, 94, 0.24)';
          ctx.fillRect(rightEdgePx - totalW, yPx - halfHistH, bidW, histBarH);

          ctx.fillStyle = isPoc ? 'rgba(212, 175, 55, 0.82)' : 'rgba(16, 185, 129, 0.28)';
          ctx.fillRect(rightEdgePx - askW, yPx - halfHistH, askW, histBarH);
        }

        if (summary && summary.session_poc > 0) {
          const fs = Math.max(8, Math.round(8.5 * vRatio));
          ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';

          const drawRefLine = (price: number, color: string, label: string, dashed: boolean) => {
            const yM = series.priceToCoordinate(price);
            if (yM === null) return;
            const y = Math.round(yM * vRatio);
            if (y < 4 || y > plotBottomPx - 4) return;
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
            if (dashed) ctx.setLineDash([Math.round(3 * hRatio), Math.round(3 * hRatio)]);
            ctx.beginPath();
            ctx.moveTo(rightEdgePx - maxHistWidthPx - Math.round(12 * hRatio), y);
            ctx.lineTo(rightEdgePx, y);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = color;
            ctx.fillText(label, rightEdgePx - Math.round(4 * hRatio), y - Math.round(2 * vRatio));
          };

          drawRefLine(summary.session_poc, 'rgba(212, 175, 55, 0.9)', 'S-POC', false);
          if (summary.session_vah > summary.session_poc) {
            drawRefLine(summary.session_vah, 'rgba(56, 189, 248, 0.65)', 'VAH', true);
          }
          if (summary.session_val > 0 && summary.session_val < summary.session_poc) {
            drawRefLine(summary.session_val, 'rgba(56, 189, 248, 0.65)', 'VAL', true);
          }
        }
      }

      // 4. Per-Bar Footprint Rendering with Smooth Auto-Coalescing (Zero Hard Cliff, Zero Overlap)
      const isFullClusterLod = barSpacingMedia >= 36;
      const isMidClusterLod = !isFullClusterLod && barSpacingMedia >= 10;

      // Dynamically group fine rows when zoomed vertically so rows ALWAYS stay crisp, tall & legible
      const minReadableRowMedia = 11.0;
      const visualGroup =
        rawRowHeightMedia >= minReadableRowMedia
          ? 1
          : Math.max(1, Math.min(24, Math.ceil(minReadableRowMedia / Math.max(0.4, rawRowHeightMedia))));
      const effRowHeightPx = rawRowHeightPx * visualGroup;

      const boxWFull = Math.max(Math.round(30 * hRatio), Math.round(barSpacingPx * 0.88));
      const spineWFull = Math.max(Math.round(3 * hRatio), Math.round(boxWFull * 0.085));
      const clusterWFull = boxWFull - spineWFull - Math.max(1, Math.round(1 * hRatio));
      const cellFontSize = Math.max(
        Math.round(7 * vRatio),
        Math.min(
          Math.round(effRowHeightPx * 0.62),
          Math.round(clusterWFull * 0.21),
          Math.round(11 * vRatio)
        )
      );

      // Pre-selected theme colors (hoisted out of hot inner loop)
      const cellBaseFill = isDark ? 'rgba(7, 11, 20, 0.88)' : 'rgba(248, 250, 252, 0.93)';
      const dividerColor = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.14)';
      const pocStroke = isDark ? '#D4AF37' : '#b45309';
      const pocText = isDark ? '#fde68a' : '#92400e';
      const neutralText = isDark ? '#e2e8f0' : '#0f172a';
      const buyImbText = isDark ? '#34d399' : '#047857';
      const sellImbText = isDark ? '#fb7185' : '#be123c';
      const bullDeltaText = isDark ? '#a7f3d0' : '#065f46';
      const bearDeltaText = isDark ? '#fecdd3' : '#9f1239';
      const neutralCellTint = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.22)';

      const pad3H = Math.round(3 * hRatio);
      const oneH = Math.max(1, Math.round(1 * hRatio));
      const oneV = Math.max(1, Math.round(1 * vRatio));

      for (let eIdx = 0; eIdx < visibleEntries.length; eIdx++) {
        const { bar, xPx } = visibleEntries[eIdx];
        if (!bar.levels.length) continue;

        const yHighM = series.priceToCoordinate(bar.high);
        const yLowM = series.priceToCoordinate(bar.low);
        const yOpenM = series.priceToCoordinate(bar.open);
        const yCloseM = series.priceToCoordinate(bar.close);
        if (yHighM === null || yLowM === null) continue;

        const yHigh = Math.round(yHighM * vRatio);
        const yLow = Math.round(yLowM * vRatio);
        const isBull = bar.close >= bar.open;

        if (isFullClusterLod) {
          // Quantower / ATAS Full Bid × Ask Cluster Mode with Auto-Coalesced Rows
          const boxW = boxWFull;
          const spineW = spineWFull;
          const leftPx = Math.round(xPx - boxW / 2);
          const clusterLeft = leftPx + spineW + oneH;
          const clusterW = clusterWFull;
          const cellH = Math.max(
            Math.round(9 * vRatio),
            Math.min(Math.round(effRowHeightPx * 0.90), Math.round(22 * vRatio))
          );
          const halfCellH = Math.floor(cellH / 2);

          // Crisp candle wick + direction body spine aligned on the left of the cluster
          const spineCenter = leftPx + Math.floor(spineW / 2);
          ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.65)' : 'rgba(239, 68, 68, 0.65)';
          ctx.fillRect(spineCenter, yHigh, oneH, Math.max(oneV, yLow - yHigh));
          if (yOpenM !== null && yCloseM !== null) {
            const bTop = Math.round(Math.min(yOpenM, yCloseM) * vRatio);
            const bBot = Math.round(Math.max(yOpenM, yCloseM) * vRatio);
            ctx.fillStyle = isBull ? '#10b981' : '#ef4444';
            ctx.fillRect(leftPx, bTop, spineW, Math.max(Math.round(2 * vRatio), bBot - bTop));
          }

          const { rows, maxTotal: maxBarLevel } = buildVisualLevels(
            bar,
            safeRow,
            visualGroup,
            p.visualRowCache
          );

          ctx.font = `700 ${cellFontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
          ctx.textBaseline = 'middle';

          const midX = Math.round(clusterLeft + clusterW / 2);

          for (let li = 0; li < rows.length; li++) {
            const lv = rows[li];
            const yM = series.priceToCoordinate(lv.price);
            if (yM === null) continue;
            const yCenter = Math.round(yM * vRatio);
            const yTop = yCenter - halfCellH;
            if (yTop + cellH < 0 || yTop > plotBottomPx) continue;

            const intensity = lv.total / maxBarLevel;
            ctx.fillStyle = cellBaseFill;
            ctx.fillRect(clusterLeft, yTop, clusterW, cellH);

            if (displayMode === 'profile') {
              const barW = Math.max(Math.round(2 * hRatio), Math.round(clusterW * intensity));
              const a = (0.22 + intensity * 0.44).toFixed(2);
              ctx.fillStyle = lv.delta >= 0 ? `rgba(16, 185, 129, ${a})` : `rgba(244, 63, 94, ${a})`;
              ctx.fillRect(clusterLeft, yTop, barW, cellH);
            } else {
              const a = (isDark ? 0.14 + intensity * 0.42 : 0.14 + intensity * 0.34).toFixed(2);
              ctx.fillStyle =
                lv.delta > 0
                  ? `rgba(16, 185, 129, ${a})`
                  : lv.delta < 0
                    ? `rgba(244, 63, 94, ${a})`
                    : neutralCellTint;
              ctx.fillRect(clusterLeft, yTop, clusterW, cellH);
            }

            if (lv.is_poc) {
              ctx.strokeStyle = pocStroke;
              ctx.lineWidth = Math.max(1, Math.round(1.25 * vRatio));
              ctx.strokeRect(clusterLeft + 0.5, yTop + 0.5, clusterW - 1, cellH - 1);
            }

            if (displayMode === 'bid_ask') {
              ctx.fillStyle = dividerColor;
              ctx.fillRect(midX, yTop + oneV, oneH, Math.max(1, cellH - oneV * 2));

              // Bid ticks (left)
              ctx.textAlign = 'right';
              ctx.fillStyle =
                lv.imbalance === 'sell' ? sellImbText : lv.is_poc ? pocText : neutralText;
              ctx.fillText(formatCompactCount(lv.bid), midX - pad3H, yCenter);

              // Ask ticks (right)
              ctx.textAlign = 'left';
              ctx.fillStyle =
                lv.imbalance === 'buy' ? buyImbText : lv.is_poc ? pocText : neutralText;
              ctx.fillText(formatCompactCount(lv.ask), midX + pad3H, yCenter);
            } else if (displayMode === 'delta') {
              ctx.textAlign = 'center';
              const dText = `${lv.delta > 0 ? '+' : ''}${formatCompactCount(lv.delta)}`;
              ctx.fillStyle =
                lv.imbalance === 'buy'
                  ? buyImbText
                  : lv.imbalance === 'sell'
                    ? sellImbText
                    : lv.delta >= 0
                      ? bullDeltaText
                      : bearDeltaText;
              ctx.fillText(dText, midX, yCenter);
            } else {
              ctx.textAlign = 'right';
              ctx.fillStyle = lv.is_poc ? pocText : neutralText;
              ctx.fillText(formatCompactCount(lv.total), clusterLeft + clusterW - pad3H, yCenter);
            }
          }

          // Unfinished Auction top/bottom highlight ticks
          if (bar.unfinished_high) {
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(clusterLeft, yHigh - Math.round(3 * vRatio), clusterW, Math.max(1, Math.round(1.5 * vRatio)));
          }
          if (bar.unfinished_low) {
            ctx.fillStyle = '#fbbf24';
            ctx.fillRect(clusterLeft, yLow + Math.round(2 * vRatio), clusterW, Math.max(1, Math.round(1.5 * vRatio)));
          }
        } else if (isMidClusterLod) {
          // Mid-Zoom LOD: Coalesced Heatmap cells + Gold POC tick + Imbalance markers
          const halfW = Math.max(Math.round(3.5 * hRatio), Math.round(barSpacingPx * 0.36));
          const midGroup = Math.max(1, Math.ceil(3.5 / Math.max(0.4, rawRowHeightMedia)));
          const cellH = Math.max(Math.round(2 * vRatio), Math.round(rawRowHeightPx * midGroup * 0.85));
          const halfCellH = Math.floor(cellH / 2);
          const { rows, maxTotal: maxBarLevel } = buildVisualLevels(
            bar,
            safeRow,
            midGroup,
            p.visualRowCache
          );

          for (let li = 0; li < rows.length; li++) {
            const lv = rows[li];
            const yM = series.priceToCoordinate(lv.price);
            if (yM === null) continue;
            const yCenter = Math.round(yM * vRatio);
            if (yCenter < 0 || yCenter > plotBottomPx) continue;
            const intensity = lv.total / maxBarLevel;

            if (lv.is_poc) {
              ctx.fillStyle = '#D4AF37';
              ctx.fillRect(xPx - halfW, yCenter - Math.round(1.5 * vRatio), halfW * 2, Math.max(Math.round(2.5 * vRatio), Math.round(3 * vRatio)));
            } else if (lv.imbalance) {
              ctx.fillStyle = lv.imbalance === 'buy' ? 'rgba(52, 211, 153, 0.85)' : 'rgba(251, 113, 133, 0.85)';
              ctx.fillRect(xPx - halfW, yCenter - halfCellH, halfW * 2, cellH);
            } else if (intensity > 0.35) {
              ctx.fillStyle = lv.delta >= 0 ? 'rgba(16, 185, 129, 0.24)' : 'rgba(244, 63, 94, 0.24)';
              ctx.fillRect(xPx - halfW, yCenter - halfCellH, halfW * 2, cellH);
            }
          }
        } else {
          // Macro Zoomed-Out LOD: Clean Gold POC dot per candle
          const yPocM = series.priceToCoordinate(bar.poc);
          if (yPocM !== null) {
            const yPoc = Math.round(yPocM * vRatio);
            if (yPoc > 0 && yPoc < plotBottomPx) {
              ctx.fillStyle = '#D4AF37';
              const r = Math.max(1.5, 1.8 * hRatio);
              ctx.fillRect(Math.round(xPx - r), Math.round(yPoc - r), Math.round(r * 2), Math.round(r * 2));
            }
          }
        }

        // Absorption micro-badge
        if (p.state.showAbsorption && bar.absorption) {
          const isBuyAbs = bar.absorption === 'buy';
          const yMark = isBuyAbs ? yLow + Math.round(10 * vRatio) : yHigh - Math.round(10 * vRatio);
          if (yMark > Math.round(8 * vRatio) && yMark < plotBottomPx - Math.round(8 * vRatio)) {
            if (barSpacingMedia >= 26) {
              const badgeW = Math.round(26 * hRatio);
              const badgeH = Math.round(11 * vRatio);
              ctx.fillStyle = isBuyAbs ? 'rgba(16, 185, 129, 0.92)' : 'rgba(244, 63, 94, 0.92)';
              ctx.fillRect(Math.round(xPx - badgeW / 2), Math.round(yMark - badgeH / 2), badgeW, badgeH);
              const fs = Math.max(7, Math.round(8 * vRatio));
              ctx.font = `800 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
              ctx.fillStyle = '#ffffff';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('ABS', xPx, yMark);
            } else {
              ctx.fillStyle = isBuyAbs ? '#10b981' : '#f43f5e';
              ctx.beginPath();
              ctx.arc(xPx, yMark, Math.max(2, 2.5 * hRatio), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Delta Divergence Arrow & Label (▲ DIV / ▼ DIV)
        if (p.state.showDivergence && bar.divergence) {
          const isBullDiv = bar.divergence === 'bullish';
          const extraOffset = bar.absorption ? Math.round(14 * vRatio) : 0;
          const yDiv = isBullDiv
            ? yLow + Math.round(12 * vRatio) + extraOffset
            : yHigh - Math.round(12 * vRatio) - extraOffset;

          if (yDiv > Math.round(10 * vRatio) && yDiv < plotBottomPx - Math.round(10 * vRatio)) {
            const triSize = Math.max(3.5, 4.5 * hRatio);
            ctx.fillStyle = isBullDiv
              ? isDark ? '#34d399' : '#059669'
              : isDark ? '#fb7185' : '#e11d48';

            ctx.beginPath();
            if (isBullDiv) {
              ctx.moveTo(xPx, yDiv - triSize);
              ctx.lineTo(xPx - triSize, yDiv + triSize * 0.8);
              ctx.lineTo(xPx + triSize, yDiv + triSize * 0.8);
            } else {
              ctx.moveTo(xPx, yDiv + triSize);
              ctx.lineTo(xPx - triSize, yDiv - triSize * 0.8);
              ctx.lineTo(xPx + triSize, yDiv - triSize * 0.8);
            }
            ctx.closePath();
            ctx.fill();

            if (barSpacingMedia >= 20) {
              const fs = Math.max(7, Math.round(8 * vRatio));
              ctx.font = `800 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const textY = isBullDiv ? yDiv + Math.round(9 * vRatio) : yDiv - Math.round(9 * vRatio);
              if (textY > 6 && textY < plotBottomPx - 6) {
                ctx.fillText('DIV', xPx, textY);
              }
            }
          }
        }
      }

      // 5. Bottom Quantower/ATAS Bar Statistics Ribbon (Delta / CVD)
      if (showFooter) {
        const yStrip = plotBottomPx;
        ctx.fillStyle = isDark ? 'rgba(7, 11, 20, 0.94)' : 'rgba(241, 245, 249, 0.95)';
        ctx.fillRect(0, yStrip, width, footerHeightPx);
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.14)';
        ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
        ctx.beginPath();
        ctx.moveTo(0, yStrip);
        ctx.lineTo(width, yStrip);
        ctx.stroke();

        const fs = Math.max(8, Math.round(9 * vRatio));
        ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textBaseline = 'middle';

        const row1Y = yStrip + Math.round(10 * vRatio);
        const row2Y = yStrip + Math.round(24 * vRatio);

        const legendW = Math.round(38 * hRatio);
        ctx.fillStyle = isDark ? 'rgba(5, 8, 17, 0.98)' : 'rgba(226, 232, 240, 0.98)';
        ctx.fillRect(0, yStrip + 1, legendW, footerHeightPx - 1);
        ctx.textAlign = 'left';
        ctx.fillStyle = isDark ? '#D4AF37' : '#b45309';
        ctx.fillText('Δ', Math.round(6 * hRatio), row1Y);
        ctx.fillStyle = isDark ? '#38bdf8' : '#0284c7';
        ctx.fillText('CVD', Math.round(6 * hRatio), row2Y);

        ctx.textAlign = 'center';
        const minFootX = legendW + Math.round(12 * hRatio);
        const maxFootX = width - Math.round(8 * hRatio);
        for (let i = 0; i < visibleEntries.length; i++) {
          const { bar, xPx } = visibleEntries[i];
          if (xPx < minFootX || xPx > maxFootX) continue;
          const dStr = `${bar.delta > 0 ? '+' : ''}${formatCompactCount(bar.delta)}`;
          const cvdStr = `${bar.cvd > 0 ? '+' : ''}${formatCompactCount(bar.cvd)}`;

          ctx.fillStyle = bar.delta >= 0 ? buyImbText : sellImbText;
          ctx.fillText(dStr, xPx, row1Y);

          ctx.fillStyle = bar.cvd >= 0 ? (isDark ? '#7dd3fc' : '#0369a1') : (isDark ? '#fca5a5' : '#be123c');
          ctx.fillText(cvdStr, xPx, row2Y);
        }
      }

      ctx.restore();
    });
  }
}

class FootprintPaneView implements IPrimitivePaneView {
  private _renderer: FootprintPaneRenderer;

  constructor(primitive: ForexFootprintPrimitive) {
    this._renderer = new FootprintPaneRenderer(primitive);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
}

export class ForexFootprintPrimitive implements ISeriesPrimitive<Time> {
  public attachedParam: SeriesAttachedParameter<Time> | null = null;
  public maxSessionTotal = 1;
  public barByTime: Map<number, ForexFootprintBar> = new Map();
  public visualRowCache: WeakMap<ForexFootprintBar, VisualRowCacheEntry> = new WeakMap();
  public state: ForexFootprintPrimitiveState = {
    enabled: false,
    isDark: true,
    displayMode: 'bid_ask',
    showSessionProfile: true,
    showStackedZones: true,
    showNakedPocs: true,
    showDivergence: true,
    showAbsorption: true,
    showDeltaStrip: true,
    rowSize: 0.0001,
    decimals: 5,
    bars: [],
    stackedZones: [],
    nakedPocs: [],
    sessionProfile: [],
    summary: null,
  };

  private _paneView: FootprintPaneView;
  private _lastTickMid: number | null = null;
  private _lastTickBid: number | null = null;
  private _lastTickAsk: number | null = null;
  private _lastTickSide: 'buy' | 'sell' = 'buy';

  constructor() {
    this._paneView = new FootprintPaneView(this);
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._paneView];
  }

  updateAllViews(): void {}

  private _rebuildDerivedCaches(): void {
    let maxS = 1;
    const sp = this.state.sessionProfile;
    for (let i = 0; i < sp.length; i++) {
      if (sp[i].total > maxS) maxS = sp[i].total;
    }
    this.maxSessionTotal = maxS;

    const map = new Map<number, ForexFootprintBar>();
    const bars = this.state.bars;
    for (let i = 0; i < bars.length; i++) {
      map.set(bars[i].time, bars[i]);
    }
    this.barByTime = map;
  }

  /**
   * Update visual/display flags without touching loaded footprint bars or live tick state.
   */
  setOptions(
    next: Partial<
      Pick<
        ForexFootprintPrimitiveState,
        | 'enabled'
        | 'isDark'
        | 'displayMode'
        | 'showSessionProfile'
        | 'showStackedZones'
        | 'showNakedPocs'
        | 'showDivergence'
        | 'showAbsorption'
        | 'showDeltaStrip'
      >
    >
  ): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }

  setState(next: Partial<ForexFootprintPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    if (next.bars !== undefined || next.sessionProfile !== undefined) {
      this._rebuildDerivedCaches();
    }
    this.attachedParam?.requestUpdate();
  }

  /**
   * Merge an incoming backend footprint snapshot while preserving live client-side tick
   * accumulation on the active forming bar and keeping it anchored to the chart's live candle.
   */
  mergeSnapshot(
    snapshot: {
      rowSize: number;
      decimals: number;
      bars: ForexFootprintBar[];
      stackedZones: ForexStackedZone[];
      nakedPocs: ForexNakedPoc[];
      sessionProfile: ForexSessionProfileLevel[];
      summary: ForexFootprintSummary | null;
    },
    liveChartCandle?: ForexCandleItem | null,
    resetLiveState = false
  ): void {
    const prevBars = resetLiveState ? [] : this.state.bars;
    const prevLast = prevBars.length > 0 ? prevBars[prevBars.length - 1] : null;
    const rowChanged = Math.abs(snapshot.rowSize - this.state.rowSize) > 1e-12;

    if (resetLiveState) {
      this._lastTickMid = null;
      this._lastTickBid = null;
      this._lastTickAsk = null;
    }

    // Clone shallowly so live tick mutations never mutate React state objects directly
    const nextBars: ForexFootprintBar[] = snapshot.bars.map((b) => ({
      ...b,
      levels: b.levels.map((lv) => ({ ...lv })),
    }));

    // Preserve active live-tick bar progress (including new highs/lows reached during backend cache TTL)
    if (!resetLiveState && !rowChanged && prevLast && nextBars.length > 0) {
      const srvLast = nextBars[nextBars.length - 1];
      if (prevLast.time > srvLast.time) {
        nextBars.push({
          ...prevLast,
          levels: prevLast.levels.map((lv) => ({ ...lv })),
        });
      } else if (prevLast.time === srvLast.time && prevLast.total_ticks > 0) {
        const mergedMap = new Map<number, ForexFootprintLevel>();
        for (const lv of srvLast.levels) {
          mergedMap.set(lv.price, { ...lv });
        }
        let changed = false;
        for (const lv of prevLast.levels) {
          if (lv.total <= 0) continue;
          const existing = mergedMap.get(lv.price);
          if (!existing) {
            mergedMap.set(lv.price, { ...lv });
            changed = true;
          } else if (lv.bid > existing.bid || lv.ask > existing.ask) {
            existing.bid = Math.max(existing.bid, lv.bid);
            existing.ask = Math.max(existing.ask, lv.ask);
            existing.total = existing.bid + existing.ask;
            existing.delta = existing.ask - existing.bid;
            changed = true;
          }
        }
        if (changed) {
          const mergedLevels = Array.from(mergedMap.values()).sort((a, b) => a.price - b.price);
          let buyT = 0;
          let sellT = 0;
          let maxT = -1;
          let pocIdx = 0;
          for (let i = 0; i < mergedLevels.length; i++) {
            const lv = mergedLevels[i];
            lv.is_poc = false;
            lv.imbalance = null;
            buyT += lv.ask;
            sellT += lv.bid;
            if (lv.total > maxT) {
              maxT = lv.total;
              pocIdx = i;
            }
          }
          if (mergedLevels[pocIdx]) {
            mergedLevels[pocIdx].is_poc = true;
            srvLast.poc = mergedLevels[pocIdx].price;
          }
          for (let i = 0; i < mergedLevels.length; i++) {
            const lv = mergedLevels[i];
            if (i > 0) {
              const bidBelow = mergedLevels[i - 1].bid;
              if (lv.ask >= 3 && (bidBelow === 0 || lv.ask >= 3.0 * bidBelow)) {
                lv.imbalance = 'buy';
              }
            }
            if (i < mergedLevels.length - 1 && !lv.imbalance) {
              const askAbove = mergedLevels[i + 1].ask;
              if (lv.bid >= 3 && (askAbove === 0 || lv.bid >= 3.0 * askAbove)) {
                lv.imbalance = 'sell';
              }
            }
          }
          srvLast.levels = mergedLevels;
          srvLast.buy_ticks = buyT;
          srvLast.sell_ticks = sellT;
          srvLast.total_ticks = buyT + sellT;
          srvLast.delta = buyT - sellT;
          srvLast.delta_pct = srvLast.total_ticks > 0 ? Number(((srvLast.delta / srvLast.total_ticks) * 100).toFixed(1)) : 0;
        }
        srvLast.high = Math.max(srvLast.high, prevLast.high);
        srvLast.low = Math.min(srvLast.low, prevLast.low);
        srvLast.close = prevLast.close;
      }
    }

    // Anchor the latest footprint bar strictly to the chart's live candle OHLC so it never floats below/above
    if (liveChartCandle && nextBars.length > 0) {
      const lastBar = nextBars[nextBars.length - 1];
      if (liveChartCandle.time === lastBar.time) {
        lastBar.open = liveChartCandle.open;
        lastBar.high = Math.max(lastBar.high, liveChartCandle.high);
        lastBar.low = Math.min(lastBar.low, liveChartCandle.low);
        lastBar.close = liveChartCandle.close;
        // Prune any cross-feed outlier levels sitting outside the candle's [low, high] + 1 row tolerance
        const pad = snapshot.rowSize * 1.1;
        const clamped = lastBar.levels.filter(
          (lv) => lv.price >= lastBar.low - pad && lv.price <= lastBar.high + pad
        );
        if (clamped.length > 0 && clamped.length !== lastBar.levels.length) {
          lastBar.levels = clamped;
        }
      } else if (liveChartCandle.time > lastBar.time) {
        const px = quantizeClientPrice(liveChartCandle.close, snapshot.rowSize, snapshot.decimals);
        nextBars.push({
          time: liveChartCandle.time,
          open: liveChartCandle.open,
          high: liveChartCandle.high,
          low: liveChartCandle.low,
          close: liveChartCandle.close,
          poc: px,
          vah: px,
          val: px,
          buy_ticks: 0,
          sell_ticks: 0,
          total_ticks: 0,
          delta: 0,
          delta_pct: 0,
          cvd: lastBar.cvd,
          max_delta: 0,
          min_delta: 0,
          spread_peak: 0,
          unfinished_high: false,
          unfinished_low: false,
          absorption: null,
          stacked_count: 0,
          source: 'live_ticks',
          levels: [
            {
              price: px,
              bid: 0,
              ask: 0,
              total: 0,
              delta: 0,
              imbalance: null,
              is_poc: true,
            },
          ],
        });
      }
    }

    this.state = {
      ...this.state,
      rowSize: snapshot.rowSize,
      decimals: snapshot.decimals,
      bars: nextBars,
      stackedZones: snapshot.stackedZones,
      nakedPocs: snapshot.nakedPocs,
      sessionProfile: snapshot.sessionProfile,
      summary: snapshot.summary,
    };
    this._rebuildDerivedCaches();
    this.attachedParam?.requestUpdate();
  }

  /**
   * Real-time client-side Lee-Ready L1 tick update for the active forming candle.
   * Deduplicates unchanged ticks, anchors price strictly to the live candle range,
   * and updates the bar lookup map for instant Inspector hover/tap.
   */
  applyLiveTick(
    bucketTime: number,
    bid: number,
    ask: number,
    imbalanceRatio = 3.0,
    liveChartCandle?: ForexCandleItem | null,
    isFallbackTick = false
  ): ForexFootprintSummary | null {
    if (!this.state.enabled || !this.state.bars.length) return this.state.summary;
    if (isFallbackTick) return this.state.summary;

    const mid = (bid + ask) / 2;
    if (!Number.isFinite(mid) || mid <= 0) return this.state.summary;

    // Deduplicate stationary polled quotes so volume doesn't artificially pile up on one row
    if (
      this._lastTickMid !== null &&
      bid === this._lastTickBid &&
      ask === this._lastTickAsk &&
      mid === this._lastTickMid
    ) {
      return this.state.summary;
    }

    let side: 'buy' | 'sell' = this._lastTickSide;
    if (this._lastTickMid !== null) {
      if (mid > this._lastTickMid || (mid === this._lastTickMid && this._lastTickAsk !== null && ask > this._lastTickAsk)) {
        side = 'buy';
      } else if (mid < this._lastTickMid || (mid === this._lastTickMid && this._lastTickBid !== null && bid < this._lastTickBid)) {
        side = 'sell';
      }
    }
    this._lastTickMid = mid;
    this._lastTickBid = bid;
    this._lastTickAsk = ask;
    this._lastTickSide = side;

    const { rowSize, decimals } = this.state;
    const bars = this.state.bars;
    let targetBar = bars[bars.length - 1];

    // Guard against anomalous cross-feed tick jumps (> 2% from current bar close)
    if (targetBar.close > 0 && Math.abs(mid - targetBar.close) / targetBar.close > 0.02) {
      return this.state.summary;
    }

    if (bucketTime > targetBar.time) {
      const prevCvd = targetBar.cvd;
      const barOpen = liveChartCandle && liveChartCandle.time === bucketTime ? liveChartCandle.open : mid;
      const barHigh = liveChartCandle && liveChartCandle.time === bucketTime ? Math.max(liveChartCandle.high, mid) : Math.max(barOpen, mid);
      const barLow = liveChartCandle && liveChartCandle.time === bucketTime ? Math.min(liveChartCandle.low, mid) : Math.min(barOpen, mid);
      const initPx = quantizeClientPrice(mid, rowSize, decimals);
      targetBar = {
        time: bucketTime,
        open: barOpen,
        high: barHigh,
        low: barLow,
        close: mid,
        poc: initPx,
        vah: initPx,
        val: initPx,
        buy_ticks: 0,
        sell_ticks: 0,
        total_ticks: 0,
        delta: 0,
        delta_pct: 0,
        cvd: prevCvd,
        max_delta: 0,
        min_delta: 0,
        spread_peak: 0,
        unfinished_high: false,
        unfinished_low: false,
        absorption: null,
        stacked_count: 0,
        source: 'live_ticks',
        levels: [],
      };
      bars.push(targetBar);
      this.barByTime.set(targetBar.time, targetBar);
    } else if (bucketTime < targetBar.time) {
      return this.state.summary;
    }

    if (liveChartCandle && liveChartCandle.time === targetBar.time) {
      targetBar.open = liveChartCandle.open;
      targetBar.high = Math.max(targetBar.high, liveChartCandle.high, mid);
      targetBar.low = Math.min(targetBar.low, liveChartCandle.low, mid);
      targetBar.close = liveChartCandle.close;
    } else {
      targetBar.high = Math.max(targetBar.high, mid);
      targetBar.low = Math.min(targetBar.low, mid);
      targetBar.close = mid;
    }

    // Use mid-anchored execution price clamped inside the live candle's [low, high] range
    // so wide Bid/Ask spreads never plot footprint rows floating below or above the candlestick
    const rawExec = ask - bid > rowSize * 1.5 ? mid : side === 'buy' ? ask : bid;
    const clampedExec = Math.max(targetBar.low, Math.min(targetBar.high, rawExec));
    const execPx = quantizeClientPrice(clampedExec, rowSize, decimals);

    let level = targetBar.levels.find((l) => Math.abs(l.price - execPx) <= rowSize * 0.25);
    if (!level) {
      level = {
        price: execPx,
        bid: 0,
        ask: 0,
        total: 0,
        delta: 0,
        imbalance: null,
        is_poc: false,
      };
      targetBar.levels.push(level);
      targetBar.levels.sort((a, b) => a.price - b.price);
    }

    if (side === 'buy') {
      level.ask += 1;
      targetBar.buy_ticks += 1;
      targetBar.delta += 1;
      targetBar.cvd += 1;
    } else {
      level.bid += 1;
      targetBar.sell_ticks += 1;
      targetBar.delta -= 1;
      targetBar.cvd -= 1;
    }
    level.total = level.bid + level.ask;
    level.delta = level.ask - level.bid;
    targetBar.total_ticks = targetBar.buy_ticks + targetBar.sell_ticks;
    targetBar.delta_pct =
      targetBar.total_ticks > 0 ? Number(((targetBar.delta / targetBar.total_ticks) * 100).toFixed(1)) : 0;
    targetBar.max_delta = Math.max(targetBar.max_delta, targetBar.delta);
    targetBar.min_delta = Math.min(targetBar.min_delta, targetBar.delta);

    // Recompute POC & diagonal imbalances for this active bar
    let maxTot = -1;
    let pocIdx = 0;
    for (let i = 0; i < targetBar.levels.length; i++) {
      const lv = targetBar.levels[i];
      lv.is_poc = false;
      lv.imbalance = null;
      if (lv.total > maxTot) {
        maxTot = lv.total;
        pocIdx = i;
      }
    }
    if (targetBar.levels[pocIdx]) {
      targetBar.levels[pocIdx].is_poc = true;
      targetBar.poc = targetBar.levels[pocIdx].price;
    }
    for (let i = 0; i < targetBar.levels.length; i++) {
      const lv = targetBar.levels[i];
      if (i > 0) {
        const bidBelow = targetBar.levels[i - 1].bid;
        if (lv.ask >= 3 && (bidBelow === 0 || lv.ask >= imbalanceRatio * bidBelow)) {
          lv.imbalance = 'buy';
        }
      }
      if (i < targetBar.levels.length - 1 && !lv.imbalance) {
        const askAbove = targetBar.levels[i + 1].ask;
        if (lv.bid >= 3 && (askAbove === 0 || lv.bid >= imbalanceRatio * askAbove)) {
          lv.imbalance = 'sell';
        }
      }
    }

    if (this.state.summary) {
      const prevTotal = Math.max(0, this.state.summary.total_ticks);
      const prevBuyEst = Math.round(prevTotal * (this.state.summary.buy_pressure_pct / 100));
      const nextTotal = prevTotal + 1;
      const nextBuy = prevBuyEst + (side === 'buy' ? 1 : 0);
      const nextBuyPct = nextTotal > 0 ? Number(((nextBuy / nextTotal) * 100).toFixed(1)) : 50.0;
      const nextBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
        nextBuyPct >= 54.0 && targetBar.delta >= 0
          ? 'BULLISH'
          : nextBuyPct <= 46.0 && targetBar.delta <= 0
            ? 'BEARISH'
            : 'NEUTRAL';

      this.state.summary = {
        ...this.state.summary,
        net_cvd: targetBar.cvd,
        last_bar_delta: targetBar.delta,
        total_ticks: nextTotal,
        buy_pressure_pct: nextBuyPct,
        bias: nextBias,
      };
    }

    this.attachedParam?.requestUpdate();
    return this.state.summary;
  }

  /**
   * Sync the active forming footprint bar OHLC after chart candles finish loading or resyncing.
   */
  public syncLiveCandle(liveChartCandle: ForexCandleItem | null): void {
    if (!liveChartCandle || !this.state.bars.length) return;
    const lastBar = this.state.bars[this.state.bars.length - 1];
    if (liveChartCandle.time === lastBar.time) {
      lastBar.open = liveChartCandle.open;
      lastBar.high = Math.max(lastBar.high, liveChartCandle.high);
      lastBar.low = Math.min(lastBar.low, liveChartCandle.low);
      lastBar.close = liveChartCandle.close;
      this.attachedParam?.requestUpdate();
    }
  }

  public getBarByTime(timeSec: number): ForexFootprintBar | null {
    return this.barByTime.get(timeSec) ?? null;
  }

  public getSeries(): ISeriesApi<'Candlestick' | 'Bar' | 'Line'> | null {
    return (this.attachedParam?.series as ISeriesApi<'Candlestick' | 'Bar' | 'Line'>) || null;
  }
}
