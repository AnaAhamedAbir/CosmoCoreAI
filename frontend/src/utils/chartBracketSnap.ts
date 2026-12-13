import {
  OrderbookWall,
  snapPriceToWallMagnet,
  formatWallSizeCompact,
  roundToPriceScale,
} from './liquidityWallMagnet';
import { computeTradePnl } from './positionPnl';

export type ChartLineInteractionMode = 'click_unlock' | 'direct_drag' | 'locked';

export interface ChartTpSlPreferences {
  interactionMode: ChartLineInteractionMode;
  fastScalperMode: boolean;
  wallSnapEnabled: boolean;
  netPnlMode: boolean;
  showRrZones: boolean;
  showDraftPreview: boolean;
  rrLockRatio: number | null; // e.g. 1.5, 2, 3, or null (off)
}

export const DEFAULT_CHART_TPSL_PREFS: ChartTpSlPreferences = {
  interactionMode: 'click_unlock',
  fastScalperMode: false,
  wallSnapEnabled: true,
  netPnlMode: true,
  showRrZones: true,
  showDraftPreview: true,
  rrLockRatio: null,
};

const PREFS_STORAGE_KEY = 'cosmo_chart_tpsl_prefs_v1';

export function loadChartTpSlPreferences(): ChartTpSlPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_CHART_TPSL_PREFS };
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    const legacyFast = localStorage.getItem('dontAskDragConfirm') === 'true';
    if (!raw) {
      return {
        ...DEFAULT_CHART_TPSL_PREFS,
        fastScalperMode: legacyFast,
      };
    }
    const parsed = JSON.parse(raw);
    const interactionMode: ChartLineInteractionMode =
      parsed?.interactionMode === 'direct_drag' ||
      parsed?.interactionMode === 'locked' ||
      parsed?.interactionMode === 'click_unlock'
        ? parsed.interactionMode
        : DEFAULT_CHART_TPSL_PREFS.interactionMode;

    const rrRaw = parsed?.rrLockRatio;
    const rrLockRatio =
      typeof rrRaw === 'number' && Number.isFinite(rrRaw) && rrRaw >= 0.5 && rrRaw <= 20
        ? rrRaw
        : null;

    return {
      interactionMode,
      fastScalperMode:
        typeof parsed?.fastScalperMode === 'boolean' ? parsed.fastScalperMode : legacyFast,
      wallSnapEnabled:
        typeof parsed?.wallSnapEnabled === 'boolean'
          ? parsed.wallSnapEnabled
          : DEFAULT_CHART_TPSL_PREFS.wallSnapEnabled,
      netPnlMode:
        typeof parsed?.netPnlMode === 'boolean'
          ? parsed.netPnlMode
          : DEFAULT_CHART_TPSL_PREFS.netPnlMode,
      showRrZones:
        typeof parsed?.showRrZones === 'boolean'
          ? parsed.showRrZones
          : DEFAULT_CHART_TPSL_PREFS.showRrZones,
      showDraftPreview:
        typeof parsed?.showDraftPreview === 'boolean'
          ? parsed.showDraftPreview
          : DEFAULT_CHART_TPSL_PREFS.showDraftPreview,
      rrLockRatio,
    };
  } catch {
    return { ...DEFAULT_CHART_TPSL_PREFS };
  }
}

export function saveChartTpSlPreferences(prefs: ChartTpSlPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    localStorage.setItem('dontAskDragConfirm', prefs.fastScalperMode ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('cosmoChartTpSlPrefsChanged', { detail: prefs }));
  } catch {
    // ignore quota errors
  }
}

export interface CandleLike {
  high: number;
  low: number;
  open?: number;
  close?: number;
}

export interface SmartSnapResult {
  price: number;
  snapSource: 'wall' | 'wick' | null;
  snapLabel: string;
  snappedWall: OrderbookWall | null;
}

/**
 * Snap a dragged price to the nearest candle High or Low wick across recent candles.
 * Ideal when the user holds Shift during drag to align SL/TP to structural swing wicks.
 */
export function snapToCandleWick(
  rawPrice: number,
  candles: CandleLike[] | undefined | null,
  maxDistancePct: number = 0.75
): { price: number; kind: 'HIGH' | 'LOW' | null } {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0 || !candles || candles.length === 0) {
    return { price: rawPrice, kind: null };
  }
  const lookback = candles.slice(-140);
  let bestPrice = rawPrice;
  let bestKind: 'HIGH' | 'LOW' | null = null;
  let bestPct = Infinity;

  for (let i = 0; i < lookback.length; i++) {
    const c = lookback[i];
    if (!c) continue;
    if (Number.isFinite(c.high) && c.high > 0) {
      const pct = (Math.abs(rawPrice - c.high) / rawPrice) * 100;
      if (pct <= maxDistancePct && pct < bestPct) {
        bestPct = pct;
        bestPrice = c.high;
        bestKind = 'HIGH';
      }
    }
    if (Number.isFinite(c.low) && c.low > 0) {
      const pct = (Math.abs(rawPrice - c.low) / rawPrice) * 100;
      if (pct <= maxDistancePct && pct < bestPct) {
        bestPct = pct;
        bestPrice = c.low;
        bestKind = 'LOW';
      }
    }
  }

  return bestKind
    ? { price: roundToPriceScale(bestPrice, rawPrice), kind: bestKind }
    : { price: rawPrice, kind: null };
}

/**
 * Unified smart snap for dragging TP / SL / Limit lines on the chart:
 * - Holding Shift snaps to nearest structural Candle High/Low wick
 * - Otherwise, if Wall Magnet is enabled (or Alt is held), snaps to nearest orderbook liquidity wall
 */
export function resolveSmartBracketSnap(params: {
  rawPrice: number;
  dragType: 'tp' | 'sl' | 'buy' | 'sell';
  currentPrice: number;
  walls?: OrderbookWall[] | null;
  candles?: CandleLike[] | null;
  wallSnapEnabled: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  frontRunTicks?: number;
}): SmartSnapResult {
  const {
    rawPrice,
    dragType,
    currentPrice,
    walls,
    candles,
    wallSnapEnabled,
    shiftKey = false,
    altKey = false,
    frontRunTicks = 1,
  } = params;

  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    return { price: rawPrice, snapSource: null, snapLabel: '', snappedWall: null };
  }

  if (shiftKey && candles && candles.length > 0) {
    const wick = snapToCandleWick(rawPrice, candles, 0.85);
    if (wick.kind) {
      return {
        price: wick.price,
        snapSource: 'wick',
        snapLabel: `🕯️ WICK ${wick.kind}`,
        snappedWall: null,
      };
    }
  }

  if ((wallSnapEnabled || altKey) && walls && walls.length > 0) {
    const snapped = snapPriceToWallMagnet(
      rawPrice,
      dragType,
      walls,
      currentPrice,
      frontRunTicks,
      0.65
    );
    if (snapped.snappedWall) {
      const sz = formatWallSizeCompact(snapped.snappedWall.size);
      return {
        price: snapped.price,
        snapSource: 'wall',
        snapLabel: `🧲 WALL${sz ? ` ${sz}` : ''}`,
        snappedWall: snapped.snappedWall,
      };
    }
  }

  return { price: rawPrice, snapSource: null, snapLabel: '', snappedWall: null };
}

/**
 * Check if a Stop-Loss price is placed past (worse than) the Futures liquidation price.
 */
export function isSlBeyondLiquidation(params: {
  slPrice: number;
  liquidationPrice?: number | null;
  positionSide?: 'long' | 'short' | string | null;
}): boolean {
  const { slPrice, liquidationPrice, positionSide } = params;
  const liq = Number(liquidationPrice || 0);
  if (!Number.isFinite(slPrice) || slPrice <= 0 || !Number.isFinite(liq) || liq <= 0) {
    return false;
  }
  const side = String(positionSide || '').toLowerCase();
  if (side === 'long') {
    return slPrice <= liq;
  }
  if (side === 'short') {
    return slPrice >= liq;
  }
  return false;
}

/**
 * Compute Gross & Net (fee-adjusted) P/L for a position or projected TP/SL target.
 */
export function computeNetAdjustedPnl(params: {
  entryPrice: number;
  targetPrice: number;
  amount: number;
  side: 'long' | 'short';
  isInverse?: boolean;
  contracts?: number;
  contractSize?: number;
  entryFeeRate?: number;
  exitFeeRate?: number;
  useNet?: boolean;
}): {
  pnlUsd: number;
  pnlPct: number;
  grossPnlUsd: number;
  feeUsd: number;
  notionalUsd: number;
} | null {
  const gross = computeTradePnl(params);
  if (!gross) return null;

  const entryRate = Number.isFinite(params.entryFeeRate) ? Math.max(0, Number(params.entryFeeRate)) : 0.0002;
  const exitRate = Number.isFinite(params.exitFeeRate) ? Math.max(0, Number(params.exitFeeRate)) : 0.0004;

  const exitNotional = params.isInverse && params.contracts && params.contractSize
    ? params.contracts * params.contractSize
    : params.amount * params.targetPrice;

  const feeUsd = gross.notionalUsd * entryRate + exitNotional * exitRate;
  const pnlUsd = params.useNet ? gross.pnlUsd - feeUsd : gross.pnlUsd;
  const pnlPct = gross.notionalUsd > 0 ? (pnlUsd / gross.notionalUsd) * 100 : gross.pnlPct;

  return {
    pnlUsd,
    pnlPct,
    grossPnlUsd: gross.pnlUsd,
    feeUsd,
    notionalUsd: gross.notionalUsd,
  };
}

/**
 * Format compact distance from current live price to target price (e.g. "↑0.65%" / "↓0.22%").
 */
export function formatLiveDistancePct(
  targetPrice: number,
  currentPrice: number
): { label: string; absPct: number; isNear: boolean } | null {
  if (!Number.isFinite(targetPrice) || targetPrice <= 0 || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return null;
  }
  const diffPct = ((targetPrice - currentPrice) / currentPrice) * 100;
  const absPct = Math.abs(diffPct);
  const arrow = diffPct >= 0 ? '↑' : '↓';
  return {
    label: `${arrow}${absPct < 10 ? absPct.toFixed(2) : absPct.toFixed(1)}%`,
    absPct,
    isNear: absPct <= 0.18,
  };
}

/**
 * Compute mirrored TP price from Entry & SL using an R:R ratio (e.g., 2.0 => 1:2).
 */
export function computeMirroredTpFromSl(params: {
  entryPrice: number;
  slPrice: number;
  side: 'long' | 'short';
  rrRatio: number;
}): number | null {
  const { entryPrice, slPrice, side, rrRatio } = params;
  if (
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(slPrice) ||
    slPrice <= 0 ||
    !Number.isFinite(rrRatio) ||
    rrRatio <= 0
  ) {
    return null;
  }
  const riskDist = side === 'long' ? entryPrice - slPrice : slPrice - entryPrice;
  if (riskDist <= 0) return null;
  const rawTp = side === 'long' ? entryPrice + riskDist * rrRatio : entryPrice - riskDist * rrRatio;
  if (!Number.isFinite(rawTp) || rawTp <= 0) return null;
  return roundToPriceScale(rawTp, entryPrice);
}
