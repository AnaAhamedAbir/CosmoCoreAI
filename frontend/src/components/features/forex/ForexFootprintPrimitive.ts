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

      // 1. Collect visible bars + estimate pixel spacing between consecutive bars
      const visibleEntries: { bar: ForexFootprintBar; xMedia: number; xPx: number }[] = [];
      let spacingSum = 0;
      let spacingCount = 0;
      let prevXMedia: number | null = null;
      const marginMedia = 80;
      const maxXMedia = width / hRatio + marginMedia;

      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const xMedia = timeScale.timeToCoordinate(bar.time as Time);
        if (xMedia === null) continue;
        if (prevXMedia !== null) {
          const dx = Math.abs(xMedia - prevXMedia);
          if (dx > 0.5 && dx < 300) {
            spacingSum += dx;
            spacingCount += 1;
          }
        }
        prevXMedia = xMedia;
        if (xMedia < -marginMedia || xMedia > maxXMedia) continue;
        visibleEntries.push({ bar, xMedia, xPx: Math.round(xMedia * hRatio) });
      }

      const barSpacingMedia = spacingCount > 0 ? spacingSum / spacingCount : 10;
      const barSpacingPx = barSpacingMedia * hRatio;

      // Measure row height in CSS/media px from latest bar
      const refBar = visibleEntries[visibleEntries.length - 1]?.bar || bars[bars.length - 1];
      const yA = series.priceToCoordinate(refBar.poc || refBar.close);
      const yB = series.priceToCoordinate((refBar.poc || refBar.close) + (rowSize || 0.0001));
      const rowHeightMedia = yA !== null && yB !== null ? Math.max(2, Math.abs(yA - yB)) : 8;
      const rowHeightPx = rowHeightMedia * vRatio;

      const showFooter = p.state.showDeltaStrip && barSpacingMedia >= 24;
      const footerHeightPx = showFooter ? Math.round(36 * vRatio) : 0;
      const plotBottomPx = height - footerHeightPx;

      // 2. Stacked Imbalance Horizontal Liquidity Rays
      if (p.state.showStackedZones && stackedZones.length > 0) {
        const fontSz = Math.max(8, Math.round(9 * vRatio));
        ctx.font = `700 ${fontSz}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textBaseline = 'middle';

        for (const zone of stackedZones) {
          const yTopMedia = series.priceToCoordinate(zone.high_price + rowSize * 0.5);
          const yBotMedia = series.priceToCoordinate(zone.low_price - rowSize * 0.5);
          if (yTopMedia === null || yBotMedia === null) continue;

          const xStartMedia = timeScale.timeToCoordinate(zone.bar_time as Time);
          const xStartPx = xStartMedia !== null ? Math.max(0, Math.round(xStartMedia * hRatio)) : 0;
          if (xStartPx >= width) continue;

          const yTop = Math.round(Math.min(yTopMedia, yBotMedia) * vRatio);
          const yBot = Math.round(Math.max(yTopMedia, yBotMedia) * vRatio);
          if (yBot < 0 || yTop > plotBottomPx) continue;

          const rectH = Math.max(Math.round(3 * vRatio), yBot - yTop);
          const isBuy = zone.side === 'buy';

          ctx.fillStyle = isBuy ? 'rgba(16, 185, 129, 0.11)' : 'rgba(244, 63, 94, 0.11)';
          ctx.fillRect(xStartPx, yTop, width - xStartPx, rectH);

          ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.42)' : 'rgba(244, 63, 94, 0.42)';
          ctx.lineWidth = Math.max(1, Math.round(1 * vRatio));
          ctx.setLineDash([Math.round(4 * hRatio), Math.round(4 * hRatio)]);
          ctx.beginPath();
          ctx.moveTo(xStartPx, yTop);
          ctx.lineTo(width, yTop);
          ctx.moveTo(xStartPx, yTop + rectH);
          ctx.lineTo(width, yTop + rectH);
          ctx.stroke();
          ctx.setLineDash([]);

          if (rectH >= Math.round(11 * vRatio)) {
            const label = isBuy ? `BUY STACK ×${zone.count}` : `SELL STACK ×${zone.count}`;
            ctx.fillStyle = isBuy ? 'rgba(52, 211, 153, 0.85)' : 'rgba(251, 113, 133, 0.85)';
            ctx.textAlign = 'left';
            ctx.fillText(label, xStartPx + Math.round(6 * hRatio), yTop + rectH / 2);
          }
        }
      }

      // 2b. Naked POC (nPOC) Unmitigated Gold Rays
      if (p.state.showNakedPocs && nakedPocs.length > 0) {
        const fs = Math.max(8, Math.round(8.5 * vRatio));
        ctx.font = `800 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textBaseline = 'middle';

        for (const npoc of nakedPocs) {
          const yMedia = series.priceToCoordinate(npoc.price);
          if (yMedia === null) continue;
          const yPx = Math.round(yMedia * vRatio);
          if (yPx < 6 || yPx > plotBottomPx - 6) continue;

          const xStartMedia = timeScale.timeToCoordinate(npoc.bar_time as Time);
          const xStartPx = xStartMedia !== null ? Math.max(0, Math.round(xStartMedia * hRatio)) : 0;
          if (xStartPx >= width - Math.round(12 * hRatio)) continue;

          const rayColor = isDark ? 'rgba(212, 175, 55, 0.78)' : 'rgba(180, 83, 9, 0.72)';
          ctx.strokeStyle = rayColor;
          ctx.lineWidth = Math.max(1, Math.round(1.15 * vRatio));
          ctx.setLineDash([Math.round(5 * hRatio), Math.round(3 * hRatio)]);
          ctx.beginPath();
          ctx.moveTo(xStartPx, yPx);
          ctx.lineTo(width, yPx);
          ctx.stroke();
          ctx.setLineDash([]);

          // Origin dot
          ctx.fillStyle = isDark ? '#D4AF37' : '#b45309';
          ctx.beginPath();
          ctx.arc(xStartPx, yPx, Math.max(2, 2.4 * hRatio), 0, Math.PI * 2);
          ctx.fill();

          // Right-edge compact nPOC pill (offset cleanly to left of Session VP when active)
          const labelX = p.state.showSessionProfile
            ? Math.max(xStartPx + Math.round(28 * hRatio), width - Math.round(80 * hRatio))
            : width - Math.round(6 * hRatio);
          const tagText = 'nPOC';
          const tw = ctx.measureText(tagText).width;
          const pillW = tw + Math.round(8 * hRatio);
          const pillH = Math.round(13 * vRatio);
          ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 251, 235, 0.94)';
          ctx.fillRect(labelX - pillW, yPx - Math.floor(pillH / 2), pillW, pillH);
          ctx.strokeStyle = rayColor;
          ctx.lineWidth = Math.max(1, Math.round(0.9 * vRatio));
          ctx.strokeRect(labelX - pillW + 0.5, yPx - Math.floor(pillH / 2) + 0.5, pillW - 1, pillH - 1);
          ctx.fillStyle = isDark ? '#fde68a' : '#92400e';
          ctx.textAlign = 'center';
          ctx.fillText(tagText, labelX - pillW / 2, yPx);
        }
      }

      // 3. Session Tick Volume Profile Histogram (Right Edge)
      if (p.state.showSessionProfile && sessionProfile.length > 0) {
        const maxTotal = Math.max(...sessionProfile.map((l) => l.total), 1);
        const maxHistWidthPx = Math.min(Math.round(72 * hRatio), Math.round(width * 0.18));
        const rightEdgePx = width - Math.round(2 * hRatio);
        const histBarH = Math.max(Math.round(2 * vRatio), Math.min(Math.round(rowHeightPx * 0.82), Math.round(10 * vRatio)));

        for (const lv of sessionProfile) {
          const yMedia = series.priceToCoordinate(lv.price);
          if (yMedia === null) continue;
          const yPx = Math.round(yMedia * vRatio);
          if (yPx < 0 || yPx > plotBottomPx) continue;

          const totalW = Math.max(Math.round(2 * hRatio), Math.round((lv.total / maxTotal) * maxHistWidthPx));
          const askW = lv.total > 0 ? Math.round(totalW * (lv.ask / lv.total)) : 0;
          const bidW = totalW - askW;
          const isPoc = summary && Math.abs(lv.price - summary.session_poc) <= rowSize * 0.6;

          ctx.fillStyle = isPoc ? 'rgba(212, 175, 55, 0.55)' : 'rgba(244, 63, 94, 0.24)';
          ctx.fillRect(rightEdgePx - totalW, yPx - Math.floor(histBarH / 2), bidW, histBarH);

          ctx.fillStyle = isPoc ? 'rgba(212, 175, 55, 0.82)' : 'rgba(16, 185, 129, 0.28)';
          ctx.fillRect(rightEdgePx - askW, yPx - Math.floor(histBarH / 2), askW, histBarH);
        }

        // Session POC / VAH / VAL dashed reference lines
        if (summary && summary.session_poc > 0) {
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

            const fs = Math.max(8, Math.round(8.5 * vRatio));
            ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
            ctx.fillStyle = color;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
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

      // 4. Per-Bar Footprint Rendering with Smart Auto-LOD
      const isFullClusterLod = barSpacingMedia >= 42 && rowHeightMedia >= 8.5;
      const isMidClusterLod = !isFullClusterLod && barSpacingMedia >= 12;

      const cellFontSize = Math.max(
        8,
        Math.min(Math.round(rowHeightPx * 0.66), Math.round(barSpacingPx * 0.165), Math.round(11 * vRatio))
      );

      for (const { bar, xPx } of visibleEntries) {
        if (!bar.levels.length) continue;

        const yHighM = series.priceToCoordinate(bar.high);
        const yLowM = series.priceToCoordinate(bar.low);
        const yOpenM = series.priceToCoordinate(bar.open);
        const yCloseM = series.priceToCoordinate(bar.close);
        if (yHighM === null || yLowM === null) continue;

        const yHigh = Math.round(yHighM * vRatio);
        const yLow = Math.round(yLowM * vRatio);
        const isBull = bar.close >= bar.open;
        const maxBarLevel = Math.max(...bar.levels.map((l) => l.total), 1);

        if (isFullClusterLod) {
          // Quantower / ATAS Full Bid × Ask Cluster Mode
          const boxW = Math.max(Math.round(34 * hRatio), Math.round(barSpacingPx * 0.86));
          const spineW = Math.max(Math.round(3 * hRatio), Math.round(boxW * 0.08));
          const leftPx = Math.round(xPx - boxW / 2);
          const clusterLeft = leftPx + spineW + Math.round(1 * hRatio);
          const clusterW = boxW - spineW - Math.round(1 * hRatio);
          const cellH = Math.max(Math.round(7 * vRatio), Math.round(rowHeightPx * 0.90));

          // Crisp candle direction spine on the left of the footprint box
          if (yOpenM !== null && yCloseM !== null) {
            const bTop = Math.round(Math.min(yOpenM, yCloseM) * vRatio);
            const bBot = Math.round(Math.max(yOpenM, yCloseM) * vRatio);
            ctx.fillStyle = isBull ? '#10b981' : '#ef4444';
            ctx.fillRect(leftPx, bTop, spineW, Math.max(Math.round(2 * vRatio), bBot - bTop));
          }

          ctx.font = `700 ${cellFontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
          ctx.textBaseline = 'middle';

          for (const lv of bar.levels) {
            const yM = series.priceToCoordinate(lv.price);
            if (yM === null) continue;
            const yCenter = Math.round(yM * vRatio);
            const yTop = Math.round(yCenter - cellH / 2);
            if (yTop + cellH < 0 || yTop > plotBottomPx) continue;

            const intensity = Math.min(1, lv.total / maxBarLevel);
            // High-contrast cell base for both Dark and Light themes
            ctx.fillStyle = isDark ? 'rgba(7, 11, 20, 0.86)' : 'rgba(248, 250, 252, 0.92)';
            ctx.fillRect(clusterLeft, yTop, clusterW, cellH);

            if (displayMode === 'profile') {
              const barW = Math.max(Math.round(2 * hRatio), Math.round(clusterW * intensity));
              ctx.fillStyle =
                lv.delta >= 0
                  ? `rgba(16, 185, 129, ${(0.22 + intensity * 0.44).toFixed(2)})`
                  : `rgba(244, 63, 94, ${(0.22 + intensity * 0.44).toFixed(2)})`;
              ctx.fillRect(clusterLeft, yTop, barW, cellH);
            } else {
              const alpha = (isDark ? 0.14 + intensity * 0.44 : 0.14 + intensity * 0.34).toFixed(2);
              ctx.fillStyle =
                lv.delta > 0
                  ? `rgba(16, 185, 129, ${alpha})`
                  : lv.delta < 0
                    ? `rgba(244, 63, 94, ${alpha})`
                    : isDark
                      ? 'rgba(148, 163, 184, 0.16)'
                      : 'rgba(148, 163, 184, 0.22)';
              ctx.fillRect(clusterLeft, yTop, clusterW, cellH);
            }

            // Gold POC box highlight
            if (lv.is_poc) {
              ctx.strokeStyle = isDark ? '#D4AF37' : '#b45309';
              ctx.lineWidth = Math.max(1, Math.round(1.25 * vRatio));
              ctx.strokeRect(clusterLeft + 0.5, yTop + 0.5, clusterW - 1, cellH - 1);
            }

            if (displayMode === 'bid_ask') {
              const midX = Math.round(clusterLeft + clusterW / 2);
              // Subtle center separator
              ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.16)';
              ctx.fillRect(midX, yTop + Math.round(1 * vRatio), Math.max(1, Math.round(1 * hRatio)), Math.max(1, cellH - Math.round(2 * vRatio)));

              // Bid ticks (left)
              ctx.textAlign = 'right';
              ctx.fillStyle =
                lv.imbalance === 'sell'
                  ? isDark ? '#fb7185' : '#be123c'
                  : lv.is_poc
                    ? isDark ? '#fde68a' : '#92400e'
                    : isDark ? '#e2e8f0' : '#0f172a';
              ctx.fillText(formatCompactCount(lv.bid), midX - Math.round(3 * hRatio), yCenter);

              // Ask ticks (right)
              ctx.textAlign = 'left';
              ctx.fillStyle =
                lv.imbalance === 'buy'
                  ? isDark ? '#34d399' : '#047857'
                  : lv.is_poc
                    ? isDark ? '#fde68a' : '#92400e'
                    : isDark ? '#e2e8f0' : '#0f172a';
              ctx.fillText(formatCompactCount(lv.ask), midX + Math.round(3 * hRatio), yCenter);
            } else if (displayMode === 'delta') {
              ctx.textAlign = 'center';
              const dText = `${lv.delta > 0 ? '+' : ''}${formatCompactCount(lv.delta)}`;
              ctx.fillStyle =
                lv.imbalance === 'buy'
                  ? isDark ? '#34d399' : '#047857'
                  : lv.imbalance === 'sell'
                    ? isDark ? '#fb7185' : '#be123c'
                    : lv.delta >= 0
                      ? isDark ? '#a7f3d0' : '#065f46'
                      : isDark ? '#fecdd3' : '#9f1239';
              ctx.fillText(dText, Math.round(clusterLeft + clusterW / 2), yCenter);
            } else {
              ctx.textAlign = 'right';
              ctx.fillStyle = lv.is_poc ? (isDark ? '#fde68a' : '#92400e') : (isDark ? '#f1f5f9' : '#0f172a');
              ctx.fillText(formatCompactCount(lv.total), clusterLeft + clusterW - Math.round(3 * hRatio), yCenter);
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
          // Mid-Zoom LOD: Heatmap cells + Gold POC tick + Imbalance edge markers (zero illegible text)
          const halfW = Math.max(Math.round(4 * hRatio), Math.round(barSpacingPx * 0.36));
          const cellH = Math.max(Math.round(2 * vRatio), Math.round(rowHeightPx * 0.82));

          for (const lv of bar.levels) {
            const yM = series.priceToCoordinate(lv.price);
            if (yM === null) continue;
            const yCenter = Math.round(yM * vRatio);
            if (yCenter < 0 || yCenter > plotBottomPx) continue;
            const intensity = Math.min(1, lv.total / maxBarLevel);

            if (lv.is_poc) {
              ctx.fillStyle = '#D4AF37';
              ctx.fillRect(xPx - halfW, yCenter - Math.round(1.5 * vRatio), halfW * 2, Math.max(Math.round(2.5 * vRatio), Math.round(3 * vRatio)));
            } else if (lv.imbalance) {
              ctx.fillStyle = lv.imbalance === 'buy' ? 'rgba(52, 211, 153, 0.85)' : 'rgba(251, 113, 133, 0.85)';
              ctx.fillRect(xPx - halfW, yCenter - Math.floor(cellH / 2), halfW * 2, cellH);
            } else if (intensity > 0.35) {
              ctx.fillStyle = lv.delta >= 0 ? 'rgba(16, 185, 129, 0.22)' : 'rgba(244, 63, 94, 0.22)';
              ctx.fillRect(xPx - halfW, yCenter - Math.floor(cellH / 2), halfW * 2, cellH);
            }
          }
        } else {
          // Macro Zoomed-Out LOD (e.g. 200-candle default): Clean Gold POC dot per candle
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

        // Absorption micro-badge (visible across all zoom levels)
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

        // Phase 2 Quant: Delta Divergence Arrow & Label (▲ DIV / ▼ DIV)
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

        const row1Y = yStrip + Math.round(11 * vRatio);
        const row2Y = yStrip + Math.round(25 * vRatio);

        // Left legend pill
        const legendW = Math.round(38 * hRatio);
        ctx.fillStyle = isDark ? 'rgba(5, 8, 17, 0.98)' : 'rgba(226, 232, 240, 0.98)';
        ctx.fillRect(0, yStrip + 1, legendW, footerHeightPx - 1);
        ctx.textAlign = 'left';
        ctx.fillStyle = isDark ? '#D4AF37' : '#b45309';
        ctx.fillText('Δ', Math.round(6 * hRatio), row1Y);
        ctx.fillStyle = isDark ? '#38bdf8' : '#0284c7';
        ctx.fillText('CVD', Math.round(6 * hRatio), row2Y);

        ctx.textAlign = 'center';
        for (const { bar, xPx } of visibleEntries) {
          if (xPx < legendW + Math.round(12 * hRatio) || xPx > width - Math.round(8 * hRatio)) continue;
          const dStr = `${bar.delta > 0 ? '+' : ''}${formatCompactCount(bar.delta)}`;
          const cvdStr = `${bar.cvd > 0 ? '+' : ''}${formatCompactCount(bar.cvd)}`;

          ctx.fillStyle = bar.delta >= 0 ? (isDark ? '#34d399' : '#047857') : (isDark ? '#fb7185' : '#be123c');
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

  setState(next: Partial<ForexFootprintPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.attachedParam?.requestUpdate();
  }

  /**
   * Real-time client-side Lee-Ready L1 tick update for the active forming candle
   * so Bid×Ask clusters, POC, Delta, and CVD tick smoothly live without REST polling spam.
   */
  applyLiveTick(
    bucketTime: number,
    bid: number,
    ask: number,
    imbalanceRatio = 3.0
  ): ForexFootprintSummary | null {
    if (!this.state.enabled || !this.state.bars.length) return this.state.summary;
    const mid = (bid + ask) / 2;
    if (!Number.isFinite(mid) || mid <= 0) return this.state.summary;

    let side: 'buy' | 'sell' = this._lastTickSide;
    if (this._lastTickMid !== null) {
      if (mid > this._lastTickMid) side = 'buy';
      else if (mid < this._lastTickMid) side = 'sell';
    }
    this._lastTickMid = mid;
    this._lastTickSide = side;

    const { rowSize, decimals } = this.state;
    const execPx = quantizeClientPrice(side === 'buy' ? ask : bid, rowSize, decimals);
    const bars = this.state.bars;
    let targetBar = bars[bars.length - 1];

    if (bucketTime > targetBar.time) {
      const prevCvd = targetBar.cvd;
      targetBar = {
        time: bucketTime,
        open: mid,
        high: mid,
        low: mid,
        close: mid,
        poc: execPx,
        vah: execPx,
        val: execPx,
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
    } else if (bucketTime < targetBar.time) {
      return this.state.summary;
    }

    targetBar.high = Math.max(targetBar.high, mid);
    targetBar.low = Math.min(targetBar.low, mid);
    targetBar.close = mid;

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
    targetBar.delta_pct = targetBar.total_ticks > 0 ? Number(((targetBar.delta / targetBar.total_ticks) * 100).toFixed(1)) : 0;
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

      const nextSum: ForexFootprintSummary = {
        ...this.state.summary,
        net_cvd: targetBar.cvd,
        last_bar_delta: targetBar.delta,
        total_ticks: nextTotal,
        buy_pressure_pct: nextBuyPct,
        bias: nextBias,
      };
      this.state.summary = nextSum;
    }

    this.attachedParam?.requestUpdate();
    return this.state.summary;
  }

  public getSeries(): ISeriesApi<'Candlestick' | 'Bar' | 'Line'> | null {
    return (this.attachedParam?.series as ISeriesApi<'Candlestick' | 'Bar' | 'Line'>) || null;
  }
}
